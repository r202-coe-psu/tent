import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.exceptions import HTTPException, RequestValidationError
from fastapi_pagination import add_pagination
from loguru import logger
from starlette.exceptions import HTTPException as StarletteHTTPException

from .core import http_error, validation_error
from .core.config import Settings, get_settings
from .core.modules import FlagError, check_registered, resolve_flags
from .core.router import init_routers
from .infrastructure.database import close_beanie, init_beanie
from .middlewares.base import init_all_middlewares
from .modules.couch_gateway.upstream import CouchUpstream, parse_couch_url
from .utils.logging import hide_query_strings

MODULES_DIR = Path(__file__).resolve().parent / "modules"


def create_app(settings: Settings | None = None) -> FastAPI:
    # Get project root directory (go up 2 levels from run.py)
    project_root = Path(__file__).resolve().parent.parent

    env_file = (
        ".env"
        if os.getenv("APP_ENV") == "dev"
        else ".env.prod"
        if os.getenv("APP_ENV") == "prod"
        else ".env.test"
    )
    env_path = project_root / env_file
    if not env_path.exists():
        env_path = project_root / ".env"

    # Load environment variables from correct path
    load_dotenv(env_path)
    logger.debug(f"Loading env from: {env_path}")
    logger.debug(f"APP_ENV: {os.getenv('APP_ENV')}")

    settings = settings or get_settings()
    # Checked here, not in the lifespan: a failing import stops `fastapi run --workers N`,
    # while a failing lifespan makes it restart its workers forever.
    check_registered(MODULES_DIR)
    flags = resolve_flags(settings)
    is_staff = flags.role == "staff"
    couch_url = None
    if is_staff:
        try:
            couch_url = parse_couch_url(settings.COUCHDB_URL)
        except ValueError as error:
            raise FlagError(str(error)) from None
    # Staff requests carry sessions and personal data: no query strings in the access log, and no
    # variable values in tracebacks.
    settings.configure_logging(show_values=not is_staff)
    hide_query_strings(is_staff)

    # Debug: print settings and which fields came from environment
    def _mask_sensitive(key: str, value: object) -> str:
        try:
            s = str(value)
        except Exception:
            return "<unrepresentable>"
        if any(t in key.upper() for t in ("SECRET", "KEY", "PASSWORD", "TOKEN", "DATABASE", "URI")):
            return "<sensitive>"
        return s

    try:
        all_settings = settings.model_dump()
    except Exception:
        # fallback for older pydantic versions
        all_settings = getattr(settings, "dict", lambda: {})()

    fields_set = getattr(settings, "model_fields_set", None) or getattr(
        settings, "__pydantic_fields_set__", set()
    )

    logger.debug(f"Settings loaded from: {env_path}")
    if fields_set:
        logger.debug(f"Fields loaded from env ({len(fields_set)}): {', '.join(sorted(fields_set))}")
        for k in sorted(fields_set):
            v = _mask_sensitive(k, all_settings[k])
            logger.debug(f"{k}={v}")
    else:
        logger.debug("No fields loaded from env")

    app = FastAPI(lifespan=lifespan, **settings.fastapi_kwargs)
    app.state.settings = settings
    app.state.flags = flags
    app.state.couch_url = couch_url
    app.add_exception_handler(HTTPException, http_error.http_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_error.routing_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error.http422_error_handler)
    app.add_exception_handler(Exception, http_error.unhandled_error_handler)
    init_all_middlewares(app, settings=settings, flags=flags)
    app.router.lifespan_context = lifespan

    return app


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = app.state.settings
    flags = app.state.flags
    uses_mongo = flags.role == "public"
    if uses_mongo:
        await init_beanie(settings)
    else:
        app.state.couch_upstream = CouchUpstream(app.state.couch_url)
    init_routers(app, settings, flags)
    use_route_names_as_operation_ids(app)
    add_pagination(app)
    try:
        yield
    finally:
        if uses_mongo:
            await close_beanie()
        else:
            await app.state.couch_upstream.aclose()


def use_route_names_as_operation_ids(app: FastAPI) -> None:
    """
    Simplify operation IDs so that generated API clients have simpler function
    names.

    Should be called only after all routes have been added.
    """
    for route in app.routes:
        if hasattr(route, "operation_id"):
            route.operation_id = route.name
