"""
Timeline router — patient event history + clinical event writes.

GET  /api/v1/patients/{patient_id}/timeline
POST /api/v1/patients/{patient_id}/timeline/notes
POST /api/v1/patients/{patient_id}/compounds/start
POST /api/v1/patients/{patient_id}/compounds/stop
"""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..core.deps import CurrentUser, DB
from ..db.models import Patient, PatientEvent, ClinicUser
from ..services.patient_event_service import (
    record_clinician_note,
    record_compound_started,
    record_compound_stopped,
)

router = APIRouter(prefix="/api/v1/patients", tags=["timeline"])


class ClinicianNoteRequest(BaseModel):
    note_text: str = Field(..., min_length=1)


class CompoundStartRequest(BaseModel):
    compound_id: str = Field(..., min_length=1)
    dose: Optional[str] = None


class CompoundStopRequest(BaseModel):
    compound_id: str = Field(..., min_length=1)
    reason: Optional[str] = None


async def _get_patient_or_404(patient_id: str, user: Any, db: Any) -> Patient:
    result = await db.execute(
        select(Patient).where(
            Patient.id == patient_id,
            Patient.clinic_id == user.clinic_id,
            Patient.is_active == True,
        )
    )
    patient = result.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


def _event_to_dict(event: PatientEvent, actor_names: Optional[dict[str, str]] = None) -> dict:
    actor_names = actor_names or {}
    return {
        "id": event.id,
        "event_type": event.event_type,
        "event_at": event.event_at.isoformat(),
        "source": event.source,
        "actor_name": actor_names.get(event.actor_id) if event.actor_id else None,
        "summary": _event_summary(event),
        "payload": event.payload,
    }


def _event_summary(event: PatientEvent) -> str:
    """Generate a human-readable summary for each event type."""
    p = event.payload or {}
    t = event.event_type
    if t == "panel_uploaded":
        return f"{p.get('source', 'Lab')} — {p.get('marker_count', '?')} markers"
    if t == "panel_created_manual":
        return f"Manual entry — {p.get('marker_count', '?')} markers"
    if t == "assessment_run":
        pa = p.get('phenoage_estimate')
        accel = p.get('age_acceleration')
        if pa is not None:
            sign = '+' if (accel or 0) >= 0 else ''
            return f"PhenoAge {pa:.1f} yrs ({sign}{accel:.1f} acceleration)"
        return "Assessment run (partial panel)"
    if t == "test_order_generated":
        n = p.get('panels_recommended', 0)
        return f"{n} panels recommended — ${p.get('total_cost', '?')}"
    if t == "test_order_approved":
        n = p.get('panels_approved', 0)
        return f"{n} panels approved"
    if t == "test_order_sent":
        return f"Sent to {p.get('lab', 'lab')}"
    if t == "test_order_resulted":
        return "Results received"
    if t == "medications_updated":
        n = p.get("count", len(p.get("medications") or []))
        return f"Medications updated ({n})"
    if t == "compound_started":
        return f"Started {p.get('compound_id', 'compound')} — {p.get('dose', '')}"
    if t == "compound_stopped":
        return f"Stopped {p.get('compound_id', 'compound')} — {p.get('reason', '')}"
    if t == "intelligence_computed":
        state = p.get('current_state', '?')
        score = p.get('urgency_score', 0)
        action = p.get('next_action_label', '')
        return f"State: {state} | urgency {score:.2f} | next: {action}"
    if t == "clinician_note":
        text = p.get('note_text', '')
        return text[:80] + ('...' if len(text) > 80 else '')
    return t.replace('_', ' ').title()


async def _trigger_intelligence_refresh(patient_id: str, clinic_id: str) -> None:
    """Background: force-refresh patient intelligence after compound events."""
    import logging

    from ..db.database import AsyncSessionLocal
    from ..services.patient_intelligence_service import compute_patient_intelligence

    logger = logging.getLogger(__name__)
    try:
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(Patient).where(
                    Patient.id == patient_id,
                    Patient.clinic_id == clinic_id,
                )
            )
            patient = result.scalar_one_or_none()
            if patient:
                await compute_patient_intelligence(patient, db, force_refresh=True)
                await db.commit()
    except Exception:
        logger.exception("Intelligence refresh failed for patient %s", patient_id)


