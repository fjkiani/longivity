"use client";

import { useEffect, useMemo, useState } from "react";
import { Panel, patientsApi, precisionApi } from "@/lib/api";

const MED_CHIPS = [
  "warfarin",
  "metformin",
  "atorvastatin",
  "lisinopril",
  "cyclosporine",
] as const;

const DEFAULT_COMPOUND_QUERIES = [
  "berberine",
  "rapamycin",
  "metformin",
  "curcumin",
  "quercetin",
  "resveratrol",
];

interface Props {
  patientId: string;
  age: number | null;
  sex: string | null;
  panel: Panel | null;
}

function isHighSeverity(code: string | undefined, message: string | undefined): boolean {
  const blob = `${code || ""} ${message || ""}`.toUpperCase();
  return (
    blob.includes("HIGH") ||
    blob.includes("CONTRA") ||
    blob.includes("BLOCK") ||
    blob.includes("HARMFUL") ||
    blob.includes("IMMUNOSUPPRESS")
  );
}

function isDoseAdjust(code: string | undefined, message: string | undefined): boolean {
  const blob = `${code || ""} ${message || ""}`.toLowerCase();
  return (
    blob.includes("dose") ||
    blob.includes("monitor") ||
    blob.includes("adjustment") ||
    blob.includes("additive") ||
    blob.includes("hypoglycemia") ||
    blob.includes("levels")
  );
}

