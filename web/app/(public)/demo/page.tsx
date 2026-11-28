import Link from "next/link";
import DemoRunner from "@/components/demo/DemoRunner";
import { SCENARIOS } from "@/components/demo/scenarios";
import TrustAnchorPanel from "@/components/TrustAnchorPanel";
import FadeIn from "@/components/ui/FadeIn";

export const metadata = {
  title: "Demo — Longevity",
  description: "Five patient scenarios. Real API output. One ranked action per patient. See how Longevity works for longevity clinicians.",
};

export default function DemoPage() {
  return (
    <div className="bg-[var(--surface)] text-[var(--ink)]">
      <section className="relative pt-32 pb-10 px-6 overflow-hidden atmosphere-mesh">
        <div className="atmosphere-noise absolute inset-0" aria-hidden="true" />
        <div className="relative z-10 max-w-6xl mx-auto">
          <FadeIn>
            <p className="font-display text-sm font-semibold tracking-wide text-[var(--accent)] mb-3">Longevity · Product demo</p>
            <h1 className="font-display text-3xl md:text-5xl font-semibold text-[var(--ink)] leading-tight tracking-tight mb-4 max-w-2xl">
              Five patients. One ranked action each.
            </h1>
            <p className="text-base md:text-lg text-[var(--ink-muted)] font-medium leading-relaxed max-w-2xl">
              Select a clinical archetype, read the brief, then inspect the live pipeline — biological age, hallmarks, genetics, and the single next action.
            </p>
          </FadeIn>
        </div>
      </section>
      <section className="px-6 pb-16">
        <div className="max-w-6xl mx-auto">
          <DemoRunner scenarios={SCENARIOS} />
          <div className="mt-16">
            <h2 className="font-display text-2xl font-semibold text-[var(--ink)] mb-2">Trust anchors</h2>
            <p className="text-sm text-[var(--ink-muted)] mb-6 max-w-2xl">
              Deterministic formulas, Mendelian randomization citations, and published thresholds that ground Longevity clinical intelligence.
            </p>
            <TrustAnchorPanel />
          </div>
        </div>
      </section>
      <section className="py-12 px-6 border-t border-[var(--border)] bg-[var(--surface-elevated)]">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="text-sm font-semibold text-[var(--ink)] mb-1">What you&apos;re seeing</p>
            <p className="text-sm text-[var(--ink-muted)] max-w-xl leading-relaxed">
              Raw API response from{" "}
              <code className="font-mono bg-[var(--muted)] text-[var(--ink)] px-1.5 py-0.5 rounded text-xs">POST /api/v1/longevity/assessment_level0</code>.
              No UI fabrication — the structured view parses the same JSON as the raw toggle.
            </p>
          </div>
          <div className="flex gap-3 shrink-0">
            <Link href="/how-it-works" className="text-sm font-semibold text-[var(--ink)] border border-[var(--border-strong)] rounded-xl px-4 py-2.5 transition-colors hover:bg-[var(--muted)]">How It Works</Link>
            <Link href="/demo-login" className="text-sm font-semibold text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-xl px-4 py-2.5 transition-colors">Try Live System</Link>
          </div>
        </div>
        <div className="max-w-6xl mx-auto mt-6">
          <p className="text-xs text-[var(--ink-muted)]">
            Research Use Only (RUO). Longevity is not a medical device. PhenoAge acceleration labels are CrisPRO UX thresholds, not PhenoAge classifications. Do not use for clinical decisions without a qualified clinician.
          </p>
        </div>
      </section>
    </div>
  );
}
