"""Write projected shelter documents to MongoDB."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from tent_model import (
    OPEN_BOOKING_STATES,
    ExternalBooking,
    OccupancyBreakdown,
    PublicNeed,
    PublicShelter,
    ShelterOccupant,
    ShelterStock,
)

from worker.couch.client import CouchClient
from worker.masking import shelter_db_name
from worker.mongo.upsert import apply_document
from worker.projectors.occupancy import (
    aggregate_occupancy,
    count_hold,
    count_stay_statuses,
    count_zone_stay_statuses,
)
from worker.retention.audit import AuditTrigger, audit_and_delete


async def apply_shelter(action: str, payload: dict[str, Any] | None) -> None:
    await apply_document(PublicShelter, action, payload)


async def apply_shelter_deactivate(shelter_code: str) -> None:
    """True CouchDB delete/archive signal — flip `is_active` False, never hard-delete
    the row (partner ODT "Soft Delete": M6 keeps referencing the location historically)."""
    existing = await PublicShelter.get(shelter_code)
    if existing is not None and existing.is_active:
        existing.is_active = False
        await existing.save()


async def projected_shelter_status(shelter_code: str) -> str | None:
    """`public_shelters.status` for this code, or None when it has no row.

    A cancelled shelter has none (its projection is purged), so shelter-DB changes for
    it are skipped until the status is reverted and the registry re-projects it."""
    shelter = await PublicShelter.get(shelter_code)
    return shelter.status if shelter is not None else None


async def delete_closed_shelter_operations(
    shelter_code: str, *, trigger: AuditTrigger, job_run_id: str | None = None
) -> None:
    """Drop the live operational projections a closed shelter no longer has (CR-183
    FR-4), one audited delete per row. Persons stay until the retention deadline; the
    shelter row stays for good."""
    run_id = job_run_id or uuid.uuid4().hex
    for model in (PublicNeed, ShelterStock, ShelterOccupant):
        rows = await model.find(model.shelter_code == shelter_code).to_list()
        for row in rows:
            await audit_and_delete(
                job_run_id=run_id, trigger=trigger, model=model, target_id=row.id
            )


async def _unprojected_written_rows(shelter_code: str) -> list[str]:
    """Row ids of `written` bookings the projected Hold does not account for yet (CR-283).

    Read before the scan: their evacuees are already in CouchDB, so the scan settles them
    either way (an evacuee it does not find is gone and holds nothing)."""
    rows = (
        await ExternalBooking.get_pymongo_collection()
        .find(
            {
                "shelter_code": shelter_code,
                "state": "written",
                "hold_projected": {"$ne": True},
            },
            {"_id": 1},
        )
        .to_list()
    )
    return [row["_id"] for row in rows]


async def _mark_hold_projected(
    shelter_code: str, written_rows: list[str], scanned_ids: set[str]
) -> None:
    """Flag the booking rows the Hold just saved accounts for (CR-283).

    Runs after the save, and the EXT-008 gate reads rows before the Hold: a row can be
    counted twice for a moment, never missed. A `pending` row whose evacuee was scanned is
    flagged too — its docs are in CouchDB and no later change may trigger another refresh.
    `updated_at` is the API's cancel-flag marker, so it must not move."""
    collection = ExternalBooking.get_pymongo_collection()
    open_rows = await collection.find(
        {
            "shelter_code": shelter_code,
            "state": {"$in": list(OPEN_BOOKING_STATES)},
            "hold_projected": {"$ne": True},
        },
        {"evacuee_id": 1},
    ).to_list()
    settled = set(written_rows)
    ids = [
        row["_id"]
        for row in open_rows
        if row["_id"] in settled or row.get("evacuee_id") in scanned_ids
    ]
    if ids:
        await collection.update_many(
            {"_id": {"$in": ids}}, {"$set": {"hold_projected": True}}
        )


async def refresh_occupancy(couch: CouchClient, shelter_code: str) -> bool:
    """Recompute `occupancy_total` / `occupancy_breakdown` from this shelter's active
    evacuees (EXT-005, ADR 0002 §2) and `occupancy_by_status` / `occupancy_by_zone` /
    `occupancy_reserved` from all of them (PDPA D8, #1241, CR-283).
    No-op when the shelter has no `public_shelters`
    row yet — the `shelter` doc projection (`project_shelter`) owns creating it."""
    existing = await PublicShelter.get(shelter_code)
    if existing is None:
        return False

    database = shelter_db_name(shelter_code)
    if not await couch.database_exists(database):
        return False

    written_rows = await _unprojected_written_rows(shelter_code)
    evacuees = [
        doc
        async for doc in couch.iter_all_docs(database)
        if doc.get("type") == "evacuee"
        and str(doc.get("_id", "")).startswith("evacuee:")
    ]
    total, breakdown = aggregate_occupancy(evacuees)

    existing.occupancy_total = total
    existing.occupancy_breakdown = OccupancyBreakdown(**breakdown)
    by_status = count_stay_statuses(evacuees)
    existing.occupancy_by_status = by_status
    existing.occupancy_reserved = count_hold(by_status)
    existing.occupancy_by_zone = count_zone_stay_statuses(evacuees)
    existing.updated_at = datetime.now(UTC)
    await existing.save()
    await _mark_hold_projected(
        shelter_code, written_rows, {str(doc["_id"]) for doc in evacuees}
    )
    return True
