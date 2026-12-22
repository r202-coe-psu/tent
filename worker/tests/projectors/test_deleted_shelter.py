"""CR-277 FR-5: a deleted shelter (soft delete or hard-delete tombstone) leaves the public plane."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from worker.projectors.shelter import (
    RetentionPhase,
    classify_registry_shelter,
    is_shelter_deleted,
    project_shelter,
)

NOW = datetime(2026, 12, 14, tzinfo=UTC)
DELETED_AT = "2026-12-14T03:00:00.000Z"


def _doc(**overrides):
    doc = {
        "_id": "shelter:01J",
        "type": "shelter",
        "code": "SH009",
        "name": "ศูนย์ทดสอบ",
        "operation_status": "active",
        "zones": [],
    }
    doc.update(overrides)
    return doc


def _phase(doc):
    return classify_registry_shelter(doc, retention_months=3, now=NOW)


def test_is_shelter_deleted():
    assert is_shelter_deleted(_doc(deleted_at=DELETED_AT))
    assert is_shelter_deleted({"hard_deleted_at": DELETED_AT})
    assert not is_shelter_deleted(_doc())
    assert not is_shelter_deleted(_doc(deleted_at=None))
    assert not is_shelter_deleted(_doc(deleted_at=""))
    # cancelled is its own rule — not "deleted"
    assert not is_shelter_deleted(_doc(operation_status="cancelled"))


@pytest.mark.parametrize("status", ["active", "standby", "full_capacity", "closed"])
def test_soft_deleted_shelter_is_hidden_whatever_its_status(status):
    phase = _phase(_doc(operation_status=status, deleted_at=DELETED_AT))
    assert phase is RetentionPhase.HIDDEN
    assert not phase.is_listened
    assert not phase.is_bootstrapped


def test_deleted_external_shelter_is_hidden_not_external():
    doc = _doc(operation_status="unknown", is_external=True, deleted_at=DELETED_AT)
    assert _phase(doc) is RetentionPhase.HIDDEN


def test_restore_classifies_by_the_previous_status_again():
    assert _phase(_doc(deleted_at=None, deleted_by=None)) is RetentionPhase.OPEN
    closed = _doc(
        operation_status="closed", closed_at="2026-12-01T00:00:00Z", deleted_at=None
    )
    assert _phase(closed) is RetentionPhase.CLOSED_WITHIN_RETENTION


def test_project_soft_deleted_shelter_deletes_by_code():
    """The `_id` lets the processor purge persons / occupants / needs / stocks / jobs."""
    action, payload = project_shelter(_doc(deleted_at=DELETED_AT, deleted_by="sa01"))
    assert action == "delete"
    assert payload == {"_id": "SH009"}


def test_project_tombstone_deletes_by_code():
    tombstone = {
        "_id": "shelter:01J",
        "type": "shelter",
        "code": "SH009",
        "name": "ศูนย์ทดสอบ",
        "deleted_at": DELETED_AT,
        "deleted_by": "sa01",
        "hard_deleted_at": "2026-12-15T00:00:00.000Z",
        "hard_deleted_by": "sa01",
        "schema_v": 13,
    }
    assert project_shelter(tombstone) == ("delete", {"_id": "SH009"})
    assert _phase(tombstone) is RetentionPhase.HIDDEN


def test_project_restored_shelter_upserts():
    action, payload = project_shelter(_doc(deleted_at=None, deleted_by=None))
    assert action == "upsert"
    assert payload is not None and payload["_id"] == "SH009"
