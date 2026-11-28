"""Regression: approve test order + GET requisition returns structured 200."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.mark.asyncio
async def test_approve_test_order_and_get_requisition(tmp_path, monkeypatch):
    db_path = tmp_path / "test_order_req.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ENV", "development")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.app import app
    from longivity.core.security import hash_password
    from longivity.db.models import Base, Clinic, ClinicUser, Patient

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with dbmod.AsyncSessionLocal() as db:
        clinic = Clinic(name="Req Clinic")
        db.add(clinic)
        await db.flush()
        user = ClinicUser(
            clinic_id=clinic.id,
            email="req@test.ai",
            hashed_password=hash_password("testpass"),
            full_name="Req Clinician",
            role="admin",
        )
        db.add(user)
        await db.flush()
        patient = Patient(
            clinic_id=clinic.id,
            first_name="Lab",
            last_name="Order",
            date_of_birth="1978-06-01",
            sex="male",
            mrn="REQ-001",
        )
        db.add(patient)
        await db.commit()
        patient_id = patient.id

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        async with app.router.lifespan_context(app):
            login = await client.post(
                "/api/v1/auth/login",
                json={"email": "req@test.ai", "password": "testpass"},
            )
            assert login.status_code == 200, login.text
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            draft = await client.get(
                f"/api/v1/patients/{patient_id}/test-order",
                headers=headers,
            )
            assert draft.status_code == 200, draft.text
            panels = draft.json().get("recommended_panels") or []
            assert panels, "agent should recommend at least one panel"
            subset = [panels[0]["panel_id"]]

            approve = await client.post(
                f"/api/v1/patients/{patient_id}/test-order",
                headers=headers,
                json={"notes": "wave7 requisition regression", "panel_ids_to_include": subset},
            )
            assert approve.status_code == 201, approve.text
            body = approve.json()
            order_id = body["order_id"]
            assert body["status"] == "approved"
            assert body["recommended_panels_count"] == 1

            req = await client.get(
                f"/api/v1/patients/{patient_id}/test-order/{order_id}/requisition",
                headers=headers,
            )
            assert req.status_code == 200, req.text
            payload = req.json()
            assert payload["order_id"] == order_id
            assert payload["patient_id"] == patient_id
            requisition = payload["requisition"]
            assert isinstance(requisition, dict)
            assert "panels" in requisition
            assert requisition["total_panels"] == 1
            assert len(requisition["panels"]) == 1
            assert requisition["panels"][0]["panel_id"] == subset[0]
            assert "total_estimated_cost_usd" in requisition
            assert "fasting_required" in requisition
