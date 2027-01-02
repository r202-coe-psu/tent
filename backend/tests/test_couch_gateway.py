"""The CouchDB gateway over real sockets: uvicorn in front, a scripted CouchDB behind."""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

import pytest
import uvicorn
from loguru import logger

from apiapp.core.config import Settings
from apiapp.core.modules import FlagError
from apiapp.modules.couch_gateway import upstream
from apiapp.modules.couch_gateway.allowlist import classify
from apiapp.modules.couch_gateway.router import MAX_BODY_BYTES
from apiapp.run import create_app

CASES = json.loads((Path(__file__).parent / "fixtures" / "couch_gateway_cases.json").read_text())
ALLOW, DENY, MOVED = CASES["allow"], CASES["deny"], CASES["moved"]
COOKIE = "Cookie: AuthSession=c2VjcmV0c2Vzc2lvbg"
POLL = "/registry/_changes?feed=longpoll&since=now&timeout=5000"
OK = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\n\r\n" + (
    b'{"ok":true}'
)


def case_id(case: dict) -> str:
    return f"{case['method']} {case['path']}"


@dataclass
class Received:
    method: str
    target: str
    headers: list[tuple[str, str]]
    body: bytes


@dataclass
class FakeCouch:
    """Answers every request with ``answer`` and remembers what it was sent."""

    answer: Callable[[asyncio.StreamReader, asyncio.StreamWriter], Awaitable[None]] | bytes = OK
    received: list[Received] = field(default_factory=list)
    connections: int = 0

    async def serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.connections += 1
        try:
            while head := await reader.readuntil(b"\r\n\r\n"):
                request_line, *lines = head.decode("latin-1").rstrip("\r\n").split("\r\n")
                method, target, _ = request_line.split(" ")
                pairs = [line.partition(": ") for line in lines]
                headers = [(name.lower(), value) for name, _, value in pairs]
                request = Received(method, target, headers, b"")
                self.received.append(request)
                request.body = await self._body(reader, dict(headers))
                if not isinstance(self.answer, bytes):
                    await self.answer(reader, writer)
                    return
                writer.write(self.answer)
                await writer.drain()
        except asyncio.IncompleteReadError, ConnectionError:
            pass
        finally:
            writer.close()

    @staticmethod
    async def _body(reader: asyncio.StreamReader, headers: dict[str, str]) -> bytes:
        if "chunked" in headers.get("transfer-encoding", ""):
            body = b""
            while size := int(await reader.readline(), 16):
                body += await reader.readexactly(size)
                await reader.readline()
            await reader.readline()
            return body
        return await reader.readexactly(int(headers.get("content-length", "0")))


@dataclass
class Reply:
    status: int
    headers: list[tuple[str, str]]
    body: bytes
    complete: bool

    def all(self, name: str) -> list[str]:
        return [value for key, value in self.headers if key == name]


@dataclass
class Gateway:
    port: int
    couch: FakeCouch

    async def open(
        self, method: str, path: str, *headers: str, body: bytes = b""
    ) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        lines = [f"{method} /api/couch{path} HTTP/1.1", "Host: shelter.example", *headers]
        if "Connection: Upgrade" not in headers:
            lines.append("Connection: close")
        if body and not any(line.startswith("Transfer-Encoding") for line in headers):
            lines.append(f"Content-Length: {len(body)}")
        writer.write("\r\n".join([*lines, "", ""]).encode("latin-1") + body)
        return reader, writer

    async def request(self, method: str, path: str, *headers: str, body: bytes = b"") -> Reply:
        reader, writer = await self.open(method, path, *headers, body=body)
        try:
            return await self._read_reply(reader)
        finally:
            writer.close()

    @staticmethod
    async def _read_reply(reader: asyncio.StreamReader) -> Reply:
        head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1")
        status_line, *lines = head.rstrip("\r\n").split("\r\n")
        headers = [(n.lower(), v) for n, _, v in (line.partition(": ") for line in lines)]
        rest = await reader.read()
        complete = True
        if ("transfer-encoding", "chunked") in headers:
            complete = rest.endswith(b"0\r\n\r\n")
            rest = b"".join(re.split(rb"[0-9a-f]+\r\n", rest)).replace(b"\r\n", b"")
        return Reply(int(status_line.split(" ")[1]), headers, rest, complete)


