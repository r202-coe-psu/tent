"""One CouchDB database, read and written as the signed-in user.

For the task endpoints under ``/api/v1``. CouchDB checks every request again with the user's own
session (``validate_doc_update``); there is no credential here to fall back to.
"""

import json
from collections.abc import AsyncIterator
from typing import Annotated, Any
from urllib.parse import quote

import httpx
from fastapi import Depends, HTTPException, Query, Request
from loguru import logger

from ...core.exceptions import AuthError, NoPermission, NotFoundError
from .session import CouchSession, require_couch_session
from .upstream import CouchUpstream

Doc = dict[str, Any]
SignedIn = Annotated[CouchSession, Depends(require_couch_session)]
# SHELTER_CODE_PATTERN (frontend/src/lib/db/model.ts). It becomes part of a database name.
ShelterCode = Annotated[str, Query(pattern=r"^SH[0-9]{3,}$", max_length=32, examples=["SH001"])]


class DocumentConflict(Exception):
    """Somebody else wrote this document since it was read."""


class CouchDatabase:
    def __init__(self, upstream: CouchUpstream, session: CouchSession, name: str) -> None:
        self._upstream = upstream
        self._session = session
        self._name = name

    async def get(self, doc_id: str) -> Doc | None:
        status, body = await self._request("GET", f"/{quote(doc_id, safe='')}")
        return None if status == 404 else body

    async def all_of_type(self, doc_type: str) -> list[Doc]:
        """Every document whose id starts with ``{doc_type}:``, in the order of their ids."""
        start, end = (quote(json.dumps(f"{doc_type}:{last}")) for last in ("", "\ufff0"))
        status, body = await self._request(
            "GET", f"/_all_docs?include_docs=true&startkey={start}&endkey={end}"
        )
        if status == 404:
            raise NotFoundError("ไม่พบศูนย์นี้")
        docs = (row.get("doc") for row in body["rows"])
        return [doc for doc in docs if doc and doc.get("type") == doc_type]

    async def put(self, doc: Doc) -> Doc:
        """Store ``doc`` and return it as stored. Raises ``DocumentConflict``."""
        # `stampWriter` of the web app: shelter databases and the catalog name their writer.
        if self._name.startswith("shelter_") or self._name == "catalog":
            doc = {**doc, "updated_by": self._session.name}
        status, body = await self._request("PUT", f"/{quote(doc['_id'], safe='')}", doc)
        if status == 404:
            raise NotFoundError("ไม่พบศูนย์นี้")
        if status == 409:
            raise DocumentConflict
        return {**doc, "_rev": body["rev"]}

    async def _request(self, method: str, path: str, doc: Doc | None = None) -> tuple[int, Any]:
        """Status and body of a success, a 404 or a 409. Anything else is raised."""
        headers = [(b"accept", b"application/json"), (b"cookie", self._session.cookie)]
        content = None
        if doc is not None:
            payload = json.dumps(doc).encode()
            headers += [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(payload)).encode()),
            ]
            content = _once(payload)
        target = f"/{self._name}{path}".encode()
        try:
            async with self._upstream.stream(
                "request", method, target, headers, content
            ) as response:
                status = response.status_code
                body = json.loads(b"".join([chunk async for chunk in response.stream]))
        except (httpx.HTTPError, ValueError) as error:
            # The type only: a message can quote a header or the document.
            logger.warning(f"CouchDB failed a {method}: {type(error).__name__}")
            raise _unavailable() from None

        if status < 300 or status in {404, 409}:
            return status, body
        if status == 401:
            raise AuthError("You are not signed in")
        if status == 403:
            # Before a write the database was read, so a refused write is a rule about the document
            # and CouchDB's reason says which.
            refused = method == "PUT" and body.get("reason")
            raise NoPermission(refused or "ไม่มีสิทธิ์ใช้ข้อมูลของศูนย์นี้")
        logger.warning(f"CouchDB answered a {method} with {status}")
        raise _unavailable()


async def _once(payload: bytes) -> AsyncIterator[bytes]:
    yield payload


def _unavailable() -> HTTPException:
    return HTTPException(503, "CouchDB cannot be reached")


def shelter_database(
    request: Request, session: SignedIn, shelter_code: ShelterCode
) -> CouchDatabase:
    """Dependency: the database of ``?shelter_code=``."""
    upstream: CouchUpstream = request.app.state.couch_upstream
    return CouchDatabase(upstream, session, f"shelter_{shelter_code.lower()}")


ShelterDatabase = Annotated[CouchDatabase, Depends(shelter_database)]
