"""The module registry, and the deploy flags that decide which modules this process serves.

Every package in ``apiapp/modules`` that has a ``router.py`` must be listed in ``MODULES``;
the app refuses to start otherwise (FR-10). Flags are read once at startup (FR-15).
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path
from typing import Literal

from .config import Settings

ROLES = ("staff", "public")
PROFILES = ("central", "edge")
ROUTE_VALUES = ("legacy", "fastapi")

ModuleStatus = Literal["on", "readonly", "off"]

# Migration groups accepted by MODULE_ROUTES and the route each one takes when the variable
# does not name it (FR-14). A group is added here by the plan item that starts moving it.
GROUP_DEFAULTS: Mapping[str, str] = {"couch": "fastapi", "incidents": "fastapi"}


class FlagError(ValueError):
    """A deploy flag or the registry is wrong; the service must not start."""


@dataclass(frozen=True)
class Module:
    name: str
    roles: frozenset[str]
    # Where the module's paths live. Descriptive only: modules share prefixes, so never use
    # them to decide whether a request belongs to a module.
    prefixes: tuple[str, ...]
    profiles: frozenset[str]
    edge_readonly: bool = False
    group: str | None = None
    # Document types whose rules this module holds. While its group runs here, nothing else may
    # write them (FR-25).
    doc_types: tuple[str, ...] = ()


def _public(name: str, *prefixes: str) -> Module:
    """A module backed by MongoDB, which exists on central only."""
    return Module(name, frozenset({"public"}), prefixes, frozenset({"central"}))


MODULES: tuple[Module, ...] = (
    Module("health", frozenset(ROLES), ("/v1/health",), frozenset(PROFILES)),
    Module(
        "couch_gateway",
        frozenset({"staff"}),
        ("/api/couch",),
        frozenset(PROFILES),
        group="couch",
    ),
    Module("module_status", frozenset({"staff"}), ("/api/v1/modules",), frozenset(PROFILES)),
    Module(
        "incidents",
        frozenset({"staff"}),
        ("/api/v1/incidents",),
        frozenset(PROFILES),
        group="incidents",
        doc_types=("shelter_incident",),
    ),
    _public("announcements", "/public/v1/announcements"),
    _public("api_keys", "/v1/admin/api-keys"),
    _public("auth", "/v1/auth"),
    _public("config", "/public/v1/config"),
    _public("donations", "/public/v1/donations"),
    _public("evacuee", "/public/v1/occupants"),
    _public("external", "/external/v1"),
    _public("integrations_m5", "/v1/integrations"),
    _public("integrations_m6", "/v1/integrations"),
    _public("needs", "/public/v1/needs"),
    _public("shelter", "/public/v1/shelters"),
    _public("thirdparty_auth", "/external"),
    _public("thirdparty_bookings", "/external"),
    _public("thirdparty_clients_admin", "/v1/admin/thirdparty-clients"),
    _public("thirdparty_locations", "/external"),
    _public("thirdparty_occupancy", "/external"),
    _public("thirdparty_occupants", "/external"),
    _public("thirdparty_person_search", "/external"),
    _public("thirdparty_residency", "/external"),
    _public("thirdparty_stock", "/external"),
    _public("thirdparty_summary", "/external"),
    _public("transparency", "/public/v1/transparency"),
    # Its staff surface stays here too: the data is in MongoDB.
    _public(
        "unassigned_registrations",
        "/public/v1/unassigned-registrations",
        "/staff/v1/unassigned-registrations",
    ),
    _public("volunteers", "/public/v1"),
)


@dataclass(frozen=True)
class DeployFlags:
    role: str
    profile: str
    modules_off: frozenset[str] = frozenset()
    routes: Mapping[str, str] = field(default_factory=lambda: dict(GROUP_DEFAULTS))

    @cached_property
    def moved_doc_types(self) -> frozenset[str]:
        """Document types that only their module may write here (FR-25)."""
        return frozenset(
            doc_type
            for module in MODULES
            if module.group and self.routes[module.group] == "fastapi"
            for doc_type in module.doc_types
        )

    def offered(self, module: Module) -> ModuleStatus:
        """What this deployment does with a module, in whichever of its processes it runs."""
        if self.profile not in module.profiles or module.name in self.modules_off:
            return "off"
        if module.edge_readonly and self.profile == "edge":
            return "readonly"
        return "on"

    def status(self, module: Module) -> ModuleStatus:
        """What this process does with a module: a module of the other role is off here."""
        return self.offered(module) if self.role in module.roles else "off"


def _one_of(values: Iterable[str]) -> str:
    return ", ".join(sorted(values))


def _choice(name: str, value: str, accepted: tuple[str, ...], default: str, prod: bool) -> str:
    value = value.strip()
    if not value and not prod:
        return default
    if value not in accepted:
        problem = f"is {value!r}" if value else "is empty"
        raise FlagError(f"{name} {problem}; accepted values: {_one_of(accepted)}")
    return value


def _items(value: str) -> list[str]:
    return [item for part in value.split(",") if (item := part.strip())]


def _parse_modules_off(value: str, modules: Iterable[Module]) -> frozenset[str]:
    known = {module.name for module in modules}
    names = frozenset(_items(value))
    if unknown := names - known:
        raise FlagError(
            f"MODULES_OFF has unknown module {_one_of(unknown)}; accepted values: {_one_of(known)}"
        )
    return names


def _parse_module_routes(value: str) -> dict[str, str]:
    chosen: dict[str, str] = {}
    for item in _items(value):
        group, _, route = (part.strip() for part in item.partition("="))
        if group not in GROUP_DEFAULTS:
            raise FlagError(
                f"MODULE_ROUTES has unknown group {group!r}; "
                f"accepted groups: {_one_of(GROUP_DEFAULTS)}"
            )
        if route not in ROUTE_VALUES:
            raise FlagError(
                f"MODULE_ROUTES has {route!r} for group {group!r}; "
                f"accepted values: {_one_of(ROUTE_VALUES)}"
            )
        if group in chosen:
            raise FlagError(f"MODULE_ROUTES names group {group!r} more than once")
        chosen[group] = route
    return {**GROUP_DEFAULTS, **chosen}


def resolve_flags(settings: Settings, modules: Iterable[Module] = MODULES) -> DeployFlags:
    """Validate the deploy flags. Raises ``FlagError`` naming the variable and its values.

    Only production needs API_ROLE and DEPLOY_PROFILE spelled out; elsewhere an empty value
    means public + central.
    """
    prod = settings.APP_ENV == "prod"
    role = _choice("API_ROLE", settings.API_ROLE, ROLES, "public", prod)
    profile = _choice("DEPLOY_PROFILE", settings.DEPLOY_PROFILE, PROFILES, "central", prod)
    if role == "public" and profile == "edge":
        raise FlagError(
            "API_ROLE=public cannot run with DEPLOY_PROFILE=edge (no MongoDB there); "
            "use API_ROLE=staff or DEPLOY_PROFILE=central"
        )
    return DeployFlags(
        role=role,
        profile=profile,
        modules_off=_parse_modules_off(settings.MODULES_OFF, modules),
        routes=_parse_module_routes(settings.MODULE_ROUTES),
    )


def check_registered(modules_dir: Path, modules: Iterable[Module] = MODULES) -> None:
    """Fail when a package in ``modules_dir`` has a ``router.py`` but no registry entry."""
    found = {path.parent.name for path in modules_dir.glob("*/router.py")}
    if missing := found - {module.name for module in modules}:
        raise FlagError(
            f"Module {_one_of(missing)} has a router.py but is not in MODULES "
            "(apiapp/core/modules.py)"
        )
