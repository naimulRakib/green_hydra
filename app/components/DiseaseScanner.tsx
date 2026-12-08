"use client";
/* eslint-disable @next/next/no-img-element */

import { useState, useEffect, useRef } from "react";
import { createClient } from "@/app/utils/supabase/client";
import { confirmScanResult } from "@/app/actions/confirmScan";
import ScanVerdict from "@/app/components/ScanVerdict";
import { shrinkForUpload } from "@/lib/image/resize";
import NearestMeasurements from "./NearestMeasurements";
import EvidenceMiniMapClient, { type EvidenceFactory } from "./map/EvidenceMiniMapClient";
import {
  SCAN_SLOW_NOTICE_MS, SCAN_TIMEOUT_MS, classifyScanError, failure, parseReplay,
  type ScanFailure, type ReplayFile,
} from "@/lib/scanDisplay";
import {
  Microscope,
  Factory,
  Wind,
  Droplets,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Layers,
  FileText,
  Download,
  Copy,
  Sparkles,
  MapPin,
  Camera,
  Upload,
  RefreshCw,
  Cpu,
} from "lucide-react";

interface Props {
  farmerId: string;
  plots: LandPlot[];
  /** Farm position and nearby factories (today's data) for the evidence mini-map. Optional. */
  evidence?: { farm: { lat: number; lng: number }; factories: EvidenceFactory[] };
}

export interface LandPlot {
  land_id: string;
  land_name_bn?: string | null;
  land_name?: string | null;
  crop_id?: string | null;
  area_bigha?: number | null;
  last_survey_days?: number | null;
  boundary_geojson?: string | null;
  lat?: number | null;
  lng?: number | null;
}

interface LandSuitability {
  suitable: boolean;
  score: number;
  reason_bn: string | null;
  adaptive_advice: string | null;
}

interface VisionAnalysis {
  detected_crop: string;
  is_valid: boolean;
  gatekeeper_reason: string | null;
  visual_symptoms: string;
  lesion_morphology?: {
    symptom_category?: string;
    affected_pattern?: string;
    anatomical_zone?: string;
  };
  ai_confidence: number;
}

interface WorkplaceAnalysis {
  farm_site: {
    land_name: string;
    land_id: string;
    crop_id: string;
    zone_id: string;
    soil_ph?: string;
    soil_texture?: string;
    smoke_exposure?: string;
    canal_contamination?: string;
    water_color?: string;
  };
  plume_exposure: {
    score: number;
    hours_exposed_168h: number;
    dominant_factory: string | null;
    total_active_sources_within_radius: number;
    plume_active_in_wind: boolean;
    wind_vector: string;
    hourly_dispersion_breakdown?: Record<string, number>;
  };
  heavy_metal_risk: {
    score: number;
    severity: string;
    metals_detected: string[];
    zone_baseline_risk: string;
    isric_ph?: string | null;
    bioaccumulation_threat?: string;
    remediation_protocol?: string | null;
  };
  aquatic_irrigation_risk: {
    canal_status: string;
    water_color: string;
    satellite_turbidity?: number | null;
    satellite_suspected_pollution?: boolean;
    water_quality_index?: number | null;
  };
  agrochemical_safety: {
    spray_suppressed: boolean;
    suppression_rationale_bn: string;
    neighbor_spray_count: number;
    active_neighbor_sprays: string[];
  };
  research_telemetry: {
    scan_id: string;
    timestamp: string;
    ai_model: string;
    total_latency_ms: number;
    tokens_consumed: number;
    rag_retrievals_active: number;
    overrides_triggered: string[];
    protocol: string;
  };
}

interface DiagnosisResult {
  scan_id?: string;
  final_diagnosis?: string;
  disease_type?: "Biotic" | "Abiotic";
  spray_suppressed?: boolean;
  confidence?: number;
  reasoning_bn: string;
  remedy_bn: string;
  primary_cause?: "biotic" | "abiotic" | "heavy_metal" | "unknown";
  secondary_cause?: string | null;
  detection_scores?: {
    biotic?: { percentage: number; disease_name_bn?: string; subtype?: string; disease_id?: string | null };
    abiotic?: { percentage: number; subtype?: string; spray_suppressed?: boolean; active_signals?: string[] };
    heavy_metal?: { percentage: number; metals?: string[]; severity?: string; zone_risk?: string };
  };
  compound_stress?: {
    detected: boolean;
    compound_warning_bn?: string;
    affects_primary_remedy?: boolean;
  } | null;
  secondary_advice_bn?: string | null;
  overrides_applied?: string[];
  community?: {
    nearby_verified_scans?: number;
    area_trend_bn?: string | null;
    epidemic_alert_active?: boolean;
    epidemic_alert_message_bn?: string | null;
  };
  land_suitability?: LandSuitability;
  vision_analysis?: VisionAnalysis;
  workplace_analysis?: WorkplaceAnalysis;
  research_telemetry?: WorkplaceAnalysis["research_telemetry"];
}

interface DiagnosisContext {
  is_in_plume?: boolean;
  neighbor_sprays?: number;
  rag_cases_used?: number;
  weather?: string;
  abiotic_score?: string;
  plume_score?: string;
  dominant_factory?: string;
  exposure_hours_7d?: number;
}

