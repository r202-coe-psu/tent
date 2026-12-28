"""Inbound loop — persist public donation buffer docs into CouchDB."""

from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from tent_model import DonationBuffer

from worker.couch.client import CouchClient
from worker.inbound.donation_photos import (
    PhotoLink,
    bind_photos,
    drop_foreign_photos,
    photos_settled,
    photos_to_keep,
)
from worker.inbound.drain import BufferDrain
from worker.masking import phone_hash, shelter_db_name
from worker.quota.settle import settle_donation_quota
from worker.runtime.runner import beat
from worker.timeutil import iso_utc

logger = logging.getLogger(__name__)

#: How long a public booking can sit in Mongo before CouchDB — and therefore the needs
#: board and the booking pre-check, which both read CouchDB — knows about it.
#:
#: That lag is the window two donors can book the same last units in: each reads a state
#: where the other's booking has not landed. The atomic counter is the backstop, but it
#: only enforces ``reserved_qty ≤ qty_target`` and knows nothing about warehouse stock,
#: so a shelter already holding goods can still be over-collected inside the window.
#: Closing that properly means giving the counter a stock-aware ceiling; until then a
#: shorter poll is what keeps the exposure small. Three seconds costs one extra indexed
#: Mongo query per second across all shelters.
POLL_INTERVAL_SECONDS = 3

#: ``donation`` schema_v this writer stamps. Keep in step with the walk-in writer in the
#: frontend — both channels write the same shape (schema.md §2.3).
DONATION_SCHEMA_V = 12

_AUDIT_SCHEMA_V = 1
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def campaign_auto_approve_audit_id(donation_id: str) -> str:
    """Fixed ``audit:{26 Crockford chars}`` id of a booking's campaign auto-approval.

    Inbound can run the same buffer row more than once (a CouchDB write that succeeds
    while the Mongo ``synced_to_couch`` flag does not), so the audit id is derived from
    the donation rather than minted: a second run hits the same id and CouchDB refuses
    it. SHA-256 of ``"{donation_id}:campaign_auto_approve"``, first 130 bits as Crockford
    base32 — the encoding ``deriveDeterministicLedgerId`` uses in the frontend.
    """
    digest = hashlib.sha256(f"{donation_id}:campaign_auto_approve".encode()).digest()
    value = int.from_bytes(digest, "big") >> (256 - 130)
    chars = [_CROCKFORD[(value >> (5 * (25 - i))) & 31] for i in range(26)]
    return "audit:" + "".join(chars)


def auto_approved_lines(items: list[dict[str, Any]]) -> list[int]:
    """Index of every line FastAPI approved by the campaign rule (CR-174 FR-2).

    Before a booking reaches CouchDB no person can have reviewed it, so every approved
    line in the buffer was approved by the system.
    """
    return [
        index
        for index, item in enumerate(items)
        if isinstance(item, dict) and item.get("review_status") == "approved"
    ]


def build_auto_approve_audit(
    *,
    donation_id: str,
    shelter_code: str,
    booking_ref: str | None,
    lines: list[int],
    now: str,
) -> dict[str, Any]:
    """The ``audit`` of a campaign auto-approval (CR-174 FR-26).

    Same envelope as the staff app's ``createAuditEntry``. ``manual_adjust`` because the
    ``audit.action`` enum (schema.md §2.12) has no approval value and staff approvals
    already use it; ``context.approved_by: 'system'`` is what tells the two apart.
    """
    return {
        "_id": campaign_auto_approve_audit_id(donation_id),
        "type": "audit",
        "schema_v": _AUDIT_SCHEMA_V,
        "shelter_code": shelter_code,
        "created_at": now,
        "updated_at": now,
        "created_by": "system",
        "action": "manual_adjust",
        "target_type": "donation",
        "target_id": donation_id,
        "reason": (f"อนุมัติอัตโนมัติ — รายการอยู่ในแคมเปญ ({booking_ref or donation_id})"),
        "context": {
            "approved_by": "system",
            "rule": "campaign_line",
            "lines": lines,
            "booking_ref": booking_ref,
        },
        "occurred_at": now,
    }


