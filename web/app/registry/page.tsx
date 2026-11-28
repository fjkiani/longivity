"use client";

import { useEffect, useState } from "react";
import Sidebar from "@/components/Sidebar";
import { registryApi, MarkerDetail, PanelDetail } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import { useRouter } from "next/navigation";
import ClinicMessage from "@/components/ClinicMessage";

type View = "markers" | "panels";

export default function RegistryPage() {
  const router = useRouter();
  const [view, setView] = useState<View>("markers");
  const [markers, setMarkers] = useState<MarkerDetail[]>([]);
  const [panels, setPanels] = useState<PanelDetail[]>([]);
  const [meta, setMeta] = useState<any>(null);
  const [domain, setDomain] = useState("");
  const [tier, setTier] = useState("");
  const [search, setSearch] = useState("");
  const [domains, setDomains] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
      return;
    }
    registryApi
      .getMetadata()
      .then((m) => {
        setMeta(m);
        const d =
          m?.domains ||
          m?.marker_domains ||
          m?.domain_list ||
          [];
        if (Array.isArray(d)) setDomains(d.map(String));
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const run = async () => {
      try {
        if (view === "markers") {
          const res = await registryApi.listMarkers({
            domain: domain || undefined,
            tier: tier || undefined,
            search: search || undefined,
            limit: 400,
          });
          if (!cancelled) setMarkers(res.markers || []);
        } else {
          const res = await registryApi.listPanels({
            domain: domain || undefined,
            tier: tier || undefined,
            search: search || undefined,
          });
          if (!cancelled) setPanels(res.panels || []);
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message || "Failed to load registry");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    const t = setTimeout(run, search ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [view, domain, tier, search]);

  return (
    <div className="flex h-screen clinic-shell">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="max-w-5xl mx-auto px-6 py-8">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-semibold text-[var(--ink)]">
              Biomarker Registry
            </h1>
            <p className="text-sm text-[var(--ink-muted)] mt-1">
              Explore 315 markers and orderable panels — domain, tier, and search.
              {meta?.marker_count != null && (
                <span className="ml-2 text-[var(--accent)] font-medium">
                  {meta.marker_count} markers
                </span>
              )}
              {meta?.panel_count != null && (
                <span className="ml-2 text-[var(--accent)] font-medium">
                  · {meta.panel_count} panels
                </span>
              )}
            </p>
          </div>

          <div className="flex gap-1 clinic-panel p-1 mb-4 max-w-xs">
            {([
              { key: "markers" as const, label: "Markers" },
              { key: "panels" as const, label: "Panels" },
            ]).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setView(t.key)}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  view === t.key
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--muted)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="clinic-panel p-4 mb-4 flex flex-col sm:flex-row gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="flex-1 text-sm border border-[var(--border)] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] bg-[var(--surface)]"
            />
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="text-sm border border-[var(--border)] rounded-lg px-3 py-2 bg-[var(--surface-elevated)]"
            >
              <option value="">All domains</option>
              {domains.map((d) => (
                <option key={d} value={d}>
                  {d.replace(/_/g, " ")}
                </option>
              ))}
              {!domains.length && (
                <>
                  <option value="metabolic_core">metabolic core</option>
                  <option value="hematology">hematology</option>
                  <option value="cardiovascular">cardiovascular</option>
                  <option value="inflammation_immune">inflammation immune</option>
                  <option value="nutrients_micronutrients">nutrients</option>
                  <option value="epigenetic_aging">epigenetic aging</option>
                </>
              )}
            </select>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="text-sm border border-[var(--border)] rounded-lg px-3 py-2 bg-[var(--surface-elevated)]"
            >
              <option value="">All tiers</option>
              <option value="tier_1">Tier 1</option>
              <option value="tier_2">Tier 2</option>
              <option value="tier_3">Tier 3</option>
            </select>
          </div>

          {error && <ClinicMessage error={error} className="mb-4" />}
          {loading ? (
            <ClinicMessage loading title="Loading registry…" body="Fetching markers and panels." />
          ) : view === "markers" ? (
            <div className="clinic-panel overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                Showing {markers.length} markers
              </div>
              <div className="overflow-x-auto max-h-[70vh]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-[var(--surface-elevated)]">
                    <tr className="border-b border-[var(--border)]">
                      <th className="text-left py-2 px-3 text-xs font-semibold text-[var(--ink-muted)]">Marker</th>
                      <th className="text-left py-2 px-3 text-xs font-semibold text-[var(--ink-muted)]">Domain</th>
                      <th className="text-left py-2 px-3 text-xs font-semibold text-[var(--ink-muted)]">Tier</th>
                      <th className="text-left py-2 px-3 text-xs font-semibold text-[var(--ink-muted)]">Unit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {markers.map((m) => (
                      <tr key={m.marker_key} className="border-b border-[var(--border)]/60 hover:bg-[var(--accent-soft)]/40">
                        <td className="py-2 px-3">
                          <div className="font-medium text-[var(--ink)]">{m.display_name || m.marker_key}</div>
                          <div className="text-xs font-mono text-[var(--ink-muted)]">{m.marker_key}</div>
                        </td>
                        <td className="py-2 px-3 text-[var(--ink-muted)] text-xs">
                          {(m.domain || "—").replace(/_/g, " ")}
                        </td>
                        <td className="py-2 px-3">
                          <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--muted)] text-[var(--ink)]">
                            {(m.ordering_tier || "—").replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-[var(--ink-muted)] text-xs">{m.unit || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="clinic-panel overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                Showing {panels.length} panels
              </div>
              <div className="divide-y divide-[var(--border)] max-h-[70vh] overflow-y-auto">
                {panels.map((p) => (
                  <div key={p.panel_id} className="p-4 hover:bg-[var(--accent-soft)]/30">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[var(--ink)]">{p.display_name || p.panel_id}</div>
                        <div className="text-xs font-mono text-[var(--ink-muted)] mt-0.5">{p.panel_id}</div>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                        {(p.ordering_tier || "—").replace(/_/g, " ")}
                      </span>
                    </div>
                    {p.domain && (
                      <div className="text-xs text-[var(--ink-muted)] mt-1">{p.domain.replace(/_/g, " ")}</div>
                    )}
                    {(p.markers?.length > 0 || p.approximate_cost_usd != null) && (
                      <div className="text-xs text-[var(--ink-muted)] mt-2">
                        {p.markers?.length ? `${p.markers.length} markers` : null}
                        {p.approximate_cost_usd != null && ` · ~$${p.approximate_cost_usd}`}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
