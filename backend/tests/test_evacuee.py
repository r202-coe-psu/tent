"""Tests for evacuee public search endpoint."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from pymongo import AsyncMongoClient
from tent_model.api_key import ApiKey

from apiapp.core.config import Settings
from apiapp.modules.evacuee.use_case import map_public_status
from apiapp.utils.masking import (
    last_name_hash,
    mask_last_name,
    name_key,
    national_id_hash,
    passport_hash,
    phone_hash,
    sha256_hex,
)
from apiapp.utils.ulid import new_ulid


def public_search_payload(q: str, **overrides) -> dict:
    """Valid `POST /public/v1/occupants` body (CR-231); external keeps `{"q": ...}`."""
    return {
        "q": q,
        "searcher": {"first_name": "สมศรี", "last_name": "ใจดี", "phone": "0899999999"},
        "purpose": "find_family",
        "consent_accepted": True,
        **overrides,
    }


def search_body(url: str, q: str) -> dict:
    """Body for a fixture-parametrized endpoint: public needs consent, external stays plain."""
    return public_search_payload(q) if url.startswith("/public/") else {"q": q}


def test_map_public_status_includes_arriving_and_room_confirmed():
    """CR-112 — public search allow-list includes Report-in and Zone Arrival."""
    assert map_public_status("arriving") == "arriving"
    assert map_public_status("room_confirmed") == "room_confirmed"
    assert map_public_status("kiosk_registered") == "kiosk_registered"
    assert map_public_status("active") == "active"
    assert map_public_status("teleported") == "unknown"


async def _insert_person(
    db_client: AsyncMongoClient,
    settings: Settings,
    doc: dict,
    *,
    last_name: str | None = None,
) -> None:
    """Insert a `public_persons` row the way the worker projects it (CR-166 keys included).

    `last_name` is the surname the worker would hash. Rows that leave `doc["last_name"]` out are
    pre-CR-257 rows (only `*_masked`); rows that set it are PROJECTION_VERSION 23 rows.
    """
    doc = {
        "first_name_key": name_key(doc.get("first_name", "")),
        "last_name_hash": last_name_hash(last_name),
        **doc,
    }
    db_name = settings.DATABASE_URI.rsplit("/", 1)[-1]
    await db_client[db_name]["public_persons"].insert_one(doc)


async def _insert_shelter(
    db_client: AsyncMongoClient,
    settings: Settings,
    doc: dict,
) -> None:
    db_name = settings.DATABASE_URI.rsplit("/", 1)[-1]
    await db_client[db_name]["public_shelters"].insert_one(doc)


async def test_evacuee_search_by_phone_returns_masked_result(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    phone = "0812345678"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:test1",
            "shelter_code": "SH001",
            "first_name": "สมชาย",
            "last_name_masked": mask_last_name("ใจดี"),
            "phone_hash": phone_hash(phone),
            "national_id_masked": "390-XXXX-XX-192",
            "gender": "male",
            "address_masked": "**/* ถ.นิพัทธ์อุทิศ 1 ต.หาดใหญ่ อ.หาดใหญ่ จ.สงขลา",
            "checked_in_at": datetime(2026, 5, 27, 8, 30, tzinfo=UTC),
            "care_zone": "โซนที่ General",
            "search_excluded": False,
            "status": "active",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"

    body = response.json()
    assert body["count"] == 1
    result = body["results"][0]
    assert result["name"] == f"สมชาย {mask_last_name('ใจดี')}"
    # CR-080: the real stay status, not the old collapsed `in_shelter` bucket.
    assert result["status"] == "active"
    assert result["shelter_name"] == "ศูนย์ทดสอบ"
    assert result["national_id"] == "390-XXXX-XX-192"
    assert "phone" not in result


async def test_evacuee_search_by_national_id_exact_match(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    national_id = "3900100244192"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:test2",
            "shelter_code": "SH001",
            "first_name": "สมหญิง",
            "last_name_masked": mask_last_name("รักดี"),
            "national_id_hash": national_id_hash(national_id),
            "national_id_masked": "390-XXXX-XX-192",
            "search_excluded": False,
            "status": "temporary_leave",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("3900-1002-4419-2"),
        headers=auth_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["status"] == "temporary_leave"


async def test_public_search_omits_family_members(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    phone = "0811111111"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    for doc_id, first_name, last_name in [
        ("evacuee:parent", "พ่อ", "ใจดี"),
        ("evacuee:child", "ลูก", "ใจดี"),
    ]:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": doc_id,
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name_masked": mask_last_name(last_name),
                "phone_hash": phone_hash(phone) if doc_id == "evacuee:parent" else None,
                "household_id": "household:01",
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
        )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    # Decision sync 2026-11-24: the searcher sees only the person they searched for.
    assert response.json()["results"][0]["family_members"] == []
    assert "ลูก" not in response.text


@pytest.mark.parametrize(
    "stay_status",
    [
        "pre_registered",
        "kiosk_registered",
        "arriving",
        "transferred",
        "deceased",
        "cancelled",
        "teleported",
    ],
)
async def test_public_search_hides_people_not_in_a_shelter(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
    stay_status: str,
):
    """Decision sync 2026-11-24: the public search lists only people in a shelter.

    A pre-registered booking, a person still arriving, one transferred, and any status the API
    has not been taught (`teleported`) all stay out of the anonymous results.
    """
    phone = "0822222222"
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:hidden",
            "shelter_code": "SH001",
            "first_name": "สมปอง",
            "last_name_masked": mask_last_name("ยังไม่มา"),
            "phone_hash": phone_hash(phone),
            "search_excluded": False,
            "status": stay_status,
            "updated_at": datetime.now(UTC),
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["count"] == 0


@pytest.mark.parametrize(
    "stay_status", ["active", "room_confirmed", "temporary_leave", "checked_out"]
)
async def test_public_search_returns_visible_stays(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
    stay_status: str,
):
    phone = "0833333333"
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:present",
            "shelter_code": "SH001",
            "first_name": "สมศรี",
            "last_name_masked": mask_last_name("อยู่ศูนย์"),
            "phone_hash": phone_hash(phone),
            "search_excluded": False,
            "status": stay_status,
            "updated_at": datetime.now(UTC),
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert [r["status"] for r in response.json()["results"]] == [stay_status]


async def test_external_search_still_reports_every_status(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
):
    """The in-shelter filter is public-only: the partner search still sees a booking."""
    path, headers = search_endpoint
    if path.startswith("/public/"):
        pytest.skip("external endpoint only")
    phone = "0822222223"
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:booked",
            "shelter_code": "SH001",
            "first_name": "สมปอง",
            "last_name_masked": mask_last_name("ยังไม่มา"),
            "phone_hash": phone_hash(phone),
            "search_excluded": False,
            "status": "pre_registered",
            "updated_at": datetime.now(UTC),
        },
    )

    response = await client.post(path, json=search_body(path, phone), headers=headers)
    assert response.status_code == 200
    assert response.json()["results"][0]["status"] == "pre_registered"


async def test_evacuee_search_matches_a_thai_name_prefix(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """Thai is one token to MongoDB's text index, so partial names need the
    prefix fallback — "สัก" found nothing before it existed (CR-080)."""
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:thai",
            "shelter_code": "SH001",
            "first_name": "สักก์ธนัชญ์",
            "last_name_masked": mask_last_name("พีระพันธ์"),
            "search_excluded": False,
            "status": "active",
            "updated_at": now,
        },
    )

    partial = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("สักก์"),
        headers=auth_headers,
    )
    assert partial.status_code == 200
    assert partial.json()["count"] == 1

    # Still exact-matchable, and still not a browse-everyone oracle: the regex is
    # anchored, so a fragment from the middle of the name matches nothing.
    exact = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("สักก์ธนัชญ์"),
        headers=auth_headers,
    )
    assert exact.json()["count"] == 1

    middle = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("ธนัชญ์"),
        headers=auth_headers,
    )
    assert middle.json()["count"] == 0


async def test_evacuee_search_hides_opted_out_records(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    phone = "0899999999"
    now = datetime.now(UTC)
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:hidden",
            "shelter_code": "SH001",
            "first_name": "ซ่อน",
            "last_name_masked": mask_last_name("ตัว"),
            "phone_hash": phone_hash(phone),
            "search_excluded": True,
            "status": "active",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["count"] == 0


async def test_evacuee_search_rejects_invalid_query(
    client: AsyncClient, auth_headers: dict[str, str]
):
    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("a"),
        headers=auth_headers,
    )
    assert response.status_code == 422


async def test_evacuee_search_rejects_a_query_with_a_one_character_word(
    client: AsyncClient, auth_headers: dict[str, str]
):
    """CR-166 — each word is judged on its own; "ก ข" used to pass as 3 characters."""
    for query in ("ก ข", "สมหมาย ก", "ก สมหมาย"):
        response = await client.post(
            "/public/v1/occupants",
            json=public_search_payload(query),
            headers=auth_headers,
        )
        assert response.status_code == 422, query


async def test_evacuee_search_rejects_more_than_four_words(
    client: AsyncClient, auth_headers: dict[str, str]
):
    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("สม หมาย มี โชค ดี"),
        headers=auth_headers,
    )
    assert response.status_code == 422


async def test_evacuee_search_writes_audit_event(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    from tent_model.audit_event import AuditEvent
    from tent_model.search_audit import SearchAudit

    from apiapp.utils.masking import sha256_hex

    phone = "0812345670"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:audit1",
            "shelter_code": "SH001",
            "first_name": "สมชาย",
            "last_name_masked": mask_last_name("ใจดี"),
            "phone_hash": phone_hash(phone),
            "search_excluded": False,
            "status": "active",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone, purpose="other", purpose_note="  หาญาติ  "),
        headers={**auth_headers, "X-Real-IP": "203.0.113.10"},
    )
    assert response.status_code == 200

    audits = await AuditEvent.find_all().to_list()
    assert len(audits) == 1
    audit = audits[0]
    assert audit.id.startswith("audit_event:")
    assert audit.event_type == "public.search"
    assert audit.schema_v == 1
    assert audit.subject is None
    assert audit.actor.model_dump() == {
        "kind": "public_searcher",
        "ip_hash": sha256_hex("203.0.113.10"),
        "client_ip": "203.0.113.10",
    }
    assert audit.payload == {
        "query_kind": "phone",
        "query_hash": sha256_hex(phone),
        "result_count": 1,
        "searcher": {"first_name": "สมศรี", "last_name": "ใจดี", "phone": "0899999999"},
        "purpose": "other",
        "purpose_note": "หาญาติ",
        "consent_version": "search-v1",
    }
    assert audit.request_id is None
    # CR-231 S2: a public search never lands in the hash-only `search_audits` buffer the worker
    # syncs to CouchDB `central_ops`.
    assert await SearchAudit.find_all().to_list() == []


async def test_evacuee_search_returns_shelter_address_and_no_zone_keys(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    phone = "0899999999"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH002",
            "shelter_code": "SH002",
            "name": "ศูนย์โรงเรียนอนุบาลแม่สาย",
            "address": "123 หมู่ 4 ต.แม่สาย อ.แม่สาย จ.เชียงราย",
            "status": "open",
            "capacity": 100,
            "raw_data": {
                "zones": [
                    {"code": "Z1", "name": "อาคารเรียน 1"},
                    {"code": "Z2", "name": "หอประชุมใหญ่"},
                ]
            },
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:test_zone_addr",
            "shelter_code": "SH002",
            "first_name": "วันดี",
            "last_name_masked": mask_last_name("มีทรัพย์"),
            "phone_hash": phone_hash(phone),
            "gender": "female",
            "checked_in_at": datetime(2026, 6, 1, 10, 0, tzinfo=UTC),
            "care_zone": "Z1",
            "search_excluded": False,
            "status": "active",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    result = body["results"][0]
    assert result["shelter_name"] == "ศูนย์โรงเรียนอนุบาลแม่สาย"
    assert result["shelter_address"] == "123 หมู่ 4 ต.แม่สาย อ.แม่สาย จ.เชียงราย"
    assert "care_zone" not in result
    assert "zone_name" not in result


async def test_evacuee_search_returns_physical_address_from_location(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    phone = "0877777777"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH003_TEST",
            "shelter_code": "SH003_TEST",
            "name": "ศูนย์พักพิง ม.อ.",
            "province": "สงขลา",
            "district": "หาดใหญ่",
            "subdistrict": "คอหงส์",
            "status": "open",
            "capacity": 100,
            "raw_data": {
                "location": {
                    "address": "15 ถ.กาญจนวนิช ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110",
                }
            },
            "updated_at": now,
        },
    )
    await _insert_person(
        db_client,
        settings,
        {
            "_id": "evacuee:test_phys_addr",
            "shelter_code": "SH003_TEST",
            "first_name": "สมศรี",
            "last_name_masked": mask_last_name("รักดี"),
            "phone_hash": phone_hash(phone),
            "gender": "female",
            "checked_in_at": datetime(2026, 6, 1, 10, 0, tzinfo=UTC),
            "search_excluded": False,
            "status": "active",
            "updated_at": now,
        },
    )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(phone),
        headers=auth_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    result = body["results"][0]
    assert result["shelter_address"] == "15 ถ.กาญจนวนิช ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110"


async def _search_names(client: AsyncClient, auth_headers: dict[str, str], query: str) -> list[str]:
    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload(query),
        headers=auth_headers,
    )
    assert response.status_code == 200, query
    return [result["name"] for result in response.json()["results"]]


async def test_evacuee_name_search_needs_first_name_and_full_surname(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """CR-166 / #533 — "สมหมาย มีบุญ" must not return "สมหมาย มี****"."""
    now = datetime.now(UTC)
    people = [
        ("evacuee:1", "สมหมาย", "มีโชค", False),
        ("evacuee:2", "สมหมาย", "ใจดี", False),
        ("evacuee:3", "สมชาย", "มีโชค", False),
        ("evacuee:4", "สมหมายนิด", "มีโชค", True),  # opted out — never returned
    ]
    for person_id, first_name, last_name, excluded in people:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": person_id,
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name_masked": mask_last_name(last_name),
                "search_excluded": excluded,
                "status": "active",
                "updated_at": now,
            },
            last_name=last_name,
        )
    masked_mi_chok = mask_last_name("มีโชค")

    # Full name: only the person whose first name AND whole surname match.
    assert await _search_names(client, auth_headers, "สมหมาย มีโชค") == [f"สมหมาย {masked_mi_chok}"]
    # The false positives from the issue: right first name, wrong / partial surname.
    assert await _search_names(client, auth_headers, "สมหมาย มีบุญ") == []
    assert await _search_names(client, auth_headers, "สมหมาย บุญ") == []
    # "มี" is one grapheme (consonant + vowel mark), so a bare "มี" word is rejected.
    response = await client.post(
        "/public/v1/occupants", json=public_search_payload("สมหมาย มี"), headers=auth_headers
    )
    assert response.status_code == 422
    # A first-name prefix plus the whole surname works.
    assert await _search_names(client, auth_headers, "สมห มีโชค") == [f"สมหมาย {masked_mi_chok}"]
    # Surname alone — compared as a hash, so the full surname is needed.
    assert len(await _search_names(client, auth_headers, "มีโชค")) == 2
    assert await _search_names(client, auth_headers, "มีโช") == []
    # First name alone, and a two-character prefix (CR-166 lowers the floor to 2).
    assert len(await _search_names(client, auth_headers, "สมหมาย")) == 2
    assert len(await _search_names(client, auth_headers, "สม")) == 3


