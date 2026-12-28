"""Version of the CouchDB -> MongoDB projection output.

``PROJECTION_VERSION`` is stored in Mongo (``_worker_meta``) after every successful
full bootstrap. On start the worker compares the stored value with this constant and,
when the stored one is missing or lower, re-runs the full bootstrap before resuming
``_changes`` — so a deploy that changes what projectors write also fixes the rows of
idle shelters that no change event would ever touch.

BUMP THIS (``+= 1``) in the same PR whenever you change what any projector or
``refresh_*`` aggregation WRITES to a ``public_*`` / ``shelter_*`` collection:

* a field is added, removed, renamed or re-typed
  (e.g. ``occupancy_breakdown.gender_unspecified``);
* the semantics of an existing field change (a different filter, mask, bucket or formula);
* a new doc type starts being projected, or an existing one starts/stops being filtered out.

Do NOT bump for changes that do not alter stored output (refactors, logging, tests,
read-side FastAPI changes). Never decrement it. Bumping costs one full bootstrap scan
per deploy, so batch related projector changes into one bump per release when possible.
"""

#: 6 — CR-185 (``public_jobs.is_urgent``, #709).
#: 7 — CR-172 (``public_donations.reject_reason`` / ``reject_reason_code``) and CR-174
#: (``public_donations.items_declared[].review_status`` / ``review_reason_code`` /
#: ``review_reason``). Both shipped unreleased on one branch, so one bump covers both.
#: 8 — #791 (``shelter_occupants`` drops ``privacy.search_excluded`` evacuees).
#: 9 — PDPA D8 (decision sync 2026-10-26): ``public_shelters.occupancy_by_status`` (counts
#: search-excluded evacuees too) and ``external_bookings.stay_status`` for booked evacuees.
#: 10 — CR-183: bootstrap also scans closed shelters still in their retention window
#: (persons only), restoring the ``public_persons`` the old retention deleted on close.
#: 11 — CR-196 (``public_donations.items_declared[].line_key``).
#: 12 — CR-205: ``public_shelters.donation_points`` (ticked storage points with a pin).
#: 13 — CR-198 (``public_shelters.site_kind`` passes any ``master_data:site_kind`` code
#: through instead of coercing values outside the two seeded ones to ``evacuation_center``).
#: 14 — CR-206: ``public_donations.items_declared[].drop_off_point_id`` and
#: ``public_donations.point_receipts[]`` (``point_id``, ``line_nos``, ``received_at``).
#: 15 — CR-206 A2: ``public_needs`` is one row per shelter + ``item_id`` +
#: ``drop_off_point_id`` (``_id`` = ``{shelter}:{item_id}@{point_id|-}``; new fields
#: ``item_id``, ``drop_off_point_id``); legacy ``{shelter}:{item_id}`` rows are pruned.
#: 16 — decision sync 2026-11-02: EXT-005 ``occupancy_total`` / ``occupancy_breakdown`` and
#: EXT-007 ``shelter_occupants`` count ``active`` + ``room_confirmed``; breakdown ages fall
#: back to ``birth_year`` (``resolve_age``).
#: 17 — draft-public-needs-decimal (#934): ``public_needs.qty_needed`` / ``qty_target`` /
#: ``on_hand`` / ``reserved`` are ``Decimal128`` (were ``double``), computed in ``Decimal``
#: and rounded to four places half-up before the ``<= 0`` delete.
#: 18 — CR-245 (#1152): ``public_volunteers.occupation`` (free text string|null).
#: 19 — CR-251 (#1343): ``feature_flags.public_visible === false`` hides a shelter like
#: ``cancelled`` (row and shelter-scoped projections purged); a rescan re-projects visible ones.
#: 20 — CR-254 (#1241): ``public_shelters.occupancy_by_zone``
#: (zone -> stay status -> count) for the public per-zone headcount.
#: 21 — CR-252 (#1242): ``public_shelters.is_external`` / ``external_url``; status
#: ``unknown`` for external shelters; ``capacity`` = entered value when external (no fallback 100).
#: 22 — CR-253: ``public_shelters.parking_points`` (pinned points with per-point vehicles) and
#: ``public_shelters.parking_vehicle_types`` (effective vehicle types for the list filter).
#: 23 — CR-257: ``public_persons`` carries plaintext ``last_name`` / ``national_id`` /
#: ``passport_id`` / ``id_card_type`` / ``phone`` / ``address{…}`` and no ``*_masked``;
#: ``shelter_occupants`` carries ``first_name`` / ``last_name`` / ``age`` / ID / ``phone`` and no
#: ``name_masked`` (masking moved to the API).
#: 24 — decision sync 2026-11-24 (partner EXT-002/003): ``public_shelters.name_short`` /
#: ``operating_org`` / ``delivery_note`` (new registry fields, schema_v 12), ``project_level``
#: and ``profile`` (utilities, facilities, risk, policies, zone metadata).
#: 25 — CR-265 (#1464): ``config:volunteer_skills.skills`` (code + display names of every active
#: skill) so the public jobs board can search by skill label; a rescan re-projects it.
#: 26 — #1658: ``capacity`` of an internal shelter whose zones are all closed is 0 (no
#: fallback to the closed zones or 100); the fallbacks count only open zones.
#: 27 — CR-277 (#1716): a deleted shelter (``deleted_at`` / ``hard_deleted_at``) is hidden like
#: ``cancelled`` (row and shelter-scoped projections purged); a restore re-projects it.
#: 28 — #928: ``public_needs.reserved`` / ``qty_needed`` skip lines staff rejected one by one
#: (``items[].review_status: rejected``) in a donation that is still ``verifying``.
#: 29 — #929: ``public_needs.reserved`` / ``qty_needed`` sum lines of one ``item_id`` before
#: the received qty is deducted, once.
#: 30 — CR-283 (#1244): ``public_shelters.occupancy_reserved`` (Hold head-count) and
#: ``external_bookings.hold_projected`` (row already in that count).
PROJECTION_VERSION: int = 30
