"""
Canonical marker alias normalizer.

Maps DEMO / PhenoAge / lab aliases onto biomarker_registry.json marker_key values
so gap detection, assessment, ASCVD, and PhenoAge share one key space.
"""
from __future__ import annotations

from functools import lru_cache
from typing import Any, Dict, Iterable, Mapping, MutableMapping, Optional, Set


# Explicit DEMO / engine aliases → registry marker_key.
# Registry aliases (display names) are layered on top via _build_alias_map().
_STATIC_ALIASES: Dict[str, str] = {
    # Glucose
    "glucose_mg_dl": "glucose",
    "glucose_mgdl": "glucose",
    "blood_glucose": "glucose",
    "serum_glucose": "glucose",
    "fasting_blood_glucose": "fasting_glucose",
    "fbg": "fasting_glucose",
    "fpg": "fasting_glucose",
    # CRP / inflammation
    "crp": "hscrp",
    "crp_mg_l": "hscrp",
    "hs_crp": "hscrp",
    "hs_crp_mg_l": "hscrp",
    "hscrp_mg_l": "hscrp",
    "c_reactive_protein": "hscrp",
    # Alkaline phosphatase
    "alkaline_phosphatase": "alp",
    "alk_phos": "alp",
    "alkaline_phosphatase_u_l": "alp",
    "alp_ul": "alp",
    "alp_u_l": "alp",
    # Lipids
    "hdl_cholesterol": "hdl_c",
    "hdl": "hdl_c",
    "ldl_cholesterol": "ldl_c",
    "ldl": "ldl_c",
    "total_chol": "total_cholesterol",
    "tc": "total_cholesterol",
    # Vitamin D
    "25oh_vitamin_d": "vitamin_d_25oh",
    "vitamin_d": "vitamin_d_25oh",
    "25_oh_vitamin_d": "vitamin_d_25oh",
    "25ohvitamind": "vitamin_d_25oh",
    # Lymphocytes
    "lymphocyte_percent": "lymphocyte_pct",
    "lymphocytes_percent": "lymphocyte_pct",
    "lymphocyte_percentage": "lymphocyte_pct",
    "lymph_pct": "lymphocyte_pct",
    # Common PhenoAge / CBC aliases that already match registry stay identity
    "wbc_10e9_l": "wbc",
    "white_blood_cell_count": "wbc",
    "rdw_percent": "rdw",
    "rdw_pct": "rdw",
    "mcv_fl": "mcv",
    "hba1c_percent": "hba1c",
    "hba1c_pct": "hba1c",
    "il_6": "il6",
    "lp_a": "lpa",
    "lpa_nmol": "lpa",
}


def _slug(key: str) -> str:
    return (
        str(key)
        .strip()
        .lower()
        .replace("-", "_")
        .replace("/", "_")
        .replace(" ", "_")
    )


@lru_cache(maxsize=1)
def _build_alias_map() -> Dict[str, str]:
    """Merge static aliases with registry marker_key + aliases."""
    mapping: Dict[str, str] = dict(_STATIC_ALIASES)
    try:
        from longivity.services.biomarker_registry_service import get_all_markers

        for m in get_all_markers():
            canonical = m.get("marker_key")
            if not canonical:
                continue
            mapping[_slug(canonical)] = canonical
            for alias in m.get("aliases") or []:
                slug = _slug(alias)
                # Don't let free-text display aliases override explicit DEMO maps
                if slug and slug not in mapping:
                    mapping[slug] = canonical
                # Also map underscored display forms
                slug2 = _slug(str(alias).replace(" ", "_"))
                if slug2 and slug2 not in mapping:
                    mapping[slug2] = canonical
    except Exception:
        pass
    # Ensure every static alias wins over display-name collisions
    mapping.update(_STATIC_ALIASES)
    return mapping


def canonical_marker_key(key: str) -> str:
    """Resolve one marker key / alias to the registry marker_key when known."""
    if not key:
        return key
    slug = _slug(key)
    return _build_alias_map().get(slug, slug)


def normalize_marker_key_set(keys: Iterable[str]) -> Set[str]:
    """Return a set of canonical registry keys for gap detection."""
    out: Set[str] = set()
    for k in keys:
        if k is None:
            continue
        out.add(canonical_marker_key(str(k)))
    return out


def normalize_biomarker_dict(
    biomarkers: Optional[Mapping[str, Any]],
    *,
    prefer_existing_canonical: bool = True,
) -> Dict[str, Any]:
    """
    Rewrite a biomarker dict onto canonical registry keys.

    When both an alias and its canonical key are present, keep the canonical
    value if prefer_existing_canonical else prefer the alias value (last wins
    only when canonical was absent).
    """
    if not biomarkers:
        return {}
    out: Dict[str, Any] = {}
    for raw_key, value in biomarkers.items():
        canon = canonical_marker_key(str(raw_key))
        if canon in out and prefer_existing_canonical:
            # Keep first canonical write; aliases of already-present keys drop.
            continue
        out[canon] = value
    return out


def expand_aliases_for_engines(biomarkers: Mapping[str, Any]) -> Dict[str, Any]:
    """
    Return a dict that includes both canonical keys and common engine aliases.

    Used when a downstream engine still looks up DEMO/PhenoAge key names
    (glucose_mg_dl, alkaline_phosphatase, …) after panels were stored canonically.
    """
    base = normalize_biomarker_dict(biomarkers)
    # Reverse: for each static alias → canonical, also expose the alias if
    # the canonical value is present and the alias is absent.
    reverse_extras: Dict[str, Any] = {}
    for alias, canon in _STATIC_ALIASES.items():
        if canon in base and alias not in base:
            reverse_extras[alias] = base[canon]
    # Identity aliases that engines still probe
    if "glucose" in base:
        reverse_extras.setdefault("glucose_mg_dl", base["glucose"])
    if "hscrp" in base:
        reverse_extras.setdefault("crp", base["hscrp"])
        reverse_extras.setdefault("crp_mg_l", base["hscrp"])
    if "alp" in base:
        reverse_extras.setdefault("alkaline_phosphatase", base["alp"])
    if "lymphocyte_pct" in base:
        reverse_extras.setdefault("lymphocyte_percent", base["lymphocyte_pct"])
    if "vitamin_d_25oh" in base:
        reverse_extras.setdefault("25oh_vitamin_d", base["vitamin_d_25oh"])
    if "hdl_c" in base:
        reverse_extras.setdefault("hdl_cholesterol", base["hdl_c"])
        reverse_extras.setdefault("hdl", base["hdl_c"])
    merged = dict(base)
    merged.update(reverse_extras)
    return merged


def clear_alias_cache() -> None:
    """Test helper — drop cached alias map after registry mutations."""
    _build_alias_map.cache_clear()
