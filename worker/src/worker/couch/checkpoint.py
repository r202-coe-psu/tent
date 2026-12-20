"""Checkpoint persistence in MongoDB.

Shape is unchanged: one ``_sync_checkpoints`` row ``{_id: db, database, last_seq,
updated_at}`` per CouchDB database (CR-270 §7 — rollback reads it as before).

CR-270 phase 2:

- **Never backwards (FR-2.4a).** A write lands only when the new seq's numeric prefix
  (``"123-g1A…"`` → 123, single-node CouchDB) is greater than the stored one — compared
  inside one conditional upsert, so a re-projection writing its pre-scan seq can never
  undo a tail that already moved past it. ``allow_checkpoint_rewind()`` (``--bootstrap``)
  is the one deliberate exception.
- **Batched inside a feed (FR-2.5).** ``tail_database`` installs a ``CheckpointBatch`` for
  its database; while it is installed, ``save_checkpoint(db, seq)`` for that same database
  only records "every change up to ``seq`` is done" and the batch persists the latest
  such seq every N changes or T seconds (whichever first) with one upsert, and on
  reconnect / clean shutdown. Everywhere else (bootstrap, catalog start) it writes at once.
- **Audit-copy hold (FR-2.6).** ``process_change`` raises ``AuditCopyIncomplete`` *before*
  calling ``save_checkpoint`` for the seq it could not copy, so that seq is never recorded
  and the batch can only persist the last seq that fully succeeded before it.
- **Replay (FR-2.7).** A batch means a restart replays up to N changes / T seconds. Every
  ``process_change`` path is a replay-safe upsert/delete of the doc's projection or a full
  recompute of a shelter aggregate; the non-trivial ones are listed in
  ``worker.couch.processor``'s module docstring.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

from tent_model import SyncCheckpoint

logger = logging.getLogger(__name__)

# Worker bookkeeping lives beside the checkpoints, in the same Mongo database (same
# access pattern as ``public_config`` in ``worker.mongo.config``) — no new infra/model.
WORKER_META_COLLECTION = "_worker_meta"
PROJECTION_VERSION_ID = "projection_version"

_active_batch: ContextVar[CheckpointBatch | None] = ContextVar(
    "checkpoint_batch", default=None
)
_rewind_allowed: ContextVar[bool] = ContextVar("checkpoint_rewind", default=False)


def _meta_collection():
    return SyncCheckpoint.get_pymongo_collection().database[WORKER_META_COLLECTION]


def seq_number(seq: Any) -> int | None:
    """Numeric prefix of a CouchDB seq (``"12-abc"`` → 12, ``12`` → 12), None if opaque."""
    if isinstance(seq, bool):
        return None
    if isinstance(seq, int):
        return seq
    head = str(seq).split("-", 1)[0]
    try:
        return int(head)
    except ValueError:
        return None


# The stored seq's numeric prefix, computed server-side; -1 when absent/opaque so any
# parseable new seq wins over it.
_STORED_SEQ_NUMBER = {
    "$convert": {
        "input": {"$arrayElemAt": [{"$split": [{"$toString": "$last_seq"}, "-"]}, 0]},
        "to": "long",
        "onError": -1,
        "onNull": -1,
    }
}


async def get_checkpoint(database: str) -> SyncCheckpoint | None:
    return await SyncCheckpoint.find_one(SyncCheckpoint.database == database)


async def get_last_seq(database: str) -> str | int:
    checkpoint = await get_checkpoint(database)
    if checkpoint is None:
        return 0
    return checkpoint.last_seq


async def write_checkpoint(
    database: str, last_seq: str | int, *, allow_rewind: bool = False
) -> bool:
    """Persist ``last_seq`` with one upsert; True when the stored value moved.

    Without ``allow_rewind`` the write is conditional (FR-2.4a): a seq whose numeric
    prefix is not greater than the stored one leaves the row untouched. An opaque seq
    (no numeric prefix) cannot be compared and is written as given.
    """
    collection = SyncCheckpoint.get_pymongo_collection()
    now = datetime.now(UTC)
    number = seq_number(last_seq)
    if allow_rewind or number is None:
        await collection.update_one(
            {"_id": database},
            {"$set": {"database": database, "last_seq": last_seq, "updated_at": now}},
            upsert=True,
        )
        return True
    advance = {"$gt": [number, _STORED_SEQ_NUMBER]}
    result = await collection.update_one(
        {"_id": database},
        [
            {
                "$set": {
                    "database": database,
                    "last_seq": {
                        "$cond": [advance, {"$literal": last_seq}, "$last_seq"]
                    },
                    "updated_at": {"$cond": [advance, now, "$updated_at"]},
                }
            }
        ],
        upsert=True,
    )
    return bool(result.upserted_id is not None or result.modified_count)


async def save_checkpoint(database: str, last_seq: str | int) -> None:
    """Mark every change of ``database`` up to ``last_seq`` as done.

    Inside that database's feed (an installed ``CheckpointBatch``) this is batched;
    anywhere else it is written at once. Never moves the checkpoint backwards except
    within ``allow_checkpoint_rewind()``.
    """
    batch = _active_batch.get()
    if batch is not None and batch.database == database:
        batch.record(last_seq)
        await batch.flush_if_due()
        return
    await write_checkpoint(database, last_seq, allow_rewind=_rewind_allowed.get())


@contextmanager
def allow_checkpoint_rewind() -> Iterator[None]:
    """Let ``save_checkpoint`` move checkpoints backwards (explicit ``--bootstrap`` only)."""
    token = _rewind_allowed.set(True)
    try:
        yield
    finally:
        _rewind_allowed.reset(token)


@contextmanager
def batching(batch: CheckpointBatch) -> Iterator[CheckpointBatch]:
    """Route ``save_checkpoint`` for ``batch.database`` into ``batch`` in this context."""
    token = _active_batch.set(batch)
    try:
        yield batch
    finally:
        _active_batch.reset(token)


Writer = Callable[[str, str | int], Awaitable[bool]]


class CheckpointBatch:
    """Pending checkpoint of one feed, persisted every N changes or T seconds (FR-2.5)."""

    def __init__(
        self,
        database: str,
        *,
        max_changes: int,
        max_seconds: float,
        writer: Writer | None = None,
        on_persist: Callable[[str | int], None] | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.database = database
        self._max_changes = max_changes
        self._max_seconds = max_seconds
        self._writer = writer
        self._on_persist = on_persist
        self._clock = clock
        self._lock = asyncio.Lock()
        self.pending: str | int | None = None
        self._count = 0
        self._first_at: float | None = None

    def record(self, seq: str | int) -> None:
        self.pending = seq
        self._count += 1
        if self._first_at is None:
            self._first_at = self._clock()

    def due(self) -> bool:
        if self.pending is None:
            return False
        if self._count >= self._max_changes:
            return True
        return (
            self._first_at is not None
            and self._clock() - self._first_at >= self._max_seconds
        )

    async def flush_if_due(self) -> None:
        if self.due():
            await self.flush()

    async def flush(self) -> None:
        """Persist the pending seq (if any). On a write error it stays pending."""
        async with self._lock:
            seq = self.pending
            if seq is None:
                return
            count, first_at = self._count, self._first_at
            self.pending, self._count, self._first_at = None, 0, None
            try:
                writer = self._writer or write_checkpoint
                moved = await writer(self.database, seq)
            except BaseException:
                if self.pending is None:
                    self.pending, self._count, self._first_at = seq, count, first_at
                raise
            if not moved:
                logger.debug(
                    "Checkpoint of %s already at or past %s", self.database, seq
                )
            # Called whether the stored value moved or not: the seq is covered either way
            # (FR-2.4a keeps a higher stored one), and the feed did advance to it.
            if self._on_persist is not None:
                self._on_persist(seq)

    async def flush_quietly(self) -> None:
        try:
            await self.flush()
        except Exception:
            logger.exception("Checkpoint flush failed for %s", self.database)


async def get_projection_version() -> int | None:
    """Projection version of the last successful full bootstrap, or None if unknown."""
    doc = await _meta_collection().find_one({"_id": PROJECTION_VERSION_ID})
    if doc is None:
        return None
    version = doc.get("version")
    if isinstance(version, int) and not isinstance(version, bool):
        return version
    return None


async def save_projection_version(version: int) -> None:
    await _meta_collection().replace_one(
        {"_id": PROJECTION_VERSION_ID},
        {
            "_id": PROJECTION_VERSION_ID,
            "version": version,
            "updated_at": datetime.now(UTC),
        },
        upsert=True,
    )
