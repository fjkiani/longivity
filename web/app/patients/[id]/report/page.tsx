"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  patientsApi,
  panelsApi,
  assessmentApi,
  Patient,
  Panel,
  Assessment,
  MrAnchor,
} from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";
import Sidebar from "@/components/Sidebar";
import ClinicMessage, { isUnauthorizedMessage } from "@/components/ClinicMessage";
import { formatDate } from "@/lib/utils";

type DoseObject = {
  range_mg?: string;
  range_mcg?: string;
  frequency?: string;
  source_pmid?: string;
  context?: string;
  source_note?: string;
};

function formatDose(dose: string | DoseObject | null | undefined): string | null {
  if (!dose) return null;
  if (typeof dose === "string") return dose;
  const amount = dose.range_mg
    ? `${dose.range_mg} mg`
    : dose.range_mcg
      ? `${dose.range_mcg} mcg`
      : null;
  const parts = [amount, dose.frequency || null, dose.source_pmid ? `PMID ${dose.source_pmid}` : null].filter(
    Boolean
  );
  return parts.length ? parts.join(" · ") : null;
}

function formatMrAnchor(anchor: MrAnchor | string | null | undefined): string | null {
  if (!anchor) return null;
  if (typeof anchor === "string") return anchor;
  const bits = [
    anchor.citation,
    anchor.clock ? `clock: ${anchor.clock}` : null,
    anchor.method ? `method: ${anchor.method}` : null,
    anchor.direction ? `dir: ${anchor.direction}` : null,
    anchor.p_value != null ? `p=${anchor.p_value}` : null,
    anchor.pmid != null ? `PMID ${anchor.pmid}` : null,
  ].filter(Boolean);
  return bits.length ? bits.join(" · ") : anchor.note || null;
}

