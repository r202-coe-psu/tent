"""``/api/v1/incidents``: the rules of the web app, in front of a CouchDB that remembers."""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from couch_store import CouchStore
from httpx import AsyncClient
from test_module_status import COOKIE, SESSION, captured_logs, staff_client

from apiapp.modules.incidents.rules import TRANSITIONS, next_number

PATH = "/api/v1/incidents"
HERE = {"shelter_code": "SH001"}
ISO_UTC = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
NEW_ID = "shelter_incident:01K0000000000000000000000A"
OLD_ID = "shelter_incident:01J0000000000000000000000A"


def _expand(value: dict[str, Any]) -> Any:
    """``{repeat, times}`` stands for a long text."""
    return value["repeat"] * value["times"] if value.keys() == {"repeat", "times"} else value


# The TypeScript side runs the same cases: `incident.parity.test.ts` and `incident.contract.ts`.
CASES = json.loads(
    (Path(__file__).parents[2] / "packages" / "incident-fixtures" / "cases.json").read_text(),
    object_hook=_expand,
)
ACCOUNTS = {account["name"]: account for account in CASES["permissions"]["accounts"]}
PERMITTED = {
    "note": {"action": "note", "note": "ก"},
    "status": {"action": "status", "to": "action_in_progress", "note": "ก"},
    "cancel": {"action": "status", "to": "cancelled", "note": "ก"},
    "reassign": {"action": "reassign", "to": "somebody", "note": "ก"},
    "identify": {
        "action": "identify",
        "respondent": {"status": "known_external", "name_or_detail": "ก"},
        "note": "ก",
    },
}


def couch_as(name: str = "inc_officer") -> CouchStore:
    return CouchStore(name, *ACCOUNTS[name]["roles"])


def report(**changes: Any) -> dict[str, Any]:
    return {"id": NEW_ID, **CASES["create"]["base"], **changes}


def arrange(couch: CouchStore, **state: Any) -> dict[str, Any]:
    """An incident that is already there, with a field this version does not know."""
    envelope = {"_id": OLD_ID, "type": "shelter_incident", "shelter_code": "SH001", "extra": 1}
    return couch.store(
        {
            **envelope,
            **CASES["create"]["accepted"][0]["stored"],
            **CASES["actions"]["base"],
            **state,
        }
    )


async def post(client: AsyncClient, body: Any, incident_id: str | None = None) -> Any:
    path = f"{PATH}/{incident_id}/actions" if incident_id else PATH
    return await client.post(path, params=HERE, headers=COOKIE, json=body)


def error(response: Any) -> tuple[int, str, str]:
    body = response.json()["error"]
    return response.status_code, body["code"], body["message"]


# --- rules ---------------------------------------------------------------------------------


def test_the_status_graph_is_the_one_of_the_web_app() -> None:
    assert {status: list(to) for status, to in TRANSITIONS.items()} == CASES["transitions"]


@pytest.mark.parametrize("case", CASES["numbers"], ids=lambda case: case["next"])
def test_numbers(case: dict) -> None:
    assert next_number(case["existing"], datetime.fromisoformat(case["at"])) == case["next"]


def test_a_document_without_a_number_does_not_stop_the_numbers() -> None:
    at = datetime.fromisoformat("2026-09-22T00:00:00Z")
    assert next_number([None, 7], at) == "INC-20260922-001"


@pytest.mark.parametrize("case", CASES["create"]["accepted"], ids=lambda case: str(case["input"]))
async def test_create(case: dict) -> None:
    couch = couch_as()
    async with staff_client(couch) as client:
        response = await post(client, report(**case["input"]))

    created = response.json()
    assert response.status_code == 201
    assert couch.docs == {NEW_ID: created}
    now = created["created_at"]
    assert ISO_UTC.fullmatch(now)
    assert created == {
        **CASES["create"]["accepted"][0]["stored"],
        **case["stored"],
        "_id": NEW_ID,
        "_rev": "1-x",
        "type": "shelter_incident",
        "schema_v": 1,
        "shelter_code": "SH001",
        "incident_no": next_number([], datetime.fromisoformat(now)),
        "created_at": now,
        "updated_at": now,
        **dict.fromkeys(["created_by", "updated_by", "reported_by", "assigned_to"], "inc_officer"),
    }


