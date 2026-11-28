import Link from "next/link";

export default function Logo({
  href = "/",
  size = "md",
  showWordmark = true,
}: {
  href?: string;
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
}) {
  const mark = size === "lg" ? 36 : size === "sm" ? 24 : 28;
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg";

  return (
    <Link href={href} className="inline-flex items-center gap-2.5 group" aria-label="Longevity">
      <svg width={mark} height={mark} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 transition-transform duration-300 group-hover:scale-[1.04]">
        <rect width="28" height="28" rx="7" fill="#0d6b56" />
        <path d="M8 20V8M8 20H18M20 8L14 14" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      {showWordmark && (
        <span className={`font-display font-semibold tracking-tight text-[var(--ink)] ${text}`}>
          Longevity
        </span>
      )}
    </Link>
  );
}
