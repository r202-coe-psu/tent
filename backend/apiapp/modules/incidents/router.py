"""``/api/v1/incidents``: the incident log of one shelter (CR-155).

The contract is in ``docs/plans/fastapi-gateway/api-design.md`` §3.1. Documents are answered as
CouchDB holds them. Do not give them a response model: a document that does not fit one would end up
in the error log.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from loguru import logger

from ..couch_gateway.database import ShelterCode, ShelterDatabase, SignedIn
from . import use_case
from .rules import Actor, require_read
from .schemas import IncidentAction, IncidentCreate

router = APIRouter(prefix="/api/v1/incidents", tags=["Incidents"])


def _actor(session: SignedIn, shelter_code: ShelterCode) -> Actor:
    return Actor(session.name, session.roles, shelter_code)


CurrentActor = Annotated[Actor, Depends(_actor)]


@router.get("", summary="Incidents of a shelter")
async def list_incidents(database: ShelterDatabase, actor: CurrentActor) -> dict[str, Any]:
    require_read(actor)
    return {"items": await use_case.list_incidents(database)}


@router.post("", status_code=201, summary="Report an incident")
async def create_incident(
    database: ShelterDatabase, actor: CurrentActor, body: IncidentCreate
) -> dict[str, Any]:
    return await use_case.create_incident(database, body, actor)


@router.get("/{incident_id}", summary="One incident")
async def get_incident(
    database: ShelterDatabase, actor: CurrentActor, incident_id: str
) -> dict[str, Any]:
    require_read(actor)
    return await use_case.get_incident(database, incident_id)


@router.post("/{incident_id}/actions", summary="Act on an incident")
async def act_on_incident(
    database: ShelterDatabase, actor: CurrentActor, incident_id: str, body: IncidentAction
) -> dict[str, Any]:
    # The path does not say which action it was. Nothing else of the body may be logged.
    logger.info(f"incidents: {body.action}")
    return await use_case.act_on_incident(database, incident_id, body, actor)