export default function ClinicalReportPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [longitudinal, setLongitudinal] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace("/demo-login");
      return;
    }
    setError("");
    Promise.all([
      patientsApi.get(id),
      panelsApi.list(id),
      assessmentApi.getAssessment(id).catch(() => null),
      assessmentApi.getLongitudinal(id).catch(() => null),
    ])
      .then(([p, pnls, a, l]) => {
        setPatient(p);
        setPanels(pnls);
        setAssessment(a);
        setLongitudinal(l);
      })
      .catch((e) => setError(e.message || "Failed to load report"))
      .finally(() => setLoading(false));
  }, [id, router]);

  if (loading) {
    return (
      <div className="flex h-screen clinic-shell">
        <div className="no-print">
          <Sidebar />
        </div>
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage loading title="Preparing clinical report…" body="Loading panels and assessment." className="max-w-md w-full" />
        </main>
      </div>
    );
  }

  if (!patient) {
    const unauthorized = isUnauthorizedMessage(error);
    return (
      <div className="flex h-screen clinic-shell">
        <div className="no-print">
          <Sidebar />
        </div>
        <main className="flex-1 flex items-center justify-center px-6">
          <ClinicMessage
            className="max-w-md w-full"
            title={unauthorized ? "Session required" : "Patient not found"}
            error={error || "Patient not found"}
            actionHref={unauthorized ? undefined : "/patients"}
            actionLabel={unauthorized ? undefined : "Back to patients"}
          />
        </main>
      </div>
    );
  }

  const latest = panels[0];
  const pheno = assessment?.phenoage_result;
  const hallmarks = assessment?.hallmark_result;
  const compounds = assessment?.compound_recommendations || [];
  const chronoAge = patient.age ?? null;
  const bioAge = pheno?.phenoage_estimate ?? pheno?.estimate ?? null;
  const accel = pheno?.phenoage_acceleration ?? pheno?.age_acceleration ?? null;
  const traj = longitudinal?.phenoage_trajectory || [];

  return (
    <div className="flex min-h-screen clinic-shell">
      <div className="no-print">
        <Sidebar />
      </div>
      <main className="flex-1 overflow-auto">
        <div className="max-w-4xl mx-auto px-6 py-8 report-sheet">
          <div className="no-print flex items-center justify-between gap-3 mb-6 flex-wrap">
            <div className="flex items-center gap-2 text-sm">
              <Link href={`/patients/${id}`} className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                ← Back to patient
              </Link>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
            >
              Print / Save PDF
            </button>
          </div>

          {error && (
            <div className="no-print mb-4">
              <ClinicMessage error={error} />
            </div>
          )}

          <header className="report-section border-b border-[var(--border)] pb-5 mb-8">
            <p className="text-xs tracking-[0.18em] uppercase text-[var(--accent)] font-semibold mb-2">
              Longevity Clinical Dossier
            </p>
            <h1 className="font-display text-3xl font-semibold text-[var(--ink)]">
              {patient.first_name} {patient.last_name}
            </h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--ink-muted)]">
              {chronoAge != null && <span>Chronological age: {chronoAge}</span>}
              {patient.sex && <span className="capitalize">Sex: {patient.sex}</span>}
              {patient.mrn && <span>MRN: {patient.mrn}</span>}
              <span>Generated: {formatDate(new Date().toISOString())}</span>
              {latest?.drawn_at && <span>Latest draw: {formatDate(latest.drawn_at)}</span>}
            </div>
          </header>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Biological Age Summary
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              PhenoAge estimate versus chronological age, with acceleration tier when available.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-[var(--ink-muted)]">PhenoAge</div>
                <div className="font-display text-2xl font-semibold text-[var(--accent)]">
                  {bioAge != null ? Number(bioAge).toFixed(1) : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Chronological</div>
                <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                  {chronoAge != null ? chronoAge : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Acceleration</div>
                <div className="font-display text-2xl font-semibold text-[var(--ink)]">
                  {accel != null ? `${Number(accel) > 0 ? "+" : ""}${Number(accel).toFixed(1)}` : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)]">Tier</div>
                <div className="font-display text-lg font-semibold text-[var(--ink)]">
                  {pheno?.accel_tier_label || pheno?.accel_tier || "—"}
                </div>
              </div>
            </div>
            {traj.length > 0 && (
              <p className="mt-4 text-xs text-[var(--ink-muted)]">
                Longitudinal points: {traj.length}. Latest estimate:{" "}
                {traj[traj.length - 1]?.phenoage_estimate != null
                  ? Number(traj[traj.length - 1].phenoage_estimate).toFixed(1)
                  : "—"}
              </p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Hallmarks of Aging
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Activated hallmarks from the Level-0 longevity scorer.
            </p>
            {hallmarks?.hallmarks_activated?.length ? (
              <ul className="space-y-2 text-sm">
                {hallmarks.hallmarks_activated.map((h) => (
                  <li key={h} className="flex items-baseline justify-between gap-4 border-b border-[var(--border)]/70 py-1.5">
                    <span className="capitalize text-[var(--ink)]">{h.replace(/_/g, " ")}</span>
                    <span className="font-mono text-xs text-[var(--ink-muted)]">
                      {hallmarks.hallmark_scores?.[h] != null
                        ? Number(hallmarks.hallmark_scores[h]).toFixed(2)
                        : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">No hallmark scores available for this chart.</p>
            )}
            {hallmarks?.narrative && (
              <p className="mt-4 text-sm text-[var(--ink)] leading-relaxed">{hallmarks.narrative}</p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Biomarker Panel
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Latest panel values used for clinical review.
            </p>
            {latest?.values?.length ? (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
                    <th className="py-2 pr-3 font-medium">Marker</th>
                    <th className="py-2 pr-3 font-medium">Value</th>
                    <th className="py-2 pr-3 font-medium">Unit</th>
                    <th className="py-2 pr-3 font-medium">Ref</th>
                    <th className="py-2 font-medium">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {latest.values.map((v) => (
                    <tr key={`${v.marker_key}-${v.value}`} className="border-b border-[var(--border)]/60">
                      <td className="py-2 pr-3 text-[var(--ink)]">
                        {v.marker_display || v.marker_key}
                      </td>
                      <td className="py-2 pr-3 font-mono">{v.value}</td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)]">{v.unit || "—"}</td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)] font-mono text-xs">
                        {v.ref_low != null || v.ref_high != null
                          ? `${v.ref_low ?? "—"}–${v.ref_high ?? "—"}`
                          : "—"}
                      </td>
                      <td className="py-2">{v.flag || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">No biomarker panel on file.</p>
            )}
          </section>

          <section className="report-section mb-10">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Evidence-Anchored Interventions
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-4">
              Ranked compounds with dose and Mendelian randomization anchors (RUO).
            </p>
            {compounds.length ? (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-[var(--ink-muted)] border-b border-[var(--border)]">
                    <th className="py-2 pr-3 font-medium">Compound</th>
                    <th className="py-2 pr-3 font-medium">Score</th>
                    <th className="py-2 pr-3 font-medium">Tier</th>
                    <th className="py-2 pr-3 font-medium">Dose</th>
                    <th className="py-2 font-medium">MR Anchor</th>
                  </tr>
                </thead>
                <tbody>
                  {compounds.map((c) => (
                    <tr key={c.compound_id || c.compound} className="border-b border-[var(--border)]/60 align-top">
                      <td className="py-2 pr-3 text-[var(--ink)]">{c.display_name}</td>
                      <td className="py-2 pr-3 font-mono">
                        {Math.round((c.relevance_score ?? c.overall_relevance ?? 0) * 100)}
                      </td>
                      <td className="py-2 pr-3">{c.evidence_tier_label || c.evidence_tier}</td>
                      <td className="py-2 pr-3 text-[var(--ink-muted)]">
                        {formatDose(c.dose as string | DoseObject | null) || "—"}
                      </td>
                      <td className="py-2 text-[var(--ink-muted)] text-xs leading-relaxed">
                        {formatMrAnchor(c.mr_anchor) || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-[var(--ink-muted)]">
                Run assessment to populate evidence-anchored interventions.
              </p>
            )}
          </section>

          <section className="report-section mt-12 pt-8 border-t border-[var(--border)]">
            <h2 className="font-display text-xl font-semibold text-[var(--ink)] mb-3">
              Clinician Sign-Off
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-6">
              Research-use-only (RUO). Not a diagnosis or prescription. Review and sign before sharing.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-sm">
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-8">Clinician signature</div>
                <div className="border-b border-[var(--ink)] h-8" />
                <div className="mt-2 text-xs text-[var(--ink-muted)]">Printed name / credentials</div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-muted)] mb-8">Date</div>
                <div className="border-b border-[var(--ink)] h-8" />
                <div className="mt-2 text-xs text-[var(--ink-muted)]">Clinic / NPI (optional)</div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
