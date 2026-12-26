"""Pending review entries of controlled skills (CR-281 part E).

A volunteer who holds a *controlled* skill needs an entry in ``skill_verifications``, or the
staff list "รอตรวจอาสา" — a CouchDB view that cannot read the catalog — misses them. The rule
of :func:`with_pending_reviews` mirrors ``frontend/src/lib/features/volunteers/domain/
skill-review.ts``; the two test files hold the same table.

:func:`remove_uncontrolled_reviews` is the other direction: once staff stop controlling a
skill, its ``pending`` entries are deleted and one ``audit`` document per volunteer says so.
``verified`` / ``rejected`` entries stay as history.
"""

from __future__ import annotations

import asyncio
import logging
import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from worker.couch.client import CouchClient
from worker.masking import shelter_db_name
from worker.projectors.master_data import is_controlled_item
from worker.runtime.health import current_health
from worker.timeutil import iso_utc
from worker.ulid import new_ulid

logger = logging.getLogger(__name__)

REGISTRY_DB = "registry"
CATALOG_ID = "master_data:volunteer_skills"
ACTOR = "worker"
REASON_REMOVED = "skill_review.removed"

#: Documents per ``_find`` and per ``_bulk_docs``.
BATCH = 50
#: Tries for one document that keeps moving (409) or is refused, before it is left alone.
DOC_ATTEMPTS = 3
AUDIT_ATTEMPTS = 3
AUDIT_RETRY_DELAY_SECONDS = 0.5


@dataclass(frozen=True)
class Skill:
    """A catalog skill with every name a document may hold for it (code, legacy label)."""

    code: str
    names: tuple[str, ...]


def normalize(value: object) -> str:
    return unicodedata.normalize("NFC", str(value).strip().lower())


def skill_of(item: Any) -> Skill | None:
    if not isinstance(item, dict) or not item.get("code"):
        return None
    names = (
        str(item[key]).strip()
        for key in ("code", "label_th", "label_en", "label")
        if item.get(key)
    )
    return Skill(str(item["code"]), tuple(dict.fromkeys(n for n in names if n)))


def _items(doc: dict[str, Any] | None) -> list[dict[str, Any]]:
    return [i for i in (doc or {}).get("items") or [] if isinstance(i, dict)]


def catalog_id(shelter_code: str | None) -> str:
    return f"{CATALOG_ID}:{shelter_code.upper()}" if shelter_code else CATALOG_ID


def split_controlled(
    global_doc: dict[str, Any] | None, local_doc: dict[str, Any] | None
) -> tuple[list[Skill], list[Skill]]:
    """A shelter's effective catalog as ``(controlled, not controlled)``.

    Global items plus the shelter's own; an inactive item, or a global one the shelter
    switched off, is not controlled there.
    """
    disabled = {str(c) for c in (local_doc or {}).get("disabled_global_codes") or []}
    controlled: list[Skill] = []
    others: list[Skill] = []
    for item, switched_off in [
        *((i, str(i.get("code")) in disabled) for i in _items(global_doc)),
        *((i, False) for i in _items(local_doc)),
    ]:
        skill = skill_of(item)
        if skill is None:
            continue
        active = item.get("status") != "inactive" and not switched_off
        (controlled if active and is_controlled_item(item) else others).append(skill)
    return controlled, others


async def read_controlled_skills(couch: CouchClient, shelter_code: str) -> list[Skill]:
    """The skills controlled in a shelter now. Raises when the catalog cannot be read."""
    global_doc = await couch.get_doc(REGISTRY_DB, catalog_id(None))
    local_doc = await couch.get_doc(REGISTRY_DB, catalog_id(shelter_code))
    return split_controlled(global_doc, local_doc)[0]


