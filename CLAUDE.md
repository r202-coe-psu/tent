# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture migration in progress — read before writing code

Branch `refactor/architecture` is moving every database access behind FastAPI. Plan:
`docs/plans/fastapi-gateway/README.md` · rules (FR-1..27):
`docs/changes/draft-fastapi-gateway-architecture.md` · current step: **A** (`01-gateway.md`).

| | Staff path | Node holds CouchDB credentials |
| --- | --- | --- |
| **Works today** | browser → Node `/api/couch` (forwards only) → FastAPI `staff` → CouchDB; some features → Node `/api/*` → CouchDB | yes |
| **Target — not built yet** | the same path for everything, with task endpoints under `/api/v1/` | no |

Public target: browser → Node → FastAPI `public` → MongoDB. Part of the public routes already work
this way; the rest still use CouchDB credentials in Node.

**Step A is built** (the host nginx of staging and production is still to change, see below).
FastAPI starts as one of two roles (`API_ROLE`, `DEPLOY_PROFILE`, `MODULES_OFF`), and compose runs
the second one as `fastapi-staff` (`backend/scripts/run-dev-staff` on :9002). Every module with a
`router.py` must be listed in `backend/apiapp/core/modules.py` or FastAPI does not start. Role
`staff` serves `/v1/health` and `/api/couch`, the CouchDB gateway: it forwards only the requests in
`backend/apiapp/modules/couch_gateway/allowlist.py`, with the user's `AuthSession` cookie and the
client's IP (CouchDB locks accounts per user + IP). Node serves `/api/couch` too: `hooks.server.ts`
forwards the groups that `MODULE_ROUTES` sets to `fastapi` (`frontend/src/lib/server/gateway/`), and
the others stay on their Node route. `couch` is `fastapi` by default, so **staff login needs FastAPI
`staff` running**. To go back, set `MODULE_ROUTES=couch=legacy,incidents=legacy`:
`routes/api/couch/[...path]` then sends it straight to CouchDB with the same allowlist. A new kind
of CouchDB request from the browser needs a row in both allowlists (`allowlist.py`,
`gateway/couch-allowlist.ts`) and in `backend/tests/fixtures/couch_gateway_cases.json`.

`GET /api/v1/modules` (role `staff`, needs a session; Node only forwards it) says which modules this
deployment offers, by `DEPLOY_PROFILE` and `MODULES_OFF`. The web app hides the `/portal` and
back-office menu entries of a module that is off, and its pages show "ไม่เปิดใช้ที่เครื่องนี้". The
page → module map is `MODULE_OF_PAGE` in `frontend/src/lib/features/deploy-modules/`. It is display
only: without an answer everything is shown, and FastAPI is what refuses. The `/system-management`
menu does not read it yet.

Node reads `DEPLOY_PROFILE` too: `isEdgeMode()` is true for `DEPLOY_PROFILE=edge` or `EDGE_MODE=true`,
and a built server does not start when `DEPLOY_PROFILE` is empty (unless `EDGE_MODE=true`) or unknown.
An edge refuses the work of central before any Node route runs: the routes are listed in
`frontend/src/lib/server/gateway/central-only.ts`, the pages in `CENTRAL_ONLY_PAGES` of
`deploy-modules`. A new route or page that writes `registry`, `catalog`, `central_ops` or
`printing_*` needs a row there.

`vite preview` has no `event.platform.req`; `E2E_SERVER=node pnpm test:e2e` tests the real server.

The web app uses `/api/couch` (`PUBLIC_COUCH_PROXY`). Both nginx files send `/couch/` there too, for
tabs opened before the switch. Staging and production run a host nginx that is not in this repo:
until devops changes it (`docs/couchdb-replication/SETUP-CENTRAL.md` step 6), `/couch/` there still
reaches CouchDB directly, `_utils` included.

