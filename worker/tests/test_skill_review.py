"""Pending review entries of controlled skills (CR-281 part E)."""

from copy import deepcopy
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from worker.couch.processor import process_change
from worker.skill_review import (
    BATCH,
    Skill,
    remove_uncontrolled_reviews,
    split_controlled,
    with_pending_reviews,
)

PENDING = {"status": "pending"}
VERIFIED = {"status": "verified"}
REJECTED = {"status": "rejected"}


def _item(code: str, category: str, **extra: Any) -> dict[str, Any]:
    return {
        "code": code,
        "label_th": f"{code} ไทย",
        "label_en": f"{code} EN",
        "status": "active",
        "category": category,
        **extra,
    }


CONTROLLED, _ = split_controlled(
    {
        "items": [
            _item("medical", "controlled"),
            _item("nursing", "CONTROLLED"),
            _item("cooking", "operational"),
            _item("old", "controlled", status="inactive"),
        ]
    },
    None,
)


# The same table as frontend/src/lib/features/volunteers/domain/skill-review.test.ts.
@pytest.mark.parametrize(
    ("skills", "records", "expected"),
    [
        (["medical", "cooking"], {}, {"medical": PENDING}),
        (["medical"], None, {"medical": PENDING}),
        (["medical"], {"medical": VERIFIED}, {"medical": VERIFIED}),
        (["medical"], {"medical": REJECTED}, {"medical": REJECTED}),
        (["medical"], {"medical": PENDING}, {"medical": PENDING}),
        (["Medical"], {"medical": PENDING}, {"medical": PENDING}),
        (["medical ไทย"], {}, {"medical ไทย": PENDING}),
        (["medical ไทย"], {"medical": VERIFIED}, {"medical": VERIFIED}),
        (["old"], {}, {}),
        (["medical", " medical "], {}, {"medical": PENDING}),
    ],
)
def test_with_pending_reviews(skills, records, expected):
    assert with_pending_reviews(skills, records, CONTROLLED) == expected


def test_a_skill_the_shelter_switched_off_is_not_controlled_there():
    controlled, others = split_controlled(
        {"items": [_item("medical", "controlled")]},
        {"items": [_item("LOCAL", "controlled")], "disabled_global_codes": ["medical"]},
    )
    assert [s.code for s in controlled] == ["LOCAL"]
    assert others == [Skill("medical", ("medical", "medical ไทย", "medical EN"))]


class FakeCouch:
    """Just enough CouchDB: ``_rev`` checks and the one selector the cleanup sends."""

    def __init__(self, databases: dict[str, list[dict[str, Any]]]) -> None:
        self.dbs = {
            name: {d["_id"]: {"_rev": "1", **d} for d in docs}
            for name, docs in databases.items()
        }
        self.finds: list[tuple[str, int]] = []
        self.batches: list[list[dict[str, Any]]] = []
        self.refuse: dict[str, str] = {}

    async def get_doc(self, database: str, doc_id: str):
        return deepcopy(self.dbs.get(database, {}).get(doc_id))

    async def database_missing(self, database: str) -> bool:
        return database not in self.dbs

    async def database_exists(self, database: str) -> bool:
        return database in self.dbs

    async def iter_all_docs(self, database: str, *, prefix: str | None = None):
        for doc_id, doc in self.dbs[database].items():
            if doc_id.startswith(prefix or ""):
                yield doc

    async def find(self, database: str, selector: dict[str, Any], *, limit: int = 25):
        self.finds.append((database, limit))
        assert selector["type"] == "volunteer"
        keys = [
            next(iter(branch)).split(".", 1)[1].rsplit(".", 1)[0]
            for branch in selector["$or"]
        ]
        skipped = selector.get("_id", {}).get("$nin", [])
        return [
            deepcopy(doc)
            for doc in self.dbs[database].values()
            if doc.get("type") == "volunteer"
            and doc["_id"] not in skipped
            and any(
                doc.get("skill_verifications", {}).get(k, {}).get("status") == "pending"
                for k in keys
            )
        ][:limit]

    async def bulk_docs(self, database: str, docs: list[dict[str, Any]]):
        self.batches.append(docs)
        rows = []
        for doc in docs:
            stored = self.dbs[database].get(doc["_id"])
            if doc["_id"] in self.refuse:
                rows.append({"id": doc["_id"], "error": self.refuse[doc["_id"]]})
            elif stored and stored["_rev"] != doc.get("_rev"):
                rows.append({"id": doc["_id"], "error": "conflict"})
            else:
                rev = str(int(stored["_rev"]) + 1) if stored else "1"
                self.dbs[database][doc["_id"]] = {**doc, "_rev": rev}
                rows.append({"id": doc["_id"], "rev": rev})
        return rows

    def of_type(self, database: str, doc_type: str) -> list[dict[str, Any]]:
        return [d for d in self.dbs[database].values() if d.get("type") == doc_type]


