"""``BufferDrain`` — shared shape of every inbound loop (CR-270 FR-2.8, M5).

Every inbound buffer is drained the same way: **find pending rows → apply each to CouchDB →
mark it synced**, once per poll. A subclass supplies the three steps (and, if it needs
one, work before/after the pass); the base owns the pass, the stop check between rows and
the runner job, so each buffer is one ``JobRunner`` job ticking every ``poll_seconds``.

``apply`` returns True when the row reached CouchDB (then ``mark_synced`` runs) and False
when it should stay pending for the next poll. Most legacy appliers flip
``synced_to_couch`` themselves — on the paths where a row is resolved without a write as
well — so their ``mark_synced`` stays the default no-op. Exceptions escape the pass: the
runner logs the failed tick and the next poll starts from the rows still pending, exactly
like the old ``while: try … except: log; sleep`` loops.

Pending queries must be index-backed (FR-2.9): every ``synced_to_couch`` buffer declares
an index on it in ``tent_model`` (asserted by ``tests/test_buffer_drain.py``).
"""

from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod
from collections.abc import Sequence
from typing import ClassVar

from worker.couch.client import CouchClient
from worker.runtime.runner import Job, JobContext, beat

logger = logging.getLogger(__name__)


class BufferDrain[Row](ABC):
    #: Runner job name (``inbound-<name>``).
    name: ClassVar[str]
    #: Watchdog threshold of the job; None = runner default ``max(60 s, 3 × period)``.
    #: Set it when one step cannot beat while it waits (e.g. an HTTP call with a timeout
    #: close to that default). Every per-row / per-group loop calls ``beat()`` instead.
    stale_after: ClassVar[float | None] = None

    def __init__(self, couch: CouchClient) -> None:
        self.couch = couch

    @property
    @abstractmethod
    def poll_seconds(self) -> float:
        """Seconds between poll starts."""

    @abstractmethod
    async def find_pending(self) -> Sequence[Row]:
        """Rows not yet in CouchDB."""

    async def apply(self, row: Row) -> bool:
        """Write one row to CouchDB; False leaves it pending.

        Row-wise drains override this. A drain whose unit is not one row (external
        bookings write a whole booking group in one bulk call) overrides
        ``drain_pending`` instead."""
        raise NotImplementedError

    async def mark_synced(self, row: Row) -> None:
        """Flag ``row`` as written (no-op when ``apply`` already did)."""

    async def drain_pending(self, stop_event: asyncio.Event | None = None) -> int:
        """find → apply → mark synced; returns how many rows were applied."""
        applied = 0
        for row in await self.find_pending():
            if stop_event is not None and stop_event.is_set():
                break
            if await self.apply(row):
                await self.mark_synced(row)
                applied += 1
            # A long backlog pass beats per row: the watchdog must not take progress
            # for a hang (CR-270 FR-2.3b).
            beat()
        return applied

    async def drain_once(self, stop_event: asyncio.Event | None = None) -> None:
        """One poll. Override to add work around ``drain_pending``."""
        await self.drain_pending(stop_event)

    async def aclose(self) -> None:
        """Release resources (HTTP clients) when the runner stops."""

    async def run(self, *, stop_event: asyncio.Event) -> None:
        """Standalone poll loop (tests, tools) — the worker runs ``job()`` instead."""
        try:
            while not stop_event.is_set():
                try:
                    await self.drain_once(stop_event)
                except Exception:
                    logger.exception("Inbound %s poll failed", self.name)
                await asyncio.sleep(self.poll_seconds)
        finally:
            await self.aclose()

    def job(self) -> Job:
        async def tick(ctx: JobContext) -> None:
            await self.drain_once(ctx.stop)

        return Job(
            name=f"inbound-{self.name}",
            run=tick,
            period=self.poll_seconds,
            stale_after=self.stale_after,
            on_stop=self.aclose,
        )
