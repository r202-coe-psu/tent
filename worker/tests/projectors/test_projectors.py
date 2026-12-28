import hashlib
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from worker.masking import (
    last_name_hash,
    name_key,
    national_id_hash,
    passport_hash,
    phone_hash,
    sha256_hex,
    shelter_code_from_db_name,
    surname_key,
)
from worker.projectors.compute_needs import compute_needs
from worker.projectors.donation_need_counter import plan_need_counters
from worker.projectors.evacuee import project_evacuee
from worker.projectors.occupancy import (
    aggregate_occupancy,
    count_stay_statuses,
    count_zone_stay_statuses,
)
from worker.projectors.shelter import (
    RetentionPhase,
    classify_registry_shelter,
    map_public_shelter_status,
    project_shelter,
    resolve_site_kind,
)
from worker.projectors.shift_assignment import project_shift_assignment
from worker.projectors.stock import (
    calculate_reorder_threshold,
    category_to_type_code,
    compute_shelter_stocks,
    resolve_reorder_threshold,
)


def test_sha256_hex_matches_frontend_contract():
    assert sha256_hex("0811111111") == hashlib.sha256(b"0811111111").hexdigest()


# Pinned vectors: the same literals are asserted in backend/tests/test_masking.py, so the
# worker (projection) and the backend (query) can never drift apart on the search keys.
def test_search_key_vectors_are_pinned():
    assert name_key("  SomChai \t Smith  ") == "somchai smith"
    assert name_key("น\u0e33") == "น\u0e4d\u0e32"
    assert surname_key("van der Berg") == "vanderberg"
    assert (
        last_name_hash("van der Berg")
        == "aad607ca3121d5d843c2cd64e8c73c2a24fa3a4cb890ed8d40a1efa8af7a14d5"
    )
    assert (
        last_name_hash("ใจ ดี")
        == "b3acc4a6f758f651d109f134e9b60fc6e25eabedbe69c3a22d59295a201de85d"
    )
    assert last_name_hash("") is None
    assert last_name_hash(None) is None


def test_phone_hash_none_for_missing():
    assert phone_hash(None) is None


def test_phone_hash_normalizes_formatting():
    assert phone_hash("081-111-1111") == sha256_hex("0811111111")
    assert phone_hash("+66811111111") == sha256_hex("0811111111")


def test_shelter_code_from_db_name():
    assert shelter_code_from_db_name("shelter_sh001") == "SH001"


