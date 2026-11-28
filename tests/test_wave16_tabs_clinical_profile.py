"""Wave 16 — tab deep-link aliases + clinical_profile meds/wearables/clocks persist."""
from __future__ import annotations

import re
from datetime import datetime, timezone, timedelta
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from longivity.app import app
from longivity.services.clinical_profile_service import (
    extract_genetics_from_raw_json,
    latest_clock_record,
    merge_profile_patch,
    normalize_clinical_profile,
)
from longivity.services.patient_intelligence_service import CACHE_INVALIDATION_EVENT_TYPES


ROOT = Path(__file__).resolve().parents[1]
TABS_TS = ROOT / "web" / "lib" / "patientTabs.ts"


def test_tab_aliases_file_maps_legacy_keys():
    src = TABS_TS.read_text()
    # Primary collapsed set
    for key in ("overview", "labs", "assessment", "nof1", "agent"):
        assert f"{key}:" in src or f'"{key}"' in src or f"'{key}'" in src
    # Legacy deep-link aliases must still resolve
    for legacy, primary in (
        ("biomarkers", "labs"),
        ("trends", "labs"),
        ("precision", "assessment"),
        ("nutrition", "agent"),
    ):
        # e.g. biomarkers: { primary: "labs"
        pattern = rf'{legacy}:\s*\{{\s*primary:\s*"{primary}"'
        assert re.search(pattern, src), f"missing alias {legacy} → {primary}"


def test_resolve_patient_tab_contract_in_ts():
    src = TABS_TS.read_text()
    assert "export function resolvePatientTab" in src
    assert "export function isKnownTabKey" in src
    assert "PRIMARY_TABS" in src
    # Must keep Clinical Pipeline naming (not Multi-Agent)
    page = (ROOT / "web" / "app" / "patients" / "[id]" / "page.tsx").read_text()
    assert "Clinical Pipeline" in page
    assert "Multi-Agent" not in page


def test_medications_updated_invalidates_cache():
    assert "medications_updated" in CACHE_INVALIDATION_EVENT_TYPES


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


def test_clock_records_normalize_and_append():
    base = normalize_clinical_profile(None)
    assert base["clock_records"] == []
    merged = merge_profile_patch(
        base,
        {
            "append_clock": {
                "panel_id": "p1",
                "phenoage_estimate": 55.5,
                "bio_age": 55.5,
                "epigenetic": {"grimAge": 54.0},
                "source": "test",
            }
        },
    )
    assert len(merged["clock_records"]) == 1
    assert merged["clock_records"][0]["panel_id"] == "p1"
    assert merged["epigenetic_clocks"]["grimAge"] == 54.0
    latest = latest_clock_record(merged)
    assert latest is not None
    assert latest["phenoage_estimate"] == 55.5


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave16_tabs_profile.db"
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
        await conn.run_sync(
            __import__(
                "longivity.db.database", fromlist=["_ensure_patient_clinical_profile_column"]
            )._ensure_patient_clinical_profile_column
        )
    await seed_demo_data(reset=True, compute_intelligence=True)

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
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


@pytest.mark.asyncio
async def test_clinical_profile_meds_wearables_clocks_roundtrip(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200
    patient_id = patients.json()[0]["id"]

    put = await demo_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={
            "medications": ["metformin", "atorvastatin"],
            "wearables": {"hrv_rmssd": 55, "resting_hr": 58, "steps": 9000, "sleep_score": 80},
            "epigenetic_clocks": {"grimAge": 52, "dunedinPACE": 0.92},
            "append_clock": {
                "panel_id": "panel-test-1",
                "chronological_age": 50,
                "phenoage_estimate": 48.2,
                "bio_age": 48.2,
                "epigenetic": {"grimAge": 52, "dunedinPACE": 0.92},
                "source": "pytest",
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
    assert any(r.get("panel_id") == "panel-test-1" for r in (cp.get("clock_records") or []))

    get = await demo_client.get(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
    )
    assert get.status_code == 200, get.text
    again = get.json()["clinical_profile"]
    assert again["medications"] == ["metformin", "atorvastatin"]
    assert again["wearables"]["steps"] == 9000
    assert again["clock_records"]


@pytest.mark.asyncio
async def test_demo_seed_spine_examples_and_state_spread(demo_client):
    """DEMO-001/005 have spine examples; Wave15 ≥4 PatientState distribution holds."""
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200
    by_mrn = {p.get("mrn"): p for p in patients.json()}

    for mrn in ("DEMO-001", "DEMO-005"):
        assert mrn in by_mrn, mrn
        get = await demo_client.get(
            f"/api/v1/patients/{by_mrn[mrn]['id']}/clinical-profile",
            headers=headers,
        )
        assert get.status_code == 200, get.text
        cp = get.json()["clinical_profile"]
        assert cp.get("medications"), mrn
        assert cp.get("wearables"), mrn
        assert cp.get("clock_records"), mrn

    # Clinic intelligence should still span multiple states (≥4)
    intel = await demo_client.get("/api/v1/clinic/intelligence", headers=headers)
    assert intel.status_code == 200, intel.text
    body = intel.json()
    states = set()
    for row in body.get("patients") or body.get("worklist") or []:
        st = row.get("current_state") or row.get("state")
        if st:
            states.add(st)
    # Fallback: per-patient intelligence
    if len(states) < 4:
        for p in patients.json():
            r = await demo_client.get(
                f"/api/v1/patients/{p['id']}/intelligence",
                headers=headers,
            )
            if r.status_code == 200:
                st = r.json().get("current_state") or r.json().get("state")
                if st:
                    states.add(st)
    assert len(states) >= 4, states


@pytest.mark.asyncio
async def test_medications_updated_writes_timeline_event(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    patient_id = patients.json()[0]["id"]

    put = await demo_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={"medications": ["warfarin", "metformin"]},
    )
    assert put.status_code == 200, put.text

    tl = await demo_client.get(
        f"/api/v1/patients/{patient_id}/timeline",
        headers=headers,
    )
    assert tl.status_code == 200, tl.text
    events = tl.json().get("events") or []
    assert any(e.get("event_type") == "medications_updated" for e in events)


@pytest.mark.asyncio
async def test_genetics_hydrated_from_demo_panel_raw_json(demo_client):
    headers = await _auth_headers(demo_client)
    patients = await demo_client.get("/api/v1/patients", headers=headers)
    elena = next(
        (
            p
            for p in patients.json()
            if p.get("mrn") == "DEMO-002" or p.get("last_name") == "Vasquez"
        ),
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
        assert any(
            r.panel_id == catalog_id and r.result_panel_id == result_panel_id for r in rows
        )
        order = (
            await db.execute(select(TestOrder).where(TestOrder.id == order_id))
        ).scalar_one()
        assert order.status == "resulted"
