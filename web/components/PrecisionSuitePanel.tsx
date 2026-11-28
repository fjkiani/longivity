"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Panel,
  evidenceApi,
  patientsApi,
  precisionApi,
  CancerRiskSummary,
  ClockRecord,
} from "@/lib/api";

type SexCode = "M" | "F";

interface Props {
  patientId: string;
  age: number | null;
  sex: string | null;
  panel: Panel | null;
}

interface VariantRow {
  rsid: string;
  genotype: string;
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

/** Canonical DEXA keys accepted by longevity_report_builder._build_body_composition_block */
const DEFAULT_BODY_COMP: Record<string, number> = {
  visceral_fat_cm2: 95,
  appendicular_lean_mass_kg: 22.5,
  height_m: 1.75,
  body_fat_percent: 24,
  bone_density_t_score: -0.4,
};

type GenomicsPreset = "Protective Centenarian" | "APOE ε3/ε4 Neurovascular Watch" | "DNA Repair Surveillance";

const GENOMICS_PRESETS: Record<
  GenomicsPreset,
  { variants: VariantRow[]; genotype: Record<string, Record<string, string>>; body: Record<string, number> }
> = {
  "Protective Centenarian": {
    variants: [
      { rsid: "rs429358", genotype: "TT" },
      { rsid: "rs7412", genotype: "CT" },
      { rsid: "rs2802292", genotype: "GG" },
      { rsid: "rs5882", genotype: "AA" },
      { rsid: "rs9536314", genotype: "TT" },
      { rsid: "rs7726159", genotype: "CC" },
      { rsid: "rs4880", genotype: "TT" },
      { rsid: "rs268", genotype: "GG" },
      { rsid: "rs72686719", genotype: "GG" },
      { rsid: "rs113844046", genotype: "GG" },
      { rsid: "rs34891485", genotype: "CC" },
      { rsid: "rs116773366", genotype: "AA" },
    ],
    genotype: {},
    body: {
      visceral_fat_cm2: 72,
      appendicular_lean_mass_kg: 24.0,
      height_m: 1.72,
      body_fat_percent: 18,
      bone_density_t_score: 0.2,
    },
  },
  "APOE ε3/ε4 Neurovascular Watch": {
    variants: [
      { rsid: "rs429358", genotype: "CT" },
      { rsid: "rs7412", genotype: "CC" },
      { rsid: "rs2802292", genotype: "GT" },
      { rsid: "rs5882", genotype: "AG" },
      { rsid: "rs4880", genotype: "CT" },
    ],
    genotype: {},
    body: {
      visceral_fat_cm2: 128,
      appendicular_lean_mass_kg: 20.2,
      height_m: 1.75,
      body_fat_percent: 28,
      bone_density_t_score: -0.8,
    },
  },
  "DNA Repair Surveillance": {
    variants: [
      { rsid: "rs429358", genotype: "TT" },
      { rsid: "rs7412", genotype: "CC" },
      { rsid: "rs2802292", genotype: "TT" },
    ],
    genotype: {
      CHEK2: {
        variant: "p.Ile157Thr",
        clinvar_class: "functional_polymorphism",
        zygosity: "heterozygous",
        rsid: "rs17879961",
      },
      MUTYH: {
        variant: "p.Tyr179Cys",
        clinvar_class: "functional_polymorphism",
        zygosity: "heterozygous",
        rsid: "rs34612342",
      },
      OGG1: {
        variant: "p.Ser326Cys",
        clinvar_class: "functional_polymorphism",
        zygosity: "homozygous",
        rsid: "rs1052133",
      },
    },
    body: {
      visceral_fat_cm2: 110,
      appendicular_lean_mass_kg: 18.4,
      height_m: 1.68,
      body_fat_percent: 31,
      bone_density_t_score: -1.4,
    },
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
  if (t.includes("OPTIMAL") || t === "LOW" || t === "SLOW" || t.includes("ADEQUATE") || t.includes("FAVORABLE") || t.includes("INTACT") || t.includes("REDUCED_RISK") || t === "REFERENCE" || t.includes("NORMAL"))
    return "text-[var(--accent)] bg-[var(--accent-soft)] border-[var(--accent)]/30";
  if (t.includes("HIGH") || t === "FAST" || t.includes("ELEVATED") || t.includes("SARCOPENIA") || t.includes("OSTEOPOROSIS") || t.includes("CRITICAL") || t.includes("IMPAIRED") || t.includes("UNFAVORABLE"))
    return "text-red-700 bg-red-50 border-red-100";
  if (t.includes("MODERATE") || t === "BORDERLINE" || t.includes("MILDLY") || t.includes("OSTEOPENIA") || t.includes("LOW_LEAN") || t.includes("REDUCED") || t === "AVERAGE")
    return "text-amber-800 bg-amber-50 border-amber-100";
  return "text-[var(--ink-muted)] bg-[var(--muted)] border-[var(--border)]";
}

function variantsToDict(rows: VariantRow[]): Record<string, { genotype: string }> {
  const out: Record<string, { genotype: string }> = {};
  for (const row of rows) {
    const rsid = (row.rsid || "").trim();
    const genotype = (row.genotype || "").trim();
    if (!rsid || !genotype) continue;
    out[rsid] = { genotype };
  }
  return out;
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

  // Genomics + DEXA
  const [genoPreset, setGenoPreset] = useState<GenomicsPreset>("Protective Centenarian");
  const [variants, setVariants] = useState<VariantRow[]>(GENOMICS_PRESETS["Protective Centenarian"].variants);
  const [patientGenotype, setPatientGenotype] = useState<Record<string, Record<string, string>>>(
    GENOMICS_PRESETS["Protective Centenarian"].genotype
  );
  const [bodyComp, setBodyComp] = useState<Record<string, number>>(
    GENOMICS_PRESETS["Protective Centenarian"].body
  );
  const [genoResult, setGenoResult] = useState<Record<string, any> | null>(null);
  const [cancerRisk, setCancerRisk] = useState<CancerRiskSummary | null>(null);
  const [genoLoading, setGenoLoading] = useState(false);
  const [genoError, setGenoError] = useState("");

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

  const [persistedClock, setPersistedClock] = useState<ClockRecord | null>(null);
  const [profileHint, setProfileHint] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await patientsApi.getClinicalProfile(patientId);
        const cp = res.clinical_profile;
        if (cancelled || !cp) return;
        if (cp.wearables && Object.keys(cp.wearables).length) {
          const nums: Record<string, number> = {};
          for (const [k, v] of Object.entries(cp.wearables)) {
            if (k === "captured_at") continue;
            const n = Number(v);
            if (Number.isFinite(n)) nums[k] = n;
          }
          if (Object.keys(nums).length) setWearMetrics((prev) => ({ ...prev, ...nums }));
        }
        if (cp.epigenetic_clocks && Object.keys(cp.epigenetic_clocks).length) {
          const nums: Record<string, number> = {};
          for (const [k, v] of Object.entries(cp.epigenetic_clocks)) {
            const n = Number(v);
            if (Number.isFinite(n)) nums[k] = n;
          }
          if (Object.keys(nums).length) setClockValues((prev) => ({ ...prev, ...nums }));
        }
        if (cp.body_comp && Object.keys(cp.body_comp).length) {
          const nums: Record<string, number> = {};
          for (const [k, v] of Object.entries(cp.body_comp)) {
            const n = Number(v);
            if (Number.isFinite(n)) nums[k] = n;
          }
          if (Object.keys(nums).length) setBodyComp((prev) => ({ ...prev, ...nums }));
        }
        const g = cp.genetics;
        if (g?.variants && typeof g.variants === "object") {
          const rows: VariantRow[] = Object.entries(g.variants).map(([rsid, meta]) => ({
            rsid,
            genotype: String((meta as { genotype?: string })?.genotype || ""),
          }));
          if (rows.some((r) => r.genotype)) setVariants(rows);
        }
        if (g?.patient_genotype && typeof g.patient_genotype === "object") {
          setPatientGenotype(g.patient_genotype as Record<string, Record<string, string>>);
        }
        const records = Array.isArray(cp.clock_records) ? cp.clock_records : [];
        if (records.length) {
          const sorted = [...records].sort((a, b) =>
            String(b.captured_at || "").localeCompare(String(a.captured_at || ""))
          );
          setPersistedClock(sorted[0]);
        }
      } catch {
        /* non-blocking */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patientId]);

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
    setProfileHint("");
    try {
      const result = await precisionApi.epigeneticClock({
        clock_values: clockValues,
        chronological_age: epiAge,
      });
      setEpiResult(result);
      const clock: ClockRecord = {
        captured_at: new Date().toISOString(),
        panel_id: panel?.id || null,
        chronological_age: epiAge,
        epigenetic: clockValues,
        source: "precision_suite",
        scored: result as Record<string, unknown>,
      };
      await patientsApi
        .putClinicalProfile(patientId, {
          epigenetic_clocks: clockValues,
          append_clock: clock,
        })
        .then(() => {
          setPersistedClock(clock);
          setProfileHint("Clocks saved to clinical profile");
        })
        .catch(() => null);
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
    setProfileHint("");
    try {
      const result = await precisionApi.wearableIntegration({
        wearable_data: wearMetrics,
        patient_id: patientId,
      });
      setWearResult(result);
      await patientsApi
        .putClinicalProfile(patientId, {
          wearables: { ...wearMetrics, captured_at: new Date().toISOString() },
        })
        .then(() => setProfileHint("Wearables saved to clinical profile"))
        .catch(() => null);
    } catch (e: any) {
      setWearError(e.message || "Wearable scoring failed");
      setWearResult(null);
    } finally {
      setWearLoading(false);
    }
  }

