from __future__ import annotations

from datetime import datetime
from typing import Any

from beanie import Document
from pydantic import BaseModel, ConfigDict, Field
from pymongo import IndexModel


class GeoPoint(BaseModel):
    lat: float
    lng: float


class GeoJsonPoint(BaseModel):
    type: str = "Point"
    coordinates: list[float]  # [longitude, latitude]


class OccupancyBreakdown(BaseModel):
    """Demographic/Special Needs headcount — EXT-005, ADR 0002 §2."""

    male: int = 0
    female: int = 0
    # decision sync 2026-10-09: gender null/missing/'other'; male+female+this == occupancy_total.
    gender_unspecified: int = 0
    child_under_5: int = 0
    elderly_over_60: int = 0
    pregnant: int = 0
    bedridden: int = 0
    disabled: int = 0


class DonationPoint(BaseModel):
    """A storage point ticked as a donation drop-off point, with a pin (CR-205)."""

    id: str
    name: str
    types: list[str] = Field(default_factory=list)
    geo: GeoPoint
    location_note: str | None = None


class ParkingVehicle(BaseModel):
    """A vehicle type a parking point takes, with its capacity (CR-253)."""

    type: str
    max_capacity: int | None = None


class ParkingPoint(BaseModel):
    """A pinned parking point of a shelter (CR-253). Never read from ``raw_data``."""

    id: str
    name: str
    note: str | None = None
    geo: GeoPoint
    vehicles: list[ParkingVehicle] = Field(default_factory=list)


class ProfileToilets(BaseModel):
    male: int | None = None
    female: int | None = None
    accessible: int | None = None


class ProfileRisk(BaseModel):
    elevation_m: float | None = None
    constraints: str | None = None
    secondary_muster_point: str | None = None


class ProfilePetCategory(BaseModel):
    category: str
    conditions: list[str] = Field(default_factory=list)
    max_capacity: int | None = None


class ProfilePetPolicy(BaseModel):
    policy: str | None = None
    categories: list[ProfilePetCategory] = Field(default_factory=list)


class ProfileLuggagePolicy(BaseModel):
    limitation: str | None = None
    max_per_family: int | None = None
    rules: list[str] = Field(default_factory=list)
    rules_other: str | None = None


class ProfileZone(BaseModel):
    """Zone metadata for the partner detail — no audit fields, `short_name` or `specifics`."""

    code: str | None = None
    name: str | None = None
    type: str = "general"
    capacity: int | None = None
    status: str = "active"


class PublicShelterProfile(BaseModel):
    """Registry sections the partner detail (EXT-003) publishes (decision sync 2026-11-24).

    Projected by the worker from the registry doc; the API never reads ``raw_data`` for these.
    """

    area_m2: float | None = None
    area_type: str | None = None
    power_source: str | None = None
    water_source: str | None = None
    communications: list[str] = Field(default_factory=list)
    vhf_channel: str | None = None
    central_kitchen: bool | None = None
    helipad: bool | None = None
    logistics_area_m2: float | None = None
    toilets: ProfileToilets | None = None
    showers: int | None = None
    risk: ProfileRisk | None = None
    # The stored `admission_policy.supported_vulnerable_groups` as is — no inference.
    vulnerable_groups: list[str] = Field(default_factory=list)
    pet_policy: ProfilePetPolicy | None = None
    luggage_policy: ProfileLuggagePolicy | None = None
    zones: list[ProfileZone] = Field(default_factory=list)


class PublicShelterReadinessSummary(BaseModel):
    latest_assessment_id: str | None = None
    verdict: str | None = None
    tier: str | None = None
    score_pct: float = 0.0
    completed_items: int = 0
    total_items: int = 0
    assessed_at: datetime | None = None
    assessed_by: str | None = None


class PublicShelter(Document):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(alias="_id")
    shelter_code: str
    registry_id: str | None = None
    name: str
    name_short: str | None = None
    site_kind: str = "evacuation_center"
    status: str = "open"
    location_status: str = "open"
    is_active: bool = True
    # CR-252: run in another system — status `unknown`, never bookable.
    # Capacity is the entered value (0 = not entered).
    is_external: bool = False
    external_url: str | None = None
    location_type: str = "shelter"
    location_subtype: str | None = None
    # Registry `project_level` (`community` / `lao` / `provincial`) — decision sync 2026-11-24.
    project_level: str | None = None
    location: GeoJsonPoint | None = None
    geo: GeoPoint | None = None
    capacity: int = 0
    province: str | None = None
    district: str | None = None
    subdistrict: str | None = None
    address: str | None = None
    contact_name: str | None = None
    contact_phone: str | None = None
    operating_org: str | None = None
    # Not read by the API since decision sync 2026-11-24 — EXT-002/003 compute
    # `accepts_delivery` from status / is_external / is_active (`utils.shelter_booking`).
    accepts_delivery: bool = True
    delivery_note: str | None = None
    opened_at: datetime | None = None
    closed_at: datetime | None = None
    occupancy_total: int = 0
    occupancy_breakdown: OccupancyBreakdown = Field(default_factory=OccupancyBreakdown)
    # `current_stay.status` -> evacuee count, over every evacuee in the shelter DB — also the
    # search-excluded ones `public_persons` drops (PDPA D8, decision sync 2026-10-26). Public
    # Forecast / present / in_zone sum this; `occupancy_total` stays EXT-005 `active` only.
    # `None` = row not re-projected since this field was added: readers fall back to
    # counting `public_persons` (legacy, misses search-excluded people).
    occupancy_by_status: dict[str, int] | None = None
    # Hold head-count (`stay_status.HOLD_OCCUPANCY_STATUSES`) over the same evacuees as
    # `occupancy_by_status`, search-excluded included (CR-283). `None` = not re-projected yet.
    occupancy_reserved: int | None = None
    # `current_stay.zone` -> `current_stay.status` -> count, over the same evacuees as
    # `occupancy_by_status` (draft-public-zone-occupancy, #1241). The API joins it with
    # `raw_data.zones` and sums the Present statuses per zone. `None` = not re-projected
    # yet: readers report no per-zone count (no `public_persons` fallback).
    occupancy_by_zone: dict[str, dict[str, int]] | None = None
    readiness: PublicShelterReadinessSummary | None = None
    # Only ticked storage points with a pin; never read the points from `raw_data`.
    donation_points: list[DonationPoint] = Field(default_factory=list)
    parking_points: list[ParkingPoint] = Field(default_factory=list)
    # Effective vehicle types for the list filter (CR-253 FR-35): motorcycle, car, truck, boat order.
    parking_vehicle_types: list[str] = Field(default_factory=list)
    # `None` = row not re-projected since PROJECTION_VERSION 24: the partner detail reports
    # null / [] for these fields rather than reading `raw_data`.
    profile: PublicShelterProfile | None = None
    raw_data: dict[str, Any] = Field(default_factory=dict)
    updated_at: datetime

    class Settings:
        name = "public_shelters"
        indexes = [
            IndexModel([("location", "2dsphere")]),
            IndexModel([("shelter_code", 1)]),
            IndexModel([("registry_id", 1)]),
            IndexModel([("province", 1), ("district", 1), ("subdistrict", 1)]),
            IndexModel([("site_kind", 1)]),
            IndexModel([("status", 1)]),
            IndexModel([("location_status", 1)]),
            IndexModel([("is_active", 1)]),
        ]
