"""Deploy flags and the module registry: what a process serves, and what the rest answers."""

from __future__ import annotations

import json
import logging
import os
import re
import socket
import subprocess
import sys
import time
from collections.abc import Iterator
from itertools import product
from pathlib import Path

import httpx
import pytest
from asgi_lifespan import LifespanManager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from httpx import ASGITransport, AsyncClient

from apiapp import run
from apiapp.core.config import Settings
from apiapp.core.modules import (
    GROUP_DEFAULTS,
    MODULES,
    PROFILES,
    ROLES,
    DeployFlags,
    FlagError,
    Module,
    check_registered,
    resolve_flags,
)
from apiapp.core.router import _discover_routers, init_routers
from apiapp.run import create_app
from apiapp.utils.logging import hide_query_strings

BACKEND_DIR = Path(__file__).parent.parent
# Also read by the Vitest of the Node side: both parse MODULE_ROUTES and must agree.
ROUTES_CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "module_routes_cases.json").read_text()
)
METHODS = ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")


def make_settings(**overrides: str) -> Settings:
    """Settings with every flag explicit, so the developer's own environment cannot leak in."""
    flags = {"API_ROLE": "", "DEPLOY_PROFILE": "", "MODULES_OFF": "", "MODULE_ROUTES": ""}
    return Settings(**{"APP_ENV": "test", **flags, **overrides})


def module_paths() -> dict[str, set[str]]:
    paths: dict[str, set[str]] = {}
    for name, router in _discover_routers():
        paths.setdefault(name, set()).update(route.path for route in router.routes)
    return paths


def routed_app(settings: Settings) -> FastAPI:
    """The app with its routers, without running the lifespan (so without MongoDB)."""
    app = create_app(settings)
    init_routers(app, settings, app.state.flags)
    return app


def app_client(app: FastAPI) -> AsyncClient:
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    return AsyncClient(transport=transport, base_url="http://test")


def concrete(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "x", path)


def error_code(path: str, body: dict) -> str | None:
    """The error code, read from the envelope that `http_error.py` documents for this path."""
    if path.startswith(("/external/v1", "/api/v1/")):
        return body["error"]["code"]
    if path.startswith("/external"):
        assert body["status"] == 403
        return body.get("code")
    detail = body["errors"][0]
    return detail["error"]["code"] if isinstance(detail, dict) else None


# --- flags ---------------------------------------------------------------------------------


def test_outside_production_empty_flags_mean_public_central() -> None:
    flags = resolve_flags(make_settings())

    assert (flags.role, flags.profile) == ("public", "central")
    assert flags.modules_off == frozenset()
    assert flags.routes == GROUP_DEFAULTS


@pytest.mark.parametrize(
    ("overrides", "named"),
    [
        ({"API_ROLE": ""}, ["API_ROLE", "public", "staff"]),
        ({"API_ROLE": "admin"}, ["API_ROLE", "'admin'", "public", "staff"]),
        ({"DEPLOY_PROFILE": ""}, ["DEPLOY_PROFILE", "central", "edge"]),
        ({"DEPLOY_PROFILE": "Edge"}, ["DEPLOY_PROFILE", "'Edge'", "central", "edge"]),
    ],
)
def test_production_refuses_empty_or_unknown_role_and_profile(
    overrides: dict[str, str], named: list[str]
) -> None:
    valid = {"APP_ENV": "prod", "API_ROLE": "staff", "DEPLOY_PROFILE": "central"}
    assert resolve_flags(make_settings(**valid)).role == "staff"

    with pytest.raises(FlagError) as error:
        create_app(make_settings(**{**valid, **overrides}))

    for text in named:
        assert text in str(error.value)


@pytest.mark.parametrize("app_env", ["prod", "dev", "test"])
@pytest.mark.parametrize(
    ("overrides", "named"),
    [
        ({"API_ROLE": "public", "DEPLOY_PROFILE": "edge"}, ["API_ROLE", "DEPLOY_PROFILE"]),
        ({"MODULES_OFF": "shelter,shelters"}, ["MODULES_OFF", "shelters", "volunteers"]),
        ({"MODULE_ROUTES": "nope=legacy"}, ["MODULE_ROUTES", "'nope'", "couch", "incidents"]),
        ({"MODULE_ROUTES": "couch=node"}, ["MODULE_ROUTES", "'node'", "fastapi", "legacy"]),
        ({"MODULE_ROUTES": "couch"}, ["MODULE_ROUTES", "fastapi", "legacy"]),
        ({"MODULE_ROUTES": "couch=legacy,couch=fastapi"}, ["MODULE_ROUTES", "more than once"]),
    ],
)
def test_bad_flags_are_refused_everywhere(
    app_env: str, overrides: dict[str, str], named: list[str]
) -> None:
    valid = {"APP_ENV": app_env, "API_ROLE": "staff", "DEPLOY_PROFILE": "central"}

    with pytest.raises(FlagError) as error:
        resolve_flags(make_settings(**{**valid, **overrides}))

    for text in named:
        assert text in str(error.value)


