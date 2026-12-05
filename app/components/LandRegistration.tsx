"use client";
/**
 * AgroSentinel — Land Registration & Spray Tracker
 *
 * NEW in this version:
 *  ① Live GPS button  — browser geolocation → flyTo → pulsing blue marker
 *                       → auto-fills farmerLat/Lng → resolves zone_id
 *  ② Manual lat/lng   — two number inputs + "নিশ্চিত করুন" button
 *                       → same flyTo + zone_id resolve (dev-friendly)
 *  ③ zone_id resolve  — calls resolve_zone_from_point(lat, lng) RPC
 *                       OR fallback SELECT from kb_zones by proximity
 *                       written to landForm.zone_id → saved in INSERT
 *  ④ Community spray  — get_community_spray_risk(lat, lng, 2.0) called
 *                       whenever location is set; colored polygons +
 *                       dashed harm-radius buffers on the map with popups
 *
 * INSERT INTO farmer_lands:
 *   zone_id ← auto from GPS / manual confirm (editable fallback for dev)
 *   boundary ← EWKT POLYGON drawn on map
 *   area_sqm, area_bigha ← GENERATED ALWAYS AS (PostgreSQL handles it)
 *
 * RPCs used:
 *   get_farmer_lands(p_farmer_id)
 *   log_spray_event(...)
 *   get_community_spray_risk(p_lat, p_lng, p_radius_km)
 *   resolve_zone_from_point(p_lat, p_lng)   ← optional, graceful fallback
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { createClient } from "../utils/supabase/client";
import {
  Map as MapIcon, PencilRuler, ClipboardList, FlaskConical, MapPin, LocateFixed, Check, X, Undo2,
  Trash2, Sprout, Ruler, TriangleAlert, Users, Timer, Plus,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LandPlot {
  land_id: string;
  land_name: string;
  land_name_bn: string | null;
  area_sqm: number;
  area_bigha: number;
  crop_id: string | null;
  zone_id: string | null;
  spray_active: boolean;
  chemical_name: string | null;
  risk_level: "red" | "yellow" | "green";
  spray_expires: string | null;
  boundary_geojson: string;
}

interface CommunitySpray {
  spray_id: string;
  land_name: string;
  chemical_name: string;
  chemical_type: string;
  risk_level: string;
  expires_at: string;
  hours_remaining: number;
  harm_radius_m: number;
  distance_m: number;
  boundary_geojson: string;
  buffer_geojson: string;
}

interface SprayForm {
  land_id: string;
  chemical_name: string;
  chemical_name_bn: string;
  chemical_type: string;
  active_ingredient: string;
  dose_per_bigha: string;
  harm_radius_m: number;
  notes_bn: string;
  visible_to_neighbors: boolean;
}

interface DrawState {
  active: boolean;
  coords: [number, number][];  // [lat, lng]
  areaM2: number;
}

interface LandForm {
  land_name: string;
  land_name_bn: string;
  crop_id: string;
  zone_id: string;   // auto-filled from GPS or manual input
  notes_bn: string;
}

type Tab = "map" | "digest" | "spray";

// ─── Constants ────────────────────────────────────────────────────────────────

const RISK = {
  red:    { fill: "#ef4444", stroke: "#991b1b", label: "সক্রিয় স্প্রে",    bg: "#fef2f2" },
  yellow: { fill: "#f59e0b", stroke: "#92400e", label: "মেয়াদ শেষ হচ্ছে", bg: "#fffbeb" },
  green:  { fill: "#22c55e", stroke: "#14532d", label: "নিরাপদ",            bg: "#f0fdf4" },
};

// English names for the three spray states (the Bangla labels above feed map tooltips).
const RISK_EN: Record<"red" | "yellow" | "green", string> = {
  red: "Active spray", yellow: "Spray expiring", green: "No active spray",
};

const CHEM_TYPES = [
  { value: "Fungicide",   label: "ছত্রাকনাশক (Fungicide)",  days: 14 },
  { value: "Insecticide", label: "কীটনাশক (Insecticide)",  days: 21 },
  { value: "Herbicide",   label: "আগাছানাশক (Herbicide)",   days: 30 },
  { value: "Fertilizer",  label: "সার (Fertilizer)",         days: 7  },
];

const CROPS = [
  { value: "rice_boro",     label: "বোরো ধান" },
  { value: "rice_aman",     label: "আমন ধান" },
  { value: "rice_brri51",   label: "BRRI-51 (জলসহিষ্ণু)" },
  { value: "rice_brri47",   label: "BRRI-47 (লবণসহিষ্ণু)" },
  { value: "rice_brri56",   label: "BRRI-56 (খরাসহিষ্ণু)" },
  { value: "jute",          label: "পাট" },
  { value: "maize",         label: "ভুট্টা" },
  { value: "mustard_tori7", label: "তোরি-৭ সরিষা" },
  { value: "bitter_gourd",  label: "করলা" },
];

// Module-level: survives StrictMode double-invoke
let leafletBootstrapped = false;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function calcAreaM2(coords: [number, number][]): number {
  if (coords.length < 3) return 0;
  const latR = (coords.reduce((s, c) => s + c[0], 0) / coords.length) * (Math.PI / 180);
  const mLat = 111320, mLng = 111320 * Math.cos(latR);
  let area = 0;
  const n = coords.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += (coords[i][1] * mLng) * (coords[j][0] * mLat)
          - (coords[j][1] * mLng) * (coords[i][0] * mLat);
  }
  return Math.abs(area / 2);
}

const toBigha = (m2: number) => (m2 / 1338).toFixed(3);

// ─── Component ────────────────────────────────────────────────────────────────

export default function LandRegistration({ farmerId }: { farmerId: string }) {
  const supabase = createClient();

  // ── UI state ─────────────────────────────────────────────────────
  const [tab, setTab]               = useState<Tab>("map");
  const [plots, setPlots]           = useState<LandPlot[]>([]);
  const [communitySpray, setCommunitySpray] = useState<CommunitySpray[]>([]);
  const [loading, setLoading]       = useState(false);
  const [saving, setSaving]         = useState(false);
  const [savingSpray, setSavingSpray] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [error, setError]           = useState<string | null>(null);
  const [success, setSuccess]       = useState<string | null>(null);
  const [mapReady, setMapReady]     = useState(false);
  const [, setLocResolved] = useState(false);

  // ── Farmer current position (GPS or manual) ──────────────────────
  const [farmerLat, setFarmerLat] = useState<string>("");
  const [farmerLng, setFarmerLng] = useState<string>("");

  // ── Draw + land form state ───────────────────────────────────────
  const [draw, setDraw] = useState<DrawState>({ active: false, coords: [], areaM2: 0 });
  const [landForm, setLandForm] = useState<LandForm>({
    land_name: "", land_name_bn: "", crop_id: "", zone_id: "", notes_bn: "",
  });
  const [sprayForm, setSprayForm] = useState<SprayForm>({
    land_id: "", chemical_name: "", chemical_name_bn: "",
    chemical_type: "Fungicide", active_ingredient: "",
    dose_per_bigha: "", harm_radius_m: 50,
    notes_bn: "", visible_to_neighbors: true,
  });
  const [selectedPlot, setSelectedPlot] = useState<LandPlot | null>(null);

  type LeafletMapLike = {
    remove: () => void;
    removeLayer: (layer: unknown) => void;
    flyTo: (...args: unknown[]) => void;
    getContainer: () => HTMLElement;
  };

  type LeafletLayerLike = {
    addTo: (map: unknown) => LeafletLayerLike;
    bindTooltip: (...args: unknown[]) => LeafletLayerLike;
    bindPopup: (...args: unknown[]) => LeafletLayerLike;
    on: (ev: string, handler: () => void) => LeafletLayerLike;
  };

  type LeafletGlobal = {
    Icon: {
      Default: {
        prototype: Record<string, unknown>;
        mergeOptions: (opts: Record<string, unknown>) => void;
      };
    };
    map: (...args: unknown[]) => LeafletMapLike & { on: (ev: string, handler: (e: unknown) => void) => void };
    tileLayer: (...args: unknown[]) => { addTo: (map: unknown) => void };
    circleMarker: (...args: unknown[]) => { addTo: (map: unknown) => unknown };
    polyline: (...args: unknown[]) => { addTo: (map: unknown) => unknown };
    polygon: (...args: unknown[]) => { addTo: (map: unknown) => unknown };
    geoJSON: (...args: unknown[]) => LeafletLayerLike;
    divIcon: (...args: unknown[]) => unknown;
    marker: (...args: unknown[]) => LeafletLayerLike;
    circle: (...args: unknown[]) => LeafletLayerLike;
  };

  function getLeaflet(): LeafletGlobal | null {
    const w = window as unknown as { L?: LeafletGlobal };
    return w.L ?? null;
  }


  // ── Leaflet refs ──────────────────────────────────────────────────
  const mapDivRef       = useRef<HTMLDivElement>(null);
  const mapRef          = useRef<LeafletMapLike | null>(null);
  const polylineRef     = useRef<unknown>(null);
  const polygonRef      = useRef<unknown>(null);
  const markersRef      = useRef<unknown[]>([]);
  const layersRef       = useRef<unknown[]>([]);
  const sprayLayersRef  = useRef<unknown[]>([]);
  const myLocMarkerRef  = useRef<unknown>(null);
  const myLocCircleRef  = useRef<unknown>(null);
  const drawRef         = useRef<DrawState>({ active: false, coords: [], areaM2: 0 });

  // Track setTimeout IDs so we can cancel on unmount
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [])

  // Keep drawRef in sync with draw state (allows click handlers to read latest value without closure staleness)
  useEffect(() => { drawRef.current = draw; }, [draw]);

  // ── Load Leaflet once ─────────────────────────────────────────────
  useEffect(() => {
    if (leafletBootstrapped) {
      if (getLeaflet()) setMapReady(true);
      return;
    }
    leafletBootstrapped = true;

    const link = document.createElement("link");
    link.rel  = "stylesheet";
    link.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src   = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
    script.onload = () => setMapReady(true);
    document.head.appendChild(script);
  }, []);

  // ── Init / re-init map ───────────────────────────────────────────
  useEffect(() => {
    if (!mapReady || !mapDivRef.current) return;
    const L = getLeaflet();
    if (!L) return;

    if (mapRef.current) {
      try { mapRef.current.remove(); } catch {}
      mapRef.current = null;
    }

    // Fix Next.js icon path crash
    delete (L.Icon.Default.prototype as Record<string, unknown>)._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconUrl:       "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
      iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
      shadowUrl:     "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
    });

    const map = L.map(mapDivRef.current, { center: [23.8103, 90.2700], zoom: 13 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors", maxZoom: 19,
    }).addTo(map);

    // Click handler reads from drawRef — never stale
    map.on("click", (e: unknown) => {
      if (!drawRef.current.active) return;
      const L2 = getLeaflet();
      if (!L2) return;
      const latlng = (e as { latlng?: { lat: number; lng: number } })?.latlng;
      if (!latlng) return;
      const { lat, lng } = latlng;
      const newCoords: [number, number][] = [...drawRef.current.coords, [lat, lng]];

      const marker = L2.circleMarker([lat, lng], {
        radius: 5, color: "#f59e0b", fillColor: "#fbbf24", fillOpacity: 1, weight: 2,
      }).addTo(map);
      markersRef.current.push(marker);

      if (polylineRef.current) map.removeLayer(polylineRef.current);
      if (newCoords.length > 1)
        polylineRef.current = L2.polyline(newCoords, { color: "#f59e0b", weight: 2, dashArray: "6 4" }).addTo(map);

      if (polygonRef.current) map.removeLayer(polygonRef.current);
      if (newCoords.length >= 3)
        polygonRef.current = L2.polygon(newCoords, { color: "#f59e0b", fillColor: "#fbbf24", fillOpacity: 0.2, weight: 2, dashArray: "6 4" }).addTo(map);

      const next: DrawState = { active: true, coords: newCoords, areaM2: calcAreaM2(newCoords) };
      drawRef.current = next;
      setDraw(next);
    });

    mapRef.current = map;

    return () => {
      try { map.remove(); } catch {}
      mapRef.current = null;
      polylineRef.current = null;
      polygonRef.current  = null;
      markersRef.current  = [];
      layersRef.current   = [];
      sprayLayersRef.current = [];
      myLocMarkerRef.current = null;
      myLocCircleRef.current = null;
    };
  }, [mapReady, tab]);

  // ── Render own plot layers ───────────────────────────────────────
  useEffect(() => {
    const L = getLeaflet();
    const map = mapRef.current;
    if (!L || !map) return;
    layersRef.current.forEach(l => { try { map.removeLayer(l); } catch {} });
    layersRef.current = [];

    plots.forEach(plot => {
      if (!plot.boundary_geojson) return;
      try {
        const geo = typeof plot.boundary_geojson === "string"
          ? JSON.parse(plot.boundary_geojson) : plot.boundary_geojson;
        const cfg = RISK[plot.risk_level] ?? RISK.green;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const layer = L!.geoJSON(geo as any, {
          style: { color: cfg.stroke, fillColor: cfg.fill, fillOpacity: 0.25, weight: 2.5 },
        })
          .bindTooltip(
            `<strong>${plot.land_name_bn || plot.land_name}</strong><br/>` +
            `${toBigha(plot.area_sqm ?? 0)} বিঘা` +
            (plot.zone_id ? `<br/><span style="color:#94a3b8">zone: ${plot.zone_id}</span>` : ""),
            { permanent: false, direction: "center" }
          )
          .addTo(mapRef.current);
        layer.on("click", () => setSelectedPlot(plot));
        layersRef.current.push(layer);
      } catch {}
    });
  }, [plots, mapReady]);

  // ── Render community spray layers (2km) ─────────────────────────
  useEffect(() => {
    const L = getLeaflet();
    const map = mapRef.current;
    if (!L || !map) return;
    sprayLayersRef.current.forEach(l => { try { map.removeLayer(l); } catch {} });
    sprayLayersRef.current = [];

    communitySpray.forEach(sp => {
      const color = sp.risk_level === "red" ? "#ef4444" : "#f59e0b";
      try {
        if (sp.boundary_geojson) {
          const geo = typeof sp.boundary_geojson === "string"
            ? JSON.parse(sp.boundary_geojson) : sp.boundary_geojson;
          const layer = L.geoJSON(geo, {
            style: { color, fillColor: color, fillOpacity: 0.30, weight: 2 },
          }).bindPopup(
            `<div style="font-size:13px;min-width:170px;font-family:sans-serif">` +
            `<strong>🧪 ${sp.chemical_name}</strong><br/>` +
            `জমি: <b>${sp.land_name}</b><br/>` +
            `ধরন: ${sp.chemical_type}<br/>` +
            `দূরত্ব: ${Math.round(sp.distance_m)} মি<br/>` +
            `⏱ ${sp.hours_remaining.toFixed(1)} ঘণ্টা বাকি` +
            `</div>`, { maxWidth: 210 }
          ).addTo(mapRef.current);
          sprayLayersRef.current.push(layer);
        }
        if (sp.buffer_geojson) {
          const buf = typeof sp.buffer_geojson === "string"
            ? JSON.parse(sp.buffer_geojson) : sp.buffer_geojson;
          const bufLayer = L.geoJSON(buf, {
            style: { color, fill: false, fillOpacity: 0, weight: 1.5, dashArray: "5 5", opacity: 0.55 },
          }).addTo(mapRef.current);
          sprayLayersRef.current.push(bufLayer);
        }
      } catch {}
    });
  }, [communitySpray, mapReady]);

  // ── Fetch own plots ──────────────────────────────────────────────
  const fetchPlots = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc("get_farmer_lands", { p_farmer_id: farmerId });
      if (rpcErr) throw rpcErr;
      setPlots(data ?? []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      setError("জমির তথ্য লোড হয়নি: " + msg);
    } finally { setLoading(false); }
  }, [farmerId]);

  useEffect(() => { fetchPlots(); }, [fetchPlots]);

  // ── Fetch community spray within 2km ────────────────────────────
  const fetchCommunitySpray = useCallback(async (lat: number, lng: number) => {
    try {
      const { data } = await supabase.rpc("get_community_spray_risk", {
        p_lat: lat, p_lng: lng, p_radius_km: 2.0,
      });
      setCommunitySpray(data ?? []);
    } catch { /* non-critical */ }
  }, []);

  // ── Resolve nearest zone_id from kb_zones ────────────────────────
  // Primary: call resolve_zone_from_point RPC (simple, no PostGIS JS syntax)
  // Fallback: try raw query (works only if Supabase supports <-> operator)
  const resolveZone = useCallback(async (lat: number, lng: number) => {
    // Primary — RPC (you need to add this tiny function to your SQL if not present)
    try {
      const { data } = await supabase.rpc("resolve_zone_from_point", { p_lat: lat, p_lng: lng });
      if (data) { setLandForm(f => ({ ...f, zone_id: data })); return; }
    } catch {}

    // Fallback — fetch all zones, compute Euclidean distance client-side
    // Uses center_lat / center_lng FLOAT columns (no PostGIS needed)
    // Only runs if resolve_zone_from_point RPC doesn't exist yet
    try {
      const { data: zones } = await supabase
        .from("kb_zones")
        .select("zone_id, center_lat, center_lng");
      if (!zones || zones.length === 0) return;

      let nearest = zones[0].zone_id;
      let minDist = Infinity;
      for (const z of zones) {
        const d = Math.hypot(lat - z.center_lat, lng - z.center_lng);
        if (d < minDist) { minDist = d; nearest = z.zone_id; }
      }
      setLandForm(f => ({ ...f, zone_id: nearest }));
    } catch { /* zone_id stays blank — dev can fill manually */ }
  }, []);

  // ── Wait for mapRef to be non-null (map tab must be active first) ─
  // The map useEffect only runs when tab==="map" AND mapDivRef is mounted.
  // GPS / manual confirm can fire from any tab, so we switch tab first,
  // then poll until the Leaflet instance is ready (max 3 seconds).
  const waitForMap = useCallback((): Promise<LeafletMapLike> => {
    return new Promise((resolve, reject) => {
      const cur = mapRef.current;
      const curContainer = cur?.getContainer?.();
      if (cur && curContainer && curContainer.isConnected) {
        resolve(cur);
        return;
      }
      let attempts = 0;
      const id = setInterval(() => {
        const m = mapRef.current;
        const container = m?.getContainer?.();
        if (m && container && container.isConnected) {
          clearInterval(id);
          resolve(m);
          return;
        }
        if (++attempts > 30) { clearInterval(id); reject(new Error("map not ready")); }
      }, 100);
    });
  }, []);

  // ── Core: go to location (shared by GPS + manual) ───────────────
  const goToLocation = useCallback(async (lat: number, lng: number) => {
    let L = getLeaflet();
    if (!L) return;

    // Switch to map tab first — this mounts the map div so the
    // init useEffect can create mapRef.current
    setTab("map");

    // Now wait until mapRef.current is populated
    let map: LeafletMapLike;
    try {
      map = await waitForMap();
    } catch {
      return; // timed out — give up silently
    }

    const activeContainer = map.getContainer?.();
    if (!activeContainer || !activeContainer.isConnected) {
      setError("মানচিত্র প্রস্তুত নয়, আবার চেষ্টা করুন।");
      return;
    }

    // Re-check L after async in case it changed
    L = getLeaflet();
    if (!L) return;

    // 1. Fly map
    map.flyTo([lat, lng], 16, { animate: true, duration: 1.2 });

    // 2. Inject pulse animation once
    if (!document.getElementById("agro-pulse-kf")) {
      const s = document.createElement("style");
      s.id = "agro-pulse-kf";
      s.textContent = `
        @keyframes agroPulse {
          0%  { box-shadow: 0 0 0 0   rgba(59,130,246,.7); }
          70% { box-shadow: 0 0 0 16px rgba(59,130,246,0);  }
          100%{ box-shadow: 0 0 0 0   rgba(59,130,246,0);  }
        }
        @keyframes spin { to { transform: rotate(360deg); } }`;
      document.head.appendChild(s);
    }

    // 3. Pulsing "my location" marker
    if (myLocMarkerRef.current) { try { map.removeLayer(myLocMarkerRef.current); } catch {} }
    const icon = L.divIcon({
      className: "",
      html: `<div style="width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 0 rgba(59,130,246,.7);animation:agroPulse 1.8s infinite"></div>`,
      iconSize: [18, 18], iconAnchor: [9, 9],
    });
    myLocMarkerRef.current = L.marker([lat, lng], { icon })
      .bindTooltip(
        `<b>📍 আমার অবস্থান</b><br/>${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        { permanent: false, direction: "top" }
      )
      .addTo(map);

    // 4. 2km radius circle
    if (myLocCircleRef.current) { try { map.removeLayer(myLocCircleRef.current); } catch {} }
    myLocCircleRef.current = L.circle([lat, lng], {
      radius: 2000, color: "#3b82f6",
      fillColor: "#3b82f6", fillOpacity: 0.04,
      weight: 1.5, dashArray: "8 6",
    }).addTo(map);

    setLocResolved(true);

    // 5. Resolve zone_id
    await resolveZone(lat, lng);

    // 6. Community spray
    await fetchCommunitySpray(lat, lng);
  }, [waitForMap, resolveZone, fetchCommunitySpray]);

  // ── Live GPS ──────────────────────────────────────────────────────
  function handleLiveGPS() {
    if (!navigator.geolocation) { setError("এই ব্রাউজারে GPS সমর্থিত নয়।"); return; }
    setGpsLoading(true); setError(null);
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setFarmerLat(lat.toFixed(6));
        setFarmerLng(lng.toFixed(6));
        await goToLocation(lat, lng);
        setGpsLoading(false);
      },
      (err: GeolocationPositionError) => { setError("GPS ব্যর্থ: " + err.message); setGpsLoading(false); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ── Manual confirm ────────────────────────────────────────────────
  async function handleManualConfirm() {
    const lat = parseFloat(farmerLat);
    const lng = parseFloat(farmerLng);
    if (isNaN(lat) || isNaN(lng) || lat < 20 || lat > 27 || lng < 88 || lng > 93) {
      setError("বাংলাদেশের বৈধ Lat (20–27) ও Lng (88–93) দিন।");
      return;
    }
    setError(null);
    await goToLocation(lat, lng);
  }

  // ── Draw controls ─────────────────────────────────────────────────
  function startDraw() {
    clearDraw();
    const next: DrawState = { active: true, coords: [], areaM2: 0 };
    drawRef.current = next; setDraw(next);
    if (mapRef.current) mapRef.current.getContainer().style.cursor = "crosshair";
  }

  function clearDraw() {
    markersRef.current.forEach(m => { try { mapRef.current?.removeLayer(m); } catch {} });
    markersRef.current = [];
    if (polylineRef.current) { try { mapRef.current?.removeLayer(polylineRef.current); } catch {} polylineRef.current = null; }
    if (polygonRef.current)  { try { mapRef.current?.removeLayer(polygonRef.current);  } catch {} polygonRef.current  = null; }
    const next: DrawState = { active: false, coords: [], areaM2: 0 };
    drawRef.current = next; setDraw(next);
    if (mapRef.current) mapRef.current.getContainer().style.cursor = "";
  }

  function undoPoint() {
    const L = getLeaflet();
    if (!L || drawRef.current.coords.length === 0) return;
    const last = markersRef.current.pop();
    if (last) { try { mapRef.current?.removeLayer(last); } catch {} }
    const newCoords = drawRef.current.coords.slice(0, -1);
    if (polylineRef.current) { try { mapRef.current?.removeLayer(polylineRef.current); } catch {} polylineRef.current = null; }
    if (polygonRef.current)  { try { mapRef.current?.removeLayer(polygonRef.current);  } catch {} polygonRef.current  = null; }
    const map = mapRef.current;
    if (!map) return;
    if (newCoords.length > 1)  polylineRef.current = L.polyline(newCoords,  { color: "#f59e0b", weight: 2, dashArray: "6 4" }).addTo(map);
    if (newCoords.length >= 3) polygonRef.current  = L.polygon(newCoords,   { color: "#f59e0b", fillColor: "#fbbf24", fillOpacity: 0.2, weight: 2, dashArray: "6 4" }).addTo(map);
    const next: DrawState = { active: true, coords: newCoords, areaM2: calcAreaM2(newCoords) };
    drawRef.current = next; setDraw(next);
  }

  // ── Save land ─────────────────────────────────────────────────────
  async function saveLand() {
    if (draw.coords.length < 3) { setError("কমপক্ষে ৩টি বিন্দু দিয়ে জমি আঁকুন।"); return; }
    if (!landForm.land_name.trim()) { setError("জমির নাম দিন।"); return; }
    setSaving(true); setError(null);
    try {
      const ring = [...draw.coords, draw.coords[0]];
      const wkt  = `SRID=4326;POLYGON((${ring.map(([la, ln]) => `${ln} ${la}`).join(",")}))`;

      const { error: dbErr } = await supabase.from("farmer_lands").insert({
        farmer_id:    farmerId,
        land_name:    landForm.land_name.trim(),
        land_name_bn: landForm.land_name_bn.trim() || null,
        boundary:     wkt,
        crop_id:      landForm.crop_id  || null,
        zone_id:      landForm.zone_id  || null,  // ← GPS / manual resolved
        notes_bn:     landForm.notes_bn.trim() || null,
        is_active:    true,
      });
      if (dbErr) throw dbErr;

      setSuccess(`"${landForm.land_name}" সংরক্ষিত! zone_id → ${landForm.zone_id || "NULL"}`);
      setLandForm(f => ({ land_name: "", land_name_bn: "", crop_id: "", zone_id: f.zone_id, notes_bn: "" }));
      clearDraw();
      await fetchPlots();
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setSuccess(null), 5000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      setError("সংরক্ষণ ব্যর্থ: " + msg);
    } finally { setSaving(false); }
  }

  // ── Save spray ────────────────────────────────────────────────────
  async function saveSpray() {
    if (!sprayForm.land_id)              { setError("জমি বেছে নিন।"); return; }
    if (!sprayForm.chemical_name.trim()) { setError("রাসায়নিকের নাম দিন।"); return; }
    setSavingSpray(true); setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc("log_spray_event", {
        p_farmer_id:            farmerId,
        p_land_id:              sprayForm.land_id,
        p_chemical_name:        sprayForm.chemical_name.trim(),
        p_chemical_name_bn:     sprayForm.chemical_name_bn.trim() || null,
        p_chemical_type:        sprayForm.chemical_type,
        p_active_ingredient:    sprayForm.active_ingredient.trim() || null,
        p_dose_per_bigha:       sprayForm.dose_per_bigha.trim() || null,
        p_harm_radius_m:        sprayForm.harm_radius_m,
        p_notes_bn:             sprayForm.notes_bn.trim() || null,
        p_visible_to_neighbors: sprayForm.visible_to_neighbors,
      });
      if (rpcErr) throw rpcErr;
      const days = CHEM_TYPES.find(c => c.value === sprayForm.chemical_type)?.days ?? 14;
      setSuccess(`স্প্রে নথিভুক্ত! ${days} দিন পর মেয়াদ শেষ।`);
      setSprayForm(f => ({ ...f, chemical_name: "", chemical_name_bn: "", active_ingredient: "", dose_per_bigha: "", notes_bn: "" }));
      await fetchPlots();
      setTab("digest");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setSuccess(null), 5000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      setError("স্প্রে সংরক্ষণ ব্যর্থ: " + msg);
    } finally { setSavingSpray(false); }
  }

  // ── Delete plot ───────────────────────────────────────────────────
  async function deletePlot(land_id: string, name: string) {
    if (!confirm(`"${name}" মুছে দিতে চান?`)) return;
    const { error: dbErr } = await supabase
      .from("farmer_lands").update({ is_active: false })
      .eq("land_id", land_id).eq("farmer_id", farmerId);
    if (dbErr) { setError("মুছতে পারেনি: " + dbErr.message); return; }
    setPlots(p => p.filter(pl => pl.land_id !== land_id));
  }

  // ── Derived ──────────────────────────────────────────────────────
  const totalBigha   = plots.reduce((s, p) => s + (p.area_bigha ?? 0), 0);
  const activeSprays = plots.filter(p => p.spray_active && p.risk_level === "red").length;
  const riskPlots    = plots.filter(p => p.risk_level !== "green" && p.spray_active);

  // ── Derived for the guided flow ──────────────────────────────────
  const stepLocationDone = !!landForm.zone_id;
  const stepDrawDone     = draw.coords.length >= 3;
  const canSave          = stepDrawDone && landForm.land_name.trim() !== "" && !saving;
  const canSaveSpray     = !!sprayForm.land_id && sprayForm.chemical_name.trim() !== "" && !savingSpray;

  const TABS: { id: Tab; Icon: typeof MapIcon; en: string; bn: string; badge?: number }[] = [
    { id: "map",    Icon: PencilRuler,  en: "Draw plot",    bn: "জমি আঁকুন" },
    { id: "digest", Icon: ClipboardList, en: "My plots",    bn: "আমার জমি", badge: riskPlots.length },
    { id: "spray",  Icon: FlaskConical, en: "Log a spray",  bn: "স্প্রে নথিভুক্ত" },
  ];

  // ─────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-white">

      {/* ── Tabs ── */}
      <div role="tablist" aria-label="Land registry" className="flex gap-1 border-b border-[var(--line)] bg-[var(--surface-2)] p-1.5">
        {TABS.map(({ id, Icon, en, bn, badge }) => {
          const active = tab === id;
          return (
            <button key={id} role="tab" aria-selected={active} onClick={() => setTab(id)}
              className={`relative flex min-h-[46px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[13.5px] transition-colors sm:gap-2 sm:px-2 ${
                active ? "bg-white font-semibold text-[var(--brand)] shadow-[var(--shadow-1)] ring-1 ring-[var(--line)]"
                       : "font-medium text-[var(--ink-2)] hover:bg-white/60"}`}>
              <Icon size={17} aria-hidden />
              <span>{en}</span>
              <span lang="bn" className="hidden text-[12px] font-normal text-[var(--ink-3)] md:inline">{bn}</span>
              {!!badge && <span aria-label={`${badge} active`} className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--danger)] px-1 text-[11px] font-bold leading-none text-white">{badge}</span>}
            </button>
          );
        })}
      </div>

      {/* ── Alerts ── */}
      {error && (
        <div role="alert" className="alert alert-danger m-4 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button aria-label="Dismiss" className="shrink-0 rounded p-1 hover:bg-black/5" onClick={() => setError(null)}><X size={16} aria-hidden /></button>
        </div>
      )}
      {success && <div role="status" className="alert alert-success m-4">{success}</div>}

      {/* ══════════════════ TAB: DRAW ══════════════════ */}
      {tab === "map" && (
        <div className="grid lg:grid-cols-[1fr_380px]">

          {/* Map */}
          <div className="relative flex flex-col border-[var(--line)] lg:border-r">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-white px-4 py-3">
              <p className="m-0 text-[14px] font-semibold text-[var(--ink)]">
                {draw.active
                  ? (draw.coords.length < 3
                      ? `${draw.coords.length} point${draw.coords.length === 1 ? "" : "s"} · ${3 - draw.coords.length} more needed`
                      : `${draw.coords.length} points · about ${toBigha(draw.areaM2)} bigha`)
                  : "Draw your plot boundary on the map"}
              </p>
              <div className="flex gap-2">
                {!draw.active ? (
                  <button className="btn-primary" onClick={startDraw}><PencilRuler size={16} aria-hidden /> Start drawing</button>
                ) : (
                  <>
                    <button className="btn-ghost" onClick={undoPoint} disabled={draw.coords.length === 0} aria-label="Undo last point"><Undo2 size={16} aria-hidden /> Undo</button>
                    <button className="btn-ghost" onClick={clearDraw} style={{ color: "var(--danger)" }}><X size={16} aria-hidden /> Cancel</button>
                  </>
                )}
              </div>
            </div>

            {draw.active && (
              <p className="m-0 border-b border-[#ecc98a] bg-[var(--warn-soft)] px-4 py-2 text-[13px] text-[#5c3300]">
                Tap or click the map to mark each corner of your plot. You need at least 3.
              </p>
            )}

            <div className="relative lg:flex lg:flex-1">
              <div ref={mapDivRef} className="h-[52vh] min-h-[340px] w-full lg:h-auto lg:min-h-[560px]" style={{ zIndex: 1 }} />
              {draw.areaM2 > 0 && (
                <div className="absolute bottom-3 left-3 z-20 flex items-baseline gap-1.5 rounded-full border border-[var(--line-strong)] bg-white/95 px-4 py-1.5 shadow-[var(--shadow-1)]">
                  <span className="font-[family-name:var(--font-display)] text-[20px] font-bold leading-none tabular-nums text-[var(--brand)]">{toBigha(draw.areaM2)}</span>
                  <span className="text-[13px] text-[var(--ink-2)]">bigha</span>
                  <span className="mono text-[11px] text-[var(--ink-3)]">{Math.round(draw.areaM2).toLocaleString()} m²</span>
                </div>
              )}
            </div>

            <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 border-t border-[var(--line)] bg-[var(--surface-2)] px-4 py-2.5 text-[12px] text-[var(--ink-2)]" aria-label="Map legend">
              {(Object.entries(RISK_EN) as Array<[keyof typeof RISK, string]>).map(([k, label]) => (
                <li key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: RISK[k].fill }} aria-hidden />{label}</li>
              ))}
              {communitySpray.length > 0 && (
                <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#ef444490]" aria-hidden />Neighbours&apos; sprays ({communitySpray.length})</li>
              )}
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#3b82f6]" aria-hidden />You · 2 km range</li>
            </ul>
          </div>

          {/* Guided form */}
          <div className="grid content-start gap-4 bg-[var(--paper)] p-4">

            <Step n={1} done={stepLocationDone} title="Find your location" titleBn="অবস্থান">
              <p className="m-0 text-[13px] leading-relaxed text-[var(--ink-2)]">
                The map jumps to you, your area code is filled in, and neighbours&apos; active sprays within 2&nbsp;km are shown.
              </p>
              <button className="btn-primary w-full" disabled={gpsLoading} onClick={handleLiveGPS}>
                {gpsLoading
                  ? <><span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden /> Finding you…</>
                  : <><LocateFixed size={17} aria-hidden /> Use my GPS location</>}
              </button>
              <div className="flex items-center gap-3 text-[12px] text-[var(--ink-3)]"><span className="h-px flex-1 bg-[var(--line)]" />or type coordinates<span className="h-px flex-1 bg-[var(--line)]" /></div>
              <div className="grid grid-cols-2 gap-3">
                <Field id="farm-lat" label="Latitude">
                  <input id="farm-lat" className="form-input" type="number" inputMode="decimal" step="0.000001" placeholder="23.857" value={farmerLat} onChange={e => setFarmerLat(e.target.value)} />
                </Field>
                <Field id="farm-lng" label="Longitude">
                  <input id="farm-lng" className="form-input" type="number" inputMode="decimal" step="0.000001" placeholder="90.270" value={farmerLng} onChange={e => setFarmerLng(e.target.value)} />
                </Field>
              </div>
              <button className="btn-secondary w-full" onClick={handleManualConfirm}><MapPin size={16} aria-hidden /> Go to these coordinates</button>

              {landForm.zone_id ? (
                <p className="m-0 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--safe-soft)] px-3 py-2 text-[13px] text-[var(--safe)]">
                  <Check size={16} aria-hidden /> Area code <span className="mono rounded bg-white px-2 py-0.5 text-[12px] font-semibold text-[var(--ink)]">{landForm.zone_id}</span>
                  <span className="text-[12px] opacity-80">detected from your location</span>
                </p>
              ) : (
                <Field id="zone-manual" label="Area code" labelBn="এলাকার কোড" hint="Filled in automatically once your location is set. Enter it by hand only if it stays empty.">
                  <input id="zone-manual" className="form-input" placeholder="e.g. savar_hemayetpur" value={landForm.zone_id} onChange={e => setLandForm(f => ({ ...f, zone_id: e.target.value }))} />
                </Field>
              )}

              {communitySpray.length > 0 && (
                <p className="alert alert-warning m-0 flex items-start gap-2 !py-2.5 text-[13px]">
                  <TriangleAlert size={17} className="mt-0.5 shrink-0" aria-hidden />
                  <span><b>{communitySpray.length}</b> active {communitySpray.length === 1 ? "spray" : "sprays"} within 2&nbsp;km. See the map.</span>
                </p>
              )}
            </Step>

            <Step n={2} done={stepDrawDone} title="Draw the boundary" titleBn="সীমানা আঁকুন">
              <p className="m-0 text-[13px] leading-relaxed text-[var(--ink-2)]">
                Use <b>Start drawing</b> above the map, then mark the corners of the plot. The area is worked out for you.
              </p>
              <div className="grid grid-cols-2 gap-3" aria-label="Calculated area">
                {([
                  [draw.areaM2 > 0 ? toBigha(draw.areaM2) : "–", "bigha"],
                  [draw.areaM2 > 0 ? Math.round(draw.areaM2).toLocaleString() : "–", "square metres"],
                ] as const).map(([v, u]) => (
                  <div key={u} className="rounded-lg border border-[var(--line)] bg-white px-3 py-2.5 text-center">
                    <p className="m-0 font-[family-name:var(--font-display)] text-[22px] font-bold leading-none tabular-nums text-[var(--ink)]">{v}</p>
                    <p className="m-0 mt-1 text-[12px] text-[var(--ink-3)]">{u}</p>
                  </div>
                ))}
              </div>
            </Step>

            <Step n={3} done={false} title="Name and save" titleBn="নাম দিন">
              <Field id="land-name" label="Plot name" labelBn="জমির নাম">
                <input id="land-name" className="form-input" placeholder="North Field" value={landForm.land_name} onChange={e => setLandForm(f => ({ ...f, land_name: e.target.value }))} />
              </Field>
              <Field id="land-name-bn" label="Name in Bangla" labelBn="বাংলায় নাম" hint="Optional">
                <input id="land-name-bn" lang="bn" className="form-input" placeholder="উত্তর মাঠ" value={landForm.land_name_bn} onChange={e => setLandForm(f => ({ ...f, land_name_bn: e.target.value }))} />
              </Field>
              <Field id="land-crop" label="Crop" labelBn="ফসল">
                <select id="land-crop" className="form-select" value={landForm.crop_id} onChange={e => setLandForm(f => ({ ...f, crop_id: e.target.value }))}>
                  <option value="">Choose a crop</option>
                  {CROPS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field id="land-notes" label="Notes" labelBn="নোট" hint="Optional, e.g. soil condition">
                <input id="land-notes" lang="bn" className="form-input" placeholder="মাটির অবস্থা…" value={landForm.notes_bn} onChange={e => setLandForm(f => ({ ...f, notes_bn: e.target.value }))} />
              </Field>
              <button className="btn-primary w-full" style={{ minHeight: 48 }} disabled={!canSave} onClick={saveLand}>
                {saving ? "Saving…" : <><Check size={17} aria-hidden /> Save plot · জমি সংরক্ষণ</>}
              </button>
              {!canSave && !saving && (
                <p className="m-0 text-[12.5px] text-[var(--ink-3)]">
                  {!stepDrawDone ? "Draw at least 3 corners to enable saving." : "Enter a plot name to enable saving."}
                </p>
              )}
            </Step>
          </div>
        </div>
      )}

      {/* ══════════════════ TAB: MY PLOTS ══════════════════ */}
      {tab === "digest" && (
        <div className="grid gap-5 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            {([
              { Icon: Sprout,        label: "Plots",         val: String(plots.length),     unit: plots.length === 1 ? "plot" : "plots", tone: "var(--ink)" },
              { Icon: Ruler,         label: "Total area",    val: totalBigha.toFixed(2),    unit: "bigha",                                 tone: "var(--ink)" },
              { Icon: FlaskConical,  label: "Active sprays", val: String(activeSprays),     unit: activeSprays === 1 ? "plot sprayed" : "plots sprayed", tone: activeSprays > 0 ? "var(--danger)" : "var(--ink-3)" },
            ] as const).map(({ Icon, label, val, unit, tone }) => (
              <div key={label} className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
                <p className="m-0 flex items-center gap-2 text-[13px] font-semibold text-[var(--ink-3)]"><Icon size={16} aria-hidden />{label}</p>
                <p className="m-0 mt-2 font-[family-name:var(--font-display)] text-[2rem] font-bold leading-none tabular-nums" style={{ color: tone }}>{val}</p>
                <p className="m-0 mt-1 text-[12.5px] text-[var(--ink-3)]">{unit}</p>
              </div>
            ))}
          </div>

          {riskPlots.length > 0 && (
            <section className="alert alert-warning" aria-label="Your active sprays">
              <p className="m-0 mb-2 flex items-center gap-2 font-semibold"><TriangleAlert size={17} aria-hidden /> Your active sprays</p>
              <ul className="m-0 grid list-none gap-2 p-0">
                {riskPlots.map(p => (
                  <li key={p.land_id} className="rounded-md border-l-4 bg-white/70 px-3 py-2" style={{ borderLeftColor: RISK[p.risk_level].fill }}>
                    <p className="m-0 text-[14px]"><b>{p.land_name_bn || p.land_name}</b> <span className="text-[var(--ink-3)]">· {p.chemical_name}</span></p>
                    <p className="m-0 text-[12.5px] text-[var(--ink-2)]">Safe again after {p.spray_expires ? new Date(p.spray_expires).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–"}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {communitySpray.length > 0 && (
            <section className="alert alert-info" aria-label="Neighbours' sprays">
              <p className="m-0 mb-2 flex items-center gap-2 font-semibold"><Users size={17} aria-hidden /> Neighbours&apos; sprays within 2 km</p>
              <ul className="m-0 grid list-none gap-2 p-0">
                {communitySpray.slice(0, 6).map(sp => (
                  <li key={sp.spray_id} className="rounded-md border-l-4 bg-white/70 px-3 py-2" style={{ borderLeftColor: sp.risk_level === "red" ? "#ef4444" : "#f59e0b" }}>
                    <p className="m-0 flex flex-wrap justify-between gap-x-3 text-[14px]"><span><b>{sp.land_name}</b> · {sp.chemical_name}</span><span className="mono text-[12px] text-[var(--ink-3)]">{Math.round(sp.distance_m)} m away</span></p>
                    <p className="m-0 text-[12.5px] text-[var(--ink-2)]">{sp.chemical_type} · {sp.hours_remaining.toFixed(0)} h left · harm radius {sp.harm_radius_m} m</p>
                  </li>
                ))}
              </ul>
              {communitySpray.length > 6 && <p className="m-0 mt-2 text-[12.5px]">+ {communitySpray.length - 6} more on the map.</p>}
            </section>
          )}

          {loading ? (
            <p className="m-0 flex items-center justify-center gap-3 p-10 text-[var(--ink-3)]"><span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-[var(--line-strong)] border-t-[var(--brand)]" aria-hidden /> Loading your plots…</p>
          ) : plots.length === 0 ? (
            <div className="grid justify-items-center gap-3 rounded-[var(--radius)] border border-dashed border-[var(--line-strong)] bg-white px-6 py-12 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--brand-pale)] text-[var(--brand)]"><MapIcon size={28} aria-hidden /></span>
              <p className="m-0 font-[family-name:var(--font-display)] text-[1.15rem] font-bold">No plots yet</p>
              <p className="m-0 max-w-sm text-[14px] text-[var(--ink-2)]">Add your first plot to unlock the weekly survey and diagnostic scans.</p>
              <button className="btn-primary" onClick={() => setTab("map")}><Plus size={17} aria-hidden /> Add a plot</button>
            </div>
          ) : (
            <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
              {plots.map(plot => {
                const cfg = RISK[plot.risk_level] ?? RISK.green;
                const badge = plot.risk_level === "red" ? "stat-badge-danger" : plot.risk_level === "yellow" ? "stat-badge-warn" : "stat-badge-safe";
                return (
                  <li key={plot.land_id} className="overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-white">
                    <div className="h-1.5" style={{ background: cfg.fill }} aria-hidden />
                    <div className="grid gap-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="m-0 truncate font-[family-name:var(--font-display)] text-[1.05rem] font-bold" lang={plot.land_name_bn ? "bn" : "en"}>{plot.land_name_bn || plot.land_name}</p>
                          {plot.land_name_bn && <p className="m-0 truncate text-[12.5px] text-[var(--ink-3)]">{plot.land_name}</p>}
                        </div>
                        <button className="btn-ghost shrink-0" style={{ minHeight: 36, paddingInline: 10, color: "var(--danger)" }}
                          aria-label={`Remove ${plot.land_name}`} onClick={() => deletePlot(plot.land_id, plot.land_name)}>
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </div>
                      <dl className="m-0 grid grid-cols-3 gap-2 text-[13px]">
                        <div><dt className="text-[11.5px] text-[var(--ink-3)]">Area</dt><dd className="m-0 font-semibold">{toBigha(plot.area_sqm ?? 0)} <span className="font-normal text-[var(--ink-3)]">bigha</span></dd></div>
                        <div><dt className="text-[11.5px] text-[var(--ink-3)]">Area code</dt><dd className="mono m-0 truncate text-[12px] font-semibold">{plot.zone_id ?? "–"}</dd></div>
                        <div><dt className="text-[11.5px] text-[var(--ink-3)]">Crop</dt><dd className="m-0 truncate font-semibold" lang="bn">{plot.crop_id ? (CROPS.find(c => c.value === plot.crop_id)?.label ?? plot.crop_id) : "–"}</dd></div>
                      </dl>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`stat-badge ${badge}`}>{RISK_EN[plot.risk_level] ?? RISK_EN.green}{plot.chemical_name ? ` · ${plot.chemical_name}` : ""}</span>
                        <button className="btn-secondary" style={{ minHeight: 36, fontSize: 13, paddingInline: 12 }}
                          onClick={() => { setSprayForm(f => ({ ...f, land_id: plot.land_id })); setTab("spray"); }}>
                          <FlaskConical size={15} aria-hidden /> Log spray
                        </button>
                      </div>
                      <button className="text-left text-[12.5px] font-semibold text-[var(--brand)] underline" onClick={() => setSelectedPlot(plot)}>Plot details</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ══════════════════ TAB: LOG A SPRAY ══════════════════ */}
      {tab === "spray" && (
        <div className="grid max-w-xl gap-4 p-4 sm:p-6">
          <div className="grid gap-1">
            <h3 className="text-[1.15rem]">Log a chemical spray</h3>
            <p className="m-0 text-[14px] text-[var(--ink-2)]">Telling the system what you sprayed stops it mistaking spray damage for disease, and warns neighbours nearby.</p>
          </div>

          <Field id="sp-land" label="Plot" labelBn="জমি">
            <select id="sp-land" className="form-select" value={sprayForm.land_id} onChange={e => setSprayForm(f => ({ ...f, land_id: e.target.value }))}>
              <option value="">Choose a plot</option>
              {plots.map(p => <option key={p.land_id} value={p.land_id}>{p.land_name_bn || p.land_name} ({toBigha(p.area_sqm ?? 0)} bigha)</option>)}
            </select>
          </Field>

          <Field id="sp-type" label="Type of chemical" labelBn="রাসায়নিকের ধরন">
            <select id="sp-type" className="form-select" value={sprayForm.chemical_type} onChange={e => setSprayForm(f => ({ ...f, chemical_type: e.target.value }))}>
              {CHEM_TYPES.map(c => <option key={c.value} value={c.value}>{c.label} · {c.days} days</option>)}
            </select>
          </Field>

          {([
            { key: "chemical_name",     label: "Product name",      bn: "নাম",            ph: "Tricyclazole 75 WP",  lang: "en" },
            { key: "chemical_name_bn",  label: "Name in Bangla",    bn: "বাংলায় নাম",     ph: "ট্রাইসাইক্লাজল",       lang: "bn" },
            { key: "active_ingredient", label: "Active ingredient", bn: "সক্রিয় উপাদান",  ph: "Tricyclazole 75%",    lang: "en" },
            { key: "dose_per_bigha",    label: "Dose per bigha",    bn: "মাত্রা / বিঘা",   ph: "1 g / litre",          lang: "en" },
            { key: "notes_bn",          label: "Notes",             bn: "নোট",            ph: "কারণ…",               lang: "bn" },
          ] as const).map(({ key, label, bn, ph, lang }) => (
            <Field key={key} id={`sp-${key}`} label={label} labelBn={bn}>
              <input id={`sp-${key}`} lang={lang} className="form-input" placeholder={ph}
                value={sprayForm[key] as string}
                onChange={e => setSprayForm(f => ({ ...f, [key]: e.target.value }))} />
            </Field>
          ))}

          <Field id="sp-radius" label="Harm radius (metres)" labelBn="ক্ষতির ব্যাসার্ধ" hint="Neighbours inside this distance see a warning on their map.">
            <input id="sp-radius" className="form-input" type="number" inputMode="numeric" min={10} max={500}
              value={sprayForm.harm_radius_m}
              onChange={e => setSprayForm(f => ({ ...f, harm_radius_m: Number(e.target.value) }))} />
          </Field>

          <label htmlFor="vis_nb" className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-[var(--line)] bg-white px-3.5 text-[14px]">
            <input type="checkbox" id="vis_nb" className="h-5 w-5 accent-[var(--brand)]" checked={sprayForm.visible_to_neighbors}
              onChange={e => setSprayForm(f => ({ ...f, visible_to_neighbors: e.target.checked }))} />
            Show this spray on neighbours&apos; maps
          </label>

          {sprayForm.chemical_type && (
            <p className="alert alert-info m-0 flex items-center gap-2 text-[14px]">
              <Timer size={17} className="shrink-0" aria-hidden />
              <span>Counts as active until{" "}
                <b>{(() => {
                  const days = CHEM_TYPES.find(c => c.value === sprayForm.chemical_type)?.days ?? 14;
                  return new Date(Date.now() + days * 86400000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
                })()}</b>
              </span>
            </p>
          )}

          <button className="btn-primary w-full" style={{ minHeight: 48 }} disabled={!canSaveSpray} onClick={saveSpray}>
            {savingSpray ? "Saving…" : <><Check size={17} aria-hidden /> Save spray · স্প্রে নথিভুক্ত</>}
          </button>
        </div>
      )}

      {/* ── Plot details ── */}
      {selectedPlot && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]" onClick={() => setSelectedPlot(null)}>
          <div role="dialog" aria-modal="true" aria-label="Plot details" className="relative w-full max-w-md rounded-[14px] bg-white p-5 shadow-[var(--shadow-2)]" onClick={e => e.stopPropagation()}>
            <button className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-md text-[var(--ink-3)] hover:bg-[var(--surface-2)]" aria-label="Close" onClick={() => setSelectedPlot(null)}><X size={18} aria-hidden /></button>
            <h3 className="mb-3 pr-10 text-[1.15rem]" lang={selectedPlot.land_name_bn ? "bn" : "en"}>{selectedPlot.land_name_bn || selectedPlot.land_name}</h3>
            <dl className="m-0 grid gap-0 text-[14px]">
              {([
                ["Area",       `${toBigha(selectedPlot.area_sqm ?? 0)} bigha (${(selectedPlot.area_sqm ?? 0).toFixed(0)} m²)`],
                ["Area code",  selectedPlot.zone_id ?? "–"],
                ["Crop",       selectedPlot.crop_id ? (CROPS.find(c => c.value === selectedPlot.crop_id)?.label ?? selectedPlot.crop_id) : "–"],
                ["Spray status", RISK_EN[selectedPlot.risk_level] ?? RISK_EN.green],
                ["Last chemical", selectedPlot.chemical_name ?? "None logged"],
              ] as const).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-[var(--line)] py-2.5 last:border-b-0">
                  <dt className="text-[var(--ink-3)]">{k}</dt>
                  <dd className="m-0 text-right font-semibold" lang="bn">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Small presentational helpers ─────────────────────────────────────────────

function Step({ n, done, title, titleBn, children }: { n: number; done: boolean; title: string; titleBn: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4" aria-label={`Step ${n}: ${title}`}>
      <header className="flex items-center gap-3">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold ${done ? "bg-[var(--safe-soft)] text-[var(--safe)]" : "bg-[var(--brand)] text-white"}`}>
          {done ? <Check size={16} aria-hidden /> : n}
        </span>
        <h3 className="m-0 text-[1rem]">{title} <span lang="bn" className="font-[family-name:var(--nf-body)] text-[13px] font-normal text-[var(--ink-3)]">· {titleBn}</span></h3>
      </header>
      {children}
    </section>
  );
}

function Field({ id, label, labelBn, hint, children }: { id: string; label: string; labelBn?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-[var(--ink-2)]">
        {label}{labelBn && <span lang="bn" className="font-normal text-[var(--ink-3)]"> · {labelBn}</span>}
      </label>
      {children}
      {hint && <p className="m-0 text-[12px] text-[var(--ink-3)]">{hint}</p>}
    </div>
  );
}
