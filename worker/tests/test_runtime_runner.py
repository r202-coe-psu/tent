"""JobRunner (CR-270 phase 2): supervision, heartbeat, watchdog, shutdown, ordering."""

from __future__ import annotations

import asyncio
import json

import pytest

from worker.runtime import (
    EXIT_OK,
    EXIT_UNHEALTHY,
    HealthState,
    Job,
    JobContext,
    JobRunner,
    RuntimeSettings,
    beat,
    current_health,
)
from worker.runtime.health import MANIFEST_FILE, job_file
from worker.runtime.settings import load_runtime_settings

FAST = RuntimeSettings(
    heartbeat_stale_min_seconds=60, shutdown_grace_seconds=0.5, feed_stall_seconds=300
)


async def _until(predicate, timeout: float = 2.0) -> None:
    async with asyncio.timeout(timeout):
        while not predicate():
            await asyncio.sleep(0.005)


def _runner(jobs, tmp_path=None, **kwargs) -> JobRunner:
    health = HealthState(str(tmp_path) if tmp_path else None)
    return JobRunner(
        jobs, settings=kwargs.pop("settings", FAST), health=health, **kwargs
    )


# ------------------------------------------------------------------ AC-2.1


async def test_periodic_job_ticks_and_heartbeats_every_tick(tmp_path) -> None:
    ticks = 0

    async def tick(_ctx: JobContext) -> None:
        nonlocal ticks
        ticks += 1

    stop = asyncio.Event()
    runner = _runner([Job("inbound-x", run=tick, period=0.01)], tmp_path)
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: ticks >= 3)
    first = int((tmp_path / job_file("inbound-x")).read_text())
    await asyncio.sleep(1.1)  # beat files are written at most once a second
    second = int((tmp_path / job_file("inbound-x")).read_text())
    stop.set()
    assert await task == EXIT_OK
    assert second > first


async def test_failing_tick_is_isolated_and_the_loop_goes_on(caplog) -> None:
    calls = {"bad": 0, "good": 0}

    async def bad(_ctx: JobContext) -> None:
        calls["bad"] += 1
        raise ValueError("boom")

    async def good(_ctx: JobContext) -> None:
        calls["good"] += 1

    stop = asyncio.Event()
    runner = _runner(
        [Job("bad", run=bad, period=0.01), Job("good", run=good, period=0.01)]
    )
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: calls["bad"] >= 3 and calls["good"] >= 3)
    stop.set()
    assert await task == EXIT_OK
    assert "job bad tick failed" in caplog.text


async def test_crashed_service_job_is_restarted(monkeypatch) -> None:
    monkeypatch.setattr("worker.runtime.runner._RESTART_DELAY_SECONDS", 0.01)
    starts = 0

    async def service(ctx: JobContext) -> None:
        nonlocal starts
        starts += 1
        if starts == 1:
            raise RuntimeError("first start crashes")
        while not ctx.stop.is_set():
            ctx.beat()
            await ctx.sleep(0.01)

    stop = asyncio.Event()
    runner = _runner([Job("svc", run=service)])
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: starts == 2)
    stop.set()
    assert await task == EXIT_OK
    assert starts == 2


async def test_shutdown_cancels_every_task_and_calls_on_stop() -> None:
    stopped: list[str] = []
    started = asyncio.Event()

    async def stuck(_ctx: JobContext) -> None:
        started.set()
        await asyncio.sleep(3600)  # ignores ctx.stop: must be cancelled

    async def on_stop() -> None:
        stopped.append("feeds")

    before = asyncio.all_tasks()
    stop = asyncio.Event()
    runner = _runner(
        [
            Job("bootstrap", run=stuck, once=True),
            Job("feeds", run=stuck, period=30, on_stop=on_stop),
        ],
        settings=RuntimeSettings(shutdown_grace_seconds=0.05),
    )
    task = asyncio.create_task(runner.run(stop))
    await started.wait()
    stop.set()
    assert await asyncio.wait_for(task, 2) == EXIT_OK
    assert stopped == ["feeds"]
    leftover = asyncio.all_tasks() - before - {asyncio.current_task()}
    assert not [t for t in leftover if not t.done()]


async def test_health_state_is_installed_only_while_running() -> None:
    seen: list[HealthState] = []

    async def tick(_ctx: JobContext) -> None:
        seen.append(current_health())

    outside = current_health()
    stop = asyncio.Event()
    runner = _runner([Job("x", run=tick, period=0.01)])
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: bool(seen))
    stop.set()
    await task
    assert seen[0] is runner.health
    assert current_health() is outside


