"""``jobs-worker`` (CR-270 phase 5, #1641): timers that POST SvelteKit internal routes.

Each job only schedules + calls an existing ``/api/internal/...`` route (FR-5.3); the work
itself (shelter import CR-123/126, shelter close CR-243, print housekeeping CR-222) stays in
the frontend. Entry point: ``worker.jobs.main``.
"""
