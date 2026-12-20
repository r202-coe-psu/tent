"""Sync worker entry point.

Every task runs as a ``JobRunner`` job (CR-270 phase 2, FR-2.2): one supervised loop per
job with a heartbeat, and shutdown cancels all of them. ``bootstrap`` is a job of its own
(FR-2.4): inbound drains and retention (role grants included) start at once, while ``projection-feeds`` waits for it — bootstrap records each DB's
``update_seq`` before scanning and checkpoints it afterwards, so a tail running alongside
would start from the old checkpoint and be overwritten.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys

from tent_model import close_db, init_db

from worker.audit_diff import configure_audit_diff
from worker.config import Settings, load_settings
from worker.couch.bootstrap import maybe_bootstrap
from worker.couch.client import CouchClient
from worker.inbound.donations import DonationDrain
from worker.inbound.external_bookings import ExternalBookingDrain
from worker.inbound.m5_transfers import M5TransferDrain
from worker.inbound.m6_withdrawals import M6WithdrawalDrain
from worker.inbound.search_audit import SearchAuditDrain
from worker.inbound.shift_responses import ShiftResponseDrain
from worker.inbound.volunteer_applications import VolunteerApplicationDrain
from worker.inbound.volunteer_profile_updates import VolunteerProfileUpdateDrain
from worker.inbound.volunteer_schedule_actions import VolunteerScheduleActionDrain
from worker.listeners.registry import REGISTRY_WATCH_SECONDS, ListenerManager
from worker.retention.job import retention_job
from worker.runtime import (
    Job,
    JobContext,
    JobRunner,
    load_runtime_settings,
    run_until_signal,
)
from worker.runtime.settings import DEFAULT_BOOTSTRAP_MAX_ATTEMPTS

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

BOOTSTRAP_JOB = "bootstrap"
FEEDS_JOB = "projection-feeds"


def build_jobs(
    couch: CouchClient,
    settings: Settings,
    *,
    force_bootstrap: bool,
    manager: ListenerManager | None = None,
    bootstrap_max_attempts: int = DEFAULT_BOOTSTRAP_MAX_ATTEMPTS,
) -> list[Job]:
    """Every job of ``sync-worker`` (print housekeeping lives in ``jobs-worker``, FR-5.5)."""
    manager = manager or ListenerManager(couch)

    async def bootstrap(_ctx: JobContext) -> None:
        await maybe_bootstrap(couch, force=force_bootstrap)

    async def reconcile_feeds(_ctx: JobContext) -> None:
        # Starts the registry (+ catalog) and shelter feeds on the first tick, then
        # reconciles them with the registry — the old `registry-watch` loop.
        await manager.start()

    return [
        # Retried with back-off, but a bootstrap that keeps failing exits the worker (as the
        # pre-runner code did): the feeds wait for it, so the probe alone would stay healthy.
        Job(
            BOOTSTRAP_JOB,
            run=bootstrap,
            once=True,
            max_attempts=bootstrap_max_attempts,
        ),
        Job(
            FEEDS_JOB,
            run=reconcile_feeds,
            period=REGISTRY_WATCH_SECONDS,
            after=BOOTSTRAP_JOB,
            on_stop=manager.stop_all,
        ),
        DonationDrain(couch).job(),
        SearchAuditDrain(couch).job(),
        VolunteerApplicationDrain(couch).job(),
        ShiftResponseDrain(couch).job(),
        VolunteerProfileUpdateDrain(couch).job(),
        VolunteerScheduleActionDrain(couch).job(),
        ExternalBookingDrain(couch).job(),
        M5TransferDrain(couch, settings).job(),
        M6WithdrawalDrain(couch, settings).job(),
        retention_job(couch),
    ]


async def run(*, force_bootstrap: bool, bootstrap_only: bool) -> int:
    settings = load_settings()
    configure_audit_diff(
        enabled=settings.audit_diff_enabled,
        public_writer=settings.public_writer_name,
    )
    await init_db(settings.mongodb_uri)
    couch = CouchClient(settings)
    try:
        if bootstrap_only:
            await maybe_bootstrap(couch, force=True)
            logger.info("Bootstrap-only complete — exiting")
            return 0
        runtime_settings = load_runtime_settings(os.environ)
        runner = JobRunner(
            build_jobs(
                couch,
                settings,
                force_bootstrap=force_bootstrap,
                bootstrap_max_attempts=runtime_settings.bootstrap_max_attempts,
            ),
            settings=runtime_settings,
        )
        logger.info("Sync worker running — Ctrl+C to stop")
        return await run_until_signal(runner)
    finally:
        await couch.close()
        await close_db()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="CouchDB → MongoDB public read-model sync worker"
    )
    parser.add_argument(
        "--bootstrap",
        action="store_true",
        help="Force full bootstrap scan before starting continuous sync",
    )
    parser.add_argument(
        "--bootstrap-only",
        action="store_true",
        help="Run a full bootstrap scan then exit (no continuous _changes tail)",
    )
    args = parser.parse_args()
    sys.exit(
        asyncio.run(
            run(force_bootstrap=args.bootstrap, bootstrap_only=args.bootstrap_only)
        )
    )


if __name__ == "__main__":
    main()
