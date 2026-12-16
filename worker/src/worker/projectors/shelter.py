"""Project registry shelter docs → public_shelters."""

from __future__ import annotations

import logging
import math
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

from dateutil.relativedelta import relativedelta

logger = logging.getLogger(__name__)

ProjectionAction = Literal["upsert", "delete"]


OPEN_STATUSES = frozenset({"open", "active", "standby", "full_capacity"})
CLOSED_STATUSES = frozenset({"closed"})
# A cancelled shelter (set up by mistake / never opened) is hidden from the whole
# public plane — unlike `closed`, which stays listed as a closed location
# (docs/changes/draft-shelter-cancelled-status.md).
CANCELLED_STATUSES = frozenset({"cancelled"})


def resolve_operation_status(doc: dict[str, Any]) -> str | None:
    if doc.get("operation_status"):
        return str(doc["operation_status"])
    if doc.get("status"):
        return str(doc["status"])
    return None


def is_shelter_external(doc: dict[str, Any]) -> bool:
    """CR-252: a shelter run in another system — listed publicly, never operated here."""
    return doc.get("is_external") is True


def resolve_external_url(doc: dict[str, Any]) -> str | None:
    """``external_url`` only when it is a non-blank ``https://`` link (CR-252 FR-2)."""
    raw = doc.get("external_url") if is_shelter_external(doc) else None
    if not isinstance(raw, str):
        return None
    url = raw.strip()
    return url if url.lower().startswith("https://") else None


def is_shelter_cancelled(doc: dict[str, Any]) -> bool:
    return resolve_operation_status(doc) in CANCELLED_STATUSES


def is_shelter_public_hidden(doc: dict[str, Any]) -> bool:
    """Staff switched the shelter off the public plane (`feature_flags.public_visible`
    explicitly false; missing = visible). Handled like `cancelled`."""
    flags = doc.get("feature_flags")
    return isinstance(flags, dict) and flags.get("public_visible") is False


def is_shelter_deleted(doc: dict[str, Any]) -> bool:
    """CR-277 FR-5: soft-deleted (``deleted_at``) or the tombstone of a hard delete
    (``hard_deleted_at``). Hidden from the whole public plane like ``cancelled``; a
    restore clears ``deleted_at`` and the shelter is classified by its status again.

    Mirrors ``isShelterDeleted`` in ``frontend/src/lib/features/shelters/domain/schema.ts``."""
    return any(
        isinstance(doc.get(key), str) and doc.get(key) != ""
        for key in ("deleted_at", "hard_deleted_at")
    )


DEFAULT_RETENTION_MONTHS_AFTER_CLOSE = 3


class RetentionPhase(StrEnum):
    """Where a shelter stands on the public plane (CR-183, data-model §7)."""

    OPEN = "open"
    CLOSED_WITHIN_RETENTION = "closed_within_retention"
    CLOSED_EXPIRED = "closed_expired"
    # D-5: no clock to count from, so persons are kept indefinitely.
    CLOSED_WITHOUT_DATE = "closed_without_date"
    # Cancelled, or no status at all: never part of the public plane.
    HIDDEN = "hidden"
    # CR-252: external shelter — no shelter DB content here, so no listener, no
    # bootstrap, no occupancy (FR-12).
    EXTERNAL = "external"

    @property
    def is_listened(self) -> bool:
        """Whether `_changes` of the shelter DB is tailed (FR-7). Every phase that
        still has persons on the public plane, so an opt-out reaches it (FR-10)."""
        return self in (
            RetentionPhase.OPEN,
            RetentionPhase.CLOSED_WITHIN_RETENTION,
            RetentionPhase.CLOSED_WITHOUT_DATE,
        )

    @property
    def is_bootstrapped(self) -> bool:
        """Whether a bootstrap scan rebuilds the shelter DB (FR-8). Not a closed one
        without date: a scan would bring back persons the pre-CR-183 retention
        already deleted."""
        return self in (RetentionPhase.OPEN, RetentionPhase.CLOSED_WITHIN_RETENTION)


def classify_retention(
    *,
    status: str | None,
    closed_at: datetime | None,
    retention_months: int,
    now: datetime,
    is_external: bool = False,
) -> RetentionPhase:
    """Classify a shelter by its status and close time.

    ``status`` is either the registry ``operation_status`` (legacy ``status``) or the
    projected ``public_shelters.status``; both spell a closed shelter ``closed``."""
    if status is None or status in CANCELLED_STATUSES:
        return RetentionPhase.HIDDEN
    if is_external:
        return RetentionPhase.EXTERNAL
    if status not in CLOSED_STATUSES:
        return RetentionPhase.OPEN
    if closed_at is None:
        return RetentionPhase.CLOSED_WITHOUT_DATE
    # PyMongo returns BSON dates naive (UTC).
    if closed_at.tzinfo is None:
        closed_at = closed_at.replace(tzinfo=UTC)
    if now >= closed_at + relativedelta(months=retention_months):
        return RetentionPhase.CLOSED_EXPIRED
    return RetentionPhase.CLOSED_WITHIN_RETENTION


