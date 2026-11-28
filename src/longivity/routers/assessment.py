"""Assessment router — wire existing longevity services to persisted patient panels."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..core.deps import CurrentUser, DB
from ..db.models import BiomarkerPanel, Patient
from ..services.longevity_phenoage_level0 import run_longevity_assessment_level0
from ..services.longitudinal_service import compute_longitudinal_delta
from ..services.nof1_trial_engine import generate_nof1_protocol
from ..services.patient_event_service import record_assessment_run

router = APIRouter(prefix="/api/v1/patients", tags=["assessment"])

DEFAULT_COMPOUND_CANDIDATES = [
    "berberine",
    "omega_3",
    "metformin",
    "vitamin_d3",
    "coq10",
    "nad_precursor",
    "spermidine",
    "quercetin",
]

_CANONICAL_PHENOAGE_MARKERS = (
    "albumin",
    "creatinine",
    "glucose_serum",
    "crp_log",
    "lymphocyte_percent",
    "mcv",
    "rdw",
    "alkaline_phosphatase",
    "wbc",
)

_ACTIVE_HALLMARK_STATUSES = frozenset(
    {"PRIMARY_DRIVER", "SECONDARY_DRIVER", "ELEVATED", "ACTIVE"}
)
_OPTIMAL_HALLMARK_STATUSES = frozenset({"OPTIMAL", "NORMAL", "INACTIVE"})


def _panel_to_biomarkers(panel: BiomarkerPanel) -> dict[str, float]:
    """Convert a stored panel's values to the biomarker dict expected by assessment services."""
    from ..services.marker_alias_normalizer import expand_aliases_for_engines

    raw = {v.marker_key: v.value for v in (panel.values or [])}
    # Canonicalize DEMO aliases → registry keys, then expand engine aliases
    # so PhenoAge / ASCVD / hallmark scorers resolve glucose_mg_dl↔glucose etc.
    return expand_aliases_for_engines(raw)


def _age_from_dob(dob_str: str | None, at: datetime | None = None) -> int | None:
    if not dob_str:
        return None
    try:
        dob = datetime.strptime(dob_str, "%Y-%m-%d")
        ref = at or datetime.now()
        if ref.tzinfo is not None and dob.tzinfo is None:
            dob = dob.replace(tzinfo=ref.tzinfo)
        return ref.year - dob.year - ((ref.month, ref.day) < (dob.month, dob.day))
    except Exception:
        return None


def _accel_tier_from_estimate(
    estimate: float | None, acceleration: float | None
) -> tuple[str, str]:
    if estimate is None:
        return "PARTIAL", "Partial Panel"
    accel = acceleration if acceleration is not None else 0.0
    if accel <= -2:
        return "OPTIMAL", "Biologically Younger"
    if accel <= 2:
        return "NORMAL", "Age-Concordant"
    if accel <= 6:
        return "MODERATE", "Moderate Acceleration"
    return "ACCELERATED", "Significant Acceleration"


