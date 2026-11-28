"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import DemoBanner from "@/components/DemoBanner";
import TrustAnchorPanel from "@/components/TrustAnchorPanel";
import BenchmarkPanel from "@/components/demo/BenchmarkPanel";
import { isAuthenticated } from "@/lib/auth";

export default function SciencePage() {
  const router = useRouter();

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
    }
  }, [router]);

  return (
    <div className="flex h-screen clinic-shell flex-col">
      <DemoBanner />
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
            <header>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)] mb-2">
                Evidence layer
              </p>
              <h1 className="font-display text-3xl font-semibold text-[var(--ink)]">
                Science &amp; Trust
              </h1>
              <p className="mt-2 text-sm text-[var(--ink-muted)] max-w-2xl">
                Deterministic formulas, Mendelian randomization anchors, cohort benchmarks, and
                eval scores that underwrite clinical recommendations. Pass rates are pinned
                artifact checks — not a universal 100% clinical validation claim.
              </p>
            </header>

            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                Trust anchors
              </h2>
              <TrustAnchorPanel />
            </section>

            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                Benchmarks &amp; evals
              </h2>
              <BenchmarkPanel />
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
