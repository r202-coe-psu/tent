"""One-shot bootstrap: project existing CouchDB docs into MongoDB."""

from __future__ import annotations

import functools
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

import httpx

from worker.audit_log import (
    AuditCopy,
    AuditCopyIncomplete,
    copy_all_audit_docs,
    copy_audit_doc,
)
from worker.couch.checkpoint import (
    allow_checkpoint_rewind,
    get_checkpoint,
    get_projection_version,
    save_checkpoint,
    save_projection_version,
)
from worker.couch.client import CouchClient
from worker.masking import shelter_code_from_db_name, shelter_db_name
from worker.mongo import (
    apply_donation,
    apply_job,
    apply_job_application,
    apply_need,
    apply_need_counters,
    apply_person,
    apply_shelter,
    apply_shift_assignment,
    apply_volunteer,
    delete_closed_shelter_operations,
    delete_jobs_for_shelter,
    delete_needs_for_shelter,
    delete_occupants_for_shelter,
    delete_persons_for_shelter,
    delete_stocks_for_shelter,
    refresh_occupancy,
    refresh_shelter_occupants,
    refresh_shelter_stock,
    sync_booking_stay,
    sync_job_shift_slot,
)
from worker.mongo.on_hand import refresh_on_hand
from worker.projection_version import PROJECTION_VERSION
from worker.projectors.config import APP_CONFIG_ID
from worker.projectors.donation import project_donation
from worker.projectors.donation_need_counter import plan_need_counters
from worker.projectors.evacuee import project_evacuee
from worker.projectors.job import project_job, project_job_application
from worker.projectors.needs import project_needs_for_shelter
from worker.projectors.shelter import (
    RetentionPhase,
    classify_registry_shelter,
    is_shelter_external,
    parse_retention_months,
    project_shelter,
)
from worker.projectors.shift_assignment import project_shift_assignment
from worker.projectors.volunteer import project_volunteer
from worker.runtime.health import current_health

logger = logging.getLogger(__name__)

REGISTRY_DB = "registry"


def _marks_bootstrap[**P, R](
    fn: Callable[P, Awaitable[R]],
) -> Callable[P, Awaitable[R]]:
    """Flag a scan in the runner's health state while ``fn`` runs (CR-270 FR-2.4):
    feed stall is not judged meanwhile, by the watchdog nor by ``worker-healthcheck``.
    Covers the start-up bootstrap job and a re-projection run from the registry feed."""

    @functools.wraps(fn)
    async def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        with current_health().bootstrapping():
            return await fn(*args, **kwargs)

    return wrapper


async def _load_households(
    couch: CouchClient, database: str
) -> dict[str, dict[str, Any]]:
    households: dict[str, dict[str, Any]] = {}
    async for doc in couch.iter_all_docs(database):
        if doc.get("type") == "household" and doc.get("_id"):
            households[str(doc["_id"])] = doc
    return households


