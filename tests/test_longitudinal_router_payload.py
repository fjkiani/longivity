"""Wave 14: longitudinal router must wrap panels so biomarker_deltas are non-empty."""
from __future__ import annotations

from longivity.services.longitudinal_service import compute_longitudinal_delta


def test_wrapped_panel_payload_yields_biomarker_deltas():
    """Mirrors assessment.get_patient_longitudinal wrap shape (biomarkers + drawn_at)."""
    prior = {
        "biomarkers": {"albumin": 4.5, "crp": 0.8, "glucose_mg_dl": 95.0},
        "phenoage_estimate": 42.0,
        "timestamp": "2025-01-10T08:00:00+00:00",
        "date": "2025-01-10T08:00:00+00:00",
    }
    current = {
        "biomarkers": {"albumin": 3.9, "crp": 2.4, "glucose_mg_dl": 110.0},
        "phenoage_estimate": 48.5,
        "timestamp": "2025-07-10T08:00:00+00:00",
        "date": "2025-07-10T08:00:00+00:00",
    }
    delta = compute_longitudinal_delta(current, prior)
    assert delta["status"] == "SUCCESS"
    assert len(delta["biomarker_deltas"]) >= 2
    keys = {b["biomarker"] for b in delta["biomarker_deltas"]}
    assert "albumin" in keys
    assert "crp" in keys
    assert delta["phenoage_delta"] is not None
    assert delta["phenoage_delta"]["delta"] == 6.5


def test_flat_biomarkers_without_wrap_yields_empty_deltas():
    """Before fix: router passed flat marker dicts → empty biomarker_deltas."""
    prior_flat = {"albumin": 4.5, "crp": 0.8}
    current_flat = {"albumin": 3.9, "crp": 2.4}
    delta = compute_longitudinal_delta(current_flat, prior_flat)
    assert delta["biomarker_deltas"] == []