def _volunteer(n: int | str, records: dict[str, Any]) -> dict[str, Any]:
    return {
        "_id": f"volunteer:{n}",
        "type": "volunteer",
        "first_name": "สมชาย",
        "created_at": "2026-12-01T00:00:00Z",
        "skills": list(records),
        "skill_verifications": records,
    }


def _shelter(code: str) -> dict[str, Any]:
    return {"_id": f"shelter:{code}", "type": "shelter", "code": code}


def _catalog(*items: dict[str, Any], shelter: str | None = None, **extra: Any):
    suffix = f":{shelter}" if shelter else ""
    return {
        "_id": f"master_data:volunteer_skills{suffix}",
        "type": "master_data",
        "master_type": "volunteer_skills",
        "items": list(items),
        **({"shelter_code": shelter} if shelter else {}),
        **extra,
    }


@pytest.mark.asyncio
async def test_a_skill_no_longer_controlled_loses_only_its_pending_entries():
    couch = FakeCouch(
        {
            "registry": [
                _shelter("SH001"),
                _shelter("SH002"),
                _shelter("SH009"),  # listed, but its database does not exist
                _catalog(
                    _item("medical", "operational"), _item("nursing", "controlled")
                ),
            ],
            "shelter_sh001": [
                _volunteer(1, {"medical": PENDING, "nursing": PENDING}),
                _volunteer(2, {"medical": VERIFIED}),
                _volunteer(3, {"medical": REJECTED}),
                _volunteer(4, {"medical ไทย": PENDING}),
            ],
            "shelter_sh002": [_volunteer(5, {"medical": PENDING})],
        }
    )

    assert (
        await remove_uncontrolled_reviews(couch, shelter_code=None, previous=None) == 3
    )

    sh001 = couch.dbs["shelter_sh001"]
    assert sh001["volunteer:1"]["skill_verifications"] == {"nursing": PENDING}
    assert sh001["volunteer:1"]["skills"] == ["medical", "nursing"]
    assert sh001["volunteer:2"]["skill_verifications"] == {"medical": VERIFIED}
    assert sh001["volunteer:3"]["skill_verifications"] == {"medical": REJECTED}
    assert sh001["volunteer:4"]["skill_verifications"] == {}
    audits = couch.of_type("shelter_sh001", "audit")
    assert {a["target_id"] for a in audits} == {"volunteer:1", "volunteer:4"}
    for audit in audits:
        assert audit["reason"] == "skill_review.removed"
        assert audit["context"] == {"skill_codes": ["medical"], "actor": "worker"}
        assert "สมชาย" not in str(audit)
    assert len(couch.of_type("shelter_sh002", "audit")) == 1

    # Replayed by the feed: nothing changes and no second audit is written.
    batches = len(couch.batches)
    assert (
        await remove_uncontrolled_reviews(couch, shelter_code=None, previous=None) == 0
    )
    assert len(couch.batches) == batches


