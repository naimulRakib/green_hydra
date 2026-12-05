"use client";
/**
 * AgroSentinel — Weekly Survey V2 (Complete Redesign)
 * 
 * New clean architecture:
 *   - Single survey per land per week (auto-merge answers)
 *   - Questions from survey_questions table
 *   - RPC: submit_survey, get_farm_profile, get_survey_questions, check_survey_status
 */

import { useEffect, useState, useCallback } from "react";
import { createClient } from "../utils/supabase/client";
import WaterSourceReportStep from "./WaterSourceReportStep";
import {
  ClipboardList, BarChart3, ArrowLeft, ArrowRight, Check, X, TriangleAlert,
  Mountain, Droplets, Wheat, Bug, Factory,
} from "lucide-react";
import type { WaterColor, WaterSourceType } from "@/app/types/water";

// ─── Types ────────────────────────────────────────────────────────
interface QuestionOption {
  value: string;
  label_bn: string;
  label_en?: string;
}

interface Question {
  key: string;
  category: string;
  question_bn: string;
  question_en?: string;
  type: "single" | "multi";
  options: QuestionOption[];
}

interface LandPlot {
  land_id: string;
  land_name: string;
  land_name_bn: string | null;
  area_bigha: number;
}

interface Profile {
  found: boolean;
  scan_context?: string;
  days_since_survey?: number;
  stale?: boolean;
  soil?: { texture?: string; drainage?: string; ph?: string; organic?: string };
  water?: { source?: string; color?: string; odor?: string; risk?: string };
  crop?: { stage?: string; fertilizer?: string; monoculture?: string; yield_trend?: string };
  environment?: { pest_level?: string; pests_seen?: string[]; weather?: string; smoke?: boolean };
  last_updated?: string;
  message_bn?: string;
}

// ─── Category Config ──────────────────────────────────────────────
// One neutral tint for every topic: colour on this site is reserved for the
// three causes (disease / chemical / metal), so topics are told apart by icon.
const CATEGORIES = [
  { key: "soil",        name_en: "Soil",        name_bn: "মাটি",   Icon: Mountain },
  { key: "water",       name_en: "Water",       name_bn: "পানি",   Icon: Droplets },
  { key: "crop",        name_en: "Crop",        name_bn: "ফসল",    Icon: Wheat },
  { key: "pest",        name_en: "Pests",       name_bn: "পোকা",   Icon: Bug },
  { key: "environment", name_en: "Environment", name_bn: "পরিবেশ", Icon: Factory },
];

function getISOWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

// ─── Component ────────────────────────────────────────────────────
interface WeeklySurveyV2Props {
  farmerId: string;
  farmerLat?: number | null;
  farmerLng?: number | null;
}