# ------------------------------------------------------------------ AC-2.2a


async def test_silent_job_is_restarted_then_the_runner_exits_nonzero(caplog) -> None:
    starts = 0

    async def hung(_ctx: JobContext) -> None:
        nonlocal starts
        starts += 1
        await asyncio.sleep(3600)  # never beats

    runner = _runner([Job("svc", run=hung, stale_after=0.1)], watchdog_interval=0.02)
    code = await asyncio.wait_for(runner.run(asyncio.Event()), 3)
    assert code == EXIT_UNHEALTHY
    assert starts == 2  # first start + one watchdog restart
    assert "restarting it" in caplog.text
    assert "still silent after a restart" in caplog.text


async def test_a_restart_that_unsticks_the_job_keeps_the_runner_up() -> None:
    ticks = 0

    async def tick(_ctx: JobContext) -> None:
        nonlocal ticks
        ticks += 1
        if ticks == 1:
            await asyncio.sleep(3600)  # first tick hangs; the restart cancels it

    stop = asyncio.Event()
    runner = _runner(
        [Job("inbound", run=tick, period=0.01, stale_after=0.1)],
        watchdog_interval=0.02,
    )
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: ticks >= 5)
    await asyncio.sleep(0.3)  # well past 2 x stale_after: still up
    stop.set()
    assert await task == EXIT_OK


async def test_feed_stall_outside_bootstrap_exits_nonzero() -> None:
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])

    async def service(ctx: JobContext) -> None:
        health.feed_started("shelter_sh001")
        health.feed_lag("shelter_sh001", 12)
        now[0] += 301_000
        while not ctx.stop.is_set():
            ctx.beat()
            await ctx.sleep(0.01)

    runner = JobRunner(
        [Job("feeds", run=service)],
        settings=RuntimeSettings(feed_stall_seconds=300),
        health=health,
        watchdog_interval=0.02,
    )
    assert await asyncio.wait_for(runner.run(asyncio.Event()), 2) == EXIT_UNHEALTHY


async def test_feed_stall_is_ignored_during_bootstrap() -> None:
    now = [1_000_000]
    health = HealthState(clock_ms=lambda: now[0])
    health.feed_started("registry")
    health.feed_lag("registry", 3)
    now[0] += 301_000
    runner = JobRunner(
        [Job("x", run=_noop, period=1)],
        settings=RuntimeSettings(feed_stall_seconds=300),
        health=health,
    )
    with health.bootstrapping():
        runner.check()
    assert runner.exit_code == EXIT_OK
    # the scan restarts every feed's stall clock when it ends
    assert health.stalled_feeds(300) == []


async def _noop(_ctx: JobContext) -> None:
    return None


# ------------------------------------------------------------------ FR-2.4 / AC-2.3 / AC-2.6


async def test_bootstrap_does_not_block_other_jobs_but_feeds_wait_for_it() -> None:
    release = asyncio.Event()
    events: list[str] = []
    counts = {"inbound": 0, "role-grants": 0}

    async def bootstrap(_ctx: JobContext) -> None:
        events.append("bootstrap:start")
        await release.wait()
        events.append("bootstrap:end")

    def counting(name: str):
        async def tick(_ctx: JobContext) -> None:
            counts[name] += 1

        return tick

    async def feeds(_ctx: JobContext) -> None:
        events.append("feeds:tick")

    stop = asyncio.Event()
    runner = _runner(
        [
            Job("bootstrap", run=bootstrap, once=True),
            Job("projection-feeds", run=feeds, period=30, after="bootstrap"),
            Job("inbound", run=counting("inbound"), period=0.01),
            Job("retention", run=counting("role-grants"), period=0.01),
        ]
    )
    task = asyncio.create_task(runner.run(stop))
    # A re-projection (PROJECTION_VERSION bump) is running: inbound and role grants go on.
    await _until(lambda: counts["inbound"] >= 3 and counts["role-grants"] >= 3)
    assert events == ["bootstrap:start"]
    assert not runner.is_running("projection-feeds")
    release.set()
    await _until(lambda: "feeds:tick" in events)
    stop.set()
    await task
    assert events[:3] == ["bootstrap:start", "bootstrap:end", "feeds:tick"]