  async function runGenomics() {
    setGenoLoading(true);
    setGenoError("");
    setProfileHint("");
    try {
      const variantDict = variantsToDict(variants);
      const profileRes = await patientsApi.putClinicalProfile(patientId, {
        body_comp: bodyComp,
        genetics: {
          variants: variantDict,
          ...(Object.keys(patientGenotype).length
            ? { patient_genotype: patientGenotype }
            : {}),
        },
      });
      if (profileRes?.clinical_profile?.body_comp) {
        // Confirm GET/PUT spine retained DEXA keys (Wave 19 truth)
        setProfileHint(
          `Genetics / DEXA saved (${Object.keys(profileRes.clinical_profile.body_comp).length} body-comp keys)`
        );
      } else {
        setProfileHint("Genetics / DEXA saved to clinical profile");
      }
      const payload: Record<string, unknown> = {
        patient_id: patientId,
        age: chronoAge,
        sex: sexCode,
        variants: variantDict,
        body_composition: bodyComp,
      };
      if (Object.keys(patientGenotype).length > 0) {
        payload.patient_genotype = patientGenotype;
      }
      // Prefer panel biomarkers when present so PhenoAge synthesis can run
      if (panel?.values?.length) {
        const bio: Record<string, number> = {};
        for (const v of panel.values) {
          if (Number.isFinite(v.value)) bio[v.marker_key] = v.value;
        }
        if (Object.keys(bio).length) payload.biomarkers = bio;
      }

      const [assessment, cancer] = await Promise.all([
        precisionApi.fullAssessment(payload),
        evidenceApi.cancerRisk(patientId).catch(() => null),
      ]);
      setGenoResult(assessment);
      setCancerRisk(cancer);
    } catch (e: any) {
      setGenoError(e.message || "Genomics / DEXA assessment failed");
      setGenoResult(null);
      setCancerRisk(null);
    } finally {
      setGenoLoading(false);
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

  function applyGenoPreset(name: GenomicsPreset) {
    setGenoPreset(name);
    const preset = GENOMICS_PRESETS[name];
    setVariants(preset.variants.map((v) => ({ ...v })));
    setPatientGenotype({ ...preset.genotype });
    setBodyComp({ ...preset.body });
  }

  function updateVariant(idx: number, field: keyof VariantRow, value: string) {
    setVariants((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  }

  function addVariant() {
    setVariants((prev) => [...prev, { rsid: "", genotype: "" }]);
  }

  function removeVariant(idx: number) {
    setVariants((prev) => prev.filter((_, i) => i !== idx));
  }

  const apoe = genoResult?.genetic_profile?.apoe_status;
  const prs = genoResult?.longevity_prs;
  const dnaInner =
    genoResult?.dna_repair_capacity?.dna_repair_capacity ||
    (genoResult?.dna_repair_capacity?.overall != null ? genoResult.dna_repair_capacity : null);
  const dexa = genoResult?.body_composition;
  const annotations = genoResult?.genetic_profile?.variant_annotations || {};

  return (
    <div className="space-y-6">
      <div className="clinic-panel p-4">
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Precision Clocks</h2>
        <p className="text-sm text-[var(--ink-muted)] mt-1">
          ASCVD pooled-cohort risk, epigenetic pace clocks, wearables, genomics/PRS, and DEXA — research use only.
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

      {persistedClock && (
        <div className="clinic-panel p-3 text-xs text-[var(--ink-muted)] border-[var(--accent)]/30">
          Last persisted clocks ({persistedClock.captured_at?.slice?.(0, 19) || "—"}
          {persistedClock.panel_id ? ` · panel ${String(persistedClock.panel_id).slice(0, 8)}` : ""})
        </div>
      )}
      {profileHint && <p className="text-[11px] text-[var(--accent)]">{profileHint}</p>}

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

      {/* Genomics + DEXA */}
      <section className="clinic-panel p-4 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink)]">Genomics, 27-SNP PRS &amp; DEXA</h3>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              APOE diplotype · Timmers 2019 parental-lifespan PRS · DNA repair · body composition (RUO)
            </p>
          </div>
          <button
            type="button"
            onClick={runGenomics}
            disabled={genoLoading}
            className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {genoLoading ? "Assessing…" : "Run full assessment"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(GENOMICS_PRESETS) as GenomicsPreset[]).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => applyGenoPreset(name)}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
                genoPreset === name
                  ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                  : "bg-white text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              Variants (rsid / genotype)
            </h4>
            <button type="button" onClick={addVariant} className="text-xs text-[var(--accent)] hover:underline">
              Add row
            </button>
          </div>
          <div className="space-y-2">
            {variants.map((row, idx) => (
              <div key={`${row.rsid}-${idx}`} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  value={row.rsid}
                  onChange={(e) => updateVariant(idx, "rsid", e.target.value)}
                  placeholder="rs429358"
                  className="border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm font-mono text-[var(--ink)] bg-white"
                />
                <input
                  value={row.genotype}
                  onChange={(e) => updateVariant(idx, "genotype", e.target.value)}
                  placeholder="CT"
                  className="border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm font-mono text-[var(--ink)] bg-white"
                />
                <button
                  type="button"
                  onClick={() => removeVariant(idx)}
                  className="text-xs text-[var(--ink-muted)] hover:text-red-700 px-2"
                  aria-label="Remove variant"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            Body composition (DEXA)
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {Object.keys(DEFAULT_BODY_COMP).map((key) => (
              <label key={key} className="text-xs text-[var(--ink-muted)] space-y-1">
                {key.replace(/_/g, " ")}
                <input
                  type="number"
                  step="0.01"
                  value={bodyComp[key] ?? ""}
                  onChange={(e) =>
                    setBodyComp((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                  }
                  className="w-full border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm text-[var(--ink)] bg-white font-mono"
                />
              </label>
            ))}
          </div>
        </div>

        {genoError && <p className="text-sm text-red-700">{genoError}</p>}

        {genoResult && (
          <div className="space-y-4">
            {/* APOE */}
            <div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-[var(--ink)]">APOE diplotype</h4>
                <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(apoe?.risk_tier)}`}>
                  {apoe?.genotype || "—"} · {apoe?.risk_tier || "INSUFFICIENT_DATA"}
                </span>
              </div>
              {apoe?.ad_risk_or && (
                <p className="text-xs text-[var(--ink-muted)]">AD OR {apoe.ad_risk_or}</p>
              )}
              {apoe?.longevity_impact && (
                <p className="text-sm text-[var(--ink)]">{apoe.longevity_impact}</p>
              )}
              {apoe?.recommendation && (
                <p className="text-xs text-[var(--ink-muted)]">{apoe.recommendation}</p>
              )}
              {Object.keys(annotations).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {Object.values(annotations as Record<string, any>).map((ann) => (
                    <span
                      key={ann.rsid}
                      className={`text-xs px-2 py-0.5 rounded border ${tierTone(ann.impact)}`}
                    >
                      {ann.gene} {ann.rsid} {ann.genotype} · {ann.impact}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* PRS */}
            <div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-[var(--ink)]">Timmers 2019 parental-lifespan PRS</h4>
                <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(prs?.tertile || prs?.status)}`}>
                  {prs?.tertile || prs?.status || "—"}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
                <span>
                  years {prs?.prs_raw != null ? Number(prs.prs_raw).toFixed(3) : "—"}
                </span>
                <span>
                  relative position{" "}
                  {prs?.tertile_fraction != null
                    ? `${(Number(prs.tertile_fraction) * 100).toFixed(0)}%`
                    : "—"}
                </span>
                <span>
                  loci {prs?.loci_scored ?? 0}/{prs?.panel_size ?? "—"}
                </span>
                <span>PMID 31735170</span>
              </div>
              {prs?.honest_caveat && (
                <p className="text-xs text-[var(--ink-muted)] border-t border-[var(--border)] pt-2">
                  {prs.honest_caveat}
                </p>
              )}
              {genoResult.prs_phenoage_synthesis?.narrative && (
                <p className="text-sm text-[var(--ink)]">{genoResult.prs_phenoage_synthesis.narrative}</p>
              )}
            </div>

            {/* DNA repair */}
            <div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-sm font-semibold text-[var(--ink)]">DNA repair capacity</h4>
                <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(dnaInner?.overall_band)}`}>
                  {dnaInner?.overall_band || (genoResult.dna_repair_capacity ? "SCORED" : "NOT PROVIDED")}
                  {dnaInner?.overall != null ? ` · ${Number(dnaInner.overall).toFixed(2)}` : ""}
                </span>
              </div>
              {dnaInner?.by_pathway && (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(dnaInner.by_pathway as Record<string, any>).map(([pw, row]) => (
                    <span key={pw} className={`text-xs px-2 py-0.5 rounded border ${tierTone(row.band)}`}>
                      {pw.replace(/_/g, " ")} · {row.band}
                    </span>
                  ))}
                </div>
              )}
              {Array.isArray(dnaInner?.priority_findings) && dnaInner.priority_findings.length > 0 && (
                <ul className="text-xs text-[var(--ink-muted)] space-y-1">
                  {dnaInner.priority_findings.slice(0, 4).map((f: any, i: number) => (
                    <li key={i}>{f.gene} · {f.band} · {f.variant}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* DEXA */}
            {dexa && (
              <div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
                <h4 className="text-sm font-semibold text-[var(--ink)]">DEXA body composition</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[var(--ink-muted)]">Sarcopenia (ALMI)</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(dexa.sarcopenia?.tier)}`}>
                      {dexa.almi_kg_m2 != null ? `${Number(dexa.almi_kg_m2).toFixed(2)}` : "—"} ·{" "}
                      {dexa.sarcopenia?.tier || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[var(--ink-muted)]">Visceral fat</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(dexa.visceral_fat?.tier)}`}>
                      {dexa.visceral_fat?.cm2 != null ? `${dexa.visceral_fat.cm2} cm²` : "—"} ·{" "}
                      {dexa.visceral_fat?.tier || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[var(--ink-muted)]">Body fat</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(dexa.body_fat?.tier)}`}>
                      {dexa.body_fat?.percent != null ? `${dexa.body_fat.percent}%` : "—"} ·{" "}
                      {dexa.body_fat?.tier || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-[var(--ink-muted)]">Bone density</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(dexa.bone_density?.tier)}`}>
                      T {dexa.bone_density?.t_score ?? "—"} · {dexa.bone_density?.tier || "—"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Cancer surveillance */}
            {cancerRisk && (
              <div className="rounded-lg border border-[var(--border)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-sm font-semibold text-[var(--ink)]">Cancer risk surveillance</h4>
                  <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(cancerRisk.overall_risk_tier)}`}>
                    {cancerRisk.overall_risk_tier}
                  </span>
                </div>
                {cancerRisk.synthesis && (
                  <p className="text-sm text-[var(--ink)]">{cancerRisk.synthesis}</p>
                )}
                {cancerRisk.message && !cancerRisk.synthesis && (
                  <p className="text-xs text-[var(--ink-muted)]">{cancerRisk.message}</p>
                )}
                {Array.isArray(cancerRisk.recommended_surveillance) &&
                  cancerRisk.recommended_surveillance.length > 0 && (
                    <ul className="text-xs text-[var(--ink-muted)] list-disc pl-4 space-y-0.5">
                      {cancerRisk.recommended_surveillance.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
