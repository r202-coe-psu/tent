---
title: Contributing — frontend
status: active
created: 2026-06-10
updated: 2027-01-01
note: decision sync 2026-10-10 — §4 session expiry — 401 = session expired → `needsReauth` + global non-dismissable login modal; 403 or BFF 401 → `needsReauth` only when `GET /_session` confirms anonymous, otherwise treat as permission denied (no modal); network errors = offline banner only (replaces "on 401/403 set needsReauth")
---

# Contributing

Working agreement for the **`frontend`** package (the SvelteKit frontend of _tent / CouchDB Lab_).
Read this before opening a PR. It captures the conventions the codebase already enforces — most
are checked by ESLint, tests, and the **Lefthook pre-commit/pre-push hooks** (§1),
so "the hooks are green" and "this doc is honored" should mean the same thing for lint and unit
tests. `pnpm check` (`svelte-check`) is a manual step before a PR.

> The stale `agent-role.md` still describes the original sveltekitten template (JWT auth, flat
> `api.ts`/`queries.ts` features). **This document and the actual `src/` tree win** where they
> disagree: staff data is remote-first CouchDB; the **public plane** uses FastAPI +
> `openapi-fetch` (see §4.2) — that is intentional, not leftover template code.

**New to the codebase?** Start with §3.1 (step-by-step walkthrough). Copy patterns from
`src/lib/features/people/` — that is the canonical reference feature. Naming, file layout, and
coding details beyond this doc live in `CONVENTIONS.md`.

---

## 1. Toolchain & commands

- **Package manager: pnpm only** (lockfiles: `frontend/pnpm-lock.yaml` for the app;
  `pnpm-lock.yaml` at repo root for Lefthook). Don't add `package-lock.json`/`yarn.lock`.
- **First-time setup after clone** — install git hooks from the repo root, then app deps:

  ```bash
  pnpm install          # repo root — installs lefthook, runs `lefthook install`
  cd frontend && pnpm install
  ```

- Run app commands from `frontend/`.

| Task                      | Command                                                       |
| ------------------------- | ------------------------------------------------------------- |
| Dev server                | `pnpm dev` (binds `0.0.0.0`)                                  |
| Type-check                | `pnpm check`                                                  |
| Lint + format check       | `pnpm lint`                                                   |
| Auto-format               | `pnpm format`                                                 |
| Unit tests (run once)     | `pnpm test`                                                   |
| Unit tests (watch)        | `pnpm test:watch`                                             |
| E2E (Playwright)          | `pnpm test:e2e`                                               |
| Regenerate OpenAPI types  | `pnpm openapi:update` (requires FastAPI on `:9000`; see §4.2) |
| Unit tests before a push  | `pnpm verify` (from repo root, after you commit)              |
| Pre-commit hook (dry run) | `pnpm exec lefthook run pre-commit` (from repo root)          |

The CouchDB + MongoDB + sync worker stack runs via the repo-root `docker compose up` (CouchDB 3.5).
It also starts FastAPI (`:9000`) and FastAPI `staff` (`:9002`). **Staff login goes through FastAPI
`staff`**: without it the login page cannot reach the server, and the `pnpm dev` log says
`[gateway] couch: fastapi-staff failed (ECONNREFUSED)`. Start it with
`docker compose up -d fastapi-staff` (repo root) or `backend/scripts/run-dev-staff`.

Copy `.env.example` to `.env` first. The frontend also needs `frontend/.env` (copy
`frontend/.env.example`) — include `PUBLIC_FASTAPI_PROXY=http://localhost:9000` for Vite
proxies and `FASTAPI_INTERNAL_URL` + `EXTERNAL_API_SECRET` for the BFF → FastAPI donation path.

### Quality gate (Lefthook)

[`lefthook.yml`](../lefthook.yml) at the repo root is the quality gate for lint and unit tests:

- **pre-commit** (staged files only): `prettier --write` + `eslint --fix` on staged
  `frontend/` files; fixes are re-staged automatically.
