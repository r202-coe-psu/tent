"""``/api/couch``: the browser's CouchDB requests, forwarded with the session of its user.

CouchDB stays the judge of who may do what. This module only narrows what can be asked
(``allowlist.py``) and keeps everything but the ``AuthSession`` cookie from travelling either way.
It never logs a body, a query string or a header.
"""

import ipaddress
from collections.abc import AsyncIterator

import anyio
import httpx
from fastapi import APIRouter
from loguru import logger
from starlette.convertors import PathConvertor, register_url_convertor
from starlette.responses import JSONResponse
from starlette.types import Receive, Scope, Send

from .allowlist import Kind, classify
from .moved import bulk_writes_moved_document, is_bulk_write, writes_moved_document
from .session import auth_session
from .upstream import CouchUpstream

PREFIX = "/api/couch"
# The same 10M nginx accepts in front of Node.
MAX_BODY_BYTES = 10 * 1024 * 1024

_REQUEST_HEADERS = {b"accept", b"accept-encoding", b"content-type", b"if-match", b"if-none-match"}
_RESPONSE_HEADERS_DROPPED = {
    # Hop-by-hop (RFC 9110 §7.6.1).
    b"connection",
    b"keep-alive",
    b"proxy-authenticate",
    b"proxy-authorization",
    b"te",
    b"trailer",
    b"transfer-encoding",
    b"upgrade",
    # CouchDB builds it from the host it was called by, which is internal. No caller reads it.
    b"location",
    # uvicorn sets its own.
    b"date",
    b"server",
}


class _ClientGone(Exception):
    """The caller disconnected before its request body was complete."""


class _BodyTooLarge(Exception):
    """The request body passed ``MAX_BODY_BYTES``."""


def _error(status: int, error: str, reason: str) -> JSONResponse:
    """An error of the gateway itself, in CouchDB's shape.

    ``error`` must not be "forbidden": the browser reads that as a rule about the document
    (``isCouchDocumentPolicyForbidden``) and shows ``reason`` to the user.
    """
    return JSONResponse({"error": error, "reason": reason}, status_code=status)


def _client_address(headers: list[tuple[bytes, bytes]]) -> bytes | None:
    """The browser's IP address as Node reports it, or ``None`` when it is missing or not one.

    CouchDB locks an account after five wrong passwords, counted per user name and address. Without
    the address everybody shares one, and anyone can lock anyone out.
    """
    values = [value for name, value in headers if name == b"x-real-ip"]
    # A zone ("%eth0") may hold any character, so an address with one is not passed on.
    if len(values) != 1 or b"%" in values[0]:
        return None
    try:
        return str(ipaddress.ip_address(values[0].decode("latin-1").strip())).encode()
    except ValueError:
        return None


def _response_headers(headers: list[tuple[bytes, bytes]]) -> list[tuple[bytes, bytes]]:
    lowered = [(name.lower(), value) for name, value in headers]
    named_by_connection = {
        token.strip().lower()
        for name, value in lowered
        if name == b"connection"
        for token in value.split(b",")
    }
    dropped = _RESPONSE_HEADERS_DROPPED | named_by_connection
    return [
        (name, value)
        for name, value in lowered
        if name not in dropped and not name.startswith(b"access-control-")
    ]


async def _limited_body(receive: Receive) -> AsyncIterator[bytes]:
    size = 0
    while True:
        message = await receive()
        if message["type"] == "http.disconnect":
            raise _ClientGone
        chunk = message.get("body", b"")
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise _BodyTooLarge
        if chunk:
            yield chunk
        if not message.get("more_body", False):
            return


async def _once(body: bytes) -> AsyncIterator[bytes]:
    yield body


