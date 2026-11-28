"""
Canonical evidence-tier vocabulary (Wave 17).

ONE honest scale used across compound pills, research drawer, and hallmark matches:

  MR_VALIDATED   — Direct Mendelian randomization of the compound/exposure on an aging clock
  MR_PROXY       — MR of a pathway *proxy* exposure (e.g. fasting glucose), NOT the compound
  RCT            — Human randomized interventional evidence
  OBSERVATIONAL  — Observational / mechanistic / preclinical only
  INSUFFICIENT   — Not enough evidence to classify
  NON_SYNTHESIZED — Live literature digest without scored synthesis

Legacy aliases (TIER_1_STRONG, Supported, ESTABLISHED, STRONG, …) normalize into this scale.
Literature "STRONG" never becomes MR_VALIDATED — that would re-launder confidence as causal MR.
"""
from __future__ import annotations

from typing import Any, Dict, Optional

CANONICAL_TIERS = (
    "MR_VALIDATED",
    "MR_PROXY",
    "RCT",
    "OBSERVATIONAL",
    "INSUFFICIENT",
    "NON_SYNTHESIZED",
)

# Literature / scorer / hallmark aliases → canonical study-design scale.
# IMPORTANT: confidence STRONG ≠ MR_VALIDATED (causal MR is registry-gated only).
_ALIAS_TO_CANONICAL: Dict[str, str] = {
    "MR_VALIDATED": "MR_VALIDATED",
    "MR VALIDATED": "MR_VALIDATED",
    "MR": "MR_VALIDATED",
    "MR_PROXY": "MR_PROXY",
    "MR PROXY": "MR_PROXY",
    "PROXY_MR": "MR_PROXY",
    "RCT": "RCT",
    "OBSERVATIONAL": "OBSERVATIONAL",
    "INSUFFICIENT": "INSUFFICIENT",
    "NON_SYNTHESIZED": "NON_SYNTHESIZED",
    # Confidence scorer / research drawer — honest demotion (never → MR_VALIDATED)
    "STRONG": "RCT",
    "MODERATE": "RCT",
    "WEAK": "OBSERVATIONAL",
    "PRELIMINARY": "OBSERVATIONAL",
    "TIER_1_STRONG": "RCT",
    "TIER_2_MODERATE": "RCT",
    "TIER_3_PRELIMINARY": "OBSERVATIONAL",
    # Synthesis-engine legacy
    "Supported": "RCT",
    "Consider": "OBSERVATIONAL",
    "Insufficient": "INSUFFICIENT",
    # Hallmark evidence_strength (refined further by human_evidence in hallmark_link_evidence_tier)
    "ESTABLISHED": "RCT",
}

TIER_LABELS: Dict[str, str] = {
    "MR_VALIDATED": "Mendelian Randomization — direct causal evidence for aging clock endpoint",
    "MR_PROXY": "MR proxy exposure — pathway instrument, not direct compound MR",
    "RCT": "Randomized Controlled Trial — human interventional evidence",
    "OBSERVATIONAL": "Observational / mechanistic / preclinical evidence",
    "INSUFFICIENT": "Insufficient evidence",
    "NON_SYNTHESIZED": "PubMed abstract digest (no scored synthesis)",
}

SHORT_LABELS: Dict[str, str] = {
    "MR_VALIDATED": "MR Validated",
    "MR_PROXY": "MR Proxy",
    "RCT": "RCT",
    "OBSERVATIONAL": "Observational",
    "INSUFFICIENT": "Insufficient",
    "NON_SYNTHESIZED": "Digest",
}


def normalize_evidence_tier(raw: Any, *, default: str = "OBSERVATIONAL") -> str:
    """Normalize any legacy/scorer/hallmark label to the canonical scale."""
    if raw is None:
        return default
    key = str(raw).strip()
    if not key:
        return default
    if key in CANONICAL_TIERS:
        return key
    if key in _ALIAS_TO_CANONICAL:
        return _ALIAS_TO_CANONICAL[key]
    upper = key.upper().replace("-", "_").replace(" ", "_")
    if upper in CANONICAL_TIERS:
        return upper
    if upper in _ALIAS_TO_CANONICAL:
        return _ALIAS_TO_CANONICAL[upper]
    return default


def evidence_tier_label(tier: str) -> str:
    """Human-readable long label for a canonical (or aliased) tier."""
    canon = normalize_evidence_tier(tier, default=str(tier))
    return TIER_LABELS.get(canon, str(tier))


def short_tier_label(tier: str) -> str:
    canon = normalize_evidence_tier(tier, default=str(tier))
    return SHORT_LABELS.get(canon, str(tier))


def hallmark_link_evidence_tier(
    *,
    evidence_strength: Optional[str] = None,
    human_evidence: Optional[bool] = None,
    study_types: Optional[list] = None,
) -> str:
    """
    Map a hallmark link row onto the canonical scale.

    Prefer study_types when they clearly indicate RCT / MR; otherwise use
    evidence_strength + human_evidence honesty.
    """
    types = [str(t).lower() for t in (study_types or [])]
    joined = " ".join(types)
    if "mendelian" in joined or joined.strip() == "mr" or " mr " in f" {joined} ":
        return "MR_VALIDATED"
    if any(tok in joined for tok in ("rct", "randomized", "clinical trial")):
        # RCT study type with explicit human_evidence:false → observational honesty
        if human_evidence is False:
            return "OBSERVATIONAL"
        return "RCT"

    strength = (evidence_strength or "").strip().upper()
    if strength == "ESTABLISHED" and human_evidence:
        return "RCT"
    if strength == "ESTABLISHED" and human_evidence is False:
        return "OBSERVATIONAL"
    if strength == "MODERATE" and human_evidence:
        return "RCT"
    if strength in ("MODERATE", "WEAK"):
        return "OBSERVATIONAL"
    if human_evidence:
        return "RCT"
    return "OBSERVATIONAL"


def annotate_hallmark_match(row: Dict[str, Any]) -> Dict[str, Any]:
    """Add canonical evidence_tier (+ label) onto a hallmark_match dict."""
    tier = hallmark_link_evidence_tier(
        evidence_strength=row.get("evidence_strength"),
        human_evidence=row.get("human_evidence"),
        study_types=row.get("study_types"),
    )
    row["evidence_tier"] = tier
    row["evidence_tier_label"] = evidence_tier_label(tier)
    return row
