"""``JobRunner`` — one supervised asyncio loop per job (CR-270 FR-2.1 – FR-2.3b).

Ported from ``jobs/runner.py`` on ``feat/1479-jobs-worker`` and generalised so ``sync-worker``
and ``jobs-worker`` (phase 5, #1641) share it.

Usage::

    from worker.runtime import Job, JobRunner, load_runtime_settings, run_until_signal

    async def tick(ctx: JobContext) -> bool | None: ...      # one pass; False = failed

    jobs = [
        Job("bootstrap", run=bootstrap, once=True),            # runs to completion once
        Job("feeds", run=tick_feeds, period=30, after="bootstrap", on_stop=close_feeds),
        Job("inbound-x", run=tick, period=3),
        Job("print-housekeeping", run=post, period=30, healthy_on_success_only=True),
    ]
    exit_code = await run_until_signal(JobRunner(jobs, settings=load_runtime_settings(env)))

Job kinds
    periodic  ``period`` set: ``run(ctx)`` is called once per tick, fixed-period (start to
              start; an overrunning tick is followed immediately by the next, ticks of one
              job never overlap). An exception fails that tick only — logged, loop goes on.
              Returning ``False`` also fails the tick, silently (the job logged it).
    service   ``period`` None: ``run(ctx)`` is long-running and calls ``ctx.beat()`` as it
              makes progress; it should return when ``ctx.stop`` is set.
    once      ``once=True``: ``run(ctx)`` runs to completion one time (e.g. bootstrap).

Liveness from deep inside a job
    ``beat()`` (module function) beats for the job whose task calls it — the runner binds
    it per job task. Long passes call it per row / group / shelter without threading
    ``ctx`` through every helper; outside a runner job it is a no-op.

Supervision
    Every job runs in its own task. A service/once job that raises is restarted after a
    back-off (5 s doubling to 60 s). ``after="<once job>"`` holds a job back until that job
    completed — the runner beats for it while it waits (waiting is not hanging).

Heartbeat + watchdog (FR-2.3b)
    Liveness = a tick completed (any outcome) or ``ctx.beat()``. A watched job silent for
    longer than its ``stale_after`` (default ``max(60 s, 3 × period)``, FR-2.11) is restarted
    — its task is cancelled and started again. Still silent 2 × ``stale_after`` after that
    restart → the runner stops everything and ``run`` returns exit code 1, so Docker's
    ``restart: unless-stopped`` restarts the container (health status alone restarts nothing).
    A ``_changes`` feed stalled beyond ``WORKER_FEED_STALL_SECONDS`` while no bootstrap runs
    has the same effect. ``once`` jobs are not watched unless given ``stale_after``.
    A job with ``max_attempts`` that crashes that many times in a row also exits with
    code 1 — a bootstrap that can never finish must not leave the worker "healthy" while
    it projects nothing.

Health files (FR-2.3a)
    ``run`` resets ``WORKER_HEALTH_DIR`` (see ``runtime.health``) before starting any job and
    writes a heartbeat file per job; ``worker-healthcheck`` reads only those files. With
    ``healthy_on_success_only=True`` the *file* is written only after a successful tick
    (the probe then means "succeeded recently", e.g. print housekeeping's 2xx) while the
    watchdog still sees every completed tick — a downstream outage must not restart-loop
    the whole worker.

Shutdown
    When ``stop`` is set every loop finishes its current tick (``WORKER_SHUTDOWN_GRACE_SECONDS``),
    then remaining tasks are cancelled and each job's ``on_stop`` is awaited (reverse order).
    No task outlives ``run`` (M1).
"""

from __future__ import annotations

import asyncio
import contextlib
import contextvars
import logging
import signal
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field

from worker.runtime.health import HealthState, install_health
from worker.runtime.settings import RuntimeSettings

logger = logging.getLogger(__name__)

EXIT_OK = 0
EXIT_UNHEALTHY = 1

_RESTART_DELAY_SECONDS = 5.0
_MAX_RESTART_DELAY_SECONDS = 60.0

# The beat of the job whose task is running; set by the runner in every job task.
_current_beat: contextvars.ContextVar[Callable[[], None] | None] = (
    contextvars.ContextVar("worker_job_beat", default=None)
)


