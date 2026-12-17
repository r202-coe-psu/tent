"""Process a single CouchDB change row into MongoDB.

``save_checkpoint(database, seq)`` at the end of every path means "this change is done";
inside a feed it is batched (CR-270 FR-2.5, ``worker.couch.checkpoint``). A path that
raises — ``AuditCopyIncomplete`` above all — never reaches it, so the checkpoint can never
pass that seq (FR-2.6).

Replay safety (CR-270 FR-2.7, checked 2026-12-16). A restart replays every change after
the stored checkpoint — up to one batch (N changes / T s) more than before — and the
replayed rows carry the doc's *current* revision (``include_docs``). Every handler is safe
to run again:

- projections (person, donation, job, application, assignment, volunteer, shelter,
  announcement, config, master data) are upserts/deletes keyed by doc id;
- aggregates (occupancy, occupants, on_hand, stock, needs, shelved-quota settle,
  walk-in reserve, shift slots) recompute and *set* the truth from the shelter DB;
- ``settle_donation_quota`` compares the buffer's settled state with the doc and
  releases nothing when they already agree; ``apply_need_counters`` seeds/realigns
  targets (never increments);
- audit copies (``copy_audit_doc``, ``audit_diff``) write deterministic ids into
  ``audit_log`` and treat 409 as already copied;
- a re-projection (``_reproject_shelter_database``) is a full rescan, idempotent by
  construction; closed-shelter person changes never add rows (see below).

No handler found that is not replay-safe.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from worker.audit_diff import audit_diff
from worker.audit_log import (
    AuditCopy,
    AuditCopyIncomplete,
    copy_audit_doc,
    is_audit_doc,
)
from worker.couch.checkpoint import save_checkpoint
from worker.couch.client import CATALOG_DB
from worker.masking import shelter_code_from_db_name, shelter_db_name
from worker.mongo import (
    apply_donation,
    apply_job,
    apply_job_application,
    apply_need,
    apply_need_counters,
    apply_person,
    apply_shelter,
    apply_shelter_deactivate,
    apply_shift_assignment,
    apply_volunteer,
    delete_closed_shelter_operations,
    delete_jobs_for_shelter,
    delete_needs_for_shelter,
    delete_occupants_for_shelter,
    delete_persons_for_shelter,
    delete_stocks_for_shelter,
    is_person_projected,
    projected_shelter_status,
    refresh_occupancy,
    refresh_shelter_occupants,
    refresh_shelter_stock,
    resolve_shelter_code_for_registry_delete,
    sync_booking_stay,
)
from worker.mongo.announcement import apply_announcement
from worker.mongo.on_hand import refresh_on_hand
from worker.projectors.announcement import project_announcement
from worker.projectors.donation import project_donation
from worker.projectors.donation_need_counter import plan_need_counters
from worker.projectors.evacuee import project_evacuee
from worker.projectors.job import project_job, project_job_application
from worker.projectors.needs import project_needs_for_shelter
from worker.projectors.shelter import project_shelter
from worker.projectors.shift_assignment import project_shift_assignment
from worker.projectors.volunteer import project_volunteer
from worker.quota.settle import (
    reserve_walk_in_quota,
    settle_donation_quota,
    settle_shelved_quota,
)

logger = logging.getLogger(__name__)

REGISTRY_DB = "registry"


async def _reproject_needs(couch: Any, shelter_code: str) -> None:
    """Recompute public_needs from open campaigns − donations for one shelter."""
    need_actions = await project_needs_for_shelter(couch, shelter_code)
    for action, payload in need_actions:
        await apply_need(action, payload)


async def _reproject_shelter_database(
    couch: Any, shelter_code: str, *, persons_only: bool = False
) -> None:
    """Rebuild a shelter DB's projections when its shelter (re)opens in public.

    A cancelled shelter's projections were purged and its changes skipped meanwhile
    (draft-shelter-cancelled-status.md); a closed one lost its needs, stocks and
    occupants, and its persons too once retention expired (CR-183). Either way the DB
    has to be rescanned — tailing from its checkpoint alone would leave the untouched
    docs missing."""
    database = shelter_db_name(shelter_code)
    if not await couch.database_exists(database):
        return
    # Imported here: bootstrap → worker.quota → expiry imports bootstrap back.
    from worker.couch.bootstrap import bootstrap_database

    if persons_only:
        await bootstrap_database(couch, database, persons_only=True)
        await refresh_occupancy(couch, shelter_code)
    else:
        await bootstrap_database(couch, database)


async def _process_closed_shelter_change(
    couch: Any, database: str, shelter_code: str, change: dict[str, Any]
) -> None:
    """A closed shelter stays searchable, so only its persons follow CouchDB — an
    opt-out or check-out after closing must still reach the public plane (CR-183 FR-10).
    Everything operational was dropped on close and must not come back.

    Persons are only updated or removed here, never added: a replay from an old
    checkpoint (a closed shelter without ``closed_at`` is tailed but never bootstrapped)
    or a change landing just after the retention deadline would otherwise re-publish
    someone retention already deleted."""
    doc_id = change.get("id")
    if change.get("deleted"):
        if doc_id:
            await apply_person("delete", {"_id": doc_id})
        return
    doc = change.get("doc")
    if not doc or doc.get("type") != "evacuee":
        return
    household = None
    household_id = doc.get("household_id")
    if household_id:
        household = await couch.get_doc(database, str(household_id))
    action, payload = project_evacuee(
        doc, shelter_code=shelter_code, household=household
    )
    if action != "upsert" or (payload and await is_person_projected(payload["_id"])):
        await apply_person(action, payload)
    await sync_booking_stay(doc)


async def _audit_diff_or_hold(
    couch: Any, database: str, change: dict[str, Any], seq: Any
) -> None:
    """Write the change's audit event, or raise so the checkpoint stays put.

    Raising before ``save_checkpoint`` makes the feed retry from this seq, the same
    hold ``copy_audit_doc`` uses — a transient ``audit_log`` outage must not drop
    the event for good (only ``--bootstrap`` would bring it back).
    """
    if await audit_diff(couch, database, change) is AuditCopy.RETRY:
        raise AuditCopyIncomplete(
            f"{database}: audit event for {change.get('id')} not written; "
            f"holding the checkpoint at seq {seq}"
        )


async def process_change(couch: Any, database: str, change: dict[str, Any]) -> None:
    seq = change.get("seq")
    if seq is None:
        return

    if database == CATALOG_DB:
        await _audit_diff_or_hold(couch, database, change, seq)
        await save_checkpoint(database, seq)
        return

    if database != REGISTRY_DB:
        gated_code = shelter_code_from_db_name(database)
        public_status = (
            await projected_shelter_status(gated_code) if gated_code else None
        )
        if gated_code and public_status is None:
            # Cancelled shelter (no public row): project nothing for it. Reverting the
            # status rescans the DB via _reproject_shelter_database.
            await save_checkpoint(database, seq)
            return
        if gated_code and public_status == "unknown":
            # CR-252: external shelter — it has no operational DB content to project.
            await save_checkpoint(database, seq)
            return
        if gated_code:
            await _audit_diff_or_hold(couch, database, change, seq)
        if gated_code and not change.get("deleted") and is_audit_doc(change.get("doc")):
            outcome = await copy_audit_doc(couch, change["doc"], database)
            if outcome is AuditCopy.RETRY:
                raise AuditCopyIncomplete(
                    f"{database}: audit doc {change['doc'].get('_id')} not copied; "
                    f"holding the checkpoint at seq {seq}"
                )
            await save_checkpoint(database, seq)
            return
        if gated_code and public_status == "closed":
            await _process_closed_shelter_change(couch, database, gated_code, change)
            await save_checkpoint(database, seq)
            return

    if change.get("deleted"):
        doc_id = change.get("id")
        if not doc_id:
            await save_checkpoint(database, seq)
            return
        if database == REGISTRY_DB:
            if doc_id.startswith("announcement:"):
                await apply_announcement("delete", {"_id": doc_id})
            elif doc_id.startswith("master_data:volunteer_skills"):
                # `master_data:volunteer_skills[:SHELTER]` → its projected config id.
                # Without this the public gate would keep enforcing a list that staff
                # deleted (CR-100).
                from worker.mongo.config import apply_config
                from worker.projectors.master_data import volunteer_skills_config_id

                suffix = doc_id.split("master_data:volunteer_skills", 1)[1].lstrip(":")
                await apply_config(
                    "delete", {"_id": volunteer_skills_config_id(suffix or None)}
                )
            else:
                deleted_doc = change.get("doc")
                shelter_code = await resolve_shelter_code_for_registry_delete(
                    doc_id, deleted_doc=deleted_doc
                )
                if shelter_code:
                    await apply_shelter_deactivate(shelter_code)
                    await delete_persons_for_shelter(shelter_code)
                    await delete_needs_for_shelter(shelter_code)
                    await delete_stocks_for_shelter(shelter_code)
        else:
            shelter_code = shelter_code_from_db_name(database)
            if shelter_code:
                await apply_person("delete", {"_id": doc_id})
                if doc_id.startswith("evacuee:"):
                    # EXT-005/007: a departed/removed evacuee changes headcount and occupant list.
                    await refresh_occupancy(couch, shelter_code)
                    await refresh_shelter_occupants(couch, shelter_code)
                elif doc_id.startswith("donation:"):
                    await apply_donation("delete", {"_id": doc_id})
                    # Declared qty left the board — recompute remaining needs.
                    await _reproject_needs(couch, shelter_code)
                elif doc_id.startswith("donation_campaign:"):
                    # The campaign's open needs leave the public board with it.
                    await _reproject_needs(couch, shelter_code)
                elif doc_id.startswith("job:"):
                    await apply_job("delete", {"_id": doc_id})
                elif doc_id.startswith("job_application:"):
                    await apply_job_application("delete", {"_id": doc_id})
                elif doc_id.startswith("shift_assignment:"):
                    await apply_shift_assignment("delete", {"_id": doc_id})
                elif doc_id.startswith("stock_ledger:"):
                    # A deleted entry raises the shortfall again, so the ceiling has to
                    # go back up with it — a delete row carries no doc to read a type
                    # from, hence the id prefix. With no doc there is no reason to
                    # filter on either, so a removed donation row is assumed.
                    await refresh_on_hand(couch, shelter_code)
                    await settle_shelved_quota(
                        couch, shelter_code, now=datetime.now(UTC)
                    )
                    await refresh_shelter_stock(couch, shelter_code)  # EXT-004/006
                    await _reproject_needs(couch, shelter_code)
                elif doc_id.startswith("stock_threshold_override:"):
                    await refresh_shelter_stock(couch, shelter_code)  # EXT-004/006
        await save_checkpoint(database, seq)
        return

    doc = change.get("doc")
    if not doc:
        await save_checkpoint(database, seq)
        return

    if database == REGISTRY_DB:
        doc_type = doc.get("type")
        if doc_type == "shelter":
            action, payload = project_shelter(doc)
            code = str(payload["_id"]) if payload and payload.get("_id") else None
            previous_status = await projected_shelter_status(code) if code else None
            closed = action == "upsert" and payload["status"] == "closed"
            # FR-9 (#645): reopening has to rescan whether the row was purged
            # (cancelled) or kept as closed — either way the DB was not fully projected.
            relisted = (
                action == "upsert"
                and code is not None
                and not closed
                and not payload.get("is_external")
                and previous_status in (None, "closed")
            )
            await apply_shelter(action, payload)
            if action == "delete" and code:
                await delete_persons_for_shelter(code)
                await delete_occupants_for_shelter(code)
                await delete_needs_for_shelter(code)
                await delete_stocks_for_shelter(code)
                # Cancelled shelter: its postings leave the volunteer board too.
                await delete_jobs_for_shelter(code)
            elif closed and code:
                await delete_closed_shelter_operations(code, trigger="shelter_closed")
                # CR-251 FR-10: unhidden while closed (row purged → no previous status):
                # its persons were never projected, so rescan them within retention.
                if previous_status is None:
                    from worker.couch.bootstrap import read_retention_months
                    from worker.projectors.shelter import (
                        RetentionPhase,
                        classify_registry_shelter,
                    )

                    phase = classify_registry_shelter(
                        doc,
                        retention_months=await read_retention_months(couch),
                        now=datetime.now(UTC),
                    )
                    if phase is RetentionPhase.CLOSED_WITHIN_RETENTION:
                        await _reproject_shelter_database(
                            couch, code, persons_only=True
                        )
            elif relisted and code:
                await _reproject_shelter_database(couch, code)
        elif doc_type == "announcement":
            action, payload = project_announcement(doc)
            await apply_announcement(action, payload)
        elif doc_type == "config":
            from worker.mongo.config import apply_config
            from worker.projectors.config import project_config

            action, payload = project_config(doc)
            await apply_config(action, payload)
        elif doc_type == "master_data":
            # Only the controlled-skill list crosses over (CR-100) — see the
            # projector's own doc for why it is an allow-list, not a copy.
            from worker.mongo.config import apply_config
            from worker.projectors.master_data import project_master_data

            action, payload = project_master_data(doc)
            await apply_config(action, payload)
    else:
        shelter_code = shelter_code_from_db_name(database)
        if shelter_code:
            doc_type = doc.get("type")
            if doc_type == "evacuee":
                household = None
                household_id = doc.get("household_id")
                if household_id:
                    household = await couch.get_doc(database, str(household_id))
                action, payload = project_evacuee(
                    doc, shelter_code=shelter_code, household=household
                )
                await apply_person(action, payload)
                await sync_booking_stay(doc)
                # EXT-005/007: check-in/out, zone move, or any other evacuee field change
                # can shift the headcount/demographic breakdown and occupant list.
                await refresh_occupancy(couch, shelter_code)
                await refresh_shelter_occupants(couch, shelter_code)
            elif doc_type == "donation":
                action, payload = project_donation(doc, shelter_code=shelter_code)
                await apply_donation(action, payload)
                # A donation that left declared/received stops holding its reservation.
                # Driven off the CouchDB doc — the system of record — because the BFF
                # cancels there directly and never touches the Mongo buffer.
                now = datetime.now(UTC)
                await settle_donation_quota(doc, now=now)
                # …and one that arrived without ever reserving — a walk-in staff keyed
                # in — has to start holding it, or the counter hands the same goods out
                # to a public donor as well.
                walk_in_reconciled = await reserve_walk_in_quota(
                    couch, doc, shelter_code=shelter_code, now=now
                )
                # A booking that became `received` hands back what never arrived (its
                # shortfall) now, not at the next ledger row (CR-206 FR-MP-27c) — a
                # booking closed from its point receipts writes no ledger row of its own.
                # A walk-in just reconciled the same shelter, so it needs no second pass.
                if doc.get("status") == "received" and not walk_in_reconciled:
                    await settle_shelved_quota(couch, shelter_code, now=now)
                # New/updated declared items change remaining qty on the public board.
                await _reproject_needs(couch, shelter_code)
            elif doc_type == "donation_campaign":
                # CR-060: seed the atomic quota ceiling FastAPI reserves against. The
                # campaign doc is already in hand from the change row — no re-fetch,
                # unlike the full re-scan _reproject_needs does.
                await apply_need_counters(
                    plan_need_counters(doc, shelter_code=shelter_code)
                )
                # A counter seeded now starts at on_hand_qty 0 even when the shelf is
                # already full, so give it the current balance before it takes bookings.
                await refresh_on_hand(couch, shelter_code)
                await _reproject_needs(couch, shelter_code)
            elif doc_type == "stock_ledger":
                # Goods on the shelf lower what a need still has to be donated, so they
                # lower the reservation ceiling too — the counter caps at
                # ``qty_target − on_hand_qty``. Nothing used to react to a ledger entry
                # at all: the board kept advertising the old shortfall and the counter
                # kept accepting bookings against the bare target.
                await refresh_on_hand(couch, shelter_code)
                # …and the same goods leave reserved_qty, or the ceiling drops twice.
                # Only a donation receipt moves what a booking still owes; issues,
                # adjustments and kitchen rows change on_hand alone, and reconciling
                # a whole shelter for each of those would be a full scan for nothing.
                if doc.get("reason") == "donation":
                    await settle_shelved_quota(
                        couch, shelter_code, now=datetime.now(UTC)
                    )
                await refresh_shelter_stock(couch, shelter_code)  # EXT-004/006
                await _reproject_needs(couch, shelter_code)
            elif doc_type == "job":
                action, payload = project_job(doc, shelter_code=shelter_code)
                await apply_job(action, payload)
            elif doc_type == "job_application":
                action, payload = project_job_application(
                    doc, shelter_code=shelter_code
                )
                await apply_job_application(action, payload)
            elif doc_type == "shift_assignment":
                # The assignee's profile is the only source of the phone hash the
                # portal looks a schedule up by, so it has to be read alongside.
                volunteer = None
                volunteer_id = doc.get("volunteer_id")
                if volunteer_id:
                    volunteer = await couch.get_doc(database, str(volunteer_id))
                action, payload = project_shift_assignment(
                    doc, shelter_code=shelter_code, volunteer=volunteer
                )
                await apply_shift_assignment(action, payload)
            elif doc_type == "volunteer":
                action, payload = project_volunteer(doc, shelter_code=shelter_code)
                await apply_volunteer(action, payload)
            elif doc_type == "stock_threshold_override":
                await refresh_shelter_stock(couch, shelter_code)  # EXT-004/006
            elif doc_type == "supply_item":
                await _reproject_needs(couch, shelter_code)

    await save_checkpoint(database, seq)
