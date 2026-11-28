"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Panel,
  precisionApi,
} from "@/lib/api";

type SexCode = "M" | "F";

interface Props {
  patientId: string;
  age: number | null;
  sex: string | null;
  panel: Panel | null;
}

const EPI_PRESETS: Record<string, Record<string, number>> = {
  Decelerated: { grimAge: 48, dunedinPACE: 0.85, horvath: 50, hannum: 49, phenoAgeDNAm: 47 },
  Baseline: { grimAge: 55, dunedinPACE: 1.0, horvath: 55, hannum: 55, phenoAgeDNAm: 55 },
  Accelerated: { grimAge: 68, dunedinPACE: 1.18, horvath: 64, hannum: 66, phenoAgeDNAm: 67 },
};

const WEARABLE_PRESETS: Record<string, Record<string, number>> = {
  Athlete: {
    hrv_rmssd: 65,
    vo2max: 52,
    deep_sleep_pct: 22,
    rem_sleep_pct: 24,
    daily_steps: 12000,
    resting_heart_rate: 48,
  },
  "Sleep-deprived": {
    hrv_rmssd: 32,
    vo2max: 38,
    deep_sleep_pct: 9,
    rem_sleep_pct: 12,
    daily_steps: 6500,
    resting_heart_rate: 72,
  },
  Deconditioned: {
    hrv_rmssd: 22,
    vo2max: 26,
    deep_sleep_pct: 11,
    rem_sleep_pct: 14,
    daily_steps: 2800,
    resting_heart_rate: 82,
  },
};

function toSexCode(sex: string | null | undefined): SexCode {
  const s = (sex || "").toLowerCase();
  if (s === "f" || s === "female" || s.startsWith("f")) return "F";
  return "M";
}

function panelValue(panel: Panel | null, keys: string[]): number | undefined {
  if (!panel?.values?.length) return undefined;
  for (const key of keys) {
    const hit = panel.values.find(
      (v) => v.marker_key === key || v.marker_key.replace(/_/g, "") === key.replace(/_/g, "")
    );
    if (hit && Number.isFinite(hit.value)) return hit.value;
  }
  return undefined;
}

function tierTone(tier: string | undefined): string {
  const t = (tier || "").toUpperCase();
  if (t.includes("OPTIMAL") || t === "LOW" || t === "SLOW") return "text-[var(--accent)] bg-[var(--accent-soft)] border-[var(--accent)]/30";
  if (t.includes("HIGH") || t === "FAST" || t.includes("ELEVATED")) return "text-red-700 bg-red-50 border-red-100";
  if (t.includes("MODERATE") || t === "BORDERLINE" || t === "NORMAL") return "text-amber-800 bg-amber-50 border-amber-100";
  return "text-[var(--ink-muted)] bg-[var(--muted)] border-[var(--border)]";
}

