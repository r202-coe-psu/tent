import time

from fastapi import FastAPI
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from ..core.config import Settings


class ProcessTimeMiddleware:
    """Add ``X-Process-Time``: the seconds until the response started.

    Plain ASGI for the reason given in ``UserAgentFilterMiddleware``.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        start_time = time.time()

        async def send_with_time(message: Message) -> None:
            if message["type"] == "http.response.start":
                process_time = time.time() - start_time
                MutableHeaders(scope=message)["X-Process-Time"] = f"{process_time:0.6f}"
            await send(message)

        await self.app(scope, receive, send_with_time)


def init_timing_middleware(app: FastAPI, settings: Settings) -> None:
    """Initialize timing middleware for performance monitoring"""
    app.add_middleware(ProcessTimeMiddleware)