class CouchGateway:
    """An ASGI object, so every method reaches it and nothing buffers or reshapes its answers."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        prefix = f"{scope['app'].state.settings.API_PREFIX}{PREFIX}".encode()
        raw_path: bytes = scope.get("raw_path") or b""
        path = raw_path.removeprefix(prefix) if raw_path.startswith(prefix) else b""
        cookie = auth_session(scope["headers"])

        kind = classify(scope["method"], path, scope["query_string"])
        if kind is None:
            denied = (
                _error(403, "gateway_denied", "The gateway does not forward this request")
                if cookie
                else _error(401, "unauthorized", "You are not signed in")
            )
            await denied(scope, receive, send)
            return

        moved = scope["app"].state.flags.moved_doc_types
        if writes_moved_document(scope["method"], path, moved):
            await self._moved(scope, receive, send)
            return

        if scope["method"] != "GET":
            await self._forward(kind, path, cookie, scope, receive, send)
            return

        # A read is only worth finishing while somebody waits for it. Writes run to the end.
        async with anyio.create_task_group() as tasks:

            async def cancel_when_client_leaves() -> None:
                while (await receive())["type"] != "http.disconnect":
                    pass
                tasks.cancel_scope.cancel()

            tasks.start_soon(cancel_when_client_leaves)
            await self._forward(kind, path, cookie, scope, receive, send)
            tasks.cancel_scope.cancel()

    async def _forward(
        self,
        kind: Kind,
        path: bytes,
        cookie: bytes | None,
        scope: Scope,
        receive: Receive,
        send: Send,
    ) -> None:
        upstream: CouchUpstream = scope["app"].state.couch_upstream
        received = dict(scope["headers"])
        headers = [(name, value) for name, value in scope["headers"] if name in _REQUEST_HEADERS]
        if cookie:
            headers.append((b"cookie", cookie))
        if address := _client_address(scope["headers"]):
            headers.append((b"x-forwarded-for", address))

        body = None
        if scope["method"] != "GET":
            length = received.get(b"content-length")
            if length is not None and b"transfer-encoding" not in received:
                if int(length) > MAX_BODY_BYTES:
                    await self._too_large(scope, receive, send)
                    return
                headers.append((b"content-length", length))
                body = _limited_body(receive)
            elif b"transfer-encoding" in received:
                body = _limited_body(receive)

        moved = scope["app"].state.flags.moved_doc_types
        if body and moved and is_bulk_write(path):
            # Read first: which documents it writes is only known from the whole body.
            try:
                whole = b"".join([chunk async for chunk in body])
                refused = bulk_writes_moved_document(whole, moved)
            except _ClientGone:
                return
            except _BodyTooLarge:
                await self._too_large(scope, receive, send)
                return
            except ValueError:
                invalid = _error(400, "bad_request", "The request body is not valid")
                await invalid(scope, receive, send)
                return
            if refused:
                await self._moved(scope, receive, send)
                return
            body = _once(whole)

        query = scope["query_string"]
        target = path + b"?" + query if query else path
        started = False
        try:
            async with upstream.stream(kind, scope["method"], target, headers, body) as response:
                started = True
                await send(
                    {
                        "type": "http.response.start",
                        "status": response.status_code,
                        "headers": _response_headers(response.headers.raw),
                    }
                )
                async for chunk in response.stream:
                    await send({"type": "http.response.body", "body": chunk, "more_body": True})
        except _ClientGone:
            return
        except _BodyTooLarge:
            await self._too_large(scope, receive, send)
            return
        except httpx.HTTPError as error:
            # The type only: the message of a protocol error can quote a header.
            logger.warning(f"CouchDB failed a {kind} (started={started}): {type(error).__name__}")
            # Once started, returning without the last message makes uvicorn drop the connection,
            # so the browser sees a broken response and not a short one that looks complete.
            if not started:
                unreachable = _error(503, "service_unavailable", "CouchDB cannot be reached")
                await unreachable(scope, receive, send)
            return
        await send({"type": "http.response.body", "body": b"", "more_body": False})

    @staticmethod
    async def _moved(scope: Scope, receive: Receive, send: Send) -> None:
        response = _error(
            403, "moved_to_api", "Documents of this type are written through /api/v1 only"
        )
        await response(scope, receive, send)

    @staticmethod
    async def _too_large(scope: Scope, receive: Receive, send: Send) -> None:
        response = _error(413, "too_large", "The request body is larger than 10 MB")
        await response(scope, receive, send)


class _AnyPath(PathConvertor):
    """``path`` stops at a newline, so Starlette would answer `/x%0Ay` with its own 404."""

    regex = r"[\s\S]*"


register_url_convertor("any_path", _AnyPath())

router = APIRouter()
# Two paths, or Starlette would answer the bare prefix with a redirect.
for _path in (PREFIX, f"{PREFIX}/{{path:any_path}}"):
    router.add_route(_path, CouchGateway(), include_in_schema=False)
