"use client";
import { PanelValue } from "@/lib/api";
import { cn, markerStatus } from "@/lib/utils";

interface Props {
  values: PanelValue[];
}

const MARKER_LABELS: Record<string, string> = {
  albumin: "Albumin",
  creatinine: "Creatinine",
  glucose: "Glucose",
  alkaline_phosphatase: "Alkaline Phosphatase",
  wbc: "WBC",
  lymphocyte_percent: "Lymphocytes %",
  mcv: "MCV",
  rdw: "RDW",
  crp: "hsCRP",
  ldl: "LDL Cholesterol",
  hdl: "HDL Cholesterol",
  triglycerides: "Triglycerides",
  total_cholesterol: "Total Cholesterol",
  hba1c: "HbA1c",
  testosterone: "Testosterone",
  tsh: "TSH",
  ferritin: "Ferritin",
  vitamin_d: "Vitamin D",
  homocysteine: "Homocysteine",
  egfr: "eGFR",
  bun: "BUN",
  ast: "AST",
  alt: "ALT",
  hemoglobin: "Hemoglobin",
  hematocrit: "Hematocrit",
  platelets: "Platelets",
  sodium: "Sodium",
  potassium: "Potassium",
  igf1: "IGF-1",
  dhea_s: "DHEA-S",
  insulin: "Insulin",
};

// PhenoAge critical markers
const PHENOAGE_MARKERS = new Set([
  "albumin", "creatinine", "glucose", "alkaline_phosphatase",
  "wbc", "lymphocyte_percent", "mcv", "rdw", "crp",
]);

const STATUS_BADGE: Record<
  ReturnType<typeof markerStatus>,
  { label: string; className: string }
> = {
  optimal: {
    label: "Optimal",
    className: "bg-[var(--accent-soft)] text-[var(--accent)]",
  },
  high: {
    label: "High",
    className: "bg-red-50 text-[var(--danger)]",
  },
  low: {
    label: "Low",
    className: "bg-amber-50 text-amber-800",
  },
  unknown: {
    label: "—",
    className: "bg-[var(--muted)] text-[var(--ink-muted)]",
  },
};

export default function BiomarkerTable({ values }: Props) {
  const sorted = [...values].sort((a, b) => {
    const aPA = PHENOAGE_MARKERS.has(a.marker_key) ? 0 : 1;
    const bPA = PHENOAGE_MARKERS.has(b.marker_key) ? 0 : 1;
    if (aPA !== bPA) return aPA - bPA;
    return (MARKER_LABELS[a.marker_key] || a.marker_key).localeCompare(
      MARKER_LABELS[b.marker_key] || b.marker_key
    );
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className="text-left py-2 px-3 text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide">Marker</th>
            <th className="text-right py-2 px-3 text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide">Value</th>
            <th className="text-right py-2 px-3 text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide">Range</th>
            <th className="text-center py-2 px-3 text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wide">Status</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((v) => {
            const status = markerStatus(v.value, v.ref_low, v.ref_high);
            const badge = STATUS_BADGE[status];
            const label = MARKER_LABELS[v.marker_key] || v.marker_display || v.marker_key;
            const isPhenoAge = PHENOAGE_MARKERS.has(v.marker_key);

            return (
              <tr key={v.marker_key} className="border-b border-[var(--border)]/60 hover:bg-[var(--muted)]/50">
                <td className="py-2.5 px-3">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--ink)]">{label}</span>
                    {isPhenoAge && (
                      <span className="text-xs bg-[var(--accent-soft)] text-[var(--accent)] px-1.5 py-0.5 rounded font-medium">
                        PhenoAge
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-2.5 px-3 text-right font-mono font-medium text-[var(--ink)]">
                  {v.value} {v.unit && <span className="text-[var(--ink-muted)] font-normal text-xs">{v.unit}</span>}
                </td>
                <td className="py-2.5 px-3 text-right text-xs text-[var(--ink-muted)]">
                  {v.ref_low != null && v.ref_high != null
                    ? `${v.ref_low}–${v.ref_high}`
                    : v.ref_low != null
                    ? `>${v.ref_low}`
                    : v.ref_high != null
                    ? `<${v.ref_high}`
                    : "—"}
                </td>
                <td className="py-2.5 px-3 text-center">
                  <span
                    className={cn(
                      "inline-block px-2 py-0.5 rounded-full text-xs font-medium",
                      badge.className
                    )}
                  >
                    {badge.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