- **`pnpm verify`** (repo root, run it yourself after you commit and before you push): the unit
  tests, one suite after another. They are not in the push itself because git opens the SSH
  connection first and GitHub drops it while a hook runs for minutes (exit 141, or no error at
  all). Every suite takes its file list from
  [`scripts/hooks/own-push-files.sh`](../scripts/hooks/own-push-files.sh) — the files changed by
  the branch's own commits since its last push (`@{push}`, or `origin/<branch>` when no upstream
  is set; `TEST_CHANGED_BASE=<ref>` overrides). Commits already on `origin/develop` are left
  out, so merging develop into a branch does not re-test develop's changes; files edited while
  resolving a merge conflict still count. A suite is skipped when none of those files is in its
  tree.
  - A pass is recorded in `.git/verified-trees` for the exact content of the commit. The next run
    tests only what changed since, so running it after each commit is cheap. Rewording a commit
    keeps the record. Uncommitted changes, or files edited while it runs, give no record.
  - `pnpm test:changed` (`scripts/test-changed.sh`) runs `vitest related` on the listed
    `frontend/` files — only the test files whose import graph reaches them. The whole suite
    runs instead when a non-test file was deleted or renamed (Vitest cannot find its importers),
    or on a change to `package.json`, the Vite config, `pnpm-lock.yaml`, `tsconfig.json`,
    `svelte.config.js`, `src/lib/testing/**` or `src/app.css` (mirrors `forceRerunTriggers` in
    `vite.config.ts`). Keep `origin/develop` fetched — a stale ref only widens the selection.
  - Even a small selection spends about a minute while Vitest builds the import graph.
- **pre-push** runs no test: it refuses a commit that `pnpm verify` has not passed, and names the
  missing suites. Commits that change no tested file (docs only) pass without it.
- **Full unit suite** is manual: run `pnpm test` before opening a PR. `pnpm verify` misses
  tests that read a file from disk instead of importing it, and Jenkins does not run the unit
  suites (it runs deploy + Playwright e2e on `staging`/`main` only — see `ci/README.md`).
- **Type-check** is manual: run `pnpm check` (`svelte-check`) before opening a PR.

Hooks register automatically via the root `prepare` script when you `pnpm install` at the repo
root. Backend/worker get the equivalent `ruff` (pre-commit) and `pytest` (`pnpm verify`) jobs.

**Strict Rule — No Verification Bypass:** Do **NOT** use `git commit --no-verify`, `git push --no-verify`, or `LEFTHOOK=0` under any circumstances (ห้าม commit หรือ push แบบ no-verify โดยเด็ดขาด). Hook gates (lint and tests) must pass before code is committed or pushed. Run `pnpm check` and `pnpm test` before a PR. If a check fails, fix the code.

## 2. Definition of done

A change is not ready until **all** of these hold:

**Enforced by Lefthook (§1):**

1. Lint/format clean — Prettier (tabs, single quotes, no trailing comma, printWidth 100) + ESLint
   (pre-commit).
2. Affected unit tests green — `pnpm verify` at the repo root (pre-push checks that it passed).

While developing, run only the tests for what you changed (`pnpm vitest run <file>`);
`pnpm verify` runs the tests your branch can affect. A green push means items 1–2 are met.

**Not hooked — your responsibility (reviewers check these):**

3. Full unit suite green — `pnpm test`, once, before you open a PR.
4. Zero `svelte-check` errors — `pnpm check`, before you open a PR.
5. New domain/data logic ships with tests (see §6). The hook only proves existing tests pass;
   it cannot tell that new logic has none.
6. Every `.svelte` file you touched has been run through the **`svelte-autofixer`** (Svelte MCP)
   until it reports no issues.

Never bypass the hooks (`--no-verify`, `LEFTHOOK=0`) — see the Strict Rule in §1.

## 3. Architecture: feature-sliced, remote-first

### Mental model (read this first)

