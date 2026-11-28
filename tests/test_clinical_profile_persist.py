"""Wave 16: clinical_profile persist roundtrip + medications_updated cache invalidation."""
from __future__ import annotations

from datetime import datetime, timezone, timedelta

import pytest
from httpx import ASGITransport, AsyncClient

from longivity.app import app
from longivity.services.patient_intelligence_service import (
    CACHE_INVALIDATION_EVENT_TYPES,
    _is_cache_valid,
)
from longivity.services.clinical_profile_service import (
    extract_genetics_from_raw_json,
    normalize_clinical_profile,
)


def test_medications_updated_in_cache_invalidation_set():
    assert "medications_updated" in CACHE_INVALIDATION_EVENT_TYPES


def test_medications_updated_after_compute_invalidates_cache():
    from unittest.mock import MagicMock

    now = datetime.now(timezone.utc)
    computed = now - timedelta(hours=2)
    patient = MagicMock()
    patient.intelligence_cache = {"ok": True}
    patient.intelligence_computed_at = computed
    timeline = [
        {
            "event_type": "medications_updated",
            "event_at": (computed + timedelta(minutes=10)).isoformat(),
            "payload": {"medications": ["metformin"], "count": 1},
            "source": "clinician",
        }
    ]
    assert _is_cache_valid(patient, timeline) is False


def test_extract_genetics_from_raw_json_apoe():
    raw = {
        "variants": {
            "rs429358": {"genotype": "CC", "gene": "APOE"},
            "rs7412": {"genotype": "CC", "gene": "APOE"},
        },
        "apoe_diplotype": "e4/e4",
        "mthfr_status": "compound_heterozygous",
    }
    g = extract_genetics_from_raw_json(raw, panel_id="panel-1")
    assert g is not None
    assert g["apoe_diplotype"] == "e4/e4"
    assert g["variants"]["rs429358"]["genotype"] == "CC"
    assert g["source_panel_id"] == "panel-1"


def test_normalize_clinical_profile_defaults():
    profile = normalize_clinical_profile(None)
    assert profile["medications"] == []
    assert profile["wearables"] == {}
    assert profile["epigenetic_clocks"] == {}
    assert profile["body_comp"] == {}
    assert profile["active_nutrition_protocol"] is None
    assert profile["genetics"] is None


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave16_clinical_profile.db"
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


async def _auth_headers(client: AsyncClient) -> dict:
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_clinical_profile_put_get_roundtrip(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200
    patient_id = patients.json()[0]["id"]

    put = await demo_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={
            "medications": ["metformin", "atorvastatin"],
            "wearables": {"hrv_rmssd": 55, "vo2max": 42},
            "epigenetic_clocks": {"grimAge": 52, "dunedinPACE": 0.92},
            "body_comp": {"visceral_fat_cm2": 88, "body_fat_percent": 22},
            "active_nutrition_protocol": {
                "preset": "mediterranean",
                "foods": ["salmon", "olive_oil"],
            },
        },
    )
    assert put.status_code == 200, put.text
    body = put.json()
    assert body["medications_updated"] is True
    cp = body["clinical_profile"]
    assert cp["medications"] == ["metformin", "atorvastatin"]
    assert cp["wearables"]["hrv_rmssd"] == 55
    assert cp["epigenetic_clocks"]["dunedinPACE"] == 0.92
    assert cp["body_comp"]["visceral_fat_cm2"] == 88
    assert cp["active_nutrition_protocol"]["preset"] == "mediterranean"

    get = await demo_client.get(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
    )
    assert get.status_code == 200, get.text
    again = get.json()["clinical_profile"]
    assert again["medications"] == ["metformin", "atorvastatin"]
    assert again["wearables"]["vo2max"] == 42
    assert again["body_comp"]["body_fat_percent"] == 22


