from fastapi import FastAPI
from fastapi.responses import JSONResponse
from loguru import logger
from starlette import status
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from ..core.config import Settings


class UserAgentFilterMiddleware:
    """Refuse the user agents in ``DISALLOW_AGENTS``.

    Plain ASGI, not ``@app.middleware("http")``: that one ends every response properly, so a
    CouchDB answer that broke off half way would reach the browser looking complete.
    """

    def __init__(self, app: ASGIApp, disallow_agents: list[str]) -> None:
        self.app = app
        self.disallow_agents = disallow_agents

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        user_agent = Headers(scope=scope).get("user-agent", "")
        logger.debug(f"user-agent ==> {user_agent}")

        for agent in self.disallow_agents:
            if agent in user_agent.lower():
                logger.warning({"detail": "Client is not allow to uses."})
                response = JSONResponse(
                    status_code=status.HTTP_406_NOT_ACCEPTABLE,
                    content={"detail": "Client is not allow to uses."},
                )
                await response(scope, receive, send)
                return

        await self.app(scope, receive, send)


def init_security_middleware(app: FastAPI, settings: Settings) -> None:
    """Initialize security middleware for user agent filtering"""
    app.add_middleware(UserAgentFilterMiddleware, disallow_agents=settings.DISALLOW_AGENTS)
