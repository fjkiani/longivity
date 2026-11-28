"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/api";
import { saveAuth } from "@/lib/auth";
import Logo from "@/components/ui/logo";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      let res;
      if (mode === "login") {
        res = await authApi.login(email, password);
      } else {
        res = await authApi.register(email, password, fullName, clinicName || "My Clinic");
      }
      saveAuth(res.access_token, {
        id: res.user_id,
        email: res.email,
        full_name: res.full_name,
        clinic_id: res.clinic_id,
      });
      if (mode === "register") {
        try {
          const { onboardingApi } = await import("@/lib/api");
          const ob = await onboardingApi.start("trial", true);
          router.push(`/onboarding?id=${ob.onboarding_id}`);
        } catch {
          router.push("/dashboard");
        }
      } else {
        router.push("/dashboard");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      if (/401|unauthorized/i.test(msg)) {
        setError(`${msg} — for the seeded clinic, use demo login.`);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  const inputClass =
    "border border-[var(--border)] rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)] focus:border-transparent bg-[var(--surface-elevated)] w-full text-[var(--ink)]";

  return (
    <div>
      <div className="mb-8 lg:hidden"><Logo /></div>
      <div className="mb-8">
        <h1 className="font-display text-2xl font-semibold text-[var(--ink)] mb-1">
          {mode === "login" ? "Welcome back" : "Create your account"}
        </h1>
        <p className="text-sm text-[var(--ink-muted)] font-medium">
          {mode === "login"
            ? "Sign in to your Longevity clinic dashboard."
            : "Start your longevity practice intelligence layer."}
        </p>
      </div>
      <div className="flex rounded-xl bg-[var(--muted)] p-1 mb-8">
        <button type="button" onClick={() => setMode("login")}
          className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${mode === "login" ? "bg-[var(--surface-elevated)] shadow-sm text-[var(--ink)] ring-1 ring-[var(--border)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}>
          Sign In
        </button>
        <button type="button" onClick={() => setMode("register")}
          className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${mode === "register" ? "bg-[var(--surface-elevated)] shadow-sm text-[var(--ink)] ring-1 ring-[var(--border)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}>
          Create Account
        </button>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "register" && (
          <>
            <div>
              <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Full Name</label>
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} placeholder="Dr. Jane Smith" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Clinic Name</label>
              <input type="text" value={clinicName} onChange={(e) => setClinicName(e.target.value)} className={inputClass} placeholder="Longevity Medical Center" />
            </div>
          </>
        )}
        <div>
          <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={inputClass} placeholder="doctor@clinic.com" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} className={inputClass} placeholder="••••••••" />
        </div>
        {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700 font-medium">{error}</div>}
        <button type="submit" disabled={loading}
          className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold py-3 rounded-xl text-sm transition-all shadow-sm hover:-translate-y-0.5">
          {loading ? "Loading..." : mode === "login" ? "Sign In" : "Create Account"}
        </button>
      </form>
      <p className="text-sm text-center text-[var(--ink-muted)] mt-6">
        Prefer the seeded clinic?{" "}
        <Link href="/demo-login" className="font-semibold text-[var(--accent)] hover:underline">One-click demo</Link>
      </p>
      <p className="text-xs text-center text-[var(--ink-muted)] mt-6">Research Use Only (RUO). Not for clinical diagnosis.</p>
    </div>
  );
}
