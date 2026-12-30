"""POST one SvelteKit ``/api/internal/.../next`` route — shared by the queue jobs (CR-270 FR-5.3).

Port of the request half of ``frontend/server/shelter-import-worker.mjs`` and
``shelter-close-worker.mjs``: ``Authorization: Bearer <token>`` plus a worker-id header, no
body. ``204`` = queue empty, other ``2xx`` = one item / chunk processed, anything else
fails. Never logs the token or a response body (the body may echo request data).
"""

from __future__ import annotations

import logging
import os
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

import httpx

from worker.runtime import Job, JobContext

logger = logging.getLogger(__name__)

# Old Node loops slept ``pollMs`` between polls; the runner's fixed period stands in for it.
# Health/watchdog threshold: max(120 s, 4 x period, timeout + period) — never shorter than
# one request in flight plus a period, same floor as print housekeeping.
MIN_STALE_SECONDS = 120.0
MISSED_TICKS = 4


@dataclass(frozen=True)
class InternalRoute:
    label: str
    endpoint: str
    token: str = field(repr=False)
    worker_id_header: str
    worker_id: str
    timeout_seconds: float
    describe: Callable[[Mapping[str, Any]], str] = field(
        default=lambda _r: "item", repr=False, compare=False
    )

    @property
    def headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            self.worker_id_header: self.worker_id,
        }


def default_worker_id(prefix: str) -> str:
    return f"{prefix}-{os.getpid()}-{uuid.uuid4()}"


def base_url(raw: str | None, default: str) -> str:
    return (raw or default).rstrip("/")


async def post_next(client: httpx.AsyncClient, route: InternalRoute) -> bool | None:
    """One call. True = processed (2xx), False = queue empty (204), None = failed.

    Never raises (only cancellation propagates): failures are logged with the status code
    or the error's type name only.
    """
    try:
        response = await client.post(
            route.endpoint, headers=route.headers, timeout=route.timeout_seconds
        )
    except Exception as exc:  # noqa: BLE001 — a failed call fails the tick, never the loop
        logger.warning("%s: request failed: %s", route.label, type(exc).__name__)
        return None
    if response.status_code == 204:
        return False
    if not response.is_success:
        logger.warning(
            "%s: worker endpoint answered %s", route.label, response.status_code
        )
        return None
    try:
        result = response.json()
    except ValueError:
        result = {}
    if not isinstance(result, dict):
        result = {}
    logger.info("%s: processed %s", route.label, route.describe(result))
    return True


def stale_after(period: float, timeout_seconds: float) -> float:
    return max(MIN_STALE_SECONDS, MISSED_TICKS * period, timeout_seconds + period)


def internal_route_job(
    name: str,
    route: InternalRoute,
    *,
    period: float,
    drain: bool,
    client_factory: Callable[[], httpx.AsyncClient] = httpx.AsyncClient,
) -> Job:
    """A periodic job polling ``route``.

    ``drain=False``: one call per tick. ``drain=True``: after a 2xx call again at once
    (beating between calls) until 204, a failure or shutdown. The heartbeat file is written
    only for a tick that reached the frontend (``healthy_on_success_only``): the probe then
    means "the route answered recently", while the watchdog still sees every finished tick
    so a frontend outage does not restart-loop the worker.
    """
    client: httpx.AsyncClient | None = None

    async def tick(ctx: JobContext) -> bool:
        nonlocal client
        if client is None:
            client = client_factory()
        while True:
            result = await post_next(client, route)
            if result is None:
                return False
            if not result or not drain or ctx.stop.is_set():
                return True
            ctx.beat()

    async def close() -> None:
        nonlocal client
        if client is not None:
            await client.aclose()
            client = None

    return Job(
        name=name,
        run=tick,
        period=period,
        stale_after=stale_after(period, route.timeout_seconds),
        healthy_on_success_only=True,
        on_stop=close,
        log_traceback=False,
    )


def misconfigured_job(name: str, error: str, *, period: float) -> Job:
    """A job that only reports ``error`` every tick and never writes a heartbeat.

    The old Node worker exited on bad config (one container down). Here the other jobs keep
    running and ``worker-healthcheck`` reports this one (``no heartbeat yet``).
    """
    logger.error("%s disabled: %s", name, error)

    async def tick(_ctx: JobContext) -> bool:
        logger.error("%s disabled: %s", name, error)
        return False

    return Job(
        name=name,
        run=tick,
        period=period,
        stale_after=max(MIN_STALE_SECONDS, MISSED_TICKS * period),
        healthy_on_success_only=True,
    )
