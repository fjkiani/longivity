"""Wave 8: multimodal precision endpoints + patient cancer-risk evidence."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from longivity.app import app

BASE = "/api/v1/longevity"


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


class TestMultimodalPrecisionEndpoints:
    def test_cardiovascular_risk_success_and_pct(self, client: TestClient):
        resp = client.post(
            f"{BASE}/cardiovascular_risk",
            json={
                "age": 55,
                "sex": "M",
                "race": "white",
                "biomarkers": {
                    "total_cholesterol": 210.0,
                    "hdl_cholesterol": 45.0,
                    "systolic_bp": 122.0,
                },
                "bp_treatment": False,
                "diabetes": False,
                "smoker": False,
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "SUCCESS"
        assert "ten_year_ascvd_risk_pct" in data
        assert 0.0 <= float(data["ten_year_ascvd_risk_pct"]) <= 100.0

    def test_epigenetic_clock_ok_and_pace(self, client: TestClient):
        resp = client.post(
            f"{BASE}/epigenetic_clock",
            json={
                "clock_values": {"grimAge": 65.0, "dunedinPACE": 1.12},
                "chronological_age": 55,
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "ok"
        assert data.get("overall_pace_interpretation") in ("FAST", "NORMAL", "SLOW")
        assert "clock_results" in data

    def test_wearable_integration_success_and_scored_metrics(self, client: TestClient):
        resp = client.post(
            f"{BASE}/wearable_integration",
            json={
                "wearable_data": {
                    "hrv_rmssd": 65,
                    "vo2max": 48,
                    "deep_sleep_pct": 22,
                    "daily_steps": 12000,
                    "resting_heart_rate": 52,
                }
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "SUCCESS"
        assert isinstance(data.get("scored_metrics"), dict)
        assert len(data["scored_metrics"]) >= 1


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave8_evidence.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "true")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.db.models import Base
    from longivity.services.demo_seed import seed_demo_data

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data(reset=True, compute_intelligence=False)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            yield ac


@pytest.mark.asyncio
async def test_cancer_risk_get_200_valid_json(demo_client):
    login = await demo_client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    assert token
    headers = {"Authorization": f"Bearer {token}"}

    patients = await demo_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1
    patient_id = str(items[0].get("id") or "")

    cancer = await demo_client.get(
        f"/api/v1/patients/{patient_id}/evidence/cancer-risk",
        headers=headers,
    )
    assert cancer.status_code == 200, cancer.text
    data = cancer.json()
    assert isinstance(data, dict)
    assert "overall_risk_tier" in data
    assert data["overall_risk_tier"] in ("UNKNOWN", "LOW", "MODERATE", "HIGH")
