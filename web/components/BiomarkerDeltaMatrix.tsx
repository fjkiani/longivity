"use client";

import { BiomarkerDeltaRow, LongitudinalDeltaResponse } from "@/lib/api";

/** Higher-is-better keys (user polarity + registry aliases present in panels). */
export const HIGHER_IS_BETTER_KEYS = [
  "hdl",
  "hdl_c",
  "hdl_cholesterol",
  "albumin",
  "25oh_vitamin_d",
  "lymphocyte_percent",
  "igf1",
] as const;

/** Lower-is-better reference set (defaults when not in higher_is_better). */
export const LOWER_IS_BETTER_KEYS = [
  "crp",
  "hscrp",
  "crp_mg_l",
  "hba1c",
  "glucose",
  "glucose_mg_dl",
  "fasting_glucose",
  "fasting_insulin",
  "apob",
  "lp_a",
  "homocysteine",
  "triglycerides",
  "creatinine",
  "rdw",
  "alkaline_phosphatase",
] as const;

function badgeLabel(direction: string): "IMPROVED" | "WORSENED" | "STABLE" {
  const d = (direction || "").toUpperCase();
  if (d === "IMPROVING" || d === "IMPROVED") return "IMPROVED";
  if (d === "WORSENING" || d === "WORSENED") return "WORSENED";
  return "STABLE";
}

function badgeClass(label: "IMPROVED" | "WORSENED" | "STABLE"): string {
  switch (label) {
    case "IMPROVED":
      return "bg-[var(--accent-soft)] text-[var(--success)] border-[var(--accent)]/30";
    case "WORSENED":
      return "bg-red-50 text-[var(--danger)] border-red-200";
    default:
      return "bg-[var(--muted)] text-[var(--ink-muted)] border-[var(--border)]";
  }
}

function formatNum(n: number | null | undefined, digits = 2): string {
  if (n == null || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

interface Props {
  delta: LongitudinalDeltaResponse | null;
  loading?: boolean;
  error?: string;
  markerDisplay?: Record<string, string>;
}

export default function BiomarkerDeltaMatrix({
  delta,
  loading,
  error,
  markerDisplay = {},
}: Props) {
  if (loading) {
    return (
      <div className="clinic-panel p-4">
        <h3 className="text-sm font-semibold text-[var(--ink)] mb-2">Biomarker Delta Matrix</h3>
        <p className="text-sm text-[var(--ink-muted)]">Comparing prior vs latest panel…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="clinic-panel p-4">
        <h3 className="text-sm font-semibold text-[var(--ink)] mb-2">Biomarker Delta Matrix</h3>
        <p className="text-sm text-[var(--danger)]">{error}</p>
      </div>
    );
  }

  const rows: BiomarkerDeltaRow[] = delta?.biomarker_deltas || [];
  if (!delta || rows.length === 0) {
    return (
      <div className="clinic-panel p-4">
        <h3 className="text-sm font-semibold text-[var(--ink)] mb-2">Biomarker Delta Matrix</h3>
        <p className="text-sm text-[var(--ink-muted)]">
          No overlapping numeric biomarkers between the two most recent panels.
        </p>
      </div>
    );
  }

  const trajectory = (delta.trajectory || "STABLE").toUpperCase();
  const trajLabel =
    trajectory === "IMPROVING"
      ? "IMPROVED"
      : trajectory === "WORSENING"
        ? "WORSENED"
        : trajectory === "MIXED"
          ? "MIXED"
          : "STABLE";

  return (
    <div className="clinic-panel p-4 space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold text-[var(--ink)]">Biomarker Delta Matrix</h3>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Prior vs latest panel · polarity-aware direction · RUO
            {delta.days_between_visits != null
              ? ` · ${delta.days_between_visits} days between visits`
              : ""}
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
            trajLabel === "IMPROVED"
              ? badgeClass("IMPROVED")
              : trajLabel === "WORSENED"
                ? badgeClass("WORSENED")
                : "bg-[var(--muted)] text-[var(--ink)] border-[var(--border)]"
          }`}
        >
          Trajectory: {trajLabel}
        </span>
      </div>

      {delta.phenoage_delta && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
          <span className="text-[var(--ink-muted)]">PhenoAge</span>
          <span className="text-[var(--ink)]">
            {formatNum(delta.phenoage_delta.prior, 1)} → {formatNum(delta.phenoage_delta.current, 1)} yrs
            <span className="ml-2 font-medium">
              Δ {delta.phenoage_delta.delta > 0 ? "+" : ""}
              {formatNum(delta.phenoage_delta.delta, 1)}
            </span>
          </span>
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${badgeClass(badgeLabel(delta.phenoage_delta.direction))}`}>
            {badgeLabel(delta.phenoage_delta.direction)}
          </span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
              <th className="py-2 pr-3 font-medium">Marker</th>
              <th className="py-2 pr-3 font-medium">Prior</th>
              <th className="py-2 pr-3 font-medium">Latest</th>
              <th className="py-2 pr-3 font-medium">Δ</th>
              <th className="py-2 pr-3 font-medium">% Change</th>
              <th className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const label = badgeLabel(row.direction);
              const name =
                markerDisplay[row.biomarker] ||
                row.biomarker.replace(/_/g, " ");
              return (
                <tr
                  key={row.biomarker}
                  className="border-b border-[var(--border)]/70 last:border-0"
                >
                  <td className="py-2.5 pr-3 font-medium text-[var(--ink)] capitalize">
                    {name}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--ink)]">
                    {formatNum(row.prior_value)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--ink)]">
                    {formatNum(row.current_value)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--ink)]">
                    {row.delta > 0 ? "+" : ""}
                    {formatNum(row.delta)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[var(--ink-muted)]">
                    {row.pct_change == null
                      ? "—"
                      : `${row.pct_change > 0 ? "+" : ""}${formatNum(row.pct_change, 1)}%`}
                  </td>
                  <td className="py-2.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold border ${badgeClass(label)}`}
                    >
                      {label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {delta.summary && (
        <p className="text-xs text-[var(--ink-muted)]">
          Compared {delta.summary.total_biomarkers_compared ?? rows.length} markers ·{" "}
          {delta.summary.improving ?? 0} improved · {delta.summary.worsening ?? 0} worsened ·{" "}
          {delta.summary.stable ?? 0} stable
        </p>
      )}
    </div>
  );
}
