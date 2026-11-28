import Logo from "@/components/ui/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="absolute z-30 w-full">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex h-16 items-center md:h-20"><Logo /></div>
        </div>
      </header>
      <main className="relative flex grow min-h-screen atmosphere-mesh">
        <div className="atmosphere-noise absolute inset-0" aria-hidden="true" />
        <div className="relative z-10 w-full lg:w-auto lg:flex-1">
          <div className="flex h-full flex-col justify-center before:min-h-[4rem] before:flex-1 after:flex-1 md:before:min-h-[5rem]">
            <div className="px-4 sm:px-6">
              <div className="mx-auto w-full max-w-sm">
                <div className="py-16 md:py-20">{children}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="relative my-6 mr-6 hidden w-[520px] shrink-0 overflow-hidden rounded-2xl lg:block bg-[var(--ink)]">
          <div className="absolute inset-0 bg-gradient-to-br from-[var(--ink)] via-[#1a2e26] to-[#0d6b56]/40" />
          <div className="absolute top-0 right-0 w-80 h-80 bg-[var(--accent)]/15 blur-3xl rounded-full" />
          <div className="relative z-10 flex flex-col h-full p-12 justify-between">
            <div>
              <p className="font-display text-sm font-semibold tracking-wide text-[var(--accent-mid)] mb-6">Longevity</p>
              <h2 className="font-display text-3xl font-semibold text-white mb-3 tracking-tight leading-tight">
                Clinical intelligence your patients deserve.
              </h2>
              <p className="text-white/60 font-medium mb-10 leading-relaxed text-sm">
                315 biomarkers → one ranked action. PhenoAge acceleration, hallmark scoring, and a deterministic state machine.
              </p>
              <dl className="grid grid-cols-2 gap-6">
                {[
                  { label: "Biomarkers", value: "315" },
                  { label: "Hallmarks", value: "6" },
                  { label: "States", value: "6" },
                  { label: "Action types", value: "7" },
                ].map((s) => (
                  <div key={s.label}>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-white/40 mb-1">{s.label}</dt>
                    <dd className="font-display text-3xl font-semibold text-white">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <blockquote className="border-t border-white/10 pt-6">
              <p className="text-white/75 font-medium leading-relaxed text-sm mb-4">
                &ldquo;I open the dashboard and the next action is already ranked. The science is the same — the time is not.&rdquo;
              </p>
              <footer className="text-white/45 text-xs font-medium">Longevity clinician · Research Use Only</footer>
            </blockquote>
          </div>
        </div>
      </main>
    </>
  );
}