def beat() -> None:
    """Report progress for the runner job running this code (no-op outside a job).

    Call it per unit of a long pass (row, group, shelter) so the watchdog (FR-2.3b) never
    takes a slow but advancing pass for a hang.
    """
    callback = _current_beat.get()
    if callback is not None:
        callback()


@dataclass
class JobContext:
    """What a job's ``run`` receives."""

    name: str
    stop: asyncio.Event
    beat: Callable[[], None]

    async def sleep(self, seconds: float) -> bool:
        """Sleep up to ``seconds``; True when woken because the runner is stopping."""
        if self.stop.is_set():
            return True
        try:
            await asyncio.wait_for(self.stop.wait(), seconds)
        except TimeoutError:
            return False
        return True


JobFn = Callable[[JobContext], Awaitable[bool | None]]


@dataclass(frozen=True)
class Job:
    name: str
    run: JobFn
    # Seconds between tick starts; None = service (long-running) or once.
    period: float | None = None
    once: bool = False
    # Name of a ``once`` job that must complete before this one starts (FR-2.4).
    after: str | None = None
    # None = derived: max(60 s, 3 × period) for periodic/service jobs, unwatched for once.
    stale_after: float | None = None
    healthy_on_success_only: bool = False
    on_stop: Callable[[], Awaitable[None]] | None = None
    # False logs only the exception type (jobs whose errors may carry tokens or bodies).
    log_traceback: bool = True
    # Crashes in a row before the runner gives up and exits 1; None = retry forever.
    max_attempts: int | None = None

    @property
    def kind(self) -> str:
        if self.once:
            return "once"
        return "periodic" if self.period is not None else "service"


@dataclass
class _JobState:
    job: Job
    stale_after: float | None
    done: asyncio.Event = field(default_factory=asyncio.Event)
    last_alive: float = 0.0
    restarted_without_progress: bool = False
    restart_requested: bool = False
    running: bool = False
    task: asyncio.Task[bool | None] | None = None


