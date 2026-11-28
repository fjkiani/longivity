"""Wave 14: intelligence_cache invalidates on assessment_run (and related events)."""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock

from longivity.services.patient_intelligence_service import (
    _is_cache_valid,
    CACHE_INVALIDATION_EVENT_TYPES,
)


def _patient(computed_at: datetime, cache=None):
    p = MagicMock()
    p.intelligence_cache = cache if cache is not None else {"ok": True}
    p.intelligence_computed_at = computed_at
    return p


def test_assessment_run_after_compute_invalidates_cache():
    now = datetime.now(timezone.utc)
    computed = now - timedelta(hours=2)
    patient = _patient(computed)
    timeline = [
        {
            "event_type": "assessment_run",
            "event_at": (computed + timedelta(hours=1)).isoformat(),
            "payload": {},
            "source": "system",
        }
    ]
    assert _is_cache_valid(patient, timeline) is False


def test_panel_uploaded_after_compute_invalidates_cache():
    now = datetime.now(timezone.utc)
    computed = now - timedelta(hours=2)
    patient = _patient(computed)
    timeline = [
        {
            "event_type": "panel_uploaded",
            "event_at": (computed + timedelta(minutes=30)).isoformat(),
            "payload": {},
            "source": "system",
        }
    ]
    assert _is_cache_valid(patient, timeline) is False


def test_stale_events_before_compute_keep_cache_valid():
    now = datetime.now(timezone.utc)
    computed = now - timedelta(hours=1)
    patient = _patient(computed)
    timeline = [
        {
            "event_type": "assessment_run",
            "event_at": (computed - timedelta(days=1)).isoformat(),
            "payload": {},
            "source": "system",
        },
        {
            "event_type": "panel_uploaded",
            "event_at": (computed - timedelta(hours=3)).isoformat(),
            "payload": {},
            "source": "system",
        },
    ]
    assert _is_cache_valid(patient, timeline) is True


def test_cache_invalidation_event_types_cover_wave14():
    required = {
        "panel_uploaded",
        "panel_created_manual",
        "assessment_run",
        "test_order_generated",
        "test_order_approved",
        "medications_updated",
    }
    assert required.issubset(CACHE_INVALIDATION_EVENT_TYPES)
