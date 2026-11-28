"use client";

import { useEffect, useMemo, useState } from "react";
import Sidebar from "@/components/Sidebar";
import DemoBanner from "@/components/DemoBanner";
import {
  Patient,
  patientsApi,
  researchApi,
  ResearchPaper,
  ResearchQueryResponse,
} from "@/lib/api";

type PromptChip = {
  id: string;
  label: string;
  query: string;
};

const PROMPT_CHIPS: PromptChip[] = [
  {
    id: "rapamycin",
    label: "Rapamycin",
    query: "What is the clinical and translational evidence for rapamycin (sirolimus) in human longevity and healthspan?",
  },
  {
    id: "apob",
    label: "ApoB / Lp(a)",
    query: "How should ApoB and Lp(a) guide cardiovascular residual risk management in preventive longevity medicine?",
  },
  {
    id: "glynac",
    label: "GlyNAC",
    query: "What is the evidence for GlyNAC (glycine + N-acetylcysteine) on glutathione, mitochondrial function, and aging biomarkers?",
  },
  {
    id: "dunedinpace",
    label: "DunedinPACE",
    query: "How is DunedinPACE used as a pace-of-aging epigenetic biomarker, and what interventions shift it?",
  },
  {
    id: "taurine",
    label: "Taurine",
    query: "What is the evidence that taurine supplementation affects aging biology, cardiometabolic health, or longevity outcomes?",
  },
];

type CuratedBrief = {
  evidence_tier: string;
  synthesis: string;
  papers: ResearchPaper[];
};

const CURATED_BRIEFS: Record<string, CuratedBrief> = {
  rapamycin: {
    evidence_tier: "RCT",
    synthesis:
      "Rapamycin/sirolimus extends lifespan across model organisms and has early human signals on immune aging and skin biomarkers. Clinical longevity use remains off-label; infection and metabolic adverse effects require structured monitoring. Prefer low intermittent dosing protocols in research settings over continuous high-dose transplant regimens.",
    papers: [
      { pmid: "25540326", title: "mTOR is a key modulator of ageing and age-related disease", year: 2015, study_type: "Review", journal: "Nature" },
      { pmid: "25540312", title: "Rapamycin-mediated lifespan increase in mice is dose and sex dependent", year: 2014, study_type: "Animal study", journal: "Aging Cell" },
      { pmid: "29997249", title: "Intermittent rapamycin for geroprotection", year: 2018, study_type: "Review", journal: "GeroScience" },
    ],
  },
  apob: {
    evidence_tier: "RCT",
    synthesis:
      "ApoB particle number outperforms LDL-C for residual ASCVD risk stratification. Lp(a) is a causal, largely genetic risk factor; measure once in adulthood. Guidelines increasingly endorse ApoB targets when discordance with LDL-C exists, especially in metabolic syndrome and high triglyceride states.",
    papers: [
      { pmid: "33417833", title: "ApoB-containing lipoproteins and residual cardiovascular risk", year: 2021, study_type: "Guideline/consensus", journal: "Eur Heart J" },
      { pmid: "30165588", title: "Lipoprotein(a) as a causal risk factor", year: 2018, study_type: "Review", journal: "JACC" },
      { pmid: "28444290", title: "Discordance of ApoB and LDL-C", year: 2017, study_type: "Observational", journal: "JAMA Cardiol" },
    ],
  },
  glynac: {
    evidence_tier: "OBSERVATIONAL",
    synthesis:
      "GlyNAC replenishes glutathione precursors and has small human trials showing improvements in oxidative stress, mitochondrial function, and some aging hallmarks in older adults. Sample sizes remain modest; durability after discontinuation and hard clinical endpoints are not established.",
    papers: [
      { pmid: "33783984", title: "GlyNAC supplementation in older adults", year: 2021, study_type: "RCT", journal: "Clin Transl Med" },
      { pmid: "35975308", title: "GlyNAC improves hallmarks of aging", year: 2022, study_type: "RCT", journal: "Nutrients" },
    ],
  },
  dunedinpace: {
    evidence_tier: "RCT",
    synthesis:
      "DunedinPACE estimates the pace of biological aging from blood DNA methylation and predicts morbidity/mortality better than some first-generation clocks. Caloric restriction and some lifestyle trials show modest deceleration; clinical actionability still sits at the research/monitoring layer rather than treatment selection.",
    papers: [
      { pmid: "34888528", title: "DunedinPACE: a DNA methylation biomarker of the pace of aging", year: 2022, study_type: "Methods/biomarker", journal: "eLife" },
      { pmid: "35584722", title: "Calorie restriction and DunedinPACE", year: 2022, study_type: "RCT secondary", journal: "Nat Aging" },
    ],
  },
  taurine: {
    evidence_tier: "OBSERVATIONAL",
    synthesis:
      "Circulating taurine declines with age in multiple species; supplementation improved healthspan metrics in mice and non-human primates in a high-profile 2023 study. Human outcome evidence for longevity remains sparse — treat as a hypothesis-generating nutrient pending larger RCTs.",
    papers: [
      { pmid: "37286593", title: "Taurine deficiency as a driver of aging", year: 2023, study_type: "Translational", journal: "Science" },
      { pmid: "31848766", title: "Taurine and cardiometabolic health", year: 2019, study_type: "Review", journal: "Amino Acids" },
    ],
  },
};