def test_project_shelter_v1_open():
    doc = {
        "_id": "shelter:01TEST",
        "type": "shelter",
        "code": "SH001",
        "name": "ศูนย์ทดสอบ",
        "operation_status": "active",
        "capacity": 200,
        "location": {"lat": 7.0, "lng": 100.5},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_shelter(doc)
    assert action == "upsert"
    assert payload is not None
    assert payload["_id"] == "SH001"
    assert payload["status"] == "open"
    assert payload["location_status"] == "open"
    assert payload["registry_id"] == "shelter:01TEST"
    assert payload["capacity"] == 200
    assert payload["geo"] == {"lat": 7.0, "lng": 100.5}
    assert payload["location"] == {"type": "Point", "coordinates": [100.5, 7.0]}
    assert payload["site_kind"] == "evacuation_center"
    assert payload["is_active"] is True
    assert payload["location_type"] == "shelter"
    assert "national_id" not in payload


def test_project_shelter_preserves_host_house_site_kind():
    action, payload = project_shelter(
        {
            "type": "shelter",
            "code": "SH002",
            "name": "บ้านทดสอบ",
            "site_kind": "host_house",
            "operation_status": "active",
            "updated_at": "2026-01-01T00:00:00.000Z",
        }
    )
    assert action == "upsert"
    assert payload is not None
    assert payload["site_kind"] == "host_house"


def _shelter_with_points(*points):
    action, payload = project_shelter(
        {
            "type": "shelter",
            "code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "operation_status": "active",
            "common_areas": {"sub_storage": list(points)},
            "updated_at": "2026-01-01T00:00:00.000Z",
        }
    )
    assert action == "upsert" and payload is not None
    return payload


def test_donation_points_only_ticked_points_with_a_pin_and_without_area():
    payload = _shelter_with_points(
        {
            "id": "p1",
            "name": "โรงยิม",
            "types": ["food_dry", "general"],
            "area_m2": 40,
            "accepts_donations": True,
            "lat": 7.0086,
            "lng": 100.4747,
            "location_note": "  ประตู 2  ",
        },
        {  # ticked but never pinned (old doc)
            "id": "p2",
            "name": "ห้องพยาบาล",
            "types": ["medical_supplies"],
            "accepts_donations": True,
            "lat": None,
            "lng": None,
        },
        {  # pinned but not ticked
            "id": "p3",
            "name": "โรงครัว",
            "types": ["cooked_food"],
            "accepts_donations": False,
            "lat": 7.1,
            "lng": 100.5,
        },
    )
    assert payload["donation_points"] == [
        {
            "id": "p1",
            "name": "โรงยิม",
            "types": ["food_dry", "general"],
            "geo": {"lat": 7.0086, "lng": 100.4747},
            "location_note": "ประตู 2",
        }
    ]
    assert "area_m2" not in payload["donation_points"][0]


def test_donation_points_refuse_unset_and_invalid_pins():
    base = {"name": "จุด", "types": ["general"], "accepts_donations": True}
    payload = _shelter_with_points(
        {**base, "id": "zero", "lat": 0, "lng": 0},
        {**base, "id": "range", "lat": 91, "lng": 100},
        {**base, "id": "str", "lat": "7", "lng": "100"},
        {**base, "id": "bool", "lat": True, "lng": 100},
        {**base, "id": "nan", "lat": float("nan"), "lng": 100},
        {**base, "id": "equator", "lat": 0, "lng": 100},
        {**base, "id": "", "lat": 7, "lng": 100},
        {**base, "lat": 7, "lng": 100},
    )
    assert [p["id"] for p in payload["donation_points"]] == ["equator"]


def test_donation_points_accept_legacy_single_type_and_blank_note():
    payload = _shelter_with_points(
        {
            "id": "p1",
            "name": "คลังเก่า",
            "type": "food_dry",
            "accepts_donations": True,
            "lat": 7,
            "lng": 100,
            "location_note": "   ",
        }
    )
    [point] = payload["donation_points"]
    assert point["types"] == ["food_dry"]
    assert point["location_note"] is None


def test_donation_points_empty_without_common_areas():
    for doc_extra in (
        {},
        {"common_areas": None},
        {"common_areas": {"sub_storage": None}},
        # Malformed: the shelter row still projects, just without points.
        {"common_areas": ["not", "a", "dict"]},
        {"common_areas": {"sub_storage": "not a list"}},
    ):
        _, payload = project_shelter(
            {
                "type": "shelter",
                "code": "SH001",
                "name": "x",
                "updated_at": "2026-01-01",
                **doc_extra,
            }
        )
        assert payload is not None
        assert payload["donation_points"] == []


def test_resolve_site_kind_passes_master_codes_through():
    assert resolve_site_kind({"site_kind": "host_house"}) == "host_house"
    assert resolve_site_kind({"site_kind": "field_hospital"}) == "field_hospital"


def test_resolve_site_kind_defaults_missing_or_empty_to_evacuation_center():
    assert resolve_site_kind({}) == "evacuation_center"
    assert resolve_site_kind({"site_kind": ""}) == "evacuation_center"
    assert resolve_site_kind({"site_kind": None}) == "evacuation_center"


def test_project_shelter_closed_soft_retains():
    """Partner ODT ("Soft Delete" / "State Separation") — a routine close is an
    Operational Status change only; it must never remove the row or flip `is_active`."""
    doc = {
        "type": "shelter",
        "code": "SH001",
        "name": "ศูนย์ทดสอบ",
        "operation_status": "closed",
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_shelter(doc)
    assert action == "upsert"
    assert payload is not None
    assert payload["status"] == "closed"
    assert payload["location_status"] == "closed"
    assert payload["is_active"] is True


def test_project_shelter_cancelled_deletes_by_code():
    """draft-shelter-cancelled-status.md — a cancelled shelter leaves the public plane
    entirely; the `_id` lets the caller purge its shelter-scoped projections too."""
    doc = {
        "_id": "shelter:01CANCEL",
        "type": "shelter",
        "code": "SH009",
        "name": "ศูนย์ที่สร้างผิด",
        "operation_status": "cancelled",
    }
    assert project_shelter(doc) == ("delete", {"_id": "SH009"})


def _registry_shelter(**overrides):
    doc = {
        "_id": "shelter:01VIS",
        "type": "shelter",
        "code": "SH011",
        "name": "ศูนย์ทดสอบ",
        "operation_status": "active",
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    doc.update(overrides)
    return doc


def test_project_shelter_public_visible_false_deletes_by_code():
    """CR-251 FR-7 — hidden leaves the public plane
    like cancelled; the `_id` lets the caller purge its shelter-scoped projections."""
    doc = _registry_shelter(feature_flags={"public_visible": False})
    assert project_shelter(doc) == ("delete", {"_id": "SH011"})


def test_project_shelter_public_hidden_wins_over_status_and_closed_retention():
    """A hidden shelter is removed even when its status would otherwise soft-retain it (E-1)."""
    doc = _registry_shelter(
        operation_status="closed", feature_flags={"public_visible": False}
    )
    assert project_shelter(doc) == ("delete", {"_id": "SH011"})


def test_project_shelter_public_visible_true_upserts():
    doc = _registry_shelter(feature_flags={"public_visible": True})
    action, payload = project_shelter(doc)
    assert action == "upsert"
    assert payload is not None and payload["_id"] == "SH011"


def test_project_shelter_missing_public_visible_key_upserts():
    """FR-2 — a stored flags object without the key (or no flags at all) stays visible."""
    action, payload = project_shelter(
        _registry_shelter(feature_flags={"allow_pets": True})
    )
    assert action == "upsert"
    assert payload is not None and payload["_id"] == "SH011"

    action, payload = project_shelter(_registry_shelter())
    assert action == "upsert"


def test_project_shelter_only_boolean_false_hides():
    """FR-2 — only a real boolean false takes effect; a string "false" does not."""
    action, _ = project_shelter(
        _registry_shelter(feature_flags={"public_visible": "false"})
    )
    assert action == "upsert"


def test_project_shelter_cancelled_still_deletes_when_public_visible_true():
    """FR-6 / regression — the cancelled branch is unaffected by the new flag."""
    doc = _registry_shelter(
        operation_status="cancelled", feature_flags={"public_visible": True}
    )
    assert project_shelter(doc) == ("delete", {"_id": "SH011"})


def test_project_shelter_malformed_doc_deletes():
    """Only malformed/non-shelter docs hard-delete here — the true archive signal (a
    CouchDB tombstone) is handled separately via `apply_shelter_deactivate`."""
    assert project_shelter({"type": "household"}) == ("delete", None)
    assert project_shelter({"type": "shelter"}) == ("delete", None)


def test_compose_address_prefers_structured_fields_over_legacy():
    from worker.projectors.shelter import compose_address

    assert (
        compose_address(
            {
                "address_no": "99/1",
                "subdistrict": "หาดใหญ่",
                "district": "หาดใหญ่",
                "province": "สงขลา",
            }
        )
        == "99/1 ต.หาดใหญ่ อ.หาดใหญ่ จ.สงขลา"
    )
    assert (
        compose_address({"location": {"address": "legacy address"}}) == "legacy address"
    )
    assert compose_address({}) is None


def test_map_public_shelter_status():
    assert map_public_shelter_status({"operation_status": "full_capacity"}) == "full"
    assert map_public_shelter_status({"operation_status": "active"}) == "open"
    assert map_public_shelter_status({"operation_status": "standby"}) == "standby"
    assert map_public_shelter_status({"operation_status": "closed"}) == "closed"


def test_project_shelter_standby_keeps_status():
    action, payload = project_shelter(
        {
            "_id": "shelter:01STANDBY",
            "type": "shelter",
            "code": "SH001",
            "name": "ศูนย์สแตนด์บาย",
            "operation_status": "standby",
            "capacity": 100,
            "updated_at": "2026-01-01T00:00:00.000Z",
        }
    )
    assert action == "upsert"
    assert payload is not None
    assert payload["status"] == "standby"
    assert payload["location_status"] == "standby"
    assert payload["is_active"] is True


def test_classify_registry_shelter_variants():
    def phase(doc):
        return classify_registry_shelter(doc, retention_months=3, now=datetime.now(UTC))

    assert phase({"operation_status": "active"}) is RetentionPhase.OPEN
    assert phase({"operation_status": "standby"}) is RetentionPhase.OPEN
    assert phase({"status": "open"}) is RetentionPhase.OPEN
    assert phase({"operation_status": "cancelled"}) is RetentionPhase.HIDDEN
    # CR-251 FR-8: hidden (public_visible false) is never bootstrapped/listened; missing = open
    hidden = {"operation_status": "active", "feature_flags": {"public_visible": False}}
    assert phase(hidden) is RetentionPhase.HIDDEN
    assert not phase(hidden).is_listened and not phase(hidden).is_bootstrapped
    assert (
        phase(
            {"operation_status": "closed", "feature_flags": {"public_visible": False}}
        )
        is RetentionPhase.HIDDEN
    )
    assert (
        phase({"operation_status": "active", "feature_flags": {"public_visible": True}})
        is RetentionPhase.OPEN
    )
    assert (
        phase({"operation_status": "active", "feature_flags": {}})
        is RetentionPhase.OPEN
    )
    assert phase({"operation_status": "closed"}) is RetentionPhase.CLOSED_WITHOUT_DATE
    assert (
        phase(
            {"operation_status": "closed", "closed_at": datetime.now(UTC).isoformat()}
        )
        is RetentionPhase.CLOSED_WITHIN_RETENTION
    )


def test_project_evacuee_maps_person_id_and_plaintext_fields():
    doc = {
        "_id": "evacuee:01TEST",
        "type": "evacuee",
        "first_name": "สมชาย",
        "last_name": "ใจดี",
        "phone": "0811111111",
        "gender": "male",
        "person_id": {"cardType": "national_id", "number": "3900100244192"},
        "household_id": "household:01HH",
        "current_stay": {
            "status": "active",
            "zone": "โซนที่ General",
            "since": "2026-01-01T00:00:00.000Z",
        },
        "privacy": {"search_excluded": False},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    household = {
        "subdistrict": "หาดใหญ่",
        "district": "หาดใหญ่",
        "province": "สงขลา",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001", household=household)
    assert action == "upsert"
    assert payload is not None
    assert payload["first_name"] == "สมชาย"
    assert payload["first_name_key"] == "สมชาย"
    # CR-257: plaintext PII; the API masks it per endpoint/scope.
    assert payload["last_name"] == "ใจดี"
    assert payload["last_name_hash"] == last_name_hash("ใจดี")
    assert payload["national_id"] == "3900100244192"
    assert payload["national_id_hash"] == national_id_hash("3900100244192")
    assert payload["id_card_type"] == "national_id"
    assert payload["passport_id"] is None
    assert payload["phone"] == "0811111111"
    assert payload["phone_hash"] == sha256_hex("0811111111")
    assert payload["gender"] == "male"
    assert payload["care_zone"] == "โซนที่ General"
    assert payload["household_id"] == "household:01HH"
    assert payload["address"] == {
        "address_no": None,
        "village_no": None,
        "subdistrict": "หาดใหญ่",
        "district": "หาดใหญ่",
        "province": "สงขลา",
        "postal_code": None,
    }
    assert not [key for key in payload if key.endswith("_masked")]


def test_project_evacuee_search_keys_are_normalized():
    doc = {
        "_id": "evacuee:keys",
        "type": "evacuee",
        "first_name": "  John   PAUL ",
        "last_name": "van der Berg",
        "current_stay": {"status": "active"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    _, payload = project_evacuee(doc, shelter_code="SH001")
    assert payload is not None
    assert payload["first_name"] == "  John   PAUL "  # display value is untouched
    assert payload["first_name_key"] == "john paul"
    assert payload["last_name_hash"] == last_name_hash("vanderberg")


def test_project_evacuee_without_a_surname_has_no_surname_hash():
    doc = {
        "_id": "evacuee:nosurname",
        "type": "evacuee",
        "first_name": "สมหมาย",
        "last_name": "",
        "current_stay": {"status": "active"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    _, payload = project_evacuee(doc, shelter_code="SH001")
    assert payload is not None
    assert payload["last_name_hash"] is None
    assert payload["first_name_key"] == "สมหมาย"


def test_project_evacuee_passport():
    doc = {
        "_id": "evacuee:02TEST",
        "type": "evacuee",
        "first_name": "John",
        "last_name": "Doe",
        "person_id": {"cardType": "passport", "number": "AB1234567"},
        "current_stay": {"status": "pre_registered"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001")
    assert action == "upsert"
    assert payload is not None
    assert payload["passport_hash"] == passport_hash("AB1234567")
    assert payload["passport_id"] == "AB1234567"
    assert payload["id_card_type"] == "passport"
    assert payload["national_id"] is None
    assert payload["national_id_hash"] is None


@pytest.mark.parametrize(
    "status", ["pre_registered", "reserved", "kiosk_registered", "cancelled"]
)
def test_project_evacuee_pending_registration_has_no_checkin_time(status):
    doc = {
        "_id": "evacuee:pending",
        "type": "evacuee",
        "current_stay": {
            "status": status,
            "since": "2026-01-01T00:00:00.000Z",
        },
    }

    action, payload = project_evacuee(doc, shelter_code="SH001")

    assert action == "upsert"
    assert payload is not None
    assert payload["checked_in_at"] is None


@pytest.mark.parametrize(
    "status",
    ["active", "room_confirmed", "temporary_leave", "checked_out", "transferred"],
)
def test_project_evacuee_checked_in_statuses_keep_checkin_time(status):
    doc = {
        "_id": "evacuee:stayed",
        "type": "evacuee",
        "current_stay": {"status": status, "since": "2026-01-01T00:00:00.000Z"},
    }

    action, payload = project_evacuee(doc, shelter_code="SH001")

    assert action == "upsert"
    assert payload is not None
    assert payload["checked_in_at"] == datetime(2026, 1, 1, tzinfo=UTC)


def test_project_evacuee_pink_card_hashes_national_id_field():
    doc = {
        "_id": "evacuee:03PINK",
        "type": "evacuee",
        "first_name": "สมหญิง",
        "last_name": "ใจดี",
        "person_id": {"cardType": "pink_card", "number": "3900100244192"},
        "current_stay": {"status": "active"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001")
    assert action == "upsert"
    assert payload is not None
    assert payload["national_id_hash"] == national_id_hash("3900100244192")
    assert payload["national_id"] == "3900100244192"
    assert payload["id_card_type"] == "pink_card"


def test_project_evacuee_other_card_hashes_national_id_field():
    doc = {
        "_id": "evacuee:04OTHER",
        "type": "evacuee",
        "first_name": "สมปอง",
        "last_name": "ใจดี",
        "person_id": {"cardType": "other", "number": "DOC-999"},
        "current_stay": {"status": "active"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001")
    assert action == "upsert"
    assert payload is not None
    assert payload["national_id_hash"] == national_id_hash("DOC-999")
    assert payload["national_id"] == "DOC-999"
    assert payload["id_card_type"] == "other"


def test_project_evacuee_search_excluded_deletes():
    doc = {
        "_id": "evacuee:01OPT",
        "type": "evacuee",
        "first_name": "ลับ",
        "last_name": "ลับ",
        "privacy": {"search_excluded": True},
        "current_stay": {"status": "active"},
        "updated_at": "2026-01-01T00:00:00.000Z",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001")
    assert action == "delete"
    assert payload == {"_id": "evacuee:01OPT"}


def test_project_evacuee_basic_consent_deletes_projection():
    """PDPA FR-40 — a basic-mode person leaves every public read via the existing delete."""
    doc = {
        "_id": "evacuee:01BASIC",
        "type": "evacuee",
        "schema_v": 15,
        "first_name": "พื้นฐาน",
        "last_name": "ใจดี",
        "person_id": {"cardType": "national_id", "number": "3900100244192"},
        "household_id": "household:01HH",
        "privacy": {"search_excluded": True},
        "consent": {
            "mode": "basic",
            "health": False,
            "ref": "CS-7K3QZ9MD",
            "given_at": "2026-10-25T03:15:00.000Z",
            "notice_version": "2026-10-25",
            "given_by": "self",
            "giver_evacuee_id": None,
            "recorded_verbally_by": None,
            "channel": "web",
        },
        "current_stay": {
            "status": "active",
            "zone": "A",
            "since": "2026-10-25T03:15:00.000Z",
        },
        "updated_at": "2026-10-25T03:15:00.000Z",
    }
    action, payload = project_evacuee(doc, shelter_code="SH001")
    assert action == "delete"
    assert payload == {"_id": "evacuee:01BASIC"}


def test_compute_needs_aggregates_campaign_minus_donations():
    campaigns = [
        {
            "_id": "donation_campaign:01",
            "needs": [{"item_id": "item:rice", "qty_target": "10"}],
        }
    ]
    donations = [
        {
            "campaign_id": "donation_campaign:01",
            "status": "declared",
            "items": [{"item_id": "item:rice", "qty": "3"}],
        }
    ]
    remaining, item_campaign = compute_needs(campaigns, donations)
    assert remaining["item:rice"] == Decimal(7)
    assert item_campaign["item:rice"] == "donation_campaign:01"


# --- CR-060: plan_need_counters (pure) ---


def _campaign(**overrides):
    doc = {
        "_id": "donation_campaign:01",
        "type": "donation_campaign",
        "status": "open",
        "needs": [
            {"item_id": "item:rice", "qty_target": "10"},
            {"item_id": "item:water", "qty_target": 25},
        ],
    }
    doc.update(overrides)
    return doc


def test_plan_need_counters_one_seed_per_need():
    seeds = plan_need_counters(_campaign(), shelter_code="SH001")
    assert [(s.item_id, s.qty_target) for s in seeds] == [
        ("item:rice", Decimal(10)),
        ("item:water", Decimal(25)),
    ]
    assert {s.shelter_code for s in seeds} == {"SH001"}
    assert {s.campaign_id for s in seeds} == {"donation_campaign:01"}


def test_plan_need_counters_skips_closed_campaign():
    # FR-4: closed campaign yields no plan, so existing counters are never touched.
    assert plan_need_counters(_campaign(status="closed"), shelter_code="SH001") == []


def test_plan_need_counters_ignores_other_doc_types():
    assert plan_need_counters(_campaign(type="supply_item"), shelter_code="SH001") == []


def test_plan_need_counters_skips_unusable_needs():
    campaign = _campaign(
        needs=[
            {"qty_target": "5"},  # no item_id
            {"item_id": "item:rice"},  # qty_target missing
            {"item_id": "item:soap", "qty_target": "abc"},  # unparseable
            {"item_id": "item:blanket", "qty_target": "-3"},  # bad data
            {"item_id": "item:egg", "qty_target": "0"},  # kept: "งดรับ" must block
        ]
    )
    seeds = plan_need_counters(campaign, shelter_code="SH001")
    assert [(s.item_id, s.qty_target) for s in seeds] == [("item:egg", Decimal(0))]


def test_plan_need_counters_dedups_repeated_item():
    campaign = _campaign(
        needs=[
            {"item_id": "item:rice", "qty_target": "10"},
            {"item_id": "item:rice", "qty_target": "99"},
        ]
    )
    seeds = plan_need_counters(campaign, shelter_code="SH001")
    assert [(s.item_id, s.qty_target) for s in seeds] == [("item:rice", Decimal(10))]


# --- needs[].status closed — must mirror the TS computeNeeds (T-22 §1.6, CR-052) ---


def _open_campaign(campaign_id: str, needs: list[dict]) -> dict:
    return {
        "_id": campaign_id,
        "type": "donation_campaign",
        "status": "open",
        "needs": needs,
    }


def test_compute_needs_reports_a_closed_need_as_taking_nothing():
    remaining, _ = compute_needs(
        [
            _open_campaign(
                "c1",
                [{"item_id": "item:rice", "qty_target": "100", "status": "closed"}],
            )
        ],
        [],
    )
    assert remaining["item:rice"] == Decimal(0)


def test_compute_needs_keeps_a_closed_need_in_the_map():
    """A missing key reads as "not tracked" downstream and lets the booking through."""
    remaining, _ = compute_needs(
        [
            _open_campaign(
                "c1",
                [{"item_id": "item:rice", "qty_target": "100", "status": "closed"}],
            )
        ],
        [],
    )
    assert "item:rice" in remaining


def test_compute_needs_ignores_donations_against_a_closed_need():
    remaining, _ = compute_needs(
        [
            _open_campaign(
                "c1",
                [{"item_id": "item:rice", "qty_target": "100", "status": "closed"}],
            )
        ],
        [
            {
                "campaign_id": "c1",
                "status": "declared",
                "items": [{"item_id": "item:rice", "qty": "30"}],
            }
        ],
    )
    assert remaining["item:rice"] == Decimal(0)


def test_compute_needs_still_offers_an_item_another_campaign_has_open():
    remaining, item_campaign = compute_needs(
        [
            _open_campaign(
                "c1",
                [{"item_id": "item:rice", "qty_target": "100", "status": "closed"}],
            ),
            _open_campaign("c2", [{"item_id": "item:rice", "qty_target": "40"}]),
        ],
        [],
    )
    assert remaining["item:rice"] == Decimal(40)
    # Binding to the closed campaign would hand the donation to a counter with room
    # while the campaign that can actually take it goes unused.
    assert item_campaign["item:rice"] == "c2"


# --- on-hand stock (T-22 cut-off) — ต้องตรงกับ TS compute-needs.test.ts เคสต่อเคส ---


def _ledger(item_id: str, qty: str, reason: str = "donation", ref_id=None) -> dict:
    return {
        "type": "stock_ledger",
        "item_id": item_id,
        "qty": qty,
        "reason": reason,
        "ref_id": ref_id,
    }


def _don(did: str, campaign_id, status: str, item_id: str, qty: str) -> dict:
    return {
        "_id": did,
        "type": "donation",
        "campaign_id": campaign_id,
        "status": status,
        "items": [{"item_id": item_id, "qty": qty}],
    }


def test_compute_needs_counts_what_the_warehouse_holds():
    """540 kg on the shelf against a 500 kg target is not "ด่วน! ขาด 450"."""
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [],
        [_ledger("item:rice", "540")],
    )
    assert remaining["item:rice"] == Decimal(-40)


def test_compute_needs_adds_on_hand_and_reserved():
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [_don("donation:1", "c1", "declared", "item:rice", "50")],
        [_ledger("item:rice", "300")],
    )
    assert remaining["item:rice"] == Decimal(150)


def test_compute_needs_does_not_double_count_a_ledgered_receipt():
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [_don("donation:1", "c1", "received", "item:rice", "100")],
        [_ledger("item:rice", "100", ref_id="donation:1")],
    )
    assert remaining["item:rice"] == Decimal(400)


def test_compute_needs_still_owes_a_receipt_not_in_the_ledger():
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [_don("donation:1", "c1", "received", "item:rice", "100")],
        [],
    )
    assert remaining["item:rice"] == Decimal(400)


def test_compute_needs_reopens_when_stock_is_issued_out():
    """T-22 "เปิดรับใหม่อัตโนมัติ" — distributing out is a negative ledger row."""
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [],
        [
            _ledger("item:rice", "500"),
            _ledger("item:rice", "-120", reason="distribute"),
        ],
    )
    assert remaining["item:rice"] == Decimal(120)


def test_compute_needs_without_ledgers_behaves_as_before():
    remaining, _ = compute_needs(
        [_open_campaign("c1", [{"item_id": "item:rice", "qty_target": "500"}])],
        [_don("donation:1", "c1", "declared", "item:rice", "50")],
    )
    assert remaining["item:rice"] == Decimal(450)


# --- PDPA D8: count_stay_statuses (pure) ---


def test_count_stay_statuses_counts_search_excluded_evacuees():
    """Opted-out / basic-consent evacuees have no `public_persons` row but still count."""
    counts = count_stay_statuses(
        [
            {"_id": "e1", "type": "evacuee", "current_stay": {"status": "active"}},
            {
                "_id": "e2",
                "type": "evacuee",
                "privacy": {"search_excluded": True},
                "current_stay": {"status": "active"},
            },
            {
                "_id": "e3",
                "type": "evacuee",
                "privacy": {"search_excluded": True},
                "current_stay": {"status": "pre_registered"},
            },
            {"_id": "e4", "type": "evacuee", "current_stay": {"status": "checked_out"}},
            # No stay status and non-evacuee docs are not counted.
            {"_id": "e5", "type": "evacuee"},
            {"_id": "h1", "type": "household", "current_stay": {"status": "active"}},
        ]
    )
    assert counts == {"active": 2, "pre_registered": 1, "checked_out": 1}


# --- #1241: count_zone_stay_statuses (pure) ---


def test_count_zone_stay_statuses_groups_by_zone_then_status():
    """Every status is kept per zone (the API picks Present); search-excluded count too."""
    counts = count_zone_stay_statuses(
        [
            {
                "_id": "e1",
                "type": "evacuee",
                "current_stay": {"status": "active", "zone": "A"},
            },
            {
                "_id": "e2",
                "type": "evacuee",
                "privacy": {"search_excluded": True},
                "current_stay": {"status": "room_confirmed", "zone": "A"},
            },
            {
                "_id": "e3",
                "type": "evacuee",
                "current_stay": {"status": "temporary_leave", "zone": "B"},
            },
            {
                "_id": "e4",
                "type": "evacuee",
                "current_stay": {"status": "checked_out", "zone": "B"},
            },
            # No zone, no status, or not an evacuee: skipped.
            {
                "_id": "e5",
                "type": "evacuee",
                "current_stay": {"status": "active", "zone": None},
            },
            {
                "_id": "e6",
                "type": "evacuee",
                "current_stay": {"status": "active", "zone": ""},
            },
            {"_id": "e7", "type": "evacuee", "current_stay": {"zone": "A"}},
            {
                "_id": "h1",
                "type": "household",
                "current_stay": {"status": "active", "zone": "A"},
            },
        ]
    )
    assert counts == {
        "A": {"active": 1, "room_confirmed": 1},
        "B": {"temporary_leave": 1, "checked_out": 1},
    }


def test_count_zone_stay_statuses_empty_when_nobody_has_a_zone():
    assert count_zone_stay_statuses([{"_id": "e1", "type": "evacuee"}]) == {}


# --- EXT-005: aggregate_occupancy (pure) ---


def _active_evacuee(**overrides) -> dict:
    doc = {
        "_id": "evacuee:01",
        "type": "evacuee",
        "gender": "male",
        "current_stay": {"status": "active"},
    }
    doc.update(overrides)
    return doc


def test_aggregate_occupancy_counts_only_active_evacuees():
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1"),
            {
                "_id": "e2",
                "type": "evacuee",
                "gender": "female",
                "current_stay": {"status": "checked_out"},
            },
            {
                "_id": "e3",
                "type": "evacuee",
                "gender": "female",
                "current_stay": {"status": "pre_registered"},
            },
        ]
    )
    assert total == 1
    assert breakdown["male"] == 1
    assert breakdown["female"] == 0


def test_aggregate_occupancy_gender_split():
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", gender="male"),
            _active_evacuee(_id="e2", gender="female"),
            _active_evacuee(_id="e3", gender="other"),
        ]
    )
    assert total == 3
    assert breakdown["male"] == 1
    assert breakdown["female"] == 1
    # legacy 'other' is counted as unspecified (decision sync 2026-10-09)
    assert breakdown["gender_unspecified"] == 1


def test_aggregate_occupancy_null_gender_counts_as_unspecified():
    """decision sync 2026-10-09: gender=None (any channel) → gender_unspecified."""
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", gender=None),
            _active_evacuee(_id="e2", gender="female"),
        ]
    )
    assert total == 2
    assert breakdown["male"] == 0
    assert breakdown["female"] == 1
    assert breakdown["gender_unspecified"] == 1


def test_aggregate_occupancy_missing_gender_key_counts_as_unspecified():
    doc = _active_evacuee(_id="e1")
    doc.pop("gender", None)
    total, breakdown = aggregate_occupancy([doc])
    assert total == 1
    assert breakdown["gender_unspecified"] == 1


def test_aggregate_occupancy_gender_groups_partition_total():
    """Invariant: male + female + gender_unspecified == occupancy_total."""
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", gender="male"),
            _active_evacuee(_id="e2", gender="male"),
            _active_evacuee(_id="e3", gender="female"),
            _active_evacuee(_id="e4", gender="other"),
            _active_evacuee(_id="e5", gender=None),
            _active_evacuee(_id="e6", gender="unexpected"),
            {
                "_id": "e7",
                "type": "evacuee",
                "gender": None,
                "current_stay": {"status": "checked_out"},
            },
        ]
    )
    assert total == 6
    assert breakdown["male"] == 2
    assert breakdown["female"] == 1
    assert breakdown["gender_unspecified"] == 3
    assert (
        breakdown["male"] + breakdown["female"] + breakdown["gender_unspecified"]
        == total
    )


def test_aggregate_occupancy_age_buckets():
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", age=3),
            _active_evacuee(_id="e2", age=61),
            _active_evacuee(_id="e3", age=30),
        ]
    )
    assert total == 3
    assert breakdown["child_under_5"] == 1
    assert breakdown["elderly_over_60"] == 1


def test_aggregate_occupancy_counts_room_confirmed_as_in_shelter():
    """decision sync 2026-11-02: in shelter = active + room_confirmed (staff in-shelter.ts)."""
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1"),
            _active_evacuee(_id="e2", current_stay={"status": "room_confirmed"}),
            _active_evacuee(_id="e3", current_stay={"status": "temporary_leave"}),
            _active_evacuee(_id="e4", current_stay={"status": "arriving"}),
        ]
    )
    assert total == 2
    assert breakdown["male"] == 2