@pytest.mark.asyncio
async def test_a_deleted_skill_is_known_from_the_previous_projection():
    couch = FakeCouch(
        {
            "registry": [_shelter("SH001"), _catalog(_item("cooking", "operational"))],
            "shelter_sh001": [
                _volunteer(1, {"medical": PENDING}),
                _volunteer(2, {"medical ไทย": PENDING}),
            ],
        }
    )
    previous = {
        "controlled_codes": ["medical"],
        "skills": [{"code": "medical", "label_th": "medical ไทย"}],
    }

    assert (
        await remove_uncontrolled_reviews(couch, shelter_code=None, previous=previous)
        == 2
    )


@pytest.mark.asyncio
async def test_a_shelters_own_catalog_touches_that_shelter_only():
    couch = FakeCouch(
        {
            "registry": [
                _shelter("SH001"),
                _shelter("SH002"),
                _catalog(_item("medical", "controlled")),
                _catalog(shelter="SH001", disabled_global_codes=["medical"]),
            ],
            "shelter_sh001": [_volunteer(1, {"medical": PENDING})],
            "shelter_sh002": [_volunteer(2, {"medical": PENDING})],
        }
    )

    assert (
        await remove_uncontrolled_reviews(couch, shelter_code="SH001", previous=None)
        == 1
    )
    assert (
        couch.dbs["shelter_sh002"]["volunteer:2"]["skill_verifications"]["medical"]
        == PENDING
    )
    assert {db for db, _ in couch.finds} == {"shelter_sh001"}


@pytest.mark.asyncio
async def test_works_in_batches_and_gives_up_on_a_document_that_is_refused():
    couch = FakeCouch(
        {
            "registry": [_shelter("SH001"), _catalog(_item("medical", "operational"))],
            "shelter_sh001": [
                _volunteer(f"{n:03}", {"medical": PENDING}) for n in range(120)
            ],
        }
    )
    couch.refuse["volunteer:000"] = "forbidden"

    assert (
        await remove_uncontrolled_reviews(couch, shelter_code="SH001", previous=None)
        == 119
    )
    assert max(len(batch) for batch in couch.batches) <= BATCH
    assert {limit for _, limit in couch.finds} == {BATCH}
    audits = couch.of_type("shelter_sh001", "audit")
    assert len(audits) == 119
    assert "volunteer:000" not in {a["target_id"] for a in audits}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("change", "action"),
    [
        ({"doc": _catalog(_item("medical", "operational"), shelter="SH001")}, "upsert"),
        ({"id": "master_data:volunteer_skills:SH001", "deleted": True}, "delete"),
    ],
)
async def test_the_registry_feed_cleans_up_before_it_replaces_the_projection(
    change, action
):
    order: list[str] = []
    couch = AsyncMock()

    async def clean(_couch, *, shelter_code, previous):
        order.append(f"clean {shelter_code} {previous['controlled_codes']}")

    async def config(applied, _payload):
        order.append(applied)

    with (
        patch("worker.couch.processor.save_checkpoint", new_callable=AsyncMock) as save,
        patch(
            "worker.mongo.config.read_config",
            new=AsyncMock(return_value={"controlled_codes": ["medical"]}),
        ),
        patch("worker.mongo.config.apply_config", new=config),
        patch("worker.skill_review.remove_uncontrolled_reviews", new=clean),
    ):
        await process_change(couch, "registry", {"seq": "9-a", **change})

    assert order == ["clean SH001 ['medical']", action]
    save.assert_awaited_once_with("registry", "9-a")


@pytest.mark.asyncio
async def test_a_failed_cleanup_leaves_the_change_to_be_replayed():
    with (
        patch("worker.couch.processor.save_checkpoint", new_callable=AsyncMock) as save,
        patch("worker.mongo.config.read_config", new=AsyncMock(return_value=None)),
        patch("worker.mongo.config.apply_config", new_callable=AsyncMock) as apply,
        patch(
            "worker.skill_review.remove_uncontrolled_reviews",
            new=AsyncMock(side_effect=ConnectionError("down")),
        ),
        pytest.raises(ConnectionError),
    ):
        await process_change(AsyncMock(), "registry", {"seq": "9-a", "doc": _catalog()})
    apply.assert_not_awaited()
    save.assert_not_awaited()
