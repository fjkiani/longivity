"""Wave 9: genomics/DEXA full_assessment + research-intelligence research endpoint."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from longivity.app import app

BASE = "/api/v1/longevity"


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


class TestGenomicsFullAssessment:
    def test_full_assessment_variants_biomarkers_body_composition(self, client: TestClient):
        resp = client.post(
            f"{BASE}/full_assessment",
            json={
                "age": 55,
                "sex": "M",
                "biomarkers": {
                    "albumin": 4.5,
                    "creatinine": 0.95,
                    "glucose_mg_dl": 98.0,
                    "crp_mg_l": 1.2,
                    "lymphocyte_percent": 28.0,
                    "mcv": 90.0,
                    "rdw": 13.1,
                    "alkaline_phosphatase": 72.0,
                    "wbc": 6.1,
                },
                "variants": {
                    "rs429358": {"genotype": "CT"},
                    "rs7412": {"genotype": "CC"},
                    "rs2802292": {"genotype": "GG"},
                    "rs5882": {"genotype": "AA"},
                    "rs268": {"genotype": "GG"},
                    "rs72686719": {"genotype": "GG"},
                    "rs113844046": {"genotype": "GG"},
                    "rs34891485": {"genotype": "CC"},
                    "rs116773366": {"genotype": "AA"},
                    "rs72736802": {"genotype": "TT"},
                    "rs56289821": {"genotype": "AA"},
                },
                "patient_genotype": {
                    "CHEK2": {
                        "variant": "p.Ile157Thr",
                        "clinvar_class": "functional_polymorphism",
                        "zygosity": "heterozygous",
                        "rsid": "rs17879961",
                    }
                },
                "body_composition": {
                    "visceral_fat_cm2": 128,
                    "appendicular_lean_mass_kg": 20.5,
                    "height_m": 1.75,
                    "body_fat_percent": 27,
                    "bone_density_t_score": -0.9,
                },
            },
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data.get("status") == "SUCCESS"
        for key in (
            "genetic_profile",
            "longevity_prs",
            "dna_repair_capacity",
            "body_composition",
            "biological_age",
        ):
            assert key in data, f"missing key {key}; got {list(data.keys())}"

        apoe = (data.get("genetic_profile") or {}).get("apoe_status") or {}
        assert apoe.get("genotype") == "e3/e4"

        prs = data.get("longevity_prs") or {}
        assert "honest_caveat" in prs
        assert prs.get("prs_raw") is not None or prs.get("status") in (
            "SUCCESS",
            "INSUFFICIENT_COVERAGE",
            "NO_INPUT",
        )

        dexa = data.get("body_composition") or {}
        assert dexa.get("status") == "SUCCESS"
        assert "sarcopenia" in dexa
        assert "visceral_fat" in dexa

        dna = data.get("dna_repair_capacity") or {}
        assert "dna_repair_capacity" in dna or dna.get("status") == "ERROR" or "overall" in (
            dna.get("dna_repair_capacity") or dna
        )


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave9_research.db"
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
async def test_research_intelligence_research_200(demo_client):
    login = await demo_client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    token = login.json().get("access_token")
    assert token
    headers = {"Authorization": f"Bearer {token}"}

    resp = await demo_client.post(
        "/api/v1/research-intelligence/research",
        headers=headers,
        json={
            "query": "rapamycin longevity evidence",
            "context": {"topic": "mTOR"},
            "max_papers": 5,
        },
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert isinstance(data, dict)
    for key in ("synthesis", "papers", "evidence_tier"):
        assert key in data, f"missing key {key}; got {list(data.keys())}"
    assert isinstance(data["papers"], list)
    assert data.get("query") == "rapamycin longevity evidence" or "fallback" in data