def test_aggregate_occupancy_age_buckets_fall_back_to_birth_year():
    """Registration stores `birth_year` (พ.ศ.), not `age` — buckets must use it."""
    year_be = datetime.now(UTC).year + 543
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", birth_year=year_be - 2),
            _active_evacuee(_id="e2", birth_year=year_be - 70),
            _active_evacuee(_id="e3", birth_year=year_be - 30),
            _active_evacuee(_id="e4", birth_year=year_be + 5),  # future = unknown age
        ]
    )
    assert total == 4
    assert breakdown["child_under_5"] == 1
    assert breakdown["elderly_over_60"] == 1


def test_aggregate_occupancy_special_needs_tags_are_case_insensitive():
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(_id="e1", special_needs=["Pregnant"]),
            _active_evacuee(_id="e2", special_needs=["bedridden", "disabled"]),
        ]
    )
    assert total == 2
    assert breakdown["pregnant"] == 1
    assert breakdown["bedridden"] == 1
    assert breakdown["disabled"] == 1


def test_aggregate_occupancy_overlapping_groups_do_not_sum_to_total():
    """ODT EXT-005 note — breakdown groups may overlap and needn't sum to total."""
    total, breakdown = aggregate_occupancy(
        [
            _active_evacuee(
                _id="e1", age=61, gender="female", special_needs=["bedridden"]
            )
        ]
    )
    assert total == 1
    assert breakdown["female"] == 1
    assert breakdown["elderly_over_60"] == 1
    assert breakdown["bedridden"] == 1


