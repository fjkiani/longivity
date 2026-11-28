"""Wave 12: soft-delete patient, demo reset key, agent assess structure."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def client(tmp_path, monkeypatch):
    db_path = tmp_path / "clinic_ops_wave12.db"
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


async def _first_patient_id(client: AsyncClient, headers: dict[str, str]) -> str:
    patients = await client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    body = patients.json()
    items = body if isinstance(body, list) else body.get("patients") or body.get("items") or []
    assert len(items) >= 1
    return str(items[0].get("id") or "")


@pytest.mark.asyncio
async def test_soft_delete_returns_204_then_inactive_404(client):
    headers = await _auth_headers(client)
    patient_id = await _first_patient_id(client, headers)

    get_ok = await client.get(f"/api/v1/patients/{patient_id}", headers=headers)
    assert get_ok.status_code == 200, get_ok.text

    delete = await client.delete(f"/api/v1/patients/{patient_id}", headers=headers)
    assert delete.status_code == 204, delete.text

    get_gone = await client.get(f"/api/v1/patients/{patient_id}", headers=headers)
    assert get_gone.status_code == 404, get_gone.text

    listed = await client.get("/api/v1/patients", headers=headers)
    assert listed.status_code == 200, listed.text
    body = listed.json()
    items = body if isinstance(body, list) else body.get("patients") or []
    assert all(str(p.get("id")) != patient_id for p in items)

    delete_again = await client.delete(f"/api/v1/patients/{patient_id}", headers=headers)
    assert delete_again.status_code == 404, delete_again.text


@pytest.mark.asyncio
async def test_demo_reset_with_key_reseeds_fixtures(client):
    headers = await _auth_headers(client)
    reset_headers = {**headers, "X-Demo-Reset-Key": "longivity-demo-reset-2026"}

    bad = await client.post("/api/v1/demo/reset", headers=headers)
    assert bad.status_code == 401, bad.text

    reset = await client.post("/api/v1/demo/reset", headers=reset_headers)
    assert reset.status_code == 200, reset.text
    body = reset.json()
    assert body.get("success") is True
    assert (body.get("patient_count") or 0) >= 1

    status = await client.get("/api/v1/demo/status")
    assert status.status_code == 200, status.text
    assert status.json().get("seeded") is True
    assert (status.json().get("patient_count") or 0) >= 1

    intel = await client.get("/api/v1/clinic/intelligence", headers=headers)
    assert intel.status_code == 200, intel.text
    pts = intel.json().get("patients") or intel.json()
    if isinstance(pts, dict):
        pts = pts.get("patients") or []
    assert isinstance(pts, list)
    assert len(pts) >= 1


@pytest.mark.asyncio
async def test_agent_assess_structure_or_skip_langgraph(client):
    biomarkers = {
        "albumin": 4.8,
        "creatinine": 0.85,
        "glucose_mg_dl": 88.0,
        "crp_mg_l": 0.4,
        "lymphocyte_percent": 32.0,
        "mcv": 88.0,
        "rdw": 12.5,
        "alkaline_phosphatase": 55.0,
        "wbc": 5.2,
        "total_cholesterol": 210.0,
        "hdl_cholesterol": 45.0,
        "systolic_bp": 122.0,
    }
    resp = await client.post(
        "/api/v1/longevity/agent/assess",
        json={"age": 45, "sex": "M", "biomarkers": biomarkers},
    )
    if resp.status_code == 503:
        pytest.skip("LangGraph not available in this environment")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "audit_log" in data
    assert isinstance(data["audit_log"], list)
    assert "pipeline_health" in data
    assert isinstance(data["pipeline_health"], dict)
    assert "run_id" in data
    health = data["pipeline_health"]
    assert "agents_completed" in health or "overall_status" in health
    assert "agents_run" in data or "data_completeness_score" in data or "data_completeness" in data

    run_id = data["run_id"]
    status = await client.get(f"/api/v1/longevity/pipeline/status/{run_id}")
    assert status.status_code == 200, status.text
    st = status.json()
    assert st.get("run_id") == run_id
    assert "audit_log" in st
    assert "pipeline_health" in st
