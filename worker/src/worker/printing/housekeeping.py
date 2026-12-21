"""Print-queue housekeeping job (CR-222 FR-17) — runs in ``jobs-worker`` (CR-270 FR-5.5).

Every ``PRINT_HOUSEKEEPING_INTERVAL_MS`` it POSTs the frontend's internal housekeeping endpoint
(sweep + retention live there, in TypeScript). After each 2xx it writes epoch ms to the OK file
(FR-17a); container health comes from the job heartbeat (``worker-healthcheck``). The bearer
token is never logged.
"""

from __future__ import annotations

import contextlib
import logging
import time
from collections.abc import Callable, Mapping
from pathlib import Path

import httpx

from worker.printing.config import HousekeepingConfig, load_housekeeping_config
from worker.runtime.runner import Job, JobContext

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 25.0
# Healthcheck age of the job heartbeat — same rule as the old OK-file probe: a slower
# interval would otherwise make every probe fail.
MIN_HEALTHY_AGE_SECONDS = 120.0
MISSED_TICKS = 4


def _write_ok_file(path: str, data: str) -> None:
    Path(path).write_text(data)


async def run_housekeeping_tick(
    client: httpx.AsyncClient,
    cfg: HousekeepingConfig,
    *,
    now: Callable[[], int],
    write_ok: Callable[[str, str], None],
) -> bool:
    """POST the housekeeping endpoint once.

    Never raises (only cancellation propagates): a failure is logged (status or
    error name, never the token or the response body) and reported as ``False``.
    """
    try:
        response = await client.post(
            cfg.endpoint,
            headers={"Authorization": f"Bearer {cfg.token}"},
            timeout=TIMEOUT_SECONDS,
        )
        if not response.is_success:
            logger.warning(
                "print housekeeping endpoint answered %s", response.status_code
            )
            return False
        write_ok(cfg.ok_file, str(now()))
        return True
    except Exception as exc:  # noqa: BLE001 — a dead task would stop housekeeping silently
        logger.warning("print housekeeping request failed: %s", type(exc).__name__)
        return False


def print_housekeeping_job(env: Mapping[str, str]) -> Job | None:
    """The loop as a ``JobRunner`` job (CR-270 FR-2.2), or ``None`` when no token is set.

    Its heartbeat file is written only after a 2xx (``healthy_on_success_only``), so
    ``worker-healthcheck`` keeps the old OK-file meaning: unhealthy when housekeeping has
    not succeeded for ``max(120 s, 4 × interval)``. The watchdog still sees every finished
    tick — the frontend being down must not restart the worker.
    """
    cfg = load_housekeeping_config(env)
    if cfg is None:
        logger.info("print housekeeping disabled: PRINT_HOUSEKEEPING_TOKEN is not set")
        return None
    # An OK file left by an earlier run (``/tmp`` survives ``docker restart``) must not
    # vouch for this one before its first 2xx (FR-17a).
    with contextlib.suppress(OSError):
        Path(cfg.ok_file).unlink(missing_ok=True)
    logger.info(
        "print housekeeping: posting %s every %d ms", cfg.endpoint, cfg.interval_ms
    )
    interval = cfg.interval_ms / 1000
    client: httpx.AsyncClient | None = None

    async def tick(_ctx: JobContext) -> bool:
        nonlocal client
        if client is None:
            client = httpx.AsyncClient()
        return await run_housekeeping_tick(
            client,
            cfg,
            now=lambda: time.time_ns() // 1_000_000,
            write_ok=_write_ok_file,
        )

    async def close() -> None:
        nonlocal client
        if client is not None:
            await client.aclose()
            client = None

    return Job(
        name="print-housekeeping",
        run=tick,
        period=interval,
        stale_after=max(MIN_HEALTHY_AGE_SECONDS, MISSED_TICKS * interval),
        healthy_on_success_only=True,
        on_stop=close,
        log_traceback=False,
    )