export default function WeeklySurveyV2({ farmerId, farmerLat = null, farmerLng = null }: WeeklySurveyV2Props) {
  const supabase = createClient();

  // State
  const [lands, setLands] = useState<LandPlot[]>([]);
  const [selectedLand, setSelectedLand] = useState<string>("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [categoryStep, setCategoryStep] = useState(0);
  
  const [, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const [profile, setProfile] = useState<Profile | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showWaterStep, setShowWaterStep] = useState(false);
  const [surveyStatus, setSurveyStatus] = useState<
    | {
        has_survey?: boolean;
        answered_questions?: number;
        risks?: {
          soil_ph?: string;
          water?: string;
          pest?: string;
          environment?: string;
          [k: string]: unknown;
        };
        [k: string]: unknown;
      }
    | null
  >(null);

  function mapSurveySourceToWaterType(raw: string | undefined): WaterSourceType | null {
    switch (raw) {
      case "deep_tubewell":
      case "shallow_tubewell":
      case "submersible":
        return "tubewell";
      case "canal_govt":
      case "canal_private":
        return "canal";
      case "river":
        return "river";
      case "pond":
        return "pond";
      case "rain_only":
        return "other";
      default:
        return null;
    }
  }

  function mapSurveyColorToWaterColor(raw: string | undefined): WaterColor | null {
    switch (raw) {
      case "clear":
        return "clear";
      case "slightly_turbid":
        return "normal_monsoon";
      case "yellow_orange":
      case "rust_red":
      case "dark_brown":
        return "brown";
      case "green_algae":
        return "green";
      case "black":
        return "black";
      default:
        return null;
    }
  }

  // ─── Fetch lands ────────────────────────────────────────────────
  const fetchLands = useCallback(async () => {
    try {
      const { data } = await supabase.rpc("get_farmer_lands", { p_farmer_id: farmerId });
      const list = (data ?? []).map((p: { land_id: string; land_name: string; land_name_bn: string | null; area_bigha: number }) => ({
        land_id: p.land_id,
        land_name: p.land_name,
        land_name_bn: p.land_name_bn,
        area_bigha: p.area_bigha,
      }));
      setLands(list);
      if (list.length > 0 && !selectedLand) setSelectedLand(list[0].land_id);
    } catch (e) {
      console.error("Failed to fetch lands:", e);
    }
  }, [farmerId, supabase, selectedLand]);

  // ─── Fetch questions ────────────────────────────────────────────
  const fetchQuestions = useCallback(async () => {
    try {
      const { data, error: err } = await supabase.rpc("get_survey_questions");
      if (err) throw err;
      setQuestions(data ?? []);
    } catch (e) {
      console.error("Failed to fetch questions:", e);
    }
  }, [supabase]);

  // ─── Check survey status for this week ──────────────────────────
  const checkStatus = useCallback(async (landId: string) => {
    if (!landId) return;
    try {
      const { data } = await supabase.rpc("check_survey_status", {
        p_farmer_id: farmerId,
        p_land_id: landId,
      });
      setSurveyStatus(data);
      
      // Load existing answers from database if survey exists this week
      if (data?.has_survey) {
        const week = getISOWeek(new Date());
        const year = new Date().getFullYear();
        const { data: surveyData } = await supabase
          .from("surveys")
          .select("answers")
          .eq("farmer_id", farmerId)
          .eq("land_id", landId)
          .eq("week_number", week)
          .eq("year", year)
          .single();
        
        if (surveyData?.answers) {
          setAnswers(surveyData.answers);
        }
      }
    } catch (e) {
      console.error("Failed to check status:", e);
    }
  }, [farmerId, supabase]);

  // ─── Load profile ───────────────────────────────────────────────
  const loadProfile = async () => {
    if (!selectedLand) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("get_farm_profile", {
        p_farmer_id: farmerId,
        p_land_id: selectedLand,
      });
      if (err) throw err;
      setProfile(data as Profile);
      setShowProfile(true);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError("প্রোফাইল লোড হয়নি: " + msg);
    } finally {
      setLoading(false);
    }
  };

  // ─── Initial load ───────────────────────────────────────────────
  useEffect(() => {
    fetchLands();
    fetchQuestions();
  }, [fetchLands, fetchQuestions]);

  useEffect(() => {
    if (selectedLand) {
      checkStatus(selectedLand);
    }
  }, [selectedLand, checkStatus]);

  // ─── Answer handlers ────────────────────────────────────────────
  function handleAnswer(key: string, value: string, type: string) {
    if (type === "single") {
      setAnswers(a => {
        const updated = { ...a, [key]: value };
        return updated;
      });
    } else {
      // Multi-select: toggle
      setAnswers(a => {
        const prev = (a[key] as string[] | undefined) ?? [];
        let newVal: string[];
        if (value === "none") {
          newVal = ["none"];
        } else {
          const without = prev.filter(v => v !== "none");
          newVal = without.includes(value)
            ? without.filter(v => v !== value)
            : [...without, value];
        }
        const updated = { ...a, [key]: newVal };
        return updated;
      });
    }
  }

  // ─── Start category survey ──────────────────────────────────────
  function startCategory(cat: string) {
    setActiveCategory(cat);
    setCategoryStep(0);
    setError(null);
    setSuccess(null);
  }

  // ─── Submit answers ─────────────────────────────────────────────
  async function submitAnswers() {
    if (!selectedLand || Object.keys(answers).length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc("submit_survey", {
        p_farmer_id: farmerId,
        p_land_id: selectedLand,
        p_answers: answers,
      });
      if (err) throw err;
      
      setSuccess(`সার্ভে সফলভাবে জমা হয়েছে! সপ্তাহ ${data.week_number}`);
      setActiveCategory(null);
      const waterSource = typeof answers["water_source"] === "string" ? answers["water_source"] : undefined;
      const shouldAskWaterSource = !!waterSource && !["deep_tubewell", "shallow_tubewell", "submersible"].includes(waterSource);
      setShowWaterStep(shouldAskWaterSource);
      
      checkStatus(selectedLand);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError("জমা ব্যর্থ: " + msg);
    } finally {
      setSubmitting(false);
    }
  }

  // ─── Get questions for active category ──────────────────────────
  const categoryQuestions = questions.filter(q => q.category === activeCategory);
  const currentQ = categoryQuestions[categoryStep];

  // ─── Derived ─────────────────────────────────────────────────────
  const answeredTotal = questions.filter(q => answers[q.key] !== undefined).length;
  const totalQ = questions.length;
  const overallPct = totalQ > 0 ? Math.round((answeredTotal / totalQ) * 100) : 0;
  const idle = !activeCategory && !showProfile && !showWaterStep;
  const activeCat = CATEGORIES.find(c => c.key === activeCategory);

  // ─── Render ─────────────────────────────────────────────────────
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--brand)] text-white"><ClipboardList size={22} aria-hidden /></span>
          <div>
            <h2 className="m-0 text-[1.15rem] leading-tight">Weekly field survey <span lang="bn" className="font-[family-name:var(--nf-body)] text-[14px] font-normal text-[var(--ink-3)]">· সাপ্তাহিক মাঠ সার্ভে</span></h2>
            <p className="m-0 mt-0.5 text-[13px] text-[var(--ink-2)]">
              Week {getISOWeek(new Date())}, {new Date().getFullYear()}
              {surveyStatus?.has_survey && ` · ${surveyStatus.answered_questions} questions saved`}
            </p>
          </div>
        </div>
        <button className="btn-ghost" onClick={loadProfile}><BarChart3 size={16} aria-hidden /> Farm profile</button>
      </div>

      {/* Alerts */}
      {error && <div role="alert" className="alert alert-danger m-4">{error}</div>}
      {success && <div role="status" className="alert alert-success m-4">{success}</div>}

      {/* Plot picker + overall progress */}
      {lands.length > 0 && idle && (
        <div className="grid gap-4 border-b border-[var(--line)] px-4 py-4 sm:px-5">
          <div className="grid gap-2">
            <p className="m-0 text-[13px] font-semibold text-[var(--ink-2)]">Which plot are you answering for? <span lang="bn" className="font-normal text-[var(--ink-3)]">· জমি</span></p>
            <div role="radiogroup" aria-label="Plot" className="flex flex-wrap gap-2">
              {lands.map(l => {
                const on = selectedLand === l.land_id;
                return (
                  <button key={l.land_id} role="radio" aria-checked={on} onClick={() => setSelectedLand(l.land_id)}
                    className={`flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[14px] transition-colors ${
                      on ? "border-[var(--brand)] bg-[var(--brand)] font-semibold text-white" : "border-[var(--line-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface-2)]"}`}>
                    <span lang={l.land_name_bn ? "bn" : "en"}>{l.land_name_bn || l.land_name}</span>
                    <span className={`text-[12px] ${on ? "text-white/75" : "text-[var(--ink-3)]"}`}>{l.area_bigha?.toFixed(1)} bigha</span>
                  </button>
                );
              })}
            </div>
          </div>
          {totalQ > 0 && (
            <div className="grid gap-1.5" role="img" aria-label={`${answeredTotal} of ${totalQ} questions answered`}>
              <div className="flex items-baseline justify-between text-[13px]">
                <span className="font-semibold text-[var(--ink-2)]">This week&apos;s progress</span>
                <span className="mono text-[var(--ink-3)]">{answeredTotal} / {totalQ}</span>
              </div>
              <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${overallPct}%` }} /></div>
            </div>
          )}
        </div>
      )}

      {/* Farm profile */}
      {showProfile && profile && (
        <div className="grid gap-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-0 text-[1.15rem]">Farm profile <span lang="bn" className="font-[family-name:var(--nf-body)] text-[14px] font-normal text-[var(--ink-3)]">· জমির প্রোফাইল</span></h3>
            <button className="btn-ghost" onClick={() => setShowProfile(false)} aria-label="Close profile"><X size={16} aria-hidden /> Close</button>
          </div>

          {!profile.found ? (
            <p lang="bn" className="m-0 text-[var(--ink-2)]">{profile.message_bn}</p>
          ) : (
            <>
              {profile.stale && (
                <div className="alert alert-warning flex items-center gap-2">
                  <TriangleAlert size={17} className="shrink-0" aria-hidden />
                  Last surveyed {profile.days_since_survey} days ago. Please answer this week&apos;s survey.
                </div>
              )}
              <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
                <ProfileCard title="Soil" icon={<Mountain size={16} aria-hidden />} data={profile.soil} />
                <ProfileCard title="Water" icon={<Droplets size={16} aria-hidden />} data={profile.water} />
                <ProfileCard title="Crop" icon={<Wheat size={16} aria-hidden />} data={profile.crop} />
                <ProfileCard title="Environment" icon={<Factory size={16} aria-hidden />} data={profile.environment} />
              </div>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-3">
                <p className="m-0 mb-1.5 text-[12.5px] font-semibold text-[var(--ink-2)]">What the AI is told before each scan (generated from your answers)</p>
                <code className="mono block break-words text-[12px] leading-relaxed text-[var(--ink)]" lang="bn">{profile.scan_context}</code>
              </div>
            </>
          )}
        </div>
      )}

      {/* Topic picker */}
      {idle && (
        <div className="grid gap-3 p-4 sm:p-5 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
          {CATEGORIES.map(cat => {
            const catQs = questions.filter(q => q.category === cat.key);
            const total = catQs.length;
            const done = catQs.filter(q => answers[q.key] !== undefined).length;
            const loadingCat = total === 0;
            const complete = total > 0 && done === total;
            return (
              <button key={cat.key} onClick={() => startCategory(cat.key)} disabled={loadingCat}
                className="group grid min-h-[132px] content-between gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 text-left transition hover:border-[var(--brand)] hover:shadow-[var(--shadow-1)] disabled:opacity-60">
                <div className="flex items-start justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--brand-pale)] text-[var(--brand)] transition group-hover:bg-[var(--brand)] group-hover:text-white">
                    <cat.Icon size={22} aria-hidden />
                  </span>
                  {complete && <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--safe-soft)] text-[var(--safe)]" aria-label="Completed"><Check size={14} aria-hidden /></span>}
                </div>
                <div className="grid gap-1.5">
                  <p className="m-0 font-[family-name:var(--font-display)] text-[1.05rem] font-bold leading-tight">{cat.name_en} <span lang="bn" className="font-[family-name:var(--nf-body)] text-[13px] font-normal text-[var(--ink-3)]">{cat.name_bn}</span></p>
                  {loadingCat ? (
                    <p className="m-0 text-[12.5px] text-[var(--ink-3)]">Loading…</p>
                  ) : (
                    <>
                      <div className="progress-bar-track" style={{ height: 6 }}><div className="progress-bar-fill" style={{ width: `${(done / total) * 100}%` }} /></div>
                      <p className="m-0 text-[12.5px] text-[var(--ink-3)]">{done} of {total} answered</p>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Questions */}
      {activeCategory && currentQ && !showWaterStep && (
        <div className="grid gap-5 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <button className="btn-ghost" onClick={() => setActiveCategory(null)}><ArrowLeft size={16} aria-hidden /> All topics</button>
            {activeCat && (
              <span className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-pale)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--brand)]">
                <activeCat.Icon size={15} aria-hidden /> {activeCat.name_en} <span lang="bn" className="font-normal">{activeCat.name_bn}</span>
              </span>
            )}
          </div>

          {/* One segment per question */}
          <div className="grid gap-1.5">
            <div className="flex gap-1.5" role="img" aria-label={`Question ${categoryStep + 1} of ${categoryQuestions.length}`}>
              {categoryQuestions.map((q, i) => (
                <span key={q.key} className="h-1.5 flex-1 rounded-full"
                  style={{ background: i === categoryStep ? "var(--brand)" : answers[q.key] !== undefined ? "var(--biotic)" : "var(--line)" }} />
              ))}
            </div>
            <p className="m-0 text-[12.5px] text-[var(--ink-3)]">Question {categoryStep + 1} of {categoryQuestions.length}</p>
          </div>

          <div className="grid gap-4 rounded-[var(--radius)] bg-[var(--paper)] p-4 sm:p-5">
            <div className="grid gap-1">
              <p lang="bn" className="m-0 text-[1.1rem] font-semibold leading-snug">{currentQ.question_bn}</p>
              {currentQ.question_en && <p className="m-0 text-[14px] text-[var(--ink-3)]">{currentQ.question_en}</p>}
              <p className="m-0 mt-1 text-[12.5px] font-medium text-[var(--ink-3)]">{currentQ.type === "single" ? "Choose one" : "Choose all that apply"}</p>
            </div>

            <div role={currentQ.type === "single" ? "radiogroup" : "group"} aria-label={currentQ.question_en || "Answer options"} className="grid gap-2.5">
              {(currentQ.options || []).map((opt: QuestionOption) => {
                const currentAns = answers[currentQ.key];
                const selected = currentQ.type === "single"
                  ? currentAns === opt.value
                  : Array.isArray(currentAns) && currentAns.includes(opt.value);
                return (
                  <button key={opt.value} role={currentQ.type === "single" ? "radio" : "checkbox"} aria-checked={selected}
                    onClick={() => handleAnswer(currentQ.key, opt.value, currentQ.type)}
                    className={`flex min-h-[54px] items-center gap-3 rounded-[10px] border-2 bg-white px-4 py-3 text-left transition-colors ${
                      selected ? "border-[var(--brand)] bg-[var(--brand-pale)]" : "border-[var(--line)] hover:border-[var(--line-strong)]"}`}>
                    <span className={`grid h-6 w-6 shrink-0 place-items-center border-2 ${currentQ.type === "single" ? "rounded-full" : "rounded-md"} ${
                      selected ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-[var(--line-strong)] bg-white"}`} aria-hidden>
                      {selected && <Check size={14} strokeWidth={3} />}
                    </span>
                    <span className="grid gap-0.5">
                      <span lang="bn" className="text-[15.5px] font-medium">{opt.label_bn}</span>
                      {opt.label_en && <span className="text-[13px] text-[var(--ink-3)]">{opt.label_en}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-between gap-3">
            <button className="btn-ghost" style={{ minHeight: 48 }} disabled={categoryStep === 0} onClick={() => setCategoryStep(s => s - 1)}>
              <ArrowLeft size={16} aria-hidden /> Back
            </button>
            {categoryStep < categoryQuestions.length - 1 ? (
              <button className="btn-primary" style={{ minHeight: 48, paddingInline: 24 }} disabled={answers[currentQ.key] === undefined} onClick={() => setCategoryStep(s => s + 1)}>
                Next <ArrowRight size={16} aria-hidden />
              </button>
            ) : (
              <button className="btn-primary" style={{ minHeight: 48, paddingInline: 24 }} disabled={submitting} onClick={submitAnswers}>
                {submitting ? "Saving…" : <><Check size={16} aria-hidden /> Submit</>}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Submit everything */}
      {idle && Object.keys(answers).length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface-2)] px-4 py-4 sm:px-5">
          <p className="m-0 text-[14px] text-[var(--ink-2)]"><b>{Object.keys(answers).length}</b> {Object.keys(answers).length === 1 ? "answer" : "answers"} ready to save</p>
          <button className="btn-primary" style={{ minHeight: 48, paddingInline: 24 }} disabled={submitting} onClick={submitAnswers}>
            {submitting ? "Saving…" : <><Check size={16} aria-hidden /> Save all answers · জমা দিন</>}
          </button>
        </div>
      )}

      {/* Risk summary */}
      {surveyStatus?.has_survey && idle && (
        <section className="m-4 grid gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--paper)] p-4 sm:m-5" aria-label="This week's risk summary">
          <p className="m-0 text-[14px] font-semibold">This week&apos;s risk summary <span lang="bn" className="font-normal text-[var(--ink-3)]">· ঝুঁকি সারাংশ</span></p>
          <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
            <RiskBadge label="Soil pH" value={surveyStatus.risks?.soil_ph} />
            <RiskBadge label="Water" value={surveyStatus.risks?.water} />
            <RiskBadge label="Pests" value={surveyStatus.risks?.pest} />
            <RiskBadge label="Environment" value={surveyStatus.risks?.environment} />
          </div>
        </section>
      )}

      {showWaterStep && selectedLand && farmerLat != null && farmerLng != null && (
        <div className="border-t border-[var(--line)] bg-[var(--paper)] p-4 sm:p-5">
          <WaterSourceReportStep
            landId={selectedLand}
            farmerLat={farmerLat}
            farmerLng={farmerLng}
            initialType={mapSurveySourceToWaterType(typeof answers["water_source"] === "string" ? answers["water_source"] : undefined)}
            initialColor={mapSurveyColorToWaterColor(typeof answers["water_color"] === "string" ? answers["water_color"] : undefined)}
            initialOdor={typeof answers["water_odor"] === "string" && answers["water_odor"] !== "none"}
            onComplete={() => {
              setShowWaterStep(false);
              setSuccess("পানির উৎস সফলভাবে যোগ হয়েছে — কমিউনিটি ওভারভিউতে দেখা যাবে।");
            }}
            onSkip={() => {
              setShowWaterStep(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

// ─── Helper Components ────────────────────────────────────────────
const pretty = (k: string) => k.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());

function ProfileCard({ title, icon, data }: { title: string; icon: React.ReactNode; data?: Record<string, unknown> }) {
  if (!data) return null;
  return (
    <section className="rounded-[10px] border border-[var(--line)] bg-white p-3.5">
      <h4 className="m-0 mb-2 flex items-center gap-2 font-[family-name:var(--nf-body)] text-[14px] font-semibold"><span className="text-[var(--ink-3)]">{icon}</span>{title}</h4>
      <dl className="m-0 grid gap-1.5 text-[13px]">
        {Object.entries(data).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-[var(--ink-3)]">{pretty(k)}</dt>
            <dd className="m-0 text-right font-medium" lang="bn">{Array.isArray(v) ? v.join(", ") || "–" : String(v ?? "–")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function riskTone(value?: string): "safe" | "warn" | "danger" | "none" {
  if (!value) return "none";
  if (["Normal", "Clear", "Low", "None"].includes(value)) return "safe";
  if (["Alkaline", "Iron", "Medium"].includes(value)) return "warn";
  if (["Acidic", "Chemical", "Contaminated", "High"].includes(value)) return "danger";
  return "none";
}

function RiskBadge({ label, value }: { label: string; value?: string }) {
  const tone = riskTone(value);
  const cls = tone === "safe" ? "stat-badge-safe" : tone === "warn" ? "stat-badge-warn" : tone === "danger" ? "stat-badge-danger" : "stat-badge-neutral";
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-white px-3 py-2.5">
      <span className="text-[13px] text-[var(--ink-2)]">{label}</span>
      <span className={`stat-badge ${cls}`}>{value || "–"}</span>
    </div>
  );
}
