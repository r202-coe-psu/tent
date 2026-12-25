from typing import Any

from tent_model import SyncCheckpoint


async def read_config(config_id: str) -> dict[str, Any] | None:
    """The projection as it stands, i.e. before a pending ``apply_config`` replaces it."""
    db = SyncCheckpoint.get_pymongo_collection().database
    return await db["public_config"].find_one({"_id": config_id})


async def apply_config(action: str, payload: dict[str, Any] | None) -> None:
    db = SyncCheckpoint.get_pymongo_collection().database
    collection = db["public_config"]
    if action == "upsert" and payload:
        await collection.replace_one({"_id": payload["_id"]}, payload, upsert=True)
    elif action == "delete" and payload:
        await collection.delete_one({"_id": payload["_id"]})
