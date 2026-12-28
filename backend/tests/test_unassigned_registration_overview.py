"""#1815 — the SA overview counts and pages the open queue in MongoDB."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from tent_model.unassigned_registration import (
    UnassignedHousehold,
    UnassignedMember,
    UnassignedPet,
    UnassignedRegistration,
)

from apiapp.core.staff_session import StaffSession, require_system_admin

BASE = "/staff/v1/unassigned-registrations"


@pytest.fixture
async def sa_client(app, client: AsyncClient):
    app.dependency_overrides[require_system_admin] = lambda: StaffSession(
        name="sa", roles=["system_admin"], shelter_code=None, is_sa=True
    )
    yield client
    app.dependency_overrides.pop(require_system_admin, None)


def _member(key: str, **overrides) -> UnassignedMember:
    return UnassignedMember(
        **{
            "reserved_evacuee_id": f"evacuee:{key}",
            "first_name": f"ชื่อ{key}",
            "last_name": "ทดสอบ",
            "gender": None,
            **overrides,
        }
    )


async def _queue(
    key: str, *, age_minutes: int, members: list[UnassignedMember], **household
) -> None:
    await UnassignedRegistration(
        id=key,
        reserved_household_id=f"household:{key}",
        members=members,
        household=UnassignedHousehold(**{"province": "สงขลา", **household}),
        registered_via="web",
        created_at=datetime.now(UTC) - timedelta(minutes=age_minutes),
    ).insert()


@pytest.fixture
async def queue() -> None:
    await _queue(
        "a",
        age_minutes=1,
        district="หาดใหญ่",
        members=[
            _member("a1", status="claimed", first_name="คนรับแล้ว"),
            _member("a2", birth_year=2500, phone="0812345678"),
            _member("a3", country="MYANMAR"),
        ],
    )
    await _queue("b", age_minutes=2, district="สะเดา", members=[_member("b1", birth_year=2560)])
    # Pets only: listed as a registration, but adds nobody to the counts.
    await _queue(
        "c",
        age_minutes=3,
        district="สะเดา",
        members=[_member("c1", status="cancelled")],
        pets=[UnassignedPet(species="cat")],
    )
    # Status still open but nothing left to claim: not listed, though /stats counts the document.
    await _queue("d", age_minutes=4, members=[_member("d1", status="claimed")])


async def _get(client: AsyncClient, path: str, **params) -> dict:
    response = await client.get(f"{BASE}{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


async def test_list_pages_in_the_database(sa_client: AsyncClient, queue: None) -> None:
    body = await _get(sa_client, "", limit=1, offset=1)

    assert [item["id"] for item in body["items"]] == ["b"]
    assert (body["total"], body["open_member_count"]) == (3, 3)


@pytest.mark.parametrize(
    ("query", "found"),
    [
        ("ชื่อa2", ["a"]),
        ("081-234", ["a"]),
        ("household:a", []),
        ("b", ["b"]),
        ("คนรับแล้ว", []),
        ("(", []),
    ],
)
async def test_list_searches_open_members(
    sa_client: AsyncClient, queue: None, query: str, found: list[str]
) -> None:
    body = await _get(sa_client, "", q=query)

    assert [item["id"] for item in body["items"]] == found


async def test_members_page_is_newest_first_with_a_total(
    sa_client: AsyncClient, queue: None
) -> None:
    body = await _get(sa_client, "/members", limit=2, offset=1)

    assert [row["reserved_evacuee_id"] for row in body["items"]] == ["evacuee:a3", "evacuee:b1"]
    assert body["total"] == 3
    # The household label falls back to the first *open* member.
    assert body["items"][0]["head_first_name"] == "ชื่อa2"


@pytest.mark.parametrize(
    ("params", "found"),
    [
        ({"country": "myanmar"}, ["a3"]),
        ({"birth_year_from": 2550, "birth_year_to": 2565}, ["b1"]),
        ({"birth_year_to": 2510}, ["a2"]),
        ({"birth_year_from": 2600, "include_missing_birth_year": True}, ["a3"]),
        ({"household_id": "household:b"}, ["b1"]),
        ({"district": "สะเดา"}, ["b1"]),
    ],
)
async def test_members_filters(
    sa_client: AsyncClient, queue: None, params: dict, found: list[str]
) -> None:
    body = await _get(sa_client, "/members", **params)

    assert [row["reserved_evacuee_id"] for row in body["items"]] == [f"evacuee:{k}" for k in found]
    assert body["total"] == len(found)


async def test_residence_counts_and_stats(sa_client: AsyncClient, queue: None) -> None:
    body = await _get(sa_client, "/residence-counts")

    assert {(row["district"], row["open_members"]) for row in body["items"]} == {
        ("หาดใหญ่", 2),
        ("สะเดา", 1),
    }
    assert await _get(sa_client, "/stats") == {"open_registrations": 4, "open_members": 3}


@pytest.mark.parametrize("path", ["/members", "/residence-counts"])
async def test_overview_reads_need_a_session(client: AsyncClient, path: str) -> None:
    response = await client.get(f"{BASE}{path}")

    assert response.status_code == 401
