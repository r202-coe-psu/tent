"""The two middlewares every role has: the user-agent filter and ``X-Process-Time``."""

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from apiapp.core.config import Settings
from apiapp.run import create_app


@pytest.fixture(params=["public", "staff"])
def routed(request: pytest.FixtureRequest) -> FastAPI:
    app = create_app(
        Settings(API_ROLE=request.param, DEPLOY_PROFILE="central", MODULES_OFF="", MODULE_ROUTES="")
    )

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError

    @app.get("/fine")
    async def fine() -> dict[str, bool]:
        return {"ok": True}

    return app


async def test_process_time_and_user_agent_filter(routed: FastAPI) -> None:
    transport = ASGITransport(app=routed, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        fine = await client.get("/fine")
        refused = await client.get("/fine", headers={"User-Agent": "Wget/1.21"})
        failed = await client.get("/boom")

    assert fine.json() == {"ok": True}
    assert float(fine.headers["x-process-time"]) >= 0
    assert refused.status_code == 406
    assert refused.json() == {"detail": "Client is not allow to uses."}
    assert "x-process-time" in refused.headers
    # The handler for uncaught errors sits outside them.
    assert (failed.status_code, failed.text) == (500, "Internal Server Error")
    assert "x-process-time" not in failed.headers
