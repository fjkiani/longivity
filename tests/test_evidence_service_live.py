"""Live (unmocked) LongevityEvidenceService / PubMed portal proofs."""
from __future__ import annotations

import asyncio
import os

import pytest

# Clear any cached evidence responses between tests
from longivity.services import evidence_service as es_mod


@pytest.fixture(autouse=True)
def _clear_cache():
    es_mod._CACHE.clear()
    yield
    es_mod._CACHE.clear()


@pytest.mark.asyncio
async def test_orchestrator_is_available_without_or_true():
    from longivity.research_intelligence.orchestrator import ResearchIntelligenceOrchestrator
    import inspect

    orch = ResearchIntelligenceOrchestrator()
    src = inspect.getsource(orch.is_available)
    assert "or True" not in src
    assert orch.is_available() is True
    assert orch.pubmed is not None


@pytest.mark.asyncio
async def test_live_pubmed_research_question_returns_papers():
    from longivity.research_intelligence.orchestrator import ResearchIntelligenceOrchestrator

    orch = ResearchIntelligenceOrchestrator()
    assert orch.is_available() is True

    result = await asyncio.wait_for(
        orch.research_question(
            question="berberine nutrient sensing aging longevity clinical trial",
            context={
                "type": "compound_evidence",
                "compound": "berberine",
                "hallmark": "nutrient_sensing",
            },
        ),
        timeout=120.0,
    )
    articles = (result.get("portal_results") or {}).get("pubmed", {}).get("articles") or []
    assert len(articles) >= 3, f"expected >=3 PubMed articles, got {len(articles)}"
    for art in articles[:3]:
        pmid = str(art.get("pmid") or "")
        assert pmid.isdigit(), f"PMID not numeric: {pmid!r}"
        assert art.get("title")


@pytest.mark.asyncio
async def test_longevity_evidence_service_berberine_live():
    # Ensure no OpenRouter key is required for grounded abstract path
    os.environ.pop("OPENROUTER_API_KEY", None)

    from longivity.services.evidence_service import LongevityEvidenceService

    svc = LongevityEvidenceService()
    out = await asyncio.wait_for(
        svc.get_compound_evidence("berberine", "nutrient_sensing"),
        timeout=120.0,
    )

    assert out.get("fallback") is False, out
    papers = out.get("papers") or []
    assert len(papers) >= 3, f"papers={papers}"
    for p in papers[:3]:
        assert str(p.get("pmid", "")).isdigit()
        assert p.get("title")
    assert float(out.get("confidence") or 0) > 0
    assert out.get("evidence_tier") not in (None, "")
    assert out.get("summary") or out.get("synthesis")
