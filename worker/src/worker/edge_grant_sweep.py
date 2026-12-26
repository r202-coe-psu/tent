"""``edge-grant-sweep`` — revoke expired coordinator grants on an edge while central is down (CR-242).

Central's retention sweep (``role_grants.py``) revokes a grant when it expires, but that
revision cannot reach the edge while the WAN is down, so the role would keep working there
for as long as the outage lasts. This service runs on the edge, talks to the edge's CouchDB
only (no MongoDB, no sync-worker jobs) and every ``EDGE_GRANT_SWEEP_INTERVAL`` seconds:

1. asks central ``GET <SYNC_URL>/_up``; one CouchDB ``"status":"ok"`` resets the outage count;
2. removes the revisions it wrote during an outage once central's revision has arrived next
   to them (always, whatever the state of central): CouchDB refuses the login of a user doc
   that has conflicts;
3. revokes this shelter's expired grants, only when central has been unreachable for at least
   ``EDGE_GRANT_SWEEP_AFTER`` seconds in a row. Revoking while the WAN works would conflict
   with central's own revocation every time.

It is the only writer of ``_users`` on an edge that is exempt from EDGE_MODE (FR-11). Every
revision it writes carries ``edge_revoked_at``, which is how step 2 tells it from central's.

    COUCHDB_URL=… COUCHDB_USER=… COUCHDB_PASSWORD=… SHELTER_CODE=SH001 SYNC_URL=… \\
        uv run --project worker edge-grant-sweep
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from worker.config import load_settings
from worker.couch.client import CouchClient
from worker.role_grants import (
    USERS_DB,
    apply_revocations,
    build_grant_audit,
    grants_to_revoke,
    write_grant_audit,
)
from worker.timeutil import iso_utc

logger = logging.getLogger("edge-grant-sweep")

ACTOR = "edge-worker"
EDGE_REVOKED_AT = "edge_revoked_at"
DEFAULT_INTERVAL_SECONDS = 60
DEFAULT_AFTER_SECONDS = 900
PROBE_TIMEOUT_SECONDS = 5.0
WRITE_ATTEMPTS = 3
#: No fallback for any of them: ``load_settings`` defaults to a CouchDB on localhost, and this
#: service must never write to a server nobody named.
REQUIRED_ENV = (
    "COUCHDB_URL",
    "COUCHDB_USER",
    "COUCHDB_PASSWORD",
    "SHELTER_CODE",
    "SYNC_URL",
)

Revoked = list[tuple[dict[str, Any], str]]


@dataclass(frozen=True)
class SweepConfig:
    shelter_code: str
    sync_url: str
    interval: int = DEFAULT_INTERVAL_SECONDS
    after: int = DEFAULT_AFTER_SECONDS


def load_config(env: Mapping[str, str]) -> SweepConfig:
    missing = [name for name in REQUIRED_ENV if not env.get(name, "").strip()]
    if missing:
        raise SystemExit(f"edge-grant-sweep: missing env {', '.join(missing)}")
    sync_url = env["SYNC_URL"].strip().rstrip("/")
    if not sync_url.startswith(("http://", "https://")):
        # A URL that can never answer would read as "central is down" for ever.
        raise SystemExit(
            "edge-grant-sweep: SYNC_URL must start with http:// or https://"
        )
    interval = int(env.get("EDGE_GRANT_SWEEP_INTERVAL") or DEFAULT_INTERVAL_SECONDS)
    after = int(env.get("EDGE_GRANT_SWEEP_AFTER") or DEFAULT_AFTER_SECONDS)
    if interval < 1 or after < 0:
        raise SystemExit(
            "edge-grant-sweep: EDGE_GRANT_SWEEP_INTERVAL must be >= 1 and "
            "EDGE_GRANT_SWEEP_AFTER >= 0"
        )
    return SweepConfig(env["SHELTER_CODE"].strip(), sync_url, interval, after)


async def central_up(http: httpx.AsyncClient, sync_url: str) -> bool:
    """Whether CouchDB itself answers at ``sync_url`` (``central_up`` of ``edge-watchdog.sh``).

    HTTP 200 is not enough: after a DNS cutover the name points at this edge, whose web app
    answers 200 with HTML.
    """
    try:
        async with asyncio.timeout(PROBE_TIMEOUT_SECONDS):
            response = await http.get(f"{sync_url}/_up")
        body = response.json() if response.status_code == 200 else None
    except httpx.HTTPError, TimeoutError, ValueError:
        return False
    return isinstance(body, dict) and body.get("status") == "ok"


def own_grants(doc: dict[str, Any], shelter_code: str) -> list[dict[str, Any]]:
    grants = doc.get("role_grants")
    if not isinstance(grants, list):
        return []
    return [
        g
        for g in grants
        if isinstance(g, dict) and g.get("shelter_code") == shelter_code
    ]


def own_expired_grants(
    doc: dict[str, Any], *, shelter_code: str, now: datetime
) -> Revoked:
    """This shelter's expired grants (FR-6), and nothing else.

    ``grants_to_revoke`` gets no profiles, so only its expiry rule applies. Filtering its result
    by shelter is what keeps the edge off the grants and roles of other shelters.
    """
    return [
        (grant, reason)
        for grant, reason in grants_to_revoke(doc, now=now)
        if grant.get("shelter_code") == shelter_code
    ]


def _parse_ts(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed


def latest_granted_at(
    docs: Iterable[dict[str, Any]], shelter_code: str
) -> datetime | None:
    stamps = [
        stamp
        for doc in docs
        for grant in own_grants(doc, shelter_code)
        if (stamp := _parse_ts(grant.get("granted_at"))) is not None
    ]
    return max(stamps, default=None)


def _describe(exc: Exception) -> str:
    """An error without its text: httpx puts the URL, so the user's name, in the message."""
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code}"
    return type(exc).__name__