def _enrich_assessment_ui_compat(result: dict) -> dict:
    """Add UI-facing aliases (phenoage_result / hallmark_result / normalized compounds)."""
    pa = result.get("phenoage_analysis") or {}
    estimate = pa.get("phenoage_estimate")
    acceleration = pa.get("age_acceleration")
    all_components = pa.get("all_components") or []
    used_keys = {
        c.get("canonical_key")
        for c in all_components
        if isinstance(c, dict) and c.get("canonical_key")
    }
    missing = [k for k in _CANONICAL_PHENOAGE_MARKERS if k not in used_keys]
    components_used = pa.get("components_available")
    if components_used is None:
        components_used = len(used_keys)
    accel_tier, accel_label = _accel_tier_from_estimate(estimate, acceleration)

    result["phenoage_result"] = {
        "phenoage_estimate": estimate,
        "estimate": estimate,
        "phenoage_acceleration": acceleration,
        "age_acceleration": acceleration,
        "acceleration": acceleration,
        "accel_tier": accel_tier,
        "accel_tier_label": accel_label,
        "components_used": components_used,
        "missing_components": missing,
        "components_available": components_used,
        "components_total": pa.get("components_total", 9),
        "completeness_mode": pa.get("completeness_mode"),
        "all_components": all_components,
        "top_accelerators": pa.get("top_accelerators") or [],
    }

    narrative = result.get("hallmark_narrative") or {}
    hallmarks_activated: list[str] = []
    hallmark_scores: dict[str, float] = {}
    summary_bits: list[str] = []
    for hallmark, payload in narrative.items():
        if not isinstance(payload, dict):
            continue
        status = str(payload.get("status") or "")
        score = float(payload.get("phenoage_signal") or 0) + float(
            payload.get("supplementary_signal") or 0
        )
        hallmark_scores[hallmark] = round(score, 4)
        is_active = status in _ACTIVE_HALLMARK_STATUSES or (
            bool(status) and status not in _OPTIMAL_HALLMARK_STATUSES
        )
        if is_active:
            hallmarks_activated.append(hallmark)
            expl = payload.get("explanation") or status
            summary_bits.append(f"{hallmark.replace('_', ' ')}: {expl}")

    result["hallmark_result"] = {
        "hallmarks_activated": hallmarks_activated,
        "hallmark_scores": hallmark_scores,
        "narrative": " ".join(summary_bits) if summary_bits else "",
    }

    normalized: list[dict[str, Any]] = []
    for rec in result.get("compound_recommendations") or []:
        if not isinstance(rec, dict):
            continue
        out = dict(rec)
        compound_id = out.get("compound_id") or out.get("compound")
        out["compound_id"] = compound_id
        if out.get("relevance_score") is None:
            out["relevance_score"] = out.get("overall_relevance")
        matches = out.get("hallmark_matches") or []
        if not out.get("hallmarks_targeted"):
            out["hallmarks_targeted"] = [
                m.get("hallmark")
                for m in matches
                if isinstance(m, dict) and m.get("hallmark")
            ]
        if out.get("primary_match") is None and out["hallmarks_targeted"]:
            out["primary_match"] = out["hallmarks_targeted"][0]
        normalized.append(out)
    result["compound_recommendations"] = normalized
    return result


async def _get_patient_or_404(patient_id: str, clinic_id: str, db) -> Patient:
    result = await db.execute(
        select(Patient).where(
            Patient.id == patient_id,
            Patient.clinic_id == clinic_id,
        )
    )
    patient = result.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


