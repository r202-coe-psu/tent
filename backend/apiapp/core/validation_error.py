from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.constants import REF_PREFIX
from fastapi.openapi.utils import validation_error_response_definition
from pydantic import ValidationError
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.status import HTTP_422_UNPROCESSABLE_CONTENT

from .http_error import is_api_v1


async def http422_error_handler(
    request: Request,
    exc: RequestValidationError | ValidationError,
) -> JSONResponse:
    path = request.url.path
    if is_api_v1(path):
        # Only where and why: an error also holds the value it is about, which may be personal.
        fields = {
            ".".join(str(part) for part in error["loc"][1:]) or str(error["loc"][0]): error["msg"]
            for error in reversed(exc.errors())
        }
        return JSONResponse(
            {
                "error": {
                    "code": "VALIDATION",
                    "message": exc.errors()[0]["msg"],
                    "fields": fields,
                }
            },
            status_code=HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if path.startswith("/external/v1"):
        messages = [
            f"{'.'.join(str(loc) for loc in err.get('loc', []))}: {err.get('msg', '')}"
            for err in exc.errors()
        ]
        return JSONResponse(
            {
                "error": {
                    "code": "validation_error",
                    "message": "Validation failed: " + "; ".join(messages),
                }
            },
            status_code=HTTP_422_UNPROCESSABLE_CONTENT,
        )
    # Partner OAuth plane under /external — exclude legacy M2 /external/v1
    if path.startswith("/external") and not path.startswith("/external/v1"):
        messages = [
            f"{'.'.join(str(loc) for loc in err.get('loc', []))}: {err.get('msg', '')}"
            for err in exc.errors()
        ]
        return JSONResponse(
            {
                "status": HTTP_422_UNPROCESSABLE_CONTENT,
                "message": "; ".join(messages),
                "code": "validation_error",
            },
            status_code=HTTP_422_UNPROCESSABLE_CONTENT,
        )
    return JSONResponse(
        {"errors": jsonable_encoder(exc.errors())},
        status_code=HTTP_422_UNPROCESSABLE_CONTENT,
    )


validation_error_response_definition["properties"] = {
    "errors": {
        "title": "Errors",
        "type": "array",
        "items": {"$ref": f"{REF_PREFIX}ValidationError"},
    },
}
