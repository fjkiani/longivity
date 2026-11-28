"""Proof Gate 2: ASGI app with SQLite fallback + auto-seed demo (no Postgres)."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def client(tmp_path, monkeypatch):
    db_path = tmp_path / "longevity_runtime.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "true")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.db.models import Base
    from longivity.app import app
    from longivity.services.demo_seed import seed_demo_data

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data(reset=True, compute_intelligence=False)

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
