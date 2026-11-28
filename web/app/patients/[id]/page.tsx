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
import { formatDate, formatAge, tierColor } from "@/lib/utils";
import IntelligencePanel from "@/components/IntelligencePanel";
import PatientTimeline from "@/components/PatientTimeline";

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
    if (!isAuthenticated()) { router.replace("/login"); return; }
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
  const trendMarkers = ["albumin", "creatinine", "glucose", "crp", "ldl", "hdl"];
  const trendData: Record<string, { date: string; value: number }[]> = {};
  [...panels].reverse().forEach((panel) => {
    panel.values.forEach((v) => {
      if (!trendData[v.marker_key]) trendData[v.marker_key] = [];
      trendData[v.marker_key].push({ date: panel.drawn_at, value: v.value });
    });
  });

  if (loading) {
    return (
      <div className="flex h-screen bg-gray-50">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center">
          <div className="text-sm text-gray-400">Loading patient...</div>
        </main>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="flex h-screen bg-gray-50">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center">
          <div className="text-sm text-red-500">{error || "Patient not found"}</div>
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
    <div className="flex h-screen bg-gray-50">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-5xl mx-auto px-6 py-8">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 mb-6 text-sm">
            <Link href="/dashboard" className="text-gray-400 hover:text-gray-600">Dashboard</Link>
            <span className="text-gray-300">/</span>
            <Link href="/clinic/dashboard" className="text-sm text-blue-600 hover:underline">← Clinic Dashboard</Link>
            <span className="text-gray-300">/</span>
            <span className="text-gray-700">{patient.first_name} {patient.last_name}</span>
          </div>

          {/* Patient header */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
                  <span className="text-green-700 font-semibold text-lg">
                    {patient.first_name[0]}{patient.last_name[0]}
                  </span>
                </div>
                <div>
                  <h1 className="text-xl font-semibold text-gray-900">
                    {patient.first_name} {patient.last_name}
                  </h1>
                  <div className="flex items-center gap-3 mt-1 text-sm text-gray-500">
                    {patient.age && <span>{patient.age} yrs</span>}
                    {patient.sex && <span className="capitalize">{patient.sex}</span>}
                    {patient.mrn && <span className="font-mono text-xs bg-gray-100 px-2 py-0.5 rounded">MRN: {patient.mrn}</span>}
                    {patient.email && <span>{patient.email}</span>}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Link
                  href={`/patients/${id}/upload`}
                  className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
                >
                  Upload Labs
                </Link>
              </div>
            </div>

            {/* Quick stats */}
            <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-gray-100">
              <div>
                <div className="text-xs text-gray-400 mb-0.5">Lab Panels</div>
                <div className="text-lg font-semibold text-gray-900">{panels.length}</div>
              </div>
              <div>
                <div className="text-xs text-gray-400 mb-0.5">Latest Draw</div>
                <div className="text-sm font-medium text-gray-700">{formatDate(latestPanel?.drawn_at)}</div>
              </div>
              <div>
                <div className="text-xs text-gray-400 mb-0.5">Lab Source</div>
                <div className="text-sm font-medium text-gray-700 capitalize">
                  {latestPanel?.lab_name || latestPanel?.source || "—"}
                </div>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 mb-6 bg-white rounded-xl border border-gray-200 p-1">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => handleTabChange(t.key)}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  tab === t.key
                    ? "bg-green-600 text-white"
                    : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                }`}
              >
                {t.label}
              </button>
            ))}
            <Link
              href={`/patients/${id}/test-orders`}
              className="flex-1 py-2 text-sm font-medium rounded-lg transition-all text-center text-gray-500 hover:text-gray-700 hover:bg-gray-50 border border-dashed border-gray-300"
            >
              Test Orders
            </Link>
          </div>

          {/* Tab content */}
          {tab === "overview" && (
            <div className="space-y-8">
              <IntelligencePanel patientId={patient.id} />
              <div>
                <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-4">
                  Clinical Timeline
                </h2>
                <PatientTimeline patientId={patient.id} />
              </div>
            </div>
          )}

          {tab === "biomarkers" && (
            <div className="bg-white rounded-xl border border-gray-200">
              {panels.length === 0 ? (
                <div className="p-8 text-center text-sm text-gray-400">No panels yet.</div>
              ) : (
                <>
                  {/* Panel selector */}
                  <div className="px-4 py-3 border-b border-gray-100 flex gap-2 overflow-x-auto">
                    {panels.map((panel, i) => (
                      <div key={panel.id} className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        i === 0 ? "bg-green-50 text-green-700 border-green-200" : "bg-gray-50 text-gray-500 border-gray-200"
                      }`}>
                        {formatDate(panel.drawn_at)}
                        <span className="ml-1 text-gray-400">({panel.values.length})</span>
                      </div>
                    ))}
                  </div>
                  <BiomarkerTable values={latestPanel?.values || []} />
                </>
              )}
            </div>
          )}

          {tab === "assessment" && (
            <div className="space-y-4">
              {!latestPanel ? (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-400">
                  Upload a lab panel first.
                </div>
              ) : assessLoading ? (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-400">
                  Running assessment...
                </div>
              ) : !assessment ? (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
                  <button
                    onClick={loadAssessment}
                    className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-5 py-2 rounded-lg"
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
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                      <h3 className="text-sm font-semibold text-gray-700 mb-3">PhenoAge Details</h3>
                      {phenoResult ? (
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-gray-500">Biological Age</span>
                            <span className="font-semibold text-gray-900">
                              {phenoResult.phenoage_estimate?.toFixed(1) ?? "—"} yrs
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Acceleration</span>
                            <span className={`font-semibold ${
                              (phenoResult.phenoage_acceleration || 0) > 0 ? "text-red-600" : "text-green-600"
                            }`}>
                              {phenoResult.phenoage_acceleration != null
                                ? `${phenoResult.phenoage_acceleration > 0 ? "+" : ""}${phenoResult.phenoage_acceleration.toFixed(1)} yrs`
                                : "—"}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Tier</span>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${tierColor(phenoResult.accel_tier)}`}>
                              {phenoResult.accel_tier_label}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500">Components</span>
                            <span className="text-gray-700">{phenoResult.components_used}/9</span>
                          </div>
                          {phenoResult.missing_components?.length > 0 && (
                            <div className="text-xs text-gray-400 mt-1">
                              Missing: {phenoResult.missing_components.join(", ")}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-gray-400">Insufficient biomarker data for PhenoAge.</p>
                      )}
                    </div>
                  </div>

                  {/* Hallmarks */}
                  {assessment.hallmark_result && (
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                      <h3 className="text-sm font-semibold text-gray-700 mb-3">Hallmarks of Aging</h3>
                      {assessment.hallmark_result.narrative && (
                        <p className="text-sm text-gray-600 mb-3 leading-relaxed">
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
                  <div className="bg-white rounded-xl border border-gray-200 p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">
                      Compound Recommendations
                      <span className="ml-2 text-xs font-normal text-gray-400">(RUO — not prescriptive)</span>
                    </h3>
                    <CompoundRecsTable recs={assessment.compound_recommendations || []} />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "trends" && (
            <div className="space-y-4">
              {panels.length < 2 ? (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-400">
                  At least 2 panels needed for trend analysis. Upload more lab reports.
                </div>
              ) : (
                <>
                  {/* PhenoAge trajectory */}
                  {longitudinal?.phenoage_trajectory && (
                    <div className="bg-white rounded-xl border border-gray-200 p-4">
                      <h3 className="text-sm font-semibold text-gray-700 mb-3">PhenoAge Trajectory</h3>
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
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700">N-of-1 Trial Protocol</h3>
                    <p className="text-xs text-gray-500 mt-1">
                      20-week ABAB crossover (baseline → intervention → washout → re-measure). RUO — clinician-in-the-loop.
                    </p>
                  </div>
                  <div className="flex gap-2 items-center">
                    <select
                      value={nof1Compound}
                      onChange={(e) => setNof1Compound(e.target.value)}
                      className="text-sm border border-gray-200 rounded-lg px-3 py-2 bg-white"
                    >
                      {compoundOptions.map((c) => (
                        <option key={c} value={c}>{String(c).replace(/_/g, " ")}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => loadNof1(nof1Compound)}
                      className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 rounded-lg"
                    >
                      Generate
                    </button>
                  </div>
                </div>
              </div>

              {nof1Loading ? (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-400">
                  Generating N-of-1 protocol…
                </div>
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
                <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
                  <div className="flex flex-wrap gap-3 text-sm">
                    <span className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 font-mono text-xs">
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
                      <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-medium">
                        {String(designType).replace(/_/g, " ")}
                      </span>
                    )}
                    {totalWeeks != null && (
                      <span className="px-2.5 py-1 rounded-full bg-gray-50 text-gray-600 text-xs font-medium">
                        {totalWeeks} weeks
                      </span>
                    )}
                  </div>
                  {phaseList.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {phaseList.map((phase: any, i: number) => (
                        <div key={i} className="border border-gray-100 rounded-lg p-3">
                          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                            {phase.name || phase.phase || `Phase ${i + 1}`}
                          </div>
                          <div className="text-sm text-gray-800">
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
                    <div className="text-sm text-gray-600">
                      <span className="font-medium text-gray-700">Monitoring draws: </span>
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
                  <pre className="text-xs bg-gray-50 border border-gray-100 rounded-lg p-3 overflow-auto max-h-80 text-gray-700">
                    {JSON.stringify(nof1, null, 2)}
                  </pre>
                </div>
                  );
                })()
              ) : (
                <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-400">
                  Select a compound and generate an N-of-1 protocol.
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
