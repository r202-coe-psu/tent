# 0004. FastAPI Gateway, Node as a Proxy, and Deploy Profiles

- Status: proposed — becomes accepted when [draft CR fastapi-gateway](../changes/draft-fastapi-gateway-architecture.md) is approved
- Date: 2026-12-31
- Amends: [ADR-0002](0002-partner-integration-architecture.md) §2 and §7, [ADR-0003](0003-outbound-integration-plane.md) (constraint "FastAPI holds no CouchDB credentials")
- Replaces, once approved: [CR-064](../changes/01-core/CR-064-edge-disaster-continuity.md) OD-1 (edge image without FastAPI), the direct browser → CouchDB path delivered by [CR-033](../changes/01-core/CR-033-remote-first-architecture-program-index.md) Package 8, and `EDGE_MODE` of [CR-171](../changes/01-core/CR-171-users-edge-shelters-soft-delete.md) FR-13

## Context

Today three things can reach CouchDB for staff work: the browser (through `/couch/`), the SvelteKit Node process, and the Python worker. Measured on 2026-12-31:

- The Node process faces the internet **and** holds the CouchDB server-admin password, at central and on every edge. 187 of 222 BFF routes can use that password.
- `/couch/` is open to every client, including `/couch/_utils`.
- MongoDB publishes no port in production, but it has no password and shares one network with Node, while its projections hold personal data in plain text (CR-257).
- Business rules run in the browser and in Node, so there is no single place to authorise, log or switch off a feature.

Stakeholders also have more confidence in Python than in Node for the process that holds the data.

## Decision

1. **FastAPI is the only application path to a database.** Browsers and Node never talk to CouchDB or MongoDB. Screens that still read and write documents themselves do so through a narrow FastAPI gateway until their rules have moved. The Python workers and the edge replicator keep their own direct access.
2. **Node is a proxy.** It serves the SPA and forwards requests with the user's own cookie. It holds no database credential and no business rule.
3. **One codebase, two roles.** The same image runs as `API_ROLE=staff` (CouchDB) or `API_ROLE=public` (MongoDB, partners, outbound M5/M6). One container never holds the credentials of both. The public role therefore still satisfies ADR-0002: it holds no CouchDB credential.
4. **FastAPI verifies the user, not Node.** The staff role checks the session with CouchDB on every request and does user work with that user's session, so `validate_doc_update` stays the last gate. A shared secret from Node never grants access to staff data.
5. **A deploy profile says what a machine is.** `DEPLOY_PROFILE=central|edge` decides which modules load. Edge runs Node, the staff role and CouchDB; it has no MongoDB and no public role.
6. **Three separate switches.** The profile (permanent), modules on/off (permanent) and the migration route `legacy|fastapi` (temporary). The profile always wins, FastAPI enforces, and the UI only hides. All are environment values; a change needs a restart.
7. **Networks are separated.** Node can reach FastAPI only. MongoDB publishes no port in production and stays without a password, so this separation is what keeps Node away from it.

## Considered options

- **Node as the gateway.** About a third of the work and nothing new on the edge, because the rules are already TypeScript. Rejected: the process facing the internet would keep a CouchDB credential.
- **A second, separate FastAPI service.** Same work as the chosen option, plus a second codebase to patch and release. Rejected: two roles of one image give the same separation at run time.
- **An internal second Node service.** Gives the same separation, but one Node flaw could pass both layers. Rejected.
- **Switches stored in CouchDB and changed live.** Rejected for now: an edge that is offline could not receive or safely override them. Reopen if restarts become a problem in the field.

## Consequences

- Staff rules move from TypeScript to Python: about 77,000 lines to write and review, tests included (estimate).
- **The security gain arrives in steps.** Routing through the gateway closes direct CouchDB access first; Node gives up the admin password once all its routes have moved; rules that run in the browser can be bypassed by a signed-in user until they have moved too. Migration switches therefore need an end date.
- Anonymous writes that must land in CouchDB (shelter booking, donations, volunteers) go to the staff role with the limited `public_writer` account, because the public role holds no CouchDB credential.
- A compromised Node can still act as any user whose session passes through it during the attack, including an administrator. Shorter sessions, step-up MFA and audit logs limit this; the gateway does not remove it.
- Closing `/couch/` is not enough: `/sync/` proxies the same CouchDB for edge replication and must accept replication accounts only.
- FastAPI must start without MongoDB in the staff role. Today it cannot.
- Every edge gains one container.
- Unchanged: CouchDB stays the source of truth, document shapes, edge replication, network-only cutover (CR-064 OD-2), re-login after cutover (OD-3), and the CR-033 rules for disconnected state and retries.
