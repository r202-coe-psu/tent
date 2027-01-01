"""``GET /api/v1/modules``: what the web app is told about the modules of this deployment."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import pytest
from asgi_lifespan import LifespanManager
from httpx import ASGITransport, AsyncClient
from loguru import logger
from test_couch_gateway import FakeCouch

from apiapp.core.config import Settings
from apiapp.core.modules import MODULES, DeployFlags, Module
from apiapp.core.router import init_routers
from apiapp.modules.couch_gateway import session
from apiapp.run import create_app

# Also read by the Vitest of the web app, which must show every menu with the `central` answer.
ANSWERS = json.loads((Path(__file__).parent / "fixtures" / "module_status.json").read_text())
PATH = "/api/v1/modules"
SESSION = "c2VjcmV0c2Vzc2lvbg"
COOKIE = {"cookie": f"theme=dark; AuthSession={SESSION}; mfa_ok=1"}


def answer(status: str, body: str, *headers: str) -> bytes:
    lines = [f"HTTP/1.1 {status}", f"Content-Length: {len(body)}", *headers, "", body]
    return "\r\n".join(lines).encode()


def user(name: str | None) -> bytes:
    context = {"name": name, "roles": ["shelter:SH001"]}
    return answer("200 OK", json.dumps({"ok": True, "userCtx": context}))


@asynccontextmanager
async def staff_client(couch: FakeCouch, **overrides: str) -> AsyncIterator[AsyncClient]:
    server = await asyncio.start_server(couch.serve, "127.0.0.1", 0)
    flags = {"DEPLOY_PROFILE": "central", "MODULES_OFF": "", "MODULE_ROUTES": ""}
    url = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
    base = {"APP_ENV": "test", "API_ROLE": "staff", "COUCHDB_URL": url}
    app = create_app(Settings(**{**base, **flags, **overrides}))
    try:
        async with (
            LifespanManager(app),
            AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
        ):
            yield client
    finally:
        server.close()


@pytest.fixture
def couch() -> FakeCouch:
    return FakeCouch(answer=user("somchai"))


@contextmanager
def captured_logs() -> Iterator[list[str]]:
    """Enter it after the app exists: creating one replaces every loguru sink."""
    messages: list[str] = []
    sink = logger.add(lambda message: messages.append(str(message)), level="TRACE")
    yield messages
    logger.remove(sink)


# --- what it says --------------------------------------------------------------------------


@pytest.mark.parametrize("profile", ["central", "edge"])
async def test_status_of_each_profile(couch: FakeCouch, profile: str) -> None:
    async with staff_client(couch, DEPLOY_PROFILE=profile) as client:
        response = await client.get(PATH, headers=COOKIE)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == ANSWERS[profile]


async def test_modules_of_the_other_role_are_reported_by_profile_but_not_served(
    couch: FakeCouch,
) -> None:
    async with staff_client(couch) as client:
        modules = (await client.get(PATH, headers=COOKIE)).json()["modules"]
        donations = await client.get("/public/v1/donations/slots", headers=COOKIE)

    assert modules["donations"] == "on"
    assert donations.status_code == 403


async def test_modules_off_and_module_routes_are_reported(couch: FakeCouch) -> None:
    flags = {"MODULES_OFF": "integrations_m6,donations", "MODULE_ROUTES": "couch=legacy"}
    async with staff_client(couch, **flags) as client:
        body = (await client.get(PATH, headers=COOKIE)).json()

    expected = {**ANSWERS["central"]["modules"], "integrations_m6": "off", "donations": "off"}
    assert body["modules"] == expected
    assert body["routes"] == {**ANSWERS["central"]["routes"], "couch": "legacy"}


def test_an_edge_readonly_module_is_readonly_on_edge_only() -> None:
    module = Module(
        "stock", frozenset({"staff"}), ("/x",), frozenset({"central", "edge"}), edge_readonly=True
    )

    assert DeployFlags("staff", "edge").offered(module) == "readonly"
    assert DeployFlags("staff", "central").offered(module) == "on"
    assert DeployFlags("staff", "edge", frozenset({"stock"})).offered(module) == "off"


async def test_role_public_does_not_serve_it() -> None:
    settings = Settings(APP_ENV="test", API_ROLE="public", DEPLOY_PROFILE="central", MODULES_OFF="")
    app = create_app(settings)
    init_routers(app, settings, app.state.flags)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(PATH, headers=COOKIE)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "MODULE_DISABLED"


def test_the_answers_shared_with_the_web_app_name_every_module() -> None:
    for profile, body in ANSWERS.items():
        assert list(body["modules"]) == [module.name for module in MODULES], profile


# --- who may ask ---------------------------------------------------------------------------


async def test_couchdb_gets_the_session_cookie_and_no_other(couch: FakeCouch) -> None:
    async with staff_client(couch) as client:
        await client.get(PATH, headers={**COOKIE, "authorization": "Basic x"})

    [received] = couch.received
    assert (received.method, received.target) == ("GET", "/_session")
    headers = dict(received.headers)
    headers.pop("host")
    assert headers == {"accept": "application/json", "cookie": f"AuthSession={SESSION}"}


@pytest.mark.parametrize("headers", [{}, {"cookie": "theme=dark"}, {"cookie": "AuthSession="}])
async def test_without_a_session_couchdb_is_not_asked(couch: FakeCouch, headers: dict) -> None:
    async with staff_client(couch) as client:
        response = await client.get(PATH, headers=headers)

    assert response.status_code == 401
    assert response.json() == {
        "error": {"code": "UNAUTHENTICATED", "message": "You are not signed in"}
    }
    assert couch.received == []


@pytest.mark.parametrize(
    ("couch_answer", "status", "code"),
    [
        (user(None), 401, "UNAUTHENTICATED"),
        (answer("400 Bad Request", '{"error":"bad_request"}'), 401, "UNAUTHENTICATED"),
        (answer("500 Internal Server Error", '{"error":"x"}'), 503, "SERVICE_UNAVAILABLE"),
        (answer("200 OK", "<html>"), 503, "SERVICE_UNAVAILABLE"),
        (answer("200 OK", "[]"), 503, "SERVICE_UNAVAILABLE"),
        (b"garbage\r\n\r\n", 503, "SERVICE_UNAVAILABLE"),
    ],
    ids=["expired", "unreadable cookie", "CouchDB error", "not JSON", "not an object", "not HTTP"],
)
async def test_what_couchdb_answers_decides(
    couch: FakeCouch, couch_answer: bytes, status: int, code: str
) -> None:
    couch.answer = couch_answer
    async with staff_client(couch) as client:
        with captured_logs() as logs:
            response = await client.get(PATH, headers=COOKIE)

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert ("session check" in "".join(logs)) == (status == 503)
    assert SESSION not in "".join(logs)


async def test_couchdb_down(couch: FakeCouch) -> None:
    async with staff_client(couch, COUCHDB_URL="http://127.0.0.1:1") as client:
        with captured_logs() as logs:
            response = await client.get(PATH, headers=COOKIE)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "SERVICE_UNAVAILABLE"
    assert "ConnectError" in "".join(logs)
    assert SESSION not in "".join(logs)


async def test_a_couchdb_that_does_not_answer_is_not_waited_for(
    couch: FakeCouch, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def silent(*_: object) -> None:
        await asyncio.sleep(30)

    couch.answer = silent
    monkeypatch.setattr(session, "_TIMEOUT_SECONDS", 0.1)
    async with staff_client(couch) as client:
        response = await asyncio.wait_for(client.get(PATH, headers=COOKIE), 5)

    assert response.status_code == 503


async def test_a_sign_out_counts_at_once(couch: FakeCouch) -> None:
    async with staff_client(couch) as client:
        assert (await client.get(PATH, headers=COOKIE)).status_code == 200
        couch.answer = user(None)
        assert (await client.get(PATH, headers=COOKIE)).status_code == 401
