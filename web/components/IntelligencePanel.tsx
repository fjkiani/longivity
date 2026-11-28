"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  IntelligenceResponse,
  ScoredAction,
  intelligenceApi,
} from "@/lib/api";
import ClinicMessage from "@/components/ClinicMessage";

const STATE_COLORS: Record<string, string> = {
  NEW: "bg-[var(--muted)] text-[var(--ink-muted)]",
  DATA_INCOMPLETE: "bg-amber-100 text-amber-800",
  ASSESSMENT_PENDING: "bg-sky-100 text-sky-800",
  ORDER_PENDING: "bg-orange-100 text-orange-800",
  COMPOUND_CANDIDATE: "bg-[var(--accent-soft)] text-[var(--accent)]",
  MONITORING: "bg-emerald-100 text-emerald-800",
};

const URGENCY_COLORS: Record<string, string> = {
  high: "bg-red-500",
  medium: "bg-orange-400",
  low: "bg-amber-400",
  routine: "bg-[var(--accent)]",
};

const ACTION_ICONS: Record<string, string> = {
  order_baseline_panel: "🧪",
  order_escalation_panel: "⚠️",
  run_assessment: "📊",
  review_assessment: "👁️",
  start_compound: "💊",
  schedule_followup: "📅",
  upload_results: "📤",
};

function UrgencyBar({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color =
    pct >= 70 ? "bg-red-500" : pct >= 40 ? "bg-orange-400" : "bg-[var(--accent)]";
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 bg-[var(--muted)] rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono text-[var(--ink-muted)] w-8">{pct}%</span>
    </div>
  );
}

