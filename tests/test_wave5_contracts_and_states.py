"""Wave 5 — assessment UI contracts, bare glucose, longitudinal, demo states, benchmarks."""
from __future__ import annotations

import os
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient


FULL_PANEL = {
    "albumin": 3.8,
    "creatinine": 1.1,
    "glucose": 108,
    "crp": 4.5,
    "lymphocyte_percent": 18,
    "mcv": 95,
    "rdw": 15.5,
    "alkaline_phosphatase": 105,
    "wbc": 9.0,
}


def test_demo_assessment_ui_compat_keys():
    from longivity.routers.assessment import (
        DEFAULT_COMPOUND_CANDIDATES,
        _enrich_assessment_ui_compat,
    )
    from longivity.services.longevity_phenoage_level0 import run_longevity_assessment_level0

    payload = {
        "age": 58,
        "chronological_age": 58,
        "biomarkers": FULL_PANEL,
        "compound_queries": list(DEFAULT_COMPOUND_CANDIDATES),
    }
    result = _enrich_assessment_ui_compat(run_longevity_assessment_level0(payload))

    pr = result["phenoage_result"]
    assert pr.get("estimate") is not None
    assert pr.get("phenoage_estimate") is not None
    assert pr.get("accel_tier")
    assert pr.get("accel_tier_label")

    hr = result["hallmark_result"]
    assert hr["hallmarks_activated"]
    assert isinstance(hr["hallmark_scores"], dict)

    compounds = result["compound_recommendations"]
    assert compounds
    for c in compounds:
        assert c.get("compound_id")
        assert c.get("relevance_score") is not None


def test_bare_glucose_completes_phenoage_panel():
    from longivity.services.longevity_phenoage_level0 import run_longevity_assessment_level0

    result = run_longevity_assessment_level0(
        {"age": 58, "biomarkers": FULL_PANEL}
    )
    pa = result["phenoage_analysis"]
    assert pa["components_available"] == 9
    assert pa["phenoage_estimate"] is not None


def test_enrich_applied_when_compound_queries_omitted_on_demo_payload():
    from longivity.routers.assessment import DEFAULT_COMPOUND_CANDIDATES, _enrich_assessment_ui_compat
    from longivity.services.longevity_phenoage_level0 import run_longevity_assessment_level0

    payload = {"age": 58, "biomarkers": FULL_PANEL}
    assert "compound_queries" not in payload
    # Mimic demo_assessment defaulting
    payload = dict(payload)
    payload["compound_queries"] = list(DEFAULT_COMPOUND_CANDIDATES)
    result = _enrich_assessment_ui_compat(run_longevity_assessment_level0(payload))
    assert result["compound_recommendations"]
    assert all(c.get("compound_id") and c.get("relevance_score") is not None for c in result["compound_recommendations"])


@pytest.mark.asyncio
async def test_longitudinal_non_null_phenoage_estimate(tmp_path, monkeypatch):
    db_path = tmp_path / "wave5_longitudinal.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.app import app
    from longivity.db.models import Base
    from longivity.core.security import hash_password
    from longivity.db.models import Clinic, ClinicUser, Patient, BiomarkerPanel, PanelValue
    from datetime import datetime, timezone

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with dbmod.AsyncSessionLocal() as db:
        clinic = Clinic(name="Wave5 Clinic")
        db.add(clinic)
        await db.flush()
        user = ClinicUser(
            clinic_id=clinic.id,
            email="wave5@test.ai",
            hashed_password=hash_password("testpass"),
            full_name="Wave5",
            role="admin",
        )
        db.add(user)
        await db.flush()
        patient = Patient(
            clinic_id=clinic.id,
            first_name="Longi",
            last_name="Tudinal",
            date_of_birth="1967-01-15",
            sex="male",
            mrn="W5-LONG",
        )
        db.add(patient)
        await db.flush()

        markers = [
            ("albumin", 4.0),
            ("creatinine", 1.0),
            ("glucose_mg_dl", 110.0),
            ("crp", 3.0),
            ("lymphocyte_percent", 22.0),
            ("mcv", 92.0),
            ("rdw", 14.8),
            ("alkaline_phosphatase", 85.0),
            ("wbc", 8.0),
        ]
        for drawn in ("2025-01-10T08:00:00+00:00", "2025-07-10T08:00:00+00:00"):
            panel = BiomarkerPanel(
                patient_id=patient.id,
                drawn_at=datetime.fromisoformat(drawn),
                source="manual",
                lab_name="TestLab",
            )
            db.add(panel)
            await db.flush()
            for key, val in markers:
                db.add(
                    PanelValue(
                        panel_id=panel.id,
                        marker_key=key,
                        marker_display=key,
                        value=val,
                        unit=None,
                    )
                )
        await db.commit()
        patient_id = patient.id

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        async with app.router.lifespan_context(app):
            login = await client.post(
                "/api/v1/auth/login",
                json={"email": "wave5@test.ai", "password": "testpass"},
            )
            assert login.status_code == 200, login.text
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            longi = await client.get(
                f"/api/v1/patients/{patient_id}/longitudinal",
                headers=headers,
            )
            assert longi.status_code == 200, longi.text
            body = longi.json()
            traj = body.get("phenoage_trajectory") or []
            assert len(traj) >= 2
            for point in traj:
                assert point.get("phenoage_estimate") is not None, point


@pytest.mark.asyncio
async def test_demo_seed_state_distribution_at_least_four(tmp_path, monkeypatch):
    db_path = tmp_path / "wave5_states.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.app import app
    from longivity.db.models import Base
    from longivity.services.demo_seed import seed_demo_data

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with dbmod.AsyncSessionLocal() as db:
        await seed_demo_data(reset=True, compute_intelligence=True, db=db)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        async with app.router.lifespan_context(app):
            login = await client.post(
                "/api/v1/auth/login",
                json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
            )
            assert login.status_code == 200, login.text
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            intel = await client.get("/api/v1/clinic/intelligence", headers=headers)
            assert intel.status_code == 200, intel.text
            body = intel.json()
            dist = body.get("state_distribution") or {}
            assert len(dist) >= 4, dist


@pytest.mark.asyncio
async def test_benchmark_cohorts_and_evals_fallback(monkeypatch):
    from longivity.routers import benchmark as bench

    missing = Path("/tmp/wave5_missing_tests_dir_does_not_exist")
    monkeypatch.setattr(bench, "TESTS_DIR", missing)

    from longivity.app import app

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cohorts = await client.get("/api/v1/longevity/benchmark/cohorts")
        assert cohorts.status_code == 200, cohorts.text
        cbody = cohorts.json()
        assert cbody.get("patients")
        assert cbody.get("total_assertions", 0) > 0

        evals = await client.get("/api/v1/longevity/benchmark/evals")
        assert evals.status_code == 200, evals.text
        ebody = evals.json()
        assert ebody.get("api_eval")
        assert ebody["api_eval"].get("total_tests", 0) > 0