def test_aggregate_occupancy_ignores_non_evacuee_docs_and_missing_age():
    total, breakdown = aggregate_occupancy(
        [
            {"_id": "x1", "type": "household"},
            _active_evacuee(_id="e1", age=None),
        ]
    )
    assert total == 1
    assert breakdown["child_under_5"] == 0
    assert breakdown["elderly_over_60"] == 0


def test_aggregate_occupancy_empty_list():
    total, breakdown = aggregate_occupancy([])
    assert total == 0
    assert breakdown == {
        "male": 0,
        "female": 0,
        "gender_unspecified": 0,
        "child_under_5": 0,
        "elderly_over_60": 0,
        "pregnant": 0,
        "bedridden": 0,
        "disabled": 0,
    }


# --- EXT-004/006: stock projector (pure) ---


def test_category_to_type_code_maps_known_categories():
    assert category_to_type_code("food") == "food"
    assert category_to_type_code("medicine") == "medication"
    assert category_to_type_code("medical equipment") == "medical-equipment"


def test_category_to_type_code_falls_back_to_genaral():
    """`genaral` (M6's own spelling) is the intentional catch-all — CR-109 / ADR 0002."""
    assert category_to_type_code("hygiene") == "genaral"
    assert category_to_type_code(None) == "genaral"
    assert category_to_type_code("") == "genaral"