def test_lists_allow_spaces_and_trailing_commas() -> None:
    flags = resolve_flags(
        make_settings(MODULES_OFF=" shelter , volunteers,", MODULE_ROUTES=" couch = fastapi ,")
    )

    assert flags.modules_off == {"shelter", "volunteers"}
    assert flags.routes == {**GROUP_DEFAULTS, "couch": "fastapi"}


def test_module_routes_means_the_same_as_in_node() -> None:
    assert GROUP_DEFAULTS == ROUTES_CASES["defaults"]
    for case in ROUTES_CASES["valid"]:
        routes = resolve_flags(make_settings(MODULE_ROUTES=case["value"])).routes
        assert routes == {**GROUP_DEFAULTS, **case["routes"]}, case["value"]
    for value in ROUTES_CASES["invalid"]:
        with pytest.raises(FlagError, match="MODULE_ROUTES"):
            resolve_flags(make_settings(MODULE_ROUTES=value))


def test_only_couch_has_moved_to_fastapi() -> None:
    moved = {group for group, route in GROUP_DEFAULTS.items() if route == "fastapi"}
    assert moved == {"couch"}


# --- registry ------------------------------------------------------------------------------


def test_registry_matches_the_modules_on_disk() -> None:
    names = [module.name for module in MODULES]
    on_disk = {path.parent.name for path in run.MODULES_DIR.glob("*/router.py")}

    assert len(names) == len(set(names))
    assert set(names) == on_disk
    assert {module.group for module in MODULES} <= {None, *GROUP_DEFAULTS}


def test_every_path_is_under_a_prefix_of_its_module() -> None:
    prefixes = {module.name: module.prefixes for module in MODULES}

    for name, paths in module_paths().items():
        for path in paths:
            assert any(path == p or path.startswith(f"{p}/") for p in prefixes[name]), path


def test_unregistered_module_stops_startup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "helpers").mkdir()  # no router.py: nothing to register
    check_registered(tmp_path)

    (tmp_path / "surprise").mkdir()
    (tmp_path / "surprise" / "router.py").touch()
    monkeypatch.setattr(run, "MODULES_DIR", tmp_path)

    with pytest.raises(FlagError, match="surprise"):
        create_app(make_settings())


# --- what each role and profile serves -----------------------------------------------------


@pytest.mark.parametrize(("role", "profile"), list(product(ROLES, PROFILES)))
async def test_modules_served_by_role_and_profile(role: str, profile: str) -> None:
    settings = make_settings(API_ROLE=role, DEPLOY_PROFILE=profile)
    if (role, profile) == ("public", "edge"):
        with pytest.raises(FlagError):
            create_app(settings)
        return

    # Spelled out instead of read from the registry: the CouchDB gateway and the module status are
    # staff, health is both, and every other module of today is public, on central.
    all_paths = module_paths()
    staff = {"health", "couch_gateway", "module_status"}
    served = set(all_paths) - {"couch_gateway", "module_status"} if role == "public" else staff
    app = routed_app(settings)

    # The gateway forwards what CouchDB answers, so it has no schema of its own.
    documented = served - {"couch_gateway"}
    assert set(app.openapi()["paths"]) == set().union(*(all_paths[name] for name in documented))

    disabled = set().union(*(paths for name, paths in all_paths.items() if name not in served))
    assert ("/api/couch" in disabled) == (role == "public")
    assert ("/api/v1/modules" in disabled) == (role == "public")
    assert ("/public/v1/shelters" in disabled) == (role == "staff")
    async with app_client(app) as client:
        assert (await client.get("/v1/health")).json() == {"status": "ok"}
        for path in map(concrete, disabled):
            for method in METHODS:
                response = await client.request(method, path)
                assert response.status_code == 403, f"{method} {path}"
                if method != "HEAD":
                    assert error_code(path, response.json()) == "MODULE_DISABLED"
        assert (await client.get("/no/such/path")).status_code == 404


async def test_modules_off_leaves_neighbours_on_the_same_prefix_alone() -> None:
    """`thirdparty_*` share `/external`, and `volunteers` sits at `/public/v1`."""
    off = {"thirdparty_summary", "volunteers"}
    app = routed_app(make_settings(MODULES_OFF=",".join(off)))

    async with app_client(app) as client:
        for name, paths in module_paths().items():
            for path in map(concrete, paths):
                if name not in off and not path.startswith(("/external", "/public/v1")):
                    continue
                # An unknown method reaches no handler: 405 from an enabled path.
                response = await client.request("PROPFIND", path)
                expected = 403 if name in off else 405
                assert response.status_code == expected, f"{name} {path}"

        summary = await client.get("/external/summary")
        assert summary.json() == {
            "status": 403,
            "code": "MODULE_DISABLED",
            "message": "This module is not enabled on this server",
        }
        # Enabled neighbours still run their own authentication.
        assert (await client.get("/external/locations")).status_code == 401
        assert (await client.get("/public/v1/shelters")).status_code == 401


