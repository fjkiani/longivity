"""Proof Gate 2: ASGI app with SQLite fallback + auto-seed demo (no Postgres)."""
from __future__ import annotations

import os

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def client(tmp_path, monkeypatch):
    db_path = tmp_path / "longevity_runtime.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "true")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.db.models import Base
    from longivity.app import app
    from longivity.services.demo_seed import seed_demo_data

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data(reset=True, compute_intelligence=True)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            yield ac


@pytest.mark.asyncio
async def test_demo_status_login_patients_clinic_intelligence(client):
    r = await client.get("/api/v1/demo/status")
    assert r.status_code == 200, r.text
    status = r.json()
    assert status.get("seeded") is True
    assert status.get("patient_count", 0) >= 5

    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token") or login.json().get("token")
    assert token
    headers = {"Authorization": f"Bearer {token}"}

    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 5

    intel = await client.get("/api/v1/clinic/intelligence", headers=headers)
    assert intel.status_code == 200, intel.text
    intel_body = intel.json()
    patients_intel = (
        intel_body.get("patients")
        or intel_body.get("items")
        or intel_body.get("results")
        or (intel_body if isinstance(intel_body, list) else [])
    )
    assert isinstance(patients_intel, list) and len(patients_intel) >= 1
    # Seed writes panel_uploaded events + intelligence — must not be all-NEW
    # with order_baseline_panel CTA when real panels exist.
    not_all_new = any(
        (p.get("current_state") or "") != "NEW"
        or int((p.get("timeline_summary") or {}).get("panel_count") or 0) >= 1
        for p in patients_intel
    )
    assert not_all_new, f"expected seeded patients to leave NEW / have panels: {patients_intel[:2]}"
    for p in patients_intel:
        panel_count = int((p.get("timeline_summary") or {}).get("panel_count") or 0)
        next_action = p.get("next_action") or {}
        if panel_count >= 1:
            # Live bug: panels present but state stayed NEW with "Upload First Lab Panel".
            # (order_baseline_panel type is also reused for "Complete Baseline Panel" when
            # coverage < 80% — that is valid; the NEW / upload-first CTA is not.)
            assert (p.get("current_state") or "") != "NEW", (
                f"patient with panels must not stay NEW: {p.get('patient_id')}"
            )
            assert next_action.get("label") != "Upload First Lab Panel", (
                f"patient with panels must not CTA Upload First Lab Panel: {p.get('patient_id')}"
            )
            assert not (
                next_action.get("type") == "order_baseline_panel"
                and next_action.get("label") == "Upload First Lab Panel"
            )


@pytest.mark.asyncio
async def test_nof1_berberine_phases_reachable(client):
    """N-of-1 API must expose phases at top-level or design.phases (len >= 4, 20 weeks)."""
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    assert token
    headers = {"Authorization": f"Bearer {token}"}

    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1
    patient_id = str(items[0].get("id") or "")

    nof1 = await client.get(
        f"/api/v1/patients/{patient_id}/nof1/berberine",
        headers=headers,
    )
    assert nof1.status_code == 200, nof1.text
    protocol = nof1.json()
    phases = protocol.get("phases") or (protocol.get("design") or {}).get("phases") or []
    total_weeks = protocol.get("total_duration_weeks") or (protocol.get("design") or {}).get(
        "total_duration_weeks"
    )
    assert len(phases) >= 4, f"expected >=4 phases, got {len(phases)}: {protocol.keys()}"
    assert total_weeks == 20, f"expected 20 weeks, got {total_weeks}"


@pytest.mark.asyncio
async def test_demo_reset_twice_sqlite_no_fk_integrity_error(client):
    """
    LIVE BUG: POST /demo/reset on SQLite failed with
    NOT NULL constraint failed: biomarker_panels.patient_id
    because delete(patient) nulls FKs without cascading children.
    """
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    headers = {
        "Authorization": f"Bearer {token}",
        "X-Demo-Reset-Key": "longivity-demo-reset-2026",
    }

    for i in range(2):
        reset = await client.post("/api/v1/demo/reset", headers=headers)
        assert reset.status_code == 200, f"reset #{i+1}: {reset.text}"
        body = reset.json()
        assert body.get("success") is True, body

    intel = await client.get("/api/v1/clinic/intelligence", headers=headers)
    assert intel.status_code == 200, intel.text
    pts = (intel.json().get("patients") or [])
    assert len(pts) >= 1
    assert any((p.get("current_state") or "") != "NEW" for p in pts), pts[:2]