def test_calculate_reorder_threshold_daily():
    # 100 occupants * 3 L/person/day * 2 days reserve = 600
    assert (
        calculate_reorder_threshold(
            100, consumption_rate="3", target_reserve_days=2, timeframe="daily"
        )
        == 600.0
    )


def test_calculate_reorder_threshold_weekly_divides_by_seven():
    assert (
        calculate_reorder_threshold(
            70, consumption_rate="7", target_reserve_days=1, timeframe="weekly"
        )
        == 70.0
    )


def test_calculate_reorder_threshold_missing_inputs_returns_none():
    assert (
        calculate_reorder_threshold(
            100, consumption_rate=None, target_reserve_days=2, timeframe=None
        )
        is None
    )
    assert (
        calculate_reorder_threshold(
            100, consumption_rate="3", target_reserve_days=None, timeframe=None
        )
        is None
    )


def test_resolve_reorder_threshold_override_reorder_level_wins_without_rate():
    threshold = resolve_reorder_threshold(
        occupancy=100,
        item={"consumption_rate": None, "target_reserve_days": None, "timeframe": None},
        override={
            "reorder_level": 50,
            "consumption_rate": None,
            "target_reserve_days": None,
        },
    )
    assert threshold == 50.0


def test_resolve_reorder_threshold_override_rate_takes_priority_over_reorder_level():
    threshold = resolve_reorder_threshold(
        occupancy=100,
        item={
            "consumption_rate": None,
            "target_reserve_days": None,
            "timeframe": "daily",
        },
        override={
            "reorder_level": 999,
            "consumption_rate": "1",
            "target_reserve_days": 2,
        },
    )
    assert threshold == 200.0