function ActionCard({ action, primary }: { action: ScoredAction; primary?: boolean }) {
  const icon = ACTION_ICONS[action.type] || "▶️";
  const urgencyColor = URGENCY_COLORS[action.urgency] || "bg-gray-400";
  return (
    <div
      className={`rounded-lg border p-4 ${
        primary
          ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-sm"
          : "border-[var(--border)] bg-[var(--surface-elevated)]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <span className="text-2xl">{icon}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-[var(--ink)] text-sm">{action.label}</span>
              <span
                className={`inline-block w-2 h-2 rounded-full ${urgencyColor}`}
                title={action.urgency}
              />
              <span className="text-xs text-[var(--ink-muted)] capitalize">{action.urgency}</span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">{action.reason}</p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <span className="text-xs font-mono text-[var(--ink-muted)]">
            {Math.round(action.score * 100)}
          </span>
          {action.cta_url && action.cta_label && (
            <Link
              href={action.cta_url}
              className="text-xs bg-[var(--accent)] text-white px-3 py-1 rounded-md hover:bg-[var(--accent-hover)] whitespace-nowrap"
            >
              {action.cta_label}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

interface Props {
  patientId: string;
  initial?: IntelligenceResponse | null;
}

export default function IntelligencePanel({ patientId, initial }: Props) {
  const [intel, setIntel] = useState<IntelligenceResponse | null>(initial ?? null);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  React.useEffect(() => {
    if (!initial) {
      intelligenceApi
        .getPatientIntelligence(patientId)
        .then(setIntel)
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }
  }, [patientId, initial]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await intelligenceApi.getPatientIntelligence(patientId, true);
      setIntel(fresh);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <ClinicMessage
        loading
        title="Computing patient intelligence…"
        body="Scoring next actions from panels, gaps, and timeline."
      />
    );
  }

  if (error) {
    return <ClinicMessage error={error} title="Intelligence unavailable" />;
  }

  if (!intel) return null;

  const { biological_summary: bio, gap_summary: gap, timeline_summary: tl } = intel;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              STATE_COLORS[intel.current_state] ?? "bg-[var(--muted)] text-[var(--ink-muted)]"
            }`}
          >
            {intel.current_state_label ?? intel.current_state}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--ink-muted)]">Urgency</span>
            <UrgencyBar score={intel.urgency_score} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {intel.cache_hit && (
            <span className="text-xs text-[var(--ink-muted)]">
              Cached · {new Date(intel.computed_at).toLocaleTimeString()}
            </span>
          )}
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="text-xs text-[var(--accent)] hover:text-[var(--accent-hover)] disabled:opacity-50 font-medium"
          >
            {refreshing ? "Refreshing…" : "↻ Refresh"}
          </button>
        </div>
      </div>

      {intel.next_action && (
        <div>
          <h3 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            Recommended Next Action
          </h3>
          <ActionCard action={intel.next_action} primary />
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: "PhenoAge",
            value:
              bio.phenoage_estimate != null
                ? `${bio.phenoage_estimate.toFixed(1)} yr`
                : "—",
            sub:
              bio.age_acceleration != null
                ? `${bio.age_acceleration > 0 ? "+" : ""}${bio.age_acceleration.toFixed(1)} yr`
                : null,
            subColor:
              (bio.age_acceleration ?? 0) > 2
                ? "text-red-500"
                : (bio.age_acceleration ?? 0) > 0
                ? "text-orange-500"
                : "text-[var(--accent)]",
          },
          {
            label: "Tier-1 Coverage",
            value: `${gap.tier1_coverage_pct.toFixed(0)}%`,
            sub: `${gap.missing_tier1_count} missing`,
            subColor: "text-[var(--ink-muted)]",
          },
          {
            label: "Escalation Rules",
            value: String(gap.escalation_rules_firing),
            sub: gap.escalation_rules_firing > 0 ? "firing" : "none",
            subColor:
              gap.escalation_rules_firing > 0 ? "text-orange-500" : "text-[var(--accent)]",
          },
          {
            label: "Panels",
            value: String(tl.panel_count),
            sub: tl.latest_panel_date
              ? `Last: ${new Date(tl.latest_panel_date).toLocaleDateString()}`
              : "No panels",
            subColor: "text-[var(--ink-muted)]",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-center"
          >
            <div className="text-xs text-[var(--ink-muted)] mb-1">{stat.label}</div>
            <div className="font-display text-xl font-semibold text-[var(--ink)]">{stat.value}</div>
            {stat.sub && (
              <div className={`text-xs mt-0.5 ${stat.subColor}`}>{stat.sub}</div>
            )}
          </div>
        ))}
      </div>

      {bio.hallmarks_activated.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            Active Hallmarks
          </h3>
          <div className="flex flex-wrap gap-2">
            {bio.hallmarks_activated.map((h) => (
              <span
                key={h}
                className="px-2 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium"
              >
                {h.replace(/_/g, " ")}
              </span>
            ))}
          </div>
        </div>
      )}

      {intel.top_compound && (
        <div className="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-[var(--accent)] uppercase tracking-wide mb-1">
                Top Compound Candidate
              </div>
              <div className="font-semibold text-[var(--ink)]">
                {intel.top_compound.display_name}
              </div>
              <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                {intel.top_compound.hallmark.replace(/_/g, " ")} ·{" "}
                {intel.top_compound.evidence_tier}
              </div>
            </div>
            <div className="font-display text-2xl font-semibold text-[var(--accent)]">
              {Math.round(intel.top_compound.relevance_score * 100)}
              <span className="text-sm font-normal text-[var(--ink-muted)]">/100</span>
            </div>
          </div>
        </div>
      )}

      {intel.available_actions.length > 1 && (
        <div>
          <h3 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide mb-2">
            All Available Actions
          </h3>
          <div className="space-y-2">
            {intel.available_actions.slice(1).map((action) => (
              <ActionCard key={action.type} action={action} />
            ))}
          </div>
        </div>
      )}

      <details className="text-xs text-[var(--ink-muted)]">
        <summary className="cursor-pointer hover:text-[var(--ink)]">
          Scoring breakdown
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-1 font-mono">
          {Object.entries(intel.scoring_breakdown)
            .filter(([k]) => k !== "weights")
            .map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <span>{k}</span>
                <span>{typeof v === "number" ? v.toFixed(3) : String(v)}</span>
              </div>
            ))}
        </div>
      </details>
    </div>
  );
}
