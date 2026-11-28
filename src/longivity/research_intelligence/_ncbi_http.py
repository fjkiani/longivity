"""
Process-wide NCBI E-utilities rate limiter + retrying GET.

Shared by EnhancedPubMedPortal and DeepPubMedParser so concurrent portal
instances cannot stampede NCBI into HTTP 429.
"""
from __future__ import annotations

import asyncio
import logging
import random
import time
from typing import Dict, Optional

import httpx

logger = logging.getLogger(__name__)

# Process-wide last request timestamp (monotonic seconds)
_LAST_REQUEST_AT: float = 0.0

# Per-event-loop locks (asyncio.Lock is loop-bound)
_LOOP_LOCKS: Dict[int, asyncio.Lock] = {}

_RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def _min_interval(has_api_key: bool) -> float:
    # Slightly conservative vs NCBI published 3 rps / 10 rps
    return 0.12 if has_api_key else 0.42


def _loop_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    key = id(loop)
    lock = _LOOP_LOCKS.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _LOOP_LOCKS[key] = lock
    return lock


async def throttle(has_api_key: bool = False) -> None:
    """Block until the process-wide NCBI rate window allows another request."""
    global _LAST_REQUEST_AT
    interval = _min_interval(has_api_key)
    async with _loop_lock():
        now = time.monotonic()
        wait = interval - (now - _LAST_REQUEST_AT)
        if wait > 0:
            await asyncio.sleep(wait)
        _LAST_REQUEST_AT = time.monotonic()


def _retry_after_seconds(resp: httpx.Response, attempt: int) -> float:
    header = resp.headers.get("Retry-After")
    if header:
        try:
            return max(0.0, float(header))
        except (TypeError, ValueError):
            pass
    return 1.0 * (2 ** attempt) + random.uniform(0.0, 0.25)


async def ncbi_get(
    client: httpx.AsyncClient,
    url: str,
    params: dict,
    has_api_key: bool = False,
    max_retries: int = 4,
) -> httpx.Response:
    """
    Throttled GET against NCBI E-utilities with retries on 429/5xx and transport errors.
    """
    last_exc: Optional[BaseException] = None
    for attempt in range(max_retries + 1):
        await throttle(has_api_key=has_api_key)
        try:
            resp = await client.get(url, params=params)
            if resp.status_code in _RETRYABLE_STATUS and attempt < max_retries:
                delay = _retry_after_seconds(resp, attempt)
                logger.warning(
                    "NCBI HTTP %s on %s — retry %s/%s after %.2fs",
                    resp.status_code,
                    url,
                    attempt + 1,
                    max_retries,
                    delay,
                )
                await asyncio.sleep(delay)
                continue
            resp.raise_for_status()
            return resp
        except (httpx.TransportError, httpx.TimeoutException) as e:
            last_exc = e
            if attempt >= max_retries:
                raise
            delay = 1.0 * (2 ** attempt) + random.uniform(0.0, 0.25)
            logger.warning(
                "NCBI transport error on %s (%s) — retry %s/%s after %.2fs",
                url,
                e,
                attempt + 1,
                max_retries,
                delay,
            )
            await asyncio.sleep(delay)
        except httpx.HTTPStatusError:
            raise

    if last_exc:
        raise last_exc
    raise RuntimeError(f"NCBI GET failed after {max_retries} retries: {url}")