class EdgeGrantSweeper:
    def __init__(
        self,
        couch: CouchClient,
        http: httpx.AsyncClient,
        config: SweepConfig,
        *,
        monotonic: Callable[[], float] = time.monotonic,
        utcnow: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._couch = couch
        self._http = http
        self._config = config
        # The length of the outage must not depend on the wall clock (NTP steps, RTC reset);
        # ``utcnow`` is only for comparing with ``expires_at`` / ``granted_at``.
        self._monotonic = monotonic
        self._utcnow = utcnow
        #: Memory only: a restart starts the count again, so it can only revoke later (FR-5).
        self._down_since: float | None = None

    async def check_central(self) -> bool:
        """Probe central once. True when it has now been down for long enough to revoke."""
        up = await central_up(self._http, self._config.sync_url)
        at = self._monotonic()
        if up:
            if self._down_since is not None:
                logger.info("central answers again after %ds", at - self._down_since)
            self._down_since = None
            return False
        if self._down_since is None:
            self._down_since = at
            logger.warning(
                "central does not answer; revoking expired grants if this lasts %ds",
                self._config.after,
            )
        return at - self._down_since >= self._config.after

    async def run_round(self) -> None:
        # Before anything that needs the edge's CouchDB, so its errors cannot skew the count.
        outage = await self.check_central()
        # Collected before writing: updating docs mid-iteration would shift the pages.
        docs = [
            doc
            async for doc in self._couch.iter_all_docs(USERS_DB, conflicts=True)
            if doc.get("_conflicts") or own_grants(doc, self._config.shelter_code)
        ]
        for doc in docs:
            if doc.get("_conflicts"):
                await self._guarded(self.resolve_conflict(doc), doc["_id"])
        if outage:
            await self.revoke_expired(docs)

    async def _guarded(self, work: Any, doc_id: str) -> None:
        """One account that fails is logged and must not stop the others."""
        try:
            await work
        except Exception as exc:  # noqa: BLE001 - tried again next round
            logger.error("Failed to process %s: %s", doc_id, _describe(exc))

    # --- conflicts (FR-8) ----------------------------------------------------

    async def resolve_conflict(self, doc: dict[str, Any]) -> None:
        """Delete the live revisions this service wrote, if central's is there to take over.

        Which one is winning does not matter. ``_conflicts`` lists live revisions only, so a
        sibling that is a tombstone never counts as "central's"; a soft-deleted account is an
        ordinary live revision and does.
        """
        leaves = [doc]
        for rev in doc["_conflicts"]:
            leaf = await self._couch.get_doc_rev(USERS_DB, doc["_id"], rev)
            if leaf is not None and not leaf.get("_deleted"):
                leaves.append(leaf)  # only what was read counts as able to take over
        ours = [leaf for leaf in leaves if leaf.get(EDGE_REVOKED_AT)]
        if not ours or len(ours) == len(leaves):
            return
        rows = await self._couch.bulk_docs(
            USERS_DB,
            [{"_id": d["_id"], "_rev": d["_rev"], "_deleted": True} for d in ours],
        )
        failed = [row["error"] for row in rows if row.get("error")]
        if failed:
            logger.warning("Conflict not cleared, trying again next round: %s", failed)
            return
        logger.info("Cleared a conflict: removed %d edge revision(s)", len(ours))

    # --- revocation (FR-6, FR-7, FR-9, FR-10) --------------------------------

    async def revoke_expired(self, docs: list[dict[str, Any]]) -> None:
        now = self._utcnow()
        code = self._config.shelter_code
        latest = latest_granted_at(docs, code)
        if latest is not None and now < latest:
            logger.warning(
                "Clock %s is behind the latest granted_at %s: revoking nothing this round",
                iso_utc(now),
                iso_utc(latest),
            )
            return
        for doc in docs:
            if own_expired_grants(doc, shelter_code=code, now=now):
                await self._guarded(self._revoke_and_audit(doc["_id"], now), doc["_id"])

    async def _revoke_and_audit(self, doc_id: str, now: datetime) -> None:
        audits = [
            build_grant_audit(
                user_id=doc_id, grant=grant, reason=reason, now=now, actor=ACTOR
            )
            for grant, reason in await self._revoke(doc_id, now)
        ]
        # Logged before the audits are written: if the process dies in between, this line and
        # ``edge_revoked_at`` on the account are what a backfill has (as CR-213 FR-14).
        for audit in audits:
            logger.info(
                "Revoked an expired grant: role=%s expires_at=%s edge_revoked_at=%s audit=%s",
                audit["context"]["role"],
                audit["context"]["expires_at"],
                audit["occurred_at"],
                audit["_id"],
            )
        for audit in audits:
            await write_grant_audit(self._couch, audit)

    async def _revoke(self, doc_id: str, now: datetime) -> Revoked:
        """Read-modify-write one account; the grants removed, empty if there was nothing to do.

        Not ``CouchClient.update_doc``: every attempt must also see whether a conflict arrived.
        """
        for _ in range(WRITE_ATTEMPTS):
            current = await self._couch.get_doc(USERS_DB, doc_id, conflicts=True)
            # A doc in conflict already fails login. Marking central's revision next to an
            # edge one would leave no unmarked sibling, and the conflict could not be cleared.
            if current is None or current.get("_conflicts"):
                return []
            revoked = own_expired_grants(
                current, shelter_code=self._config.shelter_code, now=now
            )
            if not revoked:
                return []
            changed = {
                **apply_revocations(current, revoked),
                EDGE_REVOKED_AT: iso_utc(now),
            }
            try:
                await self._couch.put_doc(USERS_DB, changed, retry_conflict=False)
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code != 409:
                    raise
                continue  # the doc moved: derive the change again from what is there now
            return revoked
        logger.warning("An account kept changing; revoking it next round")
        return []

    async def run(self) -> None:
        logger.info(
            "started for %s: every %ds, revoking after central is down %ds",
            self._config.shelter_code,
            self._config.interval,
            self._config.after,
        )
        while True:
            try:
                await self.run_round()
            except Exception as exc:  # noqa: BLE001 - the next round starts afresh
                logger.error("Round failed: %s", _describe(exc))
            await asyncio.sleep(self._config.interval)


async def _amain() -> None:
    config = load_config(os.environ)
    couch = CouchClient(load_settings())
    try:
        async with httpx.AsyncClient(follow_redirects=False) as http:
            await EdgeGrantSweeper(couch, http, config).run()
    finally:
        await couch.close()


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    # httpx logs every request at INFO, with the account name in the URL.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    try:
        asyncio.run(_amain())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
