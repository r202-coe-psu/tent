"""Couch SoR birth for claimed Unassigned Registration members (CR-113 / #247 / #255)."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

import httpx
from fastapi import HTTPException, status
from tent_model.evacuee_consent import EVACUEE_SCHEMA_V, evacuee_consent_adapter
from tent_model.unassigned_registration import (
    UnassignedMember,
    UnassignedPet,
    UnassignedRegistration,
)

from ...core.config import settings
from ...utils.datetime_fmt import utc_z_isoformat

_COUCH_TIMEOUT_SECONDS = 15.0
_RELIGION_ALLOWED = frozenset({"buddhist", "muslim", "christian", "other", "unknown"})
# Couch SoR schema versions at claim birth (CR-112 / CR-148 / schema.md) — keep local to birth.
HOUSEHOLD_SCHEMA_V = 6
# 2: optional `purpose` / `donation_id` (CR-175 donor photos). A claim photo sets neither.
IMAGE_SCHEMA_V = 2


class CouchBirthError(Exception):
    """Raised when shelter Couch write fails during claim."""


@dataclass(frozen=True, slots=True)
class CouchImagePayload:
    """Couch `image:{ulid}` doc + attachment bytes (schema.md §1.6)."""

    doc: dict
    full_bytes: bytes
    thumb_bytes: bytes
    content_type: str


class CouchBirthPort(Protocol):
    async def birth(
        self,
        *,
        shelter_code: str,
        household_doc: dict,
        evacuee_docs: list[dict],
        cookie_header: str | None,
        writer: str,
        image_payloads: list[CouchImagePayload] | None = None,
        append_pets: list[dict] | None = None,
    ) -> None:
        """Write household (if absent) + evacuees (+ optional images) into shelter_{code}.

        When household already exists and ``append_pets`` is non-empty, merge those
        Couch pet rows onto ``household.pets`` (draft-persistent-unassigned-family). When it
        was merged into another one, the evacuees and pets go to that one instead.

        ``writer`` is the CouchDB user behind ``cookie_header``; every doc in the batch is
        stamped ``updated_by = writer`` (CR-260 FR-C1), which the shelter ``_design/access``
        rule requires of a non-admin write (FR-C10) — a merged household otherwise still
        names whoever wrote it last and the whole claim is rejected.
        """


def shelter_db_name(shelter_code: str) -> str:
    return f"shelter_{shelter_code.lower()}"


def _iso(ts: datetime) -> str:
    return utc_z_isoformat(ts)


def _household_label(doc: UnassignedRegistration, head: UnassignedMember) -> str:
    if doc.household.label and doc.household.label.strip():
        return doc.household.label.strip()
    joined = f"{head.first_name} {head.last_name}".strip()
    return f"ครอบครัว{joined}" if joined else "ครอบครัวผู้ลงทะเบียนล่วงหน้า"


def build_couch_pet(
    pet: UnassignedPet,
    *,
    image_url: str | None = None,
) -> dict:
    """Couch household.pets[] row — no pet_id/status (Couch schema unchanged)."""
    pet_body: dict = {
        "species": pet.species,
        "count": pet.count,
        "has_cage": pet.has_cage,
    }
    if pet.notes:
        pet_body["notes"] = pet.notes
    if image_url:
        pet_body["image_url"] = image_url
    return pet_body


def build_couch_household(
    doc: UnassignedRegistration,
    head: UnassignedMember,
    shelter_code: str,
    actor: str,
    now: datetime,
    *,
    pets: list[UnassignedPet] | None = None,
    pet_image_urls: dict[str, str] | None = None,
) -> dict:
    """Build household doc for first birth. `pets` = only rows claimed in this request."""
    hh = doc.household
    ts = _iso(now)
    selected = pets if pets is not None else []
    pets_out = [
        build_couch_pet(
            pet,
            image_url=(pet_image_urls or {}).get(pet.pet_id or "") if pet.pet_id else None,
        )
        for pet in selected
    ]
    return {
        "_id": doc.reserved_household_id,
        "type": "household",
        "schema_v": HOUSEHOLD_SCHEMA_V,
        "shelter_code": shelter_code,
        "created_at": ts,
        "updated_at": ts,
        "created_by": actor,
        "label": _household_label(doc, head),
        "head_evacuee_id": head.reserved_evacuee_id,
        "status": "pre_registered",
        "checkout_destination": None,
        "municipality_zone": None,
        "community": None,
        "pets": pets_out,
        "assets": None,
        "vehicles": [],
        "housing_type": hh.housing_type,
        "residence_landmark": hh.residence_landmark,
        "dorm_name": hh.dorm_name,
        "dorm_building": hh.dorm_building,
        "dorm_floor": hh.dorm_floor,
        "dorm_room": hh.dorm_room,
        "address_no": hh.address_no,
        "village_no": hh.village_no,
        "subdistrict": hh.subdistrict,
        "district": hh.district,
        "province": hh.province,
        "postal_code": hh.postal_code,
    }


def build_couch_image(
    *,
    image_id: str,
    shelter_code: str,
    actor: str,
    now: datetime,
    filename: str,
    content_type: str,
    width: int,
    height: int,
    original_size: int,
    compressed_size: int,
    thumbnail_size: int,
    caption: str = "",
) -> dict:
    ts = _iso(now)
    return {
        "_id": image_id,
        "type": "image",
        "schema_v": IMAGE_SCHEMA_V,
        "shelter_code": shelter_code,
        "created_at": ts,
        "updated_at": ts,
        "created_by": actor,
        "filename": filename,
        "content_type": content_type,
        "width": width,
        "height": height,
        "original_size": original_size,
        "compressed_size": compressed_size,
        "thumbnail_size": thumbnail_size,
        "caption": caption,
    }


def build_couch_evacuee(
    member: UnassignedMember,
    household_id: str,
    shelter_code: str,
    actor: str,
    now: datetime,
    doc: UnassignedRegistration,
    *,
    photo: str | None = None,
) -> dict:
    ts = _iso(now)
    person_id = None
    if member.person_id is not None:
        person_id = {
            "cardType": member.person_id.cardType,
            "number": member.person_id.number,
        }
    registered_via = doc.registered_via if doc.registered_via in {"web", "staff"} else "web"
    body: dict = {
        "_id": member.reserved_evacuee_id,
        "type": "evacuee",
        "schema_v": EVACUEE_SCHEMA_V,
        "shelter_code": shelter_code,
        "created_at": ts,
        "updated_at": ts,
        "created_by": actor,
        "first_name": member.first_name,
        "last_name": member.last_name or "",
        "gender": member.gender,
        "phone": member.phone,
        "country": member.country or "THAILAND",
        "vulnerable_groups": list(member.vulnerable_groups),
        "special_needs": list(member.special_needs),
        "household_id": household_id,
        "current_stay": {
            "status": "pre_registered",
            "zone": None,
            "since": ts,
        },
        "privacy": {"search_excluded": member.search_excluded},
        "registered_via": registered_via,
    }
    if member.consent is not None:
        body["consent"] = evacuee_consent_adapter.dump_python(member.consent)
    if person_id is not None:
        body["person_id"] = person_id
    if member.birth_year is not None:
        body["birth_year"] = member.birth_year
    if member.age is not None:
        body["age"] = member.age
    if member.nickname:
        body["nickname"] = member.nickname
    if member.religion and member.religion in _RELIGION_ALLOWED:
        body["religion"] = member.religion
        if member.religion == "other" and member.religion_other:
            body["religion_other"] = member.religion_other
    if member.disability_other_detail and "disability_other" in member.vulnerable_groups:
        body["disability_other_detail"] = member.disability_other_detail
    if member.emergency_contact is not None:
        body["emergency_contact"] = {
            "name": member.emergency_contact.name,
            "phone": member.emergency_contact.phone,
            "relation": member.emergency_contact.relation,
        }
    if photo:
        body["photo"] = photo
    return body


async def _put_attachment(
    client: httpx.AsyncClient,
    *,
    couch_url: str,
    db: str,
    doc_id: str,
    rev: str,
    name: str,
    data: bytes,
    content_type: str,
    headers: dict[str, str],
) -> str:
    response = await client.put(
        f"{couch_url}/{db}/{doc_id}/{name}",
        params={"rev": rev},
        headers={
            **headers,
            "Content-Type": content_type,
        },
        content=data,
    )
    if response.status_code >= 400:
        raise CouchBirthError(
            f"Couch attachment put failed for {doc_id}/{name}: HTTP {response.status_code}"
        )
    try:
        body = response.json()
    except ValueError as exc:
        raise CouchBirthError("Couch attachment put returned invalid JSON") from exc
    rev_out = body.get("rev")
    if not isinstance(rev_out, str) or not rev_out:
        raise CouchBirthError(f"Couch attachment put missing rev for {doc_id}/{name}")
    return rev_out


def _stamped(doc: dict, writer: str) -> dict:
    return {**doc, "updated_by": writer}


def _json_household(response: httpx.Response) -> dict:
    try:
        body = response.json()
    except ValueError as exc:
        raise CouchBirthError("Couch household GET returned invalid JSON") from exc
    if not isinstance(body, dict):
        raise CouchBirthError("Couch household GET returned unexpected payload")
    return body


async def _follow_merges(
    client: httpx.AsyncClient, *, db_url: str, household: dict, headers: dict
) -> dict:
    """The household a merged one ended up in: staff may merge a family before all of it is claimed.

    The merged household is read-only (CR-112 A1), so late arrivals and their pets belong in the
    target. A missing or circular target leaves the original household in place.
    """
    seen = {household["_id"]}
    current = household
    while current.get("status") == "merged":
        target_id = current.get("merged_to_household_id")
        if not isinstance(target_id, str) or target_id in seen:
            return household
        seen.add(target_id)
        response = await client.get(f"{db_url}/{target_id}", headers=headers)
        if response.status_code == 404:
            return household
        if response.status_code >= 400:
            raise CouchBirthError(f"Could not read merged household: HTTP {response.status_code}")
        current = _json_household(response)
    return current


class HttpCouchBirth:
    """Birth Couch docs using the caller's AuthSession cookie (shelter-scoped write)."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=_COUCH_TIMEOUT_SECONDS, transport=self._transport)

    async def birth(
        self,
        *,
        shelter_code: str,
        household_doc: dict,
        evacuee_docs: list[dict],
        cookie_header: str | None,
        writer: str,
        image_payloads: list[CouchImagePayload] | None = None,
        append_pets: list[dict] | None = None,
    ) -> None:
        couch_url = (settings.COUCHDB_URL or "").rstrip("/")
        if not couch_url:
            raise CouchBirthError("COUCHDB_URL is not configured")
        if not cookie_header:
            raise CouchBirthError("Staff session cookie required for Couch birth")

        db = shelter_db_name(shelter_code)
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Cookie": cookie_header,
        }

        try:
            async with self._client() as client:
                household_id = household_doc["_id"]
                existing = await client.get(f"{couch_url}/{db}/{household_id}", headers=headers)
                docs: list[dict] = list(evacuee_docs)
                if existing.status_code == 404:
                    docs.insert(0, household_doc)
                elif existing.status_code >= 400:
                    raise CouchBirthError(
                        f"Could not read household in {db}: HTTP {existing.status_code}"
                    )
                else:
                    target = await _follow_merges(
                        client,
                        db_url=f"{couch_url}/{db}",
                        household={**_json_household(existing), "_id": household_id},
                        headers=headers,
                    )
                    if target["_id"] != household_id:
                        docs = [{**doc, "household_id": target["_id"]} for doc in docs]
                    if append_pets:
                        # HH already at this shelter — append claimed pets onto existing pets[].
                        rev = target.get("_rev")
                        if not isinstance(rev, str) or not rev:
                            raise CouchBirthError("Couch household missing _rev for pet append")
                        updated = deepcopy(target)
                        current_pets = updated.get("pets")
                        if not isinstance(current_pets, list):
                            current_pets = []
                        updated["pets"] = [*current_pets, *append_pets]
                        updated["updated_at"] = household_doc.get("updated_at") or updated.get(
                            "updated_at"
                        )
                        docs.insert(0, updated)

                # Image metadata docs go in the same bulk write; attachments follow.
                for payload in image_payloads or []:
                    docs.append(payload.doc)
                docs = [_stamped(doc, writer) for doc in docs]

                response = await client.post(
                    f"{couch_url}/{db}/_bulk_docs",
                    headers=headers,
                    json={"docs": docs},
                )
        except httpx.HTTPError as exc:
            raise CouchBirthError(f"Couch birth request failed: {exc}") from exc

        if response.status_code >= 400:
            raise CouchBirthError(f"Couch bulk write failed: HTTP {response.status_code}")

        try:
            results = response.json()
        except ValueError as exc:
            raise CouchBirthError("Couch bulk write returned invalid JSON") from exc

        if not isinstance(results, list):
            raise CouchBirthError("Couch bulk write returned unexpected payload")

        # conflict on reserved id = already born (idempotent enough for retry).
        hard = [
            row
            for row in results
            if isinstance(row, dict) and row.get("error") and row.get("error") != "conflict"
        ]
        if hard:
            detail = ", ".join(
                f"{row.get('id')}={row.get('error')}:{row.get('reason')}" for row in hard
            )
            raise CouchBirthError(f"Couch bulk write row failures: {detail}")

        if not image_payloads:
            return

        rev_by_id = {
            row["id"]: row["rev"]
            for row in results
            if isinstance(row, dict) and row.get("id") and row.get("rev") and not row.get("error")
        }

        try:
            async with self._client() as client:
                for payload in image_payloads:
                    doc_id = payload.doc["_id"]
                    rev = rev_by_id.get(doc_id)
                    if not rev:
                        # conflict / already present — skip attachments (idempotent retry).
                        continue
                    rev = await _put_attachment(
                        client,
                        couch_url=couch_url,
                        db=db,
                        doc_id=doc_id,
                        rev=rev,
                        name="full",
                        data=payload.full_bytes,
                        content_type=payload.content_type,
                        headers=headers,
                    )
                    await _put_attachment(
                        client,
                        couch_url=couch_url,
                        db=db,
                        doc_id=doc_id,
                        rev=rev,
                        name="thumb",
                        data=payload.thumb_bytes,
                        content_type=payload.content_type,
                        headers=headers,
                    )
        except httpx.HTTPError as exc:
            raise CouchBirthError(f"Couch image attachment write failed: {exc}") from exc


