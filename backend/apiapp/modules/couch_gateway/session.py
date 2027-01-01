"""Who sent a request: CouchDB decides, from the ``AuthSession`` cookie and nothing else."""

import json
from dataclasses import dataclass
from http import HTTPStatus

import anyio
import httpx
from fastapi import HTTPException, Request
from loguru import logger

from .upstream import CouchUpstream

_TIMEOUT_SECONDS = 5.0


def auth_session(headers: list[tuple[bytes, bytes]]) -> bytes | None:
    """The ``AuthSession=...`` pair of the request, or ``None`` when absent or empty."""
    for name, value in headers:
        if name != b"cookie":
            continue
        for pair in value.split(b";"):
            key, _, session = pair.strip().partition(b"=")
            if key == b"AuthSession" and session:
                return b"AuthSession=" + session
    return None


@dataclass(frozen=True)
class CouchSession:
    """The signed-in user of one request, as CouchDB named them. Never kept longer than that."""

    name: str
    roles: tuple[str, ...]
    cookie: bytes


def _error(status: HTTPStatus, code: str, message: str) -> HTTPException:
    return HTTPException(status, {"error": {"code": code, "message": message}})


async def require_couch_session(request: Request) -> CouchSession:
    """Dependency for role ``staff``: 401 unless CouchDB names the user of this session.

    Asked again for every request, so a sign-out counts at once and no process keeps a role.
    """
    signed_out = _error(HTTPStatus.UNAUTHORIZED, "UNAUTHENTICATED", "You are not signed in")
    unavailable = _error(
        HTTPStatus.SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE", "CouchDB cannot be reached"
    )
    cookie = auth_session(request.scope["headers"])
    if cookie is None:
        raise signed_out

    upstream: CouchUpstream = request.app.state.couch_upstream
    headers = [(b"accept", b"application/json"), (b"cookie", cookie)]
    try:
        with anyio.fail_after(_TIMEOUT_SECONDS):
            async with upstream.stream("request", "GET", b"/_session", headers, None) as response:
                body = b"".join([chunk async for chunk in response.stream])
    except (httpx.HTTPError, TimeoutError) as error:
        # The type only: the message of a protocol error can quote a header.
        logger.warning(f"CouchDB did not answer a session check: {type(error).__name__}")
        raise unavailable from None

    # CouchDB refuses a cookie it cannot read, and answers 200 with no name for an expired one.
    if 400 <= response.status_code < 500:
        raise signed_out
    try:
        user = json.loads(body)["userCtx"]
        name, roles = user["name"], tuple(user["roles"])
    except ValueError, KeyError, TypeError:
        logger.warning(f"CouchDB answered a session check with {response.status_code}")
        raise unavailable from None
    if not name:
        raise signed_out
    return CouchSession(name, roles, cookie)
