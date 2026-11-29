---
id: draft-centralized-requirement-groups
title: Food Sphere requirement groups — central atomic configuration
status: proposed
date: 2026-11-29
updated: 2026-11-29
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

1. Freeze requirement-group edits.
2. Deploy both write guards (`pnpm sync:central --write --confirm`, then `pnpm redeploy:access --write --confirm`).
3. Run `pnpm migrate:requirement-groups` and resolve any malformed data or active item-map conflicts it reports.
4. Run `pnpm migrate:requirement-groups --write --confirm` once, then deploy the BFF and client.
5. Verify every shelter’s effective configuration and legacy write rejection before resuming edits.

The migration refuses to overwrite an existing singleton and does not delete source documents. Fresh master seeding creates the singleton only when catalog has no legacy requirement groups and no shelter database exists; otherwise run the migration first.
