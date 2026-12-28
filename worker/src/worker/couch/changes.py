"""Continuous ``_changes`` feed with reconnect, batched checkpoint and progress report.

Checkpoints are batched per feed (CR-270 FR-2.5 — see ``worker.couch.checkpoint``): the
pending seq is flushed every N changes / T seconds, before every reconnect, and when the
feed stops (clean shutdown flushes everything that finished, FR-2.6). Feed progress
(``last_checkpoint_at``, ``lag``) goes to the runner's health state for the watchdog and
``worker-healthcheck`` (FR-2.3a).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os

from worker.couch.checkpoint import (
    CheckpointBatch,
    batching,
    get_last_seq,
    seq_number,
)
from worker.couch.client import CouchClient
from worker.couch.processor import process_change
from worker.runtime.health import current_health
from worker.runtime.settings import RuntimeSettings, load_runtime_settings

logger = logging.getLogger(__name__)

FEED_RETRY_SECONDS = 5.0
MISSING_DB_RETRY_SECONDS = 30.0


async def _measure_lag(
    couch: CouchClient, database: str, persisted: str | int | None
) -> int | None:
    """``update_seq − checkpoint`` (numeric prefixes), None when it cannot be told."""
    try:
        update_seq = seq_number(await couch.db_update_seq(database))
    except Exception:  # noqa: BLE001 — a failed probe must not end the feed
        logger.warning("Could not read update_seq of %s", database)
        return None
    stored = seq_number(persisted if persisted is not None else 0)
    if update_seq is None or stored is None:
        return None
    return max(0, update_seq - stored)


async def _maintain(
    couch: CouchClient,
    database: str,
    batch: CheckpointBatch,
    state: dict[str, str | int | None],
    settings: RuntimeSettings,
) -> None:
    """Flush the time-due batch and, while the checkpoint is idle, probe the lag."""
    health = current_health()
    tick = min(settings.checkpoint_batch_seconds, settings.feed_progress_seconds)
    since_probe = 0.0
    while True:
        await asyncio.sleep(tick)
        if batch.due():
            await batch.flush_quietly()
        since_probe += tick
        if since_probe < settings.feed_progress_seconds:
            continue
        since_probe = 0.0
        if state.get("moved"):
            state["moved"] = (
                None  # advanced since the last probe: evidently not stalled
            )
            continue
        lag = await _measure_lag(couch, database, state.get("persisted"))
        if lag is not None:
            health.feed_lag(database, lag)


async def tail_database(
    couch: CouchClient,
    database: str,
    *,
    stop_event: asyncio.Event,
    settings: RuntimeSettings | None = None,
) -> None:
    settings = settings or load_runtime_settings(os.environ)
    health = current_health()
    state: dict[str, str | int | None] = {"persisted": None, "moved": None}

    def _persisted(seq: str | int) -> None:
        # Every flushed seq, moved or not: a flush at or below the stored checkpoint (moved
        # ahead by a re-projection) is still this feed advancing, and lag must be measured
        # from where the feed is, not from the stale ``since`` it started at.
        state["persisted"] = seq
        state["moved"] = seq
        health.feed_checkpointed(database)

    batch = CheckpointBatch(
        database,
        max_changes=settings.checkpoint_batch_changes,
        max_seconds=settings.checkpoint_batch_seconds,
        on_persist=_persisted,
    )
    maintain: asyncio.Task[None] | None = None
    try:
        with batching(batch):
            while not stop_event.is_set():
                await batch.flush_quietly()
                try:
                    # Only a real 404 stops the feed: 401/5xx keep the stall clock running.
                    if await couch.database_missing(database):
                        logger.warning("Database %s not found — retry in 30s", database)
                        if maintain is not None:
                            # Nothing left to probe; also keeps it from re-adding the
                            # feed state dropped just below.
                            maintain.cancel()
                            with contextlib.suppress(asyncio.CancelledError):
                                await maintain
                            maintain = None
                        health.feed_stopped(database)
                        await asyncio.sleep(MISSING_DB_RETRY_SECONDS)
                        continue
                    since = await get_last_seq(database)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception(
                        "Changes feed setup error for %s — retry in %gs",
                        database,
                        FEED_RETRY_SECONDS,
                    )
                    await asyncio.sleep(FEED_RETRY_SECONDS)
                    continue
                state["persisted"] = since
                health.feed_connected(database)
                if maintain is None:
                    maintain = asyncio.create_task(
                        _maintain(couch, database, batch, state, settings),
                        name=f"checkpoint-{database}",
                    )
                logger.info("Tailing %s since=%s", database, since)
                try:
                    async for change in couch.stream_changes(database, since=since):
                        if stop_event.is_set():
                            break
                        if "last_seq" in change and "results" not in change:
                            continue
                        await process_change(couch, database, change)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception(
                        "Changes feed error for %s — retry in %gs",
                        database,
                        FEED_RETRY_SECONDS,
                    )
                    await batch.flush_quietly()
                    await asyncio.sleep(FEED_RETRY_SECONDS)
                else:
                    # A continuous feed should not end by itself: a clean EOF (CouchDB
                    # or a proxy closed it) backs off too, or this loop spins.
                    if not stop_event.is_set():
                        logger.warning(
                            "Changes feed for %s closed — retry in %gs",
                            database,
                            FEED_RETRY_SECONDS,
                        )
                        await batch.flush_quietly()
                        await asyncio.sleep(FEED_RETRY_SECONDS)
    finally:
        if maintain is not None:
            maintain.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await maintain
        # Clean shutdown / listener stop: persist what already finished (FR-2.6 hold
        # still applies — a seq that raised was never recorded).
        await batch.flush_quietly()
        health.feed_stopped(database)
