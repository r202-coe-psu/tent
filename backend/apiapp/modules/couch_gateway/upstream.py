"""The connections to CouchDB. Opened and closed with the app (``run.py``)."""

import ssl
from collections.abc import AsyncIterable, AsyncIterator, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager

import anyio
import httpx

from .allowlist import MAX_FEED_TIMEOUT_MS, Kind

_WAIT_FOR_SLOT_SECONDS = 5.0
_TIMEOUT = {"connect": 5.0, "read": 60.0, "write": 60.0, "pool": 5.0}
_FEED_TIMEOUT = {**_TIMEOUT, "read": MAX_FEED_TIMEOUT_MS / 1000 + 15}


def parse_couch_url(value: str) -> httpx.URL:
    """``COUCHDB_URL`` for a service that must not hold a credential.

    A credential is refused rather than dropped: it means somebody configured this service as an
    admin client, and the value would stay in its environment unnoticed.
    """
    problem = "COUCHDB_URL must be http(s)://host[:port] with no credential, path or query"
    try:
        url = httpx.URL(value.strip())
    except httpx.InvalidURL:
        raise ValueError(problem) from None
    if (
        url.scheme not in {"http", "https"}
        or not url.host
        or url.userinfo
        or url.raw_path not in {b"", b"/"}
        or url.fragment
    ):
        raise ValueError(problem)
    return url


class _Pool:
    """At most ``size`` connections at a time, each in an httpx transport of its own.

    One transport with many connections does not work here: httpcore walks over all of them each
    time a request starts or ends (1,500 long-polls kept a CPU core busy with that alone), and a
    wait for a free connection that times out at the wrong moment loses that connection for good,
    so the service stayed broken after an overload. Here a request that fails or is cancelled
    takes its transport with it, and the slot always comes back.

    Transports, not ``httpx.AsyncClient``: a client stores every ``Set-Cookie`` it sees in a jar,
    and this process must not keep anyone's session.
    """

    def __init__(self, size: int, max_idle: int, tls: ssl.SSLContext) -> None:
        self._slots = anyio.Semaphore(size, max_value=size)
        self._max_idle = max_idle
        self._tls = tls
        self._idle: list[httpx.AsyncHTTPTransport] = []

    @asynccontextmanager
    async def stream(self, request: httpx.Request) -> AsyncIterator[httpx.Response]:
        try:
            with anyio.fail_after(_WAIT_FOR_SLOT_SECONDS):
                await self._slots.acquire()
        except TimeoutError:
            raise httpx.PoolTimeout("Every connection is in use") from None

        try:
            transport = self._idle.pop() if self._idle else self._new_transport()
            reusable = False
            try:
                response = await transport.handle_async_request(request)
                try:
                    yield response
                finally:
                    await response.stream.aclose()
                reusable = len(self._idle) < self._max_idle
            finally:
                if reusable:
                    self._idle.append(transport)
                else:
                    with anyio.CancelScope(shield=True):
                        await transport.aclose()
        finally:
            self._slots.release()

    def _new_transport(self) -> httpx.AsyncHTTPTransport:
        return httpx.AsyncHTTPTransport(
            verify=self._tls,
            trust_env=False,
            limits=httpx.Limits(max_connections=1, max_keepalive_connections=1),
        )

    async def aclose(self) -> None:
        while self._idle:
            await self._idle.pop().aclose()


class CouchUpstream:
    """Two pools, so that waiting long-polls never take the connection of an ordinary request."""

    def __init__(self, url: httpx.URL) -> None:
        self._url = url
        tls = httpx.create_ssl_context(trust_env=False)
        self._pools: dict[Kind, _Pool] = {
            "request": _Pool(size=100, max_idle=20, tls=tls),
            # 1,000 screens of three long-polls: more than one process has the CPU for.
            "feed": _Pool(size=3000, max_idle=100, tls=tls),
        }

    def stream(
        self,
        kind: Kind,
        method: str,
        target: bytes,
        headers: Sequence[tuple[bytes, bytes]],
        body: AsyncIterable[bytes] | None,
    ) -> AbstractAsyncContextManager[httpx.Response]:
        """Send ``target`` byte for byte. Iterate ``response.stream`` for the undecoded body."""
        request = httpx.Request(
            method,
            self._url,
            headers=headers,
            content=body,
            extensions={
                "target": target,
                "timeout": _FEED_TIMEOUT if kind == "feed" else _TIMEOUT,
            },
        )
        return self._pools[kind].stream(request)

    async def aclose(self) -> None:
        for pool in self._pools.values():
            await pool.aclose()
