---
id: draft-centralized-requirement-groups
title: Food Sphere requirement groups — central atomic configuration
status: proposed
date: 2026-11-29
updated: 2026-12-03
requested_by: project owner, PR #1600 implementation
layer: volatile
affects:
  - docs/data/schema.md §4.7, §5.0, §7, §8
  - docs/data/data-model.md central_ops
  - storage location and write policy for requirement_group
  - frontend/src/lib/features/sop-ratios
why: baseline and shelter override writes can race across two CouchDB databases; one central revision must serialize updates and validate uniqueness against every effective shelter configuration.
migration: freeze edits, deploy legacy write guards, run the migration dry-run and then --write --confirm; retain old records read-only. If central is unavailable, return 503 for writes and show only already-loaded query cache with a stale notice.
---

# Food Sphere requirement groups — central atomic configuration

## Change

- Store the global baseline and all shelter overrides in `central_ops/requirement_group_configuration:central`.
- Read and write through `/api/v1/sop-ratios/requirement-groups`. The BFF enforces session, shelter scope, and capability. SA can change the baseline and any shelter override; shelter managers and warehouse staff can change overrides only for their own shelter.
- Use the singleton CouchDB `_rev` as the compare-and-set boundary. On a revision conflict, reload, validate item-map uniqueness in the baseline and each effective shelter configuration, and retry up to three times.
- Keep legacy catalog and shelter documents for historical/reference continuity, but block session and replication writes. Application code no longer reads or writes them.
- When central is unavailable, suspend requirement-group edits. A page that already has query data may continue showing it with a stale notice; no write queue or edge fallback is used.

## Cutover

Order verified on a throwaway CouchDB 3.5 seeded with the previous code (5 legacy groups, 4 shelters). The dry-run is read-only and needs no
guard, so it runs **first**: once the guards are live, even a system admin session gets 403 on a legacy group
(`requirement_group is managed through the central service`), so duplicates can then only be fixed with admin credentials.

1. Freeze requirement-group editing (operational; staff are told not to edit groups).
2. With the old app still serving, run `pnpm migrate:requirement-groups` (dry-run). It reports one conflict per run: fix each through the existing
   UI (**controlled remediation**, allowed only in this step), re-run until it prints `validated … DRY RUN`.
3. Back up (see Backup).
4. Deploy both write guards: `pnpm sync:central --write --confirm`, then `pnpm redeploy:access --write --confirm`.
   **Gate:** a throwaway session user writing a legacy `requirement_group` in `catalog` and in one `shelter_*` must get 403.
5. Re-run the dry-run (it must be clean; a conflict here means a write slipped in before the guards, fix with admin credentials and re-run).
6. `pnpm migrate:requirement-groups --write --confirm` once. The central document is created with a plain `PUT`: a second run or a concurrent
   creation is refused (409 / "already exists").
7. Verify (see Verification), then deploy the BFF and client. The new app must not run before step 6: without the document every read and write returns 503.
8. Resume edits.

**Concurrent writes:** the freeze is not enforced by the script. What prevents a late legacy write between validation and creation is the guards
from step 4 (403 for every session and replication user); the script does not check that they are live, so the step 4 gate is mandatory.
After step 6 the single central revision serializes every write (compare-and-set, see Change).

**Abort and do not continue when:** the dry-run is not clean; the backup is missing; the step 4 gate does not return 403 for both databases;
the script reports "central configuration already exists" (someone already migrated: inspect, do not overwrite); a shelter database has no
registry entry; any request returns 5xx (the single `PUT` either lands whole or not at all, so re-check the document before retrying).

## Backup, verification and rollback