`incidents` is the pilot for the other features: `/api/v1/incidents` on role `staff`
(`backend/apiapp/modules/incidents/`) reads and writes CouchDB with the user's own session. The web
app asks `GET /api/v1/modules` which path each group takes (`routeOfGroup`) and picks the adapter.
`incidents` is `fastapi` by default; `MODULE_ROUTES=incidents=legacy` goes back to writing through
`/api/couch`, and so does the web app when it cannot read `/api/v1/modules`. While the group is on
`fastapi`, `/api/couch` refuses writes of its documents (`403 moved_to_api`): a group that moves adds
its types to `doc_types` (`core/modules.py`) and `GROUP_DOC_TYPES` (`gateway/module-routes.ts`).
Copy this module for the next feature; the steps are in the `1.7` notes of `01-gateway.md`.

**Not built yet:** every module except `health`, `couch_gateway`, `module_status` and `incidents` is
`public` and answers `403 MODULE_DISABLED` on role `staff`. Most staff features (people, stock, …)
have no module, so nothing can turn them off. Reading incidents through `/api/couch` is still open to
everyone of the shelter. Do not call these as if they worked.
The rest of this file describes today unless it says "target".

**Rules for new code** (they beat any skill that still teaches `couch-admin.ts`; those skills are
fixed in plan item 4.5):

- New Node routes (`frontend/src/routes/api/**`) only forward to FastAPI: no business rules, no
  database access. Only exception: the temporary `legacy` route of plan item 1.4, which forwards to
  CouchDB with the user's own cookie.
- Do not add code that uses the CouchDB admin credential (`couch-admin.ts`, `adminRaw`,
  `COUCHDB_ADMIN_URL`) in `frontend/src/lib/server`, `frontend/src/routes/api` or any other Node
  code. Work that needs it belongs in FastAPI `staff`; until that exists, stop and ask.
- Browser code reaches CouchDB only through `$lib/db/`, so the path can be switched in one place.
- New FastAPI endpoints for the web app go under `/api/v1/` and are named after the task, not the
  document. `/api/couch` is temporary and is deleted in the last step: no new feature may use it.
- FastAPI `staff` runs more than one worker: keep no state in process memory.
- Existing code stays, and may be fixed, until the plan migrates its group.

## Project State

This repo (`tent`, app title **"CouchDB Lab"**) is a **remote-first CouchDB** staff app plus a
**public plane** (MongoDB projections + FastAPI). The frontend lives under `frontend/src/` with a
layered feature set (`login`, `me`, `users`, `people`, `operations`, `public-portal`, …), a
`$lib/db/` CouchDB layer, and Node `/api/*` BFF routes. Quarantined template demos sit under
repo-root `demo/` (see `demo/README.md`).

**Two data planes (today):**

| Plane | Who | Path | Store |
| --- | --- | --- | --- |
| Staff (sync) | logged-in UI | Node `/api/couch` → FastAPI `staff` → CouchDB | CouchDB SoR |
| Public | anonymous SPA `/` (`/shelters`, …) | Node `/api/public/v1/*` → FastAPI `/public/v1/*` | MongoDB `public_*` (via sync worker) |

Staff CouchDB is reached with cookie `_session` through Node and FastAPI `staff` (`PUBLIC_COUCH_PROXY=/api/couch`).
Public FastAPI is reached from the SPA only via **SvelteKit BFF** `/api/public/v1/*`
(Bearer `EXTERNAL_API_SECRET`; CR-063). External agencies use `/external/v1/*` + managed
`X-API-Key`. FastAPI route paths remain `/public/v1/*` on the service itself.

> **Stale docs — ignore where they disagree:** `frontend/agent-role.md` (and `AGENTS.md`) still
> describe the original template (JWT + flat `api.ts`/`queries.ts`). The binding specs are
> **`frontend/CONTRIBUTING.md`** and **`frontend/CONVENTIONS.md`** — plus the actual `src/` tree.
> **`openapi-fetch` is used for the public plane** (`$lib/api/public-client.ts`); it is **not**
> used for staff CouchDB CRUD. When anything here is thinner than those two docs, **they win.**

Data model / domain specs live in `docs/data/` (`data-model.md`, `schema.md`, `api-contract.md`,
`couchdb-mongodb-sync.md`) and `docs/features/`.

## Change Management — track every spec change, ask first

