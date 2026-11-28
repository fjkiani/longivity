"""
Fulfill open TestOrders when a BiomarkerPanel is uploaded / created.

Writes TestOrderResult rows (catalog panel_id → result BiomarkerPanel) so the
test_order_results table is no longer a dead letter.
"""
from __future__ import annotations

import logging
from typing import Any, Iterable, Optional, Sequence, Set

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db.models import TestOrder, TestOrderResult
from ..services.biomarker_registry_service import get_panel
from ..services.patient_event_service import record_event

logger = logging.getLogger(__name__)

OPEN_ORDER_STATUSES = frozenset({"pending", "approved", "sent"})
# Fraction of catalog panel markers that must appear on the result panel
COVERAGE_THRESHOLD = 0.5


def _marker_set(values: Sequence[Any]) -> Set[str]:
    keys: Set[str] = set()
    for v in values or []:
        if isinstance(v, dict):
            k = v.get("marker_key")
        else:
            k = getattr(v, "marker_key", None)
        if k:
            keys.add(str(k))
    return keys


def _catalog_markers(rec: dict) -> Set[str]:
    markers = set(rec.get("markers") or [])
    if markers:
        return {str(m) for m in markers}
    panel_id = rec.get("panel_id")
    if not panel_id:
        return set()
    panel_def = get_panel(panel_id) or {}
    return {str(m) for m in (panel_def.get("markers") or [])}


async def fulfill_open_test_orders(
    db: AsyncSession,
    *,
    patient_id: str,
    clinic_id: str,
    result_panel_id: str,
    marker_keys: Iterable[str],
    actor_id: Optional[str] = None,
) -> list[dict]:
    """
    For each open TestOrder on the patient, create TestOrderResult rows for
    recommended catalog panels whose markers are sufficiently covered by the
    uploaded result panel. Marks the order `resulted` when every recommended
    panel has a result row.
    """
    present = {str(k) for k in marker_keys if k}
    if not present:
        return []

    result = await db.execute(
        select(TestOrder).where(
            TestOrder.patient_id == patient_id,
            TestOrder.status.in_(tuple(OPEN_ORDER_STATUSES)),
        )
    )
    orders = list(result.scalars().all())
    written: list[dict] = []

    for order in orders:
        recommended = list(order.recommended_panels or [])
        if not recommended:
            continue

        existing = await db.execute(
            select(TestOrderResult).where(TestOrderResult.order_id == order.id)
        )
        already = {r.panel_id for r in existing.scalars().all()}

        for rec in recommended:
            if not isinstance(rec, dict):
                continue
            catalog_id = rec.get("panel_id")
            if not catalog_id or catalog_id in already:
                continue
            markers = _catalog_markers(rec)
            if not markers:
                continue
            coverage = len(markers & present) / len(markers)
            if coverage < COVERAGE_THRESHOLD:
                continue

            tor = TestOrderResult(
                order_id=order.id,
                panel_id=catalog_id,
                result_panel_id=result_panel_id,
            )
            db.add(tor)
            already.add(catalog_id)
            written.append(
                {
                    "order_id": order.id,
                    "catalog_panel_id": catalog_id,
                    "result_panel_id": result_panel_id,
                    "coverage": round(coverage, 3),
                }
            )

        # All recommended panels have results → mark resulted
        needed = {p.get("panel_id") for p in recommended if isinstance(p, dict) and p.get("panel_id")}
        if needed and needed.issubset(already):
            order.status = "resulted"
            try:
                await record_event(
                    db,
                    patient_id=patient_id,
                    clinic_id=clinic_id,
                    event_type="test_order_resulted",
                    payload={
                        "order_id": order.id,
                        "result_panel_id": result_panel_id,
                        "panels_resulted": sorted(needed),
                    },
                    actor_id=actor_id,
                    source="clinician" if actor_id else "system",
                )
            except Exception as e:
                logger.warning("Failed to record test_order_resulted: %s", e)

    if written:
        await db.flush()
    return written