def with_pending_reviews(
    skills: Iterable[str],
    records: dict[str, Any] | None,
    controlled: Iterable[Skill],
) -> dict[str, Any]:
    """``records`` plus ``{"status": "pending"}`` per controlled skill that has no entry.

    The key is the value as stored in ``skills``: the view only counts an entry whose key is
    one of them. A decision recorded under another name of the skill is enough.
    """
    result = dict(records or {})
    entries = [
        (normalize(key), record.get("status") if isinstance(record, dict) else None)
        for key, record in result.items()
    ]
    name_sets = [{normalize(n) for n in skill.names} for skill in controlled]
    added: set[str] = set()
    for value in skills:
        needle = normalize(value)
        if needle in added or any(key == needle for key, _ in entries):
            continue
        names = next((s for s in name_sets if needle in s), None)
        if names is None:
            continue
        if any(k in names and s in ("verified", "rejected") for k, s in entries):
            continue
        result[value] = {"status": "pending"}
        added.add(needle)
    return result


def without_pending(
    records: dict[str, Any], skills: Iterable[Skill]
) -> tuple[dict[str, Any], list[str]]:
    """``records`` without the pending entries of ``skills``, and the codes removed."""
    code_of = {normalize(name): skill.code for skill in skills for name in skill.names}
    kept: dict[str, Any] = {}
    removed: list[str] = []
    for key, record in records.items():
        code = code_of.get(normalize(key))
        pending = isinstance(record, dict) and record.get("status") == "pending"
        if code is not None and pending:
            removed.append(code)
        else:
            kept[key] = record
    return kept, sorted(set(removed))


def _mango_field(name: str) -> str:
    """A field name inside a Mango path; a dot in it would otherwise split the path."""
    return name.replace("\\", "\\\\").replace(".", "\\.")


def _pending_selector(skills: Iterable[Skill], left: Iterable[str]) -> dict[str, Any]:
    selector: dict[str, Any] = {
        "type": "volunteer",
        # Lets CouchDB use the (type, created_at) index instead of reading every document.
        "created_at": {"$gt": None},
        "$or": [
            {f"skill_verifications.{_mango_field(name)}.status": "pending"}
            for skill in skills
            for name in skill.names
        ],
    }
    skipped = sorted(left)
    if skipped:
        selector["_id"] = {"$nin": skipped}
    return selector


def build_removal_audit(
    *, shelter_code: str, volunteer_id: str, codes: list[str], now: datetime
) -> dict[str, Any]:
    """The ``audit`` doc of one volunteer (schema.md §2.12): skill codes, nothing personal."""
    stamp = iso_utc(now)
    return {
        "_id": f"audit:{new_ulid()}",
        "type": "audit",
        "schema_v": 1,
        "shelter_code": shelter_code,
        "created_at": stamp,
        "updated_at": stamp,
        "created_by": ACTOR,
        "action": "other",
        "target_type": "volunteer",
        "target_id": volunteer_id,
        "reason": REASON_REMOVED,
        "context": {"skill_codes": codes, "actor": ACTOR},
        "occurred_at": stamp,
    }


async def _write_audits(
    couch: CouchClient, database: str, audits: list[dict[str, Any]]
) -> None:
    """Store the audits after their change landed; what still fails is logged in full."""
    waiting = audits
    error: object = None
    for attempt in range(1, AUDIT_ATTEMPTS + 1):
        try:
            rows = await couch.bulk_docs(database, waiting)
            # ``conflict`` = an earlier attempt did land.
            refused = {
                r.get("id"): r
                for r in rows
                if r.get("error") and r["error"] != "conflict"
            }
            waiting = [a for a in waiting if a["_id"] in refused]
            error = next(iter(refused.values()), None)
        except Exception as exc:  # noqa: BLE001 - any failure is retried, then logged
            error = exc
        if not waiting or error is None:
            return
        if attempt < AUDIT_ATTEMPTS:
            await asyncio.sleep(AUDIT_RETRY_DELAY_SECONDS * attempt)
    for audit in waiting:
        logger.error(
            "Skill review audit not written: shelter_code=%s target_id=%s context=%s "
            "occurred_at=%s error=%s",
            audit["shelter_code"],
            audit["target_id"],
            audit["context"],
            audit["occurred_at"],
            error,
        )


