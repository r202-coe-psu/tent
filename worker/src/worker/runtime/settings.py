"""Runtime thresholds read from the environment (CR-270 FR-2.11, D7).

Kept free of Couch/Mongo/httpx imports so ``worker-healthcheck`` stays a light process.
Every default below is provisional: tune it from the phase-0 baseline numbers (#1602).
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass

DEFAULT_HEALTH_DIR = "/tmp/worker-health"
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
DEFAULT_HEARTBEAT_STALE_FACTOR = 3.0  # heartbeat staleness = 3x the job's period …
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
DEFAULT_HEARTBEAT_STALE_MIN_SECONDS = 60.0  # … but never under 60 s
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
DEFAULT_FEED_STALL_SECONDS = 300.0
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
DEFAULT_CHECKPOINT_BATCH_CHANGES = 100
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
DEFAULT_CHECKPOINT_BATCH_SECONDS = 5.0
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
# How often an idle feed (checkpoint not moving) asks CouchDB for its update_seq to
# measure lag. A feed whose checkpoint moves needs no lag probe to prove it is alive.
DEFAULT_FEED_PROGRESS_SECONDS = 30.0
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
# On shutdown, in-flight ticks get this long to finish before they are cancelled.
DEFAULT_SHUTDOWN_GRACE_SECONDS = 5.0
# ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)
# Bootstrap crashes in a row (5 s, 10 s back-off between) before the worker exits 1 and
# Docker restarts it — a bootstrap that never finishes would otherwise freeze the public
# plane behind a healthy probe.
DEFAULT_BOOTSTRAP_MAX_ATTEMPTS = 3


def _positive_float(raw: str | None, default: float) -> float:
    try:
        value = float(raw) if raw else default
    except ValueError:
        return default
    return value if math.isfinite(value) and value > 0 else default


def _positive_int(raw: str | None, default: int) -> int:
    try:
        value = int(raw) if raw else default
    except ValueError:
        return default
    return value if value > 0 else default


@dataclass(frozen=True)
class RuntimeSettings:
    health_dir: str = DEFAULT_HEALTH_DIR
    heartbeat_stale_factor: float = DEFAULT_HEARTBEAT_STALE_FACTOR
    heartbeat_stale_min_seconds: float = DEFAULT_HEARTBEAT_STALE_MIN_SECONDS
    feed_stall_seconds: float = DEFAULT_FEED_STALL_SECONDS
    checkpoint_batch_changes: int = DEFAULT_CHECKPOINT_BATCH_CHANGES
    checkpoint_batch_seconds: float = DEFAULT_CHECKPOINT_BATCH_SECONDS
    feed_progress_seconds: float = DEFAULT_FEED_PROGRESS_SECONDS
    shutdown_grace_seconds: float = DEFAULT_SHUTDOWN_GRACE_SECONDS
    bootstrap_max_attempts: int = DEFAULT_BOOTSTRAP_MAX_ATTEMPTS

    def stale_after(self, period: float | None) -> float:
        """Heartbeat staleness for a job ticking every ``period`` s (None = long-running)."""
        if period is None:
            return self.heartbeat_stale_min_seconds
        return max(
            self.heartbeat_stale_min_seconds, self.heartbeat_stale_factor * period
        )


def load_runtime_settings(env: Mapping[str, str]) -> RuntimeSettings:
    return RuntimeSettings(
        health_dir=env.get("WORKER_HEALTH_DIR") or DEFAULT_HEALTH_DIR,
        heartbeat_stale_factor=_positive_float(
            env.get("WORKER_HEARTBEAT_STALE_FACTOR"), DEFAULT_HEARTBEAT_STALE_FACTOR
        ),
        heartbeat_stale_min_seconds=_positive_float(
            env.get("WORKER_HEARTBEAT_STALE_MIN_SECONDS"),
            DEFAULT_HEARTBEAT_STALE_MIN_SECONDS,
        ),
        feed_stall_seconds=_positive_float(
            env.get("WORKER_FEED_STALL_SECONDS"), DEFAULT_FEED_STALL_SECONDS
        ),
        checkpoint_batch_changes=_positive_int(
            env.get("WORKER_CHECKPOINT_BATCH_CHANGES"), DEFAULT_CHECKPOINT_BATCH_CHANGES
        ),
        checkpoint_batch_seconds=_positive_float(
            env.get("WORKER_CHECKPOINT_BATCH_SECONDS"), DEFAULT_CHECKPOINT_BATCH_SECONDS
        ),
        feed_progress_seconds=_positive_float(
            env.get("WORKER_FEED_PROGRESS_SECONDS"), DEFAULT_FEED_PROGRESS_SECONDS
        ),
        shutdown_grace_seconds=_positive_float(
            env.get("WORKER_SHUTDOWN_GRACE_SECONDS"), DEFAULT_SHUTDOWN_GRACE_SECONDS
        ),
        bootstrap_max_attempts=_positive_int(
            env.get("WORKER_BOOTSTRAP_MAX_ATTEMPTS"), DEFAULT_BOOTSTRAP_MAX_ATTEMPTS
        ),
    )