@pytest.mark.parametrize("case", CASES["create"]["refused"], ids=lambda case: str(case["input"]))
async def test_create_refused(case: dict) -> None:
    couch = couch_as()
    async with staff_client(couch) as client:
        response = await post(client, report(**case["input"]))

    assert error(response) == (422, "VALIDATION", case["message"])
    [(field, message)] = response.json()["error"]["fields"].items()
    assert message == case["message"]
    assert field.split(".")[0] in case["input"]
    assert couch.docs == {}


@pytest.mark.parametrize("case", CASES["actions"]["accepted"], ids=lambda c: str(c["action"])[:60])
async def test_action(case: dict) -> None:
    name = case.get("by", "inc_officer")
    couch = couch_as(name)
    before = arrange(couch, **case.get("state", {}))
    async with staff_client(couch) as client:
        response = await post(client, case["action"], OLD_ID)

    after = response.json()
    assert response.status_code == 200
    assert couch.docs == {OLD_ID: after}
    now = after["updated_at"]
    assert ISO_UTC.fullmatch(now)
    assert after == {
        **before,
        **case["changes"],
        "_rev": "2-x",
        "updated_at": now,
        "updated_by": name,
        "timeline": [{"timestamp": now, "actor_id": name, **case["entry"]}],
    }


@pytest.mark.parametrize("case", CASES["actions"]["refused"], ids=lambda c: str(c["action"])[:60])
async def test_action_refused(case: dict) -> None:
    couch = couch_as(case.get("by", "inc_officer"))
    before = arrange(couch, **case.get("state", {}))
    async with staff_client(couch) as client:
        response = await post(client, case["action"], OLD_ID)

    codes = {403: "FORBIDDEN", 409: "CONFLICT", 422: "VALIDATION"}
    assert error(response) == (case["status"], codes[case["status"]], case["message"])
    assert couch.docs == {OLD_ID: before}


# --- permissions ---------------------------------------------------------------------------


@pytest.mark.parametrize("account", ACCOUNTS.values(), ids=ACCOUNTS.keys())
async def test_permissions(account: dict) -> None:
    couch = couch_as(account["name"])
    async with staff_client(couch) as client:
        arrange(couch)
        for path in (PATH, f"{PATH}/{OLD_ID}"):
            response = await client.get(path, params=HERE, headers=COOKIE)
            assert response.status_code == (200 if account["create"] else 403), path
        created = await post(client, report())
        assert created.status_code == (201 if account["create"] else 403)

        for whose, assignee in (("own", account["name"]), ("other", "somebody_else")):
            done = []
            for name, action in PERMITTED.items():
                before = arrange(couch, assigned_to=assignee)
                response = await post(client, action, OLD_ID)
                assert response.status_code in {200, 403}, name
                assert (couch.docs[OLD_ID] != before) == (response.status_code == 200), name
                if response.status_code == 200:
                    done.append(name)
            assert done == account[whose], whose


async def test_what_couchdb_refuses_is_refused_with_its_reason() -> None:
    couch = couch_as()
    arrange(couch)
    reason = "shelter_incident timeline actor must be the caller"
    couch.before_put = lambda doc: (403, {"error": "forbidden", "reason": reason})
    async with staff_client(couch) as client:
        response = await post(client, PERMITTED["note"], OLD_ID)

    assert error(response) == (403, "FORBIDDEN", reason)


@pytest.mark.parametrize("cookie", [{}, {"cookie": "AuthSession="}])
async def test_without_a_session_nothing_is_asked(cookie: dict) -> None:
    couch = couch_as()
    async with staff_client(couch) as client:
        for response in (
            await client.get(PATH, params=HERE, headers=cookie),
            await client.get(PATH, params={"shelter_code": "x"}, headers=cookie),
            await client.post(PATH, params=HERE, headers=cookie, json=report()),
        ):
            assert error(response)[:2] == (401, "UNAUTHENTICATED")
    assert couch.received == []


async def test_couchdb_gets_the_session_of_the_user_and_no_credential() -> None:
    couch = couch_as()
    arrange(couch)
    async with staff_client(couch) as client:
        await client.post(
            f"{PATH}/{OLD_ID}/actions",
            params=HERE,
            headers={**COOKIE, "authorization": "Basic x"},
            json=PERMITTED["note"],
        )

    document = f"/shelter_sh001/{OLD_ID.replace(':', '%3A')}"
    sent = [(request.method, request.target) for request in couch.received]
    assert sent == [("GET", "/_session"), ("GET", document), ("PUT", document)]
    for request in couch.received:
        headers = dict(request.headers)
        assert headers["cookie"] == f"AuthSession={SESSION}"
        assert "authorization" not in headers


