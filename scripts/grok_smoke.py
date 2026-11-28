#!/usr/bin/env python3
"""One-line xAI/Grok smoke check. Reads XAI_API_KEY or GROK_API_KEY. Never prints the key."""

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
    key = (os.environ.get("XAI_API_KEY") or os.environ.get("GROK_API_KEY") or "").strip()
    if not key:
        print("FAIL: XAI_API_KEY/GROK_API_KEY missing")
        return 1
    if not key.startswith("grok_") and not key.startswith("xai-"):
        print("FAIL: unexpected key prefix (expected grok_ or xai-)")
        return 1

    try:
        from openai import OpenAI
    except ImportError:
        print("FAIL: openai package not installed")
        return 1

    model = os.environ.get("XAI_MODEL", "grok-3-mini")
    client = OpenAI(api_key=key, base_url="https://api.x.ai/v1")
    try:
        r = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "Reply with exactly: OK"}],
            max_tokens=16,
            temperature=0,
        )
        text = (r.choices[0].message.content or "").strip()
    except Exception as exc:  # noqa: BLE001 — smoke must surface API errors
        print(f"FAIL: {type(exc).__name__}: {exc}")
        return 1

    if "OK" in text.upper():
        print(f"OK: grok smoke pass model={model}")
        return 0
    print(f"FAIL: unexpected reply ({len(text)} chars)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