@asynccontextmanager
async def running_gateway(couch: FakeCouch, **overrides: str) -> AsyncIterator[Gateway]:
    server = await asyncio.start_server(couch.serve, "127.0.0.1", 0)
    couch_port = server.sockets[0].getsockname()[1]
    flags = {"DEPLOY_PROFILE": "central", "MODULES_OFF": "", "MODULE_ROUTES": ""}
    url = f"http://127.0.0.1:{couch_port}"
    settings = Settings(
        **{"APP_ENV": "test", "API_ROLE": "staff", "COUCHDB_URL": url, **flags, **overrides}
    )
    front = uvicorn.Server(uvicorn.Config(create_app(settings), port=0, log_config=None))
    front.install_signal_handlers = lambda: None
    running = asyncio.create_task(front.serve())
    try:
        while not front.started:
            assert not running.done()
            await asyncio.sleep(0.01)
        yield Gateway(front.servers[0].sockets[0].getsockname()[1], couch)
    finally:
        front.should_exit = True
        await running
        server.close()


@pytest.fixture
async def gateway() -> AsyncIterator[Gateway]:
    async with running_gateway(FakeCouch()) as running:
        yield running


# --- what may pass -------------------------------------------------------------------------


@pytest.mark.parametrize("case", ALLOW, ids=case_id)
def test_allowlist_accepts(case: dict) -> None:
    path, _, query = case["path"].partition("?")

    expected = "feed" if case.get("feed") else "request"
    assert classify(case["method"], path.encode(), query.encode()) == expected


@pytest.mark.parametrize("case", DENY, ids=case_id)
def test_allowlist_refuses(case: dict) -> None:
    path, _, query = case["path"].partition("?")

    assert classify(case["method"], path.encode(), query.encode()) is None


async def test_allowed_requests_reach_couchdb_byte_for_byte(gateway: Gateway) -> None:
    for case in ALLOW:
        for cookies in ([COOKIE], []):  # anonymous too: CouchDB answers that, not the gateway
            gateway.couch.received.clear()
            reply = await gateway.request(case["method"], case["path"], *cookies)

            assert (reply.status, reply.body) == (200, b'{"ok":true}'), case_id(case)
            [received] = gateway.couch.received
            assert (received.method, received.target) == (case["method"], case["path"])


async def test_refused_requests_never_reach_couchdb(gateway: Gateway) -> None:
    for case in DENY:
        for status, cookies in ((401, []), (403, [COOKIE])):
            reply = await gateway.request(case["method"], case["path"], *cookies)

            assert reply.status == status, case_id(case)
            if case["method"] == "HEAD":
                continue
            # CouchDB's shape, and nothing `isCouchDocumentPolicyForbidden` takes for a rule about
            # the document: it looks at `error`, then at how `reason` starts and ends.
            body = json.loads(reply.body)
            assert set(body) == {"error", "reason"}
            assert body["error"] != "forbidden"
            assert not re.search(
                r" is required$|^(doc type|Cannot|shelter_code|Only)", body["reason"]
            )
    assert gateway.couch.received == []


@pytest.mark.parametrize("path", ["", "/", "x", "%2F_up"])
async def test_the_prefix_itself_is_refused_without_a_redirect(gateway: Gateway, path: str) -> None:
    reply = await gateway.request("GET", path, COOKIE)

    assert reply.status in {403, 404}
    assert gateway.couch.received == []


@pytest.mark.parametrize(
    "cookie", ["Cookie: AuthSession=", "Cookie: other=1", "Cookie: XAuthSession=abc"]
)
async def test_a_cookie_that_is_no_session_counts_as_none(gateway: Gateway, cookie: str) -> None:
    assert (await gateway.request("GET", "/_all_dbs", cookie)).status == 401


async def test_websocket_upgrade_is_refused(gateway: Gateway) -> None:
    upgrade = ("Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13")
    reply = await gateway.request(
        "GET", POLL, COOKIE, *upgrade, "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
    )

    assert reply.status == 403
    assert gateway.couch.received == []