@pytest.mark.asyncio
async def test_dead_postgres_falls_back_to_sqlite_and_autoseeds(tmp_path, monkeypatch):
    """
    Real Render failure mode: unreachable Postgres DATABASE_URL at cold boot
    must fall back to SQLite and auto-seed via lifespan (no manual create_all/seed).
    """
    fallback = tmp_path / "auto_fallback.db"
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+asyncpg://dead:dead@127.0.0.1:59999/dead",
    )
    monkeypatch.setenv("SQLITE_FALLBACK_URL", f"sqlite+aiosqlite:///{fallback}")
    monkeypatch.setenv("AUTO_SEED_DEMO", "true")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    # Point module at the dead Postgres URL — lifespan must swap to SQLite
    dbmod.configure_engine(os.environ["DATABASE_URL"])

    # Fresh import of app after env is set
    from longivity.app import app

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        async with app.router.lifespan_context(app):
            health = await client.get("/api/v1/longevity/healthz/db")
            assert health.status_code == 200, health.text
            h = health.json()
            assert h.get("db") == "ok"
            assert "sqlite" in str(h.get("url_scheme", "")).lower()

            status = await client.get("/api/v1/demo/status")
            assert status.status_code == 200, status.text
            body = status.json()
            assert body.get("seeded") is True
            assert body.get("patient_count", 0) >= 5
            assert body.get("clinic") == "Longevity Demo Clinic"

            login = await client.post(
                "/api/v1/auth/login",
                json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
            )
            assert login.status_code == 200, login.text
            token = login.json().get("access_token")
            assert token

            patients = await client.get(
                "/api/v1/patients",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert patients.status_code == 200, patients.text
            plist = patients.json()
            items = plist if isinstance(plist, list) else plist.get("patients") or plist.get("items") or []
            assert len(items) >= 5


@pytest.mark.asyncio
async def test_evidence_endpoints_accept_uuid_patient_id(client, monkeypatch):
    """
    LIVE BUG 1 regression: Patient.id is UUID string — evidence routes must not
    declare patient_id: int (that caused 422 int_parsing on Render).
    """
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    assert token
    headers = {"Authorization": f"Bearer {token}"}

    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1
    patient_id = str(items[0].get("id") or "")
    assert "-" in patient_id, f"expected UUID patient id, got {patient_id!r}"

    # Stub evidence service so this ASGI regression stays offline-fast
    class _StubEvidence:
        async def get_compound_evidence(self, **kwargs):
            return {
                "compound": kwargs.get("compound_id"),
                "hallmark": kwargs.get("hallmark"),
                "summary": "Live PubMed retrieval returned 3 papers. PMID 39123456 (2024): stub.",
                "papers": [{"pmid": "39123456", "title": "stub"}],
                "confidence": 0.5,
                "evidence_tier": "TIER_2_MODERATE",
                "fallback": False,
            }

        async def get_hallmark_narrative(self, **kwargs):
            return {
                "hallmark": kwargs.get("hallmark"),
                "headline": "Nutrient sensing",
                "narrative": "stub narrative for ASGI uuid regression",
                "key_biomarkers": [],
                "citations": ["39123456"],
                "evidence_tier": "TIER_2_MODERATE",
                "cached": False,
            }

        async def get_cancer_risk_summary(self, **kwargs):
            return {
                "overall_risk_tier": "LOW",
                "genomic_instability_score": 0.1,
                "inflammatory_burden_score": 0.2,
                "synthesis": "stub",
                "recommended_surveillance": [],
                "citations": [],
                "evidence_tier": "TIER_3_PRELIMINARY",
            }

    import longivity.routers.evidence as evidence_router

    monkeypatch.setattr(evidence_router, "get_evidence_service", lambda: _StubEvidence())

    compound = await client.get(
        f"/api/v1/patients/{patient_id}/evidence/compound/berberine"
        "?hallmark=nutrient_sensing",
        headers=headers,
    )
    assert compound.status_code == 200, compound.text
    assert compound.json().get("fallback") is False

    hallmark = await client.get(
        f"/api/v1/patients/{patient_id}/evidence/hallmark/nutrient_sensing",
        headers=headers,
    )
    assert hallmark.status_code == 200, hallmark.text

    cancer = await client.get(
        f"/api/v1/patients/{patient_id}/evidence/cancer-risk",
        headers=headers,
    )
    assert cancer.status_code == 200, cancer.text
    # No DNA panel → UNKNOWN message path still returns 200 with UUID
    assert cancer.json().get("overall_risk_tier") in ("UNKNOWN", "LOW", "MODERATE", "HIGH")