This is a **research project**: requirements are still being gathered while build is already
underway, so spec/docs **will keep changing** throughout. Change is the normal flow, not an
exception — but it must be **tracked strictly**. The binding policy is **`docs/change-management.md`**;
the change log lives in **`docs/changes/`**.

- **Never edit spec/docs silently.** Any change in the categories listed in
  `docs/change-management.md` §2 (a `docs/data/schema.md` field, a business rule/enum/invariant,
  a `docs/task-breakdown/` or `docs/prd/` scope/gate, a role/permission, a `schema_v` bump) needs
  a **Change Record** in `docs/changes/`.
- **Before recording or making any such change, STOP and ask the project owner how to track it**
  — CR file vs Notion vs a `decision sync` frontmatter note, and at what level of detail. There is
  **no default**; do not guess the tracking method. (Trivial typo/format/link fixes are exempt.)
- When you do change a doc, update its `updated:` frontmatter date, and bump `schema_v` + write a
  migration note when a persisted doc shape changes.
- Distinguish **stable core** (envelope, auth, sync, layer boundaries — overlaps the "do not bypass"
  rules below) from **volatile spec** (fields, rules, copy). Stable-core changes need review first.

## Commands

### Frontend (`frontend/`)

Package manager is **pnpm only** (lockfile `pnpm-lock.yaml`; enforced via corepack in the
Dockerfile). Don't add npm/yarn lockfiles.

| Task | Command |
| --- | --- |
| Dev server (binds `0.0.0.0`, port 5173) | `pnpm dev` |
| Type-check | `pnpm check` |
| Lint + format check | `pnpm lint` |
| Auto-format | `pnpm format` |
| Unit tests (once / watch) | `pnpm test` / `pnpm test:watch` |
| E2E (Playwright) | `pnpm test:e2e` |
| Regenerate OpenAPI types from FastAPI | `pnpm openapi:update` (backend must be on `:9000`) |

**Definition of done (see CONTRIBUTING.md §2):**

- **Lint and unit tests are enforced by Lefthook** — pre-commit runs Prettier + ESLint on staged
  files. **Before a push, commit, then run `pnpm verify` at the repo root** (minutes: run it in the
  background and do not edit files meanwhile). It runs pytest for backend/worker and
  `pnpm test:changed` for the frontend, each only when the branch's own commits since its last push
  touch that tree, and only what an earlier `pnpm verify` did not cover
  (`scripts/hooks/verify.sh`, `own-push-files.sh`; config/lockfile/setup changes re-run everything).
  The pre-push hook runs no test: it refuses code that `pnpm verify` has not passed. Do **not**
  re-run tests by hand as well; while developing run only the tests you touched
  (`pnpm vitest run <file>`).
- **Not hooked — you must ensure:** the full `pnpm test` and `pnpm check` (`svelte-check`) once
  before a PR (Jenkins runs only deploy + e2e on `staging`/`main`, never the unit suites; `pnpm verify` can miss tests that read files from disk), new domain/data
  logic ships with tests, and every `.svelte` file you touched is run through **`svelte-autofixer`**
  (Svelte MCP) until clean.

### Infra + public plane (repo root / `backend/` / `worker/`)

```
docker compose up -d          # CouchDB + MongoDB + sync worker + FastAPI :9000 + FastAPI staff :9002
# frontend/: pnpm seed        # optional — staging profile (~1k people); or pnpm seed:master for platform init only
# frontend/: pnpm db:sync     # after a seed: creates central_ops/audit_log, without them the first login stops at /consent
uv run --project worker sync-worker [--bootstrap]   # if debugging worker locally
cd backend && ./scripts/run-dev                     # FastAPI :9000, if debugging it locally
cd backend && ./scripts/run-dev-staff               # FastAPI staff :9002, same; staff login needs one of them
cd frontend && pnpm dev                             # Vite :5173 + proxies
```

Env: repo-root `.env` from `.env.example`; `frontend/.env` from `frontend/.env.example`
(needs `FASTAPI_INTERNAL_URL` + `EXTERNAL_API_SECRET`). Data persists under `deployment/`.

