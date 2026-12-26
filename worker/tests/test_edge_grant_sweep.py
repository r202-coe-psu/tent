"""Tests for edge-grant-sweep (CR-242 FR-4 to FR-10).

``FakeCouch`` answers the real ``CouchClient`` over a mock transport and keeps a revision tree
per document, so conflicts, winners and 409s behave as they do on a CouchDB.
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import unquote

import httpx
import pytest

from worker import role_grants
from worker.config import Settings
from worker.couch.client import CouchClient
from worker.edge_grant_sweep import (
    EdgeGrantSweeper,
    SweepConfig,
    central_up,
    load_config,
    own_expired_grants,
)

NOW = datetime(2026, 12, 25, 12, 0, 0, tzinfo=UTC)
STAMP = "2026-12-25T12:00:00.000Z"
PAST = "2026-12-24T16:59:59.999Z"
FUTURE = "2026-12-27T16:59:59.999Z"
GRANTED = "2026-12-22T03:00:00.000Z"
SYNC_URL = "http://central.test/sync"
AFTER = 900


def grant(role: str, expires_at: str, code: str = "SH001", **extra: Any) -> dict:
    return {
        "shelter_code": code,
        "role": role,
        "expires_at": expires_at,
        "granted_by": "coord01",
        "granted_at": GRANTED,
        **extra,
    }


def user(name: str, roles: list, grants: list, **extra: Any) -> dict:
    return {
        "_id": f"org.couchdb.user:{name}",
        "name": name,
        "type": "user",
        "roles": roles,
        "role_grants": grants,
        "shelter_id": "SH001",
        "edge_shelters": ["SH001"],
        "derived_key": "keep",
        **extra,
    }


def expired_user(name: str = "vol") -> dict:
    return user(
        name,
        ["shelter:SH001", "SH001:kitchen_staff"],
        [grant("kitchen_staff", PAST)],
    )


class FakeCouch:
    def __init__(self) -> None:
        self.trees: dict[str, dict[str, dict]] = {}  # id -> rev -> {body, parent}
        self.audits: list[dict] = []
        self.writes: list[tuple[str, str]] = []  # (method, id) on _users
        self.before_put: Any = None
        self.fail_put: set[str] = set()
        self.fail_audit = False
        self._n = 0

    def add(self, doc: dict, rev: str, parent: str | None = None) -> None:
        """A revision as replication would store it (``new_edits: false``)."""
        self.trees.setdefault(doc["_id"], {})[rev] = {"body": doc, "parent": parent}

    def leaves(self, doc_id: str) -> list[str]:
        """Live leaves, winner first."""
        tree = self.trees.get(doc_id, {})
        parents = {n["parent"] for n in tree.values()}
        live = [
            r
            for r, n in tree.items()
            if r not in parents and not n["body"].get("_deleted")
        ]
        return sorted(
            live, key=lambda r: (int(r.split("-")[0]), r.split("-")[1]), reverse=True
        )

    def get(self, doc_id: str, *, conflicts: bool = True) -> dict | None:
        live = self.leaves(doc_id)
        if not live:
            return None
        out = {**self.trees[doc_id][live[0]]["body"], "_rev": live[0]}
        if conflicts and live[1:]:
            out["_conflicts"] = live[1:]
        return out

    def _edit(self, doc: dict) -> str | None:
        tree = self.trees[doc["_id"]]
        parents = {n["parent"] for n in tree.values()}
        parent = doc.get("_rev")
        if parent not in tree or parent in parents:
            return None
        self._n += 1
        rev = f"{int(parent.split('-')[0]) + 1}-edit{self._n}"
        body = {k: v for k, v in doc.items() if k != "_rev"}
        self.add(body, rev, parent)
        return rev

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = request.url.params
        conflicts = params.get("conflicts") == "true"
        if path == "/_users/_all_docs":
            rows = [
                {"id": i, "doc": self.get(i, conflicts=conflicts)}
                for i in sorted(self.trees)
                if self.leaves(i)
            ]
            return httpx.Response(200, json={"rows": rows})
        if path == "/_users/_bulk_docs":
            rows = []
            for doc in json.loads(request.content)["docs"]:
                self.writes.append(("BULK", doc["_id"]))
                rev = self._edit(doc)
                rows.append(
                    {
                        "id": doc["_id"],
                        **({"rev": rev} if rev else {"error": "conflict"}),
                    }
                )
            return httpx.Response(201, json=rows)
        if path == "/shelter_sh001/_bulk_docs":
            if self.fail_audit:
                return httpx.Response(500, json={})
            self.audits.extend(json.loads(request.content)["docs"])
            return httpx.Response(201, json=[{"id": "a", "rev": "1-a"}])
        assert path.startswith("/_users/"), path
        doc_id = unquote(path.removeprefix("/_users/"))
        if request.method == "GET":
            if rev := params.get("rev"):
                node = self.trees[doc_id].get(rev)
                if node is None:
                    return httpx.Response(404, json={})
                return httpx.Response(200, json={**node["body"], "_rev": rev})
            doc = self.get(doc_id, conflicts=conflicts)
            return httpx.Response(200 if doc else 404, json=doc or {})
        assert request.method == "PUT"
        if doc_id in self.fail_put:
            return httpx.Response(500, json={})
        if self.before_put is not None:
            hook, self.before_put = self.before_put, None
            hook()
        self.writes.append(("PUT", doc_id))
        rev = self._edit(json.loads(request.content))
        if rev is None:
            return httpx.Response(409, json={"error": "conflict"})
        return httpx.Response(201, json={"ok": True, "id": doc_id, "rev": rev})


class Lab:
    """An edge with a clock and a central that can be switched off."""

    def __init__(self) -> None:
        self.couch = FakeCouch()
        self.up = False
        self.mono = 1000.0
        self.now = NOW
        client = CouchClient(Settings("http://edge.test", "admin", "pw", "unused"))
        client._client = httpx.AsyncClient(
            base_url="http://edge.test",
            transport=httpx.MockTransport(self.couch.handle),
        )
        central = httpx.AsyncClient(transport=httpx.MockTransport(self._central))
        self.sweeper = EdgeGrantSweeper(
            client,
            central,
            SweepConfig("SH001", SYNC_URL, 60, AFTER),
            monotonic=lambda: self.mono,
            utcnow=lambda: self.now,
        )

    def _central(self, _request: httpx.Request) -> httpx.Response:
        if not self.up:
            raise httpx.ConnectError("down")
        return httpx.Response(200, json={"status": "ok", "seeds": {}})

    async def outage(self) -> None:
        """Rounds from the first failed probe to the one that may revoke."""
        self.up = False
        await self.sweeper.run_round()
        self.mono += AFTER
        await self.sweeper.run_round()


@pytest.fixture
def lab(monkeypatch) -> Lab:
    monkeypatch.setattr(role_grants, "AUDIT_RETRY_DELAY_SECONDS", 0)
    return Lab()


# --- configuration ---

ENV = {
    "COUCHDB_URL": "http://couchdb:5984",
    "COUCHDB_USER": "admin",
    "COUCHDB_PASSWORD": "pw",
    "SHELTER_CODE": "SH001",
    "SYNC_URL": "https://app.example.com/sync/",
}


def test_config_defaults_and_overrides():
    assert load_config(ENV) == SweepConfig(
        "SH001", "https://app.example.com/sync", 60, 900
    )
    custom = {**ENV, "EDGE_GRANT_SWEEP_INTERVAL": "5", "EDGE_GRANT_SWEEP_AFTER": "10"}
    assert load_config(custom).interval == 5
    assert load_config(custom).after == 10


@pytest.mark.parametrize("name", sorted(ENV))
def test_config_never_falls_back_to_a_default_server(name):
    with pytest.raises(SystemExit, match=name):
        load_config({**ENV, name: ""})


def test_config_rejects_a_url_that_could_never_answer():
    with pytest.raises(SystemExit):
        load_config({**ENV, "SYNC_URL": "app.example.com/sync"})


# --- central probe (FR-4) ---


@pytest.mark.parametrize(
    ("response", "expected"),
    [
        (httpx.Response(200, json={"status": "ok", "seeds": {}}), True),
        (httpx.Response(200, html="<html>the edge's own web app</html>"), False),
        (httpx.Response(200, json={"status": "maintenance_mode"}), False),
        (httpx.Response(200, json=["ok"]), False),
        (httpx.Response(302, headers={"location": "/login"}), False),
        (httpx.Response(502, json={"status": "ok"}), False),
        (httpx.ConnectError("refused"), False),
        (httpx.ReadTimeout("slow"), False),
    ],
)
async def test_central_is_up_only_when_couchdb_says_so(response, expected):
    def handle(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == f"{SYNC_URL}/_up"
        if isinstance(response, Exception):
            raise response
        return response

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
        assert await central_up(http, SYNC_URL) is expected


# --- when to revoke (FR-5, AC-4) ---


async def test_never_writes_while_central_answers(lab):
    lab.couch.add(expired_user(), "1-a")
    lab.up = True
    for _ in range(3):
        await lab.sweeper.run_round()
        lab.mono += AFTER
    assert lab.couch.writes == []
    assert lab.couch.audits == []


async def test_waits_for_the_full_outage(lab):
    lab.couch.add(expired_user(), "1-a")
    await lab.sweeper.run_round()
    lab.mono += AFTER - 1
    await lab.sweeper.run_round()
    assert lab.couch.writes == []
    lab.mono += 1
    await lab.sweeper.run_round()
    assert lab.couch.writes == [("PUT", "org.couchdb.user:vol")]


async def test_a_single_answer_starts_the_count_again(lab):
    lab.couch.add(expired_user(), "1-a")
    await lab.sweeper.run_round()
    lab.mono += AFTER - 1
    lab.up = True
    await lab.sweeper.run_round()
    lab.up = False
    lab.mono += 1
    await lab.sweeper.run_round()
    lab.mono += AFTER - 1
    await lab.sweeper.run_round()
    assert lab.couch.writes == []


async def test_the_wall_clock_does_not_lengthen_the_outage(lab):
    lab.couch.add(expired_user(), "1-a")
    await lab.sweeper.run_round()
    lab.now = NOW + timedelta(days=1)
    await lab.sweeper.run_round()
    assert lab.couch.writes == []


# --- what to revoke (FR-6, FR-7, AC-3, AC-6) ---


async def test_revokes_the_role_and_marks_the_revision(lab):
    lab.couch.add(expired_user(), "1-a")
    await lab.outage()
    doc = lab.couch.get("org.couchdb.user:vol")
    assert doc["roles"] == []
    assert doc["role_grants"] == []
    assert doc["edge_revoked_at"] == STAMP
    assert doc["edge_shelters"] == ["SH001"]
    assert doc["derived_key"] == "keep"
    assert "_conflicts" not in doc


async def test_leaves_permanent_roles_and_other_shelters_alone(lab):
    sh002 = grant("medical_staff", PAST, "SH002")
    roles = [
        "shelter:SH001",
        "SH001:kitchen_staff",
        "SH001:facility_staff",
        "shelter:SH002",
        "SH002:medical_staff",
        "SH002:registration_staff",
    ]
    lab.couch.add(
        user(
            "multi",
            roles,
            [grant("kitchen_staff", PAST), sh002],
            edge_shelters=["SH001", "SH002"],
        ),
        "1-a",
    )
    lab.couch.add(
        user("other", ["shelter:SH002", "SH002:medical_staff"], [sh002]), "1-b"
    )
    lab.couch.add(
        user("manager", ["shelter:SH001", "SH001:shelter_manager"], []), "1-c"
    )
    await lab.outage()

    doc = lab.couch.get("org.couchdb.user:multi")
    assert doc["roles"] == [r for r in roles if r != "SH001:kitchen_staff"]
    assert doc["role_grants"] == [sh002]
    assert doc["edge_shelters"] == ["SH001", "SH002"]
    assert lab.couch.writes == [("PUT", "org.couchdb.user:multi")]
    assert [a["shelter_code"] for a in lab.couch.audits] == ["SH001"]


def test_only_the_expiry_rule_applies():
    """Neither an unverified nor a closed volunteer profile matters on the edge (FR-6)."""
    ref = {"shelter_code": "SH001", "volunteer_id": "volunteer:V1"}
    doc = user(
        "vol",
        ["shelter:SH001", "SH001:kitchen_staff"],
        [grant("kitchen_staff", FUTURE, verified_by=ref)],
    )
    assert own_expired_grants(doc, shelter_code="SH001", now=NOW) == []


async def test_a_409_is_derived_again_from_the_fresh_doc(lab):
    lab.couch.add(expired_user(), "1-a")
    renewed = user(
        "vol",
        ["shelter:SH001", "SH001:kitchen_staff", "SH001:facility_staff"],
        [grant("kitchen_staff", PAST), grant("facility_staff", FUTURE)],
    )
    lab.couch.before_put = lambda: lab.couch.add(renewed, "2-central", "1-a")
    await lab.outage()
    doc = lab.couch.get("org.couchdb.user:vol")
    assert doc["roles"] == ["shelter:SH001", "SH001:facility_staff"]
    assert doc["role_grants"] == [grant("facility_staff", FUTURE)]
    assert len(lab.couch.audits) == 1


async def test_a_409_whose_fresh_doc_was_renewed_writes_nothing(lab):
    lab.couch.add(expired_user(), "1-a")
    renewed = {**expired_user(), "role_grants": [grant("kitchen_staff", FUTURE)]}
    lab.couch.before_put = lambda: lab.couch.add(renewed, "2-central", "1-a")
    await lab.outage()
    assert lab.couch.get("org.couchdb.user:vol")["_rev"] == "2-central"
    assert lab.couch.audits == []


async def test_a_second_round_changes_nothing(lab):
    lab.couch.add(expired_user(), "1-a")
    await lab.outage()
    writes, audits = list(lab.couch.writes), list(lab.couch.audits)
    await lab.sweeper.run_round()
    assert lab.couch.writes == writes
    assert lab.couch.audits == audits


async def test_one_bad_account_does_not_stop_the_others(lab, caplog):
    lab.couch.add(user("a", [{"bad": 1}], [grant("kitchen_staff", PAST)]), "1-a")
    lab.couch.add(user("b", [], ["junk", grant("kitchen_staff", "junk")]), "1-b")
    lab.couch.add(expired_user("c"), "1-c")
    lab.couch.add(expired_user("d"), "1-d")
    lab.couch.fail_put = {"org.couchdb.user:c"}
    await lab.outage()
    assert lab.couch.get("org.couchdb.user:d")["roles"] == []
    assert "Failed to process org.couchdb.user:a: TypeError" in caplog.text
    assert "Failed to process org.couchdb.user:c: HTTP 500" in caplog.text


# --- clock guard (FR-9, AC-7) ---


async def test_a_clock_behind_the_latest_grant_revokes_nothing(lab, caplog):
    lab.couch.add(expired_user(), "1-a")
    newer = grant("kitchen_staff", FUTURE, granted_at="2026-12-25T12:00:00.001Z")
    lab.couch.add(user("new", ["SH001:kitchen_staff"], [newer]), "1-b")
    await lab.outage()
    assert lab.couch.writes == []
    assert "Clock" in caplog.text
    lab.now = NOW + timedelta(milliseconds=1)
    await lab.sweeper.run_round()
    assert lab.couch.writes == [("PUT", "org.couchdb.user:vol")]


async def test_the_clock_guard_reads_only_this_shelters_grants(lab):
    lab.couch.add(expired_user(), "1-a")
    ahead = grant("kitchen_staff", FUTURE, "SH002", granted_at="2027-01-01T00:00:00Z")
    junk = grant("kitchen_staff", FUTURE, granted_at="junk")
    lab.couch.add(user("other", ["SH002:kitchen_staff"], [ahead, junk]), "1-b")
    await lab.outage()
    assert lab.couch.get("org.couchdb.user:vol")["roles"] == []


# --- conflicts (FR-8, AC-5) ---


def edge_revision(**extra: Any) -> dict:
    return user("vol", [], [], edge_revoked_at=STAMP, **extra)


async def _reconnect(lab: Lab) -> dict:
    lab.up = True
    await lab.sweeper.run_round()
    return lab.couch.get("org.couchdb.user:vol")


@pytest.mark.parametrize("edge_rev", ["2-zzz", "2-000", "3-e"])
async def test_central_takes_over_whichever_revision_is_winning(lab, edge_rev):
    regranted = user(
        "vol",
        ["shelter:SH001", "SH001:facility_staff"],
        [grant("facility_staff", FUTURE)],
    )
    lab.couch.add(expired_user(), "1-a")
    lab.couch.add(edge_revision(), edge_rev, "1-a")
    lab.couch.add(regranted, "2-central", "1-a")
    doc = await _reconnect(lab)
    assert doc == {**regranted, "_rev": "2-central"}


async def test_a_revision_marked_in_two_branches_is_removed_from_both(lab):
    lab.couch.add(expired_user(), "1-a")
    lab.couch.add(edge_revision(), "2-e1", "1-a")
    lab.couch.add(edge_revision(), "2-e2", "1-a")
    lab.couch.add(user("vol", [], []), "2-central", "1-a")
    assert (await _reconnect(lab))["_rev"] == "2-central"
    assert lab.couch.leaves("org.couchdb.user:vol") == ["2-central"]


async def test_an_account_soft_deleted_at_central_stays_deleted(lab):
    lab.couch.add(expired_user(), "1-a")
    lab.couch.add(edge_revision(), "2-zzz", "1-a")
    gone = user("vol", [], [], active=False, deleted_at=PAST)
    lab.couch.add(gone, "2-central", "1-a")
    doc = await _reconnect(lab)
    assert doc == {**gone, "_rev": "2-central"}


async def test_a_tombstone_is_not_a_sibling_that_can_take_over(lab):
    """Deleting the edge revision here would delete the last live one."""
    lab.couch.add(expired_user(), "1-a")
    lab.couch.add(edge_revision(), "2-e", "1-a")
    lab.couch.add({"_id": "org.couchdb.user:vol", "_deleted": True}, "2-gone", "1-a")
    assert (await _reconnect(lab))["_rev"] == "2-e"
    assert lab.couch.writes == []


async def test_a_doc_without_a_conflict_is_never_touched(lab):
    lab.couch.add(edge_revision(), "2-e")
    assert (await _reconnect(lab))["_rev"] == "2-e"
    assert lab.couch.writes == []


@pytest.mark.parametrize("marked", [True, False])
async def test_a_conflict_with_no_revision_to_choose_is_left_alone(lab, marked):
    body = edge_revision() if marked else user("vol", [], [])
    lab.couch.add(body, "2-a", "1-x")
    lab.couch.add(body, "2-b", "1-x")
    assert (await _reconnect(lab))["_conflicts"] == ["2-a"]
    assert lab.couch.writes == []


async def test_a_sibling_that_cannot_be_read_does_not_count(lab):
    lab.couch.add(edge_revision(), "3-e")
    lab.couch.add(user("vol", [], []), "2-central")
    real = lab.couch.handle

    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("rev") == "2-central":
            return httpx.Response(404, json={})
        return real(request)

    lab.sweeper._couch._client = httpx.AsyncClient(
        base_url="http://edge.test", transport=httpx.MockTransport(handle)
    )
    await _reconnect(lab)
    assert lab.couch.writes == []


async def test_conflicts_are_cleared_during_an_outage_and_with_a_wrong_clock(lab):
    lab.now = datetime(2000, 1, 1, tzinfo=UTC)
    lab.couch.add(expired_user("a"), "1-a")
    lab.couch.add(edge_revision(), "2-e")
    lab.couch.add(user("vol", [], []), "2-central")
    await lab.outage()
    assert lab.couch.leaves("org.couchdb.user:vol") == ["2-central"]
    assert lab.couch.get("org.couchdb.user:a")["_rev"] == "1-a"


async def test_never_revokes_on_a_doc_in_conflict(lab):
    """Marking central's revision too would leave no sibling to clear the conflict with."""
    lab.couch.add(expired_user(), "2-a")
    lab.couch.add(expired_user(), "2-b")
    await lab.outage()
    assert lab.couch.writes == []