async def _get_latest_panel(patient_id: str, db) -> BiomarkerPanel | None:
    result = await db.execute(
        select(BiomarkerPanel)
        .where(BiomarkerPanel.patient_id == patient_id)
        .options(selectinload(BiomarkerPanel.values))
        .order_by(BiomarkerPanel.drawn_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/{patient_id}/assessment", response_model=dict)
async def get_patient_assessment(
    patient_id: str,
    current_user: CurrentUser,
    db: DB,
    compound_queries: str | None = None,  # comma-separated compound IDs
):
    """
    Run a full longevity assessment on the patient's latest biomarker panel.

    Uses PhenoAge (Levine 2018), hallmark scoring, MR-validated compound ranking,
    and cardiovascular risk. Returns the same payload as /assessment_level0 but
    sourced from the patient's stored data.
    """
    patient = await _get_patient_or_404(patient_id, current_user.clinic_id, db)
    panel = await _get_latest_panel(patient_id, db)

    if not panel:
        raise HTTPException(
            status_code=404,
            detail="No biomarker panels found for this patient. Upload a lab report first.",
        )

    biomarkers = _panel_to_biomarkers(panel)
    age = _age_from_dob(patient.date_of_birth)

    payload: dict[str, Any] = {
        "biomarkers": biomarkers,
        "age": age,
        "chronological_age": age,
    }
    if compound_queries:
        payload["compound_queries"] = [c.strip() for c in compound_queries.split(",") if c.strip()]
    else:
        payload["compound_queries"] = list(DEFAULT_COMPOUND_CANDIDATES)

    result = run_longevity_assessment_level0(payload)
    result = _enrich_assessment_ui_compat(result)
    result["_meta"] = {
        "patient_id": patient_id,
        "panel_id": panel.id,
        "drawn_at": panel.drawn_at.isoformat(),
        "source": panel.source,
        "lab_name": panel.lab_name,
    }

    # Record clinical event (side effect on GET — records that assessment was run)
    try:
        pa = result.get("phenoage_result") or result.get("phenoage_analysis") or {}
        hallmark_result = result.get("hallmark_result") or {}
        hallmarks_activated = hallmark_result.get("hallmarks_activated") or []
        if not hallmarks_activated:
            hallmark_narrative = result.get("hallmark_narrative", {})
            hallmarks_activated = [
                h for h, v in hallmark_narrative.items()
                if isinstance(v, dict) and v.get("status") in ("PRIMARY_DRIVER", "SECONDARY_DRIVER")
            ]
        await record_assessment_run(
            db=db,
            patient_id=patient_id,
            clinic_id=current_user.clinic_id,
            panel_id=panel.id,
            phenoage_estimate=pa.get("phenoage_estimate") if pa.get("phenoage_estimate") is not None else pa.get("estimate"),
            age_acceleration=pa.get("age_acceleration") if pa.get("age_acceleration") is not None else pa.get("phenoage_acceleration"),
            hallmarks_activated=hallmarks_activated,
            actor_id=current_user.id,
        )
        await db.commit()
    except Exception as e:
        import logging
        logging.getLogger(__name__).warning(f"Failed to record assessment_run event: {e}")

    return result


@router.get("/{patient_id}/longitudinal", response_model=dict)
async def get_patient_longitudinal(
    patient_id: str,
    current_user: CurrentUser,
    db: DB,
):
    """
    Compute longitudinal biomarker trends across all stored panels.

    Returns PhenoAge trajectory, per-marker deltas between consecutive panels,
    and trend direction for each marker.
    """
    patient = await _get_patient_or_404(patient_id, current_user.clinic_id, db)

    result = await db.execute(
        select(BiomarkerPanel)
        .where(BiomarkerPanel.patient_id == patient_id)
        .options(selectinload(BiomarkerPanel.values))
        .order_by(BiomarkerPanel.drawn_at.asc())
    )
    panels = result.scalars().all()

    if len(panels) < 2:
        return {
            "patient_id": patient_id,
            "panel_count": len(panels),
            "message": "At least 2 panels required for longitudinal analysis.",
            "panels": [
                {
                    "panel_id": p.id,
                    "drawn_at": p.drawn_at.isoformat(),
                    "biomarkers": _panel_to_biomarkers(p),
                }
                for p in panels
            ],
        }

    # Compute PhenoAge for each panel (age at draw date)
    phenoage_trajectory = []
    for panel in panels:
        bm = _panel_to_biomarkers(panel)
        panel_age = _age_from_dob(patient.date_of_birth, panel.drawn_at) or 45
        try:
            assessment = run_longevity_assessment_level0(
                {
                    "biomarkers": bm,
                    "age": panel_age,
                    "chronological_age": panel_age,
                }
            )
            pa = (
                assessment.get("phenoage_analysis")
                or assessment.get("phenoage_result")
                or {}
            )
            phenoage = pa.get("phenoage_estimate")
            if phenoage is None:
                phenoage = pa.get("estimate")
            age_acceleration = pa.get("age_acceleration")
            if age_acceleration is None:
                age_acceleration = pa.get("phenoage_acceleration")
        except Exception:
            phenoage = None
            age_acceleration = None
        phenoage_trajectory.append({
            "panel_id": panel.id,
            "drawn_at": panel.drawn_at.isoformat(),
            "phenoage_estimate": phenoage,
            "age_acceleration": age_acceleration,
            "chronological_age": panel_age,
            "biomarkers": bm,
        })

    # Compute deltas between consecutive panels.
    # compute_longitudinal_delta expects {"biomarkers": ..., "phenoage_estimate", timestamp/date}.
    deltas = []
    for i in range(1, len(panels)):
        prior_point = phenoage_trajectory[i - 1]
        current_point = phenoage_trajectory[i]
        prior_payload = {
            "biomarkers": prior_point["biomarkers"],
            "phenoage_estimate": prior_point.get("phenoage_estimate"),
            "timestamp": prior_point["drawn_at"],
            "date": prior_point["drawn_at"],
        }
        current_payload = {
            "biomarkers": current_point["biomarkers"],
            "phenoage_estimate": current_point.get("phenoage_estimate"),
            "timestamp": current_point["drawn_at"],
            "date": current_point["drawn_at"],
        }
        try:
            delta = compute_longitudinal_delta(current_payload, prior_payload)
        except Exception as e:
            delta = {"error": str(e)}
        deltas.append({
            "from_panel": panels[i - 1].id,
            "to_panel": panels[i].id,
            "from_date": panels[i - 1].drawn_at.isoformat(),
            "to_date": panels[i].drawn_at.isoformat(),
            "delta": delta,
        })

    return {
        "patient_id": patient_id,
        "panel_count": len(panels),
        "phenoage_trajectory": phenoage_trajectory,
        "deltas": deltas,
    }


@router.get("/{patient_id}/nof1/{compound_id}", response_model=dict)
async def get_patient_nof1(
    patient_id: str,
    compound_id: str,
    current_user: CurrentUser,
    db: DB,
):
    """
    Generate a personalized N-of-1 trial protocol for a patient + compound.

    Uses the patient's latest biomarker panel as baseline.
    """
    patient = await _get_patient_or_404(patient_id, current_user.clinic_id, db)
    panel = await _get_latest_panel(patient_id, db)

    if not panel:
        raise HTTPException(
            status_code=404,
            detail="No biomarker panels found. Upload a lab report first.",
        )

    biomarkers = _panel_to_biomarkers(panel)
    age = _age_from_dob(patient.date_of_birth) or 45

    protocol = generate_nof1_protocol(
        patient_id=patient_id,
        age=age,
        baseline_biomarkers=biomarkers,
        compound_id=compound_id,
    )
    protocol["_meta"] = {
        "patient_id": patient_id,
        "panel_id": panel.id,
        "drawn_at": panel.drawn_at.isoformat(),
    }
    return protocol


# ── Demo endpoint (no auth required) ─────────────────────────────────────────

@router.post("/demo/assessment", response_model=dict, include_in_schema=True)
async def demo_assessment(payload: dict) -> dict:
    """
    Run a longevity assessment from a raw biomarker payload.
    No authentication required — for demo and testing purposes only.

    Accepts the same payload format as the standard assessment endpoint:
        {
            "biomarkers": {"albumin": 4.2, "creatinine": 0.9, ...},
            "age": 45,
            "chronological_age": 45,
            "compound_queries": ["metformin", "berberine"]  // optional
        }

    Returns the full assessment result including PhenoAge, hallmark scores,
    compound recommendations, and N-of-1 protocol suggestions.
    """
    try:
        if not payload.get("compound_queries"):
            payload = dict(payload)
            payload["compound_queries"] = list(DEFAULT_COMPOUND_CANDIDATES)
        result = run_longevity_assessment_level0(payload)
        result = _enrich_assessment_ui_compat(result)
        result["_meta"] = {
            "source": "demo",
            "demo_mode": True,
            "timestamp": __import__("datetime").datetime.utcnow().isoformat() + "Z",
            "disclaimer": "Research-use only (RUO). Not for clinical decision-making.",
        }
        return result
    except Exception as e:
        from fastapi import HTTPException
        raise HTTPException(
            status_code=422,
            detail=f"Assessment failed: {str(e)}. Check that biomarkers dict contains valid numeric values.",
        )