To seed mock data:
`docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm seed`

To unseed CouchDB:
`docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm unseed`

Full reset (Couch unseed + Mongo wipe + seed + bootstrap — stop worker first):
`docker compose -f docker-compose.yml -f docker-compose.seed.yml --profile reset run --rm reset`

### Public plane develop loop (worker ↔ backend ↔ frontend)

Full workflow: **`frontend/CONTRIBUTING.md` §4.2** + coding patterns **`frontend/CONVENTIONS.md` §12**.

1. **Change CouchDB docs / projectors** (`worker/`) → projections land in Mongo `public_*`. Bump `PROJECTION_VERSION` (`worker/src/worker/projection_version.py`) when a projector's output shape changes.
2. **Change FastAPI** (`backend/apiapp/modules/…`) — keep paths on contract
   (`/public/v1/occupants`, `/public/v1/shelters`, …); add tests under `backend/tests/`.
3. **Regenerate types** from `frontend/`: `pnpm openapi:update` → commit `fastapi.json` +
   `openapi.d.ts`.
4. **Wire UI** via BFF `/api/public/v1/*` and `$lib/features/public-portal/` barrel only —
   never raw untyped `fetch` past the BFF for routes already on FastAPI; never `serviceFetch` for public plane.
5. **The browser never reaches FastAPI directly** — it always goes through Node: do not proxy
   `/public-api` to FastAPI (CR-063), and the target staff path follows the same rule. Only external
   `/external/` may be proxied by nginx to FastAPI.

```
staff → CouchDB → worker → MongoDB → FastAPI :9000        (today)
                                      ↑
                    public SPA (/api/public/* BFF + Bearer)
                    external (/external/v1/* + X-API-Key)
```

## Architecture

**SPA/PWA on Node** — `@sveltejs/adapter-node` (`ssr = false`). The app stays a
client-rendered SPA/PWA but is served by a Node server, which also runs the `/api/*`
**server endpoints** (`+server.ts` under `src/routes/api/` — admin, register) in production;
existing ones hold the admin secret (new ones only forward) and are marked `prerender = false`.
**No server-side data loading**: no `+page.server.ts`, no `+layout.server.ts`, no server `load`.
All page data fetching is client-side via **TanStack Query** (`@tanstack/svelte-query`), wired
through `QueryClientProvider` in the root layout.

**Stack**: SvelteKit 2 + Svelte 5 (runes only) + Vite + TypeScript + Tailwind CSS v4 (no config
file — `@tailwindcss/vite`). UI is shadcn-svelte over `bits-ui` primitives in
`src/lib/components/ui/`. Forms use Superforms + Zod (`zod4Client` adapter). User feedback is
**toast only** (`svelte-sonner`) — never `console.log`.

### Remote-first data & auth — do not bypass (CONTRIBUTING.md §4)

- **The app is remote-first**: today the browser talks to CouchDB over HTTP through the same-origin
  `/api/couch` of Node (dev and deployed alike), which forwards to FastAPI `staff` with the user's
  login cookie. There is **no PouchDB** and **no local database**
  on the device.
- **Writes go to the active endpoint directly** (no local write queue, no PouchDB). Priority:
  1. **Central CouchDB** (normal; WAN reachable; via `/api/couch`)
  2. **Edge CouchDB on LAN** — fallback only when WAN/central is unreachable; edge is a
     LAN-continuity replica, NOT a normal client hub
- If the network is down, the app shows a disconnected banner — it does **not** fall back to
  reading cached data offline.
- **Auth is the CouchDB `_session` cookie** (`$lib/db/couch.ts`). Identity is stored in
  `authStore` (`src/lib/stores/auth.svelte.ts`).
- Use the guards in **`$lib/guards/auth.ts`** (`requireAuth`, `requireAdmin`, `redirectIfAuthenticated`)
  from route `+layout.ts`/`+page.ts` `load` functions. Don't roll your own redirect logic.
