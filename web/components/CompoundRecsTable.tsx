"use client";
import { useState } from "react";
import { cn, evidenceTierColor, evidenceTierLabel } from "@/lib/utils";
import { evidenceApi, CompoundEvidence, timelineApi } from "@/lib/api";

interface MrAnchor {
  clock?: string;
  method?: string;
  p_value?: number | string;
  direction?: string;
  citation?: string;
  doi?: string;
  pmid?: string | number;
  note?: string;
  exposure?: string;
  is_proxy?: boolean;
  proxy_exposure?: string;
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
  patientId?: string;
  onCompoundStarted?: (compoundId: string) => void;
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
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : anchor.note || null;
}

function extractPmids(anchor: MrAnchor | string | null | undefined): string[] {
  if (!anchor || typeof anchor === "string") return [];
  if (anchor.pmid == null || anchor.pmid === "") return [];
  return [String(anchor.pmid)];
}

export default function CompoundRecsTable({ recs, patientId, onCompoundStarted }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [evidenceById, setEvidenceById] = useState<Record<string, CompoundEvidence | { offline: true; message: string }>>({});

  if (!recs || recs.length === 0) {
    return (
      <div className="text-sm text-[var(--ink-muted)] py-4 text-center">
        No compound recommendations for this panel.
      </div>
    );
  }

  async function startCompound(rec: CompoundRec) {
    if (!patientId) return;
    setStartingId(rec.compound_id);
    setStartError(null);
    try {
      const dose =
        typeof rec.dose === "string"
          ? rec.dose
          : rec.dose?.range_mg
            ? `${rec.dose.range_mg} mg`
            : undefined;
      await timelineApi.startCompound(patientId, rec.compound_id, dose);
      onCompoundStarted?.(rec.compound_id);
    } catch (e: unknown) {
      setStartError(e instanceof Error ? e.message : "Failed to start compound");
    } finally {
      setStartingId(null);
    }
  }

  async function loadEvidence(rec: CompoundRec) {
    if (!patientId) return;
    if (openId === rec.compound_id) {
      setOpenId(null);
      return;
    }
    setOpenId(rec.compound_id);
    if (evidenceById[rec.compound_id]) return;

    setLoadingId(rec.compound_id);
    try {
      const hallmark = rec.hallmarks_targeted?.[0] || "longevity";
      const data = await evidenceApi.compound(patientId, rec.compound_id, hallmark);
      setEvidenceById((prev) => ({ ...prev, [rec.compound_id]: data }));
    } catch (e: any) {
      setEvidenceById((prev) => ({
        ...prev,
        [rec.compound_id]: {
          offline: true,
          message:
            e?.message ||
            "Literature service unavailable. Cached MR anchors remain shown above.",
        },
      }));
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div className="space-y-2">
      {startError && (
        <p className="text-xs text-[var(--danger)] bg-red-50 border border-red-100 rounded-lg px-3 py-2">
          {startError}
        </p>
      )}
      {recs.map((rec) => {
        const mrText = formatMrAnchor(rec.mr_anchor);
        const pmids = extractPmids(rec.mr_anchor);
        const evidence = evidenceById[rec.compound_id];
        const isOpen = openId === rec.compound_id;
        return (
          <div
            key={rec.compound_id}
            className="p-3 rounded-lg border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
          >
            <div className="flex items-start gap-3">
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
                    {evidenceTierLabel(rec.evidence_tier)}
                  </span>
                  {typeof rec.mr_anchor === "object" && rec.mr_anchor?.is_proxy && (
                    <span
                      className={cn(
                        "text-xs px-2 py-0.5 rounded-full border font-medium",
                        evidenceTierColor("MR_PROXY")
                      )}
                      title="Pathway proxy MR — not direct compound Mendelian randomization"
                    >
                      {evidenceTierLabel("MR_PROXY")}
                    </span>
                  )}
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

              <div className="flex-shrink-0 flex flex-col items-end gap-2">
                <div className="w-16">
                  <div className="h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] rounded-full"
                      style={{ width: `${Math.round((rec.relevance_score || 0) * 100)}%` }}
                    />
                  </div>
                </div>
                {patientId && (
                  <>
                    <button
                      type="button"
                      onClick={() => startCompound(rec)}
                      disabled={startingId === rec.compound_id}
                      className="text-xs font-semibold bg-[var(--accent)] text-white px-2.5 py-1 rounded-md hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      {startingId === rec.compound_id ? "Starting…" : "Start Compound"}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadEvidence(rec)}
                      className="text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      {loadingId === rec.compound_id
                        ? "Loading…"
                        : isOpen
                          ? "Hide evidence"
                          : "Evidence"}
                    </button>
                  </>
                )}
              </div>
            </div>

            {isOpen && (
              <div className="mt-3 pt-3 border-t border-[var(--border)] text-sm">
                {loadingId === rec.compound_id && !evidence && (
                  <p className="text-xs text-[var(--ink-muted)]">Fetching literature…</p>
                )}
                {evidence && "offline" in evidence && evidence.offline && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                    Offline / unavailable: {evidence.message}
                  </p>
                )}
                {evidence && !("offline" in evidence) && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[var(--ink)] uppercase tracking-wide">
                        {evidence.evidence_tier === "NON_SYNTHESIZED" ||
                        (evidence as { abstract_digest?: boolean }).abstract_digest
                          ? "PubMed Abstract Digest (No LLM)"
                          : "Literature"}
                      </span>
                      <span
                        className={cn(
                          "text-xs px-2 py-0.5 rounded-full border font-medium",
                          evidenceTierColor(evidence.evidence_tier)
                        )}
                      >
                        {evidenceTierLabel(evidence.evidence_tier)}
                      </span>
                      {evidence.fallback && (
                        <span className="text-xs text-amber-800">fallback synthesis</span>
                      )}
                    </div>
                    <p className="text-sm text-[var(--ink)] leading-relaxed">
                      {evidence.summary || "No synthesis available."}
                    </p>
                    {evidence.papers?.length > 0 && (
                      <ul className="space-y-1">
                        {evidence.papers.map((p, i) => (
                          <li key={`${p.pmid || i}`} className="text-xs text-[var(--ink-muted)]">
                            {p.pmid ? `PMID ${p.pmid}` : "Paper"}
                            {p.title ? ` — ${p.title}` : ""}
                            {p.year ? ` (${p.year})` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
