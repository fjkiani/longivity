"use client";

import { useState } from "react";
import { SavedOrderSummary, testOrdersApi } from "@/lib/api";
import { LabRequisitionSheet, RequisitionPayload } from "@/components/LabRequisitionSheet";

interface Props {
  orders: SavedOrderSummary[];
  patientId: string;
  patientName?: string;
  onViewOrder: (orderId: string) => void;
}

const statusConfig: Record<string, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-yellow-100 text-yellow-800" },
  approved: { label: "Approved", className: "bg-blue-100 text-blue-800" },
  sent: { label: "Sent to Lab", className: "bg-[var(--accent-soft)] text-[var(--accent)]" },
  resulted: { label: "Resulted", className: "bg-green-100 text-green-800" },
  cancelled: { label: "Cancelled", className: "bg-gray-100 text-gray-600" },
};

export function OrderHistory({ orders, patientId, patientName, onViewOrder }: Props) {
  const [reqLoading, setReqLoading] = useState<string | null>(null);
  const [requisition, setRequisition] = useState<RequisitionPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRequisition(orderId: string) {
    setReqLoading(orderId);
    setError(null);
    try {
      const data = await testOrdersApi.getRequisition(patientId, orderId);
      setRequisition(data as RequisitionPayload);
    } catch (e: any) {
      setError(e.message || "Failed to load requisition");
    } finally {
      setReqLoading(null);
    }
  }

  if (orders.length === 0) {
    return (
      <div className="text-center py-8 text-[var(--ink-muted)] text-sm">
        No test orders yet. Generate your first order above.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {orders.map((order) => {
        const status = statusConfig[order.status] || statusConfig.pending;
        const date = order.approved_at || order.generated_at;
        const formattedDate = date
          ? new Date(date).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "—";

        return (
          <div
            key={order.order_id}
            className="flex items-center gap-4 p-4 clinic-panel hover:border-[var(--border-strong)] transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${status.className}`}
                >
                  {status.label}
                </span>
                <span className="text-xs text-[var(--ink-muted)]">{formattedDate}</span>
              </div>
              {order.summary && (
                <div className="mt-1 flex gap-4 text-xs text-[var(--ink-muted)]">
                  <span>{order.summary.total_panels_recommended} panels</span>
                  <span>${order.summary.total_estimated_cost_usd?.toLocaleString()}</span>
                  <span>{order.summary.tier1_coverage_pct}% baseline coverage</span>
                  {order.summary.escalation_rules_triggered > 0 && (
                    <span className="text-orange-600">
                      {order.summary.escalation_rules_triggered} escalations
                    </span>
                  )}
                </div>
              )}
              {order.notes && (
                <p className="mt-1 text-xs text-[var(--ink-muted)] truncate">{order.notes}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleRequisition(order.order_id)}
                disabled={reqLoading === order.order_id}
                className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline disabled:opacity-50"
              >
                {reqLoading === order.order_id ? "Loading…" : "Requisition"}
              </button>
              <button
                onClick={() => onViewOrder(order.order_id)}
                className="text-xs font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline"
              >
                View
              </button>
            </div>
          </div>
        );
      })}

      {requisition && (
        <LabRequisitionSheet
          data={requisition}
          patientName={patientName}
          onClose={() => setRequisition(null)}
        />
      )}
    </div>
  );
}
