"""jobs-worker (CR-270 phase 5): import-shelter / shelter-close HTTP jobs, job list, AC-5.2."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path

import httpx
import pytest

from worker.jobs import import_shelter, shelter_close
from worker.jobs.internal_route import internal_route_job, post_next
from worker.jobs.main import build_jobs
from worker.runtime import HealthState, JobContext, JobRunner, RuntimeSettings
from worker.runtime.health import job_file
from worker.runtime.healthcheck import check

TOKEN = "s3cret-token-value"
ALL_TOKENS = {
    "SHELTER_IMPORT_WORKER_TOKEN": TOKEN,
    "SHELTER_CLOSE_WORKER_TOKEN": TOKEN,
    "PRINT_HOUSEKEEPING_TOKEN": TOKEN,
}


def _client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def _ctx(stop: asyncio.Event | None = None, beats: list[int] | None = None):
    return JobContext(
        name="t",
        stop=stop or asyncio.Event(),
        beat=lambda: beats.append(1) if beats is not None else None,
    )


def _import_route(**env: str):
    route = import_shelter.load_route(
        {"SHELTER_IMPORT_WORKER_TOKEN": TOKEN, "SHELTER_IMPORT_WORKER_ID": "w1", **env}
    )
    assert route is not None
    return route


def _close_route(**env: str):
    full = {"SHELTER_CLOSE_WORKER_TOKEN": TOKEN, "SHELTER_CLOSE_WORKER_ID": "w2", **env}
    route = shelter_close.load_route(full, shelter_close.parse_timings(full))
    assert route is not None
    return route


# ------------------------------------------------------------------ request shape


async def test_import_posts_route_with_bearer_and_worker_id() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"itemId": "i1", "jobId": "j1"})

    route = _import_route(SHELTER_IMPORT_WORKER_URL="http://frontend:3000/")
    async with _client(handler) as client:
        assert await post_next(client, route) is True

    (request,) = seen
    assert request.method == "POST"
    assert (
        str(request.url)
        == "http://frontend:3000/api/internal/shelter-import/worker/next"
    )
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    assert request.headers["x-shelter-import-worker-id"] == "w1"
    assert request.content == b""


async def test_close_posts_route_with_bearer_and_worker_id() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(204)

    route = _close_route(SHELTER_CLOSE_WORKER_URL="http://frontend:3000")
    async with _client(handler) as client:
        assert await post_next(client, route) is False

    (request,) = seen
    assert (
        str(request.url)
        == "http://frontend:3000/api/internal/shelter-close/worker/next"
    )
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    assert request.headers["x-shelter-close-worker-id"] == "w2"


def test_defaults_match_the_node_workers() -> None:
    imp = import_shelter.load_route({"SHELTER_IMPORT_WORKER_TOKEN": TOKEN})
    assert imp is not None
    assert imp.endpoint.startswith("http://frontend:3000/")
    assert imp.timeout_seconds == 120
    assert imp.worker_id.startswith("import-worker-")
    assert import_shelter.poll_seconds({}) == 3
    assert import_shelter.poll_seconds({"SHELTER_IMPORT_WORKER_POLL_MS": "500"}) == 3
    assert import_shelter.poll_seconds({"SHELTER_IMPORT_WORKER_POLL_MS": "5000"}) == 5
    assert _import_route(SHELTER_IMPORT_WORKER_TIMEOUT_MS="5000").timeout_seconds == 120

    close = shelter_close.load_route(
        {"SHELTER_CLOSE_WORKER_TOKEN": TOKEN}, shelter_close.parse_timings({})
    )
    assert close is not None
    assert close.endpoint.startswith("http://host.docker.internal:5173/")
    assert close.timeout_seconds == 30
    assert close.worker_id.startswith("shelter-close-worker-")
    assert TOKEN not in repr(close)


# ------------------------------------------------------------------ failures


@pytest.mark.parametrize("status", [401, 500, 503])
async def test_non_2xx_fails_and_logs_status_only(
    status: int, caplog: pytest.LogCaptureFixture
) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, text=f"body-with-{TOKEN}")

    with caplog.at_level(logging.WARNING):
        async with _client(handler) as client:
            assert await post_next(client, _import_route()) is None
            assert await post_next(client, _close_route()) is None

    assert str(status) in caplog.text
    assert TOKEN not in caplog.text
    assert "body-with" not in caplog.text


@pytest.mark.parametrize(
    "error", [httpx.ConnectError("boom"), httpx.ReadTimeout("slow")]
)
async def test_timeout_or_connection_error_fails_without_raising(
    error: httpx.HTTPError, caplog: pytest.LogCaptureFixture
) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        raise error

    with caplog.at_level(logging.WARNING):
        async with _client(handler) as client:
            assert await post_next(client, _close_route()) is None

    assert type(error).__name__ in caplog.text
    assert TOKEN not in caplog.text


async def test_request_uses_the_configured_timeout() -> None:
    seen: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.extensions["timeout"])
        return httpx.Response(204)

    async with _client(handler) as client:
        await post_next(client, _import_route(SHELTER_IMPORT_WORKER_TIMEOUT_MS="15000"))

    assert seen[0]["read"] == 15


# ------------------------------------------------------------------ ticks


async def test_close_tick_drains_until_204_and_beats_between_chunks() -> None:
    answers = [200, 200, 204]
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(answers.pop(0), json={"jobId": "j"})

    job = internal_route_job(
        "shelter-close",
        _close_route(),
        period=30,
        drain=True,
        client_factory=lambda: _client(handler),
    )
    beats: list[int] = []
    assert await job.run(_ctx(beats=beats)) is True
    assert calls == 3
    assert len(beats) == 2
    assert job.on_stop is not None
    await job.on_stop()


async def test_close_tick_stops_draining_on_shutdown() -> None:
    stop = asyncio.Event()
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        stop.set()
        return httpx.Response(200)

    job = internal_route_job(
        "shelter-close",
        _close_route(),
        period=30,
        drain=True,
        client_factory=lambda: _client(handler),
    )
    assert await job.run(_ctx(stop)) is True
    assert calls == 1


async def test_import_tick_makes_one_call_and_failure_fails_the_tick() -> None:
    answers = [200, 500]
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(answers.pop(0))

    job = internal_route_job(
        "import-shelter",
        _import_route(),
        period=3,
        drain=False,
        client_factory=lambda: _client(handler),
    )
    assert await job.run(_ctx()) is True
    assert calls == 1
    assert await job.run(_ctx()) is False


# ------------------------------------------------------------------ config


def test_missing_token_leaves_the_job_out() -> None:
    assert import_shelter.import_shelter_job({}) is None
    assert shelter_close.shelter_close_job({"SHELTER_CLOSE_WORKER_TOKEN": ""}) is None


@pytest.mark.parametrize(
    ("env", "message"),
    [
        ({"SHELTER_CLOSE_WORKER_TIMEOUT_MS": "abc"}, "must be a positive number"),
        ({"SHELTER_CLOSE_LEASE_MS": "-1"}, "must be a positive number"),
        ({"SHELTER_CLOSE_CHUNK_BUDGET_MS": "40000"}, "invalid timing config"),
    ],
)
def test_close_timing_validation(env: dict[str, str], message: str) -> None:
    with pytest.raises(shelter_close.ShelterCloseConfigError, match=message):
        shelter_close.parse_timings(env)


async def test_invalid_close_config_keeps_a_failing_job_for_the_healthcheck(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.ERROR):
        job = shelter_close.shelter_close_job(
            {"SHELTER_CLOSE_WORKER_TOKEN": TOKEN, "SHELTER_CLOSE_LEASE_MS": "1000"}
        )
    assert job is not None
    assert job.healthy_on_success_only
    assert await job.run(_ctx()) is False
    assert "SHELTER_CLOSE_LEASE_MS" in caplog.text


# ------------------------------------------------------------------ job list


def test_jobs_worker_runs_three_periodic_jobs_and_no_edge_users_copy() -> None:
    jobs = build_jobs(
        {
            **ALL_TOKENS,
            "SHELTER_IMPORT_WORKER_POLL_MS": "3000",
            "SHELTER_CLOSE_WORKER_POLL_MS": "30000",
        }
    )
    by_name = {job.name: job for job in jobs}
    assert set(by_name) == {"import-shelter", "shelter-close", "print-housekeeping"}
    assert "edge-users-copy" not in by_name
    assert all(job.kind == "periodic" for job in jobs)
    assert all(job.healthy_on_success_only for job in jobs)
    assert all(not job.log_traceback for job in jobs)
    assert by_name["import-shelter"].period == 3
    assert by_name["shelter-close"].period == 30
    # never below one request in flight + a period, never below 120 s
    assert by_name["import-shelter"].stale_after == 123
    assert by_name["shelter-close"].stale_after == 120


def test_jobs_without_a_token_are_left_out() -> None:
    assert build_jobs({}) == []
    assert [j.name for j in build_jobs({"PRINT_HOUSEKEEPING_TOKEN": TOKEN})] == [
        "print-housekeeping"
    ]


# ------------------------------------------------------------------ AC-5.2


def test_stale_job_heartbeat_makes_the_jobs_worker_unhealthy(tmp_path: Path) -> None:
    """AC-5.2: any one job's heartbeat older than its threshold → probe unhealthy."""
    now = [1_700_000_000_000]
    jobs = build_jobs(ALL_TOKENS)
    runner = JobRunner(
        jobs,
        settings=RuntimeSettings(health_dir=str(tmp_path)),
        health=HealthState(str(tmp_path), clock_ms=lambda: now[0]),
    )
    state = runner.health
    state.reset(
        jobs={job.name: job.stale_after for job in jobs}, feed_stall_seconds=300
    )
    for job in jobs:
        state.job_beat(job.name)
    assert check(tmp_path, now=now[0], boot_marker=lambda: None) == []

    now[0] += 100_000
    state.job_beat("import-shelter")
    state.job_beat("print-housekeeping")
    now[0] += 21_000  # shelter-close: 121 s since its last success (limit 120 s)
    problems = check(tmp_path, now=now[0], boot_marker=lambda: None)
    assert problems == ["job shelter-close: heartbeat 121s old"]
    assert (tmp_path / job_file("shelter-close")).exists()
