"""Goff 2014 PCE regression — White Female must never clamp to 100% (PMID 24222018)."""
from __future__ import annotations

from longivity.services.cardiovascular_risk import compute_ascvd_risk, PCE_COEFFICIENTS


def test_healthy_white_female_age45_low_risk():
    """Healthy white F age=45 TC=170 HDL=65 SBP=110 → risk_pct < 5 (never 100)."""
    r = compute_ascvd_risk(
        age=45, sex="F", total_cholesterol=170, hdl_cholesterol=65,
        systolic_bp=110, bp_treatment=False, diabetes=False, smoker=False, race="white",
    )
    assert r["status"] == "SUCCESS"
    pct = float(r["ten_year_ascvd_risk_pct"])
    assert pct != 100.0
    assert pct < 5.0, f"expected <5%, got {pct}"


def test_healthy_white_female_age55_moderate_band():
    """Healthy white F age=55 TC=180 HDL=55 SBP=120 untreated → 0.1 < risk < 15."""
    r = compute_ascvd_risk(
        age=55, sex="F", total_cholesterol=180, hdl_cholesterol=55,
        systolic_bp=120, bp_treatment=False, diabetes=False, smoker=False, race="white",
    )
    assert r["status"] == "SUCCESS"
    pct = float(r["ten_year_ascvd_risk_pct"])
    assert pct != 100.0
    assert 0.1 < pct < 15.0, f"expected (0.1, 15), got {pct}"


def test_white_female_has_ln_age_squared():
    coef = PCE_COEFFICIENTS[("F", "white")]
    assert coef["ln_age"] == -29.799
    assert coef["ln_age_squared"] == 4.884
    assert coef["mean_coef_sum"] == -29.18
    assert coef["baseline_survival"] == 0.9665


def test_aa_female_smoker_diabetes_goff2014():
    """AA female smoker/diabetes coeffs were scrambled; Goff Table A: 0.6910 / 0.8743."""
    coef = PCE_COEFFICIENTS[("F", "aa")]
    assert coef["smoker"] == 0.6910
    assert coef["diabetes"] == 0.8743
    assert coef["ln_age_x_hdl"] == 4.4748
    assert coef["ln_age_x_treated_sbp"] == -6.4321


def test_white_male_and_aa_male_table_a_anchors():
    mw = PCE_COEFFICIENTS[("M", "white")]
    assert mw["ln_age"] == 12.344
    assert mw["mean_coef_sum"] == 61.18
    assert mw["baseline_survival"] == 0.9144
    maa = PCE_COEFFICIENTS[("M", "aa")]
    assert maa["ln_age"] == 2.469
    assert maa["mean_coef_sum"] == 19.54
    assert maa["baseline_survival"] == 0.8954