class JobRunner:
    def __init__(
        self,
        jobs: Sequence[Job],
        *,
        settings: RuntimeSettings | None = None,
        health: HealthState | None = None,
        clock: Callable[[], float] = time.monotonic,
        watchdog_interval: float | None = None,
    ) -> None:
        self._settings = settings or RuntimeSettings()
        self._health = (
            health if health is not None else HealthState(self._settings.health_dir)
        )
        self._clock = clock
        self._states: dict[str, _JobState] = {}
        for job in jobs:
            if job.name in self._states:
                raise ValueError(f"duplicate job name {job.name!r}")
            if job.once and job.period is not None:
                raise ValueError(f"job {job.name!r}: once jobs take no period")
            if job.max_attempts is not None and job.max_attempts < 1:
                raise ValueError(f"job {job.name!r}: max_attempts must be >= 1")
            if job.period is not None and not job.period > 0:
                raise ValueError(f"job {job.name!r}: period must be > 0")
            if job.stale_after is not None and not job.stale_after > 0:
                raise ValueError(f"job {job.name!r}: stale_after must be > 0")
            self._states[job.name] = _JobState(job=job, stale_after=self._stale(job))
        for job in jobs:
            if job.after is not None:
                dep = self._states.get(job.after)
                if dep is None or not dep.job.once:
                    raise ValueError(
                        f"job {job.name!r}: after={job.after!r} must name a once job"
                    )
        watched = [s.stale_after for s in self._states.values() if s.stale_after]
        self._watchdog_interval = watchdog_interval or min(
            [5.0, *(stale / 4 for stale in watched)]
        )
        self._stop = asyncio.Event()
        self._exit_code = EXIT_OK

    def _stale(self, job: Job) -> float | None:
        if job.stale_after is not None:
            return job.stale_after
        if job.once:
            return None
        return self._settings.stale_after(job.period)

    @property
    def health(self) -> HealthState:
        return self._health

    @property
    def exit_code(self) -> int:
        return self._exit_code

    def is_running(self, name: str) -> bool:
        return self._states[name].running

    # ------------------------------------------------------------------ liveness

    def _alive(self, state: _JobState, *, healthy: bool = True) -> None:
        state.last_alive = self._clock()
        state.restarted_without_progress = False
        if healthy:
            self._health.job_beat(state.job.name)

    def _fail(self, reason: str) -> None:
        logger.error("%s — stopping the worker (exit %d)", reason, EXIT_UNHEALTHY)
        self._exit_code = EXIT_UNHEALTHY
        self._stop.set()

    # ------------------------------------------------------------------ bodies

    def _context(self, state: _JobState) -> JobContext:
        return JobContext(
            name=state.job.name, stop=self._stop, beat=lambda: self._alive(state)
        )

    def _log_failure(self, job: Job, what: str, exc: BaseException) -> None:
        if job.log_traceback:
            logger.error("job %s %s", job.name, what, exc_info=exc)
        else:
            logger.warning("job %s %s: %s", job.name, what, type(exc).__name__)

    async def _tick(self, state: _JobState, ctx: JobContext) -> bool:
        try:
            return await state.job.run(ctx) is not False
        except Exception as exc:  # noqa: BLE001 — one failing tick must not end the loop
            self._log_failure(state.job, "tick failed", exc)
            return False

    async def _periodic(self, state: _JobState, ctx: JobContext) -> None:
        period = state.job.period or 0.0
        while not self._stop.is_set():
            started = self._clock()
            ok = await self._tick(state, ctx)
            self._alive(state, healthy=ok or not state.job.healthy_on_success_only)
            remaining = period - (self._clock() - started)
            if remaining > 0:
                await ctx.sleep(remaining)

    async def _body(self, state: _JobState) -> bool | None:
        ctx = self._context(state)
        # Runs inside the job's own task, so the binding is local to this job.
        _current_beat.set(ctx.beat)
        if state.job.period is not None:
            await self._periodic(state, ctx)
            return None
        return await state.job.run(ctx)

    # ------------------------------------------------------------------ supervision

    async def _wait_for_dependency(self, state: _JobState) -> bool:
        """Beat while the ``after`` job runs; False when stopping first."""
        dep = self._states[state.job.after] if state.job.after else None
        if dep is None or dep.done.is_set():
            return not self._stop.is_set()
        logger.info("job %s waits for %s", state.job.name, dep.job.name)
        while not dep.done.is_set():
            self._alive(state)
            if self._stop.is_set():
                return False
            waiters = {
                asyncio.ensure_future(dep.done.wait()),
                asyncio.ensure_future(self._stop.wait()),
            }
            try:
                await asyncio.wait(
                    waiters,
                    timeout=self._watchdog_interval,
                    return_when=asyncio.FIRST_COMPLETED,
                )
            finally:
                for waiter in waiters:
                    waiter.cancel()
                await asyncio.gather(*waiters, return_exceptions=True)
        return not self._stop.is_set()

    async def _supervise(self, state: _JobState) -> None:
        job = state.job
        if not await self._wait_for_dependency(state):
            return
        delay = _RESTART_DELAY_SECONDS
        crashes = 0
        while not self._stop.is_set():
            state.task = asyncio.create_task(self._body(state), name=f"job-{job.name}")
            state.running = True
            state.last_alive = self._clock()
            try:
                await asyncio.wait({state.task})
            except asyncio.CancelledError:
                state.task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await state.task
                raise
            finally:
                state.running = False
            task = state.task
            if task.cancelled():
                if state.restart_requested:
                    state.restart_requested = False
                    logger.warning("job %s restarted by the watchdog", job.name)
                    continue
                return
            exc = task.exception()
            if exc is None:
                if job.once:
                    logger.info("job %s completed", job.name)
                    state.done.set()
                    self._alive(state)
                    return
                if job.period is None and not self._stop.is_set():
                    logger.warning("service job %s returned — restarting", job.name)
                    delay = _RESTART_DELAY_SECONDS
                    await self._context(state).sleep(delay)
                continue
            crashes += 1
            if job.max_attempts is not None and crashes >= job.max_attempts:
                self._log_failure(job, f"crashed ({crashes}/{job.max_attempts})", exc)
                self._fail(f"job {job.name} failed {crashes} times in a row")
                return
            self._log_failure(job, f"crashed — restart in {delay:g}s", exc)
            if await self._context(state).sleep(delay):
                return
            delay = min(delay * 2, _MAX_RESTART_DELAY_SECONDS)

    def _restart(self, state: _JobState) -> None:
        state.restart_requested = True
        state.restarted_without_progress = True
        state.last_alive = self._clock()
        if state.task is not None:
            state.task.cancel()

    def check(self) -> None:
        """One watchdog round (FR-2.3b). Public so tests can drive it without sleeping."""
        now = self._clock()
        for state in self._states.values():
            if not state.running or state.stale_after is None:
                continue
            idle = now - state.last_alive
            if not state.restarted_without_progress:
                if idle > state.stale_after:
                    logger.warning(
                        "job %s silent for %.0fs (limit %.0fs) — restarting it",
                        state.job.name,
                        idle,
                        state.stale_after,
                    )
                    self._restart(state)
            elif idle > 2 * state.stale_after:
                self._fail(f"job {state.job.name} still silent after a restart")
                return
        if not self._health.is_bootstrapping:
            stalled = self._health.stalled_feeds(self._settings.feed_stall_seconds)
            if stalled:
                self._fail(
                    f"_changes feed stalled > {self._settings.feed_stall_seconds:g}s: "
                    + ", ".join(stalled)
                )

    async def _watchdog(self) -> None:
        while not self._stop.is_set():
            try:
                await asyncio.wait_for(self._stop.wait(), self._watchdog_interval)
            except TimeoutError:
                pass
            if self._stop.is_set():
                return
            try:
                self.check()
            except Exception:
                logger.exception("watchdog round failed")

    # ------------------------------------------------------------------ run

    async def run(self, stop: asyncio.Event | None = None) -> int:
        """Run every job until ``stop`` is set (or the watchdog fails); return the exit code."""
        self._health.reset(
            jobs={name: s.stale_after for name, s in self._states.items()},
            feed_stall_seconds=self._settings.feed_stall_seconds,
        )
        previous = install_health(self._health)
        logger.info(
            "runner: %s",
            ", ".join(
                f"{s.job.name} ({s.job.kind}"
                + (f" every {s.job.period:g}s" if s.job.period else "")
                + (f", after {s.job.after}" if s.job.after else "")
                + ")"
                for s in self._states.values()
            ),
        )
        supervisors = [
            asyncio.create_task(self._supervise(state), name=f"supervise-{name}")
            for name, state in self._states.items()
        ]
        watchdog = asyncio.create_task(self._watchdog(), name="runner-watchdog")
        relay: asyncio.Task[None] | None = None
        if stop is not None:

            async def _relay() -> None:
                await stop.wait()
                self._stop.set()

            relay = asyncio.create_task(_relay(), name="runner-stop")
        try:
            await self._stop.wait()
        finally:
            self._stop.set()
            await self._shutdown(supervisors, [watchdog, *([relay] if relay else [])])
            install_health(previous)
        return self._exit_code

    async def _shutdown(
        self, supervisors: list[asyncio.Task[None]], helpers: list[asyncio.Task[None]]
    ) -> None:
        for helper in helpers:
            helper.cancel()
        # asyncio.wait raises ValueError on an empty set (no job enabled)
        if supervisors:
            _, pending = await asyncio.wait(
                supervisors, timeout=self._settings.shutdown_grace_seconds
            )
            for task in pending:
                task.cancel()
        await asyncio.gather(*supervisors, *helpers, return_exceptions=True)
        for state in reversed(list(self._states.values())):
            if state.job.on_stop is None:
                continue
            try:
                await state.job.on_stop()
            except Exception as exc:  # noqa: BLE001 — every job gets to clean up
                self._log_failure(state.job, "on_stop failed", exc)
        logger.info("runner: stopped (exit %d)", self._exit_code)


async def run_until_signal(runner: JobRunner) -> int:
    """Run ``runner`` until SIGINT/SIGTERM; return its exit code."""
    stop = asyncio.Event()

    def _handle_signal() -> None:
        logger.info("Shutdown requested")
        stop.set()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, _handle_signal)
    return await runner.run(stop)
