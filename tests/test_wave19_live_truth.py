"""Wave 19 — live truth hardening, report/profile wire, nav dead-ends."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_trust_anchors_ascvd_bands_not_0_100_rubber_stamp():
    """Soft-assert: leftover [0,100]% style validation bands must not survive."""
    trust = json.loads(
        (ROOT / "src" / "longivity" / "resources" / "benchmark" / "trust_anchors.json").read_text()
    )
    ascvd = next(a for a in trust["anchors"] if a["id"] == "ascvd_pce")
    ranges = ascvd["validated_ranges"]
    assert ranges.get("risk_range_pct") != [0, 100]
    assert "risk_range_pct" not in ranges or ranges["risk_range_pct"] != [0, 100]
    assert ranges["untreated_age55_tc210_hdl45_sbp130_M_pct"] == [2.0, 20.0]
    assert ranges["untreated_age55_tc210_hdl45_sbp130_F_pct"] == [0.1, 12.0]


def test_trust_anchors_metformin_is_proxy_not_mr_validated_compound():
    trust = json.loads(
        (ROOT / "src" / "longivity" / "resources" / "benchmark" / "trust_anchors.json").read_text()
    )
    met = next(a for a in trust["anchors"] if a["id"] == "mr_metformin")
    assert met["evidence_tier"] == "MR_PROXY"
    assert met.get("type") == "MR_PROXY"
    assert met.get("is_proxy") is True
    assert met["evidence_tier"] != "MR_VALIDATED"
    assert met.get("type") != "MR_VALIDATED"
    assert "proxy" in met["claim"].lower()


def test_no_leftover_0_100_pct_rubber_stamp_in_live_surfaces():
    """Scan live /science surfaces + eval for [0, 100]% theater (allow documented 'never')."""
    paths = [
        ROOT / "web" / "components" / "demo" / "BenchmarkPanel.tsx",
        ROOT / "web" / "app" / "science" / "page.tsx",
        ROOT / "tests" / "eval" / "run_api_eval.py",
        ROOT / "src" / "longivity" / "resources" / "benchmark" / "trust_anchors.json",
    ]
    rubber = re.compile(r"\[0,\s*100\]\s*%?")
    for path in paths:
        src = path.read_text()
        for m in rubber.finditer(src):
            window = src[max(0, m.start() - 80) : m.end() + 80].lower()
            assert "never" in window or "rubber" in window or "trivial" in window, (
                f"{path.name} still has bare [0,100] validation theater near: {window!r}"
            )


def test_benchmark_panel_disclaims_100_pass_theater():
    panel = (ROOT / "web" / "components" / "demo" / "BenchmarkPanel.tsx").read_text()
    assert "rubber-stamp" in panel.lower() or "rubber stamp" in panel.lower()
    assert "pinned" in panel.lower()
    assert "Risk value in [0, 100]% range verified" not in panel
    assert "clinically grounded" in panel.lower()

    science = (ROOT / "web" / "app" / "science" / "page.tsx").read_text()
    assert "100%" in science or "pinned" in science.lower()
    trust_panel = (ROOT / "web" / "components" / "TrustAnchorPanel.tsx").read_text()
    assert "All anchors verified" not in trust_panel
    assert "Pinned manifest" in trust_panel
    assert "MR_PROXY" in trust_panel


def test_research_tier_tone_does_not_paint_strong_as_mr_validated():
    page = (ROOT / "web" / "app" / "research" / "page.tsx").read_text()
    # STRONG must not share the MR_VALIDATED accent branch
    assert 't === "MR_VALIDATED" || t.includes("STRONG")' not in page
    assert 't === "MR_VALIDATED"' in page
    assert 't === "STRONG"' in page or "STRONG" in page


def test_report_and_overview_render_clinical_profile_spine():
    report = (ROOT / "web" / "app" / "patients" / "[id]" / "report" / "page.tsx").read_text()
    assert "getClinicalProfile" in report
    assert "medications" in report
    assert "wearables" in report
    assert "epigenetic_clocks" in report
    assert "body_comp" in report
    assert "active_nutrition_protocol" in report
    assert "evidenceTierLabel" in report
    assert "MR_PROXY" in report

    overview = (ROOT / "web" / "app" / "patients" / "[id]" / "page.tsx").read_text()
    assert "getClinicalProfile" in overview
    assert "putClinicalProfile" in overview
    assert "Epigenetic clocks" in overview
    assert "epigenetic_clocks" in overview
    assert "Medications & supplements" in overview
    assert "Wearables snapshot" in overview
    assert "body_comp" in overview
    assert "active_nutrition_protocol" in overview
    assert "DEXA" in overview or "Body composition" in overview


def test_dexa_nutrition_tabs_wire_clinical_profile_put():
    precision = (ROOT / "web" / "components" / "PrecisionSuitePanel.tsx").read_text()
    assert "putClinicalProfile" in precision
    assert "body_comp" in precision
    assert "getClinicalProfile" in precision

    patient = (ROOT / "web" / "app" / "patients" / "[id]" / "page.tsx").read_text()
    assert "active_nutrition_protocol" in patient
    assert "putClinicalProfile" in patient
    assert "setClinicalProfile(profileRes.clinical_profile)" in patient or (
        "setClinicalProfile" in patient and "active_nutrition_protocol" in patient
    )


def test_clinic_dashboard_is_sidebar_linked_not_orphan():
    sidebar = (ROOT / "web" / "components" / "Sidebar.tsx").read_text()
    assert 'href: "/clinic/dashboard"' in sidebar
    assert "Worklist" in sidebar
    clinic = ROOT / "web" / "app" / "clinic" / "dashboard" / "page.tsx"
    assert clinic.exists()


def test_evidence_utils_canonical_wave17_labels_only():
    utils = (ROOT / "web" / "lib" / "utils.ts").read_text()
    assert "MR Validated" in utils
    assert "MR Proxy" in utils
    assert 'RCT: "RCT"' in utils or "RCT:" in utils
    # Legacy STRONG must map to RCT label, never display as STRONG badge
    assert "STRONG: \"RCT\"" in utils or 'STRONG: "RCT"' in utils
    assert "Wave 17" in utils


def test_benchmark_trust_endpoint_maps_claim_field():
    from longivity.routers import benchmark as bench

    src = Path(bench.__file__).read_text()
    assert 'anchor.get("key_claim") or anchor.get("claim"' in src
    assert "is_proxy" in src
