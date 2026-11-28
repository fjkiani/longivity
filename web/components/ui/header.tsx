import Link from "next/link";
import Logo from "./logo";

export default function Header() {
  return (
    <header className="fixed top-4 z-30 w-full">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="relative flex h-14 items-center justify-between gap-3 rounded-2xl bg-[var(--surface-elevated)]/90 px-4 shadow-lg shadow-black/[0.04] backdrop-blur-md border border-[var(--border)]">
          <div className="flex flex-1 items-center"><Logo /></div>
          <nav className="hidden md:flex md:grow">
            <ul className="flex grow flex-wrap items-center justify-center gap-6 text-sm">
              <li><Link href="/#platform" className="text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium transition-colors">Platform</Link></li>
              <li><Link href="/how-it-works" className="text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium transition-colors">How It Works</Link></li>
              <li><Link href="/demo" className="text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium transition-colors">Demo</Link></li>
              <li><Link href="/#science" className="text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium transition-colors">Science</Link></li>
            </ul>
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/demo-login" className="text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors hidden sm:block">Sign In</Link>
            <Link href="/demo" className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold transition-all shadow-sm hover:-translate-y-0.5">See Demo</Link>
          </div>
        </div>
      </div>
    </header>
  );
}
