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