async def test_failed_bootstrap_is_retried_and_dependents_keep_waiting(
    monkeypatch,
) -> None:
    monkeypatch.setattr("worker.runtime.runner._RESTART_DELAY_SECONDS", 0.01)
    attempts = 0
    fed = asyncio.Event()

    async def bootstrap(_ctx: JobContext) -> None:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise RuntimeError("couch down")

    async def feeds(_ctx: JobContext) -> None:
        fed.set()

    stop = asyncio.Event()
    runner = _runner(
        [
            Job("bootstrap", run=bootstrap, once=True),
            Job("feeds", run=feeds, period=30, after="bootstrap"),
        ]
    )
    task = asyncio.create_task(runner.run(stop))
    await asyncio.wait_for(fed.wait(), 2)
    stop.set()
    await task
    assert attempts == 3


async def test_bootstrap_that_keeps_failing_exits_nonzero(monkeypatch, caplog) -> None:
    """Review B2: a bootstrap that never finishes must not leave the worker healthy while
    the feeds wait forever — after ``max_attempts`` crashes in a row the runner exits 1."""
    monkeypatch.setattr("worker.runtime.runner._RESTART_DELAY_SECONDS", 0.01)
    attempts = 0
    fed = False

    async def bootstrap(_ctx: JobContext) -> None:
        nonlocal attempts
        attempts += 1
        raise RuntimeError("projector bug")

    async def feeds(_ctx: JobContext) -> None:
        nonlocal fed
        fed = True

    runner = _runner(
        [
            Job("bootstrap", run=bootstrap, once=True, max_attempts=3),
            Job("feeds", run=feeds, period=30, after="bootstrap"),
        ]
    )
    code = await asyncio.wait_for(runner.run(asyncio.Event()), 2)
    assert code == EXIT_UNHEALTHY
    assert attempts == 3
    assert not fed
    assert "failed 3 times in a row" in caplog.text


async def test_a_crash_below_max_attempts_is_still_retried(monkeypatch) -> None:
    monkeypatch.setattr("worker.runtime.runner._RESTART_DELAY_SECONDS", 0.01)
    attempts = 0
    fed = asyncio.Event()

    async def bootstrap(_ctx: JobContext) -> None:
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise RuntimeError("couch down")

    async def feeds(_ctx: JobContext) -> None:
        fed.set()

    stop = asyncio.Event()
    runner = _runner(
        [
            Job("bootstrap", run=bootstrap, once=True, max_attempts=3),
            Job("feeds", run=feeds, period=30, after="bootstrap"),
        ]
    )
    task = asyncio.create_task(runner.run(stop))
    await asyncio.wait_for(fed.wait(), 2)
    stop.set()
    assert await task == EXIT_OK
    assert attempts == 3


# ------------------------------------------------------------------ beat() (review B1)


async def test_beat_inside_a_long_tick_keeps_the_watchdog_away() -> None:
    """A pass far longer than ``stale_after`` that calls ``beat()`` per unit of work is
    progress, not a hang: it is neither restarted nor allowed to fail the runner."""
    starts = 0
    done = asyncio.Event()

    async def slow_pass(_ctx: JobContext) -> None:
        nonlocal starts
        starts += 1
        for _ in range(25):  # 25 x 0.02 s = 0.5 s, five times stale_after
            await asyncio.sleep(0.02)
            beat()  # deep inside the pass: no ctx in reach
        done.set()

    stop = asyncio.Event()
    runner = _runner(
        [Job("inbound", run=slow_pass, period=30, stale_after=0.1)],
        watchdog_interval=0.01,
    )
    task = asyncio.create_task(runner.run(stop))
    await asyncio.wait_for(done.wait(), 2)
    stop.set()
    assert await task == EXIT_OK
    assert starts == 1


async def test_beat_counts_only_for_the_job_that_calls_it() -> None:
    """``beat()`` is bound per job task: a busy job cannot keep a hung one alive."""
    busy_starts = 0

    async def busy(ctx: JobContext) -> None:
        nonlocal busy_starts
        busy_starts += 1
        while not ctx.stop.is_set():
            beat()
            await asyncio.sleep(0.01)

    async def hung(_ctx: JobContext) -> None:
        await asyncio.sleep(3600)

    runner = _runner(
        [
            Job("busy", run=busy, stale_after=0.1),
            Job("hung", run=hung, stale_after=0.1),
        ],
        watchdog_interval=0.02,
    )
    code = await asyncio.wait_for(runner.run(asyncio.Event()), 3)
    assert code == EXIT_UNHEALTHY  # "hung" was restarted, stayed silent, failed the run
    assert busy_starts == 1  # never restarted


def test_beat_outside_a_runner_job_is_a_no_op() -> None:
    beat()  # tools and tests call drain code directly: must not raise


# ------------------------------------------------------------------ health files


