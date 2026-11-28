"""Wave 17 — evidence-tier unify, honest MR proxy labels, NMN RCT/human_evidence."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from longivity.app import app
from longivity.services.evidence_tiers import (
    annotate_hallmark_match,
    hallmark_link_evidence_tier,
    normalize_evidence_tier,
)
from longivity.services.mr_evidence_registry import (
    annotate_compound_recommendation,
    get_best_mr_record,
    get_evidence_tier,
    get_mr_records,
)


@pytest.fixture
async def demo_client(tmp_path, monkeypatch):
    db_path = tmp_path / "wave17_evidence.db"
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
    await seed_demo_data(reset=True, compute_intelligence=False)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        async with app.router.lifespan_context(app):
            yield ac


class TestCanonicalScale:
    def test_legacy_tier_aliases_normalize(self):
        assert normalize_evidence_tier("TIER_1_STRONG") == "RCT"
        assert normalize_evidence_tier("TIER_2_MODERATE") == "RCT"
        assert normalize_evidence_tier("TIER_3_PRELIMINARY") == "OBSERVATIONAL"
        assert normalize_evidence_tier("STRONG") == "RCT"
        assert normalize_evidence_tier("Supported") == "RCT"
        assert normalize_evidence_tier("Consider") == "OBSERVATIONAL"
        assert normalize_evidence_tier("ESTABLISHED") == "RCT"
        assert normalize_evidence_tier("MR_VALIDATED") == "MR_VALIDATED"
        assert normalize_evidence_tier("MR_PROXY") == "MR_PROXY"

    def test_strong_never_becomes_mr_validated(self):
        """Literature/confidence STRONG must not launder into causal MR."""
        assert normalize_evidence_tier("STRONG") != "MR_VALIDATED"
        assert normalize_evidence_tier("TIER_1_STRONG") != "MR_VALIDATED"


class TestMetforminProxyHonesty:
    def test_metformin_tier_is_rct_not_mr_validated(self):
        assert get_evidence_tier("metformin") == "RCT"
        assert get_evidence_tier("metformin") != "MR_VALIDATED"

    def test_metformin_mr_records_are_proxy(self):
        records = get_mr_records("metformin")
        assert records
        assert all(r.get("is_proxy") for r in records)
        best = get_best_mr_record("metformin")
        assert best is not None
        assert best.get("proxy_exposure") or best.get("exposure")

    def test_annotate_surfaces_proxy_flag(self):
        rec = annotate_compound_recommendation({"compound": "metformin", "display_name": "Metformin"})
        assert rec["evidence_tier"] == "RCT"
        assert rec["mr_anchor"] is not None
        assert rec["mr_anchor"]["is_proxy"] is True
        assert "proxy" in (rec["mr_anchor"].get("note") or "").lower() or rec["mr_anchor"].get(
            "proxy_exposure"
        )

    def test_direct_mr_compounds_remain_validated(self):
        for cid in ("omega_3", "vitamin_d3", "folate"):
            assert get_evidence_tier(cid) == "MR_VALIDATED"
            records = get_mr_records(cid)
            assert records and any(not r.get("is_proxy") for r in records)


class TestNmnHumanEvidenceRctAlignment:
    def test_nmn_tier_is_rct(self):
        assert get_evidence_tier("nmn") == "RCT"

    def test_nmn_hallmark_links_human_evidence_true(self):
        path = (
            Path(__file__).resolve().parents[1]
            / "src/longivity/resources/longevity/longevity_compound_hallmark_map.json"
        )
        data = json.loads(path.read_text())
        compounds = data.get("compounds") or data
        if isinstance(compounds, dict):
            nmn = compounds.get("nmn")
        else:
            nmn = next(c for c in compounds if c.get("compound_id") == "nmn")
        assert nmn is not None
        links = nmn.get("hallmark_links") or []
        assert links
        # Every scored link must agree with RCT registry — no human_evidence:false collision
        scored = [lk for lk in links if lk.get("include_in_scoring")]
        assert scored
        assert all(lk.get("human_evidence") is True for lk in scored)
        nutrient = next(
            (lk for lk in scored if lk.get("hallmark") == "nutrient_sensing"), None
        )
        assert nutrient is not None
        assert "33471759" in [str(p) for p in (nutrient.get("pmids") or [])]
        assert nutrient.get("weight", 0) >= 0.6


class TestHallmarkMatchTier:
    def test_rct_study_type_maps_to_rct(self):
        tier = hallmark_link_evidence_tier(
            evidence_strength="MODERATE",
            human_evidence=True,
            study_types=["RCT"],
        )
        assert tier == "RCT"

    def test_human_false_with_rct_type_stays_observational(self):
        # Defensive: explicit human_evidence:false wins over study_types label
        tier = hallmark_link_evidence_tier(
            evidence_strength="MODERATE",
            human_evidence=False,
            study_types=["RCT"],
        )
        assert tier == "OBSERVATIONAL"

    def test_annotate_hallmark_match_adds_canonical_fields(self):
        row = annotate_hallmark_match(
            {
                "hallmark": "nutrient_sensing",
                "evidence_strength": "ESTABLISHED",
                "human_evidence": True,
                "study_types": ["RCT"],
            }
        )
        assert row["evidence_tier"] == "RCT"
        assert "evidence_tier_label" in row


@pytest.mark.asyncio
async def test_clinical_profile_nutrition_and_dexa_roundtrip(demo_client):
    """Wave 16 meds/wearables/clocks + Wave 17 nutrition/DEXA persist hooks."""
    login = await demo_client.post(
        "/api/v1/auth/login",
        json={"email": "demo@longivity.ai", "password": "DemoPass2026!"},
    )
    assert login.status_code == 200, login.text
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    patients = await demo_client.get("/api/v1/patients", headers=headers)
    assert patients.status_code == 200
    patient_id = patients.json()[0]["id"]

    put = await demo_client.put(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
        json={
            "active_nutrition_protocol": {
                "preset": "mediterranean",
                "foods": ["olive_oil", "salmon", "spinach"],
            },
            "body_comp": {
                "almi_kg_m2": 6.2,
                "vat_cm2": 140,
                "body_fat_pct": 28.5,
                "t_score": -1.2,
            },
        },
    )
    assert put.status_code == 200, put.text
    cp = put.json()["clinical_profile"]
    assert cp["active_nutrition_protocol"]["preset"] == "mediterranean"
    assert cp["body_comp"]["almi_kg_m2"] == 6.2

    get = await demo_client.get(
        f"/api/v1/patients/{patient_id}/clinical-profile",
        headers=headers,
    )
    assert get.status_code == 200, get.text
    again = get.json()["clinical_profile"]
    assert again["active_nutrition_protocol"]["foods"] == [
        "olive_oil",
        "salmon",
        "spinach",
    ]
    assert again["body_comp"]["t_score"] == -1.2


def test_api_agent_assess_description_has_no_specialized_agents_jargon():
    from longivity.api import agentic_assess

    doc = agentic_assess.__doc__ or ""
    assert "specialized agents" not in doc.lower()
    assert "multi-agent" not in doc.lower()
    assert "Clinical pipeline" in doc or "clinical pipeline" in doc.lower()


def test_confidence_scorer_emits_canonical_tiers_not_strong():
    from longivity.research_intelligence.confidence_scorer import ConfidenceScorer

    scorer = ConfidenceScorer()
    # High RCT signal → canonical RCT (never STRONG / never MR_VALIDATED)
    result = scorer.score(
        rct_count=3,
        obs_count=0,
        sample_size=500,
        biomarker_match=True,
        mechanism_specificity=0.8,
        is_fda_approved=False,
    )
    assert result["evidence_tier"] == "RCT"
    assert result["evidence_tier"] != "STRONG"
    assert result["evidence_tier"] != "MR_VALIDATED"

    weak = scorer.score(obs_count=1, sample_size=20)
    assert weak["evidence_tier"] in ("OBSERVATIONAL", "INSUFFICIENT")
    assert weak["evidence_tier"] not in ("STRONG", "MODERATE", "WEAK", "MR_VALIDATED")


def test_marcus_archetype_copy_is_proxy_honest():
    from tests.cohorts.patient_archetypes import MARCUS

    blob = " ".join(
        [
            MARCUS.clinical_story,
            MARCUS.stress_test,
            *MARCUS.expected_findings,
        ]
    )
    assert "Metformin (MR_VALIDATED" not in blob
    assert "Metformin tier=MR_VALIDATED" not in blob
    assert "RCT" in blob and "proxy" in blob.lower()
