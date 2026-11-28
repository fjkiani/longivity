"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  patientsApi,
  panelsApi,
  assessmentApi,
  precisionApi,
  intelligenceApi,
  timelineApi,
  Patient,
  Panel,
  Assessment,
  MrAnchor,
  IntelligenceResponse,
  TimelineEvent,
  ClinicalProfile,
} from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import ClinicMessage, { isUnauthorizedMessage } from "@/components/ClinicMessage";
import { evidenceTierLabel, formatDate } from "@/lib/utils";

type DoseObject = {
  range_mg?: string;
  range_mcg?: string;
  frequency?: string;
  source_pmid?: string;
  context?: string;
  source_note?: string;
};

function formatDose(dose: string | DoseObject | null | undefined): string | null {
  if (!dose) return null;
  if (typeof dose === "string") return dose;
  const amount = dose.range_mg
    ? `${dose.range_mg} mg`
    : dose.range_mcg
      ? `${dose.range_mcg} mcg`
      : null;
  const parts = [amount, dose.frequency || null, dose.source_pmid ? `PMID ${dose.source_pmid}` : null].filter(
    Boolean
  );
  return parts.length ? parts.join(" · ") : null;
}

function formatMrAnchor(anchor: MrAnchor | string | null | undefined): string | null {
  if (!anchor) return null;
  if (typeof anchor === "string") return anchor;
  const proxyBit = anchor.is_proxy
    ? `PROXY exposure: ${anchor.proxy_exposure || anchor.exposure || "pathway instrument"} (not direct compound MR)`
    : null;
  const bits = [
    proxyBit,
    anchor.citation,
    anchor.clock ? `clock: ${anchor.clock}` : null,
    anchor.method ? `method: ${anchor.method}` : null,
    anchor.direction ? `dir: ${anchor.direction}` : null,
    anchor.p_value != null ? `p=${anchor.p_value}` : null,
    anchor.pmid != null ? `PMID ${anchor.pmid}` : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : anchor.note || null;
}

function panelValue(panel: Panel | null | undefined, keys: string[]): number | undefined {
  if (!panel?.values?.length) return undefined;
  for (const key of keys) {
    const hit = panel.values.find(
      (v) => v.marker_key === key || v.marker_key.replace(/_/g, "") === key.replace(/_/g, "")
    );
    if (hit && Number.isFinite(hit.value)) return hit.value;
  }
  return undefined;
}

function toSexCode(sex: string | null | undefined): "M" | "F" | null {
  if (!sex) return null;
  const s = sex.toLowerCase();
  if (s === "m" || s === "male") return "M";
  if (s === "f" || s === "female") return "F";
  return null;
}

/** Compounds with a start event and no later stop for the same compound_id. */
function activeCompoundsFromTimeline(events: TimelineEvent[]): Array<{ id: string; label: string }> {
  const sorted = [...events].sort((a, b) => (a.event_at < b.event_at ? 1 : -1));
  const decided = new Set<string>();
  const active: Array<{ id: string; label: string }> = [];
  for (const e of sorted) {
    const cid = String(e.payload?.compound_id || "");
    if (!cid || decided.has(cid)) continue;
    if (e.event_type === "compound_stopped") {
      decided.add(cid);
    } else if (e.event_type === "compound_started") {
      decided.add(cid);
      const label =
        String(e.payload?.display_name || e.payload?.compound_name || e.summary || cid).trim() ||
        cid;
      active.push({ id: cid, label });
    }
  }
  return active;
}

export default function ClinicalReportPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [longitudinal, setLongitudinal] = useState<any>(null);
  const [cardioRisk, setCardioRisk] = useState<Record<string, any> | null>(null);
  const [fullAssessment, setFullAssessment] = useState<Record<string, any> | null>(null);
  const [intel, setIntel] = useState<IntelligenceResponse | null>(null);
  const [clinicalProfile, setClinicalProfile] = useState<ClinicalProfile | null>(null);
  const [activeCompounds, setActiveCompounds] = useState<Array<{ id: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
      return;
    }
    // Clear prior report on id change — avoid ghost chart after demo recycle 404.
    setLoading(true);
    setError("");
    setPatient(null);
    setPanels([]);
    setAssessment(null);
    setLongitudinal(null);
    setIntel(null);
    setClinicalProfile(null);
    setCardioRisk(null);
    setFullAssessment(null);
    setActiveCompounds([]);
    Promise.all([
      patientsApi.get(id),
      panelsApi.list(id),
      assessmentApi.getAssessment(id).catch(() => null),
      assessmentApi.getLongitudinal(id).catch(() => null),
      intelligenceApi.getPatientIntelligence(id).catch(() => null),
      timelineApi.getTimeline(id).catch(() => null),
      patientsApi.getClinicalProfile(id).catch(() => null),
    ])
      .then(async ([p, pnls, a, l, intelRes, timeline, profileRes]) => {
        setPatient(p);
        setPanels(pnls);
        setAssessment(a);
        setLongitudinal(l);
        setIntel(intelRes);
        setClinicalProfile(profileRes?.clinical_profile ?? null);
        setActiveCompounds(activeCompoundsFromTimeline(timeline?.events || []));

        const latest = pnls[0] || null;
        const sexCode = toSexCode(p.sex);
        const age = p.age;
        const tc = panelValue(latest, ["total_cholesterol", "total_chol", "cholesterol"]);
        const hdl = panelValue(latest, ["hdl_cholesterol", "hdl"]);
        const sbp = panelValue(latest, ["systolic_bp", "sbp"]) ?? 122;

        const biomarkerDict: Record<string, number> = {};
        (latest?.values || []).forEach((v) => {
          if (Number.isFinite(v.value)) biomarkerDict[v.marker_key] = v.value;
        });

        const tasks: Promise<void>[] = [];

        if (age != null && sexCode && tc != null && hdl != null) {
          tasks.push(
            precisionApi
              .cardiovascularRisk({
                age,
                sex: sexCode,
                biomarkers: {
                  total_cholesterol: tc,
                  hdl_cholesterol: hdl,
                  systolic_bp: sbp,
                },
              })
              .then((r) => setCardioRisk(r))
              .catch(() => setCardioRisk(null))
          );
        }

        if (Object.keys(biomarkerDict).length > 0 || age != null) {
          tasks.push(
            precisionApi
              .fullAssessment({
                biomarkers: biomarkerDict,
                age: age ?? undefined,
                chronological_age: age ?? undefined,
                sex: p.sex ?? undefined,
                patient_id: id,
              })
              .then((r) => setFullAssessment(r))
              .catch(() => setFullAssessment(null))
          );
        }

        await Promise.all(tasks);
      })
      .catch((e) => {
        setPatient(null);
        setPanels([]);
        setError(e.message || "Failed to load report");
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  if (loading) {
    return (
      <div className="flex h-screen clinic-shell">
        <div className="no-print">
          <Sidebar />
        </div>
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage loading title="Preparing clinical report…" body="Loading panels and assessment." className="max-w-md w-full" />
        </main>
      </div>
    );
  }

  if (!patient) {
    const unauthorized = isUnauthorizedMessage(error);
    return (
      <div className="flex h-screen clinic-shell">
        <div className="no-print">
          <Sidebar />
        </div>
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage
            className="max-w-md w-full"
            title={unauthorized ? "Session required" : "Patient not found"}
            error={error || "Patient not found"}
            actionHref={unauthorized ? undefined : "/patients"}
            actionLabel={unauthorized ? undefined : "Back to patients"}
          />
        </main>
      </div>
    );
  }

  const latest = panels[0];
  const pheno = assessment?.phenoage_result;
  const hallmarks = assessment?.hallmark_result;
  const compounds = assessment?.compound_recommendations || [];
  const chronoAge = patient.age ?? null;
  const bioAge = pheno?.phenoage_estimate ?? pheno?.estimate ?? null;
  const accel = pheno?.phenoage_acceleration ?? pheno?.age_acceleration ?? null;
  const traj = longitudinal?.phenoage_trajectory || [];

  const genetic =
    fullAssessment?.genetic_profile ||
    (assessment as any)?.genetic_profile ||
    (assessment as any)?.genetic_result ||
    null;
  const dnaRepair =
    fullAssessment?.dna_repair_capacity ||
    (assessment as any)?.dna_repair_capacity ||
    null;
  const dexa =
    fullAssessment?.body_composition ||
    (assessment as any)?.body_composition ||
    null;
  const apoe = genetic?.apoe_status;
  const dnaInner =
    dnaRepair?.dna_repair_capacity ||
    (dnaRepair?.overall != null ? dnaRepair : null);

  const nextAction = intel?.next_action;
  const tenYear =
    cardioRisk?.ten_year_ascvd_risk_pct ??
    cardioRisk?.ascvd_10yr_risk ??
    cardioRisk?.risk_pct ??
    null;

  return (
    <div className="flex min-h-screen clinic-shell">
      <div className="no-print">
        <Sidebar />
      </div>
      <main className="flex-1 overflow-auto">
        <div className="max-w-4xl mx-auto px-6 py-8 report-sheet">
          <div className="no-print flex items-center justify-between gap-3 mb-6 flex-wrap">
            <div className="flex items-center gap-2 text-sm">
              <Link href={`/patients/${id}`} className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                ← Back to patient
              </Link>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
            >
              Print / Save PDF
            </button>
          </div>

          {error && (
            <div className="no-print mb-4">
              <ClinicMessage error={error} />
            </div>
          )}

          <header className="report-section border-b border-[var(--border)] pb-5 mb-8">
            <p className="text-xs tracking-[0.18em] uppercase text-[var(--accent)] font-semibold mb-2">
              Longevity Clinical Dossier
            </p>
            <h1 className="font-display text-3xl font-semibold text-[var(--ink)]">
              {patient.first_name} {patient.last_name}
            </h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-muted)]">
              {chronoAge != null && <span>Chronological age: {chronoAge}</span>}
              {patient.sex && <span className="capitalize">Sex: {patient.sex}</span>}
              {patient.mrn && <span>MRN: {patient.mrn}</span>}
              <span>Generated: {formatDate(new Date().toISOString())}</span>
              {latest?.drawn_at && <span>Latest draw: {formatDate(latest.drawn_at)}</span>}
            </div>
          </header>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Care Plan Snapshot
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Intelligence next action and active compounds from the clinical timeline.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div>
                <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">Next action</div>
                {nextAction ? (
                  <div>
                    <div className="font-medium text-[var(--ink)]">{nextAction.label}</div>
                    {nextAction.reason && (
                      <p className="mt-1 text-[var(--ink-muted)] text-xs leading-relaxed">
                        {nextAction.reason}
                      </p>
                    )}
                    {intel?.current_state_label && (
                      <p className="mt-2 text-xs text-[var(--ink-muted)]">
                        State: {intel.current_state_label}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[var(--ink-muted)]">No scored next action yet — refresh clinic intelligence.</p>
                )}
              </div>
              <div>
                <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                  Active compound
                </div>
                {activeCompounds.length > 0 ? (
                  <ul className="space-y-1">
                    {activeCompounds.map((c) => (
                      <li key={c.id} className="text-[var(--ink)]">
                        {c.label.replace(/_/g, " ")}
                        <span className="text-xs text-[var(--ink-muted)] ml-2 font-mono">{c.id}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[var(--ink-muted)]">
                    No active compound (started without a later stop) on the timeline.
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Clinical Profile
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Medications, wearables, epigenetic clocks, DEXA body-comp, and nutrition protocol from
              the patient clinical spine.
            </p>
            {clinicalProfile ? (
              <div className="space-y-6 text-sm">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Medications
                    </div>
                    {(clinicalProfile.medications || []).length > 0 ? (
                      <ul className="space-y-1">
                        {clinicalProfile.medications.map((m) => (
                          <li key={m} className="text-[var(--ink)]">
                            {m}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[var(--ink-muted)]">None recorded.</p>
                    )}
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Wearables
                    </div>
                    {clinicalProfile.wearables &&
                    Object.keys(clinicalProfile.wearables).length > 0 ? (
                      <ul className="space-y-1">
                        {Object.entries(clinicalProfile.wearables).map(([k, v]) => (
                          <li key={k} className="flex justify-between gap-3">
                            <span className="text-[var(--ink-muted)] capitalize">
                              {k.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-[var(--ink)]">{String(v)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[var(--ink-muted)]">None recorded.</p>
                    )}
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Epigenetic clocks
                    </div>
                    {clinicalProfile.epigenetic_clocks &&
                    Object.keys(clinicalProfile.epigenetic_clocks).length > 0 ? (
                      <ul className="space-y-1">
                        {Object.entries(clinicalProfile.epigenetic_clocks).map(([k, v]) => (
                          <li key={k} className="flex justify-between gap-3">
                            <span className="text-[var(--ink-muted)] capitalize">
                              {k.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-[var(--ink)]">{String(v)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[var(--ink-muted)]">None recorded.</p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Body composition (profile)
                    </div>
                    {clinicalProfile.body_comp &&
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
                      <p className="text-[var(--ink-muted)]">None recorded.</p>
                    )}
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                      Nutrition protocol
                    </div>
                    {clinicalProfile.active_nutrition_protocol ? (
                      <div className="text-[var(--ink)]">
                        <p className="capitalize">
                          {String(
                            clinicalProfile.active_nutrition_protocol.preset || "custom"
                          ).replace(/_/g, " ")}
                        </p>
                        {Array.isArray(clinicalProfile.active_nutrition_protocol.foods) &&
                          clinicalProfile.active_nutrition_protocol.foods.length > 0 && (
                            <p className="text-xs text-[var(--ink-muted)] mt-1">
                              Foods:{" "}
                              {clinicalProfile.active_nutrition_protocol.foods
                                .map(String)
                                .join(", ")}
                            </p>
                          )}
                      </div>
                    ) : (
                      <p className="text-[var(--ink-muted)]">None recorded.</p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                Clinical profile unavailable for this patient.
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Biological Age Summary
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              PhenoAge estimate versus chronological age, with acceleration tier when available.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-[var(--ink-muted)]">PhenoAge</div>
                <div className="font-display text-2xl font-semibold text-[var(--accent)]">
                  {bioAge != null ? Number(bioAge).toFixed(1) : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Chronological</div>
                <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                  {chronoAge != null ? chronoAge : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Acceleration</div>
                <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                  {accel != null ? `${Number(accel) > 0 ? "+" : ""}${Number(accel).toFixed(1)}` : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Tier</div>
                <div className="font-display text-lg font-semibold text-[var(--ink)]">
                  {pheno?.accel_tier_label || pheno?.accel_tier || "—"}
                </div>
              </div>
            </div>
            {traj.length > 0 && (
              <p className="mt-4 text-xs text-[var(--ink-muted)]">
                Longitudinal points: {traj.length}. Latest estimate:{" "}
                {traj[traj.length - 1]?.phenoage_estimate != null
                  ? Number(traj[traj.length - 1].phenoage_estimate).toFixed(1)
                  : "—"}
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Cardiovascular Risk
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              10-year ASCVD pooled cohort equations — Goff et al. 2014 · PMID 24222018. SBP defaults to
              122 mmHg when not on panel.
            </p>
            {cardioRisk ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">10-year ASCVD</div>
                  <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                    {tenYear != null ? `${Number(tenYear).toFixed(1)}%` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Category</div>
                  <div className="font-display text-lg font-semibold text-[var(--ink)]">
                    {cardioRisk.risk_category || cardioRisk.status || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Provenance</div>
                  <div className="text-xs text-[var(--ink-muted)] leading-relaxed mt-1">
                    {cardioRisk.provenance || "Goff et al. 2014 (PMID 24222018)"}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                Insufficient lipids for ASCVD (need age, sex, total cholesterol, and HDL).
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Genomics
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              APOE diplotype and DNA-repair capacity when genotype data is available (RUO).
            </p>
            {genetic || dnaInner ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                <div>
                  <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">APOE</div>
                  {apoe ? (
                    <div>
                      <div className="font-display text-lg font-semibold text-[var(--ink)]">
                        {apoe.diplotype || apoe.status || apoe.label || "—"}
                      </div>
                      {(apoe.risk_note || apoe.interpretation || apoe.summary) && (
                        <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
                          {apoe.risk_note || apoe.interpretation || apoe.summary}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[var(--ink-muted)]">APOE not scored — genotype not provided.</p>
                  )}
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-[var(--ink-muted)] mb-1">
                    DNA repair
                  </div>
                  {dnaInner ? (
                    <div>
                      <div className="font-display text-lg font-semibold text-[var(--ink)]">
                        {dnaInner.overall_band ||
                          (dnaInner.overall != null ? String(dnaInner.overall) : "SCORED")}
                      </div>
                      {dnaInner.summary && (
                        <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
                          {dnaInner.summary}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[var(--ink-muted)]">DNA repair not scored — genotype not provided.</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                No genomics block on file. Run Precision Clocks with a genotype preset to populate.
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Body Composition (DEXA)
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Sarcopenia, visceral fat, body fat, and bone density when DEXA inputs are present.
            </p>
            {dexa && (dexa.status === "SUCCESS" || dexa.sarcopenia || dexa.visceral_fat) ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">ALMI / Sarcopenia</div>
                  <div className="font-medium text-[var(--ink)] mt-1">
                    {dexa.almi_kg_m2 != null ? Number(dexa.almi_kg_m2).toFixed(2) : "—"}
                    {dexa.sarcopenia?.tier ? ` · ${dexa.sarcopenia.tier}` : ""}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Visceral fat</div>
                  <div className="font-medium text-[var(--ink)] mt-1">
                    {dexa.visceral_fat?.cm2 != null ? `${dexa.visceral_fat.cm2} cm²` : "—"}
                    {dexa.visceral_fat?.tier ? ` · ${dexa.visceral_fat.tier}` : ""}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Body fat</div>
                  <div className="font-medium text-[var(--ink)] mt-1">
                    {dexa.body_fat?.percent != null ? `${dexa.body_fat.percent}%` : "—"}
                    {dexa.body_fat?.tier ? ` · ${dexa.body_fat.tier}` : ""}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Bone density</div>
                  <div className="font-medium text-[var(--ink)] mt-1">
                    T {dexa.bone_density?.t_score ?? "—"}
                    {dexa.bone_density?.tier ? ` · ${dexa.bone_density.tier}` : ""}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                No DEXA / body-composition inputs on this chart.
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Hallmarks of Aging
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Activated hallmarks from the Level-0 longevity scorer.
            </p>
            {hallmarks?.hallmarks_activated?.length ? (
              <ul className="space-y-2 text-sm">
                {hallmarks.hallmarks_activated.map((h) => (
                  <li key={h} className="flex items-baseline justify-between gap-4 border-b border-[var(--border)]/70 py-1.5">
                    <span className="capitalize text-[var(--ink)]">{h.replace(/_/g, " ")}</span>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">
                      {hallmarks.hallmark_scores?.[h] != null
                        ? Number(hallmarks.hallmark_scores[h]).toFixed(2)
                        : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">No hallmark scores available for this chart.</p>
            )}
            {hallmarks?.narrative && (
              <p className="mt-4 text-sm text-[var(--ink)] leading-relaxed">{hallmarks.narrative}</p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Biomarker Panel
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Latest panel values used for clinical review.
            </p>
            {latest?.values?.length ? (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
                    <th className="py-2 pr-3 font-medium">Marker</th>
                    <th className="py-2 pr-3 font-medium">Value</th>
                    <th className="py-2 pr-3 font-medium">Unit</th>
                    <th className="py-2 pr-3 font-medium">Ref</th>
                    <th className="py-2 font-medium">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {latest.values.map((v) => (
                    <tr key={`${v.marker_key}-${v.value}`} className="border-b border-[var(--border)]/60">
                      <td className="py-2 pr-3 text-[var(--ink)]">
                        {v.marker_display || v.marker_key}
                      </td>
                      <td className="py-2 pr-3 font-mono">{v.value}</td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)]">{v.unit || "—"}</td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)] font-mono text-xs">
                        {v.ref_low != null || v.ref_high != null
                          ? `${v.ref_low ?? "—"}–${v.ref_high ?? "—"}`
                          : "—"}
                      </td>
                      <td className="py-2">{v.flag || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">No biomarker panel on file.</p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Evidence-Anchored Interventions
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Ranked compounds with dose and Mendelian randomization anchors (RUO).
            </p>
            {compounds.length ? (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
                    <th className="py-2 pr-3 font-medium">Compound</th>
                    <th className="py-2 pr-3 font-medium">Score</th>
                    <th className="py-2 pr-3 font-medium">Tier</th>
                    <th className="py-2 pr-3 font-medium">Dose</th>
                    <th className="py-2 font-medium">MR Anchor</th>
                  </tr>
                </thead>
                <tbody>
                  {compounds.map((c) => (
                    <tr key={c.compound_id || c.compound} className="border-b border-[var(--border)]/60 align-top">
                      <td className="py-2 pr-3 text-[var(--ink)]">{c.display_name}</td>
                      <td className="py-2 pr-3 font-mono">
                        {Math.round((c.relevance_score ?? c.overall_relevance ?? 0) * 100)}
                      </td>
                      <td className="py-2 pr-3">
                        {evidenceTierLabel(String(c.evidence_tier || ""))}
                        {typeof c.mr_anchor === "object" && c.mr_anchor?.is_proxy ? (
                          <span className="block text-xs text-amber-800 mt-0.5">
                            {evidenceTierLabel("MR_PROXY")} — pathway instrument, not direct compound MR
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)]">
                        {formatDose(c.dose as string | DoseObject | null) || "—"}
                      </td>
                      <td className="py-2 text-[var(--ink-muted)] text-xs leading-relaxed">
                        {formatMrAnchor(c.mr_anchor) || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                Run assessment to populate evidence-anchored interventions.
              </p>
            )}
          </section>

          <section className="report-section mt-12 pt-8 border-t border-[var(--border)]">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Clinician Sign-Off
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-6">
              Research-use-only (RUO). Not a diagnosis or prescription. Review and sign before sharing.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-sm">
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-8">Clinician signature</div>
                <div className="border-b border-[var(--ink)] h-8" />
                <div className="mt-2 text-xs text-[var(--ink-muted)]">Printed name / credentials</div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-8">Date</div>
                <div className="border-b border-[var(--ink)] h-8" />
                <div className="mt-2 text-xs text-[var(--ink-muted)]">Clinic / NPI (optional)</div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