async def _clean_shelter(
    couch: CouchClient, shelter_code: str, skills: list[Skill]
) -> int:
    """Remove the pending entries of ``skills`` in one shelter; returns documents changed.

    A cleaned document no longer matches, so the first page is asked for again until it is
    empty. A document that cannot be written is left out after a few tries: one bad document
    must not hold the registry feed.
    """
    database = shelter_db_name(shelter_code)
    failures: Counter[str] = Counter()
    left: set[str] = set()
    changed = 0
    while True:
        docs = await couch.find(database, _pending_selector(skills, left), limit=BATCH)
        if not docs:
            return changed
        now = datetime.now(UTC)
        stamp = iso_utc(now)
        updates: list[dict[str, Any]] = []
        codes: dict[str, list[str]] = {}
        for doc in docs:
            kept, removed = without_pending(
                doc.get("skill_verifications") or {}, skills
            )
            if not removed:
                left.add(doc["_id"])
                continue
            codes[doc["_id"]] = removed
            updates.append({**doc, "skill_verifications": kept, "updated_at": stamp})
        if not updates:
            continue
        rows = await couch.bulk_docs(database, updates)
        written = {r.get("id") for r in rows if not r.get("error")}
        for doc_id in codes.keys() - written:
            failures[doc_id] += 1
            if failures[doc_id] >= DOC_ATTEMPTS:
                left.add(doc_id)
                logger.error(
                    "Pending skill review of %s in %s not removed", doc_id, database
                )
        changed += len(codes.keys() & written)
        audits = [
            build_removal_audit(
                shelter_code=shelter_code,
                volunteer_id=doc_id,
                codes=removed,
                now=now,
            )
            for doc_id, removed in codes.items()
            if doc_id in written
        ]
        if audits:
            await _write_audits(couch, database, audits)


async def remove_uncontrolled_reviews(
    couch: CouchClient,
    *,
    shelter_code: str | None,
    previous: dict[str, Any] | None,
) -> int:
    """Handle a changed or deleted skill catalog; ``shelter_code`` ``None`` = the global one.

    ``previous`` is the projection made from the catalog *before* this change: the only place
    that still names a skill deleted from it. Everything else is read from CouchDB, because
    whether a skill is controlled depends on both catalogs. Safe to run again: a second run
    finds no pending entry. A transport error propagates, so the feed replays the change.
    """
    global_doc = await couch.get_doc(REGISTRY_DB, catalog_id(None))
    was_controlled = {
        normalize(c) for c in (previous or {}).get("controlled_codes") or []
    }
    known = {
        normalize(skill.code): skill
        for skill in map(skill_of, (previous or {}).get("skills") or [])
        if skill
    }
    gone = [known.get(code) or Skill(code, (code,)) for code in was_controlled]

    if shelter_code:
        shelters = [shelter_code.upper()]
    else:
        # Imported here: bootstrap → worker.quota → expiry imports bootstrap back.
        from worker.couch.bootstrap import list_all_shelter_codes

        shelters = await list_all_shelter_codes(couch)

    changed = 0
    # The registry feed holds its checkpoint meanwhile; that is work, not a stalled feed.
    with current_health().bootstrapping():
        for code in shelters:
            if await couch.database_missing(shelter_db_name(code)):
                continue
            local_doc = await couch.get_doc(REGISTRY_DB, catalog_id(code))
            controlled, others = split_controlled(global_doc, local_doc)
            in_force = {normalize(n) for skill in controlled for n in skill.names}
            # A name some controlled skill still uses keeps its entries.
            candidates = [
                Skill(skill.code, names)
                for skill in [*others, *gone]
                if (
                    names := tuple(
                        n for n in skill.names if normalize(n) not in in_force
                    )
                )
            ]
            if candidates:
                changed += await _clean_shelter(couch, code, candidates)
    if changed:
        logger.info("Removed pending skill reviews from %d volunteer(s)", changed)
    return changed