The app is **remote-first**: today the browser talks to CouchDB over HTTP through the same-origin
`/api/couch` of the Node server, which forwards to FastAPI `staff` with the user's login cookie.
There is **no PouchDB** and **no local database** on the device.

```
Today:   Browser  →  Node /api/couch (forwards only)  →  FastAPI staff  →  CouchDB central
         some features  →  Node /api/* with the admin credential  →  CouchDB
Target:  Browser  →  Node (forwards only)  →  FastAPI staff /api/v1/*  →  CouchDB   (not built yet)
```

The move to the target path is in progress: see the
[plan](../docs/plans/fastapi-gateway/README.md) and the
[draft CR](../docs/changes/draft-fastapi-gateway-architecture.md). Until a group is migrated, its
existing code stays as it is. New code follows §3.3.

If the network is down, the app shows a disconnected banner — it does **not** fall back to
reading cached data offline.

Every feature is split into four layers with a strict dependency direction
(`ui → application → data → domain`):

```
features/<name>/
  domain/        pure entities, Zod schemas, factories, invariants — no I/O, no Svelte, no DB client
  data/          repository INTERFACE + concrete remote endpoint adapter (*.remote.ts)
  application/   TanStack Query hooks (createQuery/createMutation) + live-update wiring
  ui/            feature-specific .svelte components
  index.ts       the public barrel — the ONLY entry point other code may import
```

**Rules (the first is lint-enforced — `no-restricted-imports`):**

- **Cross-feature & route code imports a feature only through its barrel** `$lib/features/<name>`.
  Reaching into `…/domain/*`, `…/data/*`, `…/application/*`, `…/ui/*` from outside is an error.
  A feature may import its own internals freely.
- **Domain is persistence-agnostic.** Put ID generation, validation, and "turn input into a valid
  entity" factories here (see `features/people/domain/people.ts`). Keep `_id`/`_rev` tolerated but
  never let domain code call database/network clients directly.
- **The application layer depends on a repository _interface_, not a concrete store**
  (`people.repository.ts` defines the contract; `people.remote.ts` implements it against CouchDB).
  This is what makes the in-memory test double possible — keep the repo injectable.
- **Add a new UI/query export by widening `index.ts`**, not by importing the inner module elsewhere.

When you add a feature, mirror `src/lib/features/people/`. Protected pages go in
`src/routes/(protected)/<feature>/+page.svelte`.

### 3.1 Quick start — building a feature step by step

Use `people` as your template. Work through the layers in order:

#### Step 1 — Domain (`features/people/domain/people.ts`)

Pure TypeScript only. No `fetch`, no CouchDB imports, no Svelte.

- Define document interfaces (`Evacuee`, `Household`, …)
- Write Zod input schemas and factory functions (`buildEvacuee`, `buildHousehold`, …)
- Write type guards (`isEvacuee`, `isHousehold`, …)
- Add unit tests: `domain/people.test.ts`

#### Step 2 — Data interface (`features/people/data/people.repository.ts`)

Define what the application layer can ask for — without saying _how_ data is stored:

```ts
export interface PeopleRepository {
	listEvacuees(): Promise<Evacuee[]>;
	createEvacuee(input: EvacueeInput, ctx: AuthorContext): Promise<Evacuee>;
	// …
}
```

#### Step 3 — Data implementation (`features/people/data/people.remote.ts`)

This is where CouchDB HTTP happens. Use `createRemoteRepository` — do **not** call `fetch`
directly from UI or application code:

```ts
import { createRemoteRepository } from '$lib/db/repository';

export class PeopleRemoteRepository implements PeopleRepository {
	private readonly repo = createRemoteRepository(dbName);

	async createEvacuee(input: EvacueeInput, ctx: AuthorContext): Promise<Evacuee> {
		const evacuee = buildEvacuee(input, ctx); // domain factory
		return this.repo.put(evacuee); // HTTP PUT to CouchDB
	}

	listEvacuees(): Promise<Evacuee[]> {
		return this.repo.allByType('evacuee', isEvacuee);
	}
}
```

