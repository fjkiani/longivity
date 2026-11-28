import Link from "next/link";
import FadeIn from "@/components/ui/FadeIn";
import PlatformSteps from "@/components/homepage/PlatformSteps";
import ScienceSection from "@/components/homepage/ScienceSection";

export const metadata = {
  title: "Longevity — Clinical Intelligence for Longevity Medicine",
  description: "One ranked clinical action per patient. PhenoAge acceleration, hallmark scoring, and a deterministic state machine — built for longevity clinicians.",
};

export default function LandingPage() {
  return (
    <div className="bg-[var(--surface)] text-[var(--ink)]">
      <section className="relative min-h-[100svh] flex items-center overflow-hidden atmosphere-mesh">
        <div className="atmosphere-noise absolute inset-0" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 opacity-40" aria-hidden="true">
          <div className="absolute -top-24 -right-16 w-[55vw] max-w-[640px] h-[55vw] max-h-[640px] rounded-full bg-[var(--accent)]/10 blur-3xl animate-soft-pulse" />
          <div className="absolute bottom-0 left-[-10%] w-[45vw] max-w-[480px] h-[40vw] max-h-[420px] rounded-full bg-[var(--accent-mid)]/8 blur-3xl" />
        </div>
        <div className="relative z-10 w-full px-6 pt-28 pb-20 md:pt-32 md:pb-24">
          <div className="max-w-3xl mx-auto text-center">
            <p className="font-display text-4xl sm:text-5xl md:text-6xl font-semibold tracking-tight text-[var(--ink)] animate-brand-rise">
              Longevity
            </p>
            <FadeIn delay={0.12} className="mt-8">
              <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-medium text-[var(--ink)] tracking-tight leading-snug">
                One ranked clinical action. Per patient. Every time.
              </h1>
            </FadeIn>
            <FadeIn delay={0.22} className="mt-5">
              <p className="text-base sm:text-lg text-[var(--ink-muted)] font-medium leading-relaxed max-w-xl mx-auto">
                Normalize labs, compute PhenoAge, score aging hallmarks, and return a single next step — with provenance a clinician can trust.
              </p>
            </FadeIn>
            <FadeIn delay={0.32} className="mt-10">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
                <Link href="/demo" className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-base font-semibold transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5">
                  See It Run
                </Link>
                <Link href="/demo-login" className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--ink)] text-base font-semibold transition-all hover:bg-[var(--accent-soft)]">
                  Enter Live Demo
                </Link>
              </div>
            </FadeIn>
          </div>
        </div>
      </section>

      <section className="py-20 px-6 border-t border-[var(--border)]">
        <div className="max-w-5xl mx-auto">
          <FadeIn className="text-center mb-12">
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[var(--ink)] tracking-tight mb-3">
              Built for the depth of longevity practice
            </h2>
            <p className="text-[var(--ink-muted)] font-medium max-w-2xl mx-auto leading-relaxed">
              A single visit can generate hundreds of marker values. Longevity holds the registry, the scoring rules, and the state machine so the reasoning stays with the clinic — not only in one clinician&apos;s head.
            </p>
          </FadeIn>
          <FadeIn delay={0.08}>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-10">
              {[
                { label: "Registry", value: "315", sub: "Biomarkers tracked" },
                { label: "Hallmarks", value: "6", sub: "Aging systems scored" },
                { label: "States", value: "6", sub: "Patient state machine" },
                { label: "Rules", value: "50+", sub: "Escalation triggers" },
              ].map((s) => (
                <div key={s.label} className="text-center md:text-left">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">{s.label}</span>
                  <span className="font-display text-3xl md:text-4xl font-semibold text-[var(--accent)]">{s.value}</span>
                  <span className="block text-sm text-[var(--ink-muted)] mt-1 font-medium">{s.sub}</span>
                </div>
              ))}
            </div>
          </FadeIn>
        </div>
      </section>

      <section id="platform" className="py-24 px-6 bg-[var(--surface-elevated)] border-y border-[var(--border)]">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-14">
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[var(--ink)] mb-4 tracking-tight">Six transformations on patient data</h2>
            <p className="text-base text-[var(--ink-muted)] font-medium max-w-2xl mx-auto leading-relaxed">
              Sequential operations that convert fragmented lab inputs into one structured clinical decision — not a feature list.
            </p>
          </FadeIn>
          <FadeIn delay={0.1}><PlatformSteps /></FadeIn>
        </div>
      </section>

      <section id="science" className="py-24 px-6 bg-[var(--ink)]">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-14">
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-white mb-4 tracking-tight">What is validated. What is not.</h2>
            <p className="text-base text-white/70 font-medium max-w-2xl mx-auto leading-relaxed">
              Mortality-calibrated signals stay separate from threshold-based signals. Every compound recommendation carries an evidence tier.
            </p>
          </FadeIn>
          <ScienceSection />
        </div>
      </section>

      <section className="py-24 px-6">
        <div className="max-w-5xl mx-auto">
          <FadeIn className="text-center mb-16">
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[var(--ink)] mb-4 tracking-tight">From blood draw to next action</h2>
            <p className="text-base text-[var(--ink-muted)] font-medium max-w-xl mx-auto leading-relaxed">
              Four steps. Under two seconds for the compute. Every action writes to the patient timeline.
            </p>
          </FadeIn>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-10">
            {[
              { step: "01", title: "Upload", body: "PDF from Quest, LabCorp, or manual entry. Unit aliases resolved automatically." },
              { step: "02", title: "Compute", body: "Normalize, PhenoAge, hallmarks, gaps, state machine, action scoring." },
              { step: "03", title: "Review", body: "One ranked action with a biological reason and auditable provenance." },
              { step: "04", title: "Act", body: "Order, assess, or start a protocol — every step on the timeline." },
            ].map((item, i) => (
              <FadeIn key={item.step} delay={i * 0.08}>
                <div className="text-center md:text-left">
                  <span className="font-display text-sm font-semibold text-[var(--accent)] tracking-widest">{item.step}</span>
                  <h3 className="text-lg font-semibold text-[var(--ink)] mt-2 mb-2">{item.title}</h3>
                  <p className="text-sm text-[var(--ink-muted)] leading-relaxed">{item.body}</p>
                </div>
              </FadeIn>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 px-6 bg-[var(--accent-soft)] border-t border-[var(--border)]">
        <div className="max-w-3xl mx-auto text-center">
          <FadeIn>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-4">Research Use Only (RUO)</p>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-[var(--ink)] mb-5 tracking-tight">Reason faster — without losing the science.</h2>
            <p className="text-base text-[var(--ink-muted)] font-medium max-w-xl mx-auto mb-10 leading-relaxed">
              Longevity does not replace clinical judgment. It removes the cross-referencing before you can use it.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
              <Link href="/demo" className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-base font-semibold transition-all shadow-md hover:-translate-y-0.5">See the Demo</Link>
              <Link href="/demo-login" className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-[var(--ink)] text-base font-semibold transition-all hover:bg-white">Enter Live Demo</Link>
            </div>
          </FadeIn>
        </div>
      </section>
    </div>
  );
}
