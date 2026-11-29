#!/usr/bin/env python3
"""One-line OpenRouter smoke check. Reads OPENROUTER_API_KEY. Never prints the key."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def _load_dotenv() -> None:
    env_path = Path(__file__).resolve().parents[1] / ".env"
    if not env_path.is_file():
        return
    for raw in env_path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        k, v = k.strip(), v.strip().strip("'").strip('"')
        if k and k not in os.environ:
            os.environ[k] = v


def main() -> int:
    _load_dotenv()
    key = (os.environ.get("OPENROUTER_API_KEY") or "").strip()
    if not key:
        print("FAIL: OPENROUTER_API_KEY missing")
        return 1
    if not key.startswith("sk-or-"):
        print("FAIL: unexpected key prefix (expected sk-or-)")
        return 1

    try:
        from openai import OpenAI
    except ImportError:
        print("FAIL: openai package not installed")
        return 1

    model = os.environ.get(
        "OPENROUTER_MODEL", "baidu/ernie-5.5-flash-preview:free"
    )
    client = OpenAI(api_key=key, base_url="https://openrouter.ai/api/v1")
    # Reasoning free models (ERNIE) spend completion budget on reasoning_tokens;
    # keep max_tokens high enough that content is not starved to empty.
    try:
        r = client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "user",
                    "content": (
                        "How many r's are in the word 'strawberry'? "
                        "Reply with the number and the word OK."
                    ),
                }
            ],
            max_tokens=256,
            temperature=0,
            extra_headers={
                "HTTP-Referer": "https://longivity.app",
                "X-Title": "Longivity OpenRouter Smoke",
            },
        )
        text = (r.choices[0].message.content or "").strip()
        finish = r.choices[0].finish_reason
    except Exception as exc:  # noqa: BLE001 — smoke must surface API errors
        print(f"FAIL: {type(exc).__name__}: {exc}")
        return 1

    upper = text.upper()
    if "OK" in upper or "3" in text:
        print(f"OK: openrouter smoke pass model={model} finish={finish} chars={len(text)}")
        return 0
    print(f"FAIL: unexpected reply finish={finish} ({len(text)} chars)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
