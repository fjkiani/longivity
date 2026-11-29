#!/usr/bin/env python3
"""One-line Google Gemma/Gemini smoke check. Never prints the API key."""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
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
    key = (
        os.environ.get("GOOGLE_API_KEY", "").strip()
        or os.environ.get("GEMINI_API_KEY", "").strip()
    )
    if not key:
        print("FAIL: GOOGLE_API_KEY / GEMINI_API_KEY missing")
        return 1

    model = (
        os.environ.get("GOOGLE_MODEL", "").strip()
        or os.environ.get("GEMINI_MODEL", "").strip()
        or "gemma-4-31b-it"
    )
    if model.startswith("models/"):
        model = model[len("models/") :]

    url = (
        "https://generativelanguage.googleapis.com/v1beta/"
        f"models/{model}:generateContent?key={key}"
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            "How many r's are in the word strawberry? "
                            "End your reply with the token GEMMA_OK."
                        )
                    }
                ],
            }
        ],
        "generationConfig": {"temperature": 0, "maxOutputTokens": 512},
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
        body = exc.read().decode("utf-8", errors="replace")[:400]
        print(f"FAIL: HTTP {exc.code} model={model} {body}")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL: {type(exc).__name__}: {exc}")
        return 1

    cands = data.get("candidates") or []
    if not cands:
        print(f"FAIL: empty candidates model={model}")
        return 1
    parts = ((cands[0].get("content") or {}).get("parts") or [])
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    finish = cands[0].get("finishReason")
    upper = text.upper()
    if "GEMMA_OK" in upper or ("3" in text and "OK" in upper):
        print(
            f"OK: google_gemma smoke pass model={model} "
            f"finish={finish} chars={len(text)}"
        )
        return 0
    print(f"FAIL: unexpected reply model={model} finish={finish} ({len(text)} chars)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