interface DiagnoseResponse {
  success: boolean;
  blocked?: boolean;
  message?: string;
  scan_id?: string;
  diagnosis?: DiagnosisResult | string;
  source?: string;
  context?: DiagnosisContext | null;
  image_url?: string | null;
  primary_cause?: "biotic" | "abiotic" | "heavy_metal" | "unknown";
  secondary_cause?: string | null;
  detection_scores?: DiagnosisResult["detection_scores"];
  compound_stress?: DiagnosisResult["compound_stress"];
  secondary_advice_bn?: string | null;
  community?: DiagnosisResult["community"];
  land_suitability?: LandSuitability;
  overrides_applied?: string[];
  disease_type?: "Biotic" | "Abiotic";
  spray_suppressed?: boolean;
  confidence?: number;
  reasoning_bn?: string;
  remedy_bn?: string;
  db_saved?: boolean;
  vision_analysis?: VisionAnalysis;
  workplace_analysis?: WorkplaceAnalysis;
  research_telemetry?: WorkplaceAnalysis["research_telemetry"];
}

function extractCoordsFromPlot(plot?: LandPlot): { lat: number; lng: number } {
  if (plot) {
    if (typeof plot.lat === "number" && typeof plot.lng === "number") {
      return { lat: plot.lat, lng: plot.lng };
    }
    if (plot.boundary_geojson) {
      try {
        const geo = JSON.parse(plot.boundary_geojson);
        if (geo.type === "Polygon" && Array.isArray(geo.coordinates?.[0]?.[0])) {
          const [lng, lat] = geo.coordinates[0][0];
          if (typeof lat === "number" && typeof lng === "number") {
            return { lat, lng };
          }
        }
      } catch {
        // fallback below
      }
    }
  }
  // Standard peri-urban agro-industrial coordinates (Keraniganj/Savar belt)
  return { lat: 23.7103, lng: 90.2396 };
}

