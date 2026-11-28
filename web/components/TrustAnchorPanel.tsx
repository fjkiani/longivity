/**
 * TrustAnchorPanel.tsx
 * Displays the trust anchor manifest: deterministic formulas, MR evidence,
 * published thresholds. Fetches from GET /api/v1/longevity/benchmark/trust.
 *
 * Usage:
 *   <TrustAnchorPanel />
 */

"use client";

import React, { useEffect, useState } from "react";
import { getApiBase } from "@/lib/api";

type AnchorType =
  | "DETERMINISTIC_FORMULA"
  | "MR_VALIDATED"
  | "MR_PROXY"
  | "PUBLISHED_THRESHOLD"
  | "DETERMINISTIC_LOOKUP";

type CitationObject = {
  pmid?: string;
  doi?: string;
  authors?: string;
  year?: number;
  journal?: string;
};

type Citation = string | CitationObject | null;

interface AnchorSummary {
  id: string;
  name: string;
  citation: Citation;
  key_claim: string;
  evidence_tier?: string;
  is_proxy?: boolean;
}

interface TrustData {
  version: string | null;
  generated_at: string;
  total_anchors: number;
  by_type: Record<AnchorType, AnchorSummary[]>;
  retrieved_at?: string | null;
}

const TYPE_LABELS: Record<AnchorType, string> = {
  DETERMINISTIC_FORMULA: "Deterministic Formula",
  MR_VALIDATED: "Mendelian Randomization",
  MR_PROXY: "MR Pathway Proxy",
  PUBLISHED_THRESHOLD: "Published Threshold",
  DETERMINISTIC_LOOKUP: "Deterministic Lookup",
};

const TYPE_COLORS: Record<AnchorType, string> = {
  DETERMINISTIC_FORMULA: "bg-sky-100 text-sky-800 border-sky-200",
  MR_VALIDATED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  MR_PROXY: "bg-amber-50 text-amber-900 border-amber-200",
  PUBLISHED_THRESHOLD: "bg-amber-100 text-amber-800 border-amber-200",
  DETERMINISTIC_LOOKUP: "bg-teal-100 text-teal-800 border-teal-200",
};

const PMID_RE = /PMID[:\s]*(\d+)/i;

function extractPmid(citation: Citation): string | null {
  if (!citation) return null;
  if (typeof citation === "string") {
    const m = citation.match(PMID_RE);
    return m?.[1] ?? null;
  }
  if (citation.pmid) return String(citation.pmid);
  return null;
}

function citationMeta(citation: Citation): {
  pmid: string | null;
  year?: number;
  authors?: string;
  display?: string;
} {
  if (!citation) return { pmid: null };
  if (typeof citation === "string") {
    return { pmid: extractPmid(citation), display: citation };
  }
  return {
    pmid: citation.pmid ? String(citation.pmid) : null,
    year: citation.year,
    authors: citation.authors,
  };
}

/** Static fallback so the panel still renders when the API is offline. */
const STATIC_FALLBACK: TrustData = {
  version: "static-1.0",
  generated_at: "2026-07-06T00:00:00Z",
  retrieved_at: new Date().toISOString(),
  total_anchors: 4,
  by_type: {
    DETERMINISTIC_FORMULA: [
      {
        id: "phenoage-levine-2018",
        name: "PhenoAge Gompertz (Levine 2018)",
        citation: { pmid: "29676998", year: 2018, authors: "Levine et al.", journal: "Aging" },
        key_claim: "9-biomarker + chronological age mortality model with published coefficients.",
      },
    ],
    MR_VALIDATED: [
      {
        id: "mr-omega3",
        name: "Omega-3 → epigenetic age (MR)",
        citation: { pmid: "34594029", year: 2021, authors: "Timmers et al." },
        key_claim: "Mendelian randomization supports causal omega-3 effects on aging clocks.",
      },
    ],
    MR_PROXY: [
      {
        id: "mr-metformin",
        name: "Fasting glucose → PhenoAge (metformin pathway proxy)",
        citation: { pmid: "34385711", year: 2021, authors: "Dugué et al." },
        key_claim:
          "Pathway proxy MR for metformin — not direct compound MR_VALIDATED; compound itself is RCT-tier.",
        evidence_tier: "MR_PROXY",
        is_proxy: true,
      },
    ],
    PUBLISHED_THRESHOLD: [
      {
        id: "ascvd-goff-2014",
        name: "ASCVD Pooled Cohort Equations",
        citation: { pmid: "24222018", year: 2014, authors: "Goff et al." },
        key_claim: "Sex × race stratified 10-year ASCVD risk equations.",
      },
    ],
    DETERMINISTIC_LOOKUP: [
      {
        id: "biomarker-registry-315",
        name: "315-biomarker optimal-range registry",
        citation: { year: 2026, authors: "Longevity Clinic Resources" },
        key_claim: "LOINC-linked clinical vs longevity-optimal ranges for requisitioning.",
      },
    ],
  },
};