@router.get("/{patient_id}/timeline", response_model=dict)
async def get_patient_timeline(
    patient_id: str,
    user: CurrentUser,
    db: DB,
    limit: int = Query(100, le=500),
    offset: int = Query(0),
    event_type: Optional[str] = Query(None, description="Filter by event_type"),
):
    """
    Return the full clinical event timeline for a patient, newest first.

    Each event records a significant action: panel upload, assessment run,
    test order generated/approved, compound started, intelligence computed.
    The PatientIntelligenceService reads this timeline to reason about
    what has already happened and what the next action should be.
    """
    await _get_patient_or_404(patient_id, user, db)

    query = (
        select(PatientEvent)
        .where(PatientEvent.patient_id == patient_id)
        .order_by(PatientEvent.event_at.desc())
    )
    if event_type:
        query = query.where(PatientEvent.event_type == event_type)

    total_result = await db.execute(
        select(PatientEvent).where(PatientEvent.patient_id == patient_id)
    )
    total = len(total_result.scalars().all())

    result = await db.execute(query.offset(offset).limit(limit))
    events = result.scalars().all()

    # Load actor names in one query
    actor_ids = [e.actor_id for e in events if e.actor_id]
    actor_names: dict[str, str] = {}
    if actor_ids:
        actors_result = await db.execute(
            select(ClinicUser).where(ClinicUser.id.in_(actor_ids))
        )
        for actor in actors_result.scalars().all():
            actor_names[actor.id] = actor.full_name or actor.email

    return {
        "patient_id": patient_id,
        "total": total,
        "offset": offset,
        "limit": limit,
        "events": [_event_to_dict(e, actor_names) for e in events],
    }


@router.post("/{patient_id}/timeline/notes", response_model=dict)
async def post_clinician_note(
    patient_id: str,
    body: ClinicianNoteRequest,
    user: CurrentUser,
    db: DB,
):
    """Record a clinician_note event on the patient timeline."""
    patient = await _get_patient_or_404(patient_id, user, db)
    note_text = body.note_text.strip()
    if not note_text:
        raise HTTPException(status_code=422, detail="note_text is required")

    event = await record_clinician_note(
        db=db,
        patient_id=patient.id,
        clinic_id=user.clinic_id,
        note_text=note_text,
        actor_id=user.id,
    )
    await db.commit()
    await db.refresh(event)

    actor_name = user.full_name or user.email
    return {
        "ok": True,
        "event": _event_to_dict(event, {user.id: actor_name} if user.id else {}),
    }


@router.post("/{patient_id}/compounds/start", response_model=dict)
async def post_compound_start(
    patient_id: str,
    body: CompoundStartRequest,
    user: CurrentUser,
    db: DB,
    background_tasks: BackgroundTasks,
):
    """Record compound_started and force-refresh patient intelligence."""
    patient = await _get_patient_or_404(patient_id, user, db)
    compound_id = body.compound_id.strip()
    if not compound_id:
        raise HTTPException(status_code=422, detail="compound_id is required")

    event = await record_compound_started(
        db=db,
        patient_id=patient.id,
        clinic_id=user.clinic_id,
        compound_id=compound_id,
        dose=body.dose,
        actor_id=user.id,
    )
    await db.commit()
    await db.refresh(event)

    # Synchronous force_refresh so callers can immediately re-fetch intelligence
    from ..services.patient_intelligence_service import compute_patient_intelligence

    intelligence = await compute_patient_intelligence(patient, db, force_refresh=True)
    await db.commit()

    # Also queue background refresh for any race with concurrent readers
    background_tasks.add_task(_trigger_intelligence_refresh, patient_id, user.clinic_id)

    actor_name = user.full_name or user.email
    return {
        "ok": True,
        "event": _event_to_dict(event, {user.id: actor_name} if user.id else {}),
        "intelligence": intelligence,
    }


@router.post("/{patient_id}/compounds/stop", response_model=dict)
async def post_compound_stop(
    patient_id: str,
    body: CompoundStopRequest,
    user: CurrentUser,
    db: DB,
    background_tasks: BackgroundTasks,
):
    """Record compound_stopped and recompute patient intelligence."""
    patient = await _get_patient_or_404(patient_id, user, db)
    compound_id = body.compound_id.strip()
    if not compound_id:
        raise HTTPException(status_code=422, detail="compound_id is required")

    event = await record_compound_stopped(
        db=db,
        patient_id=patient.id,
        clinic_id=user.clinic_id,
        compound_id=compound_id,
        reason=body.reason,
        actor_id=user.id,
    )
    await db.commit()
    await db.refresh(event)

    from ..services.patient_intelligence_service import compute_patient_intelligence

    intelligence = await compute_patient_intelligence(patient, db, force_refresh=True)
    await db.commit()
    background_tasks.add_task(_trigger_intelligence_refresh, patient_id, user.clinic_id)

    actor_name = user.full_name or user.email
    return {
        "ok": True,
        "event": _event_to_dict(event, {user.id: actor_name} if user.id else {}),
        "intelligence": intelligence,
    }
