"use client";

import React, { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import {
  IntelligenceResponse,
  Patient,
  demoApi,
  intelligenceApi,
  patientsApi,
} from "@/lib/api";
import Sidebar from "@/components/Sidebar";
import DemoBanner from "@/components/DemoBanner";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATE_COLORS: Record<string, string> = {
  NEW: "bg-[var(--muted)] text-[var(--ink-muted)]",
  DATA_INCOMPLETE: "bg-amber-50 text-amber-800",
  ASSESSMENT_PENDING: "bg-sky-50 text-sky-800",
  ORDER_PENDING: "bg-orange-50 text-orange-800",
  COMPOUND_CANDIDATE: "bg-[var(--accent-soft)] text-[var(--accent)]",
  MONITORING: "bg-teal-50 text-teal-800",
};

const ALL_STATES = [
  "NEW",
  "DATA_INCOMPLETE",
  "ASSESSMENT_PENDING",
  "ORDER_PENDING",
  "COMPOUND_CANDIDATE",
  "MONITORING",
];

function conditionHeadline(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes.split(".")[0].trim().slice(0, 60);
}

function UrgencyBar({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color =
    pct >= 70 ? "bg-red-500" : pct >= 40 ? "bg-orange-400" : "bg-[var(--accent)]";
  return (
    <div className="flex items-center gap-2 w-32">
      <div className="flex-1 h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono text-[var(--ink-muted)] w-6">{pct}</span>
    </div>
  );
}

type PatientMeta = {
  name: string;
  mrn: string | null;
  condition: string;
};

// ─── Worklist Row ─────────────────────────────────────────────────────────────

function WorklistRow({
  intel,
  meta,
}: {
  intel: IntelligenceResponse;
  meta?: PatientMeta;
}) {
  const stateColor = STATE_COLORS[intel.current_state] ?? "bg-[var(--muted)] text-[var(--ink-muted)]";
  const displayName = meta?.name || intel.patient_id;
  return (
    <tr className="border-b border-[var(--border)] hover:bg-[var(--muted)] transition-colors">
      <td className="py-3 px-4">
        <Link
          href={`/patients/${intel.patient_id}`}
          className="font-medium text-[var(--accent)] hover:underline text-sm"
        >
          {displayName}
        </Link>
        <div className="text-xs text-[var(--ink-muted)] mt-0.5">
          {meta?.mrn ? `MRN ${meta.mrn}` : intel.patient_id}
          {meta?.condition ? ` · ${meta.condition}` : ""}
        </div>
      </td>
      <td className="py-3 px-4">
        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${stateColor}`}>
          {intel.current_state_label ?? intel.current_state}
        </span>
      </td>
      <td className="py-3 px-4">
        <UrgencyBar score={intel.urgency_score} />
      </td>
      <td className="py-3 px-4 text-sm text-[var(--ink)] max-w-xs truncate">
        {intel.next_action?.label ?? "—"}
      </td>
      <td className="py-3 px-4 text-xs text-[var(--ink-muted)]">
        {intel.biological_summary?.phenoage_estimate != null
          ? `${intel.biological_summary.phenoage_estimate.toFixed(1)} yr`
          : "—"}
      </td>
      <td className="py-3 px-4 text-xs text-[var(--ink-muted)]">
        {intel.gap_summary?.tier1_coverage_pct != null
          ? `${intel.gap_summary.tier1_coverage_pct.toFixed(0)}%`
          : "—"}
      </td>
      <td className="py-3 px-4">
        {intel.next_action?.cta_url ? (
          <Link
            href={intel.next_action.cta_url}
            className="text-xs bg-[var(--accent)] text-white px-3 py-1 rounded-md hover:bg-[var(--accent-hover)]"
          >
            {intel.next_action.cta_label ?? "Act"}
          </Link>
        ) : (
          <Link
            href={`/patients/${intel.patient_id}`}
            className="text-xs text-[var(--accent)] hover:underline"
          >
            View
          </Link>
        )}
      </td>
    </tr>
  );
}

// ─── Grid Card ────────────────────────────────────────────────────────────────

function GridCard({
  intel,
  meta,
}: {
  intel: IntelligenceResponse;
  meta?: PatientMeta;
}) {
  const stateColor = STATE_COLORS[intel.current_state] ?? "bg-[var(--muted)] text-[var(--ink-muted)]";
  const urgencyPct = Math.round(intel.urgency_score * 100);
  const urgencyColor =
    urgencyPct >= 70
      ? "text-red-600"
      : urgencyPct >= 40
      ? "text-orange-500"
      : "text-[var(--accent)]";
  const displayName = meta?.name || intel.patient_id;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-4 hover:border-[var(--border-strong)] transition-colors">
      <div className="flex items-start justify-between mb-3">
        <div>
          <Link
            href={`/patients/${intel.patient_id}`}
            className="font-semibold text-[var(--accent)] hover:underline text-sm"
          >
            {displayName}
          </Link>
          <div className="text-xs text-[var(--ink-muted)] mt-0.5">
            {meta?.mrn ? `MRN ${meta.mrn}` : null}
            {meta?.condition ? ` · ${meta.condition}` : ""}
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${stateColor}`}>
          {intel.current_state_label ?? intel.current_state}
        </span>
      </div>

      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-xs text-[var(--ink-muted)]">PhenoAge</div>
          <div className="text-lg font-bold text-[var(--ink)]">
            {intel.biological_summary?.phenoage_estimate != null
              ? `${intel.biological_summary.phenoage_estimate.toFixed(1)}`
              : "—"}
            <span className="text-xs font-normal text-[var(--ink-muted)] ml-1">yr</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-[var(--ink-muted)]">Urgency</div>
          <div className={`text-lg font-bold ${urgencyColor}`}>{urgencyPct}</div>
        </div>
      </div>

      {(intel.biological_summary?.hallmarks_activated?.length || 0) > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {intel.biological_summary.hallmarks_activated.slice(0, 3).map((h) => (
            <span
              key={h}
              className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-xs"
            >
              {h.replace(/_/g, " ")}
            </span>
          ))}
        </div>
      )}

      {intel.next_action && (
        <div className="border-t border-[var(--border)] pt-3 mt-3">
          <div className="text-xs text-[var(--ink-muted)] mb-1">Next action</div>
          <div className="text-xs font-medium text-[var(--ink)] truncate">
            {intel.next_action.label}
          </div>
          {intel.next_action.cta_url && (
            <Link
              href={intel.next_action.cta_url}
              className="mt-2 block text-center text-xs bg-[var(--accent)] text-white px-3 py-1.5 rounded-md hover:bg-[var(--accent-hover)]"
            >
              {intel.next_action.cta_label ?? "Act"}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

type ViewMode = "worklist" | "grid";

export default function ClinicDashboardPage() {
  const [patients, setPatients] = useState<IntelligenceResponse[]>([]);
  const [stateDistribution, setStateDistribution] = useState<Record<string, number>>({});
  const [patientMeta, setPatientMeta] = useState<Record<string, PatientMeta>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>("worklist");
  const [stateFilter, setStateFilter] = useState<string>("");
  const [minUrgency, setMinUrgency] = useState<number>(0);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [envelope, directory] = await Promise.all([
        intelligenceApi.getClinicIntelligenceEnvelope({
          state: stateFilter || undefined,
          min_urgency: minUrgency > 0 ? minUrgency : undefined,
          limit: 100,
        }),
        patientsApi.list().catch(() => [] as Patient[]),
      ]);
      const list = Array.isArray(envelope) ? envelope : (envelope.patients ?? []);
      setPatients(list);
      setStateDistribution(
        Array.isArray(envelope) ? {} : (envelope.state_distribution ?? {})
      );

      const meta: Record<string, PatientMeta> = {};
      for (const p of directory || []) {
        meta[p.id] = {
          name: `${p.first_name} ${p.last_name}`.trim(),
          mrn: p.mrn,
          condition: conditionHeadline(p.notes),
        };
      }
      setPatientMeta(meta);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [stateFilter, minUrgency]);

  async function resetDemoData() {
    if (!window.confirm("Reset all demo patients and reseed clinic intelligence?")) {
      return;
    }
    setResetLoading(true);
    setResetMessage(null);
    try {
      // demoApi resolves NEXT_PUBLIC_DEMO_RESET_KEY → sessionStorage → one-shot prompt
      const result = await demoApi.reset();
      setResetMessage(
        result.message ||
          `Demo reset complete${result.patient_count != null ? ` · ${result.patient_count} patients` : ""}.`
      );
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Demo reset failed";
      const lower = msg.toLowerCase();
      if (
        lower.includes("401") ||
        lower.includes("403") ||
        lower.includes("key missing") ||
        lower.includes("incorrect") ||
        lower.includes("unauthorized") ||
        lower.includes("forbidden")
      ) {
        setResetMessage(
          "Demo reset key missing or incorrect. Set NEXT_PUBLIC_DEMO_RESET_KEY or re-enter the clinic reset key."
        );
      } else if (lower.includes("cancelled")) {
        setResetMessage("Reset cancelled — key required.");
      } else {
        setResetMessage(msg);
      }
    } finally {
      setResetLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const saved = localStorage.getItem("clinic_dashboard_view") as ViewMode | null;
    if (saved) setView(saved);
  }, []);

  const setViewAndSave = (v: ViewMode) => {
    setView(v);
    localStorage.setItem("clinic_dashboard_view", v);
  };

  const distributionChips = useMemo(() => {
    const entries = Object.entries(stateDistribution);
    if (entries.length > 0) return entries;
    const counts: Record<string, number> = {};
    for (const p of patients) {
      const s = p.current_state || "NEW";
      counts[s] = (counts[s] || 0) + 1;
    }
    return Object.entries(counts);
  }, [stateDistribution, patients]);

  function riskTierFromIntel(intel: IntelligenceResponse): string {
    const accel = intel.biological_summary?.accel_tier;
    if (accel) return accel;
    const u = intel.urgency_score ?? 0;
    if (u >= 0.7) return "HIGH";
    if (u >= 0.4) return "MODERATE";
    return "LOW";
  }

  function daysSinceLastDraw(intel: IntelligenceResponse): string {
    const latest = intel.timeline_summary?.latest_panel_date;
    if (latest) {
      const ts = Date.parse(latest);
      if (!Number.isNaN(ts)) {
        return String(Math.max(0, Math.floor((Date.now() - ts) / 86400000)));
      }
    }
    const days = intel.timeline_summary?.days_since_last_action;
    return days != null ? String(days) : "";
  }

  function exportCohortCsv() {
    const escape = (v: string) => {
      if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
      return v;
    };
    const header = [
      "name",
      "id",
      "state",
      "risk_tier",
      "urgency",
      "days_since_last_draw",
      "next_action",
    ];
    const rows = patients.map((intel) => {
      const meta = patientMeta[intel.patient_id];
      const name = meta?.name || intel.patient_id;
      return [
        name,
        intel.patient_id,
        intel.current_state || "",
        riskTierFromIntel(intel),
        String(Math.round((intel.urgency_score ?? 0) * 100)),
        daysSinceLastDraw(intel),
        intel.next_action?.label || "",
      ].map((c) => escape(String(c)));
    });
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `longivity-clinic-cohort-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-screen clinic-shell flex-col">
      <DemoBanner />
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <main className="flex-1 overflow-auto">
          <div className="max-w-7xl mx-auto px-4 py-8">
            <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-[var(--ink)]">Clinic Dashboard</h1>
                <p className="text-sm text-[var(--ink-muted)] mt-1">
                  {patients.length} patient{patients.length !== 1 ? "s" : ""} · sorted by urgency
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={resetDemoData}
                  disabled={resetLoading}
                  className="px-3 py-1.5 rounded-md text-sm font-medium border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:bg-[var(--muted)] disabled:opacity-50"
                >
                  {resetLoading ? "Resetting…" : "Reset Demo Data"}
                </button>
                <button
                  type="button"
                  onClick={exportCohortCsv}
                  disabled={patients.length === 0}
                  className="px-3 py-1.5 rounded-md text-sm font-medium border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:bg-[var(--muted)] disabled:opacity-50"
                >
                  Export Cohort CSV
                </button>
                <button
                  onClick={() => setViewAndSave("worklist")}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    view === "worklist"
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--muted)]"
                  }`}
                >
                  Worklist
                </button>
                <button
                  onClick={() => setViewAndSave("grid")}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                    view === "grid"
                      ? "bg-[var(--accent)] text-white"
                      : "bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--muted)]"
                  }`}
                >
                  Grid
                </button>
              </div>
            </div>

            {resetMessage && (
              <div className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--muted)] px-4 py-3 text-sm text-[var(--ink)]">
                {resetMessage}
              </div>
            )}

            {distributionChips.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {distributionChips.map(([state, count]) => (
                  <button
                    key={state}
                    onClick={() => setStateFilter(stateFilter === state ? "" : state)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                      stateFilter === state
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : `${STATE_COLORS[state] || "bg-[var(--muted)] text-[var(--ink-muted)]"} border-transparent`
                    }`}
                  >
                    {(state || "").replace(/_/g, " ")} · {count}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-3 mb-6 flex-wrap">
              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="text-sm border border-[var(--border)] rounded-md px-3 py-1.5 bg-[var(--surface-elevated)] text-[var(--ink)]"
              >
                <option value="">All states</option>
                {ALL_STATES.map((s) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
              <select
                value={minUrgency}
                onChange={(e) => setMinUrgency(Number(e.target.value))}
                className="text-sm border border-[var(--border)] rounded-md px-3 py-1.5 bg-[var(--surface-elevated)] text-[var(--ink)]"
              >
                <option value={0}>All urgency</option>
                <option value={0.3}>≥ 30 urgency</option>
                <option value={0.5}>≥ 50 urgency</option>
                <option value={0.7}>≥ 70 urgency (high)</option>
              </select>
              <button
                onClick={load}
                className="text-sm text-[var(--accent)] hover:text-[var(--accent-hover)]"
              >
                Refresh
              </button>
            </div>

            {loading ? (
              <div className="text-center py-16 text-[var(--ink-muted)] text-sm">
                Loading clinic intelligence…
              </div>
            ) : error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {error}
              </div>
            ) : patients.length === 0 ? (
              <div className="text-center py-16 text-[var(--ink-muted)] text-sm">
                No patients match the current filters.
              </div>
            ) : view === "worklist" ? (
              <div className="bg-[var(--surface-elevated)] rounded-xl border border-[var(--border)] overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--muted)]">
                      {[
                        "Patient",
                        "State",
                        "Urgency",
                        "Next Action",
                        "PhenoAge",
                        "Coverage",
                        "",
                      ].map((h) => (
                        <th
                          key={h}
                          className="py-3 px-4 text-left text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {patients.map((p) => (
                      <WorklistRow
                        key={p.patient_id}
                        intel={p}
                        meta={patientMeta[p.patient_id]}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {patients.map((p) => (
                  <GridCard
                    key={p.patient_id}
                    intel={p}
                    meta={patientMeta[p.patient_id]}
                  />
                ))}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
