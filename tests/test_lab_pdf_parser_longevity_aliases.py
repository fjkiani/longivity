"""Lab PDF parser — longevity marker alias alignment with registry / PhenoAge keys."""
from __future__ import annotations

import json
from pathlib import Path

from longivity.services.lab_pdf_parser import MARKER_ALIASES, _parse_line

REGISTRY_PATH = (
    Path(__file__).resolve().parents[1]
    / "src"
    / "longivity"
    / "resources"
    / "biomarker_registry.json"
)

PHENOAGE_KEYS = frozenset(
    {
        "albumin",
        "creatinine",
        "glucose",
        "alkaline_phosphatase",
        "wbc",
        "lymphocyte_percent",
        "mcv",
        "rdw",
        "crp",
    }
)

# Clinical keys used by hallmark / longitudinal engines (may differ from registry spelling)
CLINICAL_KEYS = frozenset(
    {
        "25oh_vitamin_d",
        "lp_a",
        "free_testosterone",
        "egfr",
        "fasting_insulin",
    }
)


def _registry_keys() -> set[str]:
    data = json.loads(REGISTRY_PATH.read_text())
    return {m["marker_key"] for m in data["biomarkers"]}


def _parse_snippet(lines: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for line in lines:
        result = _parse_line(line)
        if result and result["marker_key"] not in out:
            out[result["marker_key"]] = result
    return out


QUEST_SNIPPET = [
    "Quest Diagnostics                    Final Report",
    "Patient: DEMO, PATIENT",
    "Vitamin D, 25-Hydroxy          28.4    ng/mL    30-100    L",
    "Insulin, Fasting               12.6    uIU/mL   2.6-24.9",
    "Apolipoprotein B               118     mg/dL    0-99      H",
    "Lipoprotein (a)                87      nmol/L   <75       H",
    "Cystatin C                     1.12    mg/L     0.61-0.95 H",
    "DHEA-S                         142     ug/dL    80-560",
    "GGT                            68      U/L      0-65      H",
    "SHBG                           22      nmol/L   10-50",
    "IGF-1                          168     ng/mL    88-246",
    "Uric Acid                      6.8     mg/dL    3.5-7.2",
    "eGFR                           78      mL/min   >59",
    "Estradiol                      24      pg/mL    10-40",
    "Free Testosterone              55      pg/mL    35-155",
    "PSA, Total                     1.4     ng/mL    0.0-4.0",
]

LABCORP_SNIPPET = [
    "Laboratory Corporation of America",
    "25-OH Vitamin D                41.0    ng/mL    30.0-100.0",
    "Fasting Insulin                6.2     uIU/mL   2.6-24.9",
    "Apo B                          74      mg/dL    <90",
    "Lp(a)                          18      mg/dL    <30",
    "Serum Cystatin C               0.72    mg/L     0.50-1.00",
    "DHEA Sulfate                   210     ug/dL    80-560",
    "Gamma-Glutamyl Transferase     22      IU/L     0-65",
]


def test_vitamin_d_emits_25oh_not_vitamin_d():
    parsed = _parse_snippet(QUEST_SNIPPET)
    assert "25oh_vitamin_d" in parsed
    assert "vitamin_d" not in parsed
    assert parsed["25oh_vitamin_d"]["value"] == 28.4


def test_insulin_fasting_emits_fasting_insulin():
    parsed = _parse_snippet(QUEST_SNIPPET)
    assert "fasting_insulin" in parsed
    assert "insulin" not in parsed
    assert parsed["fasting_insulin"]["value"] == 12.6


def test_apob_lp_a_cystatin_dhea_ggt_exact_keys_and_values():
    parsed = _parse_snippet(QUEST_SNIPPET)
    assert parsed["apob"]["value"] == 118.0
    assert parsed["lp_a"]["value"] == 87.0
    assert parsed["cystatin_c"]["value"] == 1.12
    assert parsed["dhea_s"]["value"] == 142.0
    assert parsed["ggt"]["value"] == 68.0


def test_labcorp_synonyms_same_canonical_keys():
    parsed = _parse_snippet(LABCORP_SNIPPET)
    assert parsed["25oh_vitamin_d"]["value"] == 41.0
    assert parsed["fasting_insulin"]["value"] == 6.2
    assert parsed["apob"]["value"] == 74.0
    assert parsed["lp_a"]["value"] == 18.0
    assert parsed["cystatin_c"]["value"] == 0.72
    assert parsed["dhea_s"]["value"] == 210.0
    assert parsed["ggt"]["value"] == 22.0


def test_registry_aligned_aliases_emit_expected_keys():
    parsed = _parse_snippet(QUEST_SNIPPET)
    for key in (
        "shbg",
        "igf1",
        "uric_acid",
        "egfr",
        "estradiol",
        "free_testosterone",
        "psa_total",
    ):
        assert key in parsed, f"missing {key}"
        assert isinstance(parsed[key]["value"], float)


def test_every_emitted_marker_in_registry_or_phenoage_set():
    registry = _registry_keys()
    allowed = registry | PHENOAGE_KEYS | CLINICAL_KEYS
    for snippet in (QUEST_SNIPPET, LABCORP_SNIPPET):
        for marker in _parse_snippet(snippet).values():
            assert marker["marker_key"] in allowed, marker["marker_key"]


def test_vitamin_d_synonym_input_still_accepted():
    """vitamin_d remains a synonym input string → emits 25oh_vitamin_d."""
    assert MARKER_ALIASES.get("vitamin d") == "25oh_vitamin_d"
    assert MARKER_ALIASES.get("vitamin_d") == "25oh_vitamin_d"
    row = _parse_line("Vitamin D          55    ng/mL    30-100")
    assert row is not None
    assert row["marker_key"] == "25oh_vitamin_d"
    assert row["value"] == 55.0


def test_igf1_not_stolen_by_insulin_alias():
    row = _parse_line("Insulin-Like Growth Factor 1    168    ng/mL    88-246")
    assert row is not None
    assert row["marker_key"] == "igf1"
    assert row["value"] == 168.0
