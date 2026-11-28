"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  patientsApi,
  panelsApi,
  assessmentApi,
  agentAssessApi,
  nutritionApi,
  evidenceApi,
  precisionApi,
  intelligenceApi,
  timelineApi,
  Patient,
  Panel,
  Assessment,
  ClinicalProfile,
  ClockRecord,
  HallmarkNarrative,
  LongitudinalDeltaResponse,
  IntelligenceResponse,
} from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import BiomarkerTable from "@/components/BiomarkerTable";
import BiomarkerTrendChart from "@/components/BiomarkerTrendChart";
import BiomarkerDeltaMatrix, { HIGHER_IS_BETTER_KEYS } from "@/components/BiomarkerDeltaMatrix";
import PatientEditDrawer from "@/components/PatientEditDrawer";
import MedCompoundSafety from "@/components/MedCompoundSafety";
import PhenoAgeGauge from "@/components/PhenoAgeGauge";
import CompoundRecsTable from "@/components/CompoundRecsTable";
import PrecisionSuitePanel from "@/components/PrecisionSuitePanel";
import { formatDate, tierColor } from "@/lib/utils";
import IntelligencePanel from "@/components/IntelligencePanel";
import PatientTimeline from "@/components/PatientTimeline";
import ClinicMessage, { isUnauthorizedMessage } from "@/components/ClinicMessage";
import {
  PRIMARY_TABS,
  resolvePatientTab,
  isKnownTabKey,
  type PrimaryTab,
  type LabsSubTab,
  type AssessmentSubTab,
  type AgentSubTab,
} from "@/lib/patientTabs";

/** Compounds with a start event and no later stop for the same compound_id. */
function activeCompoundsFromTimeline(
  events: { event_type: string; event_at: string; payload?: Record<string, unknown> }[]
): string[] {
  const sorted = [...events].sort((a, b) => (a.event_at < b.event_at ? 1 : -1));
  const decided = new Set<string>();
  const active: string[] = [];
  for (const e of sorted) {
    const cid = String(e.payload?.compound_id || "");
    if (!cid || decided.has(cid)) continue;
    if (e.event_type === "compound_stopped") {
      decided.add(cid);
    } else if (e.event_type === "compound_started") {
      decided.add(cid);
      active.push(cid);
    }
  }
  return active;
}

const WEARABLE_EDIT_KEYS = ["hrv_rmssd", "resting_hr", "sleep_score", "steps", "vo2max"] as const;

const WEARABLE_PRESETS: Record<string, Record<string, number>> = {
  blank: {},
  athletic: { hrv_rmssd: 65, resting_hr: 52, vo2max: 48, sleep_score: 88, steps: 12000 },
  sedentary: { hrv_rmssd: 28, resting_hr: 78, vo2max: 28, sleep_score: 62, steps: 3200 },
};

const DIET_PRESETS: Record<string, string[]> = {
  mediterranean: ["salmon", "olive_oil", "blueberries", "walnuts", "broccoli", "spinach", "green_tea"],
  standard_american: ["beef", "white_bread", "cheese", "potato_chips"],
  longevity_optimized: [
    "blueberries",
    "broccoli",
    "salmon",
    "green_tea",
    "walnuts",
    "turmeric",
    "fermented_foods",
    "dark_chocolate",
    "extra_virgin_olive_oil",
  ],
};

function formatAny(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(formatAny).join(", ");
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export default function PatientPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen clinic-shell items-center justify-center text-sm text-[var(--ink-muted)]">
          Loading patient chart…
        </div>
      }
    >
      <PatientPageInner />
    </Suspense>
  );
}

function PatientPageInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [patient, setPatient] = useState<Patient | null>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [longitudinal, setLongitudinal] = useState<any>(null);
  const [tab, setTab] = useState<PrimaryTab>("overview");
  const [labsSub, setLabsSub] = useState<LabsSubTab>("biomarkers");
  const [assessmentSub, setAssessmentSub] = useState<AssessmentSubTab>("core");
  const [agentSub, setAgentSub] = useState<AgentSubTab>("pipeline");
  const [clinicalProfile, setClinicalProfile] = useState<ClinicalProfile | null>(null);
  const [medDraft, setMedDraft] = useState("");
  const [medsSaving, setMedsSaving] = useState(false);
  const [wearDraft, setWearDraft] = useState<Record<string, number>>({
    hrv_rmssd: 45,
    resting_hr: 62,
    sleep_score: 75,
    steps: 8000,
    vo2max: 38,
  });
  const [wearSaving, setWearSaving] = useState(false);
  const [spineHint, setSpineHint] = useState("");
  const [loading, setLoading] = useState(true);
  const [assessLoading, setAssessLoading] = useState(false);
  const [nof1, setNof1] = useState<any>(null);
  const [nof1Loading, setNof1Loading] = useState(false);
  const [nof1Compound, setNof1Compound] = useState("berberine");
  const [error, setError] = useState("");
  const [selectedPanelIdx, setSelectedPanelIdx] = useState(0);
  const [panelDeleting, setPanelDeleting] = useState(false);

  // Clinical pipeline
  const [agentResult, setAgentResult] = useState<any>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentStatusPolling, setAgentStatusPolling] = useState(false);
  const [wearablePreset, setWearablePreset] = useState<keyof typeof WEARABLE_PRESETS>("athletic");
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);

  // Nutrition
  const [nutritionResult, setNutritionResult] = useState<any>(null);
  const [nutritionLoading, setNutritionLoading] = useState(false);
  const [dietPreset, setDietPreset] = useState<keyof typeof DIET_PRESETS>("mediterranean");
  const [compoundDetail, setCompoundDetail] = useState<any>(null);

  // Hallmark clinical narrative (evidence)
  const [hallmarkEvidence, setHallmarkEvidence] = useState<Record<string, HallmarkNarrative | { offline: true; message: string }>>({});
  const [hallmarkOpen, setHallmarkOpen] = useState<string | null>(null);
  const [hallmarkLoading, setHallmarkLoading] = useState<string | null>(null);

  // Edit profile + longitudinal delta matrix
  const [editOpen, setEditOpen] = useState(false);
  const [deltaResult, setDeltaResult] = useState<LongitudinalDeltaResponse | null>(null);
  const [deltaLoading, setDeltaLoading] = useState(false);
  const [deltaError, setDeltaError] = useState("");

  // Clinical event writes + intelligence CTA
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [intelKey, setIntelKey] = useState(0);
  const [intelSnapshot, setIntelSnapshot] = useState<IntelligenceResponse | null>(null);
  const [intelRefreshing, setIntelRefreshing] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [activeCompounds, setActiveCompounds] = useState<string[]>([]);
  const [stoppingCompound, setStoppingCompound] = useState<string | null>(null);

  function bumpTimeline() {
    setTimelineRefreshKey((k) => k + 1);
  }

  async function refreshActiveCompounds() {
    try {
      const tl = await timelineApi.getTimeline(id);
      setActiveCompounds(activeCompoundsFromTimeline(tl.events || []));
    } catch {
      /* non-blocking */
    }
  }

  async function refreshIntelligence() {
    setIntelRefreshing(true);
    setError("");
    try {
      const fresh = await intelligenceApi.getPatientIntelligence(id, true);
      setIntelSnapshot(fresh);
      setIntelKey((k) => k + 1);
      bumpTimeline();
    } catch (e: any) {
      setError(e?.message || "Intelligence refresh failed");
    } finally {
      setIntelRefreshing(false);
    }
  }

  async function submitClinicianNote() {
    const text = noteText.trim();
    if (!text) return;
    setNoteSaving(true);
    setError("");
    try {
      await timelineApi.addNote(id, text);
      setNoteText("");
      bumpTimeline();
    } catch (e: any) {
      setError(e?.message || "Failed to save note");
    } finally {
      setNoteSaving(false);
    }
  }

  async function stopCompound(compoundId: string) {
    setStoppingCompound(compoundId);
    setError("");
    try {
      await timelineApi.stopCompound(id, compoundId);
      await refreshActiveCompounds();
      bumpTimeline();
      await refreshIntelligence();
    } catch (e: any) {
      setError(e?.message || "Failed to stop compound");
    } finally {
      setStoppingCompound(null);
    }
  }

  async function deleteSelectedPanel() {
    const panel = panels[selectedPanelIdx];
    if (!panel) return;
    const label = formatDate(panel.drawn_at);
    if (
      !window.confirm(
        `Delete panel from ${label}? This removes the draw and its biomarker values from the chart.`
      )
    ) {
      return;
    }
    setPanelDeleting(true);
    setError("");
    try {
      await panelsApi.delete(id, panel.id);
      const next = await panelsApi.list(id);
      setPanels(next);
      setSelectedPanelIdx(0);
      setAssessment(null);
      setLongitudinal(null);
      setDeltaResult(null);
      await refreshIntelligence();
    } catch (e: any) {
      setError(e?.message || "Failed to delete panel");
    } finally {
      setPanelDeleting(false);
    }
  }

  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/demo-login"); return; }
    // Clear prior chart on id change — otherwise a 404 after demo recycle
    // keeps showing the previous patient's name/panels (ghost chart).
    setLoading(true);
    setError("");
    setPatient(null);
    setPanels([]);
    setAssessment(null);
    setLongitudinal(null);
    setClinicalProfile(null);
    setAgentResult(null);
    setNof1(null);
    setSelectedPanelIdx(0);
    Promise.all([
      patientsApi.get(id),
      panelsApi.list(id),
    ])
      .then(([p, pnls]) => {
        setPatient(p);
        setPanels(pnls);
        setSelectedPanelIdx(0);
      })
      .catch((e) => {
        setPatient(null);
        setPanels([]);
        setError(e.message);
      })
      .finally(() => setLoading(false));
    patientsApi
      .getClinicalProfile(id)
      .then((res) => {
        const cp = res.clinical_profile;
        if (!cp) return;
        setClinicalProfile(cp);
        if (cp.wearables && typeof cp.wearables === "object") {
          const next: Record<string, number> = {};
          for (const k of WEARABLE_EDIT_KEYS) {
            const n = Number((cp.wearables as Record<string, unknown>)[k]);
            if (Number.isFinite(n)) next[k] = n;
          }
          if (Object.keys(next).length) setWearDraft((prev) => ({ ...prev, ...next }));
        }
        const protocol = cp.active_nutrition_protocol;
        const preset = protocol && typeof protocol === "object" ? protocol.preset : null;
        if (preset && preset in DIET_PRESETS) {
          setDietPreset(preset as keyof typeof DIET_PRESETS);
        }
      })
      .catch(() => {/* non-blocking */});
    refreshActiveCompounds();
    intelligenceApi
      .getPatientIntelligence(id)
      .then(setIntelSnapshot)
      .catch(() => {/* non-blocking */});
  }, [id, router]);

  // Deep-link: legacy ?tab= keys map into collapsed primary + sub tabs
  useEffect(() => {
    if (loading) return;
    const raw = searchParams.get("tab");
    if (!isKnownTabKey(raw)) return;
    const resolved = resolvePatientTab(raw);
    setTab(resolved.primary);
    setLabsSub(resolved.labsSub);
    setAssessmentSub(resolved.assessmentSub);
    setAgentSub(resolved.agentSub);
    if (resolved.primary === "assessment") void loadAssessment();
    if (resolved.primary === "labs" && resolved.labsSub === "trends") {
      void loadLongitudinal();
      if (panels.length >= 2) void loadLongitudinalDelta(panels);
    }
    if (resolved.primary === "nof1") {
      void loadAssessment().then(() => loadNof1());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open matching tab when query or chart load settles
  }, [searchParams, id, loading]);

  async function loadAssessment() {
    if (assessment) return assessment;
    setAssessLoading(true);
    setError("");
    try {
      const a = await assessmentApi.getAssessment(id);
      setAssessment(a);
      return a;
    } catch (e: any) {
      setError(e.message);
      return null;
    } finally {
      setAssessLoading(false);
    }
  }

  function panelToDeltaPayload(panel: Panel) {
    const biomarkers: Record<string, number> = {};
    for (const v of panel.values || []) {
      if (Number.isFinite(v.value)) biomarkers[v.marker_key] = v.value;
    }
    return {
      biomarkers,
      timestamp: panel.drawn_at,
      date: panel.drawn_at,
    };
  }

  async function loadLongitudinalDelta(pnls: Panel[] = panels) {
    if (pnls.length < 2) {
      setDeltaResult(null);
      return;
    }
    // panels sorted drawn_at desc → [0]=latest, [1]=prior
    const latest = pnls[0];
    const prior = pnls[1];
    setDeltaLoading(true);
    setDeltaError("");
    try {
      const result = await precisionApi.longitudinalDelta({
        current: panelToDeltaPayload(latest),
        prior: panelToDeltaPayload(prior),
        higher_is_better: [...HIGHER_IS_BETTER_KEYS],
      });
      setDeltaResult(result);
    } catch (e: any) {
      setDeltaError(e?.message || "Longitudinal delta failed");
      setDeltaResult(null);
    } finally {
      setDeltaLoading(false);
    }
  }

  async function loadLongitudinal() {
    if (longitudinal) return;
    setError("");
    try {
      const l = await assessmentApi.getLongitudinal(id);
      setLongitudinal(l);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function loadNof1(compoundId?: string) {
    const cid = compoundId || nof1Compound || "berberine";
    setNof1Compound(cid);
    setNof1Loading(true);
    setError("");
    try {
      const protocol = await assessmentApi.getNof1(id, cid);
      setNof1(protocol);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setNof1Loading(false);
    }
  }

  async function runAgentAssess() {
    setAgentLoading(true);
    setAgentStatusPolling(false);
    setError("");
    try {
      const latest = panels[0];
      const biomarkers: Record<string, number> = {};
      (latest?.values || []).forEach((v) => {
        biomarkers[v.marker_key] = v.value;
      });
      const wearables = WEARABLE_PRESETS[wearablePreset];
      const result = await agentAssessApi.run({
        patient_id: id,
        age: patient?.age ?? undefined,
        sex: patient?.sex ?? undefined,
        biomarkers,
        wearables: Object.keys(wearables).length ? wearables : null,
      });
      setAgentResult(result);

      const runId = result?.run_id;
      if (runId) {
        setAgentStatusPolling(true);
        try {
          const status = await agentAssessApi.status(String(runId));
          setAgentResult((prev: any) => ({
            ...prev,
            audit_log: status.audit_log ?? prev?.audit_log,
            pipeline_health: status.pipeline_health ?? prev?.pipeline_health,
            run_id: status.run_id || runId,
          }));
        } catch {
          /* status poll optional — static render of assess payload is enough */
        } finally {
          setAgentStatusPolling(false);
        }
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setAgentLoading(false);
    }
  }

  async function archivePatient() {
    if (!archiveConfirm) {
      setArchiveConfirm(true);
      return;
    }
    setArchiveLoading(true);
    setError("");
    try {
      await patientsApi.delete(id);
      router.push("/patients?archived=1");
    } catch (e: any) {
      setError(e?.message || "Archive failed");
      setArchiveConfirm(false);
    } finally {
      setArchiveLoading(false);
    }
  }

  async function runNutrition(preset?: keyof typeof DIET_PRESETS) {
    const key = preset || dietPreset;
    setDietPreset(key);
    setNutritionLoading(true);
    setError("");
    setCompoundDetail(null);
    try {
      const foods = DIET_PRESETS[key];
      const profileRes = await patientsApi.putClinicalProfile(id, {
        active_nutrition_protocol: { preset: key, foods },
      });
      setClinicalProfile(profileRes.clinical_profile);
      const result = await nutritionApi.analyzeDiet(
        foods,
        patient?.age,
        patient?.sex === "male" || patient?.sex === "female" ? patient.sex : null
      );
      setNutritionResult(result);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setNutritionLoading(false);
    }
  }

  async function loadHallmarkNarrative(hallmark: string) {
    if (hallmarkOpen === hallmark) {
      setHallmarkOpen(null);
      return;
    }
    setHallmarkOpen(hallmark);
    if (hallmarkEvidence[hallmark]) return;
    setHallmarkLoading(hallmark);
    try {
      const data = await evidenceApi.hallmark(id, hallmark);
      setHallmarkEvidence((prev) => ({ ...prev, [hallmark]: data }));
    } catch (e: any) {
      setHallmarkEvidence((prev) => ({
        ...prev,
        [hallmark]: {
          offline: true,
          message: e?.message || "Clinical narrative unavailable offline.",
        },
      }));
    } finally {
      setHallmarkLoading(null);
    }
  }

  function handleTabChange(t: PrimaryTab) {
    setTab(t);
    if (t === "assessment") loadAssessment();
    if (t === "labs" && labsSub === "trends") {
      loadLongitudinal();
      if (panels.length >= 2) loadLongitudinalDelta(panels);
    }
    if (t === "nof1") {
      loadAssessment().then(() => loadNof1());
    }
  }

  function handleLabsSub(sub: LabsSubTab) {
    setLabsSub(sub);
    if (sub === "trends") {
      loadLongitudinal();
      if (panels.length >= 2) loadLongitudinalDelta(panels);
    }
  }

  async function saveMedications(next: string[]) {
    setMedsSaving(true);
    setSpineHint("");
    try {
      const res = await patientsApi.putClinicalProfile(id, { medications: next });
      setClinicalProfile(res.clinical_profile);
      setSpineHint("Medications saved");
      bumpTimeline();
    } catch (e: any) {
      setError(e?.message || "Failed to save medications");
    } finally {
      setMedsSaving(false);
    }
  }

  async function saveWearables() {
    setWearSaving(true);
    setSpineHint("");
    try {
      const res = await patientsApi.putClinicalProfile(id, {
        wearables: { ...wearDraft, captured_at: new Date().toISOString() },
      });
      setClinicalProfile(res.clinical_profile);
      setSpineHint("Wearables saved");
    } catch (e: any) {
      setError(e?.message || "Failed to save wearables");
    } finally {
      setWearSaving(false);
    }
  }

  const latestClock: ClockRecord | null = (() => {
    const records = clinicalProfile?.clock_records || [];
    if (!records.length) return null;
    return [...records].sort((a, b) =>
      String(b.captured_at || "").localeCompare(String(a.captured_at || ""))
    )[0];
  })();

  const savedMeds = clinicalProfile?.medications || [];

  const latestPanel = panels[0] || null;
  const selectedPanel = panels[selectedPanelIdx] || latestPanel;
  const phenoResult = assessment?.phenoage_result;
  const age = patient?.age || 45;

  const trendMarkers = [
    "albumin", "creatinine", "glucose", "glucose_mg_dl", "crp", "ldl", "hdl",
    "hba1c", "fasting_insulin", "triglycerides", "25oh_vitamin_d", "rdw",
    "lymphocyte_percent", "apob",
  ];
  const trendData: Record<string, { date: string; value: number }[]> = {};
  [...panels].reverse().forEach((panel) => {
    panel.values.forEach((v) => {
      if (!trendData[v.marker_key]) trendData[v.marker_key] = [];
      trendData[v.marker_key].push({ date: panel.drawn_at, value: v.value });
    });
  });

  if (loading) {
    return (
      <div className="flex h-screen clinic-shell">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage loading title="Loading patient…" body="Fetching chart, panels, and clinic context." className="max-w-md w-full" />
        </main>
      </div>
    );
  }

  if (!patient) {
    const unauthorized = isUnauthorizedMessage(error);
    return (
      <div className="flex h-screen clinic-shell">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage
            className="max-w-md w-full"
            title={unauthorized ? "Session required" : "Patient not found"}
            body={
              unauthorized
                ? undefined
                : error || "This chart is missing or unavailable. Return to the patient list and try again."
            }
            error={error || "Patient not found"}
            actionHref={unauthorized ? undefined : "/patients"}
            actionLabel={unauthorized ? undefined : "Back to patients"}
          />
        </main>
      </div>
    );
  }

  const tabs = PRIMARY_TABS;

  const compoundOptions = Array.from(
    new Set([
      ...(assessment?.compound_recommendations || [])
        .map((r: any) => r.compound || r.compound_id)
        .filter(Boolean),
      "berberine",
      "metformin",
      "omega_3",
      "rapamycin",
    ])
  );

  const bioAge = agentResult?.biological_age || agentResult?.phenoage_result || agentResult?.phenoage_analysis;
  const cardio = agentResult?.cardiovascular_risk;
  const wearable = agentResult?.wearable_summary || agentResult?.wearable_result;
  const gaps = agentResult?.gaps || agentResult?.detected_gaps;
  const completeness = agentResult?.completeness || agentResult?.data_completeness;
  const pipelineHealth = agentResult?.pipeline_health;
  const auditLog = agentResult?.audit_log;
  const agentsRun: string[] = Array.isArray(agentResult?.agents_run)
    ? agentResult.agents_run
    : Array.isArray(pipelineHealth?.agents_run)
      ? pipelineHealth.agents_run
      : [];
  const agentErrors: string[] = Array.isArray(agentResult?.errors) ? agentResult.errors : [];
  const reportKeys = agentResult
    ? Object.keys(agentResult).filter((k) => !["audit_log", "pipeline_health"].includes(k))
    : [];
  const agentsCompleted =
    pipelineHealth?.agents_completed ??
    (Array.isArray(auditLog) ? auditLog.length : agentsRun.length) ??
    0;
  const agentsErrored =
    pipelineHealth?.agents_errored ??
    (Array.isArray(auditLog) ? auditLog.filter((e: any) => e?.status === "error").length : 0);
  const pipelineOverall = String(pipelineHealth?.overall_status || (agentsErrored > 0 ? "degraded" : "healthy"));
  const completenessScore =
    typeof completeness === "number"
      ? completeness
      : completeness?.total_score ??
        completeness?.score ??
        completeness?.data_completeness_score ??
        agentResult?.data_completeness_score ??
        null;

  return (
    <div className="flex h-screen clinic-shell">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-5xl mx-auto px-6 py-8">
          <div className="flex items-center gap-2 mb-6 text-sm flex-wrap">
            <Link href="/dashboard" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">Dashboard</Link>
            <span className="text-[var(--border-strong)]">/</span>
            <Link href="/patients" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">Patients</Link>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="text-[var(--ink)] font-medium">{patient.first_name} {patient.last_name}</span>
          </div>

          <div className="clinic-panel p-5 mb-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-[var(--accent-soft)] rounded-full flex items-center justify-center">
                  <span className="text-[var(--accent)] font-semibold text-lg">
                    {patient.first_name[0]}{patient.last_name[0]}
                  </span>
                </div>
                <div>
                  <h1 className="font-display text-xl font-semibold text-[var(--ink)]">
                    {patient.first_name} {patient.last_name}
                  </h1>
                  <div className="flex items-center gap-3 mt-1 text-sm text-[var(--ink-muted)]">
                    {patient.age && <span>{patient.age} yrs</span>}
                    {patient.sex && <span className="capitalize">{patient.sex}</span>}
                    {patient.mrn && <span className="font-mono text-xs bg-[var(--muted)] px-2 py-0.5 rounded">MRN: {patient.mrn}</span>}
                    {patient.email && <span>{patient.email}</span>}
                  </div>
                </div>
              </div>
              <div className="flex gap-2 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  className="border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--ink)] hover:text-[var(--accent)] text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  Edit Profile
                </button>
                <Link
                  href={`/patients/${id}/report`}
                  className="border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--ink)] hover:text-[var(--accent)] text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  Clinical Report
                </Link>
                <Link
                  href={`/patients/${id}/upload`}
                  className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  Upload Labs
                </Link>
                <button
                  type="button"
                  onClick={archivePatient}
                  disabled={archiveLoading}
                  className={`text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors border ${
                    archiveConfirm
                      ? "border-red-600 bg-red-50 text-red-800"
                      : "border-[var(--border-strong)] text-[var(--ink-muted)] hover:text-red-700 hover:border-red-400"
                  } disabled:opacity-50`}
                >
                  {archiveLoading
                    ? "Archiving…"
                    : archiveConfirm
                      ? "Confirm archive"
                      : "Archive Patient"}
                </button>
                {archiveConfirm && !archiveLoading && (
                  <button
                    type="button"
                    onClick={() => setArchiveConfirm(false)}
                    className="text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] px-2"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-[var(--border)]">
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-0.5">Lab Panels</div>
                <div className="font-display text-lg font-semibold text-[var(--ink)]">{panels.length}</div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-0.5">Latest Draw</div>
                <div className="text-sm font-medium text-[var(--ink)]">{formatDate(latestPanel?.drawn_at)}</div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-0.5">Lab Source</div>
                <div className="text-sm font-medium text-[var(--ink)] capitalize">
                  {latestPanel?.lab_name || latestPanel?.source || "—"}
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-1 mb-6 clinic-panel p-1 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => handleTabChange(t.key)}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all whitespace-nowrap px-2 ${
                  tab === t.key
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)]"
                }`}
              >
                {t.label}
              </button>
            ))}
            <Link
              href={`/patients/${id}/test-orders`}
              className="flex-1 py-2 text-sm font-medium rounded-lg transition-all text-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)] border border-dashed border-[var(--border)] whitespace-nowrap px-2"
            >
              Test Orders
            </Link>
          </div>

          {tab === "labs" && (
            <div className="flex gap-2 mb-4">
              {([
                ["biomarkers", "Biomarkers"],
                ["trends", "Trends"],
              ] as [LabsSubTab, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleLabsSub(key)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                    labsSub === key
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                      : "border-[var(--border)] text-[var(--ink-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {tab === "assessment" && (
            <div className="flex gap-2 mb-4">
              {([
                ["core", "PhenoAge & Compounds"],
                ["precision", "Precision Clocks"],
              ] as [AssessmentSubTab, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setAssessmentSub(key);
                    if (key === "core") loadAssessment();
                  }}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                    assessmentSub === key
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                      : "border-[var(--border)] text-[var(--ink-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {tab === "agent" && (
            <div className="flex gap-2 mb-4">
              {([
                ["pipeline", "Pipeline"],
                ["nutrition", "Nutrition"],
              ] as [AgentSubTab, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAgentSub(key)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                    agentSub === key
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                      : "border-[var(--border)] text-[var(--ink-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {error && patient && (
            <div className="mb-4">
              <ClinicMessage error={error} />
            </div>
          )}

          {tab === "overview" && (
            <div className="space-y-8">
              {panels.length === 0 && (
                <ClinicMessage
                  title="No lab panels yet"
                  body="Upload a lab PDF to unlock biomarkers, PhenoAge assessment, trends, and N-of-1 protocols for this patient."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              )}

              <div className="clinic-panel p-5 border-[var(--accent)]/40 bg-[var(--accent-soft)]/40">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)] mb-1">
                      Next action
                    </p>
                    <h2 className="font-display text-xl font-semibold text-[var(--ink)]">
                      {intelSnapshot?.next_action?.label || "Refresh intelligence for next action"}
                    </h2>
                    {intelSnapshot?.next_action?.reason && (
                      <p className="text-sm text-[var(--ink-muted)] mt-1 max-w-2xl">
                        {intelSnapshot.next_action.reason}
                      </p>
                    )}
                    {intelSnapshot?.current_state_label && (
                      <p className="text-xs text-[var(--ink-muted)] mt-2">
                        State: {intelSnapshot.current_state_label}
                        {intelSnapshot.urgency_score != null
                          ? ` · urgency ${Math.round(intelSnapshot.urgency_score * 100)}%`
                          : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {intelSnapshot?.next_action?.cta_url && intelSnapshot.next_action.cta_label && (
                      <Link
                        href={intelSnapshot.next_action.cta_url}
                        className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl"
                      >
                        {intelSnapshot.next_action.cta_label}
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={refreshIntelligence}
                      disabled={intelRefreshing}
                      className="border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] text-sm font-semibold px-4 py-2.5 rounded-xl disabled:opacity-50"
                    >
                      {intelRefreshing ? "Refreshing…" : "Refresh Intelligence"}
                    </button>
                  </div>
                </div>
              </div>

              <IntelligencePanel key={intelKey} patientId={patient.id} initial={intelSnapshot} />

              {activeCompounds.length > 0 && (
                <div className="clinic-panel p-4">
                  <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-3">
                    Active compounds
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {activeCompounds.map((cid) => (
                      <div
                        key={cid}
                        className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-3 py-2"
                      >
                        <span className="text-sm font-medium text-[var(--ink)]">
                          {cid.replace(/_/g, " ")}
                        </span>
                        <button
                          type="button"
                          onClick={() => stopCompound(cid)}
                          disabled={stoppingCompound === cid}
                          className="text-xs font-semibold text-[var(--danger)] hover:underline disabled:opacity-50"
                        >
                          {stoppingCompound === cid ? "Stopping…" : "Stop Compound"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="clinic-panel p-4">
                <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-3">
                  Add clinician note
                </h2>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  rows={3}
                  placeholder="Clinical observation, protocol change, or follow-up note…"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={submitClinicianNote}
                    disabled={noteSaving || !noteText.trim()}
                    className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
                  >
                    {noteSaving ? "Saving…" : "Add Clinician Note"}
                  </button>
                </div>
              </div>

              <div className="clinic-panel p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                      Medications & supplements
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)] mt-1">Persisted on clinical profile</p>
                  </div>
                  {spineHint && <p className="text-[11px] text-[var(--accent)]">{spineHint}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {savedMeds.length === 0 && (
                    <span className="text-xs text-[var(--ink-muted)]">No saved medications yet</span>
                  )}
                  {savedMeds.map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={medsSaving}
                      onClick={() => saveMedications(savedMeds.filter((x) => x !== m))}
                      className="text-xs px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[var(--ink)] hover:border-[var(--danger)]"
                      title="Remove"
                    >
                      {m.replace(/_/g, " ")} ×
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <input
                    value={medDraft}
                    onChange={(e) => setMedDraft(e.target.value)}
                    placeholder="Add medication…"
                    className="text-sm border border-[var(--border)] rounded-lg px-3 py-2 bg-[var(--surface-elevated)] flex-1 min-w-[160px]"
                  />
                  <button
                    type="button"
                    disabled={medsSaving || !medDraft.trim()}
                    onClick={() => {
                      const m = medDraft.trim().toLowerCase().replace(/\s+/g, "_");
                      if (!m) return;
                      const next = savedMeds.includes(m) ? savedMeds : [...savedMeds, m];
                      setMedDraft("");
                      void saveMedications(next);
                    }}
                    className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
                  >
                    {medsSaving ? "Saving…" : "Save med"}
                  </button>
                </div>
                {clinicalProfile?.genetics && (
                  <div className="pt-3 border-t border-[var(--border)]">
                    <div className="text-xs text-[var(--ink-muted)] mb-1.5 uppercase tracking-wide">
                      Genetics (profile)
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {clinicalProfile.genetics.apoe_diplotype && (
                        <span className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-medium">
                          APOE {String(clinicalProfile.genetics.apoe_diplotype)}
                        </span>
                      )}
                      {clinicalProfile.genetics.mthfr_status && (
                        <span className="px-2.5 py-1 rounded-lg bg-[var(--muted)] text-[var(--ink)] font-medium">
                          MTHFR {String(clinicalProfile.genetics.mthfr_status).replace(/_/g, " ")}
                        </span>
                      )}
                      {clinicalProfile.genetics.variants && (
                        <span className="px-2.5 py-1 rounded-lg border border-[var(--border)] text-[var(--ink-muted)]">
                          {Object.keys(clinicalProfile.genetics.variants).length} variants
                        </span>
                      )}
                      {clinicalProfile.genetics.dna_repair && (
                        <span className="px-2.5 py-1 rounded-lg border border-[var(--border)] text-[var(--ink-muted)]">
                          DNA repair genes present
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="clinic-panel p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                      Wearables snapshot
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)] mt-1">
                      HRV, RHR, sleep, steps — durable clinical profile
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveWearables()}
                    disabled={wearSaving}
                    className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
                  >
                    {wearSaving ? "Saving…" : "Save wearables"}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {WEARABLE_EDIT_KEYS.map((k) => (
                    <label key={k} className="text-xs text-[var(--ink-muted)] space-y-1">
                      {k.replace(/_/g, " ")}
                      <input
                        type="number"
                        value={wearDraft[k] ?? ""}
                        onChange={(e) =>
                          setWearDraft((prev) => ({ ...prev, [k]: Number(e.target.value) }))
                        }
                        className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-[var(--surface-elevated)] font-mono"
                      />
                    </label>
                  ))}
                </div>
                {(clinicalProfile?.epigenetic_clocks &&
                  Object.keys(clinicalProfile.epigenetic_clocks).length > 0) ||
                latestClock ? (
                  <div className="text-xs text-[var(--ink-muted)] border-t border-[var(--border)] pt-3 space-y-2">
                    <div className="uppercase tracking-wide text-[10px] font-semibold">
                      Epigenetic clocks
                    </div>
                    {clinicalProfile?.epigenetic_clocks &&
                    Object.keys(clinicalProfile.epigenetic_clocks).length > 0 ? (
                      <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {Object.entries(clinicalProfile.epigenetic_clocks).map(([k, v]) => (
                          <li
                            key={k}
                            className="flex justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--muted)] px-2 py-1.5"
                          >
                            <span className="capitalize truncate">{k.replace(/_/g, " ")}</span>
                            <span className="font-mono text-[var(--ink)] shrink-0">{String(v)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No clock values on clinical profile yet.</p>
                    )}
                    {latestClock && (
                      <p>
                        Last record: {latestClock.captured_at?.slice?.(0, 19) || "—"}
                        {latestClock.phenoage_estimate != null
                          ? ` · PhenoAge ${latestClock.phenoage_estimate}`
                          : ""}
                        {latestClock.bio_age != null ? ` · bio age ${latestClock.bio_age}` : ""}
                        {latestClock.panel_id
                          ? ` · panel ${String(latestClock.panel_id).slice(0, 8)}`
                          : ""}
                      </p>
                    )}
                  </div>
                ) : null}
              </div>

              <div className="clinic-panel p-4 space-y-4">
                <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                  DEXA &amp; nutrition (clinical profile)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Body composition
                    </div>
                    {clinicalProfile?.body_comp &&
                    Object.keys(clinicalProfile.body_comp).length > 0 ? (
                      <ul className="space-y-1">
                        {Object.entries(clinicalProfile.body_comp).map(([k, v]) => (
                          <li key={k} className="flex justify-between gap-3">
                            <span className="text-[var(--ink-muted)] capitalize">
                              {k.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-[var(--ink)]">{String(v)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[var(--ink-muted)]">
                        None on profile yet — save DEXA from Precision Clocks.
                      </p>
                    )}
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Nutrition protocol
                    </div>
                    {clinicalProfile?.active_nutrition_protocol ? (
                      <div>
                        <p className="text-[var(--ink)] capitalize">
                          {String(
                            clinicalProfile.active_nutrition_protocol.preset || "custom"
                          ).replace(/_/g, " ")}
                        </p>
                        {Array.isArray(clinicalProfile.active_nutrition_protocol.foods) &&
                          clinicalProfile.active_nutrition_protocol.foods.length > 0 && (
                            <p className="text-xs text-[var(--ink-muted)] mt-1">
                              {clinicalProfile.active_nutrition_protocol.foods
                                .map(String)
                                .join(", ")}
                            </p>
                          )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--ink-muted)]">
                        None on profile yet — run a diet preset under Pipeline → Nutrition.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-4">
                  Clinical Timeline
                </h2>
                <PatientTimeline patientId={patient.id} refreshKey={timelineRefreshKey} />
              </div>
            </div>
          )}

          {tab === "labs" && labsSub === "biomarkers" && (
            <div>
              {panels.length === 0 ? (
                <ClinicMessage
                  title="No panels yet"
                  body="There are no biomarker panels on this chart. Upload a lab report to populate this view."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              ) : (
                <div className="clinic-panel">
                  <div className="px-4 py-3 border-b border-[var(--border)] flex items-center gap-2 flex-wrap">
                    <div className="flex gap-2 overflow-x-auto flex-1 min-w-0">
                      {panels.map((panel, i) => (
                        <button
                          key={panel.id}
                          type="button"
                          onClick={() => setSelectedPanelIdx(i)}
                          className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            i === selectedPanelIdx
                              ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                              : "bg-[var(--muted)] text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {formatDate(panel.drawn_at)}
                          <span className="ml-1 text-[var(--ink-muted)]">({panel.values.length})</span>
                        </button>
                      ))}
                    </div>
                    {selectedPanel && (
                      <button
                        type="button"
                        onClick={deleteSelectedPanel}
                        disabled={panelDeleting}
                        className="flex-shrink-0 text-xs font-semibold text-[var(--danger)] border border-[var(--danger)]/40 hover:bg-red-50 px-3 py-1.5 rounded-lg disabled:opacity-50"
                      >
                        {panelDeleting ? "Deleting…" : "Delete Panel"}
                      </button>
                    )}
                  </div>
                  <BiomarkerTable values={selectedPanel?.values || []} />
                </div>
              )}
            </div>
          )}

          {tab === "assessment" && assessmentSub === "core" && (
            <div className="space-y-4">
              {!latestPanel ? (
                <ClinicMessage
                  title="Assessment needs a lab panel"
                  body="PhenoAge, hallmarks, and compound ranking require at least one uploaded panel."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              ) : assessLoading ? (
                <ClinicMessage loading title="Running assessment…" body="Computing PhenoAge, hallmarks, and compound recommendations." />
              ) : !assessment ? (
                <div className="clinic-panel p-8 text-center">
                  <p className="text-sm text-[var(--ink-muted)] mb-4">
                    No assessment on file yet. Run one against the latest panel.
                  </p>
                  <button
                    onClick={loadAssessment}
                    className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-5 py-2 rounded-lg"
                  >
                    Run Assessment
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <PhenoAgeGauge
                      chronologicalAge={age}
                      phenoAge={phenoResult?.phenoage_estimate ?? null}
                      tier={phenoResult?.accel_tier || ""}
                    />
                    <div className="clinic-panel p-4">
                      <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">PhenoAge Details</h3>
                      {phenoResult ? (
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-[var(--ink-muted)]">Biological Age</span>
                            <span className="font-semibold text-[var(--ink)]">
                              {phenoResult.phenoage_estimate?.toFixed(1) ?? "—"} yrs
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[var(--ink-muted)]">Acceleration</span>
                            <span className={`font-semibold ${
                              (phenoResult.phenoage_acceleration || 0) > 0 ? "text-red-600" : "text-[var(--accent)]"
                            }`}>
                              {phenoResult.phenoage_acceleration != null
                                ? `${phenoResult.phenoage_acceleration > 0 ? "+" : ""}${phenoResult.phenoage_acceleration.toFixed(1)} yrs`
                                : "—"}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[var(--ink-muted)]">Tier</span>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${tierColor(phenoResult.accel_tier)}`}>
                              {phenoResult.accel_tier_label}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[var(--ink-muted)]">Components</span>
                            <span className="text-[var(--ink)]">{phenoResult.components_used}/9</span>
                          </div>
                          {phenoResult.missing_components?.length > 0 && (
                            <div className="text-xs text-[var(--ink-muted)] mt-1">
                              Missing: {phenoResult.missing_components.join(", ")}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-[var(--ink-muted)]">Insufficient biomarker data for PhenoAge.</p>
                      )}
                    </div>
                  </div>

                  {assessment.hallmark_result && (
                    <div className="clinic-panel p-4">
                      <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">Hallmarks of Aging</h3>
                      {assessment.hallmark_result.narrative && (
                        <p className="text-sm text-[var(--ink-muted)] mb-3 leading-relaxed">
                          {assessment.hallmark_result.narrative}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {assessment.hallmark_result.hallmarks_activated?.map((h) => (
                          <button
                            key={h}
                            type="button"
                            onClick={() => loadHallmarkNarrative(h)}
                            className="px-2.5 py-1 bg-orange-50 text-orange-700 text-xs font-medium rounded-full border border-orange-100 hover:border-orange-300 transition-colors"
                            title="Load clinical narrative"
                          >
                            {h.replace(/_/g, " ")}
                            <span className="ml-1.5 font-semibold text-orange-800/80">
                              {hallmarkLoading === h
                                ? "…"
                                : hallmarkOpen === h
                                  ? "Hide"
                                  : "Clinical Narrative"}
                            </span>
                          </button>
                        ))}
                      </div>
                      {hallmarkOpen && (
                        <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-3 text-sm">
                          {(() => {
                            const ev = hallmarkEvidence[hallmarkOpen];
                            if (!ev) {
                              return (
                                <p className="text-xs text-[var(--ink-muted)]">
                                  Loading clinical narrative…
                                </p>
                              );
                            }
                            if ("offline" in ev && ev.offline) {
                              return (
                                <p className="text-xs text-amber-800">
                                  Offline / unavailable: {ev.message}
                                </p>
                              );
                            }
                            if (!("offline" in ev)) {
                              return (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-medium text-[var(--ink)]">
                                      {ev.headline || hallmarkOpen.replace(/_/g, " ")}
                                    </span>
                                    <span className="text-xs text-[var(--ink-muted)]">
                                      {ev.evidence_tier}
                                    </span>
                                  </div>
                                  <p className="text-sm text-[var(--ink)] leading-relaxed">
                                    {ev.narrative}
                                  </p>
                                  {ev.citations?.length > 0 && (
                                    <p className="text-xs text-[var(--ink-muted)]">
                                      PMIDs: {ev.citations.join(", ")}
                                    </p>
                                  )}
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="clinic-panel p-4">
                    <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">
                      Compound Recommendations
                      <span className="ml-2 text-xs font-normal text-[var(--ink-muted)]">(RUO — not prescriptive)</span>
                    </h3>
                    <CompoundRecsTable
                      recs={assessment.compound_recommendations || []}
                      patientId={id}
                      onCompoundStarted={() => {
                        refreshActiveCompounds();
                        bumpTimeline();
                        refreshIntelligence();
                      }}
                    />
                  </div>
                </>
              )}

              {latestPanel && (
                <MedCompoundSafety
                  patientId={id}
                  age={patient.age}
                  sex={patient.sex}
                  panel={latestPanel}
                />
              )}
            </div>
          )}

          {tab === "assessment" && assessmentSub === "precision" && (
            <PrecisionSuitePanel
              patientId={id}
              age={patient.age}
              sex={patient.sex}
              panel={latestPanel}
            />
          )}

          {tab === "labs" && labsSub === "trends" && (
            <div className="space-y-4">
              {panels.length === 0 ? (
                <ClinicMessage
                  title="No panels for trends"
                  body="Upload at least two lab draws to compare biomarkers over time."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              ) : panels.length < 2 ? (
                <ClinicMessage
                  title="Need a second panel"
                  body={`Only ${panels.length} panel on file. Upload another draw to unlock longitudinal trends.`}
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload another panel"
                />
              ) : (
                <>
                  <BiomarkerDeltaMatrix
                    delta={deltaResult}
                    loading={deltaLoading}
                    error={deltaError}
                    markerDisplay={Object.fromEntries(
                      (latestPanel?.values || []).map((v) => [
                        v.marker_key,
                        v.marker_display || v.marker_key,
                      ])
                    )}
                  />

                  {longitudinal?.phenoage_trajectory && (
                    <div className="clinic-panel p-4">
                      <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">PhenoAge Trajectory</h3>
                      <BiomarkerTrendChart
                        data={longitudinal.phenoage_trajectory
                          .filter((p: any) => p.phenoage_estimate != null)
                          .map((p: any) => ({ date: p.drawn_at, value: p.phenoage_estimate }))}
                        markerKey="phenoage"
                        markerDisplay="Biological Age (PhenoAge)"
                        unit="yrs"
                        refLow={age - 2}
                        refHigh={age + 2}
                        color="#0d6b56"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    {trendMarkers
                      .filter((mk) => (trendData[mk]?.length || 0) >= 2)
                      .map((mk) => {
                        const vals = trendData[mk];
                        const refVals = latestPanel?.values.find((v) => v.marker_key === mk);
                        return (
                          <BiomarkerTrendChart
                            key={mk}
                            data={vals}
                            markerKey={mk}
                            markerDisplay={refVals?.marker_display || mk}
                            unit={refVals?.unit || undefined}
                            refLow={refVals?.ref_low}
                            refHigh={refVals?.ref_high}
                            color="#0d6b56"
                          />
                        );
                      })}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "nof1" && (
            <div className="space-y-4">
              <div className="clinic-panel p-4">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink)]">N-of-1 Trial Protocol</h3>
                    <p className="text-xs text-[var(--ink-muted)] mt-1">
                      20-week ABAB crossover (baseline → intervention → washout → re-measure). RUO — clinician-in-the-loop.
                    </p>
                  </div>
                  <div className="flex gap-2 items-center">
                    <select
                      value={nof1Compound}
                      onChange={(e) => setNof1Compound(e.target.value)}
                      className="text-sm border border-[var(--border)] rounded-lg px-3 py-2 bg-[var(--surface-elevated)]"
                    >
                      {compoundOptions.map((c) => (
                        <option key={c} value={c}>{String(c).replace(/_/g, " ")}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => loadNof1(nof1Compound)}
                      className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-lg"
                    >
                      Generate
                    </button>
                  </div>
                </div>
              </div>

              {panels.length === 0 ? (
                <ClinicMessage
                  title="N-of-1 needs lab context"
                  body="Upload a panel and run assessment before generating an N-of-1 trial protocol."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              ) : nof1Loading ? (
                <ClinicMessage loading title="Generating N-of-1 protocol…" body="Building ABAB crossover design and monitoring schedule." />
              ) : nof1 ? (
                (() => {
                  const phases = nof1?.design?.phases || nof1?.phases;
                  const totalWeeks =
                    nof1?.design?.total_duration_weeks || nof1?.total_duration_weeks;
                  const designType = nof1?.design?.type;
                  const evidenceTier = nof1?.evidence_tier || nof1?.evidence_tier_label;
                  const monitoringDraws =
                    nof1?.monitoring_schedule?.draws ||
                    nof1?.monitoring_schedule?.lab_draws ||
                    nof1?.design?.primary_endpoint_timepoints_weeks;
                  const phaseList = Array.isArray(phases)
                    ? phases
                    : phases
                      ? Object.entries(phases).map(([k, v]) => ({ name: k, ...(v as any) }))
                      : [];
                  const dose =
                    nof1.dose || nof1.dose_info || nof1.protocol?.dose || nof1.recommended_dose;
                  const expectedDeltas =
                    nof1.expected_biomarker_deltas ||
                    nof1.expected_deltas ||
                    nof1.biomarker_deltas ||
                    nof1.endpoints?.expected_deltas;
                  const mrAnchor =
                    nof1.mr_causal_anchor || nof1.mr_anchor || nof1.causal_anchor;
                  const stopping =
                    nof1.stopping_criteria || nof1.safety_stopping_criteria || nof1.stop_rules;
                  return (
                <div className="clinic-panel p-5 space-y-4">
                  <div className="flex flex-wrap gap-3 text-sm">
                    <span className="px-2.5 py-1 rounded-full bg-[var(--muted)] text-[var(--ink)] font-mono text-xs">
                      {nof1.trial_id || nof1.protocol_id || "protocol"}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium">
                      {(nof1.compound_id || nof1Compound || "").replace(/_/g, " ")}
                    </span>
                    {evidenceTier && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium">
                        {formatAny(evidenceTier)}
                      </span>
                    )}
                    {designType && (
                      <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 text-xs font-medium">
                        {String(designType).replace(/_/g, " ")}
                      </span>
                    )}
                    {totalWeeks != null && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--muted)] text-[var(--ink-muted)] text-xs font-medium">
                        {totalWeeks} weeks
                      </span>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="border border-[var(--border)] rounded-lg p-3">
                      <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-1">Dose</div>
                      <div className="text-sm text-[var(--ink)]">
                        {typeof dose === "string"
                          ? dose
                          : dose
                            ? [dose.range_mg && `${dose.range_mg} mg`, dose.frequency, dose.dose, dose.amount]
                                .filter(Boolean)
                                .join(" · ") || formatAny(dose)
                            : "See protocol details"}
                      </div>
                    </div>
                    <div className="border border-[var(--border)] rounded-lg p-3">
                      <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-1">MR Causal Anchor</div>
                      <div className="text-sm text-[var(--ink)]">
                        {typeof mrAnchor === "string"
                          ? mrAnchor
                          : mrAnchor
                            ? [mrAnchor.citation, mrAnchor.clock, mrAnchor.p_value != null && `p=${mrAnchor.p_value}`]
                                .filter(Boolean)
                                .join(" · ") || formatAny(mrAnchor)
                            : "Not specified"}
                      </div>
                    </div>
                    <div className="border border-[var(--border)] rounded-lg p-3">
                      <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-1">Expected Biomarker Deltas</div>
                      <div className="text-sm text-[var(--ink)] space-y-1">
                        {Array.isArray(expectedDeltas) ? (
                          expectedDeltas.map((d: any, i: number) => (
                            <div key={i}>
                              {typeof d === "string"
                                ? d
                                : `${d.marker || d.biomarker || d.key || "marker"}: ${d.delta || d.expected || formatAny(d)}`}
                            </div>
                          ))
                        ) : expectedDeltas && typeof expectedDeltas === "object" ? (
                          Object.entries(expectedDeltas).map(([k, v]) => (
                            <div key={k}>{k.replace(/_/g, " ")}: {formatAny(v)}</div>
                          ))
                        ) : (
                          <span className="text-[var(--ink-muted)]">Not specified</span>
                        )}
                      </div>
                    </div>
                    <div className="border border-[var(--border)] rounded-lg p-3">
                      <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-1">Stopping Criteria</div>
                      <div className="text-sm text-[var(--ink)]">
                        {Array.isArray(stopping) ? (
                          <ul className="list-disc pl-4 space-y-1">
                            {stopping.map((s: any, i: number) => (
                              <li key={i}>{typeof s === "string" ? s : s.rule || s.message || formatAny(s)}</li>
                            ))}
                          </ul>
                        ) : stopping ? (
                          formatAny(stopping)
                        ) : (
                          <span className="text-[var(--ink-muted)]">Not specified</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {phaseList.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {phaseList.map((phase: any, i: number) => (
                        <div key={i} className="border border-[var(--border)] rounded-lg p-3">
                          <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-1">
                            {phase.name || phase.phase || `Phase ${i + 1}`}
                          </div>
                          <div className="text-sm text-[var(--ink)]">
                            {phase.duration_weeks ? `${phase.duration_weeks} weeks` : null}
                            {phase.instructions
                              ? ` — ${phase.instructions}`
                              : phase.description
                                ? ` — ${phase.description}`
                                : null}
                            {!phase.duration_weeks && !phase.description && !phase.instructions
                              ? JSON.stringify(phase).slice(0, 160)
                              : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {Array.isArray(monitoringDraws) && monitoringDraws.length > 0 && (
                    <div className="text-sm text-[var(--ink-muted)]">
                      <span className="font-medium text-[var(--ink)]">Monitoring draws: </span>
                      {monitoringDraws
                        .map((d: any) =>
                          typeof d === "number"
                            ? `week ${d}`
                            : d?.week != null
                              ? `week ${d.week}`
                              : d?.label || JSON.stringify(d)
                        )
                        .join(", ")}
                    </div>
                  )}
                  {nof1.safety_flags?.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <div className="text-xs font-semibold text-amber-800 mb-1">Safety flags</div>
                      <ul className="text-sm text-amber-900 list-disc pl-5 space-y-1">
                        {nof1.safety_flags.map((f: any, i: number) => (
                          <li key={i}>{typeof f === "string" ? f : f.message || JSON.stringify(f)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <details className="text-xs text-[var(--ink-muted)]">
                    <summary className="cursor-pointer hover:text-[var(--ink)] font-medium">Raw JSON</summary>
                    <pre className="mt-2 text-xs bg-[var(--muted)] border border-[var(--border)] rounded-lg p-3 overflow-auto max-h-80 text-[var(--ink)]">
                      {JSON.stringify(nof1, null, 2)}
                    </pre>
                  </details>
                </div>
                  );
                })()
              ) : (
                <ClinicMessage
                  title="No N-of-1 protocol yet"
                  body="Select a compound above, then generate a 20-week ABAB crossover protocol."
                />
              )}
            </div>
          )}

          {tab === "agent" && agentSub === "pipeline" && (
            <div className="space-y-4">
              <div className="clinic-panel p-4">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Clinical Pipeline Assessment</h3>
                    <p className="text-xs text-[var(--ink-muted)] mt-1">
                      6-step clinical pipeline on <code className="font-mono">/api/v1/longevity/agent/assess</code>.
                      Uses latest panel biomarkers + age/sex + optional wearables.
                    </p>
                  </div>
                  <div className="flex gap-2 items-center flex-wrap">
                    <select
                      value={wearablePreset}
                      onChange={(e) => setWearablePreset(e.target.value as keyof typeof WEARABLE_PRESETS)}
                      className="text-sm border border-[var(--border)] rounded-lg px-3 py-2 bg-[var(--surface-elevated)]"
                    >
                      <option value="blank">Wearables: blank</option>
                      <option value="athletic">Wearables: athletic</option>
                      <option value="sedentary">Wearables: sedentary</option>
                    </select>
                    <button
                      onClick={runAgentAssess}
                      disabled={agentLoading}
                      className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg"
                    >
                      {agentLoading ? "Running…" : "Run Clinical Pipeline"}
                    </button>
                  </div>
                </div>
              </div>

              {!latestPanel && (
                <ClinicMessage
                  title="Needs a lab panel"
                  body="Upload labs first so the agent pipeline has biomarker input."
                  actionHref={`/patients/${id}/upload`}
                  actionLabel="Upload labs"
                />
              )}

              {agentLoading && (
                <ClinicMessage loading title="Running clinical pipeline…" body="biomarker → genetics → cardiovascular → longitudinal → gaps → report." />
              )}

              {agentResult && !agentLoading && (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Biological Age</h4>
                      <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                        {bioAge?.phenoage_estimate?.toFixed?.(1) ??
                          bioAge?.estimate?.toFixed?.(1) ??
                          bioAge?.biological_age?.toFixed?.(1) ??
                          formatAny(bioAge?.phenoage_estimate ?? bioAge)}
                        <span className="text-sm font-normal text-[var(--ink-muted)] ml-1">yr</span>
                      </div>
                      {(bioAge?.age_acceleration != null || bioAge?.phenoage_acceleration != null) && (
                        <p className="text-sm text-[var(--ink-muted)] mt-1">
                          Acceleration:{" "}
                          <span className="font-semibold text-[var(--ink)]">
                            {((bioAge.age_acceleration ?? bioAge.phenoage_acceleration) > 0 ? "+" : "")}
                            {(bioAge.age_acceleration ?? bioAge.phenoage_acceleration).toFixed?.(1)} yr
                          </span>
                        </p>
                      )}
                    </div>
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Cardiovascular Risk</h4>
                      <div className="text-sm text-[var(--ink)] space-y-1">
                        {cardio ? (
                          <>
                            <div>ASCVD: <strong>{formatAny(cardio.ascvd_10yr_risk ?? cardio.risk_pct ?? cardio.tier)}</strong></div>
                            {cardio.risk_category && <div>Category: {formatAny(cardio.risk_category)}</div>}
                            {cardio.summary && <p className="text-[var(--ink-muted)] text-xs mt-1">{formatAny(cardio.summary)}</p>}
                          </>
                        ) : (
                          <span className="text-[var(--ink-muted)]">No cardiovascular block returned</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="clinic-panel p-4">
                    <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Wearable Summary</h4>
                    {wearable ? (
                      <div className="grid sm:grid-cols-3 gap-2 text-sm">
                        {Object.entries(wearable.scored_metrics || wearable).slice(0, 9).map(([k, v]) => (
                          <div key={k} className="rounded-lg border border-[var(--border)] p-2">
                            <div className="text-xs text-[var(--ink-muted)]">{k.replace(/_/g, " ")}</div>
                            <div className="font-medium text-[var(--ink)]">
                              {typeof v === "object" && v !== null
                                ? formatAny((v as any).tier || (v as any).value || v)
                                : formatAny(v)}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-[var(--ink-muted)]">No wearable data scored (blank preset or unavailable).</p>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Gaps</h4>
                      <div className="text-sm text-[var(--ink)]">
                        {Array.isArray(gaps) ? (
                          <ul className="list-disc pl-4 space-y-1">
                            {gaps.slice(0, 12).map((g: any, i: number) => (
                              <li key={i}>{typeof g === "string" ? g : g.marker || g.gap || formatAny(g)}</li>
                            ))}
                          </ul>
                        ) : gaps ? (
                          <pre className="text-xs overflow-auto max-h-40">{JSON.stringify(gaps, null, 2)}</pre>
                        ) : (
                          <span className="text-[var(--ink-muted)]">No gaps reported</span>
                        )}
                      </div>
                    </div>
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Completeness</h4>
                      <div className="text-sm text-[var(--ink)]">
                        {completeness ? (
                          typeof completeness === "number" ? (
                            <span className="font-display text-2xl font-semibold">{completeness}</span>
                          ) : (
                            <div className="space-y-1">
                              {completeness.score != null && <div>Score: <strong>{formatAny(completeness.score)}</strong></div>}
                              {completeness.data_completeness_score != null && (
                                <div>Score: <strong>{formatAny(completeness.data_completeness_score)}</strong></div>
                              )}
                              {completeness.recommendation && <p className="text-xs text-[var(--ink-muted)]">{completeness.recommendation}</p>}
                              {!completeness.score && !completeness.data_completeness_score && !completeness.recommendation && (
                                <pre className="text-xs overflow-auto max-h-40">{JSON.stringify(completeness, null, 2)}</pre>
                              )}
                            </div>
                          )
                        ) : agentResult?.data_completeness_score != null ? (
                          <span className="font-display text-2xl font-semibold">{agentResult.data_completeness_score}</span>
                        ) : (
                          <span className="text-[var(--ink-muted)]">Not reported</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="clinic-panel p-4">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                          Pipeline Health
                        </h4>
                        <p className="text-xs text-[var(--ink-muted)] mt-1">
                          Agents run, errors, and data completeness — clinician summary
                          {agentStatusPolling ? " · refreshing status…" : ""}
                          {agentResult?.run_id ? (
                            <span className="font-mono ml-1">· run {String(agentResult.run_id).slice(0, 8)}</span>
                          ) : null}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold px-2 py-1 rounded-md border ${
                          pipelineOverall === "healthy"
                            ? "border-[var(--accent)]/40 text-[var(--accent)] bg-[var(--accent-soft)]"
                            : "border-amber-300 text-amber-900 bg-amber-50"
                        }`}
                      >
                        {pipelineOverall}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-4">
                      <div>
                        <div className="text-xs text-[var(--ink-muted)]">Agents run</div>
                        <div className="font-display text-xl font-semibold text-[var(--ink)]">
                          {agentsCompleted}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[var(--ink-muted)]">Failures</div>
                        <div className="font-display text-xl font-semibold text-[var(--ink)]">
                          {agentsErrored}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[var(--ink-muted)]">Duration</div>
                        <div className="font-display text-xl font-semibold text-[var(--ink)]">
                          {pipelineHealth?.total_duration_ms != null
                            ? `${Math.round(Number(pipelineHealth.total_duration_ms))} ms`
                            : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[var(--ink-muted)]">Completeness</div>
                        <div className="font-display text-xl font-semibold text-[var(--ink)]">
                          {completenessScore != null ? completenessScore : "—"}
                          {completenessScore != null ? (
                            <span className="text-xs font-normal text-[var(--ink-muted)] ml-1">/100</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    {agentsRun.length > 0 && (
                      <div className="mb-3">
                        <div className="text-xs text-[var(--ink-muted)] mb-1">Agent sequence</div>
                        <p className="text-xs text-[var(--ink)] leading-relaxed">
                          {agentsRun.map((a) => a.replace(/_/g, " ")).join(" → ")}
                        </p>
                      </div>
                    )}
                    {agentErrors.length > 0 && (
                      <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2">
                        <div className="text-xs font-semibold text-amber-900 mb-1">Pipeline errors</div>
                        <ul className="text-xs text-amber-900 space-y-1 list-disc pl-4">
                          {agentErrors.slice(0, 8).map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {reportKeys.length > 0 && (
                      <div>
                        <div className="text-xs text-[var(--ink-muted)] mb-1">Report sections returned</div>
                        <p className="text-xs text-[var(--ink)] leading-relaxed">
                          {reportKeys.map((k) => k.replace(/_/g, " ")).join(" · ")}
                        </p>
                      </div>
                    )}
                    {!pipelineHealth && !agentsRun.length && (
                      <p className="text-sm text-[var(--ink-muted)]">No pipeline health payload</p>
                    )}
                  </div>

                  <div className="clinic-panel p-4">
                    <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
                      Audit Log
                    </h4>
                    {Array.isArray(auditLog) && auditLog.length > 0 ? (
                      <ul className="space-y-2 text-sm">
                        {auditLog.map((entry: any, i: number) => {
                          const ok = entry.status === "ok";
                          const failed = entry.status === "error";
                          return (
                            <li
                              key={i}
                              className="flex items-start justify-between gap-3 border border-[var(--border)] rounded-lg p-2.5"
                            >
                              <div>
                                <div className="font-medium text-[var(--ink)]">
                                  {(entry.agent || entry.step || entry.name || `step ${i + 1}`).replace(
                                    /_/g,
                                    " "
                                  )}
                                </div>
                                {entry.error && (
                                  <p className="text-xs text-red-700 mt-1">{entry.error}</p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <span
                                  className={`text-xs font-semibold px-2 py-0.5 rounded ${
                                    ok
                                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                      : failed
                                        ? "bg-red-50 text-red-700"
                                        : "bg-[var(--muted)] text-[var(--ink-muted)]"
                                  }`}
                                >
                                  {entry.status || "—"}
                                </span>
                                {entry.duration_ms != null && (
                                  <div className="text-xs text-[var(--ink-muted)] mt-1 font-mono">
                                    {entry.duration_ms} ms
                                  </div>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="text-sm text-[var(--ink-muted)]">No audit log</p>
                    )}
                  </div>

                  <details className="text-xs text-[var(--ink-muted)]">
                    <summary className="cursor-pointer hover:text-[var(--ink)]">Raw agent response</summary>
                    <pre className="mt-2 bg-[var(--muted)] border border-[var(--border)] rounded-lg p-3 overflow-auto max-h-80">
                      {JSON.stringify(agentResult, null, 2)}
                    </pre>
                  </details>
                </div>
              )}
            </div>
          )}

          {tab === "agent" && agentSub === "nutrition" && (
            <div className="space-y-4">
              <div className="clinic-panel p-4">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Dietary Longevity Analysis</h3>
                    <p className="text-xs text-[var(--ink-muted)] mt-1">
                      Maps foods → compounds → hallmark coverage. Choose a diet preset to analyze.
                    </p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {(Object.keys(DIET_PRESETS) as Array<keyof typeof DIET_PRESETS>).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => runNutrition(key)}
                        disabled={nutritionLoading}
                        className={`text-xs font-semibold px-3 py-2 rounded-lg border transition-colors ${
                          dietPreset === key && nutritionResult
                            ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                            : "bg-[var(--surface-elevated)] text-[var(--ink)] border-[var(--border)] hover:border-[var(--accent)]"
                        }`}
                      >
                        {key.replace(/_/g, " ")}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {nutritionLoading && (
                <ClinicMessage loading title="Analyzing diet…" body="Scoring hallmark coverage and priority supplements." />
              )}

              {nutritionResult && !nutritionLoading && (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="clinic-panel p-4 text-center">
                      <div className="text-xs text-[var(--ink-muted)] mb-1">Dietary Score</div>
                      <div className="font-display text-3xl font-semibold text-[var(--accent)]">
                        {Math.round((nutritionResult.overall_dietary_score || 0) * 100)}
                      </div>
                    </div>
                    <div className="clinic-panel p-4 text-center">
                      <div className="text-xs text-[var(--ink-muted)] mb-1">Tier</div>
                      <div className="font-display text-xl font-semibold text-[var(--ink)]">
                        {nutritionResult.overall_tier || "—"}
                      </div>
                    </div>
                    <div className="clinic-panel p-4 text-center">
                      <div className="text-xs text-[var(--ink-muted)] mb-1">Compounds</div>
                      <div className="font-display text-xl font-semibold text-[var(--ink)]">
                        {nutritionResult.compound_count ?? nutritionResult.active_compounds?.length ?? 0}
                      </div>
                    </div>
                  </div>

                  {nutritionResult.active_compounds?.length > 0 && (
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Active Compounds</h4>
                      <div className="flex flex-wrap gap-2">
                        {nutritionResult.active_compounds.map((c: string) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              nutritionApi.getCompound(c).then(setCompoundDetail).catch((e) => setError(e.message))
                            }
                            className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors"
                          >
                            {c.replace(/_/g, " ")}
                          </button>
                        ))}
                      </div>
                      {compoundDetail && (
                        <div className="mt-3 rounded-lg border border-[var(--border)] p-3 text-sm">
                          <div className="font-semibold text-[var(--ink)] mb-1">
                            {compoundDetail.display_name || compoundDetail.id || "Compound"}
                          </div>
                          <pre className="text-xs text-[var(--ink-muted)] overflow-auto max-h-40">
                            {JSON.stringify(compoundDetail, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {nutritionResult.hallmark_scores && (
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-3">Hallmark Coverage</h4>
                      <div className="space-y-2">
                        {Object.entries(nutritionResult.hallmark_scores).map(([hm, info]: [string, any]) => {
                          const score = typeof info === "number" ? info : info?.score ?? 0;
                          const tier = typeof info === "object" ? info?.tier : null;
                          return (
                            <div key={hm}>
                              <div className="flex justify-between text-xs mb-1">
                                <span className="font-medium text-[var(--ink)]">{hm.replace(/_/g, " ")}</span>
                                <span className="text-[var(--ink-muted)]">
                                  {Math.round(score * 100)}%{tier ? ` · ${tier}` : ""}
                                </span>
                              </div>
                              <div className="h-2 bg-[var(--muted)] rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[var(--accent)] rounded-full"
                                  style={{ width: `${Math.min(100, Math.round(score * 100))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {nutritionResult.gap_analysis?.priority_supplements?.length > 0 && (
                    <div className="clinic-panel p-4">
                      <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">Priority Supplements</h4>
                      <ul className="space-y-2 text-sm">
                        {nutritionResult.gap_analysis.priority_supplements.map((s: any, i: number) => (
                          <li key={i} className="border border-[var(--border)] rounded-lg p-2">
                            {typeof s === "string" ? s : (
                              <>
                                <span className="font-medium text-[var(--ink)]">
                                  {s.compound || s.name || s.supplement || "Supplement"}
                                </span>
                                {s.reason || s.rationale ? (
                                  <span className="text-[var(--ink-muted)]"> — {s.reason || s.rationale}</span>
                                ) : null}
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <details className="text-xs text-[var(--ink-muted)]">
                    <summary className="cursor-pointer hover:text-[var(--ink)]">Raw nutrition response</summary>
                    <pre className="mt-2 bg-[var(--muted)] border border-[var(--border)] rounded-lg p-3 overflow-auto max-h-80">
                      {JSON.stringify(nutritionResult, null, 2)}
                    </pre>
                  </details>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <PatientEditDrawer
        open={editOpen}
        patient={patient}
        onClose={() => setEditOpen(false)}
        onSaved={(p) => setPatient(p)}
      />
    </div>
  );
}
