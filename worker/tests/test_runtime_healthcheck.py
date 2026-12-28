"""``worker-healthcheck`` reads only WORKER_HEALTH_DIR (CR-270 FR-2.3, AC-2.2, AC-2.2b)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from worker.runtime.health import (
    BOOTSTRAP_MARKER,
    MANIFEST_FILE,
    HealthState,
    feed_file,
    job_file,
)
from worker.runtime.healthcheck import check

T0 = 1_700_000_000_000


def _state(tmp_path: Path, now: list[int]) -> HealthState:
    state = HealthState(str(tmp_path), clock_ms=lambda: now[0])
    state.reset(jobs={"inbound": 60, "bootstrap": None}, feed_stall_seconds=300)
    return state


def _check(tmp_path: Path, now: int) -> list[str]:
    return check(tmp_path, now=now, boot_marker=lambda: None)


def test_no_manifest_is_healthy_for_containers_without_a_runner(tmp_path) -> None:
    # edge-users-copy and the one-shot CLIs share the image's HEALTHCHECK.
    assert _check(tmp_path, T0) == []
    assert _check(tmp_path / "never-created", T0) == []


def test_fresh_heartbeats_are_healthy(tmp_path) -> None:
    now = [T0]
    state = _state(tmp_path, now)
    state.job_beat("inbound")
    now[0] += 59_000
    assert _check(tmp_path, now[0]) == []


def test_first_probe_after_start_does_not_lie(tmp_path) -> None:
    """AC-2.2b: a previous run's files are deleted before any job starts."""
    (tmp_path / job_file("inbound")).write_text(str(T0))
    (tmp_path / feed_file("shelter_sh001")).write_text(
        '{"last_checkpoint_at": 0, "lag": 0}'
    )
    (tmp_path / BOOTSTRAP_MARKER).write_text(str(T0))
    unrelated = tmp_path / "keep.txt"
    unrelated.write_text("x")

    _state(tmp_path, [T0 + 1000])

    assert not (tmp_path / job_file("inbound")).exists()
    assert not (tmp_path / feed_file("shelter_sh001")).exists()
    assert not (tmp_path / BOOTSTRAP_MARKER).exists()
    assert unrelated.exists()
    assert _check(tmp_path, T0 + 1000) == ["job inbound: no heartbeat yet"]


def test_manifest_from_a_previous_container_start_is_unhealthy(tmp_path) -> None:
    now = [T0]
    state = HealthState(str(tmp_path), clock_ms=lambda: now[0])
    state.reset(jobs={"inbound": 60}, feed_stall_seconds=300)
    state.job_beat("inbound")
    # manifest boot marker vs a restarted PID 1 — set via JSON so it holds on Linux too,
    # where reset() records a real boot marker instead of null
    manifest_path = tmp_path / MANIFEST_FILE
    manifest = json.loads(manifest_path.read_text())
    manifest["boot"] = "111"
    manifest_path.write_text(json.dumps(manifest))
    problems = check(tmp_path, now=T0, boot_marker=lambda: "222")
    assert problems and "previous run" in problems[0]
    assert check(tmp_path, now=T0, boot_marker=lambda: "111") == []


def test_heartbeat_is_written_after_the_wall_clock_steps_back(tmp_path) -> None:
    now = [T0]
    state = _state(tmp_path, now)
    state.job_beat("inbound")
    now[0] -= 3_600_000
    state.job_beat("inbound")
    assert (tmp_path / job_file("inbound")).read_text() == str(now[0])


def test_stale_job_heartbeat_is_unhealthy(tmp_path) -> None:
    now = [T0]
    state = _state(tmp_path, now)
    state.job_beat("inbound")
    assert _check(tmp_path, T0 + 61_000) == ["job inbound: heartbeat 61s old"]


def test_stalled_feed_is_unhealthy(tmp_path) -> None:
    """AC-2.2: lag > 0 and checkpoint idle beyond the stall threshold."""
    now = [T0]
    state = _state(tmp_path, now)
    state.feed_started("shelter_sh001")
    state.feed_lag("shelter_sh001", 40)
    now[0] += 301_000
    state.job_beat("inbound")
    assert _check(tmp_path, now[0]) == [
        "feed shelter_sh001: lag 40, checkpoint idle 301s"
    ]


def test_busy_or_idle_feeds_are_not_stalled(tmp_path) -> None:
    now = [T0]
    state = _state(tmp_path, now)
    state.feed_started("busy")
    state.feed_lag("busy", 3000)  # bulk import: lag high…
    state.feed_started("idle")
    now[0] += 290_000
    state.feed_checkpointed("busy")  # …but the checkpoint moves
    now[0] += 290_000
    state.feed_checkpointed("busy")
    state.feed_lag("idle", 0)  # nothing to do is not a stall
    state.job_beat("inbound")
    assert _check(tmp_path, now[0]) == []


def test_feed_stall_is_not_judged_during_bootstrap(tmp_path) -> None:
    now = [T0]
    state = _state(tmp_path, now)
    state.feed_started("registry")
    state.feed_lag("registry", 5)
    now[0] += 400_000
    state.job_beat("inbound")
    with state.bootstrapping():
        assert (tmp_path / BOOTSTRAP_MARKER).exists()
        assert _check(tmp_path, now[0]) == []
    assert not (tmp_path / BOOTSTRAP_MARKER).exists()


def test_stopped_feed_removes_its_file(tmp_path) -> None:
    state = _state(tmp_path, [T0])
    state.feed_started("shelter_sh002")
    assert (tmp_path / feed_file("shelter_sh002")).exists()
    state.feed_stopped("shelter_sh002")
    assert not (tmp_path / feed_file("shelter_sh002")).exists()


def _run_probe(tmp_path: Path) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "WORKER_HEALTH_DIR": str(tmp_path)}
    return subprocess.run(
        [sys.executable, "-m", "worker.runtime.healthcheck"],
        env=env,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )


def test_probe_process_reports_a_stalled_feed(tmp_path) -> None:
    """AC-2.2 end to end: a separate process, reading only the health dir."""
    state = HealthState(str(tmp_path))
    state.reset(jobs={"projection-feeds": 90}, feed_stall_seconds=300)
    state.job_beat("projection-feeds")
    state.feed_started("shelter_sh001")
    state.feed_lag("shelter_sh001", 7)
    healthy = _run_probe(tmp_path)
    assert healthy.returncode == 0, healthy.stderr

    (tmp_path / feed_file("shelter_sh001")).write_text(
        '{"last_checkpoint_at": 0, "lag": 7}'
    )
    stalled = _run_probe(tmp_path)
    assert stalled.returncode == 1
    assert "feed shelter_sh001" in stalled.stderr
