"use client";

import Link from "next/link";

/** Detect API/auth failures that should route viewers back to demo login. */
export function isUnauthorizedMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  const m = message.toLowerCase();
  // Do NOT match bare "session" / "recycl" — those false-positive on clinical
  // copy and hide real 404 "Patient not found" after demo DB recycle.
  return (
    m.includes("401") ||
    m.includes("unauthorized") ||
    m.includes("not authenticated") ||
    m.includes("authentication required") ||
    m.includes("invalid token") ||
    m.includes("could not validate credentials") ||
    m.includes("not yet seeded") ||
    m.includes("demo environment not") ||
    m.includes("session expired") ||
    m.includes("session required") ||
    m.includes("session is missing") ||
    m.includes("demo db may have recycled") ||
    m.includes("re-enter via /demo-login") ||
    m.includes("re-enter demo")
  );
}

export const DEMO_LOGIN_CTA_COPY = "Sign in via demo login";

/**
 * Shared clinic empty / loading / error block.
 * Unauthorized-style errors always offer a /demo-login CTA.
 */
export default function ClinicMessage({
  title,
  body,
  error,
  loading,
  actionHref,
  actionLabel,
  className = "",
}: {
  title?: string;
  body?: string;
  error?: string | null;
  loading?: boolean;
  actionHref?: string;
  actionLabel?: string;
  className?: string;
}) {
  const unauthorized = isUnauthorizedMessage(error);
  const href = unauthorized ? "/demo-login" : actionHref;
  const label = unauthorized ? DEMO_LOGIN_CTA_COPY : actionLabel;
  const displayTitle =
    title ||
    (loading
      ? "Loading…"
      : unauthorized
        ? "Session required"
        : error
          ? "Something went wrong"
          : undefined);
  const displayBody =
    body ||
    (loading
      ? undefined
      : unauthorized
        ? "Your clinic session is missing or expired. Re-enter the seeded demo to continue."
        : error || undefined);

  return (
    <div className={`clinic-panel p-8 text-center ${className}`}>
      {displayTitle && (
        <p
          className={`text-sm font-semibold mb-1 ${
            error && !loading ? "text-red-700" : "text-[var(--ink)]"
          }`}
        >
          {displayTitle}
        </p>
      )}
      {displayBody && (
        <p
          className={`text-sm leading-relaxed ${
            error && !loading && !unauthorized
              ? "text-red-600"
              : "text-[var(--ink-muted)]"
          }`}
        >
          {displayBody}
        </p>
      )}
      {href && label && (
        <Link
          href={href}
          className="inline-block mt-4 text-sm font-semibold text-[var(--accent)] hover:underline"
        >
          {label} →
        </Link>
      )}
    </div>
  );
}
