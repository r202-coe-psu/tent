"""Reads and writes of ``shelter_incident`` documents, with the session of the user."""

from datetime import UTC, datetime

from ...core.exceptions import ConflictError, NotFoundError
from ..couch_gateway.database import CouchDatabase, DocumentConflict
from .rules import (
    DOC_TYPE,
    Actor,
    Incident,
    apply_action,
    new_incident,
    next_number,
    require_create,
)
from .schemas import IncidentAction, IncidentCreate


async def list_incidents(database: CouchDatabase) -> list[Incident]:
    return await database.all_of_type(DOC_TYPE)


async def get_incident(database: CouchDatabase, incident_id: str) -> Incident:
    # The prefix first: this must not become a way to read other documents.
    if incident_id.startswith(f"{DOC_TYPE}:"):
        incident = await database.get(incident_id)
        if incident and incident.get("type") == DOC_TYPE:
            return incident
    raise NotFoundError("ไม่พบบันทึกเหตุการณ์นี้")


async def create_incident(database: CouchDatabase, data: IncidentCreate, actor: Actor) -> Incident:
    require_create(actor)
    existing = await database.all_of_type(DOC_TYPE)
    now = datetime.now(UTC)
    number = next_number((incident.get("incident_no") for incident in existing), now)
    try:
        return await database.put(new_incident(data, actor, number, now))
    except DocumentConflict:
        # The same request again, after its first answer got lost.
        incident = await get_incident(database, data.id)
        if incident["created_by"] != actor.name:
            raise ConflictError("รหัสของบันทึกนี้ถูกใช้แล้ว") from None
        return incident


async def act_on_incident(
    database: CouchDatabase, incident_id: str, action: IncidentAction, actor: Actor
) -> Incident:
    """Apply ``action`` to the latest revision. When somebody wrote in between, check and try once
    more, as the web app does."""
    for _ in range(2):
        incident = await get_incident(database, incident_id)
        try:
            return await database.put(apply_action(incident, action, actor, datetime.now(UTC)))
        except DocumentConflict:
            continue
    raise ConflictError("มีผู้อื่นแก้ไขบันทึกนี้พร้อมกัน กรุณาลองใหม่")
