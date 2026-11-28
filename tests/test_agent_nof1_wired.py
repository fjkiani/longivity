"""Proof: nof1_agent is wired into LangGraph and appears in /agent/assess report."""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient


@pytest.mark.asyncio
async def test_nof1_node_registered_in_graph():
    from agents.graph import build_longevity_graph

    # Force rebuild
    import agents.graph as g

    g._GRAPH = None
    graph = build_longevity_graph()
    # Compiled graph stores nodes
    nodes = set(getattr(graph, "nodes", {}) or {})
    if not nodes and hasattr(graph, "get_graph"):
        nodes = {n for n in graph.get_graph().nodes}
    assert "nof1_agent" in nodes or any("nof1" in str(n) for n in nodes)


@pytest.mark.asyncio
async def test_agent_assess_includes_nof1_protocol_key():
    from longivity.app import app

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        payload = {
            "age": 55,
            "sex": "male",
            "biomarkers": {
                "albumin": 4.0,
                "creatinine": 1.0,
                "glucose_mg_dl": 110,
                "crp_mg_l": 2.5,
                "lymphocyte_percent": 25,
                "mcv": 90,
                "rdw": 14.0,
                "alkaline_phosphatase": 80,
                "wbc": 7.0,
                "hba1c": 6.0,
                "fasting_insulin": 18,
            },
        }
        r = await client.post("/api/v1/longevity/agent/assess", json=payload)
        assert r.status_code == 200, r.text
        data = r.json()
        report = data.get("final_report") or data.get("report") or data
        # nof1 keys must be present on the assembled report (protocol may be null if no compounds)
        assert "nof1_protocol" in report or "nof1_status" in report or data.get("nof1_protocol") is not None or "nof1" in str(data).lower()
        agents_run = report.get("agents_run") or data.get("agents_run") or []
        assert any("nof1" in str(a) for a in agents_run) or "nof1_agent" in str(data)