def test_resolve_reorder_threshold_falls_back_to_catalog_item_when_no_override():
    threshold = resolve_reorder_threshold(
        occupancy=100,
        item={"consumption_rate": "3", "target_reserve_days": 2, "timeframe": "daily"},
        override=None,
    )
    assert threshold == 600.0


def test_resolve_reorder_threshold_none_when_nothing_configured():
    assert (
        resolve_reorder_threshold(
            occupancy=100,
            item={
                "consumption_rate": None,
                "target_reserve_days": None,
                "timeframe": None,
            },
            override=None,
        )
        is None
    )


def test_compute_shelter_stocks_maps_fields_and_keeps_zero_balances():
    ledgers = [
        {"type": "stock_ledger", "item_id": "item:rice", "qty": "480"},
        {"type": "stock_ledger", "item_id": "item:blanket", "qty": "120"},
        {"type": "stock_ledger", "item_id": "item:soap", "qty": "10"},
        {"type": "stock_ledger", "item_id": "item:soap", "qty": "-10"},
    ]
    catalog = {
        "item:rice": {
            "name": "ข้าวสาร",
            "category": "food",
            "unit": "กก.",
            "sku": "GEN-005",
        },
        "item:blanket": {"name": "ผ้าห่ม", "category": None, "unit": "ผืน", "sku": None},
    }
    payloads = compute_shelter_stocks(ledgers, catalog, {}, occupancy=0)
    by_item = {p["item_id"]: p for p in payloads}

    assert by_item["item:rice"]["quantity_on_hand"] == 480.0
    assert by_item["item:rice"]["type_code"] == "food"
    assert by_item["item:rice"]["m6_item_code"] == "GEN-005"
    assert by_item["item:rice"]["m6_reference_id"] is None
    assert by_item["item:rice"]["source"] == "direct_donation"

    assert by_item["item:blanket"]["type_code"] == "genaral"
    assert by_item["item:blanket"]["name_th"] == "ผ้าห่ม"

    # Zero-balance items stay listed (unlike public_needs, which drops satisfied needs).
    assert by_item["item:soap"]["quantity_on_hand"] == 0.0
    assert (
        by_item["item:soap"]["name_th"] == "item:soap"
    )  # not in catalog — id fallback


# ── volunteer shift assignments (CR-092 หน้าจอ 6) ──────────────────────────────


def _shift_doc(**overrides):
    doc = {
        "_id": "shift_assignment:01ABC",
        "type": "shift_assignment",
        "job_id": "job:01JOB",
        "volunteer_id": "volunteer:01VOL",
        "date": "2026-09-01",
        "shift": "custom",
        "station": "ครัวกลาง",
        "duty_window": {
            "start_ts": "2026-09-01T08:00:00Z",
            "end_ts": "2026-09-01T12:00:00Z",
        },
        "status": "assigned",
        "updated_at": "2026-08-28T00:00:00Z",
    }
    doc.update(overrides)
    return doc


def test_project_shift_assignment_takes_the_phone_hash_from_the_profile():
    action, payload = project_shift_assignment(
        _shift_doc(),
        shelter_code="SH001",
        volunteer={"phone_hash": "deadbeef", "phone": "0812345678"},
    )
    assert action == "upsert"
    assert payload["phone_hash"] == "deadbeef"
    assert payload["station"] == "ครัวกลาง"


