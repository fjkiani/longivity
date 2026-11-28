import Link from "next/link";
import Logo from "./logo";

export default function Footer({ border = false }: { border?: boolean }) {
  return (
    <footer className={`${border ? "border-t border-[var(--border)]" : ""} bg-[var(--surface)]`}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
          <div className="col-span-2 md:col-span-1 space-y-3">
            <Logo />
            <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
              Clinical intelligence for longevity medicine. One decision per patient, every time.
            </p>
            <p className="text-xs text-[var(--ink-muted)]/70">© Built by JediLabs.org.</p>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Platform</h3>
            <ul className="space-y-2 text-sm">
              <li><Link href="/#platform" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">How It Works</Link></li>
              <li><Link href="/#science" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">The Science</Link></li>
              <li><Link href="/demo-login" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">Enter Demo</Link></li>
            </ul>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Company</h3>
            <ul className="space-y-2 text-sm">
              <li><Link href="/about" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">About</Link></li>
              <li><a href="mailto:jedi@jedilabs.org" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">Contact</a></li>
            </ul>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Legal</h3>
            <ul className="space-y-2 text-sm">
              <li><Link href="/privacy" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">Privacy Policy</Link></li>
              <li><Link href="/terms" className="text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors">Terms of Service</Link></li>
            </ul>
          </div>
        </div>
        <div className="mt-10 pt-6 border-t border-[var(--border)]">
          <p className="text-xs text-[var(--ink-muted)] text-center">
            Research Use Only (RUO). Longevity is not a medical device and is not intended for clinical diagnosis, treatment, or prevention of disease.
          </p>
        </div>
      </div>
    </footer>
  );
}