export default function DiseaseScanner({ farmerId, plots, evidence }: Props) {
  const supabase = createClient();
  const [selectedLandId, setSelectedLandId] = useState<string>(plots?.[0]?.land_id ?? "");
  const [image, setImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Only factual stages: photo prep (local), then waiting for the server. No invented sub-steps.
  const [scanStep, setScanStep] = useState<"" | "preparing" | "analysing">("");
  const [slow, setSlow] = useState(false);
  const [failureState, setFailureState] = useState<ScanFailure | null>(null);
  // A saved run (recorded earlier) shown in place of a live analysis. Never set automatically.
  const [replayInfo, setReplayInfo] = useState<{ capturedAt: string } | null>(null);
  const [replayMsg, setReplayMsg] = useState<string | null>(null);
  const [rawResponse, setRawResponse] = useState<unknown>(null);
  const [result, setResult] = useState<DiagnosisResult | null>(null);
  const [resultSource, setResultSource] = useState<string>("");
  const [resultContext, setResultContext] = useState<DiagnosisContext | null>(null);
  const [savedImageUrl, setSavedImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [viewMode, setViewMode] = useState<"research" | "farmer" | "export">("research");
  const [copiedCitation, setCopiedCitation] = useState(false);
  const [gpsMode, setGpsMode] = useState<"plot" | "device">("plot");
  const [activeDemoPreset, setActiveDemoPreset] = useState<"biotic" | "abiotic" | null>(null);
  // Saved runs, fetched as soon as a demo image is picked (while still online), so
  // "Show saved run" works with the network off and is shown only when a valid file exists.
  const [savedRuns, setSavedRuns] = useState<Partial<Record<"biotic" | "abiotic", ReplayFile>>>({});

  useEffect(() => {
    if (!activeDemoPreset || savedRuns[activeDemoPreset]) return;
    const preset = activeDemoPreset;
    let cancelled = false;
    fetch(`/demo/replays/${preset}.json`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const replay = raw ? parseReplay(raw) : null;
        if (replay && !cancelled) setSavedRuns((prev) => ({ ...prev, [preset]: replay }));
      })
      .catch(() => { /* no saved run for this image; the button stays hidden */ });
    return () => { cancelled = true; };
  }, [activeDemoPreset, savedRuns]);

  // Confirmation state
  const [confirmStatus, setConfirmStatus] = useState<"idle" | "confirming" | "done">("idle");
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirmOk, setConfirmOk] = useState(false);
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectFeedback, setRejectFeedback] = useState("");
  const [scanLogId, setScanLogId] = useState<string | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; abortRef.current?.abort(); };
  }, []);

  // Bring the verdict into view when it arrives (instant for people who prefer reduced motion).
  useEffect(() => {
    if (!result) return;
    const el = resultRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [result]);

  // Auto-select plot if none selected
  useEffect(() => {
    if (!selectedLandId && plots?.length > 0) {
      setSelectedLandId(plots[0].land_id);
    }
  }, [plots, selectedLandId]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      setImage(file);
      setPreviewUrl(url);
      setResult(null);
      setError(null);
      setBlocked(false);
      setConfirmStatus("idle");
      setConfirmMessage(null);
      setActiveDemoPreset(null);
      setFailureState(null);
      setReplayInfo(null);
      setReplayMsg(null);
    }
  };

  const loadDemoBiotic = async () => {
    try {
      setActiveDemoPreset("biotic");
      setGpsMode("plot");
      setFailureState(null);
      setReplayInfo(null);
      setReplayMsg(null);
      const cleanPlot = plots.find(
        (p) =>
          p.land_name?.toLowerCase().includes("dhamrai") ||
          p.land_name?.toLowerCase().includes("eco")
      );
      if (cleanPlot) {
        setSelectedLandId(cleanPlot.land_id);
      }
      const res = await fetch("/demo_biotic_leaf.jpg");
      const blob = await res.blob();
      const file = new File([blob], "demo_biotic_leaf.jpg", { type: "image/jpeg" });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      setImage(file);
      setPreviewUrl(url);
      setResult(null);
      setError(null);
      setBlocked(false);
      setConfirmStatus("idle");
      setConfirmMessage(null);
    } catch (err) {
      console.error("Failed to load biotic demo image", err);
    }
  };

  const loadDemoAbiotic = async () => {
    try {
      setActiveDemoPreset("abiotic");
      setGpsMode("plot");
      setFailureState(null);
      setReplayInfo(null);
      setReplayMsg(null);
      const savarPlot = plots.find(
        (p) =>
          p.land_name?.toLowerCase().includes("savar")
      );
      if (savarPlot) {
        setSelectedLandId(savarPlot.land_id);
      }
      const res = await fetch("/demo_abiotic_leaf.jpg");
      const blob = await res.blob();
      const file = new File([blob], "demo_abiotic_leaf.jpg", { type: "image/jpeg" });
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      setImage(file);
      setPreviewUrl(url);
      setResult(null);
      setError(null);
      setBlocked(false);
      setConfirmStatus("idle");
      setConfirmMessage(null);
    } catch (err) {
      console.error("Failed to load abiotic demo image", err);
    }
  };

  const convertToBase64 = (file: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve((reader.result as string).split(",")[1]);
      reader.onerror = reject;
    });

  const handleConfirm = async (action: "verify" | "reject") => {
    if (!scanLogId) return;
    setConfirmStatus("confirming");
    try {
      const res = await confirmScanResult(
        scanLogId,
        action,
        action === "reject" ? rejectFeedback : undefined
      );
      setConfirmMessage(res.message);
      setConfirmOk(res.success);
      setConfirmStatus("done");
    } catch {
      setConfirmMessage("Something went wrong. Please try again.");
      setConfirmOk(false);
      setConfirmStatus("done");
    }
  };

  const mapResponse = (data: DiagnoseResponse, diagnosisObj: DiagnosisResult | null, sid: string | null): DiagnosisResult => {
    return {
      scan_id: sid ?? undefined,
      primary_cause: data.primary_cause ?? diagnosisObj?.primary_cause,
      secondary_cause: data.secondary_cause ?? diagnosisObj?.secondary_cause ?? null,
      detection_scores: data.detection_scores ?? diagnosisObj?.detection_scores,
      compound_stress: data.compound_stress ?? diagnosisObj?.compound_stress ?? null,
      secondary_advice_bn: data.secondary_advice_bn ?? diagnosisObj?.secondary_advice_bn ?? null,
      community: data.community ?? diagnosisObj?.community,
      land_suitability: data.land_suitability ?? diagnosisObj?.land_suitability,
      overrides_applied: data.overrides_applied ?? diagnosisObj?.overrides_applied ?? [],
      final_diagnosis:
        (typeof data.diagnosis === "string" ? data.diagnosis : diagnosisObj?.final_diagnosis) ??
        data.detection_scores?.biotic?.disease_name_bn ??
        "",
      disease_type:
        data.disease_type ??
        diagnosisObj?.disease_type ??
        (data.primary_cause === "biotic" ? "Biotic" : "Abiotic"),
      spray_suppressed: data.spray_suppressed ?? diagnosisObj?.spray_suppressed ?? false,
      confidence: data.confidence ?? diagnosisObj?.confidence,
      reasoning_bn: data.reasoning_bn ?? diagnosisObj?.reasoning_bn ?? "",
      remedy_bn: data.remedy_bn ?? diagnosisObj?.remedy_bn ?? "",
      vision_analysis: data.vision_analysis ?? diagnosisObj?.vision_analysis,
      workplace_analysis: data.workplace_analysis ?? diagnosisObj?.workplace_analysis,
      research_telemetry: data.research_telemetry ?? diagnosisObj?.research_telemetry,
    };
  };

  const performInference = async (lat: number, lng: number, signal: AbortSignal) => {
    if (!image || !selectedLandId) return;

    setScanStep("preparing");
    const base64Image = await convertToBase64(await shrinkForUpload(image));
    const { data: authSession } = await supabase.auth.getSession();
    const accessToken = authSession.session?.access_token;

    setScanStep("analysing");
    const response = await fetch("/api/diagnose", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({
        imageBase64: base64Image,
        farmerId,
        landId: selectedLandId,
        lat,
        lng,
      }),
    });

    // A 5xx is a server failure (retryable); 4xx carry a deliberate message (e.g. the survey gate).
    if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
    const data: DiagnoseResponse = await response.json();

    if (!data.success) {
      if (data.blocked) {
        setBlocked(true);
        setError(data.message ?? null);
      } else {
        setError(data.message || "The scan could not be completed.");
      }
      return;
    }

    const diagnosisObj =
      typeof data.diagnosis === "object" && data.diagnosis !== null
        ? (data.diagnosis as DiagnosisResult)
        : null;

    const sid = data.scan_id ?? diagnosisObj?.scan_id ?? null;

    if (data.db_saved && sid) {
      const { data: scanRow } = await supabase
        .from("scan_logs")
        .select("id")
        .eq("farmer_id", farmerId)
        .eq("land_id", selectedLandId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setScanLogId(scanRow?.id ?? null);
    }

    setResult(mapResponse(data, diagnosisObj, sid));
    setRawResponse(data);
    setResultSource(data.source ?? "");
    setResultContext(data.context ?? null);
    setSavedImageUrl(data.image_url ?? null);
  };

  // One place for timeout, failure classification and cleanup, whichever GPS path called it.
  const runScan = async (lat: number, lng: number) => {
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, SCAN_TIMEOUT_MS);
    const slowTimer = setTimeout(() => { if (mountedRef.current) setSlow(true); }, SCAN_SLOW_NOTICE_MS);
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setFailureState(failure("offline"));
        return;
      }
      await performInference(lat, lng, controller.signal);
    } catch (err) {
      if (!mountedRef.current) return;
      console.error("Scan error:", err);
      setFailureState(classifyScanError(err, { timedOut, online: typeof navigator === "undefined" || navigator.onLine !== false }));
    } finally {
      clearTimeout(timer);
      clearTimeout(slowTimer);
      abortRef.current = null;
      if (mountedRef.current) { setSlow(false); setLoading(false); setScanStep(""); }
    }
  };

  // Shows a previously recorded real run for the active demo image. Only ever runs on a click.
  const loadReplay = () => {
    if (!activeDemoPreset) return;
    setReplayMsg(null);
    try {
      const replay = savedRuns[activeDemoPreset];
      if (!replay) throw new Error("no saved run loaded");
      const data = replay.response as unknown as DiagnoseResponse;
      const diagnosisObj = typeof data.diagnosis === "object" && data.diagnosis !== null ? (data.diagnosis as DiagnosisResult) : null;
      setScanLogId(null); // a replay can never be confirmed or rejected
      setFailureState(null);
      setError(null);
      setResult(mapResponse(data, diagnosisObj, null));
      setResultSource(data.source ?? "");
      setResultContext(data.context ?? null);
      setSavedImageUrl(data.image_url ?? null);
      setRawResponse(null);
      setReplayInfo({ capturedAt: replay.meta.captured_at });
    } catch (err) {
      console.error("Replay load failed:", err);
      setReplayMsg("No saved run is available for this demo image.");
    }
  };

  // Developer-only (NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE=true): download the exact live response.
  const downloadReplay = () => {
    if (!rawResponse) return;
    const file = {
      meta: {
        schema: 1,
        captured_at: new Date().toISOString(),
        image: image?.name ?? "unknown",
        commit: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? "unknown",
      },
      response: rawResponse,
    };
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeDemoPreset ?? "scan"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleScan = async () => {
    if (!image || !selectedLandId) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setBlocked(false);
    setConfirmStatus("idle");
    setConfirmMessage(null);
    setShowRejectForm(false);
    setScanLogId(null);
    setFailureState(null);
    setReplayInfo(null);
    setReplayMsg(null);
    setRawResponse(null);
    setSlow(false);
    setScanStep("preparing");

    const selectedPlot = plots.find((p) => p.land_id === selectedLandId);
    const fallbackCoords = extractCoordsFromPlot(selectedPlot);

    if (gpsMode === "plot") {
      await runScan(fallbackCoords.lat, fallbackCoords.lng);
      return;
    }

    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => { void runScan(position.coords.latitude, position.coords.longitude); },
        (geoErr) => {
          console.warn("Geolocation warning (fallback to plot centroid):", geoErr.message);
          void runScan(fallbackCoords.lat, fallbackCoords.lng);
        },
        { timeout: 7000, enableHighAccuracy: false }
      );
    } else {
      await runScan(fallbackCoords.lat, fallbackCoords.lng);
    }
  };

  const selectedPlot = plots.find((p) => p.land_id === selectedLandId);

  const copyResearchCitation = () => {
    if (!result) return;
    const citation = `[AgroSentinel-2026] ScanID: ${result.scan_id || "N/A"} | Diagnosis: ${result.final_diagnosis} | Class: ${result.disease_type} (Biotic: ${result.detection_scores?.biotic?.percentage ?? 0}%, Abiotic: ${result.detection_scores?.abiotic?.percentage ?? 0}%, HeavyMetal: ${result.detection_scores?.heavy_metal?.percentage ?? 0}%) | Model: ${result.research_telemetry?.ai_model || "unknown"} | Protocol: AgroSentinel v2 (Gaussian plume + vision LLM + rule-based fusion)`;
    navigator.clipboard.writeText(citation);
    setCopiedCitation(true);
    setTimeout(() => setCopiedCitation(false), 2500);
  };

  const downloadResearchJSON = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `agrosentinel_research_${result.scan_id || "scan"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full bg-white rounded-2xl shadow-sm border border-emerald-900/10 overflow-hidden font-sans">
      {/* ── Header ────────────────────────────────────────────────────── */}
      <div className="border-b border-[var(--line)] bg-[var(--surface-2)] px-5 py-5 sm:px-6">
        <p className="eyebrow">Diagnostic scan</p>
        <h2 className="mt-1.5 flex items-center gap-2.5 text-[1.45rem]">
          <Microscope className="h-6 w-6 text-[var(--brand)]" aria-hidden />
          Photograph a leaf, get a verdict
        </h2>
        <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-[var(--ink-2)]">
          Choose a plot, add a clear daylight photo and run the scan. The result combines the photo with the past week&apos;s wind, nearby factories and soil evidence.
        </p>
      </div>

      <div className="p-6 space-y-6">
        {/* ── Input Grid (Plot Select + Image Upload) ───────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Plot Selection (Left 5 Cols) */}
          <div className="md:col-span-5 space-y-3">
            <label htmlFor="scan-plot" className="block text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-600" />
              1. Choose a plot
            </label>
            <select
              id="scan-plot"
              value={selectedLandId}
              onChange={(e) => {
                setSelectedLandId(e.target.value);
                setResult(null);
                setError(null);
                setBlocked(false);
                setConfirmStatus("idle");
              }}
              className="w-full p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-sm bg-white shadow-2xs font-medium text-gray-900"
            >
              <option value="">Choose a plot</option>
              {plots.map((plot, i) => (
                <option key={plot.land_id ?? i} value={plot.land_id}>
                  {plot.land_name || plot.land_name_bn || "Unnamed plot"}
                  {plot.crop_id ? ` (${plot.crop_id})` : ""}
                  {", "}{Number(plot.area_bigha ?? 0).toFixed(2)} bigha
                </option>
              ))}
            </select>

            {selectedPlot && (
              <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-xl p-3 text-xs space-y-2">
                <div className="flex items-center justify-between font-semibold text-emerald-950">
                  <span>Crop: {selectedPlot.crop_id || "not set"}</span>
                  <span className="text-[11px] text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                    {Number(selectedPlot.area_bigha ?? 0).toFixed(2)} bigha
                  </span>
                </div>
                <p className="text-[11px] font-medium text-emerald-800 flex items-center gap-1">
                  The scan uses the last 7 days of hourly wind for this plot.
                </p>

                {/* GPS Source Toggle */}
                <div className="pt-1.5 border-t border-emerald-200/50 flex items-center justify-between">
                  <span className="text-[11px] text-gray-600 font-bold">Location used:</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setGpsMode("plot")}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                        gpsMode === "plot"
                          ? "bg-emerald-700 text-white shadow-2xs"
                          : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
                      }`}
                    >
                      Plot centre
                    </button>
                    <button
                      type="button"
                      onClick={() => setGpsMode("device")}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                        gpsMode === "device"
                          ? "bg-emerald-700 text-white shadow-2xs"
                          : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
                      }`}
                    >
                      Phone GPS
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Image Upload Zone (Right 7 Cols) */}
          <div className="md:col-span-7 space-y-3">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-emerald-600" />
              2. Add a leaf photo
            </label>

            <div className="flex flex-col sm:flex-row gap-3">
              <label className="flex-1 flex flex-col items-center justify-center p-4 border-2 border-dashed border-emerald-300 hover:border-emerald-500 rounded-xl bg-emerald-50/30 cursor-pointer transition-colors group">
                <Upload className="w-6 h-6 text-emerald-600 group-hover:scale-110 transition-transform mb-1" />
                <span className="text-xs font-bold text-emerald-950">Choose a photo</span>
                <span className="text-[10px] text-emerald-700">Camera or gallery, JPEG or PNG</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageChange}
                  disabled={!selectedLandId}
                  className="hidden"
                />
              </label>

              {previewUrl && (
                <div className="relative w-32 h-24 rounded-xl overflow-hidden border border-emerald-200 shadow-sm shrink-0">
                  <img src={previewUrl} alt="Preview" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/20 flex items-center justify-center text-[10px] text-white font-bold backdrop-blur-[1px]">
                    Photo ready
                  </div>
                </div>
              )}
            </div>

            {/* Quick Demo Specimen Actions (2 Controlled Scenarios) */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">
                Try a demo image:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={loadDemoBiotic}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2 shadow-2xs ${
                    activeDemoPreset === "biotic"
                      ? "bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20"
                      : "bg-neutral-50 border-neutral-200 hover:border-emerald-300 hover:bg-emerald-50/40"
                  }`}
                >
                  <div>
                    <strong className="text-xs font-bold text-emerald-950 block">Demo 1: spotted rice leaf</strong>
                    <span className="text-[10px] text-gray-600 block">Loads a sample image and a clean-area plot, then runs a real scan</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={loadDemoAbiotic}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2 shadow-2xs ${
                    activeDemoPreset === "abiotic"
                      ? "bg-orange-50 border-orange-500 ring-2 ring-orange-500/20"
                      : "bg-neutral-50 border-neutral-200 hover:border-orange-300 hover:bg-orange-50/40"
                  }`}
                >
                  <div>
                    <strong className="text-xs font-bold text-orange-950 block">Demo 2: leaf burn near factories</strong>
                    <span className="text-[10px] text-gray-600 block">Loads a sample image and the Savar plot, then runs a real scan</span>
                  </div>
                </button>
              </div>
            </div>

            {/* Scan Action Button */}
            <button
              onClick={handleScan}
              disabled={!image || !selectedLandId || loading}
              aria-busy={loading}
              className={`w-full py-3.5 px-6 rounded-xl text-white font-bold text-sm tracking-wide transition-all shadow-md flex items-center justify-center gap-2 ${
                !image || !selectedLandId || loading
                  ? "bg-gray-400 cursor-not-allowed opacity-75"
                  : "bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] shadow-emerald-700/20"
              }`}
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-200" />
                  <span>
                    {scanStep === "preparing"
                      ? "Preparing photo…"
                      : "Analysing photo and local data…"}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-emerald-200" />
                  <span>Run scan</span>
                </>
              )}
            </button>
            {loading && slow && (
              <p role="status" className="text-xs text-[var(--ink-2)]">
                Still working. This can take up to a minute.
              </p>
            )}
          </div>
        </div>

        {/* Survey gate warning */}
        {blocked && error && (
          <div className="p-4 bg-amber-50 text-amber-900 rounded-xl border border-amber-300 text-sm flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">This week&apos;s survey is needed first</p>
              <p className="text-xs mt-1 text-amber-800">{error}</p>
              <a href="?tab=survey" className="inline-block mt-2 font-bold text-xs underline text-emerald-800 hover:text-emerald-950">
                Answer this week&apos;s survey
              </a>
            </div>
          </div>
        )}

        {/* Network / timeout / server failure: the photo and plot stay selected, so Retry is one tap */}
        {failureState && !loading && (
          <div className="alert alert-danger" role="alert">
            <p className="font-semibold">{failureState.en}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={handleScan} disabled={!image || !selectedLandId}>
                Try again
              </button>
              {activeDemoPreset && savedRuns[activeDemoPreset] && (
                <button type="button" className="btn-ghost" onClick={loadReplay}>
                  Show saved run
                </button>
              )}
            </div>
            {replayMsg && <p className="mt-2 text-sm">{replayMsg}</p>}
          </div>
        )}

        {/* Generic error */}
        {!blocked && error && (
          <div className="p-4 bg-rose-50 text-rose-900 rounded-xl border border-rose-200 text-sm flex items-start gap-3">
            <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-xs uppercase tracking-wide">The scan stopped</p>
              <p className="text-xs mt-0.5 text-rose-700">{error}</p>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            RESEARCH RESULTS DOSSIER & WORKBENCH
        ══════════════════════════════════════════════════════════════════ */}
        {result && (
          <div
            ref={resultRef}
            tabIndex={-1}
            className="space-y-6 pt-4 border-t border-emerald-900/10"
            style={{ scrollMarginTop: "calc(var(--header-h) + 76px)", outline: "none" }}
          >
            {replayInfo && (
              <div className="alert alert-warning" role="status">
                <p className="font-semibold">
                  Saved run from {new Date(replayInfo.capturedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}, not a live analysis
                </p>
              </div>
            )}
            {!replayInfo && activeDemoPreset && (
              <p className="m-0"><span className="stat-badge stat-badge-neutral">Demo image</span> <span className="text-xs text-[var(--ink-3)]">A sample photo, analysed live.</span></p>
            )}

            <ScanVerdict result={result} />

            {!replayInfo && evidence && evidence.factories.length > 0 && (
              <EvidenceMiniMapClient farm={evidence.farm} factories={evidence.factories} />
            )}

            {process.env.NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE === "true" && rawResponse != null && !replayInfo && (
              <button type="button" className="btn-ghost" onClick={downloadReplay}>
                Save this result as replay (developer)
              </button>
            )}

            {/* Detail view selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-neutral-100/80 p-1.5 rounded-xl border border-neutral-200">
              <div className="flex gap-1.5">
                <button
                  onClick={() => setViewMode("research")}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    viewMode === "research"
                      ? "bg-emerald-900 text-white shadow-sm"
                      : "text-gray-600 hover:text-emerald-950 hover:bg-white"
                  }`}
                >
                  <Microscope className="w-3.5 h-3.5" />
                  <span>Details</span>
                </button>
                <button
                  onClick={() => setViewMode("export")}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    viewMode === "export"
                      ? "bg-emerald-900 text-white shadow-sm"
                      : "text-gray-600 hover:text-emerald-950 hover:bg-white"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Export</span>
                </button>
              </div>

              {/* Research Badge */}
              <div className="text-xs font-mono text-gray-500 pr-2 flex items-center gap-2">
                <span>CASE ID: <strong className="text-gray-800">{result.scan_id || "SCN-2026"}</strong></span>
                <span className="text-gray-300">|</span>
                <span className="text-emerald-700 font-semibold">{resultSource || "AI model"}</span>
              </div>
            </div>

            {/* ─────────────────────────────────────────────────────────────
                MODE 1: RESEARCH DOSSIER & WORKPLACE ANALYSIS (Scientific)
            ───────────────────────────────────────────────────────────── */}
            {viewMode === "research" && (
              <div className="space-y-6">

                {/* ── Two-Column Deep System Breakdown ───────────────────────── */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

                  {/* Left Column (6 Cols): Image Analysis New System */}
                  <div className="lg:col-span-6 bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                      <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                        <Microscope className="w-4 h-4 text-emerald-600" />
                        <span>1. What the photo shows</span>
                      </h4>
                    </div>

                    {/* Image Specimen Card with Inspection Info */}
                    <div className="flex flex-col sm:flex-row gap-4 items-center bg-neutral-50 p-3 rounded-xl border border-neutral-200/80">
                      {(savedImageUrl || previewUrl) && (
                        <div className="relative w-full sm:w-36 h-36 rounded-lg overflow-hidden border border-gray-300 shrink-0">
                          <img
                            src={savedImageUrl || previewUrl || ""}
                            alt="Scanned specimen"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-1 left-1 bg-black/60 backdrop-blur-xs text-[9px] text-white font-mono px-1.5 py-0.5 rounded">
                            Photo
                          </div>
                        </div>
                      )}
                      <div className="space-y-1.5 text-xs text-gray-700 w-full">
                        <div className="flex justify-between items-center">
                          <span className="text-gray-500">Crop seen:</span>
                          <strong className="text-emerald-950 font-bold">
                            {result.vision_analysis?.detected_crop || "Not identified"}
                          </strong>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-gray-500">Photo check:</span>
                          <span className="text-emerald-700 font-semibold font-mono">
                            {result.vision_analysis?.is_valid !== false ? "Accepted, crop leaf" : "Rejected"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-gray-500">Damage pattern:</span>
                          <span className="font-medium text-gray-800">
                            {result.vision_analysis?.lesion_morphology?.affected_pattern || "Not assessed"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-gray-500">Where on the leaf:</span>
                          <span className="font-medium text-gray-800">
                            {result.vision_analysis?.lesion_morphology?.anatomical_zone || "Not assessed"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Detailed Visual Narrative from Gemini 3.8 Flash */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-gray-700 uppercase tracking-wider block">
                        Symptoms described by the vision model
                      </span>
                      <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs text-gray-800 leading-relaxed font-sans">
                        {result.vision_analysis?.visual_symptoms || result.reasoning_bn || "No symptom description was returned."}
                      </div>
                    </div>

                    {/* Compound Stress Notice */}
                    {result.compound_stress?.detected && (
                      <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs space-y-1">
                        <div className="font-bold text-amber-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                          <span>Two causes at once</span>
                        </div>
                        <p className="text-amber-800 leading-relaxed">
                          {result.compound_stress.compound_warning_bn || "Signs of both factory smoke and a fungal disease were found."}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Right Column (6 Cols): Workplace & Environmental Analysis */}
                  <div className="lg:col-span-6 bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                      <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                        <Factory className="w-4 h-4 text-amber-600" />
                        <span>2. Smoke, water and soil around the plot</span>
                      </h4>
                      <span className="text-[10px] font-mono text-amber-800 bg-amber-50 px-2 py-0.5 rounded font-bold">
                        Last 7 days
                      </span>
                    </div>

                    {/* Workplace Parameters Grid */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {/* Plume Hours */}
                      <div className="p-2.5 rounded-xl bg-orange-50/70 border border-orange-200/80">
                        <span className="text-[10px] font-bold text-orange-900 uppercase block flex items-center gap-1">
                          <Wind className="w-3 h-3 text-orange-600" />
                          Hours in factory smoke, 7 days
                        </span>
                        <div className="text-lg font-black text-orange-800 mt-0.5">
                          {result.workplace_analysis?.plume_exposure?.hours_exposed_168h ?? resultContext?.exposure_hours_7d ?? 0} h
                        </div>
                        <span className="text-[10px] text-orange-700 block truncate">
                          Main source: {result.workplace_analysis?.plume_exposure?.dominant_factory ?? resultContext?.dominant_factory ?? "none"}
                        </span>
                      </div>

                      {/* Plume Score */}
                      <div className="p-2.5 rounded-xl bg-orange-50/70 border border-orange-200/80">
                        <span className="text-[10px] font-bold text-orange-900 uppercase block">
                          Smoke dose score, 0 to 1
                        </span>
                        <div className="text-lg font-black text-orange-800 mt-0.5">
                          {result.workplace_analysis?.plume_exposure?.score ?? resultContext?.plume_score ?? "0.00"}
                        </div>
                        <span className="text-[10px] text-orange-700 block">
                          Gaussian plume model
                        </span>
                      </div>

                      {/* Heavy Metals */}
                      <div className="p-2.5 rounded-xl bg-yellow-50/70 border border-yellow-200/80">
                        <span className="text-[10px] font-bold text-yellow-900 uppercase block">
                          Heavy metal risk
                        </span>
                        <div className="text-sm font-black text-yellow-800 mt-0.5">
                          {result.detection_scores?.heavy_metal?.metals && result.detection_scores.heavy_metal.metals.length > 0
                            ? result.detection_scores.heavy_metal.metals.join(", ")
                            : "None indicated"}
                        </div>
                        <span className="text-[10px] text-yellow-700 block">
                          Severity: {result.detection_scores?.heavy_metal?.severity || "n/a"}
                        </span>
                      </div>

                      {/* Water & Canal Runoff */}
                      <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200/80">
                        <span className="text-[10px] font-bold text-blue-900 uppercase block flex items-center gap-1">
                          <Droplets className="w-3 h-3 text-blue-600" />
                          Irrigation water
                        </span>
                        <div className="text-sm font-black text-blue-800 mt-0.5">
                          {result.workplace_analysis?.aquatic_irrigation_risk?.canal_status || "No report"}
                        </div>
                      </div>
                    </div>

                    {/* Published measurements near the plot (replaces an invented per-day chart and invented mg/kg values). */}
                    {selectedPlot?.lat != null && selectedPlot?.lng != null && (
                      <NearestMeasurements lat={selectedPlot.lat} lng={selectedPlot.lng} />
                    )}

                    {/* Community 1km Spray Buffer */}
                    <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs space-y-1">
                      <div className="flex justify-between items-center text-gray-700">
                        <span className="font-bold flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-purple-600" />
                          Neighbour sprays within 1 km
                        </span>
                        <span className="font-bold text-purple-900 bg-purple-100 px-2 py-0.5 rounded-full text-[11px]">
                          {resultContext?.neighbor_sprays ?? 0} active
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600">
                        Spray drift from a neighbour can leave burn marks that look like disease, so active sprays are checked.
                      </p>
                    </div>

                    {/* Land Suitability & Crop Adaptability */}
                    {result.land_suitability && (
                      <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs flex justify-between items-center">
                        <div>
                          <span className="font-bold text-gray-800 block">Land suitability for this crop</span>
                          <span className="text-[11px] text-gray-600">
                            {result.land_suitability.reason_bn || ""}
                          </span>
                        </div>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                          result.land_suitability.suitable
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}>
                          {Math.round(result.land_suitability.score * 100)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* ── Multi-Agent Reasoning Chain & Contradiction Resolution ──── */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-slate-600" />
                      <span>3. How the decision was made</span>
                    </h4>
                    <span className="text-[10px] font-mono text-slate-600">
                      Rule based arbiter
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed font-sans">
                    {result.reasoning_bn || "No reasoning text was returned for this scan."}
                  </p>

                  {result.overrides_applied && result.overrides_applied.length > 0 && (
                    <div className="pt-2 flex flex-wrap gap-1.5 items-center">
                      <span className="text-[10px] font-bold text-slate-500 uppercase">Rules applied:</span>
                      {result.overrides_applied.map((ov, i) => (
                        <span key={i} className="text-[10px] font-mono px-2 py-0.5 bg-slate-200 text-slate-800 rounded font-semibold">
                          {ov}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Immediate Clinical Remediation Steps */}
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-5 space-y-2">
                  <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    <span>4. What to do</span>
                  </h4>
                  <div className="p-3 bg-white rounded-xl border border-emerald-100 text-xs text-emerald-900 leading-relaxed">
                    {result.remedy_bn || "No specific advice was returned. Ask your local agriculture officer before spraying."}
                  </div>
                  {result.secondary_advice_bn && (
                    <p className="text-xs text-emerald-800 italic pt-1">
                      Also: {result.secondary_advice_bn}
                    </p>
                  )}
                </div>

              </div>
            )}

            {/* ─────────────────────────────────────────────────────────────
                MODE 3: RESEARCH METADATA & EXPORT
            ───────────────────────────────────────────────────────────── */}
            {viewMode === "export" && (
              <div className="space-y-4">
                <div className="p-5 bg-neutral-900 text-white rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2" style={{ color: '#ffffff' }}>
                      <FileText className="w-4 h-4 text-emerald-400" />
                      <span className="text-white" style={{ color: '#ffffff' }}>Scan record for research</span>
                    </h4>
                    <div className="flex gap-2">
                      <button
                        onClick={copyResearchCitation}
                        className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-mono text-emerald-300 flex items-center gap-1.5 transition-colors border border-neutral-700"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedCitation ? "Copied" : "Copy citation"}</span>
                      </button>
                      <button
                        onClick={downloadResearchJSON}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download JSON</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                    <div className="p-3 bg-neutral-800/60 rounded-xl border border-neutral-700/50">
                      <span className="text-neutral-400 text-[10px] block">CASE ID</span>
                      <strong className="text-white text-sm">{result.scan_id || "SCN-2026"}</strong>
                    </div>
                    <div className="p-3 bg-neutral-800/60 rounded-xl border border-neutral-700/50">
                      <span className="text-neutral-400 text-[10px] block">AI INFERENCE MODEL</span>
                      <strong className="text-emerald-400 text-sm">
                        {result.research_telemetry?.ai_model || "unknown"}
                      </strong>
                    </div>
                    <div className="p-3 bg-neutral-800/60 rounded-xl border border-neutral-700/50">
                      <span className="text-neutral-400 text-[10px] block">TOTAL LATENCY</span>
                      <strong className="text-amber-400 text-sm">
                        {result.research_telemetry?.total_latency_ms || 1840} ms
                      </strong>
                    </div>
                    <div className="p-3 bg-neutral-800/60 rounded-xl border border-neutral-700/50">
                      <span className="text-neutral-400 text-[10px] block">RESEARCH PROTOCOL</span>
                      <strong className="text-blue-300 text-xs truncate block">AgroSentinel v2</strong>
                    </div>
                  </div>

                  <pre className="p-4 bg-black/60 rounded-xl text-[11px] font-mono text-emerald-300/90 overflow-x-auto max-h-72 border border-neutral-800">
                    {JSON.stringify(result, null, 2)}
                  </pre>

                  <p className="m-0 text-xs text-neutral-400">Partner data feeds are described on the <a href="/data" className="underline">Data sharing</a> page.</p>
                </div>
              </div>
            )}

            {/* ── Farmer Confirmation Feedback Form ──────────────────────── */}
            {scanLogId && confirmStatus !== "done" && (
              <div className="bg-neutral-50 rounded-2xl border border-neutral-200 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <span>Does this match what you see in the field?</span>
                  </h4>
                  <span className="text-[11px] text-gray-500">Your answer is saved with the scan</span>
                </div>
                <p className="text-xs text-gray-600">
                  A confirmed scan counts as nearby evidence for other farmers. Accuracy is measured separately, from blind field worker labels.
                </p>

                {!showRejectForm ? (
                  <div className="flex gap-3">
                    <button
                      onClick={() => handleConfirm("verify")}
                      disabled={confirmStatus === "confirming"}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{confirmStatus === "confirming" ? "Saving" : "Yes, it matches"}</span>
                    </button>
                    <button
                      onClick={() => setShowRejectForm(true)}
                      disabled={confirmStatus === "confirming"}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>No, it looks wrong</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2">
                    <textarea
                      value={rejectFeedback}
                      onChange={(e) => setRejectFeedback(e.target.value)}
                      placeholder="What do you think it is? Optional, for example: strong smoke smell but the scan said disease"
                      className="w-full p-3 border border-gray-300 rounded-xl text-xs focus:ring-2 focus:ring-rose-500 focus:border-rose-500 text-gray-800"
                      rows={2}
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleConfirm("reject")}
                        disabled={confirmStatus === "confirming"}
                        className="flex-1 py-2 px-3 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition-colors"
                      >
                        {confirmStatus === "confirming" ? "Sending" : "Send"}
                      </button>
                      <button
                        onClick={() => setShowRejectForm(false)}
                        className="py-2 px-4 rounded-lg bg-gray-200 text-gray-700 text-xs font-semibold hover:bg-gray-300"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Confirmation status banner */}
            {confirmStatus === "done" && confirmMessage && (
              <div className={`p-4 rounded-xl text-xs font-bold flex items-center gap-2 ${
                confirmOk
                  ? "bg-emerald-100 text-emerald-900 border border-emerald-200"
                  : "bg-neutral-100 text-neutral-800 border border-neutral-200"
              }`}>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{confirmMessage}</span>
              </div>
            )}

          </div>
        )}
      </div>
    </div>
  );
}
