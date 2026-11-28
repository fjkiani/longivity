"""Wave 20 — prod smoke cohesion: demo seed single path, sidebar, router smoke."""
from __future__ import annotations

import re
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

ROOT = Path(__file__).resolve().parents[1]


# ── Static cohesion contracts ─────────────────────────────────────────────────


def test_onboarding_never_dual_seeds():
    """Onboarding must call seed_demo_patients_for_clinic only — no parallel seed."""
    src = (ROOT / "src" / "longivity" / "routers" / "onboarding.py").read_text()
    assert "seed_demo_patients_for_clinic" in src
    assert "from ..services.demo_seed import" in src or "from longivity.services.demo_seed import" in src
    # No inline Patient(...) construction or legacy 3-patient seed list
    assert "Patient(" not in src
    assert "DEMO-001" not in src  # patient MRNs live in demo_seed only
    assert re.search(r"seed_demo_data\s*\(", src) is None
    # Single background entrypoint
    assert src.count("background_tasks.add_task(_seed_demo_patients") == 1
    assert src.count("seed_demo_patients_for_clinic") >= 1


def test_demo_reset_uses_single_demo_seed_path():
    demo = (ROOT / "src" / "longivity" / "routers" / "demo.py").read_text()
    assert "seed_demo_data" in demo
    assert "await seed_demo_data(reset=True" in demo
    # Reset must not invent a second seed implementation
    assert "seed_demo_patients_for_clinic" not in demo
    assert "Patient(" not in demo

    seed = (ROOT / "src" / "longivity" / "services" / "demo_seed.py").read_text()
    assert "async def seed_demo_data" in seed
    assert "async def seed_demo_patients_for_clinic" in seed
    assert "_seed_patients_into_clinic" in seed
    # Both public seed entrypoints share the same patient seeder
    assert seed.count("await _seed_patients_into_clinic(") >= 2


def test_sidebar_clinical_pipeline_and_clinic_dashboard_cohesion():
    sidebar = (ROOT / "web" / "components" / "Sidebar.tsx").read_text()
    assert 'href: "/clinic/dashboard"' in sidebar
    assert "Worklist" in sidebar
    assert "Multi-Agent" not in sidebar
    assert "multi-agent" not in sidebar.lower()

    tabs = (ROOT / "web" / "lib" / "patientTabs.ts").read_text()
    assert 'label: "Clinical Pipeline"' in tabs
    assert "Multi-Agent" not in tabs

    page = (ROOT / "web" / "app" / "patients" / "[id]" / "page.tsx").read_text()
    assert "Clinical Pipeline" in page
    assert "Multi-Agent" not in page

    clinic = ROOT / "web" / "app" / "clinic" / "dashboard" / "page.tsx"
    assert clinic.exists()


def test_no_cannot_hallucinate_or_100pct_pass_marketing():
    trust = (
        ROOT / "src" / "longivity" / "resources" / "benchmark" / "trust_anchors.json"
    ).read_text()
    assert "Cannot hallucinate" not in trust
    assert "cannot hallucinate" not in trust.lower()

    live_paths = [
        ROOT / "web" / "components" / "demo" / "BenchmarkPanel.tsx",
        ROOT / "web" / "components" / "TrustAnchorPanel.tsx",
        ROOT / "web" / "app" / "science" / "page.tsx",
        ROOT / "src" / "longivity" / "api.py",
    ]
    for path in live_paths:
        src = path.read_text()
        assert "Cannot hallucinate" not in src, path.name
        assert "100% pass" not in src.lower(), path.name
        assert "All anchors verified" not in src, path.name


# ── Live demo seed + router smoke (no network secrets) ────────────────────────


