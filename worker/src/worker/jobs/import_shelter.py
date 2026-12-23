"""``import-shelter`` job (CR-123/126) — port of ``frontend/server/shelter-import-worker.mjs``.

POSTs ``/api/internal/shelter-import/worker/next`` once per tick (the Node loop slept
``SHELTER_IMPORT_WORKER_POLL_MS`` after every call, item or not). The import itself stays in
the frontend route (FR-5.3).
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

from worker.jobs.internal_route import (
    InternalRoute,
    base_url,
    default_worker_id,
    internal_route_job,
)
from worker.runtime import Job

logger = logging.getLogger(__name__)

NAME = "import-shelter"
ROUTE = "/api/internal/shelter-import/worker/next"
DEFAULT_URL = "http://frontend:3000"
DEFAULT_POLL_MS = 3000
MIN_POLL_MS = 1000
DEFAULT_TIMEOUT_MS = 120_000
MIN_TIMEOUT_MS = 10_000


def _ms(raw: str | None, *, default: int, minimum: int) -> float:
    """Same rule as the .mjs: a finite number >= minimum, else the default."""
    try:
        value = float(raw) if raw else float(default)
    except ValueError:
        return float(default)
    return value if minimum <= value < float("inf") else float(default)


def _describe(result: Mapping[str, Any]) -> str:
    return f"{result.get('itemId') or 'item'} job={result.get('jobId') or 'unknown'}"


def load_route(env: Mapping[str, str]) -> InternalRoute | None:
    """``None`` when ``SHELTER_IMPORT_WORKER_TOKEN`` is unset (job disabled)."""
    token = env.get("SHELTER_IMPORT_WORKER_TOKEN") or ""
    if not token:
        return None
    url = base_url(env.get("SHELTER_IMPORT_WORKER_URL"), DEFAULT_URL)
    return InternalRoute(
        label=NAME,
        endpoint=f"{url}{ROUTE}",
        token=token,
        worker_id_header="x-shelter-import-worker-id",
        worker_id=env.get("SHELTER_IMPORT_WORKER_ID")
        or default_worker_id("import-worker"),
        timeout_seconds=_ms(
            env.get("SHELTER_IMPORT_WORKER_TIMEOUT_MS"),
            default=DEFAULT_TIMEOUT_MS,
            minimum=MIN_TIMEOUT_MS,
        )
        / 1000,
        describe=_describe,
    )


def poll_seconds(env: Mapping[str, str]) -> float:
    return (
        _ms(
            env.get("SHELTER_IMPORT_WORKER_POLL_MS"),
            default=DEFAULT_POLL_MS,
            minimum=MIN_POLL_MS,
        )
        / 1000
    )


def import_shelter_job(env: Mapping[str, str]) -> Job | None:
    route = load_route(env)
    if route is None:
        logger.info("%s disabled: SHELTER_IMPORT_WORKER_TOKEN is not set", NAME)
        return None
    logger.info("%s: polling %s as %s", NAME, route.endpoint, route.worker_id)
    return internal_route_job(NAME, route, period=poll_seconds(env), drain=False)