async def test_success_only_job_writes_heartbeat_only_after_success(tmp_path) -> None:
    results = [False, False, True]
    done = asyncio.Event()

    async def tick(_ctx: JobContext) -> bool:
        ok = results.pop(0) if results else True
        if not results:
            done.set()
        return ok

    stop = asyncio.Event()
    runner = _runner(
        [
            Job(
                "print-housekeeping",
                run=tick,
                period=0.01,
                healthy_on_success_only=True,
            )
        ],
        tmp_path,
    )
    task = asyncio.create_task(runner.run(stop))
    await _until(lambda: len(results) == 2)  # one failed tick
    assert not (tmp_path / job_file("print-housekeeping")).exists()
    await done.wait()
    await _until(lambda: (tmp_path / job_file("print-housekeeping")).exists())
    stop.set()
    await task


async def test_manifest_lists_jobs_with_their_thresholds(tmp_path) -> None:
    stop = asyncio.Event()
    stop.set()
    runner = JobRunner(
        [
            Job("bootstrap", run=_noop, once=True),
            Job("inbound", run=_noop, period=3),
            Job("retention", run=_noop, period=300),
        ],
        settings=RuntimeSettings(),
        health=HealthState(str(tmp_path)),
    )
    await runner.run(stop)
    manifest = json.loads((tmp_path / MANIFEST_FILE).read_text())
    assert manifest["jobs"] == {
        "bootstrap": None,  # one-shot: not judged
        "inbound": 60_000,  # max(60 s, 3 x 3 s)
        "retention": 900_000,  # 3 x 300 s
    }
    assert manifest["feed_stall_ms"] == 300_000


async def test_runner_with_no_jobs_shuts_down_cleanly() -> None:
    """jobs-worker with no token set runs JobRunner([]); asyncio.wait({}) would raise."""
    stop = asyncio.Event()
    task = asyncio.create_task(_runner([]).run(stop))
    await asyncio.sleep(0.01)
    stop.set()
    assert await asyncio.wait_for(task, 2) == EXIT_OK


def test_non_finite_float_settings_fall_back_to_defaults() -> None:
    tuned = load_runtime_settings(
        {
            "WORKER_FEED_STALL_SECONDS": "inf",
            "WORKER_HEARTBEAT_STALE_MIN_SECONDS": "nan",
        }
    )
    defaults = load_runtime_settings({})
    assert tuned.feed_stall_seconds == defaults.feed_stall_seconds
    assert tuned.heartbeat_stale_min_seconds == defaults.heartbeat_stale_min_seconds


def test_defaults_and_env_overrides() -> None:
    defaults = load_runtime_settings({})
    assert defaults.health_dir == "/tmp/worker-health"
    assert defaults.stale_after(3) == 60
    assert defaults.stale_after(300) == 900
    assert defaults.feed_stall_seconds == 300
    assert defaults.checkpoint_batch_changes == 100
    assert defaults.checkpoint_batch_seconds == 5
    tuned = load_runtime_settings(
        {
            "WORKER_HEALTH_DIR": "/x",
            "WORKER_FEED_STALL_SECONDS": "120",
            "WORKER_CHECKPOINT_BATCH_CHANGES": "10",
            "WORKER_CHECKPOINT_BATCH_SECONDS": "bad",
            "WORKER_HEARTBEAT_STALE_MIN_SECONDS": "30",
        }
    )
    assert tuned.health_dir == "/x"
    assert tuned.feed_stall_seconds == 120
    assert tuned.checkpoint_batch_changes == 10
    assert tuned.checkpoint_batch_seconds == 5
    assert tuned.stale_after(3) == 30


def test_max_attempts_below_one_is_rejected() -> None:
    with pytest.raises(ValueError, match="max_attempts"):
        JobRunner([Job("b", run=_noop, once=True, max_attempts=0)])


@pytest.mark.parametrize("field", ["period", "stale_after"])
@pytest.mark.parametrize("value", [0, -1, float("nan")])
def test_non_positive_durations_are_rejected(field: str, value: float) -> None:
    with pytest.raises(ValueError, match=field):
        JobRunner([Job("a", run=_noop, **{field: value})])


def test_invalid_job_graphs_are_rejected() -> None:
    with pytest.raises(ValueError, match="duplicate"):
        JobRunner([Job("a", run=_noop, period=1), Job("a", run=_noop, period=1)])
    with pytest.raises(ValueError, match="once job"):
        JobRunner(
            [Job("a", run=_noop, period=1), Job("b", run=_noop, period=1, after="a")]
        )
