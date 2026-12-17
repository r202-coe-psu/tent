"""Checkpoint: never backwards (FR-2.4a), batched per feed (FR-2.5), audit hold (FR-2.6)."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from tent_model import SyncCheckpoint

from worker.audit_log import AuditCopyIncomplete
from worker.couch import changes
from worker.couch.checkpoint import (
    CheckpointBatch,
    allow_checkpoint_rewind,
    batching,
    get_last_seq,
    save_checkpoint,
    seq_number,
    write_checkpoint,
)
from worker.runtime import HealthState, RuntimeSettings, install_health

DB = "shelter_sh001"


def test_seq_number_reads_the_numeric_prefix() -> None:
    assert seq_number("12-g1AAAA") == 12
    assert seq_number(7) == 7
    assert seq_number("0") == 0
    assert seq_number("opaque") is None
    assert seq_number(True) is None


# ------------------------------------------------------------------ FR-2.4a (Mongo)


async def test_checkpoint_never_moves_backwards(db) -> None:
    assert await write_checkpoint(DB, "10-a") is True
    assert await write_checkpoint(DB, "9-z") is False
    assert await write_checkpoint(DB, "10-b") is False
    assert await get_last_seq(DB) == "10-a"
    assert await write_checkpoint(DB, "11-c") is True
    assert await get_last_seq(DB) == "11-c"
    row = await SyncCheckpoint.find_one(SyncCheckpoint.database == DB)
    assert row is not None and row.id == DB


async def test_int_and_string_seqs_compare_by_number(db) -> None:
    await write_checkpoint("registry", 5)
    await write_checkpoint("registry", "4-x")
    assert await get_last_seq("registry") == 5
    await write_checkpoint("registry", "6-x")
    assert await get_last_seq("registry") == "6-x"


async def test_explicit_bootstrap_may_rewind(db) -> None:
    await save_checkpoint(DB, "50-a")
    await save_checkpoint(DB, "3-a")
    assert await get_last_seq(DB) == "50-a"
    with allow_checkpoint_rewind():
        await save_checkpoint(DB, "3-a")
    assert await get_last_seq(DB) == "3-a"


async def test_maybe_bootstrap_rewinds_only_when_forced() -> None:
    from worker.couch import bootstrap as bs
    from worker.couch import checkpoint as cp

    seen: list[bool] = []

    async def scan(_couch: Any) -> None:
        seen.append(cp._rewind_allowed.get())

    with (
        patch.object(bs, "bootstrap_all", scan),
        patch.object(bs, "bootstrap_reason", AsyncMock(return_value="upgrade")),
    ):
        await bs.maybe_bootstrap(MagicMock(), force=True)
        await bs.maybe_bootstrap(MagicMock(), force=False)
    assert seen == [True, False]


async def test_bootstrap_scan_flags_the_health_state() -> None:
    from worker.couch import bootstrap as bs

    health = HealthState()
    previous = install_health(health)
    flags: list[bool] = []
    couch = MagicMock()

    async def exists(_db: str) -> bool:
        flags.append(health.is_bootstrapping)
        return False

    couch.database_exists = exists
    try:
        await bs.bootstrap_database(couch, DB)
    finally:
        install_health(previous)
    assert flags == [True]
    assert not health.is_bootstrapping


# ------------------------------------------------------------------ FR-2.5 batch


async def test_batch_flushes_every_n_changes() -> None:
    writer = AsyncMock(return_value=True)
    batch = CheckpointBatch(DB, max_changes=3, max_seconds=3600, writer=writer)
    with batching(batch):
        for seq in ("1-a", "2-a"):
            await save_checkpoint(DB, seq)
        writer.assert_not_awaited()
        await save_checkpoint(DB, "3-a")
    writer.assert_awaited_once_with(DB, "3-a")  # one upsert for three changes
    assert batch.pending is None


async def test_batch_flushes_after_t_seconds() -> None:
    now = [0.0]
    writer = AsyncMock(return_value=True)
    batch = CheckpointBatch(
        DB, max_changes=100, max_seconds=5, writer=writer, clock=lambda: now[0]
    )
    batch.record("1-a")
    await batch.flush_if_due()
    writer.assert_not_awaited()
    now[0] = 5.0
    batch.record("2-a")
    await batch.flush_if_due()
    writer.assert_awaited_once_with(DB, "2-a")


async def test_batch_only_catches_its_own_database() -> None:
    writer = AsyncMock(return_value=True)
    batch = CheckpointBatch(DB, max_changes=100, max_seconds=60, writer=writer)
    with (
        batching(batch),
        patch(
            "worker.couch.checkpoint.write_checkpoint", AsyncMock(return_value=True)
        ) as direct,
    ):
        # e.g. a re-projection run from the registry feed checkpoints a shelter DB
        await save_checkpoint("shelter_sh999", "8-x")
    direct.assert_awaited_once_with("shelter_sh999", "8-x", allow_rewind=False)
    assert batch.pending is None


async def test_failed_flush_keeps_the_seq_pending() -> None:
    writer = AsyncMock(side_effect=[RuntimeError("mongo down"), True])
    batch = CheckpointBatch(DB, max_changes=100, max_seconds=60, writer=writer)
    batch.record("4-a")
    with pytest.raises(RuntimeError):
        await batch.flush()
    assert batch.pending == "4-a"
    await batch.flush()
    assert batch.pending is None


# ------------------------------------------------------------------ feed (tail_database)


class FakeCouch:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows

    async def database_exists(self, _db: str) -> bool:
        return True

    async def db_update_seq(self, _db: str) -> str:
        return "99-z"

    async def stream_changes(self, _db: str, *, since: Any):
        for row in self.rows:
            yield row
        await asyncio.sleep(3600)  # continuous feed: stays open


def _settings(**kw: Any) -> RuntimeSettings:
    return RuntimeSettings(
        checkpoint_batch_changes=kw.get("n", 100),
        checkpoint_batch_seconds=kw.get("t", 3600),
        feed_progress_seconds=3600,
    )


async def _tail(couch: FakeCouch, stop: asyncio.Event, settings: RuntimeSettings):
    return asyncio.create_task(
        changes.tail_database(couch, DB, stop_event=stop, settings=settings)  # type: ignore[arg-type]
    )


async def test_audit_copy_failure_never_lets_the_checkpoint_pass_its_seq(
    monkeypatch,
) -> None:
    """AC-2.4: changes 1, 2 succeed, 3 raises AuditCopyIncomplete → stored seq is 2."""
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 3600)
    written: list[Any] = []
    failed = asyncio.Event()

    async def write(database: str, seq: Any, **_kw: Any) -> bool:
        written.append(seq)
        return True

    async def process(_couch: Any, database: str, change: dict[str, Any]) -> None:
        if change["seq"] == "3-c":
            failed.set()
            raise AuditCopyIncomplete("audit_log down")
        await save_checkpoint(database, change["seq"])

    couch = FakeCouch([{"seq": s, "id": s} for s in ("1-a", "2-b", "3-c", "4-d")])
    stop = asyncio.Event()
    with (
        patch.object(changes, "process_change", process),
        patch.object(changes, "get_last_seq", AsyncMock(return_value=0)),
        patch("worker.couch.checkpoint.write_checkpoint", write),
    ):
        task = await _tail(couch, stop, _settings())
        await asyncio.wait_for(failed.wait(), 2)
        await asyncio.sleep(0.01)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert written == ["2-b"]  # flushed before the retry; never 3-c or 4-d


async def test_clean_shutdown_flushes_the_pending_checkpoint() -> None:
    written: list[Any] = []
    processed = asyncio.Event()
    health = HealthState()
    previous = install_health(health)

    async def write(database: str, seq: Any, **_kw: Any) -> bool:
        written.append(seq)
        return True

    async def process(_couch: Any, database: str, change: dict[str, Any]) -> None:
        await save_checkpoint(database, change["seq"])
        if change["seq"] == "5-e":
            processed.set()

    couch = FakeCouch([{"seq": f"{i}-e", "id": str(i)} for i in range(1, 6)])
    stop = asyncio.Event()
    try:
        with (
            patch.object(changes, "process_change", process),
            patch.object(changes, "get_last_seq", AsyncMock(return_value=0)),
            patch("worker.couch.checkpoint.write_checkpoint", write),
        ):
            task = await _tail(couch, stop, _settings(n=2))
            await asyncio.wait_for(processed.wait(), 2)
            assert written == ["2-e", "4-e"]  # every N = 2 changes
            assert DB in health.feeds
            task.cancel()  # ListenerManager.stop_all on shutdown
            with pytest.raises(asyncio.CancelledError):
                await task
    finally:
        install_health(previous)
    assert written == ["2-e", "4-e", "5-e"]
    assert DB not in health.feeds  # progress file removed with the feed
