"""Health state shared between a ``JobRunner`` process and ``worker-healthcheck`` (CR-270 FR-2.3a).

``worker-healthcheck`` runs as a separate process (Docker ``HEALTHCHECK``), so it cannot read
the worker's memory. The runner mirrors what the healthcheck needs into small files under
``WORKER_HEALTH_DIR`` (default ``/tmp/worker-health``)::

    runner.json            manifest, written once at start: which jobs to expect, each job's
                           staleness threshold, the feed-stall threshold, a boot marker
    job.<name>.hb          epoch ms of the job's last heartbeat (overwritten every beat)
    feed.<db>.json         {"last_checkpoint_at": epoch ms, "lag": int | null} per _changes feed
    bootstrap.active       present while a bootstrap scan runs (feed stall is not judged then)

Every file is replaced atomically (write + rename) so a probe never reads half a file.
``HealthState.reset`` deletes the files of a previous run before anything else: ``/tmp``
survives ``docker restart`` and an old heartbeat would make the first probes lie (AC-2.2b).

The same object also holds the in-memory view the runner's watchdog reads (FR-2.3b) — feed
progress and the bootstrap depth — so the process and the probe judge the same numbers.
Code outside the runtime reports through ``current_health()``; until a runner installs a
real state it is a memory-only ``HealthState`` that writes no files (tests, one-shot CLIs).

Stdlib only: imported by ``worker-healthcheck``.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

MANIFEST_FILE = "runner.json"
BOOTSTRAP_MARKER = "bootstrap.active"
JOB_PREFIX = "job."
JOB_SUFFIX = ".hb"
FEED_PREFIX = "feed."
FEED_SUFFIX = ".json"
MANIFEST_VERSION = 1

# A service may beat on every loop turn; the file only needs second resolution.
_BEAT_WRITE_INTERVAL_MS = 1000

_UNSAFE = re.compile(r"[^A-Za-z0-9_.-]")


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def safe_name(name: str) -> str:
    return _UNSAFE.sub("_", name)


def job_file(name: str) -> str:
    return f"{JOB_PREFIX}{safe_name(name)}{JOB_SUFFIX}"


def feed_file(database: str) -> str:
    return f"{FEED_PREFIX}{safe_name(database)}{FEED_SUFFIX}"


def pid1_start_marker() -> str | None:
    """Start time of the container's PID 1, or None off Linux.

    ``docker restart`` restarts PID 1, so a manifest carrying another value was left by
    the previous run — the probe must not trust its heartbeats.
    """
    try:
        stat = Path("/proc/1/stat").read_text()
    except OSError:
        return None
    # Field 22 (starttime); the command name in field 2 may contain spaces, so split
    # after its closing parenthesis.
    fields = stat.rsplit(")", 1)[-1].split()
    return fields[19] if len(fields) > 19 else None


def _write_atomic(path: Path, data: str) -> None:
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(data)
    os.replace(tmp, path)


@dataclass
class FeedProgress:
    last_checkpoint_at_ms: int
    lag: int | None = None


class HealthState:
    """In-memory health of one runner process, mirrored to ``directory`` when given."""

    def __init__(
        self,
        directory: str | None = None,
        *,
        clock_ms: Callable[[], int] = now_ms,
    ) -> None:
        self._dir = Path(directory) if directory else None
        self._clock_ms = clock_ms
        self.feeds: dict[str, FeedProgress] = {}
        self._bootstrap_depth = 0
        self._last_beat_write: dict[str, int] = {}

    @property
    def directory(self) -> Path | None:
        return self._dir

    # ------------------------------------------------------------------ files

    def _write(self, filename: str, data: str) -> None:
        if self._dir is None:
            return
        try:
            _write_atomic(self._dir / filename, data)
        except OSError as exc:
            logger.warning(
                "health file %s not written: %s", filename, type(exc).__name__
            )

    def _unlink(self, filename: str) -> None:
        if self._dir is None:
            return
        try:
            (self._dir / filename).unlink(missing_ok=True)
        except OSError as exc:
            logger.warning(
                "health file %s not removed: %s", filename, type(exc).__name__
            )

    def reset(
        self, *, jobs: Mapping[str, float | None], feed_stall_seconds: float
    ) -> None:
        """Delete the previous run's files, then write this run's manifest (AC-2.2b).

        ``jobs`` maps each job name to its heartbeat staleness in seconds; ``None`` means
        the probe does not judge that job (e.g. a one-shot bootstrap of unknown length).
        """
        self.feeds.clear()
        self._last_beat_write.clear()
        if self._dir is None:
            return
        self._dir.mkdir(parents=True, exist_ok=True)
        for path in self._dir.iterdir():
            name = path.name
            if (
                name == MANIFEST_FILE
                or name == BOOTSTRAP_MARKER
                or name.startswith((JOB_PREFIX, FEED_PREFIX, "."))
            ):
                path.unlink(missing_ok=True)
        manifest = {
            "version": MANIFEST_VERSION,
            "boot": pid1_start_marker(),
            "started_at": self._clock_ms(),
            "feed_stall_ms": int(feed_stall_seconds * 1000),
            "jobs": {
                name: None if stale is None else int(stale * 1000)
                for name, stale in jobs.items()
            },
        }
        _write_atomic(self._dir / MANIFEST_FILE, json.dumps(manifest))

    # ------------------------------------------------------------------ jobs

    def job_beat(self, name: str) -> None:
        now = self._clock_ms()
        last = self._last_beat_write.get(name)
        # A wall clock stepped backwards (NTP) must not hold heartbeats back.
        if last is not None and 0 <= now - last < _BEAT_WRITE_INTERVAL_MS:
            return
        self._last_beat_write[name] = now
        self._write(job_file(name), str(now))

    # ------------------------------------------------------------------ feeds

    def _write_feed(self, database: str) -> None:
        progress = self.feeds.get(database)
        if progress is None:
            return
        self._write(
            feed_file(database),
            json.dumps(
                {
                    "last_checkpoint_at": progress.last_checkpoint_at_ms,
                    "lag": progress.lag,
                }
            ),
        )

    def feed_started(self, database: str) -> None:
        """A feed (re)connected: its stall clock starts now."""
        progress = self.feeds.get(database)
        if progress is None:
            self.feeds[database] = FeedProgress(last_checkpoint_at_ms=self._clock_ms())
        else:
            progress.last_checkpoint_at_ms = self._clock_ms()
        self._write_feed(database)

    def feed_connected(self, database: str) -> None:
        """A feed connected. Starts its stall clock on the first connect only: a reconnect
        after an error keeps the clock running, so a feed that keeps failing and
        reconnecting still shows as stalled (FR-2.3)."""
        if database not in self.feeds:
            self.feed_started(database)

    def feed_checkpointed(self, database: str) -> None:
        """The feed's persisted checkpoint moved forward."""
        progress = self.feeds.setdefault(
            database, FeedProgress(last_checkpoint_at_ms=self._clock_ms())
        )
        progress.last_checkpoint_at_ms = self._clock_ms()
        self._write_feed(database)

    def feed_lag(self, database: str, lag: int) -> None:
        """Record ``update_seq − checkpoint``. A feed seen caught up (lag 0) is not stalled,
        however long ago its checkpoint last moved: an idle DB has nothing to checkpoint."""
        progress = self.feeds.setdefault(
            database, FeedProgress(last_checkpoint_at_ms=self._clock_ms())
        )
        progress.lag = max(0, lag)
        if progress.lag == 0:
            progress.last_checkpoint_at_ms = self._clock_ms()
        self._write_feed(database)

    def feed_stopped(self, database: str) -> None:
        self.feeds.pop(database, None)
        self._unlink(feed_file(database))

    def stalled_feeds(self, stall_seconds: float) -> list[str]:
        """Feeds with lag > 0 whose checkpoint has not moved for ``stall_seconds``."""
        now = self._clock_ms()
        limit = stall_seconds * 1000
        return sorted(
            db
            for db, p in self.feeds.items()
            if p.lag and now - p.last_checkpoint_at_ms > limit
        )

    # ------------------------------------------------------------------ bootstrap

    @property
    def is_bootstrapping(self) -> bool:
        return self._bootstrap_depth > 0

    @contextmanager
    def bootstrapping(self) -> Iterator[None]:
        """Mark a bootstrap scan in progress: feed stall is not judged meanwhile (FR-2.4).

        Re-entrant — ``bootstrap_all`` scans many databases, and a re-projection triggered
        from the registry feed scans one while that feed's own checkpoint is held."""
        self._bootstrap_depth += 1
        if self._bootstrap_depth == 1:
            self._write(BOOTSTRAP_MARKER, str(self._clock_ms()))
        try:
            yield
        finally:
            self._bootstrap_depth -= 1
            if self._bootstrap_depth == 0:
                self._unlink(BOOTSTRAP_MARKER)
                # The scan held every feed's clock still; restart it rather than
                # judge the time spent scanning as a stall.
                for database in list(self.feeds):
                    self.feed_started(database)


_current = HealthState()


def current_health() -> HealthState:
    """The health state of the running ``JobRunner`` (memory-only when none runs)."""
    return _current


def install_health(state: HealthState) -> HealthState:
    """Make ``state`` the process-wide health state; returns the previous one."""
    global _current
    previous = _current
    _current = state
    return previous