- **Admin credentials (`COUCHDB_ADMIN_URL`) are server-only and closed to new code.** Existing Node
  code (`src/routes/api/**`, `$lib/server/`) keeps using them until its group is migrated; do not add
  more. Those API routes run on the Node server in **both dev and production**. Never import server
  code into client bundles; never put credentials behind a `PUBLIC_` env var.
- Keep CouchDB same-origin (`PUBLIC_COUCH_PROXY=/api/couch`, served by Node) so the session cookie is
  first-party — don't hardcode absolute CouchDB URLs in feature code.
- **Public plane** reads Mongo via FastAPI — use `$lib/api/public-client.ts` +
  `features/public-portal` (CONTRIBUTING.md §4.2). Do not hit CouchDB admin from public UI.

### Feature-sliced layering (lint-enforced)

Features live under `src/lib/features/<name>/`, split into four layers with a strict dependency
direction **`ui → application → data → domain`**:

```
features/<name>/
  domain/       pure entities, Zod schemas, factories, invariants, type guards — no I/O, no Svelte, no PouchDB
  data/         repository INTERFACE + concrete remote endpoint adapter (*.remote.ts) + seed/admin helpers
  application/  TanStack Query hooks (createQuery/createMutation) (depends on the repo interface)
  ui/           feature-specific .svelte components
  index.ts      the public barrel — the ONLY entry point other code may import
```

- **Cross-feature & route code may import a feature only through its barrel** `$lib/features/<name>`.
  Reaching into `…/domain/*`, `…/data/*`, `…/application/*`, `…/ui/*` from outside is an ESLint error
  (`no-restricted-imports`). A feature may import its own internals freely.
- Add a new public export by **widening `index.ts`**, not by importing an inner module elsewhere.
- When adding a feature, mirror an existing one. The quarantined **`demo/lib/features/shelter`**
  remains the most complete layered reference (multi-database variant) — read it as a pattern, but
  don't import from it or treat its demo authz/seed as prod. Protected pages go in
  `src/routes/(protected)/<feature>/+page.svelte`.
- For all naming/structure/coding details (file naming, types-vs-interface, guard style, doc `_id`
  patterns, query-key factories, test conventions) follow **`frontend/CONVENTIONS.md`** verbatim.
- `src/lib/components/ui/**` is vendored/generated shadcn-svelte and lint-excluded — don't hand-edit;
  add components via the shadcn-svelte workflow.

## Svelte 5 Conventions

Runes mode only — no Svelte 4 syntax. `$state`/`$derived`/`$props`/`onclick`, snippets +
`{@render}` instead of slots, `<X>` instead of `<svelte:component>`, `{@attach}` instead of `use:`.
Use a class with `$state` fields for shared state, not Svelte stores. Prefer `$state.raw` for large
API objects; derive with `$derived` (never compute in `$effect`); always key `{#each}` blocks (never
by index); use `createContext` for type-safe context.

The Svelte MCP server (`mcp.svelte.dev`) is configured — use `list-sections` then `get-documentation`
for SvelteKit/Svelte topics before answering, and `svelte-autofixer` to validate every `.svelte`
file before delivering it.

## Formatting

Prettier: tabs, single quotes, no trailing comma, printWidth 100, with the svelte and tailwindcss
plugins. `pnpm lint` checks Prettier + ESLint; `pnpm format` rewrites.

## Commits & PRs

- **No Bypass Rule:** **Never commit or push with `--no-verify` or `LEFTHOOK=0`** (ห้าม commit/push แบบ no-verify โดยเด็ดขาด). All pre-commit and pre-push quality gates must run and pass cleanly. If checks fail, fix the root cause.
- Conventional Commits (`<type>(<scope>): <imperative summary>`, ≤72 chars, lowercase after colon).
- Branch off `main` — don't commit straight to it. One PR = one feature/concern; respect layer
  boundaries (domain + UI in the same feature is fine; reaching across feature barrels to make
  something work is not). PR description says what changed and how it was verified. See
  `frontend/CONVENTIONS.md` §1 and `frontend/CONTRIBUTING.md` §8.

## Agent skills

### Issue tracker

GitHub Issues ใน repo นี้ (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
