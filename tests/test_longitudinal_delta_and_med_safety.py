"""Wave 10: longitudinal_delta accuracy, med-compound safety, patient PATCH."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from longivity.app import app

BASE = "/api/v1/longevity"


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


class TestLongitudinalDelta:
    def test_longitudinal_delta_accurate_directions(self, client: TestClient):
        resp = client.post(
            f"{BASE}/longitudinal_delta",
            json={
                "prior": {
                    "timestamp": "2024-06-01T00:00:00Z",
                    "biomarkers": {
                        "albumin": 4.0,
                        "hdl": 45.0,
                        "crp": 3.0,
                        "hba1c": 5.9,
                        "creatinine": 1.1,
                    },
                    "phenoage_estimate": 54.0,
                },
                "current": {
                    "timestamp": "2024-12-01T00:00:00Z",
                    "biomarkers": {
                        "albumin": 4.5,
                        "hdl": 55.0,
                        "crp": 1.2,
                        "hba1c": 5.4,
                        "creatinine": 0.95,
                    },
                    "phenoage_estimate": 51.0,
                },
                "higher_is_better": [
                    "hdl",
                    "albumin",
                    "25oh_vitamin_d",
                    "lymphocyte_percent",
                    "igf1",
                ],
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "SUCCESS"
        assert data.get("trajectory") in ("IMPROVING", "MIXED", "STABLE", "WORSENING")

        by_key = {row["biomarker"]: row for row in data.get("biomarker_deltas") or []}
        assert by_key["albumin"]["delta"] == pytest.approx(0.5)
        assert by_key["albumin"]["direction"] == "IMPROVING"
        assert by_key["hdl"]["delta"] == pytest.approx(10.0)
        assert by_key["hdl"]["direction"] == "IMPROVING"
        assert by_key["crp"]["delta"] == pytest.approx(-1.8)
        assert by_key["crp"]["direction"] == "IMPROVING"
        assert by_key["hba1c"]["direction"] == "IMPROVING"
        assert by_key["creatinine"]["direction"] == "IMPROVING"

        pa = data.get("phenoage_delta") or {}
        assert pa.get("delta") == pytest.approx(-3.0)
        assert pa.get("direction") == "IMPROVING"

        # Worsening case: CRP rises (lower-is-better)
        resp2 = client.post(
            f"{BASE}/longitudinal_delta",
            json={
                "prior": {"biomarkers": {"crp": 1.0, "albumin": 4.5}},
                "current": {"biomarkers": {"crp": 4.0, "albumin": 4.0}},
                "higher_is_better": ["albumin", "hdl"],
            },
        )
        assert resp2.status_code == 200, resp2.text
        rows = {r["biomarker"]: r for r in resp2.json().get("biomarker_deltas") or []}
        assert rows["crp"]["direction"] == "WORSENING"
        assert rows["albumin"]["direction"] == "WORSENING"


class TestMedCompoundSafety:
    def test_full_assessment_med_safety_structure(self, client: TestClient):
        resp = client.post(
            f"{BASE}/full_assessment",
            json={
                "age": 58,
                "sex": "M",
                "biomarkers": {
                    "albumin": 4.1,
                    "creatinine": 1.05,
                    "glucose_mg_dl": 108.0,
                    "crp_mg_l": 2.4,
                    "lymphocyte_percent": 24.0,
                    "mcv": 91.0,
                    "rdw": 13.8,
                    "alkaline_phosphatase": 78.0,
                    "wbc": 6.4,
                },
                "compound_queries": ["berberine", "rapamycin", "metformin"],
                "patient_medications": [
                    "warfarin",
                    "metformin",
                    "atorvastatin",
                    "lisinopril",
                    "cyclosporine",
                ],
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "SUCCESS"
        recs = data.get("compound_recommendations")
        assert isinstance(recs, list) and len(recs) >= 1

        # Safety structure present on compound rows
        for rec in recs:
            assert "compound" in rec or "display_name" in rec
            assert "interactions" in rec
            assert "safety_flags" in rec
            assert isinstance(rec["interactions"], list)
            assert isinstance(rec["safety_flags"], list)

        by_id = {(r.get("compound") or "").lower(): r for r in recs}
        berb = by_id.get("berberine")
        assert berb is not None
        codes = {f.get("code") for f in berb.get("safety_flags") or []}
        assert "ADDITIVE_HYPOGLYCEMIA" in codes or "ANTICOAGULANT_CYP_INTERACTION" in codes
        assert any(
            "warfarin" in (t or "").lower() or "anticoagulant" in (t or "").lower()
            for t in (berb.get("interactions") or [])
        ) or any(
            "ANTICOAGULANT" in (f.get("code") or "")
            for f in (berb.get("safety_flags") or [])
        )

        rapa = by_id.get("rapamycin")
        assert rapa is not None
        rapa_codes = {f.get("code") for f in rapa.get("safety_flags") or []}
        assert any("IMMUNOSUPPRESS" in (c or "") for c in rapa_codes)


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave10_patient_edit.db"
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
async def test_patch_patient_updates_fields(demo_client):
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
    plist = patients.json()
    assert isinstance(plist, list) and len(plist) >= 1
    patient_id = plist[0]["id"]

    patch = await demo_client.patch(
        f"/api/v1/patients/{patient_id}",
        headers=headers,
        json={
            "first_name": "WaveTen",
            "last_name": "Delta",
            "date_of_birth": "1975-03-15",
            "sex": "female",
            "mrn": "MRN-W10-001",
            "email": "waveten.delta@example.com",
            "phone": "+1-555-0199",
            "notes": "Wave 10 patient edit smoke",
        },
    )
    assert patch.status_code == 200, patch.text
    updated = patch.json()
    assert updated["first_name"] == "WaveTen"
    assert updated["last_name"] == "Delta"
    assert updated["date_of_birth"] == "1975-03-15"
    assert updated["sex"] == "female"
    assert updated["mrn"] == "MRN-W10-001"
    assert updated["email"] == "waveten.delta@example.com"
    assert updated["phone"] == "+1-555-0199"
    assert updated["notes"] == "Wave 10 patient edit smoke"

    refetch = await demo_client.get(f"/api/v1/patients/{patient_id}", headers=headers)
    assert refetch.status_code == 200, refetch.text
    again = refetch.json()
    assert again["first_name"] == "WaveTen"
    assert again["mrn"] == "MRN-W10-001"
    assert again["email"] == "waveten.delta@example.com"