Low-level HTTP (retry, error mapping) lives in `$lib/db/couch-db.ts`. You rarely need to touch
it — `createRemoteRepository` covers the common `get` / `put` / `remove` / `allByType` operations.

Export a singleton accessor at the bottom of the file (see `peopleRepository()` in
`people.remote.ts`).

#### Step 4 — Application (`features/people/application/queries.ts`)

Wire TanStack Query hooks. UI components call these — never the repository directly.

**Read data:**

```ts
export const useEvacuees = () =>
	createQuery(() => ({
		queryKey: peopleKeys.evacuees(),
		queryFn: () => peopleRepository().listEvacuees()
	}));
```

**Write data:**

```ts
export const useCreateEvacuee = () =>
	createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: EvacueeInput; ctx: AuthorContext }) =>
			peopleRepository().createEvacuee(input, ctx)
	}));
```

**In a `.svelte` component:**

```svelte
<script lang="ts">
	import { useEvacuees, useCreateEvacuee } from '$lib/features/people';

	const evacuees = useEvacuees();
	const createEvacuee = useCreateEvacuee();
</script>

<!-- read:  evacuees.data -->
<!-- write: createEvacuee.mutate({ input, ctx }) -->
```

#### Step 5 — UI (`features/people/ui/*.svelte`)

Compose from application hooks + `$lib/components/ui/`. No direct `fetch`, no repository imports.

#### Step 6 — Barrel (`features/people/index.ts`)

Export every symbol that routes or other features need. This is the **only** import path from
outside the feature.

#### Step 7 — Route (`src/routes/(protected)/people/+page.svelte`)

Import only from `$lib/features/people`.

#### Step 8 — Live updates (if the feature has lists that should refresh automatically)

Add `startPeopleLiveQuery` in `application/queries.ts`:

```ts
export function startPeopleLiveQuery(queryClient: QueryClient) {
	return subscribeDataChanges(queryClient, getShelterDb, (type) => {
		if (type === 'evacuee') return [peopleKeys.evacuees()];
		// map each doc type → query keys to invalidate
		return [];
	});
}
```

Export it from `index.ts`, then append it to `STAFF_LIVE_QUERY_STARTERS` in
`$lib/db/staff-couch-sync.ts`. The protected layout calls `startStaffCouchSync` —
do not start CouchDB `_changes` or live-query subscribers from public routes.

### 3.2 Key files (bookmark these)

| File                                      | What it does                                                   |
| ----------------------------------------- | -------------------------------------------------------------- |
| `$lib/db/couch-db.ts`                     | Low-level CouchDB HTTP (`getDoc`, `putDoc`, retry 3×)          |
| `$lib/db/repository.ts`                   | `createRemoteRepository(dbName)` — use this in `*.remote.ts`   |
| `$lib/db/event-channel.ts`                | App-wide pub/sub: "a document changed"                         |
| `$lib/db/changes-subscriber.ts`           | Long-polls CouchDB `_changes` → emits to event channel         |
| `$lib/db/staff-couch-sync.ts`             | Staff-only probe + `_changes` + live-query registry            |
| `$lib/db/subscribe-data-changes.ts`       | Connects event channel → TanStack Query invalidation           |
| `$lib/stores/endpoint.svelte.ts`          | Connection status: `connecting` / `connected` / `disconnected` |
| `$lib/components/ConnectionBanner.svelte` | Red banner + "ลองเชื่อมต่ออีกครั้ง" when offline               |

### 3.3 Do I need `+server.ts`?

Most features do **not**. New `+server.ts` routes only **forward** to FastAPI: no business rules, no
database access, no CouchDB admin credential (only exception: the temporary `legacy` route of
[plan item 1.4](../docs/plans/fastapi-gateway/01-gateway.md)). Use this table for new code:

