"""
Enhanced PubMed Portal via NCBI E-utilities (httpx + ElementTree).

No pubmearch / biopython dependency. Uses esearch.fcgi + efetch.fcgi.
Respects NCBI rate limits (3 req/s without API key, 10 req/s with key).
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
import xml.etree.ElementTree as ET
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple

import httpx

logger = logging.getLogger(__name__)

EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
DEFAULT_EMAIL = "ruo-research@longevity.app"


def _classify_study_type(pub_types: List[str], title: str = "", abstract: str = "") -> str:
    """Map PubMed publication types / text signals to a study_type label."""
    joined = " | ".join(pub_types).lower()
    blob = f"{joined} {title} {abstract}".lower()
    if "meta-analysis" in joined or "meta analysis" in blob:
        return "meta_analysis"
    if "systematic review" in joined:
        return "systematic_review"
    if "randomized controlled trial" in joined or re.search(r"\brct\b", blob):
        return "rct"
    if "clinical trial" in joined:
        return "clinical_trial"
    if "case reports" in joined or "case report" in blob:
        return "case_report"
    if "review" in joined:
        return "review"
    if any(x in joined for x in ("observational", "cohort", "comparative study")):
        return "observational"
    return "other"


class EnhancedPubMedPortal:
    """
    PubMed portal using live NCBI E-utilities.

    Public surface consumed by orchestrator / synthesis / confidence scorer:
      - search_with_analysis(...)
      - get_top_keywords(...)
      - search_pharmacogenomics_cases(...)
    """

    def __init__(self, email: Optional[str] = None, api_key: Optional[str] = None):
        self.email = email or os.getenv("NCBI_USER_EMAIL", DEFAULT_EMAIL) or DEFAULT_EMAIL
        self.api_key = api_key or os.getenv("NCBI_USER_API_KEY") or None
        # NCBI: 3 rps without key, 10 rps with key
        self._min_interval = 0.34 if not self.api_key else 0.11
        self._lock = asyncio.Lock()
        self._last_request_at = 0.0
        self._client: Optional[httpx.AsyncClient] = None

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=45.0)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()

    async def _throttle(self) -> None:
        async with self._lock:
            now = time.monotonic()
            wait = self._min_interval - (now - self._last_request_at)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_request_at = time.monotonic()

    def _common_params(self) -> Dict[str, str]:
        params = {"email": self.email, "tool": "longivity_ruo"}
        if self.api_key:
            params["api_key"] = self.api_key
        return params

    async def _esearch(self, query: str, max_results: int = 100) -> List[str]:
        await self._throttle()
        client = await self._get_client()
        params = {
            **self._common_params(),
            "db": "pubmed",
            "term": query,
            "retmax": str(max(1, min(max_results, 1000))),
            "retmode": "json",
            "sort": "relevance",
        }
        resp = await client.get(f"{EUTILS_BASE}/esearch.fcgi", params=params)
        resp.raise_for_status()
        data = resp.json()
        return list(data.get("esearchresult", {}).get("idlist", []) or [])

    async def _efetch(self, pmids: List[str]) -> List[Dict[str, Any]]:
        if not pmids:
            return []
        await self._throttle()
        client = await self._get_client()
        params = {
            **self._common_params(),
            "db": "pubmed",
            "id": ",".join(pmids),
            "retmode": "xml",
            "rettype": "abstract",
        }
        resp = await client.get(f"{EUTILS_BASE}/efetch.fcgi", params=params)
        resp.raise_for_status()
        return self._parse_pubmed_xml(resp.text)

    def _parse_pubmed_xml(self, xml_text: str) -> List[Dict[str, Any]]:
        articles: List[Dict[str, Any]] = []
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as e:
            logger.warning("PubMed XML parse failed: %s", e)
            return articles

        for article_el in root.findall(".//PubmedArticle"):
            medline = article_el.find("MedlineCitation")
            if medline is None:
                continue
            pmid_el = medline.find("PMID")
            pmid = (pmid_el.text or "").strip() if pmid_el is not None else ""
            article = medline.find("Article")
            if article is None:
                continue

            title_el = article.find("ArticleTitle")
            title = "".join(title_el.itertext()).strip() if title_el is not None else ""

            abstract_parts: List[str] = []
            abstract_el = article.find("Abstract")
            if abstract_el is not None:
                for abs_text in abstract_el.findall("AbstractText"):
                    label = abs_text.attrib.get("Label")
                    text = "".join(abs_text.itertext()).strip()
                    if label:
                        abstract_parts.append(f"{label}: {text}")
                    elif text:
                        abstract_parts.append(text)
            abstract = "\n".join(abstract_parts)

            year: Optional[int] = None
            journal_title = ""
            journal = article.find("Journal")
            if journal is not None:
                jt = journal.find("Title")
                journal_title = (jt.text or "").strip() if jt is not None else ""
                pub_date = journal.find("JournalIssue/PubDate")
                if pub_date is not None:
                    y = pub_date.findtext("Year")
                    if y and y.isdigit():
                        year = int(y)
                    else:
                        medline_date = pub_date.findtext("MedlineDate") or ""
                        m = re.search(r"(19|20)\d{2}", medline_date)
                        if m:
                            year = int(m.group(0))

            authors: List[str] = []
            for author in article.findall("AuthorList/Author"):
                last = author.findtext("LastName") or ""
                initials = author.findtext("Initials") or ""
                collective = author.findtext("CollectiveName")
                if collective:
                    authors.append(collective)
                elif last:
                    authors.append(f"{last} {initials}".strip())

            pub_types = [
                (pt.text or "").strip()
                for pt in article.findall("PublicationTypeList/PublicationType")
                if pt.text
            ]

            pmc = ""
            doi = ""
            for aid in article_el.findall(".//ArticleIdList/ArticleId"):
                id_type = (aid.attrib.get("IdType") or "").lower()
                val = (aid.text or "").strip()
                if id_type == "pmc":
                    pmc = val if val.upper().startswith("PMC") else f"PMC{val}"
                elif id_type == "doi":
                    doi = val

            mesh_terms = [
                (mh.findtext("DescriptorName") or "").strip()
                for mh in medline.findall("MeshHeadingList/MeshHeading")
                if mh.findtext("DescriptorName")
            ]
            keywords = [
                (kw.text or "").strip()
                for kw in medline.findall("KeywordList/Keyword")
                if kw.text
            ]

            study_type = _classify_study_type(pub_types, title=title, abstract=abstract)

            articles.append(
                {
                    "pmid": pmid,
                    "title": title,
                    "abstract": abstract,
                    "year": year,
                    "authors": authors,
                    "journal": journal_title,
                    "publication_types": pub_types,
                    "study_type": study_type,
                    "study_design": study_type,
                    "pmc": pmc,
                    "doi": doi,
                    "mesh_terms": mesh_terms,
                    "keywords": keywords,
                    "sample_size": None,
                }
            )
        return articles

    def _keyword_analysis(
        self, articles: List[Dict[str, Any]], top_n: int = 20, include_trends: bool = True
    ) -> Dict[str, Any]:
        counter: Counter[str] = Counter()
        year_kw: Dict[int, Counter[str]] = {}
        stop = {
            "the", "and", "for", "with", "from", "that", "this", "were", "was",
            "are", "been", "have", "has", "not", "into", "using", "used", "study",
            "patients", "results", "methods", "based", "between", "than", "their",
        }
        for art in articles:
            tokens: List[str] = []
            tokens.extend(art.get("mesh_terms") or [])
            tokens.extend(art.get("keywords") or [])
            title = art.get("title") or ""
            tokens.extend(re.findall(r"[A-Za-z][A-Za-z\-]{3,}", title))
            year = art.get("year")
            for tok in tokens:
                key = tok.strip().lower()
                if not key or key in stop or key.isdigit():
                    continue
                counter[key] += 1
                if include_trends and isinstance(year, int):
                    year_kw.setdefault(year, Counter())[key] += 1

        top_keywords = [
            {"keyword": kw, "count": count}
            for kw, count in counter.most_common(top_n)
        ]
        trends: Dict[str, Any] = {}
        if include_trends:
            trends = {
                str(year): [{"keyword": kw, "count": c} for kw, c in ctr.most_common(10)]
                for year, ctr in sorted(year_kw.items())
            }
        return {"top_keywords": top_keywords, "trends": trends}

    def _publication_counts(self, articles: List[Dict[str, Any]]) -> Dict[str, Any]:
        by_year: Counter[int] = Counter()
        by_type: Counter[str] = Counter()
        for art in articles:
            if isinstance(art.get("year"), int):
                by_year[art["year"]] += 1
            by_type[art.get("study_type") or "other"] += 1
        return {
            "by_year": dict(sorted(by_year.items())),
            "by_study_type": dict(by_type),
            "total": len(articles),
        }

    async def search_with_analysis(
        self,
        query: str,
        date_range: Optional[Tuple[str, str]] = None,
        max_results: int = 1000,
        analyze_keywords: bool = True,
        include_trends: bool = True,
    ) -> Dict[str, Any]:
        """
        Search PubMed and return articles + keyword analysis.

        Returns:
        {
            "articles": List[Dict],
            "keyword_analysis": {"top_keywords": [...], "trends": {...}},
            "publication_counts": {...},
            "query_used": str,
            "article_count": int,
        }
        """
        effective_query = query
        if date_range and len(date_range) == 2 and date_range[0] and date_range[1]:
            start, end = date_range
            effective_query = (
                f"({query}) AND ({start}:{end}[Date - Publication])"
            )

        # Cap per-call fetch for latency; orchestrator typically uses top 10–50
        fetch_n = max(1, min(int(max_results or 20), 100))
        pmids = await self._esearch(effective_query, max_results=fetch_n)
        articles = await self._efetch(pmids)

        result: Dict[str, Any] = {
            "articles": articles,
            "query_used": effective_query,
            "article_count": len(articles),
            "pmid_count": len(pmids),
        }

        if analyze_keywords and articles:
            try:
                result["keyword_analysis"] = self._keyword_analysis(
                    articles, top_n=20, include_trends=include_trends
                )
                result["publication_counts"] = self._publication_counts(articles)
            except Exception as e:
                logger.warning("Keyword analysis failed: %s", e)
                result["keyword_analysis"] = {"top_keywords": [], "trends": {}}
                result["publication_counts"] = {}
        else:
            result["keyword_analysis"] = {"top_keywords": [], "trends": {}}
            result["publication_counts"] = {}

        return result

    def get_top_keywords(self, analysis_result: Dict[str, Any], top_n: int = 10) -> List[str]:
        """Extract top keywords from analysis result (mechanism discovery)."""
        if "keyword_analysis" not in analysis_result:
            return []
        top_keywords = analysis_result["keyword_analysis"].get("top_keywords", [])
        return [kw["keyword"] for kw in top_keywords[:top_n] if isinstance(kw, dict) and kw.get("keyword")]

    async def search_pharmacogenomics_cases(
        self,
        gene: str,
        drug: str,
        max_results: int = 50,
    ) -> List[Dict]:
        """Search PubMed for pharmacogenomics case reports."""
        query = f'"{gene} deficiency" AND "{drug}" AND "case report"'
        results = await self.search_with_analysis(
            query=query,
            max_results=max_results,
            analyze_keywords=False,
        )
        return results.get("articles", [])