def classify_registry_shelter(
    doc: dict[str, Any], *, retention_months: int, now: datetime
) -> RetentionPhase:
    # CR-251 FR-8: a hidden shelter is never bootstrapped or listened to (like cancelled).
    # CR-277 FR-5: so is a deleted one, whatever its status.
    if is_shelter_deleted(doc) or is_shelter_public_hidden(doc):
        return RetentionPhase.HIDDEN
    return classify_retention(
        status=resolve_operation_status(doc),
        closed_at=_parse_timestamp(doc.get("closed_at")),
        retention_months=retention_months,
        now=now,
        is_external=is_shelter_external(doc),
    )


def parse_retention_months(config_app: dict[str, Any] | None) -> int:
    """``config:app.retention_months_after_close``, or the default when unusable (FR-6)."""
    value = (config_app or {}).get("retention_months_after_close")
    if isinstance(value, int) and not isinstance(value, bool) and value >= 0:
        return value
    return DEFAULT_RETENTION_MONTHS_AFTER_CLOSE


def map_public_shelter_status(doc: dict[str, Any]) -> str:
    """Map registry operation_status → public_shelters.status (schema §9.1)."""
    status = resolve_operation_status(doc)
    if status in CLOSED_STATUSES:
        return "closed"
    if status == "full_capacity":
        return "full"
    if status == "standby":
        return "standby"
    if status == "unknown":
        # CR-252: external shelter, real status not known here — a status of its own,
        # neither hidden nor "open".
        return "unknown"
    # active / legacy "open"
    return "open"


def resolve_site_kind(doc: dict[str, Any]) -> str:
    site_kind = doc.get("site_kind")
    return (
        site_kind if isinstance(site_kind, str) and site_kind else "evacuation_center"
    )


def backfill_capacity(doc: dict[str, Any]) -> int:
    capacity = doc.get("capacity")
    if isinstance(capacity, (int, float)) and capacity > 0:
        return int(capacity)
    if is_shelter_external(doc):
        # CR-252 (decision sync 2026-11-13): an external shelter shows its own optional
        # max capacity, but never falls back to zones / 100 — 0 means "not given".
        return 0
    zones = doc.get("zones")
    zones = zones if isinstance(zones, list) else []
    open_zone_sum = sum(
        int(z.get("capacity") or 0)
        for z in zones
        if isinstance(z, dict) and z.get("status") != "closed"
    )
    if capacity == 0 and zones and open_zone_sum == 0:
        return 0
    if open_zone_sum > 0:
        return open_zone_sum
    return 100