@pytest.fixture
async def smoke_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave20_smoke.db"
    url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SQLITE_FALLBACK_URL", url)
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ENV", "development")
    monkeypatch.setenv("DEMO_RESET_KEY", "longivity-demo-reset-2026")

    from longivity.db import database as dbmod

    dbmod.configure_engine(url)

    from longivity.app import app
    from longivity.db.models import Base
    from longivity.services.demo_seed import seed_demo_data

    async with dbmod.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(
            __import__(
                "longivity.db.database",
                fromlist=["_ensure_patient_clinical_profile_column"],
            )._ensure_patient_clinical_profile_column
        )

    async with dbmod.AsyncSessionLocal() as db:
        result = await seed_demo_data(reset=True, compute_intelligence=True, db=db)
        assert int(result.get("patient_count") or 0) >= 5, result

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
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


@pytest.mark.asyncio
async def test_demo_reset_yields_at_least_four_patient_states(smoke_client):
    """After single-path demo_seed reset, clinic intelligence spans ≥4 PatientStates."""
    headers = await _auth_headers(smoke_client)
    intel = await smoke_client.get("/api/v1/clinic/intelligence", headers=headers)
    assert intel.status_code == 200, intel.text
    dist = intel.json().get("state_distribution") or {}
    assert len(dist) >= 4, dist


@pytest.mark.asyncio
async def test_prod_router_smoke_assessment_longitudinal_profile_evidence(smoke_client):
    """
    Hit key routers without network secrets:
    healthz, assessment, longitudinal wrap, clinical_profile GET/PUT, evidence NON_SYNTHESIZED.
    """
    # Health (public)
    health = await smoke_client.get("/api/v1/longevity/healthz")
    assert health.status_code == 200, health.text
    assert health.json().get("status") in ("ok", "healthy", "up") or "status" in health.json()

    headers = await _auth_headers(smoke_client)
    patients = await smoke_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200, patients.text
    items = patients.json()
    assert isinstance(items, list) and len(items) >= 4
    patient_id = str(items[0]["id"])

    # Assessment (deterministic PhenoAge path — no LLM)
    assess = await smoke_client.get(
        f"/api/v1/patients/{patient_id}/assessment",
        headers=headers,
    )
    assert assess.status_code == 200, assess.text
    abody = assess.json()
    assert abody.get("phenoage_result") or abody.get("phenoage_analysis") or "phenoage" in str(
        abody
    ).lower()

    # Longitudinal payload wrap — need ≥2 panels; DEMO journeys usually have journeys
    longi = await smoke_client.get(
        f"/api/v1/patients/{patient_id}/longitudinal",
        headers=headers,
    )
    assert longi.status_code == 200, longi.text
    lbody = longi.json()
    # Either success with deltas or explicit insufficient-panels message — never 500
    assert "error" not in (lbody.get("status") or "").lower() or lbody.get("message")
    if lbody.get("status") == "SUCCESS" or lbody.get("biomarker_deltas"):
        assert isinstance(lbody.get("biomarker_deltas"), list)

    # clinical_profile GET/PUT roundtrip
    put = await smoke_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={
            "medications": ["metformin"],
            "wearables": {"hrv_rmssd": 48, "resting_hr": 62},
        },
    )
    assert put.status_code == 200, put.text
    assert put.json()["clinical_profile"]["medications"] == ["metformin"]

    get = await smoke_client.get(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
    )
    assert get.status_code == 200, get.text
    assert get.json()["clinical_profile"]["medications"] == ["metformin"]

    # Evidence mapping: NON_SYNTHESIZED without LLM (unit path, no network)
    from longivity.services.evidence_service import _map_research_question_result

    raw = {
        "portal_results": {
            "pubmed": {
                "articles": [
                    {
                        "pmid": "29676998",
                        "year": 2018,
                        "title": "An epigenetic biomarker of aging for lifespan and healthspan",
                        "abstract": "A" * 80,
                        "journal": "Aging Cell",
                    }
                ]
            }
        },
        "synthesized_findings": {
            "overall_confidence": 0.9,
            "evidence_summary": "Found 1 papers.",
        },
    }
    out = _map_research_question_result(raw)
    assert out["evidence_tier"] == "NON_SYNTHESIZED"
    assert out.get("abstract_digest") is True
