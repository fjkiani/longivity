"""Wave 15 — alias normalizer, demo seed keys, research_intelligence ovarian purge."""
from __future__ import annotations

import ast
import os
import re
from pathlib import Path

import pytest

from longivity.services.marker_alias_normalizer import (
    canonical_marker_key,
    expand_aliases_for_engines,
    normalize_biomarker_dict,
    normalize_marker_key_set,
)
from longivity.services.test_ordering_agent import detect_gaps


class TestAliasNormalizer:
    def test_core_demo_aliases_resolve_to_registry(self):
        assert canonical_marker_key("glucose_mg_dl") == "glucose"
        assert canonical_marker_key("crp") == "hscrp"
        assert canonical_marker_key("alkaline_phosphatase") == "alp"
        assert canonical_marker_key("hdl_cholesterol") == "hdl_c"
        assert canonical_marker_key("25oh_vitamin_d") == "vitamin_d_25oh"
        assert canonical_marker_key("lymphocyte_percent") == "lymphocyte_pct"

    def test_identity_registry_keys(self):
        assert canonical_marker_key("glucose") == "glucose"
        assert canonical_marker_key("hscrp") == "hscrp"
        assert canonical_marker_key("alp") == "alp"

    def test_normalize_dict_collapses_aliases(self):
        out = normalize_biomarker_dict(
            {"glucose_mg_dl": 118.0, "crp": 3.8, "ldl_c": 168.0}
        )
        assert out == {"glucose": 118.0, "hscrp": 3.8, "ldl_c": 168.0}

    def test_expand_aliases_for_engines(self):
        expanded = expand_aliases_for_engines({"glucose": 99.0, "hscrp": 1.2})
        assert expanded["glucose"] == 99.0
        assert expanded["glucose_mg_dl"] == 99.0
        assert expanded["hscrp"] == 1.2
        assert expanded["crp"] == 1.2


class TestDetectGapsAliasAware:
    def test_glucose_mg_dl_not_false_missed_when_glucose_in_registry(self):
        """DEMO key glucose_mg_dl must count as registry glucose for gap coverage."""
        # Baseline: empty set → glucose is missing
        empty = detect_gaps(set())
        assert "glucose" in empty["missing_tier1"]

        # With DEMO alias present → glucose must NOT be missing
        with_alias = detect_gaps({"glucose_mg_dl", "albumin", "creatinine"})
        assert "glucose" not in with_alias["missing_tier1"]
        assert with_alias["coverage_pct"] > empty["coverage_pct"]

    def test_crp_counts_as_hscrp(self):
        gaps = detect_gaps({"crp"})
        assert "hscrp" not in gaps["missing_tier1"]

    def test_alkaline_phosphatase_counts_as_alp(self):
        gaps = detect_gaps({"alkaline_phosphatase"})
        assert "alp" not in gaps["missing_tier1"]

    def test_demo_seed_marker_set_resolves(self):
        """Canonical DEMO panel aliases resolve via normalizer before gap check."""
        demo_keys = {
            "albumin",
            "creatinine",
            "glucose_mg_dl",
            "crp",
            "lymphocyte_percent",
            "mcv",
            "rdw",
            "alkaline_phosphatase",
            "wbc",
            "ldl_c",
            "apob",
            "hdl_c",
        }
        canonical = normalize_marker_key_set(demo_keys)
        assert "glucose" in canonical
        assert "hscrp" in canonical
        assert "alp" in canonical
        assert "lymphocyte_pct" in canonical
        gaps = detect_gaps(demo_keys)
        for key in ("glucose", "hscrp", "alp", "lymphocyte_pct", "ldl_c", "hdl_c"):
            assert key not in gaps["missing_tier1"], f"{key} false-missed despite DEMO alias"


