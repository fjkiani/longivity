"use client";
/**
 * /onboarding — 4-step wizard for new clinic setup.
 * URL: /onboarding?id={onboarding_id} (id optional — starts on demand)
 */
import { Suspense, useEffect, useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { onboardingApi, patientsApi, OnboardingStatus, Patient } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";

const STEPS = [
  { id: "welcome", label: "Welcome" },
  { id: "seeding", label: "Setting up" },
  { id: "patients", label: "Your first patient" },
  { id: "ready", label: "You're ready" },
];

/** Progress UI mirrors canonical DEMO_PATIENTS from demo_seed (single seed path). */
const DEMO_PATIENTS = [
  { name: "Robert Chen", condition: "Pre-diabetes → T2D", phenoage: "73.6yr", accel: "+15.6yr", color: "text-red-700" },
  { name: "Elena Vasquez", condition: "APOE e4/e4 AD risk", phenoage: "60.2yr", accel: "+8.2yr", color: "text-orange-700" },
  { name: "Marcus Webb", condition: "Subclinical CVD", phenoage: "75.1yr", accel: "+12.1yr", color: "text-[var(--warn)]" },
  { name: "Diana Park", condition: "Cancer-risk genetics", phenoage: "54.4yr", accel: "+6.4yr", color: "text-amber-700" },
  { name: "Thomas Rivera", condition: "Sarcopenia / multi-system", phenoage: "86.0yr", accel: "+18.0yr", color: "text-red-800" },
  { name: "James Okafor", condition: "Centenarian pattern", phenoage: "48.2yr", accel: "−19.8yr", color: "text-[var(--accent)]" },
];

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-[var(--ink-muted)] clinic-shell">
          Loading onboarding…
        </div>
      }
    >
      <OnboardingWizard />
    </Suspense>
  );
}

function OnboardingWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeOnboardingId, setActiveOnboardingId] = useState<string | null>(
    searchParams.get("id")
  );

  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [error, setError] = useState("");
  const [completing, setCompleting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [patients, setPatients] = useState<Patient[]>([]);

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
    }
  }, [router]);

  const pollStatus = useCallback(async () => {
    if (!activeOnboardingId) return;
    try {
      const s = await onboardingApi.getStatus(activeOnboardingId);
      setStatus(s);
      if (s.status === "complete") {
        setStep(2);
        try {
          const list = await patientsApi.list();
          setPatients(list);
        } catch {
          /* patients may still be settling */
        }
      } else if (s.status === "failed") {
        setError(s.next_step || s.error || "Seeding failed");
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Status check failed");
    }
  }, [activeOnboardingId]);

  useEffect(() => {
    if (step !== 1) return;
    pollStatus();
    const interval = setInterval(pollStatus, 3000);
    return () => clearInterval(interval);
  }, [step, pollStatus]);

  async function handleStart(seedDemo: boolean) {
    setError("");
    setStarting(true);
    try {
      let id = activeOnboardingId;
      if (!id) {
        const res = await onboardingApi.start("trial", seedDemo);
        id = res.onboarding_id;
        setActiveOnboardingId(id);
      }
      setStep(1);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Start failed");
    } finally {
      setStarting(false);
    }
  }

  async function handleComplete() {
    setCompleting(true);
    try {
      await onboardingApi.complete();
      setStep(3);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Complete failed");
    } finally {
      setCompleting(false);
    }
  }

  async function openPatient(index: number) {
    try {
      let list = patients;
      if (list.length === 0) {
        list = await patientsApi.list();
        setPatients(list);
      }
      const match =
        list[index] ||
        list.find((p) =>
          DEMO_PATIENTS[index]?.name
            .toLowerCase()
            .startsWith(p.first_name.toLowerCase().slice(0, 4))
        );
      if (match) {
        router.push(`/patients/${match.id}`);
        return;
      }
      router.push("/patients");
    } catch {
      router.push("/patients");
    }
  }

  return (
    <div className="min-h-screen clinic-shell atmosphere-mesh flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="flex items-center justify-between mb-10">
          {STEPS.map((s, i) => (
            <div key={s.id} className="flex items-center">
              <div
                className={`flex items-center justify-center w-9 h-9 rounded-full text-sm font-bold border-2 transition-all ${
                  i < step
                    ? "bg-[var(--accent)] border-[var(--accent)] text-white"
                    : i === step
                      ? "bg-[var(--surface-elevated)] border-[var(--accent)] text-[var(--accent)]"
                      : "bg-[var(--surface-elevated)] border-[var(--border)] text-[var(--ink-muted)]"
                }`}
              >
                {i < step ? "✓" : i + 1}
              </div>
              <span
                className={`ml-2 text-sm font-medium hidden sm:block ${
                  i === step ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"
                }`}
              >
                {s.label}
              </span>
              {i < STEPS.length - 1 && (
                <div
                  className={`mx-3 h-0.5 w-8 sm:w-16 transition-all ${
                    i < step ? "bg-[var(--accent)]" : "bg-[var(--border)]"
                  }`}
                />
              )}
            </div>
          ))}
        </div>

        <div className="clinic-panel p-8">
          {step === 0 && (
            <div className="text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-3">
                Clinic onboarding
              </p>
              <h1 className="font-display text-3xl font-semibold text-[var(--ink)] mb-3">
                Welcome to Longevity
              </h1>
              <p className="text-[var(--ink-muted)] mb-8 leading-relaxed">
                We&apos;ll seed your clinic with 3 demo patients — a T2D archetype, a CVD
                archetype, and a centenarian — so you can explore the full platform
                immediately. Takes about 30 seconds.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  onClick={() => handleStart(true)}
                  disabled={starting}
                  className="px-6 py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {starting ? "Starting…" : "Set up with demo patients"}
                </button>
                <button
                  onClick={() => router.push("/dashboard")}
                  className="px-6 py-3 bg-[var(--surface-elevated)] text-[var(--ink-muted)] font-medium rounded-xl border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
                >
                  Skip — go to dashboard
                </button>
              </div>
              {error && (
                <div className="mt-4 text-sm text-red-700 bg-red-50 rounded-lg p-3">{error}</div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="text-center">
              <h2 className="font-display text-2xl font-semibold text-[var(--ink)] mb-3">
                Setting up your clinic
              </h2>
              <p className="text-[var(--ink-muted)] mb-8">
                Creating demo patients and biomarker panels…
              </p>

              <div className="space-y-3 mb-8">
                {DEMO_PATIENTS.map((p, i) => {
                  const created = status ? status.patients_created > i : false;
                  const active = status ? status.patients_created === i : i === 0;
                  return (
                    <div
                      key={p.name}
                      className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
                        created
                          ? "border-[var(--accent)]/30 bg-[var(--accent-soft)]"
                          : active
                            ? "border-[var(--border-strong)] bg-[var(--muted)]"
                            : "border-[var(--border)] bg-[var(--surface)]"
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                          created
                            ? "bg-[var(--accent)] text-white"
                            : active
                              ? "bg-[var(--accent-mid)] text-white animate-pulse"
                              : "bg-[var(--muted)] text-[var(--ink-muted)]"
                        }`}
                      >
                        {created ? "✓" : active ? "…" : "○"}
                      </div>
                      <div className="flex-1 text-left">
                        <span className="text-sm font-semibold text-[var(--ink)]">{p.name}</span>
                        <span className="text-xs text-[var(--ink-muted)] ml-2">{p.condition}</span>
                      </div>
                      <span className={`text-xs font-mono font-bold ${p.color}`}>{p.accel}</span>
                    </div>
                  );
                })}
              </div>

              {error && (
                <div className="text-sm text-red-700 bg-red-50 rounded-lg p-3 mb-4">{error}</div>
              )}
              {status?.status === "failed" && (
                <button
                  onClick={() => router.push("/dashboard")}
                  className="text-sm text-[var(--ink-muted)] underline"
                >
                  Skip to dashboard
                </button>
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="text-center mb-6">
                <h2 className="font-display text-2xl font-semibold text-[var(--ink)] mb-2">
                  Your demo patients are ready
                </h2>
                <p className="text-[var(--ink-muted)] text-sm">
                  Click a patient to open their chart and run an assessment.
                </p>
              </div>

              <div className="space-y-3 mb-8">
                {DEMO_PATIENTS.map((p, i) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => openPatient(i)}
                    className="w-full flex items-center justify-between p-4 rounded-xl border border-[var(--border)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer transition-all group text-left"
                  >
                    <div>
                      <p className="font-semibold text-[var(--ink)] group-hover:text-[var(--accent)]">
                        {p.name}
                      </p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {p.condition} · PhenoAge {p.phenoage}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className={`text-sm font-mono font-bold ${p.color}`}>{p.accel}</span>
                      <p className="text-xs text-[var(--ink-muted)]">acceleration</p>
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => router.push("/dashboard")}
                  className="flex-1 px-4 py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold rounded-xl transition-colors"
                >
                  Go to dashboard →
                </button>
                <button
                  onClick={handleComplete}
                  disabled={completing}
                  className="px-4 py-3 bg-[var(--surface-elevated)] text-[var(--ink-muted)] font-medium rounded-xl border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors disabled:opacity-50"
                >
                  {completing ? "Saving…" : "Mark complete"}
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="text-center">
              <h2 className="font-display text-2xl font-semibold text-[var(--ink)] mb-3">
                You&apos;re ready
              </h2>
              <p className="text-[var(--ink-muted)] mb-8 leading-relaxed">
                Your clinic is set up. Complete these steps to get the most out of Longevity.
              </p>

              <div className="space-y-3 mb-8 text-left">
                {[
                  { label: "Add your first patient", done: true },
                  { label: "Upload a biomarker panel", done: true },
                  { label: "Run your first assessment", done: false },
                  { label: "Generate a test order", done: false },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      item.done
                        ? "border-[var(--accent)]/30 bg-[var(--accent-soft)]"
                        : "border-[var(--border)]"
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                        item.done
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--muted)] text-[var(--ink-muted)]"
                      }`}
                    >
                      {item.done ? "✓" : "○"}
                    </div>
                    <span
                      className={`text-sm font-medium ${
                        item.done ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>

              <button
                onClick={() => router.push("/dashboard")}
                className="w-full px-6 py-3 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold rounded-xl transition-colors"
              >
                Go to dashboard →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