async def test_a_conflict_that_arrives_during_the_write_is_not_marked(lab):
    lab.couch.add(expired_user(), "1-a")

    def arrive() -> None:
        lab.couch.add(edge_revision(), "2-e", "1-a")
        lab.couch.add(expired_user(), "2-z", "1-a")

    lab.couch.before_put = arrive
    await lab.outage()
    assert lab.couch.leaves("org.couchdb.user:vol") == ["2-z", "2-e"]
    assert lab.couch.audits == []


# --- audit (FR-10) ---


async def test_each_revoked_grant_is_audited_as_the_edge(lab):
    doc = expired_user()
    doc["roles"].append("SH001:facility_staff")
    doc["role_grants"].append(grant("facility_staff", PAST))
    lab.couch.add(doc, "1-a")
    await lab.outage()
    assert [a["context"]["role"] for a in lab.couch.audits] == [
        "kitchen_staff",
        "facility_staff",
    ]
    audit = lab.couch.audits[0]
    assert audit["_id"].startswith("audit:")
    assert audit["reason"] == "role_grant.expired"
    assert audit["context"] == {
        "role": "kitchen_staff",
        "expires_at": PAST,
        "actor": "edge-worker",
    }
    assert audit["target_id"] == "org.couchdb.user:vol"
    assert audit["shelter_code"] == "SH001"
    assert audit["created_by"] == "worker"
    assert audit["occurred_at"] == STAMP


async def test_a_failed_audit_keeps_the_revocation_and_the_next_accounts(lab, caplog):
    lab.couch.add(expired_user("a"), "1-a")
    lab.couch.add(expired_user("b"), "1-b")
    lab.couch.fail_audit = True
    await lab.outage()
    assert lab.couch.get("org.couchdb.user:a")["roles"] == []
    assert lab.couch.get("org.couchdb.user:b")["roles"] == []
    assert "Role grant audit not written" in caplog.text


async def test_the_normal_path_logs_no_account_name(lab, caplog):
    caplog.set_level("INFO")
    lab.couch.add(expired_user("someone@example.com"), "1-a")
    await lab.outage()
    assert "Revoked an expired grant: role=kitchen_staff" in caplog.text
    assert "edge-grant-sweep" in {r.name for r in caplog.records}
    ours = [r.getMessage() for r in caplog.records if r.name == "edge-grant-sweep"]
    assert not any("someone" in message for message in ours)