# --- towards CouchDB -----------------------------------------------------------------------


async def test_only_the_session_cookie_and_needed_headers_go_out(gateway: Gateway) -> None:
    await gateway.request(
        "PUT",
        "/registry/a",
        "Cookie: theme=dark; AuthSession=abc_-9; other=1",
        "Content-Type: application/json",
        "Accept: application/json",
        "If-Match: 1-a",
        "If-None-Match: 2-b",
        "Authorization: Basic YWRtaW46YWRtaW4=",
        "X-Auth-CouchDB-UserName: admin",
        "X-Auth-CouchDB-Roles: _admin",
        "X-Auth-CouchDB-Token: t",
        "X-HTTP-Method-Override: DELETE",
        "Proxy-Authorization: Basic x",
        "X-Forwarded-For: 1.2.3.4",
        "X-Forwarded-Host: evil",
        "Origin: https://evil.example",
        "Referer: https://shelter.example/people?name=x",
        "TE: trailers",
        "Keep-Alive: timeout=5",
        body=b'{"_id":"a"}',
    )

    [received] = gateway.couch.received
    headers = dict(received.headers)
    assert headers.pop("host").startswith("127.0.0.1:")
    assert headers == {
        "cookie": "AuthSession=abc_-9",
        "content-type": "application/json",
        "accept": "application/json",
        "if-match": "1-a",
        "if-none-match": "2-b",
        "content-length": "11",
    }
    assert received.body == b'{"_id":"a"}'


@pytest.mark.parametrize("address", ["203.0.113.7", "2001:db8::7", "::ffff:203.0.113.7"])
async def test_couchdb_gets_the_address_node_reports_and_no_other(
    gateway: Gateway, address: str
) -> None:
    spoofed = ("X-Forwarded-For: 1.2.3.4", "Forwarded: for=1.2.3.4", "X-Forwarded-For: 5.6.7.8")
    await gateway.request("POST", "/_session", f"X-Real-IP: {address}", *spoofed, body=b"{}")

    headers = gateway.couch.received[0].headers
    assert [value for name, value in headers if name == "x-forwarded-for"] == [address]
    assert not {"x-real-ip", "forwarded"} & {name for name, _ in headers}


@pytest.mark.parametrize(
    "lines",
    [
        [],
        ["X-Real-IP: "],
        ["X-Real-IP: unknown"],
        ["X-Real-IP: 203.0.113.7, 1.2.3.4"],
        ["X-Real-IP: 203.0.113.7:443"],
        ["X-Real-IP: 203.0.113.07"],
        ["X-Real-IP: fe80::1%a, 1.2.3.4"],
        ["X-Real-IP: 203.0.113.7", "X-Real-IP: 1.2.3.4"],
    ],
)
async def test_no_address_goes_out_when_node_reports_no_valid_one(
    gateway: Gateway, lines: list[str]
) -> None:
    await gateway.request("POST", "/_session", *lines, "X-Forwarded-For: 1.2.3.4", body=b"{}")

    assert "x-forwarded-for" not in dict(gateway.couch.received[0].headers)


async def test_nothing_is_added_to_an_anonymous_request(gateway: Gateway) -> None:
    await gateway.request("GET", "/_session")

    assert [name for name, _ in gateway.couch.received[0].headers] == ["host"]


@pytest.mark.parametrize(
    "url",
    [
        "http://admin:hunter2@couchdb:5984",
        "http://admin@couchdb:5984",
        "http://couchdb:5984/sync",
        "http://couchdb:5984/?x=hunter2",
        "couchdb:5984",
        "",
    ],
)
def test_staff_does_not_start_with_a_credential_or_path_in_couchdb_url(url: str) -> None:
    flags = {"APP_ENV": "test", "DEPLOY_PROFILE": "central", "MODULES_OFF": "", "MODULE_ROUTES": ""}

    with pytest.raises(FlagError, match="COUCHDB_URL") as error:
        create_app(Settings(**flags, API_ROLE="staff", COUCHDB_URL=url))
    assert "hunter2" not in str(error.value)

    # Role `public` only asks CouchDB who a cookie belongs to, as before.
    create_app(Settings(**flags, API_ROLE="public", COUCHDB_URL=url))