**Backup (before step 4):** export every legacy `requirement_group` document from `catalog` and every `shelter_*` (`_find` on `type`), and save the current
`_design/access` of `catalog` and each `shelter_*`. There is nothing to back up in `central_ops` before step 6.
**Restore:** `PUT` each exported document back **without `_rev`** (CouchDB re-creates it over its tombstone; sending the tombstone's `_rev` returns 409); restore a design document by `PUT` with its current `_rev`.
Drill result: a deleted baseline group and a deleted override were restored this way and every legacy document matched the export (ignoring `_rev`).

**Verification after step 6 (release gate):** the central document exists; for every shelter and for the baseline, the effective configuration served by the
new API (`GET …/requirement-groups[?shelterCode=]`) equals the legacy effective configuration (baseline overlaid by the shelter's legacy documents by `_id`, an
inactive override still overriding): zero missing groups, zero unexpected groups, zero field mismatches, comparing every field except the technical metadata
`_rev`, `schema_v`, `created_at`, `updated_at`, `created_by`, `updated_by`, with quantities compared by decimal value and an absent `status` read as `active`.
Legacy documents must be unchanged (same `_rev`) and a session write to one must still be refused.

**Rollback boundary:**
- before step 6: restore the saved `_design/access` documents. Legacy data was never changed; the old app keeps working. (Drilled: after the restore a valid legacy write by an SA session and by an SM session succeeds again.)
- after step 6, before the new app is deployed: export, then delete the central document, and restore the saved `_design/access`. Nothing else wrote to it. (Drilled: legacy documents identical to before the migration, including `_rev`; the new API answers 503 while the document is absent.)
- after the new app is deployed: roll forward. Legacy documents do not contain edits made after cutover, so a rollback loses them unless the central document is exported and re-applied by hand. `audit_log` events are append-only and stay.

## Release gates

Each gate is mandatory; the operator records the evidence in the rollout ticket. No gate is waived by the next one passing.

| Gate | Passes when | Evidence to record |
| --- | --- | --- |
| G1 dry-run clean | `pnpm migrate:requirement-groups` (read-only) prints `validated N baseline group(s), M shelter(s), K override(s)` and `DRY RUN`, with no conflict or schema error | the full output and its time, before and after the guards (steps 2 and 5) |
| G2 backup restorable | the export of every legacy `requirement_group` and of every `_design/access` exists, and one deleted document was restored on a disposable database by `PUT` without `_rev` and matched the export (ignoring `_rev`) | export file names, document counts, `sha256` of each file, result of the restore drill |
| G3 guards live (**Guard Option A**) | (a) `pnpm redeploy:access --write --confirm` reports `failed=0`; (b) a throwaway SA session and a throwaway SM session writing a **fully valid** legacy `requirement_group` into `catalog` and into one `shelter_*` both get HTTP 403 with `requirement_group is managed through the central service`; (c) the `_design/access` of `catalog` and of every `shelter_*` contains that message | the status and message of both writes; the list of databases checked for (c) |
| G4 semantic equivalence | after `--write`, for the baseline and for every shelter, the effective configuration served from the central document equals the legacy one: zero missing groups, zero unexpected groups, zero field mismatches (technical metadata `_rev`, `schema_v`, `created_at`, `updated_at`, `created_by`, `updated_by` excluded; quantities compared by decimal value; absent `status` read as `active`); legacy documents unchanged (same `_rev` as the snapshot taken before `--write`) | the comparison output, the central `_rev`, the `sha256` of the effective configuration, the snapshot file |

A fully valid throwaway document is required in G3(b): a document that the previous rules would also refuse (missing fields, wrong `created_by`) returns 403 without the guard and makes the gate pass for the wrong reason.

The reproducible comparison for G4 is delivered by its own Change Record and pull request (`pnpm verify:requirement-groups`, with unit tests). The rollout does not start until that tool is in the repository.

The automated guard precheck in the migration script (the script refuses `--write` when a guard is not live) is a separate Change Record and pull request; it is an enhancement and not a prerequisite of this change. Until then G3 is performed by the operator.

The migration refuses to overwrite an existing singleton and does not delete source documents. Fresh master seeding creates the singleton only when catalog has no legacy requirement groups and no shelter database exists; otherwise run the migration first.
