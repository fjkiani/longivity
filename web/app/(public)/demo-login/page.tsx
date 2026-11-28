"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { authApi, getApiBase } from "@/lib/api";
import { saveAuth } from "@/lib/auth";
import Logo from "@/components/ui/logo";

const DEMO_EMAIL = "demo@longivity.ai";
const DEMO_PASSWORD = "DemoPass2026!";

const DEMO_PATIENTS = [
  { mrn: "DEMO-001", name: "Robert Chen", age: 58, sex: "M", condition: "Pre-diabetes → Type 2 Diabetes", headline: "Glucose 118 · HbA1c 6.2% · CRP 4.8", phenoage: "+14.8yr", accelColor: "text-red-700", state: "Ready for Protocol" },
  { mrn: "DEMO-002", name: "Elena Vasquez", age: 52, sex: "F", condition: "Alzheimer's Risk — Silent", headline: "APOE e4/e4 · MTHFR compound het · Perfect labs", phenoage: "−18.9yr", accelColor: "text-[var(--accent)]", state: "Ready for Protocol" },
  { mrn: "DEMO-003", name: "Marcus Webb", age: 47, sex: "M", condition: "Cardiovascular — Early Subclinical", headline: "CRP 3.8 · LDL 168 · ApoB 115 · Annual physical missed it", phenoage: "+4.9yr", accelColor: "text-amber-700", state: "Ready to Assess" },
  { mrn: "DEMO-004", name: "Diana Park", age: 54, sex: "F", condition: "Cancer Risk Pattern", headline: "BRCA2 het · Ferritin 320 · IL-6 7.8 · CEA 4.2", phenoage: "+12.8yr", accelColor: "text-red-700", state: "Order Recommended" },
  { mrn: "DEMO-005", name: "Thomas Rivera", age: 72, sex: "M", condition: "Sarcopenia + Multi-System Aging", headline: "Albumin 3.4 · Testosterone 245 · Grip 22kg", phenoage: "+20.4yr", accelColor: "text-red-800", state: "Order Recommended" },
  { mrn: "DEMO-006", name: "James Okafor", age: 68, sex: "M", condition: "Exceptional Aging — Centenarian Pattern", headline: "FOXO3 G/G · CETP A/A · KLOTHO T/T · All optimal", phenoage: "−19.8yr", accelColor: "text-[var(--accent)]", state: "Active Monitoring" },
];

export default function DemoLoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [seededCount, setSeededCount] = useState<number | null>(null);

  useEffect(() => {
    fetch(`${getApiBase()}/api/v1/demo/status`)
      .then((r) => r.json())
      .then((d) => { if (d.seeded) setSeededCount(d.patient_count); })
      .catch(() => {});
  }, []);

  async function handleEnterDemo() {
    setLoading(true);
    setError("");
    try {
      const res = await authApi.login(DEMO_EMAIL, DEMO_PASSWORD);
      saveAuth(res.access_token, {
        id: res.user_id, email: res.email, full_name: res.full_name, clinic_id: res.clinic_id, is_demo: true,
      });
      router.push("/dashboard");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Login failed";
      if (
        msg.includes("401") ||
        msg.includes("Unauthorized") ||
        msg.toLowerCase().includes("not yet seeded")
      ) {
        setError(
          "Demo clinic not ready (unauthorized / unseeded / recycled after idle). Stay on /demo-login, wait for Render wake + auto-seed, then retry."
        );
      } else setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen atmosphere-mesh relative">
      <div className="atmosphere-noise absolute inset-0" aria-hidden="true" />
      <div className="relative z-10 bg-amber-50/90 border-b border-amber-200/80 px-4 py-2.5 text-center">
        <span className="text-sm text-amber-900 font-medium">
          Research Use Only — Synthetic data from published reference distributions (NHANES, LonGenity, MESA, InCHIANTI, BLSA)
        </span>
      </div>
      <div className="relative z-10 max-w-5xl mx-auto px-6 py-12 md:py-16">
        <div className="flex justify-center mb-10"><Logo size="lg" /></div>
        <div className="text-center mb-12 max-w-2xl mx-auto">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-3">
            One-click clinic access{seededCount !== null ? ` · ${seededCount} patients seeded` : ""}
          </p>
          <h1 className="font-display text-3xl md:text-4xl font-semibold text-[var(--ink)] tracking-tight mb-4">
            Six disease domains. One live engine.
          </h1>
          <p className="text-base text-[var(--ink-muted)] font-medium leading-relaxed">
            Enter the read-only demo clinic. PhenoAge, hallmarks, and ranked actions run on the real API — not a mockup.
          </p>
        </div>
        <div className="clinic-panel max-w-md mx-auto p-6 mb-12 shadow-sm">
          <button onClick={handleEnterDemo} disabled={loading}
            className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-semibold text-base px-6 py-3.5 rounded-xl transition-all shadow-md hover:shadow-lg">
            {loading ? "Signing in…" : "Enter Live Demo"}
          </button>
          {error && <div className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center">{error}</div>}
          <p className="text-xs text-[var(--ink-muted)] text-center mt-4 leading-relaxed">
            Signs in as <code className="bg-[var(--muted)] px-1 rounded">{DEMO_EMAIL}</code>
            {" · "}password <code className="bg-[var(--muted)] px-1 rounded">{DEMO_PASSWORD}</code>
            {" · "}read-only · data resets periodically
          </p>
          <p className="text-center mt-3">
            <Link href="/login" className="text-xs font-medium text-[var(--accent)] hover:underline">Clinic account sign-in →</Link>
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-12">
          {DEMO_PATIENTS.map((p) => (
            <div key={p.mrn} className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)]/90 p-4 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--ink)] text-sm">{p.name}</div>
                  <div className="text-xs text-[var(--ink-muted)]">{p.age}{p.sex} · {p.mrn}</div>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--muted)] text-[var(--ink-muted)] shrink-0">{p.state}</span>
              </div>
              <div className="text-sm font-medium text-[var(--ink)]">{p.condition}</div>
              <div className="text-xs text-[var(--ink-muted)] leading-relaxed">{p.headline}</div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] mt-auto">
                <span className="text-xs text-[var(--ink-muted)]">Biological age</span>
                <span className={`text-sm font-semibold ${p.accelColor}`}>{p.phenoage}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-[var(--border)] pt-8">
          <p className="text-xs text-[var(--ink-muted)] text-center font-semibold uppercase tracking-wider mb-3">Data provenance</p>
          <p className="text-xs text-[var(--ink-muted)] text-center max-w-2xl mx-auto leading-relaxed">
            NHANES III/IV (Levine 2018) · LonGenity · MESA · InCHIANTI · BLSA · DNA repair gene panel
          </p>
        </div>
      </div>
    </div>
  );
}
