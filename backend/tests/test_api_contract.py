"""The API other systems and the BFF call today, frozen before the split into two services."""

import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.encoders import jsonable_encoder

SPEC = Path(__file__).parents[2] / "frontend/src/lib/api-specs/fastapi.json"


async def test_api_matches_the_committed_spec(app: FastAPI) -> None:
    """A path, parameter or field that changes must show up as a diff of the committed file.

    After an intended change: `pnpm openapi:update` in `frontend/`, then review that diff for
    anything a partner under `/external` still relies on.
    """
    committed = json.loads(SPEC.read_text(encoding="utf-8"))
    served = jsonable_encoder(app.openapi())
    assert sorted(served["paths"]) == sorted(committed["paths"])
    assert served == committed
