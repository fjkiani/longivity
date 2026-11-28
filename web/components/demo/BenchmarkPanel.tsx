"use client";

import { useEffect, useState } from "react";
import { getApiBase } from "@/lib/api";

type CohortPatient = {
  patient_id: string;
  patient_name: string;
  disease_context: string;
  pass_count: number;
  total_assertions: number;
  all_passed: boolean;
};

type CohortsPayload = {
  total_assertions?: number;
  total_passed?: number;
  overall_pass_rate_pct?: number;
  all_cohorts_pass?: boolean;
  patients?: CohortPatient[];
  retrieved_at?: string;
};

type EvalsPayload = {
  api_eval?: {
    pass_rate_pct?: number;
    passed?: number;
    total_tests?: number;
    ci_pass?: boolean;
  };
  llm_eval?: {
    overall_pass_rate_pct?: number;
    n_passed?: number;
    n_responses?: number;
    overall_pass?: boolean;
  };
  retrieved_at?: string;
};

export default function BenchmarkPanel() {
  const [cohorts, setCohorts] = useState<CohortsPayload | null>(null);
  const [evals, setEvals] = useState<EvalsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const base = getApiBase();
    Promise.all([
      fetch(`${base}/api/v1/longevity/benchmark/cohorts`).then(async (r) => {
        if (!r.ok) throw new Error(`cohorts ${r.status}`);
        return r.json();
      }),
      fetch(`${base}/api/v1/longevity/benchmark/evals`).then(async (r) => {
        if (!r.ok) throw new Error(`evals ${r.status}`);
        return r.json();
      }),
    ])
      .then(([c, e]) => {
        if (cancelled) return;
        setCohorts(c);
        setEvals(e);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      {error && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          Live benchmark API unavailable ({error}) — showing static validation summary.
        </p>
      )}

      <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
        Live rates below are from pinned cohort/eval artifacts. Assertion bands are clinically
        grounded (e.g. ASCVD untreated age-55 bands — never a trivial 0–100% rubber-stamp). A high
        pass rate means the pinned checks passed, not universal clinical validation.
      </p>

      {(cohorts || evals) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="clinic-panel p-4">
            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              Cohort pass rate
            </p>
            <p className="font-display text-2xl font-semibold text-[var(--ink)] mt-1">
              {cohorts?.overall_pass_rate_pct != null
                ? `${cohorts.overall_pass_rate_pct}%`
                : "—"}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {cohorts?.total_passed ?? "—"} / {cohorts?.total_assertions ?? "—"} assertions
            </p>
          </div>
          <div className="clinic-panel p-4">
            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              API eval
            </p>
            <p className="font-display text-2xl font-semibold text-[var(--ink)] mt-1">
              {evals?.api_eval?.pass_rate_pct != null
                ? `${evals.api_eval.pass_rate_pct}%`
                : "—"}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {evals?.api_eval?.passed ?? "—"} / {evals?.api_eval?.total_tests ?? "—"} tests
              {evals?.api_eval?.ci_pass != null
                ? evals.api_eval.ci_pass
                  ? " · CI pass"
                  : " · CI fail"
                : ""}
            </p>
          </div>
          <div className="clinic-panel p-4">
            <p className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
              LLM eval
            </p>
            <p className="font-display text-2xl font-semibold text-[var(--ink)] mt-1">
              {evals?.llm_eval?.overall_pass_rate_pct != null
                ? `${evals.llm_eval.overall_pass_rate_pct}%`
                : "—"}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              {evals?.llm_eval?.n_passed ?? "—"} / {evals?.llm_eval?.n_responses ?? "—"} responses
            </p>
          </div>
        </div>
      )}

      {cohorts?.patients && cohorts.patients.length > 0 && (
        <div className="clinic-panel overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)]">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Cohort validation</h3>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {cohorts.patients.map((p) => (
              <div key={p.patient_id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--ink)] truncate">{p.patient_name}</p>
                  <p className="text-xs text-[var(--ink-muted)] truncate">{p.disease_context}</p>
                </div>
                <span
                  className={`text-xs font-semibold px-2 py-1 rounded-md ${
                    p.all_passed
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {p.pass_count}/{p.total_assertions}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center">
              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h3 className="font-black text-emerald-800 text-sm">Validated by Golden Snapshots</h3>
          </div>
          <ul className="space-y-3 text-xs text-emerald-900">
            <li className="flex items-start gap-2">
              <span className="text-emerald-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>PhenoAge formula</strong> — Healthy 45yo → ~34yr (pinned range 28–42yr). Accelerated 58yo → 77.02yr (pinned range 60–85yr). Deterministic to &lt;0.001yr. Source: PMID 29676998.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-emerald-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>ASCVD PCE</strong> — 4 sex/race strata. clinically grounded bands (e.g. untreated age-55 TC210/HDL45/SBP130 → M ~2–20%, F ~0.1–12%; never a trivial 0–100 rubber-stamp). Source: PMID 24222018.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-emerald-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>APOE diplotype</strong> — rs429358 + rs7412 → e2/e2 through e4/e4. e4/e4 = 8–12× AD risk. Source: PMID 8346443.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-emerald-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>MR evidence tiers</strong> — omega_3 (IVW p=0.0086, PhenoAge), vitamin_d3 (IVW p=0.04, GrimAge), folate (IVW p=0.03, PhenoAge). Source: Fabian 2025, DOI 10.1186/s40246-025-00756-3.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-emerald-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>State machine transitions</strong> — all 6 states + transition rules unit-tested. Deterministic.</span>
            </li>
          </ul>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded-full bg-amber-500 flex items-center justify-center">
              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01" />
              </svg>
            </div>
            <h3 className="font-black text-amber-800 text-sm">Implemented, Not Cohort-Validated</h3>
          </div>
          <ul className="space-y-3 text-xs text-amber-900">
            <li className="flex items-start gap-2">
              <span className="text-amber-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>Hallmark-to-biomarker associations</strong> — curated from published literature (PMID 36599349). Not validated against a clinical cohort.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>Compound relevance scoring</strong> — PMID-verified links where flagged. Scoring formula not outcome-validated.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>Wearable hallmark mapping</strong> — HRV, VO2max, sleep thresholds from published sources.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-amber-500 mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>27-SNP PRS</strong> — Timmers 2019 weights correctly implemented. Partial genotype approximation not externally validated.</span>
            </li>
          </ul>
        </div>

        <div className="bg-[var(--muted)] border border-[var(--border)] rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded-full bg-[var(--border-strong)] flex items-center justify-center">
              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
            </div>
            <h3 className="font-black text-[var(--ink-muted)] text-sm">Scaffolded / Environment-Dependent</h3>
          </div>
          <ul className="space-y-3 text-xs text-[var(--ink)]">
            <li className="flex items-start gap-2">
              <span className="text-[var(--ink-muted)] mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>Clinical pipeline</strong> — 6-step pipeline on <code className="font-mono text-[10px]">/api/v1/longevity/agent/assess</code>.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[var(--ink-muted)] mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>Epigenetic clocks</strong> — accepts pre-computed values only. Does not run methylation array analysis.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[var(--ink-muted)] mt-0.5 shrink-0 font-bold">·</span>
              <span><strong>NHANES validation</strong> — script exists and is importable. Full cohort run not yet executed.</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
