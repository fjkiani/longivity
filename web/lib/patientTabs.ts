/**
 * Collapsed patient chart tabs (Wave 16).
 * Primary surface ~5 tabs; legacy ?tab= keys deep-link via aliases.
 */

export type PrimaryTab = "overview" | "labs" | "assessment" | "nof1" | "agent";
export type LabsSubTab = "biomarkers" | "trends";
export type AssessmentSubTab = "core" | "precision";
export type AgentSubTab = "pipeline" | "nutrition";

export type ResolvedPatientTab = {
  primary: PrimaryTab;
  labsSub: LabsSubTab;
  assessmentSub: AssessmentSubTab;
  agentSub: AgentSubTab;
};

export const PRIMARY_TABS: { key: PrimaryTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "labs", label: "Labs" },
  { key: "assessment", label: "Assessment" },
  { key: "nof1", label: "N-of-1 Trial" },
  { key: "agent", label: "Clinical Pipeline" },
];

/** Legacy and current ?tab= keys that resolve into the collapsed surface. */
export const TAB_ALIASES: Record<string, ResolvedPatientTab> = {
  overview: { primary: "overview", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  labs: { primary: "labs", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  biomarkers: { primary: "labs", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  trends: { primary: "labs", labsSub: "trends", assessmentSub: "core", agentSub: "pipeline" },
  assessment: { primary: "assessment", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  precision: { primary: "assessment", labsSub: "biomarkers", assessmentSub: "precision", agentSub: "pipeline" },
  nof1: { primary: "nof1", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  agent: { primary: "agent", labsSub: "biomarkers", assessmentSub: "core", agentSub: "pipeline" },
  nutrition: { primary: "agent", labsSub: "biomarkers", assessmentSub: "core", agentSub: "nutrition" },
};

export function isKnownTabKey(value: string | null): value is string {
  return value != null && Object.prototype.hasOwnProperty.call(TAB_ALIASES, value);
}

export function resolvePatientTab(raw: string | null): ResolvedPatientTab {
  if (raw && TAB_ALIASES[raw]) return { ...TAB_ALIASES[raw] };
  return { ...TAB_ALIASES.overview };
}