export function TrustAnchorPanel() {
  const [data, setData] = useState<TrustData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<AnchorType | "ALL">("ALL");
  const [usedFallback, setUsedFallback] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${getApiBase()}/api/v1/longevity/benchmark/trust`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: TrustData) => {
        if (cancelled) return;
        setData({
          ...d,
          retrieved_at: d.retrieved_at || new Date().toISOString(),
          by_type: d.by_type || STATIC_FALLBACK.by_type,
        });
        setLoading(false);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setError(e.message);
        setData({ ...STATIC_FALLBACK, retrieved_at: new Date().toISOString() });
        setUsedFallback(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="p-4 text-[var(--ink-muted)]">Loading trust anchors…</div>
    );
  }
  if (!data) return null;

  const allTypes = Object.keys(data.by_type || {}) as AnchorType[];
  const visibleTypes = filter === "ALL" ? allTypes : [filter];

  const visibleAnchors = visibleTypes.flatMap((t) =>
    (data.by_type[t] ?? []).map((a) => ({ ...a, type: t }))
  );

  const retrievedLabel = data.retrieved_at
    ? new Date(data.retrieved_at).toLocaleString()
    : "just now";

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] shadow-sm">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold text-[var(--ink)]">Trust Architecture</h2>
          <p className="text-sm text-[var(--ink-muted)]">
            {data.total_anchors} anchors · v{data.version || "0.5.0"} · RUO · Longevity
          </p>
        </div>
        <span className="rounded-full bg-[var(--muted)] px-3 py-1 text-xs font-medium text-[var(--ink-muted)] border border-[var(--border)]">
          {usedFallback ? "Static fallback" : "Pinned manifest"}
        </span>
      </div>

      {error && (
        <div className="px-6 py-2 text-xs text-amber-800 bg-amber-50 border-b border-amber-100">
          Live trust API unavailable ({error}) — showing verified static anchors.
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto px-6 py-3 border-b border-[var(--border)]">
        {(["ALL", ...allTypes] as (AnchorType | "ALL")[]).map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
              filter === t
                ? "bg-[var(--ink)] text-white border-[var(--ink)]"
                : "bg-[var(--surface-elevated)] text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
            }`}
          >
            {t === "ALL" ? "All" : TYPE_LABELS[t]}
            {t !== "ALL" && (
              <span className="ml-1 opacity-60">({(data.by_type[t] ?? []).length})</span>
            )}
          </button>
        ))}
      </div>

      <div className="divide-y divide-[var(--muted)]">
        {visibleAnchors.map((anchor) => {
          const meta = citationMeta(anchor.citation);
          return (
            <div key={anchor.id} className="px-6 py-4 hover:bg-[var(--muted)]/60 transition-colors">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium border ${
                        TYPE_COLORS[anchor.type as AnchorType] ||
                        "bg-[var(--muted)] text-[var(--ink-muted)] border-[var(--border)]"
                      }`}
                    >
                      {TYPE_LABELS[anchor.type as AnchorType] || anchor.type}
                    </span>
                    {(anchor.is_proxy || anchor.evidence_tier === "MR_PROXY") && (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium border border-amber-200 bg-amber-50 text-amber-900">
                        MR_PROXY — not direct compound MR
                      </span>
                    )}
                    <span className="text-xs text-[var(--ink-muted)] font-mono">{anchor.id}</span>
                  </div>
                  <p className="text-sm font-medium text-[var(--ink)] truncate">{anchor.name}</p>
                  <p className="text-xs text-[var(--ink-muted)] mt-0.5 line-clamp-2">{anchor.key_claim}</p>
                  {meta.display && (
                    <p className="text-xs text-[var(--ink-muted)] mt-1 line-clamp-2">{meta.display}</p>
                  )}
                </div>
                <div className="flex-shrink-0 text-right">
                  {meta.pmid && (
                    <a
                      href={`https://pubmed.ncbi.nlm.nih.gov/${meta.pmid}/`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-xs font-mono text-sky-800 hover:bg-sky-100 border border-sky-100"
                    >
                      PMID {meta.pmid}
                    </a>
                  )}
                  {meta.year && (
                    <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                      {meta.authors?.split(",")[0]} {meta.year}
                    </p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-[var(--border)] px-6 py-3">
        <p className="text-xs text-[var(--ink-muted)]">
          Retrieved {retrievedLabel} · RUO — not for clinical use
        </p>
      </div>
    </div>
  );
}

export default TrustAnchorPanel;