class InMemoryCouchBirth:
    """Test double — records born docs per shelter without talking to Couch."""

    def __init__(self) -> None:
        self._docs: dict[str, dict[str, dict]] = {}
        self._attachments: dict[str, dict[str, dict[str, bytes]]] = {}
        self.write_counts: dict[str, dict[str, int]] = {}
        self.fail_next: CouchBirthError | None = None

    def docs_for(self, shelter_code: str) -> dict[str, dict]:
        return dict(self._docs.get(shelter_code, {}))

    def attachments_for(self, shelter_code: str) -> dict[str, dict[str, bytes]]:
        return dict(self._attachments.get(shelter_code, {}))

    async def birth(
        self,
        *,
        shelter_code: str,
        household_doc: dict,
        evacuee_docs: list[dict],
        cookie_header: str | None,
        writer: str,
        image_payloads: list[CouchImagePayload] | None = None,
        append_pets: list[dict] | None = None,
    ) -> None:
        if self.fail_next is not None:
            err = self.fail_next
            self.fail_next = None
            raise err

        shelter_docs = self._docs.setdefault(shelter_code, {})
        counts = self.write_counts.setdefault(shelter_code, {})
        household_id = household_doc["_id"]
        if household_id not in shelter_docs:
            shelter_docs[household_id] = _stamped(deepcopy(household_doc), writer)
            counts[household_id] = counts.get(household_id, 0) + 1
        elif append_pets:
            existing = shelter_docs[household_id]
            current = existing.get("pets")
            if not isinstance(current, list):
                current = []
            existing["pets"] = [*current, *deepcopy(append_pets)]
            existing["updated_by"] = writer
            counts[household_id] = counts.get(household_id, 0) + 1
        for doc in evacuee_docs:
            doc_id = doc["_id"]
            if doc_id in shelter_docs:
                continue
            shelter_docs[doc_id] = _stamped(deepcopy(doc), writer)
            counts[doc_id] = counts.get(doc_id, 0) + 1
        for payload in image_payloads or []:
            doc_id = payload.doc["_id"]
            if doc_id not in shelter_docs:
                shelter_docs[doc_id] = _stamped(deepcopy(payload.doc), writer)
                counts[doc_id] = counts.get(doc_id, 0) + 1
            atts = self._attachments.setdefault(shelter_code, {}).setdefault(doc_id, {})
            atts["full"] = payload.full_bytes
            atts["thumb"] = payload.thumb_bytes


def get_couch_birth() -> CouchBirthPort:
    return HttpCouchBirth()


def couch_unavailable(message: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail={
            "error": {
                "code": "ONLINE_REQUIRED",
                "message": message,
            }
        },
    )
