"""Live (unmocked) LongevityEvidenceService / PubMed portal proofs."""
from __future__ import annotations

import asyncio
import os
import re

import httpx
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
    assert out.get("evidence_tier") not in (None, "")
    # No-LLM abstract digest: NON_SYNTHESIZED / confidence 0 — never fake TIER_2_MODERATE
    if out.get("abstract_digest") or out.get("evidence_tier") == "NON_SYNTHESIZED":
        assert out.get("evidence_tier") == "NON_SYNTHESIZED"
        assert out.get("synthesis_title") == "PubMed Abstract Digest (No LLM)"
        assert out.get("evidence_tier") != "TIER_2_MODERATE"
    else:
        assert float(out.get("confidence") or 0) > 0
    summary = out.get("summary") or out.get("synthesis") or ""
    assert len(summary) > 80, f"summary too short / stub: {summary!r}"
    assert "PMID" in summary, f"grounded summary must cite PMIDs: {summary!r}"
    assert re.match(r"^found\s+\d+\s+papers\.?$", summary.strip(), re.I) is None


@pytest.mark.asyncio
async def test_map_rejects_found_n_papers_stub():
    """Lazy synthesis stubs must be replaced with grounded PMID summaries."""
    from longivity.services.evidence_service import _map_research_question_result

    raw = {
        "portal_results": {
            "pubmed": {
                "articles": [
                    {
                        "pmid": "39123456",
                        "title": "Berberine nutrient sensing longevity trial",
                        "year": 2024,
                        "abstract": (
                            "A randomized controlled trial evaluating berberine "
                            "effects on nutrient-sensing pathways in aging adults "
                            "with metabolic dysfunction and inflammatory markers."
                        ),
                        "journal": "Aging Cell",
                        "study_type": "rct",
                    },
                    {
                        "pmid": "38111222",
                        "title": "AMPK activation by berberine in longevity models",
                        "year": 2023,
                        "abstract": (
                            "Preclinical and clinical signals for berberine AMPK "
                            "activation relevant to hallmarks of aging."
                        ),
                        "journal": "Nature Aging",
                        "study_type": "review",
                    },
                ]
            }
        },
        "synthesized_findings": {
            "evidence_summary": "Found 19 papers",
            "overall_confidence": 0.5,
            "evidence_tier": "TIER_2_MODERATE",
        },
    }
    out = _map_research_question_result(raw)
    summary = out.get("summary") or ""
    assert len(summary) > 80
    assert "PMID" in summary
    assert "Found 19 papers" not in summary
    assert "Live PubMed retrieval returned" in summary
    # Abstract-concat fallback must not badge TIER_2_MODERATE
    assert out.get("evidence_tier") in ("NON_SYNTHESIZED", "INSUFFICIENT")
    assert out.get("evidence_tier") != "TIER_2_MODERATE"
    assert out.get("synthesis_title") == "PubMed Abstract Digest (No LLM)"
    assert out.get("abstract_digest") is True


_MOCK_ESEARCH = (
    '{"esearchresult":{"count":"1","retmax":"1","idlist":["39123456"]}}'
)
_MOCK_EFETCH = """<?xml version="1.0"?>
<PubmedArticleSet>
  <PubmedArticle>
    <MedlineCitation>
      <PMID Version="1">39123456</PMID>
      <Article>
        <Journal>
          <Title>Aging Cell</Title>
          <JournalIssue>
            <PubDate><Year>2024</Year></PubDate>
          </JournalIssue>
        </Journal>
        <ArticleTitle>Berberine nutrient sensing and longevity clinical signals</ArticleTitle>
        <Abstract>
          <AbstractText>Randomized controlled trial of berberine in aging.</AbstractText>
        </Abstract>
        <AuthorList>
          <Author>
            <LastName>Lee</LastName>
            <ForeName>A</ForeName>
          </Author>
        </AuthorList>
        <PublicationTypeList>
          <PublicationType>Randomized Controlled Trial</PublicationType>
        </PublicationTypeList>
      </Article>
    </MedlineCitation>
  </PubmedArticle>
</PubmedArticleSet>
"""


@pytest.mark.asyncio
async def test_ncbi_429_retries_and_recovers():
    """First NCBI call returns 429; ncbi_get must retry and recover to papers."""
    import longivity.research_intelligence._ncbi_http as ncbi_http
    from longivity.research_intelligence.portals.pubmed_enhanced import EnhancedPubMedPortal

    # Avoid waiting on process-wide throttle between mock calls
    ncbi_http._LAST_REQUEST_AT = 0.0

    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        path = request.url.path
        if calls["n"] == 1:
            return httpx.Response(
                429,
                headers={"Retry-After": "0"},
                text="Too Many Requests",
                request=request,
            )
        if "esearch" in path:
            return httpx.Response(200, text=_MOCK_ESEARCH, request=request)
        if "efetch" in path:
            return httpx.Response(
                200,
                text=_MOCK_EFETCH,
                headers={"Content-Type": "application/xml"},
                request=request,
            )
        return httpx.Response(404, text="not found", request=request)

    transport = httpx.MockTransport(handler)
    portal = EnhancedPubMedPortal()
    portal._client = httpx.AsyncClient(transport=transport, timeout=10.0)

    try:
        result = await portal.search_with_analysis(
            "berberine nutrient sensing aging",
            max_results=5,
        )
    finally:
        await portal.aclose()

    assert calls["n"] >= 2, f"expected retry after 429, calls={calls['n']}"
    articles = result.get("articles") or []
    assert len(articles) >= 1, result
    assert str(articles[0].get("pmid")) == "39123456"
    assert articles[0].get("title")
