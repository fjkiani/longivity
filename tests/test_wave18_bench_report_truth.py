"""Wave 18 — bench honesty, report truth, marketing string purge."""
from __future__ import annotations

from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_ascvd_eval_bands_are_clinically_grounded_not_0_100():
    """api_eval must assert tight bands — never the trivial [0,100] rubber-stamp."""
    src = (ROOT / "tests" / "eval" / "run_api_eval.py").read_text()
    assert "_ASCVD_BANDS" in src
    assert "(2.0, 20.0)" in src
    assert "(0.1, 12.0)" in src
    assert "never 100" in src.lower() or "!= 100" in src
    assert "[0, 100]" not in src or "never" in src.lower()


def test_api_eval_results_include_metformin_proxy_honesty():
    import json

    data = json.loads((ROOT / "tests" / "eval" / "api_eval_results.json").read_text())
    names = [t["test"] for t in data["tests"]]
    assert "metformin MR is_proxy" in names
    assert "metformin not MR_VALIDATED" in names
    met_tier = next(t for t in data["tests"] if t["test"] == "metformin tier=RCT")
    assert met_tier["passed"] is True
    assert met_tier["actual"] == "RCT"


def test_benchmark_panel_ascvd_copy_is_not_rubber_stamp():
    panel = (ROOT / "web" / "components" / "demo" / "BenchmarkPanel.tsx").read_text()
    assert "range verified" not in panel.lower()
    assert "clinically grounded" in panel.lower()
    # Must not claim a trivial pass band as validation
    assert "Risk value in [0, 100]% range verified" not in panel


def test_report_page_includes_clinical_profile_spine():
    report = (ROOT / "web" / "app" / "patients" / "[id]" / "report" / "page.tsx").read_text()
    assert "getClinicalProfile" in report
    assert "Clinical Profile" in report
    assert "medications" in report
    assert "wearables" in report
    assert "epigenetic_clocks" in report
    assert "evidenceTierLabel" in report
    assert "MR_PROXY" in report


def test_api_and_marketing_surfaces_have_no_agent_theater():
    api = (ROOT / "src" / "longivity" / "api.py").read_text()
    assert "specialized agents" not in api.lower()
    assert "6 specialized" not in api.lower()
    assert "ML model" not in api
    # Install hint must not lead with bare langgraph marketing
    assert "Install langgraph>=0.2.0." not in api

    how = (ROOT / "web" / "app" / "(public)" / "how-it-works" / "page.tsx").read_text()
    assert "langgraph" not in how.lower()
    assert "specialized agents" not in how.lower()
    assert "ML model" not in how

    homepage = ROOT / "web" / "app" / "(public)" / "page.tsx"
    if homepage.exists():
        home = homepage.read_text()
        assert "LangGraph" not in home
        assert "specialized agents" not in home.lower()
        assert "ML model" not in home


def test_evidence_service_digest_never_titled_synthesis():
    from longivity.services.evidence_service import _map_research_question_result

    raw = {
        "portal_results": {
            "pubmed": {
                "articles": [
                    {
                        "pmid": "123",
                        "year": 2020,
                        "title": "Example aging paper",
                        "abstract": "A" * 80,
                        "journal": "Aging",
                    }
                ]
            }
        },
        "synthesized_findings": {
            "overall_confidence": 0.9,
            "evidence_summary": "Found 1 papers.",
        },
    }
    out = _map_research_question_result(raw)
    assert out["evidence_tier"] == "NON_SYNTHESIZED"
    assert out["synthesis_title"] != "Synthesis"
    assert "Digest" in out["synthesis_title"]
    assert out.get("abstract_digest") is True


def test_research_page_rejects_fake_synthesis_title():
    page = (ROOT / "web" / "app" / "research" / "page.tsx").read_text()
    assert 'result.synthesis_title !== "Synthesis"' in page
    assert "Digest (not scored)" in page
    assert ':"Synthesis")' not in page.replace(" ", "")


def test_confidence_scorer_canonical_tiers():
    from longivity.research_intelligence.confidence_scorer import ConfidenceScorer

    scorer = ConfidenceScorer()
    strong = scorer.score(
        rct_count=3,
        obs_count=0,
        sample_size=500,
        biomarker_match=True,
        mechanism_specificity=0.8,
        is_fda_approved=False,
    )
    assert strong["evidence_tier"] == "RCT"
    assert strong["evidence_tier"] not in ("STRONG", "MR_VALIDATED", "TIER_2_MODERATE")