export default function PrecisionSuitePanel({ patientId, age, sex, panel }: Props) {
  const chronoAge = age ?? 55;
  const sexCode = toSexCode(sex);

  const lipidDefaults = useMemo(() => {
    const tc = panelValue(panel, ["total_cholesterol", "total_chol", "cholesterol"]);
    const hdl = panelValue(panel, ["hdl_cholesterol", "hdl"]);
    return {
      total_cholesterol: tc ?? 210,
      hdl_cholesterol: hdl ?? 45,
      systolic_bp: panelValue(panel, ["systolic_bp", "sbp"]) ?? 122,
    };
  }, [panel]);

  // ASCVD
  const [ascvdAge, setAscvdAge] = useState(chronoAge);
  const [ascvdSex, setAscvdSex] = useState<SexCode>(sexCode);
  const [race, setRace] = useState("white");
  const [tc, setTc] = useState(lipidDefaults.total_cholesterol);
  const [hdl, setHdl] = useState(lipidDefaults.hdl_cholesterol);
  const [sbp, setSbp] = useState(lipidDefaults.systolic_bp);
  const [bpTreatment, setBpTreatment] = useState(false);
  const [diabetes, setDiabetes] = useState(false);
  const [smoker, setSmoker] = useState(false);
  const [ascvdResult, setAscvdResult] = useState<Record<string, any> | null>(null);
  const [ascvdLoading, setAscvdLoading] = useState(false);
  const [ascvdError, setAscvdError] = useState("");

  // Epigenetic
  const [epiPreset, setEpiPreset] = useState<keyof typeof EPI_PRESETS>("Baseline");
  const [clockValues, setClockValues] = useState<Record<string, number>>(EPI_PRESETS.Baseline);
  const [epiAge, setEpiAge] = useState(chronoAge);
  const [epiResult, setEpiResult] = useState<Record<string, any> | null>(null);
  const [epiLoading, setEpiLoading] = useState(false);
  const [epiError, setEpiError] = useState("");

  // Wearables
  const [wearPreset, setWearPreset] = useState<keyof typeof WEARABLE_PRESETS>("Athlete");
  const [wearMetrics, setWearMetrics] = useState<Record<string, number>>(WEARABLE_PRESETS.Athlete);
  const [wearResult, setWearResult] = useState<Record<string, any> | null>(null);
  const [wearLoading, setWearLoading] = useState(false);
  const [wearError, setWearError] = useState("");

  useEffect(() => {
    setAscvdAge(chronoAge);
    setEpiAge(chronoAge);
    setAscvdSex(sexCode);
  }, [chronoAge, sexCode]);

  useEffect(() => {
    setTc(lipidDefaults.total_cholesterol);
    setHdl(lipidDefaults.hdl_cholesterol);
    setSbp(lipidDefaults.systolic_bp);
  }, [lipidDefaults]);

  async function runAscvd() {
    setAscvdLoading(true);
    setAscvdError("");
    try {
      const result = await precisionApi.cardiovascularRisk({
        age: ascvdAge,
        sex: ascvdSex,
        race,
        biomarkers: {
          total_cholesterol: tc,
          hdl_cholesterol: hdl,
          systolic_bp: sbp,
        },
        bp_treatment: bpTreatment,
        diabetes,
        smoker,
      });
      setAscvdResult(result);
    } catch (e: any) {
      setAscvdError(e.message || "ASCVD calculation failed");
      setAscvdResult(null);
    } finally {
      setAscvdLoading(false);
    }
  }

  async function runEpi() {
    setEpiLoading(true);
    setEpiError("");
    try {
      const result = await precisionApi.epigeneticClock({
        clock_values: clockValues,
        chronological_age: epiAge,
      });
      setEpiResult(result);
    } catch (e: any) {
      setEpiError(e.message || "Epigenetic scoring failed");
      setEpiResult(null);
    } finally {
      setEpiLoading(false);
    }
  }

  async function runWearables() {
    setWearLoading(true);
    setWearError("");
    try {
      const result = await precisionApi.wearableIntegration({
        wearable_data: wearMetrics,
        patient_id: patientId,
      });
      setWearResult(result);
    } catch (e: any) {
      setWearError(e.message || "Wearable scoring failed");
      setWearResult(null);
    } finally {
      setWearLoading(false);
    }
  }

  function applyEpiPreset(name: keyof typeof EPI_PRESETS) {
    setEpiPreset(name);
    setClockValues({ ...EPI_PRESETS[name] });
  }

  function applyWearPreset(name: keyof typeof WEARABLE_PRESETS) {
    setWearPreset(name);
    setWearMetrics({ ...WEARABLE_PRESETS[name] });
  }

  return (
    <div className="space-y-6">
      <div className="clinic-panel p-4">
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Precision Clocks</h2>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          ASCVD pooled-cohort risk, epigenetic pace clocks, and wearable hallmark signals — research use only.
        </p>
      </div>

      {/* ASCVD */}
      <section className="clinic-panel p-4 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">10-year ASCVD Risk</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Goff et al. 2014 · PMID 24222018 · lipids prefilled from latest panel when available
            </p>
          </div>
          <button
            type="button"
            onClick={runAscvd}
            disabled={ascvdLoading}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {ascvdLoading ? "Calculating…" : "Calculate risk"}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            Age
            <input type="number" value={ascvdAge} onChange={(e) => setAscvdAge(Number(e.target.value))}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white" />
          </label>
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            Sex
            <select value={ascvdSex} onChange={(e) => setAscvdSex(e.target.value as SexCode)}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white">
              <option value="M">M</option>
              <option value="F">F</option>
            </select>
          </label>
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            Race
            <select value={race} onChange={(e) => setRace(e.target.value)}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white">
              <option value="white">White</option>
              <option value="aa">African American</option>
            </select>
          </label>
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            SBP (mmHg)
            <input type="number" value={sbp} onChange={(e) => setSbp(Number(e.target.value))}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white" />
          </label>
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            Total cholesterol
            <input type="number" value={tc} onChange={(e) => setTc(Number(e.target.value))}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white" />
          </label>
          <label className="text-xs text-[var(--ink-muted)] space-y-1">
            HDL cholesterol
            <input type="number" value={hdl} onChange={(e) => setHdl(Number(e.target.value))}
              className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white" />
          </label>
        </div>

        <div className="flex flex-wrap gap-4 text-sm text-[var(--ink)]">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={bpTreatment} onChange={(e) => setBpTreatment(e.target.checked)} />
            BP treatment
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={diabetes} onChange={(e) => setDiabetes(e.target.checked)} />
            Diabetes
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={smoker} onChange={(e) => setSmoker(e.target.checked)} />
            Smoker
          </label>
        </div>

        {ascvdError && <p className="text-sm text-red-700">{ascvdError}</p>}
        {ascvdResult && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-3 space-y-2">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="font-display text-2xl font-semibold text-[var(--ink)]">
                {ascvdResult.ten_year_ascvd_risk_pct != null
                  ? `${Number(ascvdResult.ten_year_ascvd_risk_pct).toFixed(1)}%`
                  : "—"}
              </span>
              <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(ascvdResult.risk_category)}`}>
                {ascvdResult.risk_category || ascvdResult.status}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              {ascvdResult.provenance || "Pooled Cohort Equations — Goff et al. 2014 (PMID 24222018)"}
            </p>
          </div>
        )}
      </section>

      {/* Epigenetic */}
      <section className="clinic-panel p-4 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Epigenetic clocks</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Presets for decelerated / baseline / accelerated methylation pace (RUO)
            </p>
          </div>
          <button
            type="button"
            onClick={runEpi}
            disabled={epiLoading}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {epiLoading ? "Scoring…" : "Score clocks"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(EPI_PRESETS) as Array<keyof typeof EPI_PRESETS>).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => applyEpiPreset(name)}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
                epiPreset === name
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                  : "bg-white text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <label className="text-xs text-[var(--ink-muted)] space-y-1 block max-w-[10rem]">
          Chronological age
          <input type="number" value={epiAge} onChange={(e) => setEpiAge(Number(e.target.value))}
            className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white" />
        </label>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.keys(clockValues).map((clock) => (
            <label key={clock} className="text-xs text-[var(--ink-muted)] space-y-1">
              {clock}
              <input
                type="number"
                step="0.01"
                value={clockValues[clock]}
                onChange={(e) =>
                  setClockValues((prev) => ({ ...prev, [clock]: Number(e.target.value) }))
                }
                className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white font-mono"
              />
            </label>
          ))}
        </div>

        {epiError && <p className="text-sm text-red-700">{epiError}</p>}
        {epiResult && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm text-[var(--ink-muted)]">Overall pace</span>
              <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(epiResult.overall_pace_interpretation)}`}>
                {epiResult.overall_pace_interpretation || "—"}
              </span>
            </div>
            <div className="space-y-2">
              {Object.entries(epiResult.clock_results || {}).map(([name, raw]) => {
                const row = raw as Record<string, any>;
                return (
                  <div key={name} className="rounded-lg border border-[var(--border)] p-3 text-sm">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-medium text-[var(--ink)]">{name}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full border ${tierTone(row.pace_interpretation)}`}>
                        {row.pace_interpretation}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--ink-muted)] flex flex-wrap gap-x-4 gap-y-1">
                      <span>value {row.value}</span>
                      {row.clock_acceleration != null && (
                        <span>accel {Number(row.clock_acceleration) > 0 ? "+" : ""}{row.clock_acceleration}</span>
                      )}
                      {row.pace_deviation != null && <span>pace Δ {row.pace_deviation}</span>}
                      {row.z_score != null && <span>z {row.z_score}</span>}
                      {row.reference_pmid && <span>PMID {row.reference_pmid}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            {Array.isArray(epiResult.hallmark_implications) && epiResult.hallmark_implications.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {epiResult.hallmark_implications.map((h: string) => (
                  <span key={h} className="text-xs bg-[var(--muted)] text-[var(--ink-muted)] px-1.5 py-0.5 rounded">
                    {h.replace(/_/g, " ")}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Wearables */}
      <section className="clinic-panel p-4 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Wearable integration</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Athlete / sleep-deprived / deconditioned presets map to hallmark signals
            </p>
          </div>
          <button
            type="button"
            onClick={runWearables}
            disabled={wearLoading}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {wearLoading ? "Scoring…" : "Score wearables"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(WEARABLE_PRESETS) as Array<keyof typeof WEARABLE_PRESETS>).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => applyWearPreset(name)}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
                wearPreset === name
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                  : "bg-white text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.keys(wearMetrics).map((key) => (
            <label key={key} className="text-xs text-[var(--ink-muted)] space-y-1">
              {key.replace(/_/g, " ")}
              <input
                type="number"
                step="0.1"
                value={wearMetrics[key]}
                onChange={(e) =>
                  setWearMetrics((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                }
                className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white font-mono"
              />
            </label>
          ))}
        </div>

        {wearError && <p className="text-sm text-red-700">{wearError}</p>}
        {wearResult && (
          <div className="space-y-3">
            <div className="space-y-2">
              {Object.entries(wearResult.scored_metrics || {}).map(([key, raw]) => {
                const row = raw as Record<string, any>;
                return (
                  <div key={key} className="rounded-lg border border-[var(--border)] p-3 text-sm flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-[var(--ink)]">{key.replace(/_/g, " ")}</div>
                      <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                        {row.value}{row.unit ? ` ${row.unit}` : ""}
                      </div>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium whitespace-nowrap ${tierTone(row.tier)}`}>
                      {row.tier}
                    </span>
                  </div>
                );
              })}
            </div>
            {wearResult.hallmark_signals && Object.keys(wearResult.hallmark_signals).length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
                  Hallmark signals
                </h4>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(wearResult.hallmark_signals as Record<string, number>).map(([hm, score]) => (
                    <span key={hm} className="text-xs border border-[var(--border)] bg-[var(--muted)] text-[var(--ink)] px-2 py-1 rounded">
                      {hm.replace(/_/g, " ")} · {Number(score).toFixed(1)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
