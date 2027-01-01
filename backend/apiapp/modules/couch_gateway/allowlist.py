"""Which CouchDB requests the gateway forwards (FR-25). Everything else is refused.

The same cases run against this file and against the Node side of the gateway:
``backend/tests/fixtures/couch_gateway_cases.json``.
"""

import re
import unicodedata
from typing import Literal
from urllib.parse import unquote_to_bytes

Kind = Literal["request", "feed"]

# What ``encodeURIComponent`` leaves alone, plus ":" and the separator. CouchDB reads a raw "+" as
# a space and "#" or "\" would be read differently by each hop, so none of them may arrive raw.
_RAW_PATH = re.compile(rb"(?:/(?:[A-Za-z0-9\-_.~!*'():]|%[0-9A-Fa-f]{2})+)+")
_RAW_QUERY = re.compile(rb"[\x21-\x7e]*")
_ESCAPE = re.compile(r"%[0-9A-Fa-f]{2}")

# SHELTER_CODE_PATTERN (frontend/src/lib/db/model.ts), lowercased as ``getShelterDb`` does. The
# digits are what keeps out `shelter_import_audit` and `shelter_import_queue`.
_DATABASE = re.compile(r"registry|catalog|shelter_sh[0-9]{3,}")
_VIEW = re.compile(r"[A-Za-z0-9_-]+")

# Every parameter of the browser's long-poll, and no other: CouchDB takes the last of two equal
# names, decodes names, and splits on ";" as well as "&", so a rule on `feed` alone is not enough.
_FEED_PARAMS = {
    "feed": re.compile(r"longpoll"),
    "since": re.compile(r"[A-Za-z0-9\-_.~%]+"),
    "include_docs": re.compile(r"true|false"),
    "timeout": re.compile(r"[1-9][0-9]{0,4}"),
}
MAX_FEED_TIMEOUT_MS = 30_000


def classify(method: str, raw_path: bytes, query: bytes) -> Kind | None:
    """How to forward a request, or ``None`` to refuse it.

    ``raw_path`` is the path below the gateway's prefix, exactly as it arrived.
    """
    if not _RAW_PATH.fullmatch(raw_path) or not _RAW_QUERY.fullmatch(query):
        return None

    # Split before decoding, as CouchDB does. Fixed words are compared undecoded: an encoded
    # `_all_docs` falls through to the document id, where the underscore refuses it.
    match raw_path.decode("ascii").split("/")[1:]:
        case ["_up"]:
            return _request_if(method in {"GET"})
        case ["_session"]:
            return _request_if(method in {"GET", "POST", "DELETE"})
        case [database, *rest] if _DATABASE.fullmatch(database):
            return _classify_in_database(method, rest, query.decode("ascii"))
    return None


def _classify_in_database(method: str, rest: list[str], query: str) -> Kind | None:
    match rest:
        case ["_all_docs"]:
            return _request_if(method in {"GET", "POST"})
        case ["_find" | "_bulk_docs"]:
            return _request_if(method == "POST")
        case ["_changes"]:
            return "feed" if method == "GET" and _is_browser_longpoll(query) else None
        case ["_design", "app", "_view", view, "queries"] if _VIEW.fullmatch(view):
            return _request_if(method == "POST")
        case [doc_id] if _is_plain_name(doc_id):
            return _request_if(method in {"GET", "PUT", "DELETE"})
        case [doc_id, attachment] if _is_plain_name(doc_id) and _is_plain_name(attachment):
            return _request_if(method in {"GET", "PUT"})
    return None


def _request_if(allowed: bool) -> Kind | None:
    return "request" if allowed else None


def _is_plain_name(segment: str) -> bool:
    """True for a document id or attachment name that means the same to every reader."""
    try:
        name = unquote_to_bytes(segment).decode("utf-8")
    except UnicodeDecodeError:
        return False
    return not (
        name.startswith("_")
        or _ESCAPE.search(name)
        or any(unicodedata.category(char) == "Cc" for char in name)
        or any(part in {"", ".", ".."} for part in name.split("/"))
    )


def _is_browser_longpoll(query: str) -> bool:
    values: dict[str, str] = {}
    for pair in query.split("&"):
        name, _, value = pair.partition("=")
        pattern = _FEED_PARAMS.get(name)
        if pattern is None or name in values or not pattern.fullmatch(value):
            return False
        values[name] = value
    return (
        "feed" in values and "timeout" in values and int(values["timeout"]) <= MAX_FEED_TIMEOUT_MS
    )
