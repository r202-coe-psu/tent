"""Manage per-database ``_changes`` listener tasks.

Reconciled by the ``projection-feeds`` runner job every 30 s (CR-270 FR-2.2): the old
untracked ``registry-watch`` task is gone, and the runner's ``on_stop`` calls ``stop_all``
so every feed is cancelled — and flushes its checkpoint batch — on shutdown (M1).
"""

from __future__ import annotations

import asyncio
import logging

from worker.audit_diff import audit_diff_config
from worker.couch.bootstrap import REGISTRY_DB, list_listened_shelters
from worker.couch.changes import tail_database
from worker.couch.checkpoint import get_checkpoint, save_checkpoint
from worker.couch.client import CATALOG_DB, CouchClient
from worker.masking import shelter_db_name

logger = logging.getLogger(__name__)

# Seconds between registry reconciles (was the ``registry-watch`` loop's sleep).
REGISTRY_WATCH_SECONDS = 30.0


class ListenerManager:
    def __init__(self, couch: CouchClient) -> None:
        self._couch = couch
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._stop_events: dict[str, asyncio.Event] = {}

    async def sync_shelter_listeners(self) -> None:
        """Tail every shelter that still has persons on the public plane (CR-183 FR-7)."""
        listened = await list_listened_shelters(self._couch)
        desired = {shelter_db_name(code) for code in listened}
        for db_name in desired:
            await self.ensure_listener(db_name)
        for db_name in list(self._tasks):
            if db_name not in (REGISTRY_DB, CATALOG_DB) and db_name not in desired:
                await self.stop_listener(db_name)

    async def ensure_listener(self, database: str) -> None:
        if database in self._tasks and not self._tasks[database].done():
            return
        listening = sum(1 for t in self._tasks.values() if not t.done()) + 1
        cap = self._couch.feed_max_connections
        if listening > cap * 0.8:
            logger.warning(
                "%d listeners vs COUCH_FEED_MAX_CONNECTIONS=%d — raise the cap before "
                "new shelters' feeds start failing with PoolTimeout",
                listening,
                cap,
            )
        stop_event = asyncio.Event()
        self._stop_events[database] = stop_event
        task = asyncio.create_task(
            tail_database(self._couch, database, stop_event=stop_event),
            name=f"changes-{database}",
        )
        self._tasks[database] = task
        logger.info("Started listener for %s", database)

    async def stop_listener(self, database: str) -> None:
        stop_event = self._stop_events.pop(database, None)
        task = self._tasks.pop(database, None)
        if stop_event:
            stop_event.set()
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        logger.info("Stopped listener for %s", database)

    async def start_catalog_listener(self) -> None:
        if await get_checkpoint(
            CATALOG_DB
        ) is None and await self._couch.database_exists(CATALOG_DB):
            await save_checkpoint(
                CATALOG_DB, await self._couch.db_update_seq(CATALOG_DB)
            )
        await self.ensure_listener(CATALOG_DB)

    def is_listening(self, database: str) -> bool:
        task = self._tasks.get(database)
        return task is not None and not task.done()

    async def start(self) -> None:
        """Start (or restart any dead) registry/catalog/shelter feeds. Idempotent: the
        ``projection-feeds`` job calls it on every tick (``REGISTRY_WATCH_SECONDS``)."""
        await self.ensure_listener(REGISTRY_DB)
        if audit_diff_config().enabled and not self.is_listening(CATALOG_DB):
            await self.start_catalog_listener()
        await self.sync_shelter_listeners()

    async def stop_all(self) -> None:
        # In parallel: each stop flushes its pending checkpoint to Mongo, and one by one
        # a few hundred shelters would outlast Docker's stop_grace_period.
        databases = list(self._tasks)
        results = await asyncio.gather(
            *(self.stop_listener(db_name) for db_name in databases),
            return_exceptions=True,
        )
        for db_name, result in zip(databases, results, strict=True):
            if isinstance(result, Exception):
                logger.error(
                    "Listener for %s failed while stopping: %s",
                    db_name,
                    type(result).__name__,
                )