# --- back to the browser -------------------------------------------------------------------


async def test_the_answer_passes_unchanged_but_for_connection_headers(gateway: Gateway) -> None:
    body = b'{"error":"forbidden","reason":"doc type not allowed yet: x"}\n'
    gateway.couch.answer = (
        b"HTTP/1.1 403 Forbidden\r\n"
        b"Content-Type: application/json\r\n"
        b'ETag: "1-a"\r\n'
        b"Cache-Control: must-revalidate\r\n"
        b"Set-Cookie: AuthSession=new; Version=1; Max-Age=28800; Path=/; HttpOnly\r\n"
        b"Set-Cookie: second=2; Path=/\r\n"
        b"Location: http://couchdb:5984/registry/a\r\n"
        b"Access-Control-Allow-Origin: *\r\n"
        b"Access-Control-Allow-Credentials: true\r\n"
        b"Server: CouchDB/3.5.3 (Erlang OTP/27)\r\n"
        b"Connection: keep-alive, X-Hop\r\n"
        b"X-Hop: 1\r\n"
        b"Keep-Alive: timeout=5\r\n"
        b"Content-Length: %d\r\n\r\n" % len(body)
    ) + body

    reply = await gateway.request("PUT", "/registry/a", COOKIE, body=b"{}")

    assert (reply.status, reply.body) == (403, body)
    assert reply.all("set-cookie") == [
        "AuthSession=new; Version=1; Max-Age=28800; Path=/; HttpOnly",
        "second=2; Path=/",
    ]
    assert {name for name, _ in reply.headers} == {
        "content-type",
        "content-length",
        "etag",
        "cache-control",
        "set-cookie",
        "connection",  # uvicorn's own answer to `Connection: close`
        "date",
        "server",
        "x-process-time",
    }
    assert reply.all("server") == ["uvicorn"]
    assert reply.all("connection") == ["close"]
    assert b"couchdb:5984" not in repr(reply).encode()


async def test_a_compressed_answer_is_not_decompressed(gateway: Gateway) -> None:
    zipped = b"\x1f\x8b not really gzip, so decoding it would fail"
    gateway.couch.answer = (
        b"HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: %d\r\n\r\n" % len(zipped)
    ) + zipped

    reply = await gateway.request("GET", "/registry/a/full", COOKIE, "Accept-Encoding: gzip")

    assert dict(gateway.couch.received[0].headers)["accept-encoding"] == "gzip"
    assert reply.all("content-encoding") == ["gzip"]
    assert reply.body == zipped


async def test_not_modified_and_redirect_statuses_pass(gateway: Gateway) -> None:
    gateway.couch.answer = b'HTTP/1.1 304 Not Modified\r\nETag: "1-a"\r\n\r\n'
    assert (await gateway.request("GET", "/registry/a", 'If-None-Match: "1-a"')).status == 304

    gateway.couch.answer = (
        b"HTTP/1.1 302 Moved\r\nLocation: http://couchdb:5984/x\r\nContent-Length: 0\r\n\r\n"
    )
    reply = await gateway.request("POST", "/_session?next=/x", body=b"{}")
    assert (reply.status, reply.all("location")) == (302, [])
    assert len(gateway.couch.received) == 2  # not followed


