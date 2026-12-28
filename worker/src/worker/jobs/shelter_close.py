"""``shelter-close`` job (CR-243 FR-15/FR-16) — port of ``frontend/server/shelter-close-worker.mjs``.

1 call = 1 chunk. After a 2xx it calls again at once; a 204 (nothing to do) or a failure
ends the tick until the next ``SHELTER_CLOSE_WORKER_POLL_MS``. Lease / chunk logic stays in
the frontend route (FR-5.3); this side only validates the timing chain as the .mjs did.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

from worker.jobs.internal_route import (
    InternalRoute,
    base_url,
    default_worker_id,
    internal_route_job,
    misconfigured_job,
)
from worker.runtime import Job

logger = logging.getLogger(__name__)

NAME = "shelter-close"
ROUTE = "/api/internal/shelter-close/worker/next"
DEFAULT_URL = "http://host.docker.internal:5173"

# Same defaults and env names as DEFAULTS / NUMERIC_VARS in the .mjs.
DEFAULTS_MS = {
    "poll": 30_000.0,
    "timeout": 30_000.0,
    "chunk_budget": 20_000.0,
    "lease": 60_000.0,
    "stale": 600_000.0,
}
ENV_NAMES = {
    "poll": "SHELTER_CLOSE_WORKER_POLL_MS",
    "timeout": "SHELTER_CLOSE_WORKER_TIMEOUT_MS",
    "chunk_budget": "SHELTER_CLOSE_CHUNK_BUDGET_MS",
    "lease": "SHELTER_CLOSE_LEASE_MS",
    "stale": "SHELTER_CLOSE_STALE_MS",
}


class ShelterCloseConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Timings:
    poll_ms: float
    timeout_ms: float
    chunk_budget_ms: float
    lease_ms: float
    stale_ms: float


def parse_timings(env: Mapping[str, str]) -> Timings:
    """Positive numbers, defaults when unset; raises naming the offending variable."""
    out: dict[str, float] = {}
    for key, name in ENV_NAMES.items():
        raw = env.get(name)
        if raw is None or raw == "":
            out[key] = DEFAULTS_MS[key]
            continue
        try:
            value = float(raw)
        except ValueError:
            value = float("nan")
        if not 0 < value < float("inf"):
            raise ShelterCloseConfigError(
                f'{name} must be a positive number (got "{raw}")'
            )
        out[key] = value
    timings = Timings(
        poll_ms=out["poll"],
        timeout_ms=out["timeout"],
        chunk_budget_ms=out["chunk_budget"],
        lease_ms=out["lease"],
        stale_ms=out["stale"],
    )
    validate_ordering(timings)
    return timings


def validate_ordering(t: Timings) -> None:
    """FR-16: CHUNK_BUDGET_MS < TIMEOUT_MS < LEASE_MS < STALE_MS."""
    chain = [
        (ENV_NAMES["chunk_budget"], t.chunk_budget_ms),
        (ENV_NAMES["timeout"], t.timeout_ms),
        (ENV_NAMES["lease"], t.lease_ms),
        (ENV_NAMES["stale"], t.stale_ms),
    ]
    for (a, av), (b, bv) in pairwise(chain):
        if not av < bv:
            raise ShelterCloseConfigError(
                f"invalid timing config: {a} ({av:g}) must be less than {b} ({bv:g}); "
                "required order CHUNK_BUDGET_MS < WORKER_TIMEOUT_MS < LEASE_MS < STALE_MS"
            )


def _describe(result: Mapping[str, Any]) -> str:
    job_id = result.get("jobId") or result.get("job_id") or "unknown"
    status = result.get("status")
    return f"chunk job={job_id}" + (f" status={status}" if status else "")


def load_route(env: Mapping[str, str], timings: Timings) -> InternalRoute | None:
    """``None`` when ``SHELTER_CLOSE_WORKER_TOKEN`` is unset (job disabled)."""
    token = env.get("SHELTER_CLOSE_WORKER_TOKEN") or ""
    if not token:
        return None
    url = base_url(env.get("SHELTER_CLOSE_WORKER_URL"), DEFAULT_URL)
    return InternalRoute(
        label=NAME,
        endpoint=f"{url}{ROUTE}",
        token=token,
        worker_id_header="x-shelter-close-worker-id",
        worker_id=env.get("SHELTER_CLOSE_WORKER_ID")
        or default_worker_id("shelter-close-worker"),
        timeout_seconds=timings.timeout_ms / 1000,
        describe=_describe,
    )


def shelter_close_job(env: Mapping[str, str]) -> Job | None:
    if not env.get("SHELTER_CLOSE_WORKER_TOKEN"):
        logger.info("%s disabled: SHELTER_CLOSE_WORKER_TOKEN is not set", NAME)
        return None
    try:
        timings = parse_timings(env)
    except ShelterCloseConfigError as exc:
        return misconfigured_job(NAME, str(exc), period=DEFAULTS_MS["poll"] / 1000)
    route = load_route(env, timings)
    assert route is not None  # token checked above
    logger.info("%s: polling %s as %s", NAME, route.endpoint, route.worker_id)
    return internal_route_job(NAME, route, period=timings.poll_ms / 1000, drain=True)