@_marks_bootstrap
async def bootstrap_database(
    couch: CouchClient, database: str, *, persons_only: bool = False
) -> None:
    """Project every doc of one database.

    ``persons_only`` is for a closed shelter in its retention window: it stays
    searchable, but its needs, stocks and occupants are gone for good (CR-183 FR-4)."""
    if not await couch.database_exists(database):
        logger.warning("Database %s does not exist — skipping bootstrap", database)
        return

    # Read the update seq BEFORE scanning and checkpoint it afterwards: a change that
    # lands mid-scan (after its doc was already read) is then replayed by the _changes
    # tail instead of being skipped. Projection writes are upserts, so replay is safe.
    seq = await couch.db_update_seq(database)
    audit_retry = False

    shelter_code = shelter_code_from_db_name(database)
    if database == REGISTRY_DB:
        async for doc in couch.iter_all_docs(REGISTRY_DB):
            doc_type = doc.get("type")
            if doc_type == "shelter":
                action, payload = project_shelter(doc)
                await apply_shelter(action, payload)
                if action == "delete" and payload and payload.get("_id"):
                    code = str(payload["_id"])
                    await delete_persons_for_shelter(code)
                    await delete_occupants_for_shelter(code)
                    await delete_needs_for_shelter(code)
                    await delete_stocks_for_shelter(code)
                    # Cancelled shelter: its postings leave the volunteer board too.
                    await delete_jobs_for_shelter(code)
                elif payload and payload["status"] == "closed":
                    await delete_closed_shelter_operations(
                        str(payload["_id"]), trigger="shelter_closed"
                    )
            elif doc_type == "announcement":
                from worker.mongo.announcement import apply_announcement
                from worker.projectors.announcement import project_announcement

                action, payload = project_announcement(doc)
                await apply_announcement(action, payload)
            elif doc_type == "config":
                from worker.mongo.config import apply_config
                from worker.projectors.config import project_config

                action, payload = project_config(doc)
                await apply_config(action, payload)
        await save_checkpoint(REGISTRY_DB, seq)
        logger.info("Bootstrap complete for %s (seq=%s)", REGISTRY_DB, seq)
        return

    if shelter_code is None:
        return

    households = await _load_households(couch, database)

    if persons_only:
        async for doc in couch.iter_all_docs(database):
            if doc.get("type") == "evacuee":
                household_id = doc.get("household_id")
                household = households.get(household_id) if household_id else None
                action, payload = project_evacuee(
                    doc, shelter_code=shelter_code, household=household
                )
                await apply_person(action, payload)
                await sync_booking_stay(doc)
            elif (
                doc.get("type") == "audit"
                and await copy_audit_doc(couch, doc, database) is AuditCopy.RETRY
            ):
                audit_retry = True
        if audit_retry:
            raise AuditCopyIncomplete(
                f"{database}: bootstrap left audit events uncopied; checkpoint held"
            )
        await save_checkpoint(database, seq)
        logger.info("Bootstrap complete for %s, persons only (seq=%s)", database, seq)
        return

    # Shift counters depend on jobs, applications and assignments together, so they are
    # reconciled once per shift after the scan rather than once per document (and after
    # every job is seeded, whatever order _all_docs returned them in).
    shift_slots: set[tuple[str, str]] = set()
    async for doc in couch.iter_all_docs(database):
        doc_type = doc.get("type")
        if doc_type == "evacuee":
            household_id = doc.get("household_id")
            household = households.get(household_id) if household_id else None
            action, payload = project_evacuee(
                doc, shelter_code=shelter_code, household=household
            )
            await apply_person(action, payload)
            await sync_booking_stay(doc)
        elif doc_type == "donation":
            action, payload = project_donation(doc, shelter_code=shelter_code)
            await apply_donation(action, payload)
        elif doc_type == "donation_campaign":
            # Bootstrap has to seed counters too, not just the CDC path (CR-060). A
            # freshly provisioned environment — first deploy, or a DR restore — runs
            # bootstrap and then tails _changes from the checkpoint it just saved, so
            # campaigns that already existed never arrive as change events. Without
            # this the counters stay empty and reserve_quota falls open: the system
            # looks healthy while enforcing no ceiling at all.
            await apply_need_counters(
                plan_need_counters(doc, shelter_code=shelter_code)
            )
        elif doc_type == "job":
            # Same reason as the counters below: a job posted before this worker first
            # ran never arrives as a change event, and an unseeded VolunteerJobSlot
            # makes reserve_job_slot answer NOT_SEEDED for a job that is genuinely open.
            action, payload = project_job(doc, shelter_code=shelter_code)
            await apply_job(action, payload)
        elif doc_type == "job_application":
            action, payload = project_job_application(doc, shelter_code=shelter_code)
            pair = await apply_job_application(action, payload, reconcile=False)
            if pair:
                shift_slots.add(pair)
        elif doc_type == "shift_assignment":
            volunteer_id = doc.get("volunteer_id")
            volunteer = (
                await couch.get_doc(database, str(volunteer_id))
                if volunteer_id
                else None
            )
            action, payload = project_shift_assignment(
                doc, shelter_code=shelter_code, volunteer=volunteer
            )
            pair = await apply_shift_assignment(action, payload, reconcile=False)
            if pair:
                shift_slots.add(pair)
        elif doc_type == "volunteer":
            # The portal reads a profile the same way it reads a schedule — by phone
            # hash — so a volunteer registered before this worker first ran must be
            # projected here too, or their own profile screen comes back empty.
            action, payload = project_volunteer(doc, shelter_code=shelter_code)
            await apply_volunteer(action, payload)
        elif (
            doc_type == "audit"
            and await copy_audit_doc(couch, doc, database) is AuditCopy.RETRY
        ):
            audit_retry = True

    for job_id, shift_id in sorted(shift_slots):
        await sync_job_shift_slot(job_id=job_id, shift_id=shift_id)

    # Same reason the counters are seeded above: the ledger entries already on disk
    # never arrive as change events, and a counter left at on_hand_qty 0 enforces the
    # bare target instead of what is genuinely still needed.
    await refresh_on_hand(couch, shelter_code)
    # …and reserved_qty has to stop holding what that ledger already put on the shelf.
    # Counters written before settle_shelved_quota existed carry received goods in
    # both terms; no change event will revisit an idle shelter to fix them.
    # Imported here: worker.quota's package init pulls in expiry, which imports this
    # module back for list_all_shelter_codes.
    from worker.quota.settle import settle_shelved_quota

    await settle_shelved_quota(couch, shelter_code, now=datetime.now(UTC))
    # EXT-005/006/007: occupancy first — shelter_stocks' reorder_threshold calc reads it.
    await refresh_occupancy(couch, shelter_code)
    await refresh_shelter_stock(couch, shelter_code)  # EXT-004/006
    await refresh_shelter_occupants(couch, shelter_code)  # EXT-007

    need_actions = await project_needs_for_shelter(couch, shelter_code)
    for action, payload in need_actions:
        await apply_need(action, payload)

    if audit_retry:
        raise AuditCopyIncomplete(
            f"{database}: bootstrap left audit events uncopied; checkpoint held"
        )
    await save_checkpoint(database, seq)
    logger.info("Bootstrap complete for %s (seq=%s)", database, seq)


