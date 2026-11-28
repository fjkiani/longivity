"use client";
import { cn, evidenceTierColor } from "@/lib/utils";

interface MrAnchor {
  clock?: string;
  method?: string;
  p_value?: number | string;
  direction?: string;
  citation?: string;
  doi?: string;
  pmid?: string | number;
  note?: string;
}

interface DoseObject {
  range_mg?: string;
  frequency?: string;
  source_pmid?: string;
  context?: string;
  source_note?: string;
}

interface CompoundRec {
  compound_id: string;
  display_name: string;
  relevance_score: number;
  evidence_tier: string;
  evidence_tier_label: string;
  dose?: string | DoseObject | null;
  mr_anchor: MrAnchor | string | null;
  hallmarks_targeted: string[];
}

function formatDose(dose: string | DoseObject | null | undefined): string | null {
  if (!dose) return null;
  if (typeof dose === "string") return dose;
  const parts = [
    dose.range_mg ? `${dose.range_mg} mg` : null,
    dose.frequency || null,
    dose.source_pmid ? `PMID ${dose.source_pmid}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

interface Props {
  recs: CompoundRec[];
}

const TIER_LABELS: Record<string, string> = {
  MR_VALIDATED: "MR Validated",
  RCT: "RCT",
  OBSERVATIONAL: "Observational",
};

function formatMrAnchor(anchor: MrAnchor | string | null | undefined): string | null {
  if (!anchor) return null;
  if (typeof anchor === "string") return anchor;
  const bits = [
    anchor.citation,
    anchor.clock ? `clock: ${anchor.clock}` : null,
    anchor.method ? `method: ${anchor.method}` : null,
    anchor.direction ? `dir: ${anchor.direction}` : null,
    anchor.p_value != null ? `p=${anchor.p_value}` : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : anchor.note || null;
}

function extractPmids(anchor: MrAnchor | string | null | undefined): string[] {
  if (!anchor || typeof anchor === "string") return [];
  if (anchor.pmid == null || anchor.pmid === "") return [];
  return [String(anchor.pmid)];
}

export default function CompoundRecsTable({ recs }: Props) {
  if (!recs || recs.length === 0) {
    return (
      <div className="text-sm text-[var(--ink-muted)] py-4 text-center">
        No compound recommendations for this panel.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {recs.map((rec) => {
        const mrText = formatMrAnchor(rec.mr_anchor);
        const pmids = extractPmids(rec.mr_anchor);
        return (
          <div
            key={rec.compound_id}
            className="flex items-start gap-3 p-3 rounded-lg border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
          >
            <div className="flex-shrink-0 w-10 text-center">
              <div className="text-lg font-bold text-[var(--ink)]">
                {Math.round((rec.relevance_score || 0) * 100)}
              </div>
              <div className="text-xs text-[var(--ink-muted)]">score</div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium text-[var(--ink)] text-sm">{rec.display_name}</span>
                <span
                  className={cn(
                    "text-xs px-2 py-0.5 rounded-full border font-medium",
                    evidenceTierColor(rec.evidence_tier)
                  )}
                >
                  {TIER_LABELS[rec.evidence_tier] || rec.evidence_tier}
                </span>
                {formatDose(rec.dose) && (
                  <span className="text-xs text-[var(--ink-muted)] font-mono">
                    Dose: {formatDose(rec.dose)}
                  </span>
                )}
              </div>
              {mrText && (
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  MR: {mrText}
                </p>
              )}
              {pmids.length > 0 && (
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  PMID{pmids.length > 1 ? "s" : ""}: {pmids.join(", ")}
                </p>
              )}
              {rec.hallmarks_targeted?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {rec.hallmarks_targeted.map((h) => (
                    <span
                      key={h}
                      className="text-xs bg-[var(--muted)] text-[var(--ink-muted)] px-1.5 py-0.5 rounded"
                    >
                      {h.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-shrink-0 w-16">
              <div className="h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] rounded-full"
                  style={{ width: `${Math.round((rec.relevance_score || 0) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
