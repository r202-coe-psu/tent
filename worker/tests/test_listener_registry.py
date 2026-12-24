"""ListenerManager warns before the feed pool runs out."""

from __future__ import annotations

import asyncio
import logging
from unittest.mock import MagicMock, patch

import pytest

from worker.listeners.registry import ListenerManager


async def _idle(*_args, **_kwargs) -> None:
    await asyncio.sleep(3600)


@pytest.mark.asyncio
async def test_warns_when_listeners_pass_80_percent_of_the_feed_cap(caplog):
    couch = MagicMock()
    couch.feed_max_connections = 10
    manager = ListenerManager(couch)

    with (
        patch("worker.listeners.registry.tail_database", _idle),
        caplog.at_level(logging.WARNING, logger="worker.listeners.registry"),
    ):
        for i in range(8):
            await manager.ensure_listener(f"shelter_sh{i:03d}")
        assert not caplog.records  # 8 of 10 is exactly 80% — no warning yet
        await manager.ensure_listener("shelter_sh008")

    assert any(
        "COUCH_FEED_MAX_CONNECTIONS=10" in r.getMessage() for r in caplog.records
    )
    for task in manager._tasks.values():
        task.cancel()


@pytest.mark.asyncio
async def test_stop_all_stops_listeners_in_parallel():
    """Each stop flushes a checkpoint to Mongo; one by one they outlast stop_grace_period."""
    in_flight = 0
    peak = 0

    async def slow_to_stop(*_args, **_kwargs) -> None:
        nonlocal in_flight, peak
        try:
            await asyncio.sleep(3600)
        except asyncio.CancelledError:
            in_flight += 1
            peak = max(peak, in_flight)
            await asyncio.sleep(0.05)  # the final checkpoint flush
            in_flight -= 1
            raise

    couch = MagicMock()
    couch.feed_max_connections = 100
    manager = ListenerManager(couch)
    with patch("worker.listeners.registry.tail_database", slow_to_stop):
        for i in range(5):
            await manager.ensure_listener(f"shelter_sh{i:03d}")
        await asyncio.sleep(0)  # let every listener start
        await manager.stop_all()

    assert peak == 5
    assert not manager._tasks


@pytest.mark.asyncio
async def test_stop_all_stops_the_rest_when_one_listener_fails(caplog):
    async def fails_on_stop(_couch, database, *_args, **_kwargs) -> None:
        try:
            await asyncio.sleep(3600)
        except asyncio.CancelledError:
            if database == "shelter_bad":
                raise RuntimeError("flush failed") from None
            raise

    couch = MagicMock()
    couch.feed_max_connections = 100
    manager = ListenerManager(couch)
    with (
        patch("worker.listeners.registry.tail_database", fails_on_stop),
        caplog.at_level(logging.ERROR, logger="worker.listeners.registry"),
    ):
        for name in ("shelter_bad", "shelter_ok1", "shelter_ok2"):
            await manager.ensure_listener(name)
        await asyncio.sleep(0)
        tasks = list(manager._tasks.values())
        await manager.stop_all()

    assert all(t.done() for t in tasks)
    assert "shelter_bad" in caplog.text
