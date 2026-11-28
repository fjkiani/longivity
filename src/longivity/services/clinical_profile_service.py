"""
Patient clinical profile spine — JSONB document on Patient.clinical_profile.

Keys:
  medications[]              — current meds / compounds
  wearables{}                — wearable metrics
  epigenetic_clocks{}        — DNAm clock values
  body_comp{}                — DEXA / body composition
  active_nutrition_protocol  — last diet preset + foods (or null)
  genetics{}                 — structured variants / APOE / DNA-repair (not only raw_json)
"""
from __future__ import annotations

from copy import deepcopy
from typing import Any, Optional

from ..db.models import Patient

PROFILE_KEYS = (
    "medications",
    "wearables",
    "epigenetic_clocks",
    "body_comp",
    "active_nutrition_protocol",
    "genetics",
)


def empty_clinical_profile() -> dict[str, Any]:
    return {
        "medications": [],
        "wearables": {},
        "epigenetic_clocks": {},
        "body_comp": {},
        "active_nutrition_protocol": None,
        "genetics": None,
    }


def normalize_clinical_profile(raw: Optional[dict]) -> dict[str, Any]:
    base = empty_clinical_profile()
    if not isinstance(raw, dict):
        return base
    out = deepcopy(base)
    if isinstance(raw.get("medications"), list):
        out["medications"] = [str(m).strip() for m in raw["medications"] if str(m).strip()]
    if isinstance(raw.get("wearables"), dict):
        out["wearables"] = dict(raw["wearables"])
    if isinstance(raw.get("epigenetic_clocks"), dict):
        out["epigenetic_clocks"] = dict(raw["epigenetic_clocks"])
    if isinstance(raw.get("body_comp"), dict):
        out["body_comp"] = dict(raw["body_comp"])
    if "active_nutrition_protocol" in raw:
        out["active_nutrition_protocol"] = raw.get("active_nutrition_protocol")
    if isinstance(raw.get("genetics"), dict):
        out["genetics"] = dict(raw["genetics"])
    elif raw.get("genetics") is None:
        out["genetics"] = None
    return out


def extract_genetics_from_raw_json(raw_json: Optional[dict], *, panel_id: Optional[str] = None) -> Optional[dict]:
    """
    Lift structured genetics out of BiomarkerPanel.raw_json when present.
    Returns None if no genetics-like payload found.
    """
    if not isinstance(raw_json, dict):
        return None

    genetics: dict[str, Any] = {}
    variants = raw_json.get("variants")
    if isinstance(variants, dict) and variants:
        genetics["variants"] = variants

    for key in (
        "apoe_diplotype",
        "mthfr_status",
        "mthfr_enzyme_activity_pct",
        "dna_repair",
        "patient_genotype",
        "prs",
    ):
        if key in raw_json and raw_json[key] is not None:
            genetics[key] = raw_json[key]

    # Nested genetics block already structured
    nested = raw_json.get("genetics")
    if isinstance(nested, dict):
        for k, v in nested.items():
            if k not in genetics and v is not None:
                genetics[k] = v

    if not genetics:
        return None
    if panel_id:
        genetics["source_panel_id"] = panel_id
    return genetics


def merge_profile_patch(current: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    """Shallow-merge known keys; None clears optional objects; omit means leave."""
    out = normalize_clinical_profile(current)
    for key in PROFILE_KEYS:
        if key not in patch:
            continue
        val = patch[key]
        if key == "medications":
            if val is None:
                out["medications"] = []
            elif isinstance(val, list):
                out["medications"] = [str(m).strip() for m in val if str(m).strip()]
        elif key == "active_nutrition_protocol":
            out["active_nutrition_protocol"] = val
        elif key == "genetics":
            out["genetics"] = dict(val) if isinstance(val, dict) else None
        else:
            out[key] = dict(val) if isinstance(val, dict) else ({} if val is None else out[key])
    return out


def apply_clinical_profile(patient: Patient, profile: dict[str, Any]) -> dict[str, Any]:
    normalized = normalize_clinical_profile(profile)
    patient.clinical_profile = normalized
    return normalized


async def sync_genetics_from_panel(
    patient: Patient,
    raw_json: Optional[dict],
    *,
    panel_id: Optional[str] = None,
) -> Optional[dict]:
    """
    If panel raw_json carries genetics, promote onto patient.clinical_profile.genetics.
    Returns the genetics dict written, or None if nothing to sync.
    """
    genetics = extract_genetics_from_raw_json(raw_json, panel_id=panel_id)
    if not genetics:
        return None
    profile = normalize_clinical_profile(patient.clinical_profile)
    # Merge: new variants win on key collision; preserve prior keys not present
    existing = profile.get("genetics") if isinstance(profile.get("genetics"), dict) else {}
    merged = {**existing, **genetics}
    if isinstance(existing.get("variants"), dict) and isinstance(genetics.get("variants"), dict):
        merged["variants"] = {**existing["variants"], **genetics["variants"]}
    profile["genetics"] = merged
    patient.clinical_profile = profile
    return merged
