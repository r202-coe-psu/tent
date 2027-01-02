"""Writes the gateway refuses because the group of the document runs in FastAPI (FR-25).

Its rules are in the group's own module; a write through here would go around them. With the group
back on ``legacy`` the web app writes these documents through the gateway again.

The Node side is ``frontend/src/lib/server/gateway/moved-writes.ts``. Both run the ``moved`` cases
of ``backend/tests/fixtures/couch_gateway_cases.json``.
"""

import json
from collections.abc import Collection
from urllib.parse import unquote


def writes_moved_document(method: str, raw_path: bytes, moved: Collection[str]) -> bool:
    """For a path ``classify`` accepts: a PUT or DELETE of a document (or its attachment) of a
    ``moved`` type. The type is the start of the id, which CouchDB's own rule enforces."""
    if method not in {"PUT", "DELETE"}:
        return False
    _, _, doc_id, *_ = [*raw_path.decode("ascii").split("/"), ""]
    return unquote(doc_id).partition(":")[0] in moved


def is_bulk_write(raw_path: bytes) -> bool:
    return raw_path.endswith(b"/_bulk_docs")


def bulk_writes_moved_document(body: bytes, moved: Collection[str]) -> bool:
    """Raises ``ValueError`` when ``body`` is not the JSON of a ``_bulk_docs`` request.

    Of two equal names the last one counts, here and in CouchDB.
    """
    try:
        docs = json.loads(body.decode("utf-8"))["docs"]
        return any(
            str(doc.get("_id")).partition(":")[0] in moved or doc.get("type") in moved
            for doc in docs
        )
    except (AttributeError, KeyError, TypeError, RecursionError) as error:
        raise ValueError("Not a _bulk_docs request") from error
