"""
Onboarding Router — Longivity
Self-serve clinic onboarding: seed demo patients, track checklist.

Endpoints:
  POST /api/v1/onboarding/start          — trigger async demo seeding
  GET  /api/v1/onboarding/{id}/status    — poll seeding progress
  POST /api/v1/onboarding/complete       — mark onboarding done
  GET  /api/v1/onboarding/checklist      — per-clinic 4-step checklist
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.deps import CurrentUser, DB
from ..db.models import (
    BiomarkerPanel, Clinic, OnboardingJob, Patient
)

logger = logging.getLogger("longivity.onboarding")

router = APIRouter(prefix="/api/v1/onboarding", tags=["onboarding"])


# ── Schemas ───────────────────────────────────────────────────────────────────

class OnboardingStartRequest(BaseModel):
    plan: Literal["trial", "pro", "enterprise"] = "trial"
    seed_demo: bool = True


class OnboardingStartResponse(BaseModel):
    onboarding_id: str
    status: str
    eta_seconds: int
    message: str


class OnboardingStatusResponse(BaseModel):
    onboarding_id: str
    status: str
    patients_created: int
    error: str | None
    started_at: str
    completed_at: str | None
    next_step: str


class OnboardingCompleteResponse(BaseModel):
    message: str
    completed_at: str
    checklist: list[dict]


class ChecklistResponse(BaseModel):
    clinic_id: str
    onboarding_complete: bool
    steps: list[dict]


# ── Background seeding task ───────────────────────────────────────────────────

async def _seed_demo_patients(job_id: str, clinic_id: str) -> None:
    """
    Background task: seed DEMO_PATIENTS via demo_seed (panels + PatientEvents).
    Single source of truth — no duplicate 3-patient onboarding seed.
    """
    from ..db.database import AsyncSessionLocal
    from ..services.demo_seed import DEMO_PATIENTS, seed_demo_patients_for_clinic

    async with AsyncSessionLocal() as session:
        try:
            job = await session.get(OnboardingJob, job_id)
            if not job:
                return

            result = await seed_demo_patients_for_clinic(
                clinic_id,
                db=session,
                reset=False,
                compute_intelligence=True,
            )
            job.patients_created = int(result.get("created") or result.get("patient_count") or 0)
            job.status = "complete"
            job.completed_at = datetime.now(timezone.utc)

            clinic = await session.get(Clinic, clinic_id)
            if clinic:
                clinic.plan = job.plan

            await session.commit()
            logger.info(
                "Onboarding complete: clinic=%s, patients=%s (via demo_seed)",
                clinic_id,
                job.patients_created,
            )

        except Exception as e:
            logger.error(f"Onboarding seeding failed: {e}")
            try:
                job = await session.get(OnboardingJob, job_id)
                if job:
                    job.status = "failed"
                    job.error = str(e)
                    await session.commit()
            except Exception:
                pass


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/start", response_model=OnboardingStartResponse, status_code=202)
async def start_onboarding(
    body: OnboardingStartRequest,
    background_tasks: BackgroundTasks,
    current_user: CurrentUser,
    db: DB,
):
    """
    Trigger async clinic onboarding. Seeds DEMO_PATIENTS if seed_demo=True.
    Call immediately after POST /api/v1/auth/register.
    Poll GET /api/v1/onboarding/{id}/status for progress.
    """
    clinic = await db.get(Clinic, current_user.clinic_id)
    if not clinic:
        raise HTTPException(status_code=404, detail="Clinic not found")

    if clinic.onboarding_completed_at:
        raise HTTPException(status_code=409, detail="Clinic already onboarded")

    job = OnboardingJob(
        clinic_id=current_user.clinic_id,
        plan=body.plan,
        seed_demo=body.seed_demo,
        status="seeding" if body.seed_demo else "complete",
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    if body.seed_demo:
        background_tasks.add_task(_seed_demo_patients, job.id, current_user.clinic_id)

    from ..services.demo_seed import DEMO_PATIENTS

    return OnboardingStartResponse(
        onboarding_id=job.id,
        status=job.status,
        eta_seconds=30 if body.seed_demo else 0,
        message=(
            f"Seeding {len(DEMO_PATIENTS)} demo patients via demo_seed (panels + PatientEvents). Poll /status for progress."
            if body.seed_demo else
            "Onboarding started without demo patients."
        ),
    )


@router.get("/{onboarding_id}/status", response_model=OnboardingStatusResponse)
async def get_onboarding_status(
    onboarding_id: str,
    current_user: CurrentUser,
    db: DB,
):
    """Poll onboarding progress. Returns status: seeding | complete | failed."""
    from ..services.demo_seed import DEMO_PATIENTS

    job = await db.get(OnboardingJob, onboarding_id)
    if not job:
        raise HTTPException(status_code=404, detail="Onboarding job not found")

    if job.clinic_id != current_user.clinic_id:
        raise HTTPException(status_code=403, detail="Not your onboarding job")

    n = len(DEMO_PATIENTS)
    next_step_map = {
        "seeding": f"Seeding demo patients ({job.patients_created}/{n} created). Refresh in 5 seconds.",
        "complete": "Onboarding complete. Visit /dashboard to see your patients.",
        "failed": f"Seeding failed: {job.error}. Contact support@longivity.ai.",
    }

    return OnboardingStatusResponse(
        onboarding_id=job.id,
        status=job.status,
        patients_created=job.patients_created,
        error=job.error,
        started_at=job.started_at.isoformat(),
        completed_at=job.completed_at.isoformat() if job.completed_at else None,
        next_step=next_step_map.get(job.status, "Unknown status"),
    )


@router.post("/complete", response_model=OnboardingCompleteResponse)
async def complete_onboarding(
    current_user: CurrentUser,
    db: DB,
):
    """Mark onboarding done. Sets clinic.onboarding_completed_at."""
    clinic = await db.get(Clinic, current_user.clinic_id)
    if not clinic:
        raise HTTPException(status_code=404, detail="Clinic not found")

    now = datetime.now(timezone.utc)
    clinic.onboarding_completed_at = now
    await db.commit()

    checklist = await _build_checklist(current_user.clinic_id, db)

    return OnboardingCompleteResponse(
        message="Onboarding complete. Welcome to Longivity.",
        completed_at=now.isoformat(),
        checklist=checklist,
    )


@router.get("/checklist", response_model=ChecklistResponse)
async def get_checklist(
    current_user: CurrentUser,
    db: DB,
):
    """Returns per-clinic 4-step checklist. Computed live from DB state."""
    clinic = await db.get(Clinic, current_user.clinic_id)
    if not clinic:
        raise HTTPException(status_code=404, detail="Clinic not found")

    checklist = await _build_checklist(current_user.clinic_id, db)

    return ChecklistResponse(
        clinic_id=current_user.clinic_id,
        onboarding_complete=clinic.onboarding_completed_at is not None,
        steps=checklist,
    )


async def _build_checklist(clinic_id: str, db: AsyncSession) -> list[dict]:
    """Compute 4-step checklist from live DB state."""
    from ..db.models import TestOrder, PatientEvent

    patient_result = await db.execute(
        select(func.count(Patient.id)).where(Patient.clinic_id == clinic_id)
    )
    patient_count = patient_result.scalar() or 0

    panel_result = await db.execute(
        select(func.count(BiomarkerPanel.id))
        .join(Patient, BiomarkerPanel.patient_id == Patient.id)
        .where(Patient.clinic_id == clinic_id)
    )
    panel_count = panel_result.scalar() or 0

    assessment_result = await db.execute(
        select(func.count(PatientEvent.id))
        .where(
            PatientEvent.clinic_id == clinic_id,
            PatientEvent.event_type == "assessment_run",
        )
    )
    assessment_count = assessment_result.scalar() or 0

    order_result = await db.execute(
        select(func.count(TestOrder.id))
        .join(Patient, TestOrder.patient_id == Patient.id)
        .where(Patient.clinic_id == clinic_id)
    )
    order_count = order_result.scalar() or 0

    return [
        {
            "id": "first_patient",
            "label": "Add your first patient",
            "description": "Create a patient record or use a demo patient.",
            "completed": patient_count > 0,
            "count": patient_count,
        },
        {
            "id": "first_panel",
            "label": "Upload a biomarker panel",
            "description": "Import lab results via PDF or manual entry.",
            "completed": panel_count > 0,
            "count": panel_count,
        },
        {
            "id": "first_assessment",
            "label": "Run your first assessment",
            "description": "Compute PhenoAge acceleration and hallmark scores.",
            "completed": assessment_count > 0,
            "count": assessment_count,
        },
        {
            "id": "first_order",
            "label": "Generate a test order",
            "description": "Let the Panel Gap Engine recommend the next lab panel.",
            "completed": order_count > 0,
            "count": order_count,
        },
    ]
