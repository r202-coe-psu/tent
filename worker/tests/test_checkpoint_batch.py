"""Checkpoint: never backwards (FR-2.4a), batched per feed (FR-2.5), failure hold (FR-2.6)."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from tent_model import SyncCheckpoint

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

    async def database_missing(self, _db: str) -> bool:
        return False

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


async def test_processing_failure_never_lets_the_checkpoint_pass_its_seq(
    monkeypatch,
) -> None:
    """AC-2.4: changes 1, 2 succeed, 3 raises → stored seq is 2."""
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 3600)
    written: list[Any] = []
    failed = asyncio.Event()

    async def write(database: str, seq: Any, **_kw: Any) -> bool:
        written.append(seq)
        return True

    async def process(_couch: Any, database: str, change: dict[str, Any]) -> None:
        if change["seq"] == "3-c":
            failed.set()
            raise RuntimeError("mongo down")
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


# ------------------------------------------------------------------ review W1, W2


async def test_flush_below_the_stored_checkpoint_still_reports_progress() -> None:
    """W1: a seq at or below the stored one (moved ahead by a re-projection) is not
    written (FR-2.4a) but the feed did advance to it — the feed must hear about it."""
    seen: list[Any] = []
    batch = CheckpointBatch(
        DB,
        max_changes=100,
        max_seconds=60,
        writer=AsyncMock(return_value=False),
        on_persist=seen.append,
    )
    batch.record("7-a")
    await batch.flush()
    assert seen == ["7-a"]
    assert batch.pending is None


async def test_feed_behind_a_reprojected_checkpoint_is_not_judged_stalled() -> None:
    """W1 end to end: shelter_X was re-projected (stored checkpoint S = 99) while its own
    feed still tails from 0. Every flush returns moved=False; the feed must still count as
    advancing, and once it has caught up the lag it reports is 0, not S - 0."""
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])
    previous = install_health(health)
    done = asyncio.Event()

    async def process(_couch: Any, database: str, change: dict[str, Any]) -> None:
        now[0] += 200_000  # each change lands long after the feed connected
        await save_checkpoint(database, change["seq"])
        if change["seq"] == "99-z":
            done.set()

    couch = FakeCouch([{"seq": s, "id": s} for s in ("40-a", "98-b", "99-z")])
    stop = asyncio.Event()
    try:
        with (
            patch.object(changes, "process_change", process),
            patch.object(changes, "get_last_seq", AsyncMock(return_value=0)),
            patch(
                "worker.couch.checkpoint.write_checkpoint",
                AsyncMock(return_value=False),  # stored 99 is ahead of every flush
            ),
        ):
            probing = RuntimeSettings(
                checkpoint_batch_changes=1,
                checkpoint_batch_seconds=3600,
                feed_progress_seconds=0.01,  # idle-lag probe runs right away
            )
            task = await _tail(couch, stop, probing)
            await asyncio.wait_for(done.wait(), 2)
            # the clock moved with the last flush, not left at connect time
            assert health.feeds[DB].last_checkpoint_at_ms == now[0]
            # the probe measures lag from where the feed is (99 of 99), not from since=0
            async with asyncio.timeout(2):
                while health.feeds[DB].lag is None:
                    await asyncio.sleep(0.005)
            assert health.feeds[DB].lag == 0
            now[0] += 600_000  # idle afterwards: caught up, so never a stall
            assert health.stalled_feeds(300) == []
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
    finally:
        install_health(previous)


def test_reconnect_keeps_the_stall_clock_but_first_connect_starts_it() -> None:
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])
    health.feed_connected(DB)
    started = health.feeds[DB].last_checkpoint_at_ms
    now[0] += 60_000
    health.feed_connected(DB)  # reconnect after an error
    assert health.feeds[DB].last_checkpoint_at_ms == started
    health.feed_stopped(DB)
    health.feed_connected(DB)  # a feed started afresh gets a fresh clock
    assert health.feeds[DB].last_checkpoint_at_ms == now[0]


class FailingCouch(FakeCouch):
    """Connects, then the stream errors at once — forever."""

    def __init__(self) -> None:
        super().__init__([])
        self.connects = 0

    async def stream_changes(self, _db: str, *, since: Any):
        self.connects += 1
        raise RuntimeError("stream reset")
        yield {}  # pragma: no cover — makes this an async generator


async def test_feed_that_keeps_failing_shows_as_stalled(monkeypatch) -> None:
    """W2: each reconnect used to restart the stall clock, so a feed erroring every few
    seconds never looked stalled however far behind it fell (FR-2.3)."""
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 0.001)
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])
    previous = install_health(health)
    couch = FailingCouch()
    stop = asyncio.Event()
    try:
        with patch.object(changes, "get_last_seq", AsyncMock(return_value="5-a")):
            task = await _tail(couch, stop, _settings())
            async with asyncio.timeout(2):
                while couch.connects < 3:
                    await asyncio.sleep(0.001)
            health.feed_lag(DB, 94)  # what the idle probe would measure
            now[0] += 301_000
            async with asyncio.timeout(2):
                start = couch.connects
                while couch.connects < start + 3:  # more reconnects after the jump
                    await asyncio.sleep(0.001)
            assert health.stalled_feeds(300) == [DB]
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
    finally:
        install_health(previous)


class UnreachableCouch(FakeCouch):
    """Network error on the reconnect probe — forever."""

    def __init__(self) -> None:
        super().__init__([])
        self.probes = 0

    async def database_missing(self, _db: str) -> bool:
        self.probes += 1
        raise RuntimeError("connection refused")


class UnavailableCouch(FakeCouch):
    """CouchDB answers 5xx/401: the probe says "not a 404", then the stream raises —
    what ``CouchClient`` really does (``database_missing`` does not raise on status)."""

    def __init__(self) -> None:
        super().__init__([])
        self.probes = 0

    async def database_missing(self, _db: str) -> bool:
        self.probes += 1
        return False

    async def stream_changes(self, _db: str, *, since: Any):
        raise RuntimeError("503 Service Unavailable")
        yield {}  # pragma: no cover — makes this an async generator


@pytest.mark.parametrize("couch_type", [UnreachableCouch, UnavailableCouch])
async def test_couch_errors_on_reconnect_keep_the_stall_clock(
    monkeypatch, couch_type
) -> None:
    """A 5xx/401 or network error before the feed opens is not "database missing":
    it must not drop the feed state and restart the stall clock (FR-2.3)."""
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 0.001)
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])
    previous = install_health(health)
    health.feed_connected(DB)
    started = health.feeds[DB].last_checkpoint_at_ms
    couch = couch_type()
    stop = asyncio.Event()
    try:
        with patch.object(changes, "get_last_seq", AsyncMock(return_value="5-a")):
            task = await _tail(couch, stop, _settings())
            async with asyncio.timeout(2):
                while couch.probes < 3:
                    await asyncio.sleep(0.001)
            assert DB in health.feeds
            assert health.feeds[DB].last_checkpoint_at_ms == started
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
    finally:
        install_health(previous)


class ClosingCouch(FakeCouch):
    """The stream ends cleanly at once, without an error."""

    def __init__(self) -> None:
        super().__init__([])
        self.connects = 0

    async def stream_changes(self, _db: str, *, since: Any):
        self.connects += 1
        return
        yield {}  # pragma: no cover — makes this an async generator


async def test_cleanly_closed_feed_backs_off_before_reconnecting(monkeypatch) -> None:
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 3600)
    couch = ClosingCouch()
    with patch.object(changes, "get_last_seq", AsyncMock(return_value="5-a")):
        task = await _tail(couch, asyncio.Event(), _settings())
        await asyncio.sleep(0.05)
        assert couch.connects == 1
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task


class DroppedCouch(ClosingCouch):
    """The database is there for the first connect, then answers 404."""

    async def database_missing(self, _db: str) -> bool:
        return self.connects > 0


async def test_database_dropped_mid_run_stops_the_lag_probe(monkeypatch) -> None:
    monkeypatch.setattr(changes, "FEED_RETRY_SECONDS", 0.001)
    monkeypatch.setattr(changes, "MISSING_DB_RETRY_SECONDS", 3600)
    couch = DroppedCouch()

    def probes() -> list[asyncio.Task[Any]]:
        return [t for t in asyncio.all_tasks() if t.get_name() == f"checkpoint-{DB}"]

    with patch.object(changes, "get_last_seq", AsyncMock(return_value="5-a")):
        task = await _tail(couch, asyncio.Event(), _settings())
        async with asyncio.timeout(2):
            while not probes():
                await asyncio.sleep(0)
            while probes():
                await asyncio.sleep(0.001)
        assert not task.done()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