async def read_retention_months(couch: CouchClient) -> int:
    """``config:app.retention_months_after_close`` read straight from the registry —
    it is not in the public allow-list (CR-183 FR-6). Falls back to the default."""
    try:
        config_app = await couch.get_doc(REGISTRY_DB, APP_CONFIG_ID)
    except httpx.HTTPError, ValueError:
        logger.warning("Could not read %s — using the default retention", APP_CONFIG_ID)
        config_app = None
    return parse_retention_months(config_app)


async def list_listened_shelters(
    couch: CouchClient, *, now: datetime | None = None
) -> dict[str, RetentionPhase]:
    """Registry shelters whose DB is tailed, with their phase (CR-183 FR-7).
    ``RetentionPhase.is_bootstrapped`` narrows this to the ones a scan rebuilds."""
    if not await couch.database_exists(REGISTRY_DB):
        return {}
    retention_months = await read_retention_months(couch)
    now = now or datetime.now(UTC)
    listened: dict[str, RetentionPhase] = {}
    async for doc in couch.iter_all_docs(REGISTRY_DB):
        if doc.get("type") != "shelter" or not doc.get("code"):
            continue
        phase = classify_registry_shelter(
            doc, retention_months=retention_months, now=now
        )
        if phase.is_listened:
            listened[str(doc["code"])] = phase
    return dict(sorted(listened.items()))


async def list_all_shelter_codes(couch: CouchClient) -> list[str]:
    """Every shelter in the registry, open or not.

    Sweeps that must not skip closed shelters use this — a closed shelter can still
    hold donations with a live reservation that needs expiring.
    """
    if not await couch.database_exists(REGISTRY_DB):
        return []
    codes: list[str] = []
    async for doc in couch.iter_all_docs(REGISTRY_DB):
        if doc.get("type") != "shelter":
            continue
        if is_shelter_external(doc):
            # CR-252 FR-12: no shelter DB content, so no sweep has anything to do.
            continue
        code = doc.get("code")
        if code:
            codes.append(str(code))
    return sorted(set(codes))


@_marks_bootstrap
async def bootstrap_all(couch: CouchClient) -> None:
    """Full scan; records PROJECTION_VERSION only once every database has succeeded.

    Any exception propagates before the version is written, so the next start retries.
    """
    logger.info("Starting bootstrap scan (projection version %s)", PROJECTION_VERSION)
    await bootstrap_database(couch, REGISTRY_DB)
    listened = await list_listened_shelters(couch)
    for code, phase in listened.items():
        if not phase.is_bootstrapped:
            await copy_all_audit_docs(couch, shelter_db_name(code))
            continue
        await bootstrap_database(
            couch,
            shelter_db_name(code),
            persons_only=phase is RetentionPhase.CLOSED_WITHIN_RETENTION,
        )
    # Shelters without a full scan still serve EXT-005 counts — recompute those so a
    # projector change (e.g. #791, PDPA D8) reaches them too. Not their occupant list:
    # a closed shelter has none (CR-183 FR-4).
    for code in await list_all_shelter_codes(couch):
        if listened.get(code) is not RetentionPhase.OPEN:
            await refresh_occupancy(couch, code)
    await save_projection_version(PROJECTION_VERSION)
    logger.info("Bootstrap finished (projection version %s stored)", PROJECTION_VERSION)


async def bootstrap_reason() -> str | None:
    """Why a bootstrap is needed on start, or None when the projections are current."""
    if await get_checkpoint(REGISTRY_DB) is None:
        return "first install (no registry checkpoint)"
    stored = await get_projection_version()
    if stored is None:
        return (
            f"projection version not recorded yet (code is v{PROJECTION_VERSION}) — "
            "one-off re-projection on an existing install"
        )
    if stored < PROJECTION_VERSION:
        return f"projection version upgrade from v{stored} to v{PROJECTION_VERSION}"
    if stored > PROJECTION_VERSION:
        logger.warning(
            "Stored projection version v%s is newer than this worker's v%s "
            "(rollback?) — not bootstrapping; Mongo rows may carry a newer shape",
            stored,
            PROJECTION_VERSION,
        )
    return None


async def needs_bootstrap() -> bool:
    return await bootstrap_reason() is not None


async def maybe_bootstrap(couch: CouchClient, *, force: bool) -> bool:
    """Run bootstrap_all when forced or needed. Returns True if it ran."""
    reason = (
        "forced by --bootstrap / --bootstrap-only"
        if force
        else await bootstrap_reason()
    )
    if reason is None:
        logger.info(
            "Projections up to date (v%s) — skipping bootstrap", PROJECTION_VERSION
        )
        return False
    logger.info("Bootstrap triggered: %s", reason)
    if force:
        # FR-2.4a: an explicit --bootstrap is the one deliberate checkpoint reset.
        with allow_checkpoint_rewind():
            await bootstrap_all(couch)
    else:
        await bootstrap_all(couch)
    return True
