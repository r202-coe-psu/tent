"""BufferDrain (CR-270 FR-2.8, FR-2.9) and the sync-worker job wiring (FR-2.2, FR-2.4)."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

from tent_model.db import ALL_DOCUMENTS

from worker.config import Settings
from worker.inbound.drain import BufferDrain
from worker.listeners.registry import ListenerManager
from worker.main import BOOTSTRAP_JOB, FEEDS_JOB, build_jobs


class ListDrain(BufferDrain[dict[str, Any]]):
    name = "fake"

    def __init__(self, rows: list[dict[str, Any]], stop: asyncio.Event | None = None):
        super().__init__(MagicMock())
        self.rows = rows
        self.stop = stop
        self.log: list[str] = []

    @property
    def poll_seconds(self) -> float:
        return 3

    async def find_pending(self) -> list[dict[str, Any]]:
        return [r for r in self.rows if not r.get("synced")]

    async def apply(self, row: dict[str, Any]) -> bool:
        self.log.append(f"apply:{row['id']}")
        if row.get("stop_after") and self.stop is not None:
            self.stop.set()
        return not row.get("fail")

    async def mark_synced(self, row: dict[str, Any]) -> None:
        self.log.append(f"mark:{row['id']}")
        row["synced"] = True


async def test_drain_finds_applies_and_marks_synced() -> None:
    rows = [{"id": "a"}, {"id": "b", "fail": True}, {"id": "c", "synced": True}]
    drain = ListDrain(rows)
    assert await drain.drain_pending() == 1
    assert drain.log == ["apply:a", "mark:a", "apply:b"]
    # b stays pending for the next poll
    assert [r["id"] for r in await drain.find_pending()] == ["b"]


async def test_drain_stops_between_rows() -> None:
    stop = asyncio.Event()
    drain = ListDrain([{"id": "a", "stop_after": True}, {"id": "b"}], stop)
    await drain.drain_once(stop)
    assert drain.log == ["apply:a", "mark:a"]


def test_drain_job_is_periodic_and_closes_on_stop() -> None:
    drain = ListDrain([])
    job = drain.job()
    assert (job.name, job.period, job.kind) == ("inbound-fake", 3, "periodic")
    assert job.on_stop == drain.aclose


def test_every_synced_to_couch_buffer_has_an_index_on_it() -> None:
    """FR-2.9: inbound polls ``synced_to_couch == False`` every few seconds."""
    buffers = [m for m in ALL_DOCUMENTS if "synced_to_couch" in m.model_fields]
    assert buffers, "no buffer collections found"
    missing = []
    for model in buffers:
        keys = [
            next(iter(index.document["key"]))
            for index in getattr(model.Settings, "indexes", [])
            if hasattr(index, "document")
        ]
        if "synced_to_couch" not in keys:
            missing.append(model.__name__)
    assert missing == []


def _settings() -> Settings:
    return Settings(
        couchdb_url="http://couch",
        couchdb_user="u",
        couchdb_password="p",
        mongodb_uri="m",
    )


def test_sync_worker_jobs_bootstrap_only_gates_the_feeds() -> None:
    """FR-2.4 / AC-2.3: only projection feeds wait for bootstrap; inbound drains and
    retention (role grants) start with the worker."""
    jobs = {
        j.name: j for j in build_jobs(MagicMock(), _settings(), force_bootstrap=False)
    }
    assert jobs[BOOTSTRAP_JOB].once
    assert jobs[FEEDS_JOB].after == BOOTSTRAP_JOB
    assert {n for n, j in jobs.items() if j.after} == {FEEDS_JOB}
    assert {
        "inbound-donations",
        "inbound-search-audit",
        "inbound-volunteer-applications",
        "inbound-shift-responses",
        "inbound-volunteer-profile-updates",
        "inbound-volunteer-schedule-actions",
        "inbound-external-bookings",
        "inbound-m5-transfers",
        "inbound-m6-withdrawals",
        "retention",
    } <= set(jobs)
    assert "print-housekeeping" not in jobs  # moved to jobs-worker (CR-270 FR-5.5)


async def test_feeds_job_stop_cancels_every_listener() -> None:
    """M1: shutdown reaches every feed — no untracked registry-watch task any more."""

    async def idle(*_args: Any, **_kwargs: Any) -> None:
        await asyncio.sleep(3600)

    couch = MagicMock()
    couch.feed_max_connections = 10
    manager = ListenerManager(couch)
    jobs = {
        j.name: j
        for j in build_jobs(couch, _settings(), force_bootstrap=False, manager=manager)
    }
    with patch("worker.listeners.registry.tail_database", idle):
        await manager.ensure_listener("registry")
        await manager.ensure_listener("shelter_sh001")
    tasks = list(manager._tasks.values())
    on_stop = jobs[FEEDS_JOB].on_stop
    assert on_stop is not None
    await on_stop()
    assert manager._tasks == {}
    assert all(t.done() for t in tasks)
    named = {t.get_name() for t in asyncio.all_tasks()}
    assert "registry-watch" not in named


# ------------------------------------------------------------------ watchdog (review B1, B2)


def test_bootstrap_gives_up_after_the_configured_attempts() -> None:
    """Review B2: a bootstrap that keeps failing exits the worker instead of retrying
    forever behind a healthy probe."""
    from worker.runtime.settings import DEFAULT_BOOTSTRAP_MAX_ATTEMPTS

    default = {
        j.name: j for j in build_jobs(MagicMock(), _settings(), force_bootstrap=False)
    }
    assert default[BOOTSTRAP_JOB].max_attempts == DEFAULT_BOOTSTRAP_MAX_ATTEMPTS
    tuned = {
        j.name: j
        for j in build_jobs(
            MagicMock(), _settings(), force_bootstrap=False, bootstrap_max_attempts=7
        )
    }
    assert tuned[BOOTSTRAP_JOB].max_attempts == 7


def test_bootstrap_attempts_read_from_env() -> None:
    from worker.runtime.settings import load_runtime_settings

    assert load_runtime_settings({}).bootstrap_max_attempts == 3
    env = {"WORKER_BOOTSTRAP_MAX_ATTEMPTS": "5"}
    assert load_runtime_settings(env).bootstrap_max_attempts == 5
    assert (
        load_runtime_settings(
            {"WORKER_BOOTSTRAP_MAX_ATTEMPTS": "0"}
        ).bootstrap_max_attempts
        == 3
    )


def test_m5_m6_jobs_allow_a_full_fastapi_timeout() -> None:
    """Review B1: the FastAPI refresh cannot beat while it waits, so its job's threshold
    must exceed the HTTP timeout (the runner default is 60 s = the timeout itself)."""
    from worker.inbound import m5_transfers, m6_withdrawals

    jobs = {
        j.name: j for j in build_jobs(MagicMock(), _settings(), force_bootstrap=False)
    }
    assert (
        jobs["inbound-m5-transfers"].stale_after
        == 2 * m5_transfers.SYNC_TIMEOUT_SECONDS
    )
    assert (
        jobs["inbound-m6-withdrawals"].stale_after
        == 2 * m6_withdrawals.SYNC_TIMEOUT_SECONDS
    )
    assert jobs["inbound-donations"].stale_after is None  # beats per row: default holds


async def test_drain_beats_once_per_row() -> None:
    rows = [{"id": "a"}, {"id": "b", "fail": True}, {"id": "c"}]
    drain = ListDrain(rows)
    with patch("worker.inbound.drain.beat") as beat:
        await drain.drain_pending()
    assert beat.call_count == 3  # failed rows count too: the pass still advanced


async def test_external_booking_poll_beats_per_group_and_cancel() -> None:
    """Review B1: a partner burst of thousands of groups is one long ``_run_poll`` — it
    must beat per group / cancel so the watchdog never cancels it mid-write."""
    from types import SimpleNamespace

    from worker.inbound import external_bookings as eb

    due = [
        SimpleNamespace(state="pending", booking_id="BK-1", id="r1"),
        SimpleNamespace(state="pending", booking_id="BK-1", id="r2"),  # same group
        SimpleNamespace(state="pending", booking_id="BK-2", id="r3"),
        SimpleNamespace(state="written", booking_id="BK-3", id="r4"),  # cancel
    ]
    with (
        patch.object(eb, "_persist_group", AsyncMock(return_value=True)) as persist,
        patch.object(eb, "_process_cancel", AsyncMock(return_value=True)) as cancel,
        patch.object(eb, "beat") as beat,
    ):
        await eb._run_poll(MagicMock(), due, eb.FailureTracker(), asyncio.Event())  # type: ignore[arg-type]
    assert persist.await_count == 2 and cancel.await_count == 1
    assert beat.call_count == 3  # 2 groups + 1 cancel


async def test_external_booking_poll_beats_even_when_a_group_fails() -> None:
    from types import SimpleNamespace

    from worker.inbound import external_bookings as eb

    due = [
        SimpleNamespace(state="pending", booking_id=f"BK-{i}", id=f"r{i}")
        for i in range(3)
    ]
    with (
        patch.object(eb, "_persist_group", AsyncMock(side_effect=RuntimeError("409"))),
        patch.object(eb, "beat") as beat,
    ):
        await eb._run_poll(MagicMock(), due, eb.FailureTracker(), asyncio.Event())  # type: ignore[arg-type]
    assert beat.call_count == 3


async def test_retention_beats_between_its_steps() -> None:
    """Review B1: retention (limit max(60 s, 3 x 300 s)) sweeps every shelter DB; it
    beats between steps (and per shelter / row inside them)."""
    from worker.retention import job as retention

    with (
        patch.object(retention, "read_retention_months", AsyncMock(return_value=6)),
        patch.object(retention, "reconcile_closed_shelters", AsyncMock()),
        patch.object(retention, "purge_expired_buffers", AsyncMock()),
        patch.object(retention, "expire_declared_donations", AsyncMock()),
        patch.object(retention, "sweep_orphan_donation_photos", AsyncMock()),
        patch.object(retention, "expire_role_grants", AsyncMock()),
        patch.object(retention, "beat") as beat,
    ):
        await retention.run_retention_once(MagicMock())
    assert beat.call_count == 4


async def test_shelter_sweeps_beat_per_shelter() -> None:
    from worker.quota import expiry
    from worker.retention import donation_photos

    couch = MagicMock()
    couch.database_exists = AsyncMock(return_value=False)  # skip each DB after the beat
    codes = AsyncMock(return_value=["sh001", "sh002", "sh003"])
    with (
        patch.object(expiry, "list_all_shelter_codes", codes),
        patch.object(expiry, "beat") as beat,
    ):
        await expiry.expire_declared_donations(couch, now=MagicMock())
    assert beat.call_count == 3
    with (
        patch.object(donation_photos, "list_all_shelter_codes", codes),
        patch.object(donation_photos, "beat") as beat,
    ):
        await donation_photos.sweep_orphan_donation_photos(couch, now=MagicMock())
    assert beat.call_count == 3
