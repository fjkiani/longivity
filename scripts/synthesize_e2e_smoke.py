#!/usr/bin/env python3
"""
Live synthesize e2e for research intelligence ValueSynthesizer + ResearchSynthesisEngine.

Runs against live OPENROUTER / xAI keys from .env. Never prints keys.
Mark as integration: invoke manually or under RUN_LLM_E2E=1.

Usage:
  python3 scripts/synthesize_e2e_smoke.py              # openrouter + xai
  python3 scripts/synthesize_e2e_smoke.py openrouter   # one provider
  python3 scripts/synthesize_e2e_smoke.py xai
  python3 scripts/synthesize_e2e_smoke.py google       # Google Gemma / Gemini
  python3 scripts/synthesize_e2e_smoke.py gemma
  python3 scripts/synthesize_e2e_smoke.py gemini
  python3 scripts/synthesize_e2e_smoke.py default      # honor .env DEFAULT_LLM_PROVIDER (no force)
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path


def _load_dotenv(*, override: bool = False) -> None:
    env_path = Path(__file__).resolve().parents[1] / ".env"
    if not env_path.is_file():
        return
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        k, v = k.strip(), v.strip().strip("'").strip('"')
        if not k:
            continue
        if override or k not in os.environ:
            os.environ[k] = v


def _provider_label(provider: object) -> str:
    return type(provider).__name__


def _looks_like_fallback_summary(summary: str) -> bool:
    """Deterministic ValueSynthesizer._fallback_insights patient template."""
    s = (summary or "").strip()
    return s.startswith("Based on analysis of ") and "mechanisms, the evidence strength is" in s


async def _run_one(provider_name: str) -> int:
    # Force selection unless "default" — honor env DEFAULT_LLM_PROVIDER / auto.
    if provider_name != "default":
        os.environ["DEFAULT_LLM_PROVIDER"] = provider_name

    # Ensure package import path
    root = Path(__file__).resolve().parents[1]
    src = str(root / "src")
    if src not in sys.path:
        sys.path.insert(0, src)

    import longivity.research_intelligence.synthesis_engine as se
    import longivity.research_intelligence.enhanced_evidence_service as ees
    from longivity.research_intelligence.llm_provider.llm_abstract import (
        get_llm_provider,
        LLMProvider,
        OpenRouterLLMProvider,
        GoogleGemmaLLMProvider,
        XaiGrokLLMProvider,
    )
    from longivity.research_intelligence.value_synthesizer import ValueSynthesizer
    from longivity.research_intelligence.synthesis_engine import (
        ResearchSynthesisEngine,
    )

    se.LLM_AVAILABLE = None
    if hasattr(ees, "LLM_AVAILABLE"):
        ees.LLM_AVAILABLE = None

    if provider_name == "default":
        llm = get_llm_provider()
        env_pref = (os.environ.get("DEFAULT_LLM_PROVIDER") or "").strip().lower()
        if env_pref in {"google", "gemma", "gemini"}:
            if not isinstance(llm, GoogleGemmaLLMProvider):
                print(
                    f"FAIL: default expected GoogleGemmaLLMProvider "
                    f"(DEFAULT_LLM_PROVIDER={env_pref!r}) got {_provider_label(llm)}"
                )
                return 1
        elif env_pref in {"xai", "grok"}:
            if not isinstance(llm, XaiGrokLLMProvider):
                print(
                    f"FAIL: default expected XaiGrokLLMProvider "
                    f"(DEFAULT_LLM_PROVIDER={env_pref!r}) got {_provider_label(llm)}"
                )
                return 1
        elif env_pref in {"openrouter", "groq", "cohere", "openai", ""} and not isinstance(
            llm, OpenRouterLLMProvider
        ):
            print(
                f"FAIL: default expected OpenRouterLLMProvider "
                f"(DEFAULT_LLM_PROVIDER={env_pref!r}) got {_provider_label(llm)}"
            )
            return 1
    else:
        preferred = LLMProvider(provider_name if provider_name != "grok" else "grok")
        llm = get_llm_provider(provider=preferred)
    if not llm.is_available():
        print(f"FAIL: {provider_name} key missing / provider unavailable")
        return 1

    model = getattr(llm, "_model", "?")
    print(f"--- synthesize e2e provider={provider_name} class={_provider_label(llm)} model={model}")

    # Probe chat (reasoning free models need completion headroom)
    probe = await llm.chat(
        message="Reply with exactly: SYNTH_OK",
        temperature=0,
        max_tokens=256,
    )
    probe_text = (probe.text or "").upper()
    if "SYNTH_OK" not in probe_text and "OK" not in probe_text:
        print(
            f"FAIL: {provider_name} chat probe unexpected "
            f"({len(probe.text or '')} chars)"
        )
        return 1
    print(f"OK: {provider_name} chat probe chars={len(probe.text or '')}")

    # ValueSynthesizer path (uses get_llm_provider / DEFAULT_LLM_PROVIDER)
    vs = ValueSynthesizer()
    if not vs.llm_available:
        print(f"FAIL: {provider_name} ValueSynthesizer llm_available=False")
        return 1
    insights = await vs.synthesize_insights(
        {
            "synthesized_findings": {
                "mechanisms": [{"mechanism": "AMPK activation"}],
                "evidence_tier": "OBSERVATIONAL",
                "overall_confidence": 0.55,
                "knowledge_gaps": ["Long-term safety in elderly"],
            },
            "moat_analysis": {},
            "research_plan": {
                "primary_question": "Does berberine improve metabolic markers?"
            },
        },
        persona="patient",
    )
    summary = (insights.get("executive_summary") or insights.get("what_this_means") or "")
    if not summary or len(str(summary).strip()) < 8:
        print(f"FAIL: {provider_name} ValueSynthesizer empty insights keys={list(insights.keys())}")
        return 1
    if _looks_like_fallback_summary(str(summary)):
        print(
            f"FAIL: {provider_name} ValueSynthesizer returned deterministic fallback "
            f"template (LLM path not live): {str(summary)[:120]!r}"
        )
        return 1
    print(
        f"OK: {provider_name} ValueSynthesizer "
        f"keys={sorted(insights.keys())} summary_chars={len(str(summary))}"
    )

    # ResearchSynthesisEngine generic path with minimal fixtures
    engine = ResearchSynthesisEngine()
    if engine.llm_provider is None:
        print(f"FAIL: {provider_name} ResearchSynthesisEngine.llm_provider is None")
        return 1

    portal_results = {
        "pubmed": {
            "articles": [
                {
                    "pmid": "00000000",
                    "title": "Berberine and metabolic health (fixture)",
                    "abstract": (
                        "Berberine activates AMPK and may improve glucose and lipid markers "
                        "in small clinical studies. Evidence remains mixed."
                    ),
                }
            ]
        }
    }
    parsed_content = {
        "full_text_articles": [
            {
                "pmid": "00000000",
                "title": "Berberine and metabolic health (fixture)",
                "abstract": (
                    "Berberine activates AMPK and may improve glucose and lipid markers "
                    "in small clinical studies. Evidence remains mixed."
                ),
                "full_text": "",
            }
        ]
    }
    research_plan = {
        "primary_question": "Does berberine improve metabolic markers?",
        "sub_questions": ["What mechanisms are involved?"],
    }

    merged = await engine.synthesize_findings(
        portal_results=portal_results,
        parsed_content=parsed_content,
        research_plan=research_plan,
        context={},
    )
    method = merged.get("method") or merged.get("evidence_summary") or ""
    conf = merged.get("overall_confidence")
    tier = merged.get("evidence_tier")
    if not merged:
        print(f"FAIL: {provider_name} synthesize_findings empty")
        return 1
    print(
        f"OK: {provider_name} ResearchSynthesisEngine "
        f"tier={tier} confidence={conf} method={method!r} keys={sorted(merged.keys())[:12]}"
    )
    return 0


async def _amain(targets: list[str]) -> int:
    _load_dotenv(override=True)
    rc = 0
    for name in targets:
        try:
            one = await _run_one(name)
        except Exception as exc:  # noqa: BLE001
            print(f"FAIL: {name} exception {type(exc).__name__}: {exc}")
            one = 1
        rc = rc or one
    return rc


def main() -> int:
    args = [a.lower() for a in sys.argv[1:]]
    if not args:
        targets = ["openrouter", "xai"]
    else:
        targets = []
        for a in args:
            if a in {
                "openrouter",
                "xai",
                "grok",
                "google",
                "gemma",
                "gemini",
                "default",
            }:
                targets.append(a)
            else:
                print(f"FAIL: unknown provider {a!r}")
                return 1
    return asyncio.run(_amain(targets))


if __name__ == "__main__":
    sys.exit(main())
