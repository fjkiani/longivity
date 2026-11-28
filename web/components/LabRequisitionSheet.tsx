"use client";

import { useEffect } from "react";

export interface RequisitionPanel {
  panel_id: string;
  display_name: string;
  quest_code?: string | null;
  labcorp_code?: string | null;
  fasting_required?: boolean;
  specimen_types?: string[];
  approximate_cost_usd?: number;
}

export interface RequisitionPayload {
  order_id: string;
  patient_id: string;
  status?: string;
  generated_at?: string | null;
  requisition: {
    panels?: RequisitionPanel[];
    line_items?: RequisitionPanel[];
    total_panels?: number;
    total_estimated_cost_usd?: number;
    fasting_required?: boolean;
    specimen_requirements?: string[];
  };
  patient_name?: string;
}

interface Props {
  data: RequisitionPayload;
  patientName?: string;
  onClose: () => void;
}

export function LabRequisitionSheet({ data, patientName, onClose }: Props) {
  const req = data.requisition || {};
  const panels = req.panels?.length ? req.panels : req.line_items || [];
  const totalCost = req.total_estimated_cost_usd;
  const fasting = req.fasting_required ?? panels.some((p) => p.fasting_required);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-auto no-print-backdrop">
      <div className="lab-requisition-print w-full max-w-3xl clinic-panel p-6 my-6 bg-[var(--surface-elevated)]">
        <div className="no-print flex items-center justify-between gap-3 mb-5">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Lab Requisition Sheet</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-3 py-2 rounded-xl"
            >
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border border-[var(--border)] text-sm px-3 py-2 rounded-xl text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Close
            </button>
          </div>
        </div>

        <header className="border-b border-[var(--border)] pb-4 mb-5">
          <p className="text-xs tracking-[0.16em] uppercase text-[var(--accent)] font-semibold">
            Longevity Lab Requisition
          </p>
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] mt-1">
            {patientName || "Patient"} — Test Order
          </h1>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-muted)]">
            <span>Order ID: {data.order_id}</span>
            {data.status && <span className="capitalize">Status: {data.status}</span>}
            {data.generated_at && (
              <span>Generated: {new Date(data.generated_at).toLocaleDateString()}</span>
            )}
          </div>
        </header>

        <section className="mb-6 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <div className="text-xs text-[var(--ink-muted)]">Panels</div>
            <div className="font-display text-xl font-semibold text-[var(--ink)]">
              {req.total_panels ?? panels.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--ink-muted)]">Est. Cost</div>
            <div className="font-display text-xl font-semibold text-[var(--ink)]">
              {totalCost != null ? `$${Number(totalCost).toLocaleString()}` : "—"}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--ink-muted)]">Fasting</div>
            <div className="font-display text-xl font-semibold text-[var(--ink)]">
              {fasting ? "Required" : "Not required"}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--ink-muted)]">Specimen</div>
            <div className="text-sm font-medium text-[var(--ink)]">
              {(req.specimen_requirements || []).join(", ") || "—"}
            </div>
          </div>
        </section>

        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
              <th className="py-2 pr-3 font-medium">Panel</th>
              <th className="py-2 pr-3 font-medium">Quest</th>
              <th className="py-2 pr-3 font-medium">LabCorp</th>
              <th className="py-2 pr-3 font-medium">Fasting</th>
              <th className="py-2 font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {panels.map((p) => (
              <tr key={p.panel_id} className="border-b border-[var(--border)]/60">
                <td className="py-2 pr-3 text-[var(--ink)]">
                  <div>{p.display_name}</div>
                  <div className="text-xs text-[var(--ink-muted)] font-mono">{p.panel_id}</div>
                </td>
                <td className="py-2 pr-3 font-mono text-xs">{p.quest_code || "—"}</td>
                <td className="py-2 pr-3 font-mono text-xs">{p.labcorp_code || "—"}</td>
                <td className="py-2 pr-3">{p.fasting_required ? "Yes" : "No"}</td>
                <td className="py-2">
                  {p.approximate_cost_usd != null ? `$${p.approximate_cost_usd}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="mt-6 text-xs text-[var(--ink-muted)]">
          Research-use-only (RUO). Transmit to the preferred laboratory with patient demographics and ICD
          indication as required by clinic policy.
        </p>
      </div>
    </div>
  );
}