async def test_evacuee_name_search_normalizes_case_and_spaces(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """Multi-word first names and surnames match however the relative types the spaces."""
    now = datetime.now(UTC)
    for person_id, first_name, last_name in (
        ("evacuee:a", "John Paul", "van der Berg"),
        ("evacuee:b", "Somchai", "Smith"),
    ):
        await _insert_person(
            db_client,
            settings,
            {
                "_id": person_id,
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name_masked": mask_last_name(last_name),
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
            last_name=last_name,
        )

    assert len(await _search_names(client, auth_headers, "john paul vander berg")) == 1
    assert len(await _search_names(client, auth_headers, "JOHN  PAUL vanderberg")) == 1
    assert len(await _search_names(client, auth_headers, "john paulvan der berg")) == 0
    assert len(await _search_names(client, auth_headers, "SOMCHAI smith")) == 1
    assert len(await _search_names(client, auth_headers, "somchai smyth")) == 0


async def test_evacuee_name_search_returns_a_stable_order_when_capped(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """More than 10 matches: the 10 returned are always the first ten by first name."""
    now = datetime.now(UTC)
    for index in range(12, 0, -1):  # inserted out of order on purpose
        await _insert_person(
            db_client,
            settings,
            {
                "_id": f"evacuee:{index:02d}",
                "shelter_code": "SH001",
                "first_name": f"ทดสอบ{index:02d}",
                "last_name_masked": mask_last_name("ใจดี"),
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
            last_name="ใจดี",
        )

    masked = mask_last_name("ใจดี")
    expected = [f"ทดสอบ{index:02d} {masked}" for index in range(1, 11)]
    assert await _search_names(client, auth_headers, "ทดสอบ") == expected


async def test_evacuee_name_search_breaks_first_name_ties_by_id(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """Same first name for everyone: `_id` decides which 10 of 12 survive the cap."""
    now = datetime.now(UTC)
    for index in range(12, 0, -1):  # inserted out of order on purpose
        await _insert_person(
            db_client,
            settings,
            {
                "_id": f"evacuee:{index:02d}",
                "shelter_code": "SH001",
                "first_name": "สมศรี",
                # Distinct display surname per row so the response order is observable.
                "last_name_masked": f"ใจ{index:02d}",
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
            last_name="ใจดี",
        )

    expected = [f"สมศรี ใจ{index:02d}" for index in range(1, 11)]
    assert await _search_names(client, auth_headers, "สมศรี") == expected
    assert await _search_names(client, auth_headers, "สมศรี ใจดี") == expected


@pytest.mark.parametrize("present_count", [1, 10])
async def test_public_search_lists_present_people_before_checked_out(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
    present_count: int,
):
    """CR-183 FR-A1-3: 12 checked-out namesakes registered earlier never hide a present person."""
    people = [(f"evacuee:a{index:02d}", "checked_out") for index in range(1, 13)]
    people += [(f"evacuee:b{index:02d}", "active") for index in range(1, present_count + 1)]
    for person_id, stay_status in people:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": person_id,
                "shelter_code": "SH001",
                "first_name": "สมชาย",
                "last_name_masked": person_id[-3:],
                "search_excluded": False,
                "status": stay_status,
                "updated_at": datetime.now(UTC),
            },
        )

    expected = [f"สมชาย b{index:02d}" for index in range(1, present_count + 1)]
    expected += [f"สมชาย a{index:02d}" for index in range(1, 11 - present_count)]
    assert await _search_names(client, auth_headers, "สมชาย") == expected


async def test_public_search_sends_the_stay_time_with_a_utc_offset(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """Without an offset, browsers read the time as local and show it 7 hours early."""
    for person_id, since in [
        ("evacuee:1", datetime(2026, 12, 27, 0, 15, tzinfo=UTC)),
        ("evacuee:2", None),
    ]:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": person_id,
                "shelter_code": "SH001",
                "first_name": "สมหญิง",
                "last_name_masked": "ใ****",
                "checked_in_at": since,
                "search_excluded": False,
                "status": "checked_out",
                "updated_at": datetime.now(UTC),
            },
        )

    response = await client.post(
        "/public/v1/occupants",
        json=public_search_payload("สมหญิง"),
        headers=auth_headers,
    )
    assert response.status_code == 200
    times = [result["checked_in_at"] for result in response.json()["results"]]
    assert times == ["2026-12-27T00:15:00Z", None]


# ─── ID search is sorted too (#736 decision 5, CR-166 "sort every case") ───────────────────
#
# National-ID / passport / phone searches used to return Mongo's natural order, so which 10 of
# 12 matches survived the cap depended on insertion order. The shared use case now sorts every
# branch by (`first_name_key`, `_id`): affects /public/v1/occupants and /external/v1/occupants.

_ID_QUERIES = {
    "national_id": ("3900100244192", "national_id_hash", national_id_hash),
    "passport": ("AA1234567", "passport_hash", passport_hash),
    "phone": ("0812345678", "phone_hash", phone_hash),
}
_EXTERNAL_API_KEY = "tsk_evacuee_sort_test_key_1234567890"


@pytest.fixture(params=["/public/v1/occupants", "/external/v1/occupants"])
async def search_endpoint(
    request: pytest.FixtureRequest, auth_headers: dict[str, str]
) -> tuple[str, dict[str, str]]:
    """Every endpoint that runs `EvacueeUseCase.search`: public BFF and legacy keyed plane."""
    if request.param.startswith("/public/"):
        return request.param, auth_headers
    await ApiKey(
        id=new_ulid(),
        name="Sort test consumer",
        owner="test",
        key_prefix=_EXTERNAL_API_KEY[:8],
        key_hash=sha256_hex(_EXTERNAL_API_KEY),
        expires_at=datetime.now(UTC) + timedelta(days=30),
        created_by="admin",
        created_at=datetime.now(UTC),
    ).insert()
    return request.param, {"X-API-Key": _EXTERNAL_API_KEY}


async def _insert_twelve_matches(
    db_client: AsyncMongoClient,
    settings: Settings,
    kind: str,
    *,
    same_first_name: bool,
) -> None:
    """12 people sharing one ID hash, inserted in REVERSE order (natural order = 12 … 1)."""
    _, field, hasher = _ID_QUERIES[kind]
    query = _ID_QUERIES[kind][0]
    now = datetime.now(UTC)
    for index in range(12, 0, -1):
        await _insert_person(
            db_client,
            settings,
            {
                "_id": f"evacuee:{index:02d}",
                "shelter_code": "SH001",
                "first_name": "สมศรี" if same_first_name else f"ทดสอบ{index:02d}",
                # Distinct surname per row (also once masked) so the response order is observable.
                "last_name": f"ใจดีมาก{index:02d}",
                field: hasher(query),
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
        )


def _surname(endpoint: tuple[str, dict[str, str]], index: int) -> str:
    """Public search masks the surname; legacy `/external/v1/occupants` returns it (CR-257 D-6)."""
    surname = f"ใจดีมาก{index:02d}"
    return mask_last_name(surname) if endpoint[0].startswith("/public/") else surname


async def _names(
    client: AsyncClient, endpoint: tuple[str, dict[str, str]], query: str
) -> list[str]:
    url, headers = endpoint
    response = await client.post(url, json=search_body(url, query), headers=headers)
    assert response.status_code == 200, (url, response.text)
    return [result["name"] for result in response.json()["results"]]


@pytest.mark.parametrize("kind", list(_ID_QUERIES))
async def test_id_search_returns_the_first_ten_by_first_name_key(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
    kind: str,
):
    """12 matches: the 10 returned are the first ten by first name, whatever the insert order."""
    await _insert_twelve_matches(db_client, settings, kind, same_first_name=False)

    expected = [f"ทดสอบ{index:02d} {_surname(search_endpoint, index)}" for index in range(1, 11)]
    assert await _names(client, search_endpoint, _ID_QUERIES[kind][0]) == expected


@pytest.mark.parametrize("kind", list(_ID_QUERIES))
async def test_id_search_breaks_first_name_ties_by_id(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
    kind: str,
):
    """Same first name for everyone: `_id` decides which 10 of 12 survive the cap."""
    await _insert_twelve_matches(db_client, settings, kind, same_first_name=True)

    expected = [f"สมศรี {_surname(search_endpoint, index)}" for index in range(1, 11)]
    assert await _names(client, search_endpoint, _ID_QUERIES[kind][0]) == expected


async def test_search_cancelled_people_and_family_members_by_endpoint(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
):
    """Regression (#736 decision 3/4): EXT-012 drops `cancelled` + family at ITS layer only.

    Legacy /external/v1/occupants keeps reporting a cancelled stay as `cancelled` (CR-099) with
    its household (CR-080); the public search hides it (decision sync 2026-11-24).
    """
    phone = "0833333333"
    now = datetime.now(UTC)
    await _insert_shelter(
        db_client,
        settings,
        {
            "_id": "SH001",
            "shelter_code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "status": "open",
            "capacity": 100,
            "updated_at": now,
        },
    )
    for doc_id, first_name, stay_status in [
        ("evacuee:cancelled-parent", "พ่อ", "cancelled"),
        ("evacuee:cancelled-child", "ลูก", "cancelled"),
    ]:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": doc_id,
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name": "ใจดี",
                "phone_hash": phone_hash(phone) if first_name == "พ่อ" else None,
                "household_id": "household:cancelled",
                "search_excluded": False,
                "status": stay_status,
                "updated_at": now,
            },
        )

    path, headers = search_endpoint
    response = await client.post(path, json=search_body(path, phone), headers=headers)
    assert response.status_code == 200
    body = response.json()
    if path.startswith("/public/"):
        assert body["count"] == 0
        return
    assert body["count"] == 1
    assert body["results"][0]["status"] == "cancelled"
    members = body["results"][0]["family_members"]
    assert [m["name"] for m in members] == ["ลูก ใจดี"]
    assert members[0]["status"] == "cancelled"


async def test_basic_consent_person_leaves_occupant_search(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
):
    """PDPA FR-40 — the worker deletes a basic-mode person's projection (worker
    `test_project_evacuee_basic_consent_deletes_projection`); search then skips them."""
    phone = "0877777777"
    now = datetime.now(UTC)
    for suffix, first_name in (("visible", "เห็น"), ("basic", "พื้นฐาน")):
        await _insert_person(
            db_client,
            settings,
            {
                "_id": f"evacuee:{suffix}",
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name_masked": mask_last_name("ใจดี"),
                "phone_hash": phone_hash(phone),
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
        )
    before = await client.post(
        "/public/v1/occupants", json=public_search_payload(phone), headers=auth_headers
    )
    assert before.json()["count"] == 2

    db_name = settings.DATABASE_URI.rsplit("/", 1)[-1]
    await db_client[db_name]["public_persons"].delete_one({"_id": "evacuee:basic"})

    after = await client.post(
        "/public/v1/occupants", json=public_search_payload(phone), headers=auth_headers
    )
    assert after.status_code == 200
    assert after.json()["count"] == 1
    assert [r["name"].split()[0] for r in after.json()["results"]] == ["เห็น"]


# ─── CR-183: shelter_status on results and family members, zone keys removed ───────────────


async def _seed_household(
    db_client: AsyncMongoClient,
    settings: Settings,
    *,
    shelter: dict | None,
    phone: str,
) -> None:
    now = datetime.now(UTC)
    if shelter is not None:
        await _insert_shelter(
            db_client,
            settings,
            {
                "_id": "SH009",
                "shelter_code": "SH009",
                "name": "ศูนย์ทดสอบ",
                "capacity": 10,
                "updated_at": now,
                **shelter,
            },
        )
    for doc_id, first_name in [("evacuee:p", "พ่อ"), ("evacuee:c", "ลูก")]:
        await _insert_person(
            db_client,
            settings,
            {
                "_id": doc_id,
                "shelter_code": "SH009",
                "first_name": first_name,
                "last_name_masked": mask_last_name("ใจดี"),
                "phone_hash": phone_hash(phone) if doc_id == "evacuee:p" else None,
                "household_id": "household:09",
                "care_zone": "Z1",
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
        )


@pytest.mark.parametrize("shelter_status", ["open", "closed", "full", "standby"])
async def test_search_reports_shelter_status_on_hit_and_family_member(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
    shelter_status: str,
):
    phone = "0811111119"
    await _seed_household(db_client, settings, shelter={"status": shelter_status}, phone=phone)

    url, headers = search_endpoint
    response = await client.post(url, json=search_body(url, phone), headers=headers)

    assert response.status_code == 200, response.text
    result = response.json()["results"][0]
    assert result["shelter_status"] == shelter_status
    # The public search never returns the household (decision sync 2026-11-24).
    family = [] if url.startswith("/public/") else [shelter_status]
    assert [m["shelter_status"] for m in result["family_members"]] == family


async def test_search_shelter_status_is_null_without_shelter_row(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
):
    phone = "0811111118"
    await _seed_household(db_client, settings, shelter=None, phone=phone)

    url, headers = search_endpoint
    response = await client.post(url, json=search_body(url, phone), headers=headers)

    assert response.status_code == 200, response.text
    result = response.json()["results"][0]
    assert result["shelter_status"] is None
    assert result["shelter_name"] == "SH009"
    family = [] if url.startswith("/public/") else [None]
    assert [m["shelter_status"] for m in result["family_members"]] == family


@pytest.mark.parametrize("shelter_status", ["open", "closed"])
async def test_search_reports_zone_to_partners_only(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
    shelter_status: str,
):
    """CR-183 FR-18 drops the zone from the public search; `/external/v1/occupants` keeps it."""
    phone = "0811111117"
    await _seed_household(
        db_client,
        settings,
        shelter={
            "status": shelter_status,
            "raw_data": {"zones": [{"code": "Z1", "name": "อาคาร 1"}]},
        },
        phone=phone,
    )

    url, headers = search_endpoint
    response = await client.post(url, json=search_body(url, phone), headers=headers)

    assert response.status_code == 200, response.text
    result = response.json()["results"][0]
    if url.startswith("/public/"):
        assert "care_zone" not in result
        assert "zone_name" not in result
    else:
        assert result["care_zone"] == "อาคาร 1"
        assert result["zone_name"] == "อาคาร 1"
        assert result["shelter_status"] == shelter_status


# --- CR-231 S1: consent + purpose on the public route -------------------------------------


def _without(payload: dict, *keys: str) -> dict:
    return {k: v for k, v in payload.items() if k not in keys}


@pytest.mark.parametrize(
    ("label", "payload", "loc"),
    [
        ("missing searcher", _without(public_search_payload("0812345678"), "searcher"), "searcher"),
        ("missing purpose", _without(public_search_payload("0812345678"), "purpose"), "purpose"),
        (
            "missing consent",
            _without(public_search_payload("0812345678"), "consent_accepted"),
            "consent_accepted",
        ),
        (
            "consent false",
            public_search_payload("0812345678", consent_accepted=False),
            "consent_accepted",
        ),
        (
            "unknown purpose",
            public_search_payload("0812345678", purpose="spy"),
            "purpose",
        ),
        (
            "bad phone",
            public_search_payload(
                "0812345678", searcher={"first_name": "ก", "last_name": "", "phone": "12345"}
            ),
            "phone",
        ),
        (
            "thai digits phone not allowed",
            public_search_payload(
                "0812345678",
                searcher={"first_name": "ก", "last_name": "", "phone": "0๘๑๒๓๔๕๖๗๘๙"},
            ),
            "phone",
        ),
        (
            "intl phone not allowed",
            public_search_payload(
                "0812345678", searcher={"first_name": "ก", "last_name": "", "phone": "+66812345678"}
            ),
            "phone",
        ),
        (
            "blank first name",
            public_search_payload(
                "0812345678", searcher={"first_name": "  ", "last_name": "", "phone": "0812345678"}
            ),
            "first_name",
        ),
        (
            "other without note",
            public_search_payload("0812345678", purpose="other"),
            "purpose_note",
        ),
        (
            "other with blank note",
            public_search_payload("0812345678", purpose="other", purpose_note="   "),
            "purpose_note",
        ),
        (
            "other with note too long",
            public_search_payload("0812345678", purpose="other", purpose_note="ก" * 201),
            "purpose_note",
        ),
        (
            "first name too long",
            public_search_payload(
                "0812345678",
                searcher={"first_name": "ก" * 101, "last_name": "", "phone": "0812345678"},
            ),
            "first_name",
        ),
        (
            "note with non-other purpose",
            public_search_payload("0812345678", purpose="find_family", purpose_note="hi"),
            "purpose_note",
        ),
    ],
)
async def test_public_search_rejects_bad_consent_payload(
    client: AsyncClient,
    auth_headers: dict[str, str],
    label: str,
    payload: dict,
    loc: str,
):
    from tent_model.audit_event import AuditEvent

    response = await client.post("/public/v1/occupants", json=payload, headers=auth_headers)
    assert response.status_code == 422, label
    assert loc in response.text, label
    assert await AuditEvent.find_all().to_list() == []


@pytest.mark.parametrize("note", [None, "", "   "])
@pytest.mark.parametrize("omit", [False, True])
async def test_public_search_normalizes_empty_purpose_note_to_none(
    client: AsyncClient, auth_headers: dict[str, str], note: str | None, omit: bool
):
    from tent_model.audit_event import AuditEvent

    payload = public_search_payload("0812345678", purpose_note=note)
    if omit:
        payload.pop("purpose_note")
    response = await client.post("/public/v1/occupants", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    audits = await AuditEvent.find_all().to_list()
    assert len(audits) == 1
    assert audits[0].payload["purpose"] == "find_family"
    assert "purpose_note" not in audits[0].payload


async def test_public_search_accepts_single_name_searcher(
    client: AsyncClient, auth_headers: dict[str, str]
):
    from tent_model.audit_event import AuditEvent

    payload = public_search_payload(
        "0812345678", searcher={"first_name": "สมชาย", "phone": "0812345678"}
    )
    response = await client.post("/public/v1/occupants", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    audit = (await AuditEvent.find_all().to_list())[0]
    assert audit.payload["searcher"]["last_name"] == ""


async def test_public_search_fails_closed_when_audit_cannot_be_written(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
):
    from tent_model.audit_event import AuditEvent

    async def boom(self, *args, **kwargs):
        raise RuntimeError("mongo down")

    monkeypatch.setattr(AuditEvent, "insert", boom)
    response = await client.post(
        "/public/v1/occupants", json=public_search_payload("0812345678"), headers=auth_headers
    )
    assert response.status_code == 503
    body = response.json()
    assert body["errors"][0]["error"]["code"] == "SEARCH_UNAVAILABLE"
    assert "results" not in body


async def test_external_search_stays_fail_open_and_hash_only(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    """ND-1: `/external/v1/occupants` keeps plain `{"q"}`, no consent fields, fail-open audit."""
    from tent_model.audit_event import AuditEvent
    from tent_model.search_audit import SearchAudit

    await ApiKey(
        id=new_ulid(),
        name="External consent test",
        owner="test",
        key_prefix=_EXTERNAL_API_KEY[:8],
        key_hash=sha256_hex(_EXTERNAL_API_KEY),
        expires_at=datetime.now(UTC) + timedelta(days=30),
        created_by="admin",
        created_at=datetime.now(UTC),
    ).insert()
    headers = {"X-API-Key": _EXTERNAL_API_KEY, "X-Real-IP": "198.51.100.7"}

    ok = await client.post("/external/v1/occupants", json={"q": "0812345678"}, headers=headers)
    assert ok.status_code == 200, ok.text
    audit = (await SearchAudit.find_all().to_list())[0]
    assert not hasattr(audit, "searcher") and not hasattr(audit, "client_ip")
    assert audit.ip_hash == sha256_hex("198.51.100.7")
    assert await AuditEvent.find_all().to_list() == []

    async def boom(self, *args, **kwargs):
        raise RuntimeError("mongo down")

    monkeypatch.setattr(SearchAudit, "insert", boom)
    still_ok = await client.post(
        "/external/v1/occupants", json={"q": "0812345678"}, headers=headers
    )
    assert still_ok.status_code == 200


async def test_public_search_limits_apply_after_trim(
    client: AsyncClient, auth_headers: dict[str, str]
):
    """CR-231: 100/200-char limits count the trimmed text (same as the frontend Zod rule)."""
    from tent_model.audit_event import AuditEvent

    payload = public_search_payload(
        "0812345678",
        purpose="other",
        purpose_note=f"  {'ก' * 200}  ",
        searcher={
            "first_name": f" {'ข' * 100} ",
            "last_name": f" {'ค' * 100} ",
            "phone": "0812345678",
        },
    )
    response = await client.post("/public/v1/occupants", json=payload, headers=auth_headers)
    assert response.status_code == 200, response.text
    audit = (await AuditEvent.find_all().to_list())[0]
    assert audit.payload["purpose_note"] == "ก" * 200
    assert audit.payload["searcher"]["first_name"] == "ข" * 100
    assert audit.payload["searcher"]["last_name"] == "ค" * 100


@pytest.mark.parametrize(
    ("header", "stored"),
    [
        ("req-123.abc_DEF", "req-123.abc_DEF"),
        ("  padded-id  ", "padded-id"),
        (None, None),
        ("", None),
        ("a" * 129, None),
        ("has space", None),
        ("semi;colon", None),
    ],
)
async def test_public_search_stores_only_well_formed_request_id(
    client: AsyncClient,
    auth_headers: dict[str, str],
    header: str | None,
    stored: str | None,
):
    """CR-231: `X-Request-ID` is client-controlled, the log permanent — keep plain tokens only."""
    from tent_model.audit_event import AuditEvent

    headers = dict(auth_headers)
    if header is not None:
        headers["X-Request-ID"] = header
    response = await client.post(
        "/public/v1/occupants", json=public_search_payload("0812345678"), headers=headers
    )
    assert response.status_code == 200, response.text
    audit = (await AuditEvent.find_all().to_list())[0]
    assert audit.request_id == stored


# ─── CR-257: plaintext rows — public stays masked, legacy external is full ─────────────────

_PLAIN_CID = "3900100244192"
_PLAIN_PHONE = "0844444444"
_PLAIN_PASSPORT = "AA7654321"


async def _seed_plaintext_household(db_client: AsyncMongoClient, settings: Settings) -> None:
    now = datetime.now(UTC)
    for suffix, first_name, keyed in (("head", "สมชาย", True), ("kid", "ลูก", False)):
        await _insert_person(
            db_client,
            settings,
            {
                "_id": f"evacuee:plain-{suffix}",
                "shelter_code": "SH001",
                "first_name": first_name,
                "last_name": "ศรีสุวรรณ",
                "national_id": _PLAIN_CID if keyed else None,
                "national_id_hash": national_id_hash(_PLAIN_CID) if keyed else None,
                "id_card_type": "national_id" if keyed else None,
                "passport_id": _PLAIN_PASSPORT if keyed else None,
                "passport_hash": passport_hash(_PLAIN_PASSPORT) if keyed else None,
                "phone": _PLAIN_PHONE if keyed else None,
                "phone_hash": phone_hash(_PLAIN_PHONE) if keyed else None,
                "address": {
                    "address_no": "99/1",
                    "village_no": "หมู่ 4",
                    "subdistrict": "คอหงส์",
                    "district": "หาดใหญ่",
                    "province": "สงขลา",
                    "postal_code": "90110",
                },
                "household_id": "household:plain",
                "search_excluded": False,
                "status": "active",
                "updated_at": now,
            },
            last_name="ศรีสุวรรณ" if keyed else None,
        )


@pytest.mark.parametrize("query", [_PLAIN_CID, _PLAIN_PHONE, _PLAIN_PASSPORT, "สมชาย ศรีสุวรรณ"])
async def test_public_search_masks_plaintext_rows_and_leaks_nothing(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    auth_headers: dict[str, str],
    query: str,
):
    """Guard (CR-257 FR-8 / FR-11): the anonymous search output equals the pre-CR-257 masks."""
    await _seed_plaintext_household(db_client, settings)

    response = await client.post(
        "/public/v1/occupants", json=public_search_payload(query), headers=auth_headers
    )
    assert response.status_code == 200
    (result,) = response.json()["results"]
    assert result["name"] == "สมชาย ศรี****รณ"
    assert result["national_id"] == "390-XXXX-XX-192"
    assert result["origin_address"] == "**/* ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา"
    assert result["family_members"] == []
    for plaintext in (_PLAIN_CID, _PLAIN_PHONE, _PLAIN_PASSPORT, "ศรีสุวรรณ", "99/1", "หมู่ 4"):
        assert plaintext not in response.text
    for key in ("phone", "passport_id", "first_name", "last_name", "id_card_type", "address"):
        assert key not in result


async def test_legacy_external_search_returns_full_values(
    client: AsyncClient,
    db_client: AsyncMongoClient,
    settings: Settings,
    search_endpoint: tuple[str, dict[str, str]],
):
    """CR-257 D-6 / OD-2: legacy `/external/v1/occupants` unmasks its existing fields only."""
    path, headers = search_endpoint
    if path.startswith("/public/"):
        pytest.skip("legacy external endpoint only")
    await _seed_plaintext_household(db_client, settings)

    response = await client.post(path, json=search_body(path, _PLAIN_CID), headers=headers)
    assert response.status_code == 200
    (result,) = response.json()["results"]
    assert result["name"] == "สมชาย ศรีสุวรรณ"
    assert result["national_id"] == _PLAIN_CID
    assert result["origin_address"] == "99/1 หมู่ 4 ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110"
    assert [m["name"] for m in result["family_members"]] == ["ลูก ศรีสุวรรณ"]
    # OD-2: no new fields on the legacy plane.
    for key in ("phone", "passport_id", "id_card_type"):
        assert key not in result
