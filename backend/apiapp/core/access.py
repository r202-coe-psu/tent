"""Who may do what, from the roles CouchDB reports: ``frontend/src/lib/auth/roles.ts`` in Python.

Only the functions some module needs are here; port the next one when a module needs it. Do not use
the helpers of ``staff_session.py`` instead: they accept a role held in another shelter.
"""

from collections.abc import Sequence

_ADMIN_ROLES = {"system_admin", "_admin"}


def is_system_admin(roles: Sequence[str]) -> bool:
    return not _ADMIN_ROLES.isdisjoint(roles)


def has_capability(roles: Sequence[str], shelter_code: str, capability: str) -> bool:
    """True when ``capability`` is held in this shelter; system admins hold all of them.

    A bare role (``security_officer``, from before CR-093) counts only for an account with one
    shelter.
    """
    if is_system_admin(roles):
        return True
    shelters = [role for role in roles if role.startswith("shelter:")]
    if f"shelter:{shelter_code}" not in shelters:
        return False
    return f"{shelter_code}:{capability}" in roles or (len(shelters) == 1 and capability in roles)


def is_shelter_manager(roles: Sequence[str], shelter_code: str) -> bool:
    return has_capability(roles, shelter_code, "shelter_manager")


def can_access_incidents(roles: Sequence[str], shelter_code: str) -> bool:
    return is_shelter_manager(roles, shelter_code) or has_capability(
        roles, shelter_code, "security_officer"
    )
