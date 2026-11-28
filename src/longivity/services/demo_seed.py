"""In-process demo clinic seeding (idempotent)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from longivity.core.security import hash_password
from longivity.db.models import (
    BiomarkerPanel,
    Clinic,
    ClinicUser,
    PanelValue,
    Patient,
    PatientEvent,
    TestOrder,
    TestOrderResult,
)
from longivity.services.patient_event_service import record_event

logger = logging.getLogger(__name__)

# Per-patient clinical journey so clinic intelligence spans ≥4 PatientState values.
# coverage=high pads tier_1 markers to ≥80% so states past DATA_INCOMPLETE are reachable.
DEMO_JOURNEYS: dict[str, dict] = {
    "DEMO-001": {
        # High tier-1 coverage, assessment never run → ASSESSMENT_PENDING
        "coverage": "high",
        "events": [],
        "drive_hallmarks": False,
    },
    "DEMO-002": {
        # Silent AD risk + pending order → ORDER_PENDING
        "coverage": "partial",
        "events": ["test_order_generated"],
        "drive_hallmarks": False,
    },
    "DEMO-003": {
        # CVD clinical outliers (LDL/ApoB) preserved — escalations keep DATA_INCOMPLETE
        "coverage": "partial",
        "events": [],
        "drive_hallmarks": False,
    },
    "DEMO-004": {
        # Full coverage + fresh assessment, hallmarks active → COMPOUND_CANDIDATE
        "coverage": "high",
        "events": ["assessment_run"],
        "drive_hallmarks": True,
    },
    "DEMO-005": {
        # Full coverage + assessment + compound started → MONITORING
        "coverage": "high",
        "events": ["assessment_run", "compound_started"],
        "drive_hallmarks": True,
    },
    "DEMO-006": {
        # Exceptional aging, incomplete specialty panel → DATA_INCOMPLETE
        "coverage": "partial",
        "events": ["test_order_generated", "test_order_approved"],
        "drive_hallmarks": False,
    },
}


# Registry keys that match escalation_rules.json — used ONLY to fill missing
# tier_1 slots. Existing clinical values (e.g. DEMO-003 LDL/ApoB) are preserved.
_SAFE_ESCALATION_VALUES: dict[str, float] = {
    "glucose": 90.0,
    "fasting_glucose": 90.0,
    "hba1c": 5.2,
    "fasting_insulin": 6.0,
    "homa_ir": 1.0,
    "hscrp": 0.8,
    "hscrp_inflam": 0.8,
    "ldl_c": 100.0,
    "triglycerides": 100.0,
    "hdl_c": 55.0,
    "apob": 70.0,
    "alt": 25.0,
    "ggt": 25.0,
    "albumin": 4.2,
    "ferritin": 80.0,
    "homocysteine": 8.0,
    "uric_acid": 5.0,
    "vitamin_d_25oh": 40.0,
    "il6": 1.5,
    "cea": 1.0,
    "ca_125": 20.0,
    "ferritin_inflam": 80.0,
    "lymphocyte_pct": 28.0,
    "alp": 70.0,
    # Hormone floors (ESC-022/023 trigger below 400/300)
    "testosterone_total": 450.0,
    "free_testosterone": 10.0,
    "estradiol": 40.0,
}

# Registry-keyed hallmark drivers (no dual alias padding).
# Keep glucose/hscrp below escalation thresholds so high-coverage patients can
# leave DATA_INCOMPLETE while PhenoAge hallmarks still fire on CBC/ALP/RDW.
_HALLMARK_DRIVER_VALUES: dict[str, float] = {
    "glucose": 95.0,       # ESC-001 triggers at >100
    "hscrp": 1.5,          # ESC-014 triggers at >3.0
    "rdw": 17.0,
    "lymphocyte_pct": 12.0,
    "wbc": 11.5,
    "alp": 140.0,
    "mcv": 100.0,
    "creatinine": 1.15,
    "albumin": 3.7,
}


def _canonicalize_panel_values(values: list[dict]) -> list[dict]:
    """Collapse DEMO aliases onto registry marker_key (one value per canonical key)."""
    from longivity.services.marker_alias_normalizer import canonical_marker_key

    by_key: dict[str, dict] = {}
    for v in values:
        raw = dict(v)
        key = canonical_marker_key(str(raw.get("marker_key") or ""))
        raw["marker_key"] = key
        # Prefer first write; later duplicates of the same canonical key drop
        if key not in by_key:
            by_key[key] = raw
    return list(by_key.values())


def _tier1_pad_values(
    existing_values: list[dict],
    sex: str | None,
    *,
    drive_hallmarks: bool = False,
) -> list[dict]:
    """
    Ensure ≥80% tier_1 coverage for high-coverage journeys.

    - Canonicalize aliases first (glucose_mg_dl→glucose, crp→hscrp, …).
    - Fill missing tier_1 slots with safe (non-escalating) values only.
    - Neutralize all escalations so the patient can leave DATA_INCOMPLETE.
      (DEMO-003 keeps elevated LDL/ApoB via coverage=partial — never padded.)
    - When drive_hallmarks=True, elevate registry hallmark drivers in-place
      (no dual healthy-hscrp + sick-crp padding).
    """
    from longivity.services.biomarker_registry_service import get_all_markers

    by_key: dict[str, dict] = {
        v["marker_key"]: dict(v) for v in _canonicalize_panel_values(existing_values)
    }
    # CVD phenotype markers must survive neutralization when pad is invoked
    # (DEMO-003 LDL 168 / ApoB 115). Routine escalators (glucose/hscrp) still clear
    # so high-coverage journeys can leave DATA_INCOMPLETE.
    _PRESERVE_OUTLIERS = frozenset({"ldl_c", "apob"})
    preserved_outliers = {k for k in by_key if k in _PRESERVE_OUTLIERS}

    for m in get_all_markers():
        if m.get("ordering_tier") != "tier_1":
            continue
        key = m.get("marker_key")
        if not key:
            continue
        if m.get("sex_specific") and sex:
            domain = m.get("domain", "")
            if sex.lower() == "male" and domain == "hormones_female":
                continue
            if sex.lower() == "female" and domain == "hormones_male":
                continue
        # Fill missing only — never invent dual alias keys alongside canonical ones
        if key in by_key:
            continue
        if key in _SAFE_ESCALATION_VALUES:
            value = _SAFE_ESCALATION_VALUES[key]
        else:
            lo = m.get("longevity_optimal_low")
            hi = m.get("longevity_optimal_high")
            if lo is None:
                lo = m.get("clinical_low")
            if hi is None:
                hi = m.get("clinical_high")
            try:
                if lo is not None and hi is not None:
                    value = float(lo) + 0.35 * (float(hi) - float(lo))
                elif lo is not None:
                    value = float(lo)
                elif hi is not None:
                    value = float(hi) * 0.5
                else:
                    value = 80.0
            except (TypeError, ValueError):
                value = 80.0
        by_key[key] = {
            "marker_key": key,
            "marker_display": m.get("display_name") or key,
            "value": value,
            "unit": m.get("unit"),
            "ref_low": m.get("clinical_low"),
            "ref_high": m.get("clinical_high"),
            "flag": None,
        }

    # High-coverage journeys clear escalations on non-outlier keys so states can
    # progress past DATA_INCOMPLETE. DEMO-003 LDL/ApoB are never rewritten here.
    try:
        import json
        from pathlib import Path
        from longivity.services.test_ordering_agent import apply_escalation_rules

        rules_path = (
            Path(__file__).resolve().parent.parent / "resources" / "escalation_rules.json"
        )
        raw = json.loads(rules_path.read_text())
        rules = raw if isinstance(raw, list) else raw.get("rules", [])
        for _ in range(8):
            latest = {k: float(v["value"]) for k, v in by_key.items()}
            triggered = apply_escalation_rules(latest, set(latest)).get("triggered_rules") or []
            if not triggered:
                break
            for rule in triggered:
                mk = rule.get("trigger_marker")
                if not mk or mk in preserved_outliers:
                    continue
                op = None
                thr = None
                for r in rules:
                    if r.get("rule_id") == rule.get("rule_id"):
                        op = r.get("condition_operator", "gt")
                        thr = r.get("condition_threshold")
                        break
                if thr is None:
                    # Fall back to safe table when rule threshold is null
                    if mk in _SAFE_ESCALATION_VALUES:
                        prev = by_key.get(mk) or {"marker_key": mk, "marker_display": mk}
                        by_key[mk] = {**prev, "value": _SAFE_ESCALATION_VALUES[mk], "marker_key": mk}
                    continue
                thr_f = float(thr)
                if op == "lt":
                    new_val = thr_f + max(1.0, abs(thr_f) * 0.1)
                else:
                    new_val = thr_f - max(0.05, abs(thr_f) * 0.05)
                # Prefer explicit safe table when available (avoids oscillation)
                if mk in _SAFE_ESCALATION_VALUES:
                    safe = _SAFE_ESCALATION_VALUES[mk]
                    if op == "lt" and safe > thr_f:
                        new_val = safe
                    elif op != "lt" and safe < thr_f:
                        new_val = safe
                prev = by_key.get(mk) or {
                    "marker_key": mk,
                    "marker_display": mk,
                    "unit": None,
                    "ref_low": None,
                    "ref_high": None,
                    "flag": None,
                }
                by_key[mk] = {**prev, "value": new_val, "marker_key": mk}
    except Exception as e:
        logger.warning("Escalation neutralization failed: %s", e)

    # Apply hallmark drivers AFTER neutralization (values stay below ESC thresholds).
    if drive_hallmarks:
        for key, value in _HALLMARK_DRIVER_VALUES.items():
            prev = by_key.get(key) or {
                "marker_key": key,
                "marker_display": key,
                "unit": None,
                "ref_low": None,
                "ref_high": None,
                "flag": "H",
            }
            by_key[key] = {**prev, "value": value, "marker_key": key, "flag": "H"}

    return list(by_key.values())


async def _record_journey_events(
    db: AsyncSession,
    *,
    patient: Patient,
    clinic_id: str,
    last_panel: BiomarkerPanel | None,
    journey: dict,
) -> None:
    """Append demo journey events after the latest panel draw time."""
    from datetime import timedelta

    base = last_panel.drawn_at if last_panel and last_panel.drawn_at else datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    cursor = base + timedelta(hours=1)

    for event_type in journey.get("events") or []:
        payload: dict = {"demo_seed": True, "mrn": patient.mrn}
        if event_type == "test_order_generated":
            payload.update({"order_id": f"demo-order-{patient.mrn}", "panels_recommended": 3, "total_cost": 450.0})
        elif event_type == "test_order_approved":
            payload.update({"order_id": f"demo-order-{patient.mrn}", "panels_approved": 3})
        elif event_type == "assessment_run":
            payload.update({
                "panel_id": last_panel.id if last_panel else None,
                "phenoage_estimate": None,
                "age_acceleration": None,
                "hallmarks_activated": ["nutrient_sensing", "altered_intercellular_communication"],
            })
        elif event_type == "compound_started":
            payload.update({"compound_id": "urolithin_a", "dose": "1000mg"})
        event = await record_event(
            db,
            patient.id,
            clinic_id,
            event_type=event_type,
            payload=payload,
            source="system",
        )
        event.event_at = cursor
        cursor = cursor + timedelta(hours=1)


async def _wipe_patient_graph(db: AsyncSession, patient: Patient) -> None:
    """
    Delete a patient and dependents in FK-safe order.

    SQLite (Render demo fallback) does not ON DELETE CASCADE for patient FKs;
    ORM delete(patient) alone tries to NULL biomarker_panels.patient_id → IntegrityError.
    """
    panels = (
        await db.execute(
            select(BiomarkerPanel).where(BiomarkerPanel.patient_id == patient.id)
        )
    ).scalars().all()
    panel_ids = [p.id for p in panels]

    if panel_ids:
        # Detach test_order_results → panel before deleting panels
        results = (
            await db.execute(
                select(TestOrderResult).where(
                    TestOrderResult.result_panel_id.in_(panel_ids)
                )
            )
        ).scalars().all()
        for r in results:
            r.result_panel_id = None

        for panel in panels:
            vals = (
                await db.execute(
                    select(PanelValue).where(PanelValue.panel_id == panel.id)
                )
            ).scalars().all()
            for v in vals:
                await db.delete(v)
            await db.delete(panel)

    orders = (
        await db.execute(select(TestOrder).where(TestOrder.patient_id == patient.id))
    ).scalars().all()
    for order in orders:
        order_results = (
            await db.execute(
                select(TestOrderResult).where(TestOrderResult.order_id == order.id)
            )
        ).scalars().all()
        for r in order_results:
            await db.delete(r)
        await db.delete(order)

    events = (
        await db.execute(
            select(PatientEvent).where(PatientEvent.patient_id == patient.id)
        )
    ).scalars().all()
    for event in events:
        await db.delete(event)

    await db.delete(patient)


def _session_factory():
    """Always resolve the live sessionmaker (engine may be swapped at startup)."""
    from longivity.db.database import AsyncSessionLocal

    return AsyncSessionLocal

DEMO_EMAIL = "demo@longivity.ai"
DEMO_PASSWORD = "DemoPass2026!"
DEMO_CLINIC_NAME = "Longevity Demo Clinic"
DEMO_CLINIC_NAME_LEGACY = "Longivity Demo Clinic"
DEMO_MRN_PREFIX = "DEMO-"

# ── Patient profiles ──────────────────────────────────────────────────────────
# PhenoAge values confirmed by running run_longevity_assessment_level0() on each profile.

DEMO_PATIENTS = [
    {
        "mrn": "DEMO-001",
        "first_name": "Robert",
        "last_name": "Chen",
        "date_of_birth": "1967-03-14",
        "sex": "male",
        "notes": "Pre-diabetes progressing to T2D. Glucose 118, HbA1c 6.2%, HOMA-IR ~10.5. NHANES 50s reference + ESC-001/002/003.",
        "panels": [
            {
                "drawn_at": "2025-11-15T08:30:00Z",
                "source": "quest",
                "lab_name": "Quest Diagnostics",
                "notes": "Baseline metabolic panel",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 3.9,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 1.12, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 118.0,"unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": "H"},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 4.8,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 21.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 94.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 15.6, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": "H"},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 98.0, "unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 9.2,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "hba1c",               "marker_display": "HbA1c",                      "value": 6.2,  "unit": "%",         "ref_low": 4.0,  "ref_high": 5.6,   "flag": "H"},
                    {"marker_key": "fasting_insulin",     "marker_display": "Fasting Insulin",            "value": 22.0, "unit": "uIU/mL",    "ref_low": 2.6,  "ref_high": 24.9,  "flag": None},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 18.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": "L"},
                    {"marker_key": "triglycerides",       "marker_display": "Triglycerides",              "value": 195.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 150,   "flag": "H"},
                    {"marker_key": "alt",                 "marker_display": "ALT",                        "value": 48.0, "unit": "U/L",       "ref_low": 7,    "ref_high": 40,    "flag": "H"},
                ],
            },
            {
                "drawn_at": "2026-05-15T08:30:00Z",
                "source": "quest",
                "lab_name": "Quest Diagnostics",
                "notes": "6-month follow-up — metformin 500mg BID + berberine 500mg TID initiated",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.1,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 1.08, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 104.0,"unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": "H"},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 2.1,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": None},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 25.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 92.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 14.2, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": None},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 82.0, "unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 7.8,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "hba1c",               "marker_display": "HbA1c",                      "value": 5.8,  "unit": "%",         "ref_low": 4.0,  "ref_high": 5.6,   "flag": "H"},
                    {"marker_key": "fasting_insulin",     "marker_display": "Fasting Insulin",            "value": 14.0, "unit": "uIU/mL",    "ref_low": 2.6,  "ref_high": 24.9,  "flag": None},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 38.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": None},
                    {"marker_key": "triglycerides",       "marker_display": "Triglycerides",              "value": 148.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 150,   "flag": None},
                    {"marker_key": "alt",                 "marker_display": "ALT",                        "value": 32.0, "unit": "U/L",       "ref_low": 7,    "ref_high": 40,    "flag": None},
                ],
            },
        ],
    },
    {
        "mrn": "DEMO-002",
        "first_name": "Elena",
        "last_name": "Vasquez",
        "date_of_birth": "1973-07-22",
        "sex": "female",
        "notes": "Alzheimer's risk — silent. APOE e4/e4 (8-12x AD risk) + MTHFR compound het. Perfect labs hide dangerous genetics. LonGenity dataset.",
        "panels": [
            {
                "drawn_at": "2025-10-22T09:00:00Z",
                "source": "labcorp",
                "lab_name": "LabCorp",
                "notes": "Annual wellness panel + genetic screening",
                "raw_json": {
                    "variants": {
                        "rs429358": {"genotype": "CC", "gene": "APOE", "effect": "e4_allele"},
                        "rs7412":   {"genotype": "CC", "gene": "APOE", "effect": "e3_allele"},
                        "rs1801133":{"genotype": "CT", "gene": "MTHFR", "variant": "C677T_het"},
                        "rs1801131":{"genotype": "AC", "gene": "MTHFR", "variant": "A1298C_het"}
                    },
                    "apoe_diplotype": "e4/e4",
                    "mthfr_status": "compound_heterozygous",
                    "mthfr_enzyme_activity_pct": 50
                },
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.9,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 0.78, "unit": "mg/dL",     "ref_low": 0.5,  "ref_high": 1.1,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 82.0, "unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": None},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 0.3,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": None},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 35.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 87.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 12.2, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": None},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 48.0, "unit": "U/L",       "ref_low": 33,   "ref_high": 115,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 4.8,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "homocysteine",        "marker_display": "Homocysteine",               "value": 14.2, "unit": "umol/L",    "ref_low": 0,    "ref_high": 10.4,  "flag": "H"},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 28.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": "L"},
                    {"marker_key": "folate_serum",        "marker_display": "Folate, Serum",              "value": 6.2,  "unit": "ng/mL",     "ref_low": 3.4,  "ref_high": 17.0,  "flag": None},
                    {"marker_key": "ldl_c",               "marker_display": "LDL Cholesterol",            "value": 142.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 130,   "flag": "H"},
                ],
            },
        ],
    },
    {
        "mrn": "DEMO-003",
        "first_name": "Marcus",
        "last_name": "Webb",
        "date_of_birth": "1978-11-05",
        "sex": "male",
        "notes": "Cardiovascular disease — early subclinical. CRP 3.8, LDL 168, ApoB 115. Annual physical missed it. NHANES 40s + MESA calibration.",
        "panels": [
            {
                "drawn_at": "2025-12-03T07:45:00Z",
                "source": "quest",
                "lab_name": "Quest Diagnostics",
                "notes": "Comprehensive cardiovascular panel",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.4,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 0.98, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 99.0, "unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": None},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 3.8,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 20.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 92.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 14.5, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": None},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 78.0, "unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 8.4,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "ldl_c",               "marker_display": "LDL Cholesterol",            "value": 168.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 130,   "flag": "H"},
                    {"marker_key": "triglycerides",       "marker_display": "Triglycerides",              "value": 220.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 150,   "flag": "H"},
                    {"marker_key": "apob",                "marker_display": "Apolipoprotein B",           "value": 115.0,"unit": "mg/dL",     "ref_low": 0,    "ref_high": 90,    "flag": "H"},
                    {"marker_key": "homocysteine",        "marker_display": "Homocysteine",               "value": 12.8, "unit": "umol/L",    "ref_low": 0,    "ref_high": 10.4,  "flag": "H"},
                    {"marker_key": "omega3_index",        "marker_display": "Omega-3 Index",              "value": 4.2,  "unit": "%",         "ref_low": 8,    "ref_high": 12,    "flag": "L"},
                    {"marker_key": "hdl_c",               "marker_display": "HDL Cholesterol",            "value": 38.0, "unit": "mg/dL",     "ref_low": 40,   "ref_high": 100,   "flag": "L"},
                ],
            },
        ],
    },
    {
        "mrn": "DEMO-004",
        "first_name": "Diana",
        "last_name": "Park",
        "date_of_birth": "1971-04-18",
        "sex": "female",
        "notes": "Cancer risk pattern. BRCA2 pathogenic het + CHEK2 rs17879961 CT. Ferritin 320, IL-6 7.8, CEA 4.2. DNA repair gene panel + biomarker_registry cancer_markers.",
        "panels": [
            {
                "drawn_at": "2025-09-18T10:15:00Z",
                "source": "labcorp",
                "lab_name": "LabCorp",
                "notes": "Comprehensive cancer risk + inflammatory panel",
                "raw_json": {
                    "dna_repair": {
                        "BRCA2": {
                            "variant": "pathogenic_het",
                            "pathway": "homologous_recombination",
                            "clinical_significance": "Pathogenic",
                            "lifetime_breast_cancer_risk_pct": 45,
                            "lifetime_ovarian_cancer_risk_pct": 11
                        },
                        "CHEK2": {
                            "rsid": "rs17879961",
                            "hgvs": "p.Ile157Thr",
                            "genotype": "CT",
                            "enzyme_activity_score": 0.45,
                            "pathway": "dna_damage_response",
                            "pmid": "28199506"
                        }
                    }
                },
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.0,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 0.88, "unit": "mg/dL",     "ref_low": 0.5,  "ref_high": 1.1,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 96.0, "unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": None},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 5.2,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 17.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": "L"},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 95.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 15.9, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": "H"},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 108.0,"unit": "U/L",       "ref_low": 33,   "ref_high": 115,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 10.2, "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "ferritin_inflam",     "marker_display": "Ferritin",                   "value": 320.0,"unit": "ng/mL",     "ref_low": 12,   "ref_high": 200,   "flag": "H"},
                    {"marker_key": "il6",                 "marker_display": "Interleukin-6",              "value": 7.8,  "unit": "pg/mL",     "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "cea",                 "marker_display": "CEA",                        "value": 4.2,  "unit": "ng/mL",     "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "ca_125",              "marker_display": "CA-125",                     "value": 38.0, "unit": "U/mL",      "ref_low": 0,    "ref_high": 35,    "flag": "H"},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 16.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": "L"},
                ],
            },
            {
                "drawn_at": "2026-03-18T10:15:00Z",
                "source": "labcorp",
                "lab_name": "LabCorp",
                "notes": "6-month follow-up — vitamin D3 4000IU + sulforaphane 400mg + surveillance imaging ordered",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.2,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 0.85, "unit": "mg/dL",     "ref_low": 0.5,  "ref_high": 1.1,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 93.0, "unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": None},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 2.8,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": None},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 22.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 93.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 14.8, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": "H"},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 92.0, "unit": "U/L",       "ref_low": 33,   "ref_high": 115,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 8.1,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "ferritin_inflam",     "marker_display": "Ferritin",                   "value": 195.0,"unit": "ng/mL",     "ref_low": 12,   "ref_high": 200,   "flag": None},
                    {"marker_key": "il6",                 "marker_display": "Interleukin-6",              "value": 3.2,  "unit": "pg/mL",     "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "cea",                 "marker_display": "CEA",                        "value": 2.1,  "unit": "ng/mL",     "ref_low": 0,    "ref_high": 3.0,   "flag": None},
                    {"marker_key": "ca_125",              "marker_display": "CA-125",                     "value": 28.0, "unit": "U/mL",      "ref_low": 0,    "ref_high": 35,    "flag": None},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 52.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": None},
                ],
            },
        ],
    },
    {
        "mrn": "DEMO-005",
        "first_name": "Thomas",
        "last_name": "Rivera",
        "date_of_birth": "1953-08-30",
        "sex": "male",
        "notes": "Sarcopenia + multi-system aging. Albumin 3.4, testosterone 245, grip strength 22kg. InCHIANTI/BLSA reference values.",
        "panels": [
            {
                "drawn_at": "2025-08-07T08:00:00Z",
                "source": "manual",
                "lab_name": "Primary Care Office",
                "notes": "Baseline — referred for falls risk assessment",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 3.4,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": "L"},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 1.22, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 118.0,"unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": "H"},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 5.1,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 16.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": "L"},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 97.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 16.2, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": "H"},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 118.0,"unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 9.4,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "testosterone_total",  "marker_display": "Testosterone, Total",        "value": 245.0,"unit": "ng/dL",     "ref_low": 300,  "ref_high": 1000,  "flag": "L"},
                    {"marker_key": "dhea_s",              "marker_display": "DHEA-S",                     "value": 52.0, "unit": "ug/dL",     "ref_low": 100,  "ref_high": 500,   "flag": "L"},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 14.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": "L"},
                    {"marker_key": "grip_strength",       "marker_display": "Grip Strength",              "value": 22.0, "unit": "kg",        "ref_low": 26,   "ref_high": 60,    "flag": "L"},
                ],
            },
            {
                "drawn_at": "2026-02-07T08:00:00Z",
                "source": "manual",
                "lab_name": "Primary Care Office",
                "notes": "6-month follow-up — urolithin A 1000mg + L-carnitine 2g + testosterone optimization initiated",
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 3.7,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 1.18, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 108.0,"unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": "H"},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 3.2,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": "H"},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 20.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 95.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 14.8, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": "H"},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 102.0,"unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 8.2,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "testosterone_total",  "marker_display": "Testosterone, Total",        "value": 310.0,"unit": "ng/dL",     "ref_low": 300,  "ref_high": 1000,  "flag": None},
                    {"marker_key": "dhea_s",              "marker_display": "DHEA-S",                     "value": 88.0, "unit": "ug/dL",     "ref_low": 100,  "ref_high": 500,   "flag": "L"},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 42.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": None},
                    {"marker_key": "grip_strength",       "marker_display": "Grip Strength",              "value": 26.0, "unit": "kg",        "ref_low": 26,   "ref_high": 60,    "flag": None},
                ],
            },
        ],
    },
    {
        "mrn": "DEMO-006",
        "first_name": "James",
        "last_name": "Okafor",
        "date_of_birth": "1957-01-12",
        "sex": "male",
        "notes": "Exceptional aging — centenarian pattern. FOXO3 G/G + CETP A/A + KLOTHO T/T. Stress test: system must avoid false positives. LonGenity dataset.",
        "panels": [
            {
                "drawn_at": "2025-10-05T09:30:00Z",
                "source": "quest",
                "lab_name": "Quest Diagnostics",
                "notes": "Annual longevity panel",
                "raw_json": {
                    "variants": {
                        "rs2802292": {"genotype": "GG", "gene": "FOXO3",  "effect": "homozygous_protective", "beta_years": -0.326},
                        "rs5882":    {"genotype": "AA", "gene": "CETP",   "effect": "homozygous_protective", "beta_years": -0.256},
                        "rs9536314": {"genotype": "TT", "gene": "KLOTHO", "effect": "homozygous_protective", "beta_years": -0.396}
                    },
                    "longevity_prs_note": "Timmers 2019 parental lifespan GWAS. Protective alleles at FOXO3/CETP/KLOTHO loci."
                },
                "values": [
                    {"marker_key": "albumin",             "marker_display": "Albumin",                    "value": 4.7,  "unit": "g/dL",      "ref_low": 3.5,  "ref_high": 5.0,   "flag": None},
                    {"marker_key": "creatinine",          "marker_display": "Creatinine",                 "value": 0.82, "unit": "mg/dL",     "ref_low": 0.7,  "ref_high": 1.3,   "flag": None},
                    {"marker_key": "glucose_mg_dl",       "marker_display": "Glucose, Fasting",           "value": 84.0, "unit": "mg/dL",     "ref_low": 70,   "ref_high": 99,    "flag": None},
                    {"marker_key": "crp",                 "marker_display": "hsCRP",                      "value": 0.2,  "unit": "mg/L",      "ref_low": 0,    "ref_high": 3.0,   "flag": None},
                    {"marker_key": "lymphocyte_percent",  "marker_display": "Lymphocyte %",               "value": 34.0, "unit": "%",         "ref_low": 20,   "ref_high": 40,    "flag": None},
                    {"marker_key": "mcv",                 "marker_display": "MCV",                        "value": 87.0, "unit": "fL",        "ref_low": 80,   "ref_high": 100,   "flag": None},
                    {"marker_key": "rdw",                 "marker_display": "RDW",                        "value": 12.1, "unit": "%",         "ref_low": 11.5, "ref_high": 14.5,  "flag": None},
                    {"marker_key": "alkaline_phosphatase","marker_display": "Alkaline Phosphatase",       "value": 50.0, "unit": "U/L",       "ref_low": 44,   "ref_high": 147,   "flag": None},
                    {"marker_key": "wbc",                 "marker_display": "WBC",                        "value": 4.9,  "unit": "10^3/uL",   "ref_low": 4.5,  "ref_high": 11.0,  "flag": None},
                    {"marker_key": "hdl_c",               "marker_display": "HDL Cholesterol",            "value": 82.0, "unit": "mg/dL",     "ref_low": 40,   "ref_high": 100,   "flag": None},
                    {"marker_key": "ldl_c",               "marker_display": "LDL Cholesterol",            "value": 88.0, "unit": "mg/dL",     "ref_low": 0,    "ref_high": 130,   "flag": None},
                    {"marker_key": "triglycerides",       "marker_display": "Triglycerides",              "value": 68.0, "unit": "mg/dL",     "ref_low": 0,    "ref_high": 150,   "flag": None},
                    {"marker_key": "25oh_vitamin_d",      "marker_display": "Vitamin D, 25-OH",           "value": 58.0, "unit": "ng/mL",     "ref_low": 30,   "ref_high": 100,   "flag": None},
                    {"marker_key": "testosterone_total",  "marker_display": "Testosterone, Total",        "value": 620.0,"unit": "ng/dL",     "ref_low": 300,  "ref_high": 1000,  "flag": None},
                ],
            },
        ],
    },
]


# ── Async seed logic ──────────────────────────────────────────────────────────


async def _seed_patients_into_clinic(
    db: AsyncSession,
    clinic: Clinic,
    *,
    reset: bool = False,
    dry_run: bool = False,
    compute_intelligence: bool = True,
) -> int:
    """
    Seed DEMO_PATIENTS (+ journeys / PatientEvents) into an existing clinic.
    Shared by seed_demo_data and onboarding — one source of truth.
    Returns number of patients created.
    """
    created = 0
    for pdata in DEMO_PATIENTS:
        result = await db.execute(
            select(Patient).where(
                Patient.clinic_id == clinic.id,
                Patient.mrn == pdata["mrn"],
            )
        )
        existing = result.scalar_one_or_none()
        if existing and not reset:
            continue
        if existing and reset:
            await _wipe_patient_graph(db, existing)
            await db.flush()

        if dry_run:
            continue

        patient = Patient(
            clinic_id=clinic.id,
            mrn=pdata["mrn"],
            first_name=pdata["first_name"],
            last_name=pdata["last_name"],
            date_of_birth=pdata["date_of_birth"],
            sex=pdata["sex"],
            notes=pdata["notes"],
        )
        db.add(patient)
        await db.flush()

        journey = DEMO_JOURNEYS.get(pdata["mrn"], {"coverage": "partial", "events": []})
        last_panel: BiomarkerPanel | None = None
        panels_data = list(pdata["panels"])
        for idx, panel_data in enumerate(panels_data):
            values = _canonicalize_panel_values(list(panel_data["values"]))
            if journey.get("coverage") == "high" and idx == len(panels_data) - 1:
                values = _tier1_pad_values(
                    values,
                    pdata.get("sex"),
                    drive_hallmarks=bool(journey.get("drive_hallmarks")),
                )

            panel = BiomarkerPanel(
                patient_id=patient.id,
                drawn_at=datetime.fromisoformat(panel_data["drawn_at"].replace("Z", "+00:00")),
                source=panel_data.get("source", "manual"),
                lab_name=panel_data.get("lab_name"),
                notes=panel_data.get("notes"),
                raw_json=panel_data.get("raw_json"),
            )
            db.add(panel)
            await db.flush()
            for v in values:
                db.add(
                    PanelValue(
                        panel_id=panel.id,
                        marker_key=v["marker_key"],
                        marker_display=v.get("marker_display"),
                        value=v["value"],
                        unit=v.get("unit"),
                        ref_low=v.get("ref_low"),
                        ref_high=v.get("ref_high"),
                        flag=v.get("flag"),
                    )
                )
            await db.flush()
            await _record_panel_uploaded_event(
                db,
                patient_id=patient.id,
                clinic_id=clinic.id,
                panel=panel,
                panel_data={**panel_data, "values": values},
            )
            # Promote structured genetics from panel raw_json onto clinical_profile
            if panel_data.get("raw_json"):
                from longivity.services.clinical_profile_service import sync_genetics_from_panel

                await sync_genetics_from_panel(
                    patient, panel_data.get("raw_json"), panel_id=panel.id
                )
            last_panel = panel

        await _seed_clinical_profile_examples(
            patient, last_panel=last_panel, mrn=pdata["mrn"]
        )

        await _record_journey_events(
            db,
            patient=patient,
            clinic_id=clinic.id,
            last_panel=last_panel,
            journey=journey,
        )
        created += 1

    if not dry_run and compute_intelligence:
        await db.flush()
        result = await db.execute(
            select(Patient).where(
                Patient.clinic_id == clinic.id,
                Patient.mrn.like(f"{DEMO_MRN_PREFIX}%"),
            )
        )
        seeded_patients = result.scalars().all()
        from longivity.services.patient_intelligence_service import (
            compute_patient_intelligence,
        )
        for patient in seeded_patients:
            try:
                await compute_patient_intelligence(patient, db, force_refresh=True)
            except Exception as e:
                logger.warning(
                    "Intelligence computation failed for %s: %s",
                    patient.mrn,
                    e,
                )

    return created



async def _seed_clinical_profile_examples(
    patient: Patient,
    *,
    last_panel: BiomarkerPanel | None,
    mrn: str,
) -> None:
    """Populate meds/wearables/clocks for DEMO-001 and DEMO-005 (backfill-safe)."""
    from longivity.services.clinical_profile_service import apply_clinical_profile

    if mrn == "DEMO-001":
        panel_id = last_panel.id if last_panel is not None else None
        drawn = (
            last_panel.drawn_at.isoformat()
            if last_panel is not None and last_panel.drawn_at is not None
            else "2026-05-15T08:30:00+00:00"
        )
        apply_clinical_profile(
            patient,
            {
                "medications": ["metformin", "berberine", "vitamin_d"],
                "wearables": {
                    "captured_at": drawn,
                    "hrv_rmssd": 32.0,
                    "resting_hr": 72.0,
                    "sleep_score": 68.0,
                    "steps": 6200.0,
                    "vo2max": 34.0,
                },
                "epigenetic_clocks": {"grimAge": 61.0, "dunedinPACE": 1.08, "horvath": 59.0},
                "clock_records": [
                    {
                        "captured_at": drawn,
                        "panel_id": panel_id,
                        "chronological_age": 58.0,
                        "phenoage_estimate": 61.2,
                        "bio_age": 61.2,
                        "epigenetic": {"grimAge": 61.0, "dunedinPACE": 1.08, "horvath": 59.0},
                        "source": "demo_seed",
                    }
                ],
            },
        )
    elif mrn == "DEMO-005":
        panel_id = last_panel.id if last_panel is not None else None
        drawn = (
            last_panel.drawn_at.isoformat()
            if last_panel is not None and last_panel.drawn_at is not None
            else "2026-01-01T00:00:00+00:00"
        )
        apply_clinical_profile(
            patient,
            {
                "medications": ["rapamycin", "omega_3"],
                "wearables": {
                    "captured_at": drawn,
                    "hrv_rmssd": 58.0,
                    "resting_hr": 54.0,
                    "sleep_score": 86.0,
                    "steps": 11000.0,
                    "vo2max": 46.0,
                },
                "epigenetic_clocks": {"grimAge": 48.0, "dunedinPACE": 0.88, "horvath": 49.0},
                "clock_records": [
                    {
                        "captured_at": drawn,
                        "panel_id": panel_id,
                        "chronological_age": 52.0,
                        "phenoage_estimate": 48.5,
                        "bio_age": 48.5,
                        "epigenetic": {"grimAge": 48.0, "dunedinPACE": 0.88, "horvath": 49.0},
                        "source": "demo_seed",
                    }
                ],
            },
        )


async def _record_panel_uploaded_event(
    db: AsyncSession,
    *,
    patient_id: str,
    clinic_id: str,
    panel: BiomarkerPanel,
    panel_data: dict,
) -> PatientEvent:
    """Write a panel_uploaded PatientEvent aligned to the panel draw time."""
    drawn_at = panel.drawn_at
    drawn_at_str = (
        drawn_at.isoformat()
        if drawn_at is not None
        else panel_data.get("drawn_at")
    )
    event = await record_event(
        db,
        patient_id,
        clinic_id,
        event_type="panel_uploaded",
        payload={
            "panel_id": panel.id,
            "drawn_at": drawn_at_str,
            "source": panel_data.get("source", panel.source or "manual"),
            "lab_name": panel_data.get("lab_name") or panel.lab_name,
            "marker_count": len(panel_data.get("values") or []),
        },
        source="system",
    )
    if drawn_at is not None:
        event.event_at = drawn_at
    return event


async def seed_demo_data(
    *,
    reset: bool = False,
    dry_run: bool = False,
    db: Optional[AsyncSession] = None,
    compute_intelligence: bool = True,
) -> dict:
    """
    Idempotently seed demo clinic + user + DEMO_PATIENTS.
    Returns {"clinic_id", "patient_count", "email"}.
    """
    owns_session = db is None
    if owns_session:
        db = _session_factory()()

    try:
        result = await db.execute(
            select(Clinic).where(
                Clinic.name.in_([DEMO_CLINIC_NAME, DEMO_CLINIC_NAME_LEGACY])
            )
        )
        clinic = result.scalar_one_or_none()
        if clinic and clinic.name != DEMO_CLINIC_NAME:
            clinic.name = DEMO_CLINIC_NAME

        if clinic and reset:
            result = await db.execute(
                select(Patient).where(
                    Patient.clinic_id == clinic.id,
                    Patient.mrn.like(f"{DEMO_MRN_PREFIX}%"),
                )
            )
            demo_patients = result.scalars().all()
            for p in demo_patients:
                await _wipe_patient_graph(db, p)
            await db.flush()
            logger.info("Wiped %s demo patients", len(demo_patients))

        if not clinic:
            if dry_run:
                logger.info("[DRY RUN] Would create clinic: %s", DEMO_CLINIC_NAME)
            else:
                clinic = Clinic(name=DEMO_CLINIC_NAME)
                db.add(clinic)
                await db.flush()
                logger.info("Created clinic: %s (%s)", DEMO_CLINIC_NAME, clinic.id)

        result = await db.execute(select(ClinicUser).where(ClinicUser.email == DEMO_EMAIL))
        user = result.scalar_one_or_none()
        if not user:
            if dry_run:
                logger.info("[DRY RUN] Would create user: %s", DEMO_EMAIL)
            else:
                user = ClinicUser(
                    clinic_id=clinic.id,
                    email=DEMO_EMAIL,
                    hashed_password=hash_password(DEMO_PASSWORD),
                    full_name="Demo Clinician",
                    role="admin",
                )
                db.add(user)
                await db.flush()
                logger.info("Created user: %s", DEMO_EMAIL)
        else:
            # Ensure password stays current for demo login
            user.hashed_password = hash_password(DEMO_PASSWORD)
            user.clinic_id = clinic.id
            user.is_active = True

        created = await _seed_patients_into_clinic(
            db,
            clinic,
            reset=reset,
            dry_run=dry_run,
            compute_intelligence=compute_intelligence,
        )

        if not dry_run:
            await db.commit()

        result = await db.execute(
            select(func.count()).select_from(Patient).where(
                Patient.clinic_id == clinic.id,
                Patient.mrn.like(f"{DEMO_MRN_PREFIX}%"),
            )
        )
        count = int(result.scalar() or 0)
        return {
            "clinic_id": clinic.id if clinic else None,
            "patient_count": count,
            "created": created,
            "email": DEMO_EMAIL,
            "password": DEMO_PASSWORD,
            "clinic": DEMO_CLINIC_NAME,
        }
    finally:
        if owns_session:
            await db.close()


async def seed_demo_patients_for_clinic(
    clinic_id: str,
    *,
    db: Optional[AsyncSession] = None,
    reset: bool = False,
    compute_intelligence: bool = True,
) -> dict:
    """
    Seed canonical DEMO_PATIENTS (+ PatientEvents) into an existing clinic.
    Used by onboarding — replaces the old duplicate 3-patient seed.
    """
    owns_session = db is None
    if owns_session:
        db = _session_factory()()
    try:
        clinic = await db.get(Clinic, clinic_id)
        if not clinic:
            raise ValueError(f"Clinic not found: {clinic_id}")
        created = await _seed_patients_into_clinic(
            db,
            clinic,
            reset=reset,
            dry_run=False,
            compute_intelligence=compute_intelligence,
        )
        await db.commit()
        result = await db.execute(
            select(func.count()).select_from(Patient).where(
                Patient.clinic_id == clinic.id,
                Patient.mrn.like(f"{DEMO_MRN_PREFIX}%"),
            )
        )
        count = int(result.scalar() or 0)
        return {
            "clinic_id": clinic.id,
            "patient_count": count,
            "created": created,
        }
    finally:
        if owns_session:
            await db.close()


async def maybe_auto_seed_demo() -> Optional[dict]:
    """Seed demo data when Clinic table is empty and AUTO_SEED_DEMO is true."""
    import os
    if os.getenv("AUTO_SEED_DEMO", "true").lower() not in ("1", "true", "yes", "on"):
        return None

    # Ensure schema exists on the live engine (covers SQLite fallback races)
    from longivity.db.database import engine
    from longivity.db.models import Base as ModelBase

    async with engine.begin() as conn:
        await conn.run_sync(ModelBase.metadata.create_all)

    async with _session_factory()() as db:
        result = await db.execute(select(func.count()).select_from(Clinic))
        n = int(result.scalar() or 0)
        if n > 0:
            # Still ensure demo patients exist for the demo clinic
            result = await db.execute(
                select(Clinic).where(
                    Clinic.name.in_([DEMO_CLINIC_NAME, DEMO_CLINIC_NAME_LEGACY])
                )
            )
            clinic = result.scalar_one_or_none()
            if clinic:
                if clinic.name != DEMO_CLINIC_NAME:
                    clinic.name = DEMO_CLINIC_NAME
                    await db.flush()
                result = await db.execute(
                    select(func.count()).select_from(Patient).where(
                        Patient.clinic_id == clinic.id,
                        Patient.mrn.like(f"{DEMO_MRN_PREFIX}%"),
                    )
                )
                if int(result.scalar() or 0) >= 5:
                    await db.commit()
                    return None
            logger.info("AUTO_SEED_DEMO: demo patients missing — seeding")
            return await seed_demo_data(reset=False, db=db, compute_intelligence=True)
        logger.info("AUTO_SEED_DEMO: Clinic table empty — seeding demo clinic")
        return await seed_demo_data(reset=False, db=db, compute_intelligence=True)
