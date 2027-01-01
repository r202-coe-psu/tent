from http import HTTPStatus

from fastapi.exception_handlers import http_exception_handler
from loguru import logger
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse, PlainTextResponse, Response

_M2_PREFIX = "/external/v1"
_API_V1_PREFIX = "/api/v1/"
# The codes of api-contract §2 that are not simply the name of the status.
_API_V1_CODES = {401: "UNAUTHENTICATED", 422: "VALIDATION"}


def is_api_v1(path: str) -> bool:
    """The task endpoints of the web app, which answer errors as api-contract §2 says."""
    return path.startswith(_API_V1_PREFIX)


def _is_partner_path(path: str) -> bool:
    """Partner OAuth plane under /external — exclude legacy M2 /external/v1."""
    return path.startswith("/external") and not path.startswith(_M2_PREFIX)


def _partner_error_body(exc: StarletteHTTPException) -> dict:
    if isinstance(exc.detail, dict) and "error" in exc.detail:
        inner = exc.detail["error"]
        code = inner.get("code")
        body: dict = {"status": exc.status_code, "message": inner.get("message", "")}
        if code:
            body["code"] = code
        if "detail" in inner:
            body["detail"] = inner["detail"]
        if code == "location_not_found":
            body["result"] = []
        return body
    return {"status": exc.status_code, "message": str(exc.detail)}


async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    path = request.url.path
    # Keep the exception's headers (e.g. `WWW-Authenticate: Bearer` on 401), as Starlette's
    # default handler does.
    headers = exc.headers
    if path.startswith(_M2_PREFIX) or is_api_v1(path):
        if isinstance(exc.detail, dict) and "error" in exc.detail:
            return JSONResponse(exc.detail, status_code=exc.status_code, headers=headers)
        code = "error"
        if is_api_v1(path):
            code = _API_V1_CODES.get(exc.status_code) or HTTPStatus(exc.status_code).name
        return JSONResponse(
            {"error": {"code": code, "message": str(exc.detail)}},
            status_code=exc.status_code,
            headers=headers,
        )
    if _is_partner_path(path):
        return JSONResponse(_partner_error_body(exc), status_code=exc.status_code, headers=headers)
    return JSONResponse({"errors": [exc.detail]}, status_code=exc.status_code, headers=headers)


async def routing_error_handler(request: Request, exc: StarletteHTTPException) -> Response:
    """The 404 and 405 of the router itself, which are not FastAPI's ``HTTPException``."""
    if is_api_v1(request.url.path):
        return await http_error_handler(request, exc)
    return await http_exception_handler(request, exc)


async def unhandled_error_handler(request: Request, exc: Exception) -> Response:
    """Uncaught exceptions — partner plane gets its envelope (CR-154 `internal_error`);
    every other path keeps Starlette's default plain-text 500."""
    logger.exception(f"unhandled error on {request.method} {request.url.path}: {exc!r}")
    if _is_partner_path(request.url.path):
        return JSONResponse(
            {"status": 500, "message": "Internal error", "code": "internal_error"},
            status_code=500,
        )
    return PlainTextResponse("Internal Server Error", status_code=500)