async def _write_auto_approve_audit(
    couch: CouchClient, database: str, audit: dict[str, Any]
) -> None:
    """Create the audit once, logging a failure. A ``conflict`` means it already exists."""
    try:
        rows = await couch.bulk_docs(database, [audit])
    except Exception:
        logger.exception("Failed to write auto-approve audit %s", audit["_id"])
        return
    for row in rows:
        error = row.get("error")
        if error and error != "conflict":
            logger.error("CouchDB refused auto-approve audit %s: %s", audit["_id"], row)


#: Flip/re-PUT rounds before a row is left for the next poll. Each round is one donor
#: edit (or cancel) landing inside the PUT→flip window, so a third in a row is not a
#: race any more — the next poll starts from a fresh read anyway.
_MAX_REPUTS = 3

#: What a donor edit or cancel moves in the buffer row: ``status`` (cancel, item edit),
#: the length of the append-only ``revisions`` (item edit) and the courier number.
_Fingerprint = tuple[str, int, str | None]


def _fingerprint(row: DonationBuffer) -> _Fingerprint:
    logistics = row.logistics or {}
    return (row.status, len(row.revisions), logistics.get("courier_tracking_no"))


def _unsynced_filter(
    row_id: str, fingerprint: _Fingerprint | None = None
) -> dict[str, Any]:
    """Mongo filter for the row while it is unsynced — and, given one, still as read.

    A ``None`` courier number matches a missing ``logistics`` / tracking number too:
    Mongo's ``null`` equality matches both a null and an absent field.
    """
    query: dict[str, Any] = {"_id": row_id, "synced_to_couch": False}
    if fingerprint is not None:
        status, revisions, tracking_no = fingerprint
        query["status"] = status
        query["revisions"] = {"$size": revisions}
        query["logistics.courier_tracking_no"] = tracking_no
    return query


def _build_couch_doc(
    donation: DonationBuffer, doc_id: str, now: str, links: dict[str, PhotoLink]
) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "_id": doc_id,
        "type": "donation",
        # 11 for items[].drop_off_point_id (CR-206 — FastAPI checked it against the
        # shelter's drop-off points; point_receipts[] is staff's, never written here);
        # 10 for logistics.vehicle_plate (CR-209) — copied with `logistics`, below.
        # 9 for photos (CR-175 donor photos); 8 for items[].line_key (CR-196); 7 was items[].review_status / review_reason_code /
        # review_reason (CR-174). FastAPI sets both on every line, and the lines are copied
        # whole below. 6 was reject_reason / reject_reason_code + received_summary.items[].rejected
        # (CR-172); 5 was redirect_to_shelter_code (CR-087); 4 was revisions[] (CR-080).
        # This line read 2 until CR-080, two versions behind: CR-038 moved items[].qty to
        # qty_str and took schema.md §2.3 to 3, but only the walk-in writer followed, so
        # every public donation was stamped a version it had already outgrown. Keep both
        # writers in step.
        "schema_v": DONATION_SCHEMA_V,
        "channel": "public",
        "shelter_code": donation.shelter_code,
        "campaign_id": donation.campaign_id,
        # Mongo hands these back naive (UTC without an offset) — see `iso_utc`.
        "created_at": iso_utc(donation.created_at),
        "updated_at": now,
        "declared_at": iso_utc(donation.created_at),
        "expires_at": iso_utc(donation.expires_at) if donation.expires_at else None,
        "created_by": "public",
        "booking_ref": donation.booking_ref,
        "tracking_token_hash": donation.tracking_token_hash,
        "kind": "items",
        "donor": {
            "name": donation.donor.name,
            "phone": donation.donor.phone,
            # Of the normalized number (CR-173 FR-13), as the backend hashes it —
            # `081-234-5678` and `+66812345678` must land on the same hash.
            "phone_hash": phone_hash(donation.donor.phone),
            "line_id": donation.donor.line_id,
            "email": donation.donor.email,
        },
        # Whole, so items[].review_* (CR-174) and items[].drop_off_point_id (CR-206)
        # arrive as FastAPI wrote them.
        "items": donation.items_declared,
        "logistics": donation.logistics,
        # Read off the lines by FastAPI (CR-174 FR-4..FR-6), not a fixed initial value.
        "status": donation.status,
        # Donor edits made before this reached CouchDB (CR-080) — carry the log across
        # so the shelter sees the full history, not just the final shape.
        "revisions": donation.revisions,
        "source": "public",
    }
    if donation.photos:
        doc["photos"] = photos_to_keep(donation.photos, links)
    return doc


