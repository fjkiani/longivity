"use client";

import Link from "next/link";
import { BiomarkerGaps } from "@/lib/api";

interface Props {
  gaps: BiomarkerGaps;
  /** Primary next-action CTA from ActionScorer (or local generate handler). */
  ctaUrl?: string;
  ctaLabel?: string;
  onCta?: () => void;
  ctaLoading?: boolean;
}

const domainColors: Record<string, string> = {
  metabolic_core: "bg-blue-100 text-blue-800",
  hematology: "bg-red-100 text-red-800",
  cardiovascular: "bg-red-100 text-red-800",
  thyroid: "bg-teal-100 text-teal-800",
  hormones_male: "bg-orange-100 text-orange-800",
  hormones_female: "bg-orange-50 text-orange-900",
  inflammation_immune: "bg-amber-100 text-amber-800",
  nutrients_micronutrients: "bg-green-100 text-green-800",
  liver_function: "bg-amber-100 text-amber-800",
  kidney_function: "bg-cyan-100 text-cyan-800",
  gut_microbiome: "bg-lime-100 text-lime-800",
  toxicology_heavy_metals: "bg-[var(--muted)] text-[var(--ink)]",
  cancer_markers: "bg-red-200 text-red-900",
  epigenetic_aging: "bg-emerald-100 text-emerald-800",
  genetics_pharmacogenomics: "bg-slate-100 text-slate-800",
  specialty_functional: "bg-teal-100 text-teal-800",
};

export function GapSummaryCard({ gaps, ctaUrl, ctaLabel, onCta, ctaLoading }: Props) {
  const coveragePct = gaps.tier1_coverage_pct;
  const coverageColor =
    coveragePct >= 80 ? "text-[var(--accent)]" :
    coveragePct >= 50 ? "text-amber-700" :
    "text-[var(--danger)]";

  const barColor =
    coveragePct >= 80 ? "bg-[var(--accent)]" :
    coveragePct >= 50 ? "bg-amber-500" :
    "bg-[var(--danger)]";

  const showCta = Boolean(ctaLabel && (ctaUrl || onCta));

  return (
    <div className="clinic-panel p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="text-base font-semibold text-[var(--ink)]">Biomarker Coverage</h3>
          <p className="text-sm text-[var(--ink-muted)] mt-0.5">
            {gaps.existing_marker_count} of {gaps.total_tier1_markers} baseline markers collected
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-2xl font-bold ${coverageColor}`}>
            {coveragePct}%
          </span>
          {showCta && ctaUrl && (
            <Link
              href={ctaUrl}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-xl"
            >
              {ctaLabel}
            </Link>
          )}
          {showCta && !ctaUrl && onCta && (
            <button
              type="button"
              onClick={onCta}
              disabled={ctaLoading}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
            >
              {ctaLoading ? "Working…" : ctaLabel}
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="w-full bg-[var(--muted)] rounded-full h-2.5">
        <div
          className={`h-2.5 rounded-full transition-all ${barColor}`}
          style={{ width: `${coveragePct}%` }}
        />
      </div>

      {/* Tier summary */}
      <div className="grid grid-cols-3 gap-3">
        <TierBadge
          tier="Tier 1"
          label="Baseline"
          count={gaps.missing_tier1.length}
          color="red"
        />
        <TierBadge
          tier="Tier 2"
          label="Expanded"
          count={gaps.missing_tier2.length}
          color="yellow"
        />
        <TierBadge
          tier="Tier 3"
          label="Specialty"
          count={gaps.missing_tier3.length}
          color="gray"
        />
      </div>

      {/* Missing tier_1 panels */}
      {gaps.missing_panels_tier1.length > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            Missing Baseline Panels
          </p>
          <div className="flex flex-wrap gap-1.5">
            {gaps.missing_panels_tier1.map((pid) => (
              <span
                key={pid}
                className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-50 text-red-700 border border-red-200"
              >
                {pid.replace(/_/g, " ")}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Missing tier_1 markers by domain */}
      {gaps.missing_tier1.length > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            Missing Baseline Markers ({gaps.missing_tier1.length})
          </p>
          <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {gaps.missing_tier1.map((m) => (
              <span
                key={m.marker_key}
                className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  domainColors[m.domain] || "bg-[var(--muted)] text-[var(--ink)]"
                }`}
                title={m.domain?.replace(/_/g, " ")}
              >
                {m.display_name}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TierBadge({
  tier,
  label,
  count,
  color,
}: {
  tier: string;
  label: string;
  count: number;
  color: "red" | "yellow" | "gray";
}) {
  const colors = {
    red: count > 0 ? "bg-red-50 border-red-200 text-red-700" : "bg-green-50 border-green-200 text-green-700",
    yellow: count > 0 ? "bg-yellow-50 border-yellow-200 text-yellow-700" : "bg-green-50 border-green-200 text-green-700",
    gray: "bg-[var(--muted)] border-[var(--border)] text-[var(--ink-muted)]",
  };

  return (
    <div className={`rounded-lg border p-3 text-center ${colors[color]}`}>
      <div className="text-lg font-bold">{count}</div>
      <div className="text-xs font-medium">{tier}</div>
      <div className="text-xs opacity-75">{label}</div>
    </div>
  );
}
