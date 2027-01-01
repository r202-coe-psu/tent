from fastapi import FastAPI

from ..core.config import Settings
from ..core.modules import DeployFlags
from .cors import init_cors_middleware
from .security import init_security_middleware
from .timing import init_timing_middleware


def init_all_middlewares(app: FastAPI, settings: Settings, flags: DeployFlags) -> None:
    """Initialize all application middlewares"""
    # Staff is called by Node only: no cross-origin callers, and its responses are forwarded
    # as they arrive, so neither CORS nor GZip belongs there.
    if flags.role != "staff":
        init_cors_middleware(app, settings)
    init_security_middleware(app, settings)
    init_timing_middleware(app, settings)
