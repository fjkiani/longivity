"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { testOrdersApi, TestOrder, SavedOrderSummary, BiomarkerGaps } from "@/lib/api";
import { GapSummaryCard } from "@/components/GapSummaryCard";
import { TestOrderReview } from "@/components/TestOrderReview";
import { OrderHistory } from "@/components/OrderHistory";
import Sidebar from "@/components/Sidebar";

type View = "overview" | "generate" | "review" | "history" | "view-order";

export default function TestOrdersPage() {
  const params = useParams();
  const router = useRouter();
  const patientId = params.id as string;

  const [view, setView] = useState<View>("overview");
  const [gaps, setGaps] = useState<BiomarkerGaps | null>(null);
  const [generatedOrder, setGeneratedOrder] = useState<TestOrder | null>(null);
  const [savedOrders, setSavedOrders] = useState<SavedOrderSummary[]>([]);
  const [viewingOrder, setViewingOrder] = useState<TestOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, [patientId]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [gapsData, ordersData] = await Promise.all([
        testOrdersApi.getGaps(patientId),
        testOrdersApi.list(patientId),
      ]);
      setGaps(gapsData);
      setSavedOrders(ordersData);
    } catch (e: any) {
      setError(e.message || "Failed to load data");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const order = await testOrdersApi.generate(patientId);
      setGeneratedOrder(order);
      setView("review");
    } catch (e: any) {
      setError(e.message || "Failed to generate order");
    } finally {
      setGenerating(false);
    }
  };

  const handleApproved = async (_orderId: string) => {
    await loadData();
    setView("history");
    setGeneratedOrder(null);
  };

  const handleViewOrder = async (orderId: string) => {
    setLoading(true);
    try {
      const order = await testOrdersApi.get(patientId, orderId);
      setViewingOrder(order as any);
      setView("view-order");
    } catch (e: any) {
      setError(e.message || "Failed to load order");
    } finally {
      setLoading(false);
    }
  };

  if (loading && !gaps) {
    return (
      <div className="flex h-screen clinic-shell">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center">
          <div className="text-[var(--ink-muted)] text-sm">Loading...</div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen clinic-shell">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
          <button
            onClick={() => router.push(`/patients/${patientId}`)}
            className="flex items-center gap-1 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            ← Back to Patient
          </button>

          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-xl font-semibold text-[var(--ink)]">Test Orders</h1>
              <p className="text-sm text-[var(--ink-muted)] mt-0.5">
                Agent-driven lab test ordering — gap detection, hallmark mapping, escalation rules
              </p>
            </div>
            {view !== "review" && (
              <button
                onClick={handleGenerate}
                disabled={generating}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--accent)] text-white text-sm font-semibold rounded-xl hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <span className="animate-spin">⟳</span>
                    Analyzing...
                  </>
                ) : (
                  <>
                    <span>+</span>
                    Generate Order
                  </>
                )}
              </button>
            )}
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {view !== "review" && view !== "view-order" && (
            <div className="flex gap-1 border-b border-[var(--border)]">
              {(["overview", "history"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setView(tab)}
                  className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                    view === tab
                      ? "border-[var(--accent)] text-[var(--accent)]"
                      : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {tab === "overview" ? "Overview" : `Order History (${savedOrders.length})`}
                </button>
              ))}
            </div>
          )}

          {view === "overview" && (
            <div className="space-y-6">
              {gaps && (
                <GapSummaryCard
                  gaps={gaps}
                  ctaLabel={
                    gaps.missing_tier1.length > 0 || gaps.missing_panels_tier1.length > 0
                      ? "Generate Order"
                      : undefined
                  }
                  onCta={handleGenerate}
                  ctaLoading={generating}
                />
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard label="Total Markers" value="315" sub="in registry" color="teal" />
                <StatCard label="Test Panels" value="45" sub="orderable" color="green" />
                <StatCard label="Escalation Rules" value="50" sub="deterministic" color="orange" />
                <StatCard label="Hallmarks Covered" value="6" sub="aging hallmarks" color="accent" />
              </div>

              <div className="clinic-panel p-5">
                <h3 className="text-sm font-semibold text-[var(--ink)] mb-4">How the Agent Works</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <StepCard
                    step="1"
                    title="Gap Detection"
                    description="Compares existing biomarker values against the required set for this patient's age and sex. Identifies missing baseline, expanded, and specialty markers."
                    color="teal"
                  />
                  <StepCard
                    step="2"
                    title="Hallmark Mapping"
                    description="Maps active longevity hallmarks (nutrient sensing, inflammaging, etc.) to the test panels that assess them. Prioritizes panels covering multiple hallmarks."
                    color="green"
                  />
                  <StepCard
                    step="3"
                    title="Escalation Rules"
                    description="Applies 50 deterministic rules to existing values. Example: LDL > 130 → order ApoB, Lp(a), NMR LipoProfile. No LLM required."
                    color="orange"
                  />
                </div>
              </div>

              {savedOrders.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ink)] mb-3">Recent Orders</h3>
                  <OrderHistory
                    orders={savedOrders.slice(0, 3)}
                    patientId={patientId}
                    onViewOrder={handleViewOrder}
                  />
                  {savedOrders.length > 3 && (
                    <button
                      onClick={() => setView("history")}
                      className="mt-2 text-xs text-[var(--accent)] hover:underline"
                    >
                      View all {savedOrders.length} orders →
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {view === "history" && (
            <OrderHistory
              orders={savedOrders}
              patientId={patientId}
              onViewOrder={handleViewOrder}
            />
          )}

          {view === "review" && generatedOrder && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setView("overview")}
                  className="text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  ← Back
                </button>
                <h2 className="text-base font-semibold text-[var(--ink)]">Review & Approve Order</h2>
              </div>
              <TestOrderReview
                patientId={patientId}
                order={generatedOrder}
                onApproved={handleApproved}
                onCancel={() => setView("overview")}
              />
            </div>
          )}

          {view === "view-order" && viewingOrder && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setView("history")}
                  className="text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  ← Back to History
                </button>
                <h2 className="text-base font-semibold text-[var(--ink)]">Order Details</h2>
                <span className="text-xs text-[var(--ink-muted)]">
                  {new Date(viewingOrder.generated_at).toLocaleDateString()}
                </span>
              </div>
              <TestOrderReview
                patientId={patientId}
                order={viewingOrder}
                onApproved={handleApproved}
                onCancel={() => setView("history")}
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub: string;
  color: "teal" | "green" | "orange" | "accent";
}) {
  const colors = {
    teal: "bg-sky-50 border-sky-200",
    green: "bg-emerald-50 border-emerald-200",
    orange: "bg-orange-50 border-orange-200",
    accent: "bg-[var(--accent-soft)] border-[var(--accent)]/30",
  };
  const textColors = {
    teal: "text-sky-700",
    green: "text-emerald-700",
    orange: "text-orange-700",
    accent: "text-[var(--accent)]",
  };

  return (
    <div className={`rounded-xl border p-4 text-center ${colors[color]}`}>
      <div className={`font-display text-2xl font-semibold ${textColors[color]}`}>{value}</div>
      <div className="text-xs font-medium text-[var(--ink)] mt-0.5">{label}</div>
      <div className="text-xs text-[var(--ink-muted)]">{sub}</div>
    </div>
  );
}

function StepCard({
  step,
  title,
  description,
  color,
}: {
  step: string;
  title: string;
  description: string;
  color: "teal" | "green" | "orange";
}) {
  const colors = {
    teal: "bg-[var(--accent)]",
    green: "bg-emerald-600",
    orange: "bg-orange-600",
  };

  return (
    <div className="flex gap-3">
      <div
        className={`shrink-0 w-7 h-7 rounded-full ${colors[color]} text-white text-xs font-bold flex items-center justify-center`}
      >
        {step}
      </div>
      <div>
        <div className="text-sm font-semibold text-[var(--ink)]">{title}</div>
        <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}
