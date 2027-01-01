"""A CouchDB that remembers documents, for the tests of modules that read and write as a user.

It checks the revision of a write and who may open a database. It does not run
``validate_doc_update``: that is what the contract suites of the web app are for.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from test_couch_gateway import FakeCouch

Doc = dict[str, Any]


class CouchStore(FakeCouch):
    def __init__(self, name: str | None, *roles: str) -> None:
        super().__init__(answer=self._answer)
        self.user: Doc = {"name": name, "roles": list(roles)}
        self.databases: dict[str, dict[str, Doc]] = {"shelter_sh001": {}, "shelter_sh002": {}}
        # Runs before each write, to let somebody else write first or to refuse it.
        self.before_put: Callable[[Doc], tuple[int, Doc] | None] = lambda doc: None

    @property
    def docs(self) -> dict[str, Doc]:
        return self.databases["shelter_sh001"]

    def store(self, doc: Doc, database: str = "shelter_sh001") -> Doc:
        revision = int(doc.get("_rev", "0-").split("-")[0]) + 1
        stored = {**doc, "_rev": f"{revision}-x"}
        self.databases[database][doc["_id"]] = stored
        return stored

    async def _answer(self, _: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        request = self.received[-1]
        status, body = self._handle(request.method, request.target, request.body)
        payload = json.dumps(body).encode()
        head = f"HTTP/1.1 {status} x\r\nContent-Length: {len(payload)}\r\nConnection: close\r\n\r\n"
        writer.write(head.encode() + payload)
        await writer.drain()

    def _handle(self, method: str, target: str, body: bytes) -> tuple[int, Any]:
        url = urlsplit(target)
        database, _, rest = url.path[1:].partition("/")
        if database == "_session":
            return 200, {"ok": True, "userCtx": self.user}
        docs = self.databases.get(database)
        if docs is None:
            return 404, {"error": "not_found", "reason": "Database does not exist."}
        member = f"shelter:{database.removeprefix('shelter_').upper()}"
        if not {member, "system_admin"} & set(self.user["roles"]):
            reason = "You are not allowed to access this db."
            return 403, {"error": "forbidden", "reason": reason}
        if rest == "_all_docs":
            query = parse_qs(url.query)
            start, end = (json.loads(query[key][0]) for key in ("startkey", "endkey"))
            found = sorted(doc_id for doc_id in docs if start <= doc_id <= end)
            return 200, {"rows": [{"id": doc_id, "doc": docs[doc_id]} for doc_id in found]}

        doc_id = unquote(rest)
        if method == "PUT":
            doc = json.loads(body)
            if refused := self.before_put(doc):
                return refused
            if docs.get(doc_id, {}).get("_rev") != doc.get("_rev"):
                return 409, {"error": "conflict", "reason": "Document update conflict."}
            return 201, {"ok": True, "id": doc_id, "rev": self.store(doc, database)["_rev"]}
        if doc_id not in docs:
            return 404, {"error": "not_found", "reason": "missing"}
        return 200, docs[doc_id]