def test_project_shift_assignment_hashes_a_profile_written_before_phone_hash_existed():
    _, payload = project_shift_assignment(
        _shift_doc(), shelter_code="SH001", volunteer={"phone": "0812345678"}
    )
    assert payload["phone_hash"] == sha256_hex("0812345678")


def test_project_shift_assignment_drops_a_cancelled_shift():
    action, payload = project_shift_assignment(
        _shift_doc(status="cancelled"), shelter_code="SH001", volunteer={}
    )
    assert action == "delete"
    assert payload == {"_id": "shift_assignment:01ABC"}


def test_project_shift_assignment_survives_an_unparseable_duty_window():
    _, payload = project_shift_assignment(
        _shift_doc(duty_window={"start_ts": "not-a-date", "end_ts": None}),
        shelter_code="SH001",
        volunteer={},
    )
    assert payload["duty_window"] == {"start_ts": None, "end_ts": None}


def test_project_shift_assignment_ignores_another_doc_type():
    action, _ = project_shift_assignment(
        _shift_doc(type="job"), shelter_code="SH001", volunteer={}
    )
    assert action == "ignore"


@pytest.mark.asyncio
async def test_project_needs_for_shelter_visible_on_home_and_urgency():
    from unittest.mock import AsyncMock

    from worker.projectors.needs import project_needs_for_shelter

    couch = AsyncMock()
    couch.database_exists = AsyncMock(return_value=True)

    campaign_visible = {
        "_id": "donation_campaign:01",
        "type": "donation_campaign",
        "status": "open",
        "visible_on_home": True,
        "urgency": "critical",
        "needs": [{"item_id": "item:water", "qty_target": "1000", "unit": "bottle"}],
    }
    campaign_hidden = {
        "_id": "donation_campaign:02",
        "type": "donation_campaign",
        "status": "open",
        "visible_on_home": False,
        "urgency": "normal",
        "needs": [{"item_id": "item:rice", "qty_target": "500", "unit": "kg"}],
    }

    async def mock_iter(db):
        if db == "catalog":
            yield {
                "_id": "item:water",
                "type": "supply_item",
                "name": "น้ำดื่ม",
                "category": "water",
                "unit": "bottle",
            }
            yield {
                "_id": "item:rice",
                "type": "supply_item",
                "name": "ข้าวสาร",
                "category": "food",
                "unit": "kg",
            }
        else:
            yield campaign_visible
            yield campaign_hidden

    couch.iter_all_docs = mock_iter

    actions = await project_needs_for_shelter(couch, "SH001")
    action_dict = {a[1]["_id"]: (a[0], a[1]) for a in actions if a[0] == "upsert"}
    (prune,) = [a[1] for a in actions if a[0] == "prune"]

    # item:rice from the hidden campaign has no card: the prune retracts it
    assert "SH001:item:rice@-" not in action_dict
    assert prune["keep_ids"] == ["SH001:item:water@-"]

    # item:water from visible campaign must be upserted with qty_target and urgency="critical"
    assert "SH001:item:water@-" in action_dict
    payload = action_dict["SH001:item:water@-"][1]
    assert payload["qty_target"] == Decimal(1000)
    assert payload["qty_needed"] == Decimal(1000)
    assert payload["urgency"] == "critical"


# --- CR-253: parking_points + parking_vehicle_types ---


def _parking_shelter(points=None, availability="available", legacy=(), **extra):
    action, payload = project_shelter(
        {
            "type": "shelter",
            "code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "operation_status": "active",
            "parking_policy": {
                "availability": availability,
                "supported_vehicles": list(legacy),
            },
            "parking_points": points,
            "updated_at": "2026-01-01T00:00:00.000Z",
            **extra,
        }
    )
    assert action == "upsert" and payload is not None
    return payload


def _pp(point_id, name="ลานจอด", vehicles=(), **over):
    return {"id": point_id, "name": name, "vehicles": list(vehicles), **over}


def test_parking_points_only_pinned_points_leave_the_staff_plane():
    payload = _parking_shelter(
        [
            _pp(
                "a",
                lat=7.0086,
                lng=100.4747,
                note="  ประตู 2 ",
                vehicles=[{"type": "car", "max_capacity": 30}],
            ),
            _pp("b"),  # not pinned yet
            _pp("c", lat=0, lng=0),  # (0,0) is not a pin
            _pp("d", lat=91, lng=100),  # out of range
        ]
    )
    assert payload["parking_points"] == [
        {
            "id": "a",
            "name": "ลานจอด",
            "note": "ประตู 2",
            "geo": {"lat": 7.0086, "lng": 100.4747},
            "vehicles": [{"type": "car", "max_capacity": 30}],
        }
    ]


def test_parking_points_blank_note_is_null_and_bad_vehicles_are_dropped():
    payload = _parking_shelter(
        [
            _pp(
                "a",
                lat=7,
                lng=100,
                note="  ",
                vehicles=[
                    {"type": "car", "max_capacity": -1},
                    {"type": "car", "max_capacity": 9},  # duplicate type: first wins
                    {"type": "plane", "max_capacity": 1},
                    "junk",
                ],
            )
        ]
    )
    [point] = payload["parking_points"]
    assert point["note"] is None
    assert point["vehicles"] == [{"type": "car", "max_capacity": None}]


def test_parking_points_hidden_when_availability_is_none():
    payload = _parking_shelter([_pp("a", lat=7, lng=100)], availability="none")
    assert payload["parking_points"] == []


@pytest.mark.parametrize(
    "bad", [None, "x", {"a": 1}, [None, "x", 3], [{"id": 1, "name": "x"}]]
)
def test_parking_fields_survive_a_corrupt_doc(bad):
    payload = _parking_shelter(bad)
    assert payload["parking_points"] == []
    assert payload["parking_vehicle_types"] == []


def test_parking_fields_survive_a_corrupt_policy():
    _, payload = project_shelter(
        {
            "type": "shelter",
            "code": "SH001",
            "name": "x",
            "parking_policy": "junk",
            "updated_at": "2026-01-01",
        }
    )
    assert payload["parking_points"] == [] and payload["parking_vehicle_types"] == []


_LEGACY_CAR = [{"type": "car", "max_capacity": 200}]


@pytest.mark.parametrize(
    ("points", "availability", "legacy", "expected"),
    [
        # Same cases as the TS table in schema.test.ts ('effective vehicles').
        (
            [
                _pp("a", vehicles=[{"type": "car", "max_capacity": 30}]),
                _pp(
                    "b",
                    vehicles=[
                        {"type": "car"},
                        {"type": "boat"},
                        {"type": "motorcycle"},
                    ],
                ),
            ],
            "available",
            _LEGACY_CAR,
            ["motorcycle", "car", "boat"],
        ),
        (
            [_pp("a", vehicles=[{"type": "car", "max_capacity": None}])],
            "available",
            [],
            ["car"],
        ),
        (
            [_pp("a")],
            "available",
            _LEGACY_CAR,
            ["car"],
        ),  # points without vehicles -> legacy
        ([], "available", _LEGACY_CAR, ["car"]),  # no points -> legacy
        (
            [_pp("a", vehicles=[{"type": "car", "max_capacity": 5}])],
            "none",
            _LEGACY_CAR,
            [],
        ),
        (
            [_pp("a", vehicles=[{"type": "boat", "max_capacity": 2}])],
            None,
            [],
            ["boat"],
        ),
        # An unpinned point still counts: it passes the filter without a pin on the map (FR-34).
        ([_pp("a", vehicles=[{"type": "truck"}])], "available", [], ["truck"]),
    ],
)
def test_parking_vehicle_types_follow_the_effective_vehicle_rule(
    points, availability, legacy, expected
):
    payload = _parking_shelter(points, availability=availability, legacy=legacy)
    assert payload["parking_vehicle_types"] == expected


