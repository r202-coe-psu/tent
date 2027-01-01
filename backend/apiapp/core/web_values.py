"""Values written the way the web app writes them, so that both paths store the same documents."""

from datetime import UTC, datetime

# What JavaScript's `trim()` removes. Python's `strip()` leaves U+FEFF and takes U+0085 and
# U+001C to U+001F.
_JS_SPACES = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def js_trim(text: str) -> str:
    return text.strip(_JS_SPACES)


def js_length(text: str) -> int:
    """``text.length`` in JavaScript, as the browser and CouchDB count a limit: an emoji is 2."""
    return len(text.encode("utf-16-le")) // 2


def iso_utc(at: datetime) -> str:
    """``Date.toISOString()``: UTC, always three digits of a second, cut and not rounded."""
    return at.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