# --- the same request twice, and two at a time -----------------------------------------------


async def test_the_same_create_twice_is_one_incident() -> None:
    couch = couch_as()
    async with staff_client(couch) as client:
        first = await post(client, report())
        second = await post(client, report())

    assert second.status_code == 201
    assert second.json() == first.json()
    assert len(couch.docs) == 1


async def test_an_id_somebody_else_used_is_refused() -> None:
    couch = couch_as()
    before = arrange(couch, created_by="somebody_else")
    async with staff_client(couch) as client:
        response = await post(client, report(id=OLD_ID))

    assert error(response)[:2] == (409, "CONFLICT")
    assert couch.docs == {OLD_ID: before}


async def test_a_note_twice_is_two_notes() -> None:
    couch = couch_as()
    arrange(couch)
    async with staff_client(couch) as client:
        await post(client, PERMITTED["note"], OLD_ID)
        await post(client, PERMITTED["note"], OLD_ID)

    assert len(couch.docs[OLD_ID]["timeline"]) == 2


def writes_first(couch: CouchStore, times: int, **changes: Any) -> None:
    """Somebody else changes the incident just before each of the next ``times`` writes."""
    left = [times]

    def write(_: dict) -> None:
        if left[0]:
            left[0] -= 1
            couch.store({**couch.docs[OLD_ID], **changes})

    couch.before_put = write


async def test_an_action_is_applied_to_what_somebody_else_wrote_meanwhile() -> None:
    couch = couch_as()
    arrange(couch)
    writes_first(couch, 1, timeline=[{"details": "theirs"}])
    async with staff_client(couch) as client:
        response = await post(client, PERMITTED["note"], OLD_ID)

    assert [entry["details"] for entry in response.json()["timeline"]] == ["theirs", "ก"]


async def test_the_rules_are_checked_again_after_a_conflict() -> None:
    couch = couch_as()
    arrange(couch)
    writes_first(couch, 1, assigned_to="somebody_else")
    async with staff_client(couch) as client:
        response = await post(client, PERMITTED["status"], OLD_ID)

    assert error(response)[:2] == (403, "FORBIDDEN")
    assert couch.docs[OLD_ID]["current_status"] == "reported"


async def test_a_second_conflict_is_reported() -> None:
    couch = couch_as()
    arrange(couch)
    writes_first(couch, 2)
    async with staff_client(couch) as client:
        response = await post(client, PERMITTED["note"], OLD_ID)

    assert error(response)[:2] == (409, "CONFLICT")
    assert couch.docs[OLD_ID]["timeline"] == []


# --- bad input and a broken CouchDB ----------------------------------------------------------


@pytest.mark.parametrize(
    "code", ["sh001", "SH01", "SH001\n", "SH001/_security", "SH๐๐๑", "_users", "", "SH" + "1" * 40]
)
async def test_a_shelter_code_is_checked_before_it_names_a_database(code: str) -> None:
    couch = couch_as("inc_admin")
    async with staff_client(couch) as client:
        response = await client.get(PATH, params={"shelter_code": code}, headers=COOKIE)
        missing = await client.get(PATH, headers=COOKIE)

    assert error(response)[:2] == error(missing)[:2] == (422, "VALIDATION")
    assert list(response.json()["error"]["fields"]) == ["shelter_code"]
    assert {request.target for request in couch.received} == {"/_session"}


async def test_a_shelter_that_does_not_exist() -> None:
    couch = couch_as("inc_admin")
    async with staff_client(couch) as client:
        response = await client.get(PATH, params={"shelter_code": "SH999"}, headers=COOKIE)

    assert error(response) == (404, "NOT_FOUND", "ไม่พบศูนย์นี้")


@pytest.mark.parametrize("incident_id", [NEW_ID, "evacuee:01A", "_design%2Faccess", "_security"])
async def test_only_incidents_are_found(incident_id: str) -> None:
    couch = couch_as()
    couch.store({"_id": "evacuee:01A", "type": "evacuee"})
    async with staff_client(couch) as client:
        read = await client.get(f"{PATH}/{incident_id}", params=HERE, headers=COOKIE)
        act = await post(client, PERMITTED["note"], incident_id)

    assert error(read)[:2] == error(act)[:2] == (404, "NOT_FOUND")


