"use client";

import React, { useEffect, useState } from "react";
import { PatientTimeline as PatientTimelineType, intelligenceApi } from "@/lib/api";
import ClinicMessage from "@/components/ClinicMessage";

const EVENT_ICONS: Record<string, string> = {
  panel_uploaded: "📋",
  panel_created_manual: "✏️",
  assessment_run: "📊",
  test_order_generated: "🧪",
  test_order_approved: "✅",
  test_order_sent: "📬",
  test_order_resulted: "📥",
  medications_updated: "💊",
  compound_started: "💊",
  compound_stopped: "🛑",
  intelligence_computed: "🤖",
  clinician_note: "📝",
};

/** Clinical token borders/backgrounds — no pink/blue/yellow/gray sludge. */
const EVENT_COLORS: Record<string, string> = {
  panel_uploaded: "border-[var(--accent)]/30 bg-[var(--accent-soft)]",
  panel_created_manual: "border-[var(--accent)]/30 bg-[var(--accent-soft)]",
  assessment_run: "border-[var(--accent)]/40 bg-[var(--accent-soft)]",
  test_order_generated: "border-[var(--warn)]/40 bg-[var(--muted)]",
  test_order_approved: "border-[var(--success)]/40 bg-[var(--accent-soft)]",
  test_order_sent: "border-[var(--border-strong)] bg-[var(--muted)]",
  test_order_resulted: "border-[var(--accent)]/30 bg-[var(--accent-soft)]",
  medications_updated: "border-[var(--accent)]/40 bg-[var(--accent-soft)]",
  intelligence_computed: "border-[var(--border)] bg-[var(--muted)]",
  compound_started: "border-[var(--accent)]/50 bg-[var(--accent-soft)]",
  compound_stopped: "border-[var(--danger)]/30 bg-[var(--muted)]",
  clinician_note: "border-[var(--border-strong)] bg-[var(--surface-elevated)]",
};

interface Props {
  patientId: string;
  refreshKey?: number;
}

export default function PatientTimeline({ patientId, refreshKey = 0 }: Props) {
  const [timeline, setTimeline] = useState<PatientTimelineType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    intelligenceApi
      .getPatientTimeline(patientId)
      .then(setTimeline)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [patientId, refreshKey]);

  if (loading) {
    return (
      <ClinicMessage loading title="Loading timeline…" body="Fetching clinical events for this chart." />
    );
  }

  if (error) {
    return <ClinicMessage error={error} title="Timeline unavailable" />;
  }

  if (!timeline || timeline.events.length === 0) {
    return (
      <ClinicMessage
        title="No clinical events yet"
        body="Panel uploads, assessments, and orders will appear here as the chart progresses."
      />
    );
  }

  return (
    <div className="space-y-3">
      {timeline.events.map((event) => {
        const icon = EVENT_ICONS[event.event_type] || "•";
        const colorClass =
          EVENT_COLORS[event.event_type] || "border-[var(--border)] bg-[var(--surface-elevated)]";
        return (
          <div
            key={event.id}
            className={`rounded-lg border p-3 ${colorClass}`}
          >
            <div className="flex items-start gap-3">
              <span className="text-lg shrink-0">{icon}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-sm font-medium text-[var(--ink)]">
                    {event.summary}
                  </span>
                  <span className="text-xs text-[var(--ink-muted)] shrink-0">
                    {new Date(event.event_at).toLocaleString()}
                  </span>
                </div>
                {event.actor_name && (
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    by {event.actor_name}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
