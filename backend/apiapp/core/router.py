"""
Router initialization - auto-discovery from modules, filtered by the module registry
"""

import importlib
import pkgutil

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.routing import iter_route_contexts
from loguru import logger
from starlette.types import Receive, Scope, Send

from ..core.config import Settings
from .modules import MODULES, DeployFlags, Module

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _discover_routers(
    modules_package_name: str = "apiapp.modules",
) -> list[tuple[str, APIRouter]]:
    """Discover all routers from modules/*/router.py as ``(module name, router)``

    A module without a ``router.py`` is skipped silently (expected). Any other
    failure while importing it (e.g. a missing symbol or dependency) is logged
    at ERROR with a traceback so its routes do not vanish unnoticed.
    """
    routers = []

    try:
        modules_package = importlib.import_module(modules_package_name)

        for _, module_name, ispkg in pkgutil.iter_modules(
            modules_package.__path__, modules_package.__name__ + "."
        ):
            if not ispkg:
                continue

            router_path = f"{module_name}.router"
            try:
                router_module = importlib.import_module(router_path)
            except ModuleNotFoundError as e:
                # Only the probed `router` module itself being absent means "no router".
                if e.name != router_path:
                    logger.exception(f"Failed to import router module {router_path}: {e!r}")
                continue
            except Exception as e:
                logger.exception(f"Failed to import router module {router_path}: {e!r}")
                continue

            name = module_name.split(".")[-1]
            if hasattr(router_module, "router"):
                router = router_module.router
                if isinstance(router, APIRouter):
                    routers.append((name, router))
            # Optional second surface (e.g. `/staff/v1/*` alongside `/public/v1/*`).
            if hasattr(router_module, "staff_router"):
                staff_router = router_module.staff_router
                if isinstance(staff_router, APIRouter):
                    routers.append((name, staff_router))

    except Exception as e:
        logger.error(f"Failed to discover routers: {e}")

    return routers


def _forbidden(code: str, message: str) -> HTTPException:
    # The `error` object is what every envelope in `http_error.py` knows how to unwrap.
    return HTTPException(status_code=403, detail={"error": {"code": code, "message": message}})


class _DisabledEndpoint:
    """Answers 403 for a path of a module this process does not serve.

    An ASGI object rather than a function, so Starlette routes every method to it, and not an
    ``APIRoute``, so it stays out of the OpenAPI schema.
    """

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        raise _forbidden("MODULE_DISABLED", "This module is not enabled on this server")


async def _reject_writes(request: Request) -> None:
    if request.method not in _SAFE_METHODS:
        raise _forbidden("MODULE_READ_ONLY", "This module is read-only on this server")


def init_routers(
    app: FastAPI,
    settings: Settings,
    flags: DeployFlags,
    modules: tuple[Module, ...] = MODULES,
    modules_package_name: str = "apiapp.modules",
) -> None:
    """Include the routers the flags allow, then a 403 for each path of the other modules."""
    registry = {module.name: module for module in modules}
    disabled: list[APIRouter] = []

    logger.info(f"Routers for role={flags.role} profile={flags.profile}:")
    for name, router in _discover_routers(modules_package_name):
        status = flags.status(registry[name])
        logger.info(f"  - {name}: {status}")
        if status == "off":
            disabled.append(router)
            continue
        dependencies = [Depends(_reject_writes)] if status == "readonly" else None
        app.include_router(router, prefix=settings.API_PREFIX, dependencies=dependencies)

    # After every enabled router, so an enabled path always wins. Exact paths, not prefixes:
    # several modules share `/external` and `volunteers` sits at `/public/v1`.
    endpoint = _DisabledEndpoint()
    for router in disabled:
        for route in iter_route_contexts(router.routes):
            app.add_route(f"{settings.API_PREFIX}{route.path}", endpoint, include_in_schema=False)
