"""
Deep PubMed Parser using stdlib xml.etree.ElementTree + httpx.

Fetches MEDLINE XML via NCBI efetch (no pubmed_parser / lxml dependency).
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional

import httpx

logger = logging.getLogger(__name__)

EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
DEFAULT_EMAIL = "ruo-research@longevity.app"


class DeepPubMedParser:
    """Parse PubMed / PMC records via E-utilities XML (stdlib ElementTree)."""

    def __init__(self, email: Optional[str] = None, api_key: Optional[str] = None):
        self.email = email or os.getenv("NCBI_USER_EMAIL", DEFAULT_EMAIL) or DEFAULT_EMAIL
        self.api_key = api_key or os.getenv("NCBI_USER_API_KEY") or None
        self._min_interval = 0.34 if not self.api_key else 0.11
        self._lock = asyncio.Lock()
        self._last_request_at = 0.0
        self._client: Optional[httpx.AsyncClient] = None

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=45.0)
        return self._client

    async def _throttle(self) -> None:
        async with self._lock:
            now = time.monotonic()
            wait = self._min_interval - (now - self._last_request_at)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_request_at = time.monotonic()

    def _params(self) -> Dict[str, str]:
        params = {"email": self.email, "tool": "longivity_ruo_parser"}
        if self.api_key:
            params["api_key"] = self.api_key
        return params

    def _parse_article_xml(self, xml_text: str) -> Dict[str, Any]:
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as e:
            logger.warning("Deep parser XML failed: %s", e)
            return {}

        article_el = root.find(".//PubmedArticle")
        if article_el is None:
            # PMC OA sometimes returns different roots; try article directly
            article_el = root

        medline = article_el.find("MedlineCitation")
        article = medline.find("Article") if medline is not None else article_el.find(".//Article")
        if article is None:
            return {}

        pmid = ""
        if medline is not None:
            pmid = (medline.findtext("PMID") or "").strip()
        if not pmid:
            pmid = (article_el.findtext(".//PMID") or "").strip()

        title_el = article.find("ArticleTitle")
        title = "".join(title_el.itertext()).strip() if title_el is not None else ""

        abstract_parts: List[str] = []
        abstract_el = article.find("Abstract")
        if abstract_el is not None:
            for abs_text in abstract_el.findall("AbstractText"):
                text = "".join(abs_text.itertext()).strip()
                if text:
                    abstract_parts.append(text)
        abstract = "\n".join(abstract_parts)

        pmc = ""
        for aid in article_el.findall(".//ArticleId"):
            if (aid.attrib.get("IdType") or "").lower() == "pmc":
                val = (aid.text or "").strip()
                pmc = val if val.upper().startswith("PMC") else f"PMC{val}"

        return {
            "pmid": pmid,
            "pmc": pmc,
            "title": title,
            "abstract": abstract,
            "full_text": abstract,
            "paragraphs": [{"text": abstract, "section": "Abstract", "reference_ids": []}] if abstract else [],
            "tables": [],
            "figures": [],
            "citations": [],
        }

    async def parse_full_text_from_pmc(
        self,
        pmc_id: str,
        download_if_needed: bool = True,
    ) -> Dict[str, Any]:
        """
        Fetch PMC / PubMed record and return abstract-level structured content.
        Full OA XML via FTP is not required — E-utilities MEDLINE is sufficient.
        """
        pmc_id = pmc_id.replace("PMC", "").strip()
        await self._throttle()
        client = await self._get_client()

        # Resolve PMC → PMID then efetch pubmed
        params = {
            **self._params(),
            "db": "pmc",
            "id": pmc_id,
            "retmode": "xml",
        }
        try:
            resp = await client.get(f"{EUTILS_BASE}/efetch.fcgi", params=params)
            resp.raise_for_status()
            # Prefer pubmed id from article-id
            root = ET.fromstring(resp.text)
            pmid = ""
            for aid in root.findall(".//{*}article-id"):
                if aid.attrib.get("pub-id-type") == "pmid" and aid.text:
                    pmid = aid.text.strip()
                    break
            if not pmid:
                # Fallback: use pmc id search in pubmed
                await self._throttle()
                search = await client.get(
                    f"{EUTILS_BASE}/esearch.fcgi",
                    params={
                        **self._params(),
                        "db": "pubmed",
                        "term": f"{pmc_id}[pmc]",
                        "retmode": "json",
                        "retmax": "1",
                    },
                )
                search.raise_for_status()
                ids = search.json().get("esearchresult", {}).get("idlist", [])
                pmid = ids[0] if ids else ""
            if not pmid:
                return {}
            batch = await self.parse_medline_batch([pmid])
            return batch[0] if batch else {}
        except Exception as e:
            logger.warning("parse_full_text_from_pmc(%s) failed: %s", pmc_id, e)
            return {}

    async def parse_medline_batch(self, pmids: List[str]) -> List[Dict[str, Any]]:
        """Parse multiple MEDLINE records via efetch (batched)."""
        results: List[Dict[str, Any]] = []
        batch_size = 10
        client = await self._get_client()

        for i in range(0, len(pmids), batch_size):
            batch = [str(p).strip() for p in pmids[i : i + batch_size] if str(p).strip()]
            if not batch:
                continue
            try:
                await self._throttle()
                resp = await client.get(
                    f"{EUTILS_BASE}/efetch.fcgi",
                    params={
                        **self._params(),
                        "db": "pubmed",
                        "id": ",".join(batch),
                        "retmode": "xml",
                        "rettype": "abstract",
                    },
                )
                resp.raise_for_status()
                root = ET.fromstring(resp.text)
                for article_el in root.findall(".//PubmedArticle"):
                    # Wrap single article as mini-XML for reuse
                    mini = ET.Element("PubmedArticleSet")
                    mini.append(article_el)
                    parsed = self._parse_article_xml(ET.tostring(mini, encoding="unicode"))
                    if parsed:
                        results.append(parsed)
            except Exception as e:
                logger.warning("parse_medline_batch failed for %s: %s", batch, e)
        return results

    def parse_xml_file(self, xml_path: str) -> Dict[str, Any]:
        """Parse a local PubMed XML file with ElementTree."""
        if not os.path.exists(xml_path):
            raise FileNotFoundError(f"XML file not found: {xml_path}")
        with open(xml_path, "r", encoding="utf-8") as f:
            return self._parse_article_xml(f.read())