async def test_the_answer_is_streamed(gateway: Gateway) -> None:
    finish = asyncio.Event()

    async def answer(_: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        writer.write(b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{"a":\r\n')
        await finish.wait()
        writer.write(b"2\r\n1}\r\n0\r\n\r\n")
        await writer.drain()

    gateway.couch.answer = answer
    reader, writer = await gateway.open("GET", POLL, COOKIE)
    await asyncio.wait_for(reader.readuntil(b'{"a":'), 5)
    finish.set()
    assert (await asyncio.wait_for(reader.read(), 5)).endswith(b"1}\r\n0\r\n\r\n")
    writer.close()


async def test_couchdb_dying_half_way_is_visible_to_the_browser(gateway: Gateway) -> None:
    async def answer(_: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        writer.write(b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{"a":\r\n')
        await writer.drain()

    gateway.couch.answer = answer
    reply = await gateway.request("GET", "/registry/a", COOKIE)

    assert (reply.status, reply.complete) == (200, False)


async def test_couchdb_down_is_a_network_error_for_the_browser() -> None:
    async with running_gateway(FakeCouch(), COUCHDB_URL="http://127.0.0.1:1") as gateway:
        for path in ("/_session", POLL):
            reply = await gateway.request("GET", path, COOKIE)
            # `toHttpError` turns every 5xx into a NetworkError.
            assert reply.status == 503
            assert json.loads(reply.body)["error"] == "service_unavailable"


# --- request bodies ------------------------------------------------------------------------


async def test_a_body_over_10_mb_is_refused(gateway: Gateway) -> None:
    exact = b"x" * MAX_BODY_BYTES
    assert (await gateway.request("PUT", "/registry/a/full", COOKIE, body=exact)).status == 200
    assert len(gateway.couch.received[0].body) == MAX_BODY_BYTES

    # Announced: refused without reading it, and CouchDB hears nothing.
    announced = f"Content-Length: {MAX_BODY_BYTES + 1}"
    reply = await gateway.request("PUT", "/registry/a/full", COOKIE, announced)
    assert (reply.status, json.loads(reply.body)["error"]) == (413, "too_large")
    assert len(gateway.couch.received) == 1


async def test_a_body_without_a_length_is_counted_while_it_streams(gateway: Gateway) -> None:
    chunked = "Transfer-Encoding: chunked"
    small = await gateway.request(
        "POST", "/registry/_find", COOKIE, chunked, body=b"2\r\n{}\r\n0\r\n\r\n"
    )
    assert small.status == 200
    assert gateway.couch.received[0].body == b"{}"

    size = MAX_BODY_BYTES + 1
    body = b"%x\r\n" % size + b"x" * size + b"\r\n0\r\n\r\n"
    large = await gateway.request("POST", "/registry/_find", COOKIE, chunked, body=body)
    assert large.status == 413
    # CouchDB saw the start of it but never the end, so it stored nothing.
    assert gateway.couch.received[1].body == b""


# --- long-polls ----------------------------------------------------------------------------


@pytest.mark.parametrize("started", [True, False])
async def test_a_long_poll_ends_when_its_client_leaves(gateway: Gateway, started: bool) -> None:
    waiting, closed = asyncio.Event(), asyncio.Event()

    async def answer(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        if started:
            writer.write(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n1\r\n{\r\n")
            await writer.drain()
        waiting.set()
        await reader.read()  # returns when the gateway closes the connection
        closed.set()

    gateway.couch.answer = answer
    _, writer = await gateway.open("GET", POLL, COOKIE)
    await asyncio.wait_for(waiting.wait(), 5)
    assert not closed.is_set()

    writer.close()
    await asyncio.wait_for(closed.wait(), 2)


async def test_waiting_long_polls_leave_ordinary_requests_alone(gateway: Gateway) -> None:
    release = asyncio.Event()

    async def answer(_: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        if "_changes" in gateway.couch.received[-1].target:
            await release.wait()
        writer.write(OK)
        await writer.drain()

    gateway.couch.answer = answer
    # More than the 100 connections of the ordinary pool.
    polls = [asyncio.create_task(gateway.request("GET", POLL, COOKIE)) for _ in range(150)]
    while len(gateway.couch.received) < len(polls):
        await asyncio.sleep(0.01)

    reply = await asyncio.wait_for(gateway.request("GET", "/_session", COOKIE), 2)
    assert reply.status == 200
    release.set()
    assert {poll.status for poll in await asyncio.gather(*polls)} == {200}


async def test_an_overload_ends_when_the_load_ends(
    gateway: Gateway, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Full, timed out and cancelled requests all give their connection back."""
    monkeypatch.setattr(upstream, "_WAIT_FOR_SLOT_SECONDS", 0.2)

    async def hang(reader: asyncio.StreamReader, _: asyncio.StreamWriter) -> None:
        await reader.read()

    for _ in range(3):
        gateway.couch.answer = hang
        gateway.couch.received.clear()
        holding = [await gateway.open("GET", "/_up") for _ in range(100)]
        while len(gateway.couch.received) < 100:
            await asyncio.sleep(0.01)
        late = await asyncio.gather(*(gateway.request("GET", "/_up") for _ in range(30)))
        assert {reply.status for reply in late} == {503}

        for _, writer in holding:
            writer.close()
        gateway.couch.answer = OK
        replies = await asyncio.gather(*(gateway.request("GET", "/_up") for _ in range(100)))
        assert {reply.status for reply in replies} == {200}


# --- documents whose group runs in FastAPI -------------------------------------------------


async def send_moved(gateway: Gateway, case: dict) -> Reply:
    body = b"" if case["method"] == "GET" else case.get("body", "{}").encode()
    return await gateway.request(case["method"], case["path"], COOKIE, body=body)


@pytest.mark.parametrize("case", MOVED, ids=lambda case: case["why"])
async def test_documents_of_a_moved_group_are_not_written(gateway: Gateway, case: dict) -> None:
    reply = await send_moved(gateway, case)

    assert reply.status == (403 if case["refused"] else 200)
    if case["refused"]:
        assert json.loads(reply.body)["error"] == "moved_to_api"
        assert gateway.couch.received == []
    elif case["method"] != "GET":
        assert gateway.couch.received[0].body == case.get("body", "{}").encode()


async def test_a_group_back_on_its_old_path_is_written_through_the_gateway() -> None:
    async with running_gateway(FakeCouch(), MODULE_ROUTES="incidents=legacy") as gateway:
        for case in MOVED:
            assert (await send_moved(gateway, case)).status == 200, case["why"]


@pytest.mark.parametrize(
    "body",
    [b"{", b"[]", b"{}", b'{"docs":1}', b'{"docs":[null]}', b"\xff", b"[" * 200_000],
    ids=["cut off", "a list", "no docs", "no list", "no document", "no UTF-8", "too deep"],
)
async def test_a_bulk_write_that_cannot_be_judged_is_refused(gateway: Gateway, body: bytes) -> None:
    reply = await gateway.request("POST", "/shelter_sh001/_bulk_docs", COOKIE, body=body)

    assert reply.status == 400
    assert gateway.couch.received == []


async def test_a_bulk_write_over_10_mb_is_refused(gateway: Gateway) -> None:
    size = MAX_BODY_BYTES + 1
    body = b"%x\r\n" % size + b"x" * size + b"\r\n0\r\n\r\n"
    headers = (COOKIE, "Transfer-Encoding: chunked")
    reply = await gateway.request("POST", "/shelter_sh001/_bulk_docs", *headers, body=body)

    assert reply.status == 413
    assert gateway.couch.received == []


# --- logs and lifetime ---------------------------------------------------------------------


async def test_logs_hold_no_session_query_or_body() -> None:
    lines: list[str] = []
    async with running_gateway(FakeCouch(), LOGGING_LEVEL="10") as gateway:
        sink = logger.add(lines.append, level=0, backtrace=True, diagnose=False)
        try:
            secret = ("Cookie: AuthSession=secretcookie", "Content-Type: text/secretheader")
            await gateway.request("POST", "/_session?q=secretquery", *secret, body=b"secretbody")
            await gateway.request("GET", "/_users/x?q=secretquery", *secret)
            gateway.couch.answer = b"HTTP/1.1 200 secret\x00reason\r\n\r\n"
            broken = await gateway.request("GET", "/_session?q=secretquery", *secret)
        finally:
            logger.remove(sink)

    assert broken.status == 503
    log = "".join(lines)
    assert "RemoteProtocolError" in log
    assert "secret" not in log


async def test_connections_close_with_the_app() -> None:
    couch = FakeCouch()
    async with running_gateway(couch) as gateway:
        for _ in range(3):
            await gateway.request("GET", "/_session", COOKIE)
        assert couch.connections == 1  # one pool for the life of the app, not one per request
        serving = [t for t in asyncio.all_tasks() if "FakeCouch.serve" in repr(t)]
        assert len(serving) == 1

    await asyncio.wait_for(asyncio.gather(*serving), 2)
