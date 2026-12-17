"""BufferDrain (CR-270 FR-2.8, FR-2.9) and the sync-worker job wiring (FR-2.2, FR-2.4)."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import MagicMock, patch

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
