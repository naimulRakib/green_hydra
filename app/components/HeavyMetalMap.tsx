"use client";

// Heavy metal map. Two layers that mean different things, kept visibly apart:
//  1. Published measurements: soil concentrations from peer reviewed studies
//     (data/literature), coloured by how far the mean is above the guideline.
//  2. Your plots: the model's heavy metal risk score (0 to 100). A score is an
//     indicator built from zone records, surveys and verified reports. It is
//     not a soil test.
import { loadLeaflet } from "@/lib/map/loadLeaflet";
import { BASEMAPS, DEFAULT_BASEMAP, tileOptions, type BasemapKey } from "@/lib/map/basemaps";
import { popupHtml } from "@/lib/map/popup";
import { escapeHtml } from "@/lib/map/pinSvg";
import { metalSeverity, type MetalSeverity } from "@/lib/scoring/thresholds";
import {
  EXCEEDANCE_CLASS, PRIMARY_LIMITS, distanceKm, exceedanceClass, exceedanceRadius,
  mappedSites, shortCite, siteMax, type Metal,
} from "@/lib/literature/metals";
import BasemapToggle from "./map/BasemapToggle";
import { useEffect, useMemo, useRef, useState } from "react";

interface HeavyMetalPlot {
  land_id: string;
  land_name_bn: string;
  lat: number;
  lng: number;
  heavy_metal_score: number | null;
  severity: string | null;
  metal_type: string | null;
}

