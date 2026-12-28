"""``worker-healthcheck`` — Docker ``HEALTHCHECK`` of every worker container (CR-270 FR-2.3).

Reads only the files a ``JobRunner`` keeps in ``WORKER_HEALTH_DIR`` (see ``runtime.health``)
and exits 0 (healthy) or 1 (unhealthy, reasons on stderr). Unhealthy when:

- the manifest was left by a previous run of the container (boot marker differs), or
- a job named in the manifest has no heartbeat file, or its heartbeat is older than that
  job's threshold (``WORKER_HEARTBEAT_*``, FR-2.11), or
- no bootstrap is running and a feed has lag > 0 with its checkpoint not moved for longer
  than ``WORKER_FEED_STALL_SECONDS`` (FR-2.3, FR-2.4).

**No manifest = healthy.** The image's single ``HEALTHCHECK`` also covers containers that
never run a ``JobRunner`` — ``edge-users-copy`` (CR-270 D3) and the one-shot CLIs. A runner
writes its manifest before starting any job and deletes the previous run's heartbeats first,
so a runner's first probes report "unhealthy" (no heartbeat yet) rather than a stale
"healthy"; Docker's ``--start-period`` absorbs that.

Print housekeeping (CR-222 FR-17) is a runner job whose heartbeat is written only after a
2xx from the frontend, so its old OK-file check lives on as a job heartbeat here.
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Callable, Mapping
from pathlib import Path

from worker.runtime.health import (
    BOOTSTRAP_MARKER,
    FEED_PREFIX,
    FEED_SUFFIX,
    MANIFEST_FILE,
    job_file,
    now_ms,
    pid1_start_marker,
)
from worker.runtime.settings import DEFAULT_HEALTH_DIR


def health_dir(env: Mapping[str, str]) -> Path:
    return Path(env.get("WORKER_HEALTH_DIR") or DEFAULT_HEALTH_DIR)


def _read_int(path: Path) -> int | None:
    try:
        return int(path.read_text().strip())
    except OSError, ValueError:
        return None


def check(
    directory: Path,
    *,
    now: int,
    boot_marker: Callable[[], str | None] = pid1_start_marker,
) -> list[str]:
    """Reasons the runner writing ``directory`` is unhealthy; empty = healthy."""
    try:
        manifest = json.loads((directory / MANIFEST_FILE).read_text())
    except FileNotFoundError:
        return []  # not a JobRunner container (edge-users-copy, one-shot CLIs)
    except OSError, ValueError:
        return [f"unreadable {MANIFEST_FILE}"]
    if not isinstance(manifest, dict):
        return [f"malformed {MANIFEST_FILE}"]

    current_boot = boot_marker()
    if current_boot is not None and manifest.get("boot") not in (None, current_boot):
        return ["health files are from a previous run (runner not started yet)"]

    problems: list[str] = []
    jobs = manifest.get("jobs") or {}
    for name, stale_ms in sorted(jobs.items()):
        if stale_ms is None:
            continue  # not judged (e.g. one-shot bootstrap)
        beat = _read_int(directory / job_file(name))
        if beat is None:
            problems.append(f"job {name}: no heartbeat yet")
        elif now - beat > stale_ms:
            problems.append(f"job {name}: heartbeat {(now - beat) // 1000}s old")

    if (directory / BOOTSTRAP_MARKER).exists():
        return problems  # FR-2.4: feeds are not judged during a bootstrap scan
    stall_ms = manifest.get("feed_stall_ms")
    if not isinstance(stall_ms, int):
        return problems
    for path in sorted(directory.glob(f"{FEED_PREFIX}*{FEED_SUFFIX}")):
        try:
            feed = json.loads(path.read_text())
            lag = feed.get("lag")
            since = int(feed["last_checkpoint_at"])
        except OSError, ValueError, KeyError, TypeError, AttributeError:
            continue  # replaced mid-read or removed with its feed
        if lag and now - since > stall_ms:
            database = path.name[len(FEED_PREFIX) : -len(FEED_SUFFIX)]
            problems.append(
                f"feed {database}: lag {lag}, checkpoint idle {(now - since) // 1000}s"
            )
    return problems


def main() -> None:
    problems = check(health_dir(os.environ), now=now_ms())
    for problem in problems:
        print(problem, file=sys.stderr)
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