| Your task                                           | Where to put it                                                          | Example                    |
| --------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------- |
| Logged-in user's work inside their shelter (CRUD)   | `features/<name>/data/<name>.remote.ts` via `$lib/db/` — no `+server.ts` | `people.remote.ts`         |
| Public data from MongoDB (§4.2)                     | FastAPI module + forwarding `src/routes/api/public/v1/**/+server.ts`     | `/api/public/v1/occupants` |
| CouchDB views, or ops beyond the user's own session | FastAPI `staff` — **not built yet: stop and ask**                        | shelter provisioning       |

`$lib/db/` goes to Node `/api/couch` with the session cookie, and from there to FastAPI `staff`.

**Simple rule:** if a normal logged-in shelter user can do it in the UI, implement it in
`*.remote.ts` through `$lib/db/`, so the path can be switched in one place. Existing `+server.ts`
routes that use the admin credential stay, and may be fixed, until their group is migrated — do not
copy them as a pattern.

---

## 4. Data, endpoint & auth — do not bypass

สถาปัตยกรรมเป็น **remote-first**. Treat these as load-bearing:

- **Writes go to the active endpoint directly** (no local write queue, no PouchDB). Priority:
  central CouchDB first (via `/api/couch`), edge CouchDB on LAN only when WAN/central is
  unreachable.
- **Disconnected = status-only.** If both central and edge are unreachable, there is no read-only
  local cache. HTTP retries automatically 3 times, then `endpointStore` marks `disconnected` and
  `ConnectionBanner` appears. The user can tap force-retry.
- **Do not poll.** No `refetchInterval`, no `setInterval` for live data. Use the event channel
  (§4.1).
- **Auth is the CouchDB `_session` cookie.** Central and edge sessions are separate by
  origin/remote. Always login central first; edge login is only for central outage.
- Edge `AuthSession` does **not** grant `/api/v1/*` service access (central-only). When central
  returns, re-validate/re-login against central and fail back the active endpoint to central.
- **Session expiry (decision sync 2026-10-10).** A 401 from the active endpoint means the session
  expired: stop further protected mutations and set `needsReauth`, which opens the global
  non-dismissable login modal on the current route. A 403, or a 401 from a BFF `/api/*` route,
  sets `needsReauth` only after `GET /_session` confirms the user is anonymous. A 403 with a valid
  session is a permission denial: show it as such and do not open the login modal. Network
  errors are offline (`ConnectionBanner`), never expiry. Do not force an unrelated global
  logout/redirect loop.
- Use the guards in `$lib/guards/auth.ts` (`requireAuth`, `requireAdmin`, `redirectIfAuthenticated`)
  from route `+layout.ts`/`+page.ts` `load` functions. Don't roll your own redirect logic.
- **Admin credentials (`COUCHDB_ADMIN_URL`) are server-only and closed to new code.** Existing Node
  code (`src/routes/api/**`, `$lib/server/`) keeps using them until its group is migrated; do not
  add more (§3.3). Never import server code into client bundles, and never put credentials behind a
  `PUBLIC_` env var.
- **Transactional quantities** (stock, donation items, requisition, recipe qty, UOM multiplier, …)
  must go through `$lib/utils/qty` and persist as `qty_str` (decimal string, ≤4 fractional digits).
  Details and do/don’t examples: `CONVENTIONS.md` §6 (CR-038).

**Do not:**

- Import or recreate PouchDB / `pouch.ts` / `*.pouch.ts`
- Build a local offline database or write queue
- Call `_design/app/_view/*` from the browser
- Persist transactional qty as a JSON `number`, or add/compare qty with native `number` arithmetic
  (`+`, `*`, `Math.min` on floats, `Number(input)` then accumulate)

### 4.1 Live updates — how data refreshes automatically

When any client writes a document, other open tabs (and the same tab after a mutation from
another user) should see fresh data. The flow:

```
CouchDB _changes (longpoll)  →  eventChannel.emit()  →  subscribeDataChanges()  →  queryClient.invalidateQueries()
```

