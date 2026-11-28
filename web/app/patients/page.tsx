"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { patientsApi, Patient, intelligenceApi, IntelligenceResponse } from "@/lib/api";
import { isAuthenticated, getUser } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import DemoBanner from "@/components/DemoBanner";
import ClinicMessage from "@/components/ClinicMessage";
import { formatDate, formatAge } from "@/lib/utils";

const STATE_LABELS: Record<string, { label: string; color: string }> = {
  NEW: { label: "New Patient", color: "bg-[var(--muted)] text-[var(--ink-muted)]" },
  DATA_INCOMPLETE: { label: "Needs Lab Work", color: "bg-amber-50 text-amber-800" },
  ASSESSMENT_PENDING: { label: "Ready to Assess", color: "bg-sky-50 text-sky-800" },
  ORDER_PENDING: { label: "Order Recommended", color: "bg-orange-50 text-orange-800" },
  COMPOUND_CANDIDATE: { label: "Ready for Protocol", color: "bg-[var(--accent-soft)] text-[var(--accent)]" },
  MONITORING: { label: "Active Monitoring", color: "bg-teal-50 text-teal-800" },
};

function stateLabel(state: string | undefined) {
  if (!state) return { label: "—", color: "bg-[var(--muted)] text-[var(--ink-muted)]" };
  return STATE_LABELS[state] || { label: state, color: "bg-[var(--muted)] text-[var(--ink-muted)]" };
}

function accelColor(accel: number | undefined | null): string {
  if (accel == null) return "text-[var(--ink-muted)]";
  if (accel > 10) return "text-red-700 font-bold";
  if (accel > 5) return "text-orange-700 font-semibold";
  if (accel > 0) return "text-amber-700";
  if (accel < -5) return "text-[var(--accent)] font-semibold";
  return "text-[var(--accent-mid)]";
}

function accelLabel(accel: number | undefined | null): string {
  if (accel == null) return "—";
  const sign = accel >= 0 ? "+" : "";
  return `${sign}${accel.toFixed(1)}yr`;
}

function conditionHeadline(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes.split(".")[0].trim().slice(0, 60);
}

export default function PatientsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen clinic-shell items-center justify-center text-sm text-[var(--ink-muted)]">
          Loading patients…
        </div>
      }
    >
      <PatientsPageInner />
    </Suspense>
  );
}

function PatientsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [intelligence, setIntelligence] = useState<Record<string, IntelligenceResponse>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [flash, setFlash] = useState("");
  const user = getUser();
  const isDemo = user?.is_demo || user?.email === "demo@longivity.ai";

  useEffect(() => {
    if (searchParams.get("archived") === "1") {
      setFlash("Patient archived successfully.");
      router.replace("/patients", { scroll: false });
    }
  }, [searchParams, router]);

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
      return;
    }
    patientsApi
      .list()
      .then(async (pts) => {
        setPatients(pts);
        const intel: Record<string, IntelligenceResponse> = {};
        await Promise.allSettled(
          pts.map(async (p) => {
            try {
              intel[p.id] = await intelligenceApi.getPatientIntelligence(p.id);
            } catch {
              /* optional */
            }
          })
        );
        setIntelligence(intel);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [router]);

  const filtered = patients.filter((p) => {
    const q = search.toLowerCase();
    return (
      p.first_name.toLowerCase().includes(q) ||
      p.last_name.toLowerCase().includes(q) ||
      (p.mrn || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q) ||
      (p.notes || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex h-screen clinic-shell flex-col">
      <DemoBanner />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-auto">
          <div className="max-w-6xl mx-auto px-6 py-8">
            <div className="flex items-center justify-between mb-8">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[var(--ink)] tracking-tight">Patients</h1>
                <p className="text-sm text-[var(--ink-muted)] mt-1">
                  {patients.length} in clinic{isDemo ? " · Research Use Only" : ""}
                </p>
              </div>
              {!isDemo && (
                <Link
                  href="/patients/new"
                  className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  + Add Patient
                </Link>
              )}
            </div>

            {flash && (
              <div className="mb-4 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--accent)]">
                {flash}
              </div>
            )}

            <div className="clinic-panel overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border)]">
                <input
                  type="text"
                  placeholder="Search by name, MRN, or condition…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full text-sm border border-[var(--border)] rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] bg-[var(--surface)] text-[var(--ink)]"
                />
              </div>

              {loading ? (
                <ClinicMessage loading title="Loading patients…" body="Fetching clinic roster." className="border-0 shadow-none rounded-none" />
              ) : error ? (
                <ClinicMessage error={error} className="border-0 shadow-none rounded-none" />
              ) : filtered.length === 0 ? (
                <ClinicMessage
                  className="border-0 shadow-none rounded-none"
                  title={search ? "No matches" : "No patients yet"}
                  body={
                    search
                      ? "No patients match your search."
                      : isDemo
                        ? "Demo clinic has no seeded patients yet. Re-enter via demo login after the backend seed runs."
                        : "Add a patient to start the clinical worklist."
                  }
                  actionHref={search ? undefined : isDemo ? "/demo-login" : "/patients/new"}
                  actionLabel={search ? undefined : isDemo ? "Open demo login" : "Add your first patient"}
                />
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--muted)]/40">
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Patient</th>
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Age / Sex</th>
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Condition</th>
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Bio Age</th>
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Status</th>
                      <th className="text-left py-3 px-4 text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">Last Lab</th>
                      <th className="py-3 px-4" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((p) => {
                      const intel = intelligence[p.id];
                      const accel = intel?.biological_summary?.age_acceleration;
                      const sl = stateLabel(intel?.current_state);
                      const condition = conditionHeadline(p.notes);
                      return (
                        <tr key={p.id} className="border-b border-[var(--border)]/60 hover:bg-[var(--accent-soft)]/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[var(--ink)]">
                              {p.first_name} {p.last_name}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)] font-mono">{p.mrn || ""}</div>
                          </td>
                          <td className="py-3 px-4 text-[var(--ink-muted)] whitespace-nowrap">
                            {formatAge(p.date_of_birth)}
                            {p.sex && <span> · {p.sex}</span>}
                          </td>
                          <td className="py-3 px-4 max-w-[200px] text-xs text-[var(--ink-muted)]">
                            {condition || "—"}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {accel != null ? (
                              <span className={`text-sm ${accelColor(accel)}`}>{accelLabel(accel)}</span>
                            ) : (
                              <span className="text-xs text-[var(--ink-muted)]">
                                {p.panel_count > 0 ? "Computing…" : "No labs"}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${sl.color}`}>
                              {sl.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[var(--ink-muted)] text-xs whitespace-nowrap">
                            {formatDate(p.latest_panel_date)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Link
                              href={`/patients/${p.id}`}
                              className="text-xs text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold"
                            >
                              Open →
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