@pytest.fixture
def stock_package(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    """Two modules under `/api`; the registry entry in the test makes `stock` edge read-only."""
    name = "registry_readonly_pkg"
    for module, path in (("stock", "/stock/{item}"), ("tickets", "/tickets/{item}")):
        directory = tmp_path / name / module
        directory.mkdir(parents=True)
        (directory / "__init__.py").touch()
        (directory / "router.py").write_text(
            "from fastapi import APIRouter\n"
            'router = APIRouter(prefix="/api")\n'
            f'@router.get("{path}")\n'
            "async def read(item: str): return {}\n"
            f'@router.post("{path}")\n'
            "async def write(item: str, body: dict): return {}\n"
        )
    (tmp_path / name / "__init__.py").touch()
    monkeypatch.syspath_prepend(str(tmp_path))
    yield name
    for loaded in [key for key in sys.modules if key.split(".")[0] == name]:
        del sys.modules[loaded]


@pytest.mark.parametrize(("profile", "write_status"), [("edge", 403), ("central", 200)])
async def test_edge_readonly_module_rejects_writes_on_edge_only(
    stock_package: str, profile: str, write_status: int
) -> None:
    staff, everywhere = frozenset({"staff"}), frozenset(PROFILES)
    modules = (
        Module("stock", staff, ("/api/stock",), everywhere, edge_readonly=True),
        Module("tickets", staff, ("/api/tickets",), everywhere),
    )
    settings = make_settings(API_ROLE="staff", DEPLOY_PROFILE=profile)
    app = create_app(settings)
    init_routers(app, settings, DeployFlags("staff", profile), modules, stock_package)

    async with app_client(app) as client:
        assert (await client.get("/api/stock/1")).status_code == 200
        assert (await client.post("/api/tickets/1", json={})).status_code == 200
        write = await client.post("/api/stock/1", json={})
        # Refused before the body is validated.
        invalid = await client.post("/api/stock/1", json=[])

    assert write.status_code == write_status
    assert invalid.status_code == (403 if write_status == 403 else 422)
    if write_status == 403:
        assert error_code("/api/stock/1", write.json()) == "MODULE_READ_ONLY"


# --- role staff ----------------------------------------------------------------------------


@pytest.mark.parametrize(("role", "expected"), [("staff", False), ("public", True)])
def test_only_public_has_cors_and_gzip(role: str, expected: bool) -> None:
    app = create_app(make_settings(API_ROLE=role))

    classes = {middleware.cls for middleware in app.user_middleware}
    assert (CORSMiddleware in classes) is expected
    assert (GZipMiddleware in classes) is expected


async def test_staff_lifespan_never_opens_mongodb(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail(*_: object) -> None:
        raise AssertionError("role staff must not touch MongoDB")

    monkeypatch.setattr(run, "init_beanie", fail)
    monkeypatch.setattr(run, "close_beanie", fail)
    app = create_app(make_settings(API_ROLE="staff", DATABASE_URI=""))

    async with LifespanManager(app), app_client(app) as client:
        assert (await client.get("/v1/health")).status_code == 200


def test_query_strings_are_hidden_only_when_asked(caplog: pytest.LogCaptureFixture) -> None:
    access = logging.getLogger("uvicorn.access")
    args = ("127.0.0.1:1", "GET", "/api/x?name=secret", "1.1", 200)
    monitored = '%s - "%s %s HTTP/%s" %d'

    access.addHandler(caplog.handler)
    try:
        with caplog.at_level(logging.INFO, logger="uvicorn.access"):
            hide_query_strings(True)
            access.info(monitored, *args)
            hide_query_strings(False)
            access.info(monitored, *args)
    finally:
        hide_query_strings(False)
        access.removeHandler(caplog.handler)

    messages = [record.getMessage() for record in caplog.records if record.name == access.name]
    assert messages[0] == '127.0.0.1:1 - "GET /api/x HTTP/1.1" 200'
    assert "/api/x?name=secret" in messages[-1]


def test_staff_boots_in_a_fresh_process_without_mongodb() -> None:
    """A real server: a new interpreter has no Beanie models initialised by other tests."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = {
        **os.environ,
        "APP_ENV": "prod",
        "API_ROLE": "staff",
        "DEPLOY_PROFILE": "edge",
        "MODULES_OFF": "",
        "MODULE_ROUTES": "",
        "DATABASE_URI": "mongodb://127.0.0.1:1/unreachable",
    }
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "apiapp.main:app", "--port", str(port)],
        cwd=BACKEND_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}") as client:
            deadline = time.monotonic() + 30
            while True:
                try:
                    health = client.get("/v1/health", params={"name": "secretvalue"})
                    break
                except httpx.TransportError:
                    if server.poll() is not None or time.monotonic() > deadline:
                        raise
                    time.sleep(0.1)
            shelters = client.get("/public/v1/shelters", params={"name": "secretvalue"})
    finally:
        server.terminate()
        log, _ = server.communicate(timeout=15)

    assert health.status_code == 200, log
    assert shelters.status_code == 403
    assert error_code("/public/v1/shelters", shelters.json()) == "MODULE_DISABLED"
    assert "GET /v1/health" in log
    assert "GET /public/v1/shelters" in log
    assert "secretvalue" not in log
