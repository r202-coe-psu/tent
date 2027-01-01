"""``GET /api/v1/modules``: what this deployment offers, for the web app to hide menus (FR-13).

It informs and enforces nothing: ``core/router.py`` refuses the requests of a disabled module.
"""

from fastapi import APIRouter, Depends, Request, Response

from ...core.modules import MODULES, DeployFlags
from ..couch_gateway.session import require_couch_session
from .schemas import ModulesResponse

router = APIRouter(
    prefix="/api/v1/modules", tags=["Modules"], dependencies=[Depends(require_couch_session)]
)


@router.get("", response_model=ModulesResponse, summary="Module status")
async def list_modules(request: Request, response: Response) -> ModulesResponse:
    flags: DeployFlags = request.app.state.flags
    response.headers["Cache-Control"] = "no-store"
    return ModulesResponse(
        profile=flags.profile,
        modules={module.name: flags.offered(module) for module in MODULES},
        routes=dict(flags.routes),
    )