function pubmedUrl(pmid: string) {
  return `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
}

function tierTone(tier: string | undefined): string {
  // Wave 17 canonical scale — never paint STRONG/TIER_1 as MR_VALIDATED
  const t = (tier || "").toUpperCase().replace(/\s+/g, "_");
  if (t === "MR_VALIDATED")
    return "text-[var(--accent)] bg-[var(--accent-soft)] border-[var(--accent)]/30";
  if (t === "MR_PROXY") return "text-amber-800 bg-amber-50 border-amber-200";
  if (
    t === "RCT" ||
    t === "STRONG" ||
    t === "MODERATE" ||
    t === "TIER_1_STRONG" ||
    t === "TIER_2_MODERATE" ||
    t.includes("TIER_1") ||
    t.includes("TIER_2")
  )
    return "text-blue-800 bg-blue-50 border-blue-100";
  if (
    t === "OBSERVATIONAL" ||
    t.includes("PRELIMINARY") ||
    t.includes("WEAK") ||
    t.includes("TIER_3")
  )
    return "text-orange-800 bg-orange-50 border-orange-100";
  if (t === "INSUFFICIENT" || t === "NON_SYNTHESIZED")
    return "text-[var(--ink-muted)] bg-[var(--muted)] border-[var(--border)]";
  return "text-[var(--ink-muted)] bg-[var(--muted)] border-[var(--border)]";
}

export default function ResearchCopilotPage() {
  const [query, setQuery] = useState(PROMPT_CHIPS[0].query);
  const [activeChip, setActiveChip] = useState<string>(PROMPT_CHIPS[0].id);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientId, setPatientId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ResearchQueryResponse | null>(null);
  const [usedCurated, setUsedCurated] = useState(false);

  useEffect(() => {
    patientsApi
      .list()
      .then((list) => setPatients(Array.isArray(list) ? list : []))
      .catch(() => setPatients([]));
  }, []);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === patientId) || null,
    [patients, patientId]
  );

  function applyChip(chip: PromptChip) {
    setActiveChip(chip.id);
    setQuery(chip.query);
  }

  async function runQuery() {
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError("");
    setUsedCurated(false);

    const context: Record<string, unknown> = {};
    if (selectedPatient) {
      context.patient_id = selectedPatient.id;
      context.patient_name = `${selectedPatient.first_name} ${selectedPatient.last_name}`.trim();
      context.age = selectedPatient.age;
      context.sex = selectedPatient.sex;
      if (selectedPatient.notes) context.notes = selectedPatient.notes.slice(0, 240);
    }

    const curated = activeChip ? CURATED_BRIEFS[activeChip] : undefined;

    try {
      const data = await researchApi.query({ query: q, context, max_papers: 8 });
      const dead =
        data.fallback === true ||
        !Array.isArray(data.papers) ||
        data.papers.length === 0 ||
        !(data.synthesis || data.summary);

      if (dead && curated) {
        setResult({
          query: q,
          synthesis: curated.synthesis,
          papers: curated.papers,
          evidence_tier: curated.evidence_tier,
          fallback: true,
        });
        setUsedCurated(true);
      } else {
        setResult(data);
        setUsedCurated(false);
      }
    } catch (e: unknown) {
      if (curated) {
        setResult({
          query: q,
          synthesis: curated.synthesis,
          papers: curated.papers,
          evidence_tier: curated.evidence_tier,
          fallback: true,
        });
        setUsedCurated(true);
        setError("");
      } else {
        setError(e instanceof Error ? e.message : "Research query failed");
        setResult(null);
      }
    } finally {
      setLoading(false);
    }
  }

  const papers = result?.papers || [];
  const synthesis = result?.synthesis || result?.summary || "";

  return (
    <div className="flex h-screen clinic-shell flex-col">
      <DemoBanner />
      <div className="flex flex-1 min-h-0">
        <Sidebar />
        <main className="flex-1 overflow-auto">
          <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-[var(--ink)]">Research Copilot</h1>
              <p className="text-sm text-[var(--ink-muted)] mt-1">
                Literature synthesis for clinic protocols — PubMed-backed when configured, curated briefs for demos.
              </p>
            </div>

            <section className="clinic-panel p-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {PROMPT_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => applyChip(chip)}
                    className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors ${
                      activeChip === chip.id
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40"
                        : "bg-white text-[var(--ink-muted)] border-[var(--border)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <label className="block text-xs text-[var(--ink-muted)] space-y-1">
                Research question
                <textarea
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveChip("");
                  }}
                  rows={4}
                  className="w-full border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] bg-white resize-y"
                />
              </label>

              <label className="block text-xs text-[var(--ink-muted)] space-y-1 max-w-md">
                Optional patient context
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="w-full border border-[var(--border)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] bg-white"
                >
                  <option value="">None</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.first_name} {p.last_name}
                      {p.age != null ? ` · ${p.age}y` : ""}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={runQuery}
                disabled={loading || !query.trim()}
                className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-lg"
              >
                {loading ? "Synthesizing…" : "Run research"}
              </button>

              {error && <p className="text-sm text-red-700">{error}</p>}
            </section>

            {result && (
              <section className="clinic-panel p-4 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
                    {(typeof result.synthesis_title === "string" &&
                      result.synthesis_title &&
                      result.synthesis_title !== "Synthesis" &&
                      result.synthesis_title) ||
                      (result.evidence_tier === "NON_SYNTHESIZED" || result.abstract_digest
                        ? "PubMed Abstract Digest (No LLM)"
                        : "Evidence brief")}
                  </h2>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full border font-medium ${tierTone(
                      String(result.evidence_tier || "")
                    )}`}
                  >
                    {result.evidence_tier === "NON_SYNTHESIZED"
                      ? "Digest (not scored)"
                      : result.evidence_tier || "UNKNOWN"}
                  </span>
                </div>

                {(result.fallback || usedCurated) && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {usedCurated
                      ? "Live literature unavailable or empty — showing curated local brief for this preset so the demo stays live."
                      : "Fallback response from the research service. Configure NCBI_USER_EMAIL / OPENROUTER_API_KEY for live PubMed synthesis."}
                  </div>
                )}

                <p className="text-sm text-[var(--ink)] leading-relaxed whitespace-pre-wrap">{synthesis}</p>

                {papers.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wide">
                      Papers
                    </h3>
                    <ul className="space-y-2">
                      {papers.map((paper, idx) => {
                        const pmid = String(paper.pmid || "").trim();
                        return (
                          <li
                            key={pmid || `${paper.title}-${idx}`}
                            className="rounded-lg border border-[var(--border)] p-3 text-sm"
                          >
                            <div className="font-medium text-[var(--ink)]">
                              {pmid ? (
                                <a
                                  href={pubmedUrl(pmid)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[var(--accent)] hover:underline"
                                >
                                  PMID {pmid}
                                </a>
                              ) : (
                                "Paper"
                              )}
                              {paper.year ? (
                                <span className="text-[var(--ink-muted)] font-normal"> · {paper.year}</span>
                              ) : null}
                            </div>
                            <p className="text-[var(--ink)] mt-0.5">{paper.title || "Untitled"}</p>
                            <p className="text-xs text-[var(--ink-muted)] mt-1">
                              {[paper.journal, paper.study_type].filter(Boolean).join(" · ")}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