export default function MedCompoundSafety({ patientId, age, sex, panel }: Props) {
  const [selected, setSelected] = useState<string[]>(["warfarin", "metformin"]);
  const [customMed, setCustomMed] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Record<string, any> | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [persistHint, setPersistHint] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await patientsApi.getClinicalProfile(patientId);
        const meds = res.clinical_profile?.medications || [];
        if (!cancelled && meds.length) setSelected(meds);
      } catch {
        /* non-blocking */
      } finally {
        if (!cancelled) setProfileLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const biomarkers = useMemo(() => {
    const bio: Record<string, number> = {};
    for (const v of panel?.values || []) {
      if (Number.isFinite(v.value)) bio[v.marker_key] = v.value;
    }
    return bio;
  }, [panel]);

  function toggleMed(med: string) {
    setSelected((prev) =>
      prev.includes(med) ? prev.filter((m) => m !== med) : [...prev, med]
    );
  }

  function addCustom() {
    const m = customMed.trim().toLowerCase();
    if (!m) return;
    setSelected((prev) => (prev.includes(m) ? prev : [...prev, m]));
    setCustomMed("");
  }

  async function runSafety() {
    setLoading(true);
    setError("");
    try {
      const payload: Record<string, unknown> = {
        patient_id: patientId,
        age: age ?? undefined,
        sex: sex ?? undefined,
        compound_queries: DEFAULT_COMPOUND_QUERIES,
        patient_medications: selected,
      };
      if (Object.keys(biomarkers).length) payload.biomarkers = biomarkers;
      await patientsApi
        .putClinicalProfile(patientId, { medications: selected })
        .then(() => setPersistHint("Medications saved to clinical profile"))
        .catch(() => null);
      const data = await precisionApi.fullAssessment(payload);
      setResult(data);
    } catch (e: any) {
      setError(e?.message || "Safety assessment failed");
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  const recs: any[] = result?.compound_recommendations || result?.level0?.compound_recommendations || [];

  const interactionWarnings = recs.flatMap((r) =>
    (r.interactions || []).map((text: string) => ({
      compound: r.display_name || r.compound,
      text,
    }))
  );

  const contraindicated = recs.filter((r) =>
    (r.safety_flags || []).some((f: any) => isHighSeverity(f.code, f.message)) ||
    (r.safety_flags || []).some((f: any) => String(f.code || "").includes("BLOCK"))
  );

  const doseFlags = recs.flatMap((r) =>
    (r.safety_flags || [])
      .filter((f: any) => isDoseAdjust(f.code, f.message) || isHighSeverity(f.code, f.message))
      .map((f: any) => ({
        compound: r.display_name || r.compound,
        code: f.code,
        message: f.message,
        dose: r.dose,
      }))
  );

  const allFlags = recs.flatMap((r) =>
    (r.safety_flags || []).map((f: any) => ({
      compound: r.display_name || r.compound,
      code: f.code,
      message: f.message,
    }))
  );

  return (
    <div className="clinic-panel p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-[var(--ink)]">
          Medication–Compound Safety
        </h3>
        <p className="text-xs text-[var(--ink-muted)] mt-0.5">
          Re-run full assessment with current medications to surface interaction warnings,
          contraindicated compounds, and dose-adjustment flags. RUO — clinician review required.
        </p>
        {persistHint && (
          <p className="text-[11px] text-[var(--accent)] mt-1">{persistHint}</p>
        )}
        {!profileLoaded && (
          <p className="text-[11px] text-[var(--ink-muted)] mt-1">Loading saved medications…</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {MED_CHIPS.map((med) => {
          const on = selected.includes(med);
          return (
            <button
              key={med}
              type="button"
              onClick={() => toggleMed(med)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                on
                  ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                  : "bg-[var(--surface-elevated)] text-[var(--ink)] border-[var(--border)] hover:border-[var(--accent)]"
              }`}
            >
              {med}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <input
          value={customMed}
          onChange={(e) => setCustomMed(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          placeholder="Add medication…"
          className="flex-1 min-w-[10rem] border border-[var(--border)] rounded-lg px-3 py-2 text-sm bg-[var(--surface-elevated)] text-[var(--ink)]"
        />
        <button
          type="button"
          onClick={addCustom}
          className="border border-[var(--border-strong)] text-[var(--ink)] text-sm font-medium px-3 py-2 rounded-lg hover:border-[var(--accent)]"
        >
          Add
        </button>
        <button
          type="button"
          onClick={runSafety}
          disabled={loading || selected.length === 0}
          className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg"
        >
          {loading ? "Checking…" : "Check safety"}
        </button>
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((m) => (
            <span
              key={m}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-[var(--muted)] text-[var(--ink)] border border-[var(--border)]"
            >
              {m}
              <button
                type="button"
                aria-label={`Remove ${m}`}
                onClick={() => toggleMed(m)}
                className="text-[var(--ink-muted)] hover:text-[var(--danger)]"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {error && (
        <p className="text-sm text-[var(--danger)]">{error}</p>
      )}

      {result && (
        <div className="space-y-4 pt-2 border-t border-[var(--border)]">
          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)] mb-2">
              Interaction warnings
            </h4>
            {interactionWarnings.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">No filtered interaction lines for selected meds.</p>
            ) : (
              <ul className="space-y-2">
                {interactionWarnings.map((w, i) => (
                  <li
                    key={`${w.compound}-${i}`}
                    className="rounded-lg border border-[var(--warn)]/30 bg-amber-50 px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-[var(--ink)]">{w.compound}: </span>
                    <span className="text-[var(--warn)]">{w.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)] mb-2">
              Contraindicated / high-severity compounds
            </h4>
            {contraindicated.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">None flagged as high-severity for this med set.</p>
            ) : (
              <ul className="space-y-2">
                {contraindicated.map((r) => (
                  <li
                    key={r.compound}
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm"
                  >
                    <div className="font-semibold text-[var(--danger)]">
                      {r.display_name || r.compound}
                    </div>
                    {(r.safety_flags || []).map((f: any, i: number) => (
                      <p key={i} className="text-[var(--ink)] mt-1">
                        <span className="font-mono text-xs text-[var(--danger)]">{f.code}</span>
                        {" — "}
                        {f.message}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)] mb-2">
              Dose-adjustment / monitoring flags
            </h4>
            {doseFlags.length === 0 && allFlags.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">No dose-adjustment flags returned.</p>
            ) : (
              <ul className="space-y-2">
                {(doseFlags.length ? doseFlags : allFlags).map((f, i) => (
                  <li
                    key={`${f.compound}-${f.code}-${i}`}
                    className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--ink)]">{f.compound}</span>
                      <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--ink-muted)]">
                        {f.code}
                      </span>
                    </div>
                    <p className="text-[var(--ink)] mt-1">{f.message}</p>
                    {"dose" in f && f.dose && typeof f.dose === "object" && (
                      <p className="text-xs text-[var(--ink-muted)] mt-1">
                        Dose context:{" "}
                        {[f.dose.range_mg, f.dose.frequency].filter(Boolean).join(" · ") || "see label"}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
