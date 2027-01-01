"""What the incident endpoints accept: the Zod schemas of the web app's ``incident.ts``."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, Field, model_validator
from pydantic_core import PydanticCustomError

from ...core.web_values import iso_utc, js_length, js_trim

CATEGORIES = (
    "harassment_violence",
    "theft_property_damage",
    "substance_rule_violation",
    "fraud_resource_abuse",
    "medical_mental_health",
    "dispute",
    "other",
)
SEVERITIES = ("low", "medium", "high", "critical")
COMPLAINANT_TYPES = ("evacuee", "staff", "external", "shelter_property", "anonymous")
RESPONDENT_STATUSES = ("known_evacuee", "known_external", "unknown", "none")
Status = Literal["reported", "action_in_progress", "resolved", "closed", "cancelled"]


def invalid(message: str) -> PydanticCustomError:
    """A refusal whose text goes to the user as it is."""
    return PydanticCustomError("invalid", message)  # type: ignore[arg-type]


def _text(limit: int, missing: str, too_long: str) -> BeforeValidator:
    def check(value: Any) -> str:
        text = js_trim(value) if isinstance(value, str) else ""
        if not text:
            raise invalid(missing)
        if js_length(text) > limit:
            raise invalid(too_long)
        return text

    return BeforeValidator(check)


def _one_of(values: tuple[str, ...], message: str) -> BeforeValidator:
    def check(value: Any) -> str:
        if value not in values:
            raise invalid(message)
        return value

    return BeforeValidator(check)


def _optional_text(value: str | None) -> str | None:
    text = js_trim(value or "")
    if js_length(text) > 500:
        raise invalid("ข้อความยาวเกิน 500 ตัวอักษร")
    return text or None


def _instant(value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise invalid("กรุณาระบุวันเวลาที่เกิดเหตุ")
    try:
        at = datetime.fromisoformat(value)
        # Without an offset it would mean another moment in every time zone.
        if at.tzinfo is not None:
            return iso_utc(at)
    except ValueError, OverflowError:
        pass
    raise invalid("วันเวลาไม่ถูกต้อง")


OptionalText = Annotated[str | None, AfterValidator(_optional_text)]


class Complainant(BaseModel):
    type: Annotated[str, _one_of(COMPLAINANT_TYPES, "กรุณาเลือกฝั่งผู้แจ้ง / ผู้เสียหาย")]
    evacuee_id: OptionalText = None
    name_or_detail: OptionalText = None

    @model_validator(mode="after")
    def _complete(self) -> Complainant:
        if self.type == "evacuee" and not self.evacuee_id:
            raise invalid("กรุณาเลือกผู้เข้าพัก")
        if self.type in {"staff", "external"} and not self.name_or_detail:
            raise invalid("กรุณาระบุชื่อ")
        return self

    def stored(self) -> dict[str, str | None]:
        """Without the fields that do not belong to the chosen type."""
        return {
            "type": self.type,
            "evacuee_id": self.evacuee_id if self.type == "evacuee" else None,
            "name_or_detail": None if self.type == "anonymous" else self.name_or_detail,
        }


class Respondent(BaseModel):
    status: Annotated[str, _one_of(RESPONDENT_STATUSES, "กรุณาเลือกสถานะคู่กรณี")]
    evacuee_id: OptionalText = None
    name_or_detail: OptionalText = None
    unknown_description: OptionalText = None

    @model_validator(mode="after")
    def _complete(self) -> Respondent:
        if self.status == "known_evacuee" and not self.evacuee_id:
            raise invalid("กรุณาเลือกผู้เข้าพัก")
        if self.status == "known_external" and not self.name_or_detail:
            raise invalid("กรุณาระบุชื่อ / ข้อมูลติดต่อ")
        return self

    def stored(self) -> dict[str, str | None]:
        """Without the fields that do not belong to the chosen status."""
        return {
            "status": self.status,
            "evacuee_id": self.evacuee_id if self.status == "known_evacuee" else None,
            "name_or_detail": self.name_or_detail if self.status == "known_external" else None,
            # Kept once the person is known: the first description is evidence.
            "unknown_description": None if self.status == "none" else self.unknown_description,
        }


class IncidentCreate(BaseModel):
    # Made by the client, so that sending the request again finds the incident of the first time.
    id: Annotated[str, Field(pattern=r"^shelter_incident:[0-9A-HJKMNP-TV-Z]{26}$")]
    title: Annotated[str, _text(120, "กรุณาระบุหัวข้อเหตุการณ์", "หัวข้อยาวเกิน 120 ตัวอักษร")]
    location_detail: Annotated[str, _text(200, "กรุณาระบุจุดเกิดเหตุ", "จุดเกิดเหตุยาวเกิน 200 ตัวอักษร")]
    category: Annotated[str, _one_of(CATEGORIES, "กรุณาเลือกหมวดหมู่")]
    severity: Annotated[str, _one_of(SEVERITIES, "กรุณาเลือกระดับความรุนแรง")]
    occurred_at: Annotated[str, BeforeValidator(_instant)]
    description: Annotated[
        str, _text(4000, "กรุณาระบุรายละเอียดเหตุการณ์", "รายละเอียดยาวเกิน 4000 ตัวอักษร")
    ]
    complainant: Complainant
    respondent: Respondent


# The texts of an action are checked in `rules.py`, after the question who may act.
class ChangeStatus(BaseModel):
    action: Literal["status"]
    to: Status
    note: str


class Reassign(BaseModel):
    action: Literal["reassign"]
    to: str
    note: str


class AddNote(BaseModel):
    action: Literal["note"]
    note: str


class IdentifiedPerson(BaseModel):
    status: Literal["known_evacuee", "known_external"]
    evacuee_id: str | None = None
    name_or_detail: str | None = None


class Identify(BaseModel):
    action: Literal["identify"]
    respondent: IdentifiedPerson
    note: str


IncidentAction = Annotated[
    ChangeStatus | Reassign | AddNote | Identify, Field(discriminator="action")
]
