"""Which staff may work the registration desk of the shelter their session is scoped to."""

import pytest
from fastapi import HTTPException

from apiapp.core.staff_session import (
    StaffSession,
    _shelter_code_from_roles,
    require_registration_staff,
)


def session_of(*roles: str) -> StaffSession:
    """Scope the session the way `require_staff_session` does."""
    return StaffSession(
        name="staff",
        roles=list(roles),
        shelter_code=_shelter_code_from_roles(list(roles)),
        is_sa=False,
    )


@pytest.mark.parametrize("capability", ["registration_staff", "shelter_manager"])
async def test_accepts_the_capability_held_at_the_session_shelter(capability: str) -> None:
    session = session_of("shelter:SH001", f"SH001:{capability}")
    assert await require_registration_staff(session) is session


async def test_refuses_another_capability() -> None:
    with pytest.raises(HTTPException) as refused:
        await require_registration_staff(session_of("shelter:SH001", "SH001:kitchen_staff"))
    assert refused.value.status_code == 403


@pytest.mark.xfail(
    strict=True,
    reason="a capability held at any shelter counts at the session's shelter; CouchDB refuses it",
)
@pytest.mark.parametrize(
    "roles",
    [
        ("shelter:SH001", "SH001:kitchen_staff", "shelter:SH002", "SH002:registration_staff"),
        ("shelter:SH001", "SH001:kitchen_staff", "shelter:SH002", "SH002:shelter_manager"),
        ("shelter:SH001", "shelter:SH002", "registration_staff"),
    ],
    ids=["registration_staff elsewhere", "shelter_manager elsewhere", "bare role, two shelters"],
)
async def test_refuses_a_capability_held_elsewhere(roles: tuple[str, ...]) -> None:
    with pytest.raises(HTTPException) as refused:
        await require_registration_staff(session_of(*roles))
    assert refused.value.status_code == 403
