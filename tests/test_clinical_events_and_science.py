"""Wave 11: clinical event write APIs + science/trust benchmark."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def client(tmp_path, monkeypatch):
    db_path = tmp_path / "clinical_events.db"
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


async def _auth_headers(client: AsyncClient) -> dict[str, str]:
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    assert token
    return {"Authorization": f"Bearer {token}"}


async def _first_patient_id(client: AsyncClient, headers: dict[str, str]) -> str:
    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1
    return str(items[0].get("id") or "")


@pytest.mark.asyncio
async def test_post_note_appears_on_timeline(client):
    headers = await _auth_headers(client)
    patient_id = await _first_patient_id(client, headers)
    note_text = "Wave11 clinician note — follow-up in 4 weeks."

    post = await client.post(
        f"/api/v1/patients/{patient_id}/timeline/notes",
        headers=headers,
        json={"note_text": note_text},
    )
    assert post.status_code == 200, post.text
    body = post.json()
    assert body.get("ok") is True
    assert body.get("event", {}).get("event_type") == "clinician_note"

    timeline = await client.get(
        f"/api/v1/patients/{patient_id}/timeline",
        headers=headers,
    )
    assert timeline.status_code == 200, timeline.text
    events = timeline.json().get("events") or []
    notes = [e for e in events if e.get("event_type") == "clinician_note"]
    assert any(
        (e.get("payload") or {}).get("note_text") == note_text
        or note_text in (e.get("summary") or "")
        for e in notes
    ), events[:5]


@pytest.mark.asyncio
async def test_compound_start_and_intelligence_force_refresh(client):
    headers = await _auth_headers(client)
    patient_id = await _first_patient_id(client, headers)

    start = await client.post(
        f"/api/v1/patients/{patient_id}/compounds/start",
        headers=headers,
        json={"compound_id": "berberine", "dose": "500mg BID"},
    )
    assert start.status_code == 200, start.text
    start_body = start.json()
    assert start_body.get("ok") is True
    assert start_body.get("event", {}).get("event_type") == "compound_started"

    intel = await client.get(
        f"/api/v1/patients/{patient_id}/intelligence",
        headers=headers,
        params={"force_refresh": "true"},
    )
    assert intel.status_code == 200, intel.text
    intel_body = intel.json()
    assert intel_body.get("current_state") or intel_body.get("state")
    assert "current_state" in intel_body

    timeline = await client.get(
        f"/api/v1/patients/{patient_id}/timeline",
        headers=headers,
    )
    assert timeline.status_code == 200, timeline.text
    events = timeline.json().get("events") or []
    started = [
        e
        for e in events
        if e.get("event_type") == "compound_started"
        and (e.get("payload") or {}).get("compound_id") == "berberine"
    ]
    assert started, events[:8]


@pytest.mark.asyncio
async def test_benchmark_trust_anchors(client):
    trust = await client.get("/api/v1/longevity/benchmark/trust")
    assert trust.status_code == 200, trust.text
    body = trust.json()
    assert body.get("total_anchors", 0) > 0
    by_type = body.get("by_type")
    assert isinstance(by_type, dict) and len(by_type) >= 1