async def test_a_document_of_another_type_under_an_incident_id_is_not_an_incident() -> None:
    couch = couch_as()
    arrange(couch, type="evacuee")
    async with staff_client(couch) as client:
        read = await client.get(f"{PATH}/{OLD_ID}", params=HERE, headers=COOKIE)
        listed = await client.get(PATH, params=HERE, headers=COOKIE)

    assert read.status_code == 404
    assert listed.json() == {"items": []}


@pytest.mark.parametrize(
    "body",
    [
        {"action": "delete", "note": "ก"},
        {"note": "ก"},
        {"action": "status", "to": "lost", "note": "ก"},
        {"action": "note"},
        {"action": "identify", "respondent": {"status": "unknown"}, "note": "ก"},
        [],
    ],
)
async def test_an_action_of_another_shape_is_refused(body: Any) -> None:
    couch = couch_as()
    before = arrange(couch)
    async with staff_client(couch) as client:
        response = await post(client, body, OLD_ID)

    assert error(response)[:2] == (422, "VALIDATION")
    assert couch.docs == {OLD_ID: before}


@pytest.mark.parametrize("bad_id", ["evacuee:01K0000000000000000000000A", "shelter_incident:1", ""])
async def test_a_new_incident_needs_an_incident_id(bad_id: str) -> None:
    couch = couch_as()
    async with staff_client(couch) as client:
        response = await post(client, report(id=bad_id))

    assert error(response)[:2] == (422, "VALIDATION")
    assert couch.docs == {}


@pytest.mark.parametrize("at", ["2026-09-22T08:30", "0001-01-01T00:00+07:00", "9999-99-99", 5])
async def test_a_time_that_is_no_moment_is_refused(at: Any) -> None:
    async with staff_client(couch_as()) as client:
        response = await post(client, report(occurred_at=at))

    assert response.json()["error"]["fields"].keys() == {"occurred_at"}


@pytest.mark.parametrize("answer", [(500, {}), (400, {"reason": "x"})])
async def test_couchdb_failing_a_write_is_503(answer: tuple[int, dict]) -> None:
    couch = couch_as()
    arrange(couch)
    couch.before_put = lambda doc: answer
    async with staff_client(couch) as client:
        response = await post(client, PERMITTED["note"], OLD_ID)

    assert error(response)[:2] == (503, "SERVICE_UNAVAILABLE")


async def test_couchdb_down_is_503() -> None:
    async with staff_client(couch_as(), COUCHDB_URL="http://127.0.0.1:1") as client:
        response = await client.get(PATH, params=HERE, headers=COOKIE)

    assert error(response)[:2] == (503, "SERVICE_UNAVAILABLE")


async def test_a_switched_off_module_is_refused() -> None:
    async with staff_client(couch_as(), MODULES_OFF="incidents") as client:
        response = await client.get(PATH, params=HERE, headers=COOKIE)

    assert error(response)[:2] == (403, "MODULE_DISABLED")


async def test_the_log_names_the_action_and_nothing_personal() -> None:
    couch = couch_as()
    arrange(couch)
    secret = "นายสมชาย"
    async with staff_client(couch) as client:
        with captured_logs() as logs:
            await post(client, {"action": "note", "note": secret}, OLD_ID)
            await post(client, {"action": "note", "note": {"x": secret}}, OLD_ID)
            await post(client, report(title=secret, category=secret))
            couch.before_put = lambda doc: (500, {"reason": secret})
            await post(client, {"action": "reassign", "to": secret, "note": "ก"}, OLD_ID)

    text = "".join(logs)
    assert "incidents: note" in text and "incidents: reassign" in text
    for private in (secret, SESSION, "inc_officer", "SH001"):
        assert private not in text


# --- the errors FastAPI makes itself ---------------------------------------------------------


async def test_every_error_under_api_v1_has_the_same_shape_and_others_keep_theirs() -> None:
    async with staff_client(couch_as()) as client:
        unknown = await client.get("/api/v1/no-such-thing", headers=COOKIE)
        method = await client.delete(PATH, headers=COOKIE)
        broken = await client.post(
            PATH,
            params=HERE,
            headers={**COOKIE, "content-type": "application/json"},
            content=b"{",
        )
        outside = await client.get("/v1/no-such-thing")
        outside_method = await client.delete("/v1/health")

    assert error(unknown) == (404, "NOT_FOUND", "Not Found")
    assert error(method) == (405, "METHOD_NOT_ALLOWED", "Method Not Allowed")
    assert method.headers["allow"]
    assert error(broken)[:2] == (422, "VALIDATION")
    assert outside.json() == {"detail": "Not Found"}
    assert outside_method.json() == {"detail": "Method Not Allowed"}
