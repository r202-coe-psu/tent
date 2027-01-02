"""The rules of a ``shelter_incident``: ``incident.policy.ts`` and ``incident.operations.ts``.

No I/O. Both languages run the cases of ``packages/incident-fixtures/cases.json``. CouchDB checks
the same rules once more when the document is stored (``shelter-access-design.ts``).
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import ValidationError as PydanticError

from ...core.access import can_access_incidents, is_shelter_manager
from ...core.exceptions import ConflictError, NoPermission, ValidationError
from ...core.web_values import iso_utc, js_length, js_trim
from .schemas import (
    AddNote,
    ChangeStatus,
    Identify,
    IncidentAction,
    IncidentCreate,
    Reassign,
    Respondent,
)

DOC_TYPE = "shelter_incident"
TRANSITIONS: dict[str, tuple[str, ...]] = {
    "reported": ("action_in_progress", "cancelled"),
    "action_in_progress": ("resolved", "cancelled"),
    "resolved": ("closed", "action_in_progress"),
    "closed": (),
    "cancelled": (),
}
STATUS_LABELS = {
    "reported": "รับแจ้งเหตุ",
    "action_in_progress": "กำลังดำเนินการ",
    "resolved": "จัดการเรียบร้อย",
    "closed": "ปิดเคส",
    "cancelled": "ยกเลิก",
}
_BANGKOK = ZoneInfo("Asia/Bangkok")
_NUMBER = re.compile(r"INC-([0-9]{8})-([0-9]{3,})")

Incident = dict[str, Any]


@dataclass(frozen=True)
class Actor:
    name: str
    roles: tuple[str, ...]
    shelter_code: str

    @property
    def is_staff(self) -> bool:
        return can_access_incidents(self.roles, self.shelter_code)

    @property
    def is_manager(self) -> bool:
        return is_shelter_manager(self.roles, self.shelter_code)

    def runs(self, incident: Incident) -> bool:
        """The assignee or a manager. An assignee who is no incident staff does not count, as in
        CouchDB's rule; the browser's own policy lets them try and CouchDB refuses it."""
        return self.is_manager or (self.is_staff and incident["assigned_to"] == self.name)


def require_read(actor: Actor) -> None:
    """Incident staff only (CR-155 IL-P1). CouchDB itself lets everyone of the shelter read."""
    if not actor.is_staff:
        raise NoPermission("เฉพาะเจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์เท่านั้นที่ดูบันทึกเหตุการณ์ได้")


def next_number(existing: Iterable[Any], at: datetime) -> str:
    """``INC-YYYYMMDD-NNN``, one past the highest of the Bangkok day of ``at``.

    Two creates at the same moment can get the same number. ``_id`` is the identity.
    """
    day = f"{at.astimezone(_BANGKOK):%Y%m%d}"
    matches = (_NUMBER.fullmatch(number) for number in existing if isinstance(number, str))
    used = [int(match[2]) for match in matches if match and match[1] == day]
    return f"INC-{day}-{max(used, default=0) + 1:03d}"


def new_incident(data: IncidentCreate, actor: Actor, number: str, at: datetime) -> Incident:
    now = iso_utc(at)
    return {
        "_id": data.id,
        "type": DOC_TYPE,
        "schema_v": 1,
        "shelter_code": actor.shelter_code,
        "created_at": now,
        "updated_at": now,
        "created_by": actor.name,
        "incident_no": number,
        "title": data.title,
        "location_detail": data.location_detail,
        "category": data.category,
        "severity": data.severity,
        "occurred_at": data.occurred_at,
        "reported_by": actor.name,
        "assigned_to": actor.name,
        "description": data.description,
        "attachments": [],
        "current_status": "reported",
        "complainant": data.complainant.stored(),
        "respondent": data.respondent.stored(),
        "timeline": [],
    }


def require_create(actor: Actor) -> None:
    if not actor.is_staff:
        raise NoPermission("ไม่มีสิทธิ์บันทึกเหตุการณ์ในศูนย์นี้")


def apply_action(
    incident: Incident, action: IncidentAction, actor: Actor, at: datetime
) -> Incident:
    """The incident after ``action``: the changed fields and one more timeline entry."""
    match action:
        case ChangeStatus():
            entry, changes = _change_status(incident, action, actor)
        case Reassign():
            entry, changes = _reassign(incident, action, actor)
        case AddNote():
            entry, changes = _add_note(incident, action, actor)
        case Identify():
            entry, changes = _identify(incident, action, actor)
    now = iso_utc(at)
    entry = {"timestamp": now, "actor_id": actor.name, **entry}
    return {
        **incident,
        **changes,
        "timeline": [*incident["timeline"], entry],
        "updated_at": now,
    }


def _refuse(message: str, *, state_allows: bool) -> HTTPException:
    """403 when another person could do it, 409 when nobody can in this state."""
    return NoPermission(message) if state_allows else ConflictError(message)


def _is_open(incident: Incident) -> bool:
    return bool(TRANSITIONS[incident["current_status"]])


def _note(text: str) -> str:
    text = js_trim(text)
    if not text:
        raise ValidationError("กรุณาระบุเหตุผล / สิ่งที่ได้ดำเนินการ")
    if js_length(text) > 2000:
        raise ValidationError("ข้อความยาวเกิน 2000 ตัวอักษร")
    return text


def _change_status(
    incident: Incident, action: ChangeStatus, actor: Actor
) -> tuple[Incident, Incident]:
    current = incident["current_status"]
    possible = action.to in TRANSITIONS[current]
    allowed = actor.is_manager if action.to == "cancelled" else actor.runs(incident)
    if not (possible and allowed):
        raise _refuse(
            f'ไม่สามารถเปลี่ยนสถานะจาก "{STATUS_LABELS[current]}" เป็น "{STATUS_LABELS[action.to]}" ได้',
            state_allows=possible,
        )
    return {
        "type": "status_change",
        "details": _note(action.note),
        "from_status": current,
        "to_status": action.to,
    }, {"current_status": action.to}


def _reassign(incident: Incident, action: Reassign, actor: Actor) -> tuple[Incident, Incident]:
    if not (_is_open(incident) and actor.runs(incident)):
        raise _refuse("เฉพาะเจ้าของเคสหรือผู้จัดการศูนย์เท่านั้นที่ส่งต่อเคสได้", state_allows=_is_open(incident))
    assignee = js_trim(action.to)
    if not assignee:
        raise ValidationError("กรุณาเลือกผู้รับผิดชอบคนใหม่")
    if assignee == incident["assigned_to"]:
        raise ValidationError("ผู้รับผิดชอบคนใหม่ต้องไม่ใช่คนเดิม")
    return {
        "type": "reassignment",
        "details": _note(action.note),
        "from_assignee": incident["assigned_to"],
        "to_assignee": assignee,
    }, {"assigned_to": assignee}


def _add_note(incident: Incident, action: AddNote, actor: Actor) -> tuple[Incident, Incident]:
    if not (_is_open(incident) and actor.is_staff):
        raise _refuse("ไม่สามารถเพิ่มบันทึกในเคสนี้ได้", state_allows=_is_open(incident))
    return {"type": "add_note", "details": _note(action.note)}, {}


def _identify(incident: Incident, action: Identify, actor: Actor) -> tuple[Incident, Incident]:
    possible = _is_open(incident) and incident["respondent"]["status"] == "unknown"
    if not (possible and actor.runs(incident)):
        raise _refuse("ระบุคู่กรณีได้เฉพาะเคสที่ยังไม่ทราบตัวตน โดยเจ้าของเคสหรือผู้จัดการ", state_allows=possible)
    description = incident["respondent"].get("unknown_description")
    try:
        person = Respondent(**action.respondent.model_dump(), unknown_description=description)
    except PydanticError as error:
        raise ValidationError(error.errors()[0]["msg"]) from None
    return {"type": "identify_respondent", "details": _note(action.note)}, {
        "respondent": person.stored()
    }