def test_parking_capacity_total_never_decides_a_vehicle_type():
    payload = _parking_shelter([], common_areas={"parking_capacity": 40})
    assert payload["parking_vehicle_types"] == []


# --- decision sync 2026-11-24: partner EXT-002/003 fields + profile ---


def _profile_shelter(**extra):
    action, payload = project_shelter(
        {
            "type": "shelter",
            "code": "SH001",
            "name": "ศูนย์ทดสอบ",
            "operation_status": "active",
            "updated_at": "2026-01-01T00:00:00.000Z",
            **extra,
        }
    )
    assert action == "upsert" and payload is not None
    return payload


def test_partner_text_fields_are_trimmed_and_blank_is_null():
    payload = _profile_shelter(
        name_short="  รร.หาดใหญ่วิทยาลัย ",
        operating_org="เทศบาลนครหาดใหญ่",
        delivery_note="   ",
    )
    assert payload["name_short"] == "รร.หาดใหญ่วิทยาลัย"
    assert payload["operating_org"] == "เทศบาลนครหาดใหญ่"
    assert payload["delivery_note"] is None


def test_partner_text_fields_missing_or_not_strings_are_null():
    payload = _profile_shelter(name_short=12, operating_org=None)
    assert payload["name_short"] is None
    assert payload["operating_org"] is None
    assert payload["delivery_note"] is None


@pytest.mark.parametrize(
    ("level", "expected"),
    [
        ("community", "community"),
        ("lao", "lao"),
        ("provincial", "provincial"),
        ("x", None),
        (None, None),
    ],
)
def test_project_level_only_known_values(level, expected):
    assert _profile_shelter(project_level=level)["project_level"] == expected


def test_profile_projects_the_published_registry_sections():
    payload = _profile_shelter(
        area_m2=850,
        area_type="indoor",
        utilities={
            "power_source": "generator",
            "water_source": "water_tank",
            "communications": ["cellular", "vhf_radio", " "],
            "vhf_channel": " CH 7 ",
        },
        common_areas={
            "central_kitchen": True,
            "helipad": False,
            "logistics_area_m2": 120.5,
        },
        facilities={
            "toilets_male": 6,
            "toilets_female": 8,
            "toilets_accessible": 2,
            "showers": 4,
        },
        risk={
            "elevation_m": 12,
            "entrance_description": "ทางเข้าหลัก",
            "constraints": "น้ำท่วมทางเข้าเมื่อฝนหนัก",
            "secondary_muster_point": "ลานวัด",
        },
        admission_policy={
            "supported_vulnerable_groups": ["elderly", "wheelchair"],
            "pet_policy": {
                "policy": "conditional",
                "categories": [
                    {
                        "category": "small_general",
                        "conditions": ["ต้องมีกรง"],
                        "max_capacity": 10,
                        "location": "หลังอาคาร",
                    }
                ],
            },
        },
        luggage_policy={
            "limitation": "limited",
            "max_per_family": 2,
            "rules": ["no_hazardous_items"],
            "rules_other": " ",
        },
    )
    assert payload["profile"] == {
        "area_m2": 850.0,
        "area_type": "indoor",
        "power_source": "generator",
        "water_source": "water_tank",
        "communications": ["cellular", "vhf_radio"],
        "vhf_channel": "CH 7",
        "central_kitchen": True,
        "helipad": False,
        "logistics_area_m2": 120.5,
        "toilets": {"male": 6, "female": 8, "accessible": 2},
        "showers": 4,
        "risk": {
            "elevation_m": 12.0,
            "constraints": "น้ำท่วมทางเข้าเมื่อฝนหนัก",
            "secondary_muster_point": "ลานวัด",
        },
        "vulnerable_groups": ["elderly", "wheelchair"],
        "pet_policy": {
            "policy": "conditional",
            "categories": [
                {
                    "category": "small_general",
                    "conditions": ["ต้องมีกรง"],
                    "max_capacity": 10,
                }
            ],
        },
        "luggage_policy": {
            "limitation": "limited",
            "max_per_family": 2,
            "rules": ["no_hazardous_items"],
            "rules_other": None,
        },
        "zones": [],
    }


def test_profile_zones_carry_metadata_without_audit_fields():
    payload = _profile_shelter(
        zones=[
            {
                "code": "Z1",
                "name": "โซนหญิง",
                "short_name": "ญ1",
                "type": "female",
                "capacity": 40,
                "status": "closed",
                "closed_at": "2026-11-01T00:00:00Z",
                "closed_by": "staff_a",
                "reason": "ซ่อมหลังคา",
                "specifics": "ชั้น 2",
            },
            {"code": "Z2", "name": "โซนทั่วไป", "capacity": -3},
            {"name": "  "},
            "junk",
        ]
    )
    assert payload["profile"]["zones"] == [
        {
            "code": "Z1",
            "name": "โซนหญิง",
            "type": "female",
            "capacity": 40,
            "status": "closed",
        },
        {
            "code": "Z2",
            "name": "โซนทั่วไป",
            "type": "general",
            "capacity": None,
            "status": "active",
        },
    ]


def test_profile_of_a_doc_without_sections_is_empty_not_none():
    profile = _profile_shelter()["profile"]
    assert profile["toilets"] is None
    assert profile["risk"] is None
    assert profile["pet_policy"] is None
    assert profile["luggage_policy"] is None
    assert profile["communications"] == []
    assert profile["vulnerable_groups"] == []
    assert profile["zones"] == []
    assert profile["central_kitchen"] is None


@pytest.mark.parametrize("bad", ["junk", 3, ["x"], None])
def test_profile_survives_corrupt_sections(bad):
    payload = _profile_shelter(
        utilities=bad,
        common_areas=bad,
        facilities=bad,
        risk=bad,
        admission_policy=bad,
        luggage_policy=bad,
        zones=bad,
    )
    profile = payload["profile"]
    assert profile["power_source"] is None
    assert profile["toilets"] is None
    assert profile["showers"] is None
    assert profile["risk"] is None
    assert profile["pet_policy"] is None
    assert profile["zones"] == []


def test_profile_rejects_negative_and_boolean_numbers():
    profile = _profile_shelter(
        area_m2=-1,
        facilities={"toilets_male": True, "toilets_female": -2, "showers": 3.0},
        risk={"elevation_m": float("nan")},
    )["profile"]
    assert profile["area_m2"] is None
    assert profile["toilets"] == {"male": None, "female": None, "accessible": None}
    assert profile["showers"] == 3
    assert profile["risk"]["elevation_m"] is None