def _is_conflict(exc: Exception) -> bool:
    return isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 409


async def _settle_after_flip(
    couch: CouchClient, database: str, doc_id: str, our_rev: str | None
) -> None:
    """Catch up a CouchDB change that landed while the buffer was still unsynced.

    ``settle_donation_quota`` ignores unsynced buffers, so a staff or BFF change to the
    document between our PUT and the flip was skipped when the change feed delivered it.
    Reading the document after the flip sees everything up to now; later changes find
    the buffer synced and settle themselves. Idempotent — settle CASes on the status.
    """
    try:
        doc = await couch.get_doc(database, doc_id)
        if doc is not None and doc.get("_rev") != our_rev:
            await settle_donation_quota(doc, now=datetime.now(UTC))
    except Exception:
        logger.exception("Post-sync quota settle failed for donation %s", doc_id)


async def _persist_donation(couch: CouchClient, donation: DonationBuffer) -> bool:
    database = shelter_db_name(donation.shelter_code)
    if not await couch.database_exists(database):
        logger.warning(
            "Shelter database %s missing for donation %s", database, donation.id
        )
        return False

    doc_id = _donation_doc_id(donation)

    # The caller's row is a snapshot from the poll's start. A donor may have cancelled or
    # edited since, and building from it would put the stale shape into CouchDB.
    row = await DonationBuffer.find_one(_unsynced_filter(donation.id))
    if row is None:
        return False
    fingerprint = _fingerprint(row)

    # CR-175 FR-11a — bind the photos before the booking exists, so one another booking
    # already holds is cut from `photos` in the same write. A crash after this point
    # leaves photos bound to a booking not yet written; the next run finds them bound to
    # it and writes the booking as if nothing happened. Photos are fixed at booking, so
    # the re-PUT rounds below reuse these links.
    links = await bind_photos(couch, database, doc_id, row.photos)

    now = iso_utc(datetime.now(UTC))
    try:
        result = await couch.put_doc(
            database, _build_couch_doc(row, doc_id, now, links)
        )
    except Exception:
        logger.exception("Failed to persist donation %s to CouchDB", donation.id)
        return False

    if not result.get("ok"):
        logger.error(
            "CouchDB put for donation %s did not acknowledge ok: %s",
            donation.id,
            result,
        )
        return False
    our_rev: str | None = result.get("rev")

    # Mark synced only if the row is still what was just written. The old whole-row
    # ``save()`` put the stale snapshot back over a donor's cancel (reverting it, after
    # its quota was already released) or edit. Nothing else is written back to Mongo.
    collection = DonationBuffer.get_pymongo_collection()
    for attempt in range(_MAX_REPUTS + 1):
        flipped = await collection.update_one(
            _unsynced_filter(donation.id, fingerprint),
            {
                "$set": {
                    "synced_to_couch": True,
                    "photos_linked": photos_settled(links),
                }
            },
        )
        if flipped.matched_count:
            break
        if attempt == _MAX_REPUTS:
            logger.warning(
                "Donation %s kept changing while syncing — leaving it to the next poll",
                donation.id,
            )
            return False

        row = await DonationBuffer.find_one(_unsynced_filter(donation.id))
        if row is None:
            return False
        if not our_rev:
            logger.error(
                "Donation %s changed while syncing but CouchDB returned no rev",
                donation.id,
            )
            return False
        fingerprint = _fingerprint(row)
        now = iso_utc(datetime.now(UTC))
        try:
            # Strict: if anyone but us moved the document, do not overwrite it.
            result = await couch.put_doc(
                database,
                {**_build_couch_doc(row, doc_id, now, links), "_rev": our_rev},
                retry_conflict=False,
            )
        except Exception as exc:
            if _is_conflict(exc):
                logger.error(
                    "CouchDB document %s changed while donation %s was re-syncing — "
                    "leaving it to the next poll",
                    doc_id,
                    donation.id,
                )
            else:
                logger.exception("Failed to re-persist donation %s", donation.id)
            return False
        if not result.get("ok") or not result.get("rev"):
            logger.error(
                "CouchDB re-put for donation %s did not acknowledge ok: %s",
                donation.id,
                result,
            )
            return False
        our_rev = result["rev"]

    # CR-174 FR-26: record the lines the campaign rule approved, from the lines actually
    # synced. After the flip, not before: an audit ahead of a PUT a donor's edit then
    # superseded named lines that no longer exist, and the re-run's copy hit the fixed id
    # and was dropped. A failure here is logged and the row still counts as synced — the
    # donation is in CouchDB, so a re-run could not PUT it again.
    lines = auto_approved_lines(list(row.items_declared))
    if lines:
        audit = build_auto_approve_audit(
            donation_id=doc_id,
            shelter_code=row.shelter_code,
            booking_ref=row.booking_ref,
            lines=lines,
            now=now,
        )
        await _write_auto_approve_audit(couch, database, audit)

    await _settle_after_flip(couch, database, doc_id, our_rev)
    logger.info("Persisted donation %s to %s", donation.id, database)
    return True


