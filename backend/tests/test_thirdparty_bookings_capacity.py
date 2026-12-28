"""EXT-008 capacity gate and the `reserved` stay in EXT-009/010 (CR-283, #1244)."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from shelter_factory import insert_shelter
from tent_model.external_booking import ExternalBooking
from tent_model.external_booking_idempotency import ExternalBookingIdempotency
from tent_model.public_person import PublicPerson
from tent_model.public_shelter import PublicShelter
from test_thirdparty_bookings import (
    BYPASS,
    GRANTED,
    URL,
    _booking,
    _cid,
    _create_directly,
    _group,
    _group_payload,
    _idem,
    _log_statuses,
    _person,
    _rows,
)

from apiapp.modules.thirdparty_bookings import use_case


async def _full_shelter(
    *,
    capacity: int = 10,
    hold: int | None = 0,
    by_status: dict[str, int] | None = None,
    **kwargs: Any,
) -> None:
    shelter = await insert_shelter("SH001", **kwargs)
    shelter.capacity = capacity
    shelter.occupancy_reserved = hold
    shelter.occupancy_by_status = by_status
    await shelter.save()


async def _set_hold(hold: int) -> None:
    await PublicShelter.get_pymongo_collection().update_one(
        {"_id": "SH001"}, {"$set": {"occupancy_reserved": hold}}
    )


async def _set_rows(query: dict[str, Any], changes: dict[str, Any]) -> None:
    await ExternalBooking.get_pymongo_collection().update_many(query, {"$set": changes})


async def _assert_full(response: Any) -> None:
    assert response.status_code == 409, response.text
    body = response.json()
    assert body["code"] == "location_full"
    assert body["message"] == "Location does not have enough places left for this booking."
    assert (await _log_statuses())[-1] == "denied_location_full"


async def test_booking_that_exactly_fills_the_shelter_is_accepted(client: AsyncClient) -> None:
    await _full_shelter(capacity=10, hold=7)
    response = await client.post(URL, json=_group_payload(3), headers=GRANTED)
    assert response.status_code == 201, response.text


async def test_one_person_over_is_refused_and_leaves_nothing(client: AsyncClient) -> None:
    await _full_shelter(capacity=10, hold=8)
    response = await client.post(URL, json=_group_payload(3), headers=_idem("over-1"))
    await _assert_full(response)
    assert await _rows() == []
    assert await ExternalBookingIdempotency.find_all().count() == 0
    # The key is free: the same request goes through once a place is released.
    await _set_hold(7)
    retry = await client.post(URL, json=_group_payload(3), headers=_idem("over-1"))
    assert retry.status_code == 201


async def test_pre_registered_people_do_not_take_partner_places(client: AsyncClient) -> None:
    await _full_shelter(capacity=10, hold=2, by_status={"pre_registered": 50, "active": 2})
    response = await client.post(URL, json=_group_payload(8), headers=GRANTED)
    assert response.status_code == 201


async def test_zero_capacity_internal_shelter_is_full(client: AsyncClient) -> None:
    await _full_shelter(capacity=0)
    await _assert_full(await client.post(URL, json=_group_payload(1), headers=GRANTED))


async def test_bypass_books_a_full_shelter_and_is_logged(client: AsyncClient) -> None:
    await _full_shelter(capacity=10, hold=10)
    response = await client.post(URL, json=_group_payload(2), headers=BYPASS)
    assert response.status_code == 201
    assert [row["bypass"] for row in await _rows()] == [True, True]
    assert await _log_statuses() == ["granted_bypass"]


async def test_bypass_with_room_left_is_a_normal_booking(client: AsyncClient) -> None:
    await _full_shelter(capacity=10, hold=8)
    response = await client.post(URL, json=_group_payload(2), headers=BYPASS)
    assert response.status_code == 201
    assert await _log_statuses() == ["granted"]


async def test_bookings_the_hold_has_not_seen_yet_are_counted(client: AsyncClient) -> None:
    """Sequential bookings against a stale Hold: buffered, then written but not re-projected."""
    await _full_shelter(capacity=3, hold=0)
    first = await client.post(URL, json=_group_payload(3), headers=GRANTED)
    assert first.status_code == 201
    second = {"location_code": "SH001", "persons": _group_payload(4)["persons"][3:]}
    await _assert_full(await client.post(URL, json=second, headers=GRANTED))
    await _set_rows({}, {"state": "written", "stay_status": "reserved"})
    await _assert_full(await client.post(URL, json=second, headers=GRANTED))


async def test_rows_already_in_the_hold_are_not_counted_twice(client: AsyncClient) -> None:
    await _full_shelter(capacity=4, hold=3)
    await _group(3, ["written"] * 3)
    await _set_rows({}, {"hold_projected": True})
    fourth = {"location_code": "SH001", "persons": _group_payload(4)["persons"][3:]}
    assert (await client.post(URL, json=fourth, headers=GRANTED)).status_code == 201


@pytest.mark.parametrize("state", ["cancelled", "rejected"])
async def test_finished_rows_do_not_hold_a_place(client: AsyncClient, state: str) -> None:
    await _full_shelter(capacity=1, hold=0)
    await _booking(state=state, cid=_cid(50))
    response = await client.post(URL, json=_group_payload(1), headers=GRANTED)
    assert response.status_code == 201


async def test_replay_after_the_shelter_filled_up_returns_the_original_201(
    client: AsyncClient,
) -> None:
    await _full_shelter(capacity=2, hold=0)
    first = await client.post(URL, json=_group_payload(2), headers=_idem("fill"))
    assert first.status_code == 201
    await _set_hold(2)
    replay = await client.post(URL, json=_group_payload(2), headers=_idem("fill"))
    assert replay.status_code == 201
    assert replay.json() == first.json()


async def test_duplicate_wins_over_full(client: AsyncClient) -> None:
    await _full_shelter(capacity=1, hold=0)
    assert (await client.post(URL, json=_group_payload(1), headers=GRANTED)).status_code == 201
    again = await client.post(URL, json=_group_payload(1), headers=GRANTED)
    assert again.json()["code"] == "duplicate_booking"


# --- row not re-projected since CR-283 ---------------------------------------------------


async def test_legacy_row_sums_the_status_counts(client: AsyncClient) -> None:
    """`occupancy_by_status` gives the same Hold; a row with a `stay_status` is already in it."""
    await _full_shelter(
        capacity=5, hold=None, by_status={"active": 2, "kiosk_registered": 1, "pre_registered": 9}
    )
    await _booking(state="written", cid=_cid(50), evacuee_id="evacuee:seen")
    await _set_rows({}, {"stay_status": "active"})
    await _assert_full(await client.post(URL, json=_group_payload(3), headers=GRANTED))
    assert (await client.post(URL, json=_group_payload(2), headers=GRANTED)).status_code == 201


async def test_row_without_status_counts_uses_projected_persons(client: AsyncClient) -> None:
    await _full_shelter(capacity=3, hold=None)
    await _person(status="active", person_id="evacuee:seen")
    await _booking(state="written", cid=_cid(50), evacuee_id="evacuee:seen", booking_id="BK-A")
    await _booking(state="written", cid=_cid(51), evacuee_id="evacuee:unseen", booking_id="BK-B")
    # Flags left from before the shelter row was purged and re-created do not hide a booking.
    await _set_rows({}, {"hold_projected": True})
    await _assert_full(await client.post(URL, json=_group_payload(2), headers=GRANTED))
    assert (await client.post(URL, json=_group_payload(1), headers=GRANTED)).status_code == 201


# --- overlapping requests ----------------------------------------------------------------


def _single(index: int) -> dict[str, Any]:
    return {"location_code": "SH001", "persons": [_group_payload(index + 1)["persons"][index]]}


async def test_overlapping_requests_never_oversell(client: AsyncClient) -> None:
    await _full_shelter(capacity=3, hold=0)
    results = await asyncio.gather(
        *(client.post(URL, json=_single(i), headers=GRANTED) for i in range(8))
    )
    codes = [r.status_code for r in results]
    assert set(codes) <= {201, 409}
    assert 1 <= codes.count(201) <= 3
    rows = await _rows()
    assert len(rows) == codes.count(201)
    assert all(row["committed"] for row in rows)


async def test_last_place_goes_to_exactly_one_of_two_staged_requests(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Both pass the pre-check and stage before either looks again."""
    await _full_shelter(capacity=1, hold=0)
    real = use_case._staged_group_fits
    both_staged = asyncio.Event()
    arrived = 0

    async def together(*args: Any) -> bool:
        nonlocal arrived
        arrived += 1
        if arrived == 2:
            both_staged.set()
        await both_staged.wait()
        return await real(*args)

    monkeypatch.setattr(use_case, "_staged_group_fits", together)
    results = await asyncio.wait_for(
        asyncio.gather(*(client.post(URL, json=_single(i), headers=GRANTED) for i in range(2))),
        timeout=20,
    )
    assert sorted(r.status_code for r in results) == [201, 409]
    assert next(r for r in results if r.status_code == 409).json()["code"] == "location_full"
    assert len(await _rows()) == 1


