"""
LLM bridge for research_intelligence.

Providers:
  1. OpenRouter — https://openrouter.ai/api/v1  (OPENROUTER_API_KEY)
  2. xAI / Grok — https://api.x.ai/v1           (XAI_API_KEY or GROK_API_KEY)
  3. Google Gemma / Gemini — generativelanguage.googleapis.com
     (GOOGLE_API_KEY or GEMINI_API_KEY)

Selection:
  DEFAULT_LLM_PROVIDER=openrouter|xai|grok|google|gemma|gemini  (optional)
  If unset: prefer OpenRouter when keyed, else Google when keyed, else xAI/Grok.

Environment variables:
  OPENROUTER_API_KEY / OPENROUTER_MODEL / OPENROUTER_TEMPERATURE
  XAI_API_KEY or GROK_API_KEY / XAI_MODEL / XAI_TEMPERATURE
  GOOGLE_API_KEY or GEMINI_API_KEY / GOOGLE_MODEL or GEMINI_MODEL / GOOGLE_TEMPERATURE
"""

from __future__ import annotations

import asyncio
import json
import os
import urllib.error
import urllib.request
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
    GOOGLE = "google"
    GEMMA = "gemma"
    GEMINI = "gemini"


_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
_XAI_BASE_URL = "https://api.x.ai/v1"
_GOOGLE_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
_DEFAULT_OPENROUTER_MODEL = "baidu/ernie-5.5-flash-preview:free"
_DEFAULT_XAI_MODEL = "grok-3-mini"
_DEFAULT_GOOGLE_MODEL = "gemma-4-31b-it"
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


class GoogleGemmaLLMProvider:
    """Google AI Studio / Gemini API provider (Gemma or Gemini models).

    Uses generativelanguage.googleapis.com generateContent (not OpenAI-compat).
    Keys: GOOGLE_API_KEY or GEMINI_API_KEY.
    Model: GOOGLE_MODEL or GEMINI_MODEL (default gemma-4-31b-it).
    """

    def __init__(self) -> None:
        self._model = (
            os.environ.get("GOOGLE_MODEL", "").strip()
            or os.environ.get("GEMINI_MODEL", "").strip()
            or _DEFAULT_GOOGLE_MODEL
        )
        # Strip models/ prefix if present
        if self._model.startswith("models/"):
            self._model = self._model[len("models/") :]
        self._temp_default = float(
            os.environ.get(
                "GOOGLE_TEMPERATURE",
                os.environ.get("GEMINI_TEMPERATURE", str(_DEFAULT_TEMPERATURE)),
            )
        )

    def _get_key(self) -> str:
        return (
            os.environ.get("GOOGLE_API_KEY", "").strip()
            or os.environ.get("GEMINI_API_KEY", "").strip()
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
            raise RuntimeError("GOOGLE_API_KEY / GEMINI_API_KEY is not set")

        temp = float(temperature if temperature is not None else self._temp_default)
        model = self._model

        def _call() -> str:
            # Gemma often lacks a dedicated system role — fold system into user text.
            user_text = user
            if system_message:
                user_text = f"{system_message.strip()}\n\n{user}"

            url = f"{_GOOGLE_API_BASE}/models/{model}:generateContent?key={key}"
            payload = {
                "contents": [
                    {
                        "role": "user",
                        "parts": [{"text": user_text}],
                    }
                ],
                "generationConfig": {
                    "temperature": temp,
                    "maxOutputTokens": max_tokens,
                },
            }
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=120) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                body = exc.read().decode("utf-8", errors="replace")[:800]
                raise RuntimeError(
                    f"Google generateContent HTTP {exc.code} model={model}: {body}"
                ) from exc

            cands = data.get("candidates") or []
            if not cands:
                raise RuntimeError(
                    f"Google generateContent empty candidates model={model} "
                    f"keys={list(data.keys())}"
                )
            parts = ((cands[0].get("content") or {}).get("parts") or [])
            text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
            return text.strip()

        text = await asyncio.to_thread(_call)
        return LLMResponse(text=text)


# Backward-compat alias — code that imports GroqLLMProvider still works
GroqLLMProvider = OpenRouterLLMProvider

AnyLLMProvider = Union[OpenRouterLLMProvider, XaiGrokLLMProvider, GoogleGemmaLLMProvider]


def get_llm_provider(provider: Optional[LLMProvider] = None) -> AnyLLMProvider:
    """Return the active LLM provider (OpenRouter, Google/Gemma, or xAI/Grok)."""
    preferred = (provider.value if provider else None) or os.environ.get(
        "DEFAULT_LLM_PROVIDER", ""
    ).strip().lower()

    openrouter = OpenRouterLLMProvider()
    google = GoogleGemmaLLMProvider()
    xai = XaiGrokLLMProvider()

    if preferred in {"google", "gemma", "gemini"}:
        return google
    if preferred in {"xai", "grok"}:
        return xai
    if preferred in {"openrouter", "groq", "cohere", "openai"}:
        return openrouter

    # Auto: OpenRouter if keyed, else Google/Gemma, else xAI/Grok.
    # Explicit: no silent mid-call 429 swap — callers see provider failures.
    if openrouter.is_available():
        return openrouter
    if google.is_available():
        return google
    if xai.is_available():
        return xai
    return openrouter