class TestDemoSeedPadNoDualHack:
    def test_tier1_pad_canonicalizes_and_clears_dual_aliases(self):
        from longivity.services.demo_seed import _tier1_pad_values

        existing = [
            {"marker_key": "glucose_mg_dl", "value": 99.0, "unit": "mg/dL"},
            {"marker_key": "crp", "value": 2.0, "unit": "mg/L"},
            {"marker_key": "ldl_c", "value": 110.0, "unit": "mg/dL"},
        ]
        padded = _tier1_pad_values(existing, "male", drive_hallmarks=False)
        by_key = {v["marker_key"]: v["value"] for v in padded}
        assert by_key["glucose"] == 99.0
        assert "hscrp" in by_key
        # No dual alias padding
        assert "glucose_mg_dl" not in by_key
        assert "crp" not in by_key

    def test_demo003_ldl_apob_not_wiped_by_partial_coverage(self):
        """DEMO-003 uses coverage=partial so clinical LDL/ApoB stay on the panel."""
        from longivity.services.demo_seed import DEMO_JOURNEYS, DEMO_PATIENTS, _canonicalize_panel_values

        assert DEMO_JOURNEYS["DEMO-003"]["coverage"] == "partial"
        pdata = next(p for p in DEMO_PATIENTS if p["mrn"] == "DEMO-003")
        values = _canonicalize_panel_values(list(pdata["panels"][0]["values"]))
        by_key = {v["marker_key"]: v["value"] for v in values}
        assert by_key["ldl_c"] == 168.0
        assert by_key["apob"] == 115.0
        assert by_key["glucose"] == 99.0
        assert by_key["hscrp"] == 3.8

    def test_tier1_pad_preserves_ldl_apob_outliers(self):
        """Even when pad runs, DEMO-003-style LDL/ApoB must not be wiped to safe values."""
        from longivity.services.demo_seed import _SAFE_ESCALATION_VALUES, _tier1_pad_values

        existing = [
            {"marker_key": "glucose_mg_dl", "value": 99.0, "unit": "mg/dL"},
            {"marker_key": "crp", "value": 3.8, "unit": "mg/L"},
            {"marker_key": "ldl_c", "value": 168.0, "unit": "mg/dL"},
            {"marker_key": "apob", "value": 115.0, "unit": "mg/dL"},
        ]
        padded = _tier1_pad_values(existing, "male", drive_hallmarks=False)
        by_key = {v["marker_key"]: v["value"] for v in padded}
        assert by_key["ldl_c"] == 168.0
        assert by_key["apob"] == 115.0
        assert by_key["ldl_c"] != _SAFE_ESCALATION_VALUES["ldl_c"]
        assert by_key["apob"] != _SAFE_ESCALATION_VALUES["apob"]

    def test_drive_hallmarks_uses_registry_keys_only(self):
        from longivity.services.demo_seed import _tier1_pad_values

        padded = _tier1_pad_values(
            [{"marker_key": "albumin", "value": 4.0, "unit": "g/dL"}],
            "female",
            drive_hallmarks=True,
        )
        keys = {v["marker_key"] for v in padded}
        by_key = {v["marker_key"]: v["value"] for v in padded}
        assert "hscrp" in keys
        assert "glucose" in keys
        assert "crp" not in keys
        assert "glucose_mg_dl" not in keys
        # Must not trip ESC-001 / ESC-014
        assert by_key["glucose"] <= 100
        assert by_key["hscrp"] <= 3.0


class TestResearchIntelligenceNoOvarianDefaults:
    """Grep-backed: critical paths must not hard-code ovarian defaults."""

    RI_ROOT = Path(__file__).resolve().parents[1] / "src" / "longivity" / "research_intelligence"

    FORBIDDEN = (
        r'disease\s*=\s*["\']ovarian["\']',
        r'default\s*=\s*["\']ovarian',
        r'purple potatoes',
        r'ovarian cancer',
        r'ovarian_cancer_hgs',
        r'cell_line["\']:\s*["\']OVCAR',
        r'specializing in oncology',
        r'CA125',
    )

    CRITICAL = (
        "question_formulator.py",
        "moat_integrator.py",
        "router.py",
        "enhanced_evidence_service.py",
        "confidence_scorer.py",
        "synthesis_engine.py",
    )

    def test_zero_hardcoded_ovarian_defaults_in_critical_paths(self):
        hits: list[str] = []
        for name in self.CRITICAL:
            path = self.RI_ROOT / name
            text = path.read_text(encoding="utf-8")
            for pat in self.FORBIDDEN:
                for m in re.finditer(pat, text, flags=re.IGNORECASE):
                    # line number for receipt
                    line = text[: m.start()].count("\n") + 1
                    hits.append(f"{name}:{line}: {m.group(0)!r}")
        assert hits == [], "ovarian/oncology defaults still present:\n" + "\n".join(hits)

    def test_moat_default_disease_is_aging(self):
        from longivity.research_intelligence import moat_integrator

        src = Path(moat_integrator.__file__).read_text(encoding="utf-8")
        assert 'context.get("disease") or "aging"' in src or 'context.get("disease", "aging")' in src
        assert 'default to ovarian' not in src.lower()

    def test_router_default_disease_is_aging(self):
        from longivity.research_intelligence.router import ResearchContext

        assert ResearchContext().disease == "aging"
