"""
LLM bridge for research_intelligence.

Providers (OpenAI-compatible):
  1. OpenRouter — https://openrouter.ai/api/v1  (OPENROUTER_API_KEY)
  2. xAI / Grok — https://api.x.ai/v1           (XAI_API_KEY or GROK_API_KEY)

Selection:
  DEFAULT_LLM_PROVIDER=openrouter|xai|grok  (optional)
  If unset: prefer OpenRouter when keyed, else xAI/Grok when keyed.

Environment variables:
  OPENROUTER_API_KEY / OPENROUTER_MODEL / OPENROUTER_TEMPERATURE
  XAI_API_KEY or GROK_API_KEY / XAI_MODEL / XAI_TEMPERATURE
"""

from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass
from enum import Enum
from typing import Optional, Protocol, Union

from openai import OpenAI


@dataclass
class LLMResponse:
    text: str


class LLMProvider(str, Enum):
    """Provider selectors — resolve via get_llm_provider()."""

    GROQ = "groq"  # legacy → OpenRouter
    COHERE = "cohere"  # legacy → OpenRouter
    OPENAI = "openai"  # legacy → OpenRouter
    OPENROUTER = "openrouter"
    XAI = "xai"
    GROK = "grok"


_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
_XAI_BASE_URL = "https://api.x.ai/v1"
_DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3-super-120b-a12b:free"
_DEFAULT_XAI_MODEL = "grok-3-mini"
_DEFAULT_TEMPERATURE = 0.2


class LLMClient(Protocol):
    def is_available(self) -> bool: ...

    async def chat(
        self,
        *,
        message: Optional[str] = None,
        prompt: Optional[str] = None,
        system_message: Optional[str] = None,
        temperature: Optional[float] = None,
        max_tokens: int = 4096,
    ) -> LLMResponse: ...


class OpenRouterLLMProvider:
    """OpenRouter provider using the OpenAI-compatible API."""

    def __init__(self) -> None:
        self._model = os.environ.get("OPENROUTER_MODEL", _DEFAULT_OPENROUTER_MODEL)
        self._temp_default = float(
            os.environ.get("OPENROUTER_TEMPERATURE", str(_DEFAULT_TEMPERATURE))
        )

    def _get_key(self) -> str:
        return os.environ.get("OPENROUTER_API_KEY", "").strip()

    def is_available(self) -> bool:
        return bool(self._get_key())

    async def chat(
        self,
        *,
        message: Optional[str] = None,
        prompt: Optional[str] = None,
        system_message: Optional[str] = None,
        temperature: Optional[float] = None,
        max_tokens: int = 4096,
    ) -> LLMResponse:
        user = message if message is not None else prompt
        if user is None:
            raise ValueError("chat() requires message= or prompt=")

        key = self._get_key()
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY is not set")

        temp = float(temperature if temperature is not None else self._temp_default)

        def _call() -> str:
            client = OpenAI(
                api_key=key,
                base_url=_OPENROUTER_BASE_URL,
            )
            messages = []
            if system_message:
                messages.append({"role": "system", "content": system_message})
            messages.append({"role": "user", "content": user})

            r = client.chat.completions.create(
                model=self._model,
                messages=messages,
                temperature=temp,
                max_tokens=max_tokens,
                extra_headers={
                    "HTTP-Referer": "https://longivity.app",
                    "X-Title": "Longivity Research Intelligence",
                },
            )
            return (r.choices[0].message.content or "").strip()

        text = await asyncio.to_thread(_call)
        return LLMResponse(text=text)


class XaiGrokLLMProvider:
    """xAI Grok provider using the OpenAI-compatible API at api.x.ai."""

    def __init__(self) -> None:
        self._model = os.environ.get("XAI_MODEL", _DEFAULT_XAI_MODEL)
        self._temp_default = float(
            os.environ.get("XAI_TEMPERATURE", str(_DEFAULT_TEMPERATURE))
        )

    def _get_key(self) -> str:
        return (
            os.environ.get("XAI_API_KEY", "").strip()
            or os.environ.get("GROK_API_KEY", "").strip()
        )

    def is_available(self) -> bool:
        return bool(self._get_key())

    async def chat(
        self,
        *,
        message: Optional[str] = None,
        prompt: Optional[str] = None,
        system_message: Optional[str] = None,
        temperature: Optional[float] = None,
        max_tokens: int = 4096,
    ) -> LLMResponse:
        user = message if message is not None else prompt
        if user is None:
            raise ValueError("chat() requires message= or prompt=")

        key = self._get_key()
        if not key:
            raise RuntimeError("XAI_API_KEY / GROK_API_KEY is not set")

        temp = float(temperature if temperature is not None else self._temp_default)

        def _call() -> str:
            client = OpenAI(
                api_key=key,
                base_url=_XAI_BASE_URL,
            )
            messages = []
            if system_message:
                messages.append({"role": "system", "content": system_message})
            messages.append({"role": "user", "content": user})

            r = client.chat.completions.create(
                model=self._model,
                messages=messages,
                temperature=temp,
                max_tokens=max_tokens,
            )
            return (r.choices[0].message.content or "").strip()

        text = await asyncio.to_thread(_call)
        return LLMResponse(text=text)


# Backward-compat alias — code that imports GroqLLMProvider still works
GroqLLMProvider = OpenRouterLLMProvider

AnyLLMProvider = Union[OpenRouterLLMProvider, XaiGrokLLMProvider]


def get_llm_provider(provider: Optional[LLMProvider] = None) -> AnyLLMProvider:
    """Return the active LLM provider (OpenRouter or xAI/Grok)."""
    preferred = (provider.value if provider else None) or os.environ.get(
        "DEFAULT_LLM_PROVIDER", ""
    ).strip().lower()

    openrouter = OpenRouterLLMProvider()
    xai = XaiGrokLLMProvider()

    if preferred in {"xai", "grok"}:
        return xai
    if preferred in {"openrouter", "groq", "cohere", "openai"}:
        return openrouter

    # Auto: OpenRouter if keyed, else xAI/Grok
    if openrouter.is_available():
        return openrouter
    if xai.is_available():
        return xai
    return openrouter