@pytest.mark.asyncio
async def test_medications_updated_writes_event_and_invalidates(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    patient_id = patients.json()[0]["id"]

    from longivity.db import database as dbmod
    from longivity.db.models import Patient
    from sqlalchemy import select

    async with dbmod.AsyncSessionLocal() as db:
        result = await db.execute(select(Patient).where(Patient.id == patient_id))
        patient = result.scalar_one()
        patient.intelligence_cache = {"stale": True}
        patient.intelligence_computed_at = datetime.now(timezone.utc) - timedelta(hours=1)
        await db.commit()

    put = await demo_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={"medications": ["warfarin", "metformin"]},
    )
    assert put.status_code == 200, put.text
    assert put.json()["medications_updated"] is True

    tl = await demo_client.get(
        f"/api/v1/patients/{patient_id}/timeline",
        headers=headers,
    )
    assert tl.status_code == 200, tl.text
    events = tl.json().get("events") or []
    types = [e.get("event_type") for e in events]
    assert "medications_updated" in types

    async with dbmod.AsyncSessionLocal() as db:
        result = await db.execute(select(Patient).where(Patient.id == patient_id))
        patient = result.scalar_one()
        timeline = [
            {
                "event_type": e.get("event_type"),
                "event_at": e.get("event_at"),
                "payload": e.get("payload") or {},
                "source": e.get("source") or "system",
            }
            for e in events
        ]
        assert _is_cache_valid(patient, timeline) is False


@pytest.mark.asyncio
async def test_genetics_hydrated_from_demo_panel_raw_json(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    elena = next(
        (p for p in patients.json() if p.get("mrn") == "DEMO-002" or p.get("last_name") == "Vasquez"),
        None,
    )
    assert elena is not None, "DEMO-002 Elena Vasquez required"
    get = await demo_client.get(
        f"/api/v1/patients/{elena['id']}/clinical-profile",
        headers=headers,
    )
    assert get.status_code == 200, get.text
    genetics = get.json()["clinical_profile"].get("genetics")
    assert isinstance(genetics, dict)
    assert genetics.get("apoe_diplotype") == "e4/e4" or (
        isinstance(genetics.get("variants"), dict) and "rs429358" in genetics["variants"]
    )


@pytest.mark.asyncio
async def test_panel_create_writes_test_order_result(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    patient_id = patients.json()[0]["id"]

    from longivity.db import database as dbmod
    from longivity.db.models import TestOrder, TestOrderResult
    from longivity.services.biomarker_registry_service import get_all_panels
    from sqlalchemy import select

    catalog = get_all_panels()
    assert catalog, "test_panels.json must load"
    chosen = min(catalog, key=lambda p: len(p.get("markers") or []) or 999)
    catalog_id = chosen["panel_id"]
    markers = list(chosen.get("markers") or [])[:6]
    assert markers, "chosen panel needs markers"

    async with dbmod.AsyncSessionLocal() as db:
        order = TestOrder(
            patient_id=patient_id,
            status="approved",
            recommended_panels=[
                {
                    "panel_id": catalog_id,
                    "display_name": chosen.get("display_name") or catalog_id,
                    "markers": markers,
                }
            ],
            summary={"total_panels_recommended": 1},
        )
        db.add(order)
        await db.commit()
        await db.refresh(order)
        order_id = order.id

    drawn = datetime.now(timezone.utc).isoformat()
    values = [
        {
            "marker_key": mk,
            "marker_display": mk,
            "value": 1.0 + i,
            "unit": "u",
        }
        for i, mk in enumerate(markers)
    ]
    create = await demo_client.post(
        f"/api/v1/patients/{patient_id}/panels",
        headers=headers,
        json={
            "drawn_at": drawn,
            "source": "manual",
            "lab_name": "Wave16 Lab",
            "values": values,
        },
    )
    assert create.status_code == 201, create.text
    result_panel_id = create.json()["id"]

    async with dbmod.AsyncSessionLocal() as db:
        rows = (
            await db.execute(
                select(TestOrderResult).where(TestOrderResult.order_id == order_id)
            )
        ).scalars().all()
        assert len(rows) >= 1
        assert any(r.panel_id == catalog_id and r.result_panel_id == result_panel_id for r in rows)
        order = (
            await db.execute(select(TestOrder).where(TestOrder.id == order_id))
        ).scalar_one()
        assert order.status == "resulted"
