"""Wave 13: panel DELETE 204 + intelligence next-action CTA shape."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave13_panel_delete.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "true")
    monkeypatch.setenv("ENV", "development")
    monkeypatch.setenv("DEMO_RESET_KEY", "longivity-demo-reset-2026")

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


async def _patient_with_panel(
    client: AsyncClient, headers: dict[str, str]
) -> tuple[str, str]:
    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1

    for p in items:
        pid = str(p.get("id") or "")
        panels = await client.get(f"/api/v1/patients/{pid}/panels", headers=headers)
        assert panels.status_code == 200, panels.text
        plist = panels.json()
        if isinstance(plist, dict):
            plist = plist.get("panels") or plist.get("items") or []
        if plist:
            return pid, str(plist[0].get("id") or "")

    # Fallback: create a minimal panel on the first patient
    pid = str(items[0].get("id") or "")
    created = await client.post(
        f"/api/v1/patients/{pid}/panels",
        headers=headers,
        json={
            "drawn_at": "2026-01-15T00:00:00Z",
            "source": "manual",
            "lab_name": "Wave13 Test",
            "values": [
                {
                    "marker_key": "albumin",
                    "marker_display": "Albumin",
                    "value": 4.5,
                    "unit": "g/dL",
                    "ref_low": 3.5,
                    "ref_high": 5.0,
                    "flag": None,
                }
            ],
        },
    )
    assert created.status_code in (200, 201), created.text
    return pid, str(created.json().get("id") or "")


@pytest.mark.asyncio
async def test_panel_delete_returns_204_and_removes_panel(client):
    headers = await _auth_headers(client)
    patient_id, panel_id = await _patient_with_panel(client, headers)
    assert patient_id and panel_id

    before = await client.get(f"/api/v1/patients/{patient_id}/panels", headers=headers)
    assert before.status_code == 200, before.text
    before_ids = {
        str(p.get("id"))
        for p in (before.json() if isinstance(before.json(), list) else [])
    }
    assert panel_id in before_ids

    delete = await client.delete(
        f"/api/v1/patients/{patient_id}/panels/{panel_id}",
        headers=headers,
    )
    assert delete.status_code == 204, delete.text
    assert delete.content in (b"", b"null") or delete.text in ("", "null")

    after = await client.get(f"/api/v1/patients/{patient_id}/panels", headers=headers)
    assert after.status_code == 200, after.text
    after_list = after.json() if isinstance(after.json(), list) else []
    after_ids = {str(p.get("id")) for p in after_list}
    assert panel_id not in after_ids

    gone = await client.delete(
        f"/api/v1/patients/{patient_id}/panels/{panel_id}",
        headers=headers,
    )
    assert gone.status_code == 404, gone.text


@pytest.mark.asyncio
async def test_intelligence_next_action_cta_shape(client):
    headers = await _auth_headers(client)
    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or []
    assert len(items) >= 1
    patient_id = str(items[0].get("id") or "")

    intel = await client.get(
        f"/api/v1/patients/{patient_id}/intelligence",
        headers=headers,
    )
    assert intel.status_code == 200, intel.text
    data = intel.json()
    assert "next_action" in data
    action = data.get("next_action")
    if action is None:
        pytest.skip("No next_action scored for seeded patient")
    assert isinstance(action, dict)
    assert "label" in action
    assert "cta_url" in action or "cta_label" in action
    if action.get("cta_url"):
        assert isinstance(action["cta_url"], str)
        assert action["cta_url"].startswith("/")
    if action.get("cta_label"):
        assert isinstance(action["cta_label"], str)
        assert len(action["cta_label"]) > 0