1. `(protected)/+layout.svelte` calls `startStaffCouchSync(queryClient)` — probe + one long-poll
   per database + feature live queries. Public SPA routes never open `/api/couch`.
2. Each feature exports `startXxxLiveQuery(queryClient)` that calls `subscribeDataChanges` and
   maps `docType` → TanStack Query keys to invalidate. Register it on `STAFF_LIVE_QUERY_STARTERS`.
3. After your own mutation succeeds, the invalidation from step 2 also covers your UI — you do
   **not** need manual `refetch()` in every mutation handler.

Copy `startPeopleLiveQuery` from `features/people/application/queries.ts` when adding a new
feature with live lists.

### 4.2 Public plane — worker, FastAPI, OpenAPI (do not bypass)

Public SPA routes at `/` (family search, shelter directory, …; legacy `/public/*` redirects) are **not** CouchDB session
traffic. Staff CouchDB `_changes` / live-query subscribers start only via `startStaffCouchSync`
from `(protected)/+layout.svelte` so a leftover staff session never opens `/api/couch` on public pages.
Contract: [`docs/data/api-contract.md`](../docs/data/api-contract.md) §5 +
[`docs/data/couchdb-mongodb-sync.md`](../docs/data/couchdb-mongodb-sync.md).

```
staff UI  →  CouchDB (SoR)          (today; target in §3)
                ↓ sync worker (CDC)
             MongoDB public_* collections
                ↓
             FastAPI :9000  (/public/v1/* requires EXTERNAL_API_SECRET)
                ↑
public SPA  →  same-origin /api/public/v1/*  (SvelteKit BFF injects Bearer)
external    →  /external/v1/* + X-API-Key (nginx or direct FastAPI)
```

**Local stack (all three must run for public features that read Mongo):**

| Step                       | Where                                  | Command / note                                                                                                                       |
| -------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Infra                   | repo root                              | `docker compose up -d` — CouchDB, MongoDB, sync worker                                                                               |
| 2. Seed / write staff data | `frontend/`                            | `pnpm seed` / `pnpm seed:staging` (or `pnpm seed:master` for lookups only; or normal staff UI writes) so CouchDB has docs to project |
| 3. Sync                    | automatic via compose worker, or local | `uv run --project worker sync-worker` / `--bootstrap` for full re-sync                                                               |
| 4. Public API              | `backend/`                             | `./scripts/run-dev` → FastAPI on **:9000** (`APP_ENV=dev`)                                                                           |
| 5. SPA                     | `frontend/`                            | `pnpm dev` → :5173; public reads via BFF `/api/public/v1/*` (CR-063)                                                                 |

Verify projections in Compass: `mongodb://localhost:27017/tentdb` (`public_persons`, `public_shelters`, …).

**Frontend rules for this plane:**

- Browser calls **only** same-origin BFF `/api/public/v1/*` (`src/routes/api/public/v1/**`).
  Feature wrappers live in `$lib/features/public-portal/`. BFF injects
  `EXTERNAL_API_SECRET` via `fastapiServiceHeaders()`.
- Do **not** use a browser `/public-api` gateway to FastAPI (removed in CR-063).
- Do **not** use `serviceFetch` / `$lib/api/service.ts` for public-plane routes (that helper is
  staff `/api/v1/*` + BFF).
- After changing FastAPI request/response schemas: start backend, then from `frontend/`:

  ```bash
  pnpm openapi:update   # curl :9000/openapi.json → api-specs/fastapi.json → openapi.d.ts
  ```

  Commit both `src/lib/api-specs/fastapi.json` and `src/lib/api/openapi.d.ts` so CI/`pnpm check`
  does not require a running FastAPI.

Coding patterns (client wrappers, mappers, query keys): **`CONVENTIONS.md` §12**.

---

## 5. SPA / SvelteKit constraints