def _donation_doc_id(donation: DonationBuffer) -> str:
    return (
        donation.id
        if donation.id.startswith("donation:")
        else f"donation:{donation.id}"
    )


async def _rebind_photos(couch: CouchClient, donation: DonationBuffer) -> bool:
    """Retry the photos a booking already in CouchDB could not bind (FR-11a).

    Inbound writes a booking once and never returns to it, so without this a photo left
    unbound by a 409 would be swept as an orphan after 24 hours.
    """
    database = shelter_db_name(donation.shelter_code)
    doc_id = _donation_doc_id(donation)
    links = await bind_photos(couch, database, doc_id, donation.photos)
    if not photos_settled(links):
        return False
    if not await drop_foreign_photos(couch, database, doc_id, links):
        return False
    # Only the flag: a whole-row save() would put this poll's snapshot back over a
    # donor's cancel or edit made since (the race `_persist_donation` guards against).
    await DonationBuffer.get_pymongo_collection().update_one(
        {"_id": donation.id}, {"$set": {"photos_linked": True}}
    )
    logger.info("Bound the photos of donation %s in %s", donation.id, database)
    return True


class DonationDrain(BufferDrain[DonationBuffer]):
    """New bookings → CouchDB, then a second pass retries photos left unbound."""

    name = "donations"

    @property
    def poll_seconds(self) -> float:
        return POLL_INTERVAL_SECONDS

    async def find_pending(self) -> list[DonationBuffer]:
        return await DonationBuffer.find(
            DonationBuffer.synced_to_couch == False
        ).to_list()

    async def apply(self, row: DonationBuffer) -> bool:
        # Flips ``synced_to_couch`` itself — conditionally, against a donor's race.
        return await _persist_donation(self.couch, row)

    async def drain_once(self, stop_event: asyncio.Event | None = None) -> None:
        await self.drain_pending(stop_event)
        unbound = await DonationBuffer.find(
            DonationBuffer.synced_to_couch == True,
            DonationBuffer.photos_linked == False,
        ).to_list()
        for donation in unbound:
            if stop_event is not None and stop_event.is_set():
                return
            await _rebind_photos(self.couch, donation)
            beat()


async def run_inbound_once(
    couch: CouchClient, *, stop_event: asyncio.Event | None = None
) -> None:
    """One poll: write new bookings to CouchDB, then retry photos left unbound."""
    await DonationDrain(couch).drain_once(stop_event)
