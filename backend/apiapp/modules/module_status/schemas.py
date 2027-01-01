from typing import Literal

from pydantic import BaseModel

from ...core.modules import ModuleStatus


class ModulesResponse(BaseModel):
    profile: Literal["central", "edge"]
    modules: dict[str, ModuleStatus]
    routes: dict[str, Literal["legacy", "fastapi"]]
