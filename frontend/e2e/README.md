# E2E testing — strategy, rules and handoff

> Status (2026-10-09): phase 0 **done** (#391–#396). Steps A–B **done** (#401–#405).
> Step C (pipeline) **done** — staging `@release`+`@smoke` runs after every staging deploy for
> manual review (decision 2026-10-09; no GitHub status gate), janitor, prod `@prod`.
> Agents: read §4, §8 and §9 first.

## 1. Current state

| Item                           | Today                                                                                                                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Playwright                     | 1.64, Chromium only                                                                                                                                                                                                                     |
| `playwright.config.ts`         | local: `vite preview` (:4173; `E2E_SERVER=node` runs `node build` instead) + `e2e/mock-api.js` (:9001); `grepInvert: /@quarantine/`                                                                                                     |
| `playwright.staging.config.ts` | remote: `grep: /@critical\|@smoke/`, `grepInvert: /@quarantine/`, workers=1, `globalTimeout` 2 h                                                                                                                                        |
| `playwright.prod.config.ts`    | remote read-only: `grep: /@prod/`, `globalTimeout` 2 min                                                                                                                                                                                |
| `playwright.public.config.ts`  | remote read-only public suites (incl. pre-register) — **not wired to any job**                                                                                                                                                          |
| Suites                         | J1–J6 carry `@release` where green locally; unsafe SH001 suites are `@quarantine`; donations are `@donation` (§8.3); the Partner API (`/external/*`) is `@partner-api` (§8.5)                                                           |
| Automation                     | Staging deploy triggers `tent-e2e-staging` with `wait: false` (fire and forget; manual review: no GitHub commit status; a person reads the Staging E2E Report before promoting). Prod deploy runs `@prod` after. Janitor job available. |
| Before a push (`pnpm verify`)  | unit tests only (Vitest + pytest), checked by the pre-push hook — lint is pre-commit; no svelte-check, no e2e                                                                                                                           |

Known problems:

- `registration-evacuee.test.ts` flips SH001 policy toggles that it cannot fully restore — unsafe on shared DBs.
- Query-based teardown (`?q=<run id>`) once deleted unrelated dev records (server search matches digit substrings).
- ~~Local `playwright test` hung forever after the last test whenever Playwright spawned the preview
  server itself.~~ **Fixed** — `playwright.config.ts` used to launch it with `pnpm preview`; pnpm
  runs the script in its **own process group**, so Playwright's process-group kill at teardown
  missed `vite preview`, which then got orphaned (re-parented to `systemd --user`) while still
  holding Playwright's stdout pipe — Playwright waited on that pipe forever. `pnpm exec vite` has
  the same problem; the config now calls `node_modules/.bin/vite preview` directly. Symptom of the
  old bug (if you see it on another branch): it only hung when **no** server was already on 4173 —
  `scripts/run-e2e-headed.sh` always kills the old one first, so it hung every time, while a bare
  `npx playwright test` right after it reused the orphan and exited fine. Reinstalling
  `@playwright/test` never fixed it. The hung run's printed results are final — `Ctrl+C` is safe.
- ~~`[15/37]` in a full local `@critical` run (pre-register **W5**) sat idle for ~1 minute.~~
  **Fixed** — W5 used to sleep a fixed 61s to stay under the ticket-status request limit. Half of
  that load was an app bug: opening the "ใบลงทะเบียนของฉัน" tab synced every stored ticket **twice**
  (the tab's `onclick` and `TicketHistory`'s own `onMount`). The duplicate is removed and the sleep
  is gone; request rate limiting now lives in nginx only.
- ~~`onsite-stations-flow` Station 1 failed at random on the Person QR.~~ **Fixed** — error was
  `No MultiFormat Readers were able to detect the code`: html5-qrcode's bundled ZXing misses ~8% of the app's Person QR
  images (random ULID payloads; measured 34/400). `decodeQrImage` (`helpers/onsite.ts`) now
  retries at other scales, then falls back to an exact module-by-module match against the
  `qrcode` matrix for the card's `qr-identity-card-<ulid>` id. `registration-evacuee.test.ts`
  (quarantined) still has its own unpatched copy.
- After `pnpm unseed`/`pnpm seed`, **always restart the preview server** before the next
  `playwright test` run. A server left running from a previous run holds state/connections against
  the old databases; wiping and reseeding CouchDB
  out from under it has caused it to crash mid-run, which then shows up as unrelated-looking
  `net::ERR_CONNECTION_REFUSED` failures on every subsequent test. Check with
  `ss -ltnp | grep 4173` and kill it before reseeding, or before trusting a run's results.
- `COUCHDB_PUBLIC_WRITER_URL` (needed for the pre-register W5/W6 shelter-booking tests, else they
  skip) must go in **`frontend/.env`**, not `frontend/e2e/.env` — only `frontend/.env` is read by
  the seed scripts (`scripts/seed/couch.ts`'s own loader). A bare `npx playwright test` loads no
  `.env` at all, so `export COUCHDB_PUBLIC_WRITER_URL=...` in the shell first.
  `scripts/run-e2e-headed.sh local` instead loads `frontend/e2e/.env` and **overrides** your shell
  exports with it — so a stale password there gives `public booking write failed (401)` in the
  `[WebServer]` log and W5 fails with 502 even though the bare `npx` run passes. Setting the var does
  nothing until you also re-run `pnpm seed` (not `pnpm seed:master`, which skips `seedUsers()`
  entirely) to actually provision the `public_writer` CouchDB user — check with
  `curl $COUCHDB_ADMIN_URL/_users/org.couchdb.user:public_writer`.
- For **local** runs, leave `E2E_BASE_URL` **unset** in `frontend/e2e/.env`, even if it is copied
  from `.env.example`. Any value — even `http://localhost:5173` — makes `IS_REMOTE` true
  (`helpers/e2e-env.ts`): without `ALLOW_REMOTE_WRITES=true` the run turns read-only, so
  `public-search-flow` / `public-shelters-filter` look for a provisioned fixture
  (`E2E_SEARCH_*` / `E2E_SHELTERS_MARKER`) and fail with a `toPass` timeout. The app URL for
  local runs comes from `PLAYWRIGHT_TEST_BASE_URL`, not `E2E_BASE_URL`.
- `public-search-flow` / `public-shelters-filter` used to skip their setup on **every** remote
  target and search a hand-provisioned staging fixture that nobody had created. They now gate on
  `CAN_WRITE` like the other `@critical` suites: a writable staging run creates per-run `E2E …`
  data and tears it down; each ends with a Z test. Public persons disappear as soon as the
  registry doc is deleted. The public **shelter row** stays `closed` / `is_active:false` until
  the worker's retention job (`reconcile_closed_shelters`, every 5 min) removes it — verified
  locally, gone within 138 s. `ALLOW_REMOTE_WRITES` must now be exactly `true` (it used to accept
  any non-empty value, `false` included).
- `config:app.recaptcha_enabled` defaults to `true`; any suite that writes through a public BFF
  route gated by `recaptcha-gate.ts` needs to flip it off for the duration of its writes and restore
  it after. Use `suspendRecaptcha(browser)` (`helpers/recaptcha-lease.ts`, used by the donation
  full-stack specs **and** pre-register W1-W4/W6 and W5/W6): the switch is global and staging runs
  two workers, so it is a ref-counted lease in `node_modules/.cache/e2e-recaptcha/` — the first
  holder saves the original and turns it off, the last release restores it, so one suite's restore
  never turns it back on under another (a crashed holder is pruned by pid and its saved original
  is kept). Do not call `setRecaptcha` (`helpers/staff-ui.ts`) directly from a suite. A fake `window.__captchaToken` alone does not pass real
  reCAPTCHA Enterprise verification once the server-side keys are configured. Re-running `pnpm seed` resets
  this flag back to its default (`true`) even if a previous run had it toggled off mid-test.
- ~~Repo-wide `playwright test --list` failed because `public-portal-faq-crud.test.ts` imported
  `completeUserOnboarding` (removed when `helpers/couch.ts` renamed it to `seedSecurityQuestion`).~~
  **Fixed in Step A** — the suite now calls `seedSecurityQuestion`; `npx playwright test --list`
  loads the whole repo (353 tests / 33 files verified 2026-10-08).
- `vite dev` may hit inotify `ENOSPC` — use `vite build --mode test` + `vite preview`.
- `pnpm test` (vitest) can crash with "Worker exited unexpectedly" under memory pressure — use
  `pnpm exec vitest run --maxWorkers=2`.
- `vite.config.ts` (`couchInit`) sends idempotent `PUT`s for `_users` / `_replicator` /
  `_global_changes` whenever vitest or vite starts.

## 2. Test layers

Write one suite per feature. Tags select the layer, so tests are never duplicated.

| Layer         | When                              | What runs                                                                      | Target time | Status                                                     |
| ------------- | --------------------------------- | ------------------------------------------------------------------------------ | ----------- | ---------------------------------------------------------- |
| 1. Pre-push   | before every push (`pnpm verify`) | unit tests (Vitest + pytest). Lint stays on pre-commit                         | 1–3 min     | ✅ exists                                                  |
| 2. PR gate    | every PR → `develop`              | `@regression` (mocked, no DB)                                                  | ~10 min     | ❌ phase 3                                                 |
| 3. Nightly    | nightly on `develop`              | `@critical` on an ephemeral docker stack, zero-leak teardown                   | 30–60 min   | ❌ phase 4                                                 |
| 4. Staging    | after every staging deploy        | `@release` (the six journeys, §8) + `@smoke` of every suite                    | 15–30 min   | ✅ step C (remote `@critical` still skips via `IS_REMOTE`) |
| 5. Production | after prod deploy                 | `@prod` — read-only smoke (landing / search / shelters / pre-reg nav / footer) | < 2 min     | ✅ step C                                                  |

Integration bugs between BFF ↔ FastAPI must be caught in layer 1 by contract tests (e.g. the
registrations/status BFF test), not first discovered on staging.

## 3. Tags

Use Playwright's native `{ tag: [...] }` on `test` / `test.describe`. Every test has **exactly one**
layer tag (`@smoke` / `@critical` / `@regression`) plus one feature tag. `@prod`, `@release` and
`@quarantine` are optional extras.

| Tag           | Meaning                                                                                     | Runs in                 |
| ------------- | ------------------------------------------------------------------------------------------- | ----------------------- |
| `@smoke`      | read-only; safe on staging/prod; not skipped when `IS_REMOTE`                               | staging, prod, local    |
| `@critical`   | writes real data (creates registrations, shelters…) with zero-leak teardown                 | nightly, staging, local |
| `@regression` | API mocked via `page.route` / `mock-api.js`; no DB                                          | PR gate, local          |
| `@release`    | part of a release-gate journey (§8); combined with `@smoke` or `@critical`                  | staging (blocks `main`) |
| `@prod`       | a few `@smoke` tests: compact production smoke (< 2 min)                                    | prod, staging           |
| `@quarantine` | violates §4; excluded by default (`grepInvert`) until rewritten                             | nowhere                 |
| `@<feature>`  | e.g. `@pre-register`, `@public`, `@onsite`, `@back-office`, `@system-admin`, `@partner-api` | filtering               |

Select a feature and a layer: `playwright test --grep "(?=.*@pre-register)(?=.*@smoke)"`.

## 4. Data safety rules (mandatory)

1. Everything a test creates is fictitious and marked: names start with `E2E`, the run id comes from
   `LOCAL_RUN_ID`, Thai national IDs start with `0` (never a real person) with a valid checksum.
2. **Teardown deletes only ids recorded by this run** (ledger). Never delete by search/query results.
   The shelter/queue ledger (`helpers/public-cleanup.ts`) is **one file per suite**
   (`node_modules/.cache/e2e-created/<suite>.json`, `<suite>` = the spec's basename). Staging runs
   specs on parallel workers, so `recordCreatedShelter` / `recordCreatedQueueId` /
   `purgeCreatedData` all take the suite id and a purge only ever deletes what its own suite
   recorded — never another suite's live shelter. `forgetCreatedShelter(code)` (also called by
   `teardownShelter`) drops a code from whichever ledger holds it. A suite that spans several
   workers (the `distribution/` `shelter` fixture) uses one id per worker process.
3. Never modify seeded or real records (e.g. SH001–SH004, `config:app`). A test that needs a
   shelter creates its own `E2E …` shelter through the staff UI and removes it with `teardownShelter`.
   Shelter settings a journey needs (e.g. `enable_medical_screening`, `accepts_pre_registration`)
   are set **on that E2E shelter** through the UI.
4. Setup goes through the UI; admin APIs (`couchReq`, staff DELETE) are for teardown only.
5. Production is always read-only (`@smoke`/`@prod` only). Staging may run `@critical` (decision 2);
   any other remote target is read-only and write tests skip via `IS_REMOTE`.
6. Every live suite ends with a zero-leak assertion (no `E2E`/run-id records left).
7. Suites that violate these rules are tagged `@quarantine` until rewritten.

## 5. Feature suite template (from the pre-register pilot)

Reference implementation: `public-pre-register-flow.test.ts` + `helpers/pre-register.ts`.

- **Render contract** — every section, field and option visible/enabled with bound labels, at
  desktop and mobile widths, with no console/page errors. Structural assertions only — no pixel
  baselines (`toHaveScreenshot`) or full-text ARIA snapshots, so copy tweaks don't break the suite.
- **Error contract** — a matrix of every validation message ↔ trigger ↔ field; each row asserts the
  literal message at the field, `aria-invalid` + `aria-describedby`, the summary/jump behavior, and
  that nothing is sent.
- **Server/page errors** — 409/422/429/500/network abort produce one readable toast and keep input.
- **Critical flows** — the real happy paths end to end, persisted data read back and compared.
- **Roles** — staff journeys log in as the real role that uses the page (helpers: `helpers/login.ts`,
  `helpers/couch.ts`, `users/access-control.test.ts` patterns) and assert other roles are refused.
- **Hygiene** — no `pageerror`, `console.error/warning`, or unexpected ≥400 responses.
- Known app bugs are `test.fixme` with a `GAP:` title; flip to `test` in the PR that fixes them.

## 6. Roadmap

| Phase / step | Scope                                                                                                                    | Status / depends on                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| 0            | Pre-register pilot: #391 (ticket status), #392 (form UX), #394 (suite + tags), #395 (submit toasts), #396 (field errors) | ✅ merged                                  |
| A            | Release-gate coverage audit (read-only) — §9.A                                                                           | ✅ #401                                    |
| B1–B3        | Close the gaps per journey + phase-1 conventions for the touched suites — §9.B                                           | ✅ #402–#405                               |
| C            | Pipeline: staging `@release`+`@smoke` (manual review, no GH status), janitor, prod `@prod` — §9.C                        | ✅ done (owner: credentials, janitor cron) |
| 3            | PR gate Jenkins job: build + `@regression`                                                                               | after C                                    |
| 4            | Nightly: ephemeral docker stack + `@critical` (confirm `mgmt` capacity first)                                            | after C                                    |
| 5            | Template rollout to the remaining features (donations, volunteer, stock, distribution…) + tag every remaining suite      | after C                                    |

### Decisions (2026-10-08)

1. **Jenkins agent** — the `mgmt` agent already builds and runs Docker containers
   (`scripts/run-staging-e2e.sh` → `frontend/Dockerfile.e2e-staging`, base
   `mcr.microsoft.com/playwright:v1.64.0-noble`), so Playwright-in-Docker works today. Still to
   confirm for phase 4: enough CPU/RAM/ports on `mgmt` to run a full `docker compose` stack.
2. **Staging may be written to** by `@critical` tests, on the condition that cleanup is guaranteed:
   ledger-only teardown (§4.2), a zero-leak assertion at the end of each run, and a scheduled
   staging janitor that removes leftover records carrying the exact `E2E` + run-id marker (never
   by fuzzy search) older than a few hours.
3. ~~**A failed staging E2E blocks promotion to prod.** Staging and prod are separate pipelines
   (prod deploys when `staging` is merged into `main`), so the gate is: the commit being merged to
   `main` must have a green staging E2E status (Jenkins reports a GitHub commit status; branch
   protection on `main` requires it). Remove the `catchError → UNSTABLE` wrapper.~~
   _Superseded by decision 2026-10-09 (manual review)._
4. **Production smoke: yes, compact.** After the prod deploy (`Jenkinsfile.prod`, branch `main`)
   run a small read-only subset tagged `@prod` (also `@smoke`): landing page, pre-register form
   renders, shelter search — target under 2 minutes, never writes.

## 7. Running locally

```bash
docker compose up -d            # CouchDB, MongoDB, sync worker, FastAPI (:9000), FastAPI staff (:9002)
cd frontend
pnpm test:e2e                                 # full local suite (build + preview + mock-api)
pnpm test:e2e:pre-register                    # pilot feature suites (live + mocked)
pnpm test:e2e:pre-register:smoke              # pre-register, read-only only
pnpm test:e2e:regression                      # mocked suites only
```

Staff login goes through FastAPI `staff` (`FASTAPI_STAFF_URL`, default `http://localhost:9002`);
`MODULE_ROUTES=couch=legacy,incidents=legacy pnpm test:e2e` runs the same suite without it.

`E2E_SERVER=node pnpm test:e2e` tests the server that production runs (`node build`, adapter-node) in
place of `vite preview`. Use it when you change a Node route or `hooks.server.ts`: `vite preview` gives
no `event.platform.req`, so a fault in code that reads it does not show there.

Live suites also need platform init (`pnpm seed:master`, `pnpm db:sync`); see each file's header.

### 7.1 Rate limits

The frontend BFF no longer rate limits (#627); nginx `limit_req` owns it. The local preview server
(`vite preview`) therefore never answers `429 RATE_LIMITED`, and e2e has no pacing or switch. A
remote target sits behind nginx, so a burst against it can still get a 429: wait a minute and rerun.

## 8. Release gate — six journeys that must pass before prod

Nothing is merged `staging → main` unless every journey below is green on staging (`@release`) — checked by a person in the Staging E2E Report (decision 2026-10-09), not by an automatic gate.
"Works" means the §5 template: render contract, error contract, the real critical flow end to end
with data read back, correct role access, hygiene.

**Decision (2026-10-08):** `/onsite/scan-check-in-out` is part of **J4** (Station 1 register → QR →
scan), not a separate journey and not J3. B2 owns the rewrite that covers scan on an own `E2E`
shelter.

### 8.1 Verified coverage (Step A audit, 2026-10-08)

`--list` loadability: all suites below load under `npx playwright test --list` after the
`seedSecurityQuestion` fix. Tags: J1/J2 carry `@public`/`@pre-register` with `@smoke`/`@critical`/`@release` (and `@prod` on thin public smoke);
J3/J4 `@onsite` `@release` live; unsafe SH001 suites are `@quarantine`.

| #   | Journey                       | Routes                                                                | Suites (mode)                                                                                                                                                                                                                                                                                                                   | What is proven today                                                                                                                                                                                                                               | §4 / safety                                                                                                                                                   | Gaps vs §5                                                                                                                                                                                      |
| --- | ----------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| J1  | Public portal                 | `/`, `/shelters`, `/search`                                           | `public-home-flow` / `public-search-flow` / `public-shelters-filter` (`@public` + `@smoke`/`@critical`; thin `@release`/`@prod` on landing/search/directory shell), `public-portal` (`@public` `@smoke` `@prod` footer)                                                                                                         | Thin render + error contracts on `/` `/shelters` `/search`; navigation/hero search; language toggle; urgent-need card (local `@critical`); search by name/phone/national-id/passport + pagination + PII masking; shelter filters; emergency footer | Local writes obey §4 (own `E2E` + ledger teardown). Roles: bootstrap admin for setup only; public asserts are anonymous                                       | GAPs (fixme): landing/shelters silently degrade on API 500 (no distinct load-error UI). Full ARIA/screenshot matrix still out of scope for J1                                                   |
| J2  | Pre-registration              | `/pre-register`                                                       | `public-pre-register-flow` (`@pre-register` + `@smoke`/`@critical`; `@release` on N + W* + Z), `public-register` (`@pre-register` + `@regression`, fully mocked)                                                                                                                                                                | Full §5 pilot: render, validation, error matrix, server/page errors, critical happy paths W*, zero-leak teardown, navigation/layout                                                                                                                | Critical paths skip when `IS_REMOTE`; mocked suite never hits DB. Own `E2E` shelter for live writes                                                           | None for the release gate (B1 tagged `@release` on journey describes)                                                                                                                           |
| J3  | Onsite S1 → S2 → S3           | `/onsite/people`, `/onsite/medical-screening`, `/onsite/zoning`       | **`onsite-stations-flow`** (live `@onsite`/`@critical`/`@release` on own `E2E` shelter), `intake-pipeline` (**mocked** `@regression`), `household-post-arrival` (live SH001 wizard — not the station pipeline)                                                                                                                  | Live: Station 1 walk-in → Station 2 (shelter_manager) → Station 3 zoning on own `E2E` shelter with medical toggle set via UI. Mocked intake-pipeline remains for seam shape only                                                                   | Own `E2E` + ledger `teardownShelter`; never SH001. `household-post-arrival` still writes SH001 (out of B2 scope)                                              | Render/error contracts for station pages still thin; medical-OFF path not yet a separate `@release` row                                                                                         |
| J4  | Add evacuee (real) + **scan** | `/onsite/people` → unified reg → QR → **`/onsite/scan-check-in-out`** | **`onsite-stations-flow`** (same suite — QR + scan out/in), `registration-evacuee` (**`@quarantine`**), `intake-pipeline` (mocked, no scan)                                                                                                                                                                                     | Live `@release` proves Person QR decode + `/onsite/scan-check-in-out` check-out/in on the E2E shelter. Old `registration-evacuee` kept for reference but excluded by `grepInvert`                                                                  | New suite obeys §4. Quarantined suite must not run on shared DBs                                                                                              | Public pre-reg → desk report-in / pets-assets-vehicles matrix still only in quarantined file                                                                                                    |
| J5  | Back office evacuee mgmt      | `/back-office/evacuee-management`, `/back-office/households`          | `household-pre-register`, `household-post-arrival` (both live **SH001**); land on `?tab=household` after wizard / manager glance                                                                                                                                                                                                | Strong household **wizard** coverage (pre-reg + post-arrival) + role access matrix for the wizard. Manager opens household tab once. **No** dedicated suite for the main evacuee list/search/detail/edit on `/back-office/evacuee-management`      | Both suites write SH001 people-plane data; cleanup deletes docs created by test accounts in `shelter_sh001`. Not suitable as `@release` until moved off SH001 | Need `@release` on E2E-shelter data: open evacuee-management (evacuee + household tabs), search/list/detail (smallest critical path). Quarantine or leave SH001 household suites non-`@release` |
| J6  | System admin shelter          | `/system-management/shelters`                                         | `shelters.test.ts` (**mocked** POST/PATCH; navigates **`/back-office/shelters/create`**, not system-management), `createShelterViaUi` in `helpers/staff-ui.ts` (live, used by J1/J2 setup — hits `/system-management/shelters/create`, tears down via `teardownShelter`), `shelter-import` (mocked import at system-management) | Mocked form validation/guard/edit on the **back-office** path. Live create+public projection only as **setup helper** inside other suites — no dedicated `@release` assert of SA create → edit → registry + public list                            | Helper obeys §4. Mocked suite creates Couch users but does not provision real shelters. No `@release`                                                         | Live `@release`: SA create + edit one field + assert registry + public projection; teardown with `teardownShelter`. Prefer system-management routes (gate route), not only back-office          |

**Unsafe / do-not-run-on-shared-DB suites (name them for B agents):**

| Suite                            | Why unsafe                                                                                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `registration-evacuee.test.ts`   | Flips SH001 policy toggles + global reCAPTCHA; incomplete restore; name-based teardown — now `@quarantine` (replaced by `onsite-stations-flow`) |
| `household-pre-register.test.ts` | Live writes on seeded SH001                                                                                                                     |
| `household-post-arrival.test.ts` | Live writes on seeded SH001                                                                                                                     |

(`intake-pipeline` is mocked — safe for local `@regression`, not a live SH001 mutator. Other SH001-named suites outside J1–J6 are out of Step A scope but share the same pattern.)

### 8.2 Gaps ordered by risk (S/M/L) — feed B1/B2/B3

| Priority | Journey | Gap                                                                                                                    | Size  | Owner |
| -------- | ------- | ---------------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| 1        | J4      | Rewrite live Station 1 → QR → **scan** on own `E2E` shelter; `@quarantine` `registration-evacuee`                      | **L** | B2    |
| 2        | J3      | Live S1→S2→S3 on that same `E2E` shelter (medical toggle via its UI); real station roles                               | **L** | B2    |
| 3        | J5      | Dedicated `@release` for `/back-office/evacuee-management` (+ households) on E2E data — not SH001 wizards              | **M** | B3    |
| 4        | J6      | Live `@release` SA create/edit + public projection (today only a helper / mocked back-office form)                     | **M** | B3    |
| 5        | J1      | Thin render + error contracts for `/`, `/shelters`, `/search`; tag existing live reads `@smoke` (+ `@prod` candidates) | **M** | ✅ B1 |
| 6        | J1/J2   | Tag J1 flows; add `@release` to J2 journey describes only                                                              | **S** | ✅ B1 |
| 7        | J3      | Keep or tag mocked `intake-pipeline` as `@regression`; do not expand SH001 live coverage                               | **S** | B2    |
| 8        | J5      | Tag SH001 household suites `@quarantine` or explicitly non-`@release` until rewritten                                  | **S** | B3    |

No journey test rewrites in Step A — documentation + `--list` fix only.

### 8.3 Donation suites (`@donation`, outside the six release journeys)

Feature tag `@donation`; none carries `@release`. The mocked wizard is a `@regression` suite;
the live ones are `@critical` and run on the staging pipeline on a writable run (§9.C).

| Suite                              | Layer         | What it proves                                                                                                                                                                                                                           | Data (§4)                                                                                                                |
| ---------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `donation.test.ts`                 | `@regression` | Public wizard, track-page cancel, needs board urgency, filter chips, non-secure context — all `page.route`-mocked                                                                                                                        | none (no DB)                                                                                                             |
| `stock-donations.test.ts`          | `@critical`   | Warehouse staff open back-office stock-donations, registration staff are turned away, the campaign form offers no unit override                                                                                                          | two `donation_*_<run id>` CouchDB users scoped to SH001 (read-only there; no campaign submitted); deleted in afterAll; Z |
| `donation-fullstack.test.ts`       | `@critical`   | Donor ↔ staff: approve → QR → receive into stock → donor sees received; rejects (queue, scan station); donor edit / cancel / wrong-phone lookup; parcel tracking no. added later (DN-6); stock received → whole remainder still bookable | own `E2E Donation donor …` shelter + warehouse staff; campaign created through back-office; ledger teardown; Z           |
| `donation-fullstack-admin.test.ts` | `@critical`   | Campaign board lifecycle (create → public board → edit → hide → force cut-off → reopen); DN-5 slots (pickup full → freed, close/reopen, edit/delete, open whole day); counter walk-in                                                    | own `E2E Donation admin …` shelter + staff; campaign and slots through the UI; ledger teardown; Z                        |
| `donation-fullstack-race.test.ts`  | `@critical`   | Two donors press confirm together: last pickup trip, last capped drop-off place, last unit of a need — exactly one wins (`SLOT_FULL` / `NEED_FULL`)                                                                                      | own `E2E Donation race …` shelter + staff; campaigns and capped slots through the UI; ledger teardown; Z                 |

How the three full-stack suites obey §4:

- **Own shelter.** `provisionShelter` creates an `E2E Donation <tag> <run id>` shelter through the
  system-management UI (admin session, like `onsite-stations-flow`) and waits until the public
  plane serves it `open`. Campaigns, staff, slots and bookings live on it; SH001–SH004 are never
  touched.
- **Setup through the UI.** Campaigns via back-office จัดการความต้องการ (`createCampaignViaUi`),
  slots via ช่วงเวลารับของ (`addSlotViaUi`), bookings via the public wizard. Only the warehouse
  staff user is made with `createCouchUser` — there is no UI that creates users with an arbitrary
  role set; the rest is `couchReq` reads for assertions (and the shelter teardown).
- **Ledger-only teardown.** `RunLedger` (`node_modules/.cache/donation-e2e-created.json`, one
  entry per suite) records each shelter code, staff name and booking token the moment it exists;
  `teardownRun` removes exactly those: it cancels every still-open booking as its donor would
  (BFF `DELETE /api/public/v1/donations/{token}`, so FastAPI releases need and slot counters),
  waits for the shelter's `reserved` to drop to 0, `teardownShelter`s the shelter and deletes
  the staff. Idempotent — runs in afterAll and in the Z test.
- **Zero-leak Z test** (`expectRunGone`): shelter database and registry row gone, the shelter
  absent from the public needs board, staff users gone, every booking released
  (`cancelled`/`rejected`/`received`/…).
- **Gating.** `CAN_WRITE` / `READ_ONLY_REASON`, not `PW_BASE_URL`. `suspendRecaptcha` leases
  `config:app.recaptcha_enabled` off for the run (the last lease released restores the previous
  value; the switch is global to the stack — do not run these suites against a stack someone else is
  using for reCAPTCHA-dependent testing).
- **Residue the test side cannot remove:** the Mongo intake-buffer / `public_donations` rows of
  the run's bookings (no delete API; retention purges them on their TTL) and the closed
  `public_shelters` row (the worker's retention job drops it within minutes). A received donation
  is not reversible either — its `stock_ledger` row lives in the deleted shelter database, so it
  goes with it.
- **Rate limits.** nginx rate limits the donation routes per IP, and FastAPI allows 30 requests per
  minute per IP on every donation route. The three suites take an estimated 10–15 minutes together
  on a remote target (not yet measured on staging). Locally run them against `pnpm dev`:
  `PLAYWRIGHT_TEST_BASE_URL=http://localhost:5173 pnpm exec playwright test e2e/donation-fullstack.test.ts`
  (wait about a minute between two back-to-back runs: FastAPI's limiter is not loopback-exempt).

### 8.4 Distribution suites (`@distribution`)

Feature tag `@distribution`, layer `@critical`; none carries `@release` yet.

| Suite                                                  | What it proves                                                                                                                                                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `distribution/distribution-ticket-lifecycle.test.ts`   | Back-office ↔ desk: create → allocate → approve → dispatch → receive → hand out → close (Journey A: zero returns → COMPLETED; Journey B: warehouse credits only the verified return qty)                                                                     |
| `distribution/distribution-desk-access.test.ts`        | Who may do what: page access by role (every capability × flat/compound, SA, scope-only, cross-shelter) and VDU write permissions (no UI); v3 pool writes are in bulk-return-pool-access                                                                      |
| `distribution/distribution-desk-handover.test.ts`      | Tab 1 receive cargo, tab 2 ready meals (duplicate / menu-mismatch overrides, lot expiry, service day, history, preflight retry), tab 3 supplies and loans                                                                                                    |
| `distribution/distribution-desk-returns-close.test.ts` | Tab 4 loan returns (physical, lost/waived, offline, resume) and tab 5 shift close + warehouse hand-off (incl. the "card stays on the closed ticket" regression)                                                                                              |
| `distribution/distribution-desk-flow.test.ts`          | Across tabs (point filter, badges, live updates between desks, scan-first) and a compound-role DST working every tab                                                                                                                                         |
| `distribution/distribution-desk-volunteer.test.ts`     | Volunteer recipients (#650): pass-QR scan → meal logged as `volunteer:{ulid}`, repeat meal needs an override, deactivated pass selects nobody, volunteer loan issued and returned at the counter                                                             |
| `distribution/distribution-desk-staff.test.ts`         | Staff QR recipients (CR-211 AC-15): staff-card scan → meal logged as `user:{name}`, repeat meal needs an override, a volunteer-linked card is caught after the volunteer meal, lowercase payload resolves                                                    |
| `distribution/bulk-return-pool-flow.test.ts`           | Bulk return pool v3 lifecycle on both surfaces: open, add (board, detail, loan card), move, void, submit, receive, cancel; loans, entries and `stock_ledger` read back (BRP-F1 to F10, F10 = regression for the fixed stale detail sheet; fixme: loan drift) |
| `distribution/bulk-return-pool-storage.test.ts`        | Storage points (CR-139): a pool opened at one point and received into another, receive refuses a missing point; own shelter with two points (`shelterStoragePoints`, BRP-S1/S2)                                                                              |
| `distribution/bulk-return-pool-access.test.ts`         | Roles on the board (onsite DST, back-office WH / SC / SM) and the VDU matrix for pool, entry, move, void and receive-ledger writes (BRP-A, BRP-V1), incl. system_admin (BRP-A-SA)                                                                            |
| `distribution/bulk-return-pool-gap-isolation.test.ts`  | Regression for the fixed gap BRP-F11: an orphan move/void doc is skipped and shown as "รอซิงก์" instead of failing the pool board for the whole shelter; own worker and shelter so it can never poison the other specs                                       |

How they obey §4:

- **Own shelter.** The `shelter` worker fixture (`distribution/fixtures.ts`) creates an
  `E2E Distribution <ulid>` shelter through system management as the CouchDB admin and records
  it with `recordCreatedShelter`. Every test seeds at its own distribution point inside it, so
  tests never see each other's tickets. SH002 is only visited/read as "another shelter".
- **Setup.** Ticket-level prerequisites that are not the subject of a test (a ticket already
  dispatched, a meal already served, an open bulk return pool or a loan the pool tests start
  from) are written with the admin API — driving back-office for each of ~70 tests would
  dominate the run. The UI path itself is covered end to end by Journey A/B; every pool action
  that is the subject of a bulk return pool test (open, add, move, void, submit, receive,
  cancel) goes through the UI.
- **Storage points.** `bulk-return-pool-storage.test.ts` sets the worker option
  `shelterStoragePoints` (`test.use`); the `shelter` fixture then writes
  `common_areas.sub_storage` onto that run's own `E2E Distribution …` registry doc (admin API,
  refused for any other shelter) before any page loads. Playwright starts a separate worker, and
  so a separate shelter, for that spec; every other spec keeps a shelter without points.
- **Teardown by id.** Users and catalog items are recorded per scenario and deleted by id after
  each test; the shelter (registry master, database and its `shelter:{code}` grant on
  `registry`/`catalog`) is removed when the worker ends, then `assertRunLeftNothing` fails the
  run on any leak.
- **Known gaps** are `test.fixme('GAP: …')` (e.g. a scan code with stray digits selects a
  person by phone number).

Run them (preview build, local CouchDB with `pnpm seed:master` + `pnpm db:sync`):
`pnpm exec playwright test e2e/distribution`

### 8.5 Partner API suite (`@partner-api`)

`partner-api.test.ts` (+ `helpers/partner-api.ts`) drives EXT-001…012 end to end against the real
`/external/*` plane — FastAPI directly (`E2E_FASTAPI_URL`, default `http://localhost:9000`; on
staging the host nginx's `/public-api`), not through the BFF. It replaces running
`scripts/smoke_test_partner_api.py` by hand for these checks. Tags: `@smoke` (auth gate) and
`@critical` (everything that creates data); none carries `@release`. Both groups are in
`playwright.staging.config.ts`'s allowlist; budget about 3 minutes, mostly worker polling.

| Group       | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@smoke`    | S1: every endpoint refuses a missing or garbage token with 401 `invalid_token` and `WWW-Authenticate: Bearer`. S2: `/external/token` rejects a wrong `grant_type` (400), an unknown client (401 `invalid_client`) and a form-encoded body (422). No data created; runs on any target                                                                                                                                                                                                                                                                                                                      |
| `@critical` | A1 creates an `E2E partner <runId>` client with all eight scopes **through the UI**; A2 mints; A3 happy path of every EXT (booking create / idempotent replay / key reuse 409 / worker write / residency 404 / cancel twice); B1/B2 `accepts_booking` on EXT-003 / EXT-002 (+ `?accepts_booking=` filter) for a bookable and a not-bookable shelter; A3b cross-client isolation; B3/B4 EXT-008 on the not-bookable shelter (409 with `booking-write` alone, 201 → BOOKED → cancelled with `booking-bypass`); **A4 scope matrix**; A5 least privilege; A6–A8 edit scopes, revoke, delete through the UI; Z |

How they obey §4:

- **Own data.** The run creates its own `E2E partner <runId>` shelter (`createShelterViaUi`, pre-registration on),
  a second `E2E partner closed <runId>` shelter (pre-registration off: not bookable by the normal rule, #751)
  and its own clients (`E2E partner <runId>`, `E2E partner-iso <runId>`, `E2E partner-bypass <runId>`). Bookings use `fictitiousNationalId`.
- **Ledger.** `PartnerLedger` (`node_modules/.cache/partner-api-e2e-created.json`) records clients (BFF
  row id + `client_id`), shelters and bookings the moment they exist. `teardownPartnerRun` is idempotent
  and runs at the start of the next run, in the Z test and in afterAll: cancel still-open bookings as
  their client, **then wait until the worker has applied each cancel to the shelter DB** (a `cancel_requested`
  flag is only a request; deleting the shelter first would strand the Mongo row and the janitor would skip that
  client; a booking with no CouchDB doc is accepted as never written only after 40 s, i.e. well over ten 3 s worker ticks, an assumption of this wait; a ledgered booking that cannot be resolved to an id, replay included, stays unconfirmed and fails teardown) → `teardownShelter` → revoke + soft-delete every ledgered client. An EXT-008 create is ledgered
  **before** the request (client + `Idempotency-Key` + body, no booking id yet), resolved on 201 and dropped on a
  4xx, so a lost response is recovered by replaying the key. Both clients' **exact names** are ledgered before their
  create call too (`clientNames`); teardown first ledgers the listed client carrying one of those run-unique
  names, so a run killed between the create and the moment its id is known is still recovered (a lookup of the
  run's own recorded names, not a search). The UI-created client's id is ledgered as soon as it is visible in the
  reveal dialog (polled from the BFF list until it appears). Every EXT-008 call (create, replay, key reuse) has its
  own ledger intent, so a regression that made a second booking would still be cancelled. Client **secrets are never
  written to the ledger or logs**; a teardown that lost them (crash recovery) regenerates one through the BFF
  just to cancel the bookings. A1 closes the reveal dialog before any assertion, so failure screenshots / videos
  never capture the secret (the staging config keeps them on failure). `expectPartnerRunGone` (Z) asserts no shelter DB / registry row, no open public
  row, and no client left in the list.
- **Admin identity.** The staff BFF `/api/v1/thirdparty-clients` is called with a `bootstrapAdminSession()` cookie
  (CouchDB `_admin`, which the BFF treats as system admin) on local **and** staging, like every other `@critical`
  suite: provisioning the run's shelter needs `_admin` anyway (`createShelterViaUi`), so no `E2E_ADMIN_*`
  user is needed beyond `COUCHDB_ADMIN_URL`; the BFF adds `EXTERNAL_API_SECRET` toward FastAPI itself.
  The preview server therefore needs `FASTAPI_INTERNAL_URL` + `EXTERNAL_API_SECRET` (`frontend/.env`).
- **Approved exception to §4 rule 4.** Besides the UI, setup uses the BFF for the **secondary clients** (A3b cross-client
  isolation, B4 `booking-bypass`) and for the **scope matrix** (A4/A5: PATCH `allowed_scopes` eight times is not UI-worthy; A6 covers the
  edit-scopes dialog). Create / edit / revoke / delete of the main client still go through the UI.
- **FastAPI origin guard.** `partnerApiUrl()` uses `E2E_FASTAPI_URL` only on a remote run (`E2E_BASE_URL` set); a local
  run must stay on loopback and throws if a copied `.env` points `E2E_FASTAPI_URL` elsewhere. A remote run without
  `E2E_FASTAPI_URL` throws a clear error instead of falling back to localhost.
- **Scope matrix (A4).** For each of the nine scopes: PATCH `allowed_scopes` to _all minus that scope_ (BFF),
  mint a new token (it must not carry the scope), assert every endpoint that needs it answers 403
  `insufficient_scope` (EXT-006 without `occupancy-read` stays 200 with `occupancy_total: null`) and that every
  endpoint on another scope still answers. `booking-bypass` gates no endpoint: it is covered by a probe
  (`SCOPE_PROBES`), EXT-008 on the not-bookable shelter answers 409 `location_not_bookable` (not 403) without it, and a scope with
  neither an endpoint nor a probe fails the matrix. `pii-full` (CR-257) gates no endpoint either: its probe is EXT-012 still answering 200 in the masked shape (no `phone`) without it. EXT-007 / EXT-011 / EXT-012 always send `purpose` (checked before the scope).
- **Current token behaviour is asserted, not wished for (ADR 0002 §6).** `verify_thirdparty_token` trusts the JWT
  claims and never reads the DB, so a token minted before a scope removal (A6) or a revoke (A7) keeps working until
  it expires (3,600 s); only a token minted afterwards reflects the change. The edit / revoke dialogs say so too.
  If that policy changes, flip those two assertions.
- **EXT-011 after a cancel.** A cancelled, never-checked-in booking answers 404 `residency_not_found` (#710,
  CR-176). EXT-011 reads the Mongo `public_persons` projection, which lags the CouchDB write that
  `waitForWorkerWrite` polls, so the test first waits until public search (BFF `/occupants`, same projection) shows
  the CID as `cancelled` and asserts that hit has `checked_in_at: null` (the pre-fix projector stamped the cancel
  time there) before asserting the 404. It also asserts its own precondition (EXT-010 `CANCELLED`), so running it
  alone fails loudly. The matrix still probes EXT-011 with a fresh, never-booked CID so it does not depend on that
  booking. Deterministic backend guard: `backend/tests/test_thirdparty_residency.py`.
- **Per-location occupancy.** Only the summary's top-level `occupancy_total` needs `occupancy-read` (EXT-006, per
  `docs/data/api-contract.md`); each `locations[].occupancy_total` is exposed under `location-read` alone, and A4/A5
  assert exactly that.
- **Accepted leftovers in Mongo** (a browser cannot delete them; PII-free): `external_bookings` rows (cancelled; PII
  cleared by the worker), `third_party_access_logs`, `external_booking_idempotency` keys, and the soft-deleted
  `third_party_clients` rows. They are swept by the partner janitor (§9.C).
- **Permanent `audit_events` rows (CR-231).** Every public family search — the UI flow in `public-search-flow.test.ts`
  and the `public-cleanup.ts` polling helper — appends a `public.search` row (searcher `E2E …`, phone `0812345678`)
  to Mongo `audit_events`. That collection is append-only with no retention, so **these rows cannot be removed** and
  **contain test PII**. Run the suite against a throw-away Mongo (local `docker compose`, never a shared staging
  database) and keep the searcher name prefixed `E2E` so the rows stay recognisable. The polling helper refuses to run against a remote target (`E2E_BASE_URL`) unless
  `E2E_ALLOW_AUDIT_ROWS=true`.
- **EXT-012 (person search, #736).** E12-1…5 search by CID only (every booking in the run shares the same name and phone,
  so name / phone / passport searches are covered by `backend/tests/test_thirdparty_person_search.py`): a
  `pre_registered` hit is masked, has no `family_members` / `phone` / `passport_id` and never echoes the CID, the response is
  `no-store`, a missing `purpose` is 400, a one-character query is 422, and once the worker projected the cancel the
  same search returns an empty `result` (`cancelled` is dropped). The matrix probes it with a fresh CID: 200 with `result: []`.
  **CR-257:** the main client holds `pii-full`, so the masked tests (A3 EXT-007, E12-1) mint a token without it
  (`mintMaskedMain`, scopes restored right after); E12-6 asserts the full view with the main token — whole name, `id_card_type`,
  the CID itself (boolean check, never echoed), a phone and a `family_members` list, nothing `XXXX`. EXT-007 full mode has
  no in-shelter occupant in this run and is covered by `backend/tests/test_thirdparty_occupants.py`.
- EXT-011's 200 path needs someone really checked in and stays with the Python smoke script; here only 400 / 404.

Local run (the preview server must see `FASTAPI_INTERNAL_URL` and `EXTERNAL_API_SECRET`; `fastapi` and `worker`
images must be current — `docker compose up -d --build fastapi worker`):
`env -u E2E_BASE_URL PLAYWRIGHT_TEST_BASE_URL=http://localhost:4187 npx playwright test e2e/partner-api.test.ts`

### 8.6 Food sphere analysis suite (`@food-sphere`)

`food-sphere-analysis.test.ts` drives the supply "วิเคราะห์เสบียงอาหาร" tab (`/back-office/supply?tab=food-sphere`)
as SA, `warehouse_staff` and `supply_coordinator` of SH001. The page is only read, nothing is saved.
Assertions compare the page with itself (a status card's count vs the rows it filters to, the five
status counts vs "ของทั้งหมด"), so they hold on any seeded shelter; a shelter with no items skips the
data tests. Tag: `@critical` (it creates three throwaway `E2E FoodSphere` accounts, removed in
`afterAll` and asserted gone by the Z test) + `@food-sphere`, so it needs `CAN_WRITE` like the other
`@critical` suites. A second describe covers create / update / delete in its own `E2E FoodSphere CUD <run>`
shelter (never SH001 or the central catalog): `warehouse_staff` creates a group, turns a central group
into a shelter override, renames it, deactivates and reactivates it and edits a replenishment policy,
and `supply_coordinator` is refused with 403 for create, update and delete. Its `afterAll` drops the
shelter and accounts even after a red run, and the Z test asserts they are gone. It is in
`playwright.staging.config.ts`'s allowlist; budget about 1 minute.

```bash
pnpm test:e2e:food-sphere                     # build + run
playwright test e2e/food-sphere-analysis.test.ts --grep @food-sphere
```

## 9. Agent handoff

### 9.0 Rules for every agent (non-negotiable)

- **Data safety (§4).** Never run `@critical`, live-write suites, teardown helpers, DELETE endpoints,
  CouchDB admin writes or Mongo writes **unless your task explicitly says so**, and then only on the
  local docker stack with ledger-based teardown and a final zero-leak assertion. Never touch
  SH001–SH004 or `config:app`. An earlier run deleted other people's dev data through loose
  teardown — if you ever delete something you did not create, stop and report it.
- **Workspace.** Work in your own git worktree branched from `origin/develop`; never modify the
  main checkout. Copy `.env` and `frontend/.env` from it. `cd frontend && pnpm install --frozen-lockfile`.
- **Ports.** Never use or stop `:5173` (owner's dev server) or `:9000` (FastAPI container). Pick a
  unique preview port (e.g. `:4185`–`:4199`) and set `PLAYWRIGHT_TEST_BASE_URL`. Kill what you start.
- **Environment quirks** — see §1 known problems (ENOSPC, `--maxWorkers=2`).
- **Code rules.** `CLAUDE.md`, `frontend/CONTRIBUTING.md`, `frontend/CONVENTIONS.md` (layering,
  barrels, Svelte 5 runes, toast-only feedback). Load skills `frontend:testing-bestpractices`, and
  for `.svelte` edits `frontend:svelte-code-writer` + `frontend:svelte-core-bestpractices` +
  `frontend:civic-design-system`.
- **Spec changes.** Any change in the categories of `docs/change-management.md` §2 → stop and ask
  the owner how to track it before writing it.
- **Definition of done.** `pnpm lint`, `pnpm test` (`pnpm verify` runs the affected part before a push), `pnpm check`
  (0 errors, manual — not on the hook), `svelte-autofixer` clean on touched `.svelte`, plus the
  step's own acceptance below.
- **Git.** Conventional Commits ≤72 chars, lowercase after colon. Never `--no-verify` or
  `LEFTHOOK=0`. PR to `develop` with `gh`; the body says what changed, how it was verified (real
  command output), and lists any app bugs found.
- **App bugs found while testing** are not fixed silently: add a `test.fixme('GAP: …')` and list
  them in the PR body; the owner decides whether to fix them in a separate PR.
- **Report back**: PR URL, acceptance results, bugs found, data created/left, anything skipped.

### 9.A Coverage audit (read-only)

- **Goal:** know exactly what is and isn't proven for J1–J6 before writing anything.
- **Do:** for each journey, read the suites in §8 and the routes/components they hit. For every
  test record: what it proves, mocked vs live, roles used, data it writes, whether it obeys §4,
  whether it currently loads (`playwright test <file> --list`). Then list gaps against the §5
  template per journey, with a size estimate (S/M/L).
- **Allowed runs:** `--list` only, plus `@regression`/mocked suites on your own preview port.
- **Deliverable:** one PR that updates §8 of this README with a per-journey coverage table and a
  gap list (ordered by risk), and fixes the `completeUserOnboarding` import so `--list` works
  repo-wide. No other code changes.
- **Acceptance:** `npx playwright test --list` loads for the whole repo; every J1–J6 row has a
  verified coverage + gap list; unsafe suites are named.

### 9.B Close the gaps (three agents in parallel, after A is merged)

Split by code area so branches don't conflict:

| Agent | Journeys      | Feature tag                     | Notes                                                                                                                                                 |
| ----- | ------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1    | J1 (+J2 tags) | `@public`, `@pre-register`      | render/error contracts for `/`, `/shelters`, `/search`; add `@release` to the J2 tests that represent the journey                                     |
| B2    | J3, J4        | `@onsite`                       | rewrite Station 1 → 2 → 3 on an own `E2E` shelter (toggle medical screening through its UI); replace or quarantine `registration-evacuee`; real roles |
| B3    | J5, J6        | `@back-office`, `@system-admin` | evacuee/household management flows; admin creates and edits a shelter, then it appears where it should (registry, public projection)                  |

Each B agent, for the suites it touches:

- applies the §5 template and §3 tags (`@release` on the journey tests, one layer tag each);
- tags unsafe tests it cannot fix `@quarantine` and adds `grepInvert: /@quarantine/` to the configs
  if not present;
- may run its own `@critical` tests **only** on the local docker stack, ledger teardown, zero-leak
  assertion at the end;
- fixes the `pnpm test:e2e:*` exit hang if it hits it (first agent to fix it notes it in the PR).

**Acceptance per agent:** its journeys' `@release` tests green once on the local stack; zero-leak
assertion green; `--list` shows every touched test with exactly one layer tag; app bugs found are
`test.fixme('GAP: …')` and listed.

### 9.C Pipeline (after B is merged) — **done in Step C PR**

- `playwright.staging.config.ts`: `grep: /@critical|@smoke/`, `grepInvert: /@quarantine/`,
  workers=1, `globalTimeout` 2 h (run went past 30 min in build #64). `@critical` suites only run their live writes when the
  `tent-staging-e2e-env` credential sets `ALLOW_REMOTE_WRITES=true` (exactly `true`; `CAN_WRITE`
  in `helpers/e2e-env.ts`). `public-search-flow` / `public-shelters-filter` now create and tear
  down their own per-run data on such a run too (zero-leak Z test each); only `public-home-flow`
  is still gated on `IS_REMOTE` and shows as skipped. The `@donation` suites (§8.3 —
  `donation-fullstack*.test.ts`, `stock-donations.test.ts`) are in the allowlist too: each
  builds its own `E2E Donation …` shelter, suspends reCAPTCHA for its run (restored in
  afterAll) and ends with a Z test; budget an estimated 10–15 min of the 30 (not yet measured on staging).
- `Jenkinsfile.e2e-staging` / `scripts/run-staging-e2e.sh`: fail the job on Playwright failure.
  ~~Post GitHub commit status context **`staging/e2e`** on `DEPLOY_COMMIT` (pending →
  success/failure/error). Credential: `tent-github-status-token`.~~ _Superseded by decision
  2026-10-09: no commit status is posted; the "Staging E2E Report" is reviewed manually._
- Root `Jenkinsfile`: removed `catchError → UNSTABLE`; ~~**wait+propagate** on `tent-e2e-staging`
  so a red E2E fails the staging deploy job.~~ _Superseded by decision 2026-10-09: now
  `wait: true, propagate: false`, so the deploy stays green when the deploy itself succeeded._
  _Since 2026-10-21: `wait: false` — the deploy job no longer holds its executor for the
  15–30 min run; `tent-e2e-staging` posts its own result to Discord (ci/README.md)._
- Staging janitor: `scripts/staging-e2e-janitor.mjs` + `scripts/run-staging-e2e-janitor.sh` +
  `Jenkinsfile.e2e-janitor` — deletes only registry shelters whose **name starts with `E2E`** and
  are older than N hours; default **dry-run**; logs every id. Credential:
  `tent-staging-couch-admin-url`. Owner adds the Jenkins cron (keep dry-run until listings look right).
- Partner Mongo janitor: `worker/src/worker/cli/e2e_partner_janitor.py` (`e2e-partner-janitor`), run by the
  extra stage **Partner Mongo janitor** of `Jenkinsfile.e2e-janitor` (same `MODE` / `MAX_AGE_HOURS`, `tent-staging-ssh`,
  over ssh into the `worker` container — the only place staging Mongo is reachable). It sweeps what the
  `@partner-api` suite (§8.5) cannot delete: it selects **third-party clients only** whose name starts with `E2E `
  and whose `created_at` is older than the age gate, then (if still active) revokes them and deletes their
  `external_booking_idempotency`, `third_party_access_logs`, terminal `external_bookings` (`written` / `cancelled` /
  `rejected`) and finally the client row. A client with an in-flight booking (`pending`, uncommitted, `cancel_requested`
  or an unreconciled terminal row) is skipped whole (the worker may be writing it to CouchDB). **Stranded-booking
  exception (owner-approved):** an in-flight row is swept with its client when BOTH (a) its shelter database
  `shelter_<code>` no longer exists (a read-only CouchDB `GET /shelter_<code>`; only an HTTP 404 counts as gone, so any
  other status, auth failure or connection error counts as "still exists") AND (b) its `updated_at` (else `created_at`)
  is older than the age gate. This covers the e2e teardown deleting the shelter before the worker can apply a cancel;
  if any in-flight row fails either condition the whole client is still skipped. Stranded rows are reported on a
  separate `of which N stranded booking(s)` log line. Default **dry-run**; logs only name, `client_id`, age and row
  counts. The janitor never writes to CouchDB (the shelter janitor owns that), and never touches clients not named
  `E2E …` or other clients' data. Inside the worker container use
  `uv run --no-sync --project worker e2e-partner-janitor …`. Locally:
  `DATABASE_URI=mongodb://localhost:27017/tentdb uv run --project worker e2e-partner-janitor --max-age-hours=0 --dry-run`
  (`0` combined with `--execute` is refused unless every `DATABASE_URI` host is local; Jenkins requires a positive
  integer). Keep `MODE=dry-run` until the listing shows only `E2E partner …` clients.
- Prod: `playwright.prod.config.ts` + `scripts/run-prod-e2e.sh`; root `Jenkinsfile` / `Jenkinsfile.prod`
  run `@prod` after deploy (`E2E_BASE_URL=https://shelter.psu.ac.th`, credential
  `tent-prod-e2e-env`). Failure fails the job and prints an ALERT line; the root `Jenkinsfile`,
  `Jenkinsfile.e2e-staging` and `Jenkinsfile.e2e-janitor` also post Discord notifications (setup:
  [`ci/README.md`](../../ci/README.md)).
- **Owner follow-ups (not in code):** ~~enable `main` branch protection requiring status
  `staging/e2e`; provision `tent-github-status-token`, `tent-staging-couch-admin-url`,
  `tent-prod-e2e-env`;~~ provision `tent-staging-couch-admin-url` and `tent-prod-e2e-env`; fill
  `tent-staging-e2e-env` per `frontend/e2e/.env.example` (no provisioned search/shelter fixture is
  needed on a writable run); schedule the janitor job. (`tent-github-status-token` is no longer
  needed; decision 2026-10-09.)
- **Staging reachability (verified 2026-10-10):** the Jenkins container reaches CouchDB only via
  the host nginx. Use `/sync` (`COUCHDB_ADMIN_URL=https://…@shelter.importstar.dev/sync`): once
  `/couch` goes to the app
  ([SETUP-CENTRAL step 6](../../docs/couchdb-replication/SETUP-CENTRAL.md)) it refuses this
  password. FastAPI's staff routes are reachable only via the host nginx's `/public-api/`
  (`E2E_FASTAPI_URL`). Without `E2E_FASTAPI_URL` every
  pre-register live-write group skips rather than leak central-queue documents. That
  `/public-api/` location predates CR-063 — if it is removed, give the e2e runner another route
  to FastAPI first. `Dockerfile.e2e-staging`'s image tag must equal the locked
  `@playwright/test` version.
- **Acceptance:** ~~a staging deploy with a deliberately broken journey shows a red commit status and
  (once protection is on) blocks the `main` merge; a clean deploy is green;~~ a staging deploy with a
  deliberately broken journey leaves the deploy job green and a red `tent-e2e-staging` build with a
  failing Staging E2E Report; a clean run is green; the janitor dry-run lists only `E2E` shelters.

### Decision (2026-10-09) — manual review for now

Staging E2E runs automatically after every staging deploy (`tent-e2e-staging`, triggered with
`wait: false` since 2026-10-21 — it reports its own result to Discord), but it is **not** an automatic gate: no GitHub commit status is
posted and `main` branch protection does not require one. A person reads the "Staging E2E Report"
in Jenkins and decides whether to promote `staging` → `main`. Credential `tent-github-status-token`
is no longer needed; `tent-staging-e2e-env` still is. Re-introducing the automatic gate later means
restoring the status stage/post blocks and setting `propagate: true`.
