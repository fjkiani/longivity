"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { patientsApi, panelsApi, assessmentApi, Patient, Panel, Assessment } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import BiomarkerTable from "@/components/BiomarkerTable";
import BiomarkerTrendChart from "@/components/BiomarkerTrendChart";
import PhenoAgeGauge from "@/components/PhenoAgeGauge";
import CompoundRecsTable from "@/components/CompoundRecsTable";
import { formatDate, tierColor } from "@/lib/utils";
import IntelligencePanel from "@/components/IntelligencePanel";
import PatientTimeline from "@/components/PatientTimeline";
import ClinicMessage, { isUnauthorizedMessage } from "@/components/ClinicMessage";

type Tab = "overview" | "biomarkers" | "assessment" | "trends" | "nof1";

export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [patient, setPatient] = useState<Patient | null>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [longitudinal, setLongitudinal] = useState<any>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(true);
  const [assessLoading, setAssessLoading] = useState(false);
  const [nof1, setNof1] = useState<any>(null);
  const [nof1Loading, setNof1Loading] = useState(false);
  const [nof1Compound, setNof1Compound] = useState("berberine");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/demo-login"); return; }
    setError("");
    Promise.all([
      patientsApi.get(id),
      panelsApi.list(id),
    ])
      .then(([p, pnls]) => {
        setPatient(p);
        setPanels(pnls);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id, router]);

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

  function handleTabChange(t: Tab) {
    setTab(t);
    if (t === "assessment") loadAssessment();
    if (t === "trends") loadLongitudinal();
    if (t === "nof1") {
      loadAssessment().then(() => loadNof1());
    }
  }

  const latestPanel = panels[0] || null;
  const phenoResult = assessment?.phenoage_result;
  const age = patient?.age || 45;

  // Build trend data for key markers
  const trendMarkers = [
    "albumin",
    "creatinine",
    "glucose",
    "glucose_mg_dl",
    "crp",
    "ldl",
    "hdl",
    "hba1c",
    "fasting_insulin",
    "triglycerides",
    "25oh_vitamin_d",
    "rdw",
    "lymphocyte_percent",
    "apob",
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

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "biomarkers", label: "Biomarkers" },
    { key: "assessment", label: "Assessment" },
    { key: "trends", label: "Trends" },
    { key: "nof1", label: "N-of-1 Trial" },
  ];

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

          {/* Patient header */}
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
              <div className="flex gap-2">
                <Link
                  href={`/patients/${id}/upload`}
                  className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  Upload Labs
                </Link>
              </div>
            </div>

            {/* Quick stats */}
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
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  tab === t.key
                    ? "bg-green-600 text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)]"
                }`}
              >
                {t.label}
              </button>
            ))}
            <Link
              href={`/patients/${id}/test-orders`}
              className="flex-1 py-2 text-sm font-medium rounded-lg transition-all text-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)] border border-dashed border-gray-300"
            >
              Test Orders
            </Link>
          </div>

          {error && patient && (
            <div className="mb-4">
              <ClinicMessage error={error} />
            </div>
          )}

          {/* Tab content */}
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
              <IntelligencePanel patientId={patient.id} />
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-4">
                  Clinical Timeline
                </h2>
                <PatientTimeline patientId={patient.id} />
              </div>
            </div>
          )}

          {tab === "biomarkers" && (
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
                  {/* Panel selector */}
                  <div className="px-4 py-3 border-b border-[var(--border)] flex gap-2 overflow-x-auto">
                    {panels.map((panel, i) => (
                      <div key={panel.id} className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        i === 0 ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border)]" : "bg-[var(--muted)] text-[var(--ink-muted)] border-[var(--border)]"
                      }`}>
                        {formatDate(panel.drawn_at)}
                        <span className="ml-1 text-[var(--ink-muted)]">({panel.values.length})</span>
                      </div>
                    ))}
                  </div>
                  <BiomarkerTable values={latestPanel?.values || []} />
                </div>
              )}
            </div>
          )}

          {tab === "assessment" && (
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

                  {/* Hallmarks */}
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
                          <span key={h} className="px-2.5 py-1 bg-orange-50 text-orange-700 text-xs font-medium rounded-full border border-orange-100">
                            {h.replace(/_/g, " ")}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Compound recs */}
                  <div className="clinic-panel p-4">
                    <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">
                      Compound Recommendations
                      <span className="ml-2 text-xs font-normal text-[var(--ink-muted)]">(RUO — not prescriptive)</span>
                    </h3>
                    <CompoundRecsTable recs={assessment.compound_recommendations || []} />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "trends" && (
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
                  {/* PhenoAge trajectory */}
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
                        color="#8b5cf6"
                      />
                    </div>
                  )}

                  {/* Per-marker trends */}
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
                  return (
                <div className="clinic-panel p-5 space-y-4">
                  <div className="flex flex-wrap gap-3 text-sm">
                    <span className="px-2.5 py-1 rounded-full bg-[var(--muted)] text-[var(--ink)] font-mono text-xs">
                      {nof1.trial_id || nof1.protocol_id || "protocol"}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
                      {(nof1.compound_id || nof1Compound || "").replace(/_/g, " ")}
                    </span>
                    {evidenceTier && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium">
                        {evidenceTier}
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
                  <pre className="text-xs bg-[var(--muted)] border border-[var(--border)] rounded-lg p-3 overflow-auto max-h-80 text-[var(--ink)]">
                    {JSON.stringify(nof1, null, 2)}
                  </pre>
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
        </div>
      </main>
    </div>
  );
}