- Built via `@sveltejs/adapter-node` — a SPA/PWA served by a Node server, `ssr = false`. **No SSR data
  loading**: no `+page.server.ts`, no `+layout.server.ts`, no server `load`. All page data fetching is
  client-side via TanStack Query hooks in the application layer.
- The `src/routes/api/**` `+server.ts` endpoints run on the Node server in **both dev and production**
  (existing ones hold the admin secret; new ones only forward). They are marked `prerender = false`
  so they stay dynamic. See §3.3 for when you actually need one.
- Keep CouchDB same-origin (`PUBLIC_COUCH_PROXY=/api/couch`, served by Node) so the session cookie is
  first-party — don't hardcode absolute CouchDB URLs in feature code.
- Public FastAPI is **BFF-only** (CR-063): browser → `/api/public/v1/*` → FastAPI with
  `FASTAPI_INTERNAL_URL` + `EXTERNAL_API_SECRET`. Don't hardcode `http://localhost:9000`
  in feature code. External agencies use `/external/v1` + API key.

## 6. Testing

- Unit tests are **Vitest**, colocated as `*.test.ts` next to the code (`environment: node`,
  globals on). Prioritize **domain** logic (factories, invariants, guards) and **data** repositories
  (use injectable repository doubles or mock `fetch` for fast tests; use `*.remote.integration.test.ts`
  when validating real CouchDB HTTP behavior).
- **Vitest projects** (`vite.config.ts`): `pure` runs with `isolate: false` (shared module graph,
  much faster); `isolated` is the default per-file isolation. `pure` = `src/lib/**/domain/**`,
  `src/lib/db/**`, `src/lib/auth/**`, minus any file that uses `vi.mock`/`vi.doMock`/`vi.stubEnv`/
  `vi.stubGlobal`/fake timers/`process.env`/`globalThis` or `// @vitest-environment` (those are
  routed to `isolated` automatically). Files in `pure` must not rely on module mocks or global
  state; if a test needs them, it lands in `isolated` — never add shared mutable state to a
  `pure` test. Every test file runs in exactly one project.
- Vitest's fs module cache (`experimental.fsModuleCache`) persists transforms in
  `node_modules/.experimental-vitest-cache`. Delete that directory if results look stale.
  Set `VITEST_NO_FS_CACHE=1` to disable it for one run (the CLI flag `--experimental.fsModuleCache=false`
  does not work with `projects`). `pnpm verify` runs `pnpm test:changed` with the cache left on.
- E2E is **Playwright** in `e2e/`; `pnpm test:e2e` builds in `test` mode first. `e2e/mock-api.js`
  stands in for the backend during those runs.

## 7. Svelte 5 & UI conventions

- **Runes mode only.** `$state`/`$derived`/`$props`/`onclick`; snippets + `{@render}` over slots;
  `<X>` over `<svelte:component>`; `{@attach}` over `use:`. Use a class with `$state` fields for
  shared state — not Svelte stores. Always key `{#each}` blocks (never by index); derive with
  `$derived`, never compute in `$effect`; prefer `$state.raw` for large objects.
- Forms use **Superforms + Zod** (`zod4Client` adapter).
- Compose UI from `src/lib/components/ui/` (vendored shadcn-svelte over `bits-ui`). That directory is
  **generated and lint-ignored — don't hand-edit it**; add components via the shadcn-svelte workflow.
- **User feedback is toast only** (`svelte-sonner`). No `console.log` in committed code (the
  endpoint failover/retry `console.warn` paths are the deliberate exception).

## 8. Commits & PRs

- **No Bypass Rule:** Never commit or push with `--no-verify` or `LEFTHOOK=0`. Ensure all pre-commit and pre-push checks pass.
- Branch off `main`; don't commit straight to it.
- Keep each PR to one feature/concern; respect the layer boundaries above (a domain change and a
  UI change in the same feature are fine; reaching across feature barrels to make something work is not).
- A PR description should say what changed and how it was verified (the §2 checklist).