async def test_refused_after_staging_leaves_no_rows_and_no_key(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _full_shelter(capacity=1, hold=0)
    real = ExternalBooking.insert_many

    async def filled_meanwhile(*args: Any, **kwargs: Any) -> Any:
        await _set_hold(1)
        return await real(*args, **kwargs)

    monkeypatch.setattr(use_case.ExternalBooking, "insert_many", filled_meanwhile)
    await _assert_full(await client.post(URL, json=_group_payload(1), headers=_idem("late")))
    assert await _rows() == []
    assert await ExternalBookingIdempotency.find_all().count() == 0


async def test_cancel_during_the_recheck_leaves_no_rows_and_no_key(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _full_shelter(capacity=5, hold=0)
    started = asyncio.Event()

    async def hang(*_: Any) -> bool:
        started.set()
        await asyncio.Event().wait()
        return True

    monkeypatch.setattr(use_case, "_staged_group_fits", hang)
    task = asyncio.create_task(_create_directly(_group_payload(2), "gone"))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await _rows() == []
    assert await ExternalBookingIdempotency.find_all().count() == 0


# --- EXT-009 / EXT-010 -------------------------------------------------------------------


@pytest.mark.parametrize("stay", ["reserved", "pre_registered"])
async def test_not_reported_in_booking_shows_its_stay_and_can_be_cancelled(
    client: AsyncClient, stay: str
) -> None:
    await _booking(state="written", evacuee_id="evacuee:E1")
    await _person(status=stay, person_id="evacuee:E1")
    person = (await client.get(f"{URL}/BK-TEST0001", headers=GRANTED)).json()["result"]["persons"]
    assert [(p["booking_status"], p["stay_status"]) for p in person] == [("BOOKED", stay)]

    response = await client.post(f"{URL}/BK-TEST0001/cancel", headers=GRANTED)
    assert response.status_code == 200
    assert (await _rows())[0]["cancel_requested"] is True
    [after] = (await client.get(f"{URL}/BK-TEST0001", headers=GRANTED)).json()["result"]["persons"]
    assert (after["booking_status"], after["stay_status"]) == ("CANCELLED", None)


async def test_status_uses_the_worker_copy_when_the_person_is_not_projected(
    client: AsyncClient,
) -> None:
    await _booking(state="written", evacuee_id="evacuee:E1")
    await _set_rows({}, {"stay_status": "reserved"})
    [person] = (await client.get(f"{URL}/BK-TEST0001", headers=GRANTED)).json()["result"]["persons"]
    assert person["stay_status"] == "reserved"


@pytest.mark.parametrize("projected", [True, False])
@pytest.mark.parametrize(
    ("stay", "shown"),
    [
        ("arriving", "arriving"),
        ("active", "active"),
        ("room_confirmed", "room_confirmed"),
        ("temporary_leave", "temporary_leave"),
        ("transferred", "transferred"),
        ("checked_out", "checked_out"),
        ("deceased", "checked_out"),  # a death is not disclosed on this scope
        ("something_new", None),
    ],
)
async def test_status_shows_the_stay_after_report_in(
    client: AsyncClient, stay: str, shown: str | None, projected: bool
) -> None:
    await _booking(state="written", evacuee_id="evacuee:E1")
    if projected:
        await _person(status=stay, person_id="evacuee:E1")
    else:
        await _set_rows({}, {"stay_status": stay})
    [person] = (await client.get(f"{URL}/BK-TEST0001", headers=GRANTED)).json()["result"]["persons"]
    assert (person["booking_status"], person["stay_status"]) == ("BOOKED", shown)


async def test_reserved_person_is_a_duplicate(client: AsyncClient) -> None:
    await _full_shelter(capacity=5, hold=1)
    await PublicPerson(
        id="evacuee:held",
        shelter_code="SH001",
        first_name="x",
        national_id_hash=use_case.national_id_hash(_cid(0)),
        status="reserved",
        updated_at=datetime.now(UTC),
    ).insert()
    response = await client.post(URL, json=_group_payload(1), headers=GRANTED)
    assert response.json()["code"] == "duplicate_booking"


# --- places are given back, and nothing blocks a shelter for good ------------------------


async def test_reported_in_booking_is_counted_once_and_a_cancel_frees_the_place(
    client: AsyncClient,
) -> None:
    """reserved → active keeps one place; EXT-009 on a buffered row frees it at once."""
    await _full_shelter(capacity=2, hold=1)
    await _booking(state="written", evacuee_id="evacuee:E1", cid=_cid(50))
    await _set_rows({}, {"hold_projected": True, "stay_status": "active"})
    first = await client.post(URL, json=_group_payload(1), headers=GRANTED)
    assert first.status_code == 201
    second = {"location_code": "SH001", "persons": _group_payload(2)["persons"][1:]}
    await _assert_full(await client.post(URL, json=second, headers=GRANTED))

    booking_id = first.json()["result"]["booking_id"]
    cancelled = await client.post(f"{URL}/{booking_id}/cancel", headers=GRANTED)
    assert cancelled.status_code == 200
    assert (await client.post(URL, json=second, headers=GRANTED)).status_code == 201


async def test_rows_left_staged_by_a_crash_stop_blocking_once_swept(client: AsyncClient) -> None:
    """A crashed attempt counts only until the worker's 60 s sweep deletes its rows."""
    await _full_shelter(capacity=1, hold=0)
    await _booking(state="pending", cid=_cid(50), booking_id="BK-0CRASHED", committed=False)
    await _assert_full(await client.post(URL, json=_group_payload(1), headers=GRANTED))
    assert [row["booking_id"] for row in await _rows()] == ["BK-0CRASHED"]
    await ExternalBooking.get_pymongo_collection().delete_many({"committed": False})
    assert (await client.post(URL, json=_group_payload(1), headers=GRANTED)).status_code == 201


async def test_other_shelters_bookings_do_not_count(client: AsyncClient) -> None:
    await _full_shelter(capacity=1, hold=0)
    await _booking(state="written", cid=_cid(50))
    await _set_rows({}, {"shelter_code": "SH002"})
    assert (await client.post(URL, json=_group_payload(1), headers=GRANTED)).status_code == 201
