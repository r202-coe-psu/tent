import logging
from types import FrameType
from typing import cast

from loguru import logger


class InterceptHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:  # pragma: no cover
        # Get corresponding Loguru level if it exists
        try:
            level = logger.level(record.levelname).name
        except ValueError:
            level = str(record.levelno)

        # Find caller from where originated the logged message
        frame, depth = logging.currentframe(), 2
        while frame.f_code.co_filename == logging.__file__:  # noqa: WPS609
            frame = cast(FrameType, frame.f_back)
            depth += 1

        logger.opt(depth=depth, exception=record.exc_info).log(
            level,
            record.getMessage(),
        )


class _QueryStringFilter(logging.Filter):
    """Cut ``?...`` from the request paths uvicorn passes as log arguments."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(
                arg.partition("?")[0] if isinstance(arg, str) and arg.startswith("/") else arg
                for arg in record.args
            )
        return True


_query_string_filter = _QueryStringFilter()


def hide_query_strings(hide: bool) -> None:
    """Keep query strings out of uvicorn's request logs, or let them through again.

    Set on the loggers, not on a handler: uvicorn replaces the handlers after the app is
    imported. ``uvicorn.error`` is included because WebSocket handshakes are logged there.
    """
    for name in ("uvicorn.access", "uvicorn.error"):
        target = logging.getLogger(name)
        if hide:
            target.addFilter(_query_string_filter)
        else:
            target.removeFilter(_query_string_filter)