def _parse_timestamp(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw:
        return None
    try:
        return datetime.fromisoformat(raw)
    except ValueError:
        return None


def compose_address(doc: dict[str, Any]) -> str | None:
    """Compose a partner-facing address string from the structured Residence-style
    fields (schema §3.1, CR-023) — falls back to the legacy `location.address` string."""
    if doc.get("address_no"):
        parts = [
            doc.get("address_no"),
            doc.get("village_no"),
            f"ต.{doc['subdistrict']}" if doc.get("subdistrict") else None,
            f"อ.{doc['district']}" if doc.get("district") else None,
            f"จ.{doc['province']}" if doc.get("province") else None,
        ]
        composed = " ".join(str(p) for p in parts if p)
        if composed:
            return composed
    location_doc = doc.get("location") or {}
    loc_addr = location_doc.get("address")
    if loc_addr:
        return loc_addr
    parts = [
        f"ต.{doc['subdistrict']}" if doc.get("subdistrict") else None,
        f"อ.{doc['district']}" if doc.get("district") else None,
        f"จ.{doc['province']}" if doc.get("province") else None,
    ]
    composed = " ".join(str(p) for p in parts if p)
    return composed or None


def _sub_storage_types(point: dict[str, Any]) -> list[str]:
    """``types[]`` (schema_v 8+), or the single ``type`` of a pre-v8 point, as a list (FR-DP-13)."""
    types = point.get("types")
    if isinstance(types, list):
        return [t for t in types if isinstance(t, str)]
    legacy = point.get("type")
    return [legacy] if isinstance(legacy, str) else []


def _pin_coordinate(value: Any, limit: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) and abs(number) <= limit else None


def project_donation_points(doc: dict[str, Any]) -> list[dict[str, Any]]:
    """``public_shelters.donation_points`` (CR-205 FR-DP-11/12).

    Only ticked storage points with a real pin (both coordinates in range, not (0,0)) and
    a persisted ``id`` leave the staff plane. ``area_m2`` and every unticked point stay out.
    """
    # A malformed ``common_areas`` / ``sub_storage`` drops only the points, not the whole
    # shelter row.
    areas = doc.get("common_areas")
    points = areas.get("sub_storage") if isinstance(areas, dict) else None
    if not isinstance(points, list):
        return []
    out: list[dict[str, Any]] = []
    for point in points:
        if not isinstance(point, dict) or point.get("accepts_donations") is not True:
            continue
        point_id = point.get("id")
        name = point.get("name")
        lat = _pin_coordinate(point.get("lat"), 90)
        lng = _pin_coordinate(point.get("lng"), 180)
        if not point_id or not isinstance(point_id, str) or not isinstance(name, str):
            continue
        if lat is None or lng is None or (lat == 0 and lng == 0):
            continue
        note = point.get("location_note")
        note = note.strip() if isinstance(note, str) else ""
        out.append(
            {
                "id": point_id,
                "name": name,
                "types": _sub_storage_types(point),
                "geo": {"lat": lat, "lng": lng},
                "location_note": note or None,
            }
        )
    return out


#: Vehicle types a parking point may take, in the order ``parking_vehicle_types`` lists them.
_VEHICLE_TYPES = ("motorcycle", "car", "truck", "boat")


def _parking_policy(doc: dict[str, Any]) -> dict[str, Any]:
    policy = doc.get("parking_policy")
    return policy if isinstance(policy, dict) else {}


def _point_vehicles(point: dict[str, Any]) -> list[dict[str, Any]]:
    """Valid ``vehicles[]`` of a parking point: known type once, capacity int >= 0 or null."""
    raw = point.get("vehicles")
    if not isinstance(raw, list):
        return []
    seen: dict[str, dict[str, Any]] = {}
    for vehicle in raw:
        if not isinstance(vehicle, dict) or vehicle.get("type") not in _VEHICLE_TYPES:
            continue
        capacity = vehicle.get("max_capacity")
        if isinstance(capacity, bool) or not isinstance(capacity, int) or capacity < 0:
            capacity = None
        seen.setdefault(
            vehicle["type"], {"type": vehicle["type"], "max_capacity": capacity}
        )
    return list(seen.values())


def _parking_points_of(doc: dict[str, Any]) -> list[dict[str, Any]]:
    points = doc.get("parking_points")
    return (
        [p for p in points if isinstance(p, dict)] if isinstance(points, list) else []
    )


def project_parking_points(doc: dict[str, Any]) -> list[dict[str, Any]]:
    """``public_shelters.parking_points`` (CR-253 FR-25/26).

    Only points with a persisted ``id``, a name and a real pin (both coordinates in range, not
    (0,0)) leave the staff plane; ``availability = none`` hides every saved point.
    """
    if _parking_policy(doc).get("availability") == "none":
        return []
    out: list[dict[str, Any]] = []
    for point in _parking_points_of(doc):
        point_id = point.get("id")
        name = point.get("name")
        lat = _pin_coordinate(point.get("lat"), 90)
        lng = _pin_coordinate(point.get("lng"), 180)
        if not point_id or not isinstance(point_id, str):
            continue
        if not isinstance(name, str) or not name.strip():
            continue
        if lat is None or lng is None or (lat == 0 and lng == 0):
            continue
        note = point.get("note")
        note = note.strip() if isinstance(note, str) else ""
        out.append(
            {
                "id": point_id,
                "name": name.strip(),
                "note": note or None,
                "geo": {"lat": lat, "lng": lng},
                "vehicles": _point_vehicles(point),
            }
        )
    return out


def project_parking_vehicle_types(doc: dict[str, Any]) -> list[str]:
    """``public_shelters.parking_vehicle_types`` (CR-253 FR-35) — same rule as the form's
    ``effectiveParkingVehicles``: points win once any names a vehicle (pinned or not), else the
    legacy ``parking_policy.supported_vehicles``; ``availability = none`` is no parking. The
    total ``common_areas.parking_capacity`` never decides a type (Q6).
    """
    policy = _parking_policy(doc)
    if policy.get("availability") == "none":
        return []
    types = {v["type"] for p in _parking_points_of(doc) for v in _point_vehicles(p)}
    if not types:
        legacy = policy.get("supported_vehicles")
        legacy = legacy if isinstance(legacy, list) else []
        types = {v.get("type") for v in legacy if isinstance(v, dict)}
    return [t for t in _VEHICLE_TYPES if t in types]


PROJECT_LEVELS = frozenset({"community", "lao", "provincial"})


def clean_text(value: Any) -> str | None:
    """A trimmed non-blank string, else ``None``."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text or None


def _non_negative_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if (
        isinstance(value, float)
        and math.isfinite(value)
        and value.is_integer()
        and value >= 0
    ):
        return int(value)
    return None


def _non_negative_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) and number >= 0 else None


def _flag(value: Any) -> bool | None:
    return value if isinstance(value, bool) else None


def _section(doc: dict[str, Any], key: str) -> dict[str, Any] | None:
    value = doc.get(key)
    return value if isinstance(value, dict) else None


def _text_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [text for text in (clean_text(v) for v in value) if text]


def resolve_project_level(doc: dict[str, Any]) -> str | None:
    level = doc.get("project_level")
    return level if level in PROJECT_LEVELS else None


def _project_toilets(facilities: dict[str, Any] | None) -> dict[str, Any] | None:
    if facilities is None:
        return None
    return {
        "male": _non_negative_int(facilities.get("toilets_male")),
        "female": _non_negative_int(facilities.get("toilets_female")),
        "accessible": _non_negative_int(facilities.get("toilets_accessible")),
    }


def _project_risk(risk: dict[str, Any] | None) -> dict[str, Any] | None:
    if risk is None:
        return None
    return {
        "elevation_m": _non_negative_number(risk.get("elevation_m")),
        "constraints": clean_text(risk.get("constraints")),
        "secondary_muster_point": clean_text(risk.get("secondary_muster_point")),
    }


def _project_pet_policy(admission: dict[str, Any] | None) -> dict[str, Any] | None:
    pet = admission.get("pet_policy") if admission else None
    if not isinstance(pet, dict):
        return None
    categories = pet.get("categories")
    out: list[dict[str, Any]] = []
    for category in categories if isinstance(categories, list) else []:
        if not isinstance(category, dict):
            continue
        name = clean_text(category.get("category"))
        if not name:
            continue
        out.append(
            {
                "category": name,
                "conditions": _text_list(category.get("conditions")),
                "max_capacity": _non_negative_int(category.get("max_capacity")),
            }
        )
    return {"policy": clean_text(pet.get("policy")), "categories": out}


def _project_luggage_policy(policy: dict[str, Any] | None) -> dict[str, Any] | None:
    if policy is None:
        return None
    return {
        "limitation": clean_text(policy.get("limitation")),
        "max_per_family": _non_negative_int(policy.get("max_per_family")),
        "rules": _text_list(policy.get("rules")),
        "rules_other": clean_text(policy.get("rules_other")),
    }


def _project_zones(doc: dict[str, Any]) -> list[dict[str, Any]]:
    """Zone metadata only — never the close/reopen audit, `reason`, `short_name`, `specifics`."""
    zones = doc.get("zones")
    out: list[dict[str, Any]] = []
    for zone in zones if isinstance(zones, list) else []:
        if not isinstance(zone, dict):
            continue
        code = clean_text(zone.get("code"))
        name = clean_text(zone.get("name"))
        if not code and not name:
            continue
        out.append(
            {
                "code": code,
                "name": name,
                "type": clean_text(zone.get("type")) or "general",
                "capacity": _non_negative_int(zone.get("capacity")),
                "status": "closed" if zone.get("status") == "closed" else "active",
            }
        )
    return out


def project_profile(doc: dict[str, Any]) -> dict[str, Any]:
    """``public_shelters.profile`` — the registry sections EXT-003 publishes
    (decision sync 2026-11-24). A malformed section drops only its own fields."""
    facilities = _section(doc, "facilities")
    common_areas = _section(doc, "common_areas") or {}
    utilities = _section(doc, "utilities") or {}
    admission = _section(doc, "admission_policy")
    return {
        "area_m2": _non_negative_number(doc.get("area_m2")),
        "area_type": clean_text(doc.get("area_type")),
        "power_source": clean_text(utilities.get("power_source")),
        "water_source": clean_text(utilities.get("water_source")),
        "communications": _text_list(utilities.get("communications")),
        "vhf_channel": clean_text(utilities.get("vhf_channel")),
        "central_kitchen": _flag(common_areas.get("central_kitchen")),
        "helipad": _flag(common_areas.get("helipad")),
        "logistics_area_m2": _non_negative_number(
            common_areas.get("logistics_area_m2")
        ),
        "toilets": _project_toilets(facilities),
        "showers": _non_negative_int(facilities.get("showers")) if facilities else None,
        "risk": _project_risk(_section(doc, "risk")),
        "vulnerable_groups": _text_list(
            admission.get("supported_vulnerable_groups") if admission else None
        ),
        "pet_policy": _project_pet_policy(admission),
        "luggage_policy": _project_luggage_policy(_section(doc, "luggage_policy")),
        "zones": _project_zones(doc),
    }


def project_shelter(
    doc: dict[str, Any],
) -> tuple[ProjectionAction, dict[str, Any] | None]:
    """Upsert every valid registry shelter doc — never delete on `closed` (CR-183 FR-1).

    Per the partner ODT (B_Data_We_Request_From_Partner_Systems, "Soft Delete" / "State
    Separation"): closing a location must never hard-delete its `public_shelters` row —
    only a true CouchDB delete/archive signal does that, and even then the processor
    flips `is_active` to `False` rather than removing the row (see
    ``worker.couch.processor`` / ``worker.mongo.shelter.apply_shelter_deactivate``).

    The one status exception is ``cancelled`` (draft-shelter-cancelled-status.md): the
    shelter was never a real location, so it answers ``("delete", {"_id": code})`` and
    the caller deletes the row together with every shelter-scoped projection
    (persons, occupants, needs, stocks, jobs). Reverting the status re-projects it.

    A closed shelter keeps its row for good; its ``public_persons`` stay searchable until
    ``closed_at`` + ``retention_months_after_close`` (``worker.retention.job``).
    """
    if doc.get("type") != "shelter":
        return ("delete", None)

    code = doc.get("code")
    if not code:
        return ("delete", None)

    if (
        is_shelter_cancelled(doc)
        or is_shelter_public_hidden(doc)
        or is_shelter_deleted(doc)
    ):
        return ("delete", {"_id": code})

    registry_id = doc.get("_id")

    location_doc = doc.get("location") or {}
    lat = location_doc.get("lat")
    lng = location_doc.get("lng")
    geo = None
    location_geojson = None
    if lat is not None and lng is not None:
        lat_f = float(lat)
        lng_f = float(lng)
        geo = {"lat": lat_f, "lng": lng_f}
        location_geojson = {"type": "Point", "coordinates": [lng_f, lat_f]}

    updated_raw = doc.get("updated_at") or doc.get("created_at")
    updated_at = _parse_timestamp(updated_raw) or datetime.now(UTC)

    contact = doc.get("contact") or {}
    mapped_status = map_public_shelter_status(doc)

    payload: dict[str, Any] = {
        "_id": code,
        "shelter_code": code,
        "registry_id": registry_id,
        "name": doc.get("name") or code,
        "site_kind": resolve_site_kind(doc),
        "status": mapped_status,
        # Own stored field mirroring `status` — see PublicShelter.location_status.
        "location_status": mapped_status,
        "is_active": True,
        "is_external": is_shelter_external(doc),
        "external_url": resolve_external_url(doc),
        "location_type": "shelter",
        "location_subtype": doc.get("shelter_type"),
        "project_level": resolve_project_level(doc),
        "name_short": clean_text(doc.get("name_short")),
        "operating_org": clean_text(doc.get("operating_org")),
        "delivery_note": clean_text(doc.get("delivery_note")),
        "capacity": backfill_capacity(doc),
        "province": doc.get("province"),
        "district": doc.get("district"),
        "subdistrict": doc.get("subdistrict"),
        "address": compose_address(doc),
        "contact_name": contact.get("name"),
        "contact_phone": contact.get("phone"),
        "opened_at": _parse_timestamp(doc.get("opened_at")),
        "donation_points": project_donation_points(doc),
        "parking_points": project_parking_points(doc),
        "parking_vehicle_types": project_parking_vehicle_types(doc),
        "profile": project_profile(doc),
        "raw_data": doc,
        "updated_at": updated_at,
    }
    raw_closed_at = doc.get("closed_at")
    closed_at = _parse_timestamp(raw_closed_at)
    if raw_closed_at and closed_at is None:
        # FR-24: leave the key out so the upsert keeps the stored value — a null here
        # would stop the retention clock of a closed shelter.
        logger.error(
            "Unparseable closed_at %r on shelter %s — keeping the projected value",
            raw_closed_at,
            code,
        )
    else:
        payload["closed_at"] = closed_at
    if geo:
        payload["geo"] = geo
    if location_geojson:
        payload["location"] = location_geojson
    return ("upsert", payload)
