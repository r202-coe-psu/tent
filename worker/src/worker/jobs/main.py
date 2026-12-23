"""``jobs-worker`` entry point (CR-270 phase 5, FR-5.1 / FR-5.2).

One ``JobRunner`` with a separate periodic loop per job — ``import-shelter``,
``shelter-close``, ``print-housekeeping`` — each POSTing an existing SvelteKit internal
route (FR-5.3). A job whose token env is unset is left out (logged). ``edge-users-copy``
stays its own container (CR-270 D3, FR-5.9). Central only — not in the edge compose (FR-5.8).
"""

from __future__ import annotations

import asyncio
import logging
import os
import sys
from collections.abc import Mapping

from worker.jobs.import_shelter import import_shelter_job
from worker.jobs.shelter_close import shelter_close_job
from worker.printing.housekeeping import print_housekeeping_job
from worker.runtime import Job, JobRunner, load_runtime_settings, run_until_signal

logger = logging.getLogger(__name__)


def build_jobs(env: Mapping[str, str]) -> list[Job]:
    """Every enabled job of ``jobs-worker``."""
    candidates = (
        import_shelter_job(env),
        shelter_close_job(env),
        print_housekeeping_job(env),
    )
    return [job for job in candidates if job is not None]


async def run(env: Mapping[str, str]) -> int:
    jobs = build_jobs(env)
    if not jobs:
        logger.warning("jobs-worker: no job enabled — every token env is unset")
    runner = JobRunner(jobs, settings=load_runtime_settings(env))
    logger.info("jobs-worker running — Ctrl+C to stop")
    return await run_until_signal(runner)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    # import-shelter polls every 3 s: httpx INFO would log every empty 204.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    sys.exit(asyncio.run(run(os.environ)))


if __name__ == "__main__":
    main()