interface Props {
  plots: HeavyMetalPlot[];
  centerLat: number;
  centerLng: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type LeafletLib = any;

const FILTER_METALS: Metal[] = ["Cr", "Pb", "Cd", "Ni"];
const METAL_NAME: Record<string, string> = {
  Cr: "Chromium", Pb: "Lead", Cd: "Cadmium", Ni: "Nickel", Cu: "Copper", Zn: "Zinc",
  chromium: "Chromium", lead: "Lead", arsenic: "Arsenic", cadmium: "Cadmium",
  mixed: "Mixed metals", iron: "Iron", manganese: "Manganese",
};

// Score severity colours (model indicator, not measurement).
const SEVERITY_STYLE: Record<MetalSeverity, { label: string; color: string }> = {
  low:      { label: "Low",      color: "#4a7c59" },
  moderate: { label: "Moderate", color: "#d9892b" },
  high:     { label: "High",     color: "#b4472f" },
  critical: { label: "Critical", color: "#7d1d17" },
};

/** Show both layers in one view only when the study sites are near the farm. */
const FIT_BOTH_KM = 40;

function fmt(n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString("en-US") : String(Number(n.toPrecision(3)));
}

export default function HeavyMetalMap({ plots, centerLat, centerLng }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<any>(null);
  const tileRef = useRef<any>(null);
  const [loaded, setLoaded] = useState(false);
  const [metal, setMetal] = useState<Metal>("Cr");
  const [basemap, setBasemap] = useState<BasemapKey>(DEFAULT_BASEMAP);

  const sites = useMemo(() => mappedSites(), []);
  const nearestKm = useMemo(
    () => sites.length ? Math.min(...sites.map((s) => distanceKm({ lat: centerLat, lng: centerLng }, s))) : null,
    [sites, centerLat, centerLng],
  );
  const scored = plots.filter((p) => p.heavy_metal_score != null);
  const hasPlots = plots.length > 0;

  useEffect(() => {
    if (!mapRef.current) return;
    let cancelled = false;

    (async () => {
      try { await loadLeaflet(); } catch { return; }
      if (cancelled || !mapRef.current) return;
      const L = (window as unknown as { L?: LeafletLib }).L;
      if (!L) return;

      if (mapInstance.current) { mapInstance.current.remove(); mapInstance.current = null; }
      const map = L.map(mapRef.current, { scrollWheelZoom: false }).setView([centerLat, centerLng], 12);
      mapInstance.current = map;
      tileRef.current = L.tileLayer(BASEMAPS[basemap].url, tileOptions(basemap)).addTo(map);

      const bounds: [number, number][] = [];
      const limit = PRIMARY_LIMITS.values[metal];

      // Layer 1: published measurements
      for (const site of sites) {
        const best = siteMax(site, metal);
        if (!best || !limit) continue;
        const ratio = best.mean / limit;
        const cls = EXCEEDANCE_CLASS[exceedanceClass(ratio)];
        const zones = site.rows
          .filter((r) => r.values[metal])
          .map((r) => {
            const v = r.values[metal]!.mean;
            return { label: r.site.replace(/^.*?,\s*/, ""), value: `${fmt(v)} mg/kg, ${(v / limit).toFixed(v / limit >= 10 ? 0 : 1)}×`, tone: v > limit ? ("bad" as const) : ("good" as const) };
          });
        const cite = shortCite(site.source);
        const footer =
          `<p class="mp-note">${escapeHtml(cite)}, ${escapeHtml(site.source.journal)}. ${site.rows[0].ref ? escapeHtml(site.rows[0].ref) + ". " : ""}` +
          `<a href="https://doi.org/${encodeURI(site.source.doi)}" target="_blank" rel="noopener noreferrer">doi:${escapeHtml(site.source.doi)}</a></p>`;
        L.circleMarker([site.lat, site.lng], {
          radius: exceedanceRadius(ratio),
          color: "#ffffff", weight: 2, fillColor: cls.color, fillOpacity: 0.85,
        })
          .bindPopup(popupHtml({
            kind: "scan_metal",
            title: `${METAL_NAME[metal]} in soil, published`,
            subtitle: site.rows.some((r) => r.approx_location) ? "Location is the study area centre, approximate" : site.rows[0].site,
            rows: [
              ...zones,
              { label: "Guideline", value: `${limit} mg/kg (${PRIMARY_LIMITS.name})` },
            ],
            note: "Mean values from the paper. These are not measurements of your field.",
            footerHtml: footer,
          }), { maxWidth: 300 })
          .bindTooltip(`${cite}: ${METAL_NAME[metal]} up to ${fmt(best.mean)} mg/kg`, { direction: "top" })
          .addTo(map);
        bounds.push([site.lat, site.lng]);
      }

      // Layer 2: the farmer's plots (model score)
      for (const p of plots) {
        if (p.lat == null || p.lng == null) continue;
        const has = p.heavy_metal_score != null;
        const pct = has ? Math.round(p.heavy_metal_score! * 100) : null;
        const sev = has ? metalSeverity(p.heavy_metal_score!) : null;
        const color = sev ? SEVERITY_STYLE[sev].color : "#9aa39c";
        L.circleMarker([p.lat, p.lng], {
          radius: 9, color: "#1d3b29", weight: 2, dashArray: has ? undefined : "3 3",
          fillColor: color, fillOpacity: has ? 0.9 : 0.25,
        })
          .bindPopup(popupHtml({
            kind: "farm",
            title: p.land_name_bn || "Your plot",
            subtitle: "Model risk score, not a soil test",
            rows: has
              ? [
                  { label: "Risk score", value: `${pct} / 100`, tone: sev === "low" ? "good" : sev === "moderate" ? "warn" : "bad" },
                  { label: "Severity", value: SEVERITY_STYLE[sev!].label },
                  { label: "Likely metal", value: p.metal_type ? METAL_NAME[p.metal_type] ?? p.metal_type : "Not identified" },
                ]
              : [{ label: "Risk score", value: "No scan yet" }],
            note: has
              ? "Built from zone records, survey answers and verified reports. A laboratory soil test is the only way to confirm."
              : "Scan a leaf from this plot to get a score.",
          }), { maxWidth: 280 })
          .addTo(map);
      }

      if (nearestKm != null && nearestKm <= FIT_BOTH_KM && bounds.length) {
        map.fitBounds([...bounds, [centerLat, centerLng]], { padding: [30, 30], maxZoom: 13 });
      }
      if (!cancelled) setLoaded(true);
    })();

    return () => {
      cancelled = true;
      if (mapInstance.current) { mapInstance.current.remove(); mapInstance.current = null; }
    };
    // basemap is handled by its own effect so a toggle does not rebuild the layers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plots, centerLat, centerLng, metal, sites, nearestKm]);

  useEffect(() => {
    const L = (window as unknown as { L?: LeafletLib }).L;
    const map = mapInstance.current;
    if (!L || !map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current = L.tileLayer(BASEMAPS[basemap].url, tileOptions(basemap)).addTo(map);
    tileRef.current.bringToBack();
  }, [basemap]);

  function showStudySites() {
    const map = mapInstance.current;
    if (!map || !sites.length) return;
    map.fitBounds(sites.map((s) => [s.lat, s.lng]), { padding: [40, 40], maxZoom: 12 });
  }
  function showFarm() {
    mapInstance.current?.setView([centerLat, centerLng], 12);
  }

  return (
    <div className="card overflow-hidden p-0">
      <div className="border-b border-[var(--line)] px-5 py-4">
        <h3 className="m-0 text-[15px] font-semibold">{hasPlots ? "Heavy metals: published soil measurements and your plots" : "Heavy metals: published soil measurements"}</h3>
        <p className="m-0 mt-1 text-xs text-[var(--ink-3)]">
          Coloured circles are measured soil means from published studies near Dhaka, compared with the {PRIMARY_LIMITS.name}.{hasPlots && " Outlined dots are your plots with the model risk score."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Metal" className="inline-flex overflow-hidden rounded-md border border-[var(--line)]">
            {FILTER_METALS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={metal === m}
                onClick={() => setMetal(m)}
                className="min-h-[36px] px-3 text-xs font-semibold"
                style={{ background: metal === m ? "var(--ink)" : "transparent", color: metal === m ? "#fff" : "var(--ink-2)" }}
              >
                {METAL_NAME[m]}
              </button>
            ))}
          </div>
          <BasemapToggle value={basemap} onChange={setBasemap} />
          {nearestKm != null && nearestKm > FIT_BOTH_KM && (
            <>
              <button type="button" className="btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }} onClick={showStudySites}>Study sites</button>
              <button type="button" className="btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }} onClick={showFarm}>My farm</button>
            </>
          )}
        </div>
      </div>

      <div ref={mapRef} className="w-full bg-[var(--surface-2)]" style={{ height: "clamp(300px, 42vh, 440px)", minHeight: 300 }} aria-label="Heavy metal map" role="region" />

      <div className={`grid gap-3 border-t border-[var(--line)] px-5 py-3 text-xs text-[var(--ink-2)] ${hasPlots ? "sm:grid-cols-2" : ""}`}>
        <div>
          <p className="m-0 mb-1.5 font-semibold">Published measurement, {METAL_NAME[metal].toLowerCase()} (circle size grows with the ratio)</p>
          <ul className="m-0 grid list-none gap-1 p-0">
            {Object.values(EXCEEDANCE_CLASS).map((c) => (
              <li key={c.label} className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: c.color }} />
                {c.label} ({PRIMARY_LIMITS.values[metal]} mg/kg)
              </li>
            ))}
          </ul>
        </div>
        {hasPlots && <div>
          <p className="m-0 mb-1.5 font-semibold">Your plots, model risk score</p>
          <ul className="m-0 grid list-none gap-1 p-0">
            {(Object.keys(SEVERITY_STYLE) as MetalSeverity[]).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: SEVERITY_STYLE[k].color, boxShadow: "0 0 0 1.5px #1d3b29" }} />
                {SEVERITY_STYLE[k].label}
              </li>
            ))}
            <li className="flex items-center gap-2">
              <span aria-hidden className="h-3 w-3 rounded-full" style={{ border: "1.5px dashed #1d3b29" }} />
              No scan yet
            </li>
          </ul>
        </div>}
      </div>

      <div className="border-t border-[var(--line)] px-5 py-3 text-xs text-[var(--ink-3)]">
        {nearestKm != null && nearestKm > FIT_BOTH_KM && (
          <p className="m-0 mb-1">The nearest published study site is {Math.round(nearestKm)} km from your farm, so the map opens on your farm. Use Study sites to see them.</p>
        )}
        {plots.length > 0 && scored.length === 0 && (
          <p className="m-0 mb-1">None of your plots has a heavy metal score yet. Scan a leaf to get one.</p>
        )}
        <p className="m-0">
          Sources and raw values are on the <a href="/data" className="underline">Data page</a>. How the score is built is on the <a href="/research" className="underline">Research page</a>.
          {!loaded && " Loading map."}
        </p>
      </div>
    </div>
  );
}
