---
title: Smart Shelter — Database Schema v5
status: draft for review
created: 2026-06-11
updated: 2026-12-18
note: CR-278 (2026-12-18, approved 2026-12-12, #935) — §4.2 `item_master` schema_v 6 → 7: `qty_per_person` เขียนเป็น `qty_str` ตามตาราง field (doc ≤ v6 ที่เป็น number ยังอ่านได้, ไม่ backfill) · CR-184 decision sync (2026-12-17, #1730) — §3.13 `footer_logos[].tier` (`primary` ≤12 · `secondary` ไม่จำกัด; opt, ไม่มี = `primary`, ไม่ bump schema_v, ไม่ backfill) · CR-277 (2026-12-14, approved, #1716) — §3.1 `shelter` schema_v 12 → 13: `deleted_at` / `deleted_by` (soft delete โดย SA, additive ไม่ backfill) · §9.1 ศูนย์ที่ถูกลบไม่มีแถวใน `public_*` (PROJECTION_VERSION 27) · §11 event `shelter.soft_deleted` / `shelter.restored` · CR-260 amend (2026-11-28, review PR #1456) — §11.1/§11.2 `worker_diff` เก็บ `from`/`to` ทุก field ยกเว้น value denylist (ข้อมูลส่วนบุคคล / PDPA ม.26) แทน allowlist · `actor` ไม่ใช้ `created_by` · allowlist ของ event ฝั่ง BFF ไม่เปลี่ยน · decision sync 2026-11-24 (Partner API doc v3.3) — §3.1 `shelter` schema_v 11 → 12: เพิ่ม `name_short`, `operating_org`, `delivery_note` (opt, additive, ไม่ backfill) · §3.3 seed `site_kind` += `test_center` ("ศูนย์ทดสอบ", ประเภทปกติไม่ซ่อน) · §9.1 `public_shelters` += `project_level`, `profile` (PROJECTION_VERSION 24) + แถว `parking_points` / `parking_vehicle_types` ที่ตกหล่น · `accepts_delivery` คำนวณที่ API แทนค่าที่เก็บ · CR-264 (2026-11-24, approved) — §3.1 shelter: invariant `is_external = true` ⇒ `site_kind ≠ host_house` (ไม่ bump schema_v, ไม่ backfill) · CR-262 (2026-11-18, approved, #1447; A1 2026-11-18 — override ทุกสถานะ → ทุกสถานะ โดย SM/SA, `to_status` = stay status ใดก็ได้) — §1.4 movement `action` += `revert_status`, field ใหม่ `from_status`/`to_status`, `reason` บังคับเมื่อ `revert_status` · ไม่ bump `schema_v` (movement ไม่มี `schema_v` และ evacuee stay enum ไม่ขยาย) · amend CR-162 (2026-11-18, #1299 E, ทีมเสนอ / รอ PO ยืนยัน) — §3.12 `kiosk_banner` schema_v 3 → 4 + `template` (opt) + attachment `template_image` ≤512 KB · VDU `REGISTRY_DESIGN_VERSION` 9 → 10 · CR-260 (2026-11-18, approved, #1357) — §0 envelope เพิ่ม `updated_by` (ไม่ bump schema_v) · §8 ข้อ 24 VDU ตรวจ `updated_by` ของ `shelter_{code}` / `catalog` · §11 `audit_event` + `source: worker_diff`, `actor.kind: unknown`, `changes_unknown`, `_id` แบบ rev hash, allowlist ของ catalog / ผู้อพยพ / ครัวเรือน · CR-259 (2026-11-18, approved, #1356/#1357) — §3.1 `shelter` เขียน `created_by` จริง + เพิ่ม `updated_by` (additive ไม่ bump schema_v คง 11) · §11 ใหม่ DB `audit_log` (`audit_event` schema_v 1, central เท่านั้น, append-only) · §7/§8 index + VDU ของ `audit_log` · CR-229 (2026-11-18, #554, PR #1311) — §1.1 + §7 เพิ่ม Mango index ค้นหา evacuee 4 ตัว (`first_name`, `last_name`, `nickname`, `emergency_contact.phone`) ไม่ bump `schema_v` · draft CR central-warehouse-m6 (2026-11-12, implemented on `feat/m6-central-warehouse`, CR number pending) — §2.3 `donation` schema_v 11 → 12 (additive): `channel` เพิ่ม `m6` (worker เท่านั้น), `external` ใหม่, `received_summary.nothing_received` (D20) + ข้อยกเว้นของใบ `m6` (`_id = donation:m6-{request_code}`, `phone_hash` ว่าง, ไม่มี `expires_at` / `logistics` / `tracking_token_hash`, ห้าม `rejected` / `redirected` — D19) · ใบ `public` ก็ stamp 12; §9.11 `m6_withdrawals`, §9.12 `m6_confirm_outbox`, §9.13 `m6_outbound_logs` (Mongo) · draft CR referral-m5 (2026-11-11, implemented on `feat/m5-referral`, CR number pending) — §5.4 `referral` schema_v 2 → 3 (additive, M5 only): `dispatch_mode`, `batch_id`, `to_org.m5_facility_id`, `acuity`, `transport`, `requester_contact`, `external` + M5 transition rules + index `referral-type-batch-idx`; §9.9 `m5_transfers`, §9.10 `m5_outbound_logs` (Mongo); §1.4 worker-written `leave_temporary` (`movement:m5_leave_temporary:{ulid}`, `created_by` `m5:worker`) · CR-162 amendment 2026-11-10 (#1299 A–D · ทีมเสนอ / รอ PO ยืนยัน) — §3.12 `kiosk_banner` schema_v 2→3 (`screen_type` + `tv`) · §3.13 `kiosk_banner_group` schema_v 1→2 (+ `tv_code`) · §3.11 `scanner_device.screen_type` คง `compact`|`portrait` · VDU `registry` `REGISTRY_DESIGN_VERSION` 8→9 · §7 index `kiosk-banner-group-by-tv-code` · decision sync 2026-11-11 (#936, PR #1276) — ยืนยัน CR-238: ปัด legacy เป็น 4 ตำแหน่งก่อนตรวจช่วง share; ค่าอ่านไม่ได้หยุดคำนวณพร้อมแจ้ง field · decision sync 2026-11-10 (#1161, PR #1279) — ชี้แจงป้าย homeless ว่าไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด โดยคง code และความหมายเดิม · Issue #1246 (2026-11-09, #1246, mhapong) — §6 DB `_users` เพิ่ม `consent` (opt, `object|null`) บังคับสำหรับทุกบัญชีผู้ใช้บุคคล (`staff`, `volunteer`, `system_admin`) ก่อนเข้าสู่ระบบ (ยกเว้น technical account `_admin`); ไม่ bump `schema_v` · CR-240 (2026-11-08, approved, #1154, kong) — §2.30 `distribution_log` เพิ่ม `collected_by_recipient_id` (opt, immutable) = ผู้มารับแทนสมาชิกครัวเรือน (additive ไม่ bump `schema_v` คง 2; VDU `immutableLogFields` + `pnpm redeploy:access`) · CR-238 (2026-11-07, approved, #936) — §4.6 `food_sphere_standard.daily_demand` และ §4.7 `requirement_group.item_maps[].conversion_factor` / `share_percent` เปลี่ยนจาก num เป็น qty_str (string ทศนิยม ≤ 4 หลัก) เพื่อเลิกใช้ float · `food_sphere_standard` schema_v 2 → 3 · `requirement_group` schema_v 1 → 2 (อ่านค่าเดิมที่เป็น number ได้ ไม่มี migration script) · CR-233 (2026-11-06, approved) — เพิ่ม §1.9 doc type `evacuee_qr` (`evacuee_qr:{ULID}`, schema_v 1) log การปริ้น Person QR ของ evacuee (`prints[]` append-only; QR ใบล่าสุดเท่านั้นใช้ได้; payload `evacuee:{ULID}@{hash6}`), §0 ข้อยกเว้น `_id`, §8 ข้อ 1–2 (whitelist + กติกา prints[]); `evacuee` ไม่ bump `schema_v` (คง 15); worker ไม่ project; CR-234 approved (2026-11-06, #1187, kong) — §2.1 `stock_ledger.lot.self_purchased` (schema_v 6→7, additive) · decision sync 2026-11-06 (kong) — §2.1 `stock_ledger.lot.lot_no` การรับเข้าจากหน้า stock (`receiveStock`, `receiveWalkInDonation`, `receiveDonationBatch`) ออกเลขล็อตให้ได้ โดยฟอร์มมี checkbox "ออกเลขล็อต" ติ๊กไว้เป็นค่าเริ่มต้น; ออกเลขใน data adapter ฝั่ง client แบบเดียวกับ `kitchen.remote.ts` (query `lot.lot_no` ของวันนั้นแล้ว `nextLotNos`) ไม่รับเลขจากผู้ใช้; ปิด checkbox = ไม่มี `lot_no` เหมือนเดิม (ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`, ไม่ backfill); CR-221 Amendment A1 approved (2026-11-04, PR #1123) — §2.12 `audit` เพิ่ม reason `role_grant.permanent_issued` (ไม่ bump `schema_v`) · CR-220 approved (2026-11-01, #1003, Soravit Sukkarn) — §2.18 `job_application` เพิ่ม `quota_release_due_at` / `quota_released_at` (opt) schema_v 3 → 4 · §2.9 `shift_assignment` เพิ่ม `cancel_application_id` (opt) schema_v 5 → 6 · §2.17 `job` เพิ่ม `released_application_ids` (opt, ledger คืนโควตาจากบัตร) schema_v 3 → 4 · ไม่ backfill, projector/PROJECTION_VERSION ไม่เปลี่ยน (worker `mongo/job.py` reconcile ตัวนับกะ public ทุกครั้งที่ใบสมัครเปลี่ยน — CR-220 Impact; amend 2026-11-03) · FR-11 `quota_released_at` มีได้กับ `pending_review` ที่มีกะงานถือที่นั่ง; CR-221 FR-20 (2026-11-02, #1044) — §2.12 `audit` ระบุ `reason = role_grant.*` (issued / renewed / shortened / revoked / expired / verification_revoked / made_permanent) และ `context.cause: profile_inactive` ของ `role_grant.revoked` ที่ worker ถอนตอนปิดโปรไฟล์ (field เสริมใน `context`, ไม่ bump `schema_v`); CR-224 approved (2026-11-02, #593 / PR #720, kong) — §1.1 Occupancy metrics **In-shelter** และ §`daily_calc.occupancy_snapshot` อ้าง CR-224 แทน draft-in-shelter-headcount (ไม่เปลี่ยนนิยาม, ไม่ bump `schema_v`); CR-218 approved (2026-11-01, #790, kong) — §2.12 `audit.action` เพิ่ม `privacy_change` (context `search_excluded {from,to}` + `consent_mode {from:basic,to:full}` เมื่อ mode เปลี่ยน) · §1.1 เจ้าหน้าที่เปลี่ยน `privacy.search_excluded` หลังลงทะเบียนได้ และการเปิดแสดงคน `basic` เปลี่ยน `consent.mode` เป็น `full` ใน doc เดียว (ไม่ bump `schema_v`); CR-219 approved (2026-11-01, #986, kong) — §1.3 `household.checkout_destination.type` เพิ่ม `shelter_closed` (ตั้งได้เฉพาะ flow ปิดศูนย์) · §1.4 movement `check_out` จาก flow ปิดศูนย์ใช้ `reason = shelter_closed` (ไม่ bump `schema_v`); CR-206 Amendment A2 (approved 2026-11-01, #1056 · review PR #1085) — §2.4 `donation_campaign.needs[].drop_off_point_id` (เจ้าหน้าที่ตั้งจุดรับบริจาคต่อ need) · donation_campaign schema_v 3 → 4 · §2.3 `items[].drop_off_point_id` ผู้เขียนเปลี่ยนจากผู้บริจาคเป็นระบบ (จากแคมเปญ) / เจ้าหน้าที่ (ตอนประเมิน) ไม่เปลี่ยนรูป doc ไม่ bump donation `schema_v` · `public_needs` แยกแถวตามจุด (PROJECTION_VERSION 14 → 15, ดู couchdb-mongodb-sync.md); CR-189 A1 proposed (2026-10-31, #1043) — §9.5 kiosk claim สัตว์ `open` ทั้งหมดพร้อมสมาชิก + revert รับ `pet_ids` (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); CR-206 Amendment A1 (2026-10-30, review PR #1038) — §2.3 `received_summary.remarks` อยู่ใน CouchDB เท่านั้นเหมือน `closed_by` · เหตุผลรวมของ CR-172 FR-12 ข้ามเหตุผลรายบรรทัดที่ว่าง · `approve` ตอบ `409 LINE_ALREADY_RECEIVED` เมื่อปฏิเสธรายการที่จุดรับแล้ว (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); decision sync 2026-10-30 (#813, owner) — §2.3 `received_summary.closed_by` อยู่ใน CouchDB เท่านั้น ไม่ส่งไป public plane (BFF tracking และ `public_donations`) (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); CR-214 approved (2026-10-29, #821) — §2.1 `lot.lot_no` ใช้เป็นคีย์ค้นใบบริจาคที่รับแล้วได้ (ยังไม่ unique ไม่ผูก business rule) · §Index `shelter_*` เพิ่ม donation `(type, status, received_at)`, `(type, status, donor.phone_hash, received_at)`, `(type, booking_ref)` และ stock_ledger `(type, lot.lot_no)` · §7 view ใหม่ `donation_received_by_name`, `donation_received_by_item` (view manifest v7) · §2.12 `audit.reason = donor_contact_view` ของ `action: other` — แก้ข้อความ ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`; CR-206 approved (2026-10-28, #813) — §2.3 `donation.items[].drop_off_point_id` + `point_receipts[]` + `received_summary.closed_by`/`closed_reason` (opt, ไม่ backfill) + กติการับของทีละจุด / ปิดใบ, donation schema_v 10 → 11, `public_donations` PROJECTION_VERSION 13 → 14 (ต่อจาก CR-198); CR-198 approved (2026-10-26, #836) — §3.1 `shelter.site_kind` enum → `str` master code ของ `master_data:site_kind` (ต้อง `active` ตอนเขียน, ตรวจเฉพาะเมื่อค่าเปลี่ยน) + §3.3 `master_type` เพิ่ม `site_kind` (global-only, seed 2) + §9.1 `public_shelters.site_kind` → `str` (ไม่ bump `schema_v`); CR-209 (2026-10-29, #823) — §2.3 `donation.logistics.vehicle_plate` (opt, เฉพาะ `self_dropoff`, ≤ 40, PII ผู้บริจาค, ไม่ออกทาง API ติดตามใบ) · donation schema_v 9 → 10; CR-198 approved (2026-10-26, #836) — §3.1 `shelter.site_kind` enum → `str` master code ของ `master_data:site_kind` (ต้อง `active` ตอนเขียน, ตรวจเฉพาะเมื่อค่าเปลี่ยน) + §3.3 `master_type` เพิ่ม `site_kind` (global-only, seed 2) + §9.1 `public_shelters.site_kind` → `str` (ไม่ bump `schema_v`); CR-205 approved (2026-10-28, #812) — §3.1 `common_areas.sub_storage[]` เพิ่ม `accepts_donations`/`lat`/`lng`/`location_note` (shelter schema_v 8 → 9, additive, ไม่มี batch migration) + §9.1 `public_shelters.donation_points` ใหม่ (projection field, PROJECTION_VERSION 11 → 12 ต่อจาก CR-196); CR-175 donor photos (implemented 2026-10-26) — §1.6 `image` schema_v 1 → 2 (`purpose`, `donation_id`, writer รูปของบริจาค, Mango partial index รูปที่ยังไม่ผูกใบ) + §2.3 `donation.photos` (opt), donation schema_v 8 → 9; CR-196 approved (2026-10-26) — §2.3 `donation.items[].line_key` (opt, ULID) + ผู้บริจาคแก้รายการได้เฉพาะใบที่ยังไม่ได้รับการประเมิน, donation schema_v 7 → 8, `public_donations` PROJECTION_VERSION 11; CR-193 §35 FR-35.11 (2026-10-29) — §2.31.4 `loan_ids` = loan ที่เปิดกลับ ณ ตอนเขียนเอกสาร; loan ที่ final sweep revert ภายหลังไม่อยู่ในรายการ (สถานะจริงดูจาก `applied_bulk_entry_ids` ของ loan) — แก้คำอธิบาย ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`; CR-193 §35 FR-35.2 approved (2026-10-28, kong) — §2.31.4 `bulk_return_loan_reopen` role เขียน = `shelter_manager` หรือ `warehouse_staff` ของศูนย์นั้น + `system_admin` (`supply_coordinator`/`distribution_staff` ไม่ได้) และ §8 ข้อ 19 ปรับตาม — ไม่ใช่ field/รูปร่าง doc ใหม่, ไม่ bump `schema_v`; decision sync 2026-10-28 (#588, Team Lead confirm) — §3.2 `thaid_registration_enabled` gate ปุ่ม ThaiD บน Station 1 onsite (หัวหน้าครอบครัว mode create + สมาชิก ผ่าน QR `member_scan`); กติกา autofill ThaiD ทุก channel: ช่องที่ ThaiD ส่งว่าง/`null` ไม่ทับค่าที่กรอกไว้ และไม่ทับที่อยู่ครอบครัวที่ join (ไม่เพิ่ม field, ไม่ bump `schema_v`); CR-208 approved (2026-10-28, #888) — §2.1 `distribution_return` อ้าง `requisition_ticket:` ได้ (ของเหลือคืนจากตั๋วกลับ lot ต้นทาง), `receive` ของเหลือคืนจำกัดเฉพาะยอดที่ระบุ lot ไม่ได้, ขอบเขตลำดับเลือกล็อต CR-143 §A (ไม่ bump `schema_v`); CR-203 approved (2026-10-27, #930) — §6 `_users.roles` รับ capability `pr_staff`; ไม่ bump `schema_v`; CR-194 approved (2026-10-26) — §3.2 `retention_months_after_close` = ระยะ public plane เท่านั้น ไม่ใช่นาฬิกา purge CouchDB (2 ปี) — แก้คำอธิบาย ไม่เปลี่ยนค่า/default, ไม่ bump `schema_v`; CR-183 approved (2026-10-22, #644/#645) — §3.1 shelter `closed_at` stamp rule (server stamp ตอนปิด, clear ตอนเปิดใหม่, import ห้ามตั้ง `closed`) + §3.2 `retention_months_after_close` อ่านโดย sync worker (ไม่ bump `schema_v`); decision sync 2026-10-27 (CR-191 FR-MRM-11) — §2.30 `distribution_log.override_reason` ขึ้นต้นด้วยข้อความแพ้ free text ของผู้รับเมื่อ override เพราะแพ้ (ไม่เพิ่ม field, ไม่ bump `schema_v`); decision sync 2026-10-27 (PDPA consent UX) — §1.1 `evacuee.consent` การลงทะเบียนใหม่เขียน `mode = full` เท่านั้น และ `given_by` ไม่มี `guardian` (คง enum ไว้อ่าน doc เดิม, ไม่ bump `schema_v`); CR-173 — §2.3 `donation.donor.phone_hash` = hash ของเบอร์ที่ normalize แล้ว (ไม่ bump `schema_v`); CR-153 amendment (2026-10-24/25) — §2.34 `notes`: Pass/Fail ใช้ "" ได้ Pending ยังบังคับ; UI แสดงเฉพาะ Role ที่ประเมินได้ (DB-read คง shelter-wide); ไม่ bump `schema_v`; decision sync 2026-10-26 (PDPA D8) — §9.1 `public_shelters.occupancy_by_status` ใหม่ (public aggregate นับคนที่ `search_excluded`) + §9.7 `external_bookings.stay_status` ใหม่ (EXT-009 409 สำหรับคนที่ check-in แล้วแต่ไม่มี `public_persons`); CR-192 amendment 2 (2026-10-25) — §7 `station_logs_by_station` value เพิ่ม `actor` (อันดับรายบุคคล, ไม่ bump `schema_v`, manifest คง v5); CR-192 approved (2026-10-25, #589) — §1.8 `station_log` ใหม่ (schema_v 1 · append-only · เวลา `start`/`complete` ต่อ evacuee ต่อ station + `channel` kiosk/staff) + §7 view `station_logs_by_station` (view manifest v5) + Mango index `station_log` + §8 ข้อ 1–2 (whitelist + append-only) — type อื่นไม่ bump `schema_v`; decision sync 2026-10-25 — §1.1 `evacuee.consent` (opt) จากบล็อกความยินยอม PDPA, evacuee schema_v 14 → 15 ([spec](../features/pdpa-consent-block-spec.md)); CR-170 amend (2026-10-25) — §7 `registrations_by_date_status` เพิ่ม series `preregister` (view manifest v4); CR-189 approved (2026-10-24, #838) — §9.5 kiosk claim ผ่าน BFF + service secret (ผู้ claim `staff | kiosk`, `members[].claimed_by` = `kiosk:{device_id}`, kiosk revert แบบ atomic) + index `by_member_evacuee_id` (ไม่ bump `schema_v`); CR-191 approved (2026-10-25, #607) — §4.2 `item_master.allergens` = `[str]` ของ master `allergy` code หรือ free text (`item_master` schema_v 5 → 6) + §2.30 `distribution_log.allergen_conflicts` (opt, additive, ไม่ bump); CR-190 approved (2026-10-24, #569) — §2.1 `adjust` ติดลบ (ปรับยอด / `count_mismatch`) อ้าง `lot_ref` ของล็อตที่ตัดและต้องพอในล็อตนั้น, `adjust` บวกเป็นล็อตใหม่ (ไม่เปลี่ยน field / ไม่ bump `schema_v`); CR-187 approved (2026-10-22, #648) — §3.3 `master_type` เพิ่ม `allergy` (global-only, seed 5) + §1.2 `medical.allergies` = master code หรือ free text (ไม่ bump `schema_v`); CR-186 approved (2026-10-22, #649) — §3.3 `master_type` เพิ่ม `chronic_disease` (global-only, seed 12) + §1.2 `medical.conditions` = master code หรือ free text (ไม่ bump `schema_v`); CR-185 approved (2026-10-21, #709) — §9.2 `public_jobs.is_urgent` (projection field ใหม่, `PROJECTION_VERSION` 5→6, ไม่ bump `schema_v`); CR-172 (2026-10-21) — `donation` schema_v 6 (§2.3): `reject_reason`/`reject_reason_code` + รูป `received_summary` เต็ม (`items[].rejected`/`reject_reason`/`reject_reason_code`), optional ทั้งหมด ไม่ backfill; CR-174 (2026-10-21) — `donation` schema_v 7 (§2.3): `items[].review_status`/`review_reason_code`/`review_reason` + สถานะใบคำนวณจากรายการ (ตอนสร้าง/ผู้บริจาคแก้), optional ทั้งหมด ไม่ backfill; audit อนุมัติอัตโนมัติ `approved_by: system`; CR-162 ส่วนที่ปรับ 2026-10-21 (Team Lead อนุมัติ 2026-10-22) — kiosk banner group: §3.11 `scanner_device.banner_group_id` (additive, ไม่ bump) + `banner_enabled` deprecated, §3.12 `kiosk_banner` schema_v 1 → 2 (+ `group_id`, order ต่อ (group_id, screen_type), VDU `REGISTRY_DESIGN_VERSION` 8), §3.13 `kiosk_banner_group` ใหม่ (schema_v 1); CR-199 approved (2026-10-26, #647) — shelter `common_areas.sub_storage[].type` → `types[]` (min 1, enum 4 → 7) · shelter schema_v 7 → 8 (read-time fallback, ไม่มี batch migration); decision sync 2026-10-14 — `referral.evacuee_summary.last_name` ยอมเป็นสตริงว่างได้ (mononym) ตรงกับ `evacuee.last_name` ที่ default `''` ตอนลงทะเบียน — ปลดกฎ Zod `min(1)` ที่ทำให้สร้าง referral ให้ผู้ประสบภัยที่ไม่มีนามสกุลไม่ได้ (§5.4); `first_name` ยังบังคับ; ไม่ bump schema_v (รูปร่าง doc เดิม, doc ที่มีอยู่ไม่ต้อง migrate) · decision sync 2026-11-06 (kong) — §2.1 `stock_ledger.lot.lot_no` การรับเข้าจากหน้า stock (`receiveStock`, `receiveWalkInDonation`, `receiveDonationBatch`) ออกเลขล็อตให้ได้ โดยฟอร์มมี checkbox "ออกเลขล็อต" ติ๊กไว้เป็นค่าเริ่มต้น; ออกเลขใน data adapter ฝั่ง client แบบเดียวกับ `kitchen.remote.ts` (query `lot.lot_no` ของวันนั้นแล้ว `nextLotNos`) ไม่รับเลขจากผู้ใช้; ปิด checkbox = ไม่มี `lot_no` เหมือนเดิม (ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`, ไม่ backfill); CR-221 Amendment A1 approved (2026-11-04, PR #1123) — §2.12 `audit` เพิ่ม reason `role_grant.permanent_issued` (ไม่ bump `schema_v`) · CR-220 approved (2026-11-01, #1003, Soravit Sukkarn) — §2.18 `job_application` เพิ่ม `quota_release_due_at` / `quota_released_at` (opt) schema_v 3 → 4 · §2.9 `shift_assignment` เพิ่ม `cancel_application_id` (opt) schema_v 5 → 6 · §2.17 `job` เพิ่ม `released_application_ids` (opt, ledger คืนโควตาจากบัตร) schema_v 3 → 4 · ไม่ backfill, projector/PROJECTION_VERSION ไม่เปลี่ยน (worker `mongo/job.py` reconcile ตัวนับกะ public ทุกครั้งที่ใบสมัครเปลี่ยน — CR-220 Impact; amend 2026-11-03) · FR-11 `quota_released_at` มีได้กับ `pending_review` ที่มีกะงานถือที่นั่ง; CR-221 FR-20 (2026-11-02, #1044) — §2.12 `audit` ระบุ `reason = role_grant.*` (issued / renewed / shortened / revoked / expired / verification_revoked / made_permanent) และ `context.cause: profile_inactive` ของ `role_grant.revoked` ที่ worker ถอนตอนปิดโปรไฟล์ (field เสริมใน `context`, ไม่ bump `schema_v`); CR-224 approved (2026-11-02, #593 / PR #720, kong) — §1.1 Occupancy metrics **In-shelter** และ §`daily_calc.occupancy_snapshot` อ้าง CR-224 แทน draft-in-shelter-headcount (ไม่เปลี่ยนนิยาม, ไม่ bump `schema_v`); CR-218 approved (2026-11-01, #790, kong) — §2.12 `audit.action` เพิ่ม `privacy_change` (context `search_excluded {from,to}` + `consent_mode {from:basic,to:full}` เมื่อ mode เปลี่ยน) · §1.1 เจ้าหน้าที่เปลี่ยน `privacy.search_excluded` หลังลงทะเบียนได้ และการเปิดแสดงคน `basic` เปลี่ยน `consent.mode` เป็น `full` ใน doc เดียว (ไม่ bump `schema_v`); CR-219 approved (2026-11-01, #986, kong) — §1.3 `household.checkout_destination.type` เพิ่ม `shelter_closed` (ตั้งได้เฉพาะ flow ปิดศูนย์) · §1.4 movement `check_out` จาก flow ปิดศูนย์ใช้ `reason = shelter_closed` (ไม่ bump `schema_v`); CR-206 Amendment A2 (approved 2026-11-01, #1056 · review PR #1085) — §2.4 `donation_campaign.needs[].drop_off_point_id` (เจ้าหน้าที่ตั้งจุดรับบริจาคต่อ need) · donation_campaign schema_v 3 → 4 · §2.3 `items[].drop_off_point_id` ผู้เขียนเปลี่ยนจากผู้บริจาคเป็นระบบ (จากแคมเปญ) / เจ้าหน้าที่ (ตอนประเมิน) ไม่เปลี่ยนรูป doc ไม่ bump donation `schema_v` · `public_needs` แยกแถวตามจุด (PROJECTION_VERSION 14 → 15, ดู couchdb-mongodb-sync.md); CR-222 approved (2026-10-31, review รอบ 3 PR #932) — §10 ใหม่ station print server: DB `printing_devices` (`print_device` §10.1, `printing_db` §10.2, `print_housekeeping` §10.3) + DB `printing_{shelter_code}` (`print_job` §10.4) · `_security` / `_revs_limit` / VDU `_design/print_access` / index / provisioning / ปิดศูนย์ §10.5 · §6 service user `printing_service` · §7 แถว index ของ DB ทั้งสอง · §8 ข้อ 21 VDU ของ `printing_{code}` · doc type ใหม่ทั้งหมด schema_v 1 (ไม่ bump type อื่น); CR-189 A1 proposed (2026-10-31, #1043) — §9.5 kiosk claim สัตว์ `open` ทั้งหมดพร้อมสมาชิก + revert รับ `pet_ids` (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); CR-206 Amendment A1 (2026-10-30, review PR #1038) — §2.3 `received_summary.remarks` อยู่ใน CouchDB เท่านั้นเหมือน `closed_by` · เหตุผลรวมของ CR-172 FR-12 ข้ามเหตุผลรายบรรทัดที่ว่าง · `approve` ตอบ `409 LINE_ALREADY_RECEIVED` เมื่อปฏิเสธรายการที่จุดรับแล้ว (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); decision sync 2026-10-30 (#813, owner) — §2.3 `received_summary.closed_by` อยู่ใน CouchDB เท่านั้น ไม่ส่งไป public plane (BFF tracking และ `public_donations`) (ไม่เปลี่ยนรูป doc, ไม่ bump `schema_v`); CR-214 approved (2026-10-29, #821) — §2.1 `lot.lot_no` ใช้เป็นคีย์ค้นใบบริจาคที่รับแล้วได้ (ยังไม่ unique ไม่ผูก business rule) · §Index `shelter_*` เพิ่ม donation `(type, status, received_at)`, `(type, status, donor.phone_hash, received_at)`, `(type, booking_ref)` และ stock_ledger `(type, lot.lot_no)` · §7 view ใหม่ `donation_received_by_name`, `donation_received_by_item` (view manifest v7) · §2.12 `audit.reason = donor_contact_view` ของ `action: other` — แก้ข้อความ ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`; CR-206 approved (2026-10-28, #813) — §2.3 `donation.items[].drop_off_point_id` + `point_receipts[]` + `received_summary.closed_by`/`closed_reason` (opt, ไม่ backfill) + กติการับของทีละจุด / ปิดใบ, donation schema_v 10 → 11, `public_donations` PROJECTION_VERSION 13 → 14 (ต่อจาก CR-198); CR-198 approved (2026-10-26, #836) — §3.1 `shelter.site_kind` enum → `str` master code ของ `master_data:site_kind` (ต้อง `active` ตอนเขียน, ตรวจเฉพาะเมื่อค่าเปลี่ยน) + §3.3 `master_type` เพิ่ม `site_kind` (global-only, seed 2) + §9.1 `public_shelters.site_kind` → `str` (ไม่ bump `schema_v`); CR-209 (2026-10-29, #823) — §2.3 `donation.logistics.vehicle_plate` (opt, เฉพาะ `self_dropoff`, ≤ 40, PII ผู้บริจาค, ไม่ออกทาง API ติดตามใบ) · donation schema_v 9 → 10; CR-198 approved (2026-10-26, #836) — §3.1 `shelter.site_kind` enum → `str` master code ของ `master_data:site_kind` (ต้อง `active` ตอนเขียน, ตรวจเฉพาะเมื่อค่าเปลี่ยน) + §3.3 `master_type` เพิ่ม `site_kind` (global-only, seed 2) + §9.1 `public_shelters.site_kind` → `str` (ไม่ bump `schema_v`); CR-205 approved (2026-10-28, #812) — §3.1 `common_areas.sub_storage[]` เพิ่ม `accepts_donations`/`lat`/`lng`/`location_note` (shelter schema_v 8 → 9, additive, ไม่มี batch migration) + §9.1 `public_shelters.donation_points` ใหม่ (projection field, PROJECTION_VERSION 11 → 12 ต่อจาก CR-196); CR-175 donor photos (implemented 2026-10-26) — §1.6 `image` schema_v 1 → 2 (`purpose`, `donation_id`, writer รูปของบริจาค, Mango partial index รูปที่ยังไม่ผูกใบ) + §2.3 `donation.photos` (opt), donation schema_v 8 → 9; CR-196 approved (2026-10-26) — §2.3 `donation.items[].line_key` (opt, ULID) + ผู้บริจาคแก้รายการได้เฉพาะใบที่ยังไม่ได้รับการประเมิน, donation schema_v 7 → 8, `public_donations` PROJECTION_VERSION 11; CR-193 §35 FR-35.11 (2026-10-29) — §2.31.4 `loan_ids` = loan ที่เปิดกลับ ณ ตอนเขียนเอกสาร; loan ที่ final sweep revert ภายหลังไม่อยู่ในรายการ (สถานะจริงดูจาก `applied_bulk_entry_ids` ของ loan) — แก้คำอธิบาย ไม่เปลี่ยนรูปร่าง doc, ไม่ bump `schema_v`; CR-193 §35 FR-35.2 approved (2026-10-28, kong) — §2.31.4 `bulk_return_loan_reopen` role เขียน = `shelter_manager` หรือ `warehouse_staff` ของศูนย์นั้น + `system_admin` (`supply_coordinator`/`distribution_staff` ไม่ได้) และ §8 ข้อ 19 ปรับตาม — ไม่ใช่ field/รูปร่าง doc ใหม่, ไม่ bump `schema_v`; decision sync 2026-10-28 (#588, Team Lead confirm) — §3.2 `thaid_registration_enabled` gate ปุ่ม ThaiD บน Station 1 onsite (หัวหน้าครอบครัว mode create + สมาชิก ผ่าน QR `member_scan`); กติกา autofill ThaiD ทุก channel: ช่องที่ ThaiD ส่งว่าง/`null` ไม่ทับค่าที่กรอกไว้ และไม่ทับที่อยู่ครอบครัวที่ join (ไม่เพิ่ม field, ไม่ bump `schema_v`); CR-208 approved (2026-10-28, #888) — §2.1 `distribution_return` อ้าง `requisition_ticket:` ได้ (ของเหลือคืนจากตั๋วกลับ lot ต้นทาง), `receive` ของเหลือคืนจำกัดเฉพาะยอดที่ระบุ lot ไม่ได้, ขอบเขตลำดับเลือกล็อต CR-143 §A (ไม่ bump `schema_v`); CR-203 approved (2026-10-27, #930) — §6 `_users.roles` รับ capability `pr_staff`; ไม่ bump `schema_v`; CR-194 approved (2026-10-26) — §3.2 `retention_months_after_close` = ระยะ public plane เท่านั้น ไม่ใช่นาฬิกา purge CouchDB (2 ปี) — แก้คำอธิบาย ไม่เปลี่ยนค่า/default, ไม่ bump `schema_v`; CR-183 approved (2026-10-22, #644/#645) — §3.1 shelter `closed_at` stamp rule (server stamp ตอนปิด, clear ตอนเปิดใหม่, import ห้ามตั้ง `closed`) + §3.2 `retention_months_after_close` อ่านโดย sync worker (ไม่ bump `schema_v`); decision sync 2026-10-27 (CR-191 FR-MRM-11) — §2.30 `distribution_log.override_reason` ขึ้นต้นด้วยข้อความแพ้ free text ของผู้รับเมื่อ override เพราะแพ้ (ไม่เพิ่ม field, ไม่ bump `schema_v`); decision sync 2026-10-27 (PDPA consent UX) — §1.1 `evacuee.consent` การลงทะเบียนใหม่เขียน `mode = full` เท่านั้น และ `given_by` ไม่มี `guardian` (คง enum ไว้อ่าน doc เดิม, ไม่ bump `schema_v`); CR-173 — §2.3 `donation.donor.phone_hash` = hash ของเบอร์ที่ normalize แล้ว (ไม่ bump `schema_v`); CR-153 amendment (2026-10-24/25) — §2.34 `notes`: Pass/Fail ใช้ "" ได้ Pending ยังบังคับ; UI แสดงเฉพาะ Role ที่ประเมินได้ (DB-read คง shelter-wide); ไม่ bump `schema_v`; decision sync 2026-10-26 (PDPA D8) — §9.1 `public_shelters.occupancy_by_status` ใหม่ (public aggregate นับคนที่ `search_excluded`) + §9.7 `external_bookings.stay_status` ใหม่ (EXT-009 409 สำหรับคนที่ check-in แล้วแต่ไม่มี `public_persons`); CR-192 amendment 2 (2026-10-25) — §7 `station_logs_by_station` value เพิ่ม `actor` (อันดับรายบุคคล, ไม่ bump `schema_v`, manifest คง v5); CR-192 approved (2026-10-25, #589) — §1.8 `station_log` ใหม่ (schema_v 1 · append-only · เวลา `start`/`complete` ต่อ evacuee ต่อ station + `channel` kiosk/staff) + §7 view `station_logs_by_station` (view manifest v5) + Mango index `station_log` + §8 ข้อ 1–2 (whitelist + append-only) — type อื่นไม่ bump `schema_v`; decision sync 2026-10-25 — §1.1 `evacuee.consent` (opt) จากบล็อกความยินยอม PDPA, evacuee schema_v 14 → 15 ([spec](../features/pdpa-consent-block-spec.md)); CR-170 amend (2026-10-25) — §7 `registrations_by_date_status` เพิ่ม series `preregister` (view manifest v4); CR-189 approved (2026-10-24, #838) — §9.5 kiosk claim ผ่าน BFF + service secret (ผู้ claim `staff | kiosk`, `members[].claimed_by` = `kiosk:{device_id}`, kiosk revert แบบ atomic) + index `by_member_evacuee_id` (ไม่ bump `schema_v`); CR-191 approved (2026-10-25, #607) — §4.2 `item_master.allergens` = `[str]` ของ master `allergy` code หรือ free text (`item_master` schema_v 5 → 6) + §2.30 `distribution_log.allergen_conflicts` (opt, additive, ไม่ bump); CR-190 approved (2026-10-24, #569) — §2.1 `adjust` ติดลบ (ปรับยอด / `count_mismatch`) อ้าง `lot_ref` ของล็อตที่ตัดและต้องพอในล็อตนั้น, `adjust` บวกเป็นล็อตใหม่ (ไม่เปลี่ยน field / ไม่ bump `schema_v`); CR-187 approved (2026-10-22, #648) — §3.3 `master_type` เพิ่ม `allergy` (global-only, seed 5) + §1.2 `medical.allergies` = master code หรือ free text (ไม่ bump `schema_v`); CR-186 approved (2026-10-22, #649) — §3.3 `master_type` เพิ่ม `chronic_disease` (global-only, seed 12) + §1.2 `medical.conditions` = master code หรือ free text (ไม่ bump `schema_v`); CR-185 approved (2026-10-21, #709) — §9.2 `public_jobs.is_urgent` (projection field ใหม่, `PROJECTION_VERSION` 5→6, ไม่ bump `schema_v`); CR-172 (2026-10-21) — `donation` schema_v 6 (§2.3): `reject_reason`/`reject_reason_code` + รูป `received_summary` เต็ม (`items[].rejected`/`reject_reason`/`reject_reason_code`), optional ทั้งหมด ไม่ backfill; CR-174 (2026-10-21) — `donation` schema_v 7 (§2.3): `items[].review_status`/`review_reason_code`/`review_reason` + สถานะใบคำนวณจากรายการ (ตอนสร้าง/ผู้บริจาคแก้), optional ทั้งหมด ไม่ backfill; audit อนุมัติอัตโนมัติ `approved_by: system`; CR-162 ส่วนที่ปรับ 2026-10-21 (Team Lead อนุมัติ 2026-10-22) — kiosk banner group: §3.11 `scanner_device.banner_group_id` (additive, ไม่ bump) + `banner_enabled` deprecated, §3.12 `kiosk_banner` schema_v 1 → 2 (+ `group_id`, order ต่อ (group_id, screen_type), VDU `REGISTRY_DESIGN_VERSION` 8), §3.13 `kiosk_banner_group` ใหม่ (schema_v 1); CR-199 approved (2026-10-26, #647) — shelter `common_areas.sub_storage[].type` → `types[]` (min 1, enum 4 → 7) · shelter schema_v 7 → 8 (read-time fallback, ไม่มี batch migration); decision sync 2026-10-14 — `referral.evacuee_summary.last_name` ยอมเป็นสตริงว่างได้ (mononym) ตรงกับ `evacuee.last_name` ที่ default `''` ตอนลงทะเบียน — ปลดกฎ Zod `min(1)` ที่ทำให้สร้าง referral ให้ผู้ประสบภัยที่ไม่มีนามสกุลไม่ได้ (§5.4); `first_name` ยังบังคับ; ไม่ bump schema_v (รูปร่าง doc เดิม, doc ที่มีอยู่ไม่ต้อง migrate)

# Database Schema v5 — field-level

Canonical ระดับ field ของทุก doc type. Zod schema ฝั่ง client และ `validate_doc_update` ฝั่ง
CouchDB ต้อง generate/เขียนให้ตรงกับเอกสารนี้

**สัญลักษณ์:** `req` = บังคับตอนสร้าง · `opt` = เติมทีหลังได้ · `sys` = ระบบเติม
**ชนิด:** `str`, `int`, `num`, `bool`, `ts` (ISO-8601 UTC), `enum(...)`, `T|null`, `[T]`, `{...}`,
`qty_str`

### `qty_str` — transactional quantity (CR-038)

JSON **string** matching `^-?\d+(\.\d{1,4})?$` (≤4 fractional digits). Persist via Decimal
`toDecimalPlaces(4)` (`$lib/utils/qty` → `persistQty`). Never store transactional qty as a JSON
`number` (IEEE-754). Ledger `qty` is always in `item_master.base_unit`. Client sums balances with
Decimal — do not rely on CouchDB `_sum` of floats for correctness.

## 0. Common envelope (ทุก doc ทุก db)

| Field                       | ชนิด | ใคร     | หมายเหตุ                                                                                      |
| --------------------------- | ---- | ------- | --------------------------------------------------------------------------------------------- |
| `_id`                       | str  | client  | `"{type}:{ulid}"` — ULID upper 26 ตัว; ข้อยกเว้นระบุราย type (เช่น `evacuee_qr:{ulid}` ใช้ ULID ของ evacuee — §1.9) |
| `_rev`                      | str  | CouchDB | MVCC                                                                                          |
| `type`                      | str  | client  | discriminator — ตรงกับชื่อ type ในเอกสารนี้                                                   |
| `schema_v`                  | int  | client  | เวอร์ชัน schema ของ type นั้น เริ่ม `1`                                                       |
| `shelter_code`              | str  | client  | code ของ shelter (เช่น `SH001`) — ใส่ทุก doc ใน `shelter_{shelter_code}` (ใช้ตรวจ doc หลง db) |
| `created_at` / `updated_at` | ts   | client  | append-only types: สองค่านี้เท่ากันเสมอ                                                       |
| `created_by`                | str  | client  | `_users` name ของผู้สร้าง                                                                     |
| `updated_by`                | str  | client  | ผู้เขียนครั้งล่าสุด — `_users` name หรือ `worker` / `kiosk:{device_id}` / `system:{job}` / ชื่อ public writer · ตอนสร้าง = `created_by` · doc เดิมไม่มี key อ่านเป็น `null` · VDU ตรวจตาม §8 ข้อ 24 ([CR-260](../changes/01-core/CR-260-audit-log-phase-c.md)) |

---

## 1. DB `shelter_{shelter_code}` — People

### 1.1 `evacuee` — `evacuee:{ulid}`

> **schema_v 15** — เพิ่ม `consent` (opt) — ผลความยินยอม PDPA ที่บันทึกตอนลงทะเบียน (`docs/features/pdpa-consent-block-spec.md`). additive; evacuee ที่ไม่มี `consent` อ่านได้ตามปกติ.
> **decision sync 2026-10-25 (evacuee schema_v 14 → 15)** — เพิ่ม `consent` (opt) = `{mode, health, ref, given_at, given_by, giver_evacuee_id, recorded_verbally_by, channel, notice_version}` จากบล็อกความยินยอม PDPA (`docs/features/pdpa-consent-block-spec.md`). `mode = basic` บังคับ `privacy.search_excluded = true`; `mode = basic` หรือ `health = false` → **save ของฟอร์มลงทะเบียน** ห้ามสร้าง/แก้ `medical` (screening Station 2 ไม่ขึ้นกับกฎนี้). ค้นหาญาติยังเป็น opt-out (K-15). Kiosk register และ public unassigned registration รับ `consent` ใน payload (api-contract) และ claim คัดลอกไป evacuee. Migration: additive + backfill ครั้งเดียว (`given_by: 'backfill'`, `health` = มี `medical` doc หรือไม่).
> **decision sync 2026-10-25 — เพิ่มเติม (ไม่ bump `schema_v`)** — kiosk register: `consent` ที่ถูกรูปแบบแต่ `given_at` ย้อนหลังเกิน 10 นาที → `400 KIOSK_CONSENT_EXPIRED` (แทน `INVALID_KIOSK_REGISTRATION`); ตู้ล้าง decision แล้วพาผู้ใช้กลับหน้ายินยอมพร้อมข้อความแจ้ง (บัตรสมาร์ทการ์ด: เก็บข้อมูลบัตร/ผลตรวจใบหน้าไว้; ThaiD: session สแกนอายุ 180 วินาทีหลังยืนยัน จึงหมดอายุแล้วเสมอ ตู้รีเซ็ตและพากลับหน้าสแกน ThaiD พร้อมข้อความแจ้ง ไม่ให้ยินยอมซ้ำก่อนต้องสแกนใหม่อยู่ดี) แทนการ retry ด้วย decision เดิม. `given_at` ล้ำอนาคตเกิน 10 นาทียังเป็น `INVALID_KIOSK_REGISTRATION`; กฎ 10 นาทีไม่เปลี่ยน (api-contract §2.1, PR #892).
> **decision sync 2026-11-02 (ไม่ bump `schema_v`)** — partner `occupancy_total` / `occupancy_breakdown` (EXT-002/003/005) และรายชื่อ EXT-007 นับ **In-shelter** (`active` + `room_confirmed`) แทน `active` อย่างเดียว ให้ตรงกับยอด "ในศูนย์" ของ staff app (ทับ CR-224 FR-6 และ "EXT-005 คงเดิม" ของ PDPA D8); `child_under_5` / `elderly_over_60` คิดอายุจาก `age` หรือ `birth_year` (`resolve_age` ตัวเดียวกับ EXT-007) — ไม่ bump `schema_v`; bump `PROJECTION_VERSION` 9 → 10. ดู §1.1 Occupancy metrics, §9.1.

> **decision sync 2026-10-26 — เพิ่มเติม (ไม่ bump `schema_v`; bump `PROJECTION_VERSION` 7 → 8)** — EXT-007 (`shelter_occupants`, `/external/locations/{code}/occupants`) ไม่ project evacuee ที่ `privacy.search_excluded = true` (ทั้ง `mode = basic` และไม่ติ๊ก C3) และลบ row เดิมเมื่อค่าเปลี่ยนจาก `false` เป็น `true` เหมือน `evacuee.py`; ยอด aggregate/occupancy (EXT-005) ยังนับรวม. Owner อนุมัติ 2026-10-26 (#791).
> **decision sync 2026-10-26 (PDPA D8 — aggregate นับคนที่ `search_excluded`, ไม่ bump `schema_v`; bump `PROJECTION_VERSION`)** — worker ลบ `public_persons` ของ evacuee ที่ `privacy.search_excluded = true` (โหมดพื้นฐาน หรือไม่ติ๊ก C3) จึงห้ามนับยอด aggregate จาก `public_persons`. เพิ่ม `public_shelters.occupancy_by_status` (`{stay status: count}`, worker `refresh_occupancy` นับจาก evacuee **ทุกคน** ใน `shelter_{code}` ไม่สนใจ `privacy`) — public transparency `occupancy_total` (รวมเฉพาะศูนย์ `is_active`) และ shelter detail `occupancy`/`present`/`in_zone` รวมจาก field นี้ตามชุดสถานะเดิม (CR-112). `occupancy_total`/`occupancy_breakdown` ของ EXT-005 คงเดิม (`active` only). เพิ่ม `external_bookings.stay_status` (worker คัดลอก `current_stay.status` ของ evacuee ที่มี `booking_ref` ลงแถวของมัน โดยไม่แตะ `updated_at`) — EXT-009 cancel ใช้ค่านี้เมื่อคนนั้นไม่มีแถว `public_persons` → คนที่ check-in แล้วได้ `409 booking_not_cancellable` ไม่ใช่ 200. Migration: additive; bump `PROJECTION_VERSION` (→ 9) เพื่อให้ bootstrap เติมค่าให้ทุกศูนย์/ทุก booking; แถว `public_shelters` ที่ยังไม่มี key (`null`) → backend นับจาก `public_persons` แบบเดิมจนกว่าจะ re-project. EXT-008 ตรวจซ้ำยังอ่าน `public_persons` — คนที่ search-excluded ได้ 201 แล้ว worker ปฏิเสธ `duplicate` ทีหลัง (owner ยอมรับ, ปิด #903) (`docs/features/pdpa-consent-block-spec.md` §9). ดู §9.1, §9.7.
> **decision sync 2026-10-27 (PDPA consent UX — ไม่ bump `schema_v`)** — การลงทะเบียนใหม่เขียน `consent.mode = full` เสมอ (ไม่ติ๊กช่องหลัก = บันทึกไม่ได้ ทุกช่องทาง) และ `given_by` เป็น `self` / `household_member` เท่านั้น (ยกเลิกช่องผู้ปกครอง C4). enum `mode: basic` และ `given_by: guardian` คงไว้เพื่ออ่าน doc เดิม; VDU ไม่แก้. `notice_version` ใหม่ `2026-10-27`. Migration: ไม่มี (`docs/features/pdpa-consent-block-spec.md` D17–D23, FR-36).
> **decision sync 2026-11-04 (PDPA copy + คิวกลาง — ไม่ bump `schema_v`, #1051)** — `consent.notice_version` ค่าใหม่ `2026-11-04` (คำสั้น C1–C3 + หัวการ์ด); shape ของ `evacuee.consent` ไม่เปลี่ยน. ตัด request gate `disclaimerAcknowledged` / `DISCLAIMER_REQUIRED` ของ public unassigned-registrations BFF (ไม่ใช่ field ใน Couch/Mongo). ดู `docs/features/pdpa-consent-block-spec.md` D24–D25.
> **schema_v 14** — เพิ่ม `booking_ref` (opt, `BK-{ulid}`) — รหัสกลุ่มการจองของ partner EXT-008 ที่ evacuee คนนี้มาจาก (CR-169 FR-60/61). ตั้งเฉพาะ `registered_via: api` โดย worker; **ไม่ซ้อนกับ `donation.booking_ref`** (คนละ doc type และความหมาย — `donation.booking_ref` คือ `DN-…` ของตั๋วบริจาค). Migration: additive, ไม่ backfill (ดูบรรทัด Migration schema_v 13 → 14 ใต้ตารางนี้).
> **schema_v 13** — เพิ่ม `preferred_zone` (opt) — โซนที่ Station 1 ระบุไว้แบบไม่บังคับ เป็นค่าแนะนำให้ Station 3 เท่านั้น ไม่ใช่การจัดโซน ([CR-159](../changes/02-people/CR-159-station1-preferred-zone.md)).
> **decision sync 2026-10-09 (ไม่ bump `schema_v`)** — `gender = null` ("ไม่ระบุ") ใช้ได้ **ทุกช่องทาง** ไม่จำกัดเฉพาะ `registered_via = api`; ฟอร์มลงทะเบียนทุกช่องทาง preselect "ไม่ระบุ" และไม่บังคับเลือกเพศ. ยกเลิก CR-154 FR-70, FR-71 (เหลือเพียง "UI แสดง `null` เป็น ไม่ระบุ + แก้เพศได้ทุกช่องทาง") และ FR-72 (ย้ายไป `public_shelters.occupancy_breakdown.gender_unspecified`, §9.1).
> **schema_v 12** — `gender` รับ `null` ได้ (ยังไม่ทราบ — partner booking เป็นต้น; ขยายเป็นทุกช่องทางโดย decision sync 2026-10-09); `registered_via` เพิ่ม `api` ([CR-154](../changes/10-eoc/CR-154-m2-partner-booking-residency.md)).
> **schema_v 11** — เพิ่ม `religion_other`, `disability_other_detail`; validation ปีเกิด/บัตร ปชช./เบอร์ `+66` เข้มขึ้น ([CR-148](../changes/00-baseline/CR-148-pre-register-validation-and-fields.md)).
> **schema_v 10** — `person_id.cardType` เพิ่ม `anonymous` (+ ระบบออก `ANON-{ulid}`); เพิ่ม `vulnerable_groups[]`; stay เพิ่ม `room_confirmed` (CR-112).
> **schema_v 9** — เพิ่มสถานะ `arriving` ใน `current_stay.status` (CR-106) — ผู้ประสบภัยที่รายงานตัวหน้างานแล้ว อยู่ระหว่างรอตรวจคัดกรองการแพทย์ หรือรอจัดสรรที่พัก (ไม่นับเตียงที่ถูกใช้จริงใน occupancy dashboard จนกว่าจะ check-in เป็น `active`).
> **schema_v 8** — เพิ่ม `card_snapshot` (CR-084) — สำหรับการสแกนบัตรประชาชน Smart Card Kiosk รอเจ้าหน้าที่คัดกรองและยืนยันตัวตน; ตาม flow รุ่นนั้น Walk-in จาก Kiosk กำหนดสถานะเป็น `pre_registered` และ `registered_via: 'kiosk'`.
> **schema_v 7** — เพิ่ม `web` ใน `registered_via` (CR-070 D-REG-VIA) — ประชาชนจองเข้าศูนย์เอง
> ผ่าน public portal (T-71). `api` (inbound, CR-071) ยังไม่เพิ่มในรอบนี้.
> **schema_v 6** — เพิ่ม `cancelled` ใน `current_stay.status` (CR-070 D-HOLD-CANCEL) — ยกเลิก
> hold/pre-registration; ไม่นับ occupancy; ไม่เช็คอินจากสถานะนี้.
> **schema_v 5** — เพิ่ม `age` (CR-057) — snapshot อายุตอนนี้ อิสระจาก `birth_year` (ไม่ derive
> ไปมา). ข้าม `schema_v 4` ในโค้ด — จองไว้ให้ `photo` (CR-054, approved แต่ยังไม่ implement ใน
> code ณ วันที่ CR-057 done); เมื่อ `photo` implement จริงจะต้อง reconcile เลข schema_v อีกครั้ง.
> **schema_v 4** — เพิ่ม `photo` (CR-049).
> **schema_v 3** — `current_stay.status` เปลี่ยนจาก 4 ค่าเป็น 6 ค่า: `pre_registered`,`active`,
> `temporary_leave`,`transferred`,`checked_out`,`deceased` (UI v5, CR-035).
> `special_needs` เปลี่ยนจาก fixed enum เป็น free-form `[str]` (6).
> schema_v 2 — เพิ่ม `country` (CR-007) และปรับปรุง `national_id` เป็น `person_id` (CR-028).

| Field                     | ชนิด                                                                                                                       | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `first_name`              | str                                                                                                                        | req | ตัดช่องว่างหัวท้าย; ห้าม empty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `last_name`               | str                                                                                                                        | req | ตัดช่องว่างหัวท้าย; **ว่างได้** เมื่อไม่มีนามสกุล (mononym / ชาวต่างชาติ เช่น พม่า) — field คงมีเสมอ เป็น `""` ได้ (CR-106)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `gender`                  | enum(`male`,`female`,`other`)\|null                                                                                        | req | key ต้องมีเสมอ; `null` = ไม่ระบุ — **ใช้ได้ทุกช่องทาง** (public/kiosk/Station 1/back-office/api; decision sync 2026-10-09 แทนที่ CR-154 FR-70) และเป็นค่าเริ่มต้นของฟอร์มลงทะเบียนทุกช่องทาง (ไม่แตะ = persist `null`, ไม่มี error "กรุณาเลือกเพศ"); `'other'` คงใน enum สำหรับ doc เดิมเท่านั้น — reader ต้องรับได้, ฟอร์มใหม่ไม่เสนอให้เลือก, แก้ไข doc ที่เป็น `'other'` ต้อง preserve จนกว่าผู้ใช้เลือก male/female/ไม่ระบุเอง; UI แสดง `null` และ `'other'` เป็น "ไม่ระบุ" และแก้ไขเพศได้ทุกช่องทาง (ไม่มี badge เตือน ไม่ block check-in); occupancy นับ `null`+`'other'` เป็น `gender_unspecified` (§9.1)                                                                                                                                                                                                                                               |
| `phone`                   | str\|null                                                                                                                  | req | UI บังคับกรอก — กด/พิมพ์ "ไม่มี" → เก็บ `null`; เก็บ normalize แล้ว (ตัวเลขล้วน เช่น `"0812345678"`) และต้องเป็นมือถือ 10 หลัก `^0\d{9}$` (CR-210; เอกสารเดิม 9 หลักยังอ่านได้); ฟิลด์เดียวต่อคน; input `+66XXXXXXXXX` / `66XXXXXXXXX` normalize เป็น `0XXXXXXXXX` (CR-148); kiosk walk-in: ห้ามซ้ำกับ evacuee ในศูนย์เดียวกันที่สถานะ Forecast (CR-149 §9 approved 2026-10-13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `nickname`                | str                                                                                                                        | opt | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `birth_year`              | int                                                                                                                        | opt | พ.ศ. 4 หลัก — ช่วง `currentBE − 150 ≤ birth_year ≤ currentBE` (**รวม** 150, ตรงกับ `age ≤ 150`); กรอกคู่กับ `age` ต้องต่างกันไม่เกิน ±1 ปี (CR-148)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `age`                     | int                                                                                                                        | opt | อายุ (ปี) ณ ตอนกรอกล่าสุด — snapshot ตรงๆ ไม่ derive จาก/ไปเป็น `birth_year` (CR-057)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `person_id`               | {`cardType`:enum(`national_id`,`passport`,`pink_card`,`other`,`anonymous`), `number`:str\|null}                            | opt | เอกสารแสดงตน — `cardType` default `"national_id"`; เมื่อ `anonymous` ระบบต้องใส่ `number = ANON-{ulid}` (unique, ค้นได้); มีบัตรภายหลัง → แทนที่ `person_id` ด้วยบัตรจริง (audit/`card_snapshot` ได้); เก็บ plaintext ไม่ออก public tier ทุกกรณี; `national_id` ต้อง 13 หลัก + ผ่าน checksum mod-11 ตอน create/แก้เลข (doc เดิมไม่ invalidate — CR-148)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `religion`                | enum(`buddhist`,`muslim`,`christian`,`other`,`unknown`)                                                                    | opt | ใช้วางแผนอาหาร halal; UI แสดง `other` เป็น「อื่นๆ (ระบุ)」 (CR-148)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `religion_other`          | str\|null                                                                                                                  | opt | ระบุศาสนาเมื่อ `religion = other` — trim ≤60, **บังคับ nonempty เมื่อ `other`**; ศาสนาอื่น → `null` (CR-148)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `country`                 | str                                                                                                                        | req | ประเทศ — บังคับมีค่าทุกคน; UI default `"THAILAND"` (ไม่บังคับ ISO)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `vulnerable_groups`       | [str]                                                                                                                      | opt | codes จาก master `vulnerable_group` (multi-select); default `[]` — **แยก** จาก `special_needs` (CR-112)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `disability_other_detail` | str\|null                                                                                                                  | opt | รายละเอียดเมื่อ `vulnerable_groups` มี `disability_other` — trim ≤120, ไม่บังคับ; เอา `disability_other` ออก → `null` (CR-148)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `special_needs`           | [str]                                                                                                                      | opt | free-form, nonempty หลัง trim; default `[]` (CR-046 — เดิม fixed enum; ไม่ผูก whitelist ในโค้ด; **ไม่** ปน taxonomy กลุ่มเปราะบาง)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `emergency_contact`       | {`name`:str, `phone`:str, `relation`:str}                                                                                  | opt | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `household_id`            | str\|null                                                                                                                  | opt | → `household:{ulid}` (null ได้สำหรับ `pre_registered` หรือ `kiosk_registered` ก่อนจัดเข้าครัวเรือน; CR-149 §9 (approved 2026-10-13): kiosk walk-in ได้ household `arriving` ทันที — เข้าครัวเรือนจากตู้ที่ที่อยู่ตรงกัน หรือสร้างใหม่จากที่อยู่บนบัตร/ThaiD — doc เก่ายัง null ได้)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `photo`                   | str\|null                                                                                                                  | opt | → image:{ulid} (§1.6) (CR-049) null/ไม่มี field = ไม่มีรูป                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `card_snapshot`           | {...}                                                                                                                      | opt | snapshot ข้อมูลชิปบัตรและที่อยู่ตามบัตรประชาชน (CR-084); `consented_at`: ts — เวลาที่ผู้ใช้ยินยอมก่อนอ่านชิปเต็ม (schema_v 11, proposed draft CR `draft-kiosk-walk-in-registration`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `current_stay`            | {`status`, `zone`, `since`}                                                                                                | req | `status`: enum(`pre_registered`,`kiosk_registered`,`arriving`,`active`,`room_confirmed`,`temporary_leave`,`transferred`,`checked_out`,`deceased`,`cancelled`) · `kiosk_registered` = kiosk อ่านชิปเต็มและบันทึกแล้ว รอยืนยันตัวตน/ข้อมูลและรับรายงานตัวที่ Station 1; `zone`: str\|null · `since`: ts — snapshot เท่านั้น ความจริง = movement · `room_confirmed` = Zone Arrival Confirmation หลัง `active` (CR-112)                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `preferred_zone`          | str\|null                                                                                                                  | opt | zone `code` ของศูนย์เดียวกันที่ Station 1 ระบุไว้ (ไม่บังคับ) — **ไม่ใช่การจัดโซน**: ไม่เปลี่ยน `current_stay`, ไม่มีผลต่อ queue/occupancy; Station 3 ใช้เป็นค่าเลือกเริ่มต้นเมื่อไม่มีอาการ EWAR และโซนยังเปิด; staff-only (ไม่ส่งออก public/external) (CR-159)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `booking_ref`             | str\|null                                                                                                                  | opt | `BK-{ulid}` = `external_bookings.booking_id` ของกลุ่มที่จองมา (EXT-008) — ใช้บอกว่า evacuee หลายคนมาจาก booking เดียวกัน; ตั้งเฉพาะ evacuee ที่ `registered_via = api` (worker ใส่ให้ทุก booking รวมกลุ่มขนาด 1); ไม่มี → ไม่ใส่ key หรือ `null`. **ไม่ใช่ `donation.booking_ref`** (`DN-…`, คนละ doc type). Opaque ไม่ใช่ PII — ไม่ project ลง `public_*` (CR-169 FR-63); staff แก้/รวม household ต้องคงค่าเดิม (FR-62) (CR-169)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `privacy`                 | {`search_excluded`:bool}                                                                                                   | req | default `{search_excluded:false}` (opt-out model). หลังลงทะเบียน เจ้าหน้าที่เปลี่ยนได้จากหน้ารายละเอียดผู้เข้าพักตามที่เจ้าตัวขอ ทุกครั้งเขียน `audit` `action: privacy_change` (CR-218). ข้อจำกัด: ศูนย์ที่ปิดแล้ว เปลี่ยนกลับเป็น `false` แล้วชื่อไม่กลับมาใน `public_persons` (CR-218 D-1, #1092)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `consent`                 | {`mode`, `health`, `ref`, `given_at`, `given_by`, `giver_evacuee_id`, `recorded_verbally_by`, `channel`, `notice_version`} | opt | ผลความยินยอม PDPA (schema_v 15); ไม่มี = ยังไม่ได้บันทึก. `mode`: enum(`full`,`basic`) — การลงทะเบียนใหม่เป็น `full` เสมอ; `basic` มีเฉพาะ doc ก่อน 2026-10-27 · `health`: bool — `false` เสมอเมื่อ `mode = basic` · `ref`: str `CS-` + 8 ตัวท้ายของ ULID ใหม่ที่สร้างตอนกดยืนยัน (Crockford base32 ตัวพิมพ์ใหญ่ เช่น `CS-7K3QZ9MD`) — 1 ค่าต่อการลงทะเบียน สมาชิกทุกคนใช้ค่าเดียวกัน · `given_at`: ts (เวลากดยืนยันฝั่ง client) · `given_by`: enum(`self`,`guardian`,`household_member`,`backfill`) — ไม่เขียน `guardian` แล้ว (doc เดิมเท่านั้น) · `giver_evacuee_id`: str\|null — evacuee id ของผู้ลงทะเบียน; `null` เมื่อ `given_by` = `self`/`backfill` · `recorded_verbally_by`: str\|null — user id ของเจ้าหน้าที่เมื่อบันทึกตามวาจา · `channel`: enum(`staff`,`kiosk`,`web`,`backfill`) · `notice_version`: str (เริ่ม `2026-10-25`; backfill = `backfill`). ค้นหาญาติไม่มี field ใน `consent` — เขียนลง `privacy.search_excluded` (FR-30/31). เปิดการแสดงของคน `mode = basic` ผ่านสวิตช์ (CR-218) → เขียน `mode = full`, `health = false`, `notice_version` = ฉบับปัจจุบัน, `given_at` = เวลายืนยัน ใน doc เดียวกับ `search_excluded = false` (`ref`, `given_by`, `giver_evacuee_id`, `channel`, `recorded_verbally_by` คงเดิม) |
| `registered_via`          | enum(`kiosk`,`staff`,`backoffice`,`app`,`web`,`import`,`paper`,`api`)                                                      | req | `kiosk` = Smart Card Kiosk, `staff` = Onsite desk walk-in, `web` = public portal (CR-070), `backoffice` = Admin desk, `api` = Partner booking EXT-008 ผ่าน worker inbound (CR-154)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `anonymized`              | bool                                                                                                                       | sys | default ไม่มี field; purge job ตั้ง `true` พร้อมล้าง PII (§retention data-model §7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Occupancy metrics (CR-112)** — นับบน Couch ของศูนย์นั้นเท่านั้น (ไม่นับ Mongo Unassigned Registration จน claim):

| Metric                                                | Stay set                                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Forecast** (คีย์ public `occupancy` / booking gate) | `pre_registered`, `kiosk_registered`, `arriving`, `active`, `room_confirmed`, `temporary_leave` |
| **Present**                                           | `active`, `room_confirmed`, `temporary_leave`                                                   |
| **In-zone**                                           | `room_confirmed` เท่านั้น                                                                       |
| **In-shelter**                                        | `active`, `room_confirmed`                                                                      |

**In-shelter** = ยอดคนในศูนย์ที่ความจุ / คลัง / Kitchen / SOP / `daily_calc.occupancy_snapshot` ใช้ร่วมกัน รวมถึง partner `occupancy_total` (EXT-005) และรายชื่อ EXT-007 (decision sync 2026-11-02)
([CR-224](../changes/01-core/CR-224-in-shelter-headcount.md); เดิม Kitchen / SOP นับ `active` อย่างเดียว)

ไม่นับ: `transferred`, `checked_out`, `deceased`, `cancelled` · `kiosk_registered` ไม่อยู่ใน Present, In-zone หรือ In-shelter

**Index:** `(last_name, first_name)` · `(phone)` · `(household_id)` · `(current_stay.status)` · `(person_id.number)`

- **Kiosk Lookup Indexes (CR-151):** ชุด `KIOSK_LOOKUP_MANGO_INDEXES` 4 ตัว ได้แก่ `['type', 'phone']` (`evacuee-type-phone-idx`), `['type', 'person_id.number']` (`evacuee-type-person-id-idx`), `['type', 'household_id']` (`evacuee-type-household-idx`), และ `['type', 'card_snapshot.address_no']` (`evacuee-type-card-address-no-idx`, CR-149 / #525) deploy แยกจาก referral indexes เพื่อรองรับการค้นหาผู้จองล่วงหน้าหน้า kiosk
- **Staff Search Indexes ([CR-229](../changes/02-people/CR-229-people-server-search.md), #554):** เพิ่มในชุด `KIOSK_LOOKUP_MANGO_INDEXES` อีก 4 ตัว (รวมเป็น 8 ตัว) สำหรับค้น evacuee ฝั่ง server แบบ "ขึ้นต้นด้วย": `['type', 'first_name']` (`evacuee-type-first-name-idx`), `['type', 'last_name']` (`evacuee-type-last-name-idx`), `['type', 'nickname']` (`evacuee-type-nickname-idx`), และ `['type', 'emergency_contact.phone']` (`evacuee-type-emergency-phone-idx`) ใช้ `evacuee-type-phone-idx` และ `evacuee-type-person-id-idx` เดิมซ้ำ · อยู่ใน DB ของศูนย์เท่านั้น ข้อมูลเก่าต้อง normalize ด้วย `pnpm normalize:evacuee-search` (ไม่ bump `schema_v`)

> **Kiosk Report-in (CR-151):** kiosk ปรับ flow จากเดิมที่สร้าง evacuee ใหม่จากบัตร (CR-097) เป็นการรับรายงานตัวผู้จองทางเว็บ (`registered_via: 'web'`) และอัปเดตสถานะเป็น `current_stay.status = 'arriving'` โดยคงเดิม (ไม่อัปเกรด schema_v; อิงตามเวอร์ชันปัจจุบันของ develop; ส่วน walk-in ที่จอง schema_v 12 อยู่ใน CR-149)

**Migration (schema_v 6 → 7, [CR-234](../changes/03-C-supply/CR-234-self-purchased-lot-flag.md)):** additive — เพิ่ม `lot.self_purchased` (opt); ไม่ backfill, แถว schema_v ≤ 6 อ่านได้และนับเป็นไม่ใช่ซื้อเอง; worker projector ไม่อ่าน `lot` ⇒ ไม่ bump `PROJECTION_VERSION`; ไม่ต้อง redeploy `_design/*`
**Migration (schema_v 2 → 3):** rename บน read — `registered`→`pre_registered`, `checked_in`→`active`;
`checked_out` เดิม (ออกทั่วไป) → `checked_out` ใหม่ (กลับภูมิลำเนา) ชั่วคราวจนกว่า manual review แยก
เคสที่ควรเป็น `transferred`; ไม่มี legacy value map ไป `temporary_leave`/`deceased` (เกิดจาก movement
action ใหม่เท่านั้น). `special_needs` (CR-046) ไม่ต้อง rename/transform — ค่า enum เดิม (เช่น
`"elderly"`) เป็น subset ของ "any nonempty string" อ่านผ่านได้ตรง ๆ

**Migration (schema_v 3 → 5, CR-057):** purely additive — `age` เป็น field เสริมล้วนๆ, doc เดิม
(schema_v ≤3) ไม่มี `age` ก็อ่านได้ปกติ ไม่ต้อง backfill; UI fallback ไปคำนวณอายุจาก `birth_year`
เมื่อไม่มี `age` (`evacueeAgeYears()` helper). เลข `4` (`photo`, CR-054) ถูกข้ามในโค้ดเพราะยังไม่
implement — ไม่กระทบ migration นี้

**Migration (schema_v 5 → 6, CR-070):** purely additive enum — `cancelled` เป็นค่าใหม่ของ
`current_stay.status`; doc เดิมไม่ต้อง backfill. ตั้งผ่าน `cancelPreRegistration` /
`cancelEvacueePreRegistration` (ไม่ผ่าน movement). Occupancy view ยัง emit ตาม status key;
`cancelled` ไม่รวมใน total/pre_registered buckets ของ dashboard payload

**Migration (schema_v 6 → 7, CR-070):** purely additive enum — `web` เป็นค่าใหม่ของ
`registered_via`; doc เดิมไม่ต้อง backfill และไม่มีโค้ดไหน branch บนค่านี้ (เขียนอย่างเดียว).
เขียนโดย public booking BFF เท่านั้น (`POST /api/public/v1/registrations`, T-71); staff UI
ยังใช้ `app` เหมือนเดิม. `api` (CR-071 inbound) ยังไม่เพิ่ม — รอ D-INBOUND-PLANE

**Migration (schema_v 7 → 8, CR-097):** purely additive — เพิ่ม `card_snapshot`, เพิ่ม `registered_via: 'kiosk'`, `person_id.number` index; doc เดิมไม่ต้อง backfill

**Migration (schema_v 8 → 9, CR-106):** purely additive enum — เพิ่ม `arriving` ใน `current_stay.status`; doc เดิม schema_v 8 อ่านได้ตามปกติโดยไม่ต้อง backfill, เมื่อเขียนใหม่ stamp schema_v 9

**Migration (schema_v 10 → 11, CR-148):** purely additive — `religion_other`, `disability_other_detail` default `null` ตอนอ่าน; doc เดิมไม่ต้อง backfill; validation ใหม่ใช้กับ input ใหม่/ค่าที่ถูกแก้เท่านั้น; เขียนใหม่ stamp schema_v 11

**Migration (schema_v 14 → 15, decision sync 2026-10-25):** additive — `consent` เป็น field เสริม (opt); doc เดิมที่ไม่มี key นี้อ่านได้ตามปกติ; backfill ครั้งเดียวด้วย script (central CouchDB, admin) ให้ evacuee ที่ไม่มี `consent` และไม่ `anonymized` ได้ `{mode:'full', health:<มี medical doc หรือไม่>, ref:<ใหม่ต่อคน>, given_at:<เวลารัน>, given_by:'backfill', giver_evacuee_id:null, recorded_verbally_by:null, channel:'backfill', notice_version:'backfill'}` + `schema_v: 15` โดยไม่แตะ `privacy.search_excluded` และ `medical`; script รันซ้ำได้ (ข้ามคนที่มี `consent`); เขียนใหม่ stamp `schema_v: 15`

**Migration (schema_v 13 → 14, CR-169):** purely additive — `booking_ref` เป็น field เสริม (opt/null) เขียนโดย worker inbound เท่านั้น (`registered_via: api`); doc เดิมไม่มี key นี้อ่านได้ตามปกติ ไม่ backfill (evacuee จาก booking ก่อน CR-169 ไม่มี `booking_ref` — ยอมรับ); reader ทุกจุดต้องไม่พังเมื่อไม่มี field นี้; staff แก้ evacuee หรือรวม household ต้องคงค่าเดิม (merge/spread doc เดิม); เขียนใหม่ stamp `schema_v: 14`. ณ 2026-10-17 `EVACUEE_SCHEMA_V` ของ worker = 14 (ค้างที่ 12 ก่อนหน้านี้)

**Migration (schema_v 11 → 12, CR-154):** relaxing + additive enum — doc เดิมมี `gender` ครบทุกตัว ไม่ต้อง backfill; reader ทุกจุดต้อง handle `gender = null` (label "ไม่ระบุ", occupancy breakdown ไม่นับเข้า male/female แต่นับใน total); `registered_via: api` เขียนโดย worker inbound `external_bookings` เท่านั้น; เขียนใหม่ stamp schema_v 12

**Decision sync 2026-10-09 (ไม่ bump `schema_v`):** รูปร่าง doc ไม่เปลี่ยน (v12 รับ `gender = null` อยู่แล้ว) — เปลี่ยนเฉพาะ rule การรับ input: ทุกช่องทางเขียน `null` ได้, ไม่ต้อง backfill, doc `'other'` เดิมไม่ถูกแปลง; reader ต้องรับ `null` และ `'other'` ทั้งคู่ (แสดง "ไม่ระบุ", นับ `gender_unspecified`); FastAPI intake schema (`unassigned_registrations`) ต้องรับ `gender: null`

**Migration (schema_v 9 → 10, CR-112):** purely additive — `anonymous` ใน `cardType`, `vulnerable_groups` default `[]` ตอนอ่าน, `room_confirmed` ใน stay; doc เดิมอ่านได้โดยไม่ต้อง backfill; เขียนใหม่ stamp schema_v 10

**Migration (schema_v 10 → 11, CR-149):** additive — เพิ่มค่า `kiosk_registered` ใน `current_stay.status` และ `card_snapshot.consented_at`; เอกสารเดิมอ่านได้โดยไม่ต้อง backfill และเมื่อเขียนใหม่ให้ stamp `schema_v: 11`. เอกสาร `shelter.feature_flags` เพิ่ม `kiosk_walk_in_registration_enabled` แบบ additive โดยไม่มีการ bump schema version ของ `shelter`.

### 1.2 `medical` — `medical:{ulid}` (1 doc ต่อ 1 evacuee)

| Field         | ชนิด                             | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | -------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evacuee_id`  | str                              | req | unique ต่อ evacuee — บังคับใน validate (สร้างซ้ำ = forbidden)                                                                                                                                                                                                                                                                                            |
| `blood_group` | enum(`A`,`B`,`AB`,`O`,`unknown`) | opt | —                                                                                                                                                                                                                                                                                                                                                        |
| `conditions`  | [str]                            | opt | โรคประจำตัว รายตัว — แต่ละค่าเป็น `code` ของ `master_data:chronic_disease` **หรือ** free text (CR-186). เขียนเป็น code เมื่อเลือกจาก master หรือข้อความตรง `label_th`/`label_en` ของ item `active` (`normalizeLabel`); นอกนั้นเก็บข้อความ (trim). display resolve code → label, free text แสดงตามที่เก็บ. ไม่ผูกกับ `vulnerable_groups: chronic_illness` |
| `medications` | [str]                            | opt | —                                                                                                                                                                                                                                                                                                                                                        |
| `allergies`   | [str]                            | opt | ประวัติการแพ้ รายตัว — แต่ละค่าเป็น `code` ของ `master_data:allergy` **หรือ** free text (CR-187; เช่น แพ้ยา). เขียนเป็น code เมื่อเลือกจาก master หรือข้อความตรง `label_th`/`label_en` ของ item `active` (`normalizeLabel`); นอกนั้นเก็บข้อความ (trim). display resolve code → label, free text แสดงตามที่เก็บ                                           |
| `track`       | enum(`normal`,`fast_track`)      | req | default `normal` — sync กับผล screening ล่าสุด                                                                                                                                                                                                                                                                                                           |
| `notes`       | str                              | opt | —                                                                                                                                                                                                                                                                                                                                                        |

**Index:** `(evacuee_id)` · ทุก role อ่านได้ (ไม่มี masking) · purge ก่อนใครตามวงจร PDPA

### 1.3 `household` — `household:{ulid}`

> **schema_v 6** — เพิ่ม `dorm_name`, `dorm_building`, `dorm_floor`, `dorm_room` สำหรับ `housing_type = apartment_dorm`; `pets` รวม ≤10 ตัวต่อครัวเรือน ([CR-148](../changes/00-baseline/CR-148-pre-register-validation-and-fields.md)).
> **schema_v 5** — เพิ่ม `housing_type`, `residence_landmark`; pet species `dog|cat|other` (+ notes เมื่อ `other`); `status` = derived compatibility เท่านั้น (CR-112).
> **schema_v 4** — เพิ่ม `status`, `checkout_destination` รองรับวงจรชีวิตครัวเรือน (check-in/out). CR-029.
> schema_v 3 — เพิ่ม `assets`, `vehicles[]` (หลายคัน), ขยาย `pets` (has_cage, image_url). CR-016.
> schema_v 2 — ลบ `zone` เดิม; เพิ่ม `municipality_zone` + `community` + ที่อยู่ flat 6 ฟิลด์. CR-011.
>
> **Residence (CR-106 / CR-112):** ฟิลด์ `address_no`…`postal_code` คือ **Residence** (ที่พักอาศัยร่วมของ Household) — ไม่ใช่ที่อยู่บนบัตรประชาชน (Identity-document address อยู่ที่ Evacuee). เมื่อ `housing_type = homeless` อนุญาตให้ `address_no` ว่างได้ แต่ต้องมี `residence_landmark` **หรือ** (`province` ∧ `district` ∧ `subdistrict`). UI ไทยใช้คำว่า「ครอบครัว」; canonical type ยังเป็น `household`.

| Field                  | ชนิด                                                                                                                            | req | หมายเหตุ                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`                | str                                                                                                                             | req | ชื่อเรียก — Station 1 สร้างอัตโนมัติ เช่น `ครอบครัวสมชาย` (CR-106)                                                                                                                                |
| `head_evacuee_id`      | str\|null                                                                                                                       | opt | ผู้ติดต่อหลัก (Primary Contact)                                                                                                                                                                                  |
| `status`               | enum(`pre_registered`,`arriving`,`checked_in`,`checked_out`,`cancelled`,`merged`)                                               | req | **derived** จากสมาชิก Evacuee (SoT = stay ของสมาชิก) — compatibility เท่านั้น; UI ห้ามเลือกสถานะ household อิสระ (CR-112) · `merged` = ครอบครัวต้นทางที่ถูกรวมเข้าครอบครัวอื่นแล้ว (ย้ายสมาชิกออกหมด)                                                                         |
| `checkout_destination` | {`type`:enum(`returned_home`,`transferred_shelter`,`referred_facility`,`other`,`shelter_closed`), `destination_name`:str?, `notes`:str?} \| null | opt | ปลายทางหลังเช็คเอาต์ — บังคับเมื่อ `status = 'checked_out'`                                                                                                                                       |
| `housing_type`         | enum(`owned_house`,`rented_house`,`condo`,`apartment_dorm`,`homeless`) \| null                                                  | opt | code จาก master `housing_type` (CR-112)                                                                                                                                                           |
| `residence_landmark`   | str\|null                                                                                                                       | opt | จุดสังเกต / ที่อยู่โดยประมาณเมื่อไม่มีบ้านเลขที่ (CR-112)                                                                                                                                         |
| `dorm_name`            | str\|null                                                                                                                       | opt | ชื่อหอพัก/อะพาร์ตเมนต์ — **บังคับเมื่อ `housing_type = apartment_dorm`**; เปลี่ยนประเภทอื่น → `null` (CR-148)                                                                                     |
| `dorm_building`        | str\|null                                                                                                                       | opt | อาคาร/ตึก (CR-148)                                                                                                                                                                                |
| `dorm_floor`           | str\|null                                                                                                                       | opt | ชั้น — str รองรับ "G", "M", "3A" (CR-148)                                                                                                                                                         |
| `dorm_room`            | str\|null                                                                                                                       | opt | เลขห้อง — **บังคับเมื่อ `housing_type = apartment_dorm`** (CR-148)                                                                                                                                |
| `municipality_zone`    | str\|null                                                                                                                       | opt | เขตเทศบาล — **free text** (CR-137); ไม่ใช่ code จาก master_data                                                                                                                                   |
| `community`            | str\|null                                                                                                                       | opt | ชุมชน — **free text** (CR-137); ไม่ใช่ code จาก master_data                                                                                                                                       |
| `pets`                 | [{`species`:enum(`dog`,`cat`,`other`), `count`:int, `notes`:str?, `has_cage`:bool?, `image_url`:str?}]                          | opt | default `[]` — `species=other` → `notes` บังคับ nonempty; แสดงเฉพาะเมื่อ shelter `feature_flags.allow_pets = true`; `count` 1–10 และรวมทุกแถว ≤10 ตัวต่อครัวเรือน (CR-148) ตอนกรอก/แก้ฟอร์ม — claim จากคิวกลางที่ append เข้า household เดิมรับทั้งหมดแม้เกิน 10 (CR-189 A2)                        |
| `assets`               | {`description`:str, `image_url`:str\|null} \| null                                                                              | opt | ทรัพย์สินมีค่า/สัมภาระ — แสดงเฉพาะเมื่อ `feature_flags.allow_assets = true`                                                                                                                       |
| `vehicles`             | [{`type`:enum(`car`,`motorcycle`,`other`), `license_plate`:str\|null}]                                                          | opt | default `[]` — รายการยานพาหนะ (หลายคันได้) แสดงเฉพาะเมื่อ `feature_flags.allow_vehicles = true`                                                                                                   |
| `notes`                | str                                                                                                                             | opt | —                                                                                                                                                                                                 |
| `address_no`           | str\|null                                                                                                                       | opt | Residence — บ้านเลขที่ เช่น `"123/45"`; ว่างได้เมื่อ `housing_type=homeless`; หอพัก → ระบบเขียนค่าสรุป `"<dorm_room> <dorm_name> อาคาร <dorm_building> ชั้น <dorm_floor>"` (ตัดส่วนว่าง — CR-148) |
| `village_no`           | str\|null                                                                                                                       | opt | Residence — หมู่ที่ / ตรอก / ซอย / ถนน เช่น `"หมู่ 2"`                                                                                                                                            |
| `subdistrict`          | str\|null                                                                                                                       | opt | Residence — ตำบล / แขวง                                                                                                                                                                           |
| `district`             | str\|null                                                                                                                       | opt | Residence — อำเภอ / เขต                                                                                                                                                                           |
| `province`             | str\|null                                                                                                                       | opt | Residence — จังหวัด                                                                                                                                                                               |
| `postal_code`          | str\|null                                                                                                                       | opt | Residence — รหัสไปรษณีย์ เช่น `"90110"`                                                                                                                                                           |

สมาชิก = evacuee ที่ `household_id` ชี้มา (ทางเดียว — ไม่เก็บ list สมาชิกใน household กัน conflict)

**Household status derive (CR-112):**

1. if no members OR every member `cancelled` → `cancelled`
2. else if any member Present (`active` \| `room_confirmed` \| `temporary_leave`) → `checked_in`
3. else if any member `arriving` → `arriving`
4. else if any member `pre_registered` \| `kiosk_registered` → `pre_registered` (`kiosk_registered` remains a distinct evacuee stay status; household status is compatibility-derived)
5. else if any member in `checked_out` \| `transferred` \| `deceased` → `checked_out`
6. else → `cancelled`

`merged` ไม่ได้มาจากกฎ derive ข้างบน — ตั้งโดย flow รวมครอบครัวเท่านั้น (ย้ายสมาชิกทั้งหมดไปครอบครัวปลายทาง) และเป็นสถานะสุดท้าย

**Migration (schema_v 1 → 2):** ลบ `zone`; field ใหม่ทั้งหมด optional → doc เดิมไม่ต้อง backfill.
**Migration (schema_v 2 → 3):** `assets`/`vehicles` optional/default-empty — doc เดิมไม่ต้อง backfill; ไม่มีข้อมูล production ณ วันที่ bump จึง ignore `vehicle` เดี่ยว (ถ้ามี) แล้วเริ่มต้น `vehicles: []`.
**Migration (schema_v 3 → 4):** lazy read-on-open — doc ที่ไม่มี `status` ได้ `status: 'checked-in'` (สมมติอยู่ในศูนย์แล้ว); `checkout_destination` default `null`; ไม่ต้อง backfill batch
**Migration (schema_v 5 → 6, CR-148):** purely additive — `dorm_*` default `null`; หอพักเดิมคงข้อมูลใน `address_no`/`residence_landmark` (ไม่ parse ย้อนหลัง); เขียนใหม่ stamp schema_v 6
**Migration (schema_v 4 → 5, CR-112):** additive `housing_type`/`residence_landmark`; **backfill pets** `bird` → `other` + `notes = "นก"`; เขียนใหม่ stamp schema_v 5

### 1.4 `movement` — `movement:{ulid}` · **append-only**

| Field         | ชนิด                                                                                                                                         | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evacuee_id`  | str                                                                                                                                          | req | —                                                                                                                                                                                                                                                                                                                                                                                                    |
| `action`      | enum(`check_in`,`check_out`,`transfer_out`,`transfer_in`,`leave_temporary`,`return_from_leave`,`mark_deceased`,`zone_change`,`confirm_room`,`revert_status`) | req | ผลต่อ `current_stay.status`: `check_in`/`transfer_in`/`return_from_leave`→`active` · `confirm_room`→`room_confirmed` (eligible จาก `active`; ต้องมี zone) · `check_out`→`checked_out` · `transfer_out`→`transferred` · `leave_temporary`→`temporary_leave` · `mark_deceased`→`deceased` (terminal) · `zone_change`→**คง status** จาก `active` หรือ `room_confirmed` อัปเดตเฉพาะโซน (CR-106 / CR-112) · `revert_status`→`to_status` (manual override โดย SM/SA จากสถานะใดก็ได้ไปสถานะอื่นใดก็ได้; ล้าง `zone` เมื่อ `to_status` ∈ `pre_registered`/`kiosk_registered`/`arriving`/`cancelled`; CR-262 + A1) |
| `zone`        | str\|null                                                                                                                                    | opt | โซนที่เข้า (`check_in`) หรือโซนปลายทาง (`zone_change`; บังคับมีค่าเมื่อ action เป็น `zone_change` หรือ `confirm_room`)                                                                                                                                                                                                                                                                               |
| `destination` | {`kind`:enum(`home`,`shelter`,`hospital`,`other`), `shelter_code`:str?, `detail`:str?}                                                       | opt | ใช้กับ check_out / transfer_out                                                                                                                                                                                                                                                                                                                                                                      |
| `reason`      | str                                                                                                                                          | opt | **บังคับ nonempty หลัง trim เมื่อ `action = check_out`** (CR-112) **หรือ `revert_status`** (CR-262); อื่นๆ optional. `shelter_closed` = เช็คเอาต์จาก flow ปิดศูนย์ (CR-219) — ยอมให้ check_out จาก `temporary_leave` / `arriving` / `kiosk_registered` เฉพาะ flow นี้                                                                                                                                                                                                                                                                                                                    |
| `from_status` | enum(stay status) | opt | เฉพาะ `revert_status` — สถานะก่อนเปลี่ยน (audit) |
| `to_status` | enum(stay status) | opt | **บังคับเมื่อ `action = revert_status`** — สถานะปลายทาง: stay status ใดก็ได้ที่ต่างจากสถานะปัจจุบัน (CR-262 A1; เดิมจำกัดเฉพาะย้อนกลับ) |
| `occurred_at` | ts                                                                                                                                           | req | เวลาเหตุการณ์จริง (ไม่ใช่เวลา sync)                                                                                                                                                                                                                                                                                                                                                                  |

**Guards (CR-112):**

```text
CONFIRM_ROOM_ELIGIBLE = [active]
CHECK_IN_ELIGIBLE     = [pre_registered, arriving, temporary_leave, checked_out, transferred]
  → result stay = active (zone required)
CHECK_OUT / TRANSFER_OUT / LEAVE_TEMPORARY / MARK_DECEASED eligible from:
  [active, room_confirmed]
ZONE_CHANGE eligible from: [active, room_confirmed]
REVERT_STATUS (manual override, SM/SA only)   (CR-262 + A1)
  → from any stay status; to_status = any stay status ≠ current (no pipeline order, no terminal block)
  → reason required; zone: cleared for pre_registered / kiosk_registered / arriving / cancelled;
    kept for active / room_confirmed (a zone must exist — pick one first) and for the departed targets
  → enforced in domain assertMovementAllowed + UI, and in validate_doc_update: revert_status movement
    needs system_admin or shelter_manager of this shelter, a non-empty reason and a valid to_status;
    a direct evacuee write lowering current_stay.status from active/room_confirmed
    (order pre_registered = kiosk_registered < arriving < active < room_confirmed)
    (REG stepping back, incl. stripping current_stay) needs SM/SA (CR-262 FR-14, unchanged)
```

**Index:** `(evacuee_id, occurred_at)` · view `occupancy`

> **ส่งต่อโรงพยาบาลผ่าน M5 (draft CR referral-m5 D9):** เมื่อ M5 แจ้งว่ารถออกแล้ว (`in_transit` หรือ `arrived` ถ้าพลาดสถานะรถออก) sync worker เขียน `leave_temporary` ให้ผู้ป่วยทีละคน
> - `_id` คงที่ `movement:m5_leave_temporary:{referral ulid}` (ข้อยกเว้นของ `movement:{ulid}` — รันซ้ำแล้วไม่เกิดซ้ำ) · `created_by` `m5:worker` · `destination.kind` `hospital`
> - เปลี่ยน `current_stay` เป็น `temporary_leave` เฉพาะจาก `active` / `room_confirmed` · สถานะอื่นไม่เขียนอะไร
> - กลับศูนย์ (`return_from_leave`) และ `check_out` ยังทำด้วยมือ

### 1.5 `screening` — `screening:{ulid}` · **append-only** · **schema_v 2** (CR-106)

| Field            | ชนิด                                                                                           | req | หมายเหตุ                                         |
| ---------------- | ---------------------------------------------------------------------------------------------- | --- | ------------------------------------------------ |
| `evacuee_id`     | str                                                                                            | req | —                                                |
| `symptoms`       | [str]                                                                                          | opt | default `[]`                                     |
| `temperature_c`  | num\|null                                                                                      | opt | —                                                |
| `track`          | enum(`normal`,`fast_track`)                                                                    | req | ผลการคัดแยกครั้งนี้                              |
| `needs_referral` | bool                                                                                           | req | default `false`                                  |
| `notes`          | str                                                                                            | opt | —                                                |
| `screened_at`    | ts                                                                                             | req | —                                                |
| `triage_level`   | enum(`green`,`yellow`,`red`)\|null                                                             | opt | ผลคัดแยก triage 3 สี (schema_v 2) — Station 2 เขียนทุกครั้ง ค่าเริ่มต้น `green` (CR-258); doc ช่วง 2026-09-07 → 2026-11-17 ไม่มีค่า |
| `vital_signs`    | {`blood_pressure_sys`:num?, `blood_pressure_dia`:num?, `heart_rate`:num?, `spo2_percent`:num?} | opt | สัญญาณชีพ (schema_v 2)                           |

**Index:** `(evacuee_id, screened_at)` · view `latest_screening`

**Migration (schema_v 1 → 2, CR-106):** purely additive — เพิ่ม `triage_level` (เขียว/เหลือง/แดง) และ `vital_signs` (ความดัน, ชีพจร, SpO2); doc เดิม schema_v 1 อ่านได้ตามปกติโดยไม่ต้อง backfill, เมื่อเขียนใหม่ stamp schema_v 2

> **CR-258 (2026-11-17):** `triage_level` กลับมาใช้ — Station 2 เขียนเขียว/เหลือง/แดง และ Station 3 แนะนำโซนกักตัวเมื่อ `yellow`/`red` · `vital_signs`, `temperature_c`, `needs_referral` ยังเลิกเขียนใหม่ตาม CR-106 amendment 2026-09-07 (อ่านได้เป็น legacy) · ไม่ bump `schema_v`

### 1.6 `image` — `image:{ulid}` · **schema_v 2** (CR-049, CR-175 donor photos)

> **schema_v 2** — เพิ่ม `purpose` + `donation_id` (opt) สำหรับรูปของบริจาคที่ผู้บริจาคแนบ ([CR-175 donor photos](../changes/04-donation/CR-175-donation-donor-photos.md)). writer ทุกจุดเขียน schema_v 2 จากค่าคงที่ (`IMAGE_SCHEMA_V` ใน `features/images/domain/image.ts` และ `couch_birth.py`).

Doc type ทั่วไป (ไม่ผูกเฉพาะ evacuee) สำหรับเก็บรูปเป็น **CouchDB attachment** — ตัวเอกสารเก็บแค่
เมตาดาต้า ตัวไบต์รูปจริงอยู่ใน `_attachments`

| Field                                                  | ชนิด | req | หมายเหตุ                                                             |
| ------------------------------------------------------ | ---- | --- | -------------------------------------------------------------------- |
| `filename`                                             | str  | req | ชื่อไฟล์ต้นฉบับจาก client                                            |
| `content_type`                                         | str  | req | MIME ของ `full` (`image/webp`; Kiosk JPEG fallback ใช้ `image/jpeg`) |
| `width` / `height`                                     | int  | req | ขนาดพิกเซลหลัง resize; JPEG fallback เก็บขนาดต้นฉบับ                 |
| `original_size` / `compressed_size` / `thumbnail_size` | int  | req | bytes — ก่อน compress / หลัง compress / thumbnail                    |
| `caption`                                              | str  | opt | default `''`                                                         |
| `purpose`                                              | enum(`donation`) | opt | ตั้งเฉพาะรูปของบริจาคจาก BFF `POST /api/public/v1/donations/photos` (CR-175 FR-8) · ไม่มี = รูปประเภทเดิม (staff, ลงทะเบียนล่วงหน้า, เคลม, kiosk) — ไม่ถูกลบโดยงานลบรูปกำพร้า |
| `donation_id`                                          | str  | opt | `donation:{ulid}` ที่รูปนี้ผูกอยู่ · worker inbound เขียนตอนคัดลอกใบลง CouchDB (CR-175 FR-11a) · มีแล้ว = ใช้กับใบอื่นไม่ได้ (`PHOTO_ALREADY_USED`) และไม่ถูกลบ (FR-16a) |

**Attachments:** `full` (WEBP ≤1024px, quality 0.82), `thumb` (WEBP square-crop 200px; optional สำหรับ JPEG fallback) — เขียนผ่าน
`PUT /{db}/{docid}/{attname}?rev=...` (HTTP ตรง). **Writers:** (1) staff onsite — browser AuthSession
ผ่าน `/couch` proxy; (2) public **shelter booking** — BFF `POST /api/public/v1/registrations/photos`
→ roleless `public_writer` (คืน `image:{ulid}` ให้ `evacuee.photo` / `pets[].image_url`);
(3) Unassigned claim — FastAPI migrates GridFS `gfs:{oid}` → Couch `image:{ulid}` (CR-113 §9.5); (4) Smart Card Kiosk walk-in — `POST /api/v1/scanner/kiosk/register` ใช้ `adminFetch` เขียน `_attachments.full` และ `_attachments.thumb` ใน `PUT` เดียว แล้วใส่ `_id` ลง `evacuee.photo` ก่อนเขียน evacuee (draft CR `draft-kiosk-walk-in-registration`, §7); (5) **รูปของบริจาค** (CR-175 donor photos) — BFF `POST /api/public/v1/donations/photos` → roleless `public_writer` ตั้ง `purpose: 'donation'` · `full` ≤1600px quality 0.8 (WEBP; browser ที่ encode WEBP ไม่ได้ส่ง JPEG) ≤1.5MB, `thumb` 200px · server ตรวจ magic bytes (JPEG/WEBP) · worker inbound เขียน `donation_id` ภายหลัง (admin).

**Index (CR-175 FR-16):** Mango partial index `image-donation-unbound-created-idx` (ddoc `donation-photo-orphans`) — `fields: ['created_at']` + `partial_filter_selector: { type: 'image', purpose: 'donation', donation_id: { $exists: false } }` · worker retention ใช้ `use_index` ลบรูปที่ยังไม่ผูกใบเกิน 24 ชม. (ลบด้วย `_rev` ที่อ่านมา — รูปที่ถูกผูกระหว่างนั้นจะ conflict และไม่ถูกลบ).

**Migration (schema_v 1 → 2):** `purpose` / `donation_id` optional → doc เดิมไม่ต้อง backfill · ไม่มี `purpose` = รูปประเภทเดิม (ไม่ถูกลบโดย FR-16).

### 1.7 `people_import_log` — `people_import_log:{ulid}` · **schema_v 1** · **append-only** (CR-071)

Log 1 doc ต่อ 1 batch ของการ import ครัวเรือน+สมาชิกจาก Excel/CSV (T-72). envelope กลาง **มี
`shelter_code`** — ต่างจาก `shelter_import_log` (§3.7) ที่อยู่ใน `registry` เพราะ `results[]` ของ log นี้
มีชื่อผู้ประสบภัย จึงต้องอยู่ใน db ของศูนย์เดียวกับข้อมูลคนที่มันอ้างถึง (shelter-scope isolation).
เขียนหลัง commit เสร็จ; ไม่แก้ย้อนหลัง

| Field            | ชนิด           | req | หมายเหตุ                                                    |
| ---------------- | -------------- | --- | ----------------------------------------------------------- |
| `source`         | enum(`people`) | req | ชนิดข้อมูลที่ import (ตอนนี้มีแค่ people)                   |
| `filename`       | str            | req | ชื่อไฟล์ที่อัปโหลด (.xlsx หรือ .csv)                        |
| `imported_by`    | str            | req | `name` ของผู้ import (จาก session)                          |
| `total_rows`     | int            | req | จำนวน**ครัวเรือน**ที่อ่านได้จากไฟล์ (ไม่ใช่จำนวนคน)         |
| `success_count`  | int            | req | ครัวเรือนที่สร้างสำเร็จ                                     |
| `skipped_count`  | int            | req | ครัวเรือนที่ข้ามเพราะหัวหน้าครัวเรือนซ้ำกับคนในศูนย์นี้แล้ว |
| `error_count`    | int            | req | ครัวเรือนที่ล้มเหลว (validation + server)                   |
| `created_people` | int            | req | จำนวนคนที่เขียนจริงรวมทุกครัวเรือน (หัวหน้า + สมาชิก)       |
| `skipped_people` | int            | req | จำนวนคนที่ข้ามเพราะซ้ำกับคนที่มีอยู่แล้วในศูนย์นี้          |
| `results`        | array          | req | ผลรายครัวเรือน — ดูรูปด้านล่าง                              |
| `started_at`     | str (ISO)      | req | เวลาเริ่ม commit                                            |
| `finished_at`    | str (ISO)      | req | เวลาเสร็จ                                                   |

`results[]`: `{ row: int (แถวข้อมูลที่ 1-based ของชีตครัวเรือน), label: str|null, status:
'created'|'skipped_duplicate'|'validation_error'|'server_error', household_id?: str (เมื่อ created),
created_members?: int (สมาชิกที่เขียน ไม่รวมหัวหน้า), skipped_members?: int,
existing_evacuee_id?: str (คนเดิมที่ทำให้ครัวเรือนนี้ถูกข้าม), errors?: [{ column: str, message: str,
sheet?: str, line?: int }] }`

**ขอบเขตของ `results[]`:** เก็บไม่เกิน **200 ครัวเรือนแรก** และ `message` ยาวไม่เกิน **200 ตัวอักษร**
(เกินแล้วตัดท้ายด้วย `…`) — เหตุผลเดียวกับ §3.7. counters ด้านบนยังนับครบทุกแถวเสมอ

**เขียน/อ่าน:** บทบาทที่ import ได้ (`registration_staff`, `shelter_admin`, `shelter_manager` — CR-071)
เขียนผ่านเซสชัน staff ตรงจาก browser; `_design/access` ของ `shelter_*` ต้องมี `people_import_log`
ทั้งใน whitelist และ append-only list (ดู §8 ข้อ 2) มิฉะนั้น import สำเร็จแต่ประวัติเขียนไม่ลง

**Index:** ไม่ต้องมี secondary index — prefix scan `people_import_log:` ผ่าน `_all_docs` เพียงพอ

**หมายเหตุ sync:** worker ไม่รู้จัก doc type นี้ จึงถูกข้ามในการ project ลง MongoDB (ไม่มี public
projection — เป็นข้อมูลหลังบ้านล้วน)

### 1.8 `station_log` — `station_log:{ulid}` · **schema_v 1** · **append-only** (CR-192)

Log เวลา `start` / `complete` ต่อ evacuee ต่อ station ของ intake pipeline (ADR-0001: Station 1
Registration/Report-in, Station 2 Medical Screening, Station 3 Zoning) พร้อม `channel` ที่ให้บริการ
เพื่อสรุปเวลาให้บริการเฉลี่ยต่อ station แยกช่องทาง (staff dashboard ต่อศูนย์). 1 event = 1 doc (2 doc
ต่อ visit); `created_at = updated_at`; ไม่แก้/ลบย้อนหลัง. `duration` ไม่ persist — derive ตอนสรุปใน BFF.
ไม่มี PII (อ้าง `evacuee_id` เท่านั้น) · operational data — worker ไม่รู้จัก type นี้ (ไม่ project ลง
Mongo, ไม่ bump `PROJECTION_VERSION`) · retention เดียวกับ `movement`

| Field         | ชนิด                     | req | หมายเหตุ                                                                                                       |
| ------------- | ------------------------ | --- | -------------------------------------------------------------------------------------------------------------- |
| `evacuee_id`  | str                      | req | evacuee ที่รับบริการ                                                                                           |
| `station`     | int (`1`,`2`,`3`)        | req | ตาม pipeline ADR-0001                                                                                          |
| `action`      | enum(`start`,`complete`) | req | —                                                                                                              |
| `channel`     | enum(`kiosk`,`staff`)    | req | ช่องทางที่ให้บริการ step นี้ (ไม่ใช่ `registered_via`); **station 2 และ 3 ต้องเป็น `staff`** (Zod ฝั่ง client) |
| `device_id`   | str                      | opt | ใส่เมื่อ `channel = 'kiosk'` (scanner device จาก principal ที่ authenticate แล้ว ไม่รับจาก body)               |
| `occurred_at` | ts                       | req | เวลาเหตุการณ์จริง (ไม่ใช่เวลา sync)                                                                            |

`created_by` = `kiosk:{device_id}` เมื่อ kiosk เขียน; ชื่อผู้ใช้ staff เมื่อ staff เขียน

**นิยาม start/complete**

| Station | `start` =                                                                                                                                                                                                                                                                                                                                   | `complete` =                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1       | **staff:** เปิดฟอร์ม (walk-in เปล่า หรือหน้า report-in) — client ถือเวลาเปิดฟอร์มไว้แล้วเขียน `start` (`occurred_at` = เวลาเปิดฟอร์ม) พร้อม `complete` ตอนบันทึกสำเร็จ ต่อสมาชิกที่บันทึกทุกคน · **kiosk:** เวลา lookup สำเร็จ / อ่านบัตร walk-in (client ส่งมา, server clamp: ไม่เกินปัจจุบัน และไม่เก่ากว่า 2 ชม. มิฉะนั้นใช้เวลา server) | บันทึก evacuee เป็น `current_stay.status = arriving` สำเร็จ (kiosk: ต่อสมาชิกที่เลือกแต่ละคน) |
| 2       | staff เปิดฟอร์ม screening ของ evacuee (idempotent)                                                                                                                                                                                                                                                                                          | บันทึก `screening` สำเร็จ                                                                     |
| 3       | staff เปิดหน้า zoning ของ evacuee (idempotent)                                                                                                                                                                                                                                                                                              | บันทึก movement `check_in` สำเร็จ (bulk zoning เขียน `complete` อย่างเดียว ไม่มี `start`)     |

**Stale window = 2 ชั่วโมง.** `start` ของ staff Station 2/3 เขียนซ้ำไม่ได้ถ้ามี `start` ของ
`(evacuee_id, station)` ที่ยังไม่มี `complete` และอายุ ≤ stale window (กันเปิดหน้าซ้ำ/refresh); ถ้าเก่ากว่า
ให้เขียน `start` ใหม่

**Visit (pairing — ทำใน BFF ไม่ใช่ CouchDB map):** key `(evacuee_id, station)`; `complete` แรกที่
`occurred_at ≥ start`, ก่อน `start` ถัดไปของ key เดียวกัน และห่างจาก `start` ไม่เกิน stale window;
`channel` ของ visit = `channel` ของ `start`.

- `start` ไม่มี `complete` และอายุ ≤ stale window (และเป็น `start` ล่าสุดของ key) = `open_visits` (ไม่นับในค่าเฉลี่ย)
- `start` ไม่มี `complete` และอายุ > stale window หรือถูก `start` ใหม่ทับ = abandoned (ไม่นับที่ใด)
- `complete` ไม่มี `start` = นับเป็น throughput (`visits`) แต่ไม่นับในค่าเฉลี่ย
- visit นับตามวันที่ (Asia/Bangkok) ของ `start`

**เขียน/อ่าน:** kiosk — BFF ฝั่ง server ด้วย admin credential (Station 1 เท่านั้น); staff —
browser ผ่าน repository ของ feature `people` ตาม guard เดิมของหน้า (`registration_staff`) ·
`channel = 'staff'` มาจากโค้ดหน้า staff **ไม่ได้ verify ฝั่ง server** (`validate_doc_update` ตรวจแค่
whitelist + append-only — security concern แยกตาม #850). เขียน log ล้มเหลวต้องไม่ block การทำงานหลักของ
station (staff เห็น warning toast).

**Index:** Mango `(type, evacuee_id, station, occurred_at)` (หา `start` ค้างตามกฎ idempotent ด้านบน;
คนละตัวกับ view) · view `station_logs_by_station` (§7)

---

### 1.9 `evacuee_qr` — `evacuee_qr:{ulid}` · **schema_v 2** · **prints[] append-only** (CR-233)

> **schema_v 2 (proposed 2026-11-10 — CR-233 Amendment A2, #1301)** — เพิ่ม `prints[].marker` = ระดับความเปราะบางที่พิมพ์บนบัตรใบนั้น (`red` \| `yellow` \| `null`) server คำนวณเองตอนออก (FR-EQR-51..53) · additive แบบ lazy: doc v1 ถูกเขียนเป็น v2 ตอน append ครั้งถัดไป entry เดิมคงไว้ไม่มี `marker` (append-only, ไม่ backfill) · VDU รับ `schema_v` 1 และ 2 → ต้อง `pnpm redeploy:access` ก่อน client รุ่นใหม่

Log การปริ้น Person QR ของ evacuee (1 doc ต่อ 1 evacuee) — ทุกครั้งที่สั่งปริ้นเพิ่ม 1 entry ท้าย `prints[]` และ
**entry สุดท้ายคือ QR ที่ยังใช้ได้เพียงใบเดียว** ใบก่อนหน้าหมดอายุทันที (ไม่มี TTL). Payload ของ QR =
`evacuee:{ULID}@{hash6}`; `hash6` = 6 ตัวแรกของ hex ตัวพิมพ์เล็กของ `sha1(printed_at)` (UTF-8 bytes ของ string
`printed_at` ตามที่เก็บ) คำนวณโดย server ตอนออกเท่านั้นและ **เก็บใน `prints[].hash`** — ตัวตรวจทุกตัวเทียบ `hash6` ที่สแกนกับ `hash` ที่เก็บ ไม่คำนวณซ้ำ (อัปเกรดเป็น HMAC ภายหลังเป็นงานฝั่ง server ล้วน). แยกจาก `evacuee` เพื่อไม่ให้ชน
`409` กับ check-in/zoning และไม่ถูก project ไป `public_persons`. ไม่มี PII (อ้าง `evacuee_id` เท่านั้น) ·
operational data — worker ไม่รู้จัก type นี้ (ไม่ project ลง Mongo, ไม่ bump `PROJECTION_VERSION`).

**`_id` = `evacuee_qr:{ULID}` โดย `{ULID}` เท่ากับ ULID ของ `evacuee:{ULID}` ที่อ้างถึง** (ข้อยกเว้น §0 — อ่านด้วย
`_id` ตรง ไม่ต้องมี index).

| Field        | ชนิด     | req | หมายเหตุ                                                                                                                       |
| ------------ | -------- | --- | ------------------------------------------------------------------------------------------------------------------------------ |
| `evacuee_id` | str      | req | `evacuee:{ULID}` (ULID เดียวกับ `_id`)                                                                                         |
| `prints`     | [`print`] | req | เรียงตามเวลา เพิ่มท้ายเท่านั้น; doc ที่ server สร้างมี ≥ 1 entry เสมอ (ตัวอ่านต้องรับ `[]` ได้ = ยังไม่เคยปริ้นด้วยระบบใหม่)       |
| `created_at` / `updated_at` | ts | sys | `created_at` = `printed_at` ของ entry แรก; `updated_at` = `printed_at` ของ entry ล่าสุด (ไม่ตามกติกา append-only ของ §0 เพราะ doc ถูก PUT ซ้ำ) |
| `created_by` | str      | sys | `printed_by` ของ entry แรก                                                                                                     |

`print` = `{ printed_at, hash, printed_by, source, marker? }`

| Field        | ชนิด                                                                 | req | หมายเหตุ                                                                                                                       |
| ------------ | -------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------ |
| `printed_at` | ts (ISO 8601 UTC, ms, ลงท้าย `Z`, เช่น `2026-11-06T08:15:30.123Z`)    | req | ต้องมากกว่า `printed_at` ของ entry ก่อนหน้าเสมอ (strictly increasing; server ใช้ `max(now, last + 1 ms)`); server ใช้ string นี้คำนวณ `hash` |
| `hash`       | str (`^[0-9a-f]{6}$`)                                                | req | 6 ตัวแรกของ hex ตัวพิมพ์เล็กของ `sha1(printed_at)` — **server เขียนตอนออก** ห้ามแก้; ไม่ซ้ำกับ `hash` ของ entry อื่นในคนเดียวกัน (ถ้าซ้ำ server เลื่อน `printed_at` 1 ms แล้วออกใหม่); ตัวตรวจเทียบกับค่านี้ ไม่คำนวณซ้ำ |
| `printed_by` | str                                                                  | req | `kiosk:{device_id}` เมื่อ kiosk ออก, ชื่อผู้ใช้ staff (`_users` name จาก `_session`) เมื่อ staff ออก — server ตั้งเอง             |
| `source`     | enum(`kiosk_checkin`,`kiosk_reprint`,`profile`,`family_batch`)       | req | ที่มาของการปริ้น — **คนละ field** กับ `source: "qr"` ของ kiosk lookup และ `source: evacuee_qr` ของ print-job (CR-222)           |
| `marker`     | enum(`red`,`yellow`) \| null                                         | sys | (v2, A2) ระดับความเปราะบางที่พิมพ์บนบัตรใบนี้ — **server คำนวณตอนออก** จาก screening ล่าสุดของคนนั้น (`track = fast_track` → `red`) และ `evacuee.vulnerable_groups` (≥ 1 รหัส → `yellow`) ไม่รับจาก body · entry ใหม่มีเสมอ (`null` = ไม่มีสัญลักษณ์) · entry v1 ไม่มี field นี้ · ห้ามแก้ภายหลัง (append-only) |

**เขียน/อ่าน:** เขียนโดย server ด้วย admin credential เท่านั้น (`issueEvacueeQr` — kiosk: ภายใน
`check-in`/`reprint`/`register`; staff: `POST /api/v1/evacuee-qr/issue`) โดย **เขียน entry ก่อนพิมพ์** และ retry เมื่อ
`409`; อ่านได้ตามสิทธิ์อ่านของ evacuee ในศูนย์นั้น (หน้า staff ตรวจกฎสแกนจาก doc นี้). กฎตอนสแกน 5 แถวและ
payload อยู่ใน `docs/changes/02-people/CR-233-evacuee-qr-rotate-on-print.md` (FR-EQR-27) และ api-contract §2.1.4.

**Index:** ไม่ต้องมี — อ่านด้วย `_id` ตรง

---

## 2. DB `shelter_{shelter_code}` — Operations

### 2.1 `stock_ledger` — `stock_ledger:{ulid}` · **append-only**

> **CR-059 Flow 2** — เพิ่ม physical-lot identity `lot_ref` และ `distribution_return` โดยไม่เปลี่ยน
> `schema_v`. แถวรับเข้าใหม่ทุกแถวกำหนด `lot_ref === _id`; แถว legacy ที่ไม่มี `lot_ref` ยังอ่านได้
> และใช้ `_id` ของแถวนั้นเป็น virtual lot reference. `lot_no` เป็นป้ายแสดงผลเท่านั้นและห้ามใช้เป็น identity.
> **schema_v 7 ([CR-234](../changes/03-C-supply/CR-234-self-purchased-lot-flag.md))** — เพิ่ม `lot.self_purchased` (bool, opt) เฉพาะแถว `reason='adjust'`+`adjust_reason='found'` (qty > 0) จากฟอร์มรับเข้าหน้า supply โหมดกรอกเอง; แถว `receive` ห้ามมี  ([#1187](https://github.com/r202-coe-psu/tent/issues/1187)). additive ⇒ แถวเดิมไม่ backfill; แถวที่ไม่มี field = ไม่ใช่ซื้อเอง. ผู้เขียน ledger ทุกที่ stamp `schema_v 7` (`createStockLedger`). ไม่ใช่ระบบจัดซื้อ (ไม่มี `reason: purchase`, ราคา, ผู้ขาย) ⇒ ไม่ขัด A6 / CR-138.
> **schema_v 6** — เพิ่ม `adjust_reason` (req เมื่อ `reason='adjust'`) และ `note` (opt, เฉพาะ adjust) ([CR-143](../changes/03-C-supply/CR-143-stock-redesign-rules.md) §C). additive ⇒ แถวเดิมไม่ backfill; reader ถือว่าแถว adjust ที่ไม่มี `adjust_reason` = `other`. ผู้เขียน ledger ทุกที่ stamp `schema_v 6` (`createStockLedger`).
> **schema_v 5** — เพิ่ม `lot.storage_point_id` → `shelter.common_areas.sub_storage[].id` และให้ `lot.storage_zone` เป็นชื่อจุดเก็บ ณ เวลาบันทึก ([CR-139](../changes/00-baseline/CR-139-shelter-storage-points.md)); และเพิ่ม `lot.produced_at` ([draft-lot-produced-at](../changes/draft-lot-produced-at.md)) — วัน/เวลาผลิตสำหรับนาฬิกา "จากผลิต". ทั้งคู่ additive ⇒ แถวเดิมไม่ backfill. ตอนรับเข้าถ้าไม่ส่ง `produced_at` → default = `occurred_at`. writer ใหม่ไม่เก็บสถานที่ใน `lot.note`. ผู้เขียน ledger ทุกที่ stamp `schema_v 5` (`createStockLedger`).
> **schema_v 4** — เพิ่ม `lot.lot_no` (`L-YYMMDD-XXX`) + `lot.storage_zone` ([CR-088](../changes/03-C-supply/CR-088-stock-ledger-lot-storage-zone.md)) — ขั้นตรวจรับบริจาค (T-16 R-16.5) ต้องมีที่เก็บเลขล็อตกับโซนจัดเก็บ. optional ทั้งคู่ ⇒ แถวเก่าไม่ต้อง backfill. `lot_no` ออกโดย **server** ตอนเขียน ledger (`lib/server/lot-number.ts`) ไม่รับจาก client. ผู้เขียน ledger ทุกที่ stamp `schema_v 4` เท่ากัน (`createStockLedger`)
> **schema_v 3** — historically introduced `purchase` in the reason enum ([CR-032](../changes/03-C-supply/CR-032-stock-ledger-purchase-reason.md)); **`purchase` withdrawn by [CR-138](../changes/03-C-supply/CR-138-remove-purchase.md)** (no schema_v bump). Writers continue stamping ≥3. schema_v 2 rows remain readable.
> schema_v 2 — `qty` เป็น `qty_str` (ไม่ใช่ JSON number). CR-038.

| Field           | ชนิด                                                                                                              | req                                                   | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `item_id`       | str                                                                                                               | req                                                   | → `item_master:{sku\|ulid}` ใน catalog                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `qty`           | qty_str                                                                                                           | req                                                   | **signed**: + รับเข้า / − จ่ายออก; ≠ 0; ใน `base_unit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `unit`          | str                                                                                                               | req                                                   | ต้องตรงกับ `item_master.base_unit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `reason`        | enum(`receive`,`distribute`,`requisition`,`adjust`,`transfer_out`,`transfer_in`,`donation`,`distribution_return`) | req                                                   | `distribution_return` = คืนของที่เหลือจาก batch (legacy) หรือจากตั๋ว `requisition_ticket` กลับ physical lot เดิม ([CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ref_id`        | str\|null                                                                                                         | ตาม `reason`                                          | doc ต้นเหตุ — **ค่าที่ยอมรับผูกกับ `reason` ตามตาราง "`reason` → `ref_id`" ด้านล่าง** (CR-055)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `lot_ref`       | str                                                                                                               | opt/ตาม `reason`                                      | stable physical-lot identity → `stock_ledger:{id}`; บังคับสำหรับ `distribute`/`distribution_return` และ `requisition` ที่อ้าง `requisition_ticket` (CR-178); `adjust` ติดลบจากฟอร์มปรับยอด/ตรวจนับ (`count_mismatch`) อ้างล็อตที่ตัด และต้องพอในล็อตนั้นตอนบันทึก ([CR-190](../changes/03-C-supply/CR-190-lot-bound-adjust-and-count.md)); แถวรับเข้าใหม่และ `adjust` บวก self-reference `_id`; ข้อยกเว้นของแถวบวกคือ `distribution_return` ซึ่งอ้าง `lot_ref` ของ lot ต้นทาง (ของเหลือคืนจากตั๋วแบ่งตาม lot ตามกติกา §2 ของ [CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md)); legacy อาจไม่มี field |
| `lot`           | {`expiry`:ts?, `note`:str?, `lot_no`:str?, `storage_zone`:str?, `storage_point_id`:str?, `produced_at`:ts?, `self_purchased`:bool?}       | opt                                                   | ของหมดอายุได้ (อาหาร/ยา) · `lot_no`/`storage_zone` = CR-088 · `storage_point_id`/`produced_at` = schema_v 5 · `self_purchased` = schema_v 7 (ดูตารางย่อยด้านล่าง)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `adjust_reason` | enum(`expired`,`damaged`,`count_mismatch`,`lost`,`found`,`merge`,`other`)                                         | req เมื่อ `reason='adjust'` · ห้ามมีเมื่อ reason อื่น | เหตุผลการปรับยอด (schema_v 6, CR-143 §C); `merge` ใช้เฉพาะ flow รวมสินค้า (CR-143 §F) — ฟอร์มปรับยอดทั่วไปไม่แสดง; `other` ต้องมี `note` (CR-156); รับเข้า manual = `found` (CR-156)                                                                                                                                                                                                                                                                                                                                                              |
| `note`          | str ≤500                                                                                                          | opt (เฉพาะ `reason='adjust'`)                         | รายละเอียดการปรับยอด (schema_v 6, CR-143 §C) — ไม่ใช่ `lot.note`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `occurred_at`   | ts                                                                                                                | req                                                   | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

**`lot` (CR-088 + CR-139 + draft-lot-produced-at)**

| Field              | ชนิด | req                                  | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ---- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expiry`           | date \| ts | conditional req                | วันหมดอายุ — **รูปแบบ ([CR-195](../changes/03-C-supply/CR-195-lot-expiry-end-of-day.md) FR-X2):** วันที่ล้วน `YYYY-MM-DD` = ใช้ได้ถึงสิ้นวันตามเวลา Asia/Bangkok (หมดอายุตั้งแต่ 00:00 Asia/Bangkok ของวันถัดไป); ts ที่มี offset/`Z` = หมดอายุ ณ เวลานั้น; ts ไม่มี offset (legacy) = ตีความเป็นเวลา Asia/Bangkok · ทุกจุดที่ตัดสิน "หมดอายุหรือยัง" / เรียง / นับ `daysLeft` ใช้ `expiryInstant` จาก `$lib/features/operations` · บังคับเมื่อ `requiresExpiry(item)` = `item_master.storage_type ∈ {CHILLED, FROZEN}` หรือมี `item_master.shelf_life_days` ([CR-143](../changes/03-C-supply/CR-143-stock-redesign-rules.md) §D; `item_master` ไม่มี field `perishable`) / `supply_item.perishable` (legacy) หรือเมื่อ `reason='receive'` จาก `meal_service:` (`cooking_completed_at + 4h` ตาม CR-121); มี `shelf_life_days` → UI เติมค่าเริ่ม `(produced_at ?? วันรับเข้า) + shelf_life_days` ให้แก้ได้พร้อม label ให้ตรวจสอบกับฉลาก; ของทั่วไป UI ไม่บังคับ |
| `note`             | str  | conditional req                      | บันทึกชื่อเมนูเมื่อรับจากครัว (`reason='receive'`), บันทึก `distribution_return` บนแถว `receive` ของยอดคืนจากตั๋วที่ระบุ lot ต้นทางไม่ได้ (CR-121, [CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md) §1.1), **ปลายทาง/ผู้รับของการเบิกตรงจากหน้าคลัง** (`reason='distribute'`, `ref_id = requisition_ticket:direct-…`) — บังคับ 1–100 ตัวอักษร (CR-143 §E); ticket ปกติของ distribution ไม่บังคับ                                                                                                                                                                                                                             |
| `lot_no`           | str  | conditional req                      | `L-YYMMDD-XXX` — `YYMMDD` = วันที่รับจริง, `XXX` = ลำดับ 3 หลัก **ต่อวันต่อศูนย์**; บังคับมีค่าเมื่อรับผลผลิตครัว (CR-121) · **label สำหรับคนอ่าน ไม่ใช่ identity ของแถว** (identity = `_id` ของ `stock_ledger` / `lot_ref`; ยอดมาจาก `qty` ไม่ใช่สตริงนี้) · **ออกจาก `lot_counter` (§2.1.1) ⇒ ไม่ซ้ำภายในศูนย์เดียวกันบน CouchDB ตัวเดียวกัน** (CR-244, amend CR-088 ที่เคยยอมให้ซ้ำได้); แถวเก่าก่อน CR-244 ไม่รับประกันว่าไม่ซ้ำ ไม่ backfill; เกิน 999 ต่อวันขยายเป็น 4 หลักขึ้นไป · **ใช้เป็นคีย์ค้นได้** — หน้า "รายการของบริจาค" ค้นใบบริจาคที่รับแล้วด้วยเลขล็อต (`reason = donation`, ผ่าน Mango index `(type, lot.lot_no)`) และผลอาจมีหลายใบ เพราะแถวเก่าก่อน CR-244 อาจซ้ำ และ **ไม่ผูก business rule** (CR-214, #821) · **ออกโดย server หรือ data adapter ของ writer ที่ได้รับอนุญาตเท่านั้น** (`lib/server/lot-number.ts`; stock receive + kitchen ออกใน adapter) โดย **ทั้ง 3 จุดใช้ลูปจองเลขตัวเดียวกัน** (`operations/data/lot-reservation.ts` — อ่าน/`PUT` `lot_counter` ด้วย `_rev`, ไม่ค้น `stock_ledger` เพื่อนับ) — ไม่รับค่าจากผู้ใช้, schema ฝั่งรับ input จาก client strip ค่านี้ทิ้ง · ฟอร์มรับเข้าที่หน้า stock ออกเลขให้เมื่อติ๊ก "ออกเลขล็อต" (ค่าเริ่มต้น; decision sync 2026-11-06)                                                                                                              |
| `storage_zone`     | str  | opt / req เมื่อมี `storage_point_id` | ชื่อจุดเก็บ ณ เวลาบันทึก (snapshot) ≤100 ตัวอักษร · แถวก่อน schema_v 5 = free text                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `storage_point_id` | str  | opt                                  | → `shelter.common_areas.sub_storage[].id` ของศูนย์เดียวกัน (schema_v 5). ไม่มี = ไม่ระบุ/คลังหลัก หรือแถว legacy                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `produced_at`      | ts   | opt                                  | วัน/เวลาผลิต — ใช้โชว์นาฬิกา "จากผลิต"; ตอนรับเข้าถ้าไม่ส่ง → default = `occurred_at` (draft-lot-produced-at); แถวเก่าไม่มี field = ไม่โชว์นาฬิกานั้น                                                                                                                                                                                                                                                                                                                                                                                   |
| `self_purchased`   | bool | opt (เฉพาะ `adjust`+`found` qty > 0 จากฟอร์มรับเข้า supply) | schema_v 7 ([CR-234](../changes/03-C-supply/CR-234-self-purchased-lot-flag.md)) — ศูนย์ซื้อเอง; ไม่มี = ไม่ใช่ซื้อเอง (ไม่เขียน `false`). ถือว่า lot เป็นซื้อเองตาม `lot_ref` ของแถวรับเข้าต้นทาง ⇒ `distribution_return` เข้า lot นั้นยังนับซื้อเอง; `transfer_in` ไม่นับ. ledger append-only ⇒ แก้ flag ภายหลังไม่ได้ |

**การแสดงสถานที่ของล็อต (schema_v 5):** ชื่อปัจจุบันของ `storage_point_id` → `storage_zone` → `note` แบบ legacy (ยกเว้นค่า system `counter_loan_return`, `bulk_return_pool`, `distribution_return`) → "คลังหลัก". key จัดกลุ่ม = `storage_point_id` ถ้ามี ไม่งั้นชื่อตามลำดับเดียวกัน.

**Index:** `(item_id, occurred_at)` · `(reason)` · `stock_balance` = **client** Decimal sum ของ `qty` ต่อ item (อย่าพึ่ง CouchDB `_sum` ของ float/string)

**`reason` → `ref_id` (CR-055 R2)** — `_id` ของ CouchDB บอกชนิดตัวเองอยู่แล้วผ่าน prefix (`donation:01J…`) ตาราง
นี้จึงเป็นตัวกันไม่ให้แถวอ้าง `reason` หนึ่งแต่ชี้ไป doc อีกชนิด · **เพิ่มแหล่งที่มาใหม่ = เพิ่มแถวในตารางนี้**
(ห้ามกระจายเป็นเงื่อนไขรายตัวที่อื่น)

| `reason`              | `ref_id` ต้องเป็น                                                                                                  | ที่มา (ผู้เขียน)                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `donation`            | `donation:{ulid}` — req                                                                                            | `keyDonationReceipt`                                                                                                                                                                              |
| `requisition`         | `requisition_ticket:{ulid}` หรือ `kitchen_requisition:{ulid}` — req                                                | ticket เบิกกลางใหม่ (CR-121) หรือ kitchen flow เดิม; อ้าง `requisition_ticket` → `qty` ลบและต้องมี `lot_ref` หนึ่งแถวต่อ lot (CR-178); อ้าง `kitchen_requisition` (legacy) ไม่บังคับ              |
| `transfer_in`         | `stock_transfer:{ulid}` — req                                                                                      | transition ของ §2.2 (T-13 — ยังไม่ wired)                                                                                                                                                         |
| `transfer_out`        | `stock_transfer:{ulid}` หรือ `requisition_ticket:{ulid}` — req                                                     | โอนย้ายข้ามศูนย์ หรือ ticket โอนย้ายใหม่ (CR-121)                                                                                                                                                 |
| `adjust`              | **`null` เสมอ**                                                                                                    | ปรับสต็อกมือ ไม่มีใบต้นเหตุ; เหตุผลอยู่ใน `adjust_reason` (CR-143 §C); ติดลบอ้าง `lot_ref` ของล็อตที่ตัด, บวกเป็นล็อตใหม่ ([CR-190](../changes/03-C-supply/CR-190-lot-bound-adjust-and-count.md)) |
| `distribute`          | `requisition_ticket:{ulid}` — req                                                                                  | จ่ายพัสดุ/อาหารออกจาก ticket เบิกกลาง; `qty` ลบและต้องมี `lot_ref` (CR-121)                                                                                                                       |
| `distribution_return` | `distribution_batch:{request_ulid}` (legacy) หรือ `requisition_ticket:{ulid}` (ไม่รวม `requisition_ticket:direct-…`) — req | คืนยอดคงเหลือเข้าล็อตเดิม; `qty` บวกและต้องมี `lot_ref`. ตั๋ว: คลังตรวจรับของเหลือคืน (`receiveWarehouseReturns`) 1 แถวต่อ (ชนิด, lot ต้นทาง) — warehouse_staff / supply_coordinator / shelter_manager / system_admin; batch: warehouse_staff / system_admin ([CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md)) |
| `receive`             | `meal_service:{ulid}`, `requisition_ticket:{ulid}`, `distribution_log:{ulid}` หรือ `bulk_return_pool:{ulid}` — req | รับผลผลิตครัว, รับของเหลือคืนจากตั๋วเฉพาะยอดที่ระบุ lot ต้นทางไม่ได้ ([CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md) §1.1), รับของยืมคืน หรือรับของกองรวมเพื่อเปิด `bulk_return_pool` (CR-121)                                                                                      |

**ขอบเขตการบังคับ:** Zod (`stockLedgerInputSchema.superRefine`) และ factory
`createStockLedger` บังคับ reason/ref/lot contract. `_design/access` ตรวจ append-only, role gate และ
รูปแบบ `distribution_batch:`/`requisition_ticket:`/`meal_service:`/`distribution_log:`/`stock_ledger:`/qty (ลบสำหรับ outbound, บวกสำหรับ inbound); validator ไม่สามารถ
ตรวจความสัมพันธ์ข้ามเอกสารหรือยอดคงเหลือของ physical lot ได้.

**Migration (schema_v 1 → 2):** pre-prod — wipe/re-seed; ไม่มี dual-read บังคับ
**Migration (schema_v 2 → 3):** additive — เพิ่ม enum value อย่างเดียว ไม่เปลี่ยนโครงสร้าง field; doc `schema_v: 2` เดิมอ่าน/ใช้ได้ปกติ ไม่ต้อง backfill
**Migration (CR-055/CR-121 — ไม่ bump `schema_v`, คง 4):** ไม่เปลี่ยนรูป doc → ไม่มี backfill; เปลี่ยนค่าที่ยอมรับตอนเขียนตามตาราง `reason` → `ref_id` ด้านบน โดย `receive` รองรับผลผลิตครัวและการรับคืนจาก ticket/log ใหม่. แถวเก่าที่ละเมิดยัง**อ่านได้ปกติ** (`stockBalance` / `calculateReserved` / `LedgerTable` ต้องไม่ throw — CR-055 R5) และแก้ย้อนหลังไม่ได้เพราะ append-only → ถ้าต้องแก้ยอดให้ใช้ correction entry `reason:'adjust'` ตามกติกา T-11. `distribution_return` ยังคงรองรับ batch รุ่นเดิมเพื่อ backward compatibility.
**Migration ([CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md) — ไม่ bump `schema_v`, คง 6):** ไม่เพิ่ม/ลบ field; ขยาย `ref_id` ที่ยอมรับของ `distribution_return` ให้รับ `requisition_ticket:` (ไม่รวม `direct-`). ไม่ backfill — แถว `receive` + `lot.note: 'distribution_return'` เดิมยังอ่านได้เป็น lot แยก. `_design/access` ต้อง redeploy **ก่อน** deploy client ที่เขียน `distribution_return` อ้างตั๋ว.
**Migration (schema_v 4 → 5, CR-139 + draft-lot-produced-at):** additive `lot.storage_point_id` + `lot.produced_at` — แถว `schema_v` ≤4 อ่านได้ปกติโดยไม่มี field ทั้งคู่; ไม่ backfill; writer ใหม่ stamp `schema_v: 5`, ไม่เก็บสถานที่ใน `lot.note`, และ default `produced_at = occurred_at` ตอนรับเข้าถ้าไม่ระบุ
**Migration (schema_v 5 → 6, CR-143 §C):** additive `adjust_reason` + `note` บนแถว `adjust` — แถว `schema_v` ≤5 อ่านได้ปกติ (adjust ที่ไม่มี `adjust_reason` = `other`); ไม่ backfill (append-only); writer ใหม่ stamp `schema_v: 6`; `_design/access` ต้อง redeploy ให้ยอมรับ field ใหม่**ก่อน** deploy client ที่เขียน schema_v 6

**ลำดับการเลือกล็อตเพื่อเบิก (CR-143 §A):** ใช้ทั้งระบบ (หน้าคลัง + distribution dispatch) ต่อล็อตที่ qty > 0:
`ageDays = now − (lot.produced_at ?? received_at)`; `daysLeft` = `expiryInstant(lot.expiry) − now` (CR-195 FR-X5) → ไม่มีก็ `shelf_life_days − ageDays` → ไม่มีก็ `HORIZON[storage_type] − ageDays`; `score = W_EXPIRY·daysLeft − W_AGE·ageDays`.
ลำดับ: (1) กลุ่มเร่งด่วน — `daysLeft ≤ URGENT_DAYS` ที่มาจาก `lot.expiry`/`shelf_life_days` (ไม่ใช่ HORIZON) เรียงตาม `daysLeft` (2) ที่เหลือเรียงตาม `score` (3) เท่ากัน → `received_at` เก่าก่อน → `lot_ref`. ล็อตที่ไม่มี `lot.expiry` และ `daysLeft ≤ 0` จาก `shelf_life_days` = หมดอายุแล้ว ไม่เลือกอัตโนมัติ (CR-156 FR-A4a).
ค่าตั้งต้น `W_EXPIRY=1`, `W_AGE=0.5`, `URGENT_DAYS=7`, `HORIZON` DRY 365 / CHILLED 7 / FROZEN 90 / CONTROLLED_MED 365 / ไม่ทราบ 365. ล็อตที่หมดอายุแล้วไม่ถูกเลือกอัตโนมัติ.
**ข้อยกเว้น (รับคืนจากตั๋ว):** การแบ่งยอดของเหลือคืนจากตั๋วเข้า lot ต้นทางใช้ลำดับ §2 ของ [CR-208](../changes/03-C-supply/CR-208-lot-return-warehouse.md) (วันหมดอายุเวลาสัมบูรณ์ — `lot.expiry` → `produced_at`/`received_at` + `shelf_life_days` → ไม่ทราบไว้หลัง; ไม่ใช้ HORIZON / `score` / `now`) เพื่อให้ replay ได้ผลเดิม.
**ข้อยกเว้น:** การ replay แถว outbound legacy (ไม่มี `lot_ref`) ใน `projectStockLotBalances` ยังใช้ FEFO→FIFO เดิม เพื่อไม่ให้ยอดรายล็อตของประวัติเปลี่ยน. ส่วนที่เกินทุกล็อตหักจากล็อตสุดท้ายที่ตัด; แถวที่มี `lot_ref` ตัดล็อตนั้นเต็มจำนวน — ล็อตจึงติดลบได้. ล็อตติดลบแสดงพร้อมคำเตือน ไม่ถูกเลือกเบิก / ตัดยอด และแก้ด้วย `adjust` ([CR-216](../changes/03-C-supply/CR-216-negative-stock-lots.md)).
**เบิกตรงหลายล็อต (CR-143 §A):** จำนวนเกินล็อตแรก → แบ่งเป็นแถว `distribute` ต่อล็อตตามลำดับข้างบน ใช้ `ref_id` (`requisition_ticket:direct-…`) เดียวกัน; ล้มกลางทางไม่ rollback (append-only) แต่ต้องรายงานส่วนที่ตัดแล้ว/ยังไม่ตัด; ยอดรวมไม่พอ → ห้ามบันทึก.

### 2.1.1 `lot_counter` — `lot_counter:{L-YYMMDD}` ([CR-244](../changes/03-C-supply/CR-244-lot-no-counter-doc.md)) · schema_v 1

Counter ออก `lot_no` — **1 doc ต่อศูนย์ต่อวัน** (ลำดับใช้ร่วมทุกสินค้า) ใน `shelter_<code>` เดิม; replicate ไป edge ตามปกติ.
Common envelope ตาม §0 (ไม่มี field พิเศษเกิน envelope + ตารางนี้). `YYMMDD` = ค่าเดียวกับ `lot_no` ของวันนั้น.

| Field  | ชนิด    | req | หมายเหตุ                                                 |
| ------ | ------- | --- | -------------------------------------------------------- |
| `last` | int ≥ 0 | req | ลำดับล่าสุดที่จองแล้วของวันนั้น; เพิ่มขึ้นเท่านั้น (VDU) |

**การจองเลข `count` เลข (ตรรกะเดียว ทั้ง 3 จุดออกเลข):** อ่าน doc (`conflicts=true`) → `PUT last' = last + count` พร้อม `_rev` → ได้เลข `last+1 … last+count` (`L-YYMMDD-XXX`, 3 หลัก zero-pad).
`409` → รอสุ่ม 50–200 ms → อ่านใหม่แล้วลองอีก (สูงสุด 5 ครั้ง). ยังไม่มี doc → `PUT` ไม่มี `_rev` โดย `last` เริ่มจาก `lot_no` ลำดับสูงสุดของวันนั้นใน `stock_ledger` (ค้นครั้งเดียวตอนสร้าง; ค้นไม่สำเร็จ = throw ห้ามถือว่า 0).
มี `_conflicts` (edge ↔ central) → อ่านทุก revision ใช้ `max(last)` เป็นฐาน (FR-17). จองไม่สำเร็จ = throw — **ห้าม fallback เริ่ม `001`**. จองแล้วเขียน ledger ล้มเหลว = เลขเว้น ไม่ rollback (ห้ามซ้ำ อนุญาตไม่ต่อเนื่อง).

**VDU:** `last` int ≥ 0 และ `new.last > old.last`; `_id` ตรง `lot_counter:L-{6 หลัก}`; ห้ามลบ (ยกเว้น `_admin` เพื่อ unseed/reset); เขียนได้โดย `warehouse_staff` / `supply_coordinator` / `shelter_manager` / `donation_staff` ของศูนย์ — กฎ `last`/`_id`/ลบอยู่**ก่อน** `_admin` bypass (เหมือน `evacuee_qr`) ⇒ มีผลกับ admin และ `repl:<code>` ด้วย.

**Migration (CR-244):** additive — doc type ใหม่ schema_v 1; ไม่แตะ `stock_ledger` เดิม ไม่ backfill. Counter ของวันนั้นสร้างตอนจองครั้งแรก seed จาก `lot_no` สูงสุดที่มีอยู่. **Residual risk:** ใช้ edge ตอน central ล่มแล้วจองแยกกัน เลขที่ออก*ระหว่างตัดขาด*อาจซ้ำ (ยอมรับ).

### 2.2 `stock_transfer` — [MIGRATED TO central_ops]

> ⚠️ **ย้ายการจัดเก็บไปที่ DB `central_ops` (§5.5):**
> ตามการตัดสินใจสถาปัตยกรรม cross-DB write pattern ของ CR-059 (Flow 1 / T-13, approved 2026-08-22)
> เอกสารประเภท `stock_transfer` ทั้งหมดจะถูกเก็บไว้ที่ฐานข้อมูลกลาง `central_ops` โดยตรง ไม่เก็บใน
> `shelter_{shelter_code}` อีกต่อไป — เหตุผล: session ของศูนย์หนึ่งเขียนข้าม DB ของอีกศูนย์ไม่ได้
> (`_security.roles`) จึงต้องมีที่เก็บกลางเพื่อให้สถานะฝั่งต้นทางเปลี่ยนเป็น "ส่งมอบสำเร็จ" อัตโนมัติ
> หลังปลายทางยืนยันรับเข้าได้ (CR-059 ข้อ 4.4)
> ดูรายละเอียด Schema ของ `stock_transfer` ได้ที่ **[§5.5 stock_transfer — central_ops](#55-stock_transfer--stock_transferulid--state-machine-forward-only-cr-059-centralized-architecture)**

### 2.3 `donation` — `donation:{ulid}` (channel `m6`: `donation:m6-{request_code}`) · state machine

> **schema_v 12** — เพิ่ม `channel: m6` (รับของจากคลังกลาง M6 — sync worker สร้างเท่านั้น) + `external` (ลิงก์ใบเบิก M6) + `received_summary.nothing_received` ([draft CR central-warehouse-m6](../changes/draft-central-warehouse-m6-withdrawal.md) D1, D5, D19, D20). optional ทั้งหมด ⇒ doc เดิมไม่ต้อง backfill · writer ทุกตัว stamp 12 (worker `public` + `m6`, walk-in / donor edit ฝั่ง frontend)
> schema_v 11 — เพิ่ม `items[].drop_off_point_id` (จุดรับบริจาคที่ต้องส่งรายการนั้น) + `point_receipts[]` (ผลการรับของทีละจุด) + `received_summary.closed_by` / `closed_reason` ([CR-206](../changes/04-donation/CR-206-donation-multi-drop-off.md)). optional ทั้งหมด ⇒ doc เดิมไม่ต้อง backfill
> schema_v 10 — เพิ่ม `logistics.vehicle_plate` (ทะเบียนรถ ไม่บังคับ เฉพาะ `self_dropoff`) ([CR-209](../changes/04-donation/CR-209-donation-vehicle-plate.md)). optional ⇒ doc เดิมไม่ต้อง backfill
> schema_v 9 — เพิ่ม `photos` (opt, รูปของบริจาคที่ผู้บริจาคแนบตอนจองแบบพิมพ์เอง — [CR-175 donor photos](../changes/04-donation/CR-175-donation-donor-photos.md)).
> schema_v 8 — เพิ่ม `items[].line_key` (ULID ประจำรายการ, FastAPI ตั้งตอนจองและตอนผู้บริจาคเพิ่มรายการ) และผู้บริจาคแก้รายการได้เฉพาะใบที่ยังไม่ได้รับการประเมิน ([CR-196](../changes/04-donation/CR-196-donation-line-key.md)). optional ⇒ doc เดิมไม่ต้อง backfill
> schema_v 7 — เพิ่ม `items[].review_status` / `review_reason_code` / `review_reason` (ประเมินทีละรายการ) และ `status` ตอนสร้าง/ผู้บริจาคแก้รายการคำนวณจากรายการแทนค่าตายตัว ([CR-174](../changes/04-donation/CR-174-donation-campaign-auto-approve.md)). optional ทั้งหมด ⇒ doc เดิมไม่ต้อง backfill
> schema_v 6 — เพิ่ม `reject_reason` + `reject_reason_code` (เหตุผลที่ผู้บริจาคเห็นบนหน้าติดตาม) และระบุรูป `received_summary` ทั้งก้อนครั้งแรก พร้อม `items[].rejected` / `reject_reason` / `reject_reason_code` (ไม่รับรายบรรทัดตอนตรวจรับ) ([CR-172](../changes/04-donation/CR-172-donation-reject-reason.md)). optional ทั้งหมด ⇒ doc เดิมไม่ต้อง backfill
> schema_v 5 — เพิ่ม `redirect_to_shelter_code` ([CR-087](../changes/04-donation/CR-087-donation-redirect-target.md)) — ที่เก็บ "ส่งต่อไปศูนย์ไหน" ตอน `status: redirected` (T-16 R-16.4). optional ⇒ doc เดิมไม่ต้อง backfill. ตั๋วที่ศูนย์ปลายทางทำงานจริงคือ doc แยก `donation_redirect` (§2.19) ใน DB ของศูนย์ปลายทาง — field นี้เพียงบอกว่าใบนี้ถูกส่งไปไหน (scope isolation: ปลายทางมองไม่เห็น DB ต้นทาง)
> **schema_v 4** — เพิ่ม `revisions[]` (log การแก้ `items[]` โดย donor ผ่าน tracking_token). CR-080.
> schema_v 3 — `items[].qty` เป็น `qty_str`. CR-038.
> schema_v 2 — เพิ่ม `donor.line_id`/`donor.email` (optional), `items[].category`/`condition`/`note`, `booking_ref`, และ `logistics{}` (วิธีส่ง/ยานพาหนะ/slot/eta/courier tracking) รองรับ public donation + queue booking flow ของหน้า `/donate`. CR-005 §F (DN-2/DN-6/DN-7). ใบอนุโมทนา/ลดหย่อนภาษี (DN-3) **ระบบไม่รองรับ** — ไม่มี `tax_receipt_requested`. field-level canonical ของ [Donation & Queue Booking spec](../features/public-tier-donation-spec.html).

| Field                         | ชนิด                                                                                                                                                                                                                                                                                                  | req        | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `channel`                     | enum(`public`,`walk_in`,`m6`)                                                                                                                                                                                                                                                                         | req        | `public` = มาจาก /public/v1 (`/donate`) · `m6` = ของจากคลังกลาง M6 ที่ศูนย์ขอเบิก (schema_v 12) — สร้างโดย sync worker เท่านั้น ห้าม UI / BFF สร้างเอง (ดู "ใบ `m6`" ด้านล่าง)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `donor`                       | {`name`:str, `phone`:str\|null, `phone_hash`:str, `line_id`:str\|null, `email`:str\|null}                                                                                                                                                                                                             | req        | PII ลบตาม retention; `phone` มือถือ 10 หลักหรือ `null` (CR-210, #1001) — เหลือ `phone_hash` (SHA-256 ของเบอร์ที่ผ่าน `normalize_phone` แล้ว — `081-234-5678` กับ `+66812345678` ได้ค่าเดียวกัน, CR-173 FR-13); `line_id`/`email` optional (DN-2) ลบพร้อม PII; ไม่ echo `phone`/`phone_hash` สู่ public · ใบ `m6`: `{name: "คลังกลาง M6 · {ชื่อคลัง}", phone: null, phone_hash: ""}` ไม่มี PII — `phone_hash` ว่างได้เฉพาะ `m6` (D5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `kind`                        | enum(`items`,`money`)                                                                                                                                                                                                                                                                                 | req        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `items`                       | [{`item_id`:str?, `free_text`:str?, `category`:str?, `qty`:qty_str>0, `unit`:str, `condition`:str?, `note`:str?, `reserved_qty`:qty_str?, `review_status`:enum(`approved`,`pending`,`rejected`)?, `review_reason_code`:enum(`not_eligible`,`over_need`,`expired`,`damaged`,`other`; `not_needed` เดิมอ่านได้อย่างเดียว)?, `review_reason`:str(≤ 500)?, `line_key`:str?, `drop_off_point_id`:str\|null?}] | kind=items | `item_id` หรือ `free_text` อย่างใดอย่างหนึ่ง; `item_id` → `item_master:{sku\|ulid}`; `category` = ป้าย label จาก `item_category`; `condition` เช่น "ของใหม่ 100%" (public donor กรอกเอง). `reserved_qty` = จำนวนที่จองโควต้าแคมเปญได้จริง (FastAPI เขียน, CR-045). **`review_status`** (CR-174 FR-1) = ผลประเมินรายการ: FastAPI เขียนตอนสร้างและตอนผู้บริจาคแก้ — รายการที่จองโควต้าในแคมเปญของใบได้ → `approved` (อนุมัติอัตโนมัติ), อื่น ๆ (พิมพ์เอง / ไม่มีแคมเปญ / counter ยังไม่ seed) → `pending`; เจ้าหน้าที่เปลี่ยน `pending` เป็น `approved`/`rejected` ที่หน้าประเมิน; client ส่งค่านี้เองไม่ได้ (FR-3). `review_reason_code` (ค่าเดียวกับ `reject_reason_code`) + `review_reason` เขียนเฉพาะ `rejected`. ใบปฏิเสธทั้งใบ → ทุกรายการที่ยังไม่ `rejected` เป็น `rejected` ในการบันทึกเดียวกัน แต่เหตุผลอยู่ระดับใบ ไม่ copy ลงรายการ (FR-12). ไม่มี `review_status` = doc ก่อน schema_v 7 → ใช้สถานะระดับใบ. **`line_key`** (CR-196) = ULID (Crockford 26 ตัว) ประจำรายการของใบ public: FastAPI ตั้งให้ทุกรายการตอน `POST` (ไม่รับค่าจาก client) และให้รายการที่ผู้บริจาคเพิ่มตอนแก้; ไม่ซ้ำภายในใบ และไม่เปลี่ยนตลอดอายุรายการ; ฟอร์มแก้รายการส่งกลับเพื่อบอกว่าแก้รายการไหน. ไม่มี = doc ก่อน schema_v 8 หรือ walk_in (frontend ไม่เขียน). ไม่ใช้กับ `stock_ledger` `_id` (ยังใช้ลำดับรายการ + `item_id`). **`drop_off_point_id`** (CR-206 FR-MP-1 – FR-MP-4 · ผู้เขียนตาม Amendment A2) = `id` ของจุดรับบริจาค (`sub_storage[].id` ที่ติ๊ก `accepts_donations`) ที่ผู้บริจาคต้องส่งรายการนั้น · ไม่มี key / `null` = ไม่ระบุจุด (ส่งจุดไหนของศูนย์ก็ได้) · **ผู้บริจาคไม่เลือกเอง** (A2 FR-AP-7): ตอนจอง BFF เขียนจาก `needs[].drop_off_point_id` ของแคมเปญที่ผูกกับใบสำหรับรายการแคมเปญ · รายการบริจาคเอง = `null` จนเจ้าหน้าที่เลือกตอนประเมิน (`approve` `lines[].drop_off_point_id`, FR-AP-17 – FR-AP-18) · ไม่ตรวจกับ `public_shelters` ตอนจอง (FR-AP-10) · ตอนผู้บริจาคแก้รายการ รายการเดิมที่ `item_id` ไม่เปลี่ยนคงจุดเดิม (FR-AP-15) · ใบที่จองก่อน A2 คงจุดที่ผู้บริจาคเลือก · `delivery_method` ≠ `self_dropoff` → `null` ทุกรายการ · redirect เขียน `null` ทุกรายการ (จุดเป็นของศูนย์ต้นทาง) · walk_in ไม่เขียน |
| `amount_thb`                  | num>0                                                                                                                                                                                                                                                                                                 | kind=money | — (เงินอยู่นอกขอบเขต CR-038; ระบบเป้าไม่เก็บเงิน — ลบเป็น CR แยกถ้าต้องการ)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `campaign_id`                 | str\|null                                                                                                                                                                                                                                                                                             | opt        | → `donation_campaign:{ulid}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `logistics`                   | {`delivery_method`:enum(`self_dropoff`,`parcel`,`shelter_pickup`), `vehicle`:enum(`motorcycle`,`car`,`pickup`,`truck`)?, `slot`:{`date`:str, `from`:str, `to`:str}?, `eta`:ts?, `courier_tracking_no`:str\|null, `pickup_address`:str?, `vehicle_plate`:str(≤ 40)?} | opt        | **req เมื่อ `channel=public`**; `slot` ชี้ `donation_slot` (§2.13, deterministic ต่อ คิว+วัน+เวลา — คิวอนุมานจาก `delivery_method`, CR-157); `vehicle` เฉพาะ self_dropoff/shelter_pickup; `eta` = ต้น slot ที่จอง; `courier_tracking_no` donor เติม/แก้ภายหลังผ่าน ticket (DN-6); `pickup_address` ใช้เมื่อให้ศูนย์ไปรับ (CR-010); `vehicle_plate` ทะเบียนรถ free text ช่องเดียว trim แล้ว ≤ 40 ว่าง = ไม่มี key · เฉพาะ `self_dropoff` · เป็น PII ผู้บริจาค อยู่ใต้ retention เดียวกับ `donor` · แสดงบนตั๋วหลังจองและ back-office (สแกน / รอประเมิน) · **ไม่ออกทาง API ติดตามใบ** — BFF ส่ง `logistics` ตาม allowlist 6 key ข้างต้นเท่านั้น (CR-209)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `status`                      | enum(`declared`,`pending_review`,`verifying`,`received`,`redirected`,`rejected`,`expired`,`cancelled`)                                                                                                                                                                                                | req        | forward-only (CR-048) ยกเว้น `verifying → pending_review` เมื่อผู้บริจาคแก้รายการแล้วมีรายการ `pending` (CR-174 FR-21); `declared` → `pending_review` (ประเมิน) → `verifying` (ได้ QR / รอตรวจรับ) → `received` (ลงสต็อก), หรือ `redirected` (ส่งต่อศูนย์อื่น) / `rejected` (ปฏิเสธ) / `expired` (พ้น TTL) / `cancelled` (ยกเลิก). public donation เริ่มที่สถานะที่**คำนวณจากรายการ** (ดู "ประเมินทีละรายการ" ด้านล่าง) ไม่ใช่ `pending_review` ทุกใบ · ใบ `m6` เริ่มที่ `verifying` และไปได้แค่ `received` (ไม่มี `rejected` / `redirected` / `expired` — D19)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `booking_ref`                 | str                                                                                                                                                                                                                                                                                                   | sys        | รหัสอ่านออก เช่น `DN-306892` — แสดง/พิมพ์บนตั๋วเพื่อแปะลงของ; **unique** · ใบ `m6` = `request_code` ของ M6                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `tracking_token_hash`         | str                                                                                                                                                                                                                                                                                                   | sys        | SHA-256 ของ token — **ไม่เก็บ token ตรง**; public service lookup/แก้ (PATCH) ด้วย hash · ใบ `m6` ไม่มี (ไม่มีหน้าติดตามของผู้บริจาค)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `declared_at` / `received_at` | ts / ts\|null                                                                                                                                                                                                                                                                                         | req/sys    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `expires_at`                  | ts                                                                                                                                                                                                                                                                                                    | sys        | `declared_at` + `config.donation_reservation_ttl_hours` (default 72) · ใบ `m6` ไม่มี และ worker `quota/expiry.py` ไม่ expire channel `m6` (ของระหว่างขนส่งอาจเกิน TTL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `redirect_to_shelter_code`    | str\|null                                                                                                                                                                                                                                                                                             | opt        | **ตั้งค่าเฉพาะตอน `status → redirected`** (CR-087); สถานะอื่นไม่มี field นี้/เป็น `null`. ใครกด/เมื่อไร/เพราะอะไร ไม่เก็บซ้ำที่นี่ — อยู่ใน `audit` (§2.12, `action: manual_adjust`) เหมือน approve/reject                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `reject_reason`               | str\|null (≤ 500)                                                                                                                                                                                                                                                                                     | opt        | **ตั้งค่าเฉพาะตอน `status → rejected`** (CR-172 FR-1) — ข้อความที่**ผู้บริจาคเห็น**บนหน้าติดตาม (ช่องเดียว ไม่มีบันทึกภายในแยก) ประกอบฝั่ง server จาก label ภาษาไทยของ `reject_reason_code` + รายละเอียดที่เจ้าหน้าที่พิมพ์ เช่น `"หมดอายุ — กล่องนมหมดอายุ 2 กล่อง"`; code `other` ใช้รายละเอียดอย่างเดียว (บังคับกรอก). ไม่รับทุกบรรทัดตอนตรวจรับ → เหตุผลรายบรรทัดที่ไม่ว่าง (ตัดซ้ำ) ต่อกันด้วย `"; "` แล้ว truncate ≤ 500 (FR-12 · ข้ามเหตุผลว่าง — CR-172 A1). ห้ามใส่ข้อมูลส่วนตัว. `audit` (§2.12) ยังเก็บใครกด/เมื่อไร/เหตุผลเหมือนเดิม                                                                                                                                                                                                                                                                                                                                                                                                            |
| `reject_reason_code`          | enum(`not_eligible`,`over_need`,`expired`,`damaged`,`other`; `not_needed` เดิมอ่านได้อย่างเดียว)\|null                                                                                                                                                                                                                                                  | opt        | คู่กับ `reject_reason` (CR-172 FR-2). label: `not_needed` = "ไม่ตรงเกณฑ์การรับ / เกินความต้องการ", `expired` = "หมดอายุ", `damaged` = "ชำรุดเสียหาย", `other` = "อื่นๆ". ไม่รับทุกบรรทัด → ค่าเดียวถ้าทุกบรรทัดตรงกัน ไม่งั้น `other`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `received_summary`            | {`total_items`:int, `received_at`:ts, `remarks`:str? (CouchDB เท่านั้น ไม่ส่ง public plane · CR-206 A1), `closed_by`:str? (CouchDB เท่านั้น ไม่ส่ง public plane · decision sync 2026-10-30), `closed_reason`:enum(`all_points`,`staff_close`,`expired`)?, `nothing_received`:bool? (`m6` เท่านั้น · D20), `shortfalls`:[{`item_id`:str, `declared`:qty_str, `counted`:qty_str, `short`:qty_str}]?, `items`:[{`item_id`:str?, `free_text`:str?, `qty`:qty_str, `unit`:str, `rejected`:bool?, `reject_reason`:str?, `reject_reason_code`:enum?}]?}          | sys        | เขียนตอนตรวจรับ (`POST /api/back-office/donations/[query]`) — สิ่งที่**รับจริง**; `items` ของใบ (ที่ประกาศ) ไม่ถูกเขียนทับ. `total_items` = จำนวนบรรทัดที่ตรวจ (รวมบรรทัดที่ไม่รับ); `received_at` เขียนทุกครั้งที่ตรวจ แม้ผลเป็น `rejected`; `shortfalls` = ต่อ item ที่ declared − counted > 0 ("รับไม่ครบ", derived — CR-143 §B) **ไม่นับบรรทัดที่ `rejected: true`** (CR-172 FR-13: "ไม่รับ" ≠ "ขาด"). `items[]` เรียงตามบรรทัดที่ตรวจ; บรรทัดที่ไม่รับ = `rejected: true` + `qty: "0"` + `reject_reason` (ข้อความที่ผู้บริจาคเห็น ≤ 500 ประกอบแบบเดียวกับระดับ doc) + `reject_reason_code` (enum เดียวกับ `reject_reason_code`) — ไม่มีแถว `stock_ledger` ไม่มี lot (FR-10). รับ ≥ 1 บรรทัด → `status: received`; ไม่รับทุกบรรทัด → `status: rejected` + `reject_reason`/`reject_reason_code` ระดับ doc (FR-11/FR-12). project ลง `public_donations` ทั้งก้อน **ยกเว้น `closed_by` และ `remarks`** (CouchDB เท่านั้น — `remarks` เป็นหมายเหตุภายในของเจ้าหน้าที่, CR-206 A1). **ใบที่รับทีละจุด (CR-206 FR-MP-27a):** เขียนครั้งเดียวตอนปิดใบ ไม่ใช่ทุกครั้งที่จุดตรวจ — `items[]` = ผลของ `point_receipts[].items` เรียงตาม `line_no` · รายการที่ไม่มีผล = `qty: "0"` ไม่มี `rejected` (จึงอยู่ใน `shortfalls`) · `remarks` = `remarks` ของแต่ละ receipt ต่อกัน · `closed_by` = ชื่อเจ้าหน้าที่ หรือ `system` · `closed_reason` = `all_points` (ทุกรายการมีผลครบ) / `staff_close` (ปุ่ม "ปิดใบ") / `expired` (worker ปิดเมื่อเลย `expires_at`) · ใบที่รับทั้งใบไม่มี `closed_by` / `closed_reason` · **`nothing_received: true` (D20):** ใบ `m6` ที่ staff ปิดโดยยังไม่มีจุดใดบันทึกรับ → `status: received` (ไม่ใช่ `rejected`), `total_items: 0`, ทุกรายการเป็น shortfall (`counted` 0), ไม่มีแถว `stock_ledger` · worker อ่าน flag นี้แล้วแจ้ง M6 ว่า "ไม่ได้รับของ"                                                 |
| `revisions`                   | [{`at`:ts, `by`:enum(`donor`), `items_before`:[{`item_id`:str?, `free_text`:str?, `qty`:qty_str, `unit`:str}], `items_after`:[…เหมือน `items_before`]}]                                                                                                                                               | opt        | append-only; donor แก้ `items[]` ผ่าน `PATCH /public/v1/donations/{token}` (CR-080). เก็บ **snapshot ทั้งชุด** ก่อน-หลัง ไม่ใช่ diff — เจ้าหน้าที่ต้องอ่านออกว่าใบนี้เคยเป็นอะไรโดยไม่ต้องประกอบ diff เอง. ไม่มีเพดานจำนวนครั้ง (คุมด้วย rate-limit ต่อ IP); `by` เป็น enum เผื่อขยายไป `staff` เมื่อเจ้าหน้าที่ adjust ตอนรับของ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `photos`                      | str[] (`image:{ulid}`, ≤ 30)                                                                                                                                                                                                                                                                          | opt        | รูปของบริจาคทั้งใบ (CR-175 donor photos FR-1..FR-3a) — เฉพาะ `channel=public` โหมดพิมพ์เอง · แนบได้ตอนจองเท่านั้น ผู้บริจาคแก้ใบแล้วรูปเดิมคงอยู่ · รูปอยู่ใน shelter DB เดียวกับใบ (`image` §1.6) และผูกกลับด้วย `image.donation_id` · worker ตัด id ที่ใบอื่นถือแล้วออก · id ที่อ่านไม่เจอ (ถูกลบตาม FR-16) หน้าเจ้าหน้าที่แสดง "รูปไม่พร้อมใช้" · ไม่ project ลง `public_donations` (FR-14) · ส่งต่อศูนย์ (`donation_redirect`) รูปไม่ตามไป (FR-13a) |
| `point_receipts`              | [{`point_id`:str\|null, `line_nos`:[int], `received_at`:ts, `received_by`:str, `audit_id`:str, `ledger_ids`:[str], `items`:[{`line_no`:int, `item_id`:str?, `free_text`:str?, `qty`:qty_str, `unit`:str, `rejected`:bool?, `reject_reason`:str?, `reject_reason_code`:enum?}], `remarks`:str?}] | opt        | ผลการรับของที่จุดรับบริจาค 1 รายการต่อการบันทึก 1 ครั้ง (CR-206 FR-MP-5, FR-MP-22f) · append-only ไม่เขียนทับ `items[]` · `line_no` = ตำแหน่งใน `items[]` เริ่มที่ 0 และอยู่ใน `point_receipts` ได้ไม่เกิน 1 รายการ · `point_id = null` = รับตอนศูนย์ไม่เหลือจุดรับบริจาค (FR-MP-18b) · `audit_id` = audit ต่อชุด `line_nos` (FR-MP-22c) · `ledger_ids` = แถว `stock_ledger` ที่ครั้งนั้นเขียน · ไม่มี key / `[]` = ยังไม่มีจุดไหนรับ · project ลง `public_donations` เฉพาะ `point_id`, `line_nos`, `received_at` |
| `external` | {`system`:`m6`, `request_code`:str, `external_ref`:str, `source_warehouse_code`:str, `source_warehouse_name`:str\|null?, `confirmed_at`:ts\|null?, `confirm_error`:str\|null?} | sys | **`channel = m6` เท่านั้น (schema_v 12)** · ลิงก์ไปใบเบิก M6 (`m6_withdrawals` §9.11) · worker เขียนตอนสร้าง แล้วคัด `confirmed_at` / `confirm_error` จากผลยืนยันรับ (RES-007) ทุกครั้งที่ snapshot เปลี่ยน · UI ใช้แสดงที่มา "คลังกลาง M6 · {คลัง}" และสถานะ "ยืนยันกับ M6 แล้ว / ยังยืนยันไม่สำเร็จ / รอยืนยัน" |

**Index:** `(status)` · `(tracking_token_hash)` · `(type, booking_ref)` (#821) · `(campaign_id)` · `(logistics.slot.date)`

**ใบ `m6` — รับของจากคลังกลาง (draft CR central-warehouse-m6 §5, D1–D5, D19, D20):**
1. sync worker (`inbound/m6_withdrawals.py`) สร้างใบเมื่อใบเบิกใน `m6_withdrawals` เป็น `in_transit` (หรือ `received` ถ้าพลาดสถานะ `in_transit`) และยังไม่มี `donation_id` · ห้าม UI / BFF สร้างเอง
2. `_id = donation:m6-{request_code}` (deterministic — ข้อยกเว้นของ `donation:{ulid}`) → 1 ใบเบิก = donation ไม่เกิน 1 ใบ · `created_by` `m6:worker` · `kind` `items` · ต้องมี `external.system = m6`
3. `items[]` = บรรทัดที่ `qty_fulfilled > 0` · `qty` = `qty_fulfilled` (qty_str จำนวนเต็ม) · `unit` = หน่วยของ M6 · `item_id` เมื่อ `item_master.sku = item_code` (catalog กลาง แล้วทับด้วยของศูนย์) ไม่พบ → `free_text` = ชื่อจาก M6 ให้ staff จับคู่ตอนรับ (D3) · `review_status: approved` · ไม่มีบรรทัดที่ `qty_fulfilled > 0` → ไม่สร้างใบ
4. ไม่มี `logistics`, `tracking_token_hash`, `expires_at`, `campaign_id`, `photos`
5. ห้าม `rejected` / `redirected` / ไม่รับทุกบรรทัด (D19 — BFF `422 M6_NOT_REFUSABLE`) · ของที่ขาดบันทึกเป็น "รับไม่ครบ" · ไม่ได้รับเลย → "ปิดใบ — ไม่ได้รับของ" (D20, `received_summary.nothing_received`)
6. เมื่อเป็น `received` worker เขียน `m6_confirm_outbox` (§9.12) ให้ FastAPI ยืนยันกลับ M6 (RES-007) — `received_by` = ผู้รับคนสุดท้าย (`received_summary.closed_by` → `point_receipts[].received_by` → `created_by` ของ `stock_ledger` ล่าสุด) · `note` = สรุปรายการที่ขาด / ไม่รับ หรือ "รับครบ" / "ไม่ได้รับของ"
7. ไม่ project ลง `public_donations`, transparency และ `needs_open` (D4)

**Migration (schema_v 1 → 2):** field ใหม่ทั้งหมด optional/sys → doc เดิมไม่ต้อง backfill; reader ถือว่าไม่มี `logistics`/`line_id`/`email`/`booking_ref` = walk_in เดิม. public donation ใหม่ทุกใบเขียนเป็น schema_v 2 (มี `logistics` + `booking_ref`).
**Migration (schema_v 2 → 3):** pre-prod — wipe/re-seed; `items[].qty` จาก num → qty_str
**Migration (schema_v 3 → 4):** `revisions` optional → doc เดิมไม่ต้อง backfill; reader ถือว่าไม่มี `revisions` = ยังไม่เคยถูกแก้. donation ใหม่ทุกใบเขียนเป็น schema_v 4 ทั้งสอง channel — เส้นทาง `public` เคยปั๊ม `schema_v 2` ค้างไว้ตั้งแต่ CR-038 (payload เป็น qty_str อยู่แล้วแต่ป้ายเวอร์ชันไม่ตาม) แก้ให้ตรงในรอบเดียวกัน
**Migration (schema_v 11 → 12, draft CR central-warehouse-m6):** `channel` ค่าใหม่ `m6`, `external`, `received_summary.nothing_received` optional → doc เดิมไม่ต้อง backfill · reader ต้องรับ `channel: m6` และใบที่ไม่มี `expires_at` / `tracking_token_hash` โดยไม่ล้ม → deploy reader v12 ก่อน แล้วจึงเปิด worker loop และ env `M6_*` · donation ใหม่ทุกใบเขียนเป็น schema_v 12 (public + m6 = worker inbound, walk_in / ใบที่ผู้บริจาคแก้ = frontend `DONATION_SCHEMA_V`) · `public_donations` ไม่เปลี่ยน shape (projector ข้าม `m6`) → ไม่ bump `PROJECTION_VERSION`
**Migration (schema_v 10 → 11):** `items[].drop_off_point_id`, `point_receipts`, `received_summary.closed_by` / `closed_reason` optional → doc เดิมไม่ต้อง backfill · ใบเดิมไม่มีรายการระบุจุด → รับทั้งใบครั้งเดียวเหมือนเดิม (CR-206 FR-MP-24) · `received_summary` ของใบเดิมไม่ต้องเติม `closed_by` / `closed_reason` · `public_donations` เพิ่ม `items_declared[].drop_off_point_id` + `point_receipts[]` → `PROJECTION_VERSION` 13 → 14.
**Migration (schema_v 9 → 10, CR-209):** `logistics.vehicle_plate` optional → doc เดิมไม่ต้อง backfill; reader feature-detect field ไม่ branch ตาม `schema_v`. donation ใหม่ทุกใบเขียนเป็น schema_v 10 (public = worker inbound, walk_in = frontend — `DONATION_SCHEMA_V` ทั้งสองฝั่งเท่ากัน). ไม่ต้อง re-project (`public_donations` ไม่มี `logistics`)

**Migration (schema_v 8 → 9):** `photos` optional → doc เดิมไม่ต้อง backfill · ไม่มี field = ไม่มีรูป. ใบ public ใหม่เขียนเป็น schema_v 9 (worker inbound) และ walk_in/ใบที่ผู้บริจาคแก้อ้าง `DONATION_SCHEMA_V` · `public_donations` ไม่เปลี่ยน shape (ไม่ project `photos`) → `PROJECTION_VERSION` คง 10.
**Migration (schema_v 7 → 8):** `items[].line_key` optional → doc เดิมไม่ backfill; ใบที่ยังไม่ได้รับการประเมินและไม่มี key ได้ key ใหม่ครบทุกรายการในการแก้ครั้งแรก (CR-196 FR-LK-7); ใบที่ประเมินแล้วแก้รายการไม่ได้อยู่แล้ว. donation ใหม่และใบที่ผู้บริจาคแก้เขียนเป็น schema_v 8 (public = worker inbound / BFF `items/+server.ts`, walk_in = frontend). `public_donations` re-project ผ่าน `PROJECTION_VERSION` 11

**Migration (schema_v 6 → 7):** `items[].review_status`/`review_reason_code`/`review_reason` optional ทั้งหมด → doc เดิมไม่ต้อง backfill; reader ที่เจอใบไม่มี `review_status` ใช้สถานะระดับใบตามเดิม (แสดงผลและประเมินแบบทั้งใบได้ — CR-174 AC-8). ผู้บริจาคแก้ใบเดิมตาม FR-18c (`verifying` = ถือว่าทุกรายการเดิม `approved` · `pending_review` = คำนวณใหม่ทุกรายการเหมือนใบใหม่ · `declared` = ไม่เขียน `review_status` และคง `declared`). donation ใหม่และใบที่ผู้บริจาคแก้เขียนเป็น schema_v 7 (public = worker inbound / BFF `items/+server.ts`, walk_in = frontend). `public_donations` re-project ผ่าน `PROJECTION_VERSION` 7 (bump เดียวกับ CR-172 — ยังไม่ release; 6 = CR-185 บน develop)
**Migration (schema_v 5 → 6):** `reject_reason`, `reject_reason_code`, `received_summary.items[].rejected`/`reject_reason`/`reject_reason_code` optional ทั้งหมด → doc เดิมไม่ต้อง backfill; reader ถือว่าไม่มี `reject_reason` = ไม่มีเหตุผลให้แสดง (ใบ `rejected` เดิมเปิดหน้าติดตามได้ ไม่มีกล่องเหตุผล — CR-172 FR-17/AC-5) และไม่มี `rejected` = บรรทัดนั้นรับ. donation ใหม่ทุกใบเขียนเป็น schema_v 6 ทั้งสอง channel (public = worker inbound, walk_in = frontend). `public_donations` re-project ผ่าน `PROJECTION_VERSION` 7

**รับเข้าจากใบหลายรายการ (CR-143 §B):** เลือกใบ (`kind=items`) → UI เติมบรรทัดจาก `items[]` (ค่าเริ่ม "รับจริง" = qty ในใบ; บรรทัด `free_text` ต้องจับคู่ item_master ก่อน; เพิ่ม/ลบ/ตั้ง 0 ได้) → `keyDonationReceipt` สร้างแถว `stock_ledger` (`reason='donation'`, `ref_id = donation._id`) ด้วย `_id` deterministic จาก (donation id, item id, ลำดับบรรทัด) แล้วเขียนใน `bulkDocs` ครั้งเดียว.
`status → received` **หลังทุกแถวบันทึกสำเร็จเท่านั้น**; สำเร็จบางแถว → คงสถานะเดิม และ retry เฉพาะแถวที่ล้ม (deterministic `_id` กันแถวซ้ำ); แถวครบแต่ transition ล้ม → retry เฉพาะ transition.
**ไม่เพิ่มสถานะใหม่** — "รับไม่ครบ" = derived (declared − counted ต่อ item > 0); หลัง `received` ยอดที่ขาดไม่ค้างเป็นยอดจอง; ระหว่างค้าง ยอดจองต้องหักส่วนที่บันทึกแล้ว (ไม่นับซ้ำ). ไม่เปลี่ยนรูป doc → ไม่ bump schema_v.
**ไม่รับรายบรรทัด (CR-172):** บรรทัดที่เจ้าหน้าที่เปิด "ไม่รับรายการนี้" (ทั้งบรรทัด ไม่ split qty) ไม่สร้างแถว `stock_ledger` และไม่ใช่ "รับไม่ครบ" — ลงเฉพาะใน `received_summary.items[]` (`rejected: true`). ไม่รับทุกบรรทัด → `status: rejected` แทน `received` (ไม่เพิ่มสถานะใหม่)
**ประเมินทีละรายการ (CR-174):** สถานะใบคำนวณจาก `items[].review_status` — มีรายการ `pending` ≥ 1 → `pending_review` · ไม่มี `pending` และมี `approved` ≥ 1 → `verifying` (ได้ QR) · ทุกรายการ `rejected` → `rejected` (FR-4..FR-6). คำนวณตอนสร้าง (FastAPI `create`), ตอนเจ้าหน้าที่ประเมินครบ (route `/approve`), และตอนผู้บริจาคแก้รายการ (FastAPI `update_items` → BFF เขียน `items` + `status` + `schema_v` ลง CouchDB ใน `PUT` เดียว). ผู้บริจาคแก้รายการได้เฉพาะใบที่ยังไม่ได้รับการประเมิน — `declared` หรือ `pending_review` ที่ไม่มีรายการ `approved`/`rejected` (CR-196 FR-LK-4; ใบ `verifying`/`rejected` หรือมีรายการที่ตัดสินแล้ว → `400 ALREADY_REVIEWED`) จึงไม่มีผลเดิมให้คง: ทุกรายการคำนวณใหม่ตามกฎจองโควต้า และจับคู่รายการเดิมด้วย `line_key` (CR-196 FR-LK-5/6 — เลิกจับคู่ด้วยชื่อ/เนื้อหาตาม FR-18a). การอนุมัติอัตโนมัติบันทึก `audit` (§2.12) `action: manual_adjust`, `target_type: donation`, `created_by: system`, `context: {approved_by: 'system', rule: 'campaign_line', lines: [index…]}` — worker inbound เขียนตอนเขียนใบลง CouchDB ครั้งแรก (`_id` คงที่ต่อใบ = `audit:` + Crockford 26 ตัวจาก SHA-256 ของ `"{donation _id}:campaign_auto_approve"` → ประมวลผลซ้ำไม่เกิด audit ซ้ำ) · ผู้บริจาคแก้หลังใบอยู่ใน CouchDB แล้ว → BFF เขียนเฉพาะรายการที่เพิ่งได้ `approved` อัตโนมัติ (`auto_approved_lines` จาก FastAPI) (FR-26). ผู้บริจาคยกเลิก / ใส่เลขพัสดุได้ใน `declared`, `pending_review`, `verifying` (FR-20, FR-22; CR-196 FR-LK-10/11) · แก้รายการตามกติกา CR-196 ข้างต้น
**รับของทีละจุด (CR-206):** ใบที่มีรายการระบุจุด**ที่ยังอยู่ในจุดรับบริจาคปัจจุบันของศูนย์** (อ่านจาก shelter doc ใน CouchDB) หรือมี `point_receipts` แล้ว รับทีละจุดที่หน้าสแกน — เจ้าหน้าที่เลือก "จุดที่ประจำ" แล้วรับเฉพาะรายการของจุดนั้น + รายการที่ไม่ระบุจุด (หรือระบุจุดที่ไม่อยู่แล้ว) · การรับแต่ละครั้งเขียนแถว `stock_ledger` ของรายการที่รับ (`_id` เดิมตาม CR-143 FR-B4a) และเพิ่ม 1 รายการใน `point_receipts` · ใบคงสถานะเดิมจนทุกรายการมีผล แล้วปิดใบใน PUT เดียวกัน (`closed_reason: all_points`) · ของมาไม่ครบ: เจ้าหน้าที่กด "ปิดใบ" (`POST /api/back-office/donations/[query]/close`, `staff_close`) หรือ worker ปิดเมื่อเลย `expires_at` (`expired` แทนสถานะ `expired`) · ตอนปิด: มีรายการที่รับจริง ≥ 1 → `received` · ไม่มี → `rejected` + `reject_reason` ระดับใบ (CR-172 FR-12) · ใบที่ `point_receipts` ไม่ว่าง: ผู้บริจาคยกเลิก/แก้รายการไม่ได้ และเจ้าหน้าที่ redirect/reject ไม่ได้ (`409 GOODS_IN_STOCK`) · batch receive (CR-143 §B) ปฏิเสธใบที่มีรายการระบุจุดหรือมี `point_receipts` · ยอดจองของรายการที่จุด "ไม่รับ" ค้างจนปิดใบ แล้ว worker คืนยอดเมื่อใบเป็น `received` (FR-MP-27c, FR-MP-27d) · `[query]/approve` ที่ตัดสิน `rejected` ให้รายการที่จุดรับไปแล้ว (ไม่ใช่รายการที่จุดเองไม่รับ) → `409 LINE_ALREADY_RECEIVED` (FR-MP-17b, CR-206 A1).

### 2.4 `donation_campaign` — `donation_campaign:{ulid}`

> **schema_v 4** — เพิ่ม `needs[].drop_off_point_id` (จุดรับบริจาคที่เจ้าหน้าที่ตั้งให้ need · [CR-206 Amendment A2](../changes/04-donation/CR-206-donation-multi-drop-off.md) FR-AP-1).
> schema_v 3 — `needs[].qty_target` เป็น `qty_str`. CR-038.
> schema_v 2 — เพิ่ม `needs[].status` (enum(`open`,`closed`), default `"open"`) และ `visible_on_home` (bool, default `true`). CR-034.

| Field                    | ชนิด                                                                                   | req | หมายเหตุ                                                             |
| ------------------------ | -------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------- |
| `title`                  | str                                                                                    | req | —                                                                    |
| `needs`                  | [{`item_id`:str, `qty_target`:qty_str>0, `unit`:str, `status`:enum(`open`,`closed`)?, `drop_off_point_id`:str\|null?}] | req | ≥1 — `status` default `"open"` · **`drop_off_point_id`** (CR-206 A2 FR-AP-1 – FR-AP-5) = `sub_storage[].id` ที่ติ๊ก `accepts_donations` ของศูนย์ · ไม่มี key / `null` = ไม่ระบุจุด · ศูนย์มีจุด → ฟอร์มสร้าง/แก้บังคับเลือก (ศูนย์มีจุดเดียวเลือกให้เอง) · ศูนย์ไม่มีจุด → `null` · แก้จุดมีผลกับรายการที่จองหลังแก้เท่านั้น |
| `status`                 | enum(`open`,`closed`)                                                                  | req | —                                                                    |
| `visible_on_home`        | bool                                                                                   | opt | default `true` — ควบคุมการโปรโมตแคมเปญบนหน้าแรก (back-office toggle) |
| `opens_at` / `closes_at` | ts / ts\|null                                                                          | opt | —                                                                    |
| `notes`                  | str                                                                                    | opt | —                                                                    |

view `needs_open` = `needs` − donation(declared+received ของ campaign) → /public/v1/needs

**Migration (schema_v 2 → 3):** pre-prod — wipe/re-seed; `qty_target` num → qty_str

**Migration (schema_v 3 → 4):** `needs[].drop_off_point_id` optional → แคมเปญเดิมไม่ backfill อ่านเป็น `null` · บันทึกการแก้แคมเปญเขียน `schema_v: 4` เสมอ · แคมเปญที่ยังเปิดในศูนย์ที่มีจุด เจ้าหน้าที่ควรตั้งจุดหลัง deploy (บอร์ดแสดงป้าย "ยังไม่ระบุจุด") · `public_needs` แยกแถวต่อ ศูนย์ + `item_id` + `drop_off_point_id` → PROJECTION_VERSION 14 → 15 (CR-206 A2 FR-AP-25)

### 2.5 `meal_plan` — `meal_plan:{ulid}` (หลายแผนอาจใช้วัน+มื้อเดียวกันได้ — CR-045)

> **CR-085** — เพิ่ม `gas_usage[]` (ถังแก๊ส + ปริมาณที่แผนนี้จะใช้) — optional, **ไม่ bump schema_v**
> (คงที่ 2; precedent CR-045/CR-031/CR-084)
>
> **schema_v 2** — เพิ่ม `calc_source` (audit trail ของการคำนวณ ingredient จาก SOP ratio). CR-025.
> **CR-045** — `_id` เปลี่ยนจาก deterministic `meal_plan:{date}:{meal}` → ulid; เพิ่ม `label` และ
> `recipes[].unit` (ทั้งคู่ optional — ไม่ bump schema_v)

| Field             | ชนิด                                                                            | req | หมายเหตุ                                                                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `date`            | str                                                                             | req | `YYYY-MM-DD` (เวลาท้องถิ่นศูนย์)                                                                                                                                                                                     |
| `meal`            | enum(`breakfast`,`lunch`,`dinner`,`snack`)                                      | req | —                                                                                                                                                                                                                    |
| `label`           | str                                                                             | opt | ชื่อเมนูที่ตั้งเอง (โหมด BOM/Custom) — ไม่มีค่า = ใช้ชื่อมื้อ SOP หรือชื่อสูตร BOM แทนตอนแสดงผล (CR-045)                                                                                                             |
| `headcount`       | {`total`:int, `halal`:int, `soft_food`:int, `infant`:int}                       | req | มาจาก occupancy (T-06) — ดู mapping ด้านล่าง; แก้ manual ได้; แต่ละ sub-count ≤ total (มิติตั้งฉาก บวกกันไม่ได้)                                                                                                     |
| `recipes`         | [{`recipe_id`:str, `planned_qty`:int>0, `unit`:str}]                            | req | qty = ปริมาณวัตถุดิบต่อมื้อ (หน่วยตาม recipe_id เช่น `ingredient:rice` = กรัม); T-26 map เป็น item_id; `unit` ต่อรายการ (opt) — ใส่เมื่อไม่ใช่ SOP มาตรฐาน (โหมด BOM/Custom อ้างอิง real `supply_item.unit`, CR-045) |
| `status`          | enum(`draft`,`confirmed`)                                                       | req | —                                                                                                                                                                                                                    |
| `override_reason` | str\|null                                                                       | opt | **บังคับ** เมื่อ headcount ต่างจาก occupancy snapshot ล่าสุด (CR-022)                                                                                                                                                |
| `calc_source`     | {`sop_profile_id`:str, `sop_profile_version`:int>0, `headcount_as_of`:ts}\|null | opt | audit trail — SOP profile + version + snapshot เวลาอ่าน headcount ที่ใช้คำนวณ                                                                                                                                        |
| `gas_usage`       | [{`cylinder_id`:str, `consumption_kg`:qty_str>0}]                               | opt | ถังแก๊ส (อ้าง `fuel_cylinder`) + ปริมาณที่แผนนี้คำนวณว่าต้องใช้ (CR-085/120); ไม่มีค่า = แผนนี้ไม่ใช้แก๊ส (ยังไม่บันทึก ไม่ใช่ 0); `issueRequisition` อ่านค่านี้ไปตัด `gas_ledger`                                   |

**Headcount source — occupancy mapping (CR-022):** derive จาก evacuee ที่ `current_stay.status = 'active'` —
`total` = จำนวนทั้งหมด, `halal` = `religion = 'muslim'`, `infant` = `special_needs` มี `'infant'`,
`soft_food` = `special_needs` มี ∈ {`bedridden`,`chronic_illness`,`elderly`}. sub-count เป็นมิติตั้งฉาก
(คนหนึ่งเป็นได้หลายกลุ่ม) → บวกกันเกิน total ได้ แต่แต่ละช่อง ≤ total. **Handoff T-26:** แต่ละ `recipe`
→ stock item (`ingredient:rice` → `item:rice`) เป็น `kitchen_requisition` input, `qty_issued` เริ่ม 0.
`planned_qty` เก็บเป็นกรัม (ความละเอียดที่ต้องใช้คำนวณ SOP ratio) แต่ `toRequisitionInput` **แปลงเป็น
`kg` ก่อนส่งต่อ** — `kitchen_requisition.items[].unit` และ `stock_ledger.unit` ที่ตัดจริงต้องเป็น `kg`
เสมอ ตามกฎ §2.1 (`unit` ต้องตรงกับ `item_master.base_unit`; `item:rice.base_unit = kg`) (CR-030)

`_id` เป็น ulid (ไม่ deterministic อีกต่อไป, CR-045) — อนุญาตให้มีหลายแผนต่อวัน+มื้อเดียวกัน (เช่น
สร้างแผนแยกก้อนสำหรับเสบียงเสริม) เพราะ workflow เบิก/บันทึกบริการเป็น one-shot ต่อแผน (เบิกซ้ำ/บันทึก
ซ้ำไม่ได้ — ถ้าต้องเบิกเพิ่มต้องสร้างแผนใหม่แยกก้อนแทน). `getMealPlan(date, meal)` จึง scan +
filter จาก `listMealPlans()` แทนการ `get` ตรงด้วย id — ambiguous ถ้ามีหลายแผนต่อมื้อ (คืนแค่ตัวแรกที่เจอ)

**Migration (schema_v 1 → 2):** `calc_source` optional → doc เดิมไม่ต้อง backfill; reader ถือว่าไม่มี `calc_source` = แผนที่สร้างก่อนมี audit trail

**Migration (\_id pattern, CR-045):** แผนเก่าที่ยังมี `_id` แบบ deterministic (`meal_plan:{date}:{meal}`)
ยังอ่าน/ใช้งานได้ปกติ ไม่ต้อง backfill — โค้ดอ้างอิงผ่าน field `date`/`meal`/`_id` ตรงๆ ไม่เคย parse
รูปแบบ `_id` อยู่แล้ว

### 2.6 `kitchen_requisition` — `kitchen_requisition:{ulid}` · **append-only**

> **Deprecated:** แทนที่ด้วย `requisition_ticket` (`requisition_type: 'kitchen'`, §2.29)
> — ห้ามสร้างเอกสารใหม่หลัง cutover เอกสารเก่ายังอ่านได้เสมอ (ประวัติ/รายงานย้อนหลัง) และแสดงรวม
> (union, read-only) กับตั๋วใหม่ในหน้า "ประวัติเบิก"

> **schema_v 2** — `qty_requested` / `qty_issued` เป็น `qty_str`. CR-038.

| Field          | ชนิด                                                                             | req | หมายเหตุ                                                      |
| -------------- | -------------------------------------------------------------------------------- | --- | ------------------------------------------------------------- |
| `meal_plan_id` | str\|null                                                                        | opt | เบิกนอกแผนได้                                                 |
| `items`        | [{`item_id`:str, `qty_requested`:qty_str>0, `qty_issued`:qty_str≥0, `unit`:str}] | req | `qty_issued` < requested = เบิกบางส่วน (ของไม่พอ)             |
| `ledger_ids`   | [str]                                                                            | sys | `stock_ledger` (reason=`requisition`, qty ลบ) ที่เกิดจากใบนี้ |
| `issued_at`    | ts                                                                               | req | —                                                             |

**Migration (schema_v 1 → 2):** pre-prod — wipe/re-seed

### 2.7 `meal_service` — `meal_service:{ulid}` · **append-only** · **schema_v 2** (CR-045/CR-121)

> **CR-177** — เพิ่ม `receipt_no` (เลขรันอ้างอิง `RCV-KITCHEN-NNNN`) ออกตอนบันทึกผลผลิต — optional,
> **ไม่ bump schema_v**; doc เดิมไม่ backfill (append-only) — UI แสดง `RCV-{_id 6 ตัวท้าย}` แทน
>
> **CR-121** — เพิ่ม `yield_items[]` สำหรับบันทึกผลผลิตหลายเมนูใน 1 มื้อ และสร้าง `stock_ledger`
> รับเข้าแยกตามรายการใน transaction เดียวกัน — optional, **ไม่ bump schema_v**; `actual_yield` รวม
> คำนวณจากผลรวมของ `yield_items[].actual_yield` เมื่อมีรายการ
>
> **CR-084** — เพิ่ม `actual_yield` (จำนวนเสิร์ฟที่ทำได้จริง) — optional, **ไม่ bump schema_v**
> (คงที่ 2; precedent §2.5 CR-045, §4.2 CR-031)
>
> **CR-045** — `_id` เปลี่ยนจาก deterministic `meal_service:{date}:{meal}` → ulid; เพิ่ม
> `meal_plan_id` (จำเป็นเพราะ §2.5 ตอนนี้อนุญาตหลายแผนต่อวัน+มื้อเดียวกัน — บันทึกบริการต้องผูกกับ
> แผนที่เจาะจง ไม่ใช่แค่วัน+มื้อ)

| Field                  | ชนิด                                                                                                                                                                                             | req | หมายเหตุ                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `date` / `meal`        | str / enum                                                                                                                                                                                       | req | คู่กับ meal_plan                                                                                                                                                                                       |
| `receipt_no`           | str                                                                                                                                                                                              | opt | เลขรันต่อศูนย์ `RCV-KITCHEN-0001` สำหรับอ้างอิงรายการรับอาหารปรุงเสร็จเข้าคลัง — ออกตอนสร้าง (max+1 แบบ `ticket_no` §2.29, ไม่ atomic, ป้ายแสดงผลเท่านั้น); บันทึกใหม่หลังถูกตีกลับได้เลขใหม่ (CR-177) |
| `meal_plan_id`         | str\|null                                                                                                                                                                                        | opt | แผนที่บันทึกนี้รายงานผล — UI เช็ค "บันทึกแล้วหรือยัง" ด้วย field นี้ (เทียบ `plan._id`) ไม่ใช่ date+meal (CR-045)                                                                                      |
| `cooking_completed_at` | ts                                                                                                                                                                                               | opt | เวลาที่ครัวประกอบอาหารเสร็จสิ้นจริงในรอบมื้อ; ใช้คำนวณ `lot.expiry` (+4 ชม.) สำหรับอาหารปรุงสำเร็จ (CR-121)                                                                                            |
| `yield_items`          | [{`item_id`:str, `menu_name`:str, `category`:`item_category:ready_meal`\|str, `type_class`:`CONSUMABLE`, `actual_yield`:qty_str>0, `unit`:str, `cooking_completed_at`:ts?, `storage_zone`:str?}] | opt | ผลผลิตรายเมนู; `item_id` → `item_master`, `category` ต้องเป็น `item_category:ready_meal` สำหรับรายการใหม่ (CR-121)                                                                                     |
| `actual_yield`         | int≥0                                                                                                                                                                                            | opt | จำนวนจานที่ครัวปรุงได้จริงรวมทุกเมนู — ใช้เป็นเพดานการแจก; ไม่มีค่า = ยังไม่บันทึกผลผลิต (ไม่ใช่ 0)                                                                                                    |
| `served`               | int≥0                                                                                                                                                                                            | req | จำนวนจานที่เสิร์ฟในศูนย์ — จำนวนที่แจกออกไปจริง (คนละความหมายกับ `actual_yield`)                                                                                                                       |
| `waste`                | int≥0                                                                                                                                                                                            | req | จำนวนจานที่เหลือทิ้ง                                                                                                                                                                                   |
| `external`             | {`volunteers`:int≥0, `outside_evacuees`:int≥0}                                                                                                                                                   | req | แจกนอกศูนย์ (ตาม source Module D)                                                                                                                                                                      |
| `notes`                | str                                                                                                                                                                                              | opt | —                                                                                                                                                                                                      |

`_id` เป็น ulid (ไม่ deterministic อีกต่อไป, CR-045) — เหตุผลเดียวกับ `meal_plan` §2.5:
หลายแผนอาจใช้วัน+มื้อเดียวกัน ดังนั้น "หนึ่งบันทึกต่อวัน+มื้อ" แบบเดิมใช้ไม่ได้แล้ว การซ้ำของบันทึก
กันด้วย UI (ปุ่ม "บันทึกบริการ" หายไปหลังบันทึกแล้ว) ไม่ใช่ด้วย `_id` ชนกันเหมือนเดิม.
`getMealService(date, meal)` scan + filter จาก `listMealServices()` เหมือน `getMealPlan` — ambiguous
ถ้ามีหลายบันทึกต่อมื้อ

**`yield_items` (CR-121):** แต่ละรายการต้องเป็น `ItemMaster` อาหารปรุงสำเร็จรายชนิดภายใต้
`item_category:ready_meal` และ `type_class: 'CONSUMABLE'`; `actual_yield` ระดับบนเป็นยอดรวม
ของรายการเหล่านั้น. การบันทึกผลผลิตต้องสร้าง `stock_ledger` `reason='receive'`, `ref_id` เป็น
`meal_service:{ulid}` แยกตาม `item_id` และคำนวณ expiry 4 ชั่วโมงจาก `cooking_completed_at`
เมื่อ flow มีข้อมูลเวลาปรุงเสร็จ.

**`actual_yield` vs `served` (CR-084):** `actual_yield` คือจำนวนที่ครัว**ปรุงได้จริง** (ผลผลิต),
`served` คือจำนวนที่**แจกออกไปจริง** — สองค่านี้ต่างกันได้ (ปรุงได้ 90 แต่แจกได้ 85) เพดาน
`served ≤ actual_yield` **ยังไม่บังคับตอนเขียนรอบนี้** (แค่ soft warning ฝั่ง UI) — การแจกรายคนบันทึกใน
`distribution_log` (§2.30, CR-121); กติกาเพดานยอดแจกดู §2.30. `MealVariance.variance`/`variance_pct`/`status`
ยังคงหมายถึง served-vs-planned เหมือนเดิม ไม่เปลี่ยนความหมายเพราะ `actual_yield`

**Migration (schema_v 1 → 2, CR-045):** `meal_plan_id` optional, default `null` — เอกสารเก่าที่สร้าง
ก่อน CR-045 จะไม่มี field นี้ และจะไม่ถูกนับว่า "บันทึกแล้ว" สำหรับแผนใดอีกต่อไป (UI จับคู่ด้วย
`meal_plan_id` ไม่ใช่ date+meal) — โปรเจกต์นี้อยู่ช่วง dev/test เท่านั้น (pre-prod) แนะนำ unseed/reseed
ข้อมูลทดสอบแทนการ migrate เอกสารเก่าจริง

**Migration (CR-084/CR-121):** `actual_yield`, `yield_items` และการเปลี่ยน transactional quantities
เป็น `qty_str` เป็น additive — ไม่ bump `schema_v` (คงที่ 2); doc เดิมไม่มี field ใหม่ยังอ่านได้
โดยไม่ต้อง backfill.

> **CR-250 (#937)** — `actual_yield` / `served` / `waste` ระดับบนเป็น `int≥0`
> (จำนวนจาน) ตาม Zod schema และ doc ที่ persist มาตลอด — ไม่ใช่ `qty_str` และไม่มี reader coercion;
> `yield_items[].actual_yield` คง `qty_str>0` (ผลรวมเป็นยอดระดับบน). ไม่ bump `schema_v`, ไม่ backfill

view `meals_served` + เทียบ plan vs actual ต่อวัน

### 2.7.1 `fuel_cylinder` — `fuel_cylinder:{ulid}` · **schema_v 1** (CR-120)

เอกสารนี้แทนที่ `gas_cylinder_type` และแทน **ถังแก๊สจริง 1 ใบ** ใน `shelter_{shelter_code}`
(ไม่ใช่สเปกชนิดแก๊สใน Catalog). เป็น mutable document แบบ LWW; สต็อกแก๊สจริงคำนวณจาก
`gas_ledger` §2.7.2 และห้ามเก็บ running total ในเอกสารนี้.

| Field                   | ชนิด      | req | หมายเหตุ                                                                          |
| ----------------------- | --------- | --- | --------------------------------------------------------------------------------- |
| `item_master_id`        | str       | req | อ้าง `item_master._id` ใน Catalog ซึ่งต้องอยู่หมวด `item_category:fuel_energy`    |
| `cylinder_code`         | str       | req | รหัสบนถังจริง เช่น `LPG-01`; unique ภายในศูนย์, trim และเทียบแบบ case-insensitive |
| `name`                  | str       | req | ชื่อ/ป้ายระบุถัง เช่น `เตาแก๊สหลัก 1`                                             |
| `capacity_kg`           | qty_str>0 | req | ความจุแก๊สของถัง; default จาก `item_master` และ override ได้                      |
| `burn_rate_kg_per_hour` | qty_str>0 | req | อัตราเผาผลาญของหัวเตาที่ต่อกับถัง                                                 |
| `time_multiplier`       | qty_str>0 | req | ตัวคูณเวลาประกอบอาหาร; default `"1"`                                              |
| `tare_weight_kg`        | qty_str>0 | opt | น้ำหนักถังเปล่าสำหรับตรวจด้วยการชั่ง                                              |
| `deactivated`           | bool      | opt | default `false`; ถ้า `true` คือชำรุด/ปลดระวางและไม่พร้อมใช้                       |

**Computed lifecycle (ห้าม persist status):**
`remaining_kg = sum(gas_ledger.qty_kg where cylinder_id = fuel_cylinder._id)`.
สถานะ `deactivated` เมื่อ flag เป็นจริง, `unused` เมื่อ `remaining_kg >= capacity_kg`,
`in_use` เมื่อ `0 < remaining_kg < capacity_kg`, และ `empty` เมื่อ `remaining_kg <= 0`.

**Migration (CR-120):** เป็น clean replacement ใน pre-production — ไม่ทำ migration script;
ล้าง/re-seed เอกสาร `gas_cylinder_type` เดิมด้วย `fuel_cylinder` และเปลี่ยน reader/write path
ใหม่ให้ใช้ ID นี้.

### 2.7.2 `gas_ledger` — `gas_ledger:{ulid}` · **append-only** · **schema_v 1** (CR-085)

> สต็อกแก๊สจริงต่อถัง (`fuel_cylinder` §2.7.1) — เป็น Dedicated Ledger แยกจาก `stock_ledger`
> เพราะบันทึกการเปลี่ยนแปลงเป็นกิโลกรัมของ reusable container แต่ถังยังผูกกับ `item_master` ใน Catalog

| Field         | ชนิด                                  | req | หมายเหตุ                                                                    |
| ------------- | ------------------------------------- | --- | --------------------------------------------------------------------------- |
| `cylinder_id` | str                                   | req | อ้าง `fuel_cylinder._id`                                                    |
| `qty_kg`      | qty_str (signed, non-zero)            | req | ลบ = ใช้ไป (`consumption`)/ตัดเศษ (`adjust`), บวก = เติมกลับ (`refill`)     |
| `reason`      | enum(`consumption`,`refill`,`adjust`) | req | `adjust` = ตัดเศษเหลือทิ้งด้วยมือ (CR-085 addendum)                         |
| `ref_id`      | str\|null                             | opt | `meal_plan_id` เมื่อ `reason = consumption`; `null` เมื่อ `refill`/`adjust` |
| `occurred_at` | ts                                    | req | —                                                                           |

**ยอดเหลือ (compute เสมอ ไม่เก็บ running total):**
$$\text{remaining\_kg} = \sum \text{qty\_kg (entries ของ fuel\_cylinder นี้)}$$

**สถานะ (derive จากยอดเหลือ ไม่เก็บ field แยก):**

- `unused` (ยังไม่ใช้/ถังเต็ม) — `remaining_kg >= capacity_kg`
- `in_use` (กำลังใช้) — `0 < remaining_kg < capacity_kg`
- `empty` (หมดแล้ว) — `remaining_kg <= 0`

**เขียนเมื่อไหร่:** `issueRequisition` (T-26) เขียน entry `reason=consumption` พร้อม `stock_ledger`
ของอาหารใน `bulkDocs` เดียวกัน (atomic) — อ่านจาก `meal_plan.gas_usage` §2.5 เช็คยอดเหลือก่อนเขียน
**throw บล็อกทั้งหมดถ้ายอดเหลือไม่พอ** (ไม่ partial-issue เหมือนอาหาร) ปุ่ม "เติมแก๊ส" หน้า UI เขียน
entry `reason=refill` แยก (validate ไม่ให้ยอดเหลือเกิน `capacity_kg`)

เพราะ `consumption` เป็น all-or-nothing เศษเหลือขนาดเล็ก (เช่น 0.001 kg) จะไม่มีทางถูกเบิกจนหมดผ่าน
flow ปกติเลย ค้างเป็น `in_use` ตลอดไป — ปุ่ม "ตัดเศษเหลือทิ้ง" หน้า UI เขียน entry เดียว
`reason=adjust`, `qty_kg = -remaining_kg` ให้ยอดเหลือเป็น 0 พอดี (`ref_id: null`) ปฏิเสธ (throw) ถ้าถัง
ว่างอยู่แล้ว

**Migration (CR-120):** เปลี่ยน `cylinder_id` จาก `gas_cylinder_type._id` เป็น
`fuel_cylinder._id` พร้อม clean replacement ใน pre-production; ไม่มี migration script สำหรับ
ข้อมูลเดิม. `reason='consumption'` ถูกเขียนร่วมกับ `stock_ledger` ของวัตถุดิบใน `bulkDocs`
เดียวกัน และต้อง reject ทั้ง transaction หากแก๊สไม่พอ.

### 2.7.3 `meal_service_receipt` — `meal_service_receipt:{ulid}` · **append-only** · **schema_v 1** (CR-121 kitchen slice)

> คลังยืนยันหรือปฏิเสธการตรวจรับอาหารปรุงสำเร็จที่ครัวบันทึกผลผลิตแล้ว (checkpoint เชิงธุรการ) —
> `meal_service` §2.7 เป็น append-only ห้าม update ตัว doc เดิม จึงบันทึกการตัดสินใจของคลังเป็น
> doc ใหม่แยกต่างหาก แทนการเพิ่มฟิลด์ลง `meal_service` (แพทเทิร์นเดียวกับ `gas_ledger`/`stock_ledger`)

| Field             | ชนิด                         | req             | หมายเหตุ                                                                                                     |
| ----------------- | ---------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------ |
| `meal_service_id` | str                          | req             | อ้าง `meal_service._id` — สูงสุด 1 receipt ต่อ 1 `meal_service_id` (idempotency guard ฝั่ง data layer)       |
| `outcome`         | enum(`confirmed`,`rejected`) | opt             | ผลการตรวจรับ — doc ก่อนหน้านี้ไม่มี field นี้ อ่านเป็น `'confirmed'` เสมอ ผ่าน `mealServiceReceiptOutcome()` |
| `received_by`     | str                          | req             | ผู้ยืนยัน/ปฏิเสธการตรวจรับ                                                                                   |
| `reason`          | str                          | conditional req | เหตุผล — บังคับเมื่อ `outcome = 'rejected'`                                                                  |

**Derive สถานะ (ไม่เก็บ field แยกบน `meal_service`):** ticket-list.svelte (`/back-office/tickets/kitchen`)
ตีความ `meal_service` ล่าสุดของแต่ละแผน (ตัวก่อนหน้าที่ถูกปฏิเสธไม่แสดงซ้ำ) จากการมี/ไม่มี
`meal_service_receipt` คู่กัน: ไม่มี receipt → "รอตรวจรับเข้าคลัง" (`PENDING_RECEIPT`); มีและ
`outcome='confirmed'` → "ส่งมอบเสร็จสิ้น" (`DELIVERED_IN`); มีและ `outcome='rejected'` → กลับไปหมวด
"ครัวกำลังปรุง" (`COOKING`, รอครัวบันทึกผลผลิตใหม่) — ไม่ผูกกับการตัดสต็อกวัตถุดิบ
(`requisition_ticket`) หรือการรับเข้าสต็อกอาหารปรุงสำเร็จ (`yield_items`/
`stock_ledger reason=receive` ตาม CR-121 §3.2)

**ผ่อน invariant ของ `meal_service`:** เดิม 1 `meal_plan_id` มี `meal_service` ได้แค่ 1
doc ตลอดไป ตอนนี้อนุญาตให้บันทึกใหม่ได้เมื่อ doc ล่าสุดของแผนนั้นถูกปฏิเสธแล้วเท่านั้น (ของเดิมไม่ถูก
ลบ ยังอยู่เป็นประวัติ) — จุดที่เคยดึง "meal_service ตัวแรกที่เจอของแผน" ต้องเปลี่ยนเป็นดึงตัวล่าสุด
(ตามลำดับ ulid) แทน

### 2.7.4 `meal_distribution_push` — ยกเลิก

> เดิมเป็น doc type append-only สำหรับจัดสรรอาหารปรุงสำเร็จส่งจุดแจกจ่าย ("Push to POS").
> **ตัดฟีเจอร์นี้ทั้งหมด** — flow ของ ticket จบที่คลังตรวจรับเข้าสต็อก (`meal_service_receipt`
> confirmed = "ส่งมอบเสร็จสิ้น") ไม่มีขั้นตอนจัดสรรส่งจุดแจกต่อ. เอกสาร `meal_distribution_push:*`
> เดิมที่เขียนไปแล้วใน production ยังอยู่ใน CouchDB (append-only ห้ามลบ) แต่แอปไม่อ่าน/เขียนอีกต่อไป —
> orphan, cleanup นอก scope นี้.

### 2.8 `volunteer` — `volunteer:{ulid}` · **schema_v 6**

> **schema_v 6** — เพิ่ม `occupation` ([CR-245](../changes/06-A-volunteer/CR-245-volunteer-occupation.md), #1152): เก็บข้อมูลอาชีพของอาสาสมัครแบบไม่บังคับกรอก (free text ≤ 100 ตัวอักษร) แสดงในโปรไฟล์จิตอาสาบน portal แบบอ่านอย่างเดียว (additive migration รองรับ v3/v4/v5 เดิม).
> **schema_v 5** — เพิ่ม accepted_from ใน identity_verification / skill_verifications (CR-228)
> **schema_v 4** — เพิ่ม `tracking_token_hash` สำหรับ role-card token ถาวรของอาสาสมัคร (สร้างครั้งเดียวต่อ volunteer และใช้ซ้ำกับ digital pass, portal login และ on-site check-in); เก็บเฉพาะ hash ใน CouchDB สำหรับเอกสารใหม่. เอกสาร `schema_v 3` เดิมยังอ่านได้แบบ additive compatibility.
> **schema_v 3** — ทะเบียนประวัติจิตอาสาและบุคลากรปฏิบัติงาน (CR-104). เพิ่ม `phone`, `national_id`, `personnel_type`, `checked_in`, `current_shelter_code`, `volunteer_code`, `identity_verified`, `source` และลิงก์ `user_name` กรณีเป็น Staff-Capable Volunteer.
> schema_v 2 — ปรับปรุงฟิลด์กะงาน.
> schema_v 1 — baseline โปรไฟล์อาสาสมัคร (CR-041).

| Field                   | ชนิด                                                                                       | req     | หมายเหตุ                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `first_name`            | str                                                                                        | req     | ชื่อจริง (ตัดช่องว่างหัวท้าย)                                                                                                             |
| `last_name`             | str                                                                                        | req     | นามสกุล                                                                                                                                   |
| `nickname`              | str                                                                                        | opt     | ชื่อเล่น (ตัดช่องว่างหัวท้าย)                                                                                                             |
| `occupation`            | str\|null                                                                                  | opt     | ข้อมูลอาชีพของอาสาสมัคร (free text ≤ 100 ตัวอักษร, ไม่ผูก master data; เจ้าหน้าที่บันทึก/แก้ไขได้, แสดงใน portal แบบ read-only)          |
| `phone`                 | str\|null                                                                                  | req     | เบอร์โทรศัพท์สำหรับติดต่อและระบุตัวตน — มือถือ 10 หลัก (CR-210); เบอร์ต้องไม่ซ้ำกันต่อศูนย์ (เทียบด้วย `phone_hash` ของเบอร์ที่ normalize แล้ว) สำหรับโปรไฟล์ที่ไม่มี `merged_into` (CR-239); public apply ต้องมีค่า; walk-in / staff entry เว้นได้ (`null`, ห้ามใส่ "ไม่มี"/"-"); เอกสาร legacy ที่เป็นเบอร์ 9 หลักยังอ่านได้ แต่ต้องแก้ก่อนออกสิทธิ์ใช้งานระบบ |
| `phone_hash`            | str\|null                                                                                  | opt     | SHA-256 hash ของเบอร์โทรเพื่อค้นหาแบบไม่เปิดเผยตัวตน / deduplication / ตรวจสอบความไม่ซ้ำกันต่อศูนย์ (CR-239)                              |
| `email`                 | str\|null                                                                                  | opt     | อีเมลติดต่อ                                                                                                                               |
| `organization`          | str\|null                                                                                  | opt     | หน่วยงาน/องค์กรต้นสังกัด                                                                                                                  |
| `tracking_token`        | str\|null                                                                                  | opt     | ค่า legacy สำหรับเอกสารเก่า/เอกสารที่เจ้าหน้าที่สร้าง; **ห้ามเขียน plaintext ใน public apply ใหม่** และห้ามส่งออก public                  |
| `tracking_token_hash`   | str\|null                                                                                  | opt/sys | SHA-256 ของ permanent role-card token; public apply ใหม่ต้องมีค่าเมื่อออก token และใช้ lookup สำหรับ portal/digital pass/on-site check-in |
| `national_id`           | str\|null                                                                                  | opt     | เลขประจำตัวประชาชน 13 หลัก (ทางเลือกเสริม ไม่บังคับ)                                                                                      |
| `national_id_hash`      | str\|null                                                                                  | opt/sys | SHA-256 ของ `national_id` สำหรับ deduplication/lookup; ไม่เปิดเผยบน public plane                                                          |
| `skills`                | [str]                                                                                      | req     | รหัส/ค่าทักษะจาก master data (default `[]`); ไม่ใช้แทนผลรับรองทักษะ                                                                       |
| `personnel_type`        | enum(`volunteer`,`staff`)                                                                  | req     | แยกประเภท: `'volunteer'` (อาสาสมัครทั่วไป) หรือ `'staff'` (เจ้าหน้าที่ประจำศูนย์)                                                         |
| `checked_in`            | bool                                                                                       | req     | สถานะกำลังปฏิบัติงานสดหน้างาน ณ ปัจจุบัน (default `false`)                                                                                |
| `current_shelter_code`  | str\|null                                                                                  | opt     | รหัสศูนย์ที่กำลังปฏิบัติงานอยู่ในปัจจุบัน                                                                                                 |
| `volunteer_code`        | str                                                                                        | req     | รหัสอ่านง่ายต่อศูนย์ เช่น `V-001`                                                                                                         |
| `user_name`             | str\|null                                                                                  | opt     | ชื่อผู้ใช้ใน `_users` (เฉพาะอาสาช่วยงานระบบ Staff-Capable ที่ได้รับสิทธิ์ชั่วคราว)                                                        |
| `central_profile_id`    | str\|null                                                                                  | opt     | ลิงก์ไปยัง profile กลาง/SSOT identity ถ้ามี                                                                                               |
| `identity_verified`     | bool                                                                                       | req     | compatibility flag เดิมสำหรับ gate เข้างาน; sync จาก `identity_verification.status` เมื่อผ่านการตรวจ                                      |
| `identity_verification` | {`status`,`reviewed_at?`,`reviewed_by?`,`notes?`,`credential_reference?`,`accepted_from?`}\|null | opt     | ผลตรวจตัวตนระดับ volunteer: `pending` / `verified` / `rejected` · `accepted_from` ดูแถวด้านล่าง (CR-228) |
| `skill_verifications`   | map<skill_code, {`status`,`reviewed_at?`,`reviewed_by?`,`notes?`,`credential_reference?`,`accepted_from?`}> | opt     | ผลรับรองทักษะควบคุมระดับ volunteer พร้อมเลขใบอนุญาต/เลข ว./เลขอ้างอิงเอกสาร; ไม่เปลี่ยนรายการ `skills` · `accepted_from` ดูแถวด้านล่าง (CR-228) |
| `accepted_from`         | {`shelter_code`:str, `verified_at`:ts\|null}                                               | opt     | sub-field ของ `identity_verification` และของแต่ละ entry ใน `skill_verifications` (CR-228 FR-15) · มี = ผลนี้ได้จากการกดรับผลของศูนย์อื่น (`shelter_code` = ศูนย์ต้นทางที่ตรวจตรง, `verified_at` = `reviewed_at` ของผลที่ศูนย์ต้นทาง หรือ `null` เมื่อต้นทางไม่มี) · ไม่มี = ตรวจตรงที่ศูนย์นี้ · เขียนได้จากการกดรับเท่านั้น การตรวจตรงทุกทางเขียน record ใหม่ไม่มี `accepted_from` · ผลที่มี `accepted_from` ไม่เป็นต้นทางข้ามศูนย์ |
| `source`                | enum(`public_apply`,`walk_in`,`staff_entry`,`transfer`)                                    | req     | ช่องทางที่สร้าง profile; ใช้ใน roster/filter และ audit                                                                                    |
| `status`                | enum(`active`,`inactive`)                                                                  | req     | default `active`                                                                                                                          |
| `merged_into`           | str\|null                                                                                  | opt     | → `volunteer:{ulid}` (§2.8) โปรไฟล์หลักที่โปรไฟล์นี้ถูกรวมเข้าไป (CR-239); หากมีค่าจะไม่ถูกนับในกฎเบอร์ไม่ซ้ำ                             |
| `merged_at`             | ts\|null                                                                                   | opt     | เวลาที่ทำการ merge (CR-239)                                                                                                               |
| `merged_by`             | str\|null                                                                                  | opt     | ผู้ดำเนินการ merge เช่น migration runner หรือ username ผู้ดูแลระบบ (CR-239)                                                               |
| `migration_run_id`      | str\|null                                                                                  | opt     | รหัสรอบการ migrate เช่น migration run ULID (CR-239)                                                                                       |

**Additive migration:** เอกสารเก่าที่ไม่มี review fields เติม `identity_verification` จาก `identity_verified` และเติม `skill_verifications: {}`; ไม่เปลี่ยน `identity_verified` และไม่ลบทักษะเดิม. ใช้ `pnpm migrate:volunteer-review --write --confirm` ใน `frontend/`.

**Migration schema_v 4 → 5 (CR-228, additive):** เพิ่ม `accepted_from?` ใน `identity_verification` และ `skill_verifications[code]` · **ไม่ backfill** · เอกสารที่ไม่มี `accepted_from` (รวม v4 ทั้งหมด) = ผลตรวจตรงที่ศูนย์นี้ และเป็นต้นทางข้ามศูนย์ได้ · เอกสารที่เขียนใหม่เป็น v5 · Zod รับ v3 / v4 / v5 · `pnpm migrate:volunteer-review` เดิมไม่ต้องแก้ (ไม่เติม `accepted_from`).

**Migration schema_v 5 → 6 (CR-245, additive):** เพิ่ม `occupation?` (`str|null`, max 100) ใน `volunteer` · **ไม่ backfill** · เอกสารที่ไม่มี field นี้ (รวม v3/v4/v5 ทั้งหมด) ถือว่า `occupation = null` · เอกสารที่เขียนใหม่ stamp `schema_v: 6` · Zod parser รับ `3 | 4 | 5 | 6`.

**Index:** `(phone)` · `(phone_hash)` · `(tracking_token_hash)` · `(status)` · `(personnel_type)` · `(checked_in)`

**View:** `_design/app` `volunteer_people` (CR-281 ส่วน E, #1635) — key `[กลุ่ม, ลำดับ, _id]` กลุ่ม `all` / `pending` / `ready` / `pending:identity` / `pending:skill`, value `null`, reduce `_count` · ไม่ emit ข้อมูลส่วนบุคคล · "ต้องตรวจ" = ตัวตนไม่ใช่ `verified` หรือมี `skill_verifications` ที่ `pending` **และทักษะนั้นยังอยู่ใน `skills` ของเอกสาร** (อาสาที่เอาทักษะออกจากโปรไฟล์ตัวเองไม่ค้างในกลุ่มต้องตรวจ) · ทุกการเขียน `skills` ต้องเติม entry `pending` ให้ทักษะควบคุมที่ยังไม่มี entry

**Soft-delete policy:** การกด “ปิดใช้งาน” ต้องทำแบบ read-modify-write โดยเปลี่ยน `status` เป็น `inactive` และเก็บเอกสารกับ references ที่เกี่ยวข้องไว้ ห้าม hard-delete เอกสาร volunteer; หากต้องเปิดใช้งานอีกครั้งให้เปลี่ยนสถานะกลับเป็น `active` ผ่าน mutation ที่ตรวจสิทธิ์แล้ว

### 2.9 `shift_assignment` — `shift_assignment:{ulid}` · **schema_v 6**

> **schema_v 6** — เพิ่ม `cancel_application_id` ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md), #1003): ตราบนกะงานที่ถูกยกเลิกจากบัตรดิจิทัล บอกว่า `job_application` ใบไหนยกเลิก (= ใบนั้นยังค้างคืนโควตา) แยกจากกะงาน `cancelled` ที่มาจากถอนตัวจาก portal / เจ้าหน้าที่ถอดออกซึ่งคืนโควตาเองแล้ว.
> **schema_v 5** — เพิ่ม actor/method/reason สำหรับ checkout และ manual override ให้ audit ได้ครบ (CR-108). `check_out_by` ระบุเจ้าหน้าที่หรือ `'self_service'`; เมื่อใช้ `manual_override` ต้องมีเหตุผล.
> **schema_v 4** — การมอบหมายกะงานจิตอาสาและการเช็คอิน (CR-107). ผูกกับ `job_id` และ `shift_id` ภายในกะย่อยรายวัน `job.shifts[]`, บันทึก `duty_window` หน้าต่างเวลาจริง, `check_in_at`, `check_out_at`, `check_in_by`, `check_in_method` และ `check_in_reason`, ตัดฟิลด์ `dispatched` และ `response_code` ทิ้งทั้งหมด (Job Board Model เท่านั้น).
> แถว schema_v 3 ที่ไม่มี `shift_id` ยังอ่านได้ด้วย compatibility fallback บน `duty_window`; assignment ใหม่ต้องผ่านการตรวจว่า `shift_id` เป็น child ของ `job_id` เดียวกัน. รอบนี้ไม่มี production migration runner — seed ใหม่ใช้สำหรับ local/dev.
> schema_v 2 — baseline ผูก `job_id` (CR-041).
> schema_v 1 — baseline `(volunteer_id, date, shift, station)`.

| Field              | ชนิด                                                            | req | หมายเหตุ                                                                             |
| ------------------ | --------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------ |
| `job_id`           | str                                                             | req | → `job:{ulid}` (§2.17)                                                               |
| `shift_id`         | str                                                             | req | อ้างอิง `shift_id` ภายใน `job.shifts[]`                                              |
| `volunteer_id`     | str                                                             | req | → `volunteer:{ulid}` (§2.8)                                                          |
| `date`             | date                                                            | req | วันที่ของกะ (เขตเวลา Asia/Bangkok)                                                   |
| `shift`            | enum(`morning`,`afternoon`,`night`,`flex`,`custom`)             | req | ประเภทกะ                                                                             |
| `station`          | str                                                             | req | จุดปฏิบัติงาน                                                                        |
| `duty_window`      | {`start_ts`:ts, `end_ts`:ts}                                    | req | หน้าต่างเวลาปฏิบัติงานจริง (ใช้สำหรับ Time-Bound Dynamic Role Sweeper)               |
| `check_in_at`      | ts\|null                                                        | opt | เวลาที่สแกนรายงานตัวเข้างาน                                                          |
| `check_out_at`     | ts\|null                                                        | opt | เวลาที่สแกนเช็คเอาต์ออกงาน                                                           |
| `check_in_by`      | str\|null                                                       | opt | username ของเจ้าหน้าที่ผู้รับรายงานตัว หรือ `'self_service'` (กรณีสแกนป้ายหน้าศูนย์) |
| `check_out_by`     | str\|null                                                       | opt | username ของเจ้าหน้าที่ผู้ทำรายการเช็คเอาต์ หรือ `'self_service'`                    |
| `status`           | enum(`assigned`,`checked_in`,`completed`,`no_show`,`cancelled`) | req | default `assigned`                                                                   |
| `dispatch_status`  | enum(`dispatched`,`accepted`,`declined`)\|null                  | opt | สถานะข้อเสนอเวรเดิม; ใช้เฉพาะข้อมูลที่ยังอยู่ในช่วง compatibility                    |
| `check_in_method`  | enum(`qr`,`manual_override`,`portal`)                           | req | ช่องทางเช็คอิน; default `qr`                                                         |
| `check_in_reason`  | str\|null                                                       | req | ต้องมีเมื่อ `check_in_method = manual_override`                                      |
| `check_out_method` | enum(`qr`,`manual_override`,`portal`)                           | req | ช่องทางเช็คเอาต์; default `qr`                                                       |
| `check_out_reason` | str\|null                                                       | req | ต้องมีเมื่อ `check_out_method = manual_override`                                     |
| `cancel_application_id` | str\|null                                                 | opt | (v6) → `job_application:{ulid}` ที่ยกเลิกกะงานนี้จากบัตร — เขียนในครั้งเดียวกับ `status: cancelled` โดย ticket cancel (BFF) เท่านั้น; ไม่มีค่า = ไม่ได้ยกเลิกจากบัตร ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)) |

**Index:** Mango ใน `VOLUNTEER_MANGO_INDEXES` (CR-281 ส่วน D, #1534/#1605) แต่ละตัวอยู่ใน ddoc ชื่อเดียวกับ index: `(type, date)` `volunteer-type-date` · `(type, date, status)` `volunteer-assignment-type-date-status` · `(type, date, shift)` `volunteer-assignment-type-date-shift` · `(type, volunteer_id)` `volunteer-type-volunteer` · `(type, job_id)` `volunteer-type-job` · อ่านด้วยสถานะอย่างเดียว (ปิดกะอัตโนมัติ) ใช้ `(type, status)` `referral-type-status-idx` ที่มีอยู่แล้ว · ไม่มี index ของ `duty_window`

**Migration (schema_v 2 → 3):** additive & cleanup — ตัด `dispatched_at`, `dispatched_by`, `response_code` ทิ้ง, เติม `shift_id` ให้ตรงกับกะย่อยของ job.

**Migration (schema_v 5 → 6):** เอกสารที่ ticket cancel เขียนเป็น v6 พร้อม `cancel_application_id`; Zod รับทั้ง v5 และ v6, ไม่ backfill — กะงานที่ `cancelled` ก่อน deploy ไม่มีตรา จึงไม่นับว่าค้างคืนโควตา ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)).

**Migration (schema_v 4 → 5):** เอกสารใหม่เขียนเป็น v5; เติม `check_out_by`, `check_out_method`, `check_out_reason` แบบ default `null`/`qr`/`null` ให้เอกสารเก่าเมื่ออ่าน และไม่ทำ batch backfill ในรอบนี้.

**Migration (schema_v 2 → 3):** rename ค่า `status: done → completed`; เติม `check_in_method='qr'`, `dispatch_status=null`; **ไม่แปลงเวลา `duty_window` ของแถวเดิม** (แถวเดิมยังใช้เวลาที่บันทึกไว้) — เวลามาตรฐานใหม่ 8 ชม. ใช้กับกะที่สร้างหลัง deploy เท่านั้น ([CR-094](../changes/06-A-volunteer/CR-094-volunteer-backoffice-v10-reconcile.md) §6)

### 2.10 `shelter_incident` — `shelter_incident:{ulid}` · state machine · **schema_v 1**

> **schema_v 1** — Shelter Incident Log (สมุดบันทึกเหตุการณ์ประจำวัน) **แทน `shelter_report` (CR-040) ทั้งหมด** รวมเรื่องร้องทุกข์. [CR-155](../changes/08-E-reports/CR-155-shelter-incident-log.md). Incident staff (SA / SO / SM ของศูนย์ — CR-155 amend 2026-10-20) เปิดบันทึกและเป็นเจ้าของเคสทันที · ทุก action มีเหตุผลใน `timeline` · **ห้ามลบเอกสารทุก role** (ยกเลิกผ่าน `cancelled` เท่านั้น). Enum ทั้งหมดเป็น `lower_snake_case`.

| Field             | ชนิด                                                                                                                                                                                              | req | หมายเหตุ                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `incident_no`     | str                                                                                                                                                                                               | req | `INC-YYYYMMDD-NNN` (วันที่ Asia/Bangkok ตอนสร้าง) · client ออกเลขจาก `NNN` สูงสุดของวันนั้นใน `_all_docs` prefix `shelter_incident:` +1 · **best-effort** (เลขซ้ำได้ — identity คือ `_id`) · immutable |
| `title`           | str                                                                                                                                                                                               | req | หัวข้อเหตุการณ์ 1–120 ตัวอักษร · immutable · key หลักของการค้นหา · doc เก่าที่ไม่มี field → แสดงชื่อหมวดหมู่แทน (tolerant read)                                                                        |
| `location_detail` | str                                                                                                                                                                                               | req | จุดเกิดเหตุ · immutable                                                                                                                                                                                |
| `category`        | enum(`harassment_violence`,`theft_property_damage`,`substance_rule_violation`,`fraud_resource_abuse`,`medical_mental_health`,`dispute`,`other`)                                                   | req | immutable                                                                                                                                                                                              |
| `severity`        | enum(`low`,`medium`,`high`,`critical`)                                                                                                                                                            | req | immutable                                                                                                                                                                                              |
| `occurred_at`     | ts                                                                                                                                                                                                | req | เวลาเกิดเหตุ · immutable                                                                                                                                                                               |
| `reported_by`     | str                                                                                                                                                                                               | req | `_users` name ผู้เปิดบันทึก · ต้อง = `created_by` = ผู้เขียน · immutable                                                                                                                               |
| `assigned_to`     | str                                                                                                                                                                                               | req | เจ้าของเคสปัจจุบัน · ตอนสร้าง = `reported_by` · เปลี่ยนผ่าน `reassignment` เท่านั้น                                                                                                                    |
| `description`     | str                                                                                                                                                                                               | req | รายละเอียด · immutable                                                                                                                                                                                 |
| `attachments`     | [str]                                                                                                                                                                                             | req | `image:{ulid}` · default `[]` · immutable (upload UI รอบถัดไป)                                                                                                                                         |
| `current_status`  | enum(`reported`,`action_in_progress`,`resolved`,`closed`,`cancelled`)                                                                                                                             | req | ดู transitions ด้านล่าง                                                                                                                                                                                |
| `complainant`     | `{ type: enum(evacuee,staff,external,shelter_property,anonymous), evacuee_id: str\|null, name_or_detail: str\|null }`                                                                             | req | ฝั่งผู้แจ้ง/ผู้เสียหาย · `evacuee` ต้องมี `evacuee_id` · `staff`/`external` ต้องมีชื่อ · immutable                                                                                                     |
| `respondent`      | `{ status: enum(known_evacuee,known_external,unknown,none), evacuee_id: str\|null, name_or_detail: str\|null, unknown_description: str\|null }`                                                   | req | ฝั่งคู่กรณี · `known_evacuee` ต้องมี `evacuee_id` · `known_external` ต้องมี `name_or_detail` · `unknown_description` คงไว้หลังระบุตัวตน                                                                |
| `timeline`        | [{ `timestamp`:ts, `actor_id`:str, `type`:enum(`status_change`,`reassignment`,`add_note`,`identify_respondent`), `details`:str, `from_status`?, `to_status`?, `from_assignee`?, `to_assignee`? }] | req | append-only · ว่างตอนสร้าง · `details` (action & reason) ห้ามว่าง · `actor_id` = ผู้เขียน                                                                                                              |

**Status transitions:**

```
reported → action_in_progress | cancelled
action_in_progress → resolved | cancelled
resolved → closed | action_in_progress      (ปะทุซ้ำ)
closed, cancelled = terminal (แก้อะไรไม่ได้อีก รวม note)
```

**สิทธิ์ (บังคับทั้ง client policy และ `validate_doc_update`)** — writer ต้องเป็น incident staff (`system_admin` หรือ `{code}:security_officer` / `{code}:shelter_manager`) · role อื่นเขียนไม่ได้ · VDU ตรวจ role ของ `assigned_to` ไม่ได้ (จำกัดที่ API + UI) · CouchDB จำกัดการอ่านราย doc ไม่ได้ (อ่านจำกัดที่ UI/route):

| Action                                         | เจ้าของเคส (`assigned_to`) | SO อื่นในศูนย์ | SM / SA |
| ---------------------------------------------- | -------------------------- | -------------- | ------- |
| สร้าง (เป็นเจ้าของอัตโนมัติ)                   | ✅                         | ✅             | ✅      |
| เพิ่มบันทึก (`add_note`)                       | ✅                         | ✅             | ✅      |
| เปลี่ยนสถานะ / ส่งต่อ / ระบุคู่กรณี            | ✅                         | ❌             | ✅      |
| ปิดเคส (ทุก severity)                          | ✅                         | ❌             | ✅      |
| ยกเลิก (จาก `reported` / `action_in_progress`) | ❌                         | ❌             | ✅      |
| ลบเอกสาร                                       | ❌                         | ❌             | ❌      |

**Update rule:** ทุก update ต้องต่อท้าย `timeline` **หนึ่ง** entry และเปลี่ยนเฉพาะ field ที่ entry type นั้นอนุญาต (`status_change` → `current_status` · `reassignment` → `assigned_to` · `identify_respondent` → `respondent` · `add_note` → ไม่มี). Field ที่ระบุ immutable ห้ามเปลี่ยน.

**Late binding:** `respondent.status` เปลี่ยนได้ **ครั้งเดียว** จาก `unknown` → `known_evacuee` \| `known_external` ผ่าน `identify_respondent` · ห้ามกลับเป็น `unknown` และห้ามเปลี่ยนจาก `none` / `known_*`.

**Index:** ไม่มี — list โหลดด้วย `_all_docs` prefix `shelter_incident:` แล้ว filter / search / sort ใน client (severity rank `critical`→`low` แล้ว `occurred_at` ใหม่→เก่า). ถ้าจำนวนต่อศูนย์โตจนกระทบ performance → CR ใหม่เพื่อเพิ่ม view.

**Migration:** ไม่มี `shelter_report` ใน production (CR-040 ไม่ถูก implement) → ไม่ backfill · ห้ามสร้าง `shelter_report` / `security_event` ใหม่ · ศูนย์ที่ provision แล้วต้อง redeploy `_design/access` (`pnpm redeploy:access --write --confirm`).

### 2.11 `referral` — [MIGRATED TO central_ops]

> ⚠️ **ย้ายการจัดเก็บไปที่ DB `central_ops` (§5.4):**
> ตั้งแต่สถาปัตยกรรม Cross-Tenant Referral แบบรวมศูนย์ (Centralized Architecture) เอกสารประเภท `referral` ทั้งหมดจะถูกเก็บไว้ที่ฐานข้อมูลกลาง `central_ops` โดยตรง ไม่เก็บใน `shelter_{shelter_code}` และไม่ใช้การ Mirror Doc ระหว่าง DB อีกต่อไป
> ดูรายละเอียด Schema, Indexes และ Access Control ของ `referral` ได้ที่ **[§5.4 referral — central_ops](#54-referral--referralulid--state-machine-cr-045-cr-046-centralized-architecture)**

### 2.12 `audit` — `audit:{ulid}` · **append-only**

| Field                       | ชนิด                                                                                                           | req | หมายเหตุ                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------ |
| `action`                    | enum(`duplicate_override`,`retro_edit`,`export`,`purge`,`conflict_resolved`,`manual_adjust`,`created`,`privacy_change`,`other`) | req | `privacy_change` = เจ้าหน้าที่เปลี่ยนการแสดงในระบบค้นหาญาติตามที่เจ้าตัวขอ (CR-218): `target_type: evacuee`, `reason` คงที่ `เจ้าตัวขอเปลี่ยนการแสดงในระบบค้นหาญาติ`, `context.search_excluded: {from, to}` เสมอ และ `context.consent_mode: {from: basic, to: full}` เฉพาะเมื่อ mode เปลี่ยนครั้งนั้น |
| `target_type` / `target_id` | str / str                                                                                                      | req | doc ที่ถูกกระทำ                                        |
| `reason`                    | str                                                                                                            | req | `action = other` + `reason = donor_contact_view` = เจ้าหน้าที่เปิดดูข้อมูลติดต่อเต็มของผู้บริจาค (`target_type = donation`, `target_id` = `_id` ใบบริจาค; **ไม่เก็บค่าข้อมูลติดต่อ** — #821 FR-10b) · `action = other` + `reason = role_grant.*` = การเปลี่ยนสิทธิ์ของบัญชีจิตอาสา — grant ที่ผู้ประสานงานออกให้ และ role ถาวรที่ผู้จัดการ / ผู้ดูแลระบบเพิ่ม (`permanent_issued`) (CR-221 / draft-coordinator-limited-access-grant FR-14; `target_type = user`, `target_id` = `org.couchdb.user:{name}`; เขียนลง `shelter_{code}` ของศูนย์ที่สิทธิ์นั้นอยู่): `role_grant.issued` ออกใหม่ · `role_grant.renewed` ต่ออายุ · `role_grant.shortened` ย่นอายุ · `role_grant.revoked` ถอน (ผู้จัดการ/ผู้ประสานงานถอน หรือ worker ถอนเพราะปิดโปรไฟล์ — ดู `context.cause`) · `role_grant.expired` หมดอายุ (worker) · `role_grant.verification_revoked` worker ถอนเพราะผลยืนยันตัวตนที่สิทธิ์อ้างถูกยกเลิก · `role_grant.made_permanent` ผู้จัดการเปลี่ยนเป็นสิทธิ์ถาวร (ไม่มี grant เหลือ) · `role_grant.permanent_issued` ผู้จัดการ / ผู้ดูแลระบบเพิ่ม role ถาวรใหม่ให้บัญชี `personnel_type: volunteer` 1 ฉบับต่อ role (`context.expires_at = null`; CR-221 Amendment A1-8) · `action = other` + `reason = cross_shelter_verification.search` = เจ้าหน้าที่ค้นผลยืนยันตัวตน / รับรองทักษะของจิตอาสาจากศูนย์อื่น 1 ครั้งที่ค้นเสร็จ (CR-228 FR-16; `target_type = volunteer`, `target_id` = `volunteer_id` ของศูนย์ที่ขอ; เขียนลง `shelter_{code}` ของศูนย์ที่ขอ; 403 / 422 / 503 ไม่เขียน) · `action = export` + `reason = consulate_export` = เจ้าหน้าที่ export รายชื่อผู้อพยพชาวต่างชาติ 1 ประเทศเป็น `.xlsx` สำหรับกงสุล (CR-232; `target_type = shelter`, `target_id` = `shelter_code`, `context = {country, row_count}`; **ไม่เก็บชื่อหรือข้อมูลของคนในไฟล์**; เขียนก่อนดาวน์โหลด — เขียนไม่สำเร็จ = ไม่ดาวน์โหลดไฟล์; `reason` เป็น str อิสระ ไม่ใช่ enum) |
| `context`                   | {}                                                                                                             | opt | payload แล้วแต่ action (เช่น revision ที่แพ้ conflict) · `reason = role_grant.*`: `{role, expires_at, actor, …}` (`actor` = ผู้กระทำ, `worker` เมื่อ worker เป็นคนถอน) และ `cause: profile_inactive` เมื่อ worker ถอน (`role_grant.revoked`) เพราะโปรไฟล์อาสาสมัครถูกปิด (CR-221 FR-20; field เสริม ไม่ bump `schema_v`) · `reason = cross_shelter_verification.search`: `{actor, shelter_code, match_count, shelters_searched}` (`shelter_code` = ศูนย์ที่ขอ, `match_count` = จำนวนรายการใน `matches`, `shelters_searched` = จำนวนศูนย์ที่อ่านสำเร็จ) — **ห้ามเก็บ** ชื่อ, เบอร์, เลขบัตร, `phone_hash`, `national_id_hash` หรือ `_id` ของโปรไฟล์ศูนย์อื่น (CR-228 FR-16) |
| `occurred_at`               | ts                                                                                                             | req | —                                                      |

### 2.13 `donation_slot` — `donation_slot:{mode}:{date}:{from}` (deterministic) · DN-5

> **schema_v 2** — แยกเป็นสองคิว: เพิ่ม `mode` (req), `capacity` เป็น opt/nullable (`null` = ไม่มีเพดาน), `_id` เพิ่ม `{mode}`, สูตรที่ว่างนับสถานะที่ถือคิวตาม CR-052. CR-157.
> schema_v 1 — เพิ่มใน CR-005 §F (DN-5) — queue booking ("จองคิว") ของ public donation. **ศูนย์เป็นผู้ตั้งค่า slot เอง** (Donation module / back-office); หน้า public `/donate` อ่าน slot + ความจุที่เหลือ.

`_id` deterministic ต่อ คิว+วัน+เวลาเริ่ม (shelter implicit จาก db) กันสร้าง slot ซ้ำสอง device. `dropoff` และ `pickup` ที่วัน+เวลาเดียวกันเป็นคนละ doc และความจุไม่กระทบกัน.

| Field         | ชนิด                     | req | หมายเหตุ                                                                                         |
| ------------- | ------------------------ | --- | ------------------------------------------------------------------------------------------------ |
| `mode`        | enum(`dropoff`,`pickup`) | req | `dropoff` = ผู้บริจาคนำมาส่งเอง · `pickup` = รถศูนย์ออกไปรับ                                     |
| `date`        | str                      | req | `YYYY-MM-DD` (เวลาท้องถิ่นศูนย์)                                                                 |
| `from` / `to` | str / str                | req | `HH:mm` ช่วงเวลารับของ เช่น `09:00`–`10:00`; `to` > `from`                                       |
| `capacity`    | int>0 \| null            | opt | default `null` = ไม่มีเพดาน · จำนวนคิว (dropoff) / เที่ยวรถ (pickup) สูงสุดต่อ slot — ศูนย์กำหนด |
| `status`      | enum(`open`,`closed`)    | req | default `open`; `closed` = งดรับ slot นี้                                                        |
| `note`        | str                      | opt | —                                                                                                |

**Invariant:** `mode = pickup` → `capacity` ต้องเป็น int>0 (ห้าม `null`)

**คิวที่ donation จอง** — อนุมานจาก `donation.logistics.delivery_method` (§2.3), ไม่เก็บซ้ำบน donation:
`self_dropoff` → `dropoff` · `shelter_pickup` → `pickup` · `parcel` → ไม่จองคิว (ไม่มี `logistics.slot`)

**กระดาน public:**

- `dropoff` — แสดงช่วงมาตรฐาน 09:00–10:00, 10:00–11:00, 13:00–14:00, 14:00–15:00, 15:00–16:00 เสมอ (ไม่มีเพดาน); `donation_slot` ของศูนย์ override รายช่วงที่ `from` ตรงกัน (ปิดช่วง / ใส่เพดาน / เพิ่มช่วงนอกเวลามาตรฐาน)
- `pickup` — แสดงเฉพาะรอบที่ศูนย์ประกาศ; ไม่มี doc ของวันนั้น = วันนั้นไม่มีรถออกไปรับ

ที่ว่าง = `capacity` − count(`donation` ที่คิวเดียวกัน และ `logistics.slot` ตรงกัน และ `status` ∈ {`declared`,`pending_review`,`verifying`,`received`}); `capacity = null` → ไม่มีวันเต็ม. เต็มหรือ `closed` → public แสดง "คิวเต็ม (งด)" + submit คืน 409 `SLOT_FULL`. ช่วงที่มีเพดานตัดสิน `SLOT_FULL` ตอน submit แบบ atomic ผ่าน Mongo `donation_slot_counters` (CR-157 §C-6); error code อื่นของ slot (`SLOT_REQUIRED`, `SLOT_UNAVAILABLE`, `SLOTS_UNAVAILABLE`) ดู CR-157 FR-DS-11..13

**Index:** `(date)` · `(date, from)` · view `slot_availability` (capacity − booked count ต่อ slot) — ยังไม่ implement: ปัจจุบัน `GET /api/public/v1/donations/slots` และ `POST` นับจาก `donation:` ทั้งศูนย์ใน memory (CR-157 out of scope)

**Migration (schema_v 1 → 2):** pre-prod — ไม่มี doc v1 ที่ persist (ตรวจ dev/staging/production 2026-09-24) จึงไม่ต้อง backfill; doc รูปเก่า (`_id` แบบ `donation_slot:{date}:{from}`, ไม่มี `mode`) ถ้าหลงเหลือ reader อ่านเป็น `dropoff` (CR-157 FR-DS-9) และเมื่อแก้ไขผ่าน back-office ถูกเขียนกลับที่ `_id` เดิมพร้อม `mode: dropoff` + `schema_v 2`

### 2.14 `sop_override` — `sop_override:{ulid}`

> **schema_v 2** — อัปเดต ratios whitelist 3 → 20 canonical keys (CR-006 amendment 2026-06-25 + CR-021). สร้างเฉพาะศูนย์ที่ต้องการใช้สัดส่วนทรัพยากรต่างจาก Master Profile ส่วนกลาง (ตาม [CR-006](../changes/07-B-sop/CR-006-sop-profile-master-override.md) และ [CR-015](../changes/07-B-sop/CR-015-sop-ratio-schema-two-tier.md))
> **Migration Note:** `schema_v` bumped due to CR-006 / CR-021. No production backfill needed. Devs must re-run the seed script (which now auto-overwrites) or delete stale catalog docs. **Breaking Change:** Legacy 3-key ratios (rice_g_per_person_meal, toilet_per_person) removed. All 20 canonical keys required; no auto-mapping from legacy keys. Devs must re-run seed or delete stale docs.
> schema_v 1 — สร้าง doc type ใหม่ สำหรับ per-shelter override (CR-006)

| Field             | ชนิด                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | req | หมายเหตุ                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | --------------------------------------------------------- |
| `shelter_code`    | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | ศูนย์ที่เป็นเจ้าของ override (ตรงกับ session)             |
| `base_profile_id` | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | อ้างอิง ID ของ `sop_profile` ที่เป็นต้นทางของการ override |
| `name`            | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | เช่น "Override ช่วงฤดูร้อน"                               |
| `ratios`          | {`water_l_per_person_day`:qty_str, `drinking_water_l_per_person_day`:qty_str, `cooking_water_l_per_person_day`:qty_str, `hygiene_water_l_per_person_day`:qty_str, `kcal_per_adult_day`:qty_str, `people_per_tap`:qty_str, `people_per_handpump`:qty_str, `people_per_open_well`:qty_str, `people_per_laundry`:qty_str, `people_per_bathing`:qty_str, `people_per_toilet_female`:qty_str, `people_per_toilet_male`:qty_str, `people_per_dining_point_adult`:qty_str, `people_per_dining_point_child`:qty_str, `m2_per_person_living`:qty_str, `m2_per_person_living_cold`:qty_str, `m2_per_person_total`:qty_str, `max_waterpoint_distance_m`:qty_str, `max_queue_minutes`:qty_str, `people_per_volunteer`:qty_str} | req | ratios ต้องระบุคีย์ครบถ้วน (Full Ratios Requirement)      |
| `version`         | int                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | —                                                         |
| `active`          | bool                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | req | สลับใช้ profile นี้หากเป็น true                           |

### 2.15 `daily_calc` — `daily_calc:{date}` (deterministic — 1 doc/วัน/ศูนย์) · **schema_v 2**

> **schema_v 2** — ปรับค่า ratios, stock snapshots, results ให้เป็น decimal strings (`qty_str` ตาม CR-038) และเพิ่ม `ratio_source` + `sop_override_id` + `sop_override_version` สำหรับ drill-down T-32 ([CR-042](../changes/07-B-sop/CR-042-daily-sop-calc-follow-up.md) OD-1=A).
> **Migration (schema_v 1 → 2):** (Pre-Prod) ปรับฟิลด์ ratio, stock snapshot, results จากตัวเลขเป็น decimal strings (`qty_str`) นักพัฒนาต้องทำการ Re-seed หรือล้างฐานข้อมูล pre-production (`pnpm db:reset` / `pnpm db:seed`) เพื่อลบเอกสารโครงสร้างตัวเลขแบบเก่าออกก่อนเริ่มทดสอบ
> **schema_v 1** — baseline doc type ([CR-036](../changes/07-B-sop/CR-036-daily-calc-doc-type.md)).
> Snapshot ผลการคำนวณทรัพยากรประจำวันของ engine T-31 (FR-45). `_id` deterministic ต่อวัน (`daily_calc:2026-07-08`) → **idempotent**: รันซ้ำวันเดียวกันเขียนทับ doc เดิม (ไม่สร้างซ้ำ). Input (occupancy, effective ratio, stock, shelter facilities/area ตาม hardcode map [CR-042](../changes/07-B-sop/CR-042-daily-sop-calc-follow-up.md) OD-2=B) อ่านผ่าน barrel ของ peer feature เท่านั้น (people / sop-ratios / operations). ค่าทุกตัวถูก freeze ณ เวลาคำนวณเพื่อให้ผล reproducible. ทับข้อมูลเดิม → เขียน `audit:{action:retro_edit}` (เก็บ `_rev` + ผลเดิม) **ก่อน** เขียนทับ. R3 runtime = **on-demand อย่างเดียว** (CR-042 OD-3=A).

| Field                  | ชนิด                      | req | หมายเหตุ                                                                                                                                                                                                                                            |
| ---------------------- | ------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `formula_v`            | str                       | req | เวอร์ชันสูตร (`FORMULA_V`) ที่ผลิตผลชุดนี้ — algorithm version ไม่ใช่ schema                                                                                                                                                                        |
| `sop_profile_version`  | int>0                     | req | `version` ของ effective SOP profile (override active ?? master) ที่ใช้ ([CR-006](../changes/07-B-sop/CR-006-sop-profile-master-override.md))                                                                                                        |
| `ratio_source`         | enum(`master`,`override`) | req | ที่มาของ effective ratio ที่ freeze ใน snapshot ([CR-042](../changes/07-B-sop/CR-042-daily-sop-calc-follow-up.md))                                                                                                                                  |
| `sop_override_id`      | str\|null                 | req | `_id` ของ `sop_override` ที่ใช้; **ต้อง `null` เมื่อ `ratio_source=master`**; บังคับมีค่าเมื่อ `override`                                                                                                                                           |
| `sop_override_version` | int\|null                 | req | `version` ของ override ที่ใช้; **ต้อง `null` เมื่อ `ratio_source=master`**; บังคับมีค่าเมื่อ `override`                                                                                                                                             |
| `ratio_snapshot`       | {str:qty_str}             | req | ratio ทุกคีย์ที่ freeze ตอนคำนวณ. คีย์ **generic string** (ไม่ผูก whitelist 20 keys — engine domain-agnostic); `{}` ว่างได้                                                                                                                         |
| `occupancy_snapshot`   | num≥0                     | req | ยอดคนในศูนย์ **In-shelter** (`active` + `room_confirmed`) ณ เวลาคำนวณ — [CR-224](../changes/01-core/CR-224-in-shelter-headcount.md); เดิม `active` ([CR-035](../changes/00-baseline/CR-035-evacuee-stay-status-v3-scan-check-in-out.md)) |
| `as_of`                | ts                        | req | ISO-8601 UTC ตอนจัดทำ snapshot (เวลาที่ freeze input — ต่างจาก `updated_at` ที่เป็นเวลาคำนวณล่าสุด)                                                                                                                                                 |
| `stock_snapshot`       | {str:qty_str\|null}       | req | ยอดคงเหลือต่อ resource ที่ใช้; `null` = ไม่ sync / ไม่มี mapping (`have` seam — CR-036 Open decision #2)                                                                                                                                            |
| `results`              | ResourceCalcResult[]      | req | ผลรายแถว: `ordinal:int, key:str, kind:enum, input_valid:bool, ratio:qty_str                                                                                                                                                                         | null, need:qty_str | null, have:qty_str | null, gap:qty_str | null, status:enum, data_status:enum, as_of:ts` (T-31.1/31.3) |

> ใช้ envelope มาตรฐาน `BaseDoc` (`_id`,`type`,`schema_v`,`shelter_code`,`created_at`,`updated_at`,`created_by`). append หรือ overwrite เท่านั้น — ไม่ mutate in place.
> **Index:** `(_id)` (deterministic; `listRange` ใช้ bounded `startkey`/`endkey` = `daily_calc:{from}`..`daily_calc:{to}` ไม่สแกนทั้ง collection)

### 2.17 `job` — `job:{ulid}` · **schema_v 4**

> **schema_v 4** — เพิ่ม `released_application_ids` ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md), #1003): ledger ของใบสมัครที่คืนโควตาให้งานนี้แล้วผ่าน ticket cancel เขียนในครั้งเดียว (`_rev` เดียวกัน) กับการลด `slots_confirmed` / เพิ่ม `slots_remaining` จึงคืนครั้งเดียวพอดีต่อใบ. ทางเขียนอื่นต้องคงค่าเดิมไว้ (`JobRemoteRepository#update` merge แบบ union).
> **schema_v 3** — ประกาศภารกิจงานอาสาและกะย่อยรายวัน (CR-104). จัดการโดย Shelter Manager หรือ Volunteer Coordinator มีรายการกะย่อยรายวัน `shifts[]` (`shift_id`, `date`, `start_time`, `end_time`, `quota`, `slots_confirmed`, `slots_remaining`) โดยตัดรอบเวลา 00:00 น. ในกรณีงานข้ามคืน และคำนวณโควตารวมโดยอัตโนมัติ.
> schema_v 2 — กะย่อยรายวัน (CR-102).
> schema_v 1 — baseline ประกาศงานอาสา (CR-041).

| Field             | ชนิด                                                      | req | หมายเหตุ                                                                                                 |
| ----------------- | --------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------- |
| `title`           | str                                                       | req | ชื่องาน เช่น "ผู้ช่วยจัดเตรียมวัตถุดิบและแจกจ่ายอาหารมื้อกลางวัน"                                        |
| `description`     | str\|null                                                 | opt | รายละเอียดภารกิจ สถานที่ และคำแนะนำการเตรียมตัว                                                          |
| `tier`            | enum(`operational`,`staff-capable`)                       | req | `operational` = งานทั่วไปไม่ต้องมีบัญชี; `staff-capable` = งานช่วยคีย์ข้อมูลระบบที่ต้องออกสิทธิ์ชั่วคราว |
| `required_role`   | str\|null                                                 | opt | RoleKey ที่ต้องเปิดสิทธิ์ให้กรณีเป็น `staff-capable` เช่น `"registration_staff"`                         |
| `auto_accept`     | bool                                                      | req | `true` = อนุมัติตั๋วทันทีเมื่อโควตาว่าง (default `true` สำหรับ operational)                              |
| `shifts`          | [`JobShiftItem`]                                          | req | รายการกะย่อยรายวัน (ดูโครงสร้างย่อยด้านล่าง)                                                             |
| `quota`           | int>0                                                     | req | โควตารวมทั้งภารกิจ (คำนวณอัตโนมัติจากผลรวมของ `shifts[].quota`)                                          |
| `slots_confirmed` | int≥0                                                     | req | ยอดรับรวมทั้งภารกิจ (คำนวณอัตโนมัติจากผลรวมของ `shifts[].slots_confirmed`)                               |
| `slots_remaining` | int≥0                                                     | req | ยอดยังขาดรวมทั้งภารกิจ (คำนวณอัตโนมัติจากผลรวมของ `shifts[].slots_remaining`)                            |
| `status`          | enum(`draft`,`open`,`full`,`paused`,`closed`,`cancelled`) | req | default `open`                                                                                           |
| `released_application_ids` | [str]                                            | opt | (v4) `_id` ของ `job_application` ที่คืนโควตาให้งานนี้แล้วผ่าน ticket cancel (idempotency key) — ไม่มีค่า = `[]`; โตตามจำนวนใบที่ยกเลิกจากบัตรต่องาน (หลักสิบ) ไม่ตัดทิ้ง ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)) |

> **`almost_full` ถูกถอดออก (owner decision 2026-09-04).** เดิมระบบ derive `almost_full`
> อัตโนมัติเมื่อ `slots_remaining <= max(1, ceil(quota * 0.2))` ซึ่งทำให้เจ้าหน้าที่แก้ `status`
> เองไม่ได้ — ค่าที่เลือกถูกเขียนทับในการ save ครั้งเดียวกัน
> **Migration (ไม่บัมพ์ `schema_v`; เป็น 3 ในตอนนั้น):** เอกสารเดิมที่มี `status: "almost_full"` อ่านเป็น
> `"open"` ที่ read boundary (`withNormalizedJobStatus` ฝั่ง client, `_LEGACY_STATUS_ALIASES`
> ฝั่ง worker projector) และจะถูกเขียนกลับเป็น `"open"` ในการ save ครั้งถัดไป
> **`full` ยังคง derive อัตโนมัติ** แต่เฉพาะตอน dispatch/accept/decline/release เท่านั้น —
> การแก้ข้อมูลงานธรรมดาจะบันทึก `status` ตามที่เจ้าหน้าที่เลือกเสมอ

#### โครงสร้างย่อย `JobShiftItem`

- `shift_id`: `str` (req) — ไอดีเฉพาะของกะ เช่น `"sft_01J6M..."`
- `date`: `str` (req) — วันที่ปฏิบัติงาน รูปแบบ `YYYY-MM-DD`
- `start_time`: `str` (req) — เวลาเริ่ม เช่น `"08:00"`
- `end_time`: `str` (req) — เวลาสิ้นสุด เช่น `"12:00"` (กะข้ามคืนให้ตัดที่ 23:59 และ 00:00 ของวันถัดไป)
- `quota`: `int` (req) — จำนวนคนที่ต้องการในกะนี้
- `slots_confirmed`: `int` (req) — จำนวนคนที่ได้ตั๋วยืนยันแล้ว
- `slots_remaining`: `int` (req) — จำนวนคนที่ยังขาดอยู่ (`quota - slots_confirmed`)

> ใช้ envelope มาตรฐาน `BaseDoc` (`_id`,`type`,`schema_v`,`shelter_code`,`created_at`,`updated_at`,`created_by`).
> **Index:** `(status)` · `(tier, status)` · `(shelter_code, status)`

**Migration (schema_v 3 → 4):** เอกสารที่ ticket cancel เขียนเป็น v4 พร้อม `released_application_ids`; Zod รับทั้ง v3 และ v4 (`released_application_ids` default `[]`), ไม่ backfill ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)).

**Runtime compatibility (CR-107):** เอกสาร job ที่สร้างโดย frontend รุ่นปัจจุบันยังเก็บ key ของแถวเป็น `shifts[].id`; worker public projector normalize เป็น `shifts[].shift_id` ก่อนส่งต่อให้ public API และ assignment/application ใช้ค่า normalized นี้เป็น reference เดียวกัน.

### 2.18 `job_application` — `job_application:{ulid}` · **schema_v 4**

> **schema_v 4** — เพิ่ม `quota_release_due_at` / `quota_released_at` ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md), #1003): บอกสถานะการคืนโควตาของใบที่ยกเลิกจากบัตรดิจิทัล เพื่อให้กดยกเลิกซ้ำหลังคืนโควตาล้มแล้วได้โควตาคืนครบ 1 ที่พอดี.
> **schema_v 3** — ใบสมัครงานอาสาสมัครและตั๋วดิจิทัล (CR-107). ใบสมัครหนึ่งใบเลือกกะ concrete เดียวผ่าน `shift_id` และเก็บ `selected_shift` เป็น display snapshot; `shift_ids[]` จาก CR-104 ยังเป็นเอกสารเก่าที่ต้อง migrate/อ่านแบบ compatibility.
> schema_v 1 — baseline ใบสมัครงาน (CR-041).

| Field                 | ชนิด                                                               | req                   | หมายเหตุ                                                                                                 |
| --------------------- | ------------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------- |
| `job_id`              | str                                                                | req                   | → `job:{ulid}` (§2.17)                                                                                   |
| `shift_id`            | str                                                                | req (v3)              | อ้างอิง concrete `shift_id` ภายใน `job.shifts[]`                                                         |
| `selected_shift`      | {`shift_id`, `date`, `start_time`, `end_time`, `station`}          | req                   | snapshot สำหรับ ticket; ห้ามใช้ date/time แทน identity เมื่อมี `shift_id`                                |
| `volunteer_id`        | str\|null                                                          | opt                   | → `volunteer:{ulid}` (§2.8)                                                                              |
| `applicant`           | `{ first_name:str, last_name:str, phone:str, national_id?:str      | null, skills:[str] }` | req                                                                                                      | ข้อมูลผู้สมัคร (ไม่มีการเปิดเผย national_id บน public tier) |
| `tracking_token`      | str                                                                | opt                   | token แบบ plaintext สำหรับเอกสารเก่า/เอกสารที่เจ้าหน้าที่สร้าง; public apply ใหม่ไม่เก็บค่านี้ใน CouchDB |
| `tracking_token_hash` | str                                                                | req (public apply)    | SHA-256 ของ token สำหรับค้นหาตั๋วโดยไม่เปิดเผย bearer token                                              |
| `status`              | enum(`confirmed`,`pending_review`,`cancelled`)                     | req                   | default `confirmed` (เมื่อ auto_accept=true)                                                             |
| `quota_release_due_at` | ts\|null | opt | (v4) ใบนี้ถูกยกเลิกแล้วและยังค้างคืนโควตา 1 ที่ — เขียนพร้อม `status: cancelled` (ใบที่ไม่มีกะงานผูกและเดิมเป็น `confirmed` เท่านั้น) โดย ticket cancel ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)) |
| `quota_released_at` | ts\|null | opt | (v4) โควตาของใบนี้คืนให้ `job` แล้ว — มีค่าเมื่อการคืนสำเร็จเท่านั้น; ใบที่ไม่เคยกินโควตา (`pending_review` ไม่มีกะงานถือที่นั่ง — CR-220 FR-11) ไม่มีค่า |
| `review_reasons`      | [enum(`identity`,`skill_certification`,`job_fit`,`legacy_review`)] | opt                   | เหตุผลที่ใบสมัครต้องพิจารณา; เป็นสถานะระดับงาน แยกจาก review ของ volunteer                               |

> ใช้ envelope มาตรฐาน `BaseDoc` (`_id`,`type`,`schema_v`,`shelter_code`,`created_at`,`updated_at`,`created_by`).
> **Index:** Mango ใน `VOLUNTEER_MANGO_INDEXES` (ดู §2.9): `(type, job_id)` `volunteer-type-job` · `(type, volunteer_id)` `volunteer-type-volunteer` (สองตัวหลังใช้ร่วมกับ `shift_assignment`)

**Migration (schema_v 1 → 2):** `pending → pending_review` · `accepted → confirmed` · `rejected`/`cancelled` คงเดิม ([CR-094](../changes/06-A-volunteer/CR-094-volunteer-backoffice-v10-reconcile.md) §6)

**Migration (schema_v 3 → 4):** เอกสารที่ ticket cancel เขียน field ใหม่เป็น v4; Zod รับทั้ง v3 และ v4, ไม่ backfill — ไม่มี field = ไม่ค้างคืน ([CR-220](../changes/06-A-volunteer/CR-220-ticket-quota-release-marker.md)).

**Migration (schema_v 2 → 3):** เอกสารใหม่เขียน `shift_id` และ `selected_shift.shift_id`; เอกสารเก่ายังอ่านได้โดยไม่มี batch migration ในรอบนี้.

**สมัครหลายกะในครั้งเดียว ([CR-180](../changes/06-A-volunteer/CR-180-volunteer-multi-shift-apply.md), #716):** หนึ่งคำขอสมัครที่เลือกหลายกะยังสร้างใบสมัคร **1 ใบต่อ 1 กะ** — ไม่กลับไปใช้ `shift_ids[]` และไม่เปลี่ยน field.

**Additive review migration:** เติม `review_reasons` จาก `job.tier`, `job.auto_accept` และทักษะควบคุมเท่าที่อนุมานได้; ถ้าอนุมานไม่ได้ให้ `legacy_review` เฉพาะใบสมัครที่ `pending_review`.

### 2.19 `donation_redirect` — `donation_redirect:{ulid}` · **schema_v 1**

> **schema_v 1** — doc type ใหม่ ([CR-087](../changes/04-donation/CR-087-donation-redirect-target.md), T-16 R-16.4).
> ตั๋วที่ **ศูนย์ปลายทาง** ได้รับ เมื่อศูนย์อื่นรับของชิ้นนั้นไม่ได้แล้วส่งต่อมาให้พิจารณา.
> **ทำไมต้องเป็น doc แยก ไม่ใช่แค่ field:** DB แยกต่อศูนย์ (`shelter_{code}`) + shelter-scope isolation
> ⇒ `donation.redirect_to_shelter_code` (§2.3) ที่ยังอยู่ใน DB ต้นทาง **ปลายทางมองไม่เห็นเลย** ต้องมีของจริง
> เขียนเข้า DB ปลายทาง.
> เป็น **snapshot** ตอนส่งต่อ — ไม่ sync กลับไปหา donation ต้นทางอีก และไม่ copy donation ทั้งใบ (เลี่ยง PII ซ้ำ).

| Field                 | ชนิด                                                                                                            | req | หมายเหตุ                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------- |
| `origin_shelter_code` | str                                                                                                             | req | ศูนย์ต้นทางที่ส่งต่อมา                                                                             |
| `origin_donation_id`  | str                                                                                                             | req | → `donation:{ulid}` **ข้าม DB** — เก็บไว้ให้ SA สอบย้อนกลับได้ (ปลายทางเปิดอ่านเองไม่ได้ตาม scope) |
| `booking_ref`         | str\|null                                                                                                       | opt | รหัสจองเดิม — ให้ปลายทางอ้างอิงกับ donor ได้                                                       |
| `donor`               | {`name`:str, `phone`:str\|null}                                                                                 | req | เท่าที่จำเป็นให้ติดต่อได้ — **ไม่ลาก** `phone_hash`/`line_id`/`email` ตามมา (data minimization)    |
| `items`               | [{`item_id`:str?, `free_text`:str?, `qty`:qty_str, `unit`:str, `category`:str?, `condition`:str?, `note`:str?}] | req | snapshot ของ `donation.items` ตอนส่งต่อ                                                            |
| `note`                | str\|null                                                                                                       | opt | หมายเหตุจากเจ้าหน้าที่ต้นทาง (≤500)                                                                |
| `status`              | enum(`pending_review`)                                                                                          | req | ปลายทางเริ่มพิจารณาใหม่ตั้งแต่ต้น — **ไม่สืบทอด**สถานะของใบต้นทาง                                  |

> ใช้ envelope มาตรฐาน `BaseDoc`; `shelter_code` = **ศูนย์ปลายทาง** (DB ที่ doc นี้อยู่), ต้นทางอยู่ใน `origin_shelter_code`.
> **ไม่ใช่ append-only** — เผื่อปลายทางอัปเดต `status` เมื่อมี flow พิจารณาตั๋วในภายหลัง (ยังไม่อยู่ในขอบเขต CR-087).
> **ห้ามเขียน `stock_ledger` ที่ศูนย์ต้นทาง** ตอนส่งต่อ — ของยังไม่เคยเข้าคลังที่ไหน (R-16.4 acceptance).
> **Index:** `(status)` · `(origin_shelter_code)`
>
> **หมายเหตุ:** สำหรับเอกสารเกณฑ์โภชนาการและการเติมสต็อกเสบียงระดับศูนย์ (`source = SHELTER_OVERRIDE`) ได้แก่ `food_sphere_standard`, `requirement_group`, และ `replenishment_policy` ให้ดูโครงสร้างฟิลด์ในหมวด [§4.6–§4.8](#46-food_sphere_standard--food_sphere_standardtarget_segmentreq_group_id--schema_v-2)

---

### 2.20 `simulation` — `simulation:{ulid}` · **immutable snapshot · schema_v 1** (CR-079 / T-42)

> ผลการจำลอง SOP แบบ what-if สำหรับการวางแผนล่วงหน้า ใช้ input snapshot เดียวกับ T-31 และ
> ใช้ engine เดียวกัน แต่ **ไม่เขียนทับ `daily_calc`** และไม่แก้ occupancy, active SOP,
> stock หรือ facilities จริง. `Run` ไม่ persist; `Save` สร้างเอกสารใหม่เท่านั้น และเอกสารที่บันทึกแล้ว
> ห้าม update. การลบทำได้เฉพาะ `shelter_manager`/`system_admin` ใน shelter scope ผ่าน CouchDB
> tombstone; การเปิดผลเดิมอ่าน `result` ที่ freeze ไว้โดยไม่ rerun engine.

| Field                       | ชนิด     | req | หมายเหตุ                                                                                                                                     |
| --------------------------- | -------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `shelter_code`              | str      | req | ศูนย์เจ้าของ snapshot; ต้องตรงกับฐานข้อมูลและ `result.snapshot.shelter_code`                                                                 |
| `created_at` / `updated_at` | ts / ts  | req | immutable; ต้องมีค่าเท่ากัน                                                                                                                  |
| `created_by`                | str      | req | ผู้บันทึก; ต้องตรงกับ authenticated user                                                                                                     |
| `result.input`              | object   | req | `{name:str, occupancy:int≥0, days:int 1..365, ratio_overrides:Partial<SOP_RATIO_KEYS>}`                                                      |
| `result.snapshot`           | object   | req | `shelter_code`, `as_of`, `formula_v`, effective SOP provenance, `current_occupancy`, `current_ratios`, `resource_inputs[]`, `stock_snapshot` |
| `result.current`            | object   | req | baseline occupancy/ratios, T-31 `daily_results[]` และ `horizon_results[]`                                                                    |
| `result.scenario`           | object   | req | scenario occupancy/effective ratios, T-31 `daily_results[]` และ `horizon_results[]`                                                          |
| `result.comparison`         | object[] | req | ต่อ resource: current/scenario ratio, daily need, horizon need, stock, gap, delta และ data status                                            |

`resource_inputs[]`, `daily_results[]`, `horizon_results[]` และ `comparison[]` ต้องครอบคลุม
canonical SOP ratio keys ทั้ง 20 รายการและเรียงลำดับเดียวกัน. `ratio_overrides` ใช้ได้เฉพาะ
canonical keys และเก็บค่าเป็น `qty_str` ที่มากกว่า 0.

`horizon_results` ใช้ semantics จาก T-31: resource kind `multiply` คูณด้วย `days`,
`divide` ใช้ความต้องการพร้อมกันโดยไม่สะสมตามวัน และ `threshold` ไม่สะสมและไม่ใช้ Stock gap.
Stock snapshot ชุดเดียวกันถูกใช้ทั้ง Current และ Scenario; `null` แปลว่ายังไม่มีข้อมูล Stock.

> **Index:** `_id` (ULID). สิทธิ์บันทึกจำกัด `shelter_manager` ในศูนย์ตนเองและ `system_admin`
> ตามศูนย์ที่เลือก. Public HTTP API, forecast ที่ occupancy เปลี่ยนรายวัน, chart, export,
> sharing และ edit history ไม่อยู่ใน schema/Scope ของ CR-079.

### 2.20 `volunteer_transfer` — `volunteer_transfer:{ulid}` · **schema_v 1**

> **schema_v 1** — doc type ใหม่ ([CR-094](../changes/06-A-volunteer/CR-094-volunteer-backoffice-v10-reconcile.md) §3.5, FR-VOL-12). คำขอโอนย้ายอาสาสมัครข้ามศูนย์ที่เกิดจากปุ่ม "ขอโอนย้ายศูนย์" ในแท็บ 3 ของ back-office. เมื่อ `status=accepted` ต้องอัปเดต `volunteer.current_shelter_code` (§2.8) และ revoke role grant ของศูนย์ต้นทางทันที (FR-VOL-12.3).

| Field                                   | ชนิด                                              | req | หมายเหตุ                    |
| --------------------------------------- | ------------------------------------------------- | --- | --------------------------- |
| `volunteer_id`                          | str                                               | req | → `volunteer:{ulid}` (§2.8) |
| `from_shelter_code` / `to_shelter_code` | str                                               | req | —                           |
| `reason`                                | str\|null                                         | opt | —                           |
| `status`                                | enum(`pending`,`accepted`,`rejected`,`cancelled`) | req | default `pending`           |
| `requested_by`                          | str                                               | req | username ผู้ยื่นคำขอ        |
| `decided_by`                            | str\|null                                         | opt | username ผู้อนุมัติ/ปฏิเสธ  |
| `decided_at`                            | ts\|null                                          | opt | —                           |

> ใช้ envelope มาตรฐาน `BaseDoc` (`_id`,`type`,`schema_v`,`shelter_code`,`created_at`,`updated_at`,`created_by`).
> **Index:** `(to_shelter_code, status)` · `(volunteer_id, status)`

**Migration:** doc type ใหม่ ไม่มีของเดิมต้อง migrate

> **[NEEDS DECISION — CR-094 §7 D-VOL-TRANSFER-APPROVE]:** เอกสารนี้ยังไม่เคาะว่า `shelter_code` (DB ที่ doc นี้ถูกสร้าง/อยู่) ควรเป็นศูนย์ต้นทางหรือปลายทาง เพราะขึ้นกับว่าใครเป็นผู้อนุมัติ (ปลายทาง / ต้นทาง / two-phase) ซึ่งยังไม่เคาะใน CR-094 — ห้าม implement ฝั่งที่ต้องอ่าน/เขียนข้าม shelter scope จนกว่าจะมี CR แก้ปิดข้อนี้

---

### 2.21 `distribution_request` — `distribution_request:{ulid}`

> **CR-059 Flow 2** — เอกสารทั้งหมดด้านล่างอยู่ใน `shelter_{shelter_code}` และใช้ common envelope (§0), `schema_v: 1`.
> สถาปัตยกรรมปัจจุบันเป็น **CR-110 Online-only Remote-First** ผ่าน endpoint ที่เลือกไว้; ไม่มี
> Central→Edge fallback, local mutation queue, PouchDB หรือ IndexedDB write path ใน contract นี้.

| Field                                              | ชนิด                                                          | req       | หมายเหตุ                                                          |
| -------------------------------------------------- | ------------------------------------------------------------- | --------- | ----------------------------------------------------------------- |
| `status`                                           | enum(`pending`,`approving`,`approved`,`rejected`,`cancelled`) | req       | สร้างใหม่เป็น `pending`                                           |
| `requested_by` / `requested_at`                    | str / ts                                                      | req       | ผู้ขอและเวลาขอ                                                    |
| `purpose` / `note`                                 | str / str                                                     | req / opt | ตัดช่องว่าง; ค่าว่างไม่ผ่าน schema                                |
| `active_headcount_snapshot`                        | qty_str                                                       | req       | จำนวนเต็ม ≥0 ณ เวลาสร้างคำขอ                                      |
| `buffer_percent`                                   | int 5..10                                                     | req       | default 10                                                        |
| `items`                                            | array                                                         | req       | อย่างน้อย 1 แถว; ดูรูปด้านล่าง                                    |
| `approval_operation_id`                            | str                                                           | opt       | ตั้งเมื่อ `pending→approving`; ใช้ operation เดิมระหว่าง recovery |
| `approved_by` / `approved_at` / `batch_id`         | str / ts / str                                                | opt       | `batch_id` → `distribution_batch:{request_ulid}` เมื่อ approved   |
| `rejected_by` / `rejected_at` / `rejection_reason` | str / ts / str                                                | opt       | audit ของการปฏิเสธ                                                |

`items[]`: `{item_id:str, requested_qty:qty_str>0, unit:str,
distribution_type_snapshot:enum(consumable,one_time), target_qty_snapshot:qty_str≥0}`. คำขอใหม่
ห้าม `item_id` ซ้ำ; เอกสาร legacy ที่ซ้ำยังอ่านได้เมื่อ `unit` และ `distribution_type_snapshot`
ตรงกันทุกแถว.

**Transition:** `pending→approving|rejected|cancelled`, `approving→approved`, และ
`approving→pending` เฉพาะ recovery. `approved`, `rejected`,
`cancelled` เป็น terminal.

### 2.22 `distribution_batch` — `distribution_batch:{request_ulid}`

| Field                           | ชนิด                                           | req | หมายเหตุ                                                               |
| ------------------------------- | ---------------------------------------------- | --- | ---------------------------------------------------------------------- |
| `request_id`                    | str                                            | req | → `distribution_request:{ulid}`; `_id` derive จาก ULID เดียวกัน        |
| `status`                        | enum(`activating`,`active`,`closing`,`closed`) | req | สร้างใหม่เป็น `activating`                                             |
| `activated_by` / `activated_at` | str / ts                                       | req | audit การเปิด batch                                                    |
| `items`                         | array                                          | req | `{item_id, allocated_qty:qty_str>0, unit, distribution_type_snapshot}` |
| `allocations`                   | array                                          | req | `{item_id, lot_ref, lot, qty:qty_str>0, allocation_ledger_id}`         |
| `closing_operation_id`          | str                                            | opt | operation identity ของการปิด batch                                     |
| `closed_by` / `closed_at`       | str / ts                                       | opt | audit เมื่อปิด                                                         |
| `reconciliation`                | array                                          | req | snapshot ต่อ item/physical lot; ไม่ใช่ stock truth                     |
| `return_ledger_ids`             | [str]                                          | req | → `stock_ledger:*` reason=`distribution_return`                        |

`allocations[].lot_ref` คือ physical identity; `allocations[].lot` เป็น snapshot
`{expiry?,note?,lot_no?,storage_zone?}` เท่านั้น. Transition: `activating→active→closing→closed`.
Batch counters/snapshots ไม่ใช่แหล่งความจริงของ stock หรือยอดแจกถาวร.

**`reconciliation[]` row:**

`{item_id, lot_ref, allocated_qty, distributed_qty, damaged_qty, lost_qty, damaged_note?,
lost_note?, return_qty}` โดยทุกปริมาณเป็น `qty_str≥0` และ
`return_qty = allocated_qty - distributed_qty - damaged_qty - lost_qty`. ผลลบ fail closed;
`damaged_qty>0` ต้องมี `damaged_note`, `lost_qty>0` ต้องมี `lost_note`.

### 2.23 `distribution_issue` — `distribution_issue:{ulid}` · **append-only**

ULID ต้องเป็น Crockford 26 ตัว. เอกสารนี้คือ permanent truth ของการแจกให้ผู้รับ; ยอดแจกต่อ
batch/item คำนวณจากผลรวม `distribution_issue.qty` ไม่ใช่ mutable counter.

| Field                               | ชนิด                          | req | หมายเหตุ                                                                                                                                               |
| ----------------------------------- | ----------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `batch_id`                          | str                           | req | → `distribution_batch:*`                                                                                                                               |
| `evacuee_id`                        | str                           | req | → `evacuee:*`                                                                                                                                          |
| `item_id` / `qty` / `unit`          | str / qty_str>0 / str         | req | snapshot จาก batch + ปริมาณแจก                                                                                                                         |
| `distributed_at` / `distributed_by` | ts / str                      | req | audit                                                                                                                                                  |
| `distribution_type_snapshot`        | enum(`consumable`,`one_time`) | req | ต้องตรงกับ eligibility snapshot                                                                                                                        |
| `eligibility_snapshot`              | object                        | req | `{distribution_type, had_previous_receipt, previous_receipt_count, eligible, decision, repeat_override_reason?}`; persisted issue ต้อง `eligible:true` |
| `repeat_override_reason`            | enum(`lost`,`damaged`)        | opt | ต้องตรงกับ snapshot                                                                                                                                    |
| `repeat_override_note`              | str                           | opt | audit note ของ override                                                                                                                                |
| `idempotency_key`                   | str                           | req | non-empty; raw key ไม่ใช่ document ID                                                                                                                  |

> **Coordination records:** ใช้ประสาน CAS/recovery เท่านั้น ไม่ใช่ stock truth, issue truth หรือยอดแจกสะสม.
> `{hash}` คือ SHA-256 lowercase 64 ตัวตาม schema.

### 2.24 `stock_lot_reservation` — `stock_lot_reservation:{hash}`

`lot_ref:stock_ledger:*`, `pending_claims[]`. Claim:
`{operation_id, request_id:distribution_request:*, batch_id:distribution_batch:*, item_id,
lot_ref, qty:qty_str>0, claimed_at:ts}` และ `claim.lot_ref` ต้องตรงกับ doc.

### 2.25 `distribution_issue_idempotency` — `distribution_issue_idempotency:{sha256}` · immutable

เก็บ `{batch_id, idempotency_key, issue_id, evacuee_id, item_id, qty,
repeat_override_reason?, repeat_override_note?}`. `issue_id` → `distribution_issue:{26-char-ulid}`.
เอกสารนี้ immutable หลังสร้างและป้องกัน semantic intent ของ key เดิมไม่ให้เปลี่ยน.

### 2.26 `distribution_issue_capacity` — `distribution_issue_capacity:{sha256}`

เก็บ `{batch_id, item_id, pending_claims[]}`. Claim:
`{operation_id, issue_id, batch_id, item_id, qty:qty_str>0, claimed_at:ts}`; operation ID ห้ามซ้ำ
ภายใน doc. Permanent distributed truth ยังเป็นผลรวม `distribution_issue.qty`.

### 2.27 `distribution_one_time_guard` — `distribution_one_time_guard:{sha256}`

เก็บ `{evacuee_id, item_id, pending_claims[]}`. Claim:
`{operation_id, issue_id, evacuee_id, item_id, claimed_at:ts}` และมี owner ได้มากสุด 1 claim.
Guard ไม่ใช่ receipt history; receipt history มาจาก committed `distribution_issue` ทุก batch.

### 2.28 `distribution_issue_gate` — `distribution_issue_gate:{sha256}`

เก็บ `{batch_id, state:enum(open,sealed), pending_claims[], closing_operation_id?}`. Claim:
`{operation_id, issue_id, claimed_at}`. `open` ห้ามมี `closing_operation_id`; `sealed` ต้องมี
`closing_operation_id` และ `pending_claims` ต้องว่าง. Gate ประสานการรับ issue กับการปิด batch
เท่านั้น ไม่ใช่ยอดแจกหรือ stock truth.

### 2.29 `requisition_ticket` — `requisition_ticket:{ulid}` · **schema_v ต่อประเภท: `food`/`supplies` = 2, `kitchen`/`transfer` = 1** (CR-121, CR-241)

เอกสารตั๋วเบิกจ่ายกลางใน `shelter_{shelter_code}` สำหรับ 4 ประเภท
`kitchen`, `food`, `supplies`, `transfer`. ตั๋วใหม่ใช้ ULID Crockford 26 ตัวและ common envelope
§0; ปริมาณธุรกรรมทุกค่าต้องเป็น `qty_str`.

| Field                                           | ชนิด                                                                                                                                                     | req | หมายเหตุ                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------ |
| `ticket_no`                                     | str                                                                                                                                                      | req | running code สำหรับอ้างอิงหน้างาน เช่น `TKT-KITCHEN-0012`    |
| `requisition_type`                              | enum(`kitchen`,`food`,`supplies`,`transfer`)                                                                                                             | req | ประเภทตั๋ว                                                   |
| `status`                                        | enum(`PENDING_PICK`,`READY_FOR_DISPATCH`,`IN_TRANSIT`,`DISTRIBUTING`,`SHIFT_CLOSED`,`RETURN_PENDING_RECEIPT`,`RETURN_COMPLETED`,`COMPLETED`,`CANCELLED`) | req | สถานะตาม lifecycle 7 ขั้นตอน                                 |
| `meal`                                          | enum(`breakfast`,`lunch`,`dinner`,`snack`)                                                                                                               | opt | มื้อที่เกี่ยวข้องกับตั๋วอาหาร/ครัว                           |
| `service_date`                                  | str `YYYY-MM-DD`                                                                                                                                         | opt* | วันที่แจก ตามวันปฏิทิน Asia/Bangkok — req เมื่อ `requisition_type = food` และ `schema_v ≥ 2`; ห้ามมีในประเภทอื่น (CR-241). ตอนสร้างต้อง ≥ วันนี้ (ไทย); immutable หลังสร้าง. ตั๋ว schema_v 1 ไม่มีฟิลด์นี้ → อ่านวันจาก `thailandCalendarDay(created_at)` (FR-MQW-03 A เดิม) |
| `source_location`                               | str                                                                                                                                                      | req | ต้นทาง เช่น `warehouse:main`                                 |
| `destination_location`                          | str                                                                                                                                                      | req | `kitchen`, `distribution_point:{zone}` หรือ `shelter:{code}` |
| `driver_name` / `license_plate`                 | str / str                                                                                                                                                | opt | ข้อมูลขนส่งเมื่อเป็น transfer (CR-089)                       |
| `requested_by`                                  | str                                                                                                                                                      | req | user ID ผู้เปิดตั๋ว                                          |
| `approved_by` / `dispatched_by` / `received_by` | str / str / str                                                                                                                                          | opt | ผู้ตรวจสอบ, ผู้ปล่อยของ และผู้รับปลายทาง                     |
| `items`                                         | array                                                                                                                                                    | req | อย่างน้อย 1 รายการ; ดูรูปแบบด้านล่าง                         |
| `amendments`                                    | array                                                                                                                                                    | opt | รายการเติมของระหว่างแจก                                      |
| `notes`                                         | str                                                                                                                                                      | opt | หมายเหตุของตั๋ว                                              |

`items[]` = `{item_id:str, item_name:str, category:str?, type_class:enum(CONSUMABLE,DURABLE,EQUIPMENT),
returnable:bool?, requested_qty:qty_str>0, allocated_qty:qty_str>0,
distributed_qty:qty_str≥0?, returned_qty:qty_str≥0?, discrepancy_qty:qty_str≥0?}`.
`items[].item_id` ต้องไม่ซ้ำภายใน `requisition_ticket` เดียว เพราะเป็น logical line identity สำหรับ
allocation, dispatch, amendment และ reconciliation. `category` ใช้ `category_id` เช่น `item_category:ready_meal`; counters ที่เป็น optional เป็น
snapshot เขียนตอน reconcile/ปิดรอบเท่านั้น ไม่เขียนทับตั๋วระหว่างการสแกนหน้างาน.

`amendments[]` = `{amendment_id:ulid, item_id:str, added_qty:qty_str>0, amended_at:ts,
amended_by:str, reason:str?}`; `added_qty` ต้องเพิ่ม `allocated_qty` และสร้าง outbound ledger
delta ที่อ้าง `requisition_ticket:{ulid}`.

**Transition:** `PENDING_PICK → READY_FOR_DISPATCH → IN_TRANSIT → DISTRIBUTING → SHIFT_CLOSED`;
จาก `SHIFT_CLOSED` ไป `COMPLETED` เมื่อแจกหมดและไม่มีของคืน หรือไป `RETURN_PENDING_RECEIPT`
แล้ว `RETURN_COMPLETED` เมื่อมีของคืน. `CANCELLED` ใช้ยกเลิกก่อนจบและเป็น terminal.

**`requisition_type: 'kitchen'` — carve-out:** implement เฉพาะ slice นี้ก่อน (`food`/
`supplies`/`transfer` ยังไม่ implement — ตาม CR-121 เดิมทุกประการเมื่อถึงคิว)

- **Status subset:** ใช้ได้แค่ `PENDING_PICK → READY_FOR_DISPATCH → IN_TRANSIT → COMPLETED`
  (+`CANCELLED` ได้ทุกจุดก่อน `IN_TRANSIT`) — ห้ามใช้ `DISTRIBUTING`/`SHIFT_CLOSED`/
  `RETURN_PENDING_RECEIPT`/`RETURN_COMPLETED` (สงวนไว้เฉพาะ `food`/`supplies`)
- **`meal_plan_id`** (str, req เฉพาะ `kitchen`): FK `meal_plan:{ulid}` — เป็น idempotency/link key;
  เปิดตั๋วซ้ำจากแผนเดิมต้องคืนตั๋วใบเดิม ไม่สร้างซ้ำ
- **`gas_drawdown`** (opt เฉพาะ `kitchen`): `[{cylinder_id:str, qty_kg:qty_str>0}]` — snapshot มาจาก
  `meal_plan.gas_usage` ตอนเปิดตั๋ว; ตัด `gas_ledger` (`reason:'consumption'`) พร้อมกับ `stock_ledger`
  ใน `bulkDocs` เดียวกันตอน dispatch (`READY_FOR_DISPATCH→IN_TRANSIT`) เท่านั้น — เหมือน
  `kitchen_requisition.gas_drawdown` เดิม (§2.6)
- **`allocated_qty` ที่จุดสร้าง:** เอกสารใหม่ทุกบรรทัดเริ่มที่ `'0'` (ขัดกับ `qty_str>0` ทั่วไปด้านบน
  เฉพาะตอนสร้างเท่านั้น) — ตอน transition ไป `READY_FOR_DISPATCH` ทุกบรรทัดต้อง ≥ 0 และต้องมี
  อย่างน้อย 1 บรรทัด > 0; บรรทัดที่เป็น `'0'` หลังอนุมัติหมายถึง "คลังไม่มีให้" และ dispatch ข้าม
  (ไม่ตรวจสต็อก ไม่สร้าง `stock_ledger`) — decision sync 2026-10-21
- **`allocated_qty` เป็นของคลัง:** ระหว่าง `PENDING_PICK` `kitchen_staff` แก้ได้เฉพาะ
  `requested_qty`/เพิ่มบรรทัดใหม่ (`allocated_qty:'0'`) — ห้ามเปลี่ยน `allocated_qty` ของบรรทัดเดิม
- **Role ต่อ edge** (`supply_coordinator` นับเป็น `warehouse_staff` ทุกขั้น — alias ตาม role matrix §1.1): สร้างตั๋ว (`kitchen_staff`) → จัดของระหว่าง `PENDING_PICK` (`warehouse_staff`) →
  `PENDING_PICK→READY_FOR_DISPATCH` อนุมัติ (`warehouse_staff`/`shelter_manager`/`system_admin`;
  update เดียวกันเขียน `allocated_qty` ได้ — decision sync 2026-10-21) →
  `READY_FOR_DISPATCH→IN_TRANSIT` ปล่อยของ (`warehouse_staff`) →
  `IN_TRANSIT→COMPLETED` ครัวยืนยันรับของ (`kitchen_staff`)
- **ยกเลิก (`CANCELLED`):** จาก `PENDING_PICK` — `kitchen_staff`/`warehouse_staff`/`shelter_manager`;
  จาก `READY_FOR_DISPATCH` — `warehouse_staff`/`shelter_manager` (`system_admin` ได้ทุกจุด)
- **สต็อก:** UI ต้องไม่ให้อนุมัติหรือปล่อยของเมื่อ `allocated_qty` ของบรรทัดใดเกินยอดคงเหลือ
  (`stockBalance` ของ `stock_ledger`); dispatch ตรวจซ้ำก่อนเขียนเสมอ
- **ปล่อยของราย lot (CR-178):** ตอน `READY_FOR_DISPATCH→IN_TRANSIT` คลังเลือก lot ต่อบรรทัดที่
  `allocated_qty > 0` (ค่าเริ่มต้นจัดสรรอัตโนมัติตามลำดับ CR-143 §A, ห้าม lot หมดอายุ, ผลรวม lot =
  `allocated_qty`); เขียน `stock_ledger` `reason='requisition'` หนึ่งแถวต่อ lot พร้อม `lot_ref` และ
  `_id` deterministic จาก (ticket, item, lot_ref). lot ไม่เก็บบนตั๋ว — ไม่ bump `schema_v`
- **`kitchen_requisition` เดิม:** หยุดสร้างใหม่หลัง cutover — เอกสารเก่ายังอ่านได้ (deprecated,
  read-only; ดู §2.6) และแสดงรวม (union) กับ `requisition_ticket` ใหม่ในหน้าประวัติ

### 2.30 `distribution_log` — `distribution_log:{ulid}` · **schema_v 3** (CR-121, CR-193, CR-233 A1)

บันทึกการแจกหรือการยืมรายครั้งจาก `requisition_ticket` และรวม use case เดิมของ
`meal_distribution`. เป็น permanent distribution log; การสแกนหน้างานเพิ่มเอกสารใหม่นี้และ
ไม่แก้ `requisition_ticket` เพื่อหลีกเลี่ยง CouchDB conflict. ปริมาณทุกค่าต้องเป็น `qty_str`.

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `ticket_id` | str | req | อ้าง `requisition_ticket:{ulid}` |
| `item_id` | str | req | อ้าง `item_master:{sku\|ulid}` |
| `meal_service_id` / `recipe_id` | str / str | opt | อ้างผลผลิต/สูตรเมื่อเป็นอาหารปรุงสำเร็จ |
| `qty` | qty_str>0 | req | จำนวนที่แจกหรือยืม |
| `recipient_type` | enum(`evacuee`,`volunteer`,`staff`,`outside`) | req | ประเภทผู้รับ · `staff` = เจ้าหน้าที่ที่สแกนบัตร QR staff ([CR-211](../changes/03-C-supply/CR-211-staff-qr-card.md)); additive ไม่ bump `schema_v` แต่ VDU shelter DB ต้อง redeploy (`pnpm redeploy:access`) ก่อน client รุ่นใหม่เขียน `staff` |
| `recipient_id` | str\|null | opt | `evacuee:{ulid}` หรือ `volunteer:{ulid}` ตามประเภท · `staff` ต้องมีและขึ้นต้นด้วย `user:{name}` (ตรวจทั้ง Zod และ VDU) |
| `household_id` | str | opt | ครัวเรือนของผู้รับ |
| `collected_by_recipient_id` | str | opt | ผู้มารับแทน (`evacuee:{ulid}`) เมื่อสมาชิกครัวเรือนรับแทน ([CR-240](../changes/03-C-supply/CR-240-household-meal-pickup.md)) · ใส่ได้เฉพาะ `recipient_type = evacuee` และต้อง ≠ `recipient_id`; ไม่ใส่เมื่อผู้รับมารับเอง; immutable หลังออก log (ตรวจ Zod + VDU); ผู้มารับอยู่ครัวเรือนเดียวกับ `recipient_id` บังคับที่ workflow ไม่ใช่ Zod/VDU; additive ไม่ bump `schema_v` แต่ VDU shelter DB ต้อง redeploy (`pnpm redeploy:access`) |
| `meal` | enum(`breakfast`,`lunch`,`dinner`,`snack`) | opt | มื้อที่ใช้ตรวจโควตา |
| `is_returnable` | bool | req | `true` = ของยืมคืน, `false` = แจกขาด |
| `status` | enum(`fulfilled`,`active`,`partially_returned`,`returned`,`lost`,`waived`,`voided`) | req | ของแจกเริ่ม `fulfilled`; ของยืมเริ่ม `active` |
| `qty_returned` | qty_str≥0 | opt | จำนวนที่รับคืนจริง |
| `condition_on_return` | enum(`READY`,`MAINTENANCE`,`BROKEN`) | opt | สภาพของคืน |
| `clear_reason` | enum(`routine`,`bulk_dropoff`,`waived`,`lost`) | opt | เหตุผลการปิดภาระยืม |
| `bulk_pool_id` | str | opt | **legacy อ่านอย่างเดียว:** pool v1/v2 เดิม (CR-134); v3 ไม่เขียน field นี้ แต่ค่าที่มีอยู่ต้องคงเดิมทุกครั้งที่แก้ (#661 เก็บกวาด) |
| `applied_bulk_entry_ids` | [str] | opt (เฉพาะ schema_v 2) | `bulk_return_entry:{ulid}` ที่ปลดภาระ loan นี้แล้ว (ไม่ซ้ำ) — marker ให้ replay แบบ idempotent; ต้องไม่มีบน schema_v 1. `clear_reason=bulk_dropoff` ต้องมี `bulk_pool_id` (legacy) หรือ `applied_bulk_entry_ids` อย่างใดอย่างหนึ่ง |
| `returned_at` / `returned_by` | ts / str | opt | audit การคืน |
| `is_override` | bool | req | ใช้เมื่ออนุมัติแจกซ้ำ/ข้ามข้อจำกัด |
| `override_reason` | str | opt | เหตุผล override; override เพราะผู้รับมีประวัติแพ้ free text → ขึ้นต้นด้วย `แพ้ (ไม่อยู่ในรายการ): ‹ข้อความ, …› — ` ตามด้วยเหตุผลที่กรอก ([CR-191](../changes/03-C-supply/CR-191-allergen-warning-at-distribution.md) FR-MRM-11, decision sync 2026-10-27) |
| `allergen_conflicts` | [str] | opt | master `allergy` code ที่ผู้รับแพ้และเมนูมี ณ เวลาแจก ([CR-191](../changes/03-C-supply/CR-191-allergen-warning-at-distribution.md)); เขียนเฉพาะเมื่อมีสารชน และต้องมี `is_override: true` + `override_reason`; additive ไม่ bump `schema_v` |
| `recipient_qr_override` | obj | opt (เฉพาะ schema_v 3) | audit การแจกที่เลือกผู้รับด้วย Person QR ที่**หมดอายุ** แล้วเจ้าหน้าที่กด "ยอมรับความเสี่ยงเพื่อแจกจ่าย" ([CR-233](../changes/02-people/CR-233-evacuee-qr-rotate-on-print.md) A1, FR-EQR-44..50): `{ issued_at: ts\|null, current_printed_at: ts, overridden_by: str, overridden_at: ts }` · `issued_at` = `null` เมื่อ QR ออกก่อนเปลี่ยนระบบ · ไม่มีชื่อ/ข้อมูลส่วนบุคคล · ใช้ได้เฉพาะ `recipient_type = evacuee` · เขียนครั้งเดียวตอนสร้าง log แก้/ลบภายหลังไม่ได้ · QR invalid ไม่มีทาง override |
| `is_expired_warning` | bool | opt | `true` เมื่ออาหารเกิน 4 ชั่วโมง (soft-warning audit) |
| `distributed_at` / `distributed_by` | ts / str | req | เวลาและผู้บันทึกการแจก |
| `voided_at` / `voided_by` | ts\|null / str\|null | opt | ยกเลิกโดยไม่ลบเอกสาร |
| `notes` | str | opt | หมายเหตุ |

**Index / View:** Mango `(type, distributed_at)` (#1300), `(type, recipient_id, status)` (#1646) และ `(type, ticket_id, distributed_at)` — อ่านประวัติการแจกของตั๋วทีละหน้าด้วย `_find` + `bookmark` เรียง `distributed_at` desc · view `_design/app` `distribution_log_by_ticket` (`_count`) ให้ตัวเลขของแผง และ `distribution_log_by_ticket_item` (log ที่ไม่ voided: key `[ticket_id, item_id]`, value `qty × 10^4` เป็นจำนวนเต็ม, `_sum`) ให้ยอดแจกต่อรายการของการ์ดแจก (CR-281 ส่วน A, #1549)

**Invariants:** `is_returnable=false` ต้องจบเป็น `fulfilled` หรือ `voided`; `is_returnable=true`
ต้องใช้สถานะการคืน/การสูญหายตาม lifecycle. การคืนของยืมลง `stock_ledger` เพียงครั้งเดียว
เมื่อรับของจริงที่เคาน์เตอร์หรือรับกองรวม (`reason='receive'`); การ clear ที่ checkout ไม่เขียน
ledger ซ้ำ. การ void ทำได้เฉพาะ issuance ที่ยังไม่เริ่มคืนหรือ clear (`fulfilled` หรือ `active` ที่ไม่มี
`qty_returned>0`, return audit, `clear_reason`, `bulk_pool_id`, หรือ `applied_bulk_entry_ids` ที่ไม่ว่าง); ห้ามใช้ void ลบประวัติ loan ที่
ได้รับคืน, clear, lost, waived หรือ bulk drop-off แล้ว. `bulk_pool_id` (legacy) จำกัดการ clear ตาม
`unclaimed_quota` ของกองรวม v1/v2 นั้น.

**schema_v 3 (CR-233 A1):** เพิ่ม `recipient_qr_override`. VDU รับ schema_v 1, 2 หรือ 3 ตอนสร้าง;
`schema_v 3` เขียนเฉพาะตอนสร้าง log ที่มี `recipient_qr_override` (log อื่นยังเขียน v2) ตอนแก้ `schema_v` คงเดิม
หรือ 1 → 2 เท่านั้น (ไม่มี 2 → 3 ภายหลัง และห้าม downgrade). `applied_bulk_entry_ids` ใช้ได้กับ v2 และ v3;
path bulk v3 ต้องคง `schema_v 3` ของ doc ที่เป็น v3. `recipient_qr_override` ต้องไม่เปลี่ยน/หายหลังสร้าง
(Zod และ VDU). ไม่ backfill. **Deploy:** redeploy `_design/access` ของทุก `shelter_*` (`pnpm redeploy:access`)
ก่อน client รุ่นใหม่เขียน v3.

**schema_v 2 (CR-193, #658):** เพิ่ม `applied_bulk_entry_ids`. VDU รับ schema_v 1 หรือ 2 ตอนสร้างและแก้;
ตอนแก้ `schema_v` คงเดิมหรือ 1 → 2 ได้ ห้าม 2 → 1. เอกสาร v1 ยังใช้ได้ต่อไป — **upgrade แบบ lazy เป็น v2 ตอน path bulk v3 เขียน
`applied_bulk_entry_ids` ครั้งแรก; ไม่มี backfill.** การสร้าง log ใหม่เขียน schema_v 2.

path bulk v3 (ฝั่ง loan ของ entry; เขียน entry ก่อน แล้วค่อยแก้ log; ไม่เขียน `bulk_pool_id` และคง `bulk_pool_id` เดิมไว้):

| Path | เงื่อนไข | ผลต่อ log |
| --- | --- | --- |
| apply (entry ปลดภาระ) | status เดิม `active`/`partially_returned`; `clear_reason='bulk_dropoff'` | `applied_bulk_entry_ids` = เดิม + id ใหม่ **ตัวเดียว**; `qty_returned` เพิ่มขึ้นจริง (จำนวนเต็ม) และ ≤ `qty`; status ใหม่ = `returned` เมื่อ `qty_returned = qty` ไม่เช่นนั้น `partially_returned`; `returned_at`/`returned_by` (= ผู้เขียน) |
| revert (void entry เปิด loan กลับ) | status เดิม `partially_returned`/`returned` และ `applied_bulk_entry_ids` เดิมมี id ที่ถอด | `applied_bulk_entry_ids` = เดิม − id **ตัวเดียว**; `qty_returned` ลดลงจริง (≥ 0); status ใหม่ = `active` เมื่อ `qty_returned = 0` ไม่เช่นนั้น `partially_returned`; `clear_reason` คง `bulk_dropoff`; `returned_at`/`returned_by` (= ผู้เขียน) อัปเดต |

Role ของทั้งสอง path: `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `distribution_staff`. path bulk แบบ legacy
(`returned` + `bulk_pool_id` โดย `distribution_staff`/`shelter_manager` ที่ด่านจ่าย) และกติกา `distribution_log` อื่นไม่เปลี่ยน; `applied_bulk_entry_ids`
ต้องไม่เปลี่ยนในทุก transition ที่ไม่ใช่ path ข้างต้น. apply/revert ซ้ำด้วย id เดิมต้องเป็น no-op ฝั่ง domain (idempotent).

**View:** `_design/app` `distribution_log_by_item_recipient` (CR-281 ส่วน B, #1550) — emit เฉพาะ log ที่ `status ≠ voided`: key `[item_id, recipient_id | null]`, value `[qty × 10^4 เป็นจำนวนเต็ม, 1]`, reduce `_sum` · `group_level=1` = ยอดรวมต่อสินค้า · `keys` + `group=true` = ผู้รับที่ระบุ · ไม่ emit field อื่นของเอกสาร

### 2.31 `bulk_return_pool` — `bulk_return_pool:{ulid}` · **schema_v 3** (CR-121, CR-134, CR-193)

> **schema_v 3** (CR-193, 2026-10-22, #658) — shape ใหม่: pool เป็น header กองรวม
> (`name`, `status OPEN|SUBMITTED|RECEIVED|CANCELLED`, `lock?`, snapshot ตอน submit, ผลตรวจรับตอน receive); ของที่รับคืนบันทึกเป็น
> `bulk_return_entry` (§2.31.1), การย้ายเป็น `bulk_return_entry_move` (§2.31.2) และการยกเลิก entry เป็น `bulk_return_entry_void` (§2.31.3)
> แบบ append-only; ไม่มี aggregate quota/`claim_ids`/`return_ticket_id`. **v3 ยังไม่ปล่อย** — shape ของ pool/entry/move
> เปลี่ยนก่อนปล่อยครั้งแรก จึงไม่ bump `schema_v` (pool 3, entry 1, move 1).
> **schema_v 1 / 2 — frozen** ตอน deploy: อ่านได้อย่างเดียว VDU ปฏิเสธทุก update และการสร้างใหม่; **ไม่ migrate**; ลบใน #661 (cleanup).
> ผลคือ flow เดิม (สร้าง pool v2 / claim quota ตาม CR-134) ใช้ไม่ได้หลัง deploy — #658/#659/#660 จึง merge และ redeploy พร้อมกัน.
> ห้ามลด `schema_v` ของ pool v3.

เอกสารกองรวมตอนรับของคืน ใน `shelter_{shelter_code}` — เปิดกองไว้ก่อน (ยังไม่รู้ยอด/รายการ) แล้วบันทึกของที่รับคืนเป็น entry
เข้ากอง ผูก loan ที่ปิด/ลดยอดผ่าน `loan_refs[]` แล้ว submit ให้คลังตรวจรับที่กองนั้นเอง (ไม่มีตั๋วคืนแยก) ผลตรวจรับ
(ยอดรับจริง / ส่วนต่าง / เหตุผล) เก็บบน pool.
การสร้าง pool และ entry **ไม่เขียน `stock_ledger`** และ submit ก็ไม่เขียน — เขียนตอน `SUBMITTED → RECEIVED` ด้วยยอดรับจริง (#660; ดู "Receive และ `stock_ledger`" ท้ายหัวข้อนี้).

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `name` | str (trim, 1–80 ตัวอักษร) | req | ชื่อกอง. **ไม่ซ้ำในกลุ่ม pool `OPEN` ของศูนย์ — advisory** (UI ตรวจตอนสร้าง/เปลี่ยนชื่อ; เทียบแบบ normalize NFC, trim, ยุบช่องว่าง, ตัวพิมพ์เล็ก; DB บังคับไม่ได้) |
| `location_storage_point_id` / `location_storage_zone` | str / str (trim, ≤100) | opt (คู่: มีทั้งคู่หรือไม่มีทั้งคู่) | จุดเก็บของกอง: `location_storage_point_id` = `shelter.common_areas.sub_storage[].id` (CR-139), `location_storage_zone` = ชื่อ point ณ เวลาบันทึก (snapshot แบบ `stock_ledger.lot` v5). แทน `location` free text ที่ถูกถอด. แก้ได้ตอน `OPEN` เท่านั้น และ frozen ตั้งแต่การเขียน transition ที่ออกจาก `OPEN` |
| `status` | enum(`OPEN`,`SUBMITTED`,`RECEIVED`,`CANCELLED`) | req | สร้างเป็น `OPEN`; transition forward-only: `OPEN → SUBMITTED`, `SUBMITTED → RECEIVED`, `OPEN → CANCELLED`; อย่างอื่นปฏิเสธ (รวม `SUBMITTED → OPEN`, `SUBMITTED → CANCELLED`, และทุกการออกจาก `RECEIVED`/`CANCELLED`) |
| `lock` | object\|null | opt | `{ op: 'SUBMIT'\|'CANCEL', op_id: ULID, locked_at: ts, locked_by: str }`; ตั้งได้เฉพาะตอน `OPEN`; ต้องเป็น `null`/ไม่มี เมื่อสถานะอื่น. `locked_by` ต้องเป็นผู้เขียน |
| `items_summary` | [{`item_id`: str, `qty`: qty_str>0}] | req เมื่อ `SUBMITTED`/`RECEIVED`; ไม่มีตอน `OPEN`/`CANCELLED` | snapshot ยอดต่อ `item_id` ตอน submit — **ต้องไม่ว่าง**, `item_id` ไม่ซ้ำ; immutable เมื่อเขียนแล้ว |
| `entry_ids` | [str] | req เมื่อ `SUBMITTED`/`RECEIVED`; ไม่มีตอน `OPEN`/`CANCELLED` | snapshot `bulk_return_entry:{ulid}` ที่อยู่ในกองและยังไม่ถูก void ตอน submit — **ต้องไม่ว่าง ไม่ซ้ำ**; ใช้เป็น fence ตรวจ entry ที่มาช้า; immutable |
| `submitted_at` / `submitted_by` | ts / str | req เมื่อ `SUBMITTED`/`RECEIVED`; ไม่มีตอน `OPEN`/`CANCELLED` | `submitted_by` ต้องเป็นผู้เขียน; immutable เมื่อเขียนแล้ว |
| `cancelled_at` / `cancelled_by` | ts / str | req เมื่อ `CANCELLED`; ไม่มีสถานะอื่น | `cancelled_by` ต้องเป็นผู้เขียน. pool ที่ยกเลิกต้องไม่มี `items_summary`/`entry_ids`/audit ของ submit/ผลรับ/`lock` |
| `received_at` / `received_by` | ts / str | req เมื่อ `RECEIVED`; ไม่มีสถานะอื่น | เขียนครั้งเดียว immutable; `received_by` ต้องเป็นผู้เขียน |
| `received_storage_point_id` / `received_storage_zone` | str / str | opt (คู่ เหมือน `location_*`) | จุดเก็บที่เลือกตอนรับ (`received_storage_zone` = ชื่อ point ณ เวลาบันทึก) — แถว `stock_ledger` ของ #660 ลงที่จุดนี้. ศูนย์ที่มี storage point: UI บังคับเลือก (แบบรับของเข้าคลัง CR-139); ไม่มี → ไม่ใส่คู่นี้ = "คลังหลัก". เป็นกติกาฝั่ง UI — workflow/VDU รับกรณีไม่มีคู่ได้ |
| `received_items` | [{`item_id`, `expected_qty`, `received_qty`, `discrepancy_reason?`, `discrepancy_note?`}] | req เมื่อ `RECEIVED`; ไม่มีสถานะอื่น | ผลตรวจรับ **หนึ่งแถวต่อ `item_id` ใน `items_summary` พอดี** (ไม่ขาด ไม่เกิน ไม่ซ้ำ). `expected_qty` (qty_str>0) ต้องเท่ายอดใน `items_summary`; `received_qty` (จำนวนเต็ม ≥0) ≤ `expected_qty`. ถ้า `received_qty = expected_qty` ห้ามมี `discrepancy_reason`/`discrepancy_note`; ถ้า `<` ต้องมี `discrepancy_reason` ∈ `damaged`\|`missing`\|`miscount`\|`other` และ `discrepancy_note` (non-empty) บังคับเมื่อเป็น `other` (ใส่ได้ถ้าเหตุผลอื่น) |
| `notes` | str | opt | หมายเหตุ |

ไม่มี field: `item_id`, `stock_ledger_id`, `total_received_qty`, `claimed_qty`, `unclaimed_quota`, `claim_ids`, `ticket_id`, `shift_id`,
`closed_at/by` (ของ v2), `return_ticket_id`, `location` (free text เดิมของ draft). envelope: `shelter_code`, `created_at`, `created_by`, `updated_at`, `_rev`.

**Invariants:**

1. **Immutable หลังสร้าง:** `_id`, `type`, `schema_v`, `shelter_code`, `created_at`, `created_by`. `name`/`location_*` แก้ได้ตอน `OPEN` เท่านั้น และ
   frozen ตั้งแต่ pool ออกจาก `OPEN` (`SUBMITTED`/`CANCELLED`/`RECEIVED`) รวมถึงการเขียน transition เอง; `notes` แก้ได้ทุก status;
   ทุก field ที่เขียนตอน/หลัง freeze (snapshot, `cancelled_*`, `received_*`) immutable
2. **เพิ่ม entry / ย้าย / void entry ได้เฉพาะเมื่อ pool `OPEN` และไม่มี `lock`** (`canAppendToPool`, `canVoidEntry`) — advisory (VDU อ่านเอกสารอื่นไม่ได้).
   **entry ที่อยู่ใน `entry_ids` ของ pool ที่ไม่ใช่ `OPEN` ถูกตรึงกับ pool นั้นถาวร** (CR-193 ข้อ 33): void / move doc ที่เขียนภายหลัง (จาก race หรือ writer นอกแอป)
   ไม่มีผลตอนอ่านและถูกแจ้งเป็น snapshot conflict (ดู "Lock protocol" ข้อ 5)
3. **Role:** ทุกการเขียน pool (สร้าง, แก้ `name`/`location_*`/`notes`, ตั้ง/ล้าง lock, `OPEN → SUBMITTED`, `SUBMITTED → RECEIVED`, `OPEN → CANCELLED`) ทำได้เฉพาะ
   `warehouse_staff`, `supply_coordinator`, `shelter_manager` (ตัวช่วย role ของ VDU ให้ `system_admin` ทุกความสามารถอยู่แล้ว ไม่มี special case เพิ่ม — รอ project owner ยืนยัน);
   เขียน entry/move/void เพิ่ม `distribution_staff`. `created_by`/`submitted_by`/`received_by`/`cancelled_by`/`lock.locked_by` ต้องตรงผู้เขียนเมื่อเขียนใหม่
4. **Submit (`OPEN → SUBMITTED`):** เขียน `items_summary` + `entry_ids` + `submitted_at/by` และล้าง `lock` ใน update เดียว. **pool ว่างเปล่า submit ไม่ได้** —
   VDU ปฏิเสธ `items_summary` หรือ `entry_ids` ว่าง; ถ้าไม่ต้องการกองให้ยกเลิก. ลำดับใน workflow (#660): ตั้ง lock `SUBMIT` ผ่าน CAS ก่อน
   (lock `SUBMIT` ของ op เดียวกัน = replay, lock ของ op อื่น = ชน) → fold entry/move/void เป็น `items_summary` ต่อ `item_id` + `entry_ids` →
   ถ้าจำนวน entry สุทธิเป็น 0 ให้ปล่อย lock แล้วปฏิเสธ (แจ้งผู้ใช้ให้ยกเลิกกองแทน); pool ที่ `SUBMITTED` อยู่แล้วคืนค่าเดิม. submit **ไม่เขียน `stock_ledger`**.
   entry ที่เข้ามาหลังตั้ง lock และไม่อยู่ใน snapshot (ตัดสินจากสถานะสุดท้ายของ pool — CR-193 ข้อ 32) — เป็น "ค้าง" ต้องย้ายไป pool `OPEN` อื่น
5. **Cancel (`OPEN → CANCELLED`):** เขียน `cancelled_at/by` ไม่ลบเอกสาร (VDU ยังห้ามลบ pool ทุกกรณี). **"ยกเลิกได้เฉพาะเมื่อกองว่าง" เป็น advisory ระดับ
   domain/application** (VDU นับ entry ไม่ได้): `isPoolEmpty` (fold จาก entry/move/void) + fence `lock.op='CANCEL'` ใน workflow #659. หน้ารายการกองซ่อน `CANCELLED` โดยปริยาย
6. **Receive (`SUBMITTED → RECEIVED`):** เขียน `received_*` ครั้งเดียว; VDU ตรวจ `received_items` ทั้งหมดได้เพราะ `items_summary` อยู่เอกสารเดียวกัน.
   role `warehouse_staff`/`supply_coordinator`/`shelter_manager`; แถว `received_items` หนึ่งแถวต่อ item ใน `items_summary`, `received_qty` จำนวนเต็ม 0..`expected_qty`,
   เหตุผลส่วนต่างใส่เฉพาะแถวที่ยอดไม่ตรง (`other` ต้องมี note) — รายละเอียดการเขียน `stock_ledger` ดู "Receive และ `stock_ledger`" ด้านล่าง
7. **ยอดต่อ item** คำนวณจาก entry + move + void (§2.31.2 view `bulk_return_pool_item_totals`) ไม่เก็บเป็น counter บน pool

**ตารางบังคับ — VDU กับ advisory:**

| กติกา | VDU | Advisory (domain/application) |
| --- | --- | --- |
| transition forward-only, role, ผู้เขียน, ความสมบูรณ์ของ snapshot/ผลรับ, submit ไม่ว่าง, `name` 1–80 | บังคับ | — |
| ยกเลิกได้เฉพาะเมื่อกองว่าง | ไม่ได้ | `isPoolEmpty` + lock `CANCEL` |
| void entry ได้เฉพาะตอน pool `OPEN` และ `pool_id` ของ void = pool ปัจจุบันของ entry | ไม่ได้ | `canVoidEntry` + fold ตรวจสอดคล้อง |
| entry ที่ void แล้วย้ายไม่ได้ | ไม่ได้ | fold / `canMoveEntry` |
| `name` ไม่ซ้ำในกลุ่ม pool `OPEN` | ไม่ได้ | `isPoolNameTakenAmongOpen` (UI) |
| entry ที่มาช้า (ไม่อยู่ใน `entry_ids` ของ pool ที่ไม่ใช่ `OPEN`) | ไม่ได้ | `findLateEntries` / `isLateEntry` |
| fence รอ `lock` แล้วตัดสินจากสถานะสุดท้ายของ pool (CR-193 ข้อ 32) | ไม่ได้ | `settlePoolFence` |
| void / move ของ entry ที่ snapshot นับไว้ไม่มีผล ไม่ว่าเกิดจาก race หรือ writer นอกแอป (ข้อ 33) | ไม่ได้ (อ่าน pool ไม่ได้) | `buildSnapshotPins` + fence pool ต้นทาง |
| ซ่อมยอดยืมที่ไม่ถูกตัดของ pool ที่ส่งแล้ว (ข้อ 34) | ไม่ได้ | `findMissedLoanRefs` + `applyMissedBulkReturnLoanRefs` |

**Lock protocol (advisory):**

1. ผู้จะ submit/cancel ตั้ง `lock` (`op` = `SUBMIT` หรือ `CANCEL`) ผ่าน CAS (`_rev`) บน pool — แพ้ CAS = มีผู้อื่นถือ lock
2. อ่าน view `bulk_return_pool_item_totals` (group_level 1 = จำนวน entry / ว่าง, 2 = ต่อ item)
3. snapshot → submit: เขียน `items_summary` + `entry_ids` + `status='SUBMITTED'` + ล้าง `lock`; cancel: ตรวจว่างแล้วเขียน `status='CANCELLED'` + `cancelled_*` + ล้าง `lock`
4. ผู้เขียน entry/move/void ต้องตรวจ `canAppendToPool` ก่อนเขียน และ **อ่าน pool ซ้ำหลังเขียน ก่อนอัปเดต loan** (`settlePoolFence`, แบบ `fenceReturnReservation`) —
   ถ้า pool มี `lock` ให้อ่านซ้ำแบบ backoff (50 → 100 → 200 → 400 → 800 → 1000 ms แล้วซ้ำ 1000 ms) รวมไม่เกิน 8 วินาที แล้วตัดสินจากสถานะสุดท้าย (CR-193 ข้อ 32):
   - pool `OPEN` และไม่มี `lock` → ตัด loan ตาม `loan_refs` ตามปกติ
   - pool ปิดแล้ว (`SUBMITTED`/`RECEIVED`) และ `entry_ids` มี entry นี้ → นับในกองแล้ว ไม่ใช่รายการค้าง ตัด loan ตามปกติ (idempotent ผ่าน `applied_bulk_entry_ids`)
   - pool ปิดแล้ว (หรือไม่พบ / `CANCELLED`) และ `entry_ids` ไม่มี entry นี้ → "ค้าง" ไม่แตะ loan; ให้ย้ายไป pool `OPEN` อื่น (move ปกติ — move จะตัด loan ตาม `loan_refs` ให้ถ้า pool ปลายทางยัง `OPEN` และไม่มี `lock`, §2.31.2)
   - `lock` ไม่หายภายใน 8 วินาที → error ให้ลองใหม่ (`BulkReturnPoolLockTimeoutError`) entry ที่เขียนแล้วคงอยู่ ลองซ้ำด้วย operation ULID เดิมได้
5. **entry ถูกตรึงกับ pool ที่ snapshot นับไว้ (ข้อ 33):** entry id ใน `entry_ids` ของ pool ที่ไม่ใช่ `OPEN` เป็นของ pool นั้นถาวร (ถ้าอยู่ในสอง pool ยึดตัวที่ `submitted_at` เก่าสุด —
   `buildSnapshotPins`); void / move ที่ลงหลังจากนั้นไม่มีผลตอน fold (ไม่เปิด loan กลับ ไม่ย้าย ไม่นับที่ pool ปลายทาง) และถูกแจ้งเป็น snapshot conflict (`findSnapshotConflicts`,
   `snapshot_conflict: true` ในผลของ void/move) ให้ staff ตรวจของจริงกับคลัง. void / move เขียนอ่าน pool ต้นทางซ้ำด้วย fence ข้อ 4 ก่อนทำต่อ; ทางเขียนที่อ่าน pool ที่ event อ้างถึงไม่ได้ต้องหยุด
6. **ซ่อมยอดยืมที่ไม่ถูกตัด (ข้อ 34):** ถ้า fence หมดเวลาหลังเขียน entry แล้ว pool ถูกส่งโดยนับ entry ไว้ แต่ `loan_refs` ไม่เคยถูกตัด — ผู้ที่เขียน entry ได้
   (`warehouse_staff`, `supply_coordinator`, `shelter_manager`, `distribution_staff`) ใช้ `applyMissedBulkReturnLoanRefs({ entry_id, pool_id })` ตัดเฉพาะ `loan_refs` ที่วางไว้ของ entry นั้น
   (ไม่จัดสรรใหม่; กติกาข้าม ref ตามข้อ 15; idempotent ผ่าน `applied_bulk_entry_ids`) ทำได้เฉพาะ pool `SUBMITTED`/`RECEIVED` ที่ `entry_ids` มี entry นั้น;
   `listBulkReturnPoolMissedLoanRefs` / `findMissedLoanRefs` หา ref ที่ loan ยังรับได้แต่ยังไม่ถูก apply. ช่องแข่งอื่นที่เหลือตรวจพบภายหลังได้จาก snapshot `entry_ids` และส่วนต่างตอนตรวจรับ

**Receive และ `stock_ledger` (#660):**

1. **ลำดับเขียน:** CAS pool เป็น `RECEIVED` ให้สำเร็จ**ก่อน** (จุด serialize เดียว) แล้วจึง derive แถว `stock_ledger` จาก `received_items` ที่ commit แล้วเท่านั้น
2. **Replay:** รับซ้ำด้วยข้อมูลเดิม (หรือ retry หลังล้มระหว่างสองขั้น) = ตรวจซ้ำและสร้างแถว ledger ที่ขาดอยู่; pool ที่ `RECEIVED` แล้วแต่ข้อมูลรับต่างจากเดิมถูกปฏิเสธ
3. **แถว `stock_ledger`:** หนึ่งแถวต่อ item ที่ `received_qty > 0` (item ที่รับ 0 ไม่มีแถว); `reason: 'receive'`, `ref_id: bulk_return_pool:{ulid}`,
   `qty` = `received_qty`, `occurred_at` = `received_at` ของ pool, `lot` = `{ note: 'bulk_return_pool', storage_point_id?, storage_zone? }`
   (field จุดเก็บของ lot v5 มาจาก `received_storage_*`), `lot_ref` = `_id` ของแถวเอง (lot ขาเข้าใหม่)
4. **`_id` deterministic:** `stock_ledger:` + 26 ตัวอักษร Crockford base32 จาก SHA-256 ของ `bulk_return_receive:{poolId}:{itemId}`
   (`deriveDeterministicLedgerId('bulk_return_receive', poolId, itemId)`)
5. **Put-if-absent:** แถวเดิมที่เหมือนกันทุกประการ = replay; แถวเดิมที่ขัดแย้ง = integrity error (fail closed)
6. VDU ของ `stock_ledger` รับแถวนี้จาก `warehouse_staff`/`supply_coordinator`/`shelter_manager` อยู่แล้ว (`distribution_staff` ไม่ได้ — ข้อยกเว้นของ role นี้ใช้เฉพาะ `ref_id` แบบ `distribution_log`; `donation_staff` (CR-227) ก็ไม่ได้ — VDU เปิดให้ role นี้เขียน `stock_ledger` เฉพาะ `reason: 'donation'` และ `qty > 0` ในศูนย์ตน, `reason` อื่นทั้งหมดรวม `receive` ถูกปฏิเสธ) — ไม่แก้ VDU ของ path นี้

**Legacy schema_v 1 / 2 (frozen — อ่านอย่างเดียว, ลบใน #661):** fields `item_id`, `stock_ledger_id`, `ticket_id?`, `shift_id?`,
`total_received_qty`, `claimed_qty`, `unclaimed_quota`, `claim_ids` (v2 เท่านั้น; CR-134), `status` (`ACTIVE`|`EXHAUSTED`|`CLOSED`),
`closed_at/by?`, `notes?` — เป็นโควตา aggregate ต่อ item ที่ตัดผ่าน `bulk_return_claim` (§2.32). ไม่มี migration และไม่มี lazy upgrade v1 → v2 ต่อไป.

#### 2.31.1 `bulk_return_entry` — `bulk_return_entry:{ulid}` · **schema_v 1** · append-only

บันทึกการรับของคืนเข้ากองหนึ่งครั้ง. `{ulid}` = ULID ของ operation ของผู้เรียก (deterministic → สร้างซ้ำแล้วชน 409 = idempotent).
**ไม่แก้ ไม่ลบ** (VDU: มี `oldDoc` → ปฏิเสธ; `_deleted` → ปฏิเสธ). การย้ายกองทำผ่าน move doc (§2.31.2) ไม่แก้ entry.

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `pool_id` | str | req | `bulk_return_pool:{ulid}` — pool ที่ entry **ถูกบันทึกเข้าครั้งแรก** (pool ปัจจุบัน = fold ด้วย move) |
| `item_id` | str | req | อ้าง `item_master:{sku\|ulid}`; รับเฉพาะ item ที่ catalog `returnable === true` (ไม่ดู `type_class`, ไม่ปฏิเสธ `deactivated`) — predicate `isBulkReturnEligibleItem`; ปฏิเสธตอนเขียนใน workflow เพิ่ม entry ของ #659 (VDU ไม่บังคับ; ดู CR-193 Amends) |
| `qty` | qty_str>0 | req | `positiveWholeQtySchema` เดียวกับ food-supplies — จำนวนเต็มบวกเท่านั้น (ยืนยันตามแบบแผนเดิม — CR-193 Amends) |
| `returner_type` | enum(`evacuee`,`volunteer`,`unspecified`) | req | ประเภทผู้คืน (แบบ `recipient_type`) |
| `returner_id` | str\|null | req | `evacuee` → ขึ้นต้น `evacuee:`; `volunteer` → ขึ้นต้น `volunteer:`; `unspecified` → ต้องเป็น `null` (เขียน `null` ไว้ชัดเจน) และ `loan_refs` ต้องว่าง |
| `loan_refs` | [{`distribution_log_id`: str, `qty`: qty_str>0}] | req (ว่างได้) | loan ที่ปิด/ลดยอดจากการคืนนี้; `distribution_log_id` = `distribution_log:{ulid}` ไม่ซ้ำใน array |
| `recorded_at` / `recorded_by` | ts / str | req | เวลาและผู้บันทึก (ใช้ `created_at`/`created_by` ของ envelope หากเป็นค่าเดียวกัน) |
| `notes` | str | opt | หมายเหตุ |

**Invariants:** `sum(loan_refs.qty) ≤ qty` (ผูก loan เกินของที่รับไม่ได้; ส่วนที่ไม่ผูก loan ได้); ผู้คืนที่ไม่มี loan ค้างบันทึกได้
(`loan_refs` ว่าง — UI เตือน); ไม่เก็บ `condition_on_return` (ของเสียหายบันทึกเป็นเหตุผลส่วนต่างตอนตรวจรับ §2.31);
void entry ทำด้วย event doc แยก (§2.31.3) ไม่แก้ entry.
Role เขียน: `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `distribution_staff`; `created_by` ต้องเป็นผู้เขียน.
ลำดับเขียนของ workflow (#659): **entry ก่อน แล้วค่อย `distribution_log`** โดยใช้ marker `applied_bulk_entry_ids` ฝั่ง loan (§2.30) ทำให้ replay ซ้ำไม่นับซ้ำ.

#### 2.31.2 `bulk_return_entry_move` — `bulk_return_entry_move:{entryUlid}:{seq}` · **schema_v 1** · append-only

เหตุการณ์ย้าย entry ทั้งก้อนระหว่าง pool (ย้ายบางส่วนของ qty ไม่รองรับ).
หลังเขียน move doc workflow อ่าน pool ปลายทางซ้ำ: ถ้ายัง `OPEN` และไม่มี `lock` (หลังรอ `lock` หายและตัดสินจากสถานะสุดท้ายตาม §2.31 "Lock protocol" ข้อ 4) ให้ apply `loan_refs` ของ entry ที่ยังไม่อยู่ใน `applied_bulk_entry_ids`
ของ loan ลง `distribution_log` (idempotent — ref ที่ apply แล้วเป็น no-op; loan ที่ปิด/ไม่พบ หรือยอดค้าง < `ref.qty` ข้าม ref นั้นตาม CR-193 ข้อ 15);
ถ้า pool ปลายทางไม่รับต่อแล้ว ให้รายงานว่ามาช้าและไม่แตะ `distribution_log`; ก่อนนั้นอ่าน pool **ต้นทาง**ซ้ำ — ถ้า snapshot ของ pool ต้นทางนับ entry นี้ไว้แล้ว การย้ายไม่มีผล (ไม่แตะ pool ปลายทางและ loan, `snapshot_conflict`; ข้อ 33).
`{entryUlid}` = ULID ของ `bulk_return_entry`, `{seq}` = ลำดับการย้ายของ entry นั้น เริ่ม 1 และ zero-pad 4 หลัก (`0001`) ให้เรียงตาม `_id`.
`_id` deterministic: คำสั่งย้ายครั้งที่ n ของ entry เดียวกันสองคำสั่งพร้อมกันเขียน `_id` เดียวกัน → **ตัวที่สองชน 409 ไม่นับซ้ำ**.
**ไม่แก้ ไม่ลบ** (VDU).

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `entry_id` | str | req | `bulk_return_entry:{ulid}` — ต้องตรงกับ `{entryUlid}` ใน `_id` |
| `seq` | int ≥1 | req | ต้องตรงกับ `{seq}` ใน `_id` |
| `from_pool_id` / `to_pool_id` | str / str | req | `bulk_return_pool:{ulid}`; ต้องต่างกัน |
| `item_id` / `qty` | str / qty_str>0 | req | คัดลอกจาก entry (whole-entry move) เพื่อให้ view `_sum` ทำงาน |
| `moved_at` / `moved_by` | ts / str | req | เวลาและผู้ย้าย (ใช้ `created_at`/`created_by` ของ envelope หากเป็นค่าเดียวกัน) |
| `notes` | str | opt | หมายเหตุ |

**Invariants / enforcement boundary:** VDU ตรวจเฉพาะ id/field ภายในเอกสาร (`entry_id`/`seq` ตรง `_id`, from ≠ to, append-only).
**VDU ตรวจไม่ได้** ว่า `from_pool_id` = pool ปัจจุบันของ entry หรือ pool ต้นทาง/ปลายทางยัง `OPEN` — ตรวจที่ domain/workflow โดย fold
(`resolveEntryPool`: seq ต่อเนื่องจาก 1, `moves[0].from_pool_id = entry.pool_id`, `moves[n].from_pool_id = moves[n-1].to_pool_id`,
`item_id`/`qty` ตรง entry) + advisory `canAppendToPool`. Role เขียน: เหมือน entry (`warehouse_staff`, `supply_coordinator`,
`shelter_manager`, `distribution_staff`) และ `created_by` ต้องเป็นผู้เขียน. **entry ที่ถูก void แล้วย้ายไม่ได้** — ตรวจที่ domain/fold (VDU อ่าน void doc ไม่ได้).

#### 2.31.3 `bulk_return_entry_void` — `bulk_return_entry_void:{entryUlid}` · **schema_v 1** · append-only

เหตุการณ์ยกเลิก entry รายการเดียว (void) — ใช้เมื่อบันทึกผิด; เขียนได้เฉพาะตอน pool ปัจจุบันของ entry เป็น `OPEN`.
`_id` deterministic ต่อ entry → entry หนึ่ง void ได้ครั้งเดียว (ครั้งที่สองชน 409). **ไม่แก้ ไม่ลบ** (VDU). ผู้ void/เวลา = `created_by`/`created_at` ของ envelope.

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `entry_id` | str | req | `bulk_return_entry:{ulid}` — ต้องตรงกับ `{entryUlid}` ใน `_id` |
| `pool_id` | str | req | `bulk_return_pool:{ulid}` — pool ที่ entry อยู่ ณ เวลา void |
| `item_id` / `qty` | str / qty_str>0 | req | คัดลอกจาก entry เพื่อให้ view `_sum` หักยอดได้โดยไม่ต้อง join |
| `notes` | str | opt | เหตุผล/หมายเหตุ |

**ผลฝั่ง loan:** void **เปิด loan กลับ** — application (#659) ทำ path revert ของ `distribution_log` (§2.30) ต่อทุก `loan_refs` ของ entry
(ลด `qty_returned`, ถอด id ออกจาก `applied_bulk_entry_ids`). Role เขียน: `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `distribution_staff`.
**VDU ตรวจเฉพาะภายในเอกสาร** (`entry_id` ตรง `_id`, append-only, role, `created_by`); "เฉพาะตอน pool `OPEN`" และ "`pool_id` = pool ปัจจุบันของ entry" เป็น advisory; void ที่ลงหลัง entry ถูกนับใน `entry_ids` ของ pool ที่ส่งแล้วไม่มีผล ไม่เปิด loan กลับ (ข้อ 33);
(`canVoidEntry` + fold: void ซ้ำ, `item_id`/`qty` ไม่ตรง entry, `pool_id` ไม่ตรง pool ที่ fold ได้ — ซึ่งดักการย้ายหลัง void ด้วย).

#### 2.31.4 `bulk_return_loan_reopen` — `bulk_return_loan_reopen:{entryUlid}` · **schema_v 1** · append-only · **อนุมัติ (CR-193 ข้อ 35 — project owner อนุมัติ 2026-10-28)**

เหตุการณ์ "เปิด loan กลับ" ของ entry รายการเดียวที่อยู่ใน `entry_ids` ของ pool ที่ปิดแล้ว (`SUBMITTED`/`RECEIVED`) — ใช้เมื่อพบภายหลังว่า
ของไม่ได้คืนจริง. `_id` deterministic ต่อ entry → เปิดกลับได้ครั้งเดียวต่อ entry (ครั้งที่สองชน 409 = replay). **ไม่แก้ ไม่ลบ** (VDU).
ผู้ทำ/เวลา = `created_by`/`created_at` ของ envelope. **ไม่แตะ pool / stock / entry** — entry ยังนับใน pool ตามกติกาการตรึง (§2.31 ข้อ 2) และ view ไม่หักยอด.

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `entry_id` | str | req | `bulk_return_entry:{ulid}` — ต้องตรงกับ `{entryUlid}` ใน `_id` |
| `pool_id` | str | req | `bulk_return_pool:{ulid}` — pool ที่ปิดแล้วซึ่ง snapshot นับ entry นี้ |
| `reason` | str (trim, 1–500) | req | เหตุผลที่เปิดกลับ — บังคับทุกครั้งเพื่อ audit |
| `loan_ids` | [str] | req | `distribution_log:{ulid}` ที่ ref ของ entry นี้ถูกเปิดกลับ — ไม่ว่าง ไม่ซ้ำ · = loan ที่ถูกเปิดกลับ ณ ตอนเขียนเอกสาร; loan ที่ final sweep revert ภายหลังเมื่อชนกับการตัดยอดพร้อมกันไม่ถูกเพิ่ม (append-only) — สถานะจริงดูจาก loan เอง (id ของ entry ถูกถอดจาก `applied_bulk_entry_ids`; revert แก้ loan เดิม ไม่มีแถวแยก) (CR-193 FR-35.11) |

**ผลฝั่ง loan:** application ทำ path revert ของ `distribution_log` (§2.30) ต่อ loan ใน `loan_ids` (ลด `qty_returned`, ถอด entry ออกจาก
`applied_bulk_entry_ids`) แล้วอ่านทุก loan ref ของ entry ซ้ำเพื่อ revert loan ที่ยังถูกตัดอยู่ (final sweep, CR-193 FR-35.11) — idempotent: loan ที่ไม่มี id ของ entry แล้วเป็น no-op. ก่อนเขียนต้องตรวจว่าทุก loan ยัง `partially_returned`/`returned`
(loan ที่ถูกปิดเป็น `lost`/`waived` ไปแล้ว → ปฏิเสธโดยไม่เขียนเอกสาร). หลังเปิดกลับ entry นั้นไม่ถูกนับเป็น "ยอดยืมที่ไม่ถูกตัด" (CR-193 ข้อ 34)
และ action ซ่อมต้องปฏิเสธ entry นั้น. Role เขียน: `shelter_manager` หรือ `warehouse_staff` ของศูนย์นั้น และ `system_admin` ผ่านตัวช่วย role เดิม (`supply_coordinator` และ `distribution_staff` เปิดกลับไม่ได้).
**VDU ตรวจเฉพาะภายในเอกสาร** (`entry_id` ตรง `_id`, `reason`, `loan_ids`, append-only, role, `created_by`); สถานะ pool / การอยู่ใน snapshot /
loan ไหนถือ id ของ entry เป็น advisory. **ข้อจำกัด:** VDU แยก revert ที่มาจากการเปิดกลับออกจาก revert ของ void ไม่ได้ — role ที่แคบกว่าบังคับที่เอกสารนี้
และ application เท่านั้น ส่วนการเขียน `distribution_log` ยังใช้ role ของ path revert เดิม (ข้อ 20 ใน §8).

**Index & view (shelter DB):**

- Mango index `(type, pool_id)` สำหรับ `bulk_return_entry` (list entry ต่อ pool) และ `(type, to_pool_id)` สำหรับ
  `bulk_return_entry_move` (หา entry ที่ย้ายเข้า pool) — ใช้อ่านแบบจำกัดขอบเขตต่อ pool: entry ที่สร้างใน pool ∪ entry ที่ถูกย้ายเข้า pool
  แล้วอ่าน move chain + void ของ entry เหล่านั้นครบ เพื่อ fold หา pool ปัจจุบัน (ไม่ต้อง scan ทั้ง shelter)
- view `_design/app` `bulk_return_pool_item_totals` (reduce `_sum`; value = `[qty, count]`):
  entry → `emit([pool_id, item_id, entry_id], [qty, 1])`; move → `emit([from_pool_id, item_id, entry_id], [-qty, -1])` และ
  `emit([to_pool_id, item_id, entry_id], [qty, 1])`; **void → `emit([pool_id, item_id, entry_id], [-qty, -1])` (หักยอด entry ที่ void ออก)**.
  `group_level=1` = ยอด/จำนวน entry ต่อ pool (count 0 = ว่าง), `2` = ต่อ item,
  `3` = ต่อ entry (net 1 = อยู่ใน pool, 0 = ย้ายออกหรือ void). `qty` ใน map = `parseFloat` ของ qty string — ใช้ตรวจ/แสดงผลเบื้องต้น;
  `items_summary` ตอน submit คำนวณด้วย decimal helper ของ repo (เรียงตาม `item_id`)

**Migration & Document Compatibility:** pool/entry/move ไม่ bump `schema_v` (v3 ยังไม่ปล่อย). pool v1/v2 frozen ตอน deploy
(อ่านอย่างเดียว) แล้วถูกลบใน #661 พร้อม `bulk_return_claim`, `bulk_pool_id` เดิมบน `distribution_log` และ claim ที่ค้าง; `distribution_log` v1 → v2
แบบ lazy (§2.30). ต้อง redeploy `_design/access` + `_design/app` (เวอร์ชัน 6) + index บน shelter ที่ provision แล้ว (`scripts/redeploy-access.ts`;
provisioner ครอบคลุม shelter ใหม่). flow เดิม (สร้าง pool v2 / claim) ถูก VDU ปฏิเสธหลัง redeploy — #658/#659/#660 จึงต้อง merge และ deploy พร้อมกัน
(ดู CR-193 § Rollout).

### 2.32 `bulk_return_claim` — `bulk_return_claim:{distributionLogUlid}` · **schema_v 1** (CR-134)

> **Legacy — frozen** โดย CR-193 approved (2026-10-25, #658): flow claim โควตาของ pool v2 ถูกแทนด้วย
> `bulk_return_entry` + `loan_refs[]` (§2.31.1) — ไม่สร้าง claim ใหม่ และ pool v1/v2 ที่ claim อ้างถึงถูก freeze ตอน deploy;
> เอกสารชนิดนี้จะถูกลบใน #661 (cleanup). หัวข้อนี้คงไว้เพื่ออ้างอิงจนกว่า #661 จะเสร็จ.

เอกสารประสานงานความคงทนและฟื้นฟูการเคลียร์ของยืมแบบกองรวม (Bulk Return Claim Coordination & Crash Recovery) ใน `shelter_{shelter_code}`
สร้างขึ้นเพื่อเป็น Durable Coordination Record รับประกัน Idempotency และ Crash Recovery ข้ามเอกสารระหว่าง `bulk_return_pool` (§2.31)
และ `distribution_log` (§2.30). เอกสารนี้ไม่ใช่บันทึกสต็อกพัสดุ (Physical Inventory) และการดำเนินงานในกระบวนการนี้ **ไม่สร้างแถว `stock_ledger` ซ้ำซ้อน (Stock Ledger Row Count = 0)**

| Field                       | ชนิด                                                     | req | หมายเหตุ                                                                                                   |
| --------------------------- | -------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------------------- |
| `_id`                       | str                                                      | req | `bulk_return_claim:{distributionLogUlid}` — ผูกมัดกับรายการยืมรายตัวอย่างถาวร (Loan Obligation Uniqueness) |
| `type`                      | str                                                      | req | `'bulk_return_claim'`                                                                                      |
| `schema_v`                  | int                                                      | req | `1`                                                                                                        |
| `shelter_code`              | str                                                      | req | รหัสศูนย์พักพิง เช่น `SH001` (ตรงกับ DB `shelter_{shelter_code}`)                                          |
| `operation_id`              | str                                                      | req | ULID รอบการเรียกของผู้ปฏิบัติงาน/Client (Retry Identity)                                                   |
| `distribution_log_id`       | str                                                      | req | อ้าง `distribution_log:{distributionLogUlid}` ของรายการยืมที่ถูกเคลียร์                                    |
| `bulk_pool_id`              | str                                                      | req | อ้าง `bulk_return_pool:{ulid}` ของพูลที่ให้โควตา                                                           |
| `item_id`                   | str                                                      | req | อ้าง `item_master:{sku                                                                                     | ulid}` ของพัสดุที่ยืม (ต้องตรงกับ Log) |
| `claimed_qty`               | qty_str>0                                                | req | ยอดจำนวนที่ตัดโควตาเคลียร์ภาระ (Authoritative Quantity หลังสร้าง Intent)                                   |
| `status`                    | enum(`CLAIM_INTENT`,`POOL_CLAIMED`,`COMPLETE`,`ABORTED`) | req | สถานะวงจรการเคลียร์                                                                                        |
| `created_at` / `created_by` | ts / str                                                 | req | เวลาและผู้สร้างเอกสาร Claim ครั้งแรก                                                                       |
| `updated_at`                | ts                                                       | req | เวลาที่อัปเดตสถานะล่าสุด                                                                                   |
| `notes`                     | str                                                      | opt | หมายเหตุหรือเหตุผลการปฏิเสธ/ยกเลิก (ถ้ามี)                                                                 |

#### ฟิลด์และความเปลี่ยนแปลง (Field Mutability Classification)

1. **Permanently Immutable (ห้ามเปลี่ยนแปลงตลอดชีพ):**
   `_id`, `type`, `schema_v`, `shelter_code`, `distribution_log_id`, `item_id`, `created_at`, `created_by`
2. **Attempt-Scoped Immutable (คงที่ตลอดรอบคำสั่ง ห้ามแก้ระหว่างดำเนินการ):**
   `operation_id`, `bulk_pool_id`, `claimed_qty`
   ฟิลด์เหล่านี้ต้องคงที่ตลอดกระบวนการตั้งแต่ `CLAIM_INTENT`, `POOL_CLAIMED`, จนถึง `COMPLETE`
   จะอนุญาตให้เขียนทับได้ **เฉพาะ** เมื่อเกิดการเปลี่ยนผ่านสถานะ `ABORTED → CLAIM_INTENT` ผ่าน CouchDB CAS เพื่อตั้งต้นรอบคำสั่งใหม่เท่านั้น
3. **Mutable Lifecycle Fields:**
   `status`, `updated_at`, `notes` (เปลี่ยนผ่านตาม State Transition Matrix)

#### วงจรสถานะ (State Lifecycle Machine)

- `CLAIM_INTENT`: ประกาศเจตจำนงเคลียร์ภาระของยืม ยึดสิทธิ์ `distributionLogUlid` ป้องกันการเคลียร์ซ้ำด้วยคำสั่งอื่น
- `POOL_CLAIMED`: ตัดโควตาใน `bulk_return_pool` สำเร็จและมี Claim ID ปรากฏใน `pool.claim_ids` แล้ว
- `COMPLETE`: บันทึกปิดภาระใน `distribution_log` เป็น `status='returned'` สำเร็จ สิ้นสุดกระบวนการอย่างสมบูรณ์
- `ABORTED`: คำสั่งถูกยกเลิกเนื่องจากเงื่อนไขทางธุรกิจไม่ผ่าน **ก่อน** ที่จะมีการตัดโควตาในพูล

#### กฎและข้อกำหนดความถูกต้อง (Canonical Invariants)

1. **Quantity Contract:**
   - ก่อนสร้าง Claim Intent: คำนวณ `claimQty = log.qty - (log.qty_returned ?? "0")` และต้องมี `claimQty > 0`
   - เมื่อสร้าง Claim Intent แล้ว: ค่า `claim.claimed_qty` จะกลายเป็น **Authoritative Quantity** เพียงหนึ่งเดียวของรอบคำสั่งนั้น การ Retry/Recovery ต้องยึดถือยอดนี้เสมอ ห้ามคำนวณใหม่จากสถานะของ Log ที่อาจเปลี่ยนแปลงไปแล้ว
2. **Strict Final Quantity Invariant on DistributionLog:**
   ก่อนจะบันทึก `distribution_log.status = 'returned'` ต้องพิสูจน์ด้วย Decimal Helper ว่า:
   `newReturned = (log.qty_returned ?? 0) + claim.claimed_qty`
   โดยต้องมีความเท่ากันอย่างเคร่งครัด: **`newReturned == log.qty`**
   - หาก `newReturned > log.qty`: ถือเป็น Integrity Failure ร้ายแรง ห้ามบันทึก
   - หาก `newReturned < log.qty`: ห้ามเปลี่ยนสถานะเป็น `returned` (เป็นการคืนบางส่วน)
     สำหรับการกู้คืนกรณี Log ถูกบันทึกไปแล้ว (Crash-after-Log-update replay) ต้องตรวจสอบ:
     `log.status == 'returned' && log.qty_returned == log.qty && log.clear_reason == 'bulk_dropoff' && log.bulk_pool_id == claim.bulk_pool_id`
3. **Deterministic Abort Contract:**
   - สถานะ `ABORTED` จะเกิดขึ้นได้ **ก่อนเกิดผลกระทบต่อพูล (Pre-pool Effect) เท่านั้น**
   - อนุญาตเฉพาะ Business Rejection ที่แน่นอน เช่น โควตาไม่พอ (`unclaimed_quota < claimQty`), พูลมีสถานะ `CLOSED` หรือ `EXHAUSTED`
   - ความขัดข้องชั่วคราว (Transient Errors) เช่น Timeout, Network Error, CouchDB 5xx, CAS Conflict (HTTP 409), การลองซ้ำหมดรอบ (Retry Exhaustion), หรือ Process Crash **ต้องไม่บันทึกเป็น `ABORTED` เด็ดขาด** ให้ส่งข้อผิดพลาดกลับเพื่อให้ Client ลองใหม่
   - เมื่อมีผลกระทบต่อพูลแล้ว (`claimId` อยู่ใน `pool.claim_ids` หรือสถานะก้าวสู่ `POOL_CLAIMED`): **ห้ามเปลี่ยนเป็น `ABORTED` โดยเด็ดขาด ต้องเดินหน้ากู้คืน (Forward Recovery) ไปสู่ `COMPLETE` เท่านั้น**
4. **ABORTED Re-initialization Contract:**
   เมื่อคำสั่งเดิมจบลงด้วย `ABORTED` เอกสาร Claim เดิมสามารถถูกนำกลับมาเริ่มต้นใหม่เป็น `CLAIM_INTENT` ได้ โดยมีเงื่อนไข:
   - `distribution_log` ยังคงมีสถานะ Active/Partially Returned (`outstanding > 0`)
   - ต้องอัปเดตผ่าน CouchDB CAS (`_rev`) บนเอกสาร Claim เดิมเท่านั้น (แข่งกันชนะได้เพียง 1 คำสั่ง)
   - ต้องสร้าง `operation_id` ใหม่
   - สามารถระบุ `bulk_pool_id` ใหม่ได้ (เช่น สลับไปใช้พูลอื่นที่มีโควตา)
   - คำนวณ `claimed_qty` ใหม่ตามยอดคงค้างปัจจุบันก่อนตั้งต้น Intent
   - ฟิลด์ Identity ถาวร (`_id`, `type`, `distribution_log_id`, `item_id`, `created_by`, `created_at`) ต้องคงเดิม
   - ก่อนจะสร้าง Claim Intent ควรทำ Pre-flight Quota Check เพื่อหลีกเลี่ยงการสร้าง Intent กับพูลที่ใช้ไม่ได้
5. **Zero StockLedger Row Invariant:**
   กระบวนการ Bulk Return Claim และการปลดภาระของยืม **สร้างแถวใน `stock_ledger` เท่ากับ 0 แถว** เพราะการตรวจรับของจริงเข้าคลังได้บันทึกรับสต็อก (`reason='receive'`) ไปแล้วตั้งแต่ขั้นตอนสร้าง `bulk_return_pool` (§2.31)
6. **Actor Replay Contract:**
   ฟิลด์ `created_by` ในเอกสาร Claim บันทึกผู้สร้างเอกสารในครั้งแรก. การทำ Forward Recovery หรือ Replay สามารถดำเนินการโดยเจ้าหน้าที่หน้างานท่านอื่นที่ได้รับอนุญาตในขณะนั้นได้ ระบบต้องไม่ปฏิเสธการ Replay เพียงเพราะ `ctx.createdBy !== existing.created_by` (แต่ยังต้องตรวจสอบ Authorization ของผู้เรียกปัจจุบันตามปกติ)
7. **VDU vs Application Enforcement Boundary:**
   - CouchDB `validate_doc_update` (VDU) ทำหน้าที่ตรวจสอบความสมบูรณ์เชิงโครงสร้างของเอกสารเดี่ยว (Single-document Invariants) ความถูกต้องของ Schema ชนิดข้อมูล ความเป็น Immutable ของฟิลด์ถาวร และ State Transition ภายในเอกสาร
   - Application Layer (`return-workflow.ts`) ทำหน้าที่ตรวจสอบ Invariant ข้ามเอกสาร (Cross-document Invariants) เช่น การตรวจสอบว่า `claimId` ปรากฏใน `pool.claim_ids` หรือไม่ และความสอดคล้องกับ `distribution_log` เนื่องจาก CouchDB VDU ไม่สามารถ Query ข้อมูลจากเอกสารอื่นได้

### 2.33 `loan_return_reservation` — `loan_return_reservation:{distributionLogUlid}` · **schema_v 1** (CR-134 R4)

Shared Reservation Coordinator ที่รวมทั้ง 3 ช่องทางการปลดภาระของยืม (`PHYSICAL` ที่ด่าน Counter, `BULK` ที่ด่าน Gate ผ่าน `bulk_return_pool`/`bulk_return_claim`, และ `NON_PHYSICAL` สำหรับ lost/waived) ให้อยู่ภายใต้เอกสารประสานงานตัวกลางเดียวกันต่อ 1 `distribution_log` เพื่อปิดช่องว่าง Cross-Flow Race Condition (Inter-Flow Concurrency) ที่ `bulk_return_claim` (§2.32) เพียงลำพังไม่ครอบคลุม (เพราะ §2.32 coordinate เฉพาะช่องทาง BULK). ใช้ CAS Fencing (`RESERVED → FENCED → COMMITTED`) ป้องกัน Stale-Owner เขียนผลกระทบที่ไม่สามารถย้อนกลับได้ (irreversible side effect) ซ้อนกันข้ามช่องทาง.

| Field                       | ชนิด                                            | req                           | หมายเหตุ                                                                                                                                        |
| --------------------------- | ----------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                       | str                                             | req                           | `loan_return_reservation:{distributionLogUlid}` — deterministic, derive จาก `distribution_log_id` เท่านั้น (1 ฉบับ/1 `distribution_log`)        |
| `type`                      | str                                             | req                           | `'loan_return_reservation'`                                                                                                                     |
| `schema_v`                  | int                                             | req                           | `1`                                                                                                                                             |
| `shelter_code`              | str                                             | req                           | ตรงกับ DB `shelter_{shelter_code}`                                                                                                              |
| `distribution_log_id`       | str                                             | req                           | อ้าง `distribution_log:{ulid}` (§2.30); suffix ต้องตรงกับ `_id` ของเอกสารนี้                                                                    |
| `mode`                      | enum(`PHYSICAL`,`BULK`,`NON_PHYSICAL`)          | req                           | ช่องทางปลดภาระที่จองสิทธิ์ไว้ — attempt-scoped immutable                                                                                        |
| `status`                    | enum(`RESERVED`,`FENCED`,`COMMITTED`,`ABORTED`) | req                           | ดู State Machine ด้านล่าง                                                                                                                       |
| `operation_id`              | str (ULID)                                      | req                           | ULID รอบคำสั่งของผู้เรียก (attempt-scoped immutable)                                                                                            |
| `operation_by`              | str                                             | req                           | username ผู้ถือสิทธิ์ปัจจุบัน (attempt-scoped immutable ระหว่าง attempt เดียวกัน; เปลี่ยนได้เฉพาะตอน reinitialize และต้องตรงกับ actor ปัจจุบัน) |
| `qty_returned`              | qty_str≥0 (whole)                               | req เมื่อ `mode=PHYSICAL`     | ยอดคืนสะสมเป้าหมาย (cumulative target) สำหรับตรวจสอบกับ `distribution_log` ตอน replay                                                           |
| `return_condition`          | enum(`READY`,`MAINTENANCE`,`BROKEN`)            | req เมื่อ `mode=PHYSICAL`     | canonical enum เดียวกับ `distribution_log` (§2.30)                                                                                              |
| `bulk_pool_id`              | str                                             | req เมื่อ `mode=BULK`         | อ้าง `bulk_return_pool:{ulid}` (§2.31)                                                                                                          |
| `claimed_qty`               | qty_str>0 (whole)                               | req เมื่อ `mode=BULK`         | ยอดที่ตัดโควตาจากพูล — attempt-scoped immutable                                                                                                 |
| `clear_reason`              | enum(`lost`,`waived`)                           | req เมื่อ `mode=NON_PHYSICAL` | เหตุผลการเคลียร์แบบไม่มีของจริงคืน                                                                                                              |
| `notes`                     | str                                             | opt                           | หมายเหตุหน้างาน                                                                                                                                 |
| `created_at` / `created_by` | ts / str                                        | req                           | เวลาและผู้สร้างเอกสารครั้งแรก — permanently immutable                                                                                           |
| `updated_at`                | ts                                              | req                           | เวลาที่เปลี่ยนสถานะ/ฟิลด์ล่าสุด                                                                                                                 |

#### ฟิลด์และความเปลี่ยนแปลง (Field Mutability Classification)

1. **Permanently Immutable (ห้ามเปลี่ยนแปลงตลอดชีพเอกสาร แม้ตอน reinitialize):**
   `_id`, `type`, `schema_v`, `shelter_code`, `distribution_log_id`, `created_at`, `created_by`
2. **Attempt-Scoped Immutable (ล็อกระหว่าง attempt เดียวกัน; อนุญาตให้เปลี่ยนได้เฉพาะตอน reinitialize):**
   `operation_id`, `mode`, `operation_by`, `qty_returned`, `return_condition`, `bulk_pool_id`, `claimed_qty`, `clear_reason`
3. **Mutable Lifecycle Fields:** `status`, `updated_at`, `notes`

#### วงจรสถานะ (State Machine)

```
RESERVED  → FENCED    (ก่อนเขียนผลกระทบที่ irreversible: stock_ledger receive / ตัดโควตา pool / distribution_log.recordClear)
FENCED    → COMMITTED (หลังผลกระทบ irreversible เขียนสำเร็จ)
RESERVED  → ABORTED   (ยกเลิกก่อนเกิดผลกระทบ — อนุญาตเฉพาะเจ้าของสิทธิ์เดิม (`operation_by`/`created_by`) หรือ `shelter_manager`/`system_admin`)
ABORTED   → RESERVED  (reinitialize รอบคำสั่งใหม่ผ่าน CAS; `operation_by` ต้องตรงกับ actor ปัจจุบันตอน reinitialize)
COMMITTED → RESERVED  (reinitialize รอบใหม่บน distribution_log เดิม เช่น ยืมซ้ำ/คืนบางส่วนรอบถัดไป; เงื่อนไข operation_by เดียวกับข้างต้น)
```

**ข้อห้ามเด็ดขาด:** `FENCED → ABORTED` ถูกปฏิเสธทั้งระดับ Application และ VDU เด็ดขาด — เมื่อเข้าสู่ `FENCED` แล้วต้องเดินหน้า Forward Recovery ไปสู่ `COMMITTED` เท่านั้น ห้าม abort ไม่ว่า role ใด

#### Mode-Specific RBAC (VDU Rule 16, บังคับทุก transition: CREATE/REINITIALIZE/FENCE/COMMIT/ABORT)

| Mode           | อนุญาต                                                                        | ปฏิเสธ               |
| -------------- | ----------------------------------------------------------------------------- | -------------------- |
| `PHYSICAL`     | `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `system_admin`    | `registration_staff` |
| `BULK`         | `registration_staff`, `supply_coordinator`, `shelter_manager`, `system_admin` | `warehouse_staff`    |
| `NON_PHYSICAL` | `registration_staff`, `supply_coordinator`, `shelter_manager`, `system_admin` | `warehouse_staff`    |

#### ความเป็นเอกลักษณ์ / Idempotency / การลบ

- 1 `distribution_log` มีเอกสารจองสิทธิ์ได้ไม่เกิน 1 ฉบับเสมอ (`_id` derive จาก `distribution_log_id` โดยตรง, บังคับด้วย VDU)
- ห้ามลบเอกสารนี้เด็ดขาด (`newDoc._deleted` ถูก VDU reject เสมอ ไม่ว่า role ใด)
- ไม่มี Lease หมดอายุอิงเวลาเครื่อง (ไม่มี Trusted Server Clock Authority) — ใช้ CAS Fencing + Pre-Effect Role-Based Abort แทน Lease Semantics

> ใช้ envelope มาตรฐาน `BaseDoc`. อ่าน/เขียนผ่าน `_id` โดยตรง (deterministic) — ไม่ต้องใช้ Mango index.

### Stock source of truth

`stock_ledger` (§2.1) ยังคงเป็น physical stock source of truth แบบ append-only. สำหรับ flow ใหม่
`requisition_ticket` เป็นต้นเหตุของ outbound `requisition`/`distribute` และ `distribution_log`
เป็นต้นเหตุของการรับคืนแบบ `receive`; `meal_service` เป็นต้นเหตุของการรับผลผลิต. การรับคืนของยืมแบบกองรวม
ใช้ `bulk_return_pool` (§2.31). **pool v3 ไม่ใช้ scheme ด้านล่างนี้** — แถว `receive` เขียนตอน `SUBMITTED → RECEIVED` ต่อ item ด้วย `_id`
deterministic จาก `bulk_return_receive:{poolId}:{itemId}` และ pool ไม่มี `stock_ledger_id` (ดู §2.31 "Receive และ `stock_ledger`").
ย่อหน้าถัดไปใช้กับ pool legacy v1/v2 (frozen) เท่านั้น: pool ควบคุมโควตาการปลดภาระโดยผูกกับ `stock_ledger` แถวตรวจรับจริงเพียงครั้งเดียว:
ผู้เรียกสร้าง `operationUlid` ที่เสถียรก่อนเขียน แล้วใช้ suffix เดียวกันกับ `bulk_return_pool:{operationUlid}` และ
`stock_ledger:{operationUlid}`; แถว receipt ใช้ `reason='receive'`, `ref_id=bulk_return_pool:{operationUlid}` และ Pool
อ้างกลับผ่าน `stock_ledger_id=stock_ledger:{operationUlid}`. การ retry ต้องใช้ `operationUlid` เดิมและตรวจความเท่ากันของ
ข้อมูล immutable ก่อนรับเอกสารที่มีอยู่แล้ว. การปลดภาระของยืมที่ด่าน Check-out ใช้ `bulk_return_claim` (§2.32)
เป็นเอกสารประสานงานความคงทนและฟื้นฟูหลังขัดข้อง (Crash Recovery) โดยไม่สร้างแถว `stock_ledger` ซ้ำซ้อน.
Allocation, reservation, batch reconciliation และ coordination docs เป็น snapshot/coordination เท่านั้น.
เอกสาร `distribution_request`–`distribution_issue_gate` ใน §2.21–2.28 ยังคงอ่านได้เพื่อ
backward compatibility ของ CR-059/110; flow ใหม่ใช้ §2.29–2.33 เป็น canonical.

---

### 2.33 `daily_sop_assessment` — Legacy Daily SOP

เอกสารจาก Daily SOP รุ่นก่อน ระบบปัจจุบันไม่สร้างหรือแสดงเอกสารชนิดนี้ และไม่ย้ายข้อมูลให้อัตโนมัติ หากต้องลบข้อมูลเดิม ให้ทำเฉพาะฐาน local ที่ผู้ใช้ระบุ; ไม่มีคำสั่งลบข้อมูล Legacy รวมอยู่ในแอปหรือ seed ปกติ

### 2.34 `daily_sop_role_assessment` — `daily_sop_role_assessment:{shelter_code}:{assessment_date}:{role_code}` · **schema_v 1**

หนึ่งเอกสารแทนหนึ่ง shelter / วันที่ปฏิทิน Bangkok / Role ใน shelter_{shelter_code}. Schema v1 รองรับ Question Bank รุ่น daily-sop-role-v1 และ v2 ตาม CR-153 และ CR-268; ทั้งสองรุ่นมี 79 ข้อ. เอกสารใหม่ใช้ v2 ส่วนเอกสาร v1 คงรุ่นเดิม. รายการ Role ไม่รวม Legacy daily_sop_assessment. ไม่ migrate, rewrite, ลบ หรือใช้เอกสาร Legacy เป็น template. JSON _rev เป็น metadata ของ CouchDB ไม่ใช่ field ของ schema application.

| Field                                                   | ชนิด / ค่า                             | Required | กติกา                                                                                                                         |
| ------------------------------------------------------- | -------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| _id                                                     | string                                 | ใช่      | daily_sop_role_assessment:{shelter_code}:{assessment_date}:{role_code}; ต้อง derive ตรงกันทุกครั้ง                            |
| type                                                    | literal daily_sop_role_assessment      | ใช่      | VDU อนุญาตเฉพาะชนิดนี้                                                                                                        |
| schema_v                                                | integer 1                              | ใช่      | immutable                                                                                                                     |
| shelter_code                                            | string                                 | ใช่      | ต้องตรงกับ shelter database; immutable                                                                                        |
| assessment_date                                         | วันที่จริงรูปแบบ YYYY-MM-DD            | ใช่      | วันที่ปฏิทิน Bangkok; immutable                                                                                               |
| role_code                                               | SM, REG, TRG, MED, KS, SC, DST, VC, SO, FAC | ใช่ | immutable; DST ใช้ได้เฉพาะ v2 |
| role_key, role_label                                    | canonical key และ label ของ Role       | ใช่      | ต้องตรงกับ role_code; immutable snapshot                                                                                      |
| question_set_version                                    | daily-sop-role-v1 หรือ daily-sop-role-v2 | ไม่ | omit หมายถึง v1; null และค่าอื่นถูกปฏิเสธ; รุ่น/การ omit เปลี่ยนภายหลังไม่ได้ |
| assessed_at                                             | ISO-8601 UTC timestamp ลงท้าย Z        | ใช่      | ต้อง parse เป็นเวลาจริงได้; เวลาเริ่มประเมิน; immutable                                                                       |
| assessor_name                                           | non-empty string                       | ใช่      | หลัง trim ต้องไม่ว่าง; immutable และไม่ใช้ยืนยันตัวตนหรือ authorization                                                       |
| status                                                  | InProgress หรือ Completed              | ใช่      | Completed เมื่อไม่มี unanswered; นอกนั้น InProgress                                                                           |
| pass_count, fail_count, pending_count, unanswered_count | integer ≥ 0                            | ใช่      | ต้องเท่ากับผลนับจาก controls จริง                                                                                             |
| controls                                                | array ของ control snapshots            | ใช่      | ต้องมี ID และลำดับครบตาม Role/version; ห้ามซ้ำ เพิ่ม ลบ หรือเรียงใหม่                                                         |
| created_at, updated_at                                  | ISO-8601 UTC timestamp ลงท้าย Z        | ใช่      | ต้อง parse เป็นเวลาจริงได้; created_at immutable                                                                              |
| created_by                                              | non-empty username                     | ใช่      | immutable; ตอน application create ต้องตรงกับ authenticated user                                                               |

แต่ละ controls[] มี field ต่อไปนี้:

| Field | ชนิด / ค่า | Required | กติกา |
| --- | --- | --- | --- |
| id | string | ใช่ | Question ID ที่ขึ้นต้น D-{role_code}-; unique และ immutable |
| question | string | ใช่ | immutable snapshot ของข้อความจาก Question Bank; ข้อที่ใช้ SOP Parameter บันทึกค่าที่ resolve ได้ลงข้อความ. หากไม่มีค่า ให้เก็บ token {parameter_key} ตามต้นฉบับและแสดงคำอธิบายว่าขาดค่า |
| metric_spec | object หรือ null | ใช่ | มีเฉพาะข้อที่ระบุ metric ใน CR; field key/order/label/unit/step และ threshold ต้องตรง contract. step เป็น positive finite decimal string: 1 สำหรับจำนวนเต็ม และ 0.01/0.1 ตามหน่วยที่กำหนด. ข้อที่ใช้ Parameter ต้อง snapshot { key, value } เมื่อ resolve ได้ (value เป็น numeric string > 0 จาก override ของ shelter ทั้งชุด มิฉะนั้นจาก master profile ตาม CR-006/CR-021; ไม่เก็บ ID ของ profile/override; ข้อที่ไม่ใช้ Parameter ห้ามมี parameter; field ที่ยังไม่กรอกเก็บเป็น null); ถ้าไม่มี Parameter ให้เป็น null, สถานะ Pending และมี notes. D-SC-01 ใช้ null |
| status | Pass, Fail, Pending หรือ null | ใช่ | null หมายถึง unanswered |
| notes | string | ใช่ | Pass/Fail/unanswered ใช้ "" ได้; Pending ต้องมีข้อความหลัง trim |
| observations | string | ใช่ | ใช้ "" ได้ |
| measured_values | object ของ number ≥ 0 หรือ null | ใช่ | key ต้องตรงกับ metric_spec.fields[].key ทุก key; ค่าต้อง finite และเป็นจำนวนเท่าของ step. เมื่อ metric_spec เป็น null ต้องเป็น {} |
| checked_by | non-empty username | ใช่ | ผู้บันทึก control ล่าสุด; application write ที่เปลี่ยน control ต้องตรงกับ authenticated user |
| checked_by_name | non-empty string | ไม่ | ถ้าระบุต้องไม่ว่างหลัง trim; ใช้แสดงผลเท่านั้น |
| checked_at | ISO-8601 UTC timestamp ลงท้าย Z | ใช่ | ต้อง parse เป็นเวลาจริงได้; เวลาบันทึก control ล่าสุด |

ตอนสร้างให้ snapshot controls ครบทุกข้อพร้อม checked_by/checked_at ของผู้สร้าง รวม unanswered; audit นี้หมายถึงผู้สร้าง snapshot ไม่ใช่หลักฐานว่าตรวจหน้างานแล้ว. ไม่สร้างเอกสารจนกว่าผู้ใช้จะบันทึกคำตอบ ค่าตรวจ note หรือ observation จริงอย่างน้อยหนึ่งรายการ. Not started เป็น UI projection เท่านั้น. D-SC-01 แสดงยอด stock-status แบบ read-only; schema นี้ไม่เก็บยอดระบบ/ยอดตรวจนับแยกตามสินค้าและไม่เพิ่ม stock mutation.

การแก้ไขต้องส่ง _rev ที่หน้าโหลดมา. หาก revision เปลี่ยนให้ปฏิเสธ write และคง draft ไว้; ผู้ใช้ต้องโหลดข้อมูลล่าสุดและเลือก merge ก่อนกดบันทึกอีกครั้ง. ห้าม retry draft เก่าด้วย revision ใหม่หรือเปลี่ยน create conflict เป็น update อัตโนมัติ. assessor_name, assessed_at, identity, creation metadata และ question/metric snapshots เปลี่ยนไม่ได้; อนุญาตเปลี่ยนคำตอบ, ค่าที่วัด, notes, observations, audit ของ control ที่แก้ และ summary/timestamp ที่ derive จากคำตอบเท่านั้น. ไม่เก็บ check_method, pass_criteria หรือ record_values; ห้ามเติมค่าว่างหรืออนุมานค่า. ห้ามลบเอกสาร.

Authorization และ Bangkok current-day write rule ถูกบังคับที่ VDU ของ shelter database; สมาชิก shelter อ่าน assessment ได้ทุก Role ในระดับ DB ตาม DB security; UI แสดงเฉพาะ Role ที่ผู้ใช้ประเมินได้ (SM/SA เห็นครบ 10) ซึ่งเป็นการแสดงผล ไม่ใช่ access control. Role owner, shelter manager ใน shelter เดียวกัน และ application system_admin เขียนได้ตาม capability; SC รองรับ supply_coordinator และ warehouse_staff ส่วน DST รองรับ distribution_staff. VDU ใช้ Question Bank/metric contract ที่ embed ไว้ใน design document และไม่อ่าน external configuration.

**Question Bank:** v1 มี SC 10 ข้อ; v2 มี SC 7 และ DST 3 ข้อ (`D-DST-01..03`) แทน D-SC-08..10 โดยทั้งสองรุ่นรวม 79 ข้อ. D-SC-09 ใน v1 รับได้ทั้งข้อความ “ครัวเรือน” และ “ครอบครัว” โดย snapshot ที่บันทึกแล้วเปลี่ยนไม่ได้. label SC ของ v1 คือ “คลัง พัสดุ และการแจกจ่าย” และ v2 คือ “คลังและพัสดุ”. ข้อความและ metric อื่นเป็นไปตาม CR-153 และ CR-268.

**Role mapping:** `role_code` → `role_key` → capability ที่ประเมินได้: SM → shelter_manager · REG → registration_staff · TRG → triage_staff · MED → medical_staff · KS → kitchen_staff · SC → supply_coordinator (รับ `supply_coordinator` หรือ `warehouse_staff`) · DST → distribution_staff · VC → volunteer_coordinator · SO → security_officer · FAC → facility_staff. `system_admin` ไม่ใช่ Daily SOP Role.

**วันที่ Bangkok:** VDU คำนวณจาก wall clock ของ CouchDB โดยเลื่อน epoch +07:00 แล้วใช้ UTC getters (16:59:59Z → วันเดิม; 17:00:00Z → วันถัดไป). เฉพาะ `_admin` (trusted replication/restore/migration) ข้าม current-day check; ตรวจ field allowlist, `_id` และ immutability ทุกกรณี.

**Mango index:** ddoc `daily-sop-role-assessment`, name `daily-sop-role-assessment-by-shelter-date`, fields `type`, `shelter_code`, `assessment_date`, `role_code` ทุกตัว `desc`. `_find` ใช้ selector/sort เดียวกัน, `use_index`, `allow_fallback: false`, `limit: 100`, อ่านหน้าถัดไปด้วย `bookmark`. อยู่ใน ddoc แยกจาก `_design/access`.

---

## 3. DB `registry` (central-managed → pull ลง device; edge fallback replica)

### 3.1 `shelter` — `shelter:{ulid}`

> **schema_v 13 ([CR-277](../changes/01-core/CR-277-shelter-soft-delete.md), approved)** — เพิ่ม `deleted_at` / `deleted_by` (soft delete โดย `system_admin`) · additive — doc เดิมอ่านเป็น `null` (ไม่ backfill; migrate v12 → v13 ประทับเลขอย่างเดียว).
> **กฎ:** `deleted_at ≠ null` = ศูนย์ถูกลบ → reader ทุกจุดถือว่า "ไม่พบ" (รายการ staff, picker, `/api/v1/shelters`, public plane, import) ยกเว้นหน้าจัดการศูนย์ที่ถูกลบของ SA (`GET …/shelter/[code]?include_deleted=1`, `GET …/shelter/deleted`) ·
> soft delete ได้เมื่อไม่มีผู้พักพิงตามชุดสถานะของการปิดศูนย์ (`previewShelterClose` `total = 0`) และไม่มีงานปิดศูนย์ค้าง · `operation_status` ไม่เปลี่ยน — restore ล้างสอง field แล้วศูนย์กลับมาด้วยสถานะเดิม ·
> ศูนย์ที่ soft delete ยังจองชื่อและรหัส (สร้าง/import ซ้ำไม่ได้) · ฐาน `shelter_{code}` และ `_security` ไม่ถูกแตะ · บังคับที่ BFF (ไม่แก้ `validate_doc_update` / `REGISTRY_DESIGN_VERSION`).
> **decision sync 2026-12-11 ([CR-275](../changes/00-baseline/CR-275-shelter-capacity-from-zones.md), #1658 — ไม่ bump `schema_v`)** — `capacity` ของศูนย์ internal เป็นค่า derived = Σ `zones[].capacity` ที่ `status ≠ closed` (server เขียนทับตอนสร้าง · PATCH ที่มี `zones` · close/reopen โซน) · เลิก invariant「ผลรวม zone capacity ≤ `capacity`」และข้อความแนะนำ Sphere m²/คน ต่อโซน · ต้องมี `zones` ≥ 1 (ไม่มี → 422 `ศูนย์ต้องมีโซนที่พักอย่างน้อย 1 โซน`) · เพิ่ม `zones[].is_default` (opt, โซนปกติที่ระบบเติม ลบไม่ได้) · `capacity` ตรวจ `int≥0` ใน schema ฐาน แต่สร้าง/import ยัง `int>0` · `is_external = true` ไม่เข้ากติกา (capacity opt, ไม่มีโซน) · ไม่มี batch/backfill — ศูนย์เดิมถูก derive ใหม่เมื่อบันทึกครั้งถัดไป · import: ศูนย์ที่ไม่มีแถวโซนได้โซนปกติ (ทั่วไป, 10 คน) และคอลัมน์ความจุใช้เฉพาะศูนย์ภายนอก · worker: `capacity = 0` ที่มีโซน = ปิดทุกโซน ไม่ fallback (`PROJECTION_VERSION` 26) · seed ศูนย์เขียนเป็น `schema_v` ปัจจุบัน.
> **CR-259 (ไม่ bump `schema_v` คง 11)** — เขียน `created_by` จริงตาม envelope §0 และเพิ่ม `updated_by` ([CR-259](../changes/01-core/CR-259-audit-log.md), approved).
> ค่ามาจาก session ฝั่ง BFF เท่านั้น (`provisionShelter` / `updateMaster` รับ actor บังคับ) · import ใช้ `imported_by` · seed ใช้ `system:seed` · ค่าที่ client ส่งมาถูกทิ้ง ·
> doc เดิมที่ไม่มี key อ่านเป็น `null` (ไม่ backfill) · ไม่แตะ `validate_doc_update` / `REGISTRY_DESIGN_VERSION` · FastAPI ต้องไม่คืนสอง field นี้แม้อยู่ใน `public_shelters.raw_data`
> **schema_v 10** — เพิ่ม `is_external` (bool, default `false`) และ `external_url` (str\|null, https เท่านั้น) สำหรับศูนย์ที่บริหารในระบบอื่น
> ([CR-252](../changes/00-baseline/CR-252-external-shelter.md), approved) · `operation_status` เพิ่มค่า `unknown` ("ไม่ทราบสถานะ") ·
> `capacity` req → opt เมื่อ `is_external = true`. เก็บใน doc type `shelter` เดิม (ไม่แยก store) · additive — doc เดิมอ่านเป็น `is_external = false`, `external_url = null` (ไม่ backfill).
> **กฎ:** `is_external = true` ⇒ `operation_status = unknown` เสมอ (ข้อยกเว้นเดียว: `system_admin` เปลี่ยนเป็น `cancelled` เพื่อถอดออกจาก public) ·
> **กฎเพิ่ม (CR-264, ไม่ bump `schema_v`):** `is_external = true` ⇒ `site_kind ≠ host_house` (ค่าว่างอ่านเป็น `evacuation_center`) · บังคับที่ domain ตัวเดียว (ฟอร์ม, BFF สร้าง/แก้ไข, import) · ข้อมูลเดิมที่เป็นคู่นี้ไม่ backfill; `system_admin` เปลี่ยนเป็น `cancelled` ได้โดยไม่ต้องแก้ `site_kind`
> `is_external = false` ⇒ เลือก `unknown` ไม่ได้ และ `capacity` (derived จากโซนที่เปิด) ต้อง `int>0` ตอนสร้าง/import (หลังสร้างเป็น `int≥0` — ปิดทุกโซนได้ `0`) · `external_url` ขึ้นต้น `https://` เท่านั้น (`http:`/`javascript:`/scheme อื่น = reject; สตริงว่าง/whitespace → `null` ก่อน validate) ·
> ตั้ง `is_external` ได้เฉพาะ `system_admin` และเฉพาะตอนสร้าง — หลังสร้างสลับชนิดไม่ได้ (UI, PATCH, import) · `shelter_manager` เปลี่ยน `is_external`/`operation_status` ของศูนย์ External ไม่ได้ ·
> บังคับที่ Zod (client) + BFF `/api/**` ซ้ำฝั่ง server (ไม่เพิ่ม `validate_doc_update`; `REGISTRY_DESIGN_VERSION` ไม่เปลี่ยน) · worker ข้าม listener/bootstrap/occupancy ของศูนย์ External แต่ยัง project เข้า `public_shelters` (§9.1)
> **schema_v 12** — เพิ่ม `name_short` (str\|null ≤64), `operating_org` (str\|null ≤200), `delivery_note` (str\|null ≤500)
> ให้ Partner API EXT-002/003 มีค่าจริงตาม partner ODT (decision sync 2026-11-24). top-level key ทั้งสามตัว (ไม่ซ้อนใน `contact`/`risk` — import สร้างสอง object นั้นใหม่ทั้งก้อน) ·
> trim, ว่าง/whitespace → `null` · Zod ไม่ใส่ default (import update ต้องไม่ล้างค่าที่เก็บไว้) · ไม่อยู่ใน import (`APP_ONLY_FIELDS`) ·
> additive — doc เดิมอ่านเป็น `null` ไม่ backfill; ขั้น migrate v11 → v12 ประทับเลขอย่างเดียว · ไม่แตะ `validate_doc_update` / `REGISTRY_DESIGN_VERSION`
> **schema_v 11** — เพิ่ม `parking_points` (จุดจอดรถ — named spot + optional lat/lng + `vehicles[]` ประเภทรถและความจุรายจุด)
> ([CR-253](../changes/00-baseline/CR-253-shelter-parking-points.md), approved). ประเภทรถและความจุรวมของศูนย์คำนวณตอนอ่านจากจุด (ศูนย์ที่ยังไม่ระบุรถรายจุดใช้
> `parking_policy.supported_vehicles` เดิม) · worker ส่งออกเฉพาะจุดที่ปักหมุดแล้วไป `public_shelters` (รายละเอียดของ read model อยู่ใน `couchdb-mongodb-sync.md`)
> เลข **10** ถูกจองโดย [CR-252](../changes/00-baseline/CR-252-external-shelter.md) (`is_external`, `external_url`) — ขั้น v9 → v10 ในโค้ดเป็นตัวประทับเลขจนกว่า CR-252 merge
> **schema_v 9** — `common_areas.sub_storage[]` เพิ่ม `accepts_donations` (bool), `lat`, `lng` (num\|null),
> `location_note` (str\|null) เพื่อใช้จุดเก็บของเป็นจุดรับบริจาค ([CR-205](../changes/00-baseline/CR-205-storage-drop-off-points.md), approved).
> ไม่เพิ่ม entity ใหม่ · ติ๊ก `accepts_donations` ต้องมี `lat` และ `lng` · `lat` ∈ −90..90, `lng` ∈ −180..180 · `lat = lng = 0`
> พร้อมกันบันทึกไม่ผ่าน (เป็นค่าที่ได้เมื่อยังไม่ได้ปักหมุด) · `location_note` trim, ว่าง → `null`, ≤ 200 ตัวอักษร ·
> เอาติ๊กออกแล้วคง `lat`/`lng`/`location_note` ไว้ · worker ส่งออกเฉพาะจุดที่ติ๊กและมีพิกัดไป `public_shelters.donation_points` (§9.1)
> **schema_v 8** — `common_areas.sub_storage[].type` (single enum) → `.types` (array ของ enum,
> min 1); enum ขยายจาก 4 → 7 ค่า (เพิ่ม `baby_food`, `cooked_food`, `food_cold`) ([CR-199](../changes/01-core/CR-199-storage-point-multi-type.md), approved).
> อ่าน doc เดิมที่มี `type` เดี่ยว → derive `types: [type]` ตอน read แบบ deterministic แล้ว
> persist ทับตอนบันทึกครั้งถัดไป (ไม่มี batch migration script แยก) — key enum เดิมทั้ง 4 ตัวไม่เปลี่ยน
> ความหมาย (เปลี่ยนแค่ label แสดงผลของ `medical_supplies` เป็น "ยา")
> **schema_v 7** — `common_areas.sub_storage[].id` บังคับมีค่าเมื่อเขียน; `sub_storage` คือ master "จุดเก็บของ" ของศูนย์ที่ `stock_ledger.lot.storage_point_id` อ้างถึง ([CR-139](../changes/00-baseline/CR-139-shelter-storage-points.md)).
> **schema_v 6** — เพิ่ม `food_distribution_points` (จุดแจกอาหาร — named spot + optional lat/lng; staff-only plane) ([CR-128](../changes/00-baseline/CR-128-shelter-food-distribution-points-and-single-page-form.md)). optional ⇒ doc เดิมไม่ต้อง backfill.
> **schema_v 5** — เพิ่ม `site_kind` เพื่อแยกศูนย์อพยพกับบ้านพี่เลี้ยงโดยใช้ doc type `shelter` เดิม (CR-067).
> **schema_v 4** — ขยาย shelter form v4/v5: structured address, project level, key personnel,
> zone area/specifics, admission/luggage/parking policy และ risk/common-area เพิ่มเติม. CR-023.
> **schema_v 3** — เพิ่ม `feature_flags` (allow_pets, allow_vehicles, allow_assets) ควบคุม step ลงทะเบียน. CR-016.
> schema_v 2 — `capacity` เพิ่มเป็น required, `status` enum(`open`,`closed`). CR-004.

| Field                      | ชนิด                                                                                                                                                                                                                                                                                                                                            | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `code`                     | str                                                                                                                                                                                                                                                                                                                                             | sys | code ที่อ่านออก เช่น `SH001` — **unique**, immutable; central mint ตอน provisioning (จาก `central_ops` counter §5.3) เป็นชื่อ db `shelter_{code}` + ใช้อ้างข้ามศูนย์ทุกที่ (`shelter_code`). pattern `^SH\d{3,}$`: เลข 1–999 pad 3 หลัก (`SH001`), ≥1000 ความกว้างตามจริง (`SH1000`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `site_kind`                | str                                                                                                                                                                                                                                                                                                                                             | req | ประเภทศูนย์ — `code` ของ `master_data:site_kind` (global-only §3.3, [CR-198](../changes/01-core/CR-198-shelter-site-kind-master-data.md)); รูปแบบ `^[a-z0-9_]+$`. ตอนเขียน (ฟอร์ม, BFF `POST api/back-office/shelter` / `PATCH api/back-office/shelter/[code]`, import) ต้องเป็น code ที่ `active` — ไม่ใช่ → reject พร้อมข้อความระบุ field; ตรวจเฉพาะเมื่อค่า `site_kind` เปลี่ยน (ศูนย์ที่ใช้ code ที่ถูกปิดใช้ภายหลังยังแก้ field อื่นแล้วบันทึกได้). เอกสารเก่าที่ไม่มี field อ่านเป็น `evacuation_center`; ใช้ doc type และ code sequence เดิมร่วมกัน                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `name`                     | str                                                                                                                                                                                                                                                                                                                                             | req | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `name_short`               | str\|null | opt | ชื่อย่อสำหรับแสดงบนแผนที่ (schema_v 12, decision sync 2026-11-24) — trim, ว่าง → `null`, ≤64 ตัวอักษร; ส่งออก Partner API EXT-002/003 `name_short` |
| `operating_org`            | str\|null | opt | หน่วยงานที่ดูแลศูนย์ เช่น "เทศบาลนครหาดใหญ่" (schema_v 12) — trim, ว่าง → `null`, ≤200 ตัวอักษร; EXT-002/003 `operating_org` |
| `delivery_note`            | str\|null | opt | ข้อจำกัดการเข้าถึงสำหรับรถส่งของ เช่น "รถบรรทุกเกิน 6 ล้อเข้าไม่ได้" (schema_v 12) — trim, ว่าง → `null`, ≤500 ตัวอักษร; EXT-002/003 `delivery_note`; ฟอร์มแสดงในส่วนความเสี่ยงคู่กับ `risk.entrance_description` (ศูนย์ External ไม่มีส่วนนี้) |
| `operation_status`         | enum(`standby`,`active`,`full_capacity`,`closed`,`cancelled`,`unknown`)                                                                                                                                                                                                                                                                                   | req | default `standby`; ใช้แทน `status` เดิม · `unknown` = ศูนย์ External ([CR-252](../changes/00-baseline/CR-252-external-shelter.md), schema_v 10) — ใช้ได้เฉพาะเมื่อ `is_external = true`; External ต้องเป็น `unknown` เสมอ (ยกเว้น `cancelled` โดย `system_admin`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `is_external` | bool | opt | default `false` ([CR-252](../changes/00-baseline/CR-252-external-shelter.md), schema_v 10) — ศูนย์ที่บริหารในระบบอื่น; ตั้งตอนสร้างโดย `system_admin` เท่านั้น, immutable หลังสร้าง; `true` ⇒ ซ่อนจากตัวเลือกศูนย์ใน flow ปฏิบัติการ, ฟอร์มแบบย่อ (ไม่มี zones/facilities/food/storage/utilities/risk/policy/capacity), worker ข้าม listener/bootstrap/occupancy, ไม่รับ pre-registration/booking/donation; ห้ามคู่กับ `site_kind = host_house` ([CR-264](../changes/01-core/CR-264-host-house-not-external.md) — ข้อมูลเดิมที่เป็นคู่นี้อ่านได้ ไม่ backfill; `system_admin` `cancelled` ได้เสมอ) |
| `external_url` | str\|null | opt | default `null` (CR-252) — ลิงก์ไประบบต้นทาง; ถ้ามีค่าต้องขึ้นต้น `https://` เท่านั้น, สตริงว่าง/whitespace → `null`, ≤2048 ตัวอักษร; public UI เปิดแท็บใหม่ `target="_blank" rel="noopener noreferrer"` |
| `capacity`                 | int≥0                                                                                                                                                                                                                                                                                                                                           | req* | **req\* = บังคับเมื่อ `is_external = false`; optional เมื่อ `is_external = true`** ([CR-252](../changes/00-baseline/CR-252-external-shelter.md) FR-6, schema_v 10; public projection = `0`) · **derived ([CR-275](../changes/00-baseline/CR-275-shelter-capacity-from-zones.md), #1658)** = Σ `zones[].capacity` ที่ `status ≠ closed` — server เขียนทับทุกครั้งที่เขียน `zones` (POST / PATCH / close-reopen โซน) ไม่รับค่าที่ client กรอก (`is_external = true` กรอกเองได้ ไม่ derive); ปิดทุกโซน → `0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `shelter_type`             | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | ประเภทอาคาร (Building Type) — code จาก `master_data:shelter_type` (ไม่ใช่ free text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `project_level`            | enum(`community`,`lao`,`provincial`)\|null                                                                                                                                                                                                                                                                                                      | opt | ระดับศูนย์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `location`                 | {`address`:str, `lat`:num?, `lng`:num?}                                                                                                                                                                                                                                                                                                         | opt | คงไว้เพื่อ backward compatibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `contact`                  | {`name`:str, `phone`:str}                                                                                                                                                                                                                                                                                                                       | opt | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `municipality_zone`        | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | เขตเทศบาล — **free text** (CR-137)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `community`                | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | ชุมชน — **free text** (CR-137)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `address_no`               | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | บ้านเลขที่                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `village_no`               | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | หมู่/ซอย/ถนน                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `subdistrict`              | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | ตำบล/แขวง                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `district`                 | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | อำเภอ/เขต                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `province`                 | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | จังหวัด                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `postal_code`              | str\|null                                                                                                                                                                                                                                                                                                                                       | opt | รหัสไปรษณีย์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `key_personnel`            | {`eoc_liaison`:{`name`:str\|null,`phone`:str\|null}?, `medical_lead`:{`name`:str\|null,`phone`:str\|null}?, `kitchen_lead`:{`name`:str\|null,`phone`:str\|null}?}\|null                                                                                                                                                                         | opt | ผู้ประสานงานหลักของศูนย์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `area_m2`                  | num≥0\|null                                                                                                                                                                                                                                                                                                                                     | opt | พื้นที่ปิดรวม (m²) — ใช้คำนวณ m²/คน เทียบ Sphere 3.5 m² minimum; `null` = ยังไม่ได้วัด                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `area_type`                | enum(`indoor`,`outdoor`,`hybrid`)\|null                                                                                                                                                                                                                                                                                                         | opt | ชนิดพื้นที่                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `facilities`               | {`toilets_female`:int≥0?, `toilets_male`:int≥0?, `toilets_accessible`:int≥0?, `showers`:int≥0?, `water_points`:int≥0?, `handwashing_stations`:int≥0?, `car_toilet_accessible`:bool?, `car_toilet_supported`:int≥0?}                                                                                                                             | opt | นับจริงที่ศูนย์; ถ้า `car_toilet_accessible != true` ให้ถือ `car_toilet_supported = null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `common_areas`             | {`central_kitchen`:bool?, `helipad`:bool?, `parking_capacity`:int≥0?, `sub_storage`:[{`id`:str, `name`:str, `types`:[enum(`general`,`baby_food`,`food_dry`,`cooked_food`,`food_cold`,`medical_supplies`,`drinking_water`)] (min 1), `area_m2`:num≥0?, `accepts_donations`:bool (default `false`), `lat`:num\|null (−90..90), `lng`:num\|null (−180..180), `location_note`:str\|null (trim, ≤200)}], `isolation_room`:bool?, `women_child_friendly_space`:bool?, `logistics_area_m2`:num≥0?} | opt | ข้อมูลพื้นที่ส่วนกลาง · `sub_storage` = จุดเก็บของของศูนย์ (schema_v 7 FR; `types[]` = schema_v 8, CR-199): `id` = ULID หรือ `legacy-<index>` (back-fill), immutable ต่อรายการ — ตัวเลือก "สถานที่จัดเก็บ" ในจัดการสต็อก; `types` เรียงลำดับ UI ตาม enum ที่ประกาศ ไม่ใช่ลำดับที่ผู้ใช้เลือก · `accepts_donations`/`lat`/`lng`/`location_note` = จุดรับบริจาค (schema_v 9, CR-205): ติ๊กแล้วต้องมี `lat`+`lng` ที่ไม่ใช่ (0,0); doc ที่ไม่มี key อ่านเป็น `false`/`null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `utilities`                | {`power_source`:enum(`city_grid`,`generator`,`solar`)\|null, `water_source`:enum(`city_water`,`water_tank`,`groundwater`)\|null, `communications`:[enum(`cellular`,`wifi`,`vhf_radio`)], `vhf_channel`:str\|null}                                                                                                                               | opt | utility profile ของศูนย์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `risk`                     | {`elevation_m`:num≥0?, `entrance_description`:str?, `constraints`:str?, `secondary_muster_point`:str?}                                                                                                                                                                                                                                          | opt | ความเสี่ยงและข้อจำกัดเชิงกายภาพ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `zones`                    | [{`code`:str, `name`:str, `capacity`:int>0, `type`:enum(`general`,`male`,`female`,`vulnerable`,`pet`,`quarantine`), `status`:enum(`active`,`closed`), `closed_at`:ts\|null, `closed_by`:str\|null, `reopened_at`:ts\|null, `reopened_by`:str\|null, `reason`:str\|null, `area_m2`:num≥0?, `specifics`:str?, `short_name`:str\|null?, `is_default`:bool?}]           | req | โครงสร้างโซน + state; internal shelter (`is_external = false`) ต้องมี ≥ 1 โซน — ไม่มีให้ระบบเติม「โซนปกติ」(`is_default = true`, `name = โซนปกติ`, `short_name = ปกติ`, `type = general`; ฟอร์มตั้งต้น `capacity = 0` และต้องกรอก `> 0` ก่อนบันทึก · import เติม `capacity = 10`; เปลี่ยนชื่อได้ ลบไม่ได้ที่ UI; ไม่มี key อ่านเป็น `false`, additive ไม่ bump schema_v — [CR-275](../changes/00-baseline/CR-275-shelter-capacity-from-zones.md), #1658); `short_name` = ชื่อย่อโซน ≤10 ตัวอักษร (trim, ว่าง → `null`) พิมพ์บน QR label แทนชื่อเต็ม — staff-only, additive ไม่ bump schema_v ([CR-151](../changes/14-kiosk/CR-151-kiosk-pre-registration-check-in.md) §16, proposed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `food_distribution_points` | [{`id`:str, `name`:str, `note`:str\|null, `lat`:num\|null, `lng`:num\|null}]                                                                                                                                                                                                                                                                    | opt | จุดแจกอาหาร (schema_v 6, CR-128) — `id` = ULID, `name` required, `lat` −90..90 / `lng` −180..180; default `[]`; **staff-only plane** (ไม่ส่งออก public/external API), ไม่ผูก `zones[]`, ไม่มี feature flag                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `parking_points`           | [{`id`:str, `name`:str, `note`:str\|null, `lat`:num\|null, `lng`:num\|null, `vehicles`:[{`type`:enum(`motorcycle`,`car`,`truck`,`boat`), `max_capacity`:int≥0\|null}]}] | opt            | จุดจอดรถ (schema_v 11, [CR-253](../changes/00-baseline/CR-253-shelter-parking-points.md)) — default `[]`; `id` ไม่ว่างและไม่เปลี่ยนเมื่อแก้ชื่อ/หมายเหตุ/พิกัด/รถ (ULID ตอนเพิ่มใหม่) · `name` trim แล้วไม่ว่าง · `note`, `lat`, `lng` ไม่บังคับ (จุดที่ยังไม่ปักหมุดบันทึกได้) · `lat` ∈ −90..90, `lng` ∈ −180..180 · ภายในจุดเดียวกัน `vehicles[].type` ซ้ำกันไม่ได้ · ประเภทรถและความจุรวมของศูนย์ **คำนวณตอนอ่าน** ไม่เก็บเป็น field: มีจุดที่ `vehicles` ไม่ว่าง → ใช้ประเภทที่ปรากฏและผลรวม `max_capacity` ของจุด (ข้าม `null`; ทุกจุดเป็น `null` → `null`) · ไม่มีจุดที่ระบุรถ → ใช้ `parking_policy.supported_vehicles` เดิม · `parking_policy.availability = none` → ไม่มีที่จอดรถ แต่ไม่ลบจุดที่บันทึกไว้ · `note` แสดงต่อสาธารณะ ห้ามใส่ข้อมูลส่วนบุคคล |
| `admission_policy`         | {`supported_vulnerable_groups`:[str], `pet_policy`:{`policy`:enum(`no_pets`,`conditional`)\|null, `categories`:[{`category`:enum(`small_general`,`large_dog`,`livestock`), `conditions`:[str]?, `max_capacity`:int≥0?, `location`:str?, `other`:str?}]}}                                                                                        | opt | section นโยบายการรับผู้อพยพ/สัตว์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `luggage_policy`           | {`limitation`:enum(`no_limit`,`limited`)\|null, `max_per_family`:int≥0\|null, `rules`:[enum(`valuables_self_responsibility`,`no_hazardous_items`,`no_large_appliances`,`has_temp_storage_service`)], `rules_other`:str\|null}                                                                                                                   | opt | section นโยบายทรัพย์สิน/สัมภาระ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `parking_policy`           | {`availability`:enum(`none`,`available`)\|null, `supported_vehicles`:[{`type`:enum(`motorcycle`,`car`,`truck`,`boat`), `max_capacity`:int≥0\|null}], `rules`:[enum(`no_liability`,`first_come_first_served`,`key_deposit_required`,`no_blocking_emergency_lane`,`ev_emergency_charging`)], `rules_other`:str\|null}                             | opt | section นโยบายยานพาหนะ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `feature_flags`            | {`allow_pets`:bool, `allow_vehicles`:bool, `allow_assets`:bool, `public_donations_enabled`:bool, `enable_medical_screening`:bool, `accepts_pre_registration`:bool, `kiosk_phone_check_in_enabled`:bool, `kiosk_walk_in_registration_enabled`:bool, `kiosk_thaid_check_in_enabled`:bool, `public_visible`:bool, `accepts_referrals`:bool}                                                         | opt | default `allow_* = false`, `public_donations_enabled = true` (CR-048), `enable_medical_screening = false` (CR-106), `accepts_pre_registration = false`, `kiosk_phone_check_in_enabled = false` ([draft CR kiosk phone check-in toggle](../changes/draft-kiosk-phone-check-in-toggle.md)), `kiosk_walk_in_registration_enabled = false` ([CR-149](../changes/CR-149-kiosk-walk-in-registration.md)), `kiosk_thaid_check_in_enabled = false` ([CR-163](../changes/14-kiosk/CR-163-kiosk-thaid-check-in.md)), `public_visible = true` / `accepts_referrals = true` ([CR-251](../changes/12-public/CR-251-shelter-visibility-referral-intake.md)); ควบคุมฟีเจอร์ลงทะเบียน การคัดกรองการแพทย์ การรับลงทะเบียนล่วงหน้าจากหน้าสาธารณะ การแสดงผลบน Public Needs Board และช่องทางรายงานตัวด้วยเบอร์โทรและการลงทะเบียนหน้างานที่ Kiosk เมื่อไม่พบข้อมูลบัตร (phone ปิด = ซ่อนการ์ดเบอร์ + lookup `source:'phone'` ตอบ 403 `KIOSK_METHOD_DISABLED`; walk-in ปิด = ไม่เสนอทางลงทะเบียนใหม่ที่ตู้; ThaiD ปิด = ซ่อนการ์ด ThaiD บนตู้ + `/kiosk/thaid` redirect กลับ `/kiosk` + endpoint `scanner/kiosk/thaid/session`, lookup/check-in `source:'thaid'` ตอบ 403 `KIOSK_METHOD_DISABLED` — การ์ดเปิดได้เมื่อ flag นี้ **และ** `config:app.thaid_registration_enabled` เปิดคู่กัน; doc เดิมที่ไม่มี key อ่านเป็น `false` ยกเว้น `public_visible` / `accepts_referrals` อ่านเป็น `true`; `public_visible = false` = worker ลบ projection ทั้งหมดของศูนย์จาก public plane (ทางเดียวกับ `cancelled`); `accepts_referrals = false` = เลือกเป็นปลายทาง referral `capacity` ไม่ได้ + create/accept ตอบ 422 (reject/close ยังได้); เพิ่ม key แบบ additive ไม่ bump `schema_v`) |
| `edge_url`                 | str\|null                                                                                                                                                                                                                                                                                                                                       | sys | base URL ของ LAN Edge fallback ศูนย์นั้น — ใช้เมื่อ WAN/central เข้าไม่ได้; ไม่ใช่ normal client remote                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `opened_at` / `closed_at` | ts / ts\|null | sys | `closed_at` = จุดเริ่มนาฬิกา retention ของ public plane (data-model §7, [CR-183](../changes/11-famsearch/CR-183-closed-shelter-search-retention.md)): PATCH back-office shelter stamp `closed_at` = เวลาปัจจุบัน (ISO UTC) โดย server เมื่อ `operation_status` เปลี่ยนเป็น `closed` และยังไม่มีค่า — ไม่รับค่าจาก client; เปลี่ยนจาก `closed` เป็นสถานะอื่น → `closed_at = null` (ปิดใหม่ = นับใหม่); แก้ field อื่นของศูนย์ปิดต้องไม่ reset `closed_at`. นำเข้า CSV ห้ามตั้ง `operation_status = closed` (ปฏิเสธแถว) — ปิดศูนย์ได้จากหน้า staff เท่านั้น. ศูนย์ `closed` legacy ที่ไม่มีค่า backfill ด้วย `pnpm migrate:shelter-closed-at` (ไม่ bump `schema_v`) |
| `created_by` / `updated_by` | str / str | sys | `_users` name ของผู้สร้าง / ผู้เขียนครั้งล่าสุด ([CR-259](../changes/01-core/CR-259-audit-log.md)) · `created_by` immutable · `updated_by` ประทับทุกครั้งที่เขียนผ่าน `updateMaster` พร้อม `updated_at` · import = `imported_by` · seed = `system:seed` · doc ก่อน CR-259 ไม่มี key → อ่านเป็น `null` |
| `deleted_at` / `deleted_by` | ts\|null / str\|null | sys | soft delete ([CR-277](../changes/01-core/CR-277-shelter-soft-delete.md), schema_v 13) — เวลา / `_users` name ของ SA ที่ลบ · เขียนผ่าน `POST /api/back-office/shelter/[code]/delete` เท่านั้น · restore ตั้งกลับเป็น `null` · ค่าที่ client ส่งมาทาง PATCH ถูกทิ้ง |

**Migration (schema_v 3 → 4):** additive default-fill บน read/write — field ใหม่เติม `null`/`[]`/default object ตาม domain schema; `status` เดิม migrate เป็น `operation_status` (`open`→`active`, `closed`→`closed`).

**Migration (schema_v 4 → 5, CR-067):** `site_kind` เป็น required สำหรับ shelter ที่สร้าง/เขียนใหม่. Reader ของเอกสาร v4 ที่ไม่มี field ให้ default เป็น `evacuation_center` แบบ lazy; ไม่บังคับ backfill batch. เมื่อเอกสารเดิมถูกเขียนใหม่ ให้ persist `site_kind` และ `schema_v: 5`. `code` ยังคงใช้ pattern `SH\d{3,}` และ database name `shelter_{code}`; ไม่มี sequence `HH` แยก.

**Migration (schema_v 5 → 6, CR-128):** purely additive — `food_distribution_points` เป็น array ใหม่ default `[]`. Reader ของเอกสาร v5 ที่ไม่มี field ให้ default-fill `[]` แบบ lazy; ไม่บังคับ backfill batch. เมื่อเขียนใหม่ stamp `schema_v: 6`; `scripts/migrate-shelter.ts` re-stamp เอกสารเดิมเป็น v6 พร้อมเติม `[]`. ไม่มี rename/semantic change.

**Migration (schema_v 6 → 7, CR-139):** reader เติม `common_areas.sub_storage[].id = legacy-<index>` ให้รายการที่ไม่มี `id` แบบ deterministic (อ่านซ้ำได้ค่าเดิมจนกว่าจะเขียน) แล้ว stamp `schema_v: 7`; เขียนใหม่ = persist ค่านั้น. `scripts/migrate-shelter.ts` persist ให้เอกสารเดิมทั้งหมด. ห้าม mint ULID ตอนอ่าน เพราะ ledger อาจอ้าง `id` ที่ไม่เคยถูกเขียนลง doc.

**Migration (`site_kind` → master code, [CR-198](../changes/01-core/CR-198-shelter-site-kind-master-data.md)):** ไม่ bump `schema_v` (CR-198 D-1) และไม่ migrate ข้อมูล — ชื่อ field และชนิดใน storage (string) คงเดิม, code เดิม `evacuation_center` (default) + `host_house` เป็น item ใน seed `master_data:site_kind` (§3.3) จึงทำให้ doc เดิมทุกตัวยัง valid. Zod `siteKindSchema` ตรวจรูปแบบ `^[a-z0-9_]+$` เท่านั้น; การตรวจ code `active` อยู่ที่ฝั่งเขียน (ฟอร์ม / BFF / import). Deploy ต้องรัน `pnpm seed:master` ก่อนเปิดใช้ฟอร์ม — ไม่มี doc `master_data:site_kind` → dropdown ว่างและบันทึกศูนย์ไม่ได้.

**Migration (schema_v 8 → 9, CR-205):** additive — reader เติมค่าเริ่มต้นให้จุดเก็บที่ไม่มี key (`accepts_donations = false`, `lat = lng = location_note = null`) โดยดูจาก key ที่ขาด ไม่ดูจาก `schema_v`; เขียนครั้งถัดไป persist ค่าเหล่านั้นและ stamp `schema_v: 9` · ไม่มี batch script · แต่ละขั้นของ chain stamp เลขของตัวเอง (`migrateV7ToV8` stamp 8, `migrateV8ToV9` stamp ค่าปัจจุบัน) เพื่อไม่ให้ doc v7 ข้ามขั้น 8 → 9

**Migration (schema_v 9 → 10, CR-252):** additive — reader อ่าน doc ที่ไม่มี `is_external` เป็น `false` และ `external_url` เป็น `null`; เขียนครั้งถัดไป stamp `schema_v: 10` · ไม่มี batch migration script · ไม่แตะ `validate_doc_update` / `REGISTRY_DESIGN_VERSION` · worker `PROJECTION_VERSION` bump → re-project `public_shelters` ครั้งเดียวหลัง deploy
**Migration (schema_v 10 → 11, CR-253):** additive — reader เติม `parking_points = []` เมื่อไม่มี key และ `vehicles = []` ให้จุดที่ไม่มี (ดูจาก key ที่ขาด ไม่ดูจาก `schema_v`); คืน object เดิมเมื่อไม่มีอะไรขาด เขียนครั้งถัดไป persist ค่าเหล่านั้นและ stamp `schema_v: 11` · ไม่มี batch script · ไม่แตะ `parking_policy.supported_vehicles` (ไม่ย้าย ไม่ลบ ไม่แปลงค่า) · ขั้น v9 → v10 ของ CR-252 ต้องอยู่ก่อนขั้นนี้ใน chain
**Migration (CR-259, ไม่ bump `schema_v`):** additive — ไม่มี batch script และไม่ backfill · reader อ่าน `created_by` / `updated_by` ที่ไม่มีเป็น `null` · การเขียนครั้งถัดไปประทับ `updated_by` แต่ไม่เติม `created_by` ย้อนหลัง

### 3.2 `config` — `config:app` (singleton)

| Field                            | ชนิด                                       | default   | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public_otp_required`            | bool                                       | `false`   | risk-based — เปิดเมื่อโดน spam                                                                                                                                                                                                                                                                                                                                    |
| `recaptcha_enabled`              | bool                                       | `true`    | operator kill-switch reCAPTCHA; ต้องมี key ใน env ด้วยเมื่อ ON                                                                                                                                                                                                                                                                                                    |
| `thaid_registration_enabled`     | bool                                       | `true`    | operator kill-switch ThaID ทุก mode ยกเว้น `stepup` (pre-register, login, link, member_scan, kiosk_check_in); mode `kiosk_check_in` อ่านแบบ **fail closed** — อ่าน `config:app` ไม่ได้ = ปิด และต้องเปิดคู่กับ shelter `feature_flags.kiosk_thaid_check_in_enabled` ([CR-163](../changes/14-kiosk/CR-163-kiosk-thaid-check-in.md)); mode อื่นคง fail open ตามเดิม; ยัง gate ปุ่ม ThaiD บน Station 1 (`/onsite/people/new`) ด้วย — ใช้ flow QR ข้ามเครื่องแบบ `member_scan` ได้ทั้งหัวหน้าครอบครัวและสมาชิก (หัวหน้าครอบครัวเฉพาะ mode create — ซ่อนตอน onsite report-in; ไม่ทับที่อยู่ของครอบครัวที่เลือก join). กติกา autofill (ทุก channel): ช่องที่ ThaiD ส่งว่าง/`null` ไม่ทับค่าที่กรอกไว้ (decision sync 2026-10-28, #588) |
| `password_login_enabled`         | bool                                       | `false`   | แสดงฟอร์ม username/password บน `/login`; OFF = แสดงเฉพาะ Google/ThaID — `/admin-login` ใช้ได้เสมอ ([CR-141](../changes/01-core/CR-141-oauth-first-login-link.md))                                                                                                                                                                                                 |
| `duplicate_hint_threshold`       | num 0–1                                    | `0.8`     | soft-match registration                                                                                                                                                                                                                                                                                                                                           |
| `donation_reservation_ttl_hours` | int                                        | `72`      | —                                                                                                                                                                                                                                                                                                                                                                 |
| `device_db_ttl_days`             | int                                        | `30`      | อายุ local db บน device                                                                                                                                                                                                                                                                                                                                           |
| `retention_months_after_close` | int | `3` | public plane retention (`public_persons`) ของศูนย์ปิด — ไม่ใช่ระยะเก็บข้อมูลใน CouchDB (CouchDB = 2 ปี, data-model §7) · sync worker อ่านจาก `registry` `config:app` โดยตรงทุกรอบ retention เพื่อลบ `public_persons` ของศูนย์ปิดเมื่อครบ `closed_at` + ค่านี้ (เดือน); อ่านไม่ได้/ค่าผิด → ใช้ `3`; ไม่อยู่ใน public allow-list `PUBLIC_APP_CONFIG_FIELDS` ([CR-183](../changes/11-famsearch/CR-183-closed-shelter-search-retention.md)) |
| `fam_search_max_results`         | int                                        | `10`      | —                                                                                                                                                                                                                                                                                                                                                                 |
| `banner_enabled`                 | bool                                       | `false`   | ([CR-142](../changes/01-core/CR-142-configurable-system-banner.md)) system banner master switch (bottom of every route); แสดงเมื่อ ON **และ** `banner_message` ไม่ว่าง                                                                                                                                                                                            |
| `banner_message`                 | string ≤120                                | `''`      | trim, ห้ามขึ้นบรรทัดใหม่; ว่าง = ไม่แสดง banner แม้ `banner_enabled=true`                                                                                                                                                                                                                                                                                         |
| `banner_variant`                 | enum `success\|warning\|destructive\|info` | `warning` | สี banner; ค่านอก enum → reader fallback `warning`, PUT reject (422)                                                                                                                                                                                                                                                                                              |

---

### 3.3 `master_data` — two-tier: `master_data:{master_type}` (global) / `master_data:{master_type}:{shelter_code}` (shelter-local) · **schema_v 4**

> **schema_v 4** — item display names are bilingual (`label_th` + `label_en`); new items require
> a user/seed-supplied snake_case `code` (no auto `item_{ulid}`). Legacy `item_*` codes may be
> renamed to a slug on edit. Seed uses semantic `SeedItemDef.key` as `code` for all 7 types.
> **schema_v 3** — เพิ่ม item field `status`; ลบ `excluded_codes` (mechanism ทิ้งทั้งหมด); item `code`
> ที่สร้างใหม่เป็น **ULID** (`item_{ulid}`) แทน slug. [CR-049](../changes/CR-049-shelter-scope-backoffice-vs-system-management.md).
> schema_v 2 — baseline two-tier (`shelter_code?` + `excluded_codes?` override-merge) — **แนวทางนี้ถูกยกเลิกโดย CR-049**
> (แทนด้วย concat, ดูด้านล่าง); schema_v 1 — global-only (CR-012).

> **Two tiers, deterministic `_id`, ไม่มี ULID ที่ระดับ doc:**
>
> - **Global** — `_id = "master_data:{master_type}"` (ไม่มี `shelter_code`) — central-managed, canonical
>   ข้ามศูนย์, จัดการที่ **System Management** (SA only write; ทุก authenticated role อ่านได้)
> - **Shelter-local** — `_id = "master_data:{master_type}:{shelter_code}"` (มี `shelter_code`) — จัดการที่
>   back-office ของศูนย์นั้น (SA + `shelter_manager` ของศูนย์ตน write)
>
> `_id` ยังเป็น deterministic ทั้งคู่ (ไม่เปลี่ยนเป็น ULID) — กัน doc ซ้ำต่อ type/ศูนย์ และรักษา
> idempotent re-seed. pull ลง device; edge fallback replica ต้อง include global doc ด้วย (ไม่มี `shelter_code`)
> มิฉะนั้นศูนย์ offline จะไม่เห็น global master data.

| Field          | ชนิด                                                                                                                                                           | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `master_type`  | enum(7 types)                                                                                                                                                  | req | `vulnerable_group` \| `housing_type` \| `shelter_type` (ประเภทอาคาร) \| `volunteer_skills` \| `chronic_disease` (CR-186 — global-only) \| `allergy` (CR-187 — global-only) \| `site_kind` (ประเภทศูนย์; CR-198 — global-only) (CR-137 — ตัด `health_condition`, `dietary_restrictions`, `pet_types`, `house_damage`, `municipality_zone`, `community`) |
| `shelter_code` | str?                                                                                                                                                           | opt | มีเฉพาะ doc tier shelter-local — ระบุศูนย์เจ้าของ; ไม่มี field นี้ = global doc                                                                                                                                                                                                                                                                        |
| `items`        | [{`code`:str, `label_th`:str, `label_en`:str, `is_default`:bool, `status`:enum(`active`,`inactive`), `parent_code`:str?, `category`?:str, `description`?:str}] | req | ≥0 items; `code` = user/seed snake_case (`^[a-z0-9_]+$`), unique per type — **required on create** (no ULID fallback); slug codes immutable on edit; legacy `item_*` codes may be renamed once; `label_th` + `label_en` both required (trim, min 1); `parent_code` optional (legacy hierarchy; ไม่มี consumer หลัง CR-137)                             |

**Seed — `vulnerable_group` active set (CR-112):**
`bedridden`, `dialysis`, `wheelchair`, `psychiatric`, `elderly_dependent`, `infant`, `young_child`, `pregnant`, `vision_impaired`, `hearing_impaired`, `disability_other`, `chronic_illness`

**Hard migrate map (CR-112):** `elderly` → `elderly_dependent`; `disabled` → `disability_other`; `chronic_illness` คงรหัส

**Pets (CR-137):** `pets[].species` เป็น domain enum `dog \| cat \| other` — **ไม่** ใช้ `master_data:pet_types` (type ถูกลบ; public `/config/pet-types` ถูกลบ)

**Seed — `site_kind` (CR-198):** global-only — ห้ามมี shelter-local doc `master_data:site_kind:{shelter_code}`
(writer ปฏิเสธ; back-office แสดง read-only; SA จัดการที่ `/system-management/master-data`). ค่าที่ `shelter.site_kind` (§3.1) อ้าง.
ปิดใช้ item ได้ (`status: inactive`) แต่ห้ามลบออกจาก `items` — code ที่ศูนย์อ้างอยู่ต้อง resolve label ได้เสมอ.
`evacuation_center` (default), `host_house` — code เดิมจาก CR-067 ·
`test_center` ("ศูนย์ทดสอบ" — decision sync 2026-11-24): ประเภทปกติ ไม่มีพฤติกรรมพิเศษ — ไม่ถูกซ่อนจาก public / summary; **Partner API EXT-002/003 ส่งเฉพาะ `evacuation_center` / `host_house`** (decision sync 2026-11-27, partner-api v3.4) จึงไม่ส่ง `test_center`;
seed เปิดเป็น `active` ใหม่ทุกครั้งที่รัน `seed:master`
(labels: [`docs/master-data/README.md`](../master-data/README.md) §1.3)

**Seed — `allergy` (CR-187):** global-only — ห้ามมี shelter-local doc `master_data:allergy:{shelter_code}`
(writer ปฏิเสธ; back-office แสดง read-only). ไม่มี item `other` — สิ่งที่แพ้นอกรายการ (เช่น ยา) เก็บเป็น free text ใน `medical.allergies` (§1.2).
`seafood`, `milk`, `egg`, `wheat`, `nuts`
(labels: [`docs/master-data/README.md`](../master-data/README.md) §1.3)

**Seed — `chronic_disease` (CR-186):** global-only — ห้ามมี shelter-local doc `master_data:chronic_disease:{shelter_code}`
(writer ปฏิเสธ; back-office แสดง read-only). ไม่มี item `other` — โรคนอกรายการเก็บเป็น free text ใน `medical.conditions` (§1.2).
`diabetes`, `hypertension`, `heart_disease`, `kidney_disease`, `asthma`, `dyslipidemia`, `stroke`, `copd`, `cancer`, `epilepsy`, `hiv`, `psychiatric_disorder`
(labels: [`docs/master-data/README.md`](../master-data/README.md) §1.3)

**Seed — `housing_type` active (CR-112):**

| key              | label_th                                                           | label_en                                              |
| ---------------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| `owned_house`    | บ้านตนเอง                                                          | Owned house                                           |
| `rented_house`   | บ้านเช่า                                                           | Rented house                                          |
| `condo`          | คอนโดมิเนียม                                                       | Condominium                                           |
| `apartment_dorm` | อะพาร์ตเมนต์/หอพัก                                                 | Apartment / dormitory                                 |
| `homeless`       | ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด) | No fixed residence (no house number or fixed address) |

**Item shape:**

```ts
interface MasterDataItem {
  code: string; // user/seed snake_case — required on create; slug immutable; legacy item_* renamable
  label_th: string; // Thai display, editable
  label_en: string; // English display, editable
  is_default: boolean; // 1 item per type = true (enforce)
  status: "active" | "inactive"; // default 'active'; soft-delete = set 'inactive' (ดูด้านล่าง)
  parent_code?: string; // optional legacy; unused after CR-137
}
```

**Display helper:** `formatMasterLabel(item, lang)` — `lang === 'en'` → `label_en` (fallback `label_th` → `code`); else `label_th` (fallback `label_en` → `code`). Domain is pure — UI passes `langState.current`.

**Resolution / consumption (`scope: "global" | "shelter" | "effective"`):**
`scope: "effective"` คืนค่าด้วย **concat ล้วนๆ**: `global.items ++ shelterLocal.items`
— **ไม่มี dedup, ไม่มี override/merge ตาม code**. Global item เป็น **read-only** ที่ back-office (แก้/toggle
ได้เฉพาะที่ System Management, SA only); shelter-local item แก้/toggle ได้ที่ back-office ของศูนย์ตนเอง.
(แนวทางเดิม override-merge + `excluded_codes` ของ schema_v 2 **ถูกยกเลิก** — ดู CR-049 เหตุผล code collision)

**Soft-delete (`status`):** การ "ลบ" item = set `status: 'inactive'` — item **ยังอยู่ใน array เดิม**
(ไม่ hard-delete) เพื่อให้ record ที่อ้าง `code` นั้นอยู่แล้ว resolve label ได้ตลอด. Consumer ที่สร้าง
selection (dropdown ตอนเลือกค่าใหม่) กรองเฉพาะ `status === 'active'`; consumer ที่ทำ display/resolve
label (แสดงค่าที่บันทึกไว้แล้ว) **ไม่กรอง** — ใช้ `formatMasterLabelByCode(code, items, lang)` ตรงๆ
ไม่ว่า `status` จะเป็นอะไร. doc เดิม (schema_v ≤2) ที่ไม่มี `status` ต่อ item ให้ default เป็น `active` ตอนอ่าน.

**CR-137:** `municipality_zone` / `community` ไม่ใช่ master types แล้ว — เป็น free-text บน household/shelter. ค่าเก่าที่เป็น code จาก seed เดิมโชว์ตามที่เก็บ (ไม่ auto-migrate เป็น label). Orphan `master_data:{removed_type}` docs ใน CouchDB ถูกละเว้นโดย enum — cleanup นอก scope ของ CR นี้.

**Migration (schema_v 2 → 3, CR-049):** เพิ่ม `status` ต่อ item (doc เดิมไม่มี → default `active` ตอนอ่าน);
ลบ `excluded_codes` ออกจาก schema (doc เดิมที่ยังมี field นี้ถูก ignore ตอนอ่าน — ไม่ error, ไม่ backfill
ลบทิ้ง); write ใหม่ทั้งหมด stamp `schema_v: 3`. ไม่มี production data ณ วันที่ bump → dev/staging reset ได้
ตาม pattern CR-019/CR-031 ไม่บังคับ migration script.

**Migration (schema_v 3 → 4):** lift single `label` → `label_th` + `label_en` (ทั้งคู่ = ค่าเดิมถ้ามีแค่ภาษาเดียว);
stamp `schema_v: 4`. Writer / seed ใหม่ใช้ bilingual เสมอ. Re-seed เขียนทับ seed-owned `item_*` → semantic
`d.key` เมื่อ key ยังว่าง. ไม่ rewrite FK บน people/shelter/volunteer เมื่อแก้ legacy code.

**Index:** `(master_type)` — global unique 1 doc ต่อ type; `(master_type, shelter_code)` — shelter-local unique 1 doc ต่อ type ต่อศูนย์

---

### 3.4 `location_province` — `location_province:{province}` · **schema_v 1** (CR-037)

> ข้อมูลอ้างอิงเขตการปกครองไทย (จังหวัด/อำเภอ/ตำบล + รหัสไปรษณีย์). central-managed, pull ลง device;
> edge fallback replica. `_id` เป็น deterministic hierarchical key จาก natural name path → re-seed
> idempotent (ไม่ใช้ ULID). โมเดล MongoDB-style: doc ลูกอ้าง `_id` พ่อผ่าน field + Mango index.

| Field  | ชนิด | req | หมายเหตุ              |
| ------ | ---- | --- | --------------------- |
| `name` | str  | req | ชื่อจังหวัด (ภาษาไทย) |

### 3.5 `location_district` — `location_district:{province}:{district}` · **schema_v 1** (CR-037)

| Field         | ชนิด | req | หมายเหตุ                                        |
| ------------- | ---- | --- | ----------------------------------------------- |
| `name`        | str  | req | ชื่ออำเภอ/เขต                                   |
| `province`    | str  | req | ชื่อจังหวัดแม่ (denormalized, immutable)        |
| `province_id` | str  | req | `_id` ของ `location_province` แม่ (foreign key) |

### 3.6 `location_subdistrict` — `location_subdistrict:{province}:{district}:{subdistrict}` · **schema_v 1** (CR-037)

| Field         | ชนิด | req | หมายเหตุ                                                 |
| ------------- | ---- | --- | -------------------------------------------------------- |
| `name`        | str  | req | ชื่อตำบล/แขวง                                            |
| `province`    | str  | req | ชื่อจังหวัด (denormalized)                               |
| `district`    | str  | req | ชื่ออำเภอ (denormalized)                                 |
| `district_id` | str  | req | `_id` ของ `location_district` แม่ (foreign key)          |
| `zipcode`     | int  | req | รหัสไปรษณีย์ 5 หลัก (10100–96220 — lossless เป็น number) |

**Seed:** `pnpm seed:thailand` (`frontend/scripts/seed-thailand-location.ts`, แยกจาก `pnpm seed` หลัก)
อ่าน `frontend/static/data/thailand_location_data.json` (7,426 ตำบล / 928 อำเภอ / 77 จังหวัด) → bulk
insert. Idempotent: `_id` เป็น deterministic → re-seed ไม่เกิด duplicate. BFF `/api/v1/thailand-location/*`
อ่านจากที่นี่.

**Index:** `(province_id)` — list อำเภอในจังหวัด · `(district_id)` — list ตำบลในอำเภอ

---

### 3.7 `shelter_import_log` — `shelter_import_log:{ulid}` · **schema_v 3** · **append-only** (CR-039, CR-077)

Log 1 doc ต่อ 1 batch ของการ import ศูนย์พักพิงจาก Excel. envelope กลาง (ไม่มี `shelter_code` —
เป็น private audit doc). เขียนหลังแต่ละ terminal attempt ของ job เสร็จ; retry จะสร้าง log ใหม่และไม่แก้ย้อนหลัง.
เอกสารใหม่อยู่ใน database `shelter_import_audit` ซึ่งให้สิทธิ์เฉพาะ CouchDB `_admin`; การอ่านประวัติผ่าน
SA-only BFF เท่านั้น เพื่อไม่ให้ log ใหม่ถูกอ่านข้ามขอบเขตจาก `registry`. log รุ่นเก่าที่อยู่ใน `registry`
ยังเป็น legacy data และยังไม่ถูกย้ายในรอบนี้.

| Field           | ชนิด            | req             | หมายเหตุ                                               |
| --------------- | --------------- | --------------- | ------------------------------------------------------ |
| `job_id`        | str             | req             | `_id` เต็มของ `shelter_import_job` ที่เป็นต้นทาง       |
| `attempt`       | int             | req             | ลำดับ terminal attempt ของ job เริ่มที่ 1              |
| `source`        | enum(`shelter`) | req             | ชนิดข้อมูลที่ import (ตอนนี้มีแค่ shelter)             |
| `filename`      | str             | req             | ชื่อไฟล์ที่อัปโหลด                                     |
| `imported_by`   | str             | req             | `name` ของผู้ import (จาก session)                     |
| `total_rows`    | int             | req             | จำนวนแถวข้อมูล (ไม่รวม header)                         |
| `success_count` | int             | req             | สร้าง + อัปเดตสำเร็จ (`created_count + updated_count`) |
| `updated_count` | int             | req (default 0) | จำนวนศูนย์ที่ถูกอัปเดตเพราะชื่อซ้ำ — **v2**            |
| `skipped_count` | int             | req (default 0) | จำนวนแถวที่ข้ามเพราะชื่อซ้ำ — **v2**                   |
| `error_count`   | int             | req             | จำนวนแถวที่ล้มเหลว (validation + server)               |
| `results`       | array           | req             | ผลราย row — ดูรูปด้านล่าง                              |
| `started_at`    | str (ISO)       | req             | เวลาเริ่ม commit                                       |
| `finished_at`   | str (ISO)       | req             | เวลาเสร็จ                                              |

`results[]`: `{ row: int, name: str|null, status: 'created'|'updated'|'skipped_duplicate'|
'validation_error'|'server_error', code?: str (เมื่อ created/updated/skipped), existing_code?: str
(ศูนย์เดิมที่ถูกอัปเดตหรือถูกข้าม), errors?: [{ column: str, message: str, sheet?: str, line?: int }] }`

**ขอบเขตของ `results[]` (CR-077):** เก็บไม่เกิน **200 แถวแรก** และ `message` ยาวไม่เกิน **200 ตัวอักษร**
(เกินแล้วตัดท้ายด้วย `…`) — กันไม่ให้ doc บวมและกันไม่ให้ข้อความที่ยกค่าจากเซลล์ติดลงไปทั้งก้อน.
`total_rows` / counters ยังนับครบทุกแถวเสมอ.

**v1 → v2 (CR-077, additive):** doc รุ่น v1 ไม่มี `updated_count` / `skipped_count` — อ่านกลับได้ตามปกติ
(Zod ใส่ค่า default 0). **v2 → v3 (async import):** เพิ่ม `job_id` / `attempt` เพื่อผูก log กับ job และ
แยก retry แต่ละครั้งเป็นเอกสารใหม่. Reader เดิมยังอ่าน log เก่าได้; การจัดการ legacy log เป็นงานแยกต่างหาก.

**เขียน/อ่าน:** server เท่านั้นผ่าน `adminRaw`; browser อ่านผ่าน
`GET /api/back-office/shelter-import/logs` ซึ่งตรวจ `system_admin` หรือ CouchDB `_admin` และคืน projection
สำหรับ history เท่านั้น. ห้ามให้ browser เปิด CouchDB `shelter_import_audit` โดยตรง.

### 3.8 `shelter_import_job` — `shelter_import_job:{sha256}` · **schema_v 1** (async import)

เอกสาร durable สำหรับการ import Excel หนึ่งงาน อยู่ใน DB ส่วนตัว `shelter_import_queue` ไม่ใช่
`registry` เพราะ item มี payload ที่ใช้ประมวลผลต่อและห้ามเปิดให้ client อ่าน. DB นี้ให้สิทธิ์เฉพาะ
`_admin` เท่านั้น. Item ต้องถูก stage ให้ครบก่อนจึง publish job ให้ worker มองเห็น;
การ claim/update ใช้ `_rev` แบบ CAS และ lease expiry. `_id` ผูกกับ actor และ `Idempotency-Key`
ด้วย SHA-256 เพื่อให้ retry คำขอเดิมไม่สร้างงานซ้ำ โดยไม่เก็บ raw key.

| Field                        | ชนิด                                                                   | req | หมายเหตุ                                                    |
| ---------------------------- | ---------------------------------------------------------------------- | --- | ----------------------------------------------------------- |
| `filename`                   | str                                                                    | req | ชื่อไฟล์ต้นทาง                                              |
| `imported_by`                | str                                                                    | req | actor จาก session ของ system admin (ห้ามรับจาก client)      |
| `duplicate_action`           | enum(`skip`,`update`)                                                  | req | วิธีจัดการชื่อศูนย์ซ้ำ                                      |
| `total`                      | int                                                                    | req | จำนวน item ทั้งหมด                                          |
| `pending` / `running`        | int                                                                    | req | snapshot จำนวน item ที่ยังรอ/กำลังทำ                        |
| `succeeded`                  | int                                                                    | req | รวมสถานะ `created` + `updated`                              |
| `failed` / `skipped`         | int                                                                    | req | รวม validation/server failure และ duplicate skip            |
| `status`                     | enum(`staging`,`queued`,`running`,`completed`,`completed_with_errors`) | req | `staging` ยังไม่ visible ต่อ worker; state อื่นของ job      |
| `attempt`                    | int                                                                    | req | terminal attempt เริ่มที่ 1; retry เพิ่มค่า                 |
| `audit_log_id`               | str                                                                    | opt | `_id` ของ log terminal attempt ที่จะเขียนแบบ append-only    |
| `audit_logged`               | bool                                                                   | opt | `true` เมื่อเขียน audit log สำเร็จ                          |
| `retry_pending`              | bool                                                                   | opt | marker ชั่วคราวระหว่าง requeue เพื่อให้ worker recovery ได้ |
| `started_at` / `finished_at` | ts                                                                     | sys | เวลาเริ่ม/จบงาน                                             |

`created_at`, `updated_at`, `created_by` ใช้ common envelope. Status API อ่านอย่างเดียวและคืน `ETag`
จาก `_rev`; การสร้าง audit log เป็น state transition ของ worker ไม่ใช่ side effect ของ status GET.

### 3.9 `shelter_import_item` — `shelter_import_item:{job_key}:{row_6_digits}` · **schema_v 1**

หนึ่งแถวของ `shelter_import_job` ใน `shelter_import_queue`; เช่น
`shelter_import_item:{job_key}:000002`. `input` เก็บไว้ฝั่ง server เท่านั้นและไม่คืนจาก status API.
`job_id` ต้องเก็บ full job `_id` (`shelter_import_job:{key}`).

| Field              | ชนิด                                                                                | req | หมายเหตุ                                                        |
| ------------------ | ----------------------------------------------------------------------------------- | --- | --------------------------------------------------------------- |
| `job_id`           | str                                                                                 | req | job ต้นทางแบบ full `_id`                                        |
| `row`              | int>0                                                                               | req | เลขแถวใน workbook                                               |
| `name`             | str\|null                                                                           | req | ชื่อศูนย์จากแถว                                                 |
| `input`            | object                                                                              | opt | payload ที่ server validate แล้ว; มีเฉพาะ item ที่พร้อมประมวลผล |
| `status`           | enum(`pending`,`running`,`created`,`updated`,`skipped`,`failed`,`validation_error`) | req | สถานะรายแถว                                                     |
| `attempts`         | int                                                                                 | req | จำนวนครั้งที่ถูก claim                                          |
| `max_attempts`     | int                                                                                 | req | ค่าคงที่ปัจจุบัน `3`                                            |
| `lease_until`      | ts                                                                                  | opt | หมดอายุแล้ว worker อื่น reclaim ได้                             |
| `worker_id`        | str                                                                                 | opt | worker ที่ถือ lease ปัจจุบัน                                    |
| `claim_token`      | str                                                                                 | opt | fencing token ของ claim ครั้งนั้น                               |
| `dead_lettered_at` | ts                                                                                  | opt | เติมเมื่อ attempts ถึง limit แล้วไม่ retry ต่อ                  |
| `code`             | str                                                                                 | opt | shelter code เมื่อสร้าง/อัปเดต/ข้ามสำเร็จ                       |
| `errors`           | array                                                                               | opt | `{column,message,sheet?,line?}`                                 |

การ claim และผลลัพธ์ต้องชนะ `_rev` ของ CouchDB และต้องตรง `claim_token`; worker เก่าที่ lease ถูก
reclaim แล้วจึงเขียนทับผลของ worker ใหม่ไม่ได้.

### 3.10 `shelter_counter` — `counter:shelter` · **schema_v 1**

ตัวนับกลางสำหรับ mint `shelter.code` แบบ sequential อยู่ใน `registry` และเขียนโดย central
provisioning เท่านั้น. `value` คือเลขล่าสุดที่ allocate แล้ว; การอ่าน/เพิ่มเลขใช้ `_rev` CAS.
การ initialize ครั้งแรกทำครั้งเดียวภายใต้ bootstrap lock โดยอ่านค่าสูงสุดจาก indexed view
`_design/app/by_code_number` ไม่ scan registry ทั้งก้อนใน request path. Code ที่ชนจาก legacy data
จะถูกข้ามด้วย counter ใหม่และ lookup ซ้ำ.

| Field   | ชนิด  | req | หมายเหตุ                          |
| ------- | ----- | --- | --------------------------------- |
| `value` | int≥0 | req | เลขที่ allocate ล่าสุด; เริ่ม `0` |

### 3.11 `scanner_device` — `scanner_device:{device_id}` · **schema_v 2** (CR-084 + [CR-158](../changes/14-kiosk/CR-158-kiosk-staff-pin-face-bypass.md))

ทะเบียนอุปกรณ์เครื่องอ่านบัตรประชาชน Smart Card Kiosk ประจำศูนย์พักพิง (Hardware Registry). เป็น registry doc กลางสำหรับ Authentication ตรวจสอบ API Key/Secret และกำกับสิทธิ์การ Inbound สแกนบัตรเข้าสู่ฐานข้อมูลศูนย์พักพิง.

| Field                  | ชนิด                       | req      | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device_id`            | str                        | req      | unique id ของเครื่อง (เช่น `"kiosk-01"`, `"kiosk-test"`)                                                                                                                                                                                                                                                                                                                                                |
| `name`                 | str                        | req      | ชื่อเรียกเครื่อง (เช่น `"จุดคัดกรองหน้าประตู 1"`)                                                                                                                                                                                                                                                                                                                                                       |
| `shelter_code`         | str                        | req      | รหัสศูนย์พักพิงที่เครื่องนี้สังกัด (เช่น `"SH001"`)                                                                                                                                                                                                                                                                                                                                                     |
| `station_name`         | str                        | req      | จุดติดตั้ง/สถานีคัดกรอง (default `"จุดคัดกรองทั่วไป"`)                                                                                                                                                                                                                                                                                                                                                  |
| `secret_hash`          | str                        | req      | SHA-256 hash ของ Device Secret สำหรับ Inbound Authentication                                                                                                                                                                                                                                                                                                                                            |
| `secret_prefix`        | str                        | req      | 16 ตัวอักษรแรกของ secret เพื่อแสดงในหน้าตั้งค่า (เช่น `"sk_scan_a1b2c3d4..."`)                                                                                                                                                                                                                                                                                                                          |
| `status`               | enum(`active`,`inactive`)  | req      | สถานะเปิด/ปิดการใช้งานเครื่อง                                                                                                                                                                                                                                                                                                                                                                           |
| `last_seen_at`         | ts\|null                   | sys      | Timestamp ที่เครื่องยิง API ล่าสุด (Heartbeat)                                                                                                                                                                                                                                                                                                                                                          |
| `screen_type`          | enum(`compact`,`portrait`) | opt      | ([CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md)) ขนาดจอ — ตู้เล็ก `compact` 1024×600 / ตู้ใหญ่ `portrait` 1080×1920 · ไม่มี field = `compact` · ตู้ดึงเฉพาะ `kiosk_banner` ที่ `screen_type` ตรงกัน · ไม่ bump `schema_v` · (2026-11-10) **ไม่รับ `tv`** — `tv` เป็น screen type ของ banner เท่านั้น (TV ไม่ใช่เครื่อง kiosk · §3.12)                                                                                                                                                                       |
| `banner_group_id`      | str\|null                  | opt      | (2026-10-21 · Team Lead อนุมัติ 2026-10-22 — [CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md) FR-KBG-10..15) `kiosk_banner_group:{ulid}` (§3.13) ที่เครื่องนี้สังกัด — เครื่อง 1 เครื่อง = 0 หรือ 1 กลุ่ม · **ไม่มี field / `null` = ไม่มีกลุ่ม = ไม่แสดง banner** (feed คืน `banners: []` โดยไม่ query) · เครื่องใหม่ไม่มีกลุ่ม · เขียนผ่าน group endpoints (§3.13) เท่านั้น · ไม่ bump `schema_v` |
| `banner_enabled`       | bool                       | opt      | **deprecated (2026-10-21 — แทนที่โดย `banner_group_id`)** · ([CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md) ฉบับ 2026-10-15) เดิม: ไม่มี field = `true` · `false` = feed คืน `banners: []` · หลังเปลี่ยน: อ่านได้บน doc เดิม (persisted schema ยัง parse) แต่**ระบบไม่อ่าน ไม่เขียน** และไม่อยู่ใน summary / PATCH / UI · ไม่ bump `schema_v`                                                     |
| `service_open`         | bool                       | opt      | (amend [CR-165](../changes/14-kiosk/CR-165-kiosk-management-back-office.md) §2.5, 2026-11-11, #1302) **ปิดให้บริการ** ชั่วคราว — `false` = ตู้ขึ้นหน้าปิดและ endpoint งานของตู้ตอบ `403 KIOSK_CLOSED` · ไม่มี field / ค่าอื่น = เปิด · แยกจาก `status` (`inactive` = เพิกถอนเครื่อง) · การแก้ `status` ไม่เปลี่ยนค่านี้ · additive ไม่ bump `schema_v` |
| `service_open_changed_at` | ts\|null               | opt      | (CR-165 §2.5) เวลาที่เปลี่ยน `service_open` ล่าสุด · set เมื่อค่าเปลี่ยนเท่านั้น |
| `service_open_changed_by` | str\|null              | opt      | (CR-165 §2.5) `_users` name ของผู้เปลี่ยน `service_open` ล่าสุด (SA / SM / `kiosk_staff`) · เก็บแค่ครั้งล่าสุด ไม่มี history |
| `staff_pin_set`        | bool                       | req (v2) | มี PIN ของเครื่องใน `scanner_secrets` (§3.11.1) หรือไม่ — metadata เท่านั้น ตอนตรวจ PIN server อ่านจาก `scanner_secrets` เสมอ ไม่เชื่อ field นี้                                                                                                                                                                                                                                                        |
| `staff_pin_is_default` | bool                       | req (v2) | `true` = ยังเป็น default PIN ที่สุ่มตอนสร้างเครื่อง; มีความหมายเฉพาะเมื่อ `staff_pin_set = true`                                                                                                                                                                                                                                                                                                        |
| `staff_pin_updated_at` | ts\|null                   | req (v2) | เวลาที่ตั้ง/สุ่ม PIN ล่าสุด; `null` = ยังไม่เคยตั้ง                                                                                                                                                                                                                                                                                                                                                     |
| `staff_pin_updated_by` | str\|null                  | req (v2) | `_users` name ของ SA ที่ตั้ง/สุ่ม PIN ล่าสุด หรือ `system:sync-central` เมื่อ default PIN มาจาก backfill; `null` = ยังไม่เคยตั้ง                                                                                                                                                                                                                                                                        |

**ห้าม** มี PIN, hash หรือ ciphertext ของ PIN ใน doc นี้ หรือใน response รายการเครื่อง — PIN อยู่ใน
DB `scanner_secrets` เท่านั้น.

**Migration (schema_v 1 → 2, CR-158):** additive — doc v1 (ไม่มี `staff_pin_*`)
ยังอ่านได้ และอ่านเป็น "ยังไม่ตั้ง PIN" (`staff_pin_set: false`, `staff_pin_is_default: false`,
`staff_pin_updated_at: null`, `staff_pin_updated_by: null`). Backfill: `pnpm sync:central --write --confirm`
สร้าง default PIN ให้เครื่องที่ยังไม่มี PIN doc แล้ว stamp v2 (`staff_pin_is_default: true`,
`staff_pin_updated_by: 'system:sync-central'`) — ไม่ทับ PIN doc ที่มีอยู่, รันซ้ำได้ผลเดิม, ไม่พิมพ์ค่า PIN.
server stamp `schema_v: 2` เมื่อตั้ง PIN; เครื่องที่สร้างใหม่เป็น v2 พร้อม default PIN. การแก้ชื่อ/สถานะเครื่องจาก browser
ต้อง spread doc เดิมโดยไม่แตะ `staff_pin_*`.

**Index:** `(device_id)` · `(shelter_code)`

> ❓ **Architecture Open Question (Registry vs Shelter DB):**
>
> - **ปัจจุบัน (Design Choice):** เก็บไว้ที่ DB `registry` ตรงกลาง เพื่อให้ Inbound API (`/api/v1/scanner/bootstrap`, `/api/v1/scanner/kiosk/lookup`, `/api/v1/scanner/kiosk/check-in` — CR-151; `/draft` ปิดเป็น 410) สามารถ lookup ตรวจสอบ `device_id` และ `secret_hash` ได้อย่างรวดเร็วใน 1 query โดย Client ไม่จำเป็นต้อง hardcode หรือส่ง `shelter_code` มาใน Request Header
> - **ประเด็นพิจารณาในอนาคต (Future Consideration):** หากต้องการให้ศูนย์พักพิงมีอิสระในการเพิ่ม/จัดการเครื่องเอง (Shelter Autonomy) หรือรองรับ Edge Node ที่เน็ตตัดขาด อาจพิจารณาย้าย `scanner_device` ไปเก็บไว้ใน `shelter_{shelter_code}` โดยมีข้อกำหนดว่า Client Kiosk จะต้องส่ง Header `X-Shelter-Code` แนบมากับทุก request ด้วย

#### 3.11.1 DB `scanner_secrets` — `scanner_staff_pin` — `staff_pin:{device_id}` · **schema_v 1** ([CR-158](../changes/14-kiosk/CR-158-kiosk-staff-pin-face-bypass.md))

DB แยกจาก `registry` เก็บ staff PIN 6 หลักต่อเครื่อง ที่เจ้าหน้าที่ใช้ยืนยันให้ kiosk ไปต่อเมื่อผลตรวจใบหน้า
ไม่ใช่ `match` (mode `on`). หนึ่ง doc ต่อเครื่อง.

- **`_security`:** `admins.roles = ["_admin"]` และ `members.roles = ["_admin"]` เท่านั้น — อ่าน/เขียนได้
  เฉพาะ server ผ่าน admin credential (`$lib/server/scanners/staff-pin-store.ts`). ถ้าพบ member ที่ไม่ใช่
  `_admin` server ต้องไม่เขียน PIN และตอบ `503` (fail closed).
- **อยู่บน central เท่านั้น:** **ไม่ replicate** ลง device/edge และ **ไม่ sync เข้า MongoDB** (endpoint ของ kiosk อยู่บน central; kiosk แบบ edge/offline อยู่นอกขอบเขต CR-149/CR-151).
- **สร้าง DB:** `pnpm sync:central --write --confirm` หรือ server ตอนเขียน PIN ครั้งแรก สร้าง DB + ตั้ง `_security` (idempotent ทั้งคู่).
- **Envelope:** ไม่มี `shelter_code` / `created_at` / `created_by` (ข้อยกเว้นจาก §0) — ใช้ `updated_at` /
  `updated_by` ของการตั้ง PIN ล่าสุดแทน.

| Field        | ชนิด                  | req | หมายเหตุ                                                                                                                                                                                                                                                                                                   |
| ------------ | --------------------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`        | str                   | req | `staff_pin:{device_id}` (deterministic — ข้อยกเว้นจาก ULID)                                                                                                                                                                                                                                                |
| `type`       | `"scanner_staff_pin"` | req | —                                                                                                                                                                                                                                                                                                          |
| `schema_v`   | int                   | req | `1`                                                                                                                                                                                                                                                                                                        |
| `device_id`  | str                   | req | ตรงกับ `scanner_device.device_id`                                                                                                                                                                                                                                                                          |
| `pin`        | str                   | req | **plaintext** ตัวเลข 6 หลัก `^\d{6}$` (SA ต้องดู PIN ได้ตลอด จึงไม่ hash); PIN ที่ SA ตั้งเองหรือที่สุ่มต้องไม่เดาง่าย: เลขเดียวกันทั้งชุด (`000000`), เลขเรียงขึ้น/ลง (`123456`, `654321`), เลขซ้ำเป็นคู่ (`112233`), ชุดเลขวนซ้ำ (`121212`, `123123`) หรือมีเลขต่างกันไม่เกิน 2 ตัว (`111222`, `101010`) |
| `is_default` | bool                  | req | `true` = default PIN ที่สุ่ม (`crypto.randomInt`) ตอนสร้างเครื่องหรือกดสุ่มใหม่                                                                                                                                                                                                                            |
| `updated_at` | ts                    | req | เวลาที่ตั้ง/สุ่ม PIN ล่าสุด                                                                                                                                                                                                                                                                                |
| `updated_by` | str                   | req | `_users` name ของ SA ที่ตั้ง/สุ่ม PIN ล่าสุด หรือ `system:sync-central` (backfill)                                                                                                                                                                                                                         |

**Write order:** เขียน PIN doc ก่อน แล้วค่อยเขียน `staff_pin_*` ลง `scanner_device`; ถ้าเขียน registry ไม่สำเร็จ
ให้ rollback PIN doc (rev-guarded): ตั้งครั้งแรก → ลบ PIN doc ที่เพิ่งเขียน, เปลี่ยน PIN → เขียนค่าเดิม
(`pin`, `is_default`, `updated_at`, `updated_by`) กลับคืน **ห้ามลบ**. `_rev` ชน → `409`. rollback ไม่สำเร็จ → log
ระดับ `error` (`device_id`, ขั้นที่ล้ม, สาเหตุ — ไม่มีค่า PIN) แล้วตอบ `503`; ข้อมูลที่ค้างแก้ด้วย `sync:central`.

**Backfill / reconcile (`pnpm sync:central --write --confirm`):** เครื่องที่ยังไม่มี PIN doc ได้ default PIN สุ่ม +
stamp registry v2 (`updated_by: system:sync-central`); เครื่องที่มี PIN doc แต่ `staff_pin_*` ใน registry ไม่ตรง
(หรือยังเป็น v1) → stamp registry ตาม PIN doc โดยไม่แตะ PIN doc; PIN doc ที่ไม่มี `scanner_device` คู่กัน (orphan)
→ รายงาน id เท่านั้น ไม่ลบ. ไม่เขียนทับ PIN doc ที่มีอยู่ (idempotent) และไม่พิมพ์ค่า PIN.

**Delete order:** `DELETE /api/v1/scanner/devices/[id]` ลบ doc ใน `registry` ก่อน แล้วจึงลบ PIN doc (best effort).
ลบ registry ไม่สำเร็จ → ไม่แตะ PIN doc. PIN doc ที่ค้างใช้ไม่ได้ เพราะเครื่องที่ไม่มีใน registry ไม่ผ่าน device auth
(`401 DEVICE_AUTH_FAILED` ก่อนถึงขั้นตรวจ PIN) และจะถูกเขียนทับเมื่อสร้างเครื่อง `device_id` เดิมใหม่. ไม่มี doc = `409 staff_pin_not_set` ตอนตรวจ PIN แม้ registry จะเขียน `staff_pin_set: true`.

### 3.12 `kiosk_banner` — `kiosk_banner:{ulid}` · **schema_v 1 → 2 (2026-10-21) → 3 (2026-11-10 · ทีมเสนอ / รอ PO ยืนยัน) → 4 (2026-11-18 · ทีมเสนอ / รอ PO ยืนยัน)** ([CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md))

แบนเนอร์รูปภาพที่ตู้ kiosk วนแสดงเต็มจอเมื่อหน้า `/kiosk` idle 30 วินาที (attract overlay — รูปอย่างเดียว ไม่มี
caption). registry doc ของศูนย์เดียว (`shelter_code`) และขนาดจอเดียว (`screen_type`) (+ กลุ่มเดียว `group_id` — 2026-10-21). ตู้อ่านผ่าน
`POST /api/v1/kiosk/banners` (device auth) เท่านั้น — **ไม่ sync เข้า MongoDB** และไม่มี projection. (2026-11-10 · ทีมเสนอ / รอ PO ยืนยัน)
banner `screen_type = 'tv'` แสดงบนจอ TV ภายในศูนย์ผ่าน `GET /api/v1/kiosk/internal/{shelter}/banners?c={tv_code}` (api-contract §2.3) และไม่ถูกส่งให้ตู้.

| Field                                      | ชนิด                       | req      | หมายเหตุ                                                                                                                                                                                                                                |
| ------------------------------------------ | -------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                                      | str                        | req      | `kiosk_banner:{ulid}`                                                                                                                                                                                                                   |
| `type`                                     | `"kiosk_banner"`           | req      | —                                                                                                                                                                                                                                       |
| `schema_v`                                 | int                        | req      | `1` (เดิม) · `2` (2026-10-21 — มี `group_id`) · `3` (2026-11-10 — `screen_type` รับ `tv`) · `4` (2026-11-18 — มี `template` ได้) · doc ใหม่และ doc ที่แก้เขียน `4` (เดิม `3`)                                                                                                             |
| `group_id`                                 | str                        | req (v2) | (2026-10-21) `kiosk_banner_group:{ulid}` (§3.13) ที่ banner นี้สังกัด · banner 1 อัน = 1 กลุ่ม (ใช้ซ้ำหลายกลุ่ม = สร้างซ้ำ) · กลุ่มต้องอยู่ศูนย์เดียวกับ `shelter_code` · v1 ไม่มี field นี้ · req ใน v3 เช่นเดียวกับ v2                  |
| `shelter_code`                             | str                        | req      | ศูนย์ที่แสดง banner · = active shelter ของผู้สร้าง · **แก้ไม่ได้** หลังสร้าง · เทียบกับ `scanner_device.shelter_code`                                                                                                                   |
| `screen_type`                              | enum(`compact`,`portrait`,`tv`) | opt      | ขนาดจอที่แสดง · ไม่มี field = `compact` · แก้ได้ (ย้ายขนาด → `order` ต่อท้ายขนาดใหม่) · (2026-11-10) `tv` = จอ TV ภายในศูนย์ 1920×1080 · **v1 / v2 มีได้แค่ `compact` \| `portrait`** · `tv` ต้องเป็น v3                              |
| `title`                                    | str                        | req      | trim · 1–120 ตัวอักษร · ใช้ในหน้าจัดการ + เป็น `alt` ของรูป                                                                                                                                                                             |
| `caption`                                  | str\|null                  | opt      | trim · ≤200 ตัวอักษร · text เท่านั้น (ห้าม HTML) · เก็บและแก้ได้ใน back-office แต่ไม่แสดงบนตู้                                                                                                                                          |
| `order`                                    | int                        | req      | ≥1 · server กำหนด (ต่อท้ายของ slot) · **นับต่อ (`group_id`, `screen_type`) (2026-10-21 — เดิมนับต่อ `screen_type`)** · ย้ายกลุ่มหรือย้ายขนาดจอ → ต่อท้าย slot ใหม่ · เปลี่ยนได้ผ่าน `PUT /api/back-office/kiosk-banners/order` เท่านั้น |
| `duration_sec`                             | int                        | req      | 3–60 default `10` · เวลาแสดงต่อสไลด์                                                                                                                                                                                                    |
| `start_at`                                 | ts                         | req      | ISO UTC · เริ่มแสดง (รวม)                                                                                                                                                                                                               |
| `end_at`                                   | ts                         | req      | ISO UTC · สิ้นสุด (ไม่รวม) · ต้อง `> start_at`                                                                                                                                                                                          |
| `status`                                   | enum(`active`,`inactive`)  | req      | default `active`                                                                                                                                                                                                                        |
| `created_at` / `updated_at` / `created_by` | ts / ts / str              | req      | ตาม envelope §0 · `created_by` = `_users` name                                                                                                                                                                                          |
| `_attachments.image`                       | attachment                 | req      | `image/png` · `image/jpeg` · `image/webp` · ≤2 MB หลัง decode · `content_type` มาจาก magic bytes ที่ server ตรวจ · (2026-11-18) banner ที่มี `template` = PNG ที่ระบบ export จากพรีวิว                                               |
| `template`                                 | obj\|absent               | opt (v4) | (2026-11-18) ประกาศจาก template — มีเฉพาะ v4 · ไม่มี = banner อัปโหลดรูป · object key ครบ 6 ตัวพอดี (ตารางด้านล่าง) · เก็บข้อมูลโครงสร้าง **ไม่เก็บ HTML** · ตู้ / TV ไม่อ่าน field นี้ (เล่น `image`) |
| `_attachments.template_image`              | attachment                 | opt (v4) | (2026-11-18) โลโก้ของ template · `image/png` · `image/jpeg` · `image/webp` (magic bytes) · ≤512 KB หลัง decode · มีได้เฉพาะเมื่อ `template.image = 'template_image'` |

**`template` (2026-11-18 · CR-162 #1299 E FR-KBE-02..05 · ทีมเสนอ / รอ PO ยืนยัน):**

| Field        | ชนิด                              | req | หมายเหตุ                                                                   |
| ------------ | --------------------------------- | --- | -------------------------------------------------------------------------- |
| `heading`    | str                               | req | trim · ≤120 ตัวอักษร · ว่างได้ถ้า `body` ไม่ว่าง                            |
| `body`       | str                               | req | trim · ≤600 ตัวอักษร · ขึ้นบรรทัดใหม่ได้ (`\n`) · ว่างได้ถ้า `heading` ไม่ว่าง |
| `align`      | enum(`left`,`center`,`right`)     | req | จัดชิดข้อความและโลโก้                                                      |
| `bg_color`   | str                               | req | `^#[0-9a-f]{6}$` (เก็บตัวเล็ก) · ไม่รับชื่อสี / `rgb()` / `url()`            |
| `text_color` | str                               | req | รูปแบบเดียวกับ `bg_color`                                                  |
| `image`      | `"template_image"`\|null          | req | อ้าง `_attachments.template_image` ของ doc เอง · ไม่รับ URL                  |

`heading` และ `body` ว่างพร้อมกันไม่ได้ · key อื่นนอกจาก 6 ตัวนี้ = invalid.

**ไม่มี** `shelter_codes` (CR-162 ฉบับ 2026-10-11 ถูกแทนแล้ว · ยังไม่เคยมี doc persist จึงไม่ต้อง migrate).

**schema_v 1 → 2 (2026-10-21 · Team Lead อนุมัติ 2026-10-22):** เพิ่ม `group_id` (req ใน v2). **ไม่ migrate** —
doc v1 (ไม่มี `group_id`) ยังอ่านได้และอ่านเป็น "ยังไม่จัดกลุ่ม": แสดงเฉพาะใน back-office (แก้ไข / ลบ ได้) · **ไม่แสดงบนตู้** ·
ไม่อยู่ในรายการจัดลำดับของกลุ่มใด · การแก้ banner v1 ต้องเลือกกลุ่ม แล้วเขียนกลับเป็น v2 (`order` ต่อท้าย slot ของกลุ่ม + ขนาดจอนั้น) (2026-11-10: เขียนเป็น v3).

**schema_v 2 → 3 (2026-11-10 · CR-162 #1299 · ทีมเสนอ / รอ PO ยืนยัน):** `screen_type` เพิ่มค่า `tv` (จอ TV 1920×1080) · v3 มีรูปร่างเดียวกับ v2
(`group_id` req) ต่างกันที่ enum ของ `screen_type` · **ไม่ migrate** — doc v1 / v2 คงเดิมและยัง valid (มีได้แค่ `compact` \| `portrait`) ·
app เขียน `schema_v: 3` ทุกครั้งที่สร้างหรือแก้ banner · banner `tv` ไม่เข้าเงื่อนไข「แสดงบนตู้」เพราะ `scanner_device.screen_type`
มีแค่ `compact` \| `portrait` (§3.11) · แสดงบนจอ TV เมื่อ: กลุ่มของ banner มี `tv_code` = รหัสที่ TV ส่งมา และ `shelter_code` ของกลุ่ม = ศูนย์ใน path
และ banner `screen_type = 'tv'`, `status = active`, `start_at ≤ now < end_at` · เรียง `order` → `start_at` → `_id` · สูงสุด 20 รายการ.

**schema_v 3 → 4 (2026-11-18 · CR-162 #1299 E · ทีมเสนอ / รอ PO ยืนยัน):** เพิ่ม `template` (opt) และ attachment `template_image` (opt) · v4 รูปร่างเดียวกับ v3 นอกนั้น ·
**ไม่ migrate** — doc v1–v3 คงเดิมและยัง valid (ห้ามมี `template`) · app เขียน `schema_v: 4` ทุกครั้งที่สร้างหรือแก้ (ทั้งโหมดอัปโหลดและ template) ·
แก้ banner กลับเป็นโหมดอัปโหลด = ลบ `template` และ `template_image` · `template` ไม่อ้างโลโก้แล้ว = ลบ `template_image` ·
เปลี่ยนสถานะ / จัดลำดับ เก็บ `template` และ attachment ทั้งสองไว้ครบ.

**แสดงบนตู้เมื่อ:** ~~เครื่องมี `banner_enabled ≠ false`~~ (แทนที่โดยข้อถัดไป — 2026-10-21) และ banner `status = active` และ `start_at ≤ now < end_at`
(เวลา server) และ `shelter_code` = ศูนย์ของเครื่อง และ `screen_type` = ขนาดจอของเครื่อง (ไม่มี field = `compact`
ทั้งสองฝั่ง) · เรียง `order` → `start_at` → `_id` · สูงสุด 20 รายการ (กรองก่อนตัด cap).

**แสดงบนตู้เมื่อ (2026-10-21 — แทนที่ข้อด้านบน):** เครื่องมี `banner_group_id` (ไม่มี = feed คืน `[]` โดยไม่ query) และ
banner `status = active` และ `start_at ≤ now < end_at` (เวลา server) และ `shelter_code` = ศูนย์ของเครื่อง และ
**`group_id` = `banner_group_id` ของเครื่อง** และ `screen_type` = ขนาดจอของเครื่อง · เรียง `order` → `start_at` → `_id` ·
สูงสุด 20 รายการ (กรองก่อนตัด cap) · banner v1 (ไม่มี `group_id`) ไม่เข้าเงื่อนไข.

**ลำดับข้างในกลุ่ม (2026-10-21):** แต่ละกลุ่มมีรายการจัดลำดับ 2 ชุดแยกกัน — ตู้เล็ก `compact` 1024×600 และตู้ใหญ่
`portrait` 1080×1920 · `order` 1..n นับต่อ (`group_id`, `screen_type`) ของ banner ที่ยังไม่หมดอายุ · (2026-11-10) + ชุดที่ 3 จอ TV `tv` 1920×1080.

**VDU (`registry`, `REGISTRY_DESIGN_VERSION` 7 → 8 (2026-10-21)):** reject เมื่อ `schema_v` ไม่ใช่ 1 หรือ 2 · (2026-10-21) `schema_v = 2` ต้องมี `group_id` เป็น string ที่ขึ้นต้น `kiosk_banner_group:` · `schema_v = 1` รับได้เมื่อไม่มี `group_id` (ยังไม่จัดกลุ่ม) · reject เมื่อ `shelter_code` ว่าง/ไม่ใช่ string,
`screen_type` นอก enum, `title` ว่างหรือ >120, `caption` >200, `order` ไม่ใช่ int ≥1, `duration_sec` ไม่ใช่ int 3–60,
`status` นอก enum, `start_at` / `end_at` parse ไม่ได้ หรือ `end_at ≤ start_at` · (2026-11-10 · `REGISTRY_DESIGN_VERSION` 8 → 9)
`schema_v` ต้องเป็น 1, 2 หรือ 3 · `schema_v ≥ 2` ต้องมี `group_id` · `screen_type` ∈ {`compact`,`portrait`,`tv`} และ `tv` ต้องเป็น `schema_v 3` · (2026-11-18 · `REGISTRY_DESIGN_VERSION` 9 → 10) `schema_v` ∈ {1, 2, 3, 4} · `tv` ต้องเป็น `schema_v ≥ 3` · `template` มีได้เฉพาะ v4 และต้องเป็น object ที่มี key ครบ 6 ตัวพอดี · `heading` ≤120 · `body` ≤600 · ว่างทั้งคู่ไม่ได้ · `align` ใน enum · สีเป็น `#rrggbb` · `image` เป็น `null` หรือ `'template_image'` · ไม่ตรวจ doc ที่ `_deleted` ·
เงื่อนไขผู้เขียนเดิมของ `registry` (`_admin` / SA) คงไว้. เขียนได้เฉพาะผ่าน BFF `/api/back-office/kiosk-banners/**`
(admin credential หลังตรวจสิทธิ์ `system_admin` / `{code}:shelter_manager` / `{code}:kiosk_staff` ของ `shelter_code` นั้น).

**ลบ:** hard delete ทั้ง doc (attachment หายไปด้วย — รวม `template_image`).

**Index (Mango):** `kiosk-banner-by-shelter` = `(type, shelter_code)` — CouchDB ใช้ json index เฉพาะเมื่อ selector
ระบุครบทุก field จึงตรงกับ selector ของรายการ banner พอดี · deploy โดย `pnpm db:sync` / `sync:central` · (2026-10-21)
index เดิมใช้กับ selector ของ `kiosk_banner_group` (`type`, `shelter_code`) ได้ด้วย — ไม่เพิ่ม index ใหม่

### 3.13 `kiosk_banner_group` — `kiosk_banner_group:{ulid}` · **schema_v 1 → 2 (2026-11-10 · ทีมเสนอ / รอ PO ยืนยัน)** (2026-10-21 · Team Lead อนุมัติ 2026-10-22 — [CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md) FR-KBG-01..09)

กลุ่ม banner ต่อศูนย์ — ใช้แยกเนื้อหาตามจุดติดตั้ง (เช่น ตู้หน้าประตู vs ตู้โรงอาหาร). เครื่องสังกัดกลุ่มผ่าน
`scanner_device.banner_group_id` (§3.11) และ banner สังกัดกลุ่มผ่าน `kiosk_banner.group_id` (§3.12). DB `registry` ·
**ไม่ sync เข้า MongoDB** และไม่มี projection. เขียนได้เฉพาะผ่าน BFF `/api/back-office/kiosk-banner-groups/**`.

| Field                                      | ชนิด                   | req | หมายเหตุ                                                                           |
| ------------------------------------------ | ---------------------- | --- | ---------------------------------------------------------------------------------- |
| `_id`                                      | str                    | req | `kiosk_banner_group:{ulid}`                                                        |
| `type`                                     | `"kiosk_banner_group"` | req | —                                                                                  |
| `schema_v`                                 | int                    | req | `1` (เดิม — ไม่มี `tv_code`) · `2` (2026-11-10 — มี `tv_code`) · กลุ่มใหม่เขียน `2`   |
| `tv_code`                                  | str                    | req (v2) | (2026-11-10) รหัสจอ TV — ตัวเลข ASCII 6 หลักพอดี `^[0-9]{6}$` (`000000`–`999999` · เก็บเลข 0 นำหน้า) · **ไม่ซ้ำทั้งระบบ (best effort)** · server ออกด้วย `crypto.getRandomValues` (ไม่รับจาก client) · ออกใหม่ได้ผ่าน `POST /api/back-office/kiosk-banner-groups/{id}/tv-code` (รหัสเดิมใช้ไม่ได้ทันที) · v1 ไม่มี field นี้ |
| `shelter_code`                             | str                    | req | ศูนย์ของกลุ่ม · = active shelter ของผู้สร้าง · **แก้ไม่ได้** หลังสร้าง             |
| `name`                                     | str                    | req | trim · 1–60 ตัวอักษร · **ไม่ซ้ำภายในศูนย์เดียวกัน (case-insensitive)** — ซ้ำ `409` |
| `description`                              | str\|null              | opt | trim · ≤200 ตัวอักษร · text เท่านั้น                                               |
| `created_at` / `updated_at` / `created_by` | ts / ts / str          | req | ตาม envelope §0 · `created_by` = `_users` name                                     |

- **สมาชิกเครื่อง:** ไม่เก็บใน doc กลุ่ม — derive จาก `scanner_device.banner_group_id = {group _id}` (`device_ids` ใน API) · เครื่อง 1 เครื่อง = 0 หรือ 1 กลุ่ม.
- **VDU (`registry`, `REGISTRY_DESIGN_VERSION` 8):** reject เมื่อ `schema_v ≠ 1` (2026-11-10: ≠ 1 และ ≠ 2 — ดูด้านล่าง), `shelter_code` ว่าง/ไม่ใช่ string, `name` ว่าง (หลัง trim) หรือ >60, `description` >200 · ไม่ตรวจ doc ที่ `_deleted` · เงื่อนไขผู้เขียนเดิมของ `registry` (`_admin` / SA) คงไว้ · ความไม่ซ้ำของ `name` ตรวจที่ BFF (ไม่ใช่ VDU).
- **ลบ:** hard delete · ลบได้เมื่อกลุ่มไม่มี banner เหลือ (ทั้งที่ยังแสดงและหมดอายุ) — มี banner `409` · ตอนลบ ล้าง `banner_group_id` ของเครื่องที่สังกัดกลุ่มนั้น (เขียน `null`).
- **Index:** ใช้ `kiosk-banner-by-shelter` = `(type, shelter_code)` เดิม (§3.12) — ไม่เพิ่ม index. (2026-11-10 — ดู index `kiosk-banner-group-by-tv-code` ด้านล่าง)

**schema_v 1 → 2 (2026-11-10 · CR-162 #1299 · ทีมเสนอ / รอ PO ยืนยัน):** เพิ่ม `tv_code` (req ใน v2) สำหรับเปิดจอ TV ภายในศูนย์
ที่ `/banner/{shelter_code}/internal?c={tv_code}` โดยไม่ login.

- **ความไม่ซ้ำ:** best effort — ก่อนเขียน server query `{ type: 'kiosk_banner_group', tv_code }` · ซ้ำ → สุ่มใหม่ สูงสุด 10 ครั้ง (ครบแล้วยังซ้ำ → `500`) · CouchDB ไม่มี unique constraint จึงอาจชนได้เมื่อเขียนพร้อมกัน (ยอมรับ — โอกาสต่ำมากใน 10⁶ ค่า) · รหัสปัจจุบันของกลุ่มนับเป็นรหัสที่ใช้แล้ว → รหัสใหม่ต่างจากเดิมเสมอ.
- **Migration — backfill แบบ lazy (ไม่มี script):** เมื่อ server อ่านกลุ่ม v1 ทีละกลุ่ม (ทุก endpoint `/api/back-office/kiosk-banner-groups/{id}/**` และการตรวจ `group_id` ตอนสร้าง/แก้ banner) ให้ออก `tv_code` แล้วเขียนกลับเป็น `schema_v: 2` โดย **ไม่เปลี่ยน `updated_at`** (upgrade โดยระบบ) · การอ่านรายการกลุ่ม (`?shelter_code=`) ไม่ backfill · การออกรหัสใหม่ upgrade v1 → v2 ในการเขียนเดียวกัน (เปลี่ยน `updated_at`) · กลุ่ม v1 ที่ยังไม่ถูก backfill ไม่มีรหัส จึงยังเปิดบน TV ไม่ได้ (ไม่กระทบตู้).
- **VDU (`registry`, `REGISTRY_DESIGN_VERSION` 8 → 9):** `schema_v` ต้องเป็น 1 หรือ 2 · v2 ต้องมี `tv_code` เป็น string ตัวเลข `0`–`9` ยาว 6 พอดี · ความไม่ซ้ำของ `tv_code` ตรวจที่ BFF (ไม่ใช่ VDU).
- **Index (Mango) ใหม่:** `kiosk-banner-group-by-tv-code` = `(type, tv_code)` — ตรงกับ selector `{ type, tv_code }` ของการหากลุ่มจากรหัส (feed จอภายใน + ตรวจรหัสซ้ำ) · deploy โดย `pnpm db:sync` / `sync:central` ก่อน deploy frontend.

---

### 3.13 `config` — `config:public_portal` (singleton) · **schema_v 1** ([CR-184](../changes/12-public/CR-184-public-footer-logos.md))

เนื้อหาของ public portal ที่ SA แก้จาก `/system-management/public-portal-config` (FAQ/ช่องทางติดต่อ) และ `/system-management/partner-logos` (`footer_logos` — ย้ายมา decision sync 2026-11-10, #1314). Envelope ตาม §0
(`type: "config"`). BFF `GET /api/public/v1/config/faqs` อ่านจาก CouchDB ตรง (fallback FastAPI/Mongo `public_config`).
Worker project ไป `public_config` ทั้งก้อน **ยกเว้น** `footer_logos` และ `_attachments` (CR-184 Q2, `PROJECTION_VERSION` 6 ร่วมกับ #727).

| Field                           | ชนิด                        | req          | หมายเหตุ                                                                                                                                                                   |
| ------------------------------- | --------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `faqs`                          | `{ [category]: FaqItem[] }` | req          | category ที่ใช้: `public`, `registration`, `volunteer` · `FaqItem` = `{ id?, question, answer, question_en?, answer_en?, is_published (default true), order (default 0) }` |
| `phone_number`                  | str                         | opt          | `''` = ไม่แสดง                                                                                                                                                             |
| `line_oa_url` / `facebook_url`  | str(url)                    | opt          | `''` = ไม่แสดง (footer column "ช่องทางออนไลน์ด่วน")                                                                                                                        |
| `footer_logos`                  | `FooterLogo[]`              | opt          | ไม่มี field = `[]` · ไม่จำกัดจำนวนรวม — `tier = primary` ≤12 (#1730) · โลโก้หน่วยงานใน footer                                                                                   |
| `footer_logos[].id`             | str (ULID)                  | req          | server สร้าง · แก้ไม่ได้ · ชื่อ attachment = `footer_logo_{id}`                                                                                                            |
| `footer_logos[].alt_th`         | str                         | req          | trim · 1–120 · `alt` ของรูป                                                                                                                                                |
| `footer_logos[].alt_en`         | str                         | opt          | trim · ≤120 · ว่าง = ใช้ `alt_th` เมื่อภาษา EN                                                                                                                             |
| `footer_logos[].link_url`       | str                         | opt          | `https://` เท่านั้น · ว่าง = รูปไม่เป็นลิงก์                                                                                                                               |
| `footer_logos[].order`          | int                         | req          | ≥1 · server กำหนด (ต่อท้าย, renumber 1..n เมื่อลบ/ย้าย)                                                                                                                    |
| `footer_logos[].is_published`   | bool                        | req          | default `true`                                                                                                                                                             |
| `footer_logos[].tier`           | enum                        | opt          | `primary` \| `secondary` (#1730) · ไม่มี field = `primary` · `primary` ≤12 ต่อ doc (นับรวมที่ซ่อน) · `order` เรียงแยกตาม tier                                              |
| `_attachments.footer_logo_{id}` | attachment                  | req ต่อ logo | `image/png` · `image/jpeg` · `image/webp` (ชนิดเดียวกับ §3.12) · ≤512 KB · `content_type` จาก magic bytes ที่ server ตรวจ · ไม่รับ SVG                                     |

**Invariant:** ทุก entry ใน `footer_logos` มี attachment คู่กัน และไม่มี attachment `footer_logo_*` กำพร้า.

**การเขียน:** SA เท่านั้น ผ่าน form action ของหน้า `public-portal-config` (FAQ/social) และ `partner-logos` (โลโก้) (admin credential) · ทุก write = PUT ทั้ง doc
ครั้งเดียวพร้อม attachment ตัวอื่นเป็น stub · การบันทึก FAQ/social ต้องคง `footer_logos` + `_attachments` จาก doc เดิม ·
VDU ไม่ตรวจ field ของ doc นี้ (เงื่อนไขผู้เขียน `registry` เดิมคงไว้).

**อ่านรูป (public):** `GET /api/public/v1/config/footer-logos/{id}/image?v={digest}` — เฉพาะ `is_published = true`
· `cache-control: public, max-age=3600` (ซ่อนแล้วอาจยังแสดงจาก cache ≤1 ชม.) · SA ดูตัวที่ซ่อนได้ (`no-store`) ·
ผู้อื่นที่ขอตัวที่ไม่มี/ซ่อน → `404`.

---

## 4. DB `catalog` (central-managed → pull ลง device; edge fallback replica)

> **Current catalog versions:** `item_category` v2 (CR-119), `item_master` v4 (CR-082/084/120),
> `recipe` v4 (CR-038/084), `unit_of_measure` v1 (CR-125); `sop_profile` ย้ายออกจาก catalog ไปอยู่ใน `sop-ratios` feature แยกต่างหาก.

### 4.1 `item_category` — `item_category:{ulid}` หรือ `item_category:{system_key.toLowerCase()}` · **schema_v 2** (CR-119)

หมวดหมู่ระบบมาตรฐาน 10 รายการใช้ deterministic ID รูปแบบ
`item_category:${system_key.toLowerCase()}` และ `is_protected: true`; หมวดหมู่ที่ผู้ใช้สร้างเอง
ยังใช้ `item_category:{ulid}`. หมวดหมู่ protected ห้ามลบทุกชั้น (UI, repository และ CouchDB VDU),
ห้ามเปลี่ยน `system_key` หรือ `is_protected` แต่ `system_admin` แก้ `name`, `description` และ
`default_class` ได้ (แก้ไข CR-119 FR-04 — `default_class` ไม่ immutable อีกต่อไป).

| Field           | ชนิด                                                                                                                       | req | หมายเหตุ                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------- |
| `system_key`    | enum(`FOOD`,`WATER`,`WASH`,`MEDICAL`,`SPECIAL_CARE`,`VOLUNTEER_PPE`,`READY_MEAL`,`BEDDING`,`FUEL_ENERGY`,`KITS`) \| string | opt | มีค่าเฉพาะหมวดหมู่ระบบ; ต้องสอดคล้องกับ deterministic ID                         |
| `default_class` | enum(`CONSUMABLE`,`DURABLE`,`EQUIPMENT`)                                                                                   | opt | default class ของสินค้าในหมวด; มีค่าบังคับเชิง seed สำหรับหมวดหมู่ระบบ           |
| `name`          | str                                                                                                                        | req | ห้ามว่างเปล่า                                                                    |
| `description`   | str                                                                                                                        | opt | คำอธิบายมาตรฐานหรือรายละเอียดเพิ่มเติม                                           |
| `is_protected`  | bool                                                                                                                       | opt | default `false`; หมวดหมู่ระบบต้องเป็น `true`                                     |
| `is_default`    | bool                                                                                                                       | opt | default `false`                                                                  |
| `deactivated`   | bool                                                                                                                       | opt | default `false`; ถ้า `true` คือปิดการใช้งาน (Soft-deleted) ไม่แสดงในตัวเลือกใหม่ |
| `override`      | bool                                                                                                                       | opt | default `false`; ถ้า `true` คือเอกสารปรับแต่งเฉพาะศูนย์ในฐานข้อมูล `shelter_*`   |
| `shelter_code`  | str                                                                                                                        | opt | รหัสศูนย์พักพิงเจ้าของเอกสาร (มีเฉพาะเอกสารใน DB ของศูนย์)                       |

**System category defaults:** `FOOD`, `WATER`, `WASH`, `MEDICAL`, `SPECIAL_CARE`, `READY_MEAL`,
`KITS` → `CONSUMABLE`; `VOLUNTEER_PPE` → `EQUIPMENT`; `BEDDING` → `DURABLE`;
`FUEL_ENERGY` → `CONSUMABLE`. ชื่อและคำอธิบายตั้งต้นให้ยึดตารางใน
[CR-119](../changes/03-C-supply/CR-119-seed-item-categories.md) และ seeder ต้อง idempotent โดยไม่เขียนทับ
การแก้ `name`/`description` ของ system admin.

| `system_key`    | deterministic `_id`           | `default_class` |
| --------------- | ----------------------------- | --------------- |
| `FOOD`          | `item_category:food`          | `CONSUMABLE`    |
| `WATER`         | `item_category:water`         | `CONSUMABLE`    |
| `WASH`          | `item_category:wash`          | `CONSUMABLE`    |
| `MEDICAL`       | `item_category:medical`       | `CONSUMABLE`    |
| `SPECIAL_CARE`  | `item_category:special_care`  | `CONSUMABLE`    |
| `VOLUNTEER_PPE` | `item_category:volunteer_ppe` | `EQUIPMENT`     |
| `READY_MEAL`    | `item_category:ready_meal`    | `CONSUMABLE`    |
| `BEDDING`       | `item_category:bedding`       | `DURABLE`       |
| `FUEL_ENERGY`   | `item_category:fuel_energy`   | `CONSUMABLE`    |
| `KITS`          | `item_category:kits`          | `CONSUMABLE`    |

**Migration (schema_v 1 → 2, CR-119):** additive สำหรับ fields ใหม่; เอกสารหมวดหมู่เดิมที่ไม่มี
ค่าใหม่ยังอ่านได้โดย default `is_protected=false`. `item_master.category` เดิมที่เป็นชื่อภาษาไทย
ต้องอ่านได้ต่อ และเมื่อมีการแก้ไข/บันทึกใหม่ให้เขียนเป็น `category_id`.

### 4.2 `item_master` — `item_master:{sku}` หรือ `item_master:{ulid}` · **schema_v 7** (แทนที่ `supply_item`)

> **schema_v 7** — `qty_per_person` เขียนเป็น `qty_str` เสมอ ([CR-278](../changes/03-C-supply/CR-278-item-master-qty-per-person-qty-str.md)). doc ≤ v6 ที่เก็บเป็น number ยังอ่านได้ ไม่ backfill.
> **schema_v 6** — `allergens` เขียนเป็น `[str]` เสมอ (master `allergy` code หรือ free text) ([CR-191](../changes/03-C-supply/CR-191-allergen-warning-at-distribution.md)). doc ≤ v5 ที่เก็บเป็น string ยังอ่านได้ ไม่ backfill.
> **schema_v 5** — เพิ่ม `merged_into` สำหรับการรวมสินค้าซ้ำ ([CR-143](../changes/03-C-supply/CR-143-stock-redesign-rules.md) §F). additive ⇒ doc เดิมไม่ backfill; writer ใหม่ stamp `schema_v 5`.
> **schema_v 4** — จัดแนว field/class และลบฟิลด์ UOM/target ที่ซ้ำกับ SOP ratio engine (CR-082/084).
> `conversions[].multiplier` เป็น `qty_str` ตาม CR-038.
> **Reconcile (CR-031/CR-119):** `category` ยังคงเป็น optional และ schema_v 4 คงเดิม แต่ค่า canonical
> ต้องเป็น `category_id` เช่น `item_category:food`; reader ต้องรองรับชื่อภาษาไทยจากเอกสาร legacy
> และ map ได้จากทั้ง `_id` และ `name`.

| Field                   | ชนิด                                                       | req             | หมายเหตุ                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | str                                                        | req             | ห้ามว่างเปล่า                                                                                                                                                                                                                                                                                                                       |
| `sku`                   | str                                                        | opt             | รหัสสินค้า เช่น `P-001`                                                                                                                                                                                                                                                                                                             |
| `description`           | str                                                        | opt             | รายละเอียด / หมายเหตุ                                                                                                                                                                                                                                                                                                               |
| `category`              | str                                                        | opt             | canonical = `category_id` เช่น `item_category:food`; legacy name/label อ่านได้เพื่อ backward compatibility                                                                                                                                                                                                                          |
| `base_unit`             | str                                                        | req             | หน่วยที่เล็กที่สุด อ้างอิงรหัสภาษาอังกฤษตาม `unit_of_measure.code` (regex `^[a-z][a-z0-9_]{0,15}$`) เช่น `piece`, `g`, `ml`                                                                                                                                                                                                         |
| `fuel_type`             | `LPG`                                                      | conditional req | เมื่อ `category = item_category:fuel_energy`; กำหนดเป็น `LPG` อัตโนมัติในเฟสนี้                                                                                                                                                                                                                                                     |
| `capacity_kg`           | qty_str>0                                                  | conditional req | เมื่อเป็น FUEL_ENERGY; น้ำหนักแก๊สมาตรฐานต่อถัง                                                                                                                                                                                                                                                                                     |
| `burn_rate_kg_per_hour` | qty_str>0                                                  | conditional req | เมื่อเป็น FUEL_ENERGY; อัตราสิ้นเปลืองมาตรฐาน (kg/ชม.)                                                                                                                                                                                                                                                                              |
| `time_multiplier`       | qty_str>0                                                  | conditional opt | เมื่อเป็น FUEL_ENERGY; default `"1"`                                                                                                                                                                                                                                                                                                |
| `conversions`           | [{`uom_name`:str, `multiplier`:qty_str>0, `barcode`:str?}] | opt             | หน่วยทวีคูณสำหรับรับ/จ่ายล็อตใหญ่ (ชื่อบรรจุภัณฑ์ เช่น "กล่อง 24 ขวด" หรือ UOM code)                                                                                                                                                                                                                                                |
| `default_inventory_uom` | str                                                        | opt             | หน่วยรายงานสต็อกหลัก (อ้างอิง `unit_of_measure.code` หรือ `uom_name`; default = `base_unit`)                                                                                                                                                                                                                                        |
| `default_issue_uom`     | str                                                        | opt             | หน่วยเริ่มต้นตอนเบิกจ่าย (อ้างอิง `unit_of_measure.code` หรือ `uom_name`; default = `base_unit`)                                                                                                                                                                                                                                    |
| `distribution_type`     | enum(`recurring`,`one_time`)                               | opt             | `recurring` = แจกซ้ำได้ตามรอบ; `one_time` = แจกครั้งเดียวต่อคน                                                                                                                                                                                                                                                                      |
| `type_class`            | enum(`CONSUMABLE`,`DURABLE`,`EQUIPMENT`)                   | req             | ชั้นสินค้า; ใช้ `default_class` จาก category เป็นค่าเริ่มต้นแต่ override ได้                                                                                                                                                                                                                                                        |
| `shelf_life_days`       | num                                                        | opt             | อายุการจัดเก็บ                                                                                                                                                                                                                                                                                                                      |
| `storage_type`          | enum(`DRY`,`CHILLED`,`FROZEN`,`CONTROLLED_MED`)            | opt             | สภาพการจัดเก็บ                                                                                                                                                                                                                                                                                                                      |
| `allergens`             | [str]                                                      | conditional req | รายการสารก่อภูมิแพ้ — แต่ละค่าเป็น `code` ของ `master_data:allergy` หรือ free text (ข้อความตรง `label_th`/`label_en` ของ item `active` → code, กติกาเดียวกับ CR-187 FR-6) ([CR-191](../changes/03-C-supply/CR-191-allergen-warning-at-distribution.md)); default `[]` (บังคับสำหรับสินค้าทั่วไป, ไม่ใช้/ไม่ persist ใน FUEL_ENERGY) |
| `target_gender`         | enum(`ALL`,`FEMALE`,`MALE`)                                | opt             | กลุ่มเพศเป้าหมาย                                                                                                                                                                                                                                                                                                                    |
| `age_group`             | enum(`ALL`,`INFANT`,`CHILD`,`ELDERLY`)                     | opt             | กลุ่มอายุเป้าหมาย                                                                                                                                                                                                                                                                                                                   |
| `dietary`               | [enum(`HALAL`,`VEGAN`)]                                    | conditional req | ข้อจำกัดด้านอาหาร; default `[]` (บังคับสำหรับสินค้าทั่วไป, ไม่ใช้/ไม่ persist ใน FUEL_ENERGY)                                                                                                                                                                                                                                       |
| `qty_per_person`        | qty_str                                                    | opt             | ปริมาณต่อคนสำหรับสินค้าคงทน/อุปกรณ์                                                                                                                                                                                                                                                                                                 |
| `returnable`            | bool                                                       | opt             | สินค้าคงทนที่ต้องส่งคืน                                                                                                                                                                                                                                                                                                             |
| `asset_status`          | enum(`READY`,`IN_USE`,`MAINTENANCE`,`BROKEN`)              | opt             | สถานะสินค้าคงทน/อุปกรณ์                                                                                                                                                                                                                                                                                                             |
| `deactivated`           | bool                                                       | opt             | default `false`; ถ้า `true` คือปิดการใช้งาน ห้ามเบิก/รับเข้า/เลือกใหม่                                                                                                                                                                                                                                                              |
| `merged_into`           | str                                                        | opt             | → `item_master:{id}` ปลายทางของการรวมสินค้า (schema_v 5, CR-143 §F); ตั้งพร้อม `deactivated: true`; UI ซ่อนต้นทาง และค้นชื่อต้นทางต้องพบปลายทาง                                                                                                                                                                                     |
| `override`              | bool                                                       | opt             | default `false`; ถ้า `true` คือเอกสารปรับแต่งเฉพาะศูนย์ในฐานข้อมูล `shelter_*`                                                                                                                                                                                                                                                      |
| `shelter_code`          | str                                                        | opt             | รหัสศูนย์พักพิงเจ้าของเอกสาร (มีเฉพาะเอกสารใน DB ของศูนย์)                                                                                                                                                                                                                                                                          |

**FUEL_ENERGY contract (CR-120):** เมื่อ `category = item_category:fuel_energy` ให้ล็อค
`base_unit = "cylinder"` (แก้ไขจากเดิม `"ถัง"` ตาม CR-125) และซ่อน/ไม่ persist ฟิลด์อาหารหรือการกระจายที่ไม่เกี่ยวข้อง
(`shelf_life_days`, `storage_type`, `allergens`, `dietary`, `target_gender`, `age_group`,
`qty_per_person`, `returnable`, `asset_status`). `fuel_type` ต้องเป็น `LPG`; `capacity_kg`
และ `burn_rate_kg_per_hour` ต้องมากกว่า 0; `time_multiplier` default เป็น `"1"`.

**ต้องกรอกวันหมดอายุตอนรับเข้า (CR-143 §D):** `requiresExpiry(item) = storage_type ∈ {CHILLED, FROZEN} || shelf_life_days != null` — แทนการอ้าง `item_master.perishable` (ไม่มี field นี้). มี `shelf_life_days` → UI เติม `lot.expiry` ให้อัตโนมัติ (แก้ได้, มี label ให้ตรวจสอบกับฉลาก); CHILLED/FROZEN ที่ไม่มี `shelf_life_days` → ผู้ใช้กรอกเอง.

**รวมสินค้า (CR-143 §F):** ต่อทุกล็อตของต้นทางที่ qty > 0 เขียน `stock_ledger` `adjust` คู่ (−qty ต้นทาง / +qty ปลายทาง คง `lot` เดิม, `adjust_reason='merge'`, `note` = id อีกฝั่ง) ในการเขียนครั้งเดียว แล้วตั้ง `merged_into` + `deactivated: true` ที่ต้นทาง; หน่วยต้องแปลงได้; สินค้า local ของศูนย์ = SA หรือ shelter_manager/warehouse_staff ของศูนย์นั้น, สินค้าส่วนกลางห้ามเป็นต้นทางของการรวม (CR-156 FR-F4a); retry ต้องปิดต้นทางได้โดยไม่ย้ายยอดซ้ำ (FR-F6).

**Migration (schema_v 6 → 7, CR-278):** ไม่ backfill — reader รับ `qty_per_person` ทั้ง number (≤ v6) และ `qty_str` (v7) และคำนวณผ่าน Decimal เท่านั้น; writer ใหม่ (สร้าง/แก้ในฟอร์ม, รวมสินค้า, seed) เขียน `qty_str` + stamp `schema_v 7` (ฟอร์มและรวมสินค้าผ่าน `upgradeItemMasterShape`). `validate_doc_update` ไม่ตรวจชนิด field นี้.

**Migration (schema_v 5 → 6, CR-191):** ไม่ backfill — reader รับ `allergens` ทั้ง `string` (≤ v5: แยกด้วย `,`, trim, ตัดค่าว่าง) และ `[str]` (v6); writer ใหม่ (สร้าง/แก้ในฟอร์ม, รวมสินค้า) เขียน array + stamp `schema_v 6`. ข้อความเดิมที่ตรง label master ถูก map เป็น code ตอนเทียบและตอนบันทึกฟอร์ม; ที่ไม่ตรงคงเป็น free text ใน array (แสดงผลแต่ไม่ match).

**Migration (schema_v 4 → 5, CR-143 §F):** additive `merged_into` (opt) — doc `schema_v 4` อ่านได้ปกติ ไม่ backfill.

**Migration/compatibility (CR-119/120/125):** `item_master` ใช้ `schema_v 4` ตาม CR-082/084;
การเพิ่ม canonical category ID, LPG fields และ canonical UOM code เป็น additive ต่อ v4 ไม่ bump version เพิ่ม
และ documents เดิมยังอ่านได้.

- **Legacy Base Unit Compatibility Matrix:**
  ค่า `base_unit` ภาษาไทยดั้งเดิมและรหัสใหม่แมปตามตารางด้านล่าง. ฟังก์ชัน `formatUnit` รองรับการอ่านทั้งรหัสสากลและข้อความภาษาไทย legacy ตลอดอายุระบบ โดยไม่ต้องบังคับ batch rewrite:

  | Legacy Thai `base_unit` | Canonical `unit_of_measure.code` | แสดงผลภาษาไทย (`formatUnit`) |
  | ----------------------- | -------------------------------- | ---------------------------- |
  | `ชิ้น`                  | `piece`                          | ชิ้น                         |
  | `ถัง`                   | `cylinder`                       | ถัง                          |
  | `กรัม`                  | `g`                              | กรัม                         |
  | `กิโลกรัม`              | `kg`                             | กิโลกรัม                     |
  | `มิลลิลิตร`             | `ml`                             | มิลลิลิตร                    |
  | `ลิตร`                  | `l`                              | ลิตร                         |
  | `กล่อง`                 | `box`                            | กล่อง                        |
  | `แพ็ค` / `แพค`          | `pack`                           | แพ็ค                         |
  | `ขวด`                   | `bottle`                         | ขวด                          |
  | `กระป๋อง`               | `can`                            | กระป๋อง                      |
  | `ซอง`                   | `sachet`                         | ซอง                          |
  | `แผง` / `เม็ด`          | `tablet`                         | เม็ด                         |
  | `ชุด`                   | `set`                            | ชุด                          |

- **Write Path Policy:** การสร้าง `ItemMaster` ใหม่ต้องใช้ canonical `base_unit` ตาม `unit_of_measure.code` (regex `^[a-z][a-z0-9_]{0,15}$`). การอัปเดตเอกสารเดิมอนุญาตให้คงค่า legacy หรือปรับเป็นรหัส canonical ได้ เพื่อไม่บล็อกการแก้ไขฟิลด์อื่น.
- **FUEL_ENERGY Amendment (CR-125 amends CR-120):** ล็อค `base_unit = "cylinder"` สำหรับแก๊ส LPG (แทนภาษาไทย `"ถัง"`) เพื่อให้เป็นไปตามระบบรหัสสากล โดย UI แสดงผลเป็น `"ถัง"` อัตโนมัติผ่าน `formatUnit`.
- การสร้างหรือแก้ไขใหม่ของหมวด FUEL_ENERGY ต้องเขียนค่า LPG fields ครบและเก็บ `category` เป็น ID.
- อาหารปรุงสำเร็จใหม่ต้องเป็น `ItemMaster` รายชนิดภายใต้ `category: item_category:ready_meal` และ `type_class: CONSUMABLE` ตาม CR-121.

### 4.3 `recipe` — `recipe:{ulid}` · **schema_v 4** (ขยาย field)

> **schema_v 4** — `ingredients[].quantity` / `standard_portions` / `standard_duration_hours` เป็น
> `qty_str` (CR-038); ตัด `is_default` ออกจาก Catalog (CR-084).

| Field                     | ชนิด                                                      | req | หมายเหตุ                                                                                                                                         |
| ------------------------- | --------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `label`                   | str                                                       | req | ชื่อแสดงผลภาษาไทย เช่น "ข้าวไข่เจียว"                                                                                                            |
| `ingredients`             | [{`item_master_id`:str, `quantity`:qty_str>0, `uom`:str}] | req | รายการวัตถุดิบและปริมาณ; `item_master_id` → `item_master:{sku\|ulid}`; `uom` สอดคล้องกับ `base_unit` หรือ packaging (out-of-scope สำหรับ CR-125) |
| `standard_portions`       | qty_str>0                                                 | req | จำนวนที่ผลิตได้ต่อหนึ่งรอบประกอบอาหาร                                                                                                            |
| `standard_duration_hours` | qty_str>0                                                 | req | ระยะเวลาปรุงในหน่วยชั่วโมง                                                                                                                       |
| `deactivated`             | bool                                                      | opt | default `false`; ถ้า `true` คือปิดการใช้งาน ไม่แสดงให้เลือกในแผนเตรียมอาหารใหม่                                                                  |
| `override`                | bool                                                      | opt | default `false`; ถ้า `true` คือเอกสารปรับแต่งสูตรเฉพาะศูนย์ในฐานข้อมูล `shelter_*`                                                               |
| `shelter_code`            | str                                                       | opt | รหัสศูนย์พักพิงเจ้าของเอกสาร (มีเฉพาะเอกสารใน DB ของศูนย์)                                                                                       |
| `description` | str | opt | หมายเหตุเพิ่มเติมของสูตร (free text, trim, ≤ 2000 ตัวอักษร; ไม่มี field เมื่อว่าง) เช่น เครื่องปรุง/ปริมาณที่ไม่ได้ตัดสต็อก; additive ไม่ bump `schema_v` — [CR-269](../changes/05-D-kitchen/CR-269-recipe-description-field.md) (#1553) |

`producible(recipe) = min(stock_balance[item_master_id] / quantity)` — คำนวณฝั่ง client ด้วย Decimal (data-model §4)

**Migration (schema_v 3 → 4):** pre-prod — wipe/re-seed; `is_default` ถูกตัดออกจากเอกสาร
และ item_master ใช้ schema_v 4 ตาม CR-082/084

> **Migration note:** `supply_item` docs (schema_v 1) ยังคงอยู่ใน DB จนกว่าจะ migrate; client ต้อง handle ทั้ง `item:` prefix (เดิม) และ `item_master:` prefix (ใหม่) ในช่วง transition

### 4.4 `sop_profile` — `sop_profile:{slug}:{version}`

> **schema_v 3** — อัปเดต ratios whitelist 3 → 20 canonical keys (CR-006 amendment 2026-06-25 + CR-021). เพิ่ม `SOP_RATIO_KIND` (multiply/divide/threshold) สำหรับ calc engine (T-31).
> **Migration Note:** `schema_v` bumped due to CR-006 / CR-021. No production backfill needed. Devs must re-run the seed script (which now auto-overwrites) or delete stale catalog docs. **Breaking Change:** Legacy 3-key ratios (rice_g_per_person_meal, toilet_per_person) removed. All 20 canonical keys required; no auto-mapping from legacy keys. Devs must re-run seed or delete stale docs.
> schema_v 2 — ย้ายมาอยู่ catalog DB, ตัด `shelter_code` ออกเพื่อใช้เป็น Master Profile ส่วนกลาง (ตาม [CR-006](../changes/07-B-sop/CR-006-sop-profile-master-override.md) และ [CR-015](../changes/07-B-sop/CR-015-sop-ratio-schema-two-tier.md))

| Field     | ชนิด                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`     | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | `sop_profile:{slug}:{version}` — แต่ละ immutable version ถูกบันทึกเป็น ID ในรูปแบบ `{slug}:{version}` (เช่น `sop_profile:sphere-baseline:2`)                                                                                                                                                                                  |
| `name`    | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | เช่น "Sphere baseline", "ปภ. มาตรฐาน"                                                                                                                                                                                                                                                                                         |
| `slug`    | str                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | Stable canonical slug used to group immutable version history; e.g. `"sphere-baseline"`. `slug` จะคงที่ข้ามเวอร์ชันของ profile เดียวกัน ในขณะที่ `version` เพิ่มขึ้นตามลำดับ                                                                                                                                                  |
| `ratios`  | {`water_l_per_person_day`:qty_str, `drinking_water_l_per_person_day`:qty_str, `cooking_water_l_per_person_day`:qty_str, `hygiene_water_l_per_person_day`:qty_str, `kcal_per_adult_day`:qty_str, `people_per_tap`:qty_str, `people_per_handpump`:qty_str, `people_per_open_well`:qty_str, `people_per_laundry`:qty_str, `people_per_bathing`:qty_str, `people_per_toilet_female`:qty_str, `people_per_toilet_male`:qty_str, `people_per_dining_point_adult`:qty_str, `people_per_dining_point_child`:qty_str, `m2_per_person_living`:qty_str, `m2_per_person_living_cold`:qty_str, `m2_per_person_total`:qty_str, `max_waterpoint_distance_m`:qty_str, `max_queue_minutes`:qty_str, `people_per_volunteer`:qty_str} | req | ratios ต้องระบุคีย์ครบถ้วน (Full Ratios Requirement) ใช้ 20-key strict schema ทั้ง Master และ Override                                                                                                                                                                                                                        |
| `version` | int                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | req | เลขเวอร์ชันของ profile ภายใต้ `slug` นั้น (เริ่มจาก 1)                                                                                                                                                                                                                                                                        |
| `active`  | bool                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | req | (Backward-compatible projection only) `sop_profile_active:global` pointer เป็น **Authoritative Active State** เพียงหนึ่งเดียวในการตัดสิน active master (`active_profile_id`, `active_slug`, `active_version`). ค่า `sop_profile.active` บนเอกสาร profile รายตัวเป็นเพียง read-model / projection ห้ามนำมาตัดสิน active master |

> **Legacy Compatibility Note:** เอกสาร catalog ในอดีตก่อนการเปลี่ยนสเปก T-30 อาจมีรูปแบบ ID เดิม (เช่น `sop_profile:{ulid}` หรือ `sop_profile:{name}`) และอาจไม่มี field `slug` (ซึ่ง repository จะคำนวณ `slug` จาก `name` เมื่ออ่านเอกสารเก่า). เอกสาร Master SOP ใหม่ทั้งหมดที่เขียนด้วย T-30 จะใช้ ID รูปแบบ `sop_profile:{slug}:{version}` และต้องมี field `slug` เสมอ. ไม่มีสัญญาในการทำ automatic batch migration, backfill หรือ cross-document referential integrity validation.

### 4.5 `sop_profile_active` — `sop_profile_active:global` (Singleton Pointer)

> **schema_v 1** — Singleton coordination document สำหรับตัดสิน Active Master SOP Profile เพียงหนึ่งเดียวทั่วทั้งระบบผ่าน Optimistic Concurrency Control (CAS) ด้วย `_rev` (ผ่าน `putDoc` ด้วย `{ onConflict: 'throw' }`). **ข้อจำกัดการตรวจสอบของ CouchDB:** ฟังก์ชัน `validate_doc_update` ของ CouchDB ทำงานตรวจสอบความถูกต้องของเอกสารแต่ละฉบับแยกจากกันแบบเดี่ยว (Single-document isolation) จึงตรวจสอบได้เฉพาะโครงสร้าง field, schema_v และ immutable fields ของ pointer เอง แต่ไม่สามารถทำ cross-document validation เพื่อรับรองว่า `active_profile_id` อ้างอิงไปยังเอกสาร `sop_profile` ที่มีอยู่จริงใน database ได้

| Field               | ชนิด | req | หมายเหตุ                                           |
| ------------------- | ---- | --- | -------------------------------------------------- |
| `_id`               | str  | req | บังคับเป็น `"sop_profile_active:global"`           |
| `active_profile_id` | str  | req | ID เอกสาร `sop_profile` ที่เป็น Master Active หลัก |
| `active_slug`       | str  | req | Slug ของ Master Active หลัก                        |
| `active_version`    | int  | req | เลขเวอร์ชันที่กำลังใช้งานอยู่                      |
| `updated_at`        | str  | req | เวลา ISO-8601 UTC                                  |
| `updated_by`        | str  | req | ผู้ดำเนินการอัปเดต                                 |

### 4.6 `food_sphere_standard` — `food_sphere_standard:{target_segment}:{req_group_id}` · **schema_v 3**

> **schema_v 3 (CR-238)** — `daily_demand` เป็น qty_str (ดู Migration ด้านล่าง)  
> **schema_v 2 (CR-130)** — กำหนดเกณฑ์มาตรฐานปริมาณความต้องการสารอาหารและเสบียงต่อคนต่อวัน อ้างอิงตามมาตรฐาน Sphere Handbook (CR-058, CR-095, CR-130)

| Field                       | ชนิด                                                                      | req | หมายเหตุ                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                       | str                                                                       | req | รูปแบบ `"food_sphere_standard:{target_segment}:{req_group_id}"` เช่น `"food_sphere_standard:ALL:FOOD_ENERGY"` หรือ `"food_sphere_standard:INFANT:FOOD_ENERGY"` |
| `_rev`                      | str                                                                       | sys | MVCC revision ของ CouchDB                                                                                                                                      |
| `type`                      | str                                                                       | req | บังคับเป็น `"food_sphere_standard"`                                                                                                                            |
| `schema_v`                  | int                                                                       | req | เวอร์ชันของสกีมา ปัจจุบัน `3` (CR-238: `daily_demand` เป็น qty_str; ก่อนหน้า `2` จาก CR-130 เปลี่ยน enum target_segment และ `_id`)                                                              |
| `target_segment`            | enum(`ALL`,`INFANT`,`YOUNG_CHILD`,`OLDER_CHILD`,`TEEN`,`ADULT`,`ELDERLY`) | req | กลุ่มเป้าหมายประชากร (ปรับตามช่วงอายุจริงในระบบ evacuee ตาม CR-130)                                                                                            |
| `req_group_id`              | str                                                                       | req | รหัสกลุ่มความต้องการ (Raw group ID เช่น `"FOOD_ENERGY"`, `"FOOD_FAT"`, `"FOOD_PROTEIN"` อ้างอิงเอกสาร `requirement_group:{group_id}`)                          |
| `daily_demand`              | qty_str>0                                                                 | req | ปริมาณความต้องการต่อคนต่อวัน (> 0) เป็น string ทศนิยม ≤ 4 หลัก เช่น `"2100"`, `"0.25"` (เอกสารเดิมเก็บเป็น number)                                                                                                             |
| `standard_uom`              | str                                                                       | opt | หน่วยนับมาตรฐานที่แสดงผล (ดึงค่าตั้งต้นจาก `requirement_group.standard_uom`) เช่น `"kcal"`, `"gram"`, `"liter"`                                                |
| `effective_date`            | str                                                                       | req | วันที่มีผลบังคับใช้ รูปแบบ ISO Date (`YYYY-MM-DD`)                                                                                                             |
| `status`                    | enum(`active`,`inactive`)                                                 | req | สถานะการใช้งาน: `active` = นำไปคำนวณ demand, `inactive` = ปิดการใช้งาน (Soft-deleted) (ค่าเริ่มต้น `active`, read fallback `active`)                           |
| `source`                    | enum(`SPHERE_BASELINE`,`SHELTER_OVERRIDE`)                                | req | แหล่งที่มา: `SPHERE_BASELINE` (ส่วนกลางใน catalog DB) หรือ `SHELTER_OVERRIDE` (เฉพาะศูนย์ใน `shelter_{shelter_code}` DB)                                       |
| `shelter_code`              | str                                                                       | opt | มีค่าเฉพาะเมื่อ `source = SHELTER_OVERRIDE`; ไม่มีเมื่อเป็น `SPHERE_BASELINE` (ใช้ตรวจ doc หลง db)                                                             |
| `created_at` / `updated_at` | ts                                                                        | req | เวลาสร้าง / ปรับปรุงเอกสาร (ISO-8601 UTC)                                                                                                                      |
| `created_by`                | str                                                                       | req | Username ของผู้สร้างหรือแก้ไขข้อมูล                                                                                                                            |
| `updated_by`                | str                                                                       | opt | Username ของผู้แก้ไขล่าสุด (audit trail); opt เพื่อให้สอดคล้องกับ Common Envelope §0                                                                           |

**Soft-delete & Calculation rules (`status`):**

- **ห้ามทำ Hard-Delete (`repo.remove()`) เด็ดขาด:** การลบให้ปรับสถานะเป็น `{ status: 'inactive', updated_at: now() }` เพื่อป้องกัน Orphaned References และไม่ให้ประวัติการคำนวณย้อนหลังใน `daily_calc` เสียหาย (Delete-in-use Policy ตาม CR-053 / §3.3)
- **การกู้คืน (Reactivate):** รองรับ action ให้ผู้ใช้เปิดใช้งานกลับมาเป็น `status: 'active'` ได้ตลอดเวลา
- **Dropdown & Form rules:** ฟอร์มสร้างใหม่กรองเฉพาะ `status === 'active'`; ฟอร์มแก้ไขและตารางประวัติ/Audit trail ไม่กรองทิ้ง สามารถ resolve ค่าเดิมได้แม้เป็น inactive
- **Calculation Engine (`food-sphere-calc.ts`):** กรองเฉพาะเกณฑ์ที่ `(s.status ?? 'active') === 'active'` หากกลุ่มใดไม่มีเกณฑ์ active ให้ demand เป็น `0`
- **Migration (CR-130 schema_v 1 → 2):** รูปเอกสารที่ persist เปลี่ยน enum และ `_id` จึงใช้แนวทาง unseed + seed ใหม่ (`pnpm unseed:master && pnpm seed:master`) เพื่อสร้างเอกสาร `schema_v: 2` ทั้งหมด; ใน runtime เอกสาร `schema_v: 1` ที่ค้างอยู่ยังสามารถอ่านได้โดยไม่ throw แต่จะไม่ถูกนำไปคำนวณหาก target_segment ไม่ตรงกับ enum ใหม่
- **Migration (CR-238 schema_v 2 → 3):** `daily_demand` เปลี่ยนจาก number เป็น qty_str; client ตรวจและปัดค่า number/string เดิมเป็น qty_str 4 ตำแหน่งตอนอ่าน; ค่าที่ผิดรูปหรือไม่ผ่านกฎหยุดคำนวณพร้อมแจ้ง record และ field และเขียนกลับเป็น qty_str + `schema_v: 3` เมื่อบันทึก ไม่มี migration script — client เวอร์ชันเก่าตรวจ `typeof daily_demand === 'number'` จึงไม่เห็น doc ที่เขียนใหม่ ต้องรีโหลดแอปเป็นเวอร์ชันใหม่ (CR-238 Migration)

**Index & Views:**

- Primary Key lookup: `food_sphere_standard:{target_segment}:{req_group_id}`
- Mango index: `(type, target_segment, req_group_id, effective_date)`

---

### 4.7 `requirement_group` — `requirement_group:{group_id}` · **schema_v 2**

> **Draft `draft-centralized-requirement-groups` (PR #1600):** fields below describe each group stored inside `central_ops/requirement_group_configuration:central`; `source` selects `baseline` or `overrides[shelter_code]` and no longer names a CouchDB database. The old per-document records in `catalog` and `shelter_*` remain read-only during and after cutover.

> **Decision sync 2026-11-08 (#1282, kong):** ใน effective config ของแต่ละศูนย์ (baseline รวม shelter override) `item_id` หนึ่งรายการอยู่ได้ในกลุ่มที่ active ไม่เกินหนึ่งกลุ่ม; กลุ่ม inactive ไม่นับและ `status` ที่ไม่มีค่าอ่านเป็น active. ไม่เปลี่ยนรูปร่างเอกสารหรือ `schema_v`.

> **schema_v 2 (CR-238)** — `conversion_factor` / `share_percent` เป็น qty_str (ดู Migration ด้านล่าง)  
> **schema_v 1** — กลุ่มความต้องการสารอาหารหลักและเกณฑ์การแปลงหน่วยสินค้าเข้าสู่มาตรฐานโภชนาการ (CR-058, CR-095)  
> **ID Pattern:** ใช้ prefix `requirement_group:` (เช่น `requirement_group:FOOD_ENERGY`)

| Field                       | ชนิด                                                                               | req | หมายเหตุ                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------ |
| `_id`                       | str                                                                                | req | รูปแบบ `"requirement_group:{group_id}"` เช่น `"requirement_group:FOOD_ENERGY"`                                                 |
| `_rev`                      | str                                                                                | sys | MVCC revision ของ CouchDB                                                                                                      |
| `type`                      | str                                                                                | req | บังคับเป็น `"requirement_group"`                                                                                               |
| `schema_v`                  | int                                                                                | req | เวอร์ชันของสกีมา ปัจจุบัน `2` (CR-238; เริ่มต้น `1`)                                                                                                  |
| `name`                      | str                                                                                | req | ชื่อแสดงผลภาษาไทย เช่น `"พลังงานอาหาร"`, `"ไขมัน"`, `"โปรตีน"`                                                                 |
| `standard_uom`              | str                                                                                | req | หน่วยนับมาตรฐานประจำกลุ่ม เช่น `"kcal"`, `"gram"`, `"liter"` (ใช้ Auto-fill ในหน้าจอกำหนด Sphere)                              |
| `status`                    | enum(`active`,`inactive`)                                                          | req | สถานะการใช้งาน: `active` = ใช้งานปกติ, `inactive` = ปิดการใช้งาน (Soft-deleted) (ค่าเริ่มต้น `active`, read fallback `active`) |
| `item_maps`                 | [{`item_id`:str, `base_uom`:str, `conversion_factor`:qty_str>0, `share_percent`:qty_str?}] | opt | รายการสินค้าที่จับคู่เข้ากลุ่มความต้องการนี้ (ดูโครงสร้างย่อยด้านล่าง)                                                         |
| `source`                    | enum(`SPHERE_BASELINE`,`SHELTER_OVERRIDE`)                                         | req | แหล่งที่มา: `SPHERE_BASELINE` (ส่วนกลางใน catalog DB) หรือ `SHELTER_OVERRIDE` (เฉพาะศูนย์ใน `shelter_{shelter_code}` DB)       |
| `shelter_code`              | str                                                                                | opt | มีค่าเฉพาะเมื่อ `source = SHELTER_OVERRIDE`; ไม่มีเมื่อเป็น `SPHERE_BASELINE` (ใช้ตรวจ doc หลง db)                             |
| `created_at` / `updated_at` | ts                                                                                 | req | เวลาสร้าง / ปรับปรุงเอกสาร (ISO-8601 UTC)                                                                                      |
| `created_by`                | str                                                                                | req | Username ของผู้สร้างหรือแก้ไขข้อมูล                                                                                            |
| `updated_by`                | str                                                                                | opt | Username ของผู้แก้ไขล่าสุด (audit trail); opt เพื่อให้สอดคล้องกับ Common Envelope §0                                           |

**โครงสร้างย่อย `item_maps[]`:**

- `item_id`: `str (req)` — อ้างอิง `item_master:{sku|ulid}`
- `base_uom`: `str (req)` — หน่วยนับพื้นฐานของสินค้า (Read-only อ้างอิงจาก `item_master`)
- `conversion_factor`: `qty_str>0 (req)` — ตัวคูณแปลงจาก Base UOM ไปเป็น Standard UOM
- `share_percent`: `qty_str (opt)` — สัดส่วนเป้าหมายในเมนู (0–100%); validation warning เมื่อผลรวมในกลุ่ม ≠ 100% แต่ไม่บล็อก save
- **ความไม่ซ้ำของสินค้า (decision sync #1282):** ภายในกลุ่มเดียวกันห้ามมี `item_id` ซ้ำ; ใน effective config ของแต่ละศูนย์ `item_id` ต้องไม่อยู่ในกลุ่ม active อื่นด้วย (baseline และ override รวมกัน; `status` ที่ไม่มีค่าอ่านเป็น active). คนละศูนย์ตั้งค่าไม่เหมือนกันได้. บังคับตอนบันทึกและตอนเปิดใช้กลุ่ม; แถว inactive ไม่ขัดกัน.

**Soft-delete & Dropdown rules (`status`):**

- **ห้ามทำ Hard-Delete (`repo.remove()`) เด็ดขาด:** การลบให้ปรับสถานะเป็น `{ status: 'inactive', updated_at: now() }` ป้องกัน orphaned references; รองรับการ Reactivate กลับเป็น `active` ได้ตลอดเวลา
- **Dropdown & Form rules:** Dropdown ในการเลือกกลุ่มความต้องการ (หน้าเกณฑ์โภชนาการ หรือหน้านโยบายเติมสต็อก) กรองเฉพาะ `status === 'active'`; ฟอร์มแก้ไขและ audit trail ไม่กรองทิ้ง สามารถ resolve ชื่อกลุ่มและ UOM ได้ตามปกติ
- **Backward compatibility:** read-time fallback `status` เป็น `'active'`
- **Migration (CR-238 schema_v 1 → 2):** `item_maps[].conversion_factor` / `share_percent` เปลี่ยนจาก number เป็น qty_str; client ตรวจและปัดค่า number/string เดิมเป็น qty_str 4 ตำแหน่งตอนอ่าน; ค่าที่ผิดรูปหรือไม่ผ่านกฎหยุดคำนวณพร้อมแจ้ง record และ field และเขียนกลับเป็น qty_str + `schema_v: 2` เมื่อบันทึก ไม่มี migration script

**Index & Views:**

- Primary Key lookup: `requirement_group:{group_id}`
- Mango index: `(type, name)`

---

### 4.8 `replenishment_policy` — `replenishment_policy:{scope_type}:{target_id}` · **schema_v 1**

> **schema_v 1** — นโยบายการเติมสต็อกและเกณฑ์ความปลอดภัยสำหรับแจ้งเตือน Days of Coverage (DoC) (CR-058, CR-095, Task T-22)

| Field                       | ชนิด                                       | req | หมายเหตุ                                                                                                                                                          |
| --------------------------- | ------------------------------------------ | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                       | str                                        | req | รูปแบบ `"replenishment_policy:{scope_type}:{target_id}"` เช่น `"replenishment_policy:GLOBAL:DEFAULT"` หรือ `"replenishment_policy:REQUIREMENT_GROUP:FOOD_ENERGY"` |
| `_rev`                      | str                                        | sys | MVCC revision ของ CouchDB                                                                                                                                         |
| `type`                      | str                                        | req | บังคับเป็น `"replenishment_policy"`                                                                                                                               |
| `schema_v`                  | int                                        | req | เวอร์ชันของสกีมา เริ่มต้น `1`                                                                                                                                     |
| `scope_type`                | enum(`GLOBAL`,`REQUIREMENT_GROUP`,`ITEM`)  | req | ขอบเขตนโยบาย: `GLOBAL`, `REQUIREMENT_GROUP`, `ITEM`                                                                                                               |
| `target_id`                 | str                                        | req | รหัสเป้าหมายตามขอบเขต: `GLOBAL` → `"DEFAULT"` · `REQUIREMENT_GROUP` → เช่น `"FOOD_ENERGY"` · `ITEM` → เช่น `"item_master:RICE_5KG"`                               |
| `lead_time_days`            | int≥0                                      | req | ระยะเวลารอคอยสินค้า (วัน) เช่น `2`                                                                                                                                |
| `review_period_days`        | int≥0                                      | req | รอบระยะเวลาตรวจนับ/สั่งเติม (วัน) เช่น `3`                                                                                                                        |
| `safety_days`               | int≥0                                      | req | วันสำรองเผื่อฉุกเฉิน (วัน) เช่น `2`                                                                                                                               |
| `min_doc_days`              | int≥0                                      | req | DoC จุดวิกฤต (วัน) — เมื่อ DoC ต่ำกว่าค่านี้จะระบุ alert สั่งซื้อจำเป็น; ต้อง $< \text{Standard Reorder Days}$ และ $< \text{max\_doc\_days}$                      |
| `max_doc_days`              | int≥0                                      | req | DoC เพดานสูงสุด (วัน) — เมื่อ DoC เกินค่านี้จะระบุ Overstock alert; ต้อง $> \text{min\_doc\_days}$                                                                |
| `status`                    | enum(`active`,`inactive`)                  | req | สถานะการใช้งาน: `active` = มีผลประเมิน DoC, `inactive` = ปิดการใช้งาน (Soft-deleted) (ค่าเริ่มต้น `active`, read fallback `active`)                               |
| `source`                    | enum(`SPHERE_BASELINE`,`SHELTER_OVERRIDE`) | req | แหล่งที่มา: `SPHERE_BASELINE` (ส่วนกลางใน catalog DB) หรือ `SHELTER_OVERRIDE` (เฉพาะศูนย์ใน `shelter_{shelter_code}` DB)                                          |
| `shelter_code`              | str                                        | opt | มีค่าเฉพาะเมื่อ `source = SHELTER_OVERRIDE`; ไม่มีเมื่อเป็น `SPHERE_BASELINE` (ใช้ตรวจ doc หลง db)                                                                |
| `created_at` / `updated_at` | ts                                         | req | เวลาสร้าง / ปรับปรุงเอกสาร (ISO-8601 UTC)                                                                                                                         |
| `created_by`                | str                                        | req | Username ของผู้สร้างหรือแก้ไขข้อมูล                                                                                                                               |
| `updated_by`                | str                                        | opt | Username ของผู้แก้ไขล่าสุด (audit trail); opt เพื่อให้สอดคล้องกับ Common Envelope §0                                                                              |

**Soft-delete & Policy Resolution rules (`status`):**

- **ห้ามทำ Hard-Delete (`repo.remove()`) เด็ดขาด:** การลบให้ปรับสถานะเป็น `{ status: 'inactive', updated_at: now() }`; รองรับการ Reactivate กลับเป็น `active` ได้ตลอดเวลา
- **Dropdown & Form rules:** Dropdown ในการเลือก Target กรองเฉพาะ `status === 'active'`; ฟอร์มแก้ไขและ audit trail ไม่กรองทิ้ง
- **DoC & Policy Resolution (`food-sphere-table.ts`):** ฟังก์ชัน `resolveItemPolicy` จะเลือกเฉพาะนโยบายที่มีสถานะ `(p.status ?? 'active') === 'active'` ตามลำดับ Priority (`ITEM` $\rightarrow$ `REQUIREMENT_GROUP` $\rightarrow$ `GLOBAL`) ถ้านโยบายถูกปิดใช้งาน จะ fallback ตกไปใช้นโยบายระดับถัดไป
- **Backward compatibility:** Additive `schema_v: 1` ไม่ bump เวอร์ชัน, read-time fallback เป็น `'active'`, ไม่ต้อง batch migration

**Index & Views:**

- Primary Key lookup: `replenishment_policy:{scope_type}:{target_id}`
- Mango index: `(type, scope_type, target_id)`

### 4.9 `unit_of_measure` — `unit_of_measure:{code}` · **schema_v 1** (CR-125)

หน่วยนับเป็น master data ระดับส่วนกลางในฐานข้อมูล `catalog` เท่านั้น และ replicate ลงอุปกรณ์แบบ read-only.
เอกสารระบบที่ seed จาก `FALLBACK_UNIT_DEFINITIONS` ใช้ deterministic ID ตาม `code` และกำหนด
`is_protected: true`; หน่วยที่ผู้ดูแลระบบสร้างเองกำหนด `is_protected: false` ได้.

**Write boundary & Authorization:**

- **Central Catalog (`catalog` DB):** เป็น Source of Record เดียว. การเขียน/แก้ไข master data ทำได้เฉพาะบทบาท `system_admin` ที่ระดับ Application; CouchDB transport อนุญาตเฉพาะ user ที่มี role `system_admin` หรือ `_admin` session bypass.
- **Shelter Database (`shelter_{shelter_code}` DB):** **ปฏิเสธการเขียน `unit_of_measure` ทุกกรณี** (`doc type not allowed yet: unit_of_measure`) โดย shelter client อ่านผ่าน catalog replica ตาม endpoint policy เท่านั้น เพื่อป้องกันไม่ให้ข้อมูล master แต่ละศูนย์แตกแถว.

| Field            | ชนิด                                            | req | หมายเหตุ                                                                                                                     |
| ---------------- | ----------------------------------------------- | --- | ---------------------------------------------------------------------------------------------------------------------------- |
| `code`           | str                                             | req | lowercase `[a-z][a-z0-9_]{0,15}`; deterministic primary key suffix (`unit_of_measure:{code}`) และ immutable สำหรับทุกเอกสาร  |
| `label_th`       | str                                             | req | ชื่อหน่วยภาษาไทย; ห้ามว่างเปล่า                                                                                              |
| `label_th_short` | str                                             | opt | ชื่อย่อภาษาไทย เช่น `กก.` หรือ `มล.`                                                                                         |
| `label_en`       | str                                             | req | ชื่อหน่วยภาษาอังกฤษ/สัญลักษณ์; ห้ามว่างเปล่า                                                                                 |
| `dimension`      | enum(`count`,`mass`,`volume`,`length`,`energy`) | req | มิติของหน่วย ใช้ตรวจความสอดคล้องของข้อมูล master; `energy` เพิ่มสำหรับหน่วยโภชนาการ (`kcal`) ตามมติเจ้าของโครงการ 2026-09-24 |
| `is_protected`   | bool                                            | opt | default `false`; หน่วยระบบที่ seed ต้องเป็น `true`                                                                           |
| `sort_order`     | num                                             | opt | ลำดับแสดงผลในรายการหน่วย                                                                                                     |
| `deactivated`    | bool                                            | opt | default `false`; หน่วยที่ปิดใช้งานไม่ควรปรากฏในตัวเลือกใหม่                                                                  |

**Universal Invariants (บังคับกับทุก `unit_of_measure`):**

- **Immutable Code:** ฟิลด์ `code` เป็น immutable ห้ามแก้ไขในทุกกรณี (`oldDoc.code !== newDoc.code` จะถูก reject) เนื่องจาก `code` สัมพันธ์โดยตรงกับ `_id` และถูกใช้เป็น foreign-key reference ใน `item_master.base_unit`. หากต้องการเปลี่ยนรหัส ให้สร้างหน่วยใหม่และตั้งค่าหน่วยเดิมเป็น `deactivated: true`.

**Protected UOM Invariants (เมื่อ `oldDoc.is_protected === true`):**

- **ห้ามลบ:** ปฏิเสธการลบ (`newDoc._deleted === true`) ด้วย `Cannot delete system protected unit of measure`
- **Immutable Code & Dimension:** ปฏิเสธการแก้ `code` หรือ `dimension` ด้วย `Cannot modify code or dimension of a protected unit of measure`
- **ห้ามปลดสถานะ Protected:** หากคำขออัปเดตส่ง `newDoc.is_protected !== true` (ตรวจตรงเงื่อนไข `oldDoc.type === 'unit_of_measure' && oldDoc.is_protected === true && newDoc.is_protected !== true`) จะถูกปฏิเสธด้วย `Cannot unprotect a system protected unit of measure`
- **ฟิลด์ที่อนุญาตให้แก้ไข:** `system_admin` สามารถแก้ไข `label_th`, `label_th_short`, `label_en`, `sort_order` หรือ `deactivated` ได้ โดยต้องคง invariants ข้างต้นทั้งหมด

**Canonical seed set:**

| Dimension | Codes                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `count`   | `piece`, `unit`, `item`, `set`, `pair`, `box`, `pack`, `bag`, `sachet`, `bottle`, `can`, `tablet`, `bar`, `tube`, `roll`, `sheet`, `cloth`, `bundle`, `egg`, `fruit`, `ball`, `cylinder` |
| `mass`    | `g`, `kg`, `mg`, `mcg`                                                                                                                                                           |
| `volume`  | `gallon`, `ml`, `l`                                                                                                                                                              |
| `length`  | `m`                                                                                                                                                                              |
| `energy`  | `kcal`                                                                                                                                                                           |

รวม 31 หน่วย (`mg`, `mcg`, `kcal` เพิ่ม 2026-09-24 เพื่อรองรับหน่วยของ `requirement_group.standard_uom`; `ball` เพิ่มต่อจาก `fruit` ด้วย CR-125 Amendment A1 — `sort_order` 21, `gallon`..`kcal` เลื่อนเป็น 22–31). Seeder ต้องทำงานแบบ idempotent: สร้างเอกสารที่หายไป และบังคับ `code`, `dimension`,
`schema_v: 1` และ `is_protected: true` สำหรับเอกสารระบบ โดยคง label ที่ผู้ดูแลแก้ไขไว้ และคง `sort_order` เดิมเว้นแต่พบค่าซ้ำ (ถ้าซ้ำ เขียน `sort_order` ของทุกหน่วย protected ตามนิยาม — CR-125 FR-A1-4).

**Migration/compatibility (CR-125):** เพิ่ม doc type ใหม่แบบ additive ที่ `schema_v: 1`; ไม่ต้อง bump
`schema_v` ของ `item_master` หรือย้ายข้อมูลเดิม. ค่า `item_master.base_unit` เดิมที่เป็นภาษาไทยยังคงอ่านได้ตลอดอายุระบบ
ผ่านตาราง mapping ใน §4.2 และฟังก์ชัน `formatUnit` รองรับทั้งรหัสภาษาอังกฤษและข้อความภาษาไทย legacy.

**Index & Views:**

- Primary Key lookup: `unit_of_measure:{code}`
- รายการหน่วยอ่านด้วย filter ตาม `type = unit_of_measure`; deactivated ใช้กรองที่ query/UI

---

## 5. DB `central_ops` (central เท่านั้น)

### 5.0 `requirement_group_configuration` — `requirement_group_configuration:central` · singleton

> **Draft `draft-centralized-requirement-groups` (PR #1600):** one CouchDB revision serializes baseline and shelter override changes.

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `_id` | str | req | `requirement_group_configuration:central` |
| `_rev` | str | sys | MVCC revision ใช้ compare-and-set สำหรับทุก write |
| `type` | str | req | `requirement_group_configuration` |
| `schema_v` | int | req | `1` |
| `baseline` | `requirement_group[]` | req | กลุ่ม `SPHERE_BASELINE` |
| `overrides` | `Record<shelter_code, requirement_group[]>` | req | กลุ่ม `SHELTER_OVERRIDE` แยกตามศูนย์ |

การแก้ไขต้องตรวจความไม่ซ้ำใน baseline และ effective configuration ของทุกศูนย์ภายใน CAS เดียวกัน; เมื่อ central ใช้งานไม่ได้ API ตอบ 503 และ UI ระงับการแก้ไข พร้อมแสดง stale notice ให้ข้อมูลจาก query cache ที่โหลดไว้ก่อนหน้า

### 5.1 `search_audit` — `search_audit:{ulid}` · **append-only**

> **CR-231:** public search (`POST /public/v1/occupants`) **ไม่เขียน `search_audit` อีกแล้ว** — เขียน Mongo `audit_events` (§5.1a) แทน
> (ไม่เขียนคู่, ไม่ migrate/backfill; collection `search_audits` เดิมคงไว้อ่านอย่างเดียว). `/external/v1/occupants` ไม่เปลี่ยน:
> ยังเขียน `search_audit` แบบ hash เท่านั้น, fail-open (ND-1).

| Field          | ชนิด                                          | req | หมายเหตุ                                                                  |
| -------------- | --------------------------------------------- | --- | ------------------------------------------------------------------------- |
| `query_kind`   | enum(`name`,`phone`,`national_id`,`passport`) | req | ชนิด query ที่ parse ได้จาก public occupants search (CR-044, path CR-065) |
| `query_hash`   | str                                           | req | SHA-256 ของ query (normalize แล้ว) — ไม่เก็บ query ตรง                    |
| `ip_hash`      | str                                           | req | —                                                                         |
| `result_count` | int≥0                                         | req | —                                                                         |
| `occurred_at`  | ts                                            | req | —                                                                         |

### 5.1a `audit_events` — Mongo `audit_events` (public log, single collection, schema_v 1) · **append-only** · CR-231

เก็บที่ **Mongo เท่านั้น — ไม่ sync เข้า CouchDB** (PII อยู่ที่ public plane). `_id` = `audit_event:{ULID}`.
ไม่มี retention / TTL — เก็บถาวร (#1213). Index: `{event_type: 1, occurred_at: -1}`. Append-only ที่ระดับ application code (ไม่ update/delete).

| Field | req | หมายเหตุ |
| --- | --- | --- |
| `_id` | req | `audit_event:{ULID}` |
| `schema_v` | req | `1` |
| `event_type` | req | dotted string; registry อยู่ที่เดียวใน `packages/tent-model` (`EVENT_REGISTRY`); ตอนนี้มี `public.search` |
| `occurred_at` | req | ts (UTC) |
| `actor` | req | `{kind: "public_searcher", ip_hash, client_ip?}` — `client_ip` **PII** ค่าจริงจาก `X-Real-IP` |
| `request_id` | opt | จาก header `X-Request-ID` ถ้ามี — ผูกกับ log ของ FastAPI/nginx |
| `subject` | opt | `{kind, id}` เมื่อ event ชี้ entity; `public.search` ไม่มี |
| `payload` | req | validate ต่อ `event_type` (ห้าม key นอก model) |

`public.search` `payload`: `query_kind` · `query_hash` (SHA-256; คำค้นไม่เก็บตรง) · `result_count` (int≥0) ·
`searcher {first_name 1–100, last_name 0–100 (ว่าง = ''), phone มือถือไทย 10 หลัก normalize แล้ว}` (**PII**) ·
`purpose` (`find_family`/`find_acquaintance`/`coordinate_aid`/`other`) · `purpose_note` (**PII** free text; มีเฉพาะ `purpose=other`, 1–200) ·
`consent_version` (`"search-v1"`). API ที่อ่าน `audit_events` ต้อง project `actor.client_ip` และ `payload.searcher`/`purpose_note` ออกโดย default.

> สิทธิ์ Mongo แบบ append-only ที่ระดับ DB ไม่ได้บังคับ (Mongo ทุก compose ยังไม่มี auth) — ต้องควบคุมสิทธิ์เข้าถึง Mongo ให้เหมาะกับ PII ที่เก็บถาวร (CR-231 FR-18)

### 5.2 `export_job` — `export_job:{ulid}`

| Field          | ชนิด                                             | req | หมายเหตุ         |
| -------------- | ------------------------------------------------ | --- | ---------------- |
| `kind`         | enum(`evacuees`,`movements`,`stock`,`donations`) | req | —                |
| `shelter_code` | str                                              | req | —                |
| `format`       | enum(`csv`,`xlsx`)                               | req | —                |
| `filters`      | {}                                               | opt | —                |
| `status`       | enum(`queued`,`running`,`done`,`failed`)         | req | —                |
| `requested_by` | str                                              | req | —                |
| `file`         | {`url`:str, `expires_at`:ts}\|null               | sys | ลิงก์อายุ 24 ชม. |
| `error`        | str\|null                                        | sys | เมื่อ failed     |

### 5.3 `shelter_counter` — `counter:shelter` (singleton)

ตัวนับกลางสำหรับ mint `shelter.code` แบบ sequential — อยู่ที่ central เท่านั้น (ไม่ replicate ลง edge/device:
edge/device ไม่เคย mint code). central เป็น single writer → code unique + monotonic by construction.
ไม่ขัดกับกติกา "ห้าม sequence กลางตอน offline" (data-model §2): rule นั้นห้ามเฉพาะ operational doc ที่
เขียน offline บน device; การ mint shelter เป็น central-only + ต้องมี WAN (`POST /api/v1/shelters`, api-contract §3).

| Field   | ชนิด  | req | หมายเหตุ                                                                                                                                              |
| ------- | ----- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value` | int≥0 | sys | เลขที่ allocate ล่าสุด (เริ่ม `0`) — provision ศูนย์ใหม่ = read-modify-write `value+1` แล้ว mint `code = "SH" + pad3(value)`; ชน `_rev` (409) → retry |

### 5.4 `referral` — `referral:{ulid}` · state machine (CR-045, CR-046, CR-167, Centralized Architecture)

> **การจัดเก็บข้อมูลแบบรวมศูนย์ (Centralized Cross-Tenant Database):**
> เอกสารส่งต่อทุกประเภท (`capacity`, `resource`, `medical-emergency`) จัดเก็บรวมกันในฐานข้อมูลกลาง `central_ops` โดยตรง (ไม่ใช่ `shelter_{shelter_code}`) เพื่อรองรับการทำงานข้ามศูนย์แบบไร้รอยต่อโดยไม่ต้อง Mirror เอกสารระหว่างฐานข้อมูล

| Field             | ชนิด                                                                              | req | หมายเหตุ                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evacuee_id`      | str                                                                               | req | —                                                                                                                                                                |
| `evacuee_summary` | {`first_name`:str, `last_name`:str, `gender`:str?}                                | opt | สแนปชอตชื่อ-นามสกุล และเพศของผู้ประสบภัยสำหรับให้ศูนย์ปลายทางแสดงผลได้ทันทีก่อนตอบรับ                                                                            |
| `referral_type`   | enum(`capacity`,`resource`,`medical-emergency`)                                   | req | default `medical-emergency` (CR-045)                                                                                                                             |
| `shelter_code`    | str                                                                               | req | รหัสศูนย์พักพิงต้นทางผู้สร้างคำร้อง                                                                                                                              |
| `to_shelter_code` | str                                                                               | opt | รหัสศูนย์พักพิงปลายทาง (ระบุเมื่อ `referral_type` = `capacity`)                                                                                                  |
| `to_org`          | {`name`:str?, `kind`:enum(`hospital`,`social_services`,`other`)?, `contact`:str?, `m5_facility_id`:int?} | opt | หน่วยงานปลายทาง (ระบุเมื่อ `referral_type` ≠ `capacity`) · `m5_facility_id` = M5 `facility_id` (TRF-001) เฉพาะใบโหมด `m5` (schema_v 3); worker อัปเดตเมื่อ สธ. เปลี่ยนโรงพยาบาลตอนอนุมัติ |
| `reason`          | str                                                                               | req | —                                                                                                                                                                |
| `response_reason` | str                                                                               | opt | เหตุผลประกอบการตอบรับ (`accepted`) หรือปฏิเสธ (`rejected`) (CR-045) — เขียนเฉพาะ transition ไป `accepted`/`rejected`; transition ไป `closed` ต้องไม่แก้ (CR-167) |
| `close_reason`    | str (≤2000)                                                                       | opt | เหตุผลของ transition ไป `closed` (ถอนคำขอ, ยกเลิกร่าง, ปิดรายการ, ปิดศูนย์) แยกจาก `response_reason` เพื่อไม่ทับเหตุผลที่ปลายทางเขียนไว้ (CR-167, `schema_v` 2)  |
| `urgency`         | enum(`normal`,`urgent`)                                                           | req | —                                                                                                                                                                |
| `status`          | enum(`draft`,`sent`,`accepted`,`rejected`,`closed`)                               | req | forward-only — ดู transitions ด้านล่าง                                                                                                                           |
| `timeline`        | {`sent`:{at,by}?, `responded`:{at,by}?, `closed`:{at,by}?}                        | sys | —                                                                                                                                                                |
| `notes`           | str                                                                               | opt | —                                                                                                                                                                |
| `dispatch_mode`   | enum(`tracking`,`m5`)                                                             | opt | `medical-emergency` เท่านั้น (schema_v 3) · ไม่มีค่า = `tracking` (ใบเดิมทั้งหมด) · `m5` = ส่งผ่าน M5 · เลือกตอนสร้างชุด |
| `batch_id`        | ulid                                                                              | opt | บังคับเมื่อ `dispatch_mode = m5` · ทุกใบที่มี `batch_id` เดียวกัน = ใบส่งต่อ M5 ใบเดียว · ใบเดิมไม่ backfill |
| `acuity`          | enum(`red`,`yellow`,`green`,`black`)                                              | opt | บังคับเมื่อ `m5` · รายคน แยกจาก `urgency` · UI ตั้งค่าเริ่มต้นจาก `screening.triage_level` ล่าสุดถ้ามี (CR-258) ไม่มีสี → ว่าง |
| `transport`       | {`vehicle_type`:enum(`ambulance`,`van`,`helicopter`,`other`), `note`:str?}       | opt | บังคับเมื่อ `m5` · พาหนะของศูนย์ · ร่วมกันทั้งชุด |
| `requester_contact` | {`name`:str, `role`:str, `phone`:str}                                           | opt | บังคับเมื่อ `m5` · ผู้ติดต่อกลับ ณ ตอนส่ง · ร่วมกันทั้งชุด |
| `external`        | {`system`:`m5`, `external_ref`:str(≤64), `code`:str, `status`:enum(`awaiting_review`,`pending`,`rejected`,`in_transit`,`arrived`,`cancelled`), `original_m5_facility_id`:int?, `review`:{`note`,`by`,`at`}?, `last_synced_at`:ts?} | sys | ลิงก์ไปใบ M5 · BFF เขียนตอนส่งสำเร็จ (`external_ref` = `TENT-{shelter_code}-{batch_id}`) · sync worker อัปเดตส่วนที่เหลือ · ทุกใบในชุดมีค่าเดียวกัน |

**`schema_v` 3 (draft CR referral-m5):** stamp เฉพาะใบ `dispatch_mode = m5` (มี field ของ M5) · ใบ `tracking` ยังสร้างเป็น v2 · reader รับ 1\|2\|3 · ปิดใบ v3 พร้อมเหตุผลต้องคงเป็น v3 (ห้ามลดเป็น v2) · **gate production:** ห้ามตั้ง env `M5_*` จนกว่า reader v3 จะ live

**`schema_v` (CR-167):** `2` สำหรับ doc ที่สร้างใหม่ · `1` ยังอ่านได้ (reader ต้องรับ 1\|2) ไม่ backfill · doc v1 ที่ถูกเขียน `close_reason` ต้องยกเป็น v2 ตอนเขียน · deploy สองขั้น: ปล่อย reader ที่รับ 1\|2 ก่อน แล้วค่อยปล่อย writer ที่เขียน v2 (client รุ่นเก่าใช้ `schema_v: z.literal(1)` + `safeParse` จึงกรอง doc v2 ทิ้งเงียบๆ) · `central_ops` ไม่มี `validate_doc_update` การบังคับอยู่ที่ server code

**Status transitions (forward-only):**

```
draft    → sent | closed          (closed = ยกเลิกร่างก่อนส่ง — CR-046)
sent     → accepted | rejected | closed   (sent → closed = ถอนคำขอ, ต้นทางเท่านั้น — CR-167)
accepted → closed
rejected → closed
closed   → (terminal)
```

> **สิทธิ์ของ `closed` (CR-167):** ทุกประเภท (`capacity`, `resource`, `medical-emergency`) ทำได้เฉพาะศูนย์ต้นทาง (`shelter_code`) ศูนย์ปลายทางปิดไม่ได้ (`403`)
> **ป้าย "ถอนคำขอ" เป็น derived:** `status = closed` และ `timeline.sent` มีค่า และ `timeline.responded` ไม่มีค่า — ห้ามเก็บเป็น field · ไม่มี `timeline.sent` = "ยกเลิกร่าง"
> **M5 (draft CR referral-m5 §4) — เฉพาะใบ `dispatch_mode = m5`:**
> 1. `accepted` / `rejected` มาจาก sync worker เท่านั้น — ผู้ใช้ได้ `409 EXTERNALLY_MANAGED`
> 2. `draft → sent` และ `sent → closed` ทำรายชุดผ่าน `/api/back-office/referral/batch/[batch_id]/m5/{submit,cancel}` เท่านั้น (endpoint รายใบได้ `409 EXTERNALLY_MANAGED`) · ยกเลิกร่างรายใบ (`draft → closed`) ได้
> 3. ถอน = M5 ถอนสำเร็จก่อน แล้วจึงปิดทุกใบในชุด · ใบที่ สธ. อนุมัติแล้ว = `409 CANCEL_NEEDS_MOPH`
> 4. `accepted → closed` ด้วยมือได้หลัง `external.status ∈ {arrived, cancelled}` เท่านั้น
> 5. bulk-transition ที่มีใบ `m5` ถอนทั้งชุดผ่าน M5 ครั้งเดียวต่อ `batch_id` (D11)
> 6. sync worker เดินสถานะไปข้างหน้าตามตาราง M5 → referral (`awaiting_review`→`sent`, `pending`/`in_transit`→`accepted`, `rejected`→`rejected`, `arrived`/`cancelled`→`closed`) และซ่อมใบที่ยัง `draft` ทั้งที่ M5 มีใบแล้วให้เป็น `sent` ก่อน (D7) · `timeline.*.by` ของ worker = `m5:worker` หรือ `m5:{ผู้พิจารณา}`
> 7. สิทธิ์: `shelter_manager`, `medical_staff` หรือ `system_admin` ของศูนย์ต้นทาง · `medical_staff` เห็นและทำได้เฉพาะ `medical-emergency` (D8, D16)

> **Guard (CR-167 FR-W6/W7):** `transition()` ต้องตรวจ `canTransition(latest.status, to)` ก่อนทำ cross-DB transfer ของ `accepted` — accept ที่มาถึงหลังถอนต้องได้ `422` และห้ามเขียน `transfer_in`/`transfer_out`

> **Cross-Tenant Flow & Scope Isolation (Centralized Architecture):**
>
> 1. **Central Database Storage:** คำร้องถูกสร้างและอัปเดตสถานะใน DB `central_ops` โดยตรง ผ่าน BFF Endpoints (`/api/back-office/referral` และ `/api/back-office/referral/[id]/transition`)
> 2. **Multi-Tenant Scope Isolation:** การเข้าถึงข้อมูลถูกควบคุมในระดับ BFF Server (`+server.ts`):
>    - `GET /api/back-office/referral` (list): กรองเฉพาะรายการที่ `shelter_code === shelterCode` (ต้นทาง) หรือ `to_shelter_code === shelterCode` (ปลายทาง) ด้วย Mango query `$or`
>    - `GET /api/back-office/referral/[id]` (single): ตรวจสอบสิทธิ์ `caller.isSA || doc.shelter_code === shelterCode || doc.to_shelter_code === shelterCode` หากไม่ใช่จะส่งคืน `403 Forbidden`
> 3. **Destination-gated Accept/Reject:** เฉพาะศูนย์ปลายทาง (`to_shelter_code`) เท่านั้นที่มีสิทธิ์กด `accepted` / `rejected` สำหรับ `capacity` referral (ตรวจสอบด้วย `assertActorMayTransition`)
> 4. **Cross-DB Transfer on Accept:** เมื่อมีการ `accepted` คำร้องประเภท `capacity` ระบบ BFF จะทำ cross-DB transfer อัตโนมัติ (เขียน `transfer_in` ที่ศูนย์ปลายทาง และ `transfer_out` ที่ศูนย์ต้นทาง) ก่อนอัปเดตสถานะใน `central_ops`
>
> **Indexes (Mango indexes deployed in `central_ops`):**
>
> - `referral-type-status-idx`: `['type', 'status']`
> - `referral-type-evacuee-idx`: `['type', 'evacuee_id']`
> - `referral-type-shelter-created-idx`: `['type', 'shelter_code', 'created_at']`
> - `referral-type-toshelter-created-idx`: `['type', 'to_shelter_code', 'created_at']`
> - `referral-type-batch-idx`: `['type', 'batch_id']` (M5 batch members; draft CR referral-m5)
> - `referral-list-sort-idx`: `['type', 'created_at', 'status', 'evacuee_id']`
> - `referral-list-basic-idx`: `['type', 'created_at']`

### 5.4.1 `referral_close_job` — `referral_close_job:{ulid}` (CR-168) · schema_v 1

> **สถานะ:** approved (CR-168) · ยังไม่ implement · งานปิด referral ทั้งศูนย์หนึ่งครั้ง ประมวลผลโดย `referral-worker` (Node) — ไม่ใช่ Python sync worker และไม่ projection ไป Mongo · จัดเก็บใน `central_ops` envelope เดียวกับ `referral` · ไม่มี doc ต่อรายการ referral (ตัว referral คือสถานะงาน, การ transition เป็น idempotent)

| Field                                                          | ชนิด                                                                        | req | หมายเหตุ                                                                                       |
| -------------------------------------------------------------- | --------------------------------------------------------------------------- | --- | ---------------------------------------------------------------------------------------------- |
| `job_ulid`                                                     | str                                                                         | req | ส่วน ULID ของ `_id`                                                                            |
| `shelter_code`                                                 | str                                                                         | req | ศูนย์ที่ปิด                                                                                    |
| `requested_by`                                                 | str                                                                         | req | ชื่อผู้สั่ง จาก session ฝั่ง server (ไม่รับจาก client) ใช้เป็น actor ของ transition            |
| `reason`                                                       | str (≤2000)                                                                 | req | เหตุผลเดียวใช้ทุกรายการ: ขาออก → `close_reason`, ขาเข้า → `response_reason` ขึ้นต้น "ศูนย์ปิด" |
| `status`                                                       | enum(`scheduled`,`running`,`completed`,`completed_with_errors`,`cancelled`) | req | active = `scheduled`\|`running`                                                                |
| `start_after`                                                  | ts                                                                          | req | เวลาที่ worker เริ่มได้เร็วที่สุด (สร้าง + 60 วินาที, proposed default)                        |
| `phase`                                                        | enum(`outgoing`,`incoming`,`sweep`,`done`)                                  | req | —                                                                                              |
| `cursor`                                                       | {}                                                                          | sys | ตำแหน่งต่อใน phase ปัจจุบัน ต้องไม่ข้ามรายการที่ `created_at` เท่ากัน                          |
| `counters`                                                     | {`closed`,`rejected`,`skipped`,`failed`: int≥0}                             | sys | `skipped` = ปิด/ปฏิเสธไว้แล้ว                                                                  |
| `preview`                                                      | {}                                                                          | sys | snapshot จำนวนตอนสั่ง แยกทิศทาง/สถานะ                                                          |
| `failures`                                                     | [{`id`:str, `error`:str}]                                                   | sys | จำกัดจำนวน (proposed default 200) ส่วนเกินนับใน `counters.failed`                              |
| `lease_owner` / `lease_until`                                  | str / ts                                                                    | sys | lease ผ่าน `_rev` CAS, TTL 5 นาที, renew ก่อนครึ่ง TTL                                         |
| `attempt`                                                      | int                                                                         | sys | —                                                                                              |
| `started_at` / `finished_at` / `cancelled_at` / `cancelled_by` | ts / ts / ts / str                                                          | sys | —                                                                                              |

**Rules:** ยกเลิกได้เฉพาะ `scheduled → cancelled` ด้วย CAS เมื่อ `now < start_after` และยังไม่ถูก claim (หลังเริ่มยกเลิกไม่ได้ → `409`) · terminal ถูก cleanup หลัง 30 วันจาก `finished_at` · หลักฐานรายรายการอยู่ที่ `timeline.closed` / `close_reason` / `response_reason` ของ referral เอง

### 5.4.2 `referral_close_lock` — `referral_close_lock:{shelter_code}` (CR-168) · schema_v 1

> กัน job active ซ้อนกันต่อศูนย์ (สร้างด้วย CAS แบบเดียวกับ `shelter-name-lock`) และใช้ตัดสินใจบล็อกการสร้าง referral ใหม่ของศูนย์นั้นขณะ job active (`409`) ปล่อยเมื่อ job เป็น terminal (`completed`, `completed_with_errors`, `cancelled`) — ศูนย์อื่นและขาเข้าจากศูนย์อื่นไม่ถูกบล็อก

| Field          | ชนิด | req | หมายเหตุ                      |
| -------------- | ---- | --- | ----------------------------- |
| `shelter_code` | str  | req | ส่วนของ `_id`                 |
| `job_id`       | str  | req | `_id` เต็มของ job ที่ถือ lock |
| `acquired_at`  | ts   | req | —                             |

### 5.4.3 `shelter_close_job` — `shelter_close_job:{ulid}` (CR-243) · schema_v 1

> **สถานะ:** approved (CR-243) · งานปิดศูนย์/เช็คเอาต์คนในศูนย์หนึ่งครั้ง ประมวลผลโดย `shelter-close-worker` (Node, image เดียวกับ frontend) ทีละ chunk — ไม่ใช่ Python sync worker และไม่ projection ไป Mongo · จัดเก็บใน `central_ops` (**ห้าม**เก็บใน `shelter_{code}`) · view `jobs_claimable` ใน `_design/shelter_close` เป็น index ให้ worker (emit key `[status, lease_until ?? created_at]` เฉพาะ `status` = `queued`\|`running`)

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `type` / `schema_v` | `'shelter_close_job'` / `1` | req | — |
| `job_ulid` | str | req | ส่วน ULID ของ `_id` — คือ `job_id` ที่ API คืนให้ client |
| `shelter_code` | str | req | ศูนย์ที่ปิด |
| `mode` | enum(`close`,`backfill`) | req | `backfill` = script `migrate-closed-shelter-checkout` (ไม่แตะ registry) |
| `requested_by` | str | req | จาก session ฝั่ง server เท่านั้น (backfill = `BACKFILL_CREATED_BY`) · worker ใช้เป็น `createdBy` ของ movement/audit ทุก chunk |
| `status` | enum(`queued`,`running`,`completed`,`completed_with_errors`) | req | active = `queued`\|`running` · **ไม่เพิ่ม** `closing` ใน `operation_status` ของศูนย์ |
| `phase` | enum(`people`,`households`,`sweep`,`finalize`,`done`) | req | — |
| `cursor` | {`after?`: str, `reported?`: str[]} | sys | ตำแหน่งต่อใน phase ปัจจุบัน (`after` = sort key `(household_id, _id)` / `household_id` ล่าสุดที่ทำแล้ว) |
| `sweep_round` | int (0..3) | sys | re-count > 0 → กลับ `people` รอบใหม่ สูงสุด 3 รอบ |
| `counters` | {`checked_out`,`cancelled`,`households_repaired`,`failed`: int≥0} | sys | ขึ้นรอบ sweep ใหม่ `failed` และ `failures[]` รีเซ็ต (ผู้ที่ยังล้มเหลวถูกรายงานซ้ำในรอบใหม่) |
| `preview` | {`by_status`, `total`} | sys | snapshot CR-219 FR-7 ตอนสั่ง |
| `failures` | [{`evacuee_id`, `error`}] | sys | จำกัด `SHELTER_CLOSE_MAX_FAILURES` (default 50) ส่วนเกินนับใน `counters.failed` |
| `lease_owner` / `lease_until` | str / ts | opt | lease ผ่าน `_rev` CAS, `SHELTER_CLOSE_LEASE_MS` (default 60000) |
| `attempt` | int | sys | เพิ่มเมื่อ claim ครั้งแรกและเมื่อรับต่อจาก lease หมด · เกิน `SHELTER_CLOSE_MAX_ATTEMPTS` (default 5) → `attempts_exhausted` |
| `created_at` / `updated_at` | ts | req | ทุก chunk bump `updated_at` (ใช้ตรวจ job ค้าง, `SHELTER_CLOSE_STALE_MS` default 600000) |
| `started_at` / `finished_at` | ts | opt | — |
| `closed` | bool | req | registry ถูกปิดโดย job นี้หรือไม่ |
| `end_reason` | enum(`ok`,`failed`,`stale`,`sweep_exhausted`,`attempts_exhausted`) | opt | ตั้งเมื่อ job จบเท่านั้น · ลำดับเมื่อมีหลายสาเหตุ: `stale` > `attempts_exhausted` > `sweep_exhausted` > `failed` |

**Rules:** registry `operation_status = closed` + `closed_at` เขียนครั้งเดียวที่ phase `finalize` ของ `mode = close` เมื่อ re-count = 0 และ `counters.failed = 0` · `completed_with_errors` ไม่ปิดศูนย์ (กดปิดซ้ำ = job ใหม่) · logic เช็คเอาต์/ยกเลิก/derive household ใช้ domain เดิมของ CR-219 (ห้าม set `current_stay.status` ตรง)

### 5.4.4 `shelter_close_lock` — `shelter_close_lock:{shelter_code}` (CR-243) · schema_v 1

> กัน job active ซ้อนกันต่อศูนย์ (สร้างด้วย CAS: PUT ไม่มี `_rev`) · เก็บใน `central_ops` · ปล่อยเมื่อ job terminal · route ที่อ่าน lock ตรวจ job ที่ชี้ก่อน (FR-3a): job terminal/หาไม่พบ → ลบ lock · job active ที่ `updated_at` เก่ากว่า `SHELTER_CLOSE_STALE_MS` → ตั้ง `completed_with_errors` (`end_reason = stale`, CAS ด้วย `_rev` ของ job) แล้วปล่อย lock

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `type` / `schema_v` | `'shelter_close_lock'` / `1` | req | — |
| `shelter_code` | str | req | ส่วนของ `_id` (ตัวพิมพ์ใหญ่) |
| `job_id` | str | req | `_id` เต็มของ job ที่ถือ lock |
| `created_at` | ts | req | — |

### 5.5 `stock_transfer` — `stock_transfer:{ulid}` · state machine (forward-only, CR-059, Centralized Architecture)

> **ย้ายมาจาก `shelter_{shelter_code}` (§2.2 เดิม, superseded) — CR-059, approved 2026-08-22:**
> เอกสารประเภท `stock_transfer` จัดเก็บรวมกันในฐานข้อมูลกลาง `central_ops` โดยตรง (ไม่ใช่
> `shelter_{shelter_code}`) แบบเดียวกับ `referral` (§5.4) เพื่อรองรับ real-time sync สถานะข้ามศูนย์โดยไม่
> ต้องพึ่ง session เขียนข้าม DB — ดูเหตุผลและรายละเอียดสถาปัตยกรรมเต็มที่
> `docs/changes/03-C-supply/CR-059-inventory-requisition-inter-shelter-transfer.md` หัวข้อ "🏗️ การตัดสินใจทาง
> สถาปัตยกรรม"
>
> **`schema_v` ไม่ bump ที่ CR-059** (คงที่ 2 ตอนนั้น) — ย้าย location เท่านั้น ไม่ได้เปลี่ยนรูปร่าง doc
> (นิยามตาม `docs/change-management.md` §4) พร้อม precedent จาก `referral` ที่ย้าย DB แบบเดียวกันแล้ว
> ไม่ bump เช่นกัน (§2.11/§5.4) — ดูรายละเอียดเต็มใน CR-059 Decision Log entry 2026-08-22 ("T-13
> write-path implementation detail")

> **schema_v 3** — เพิ่ม `driver_name` / `vehicle_plate` (บังคับตอน dispatch), `cancel_reason` /
> `dispute_reason`, `timeline.disputed` และค่า enum ใหม่ `disputed` ใน `status` (CR-089) — บังคับความ
> รับผิดชอบของการขนส่ง และเปิดให้ต้นทางระงับคำร้องไว้ก่อนโดยไม่ต้องยกเลิกทิ้ง
> schema_v 2 — ย้ายที่จัดเก็บจาก `shelter_{shelter_code}` มา `central_ops` (CR-059) — ไม่เปลี่ยนรูปร่าง doc

| Field                         | ชนิด                                                                                | req     | หมายเหตุ                                                                                                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `from_shelter` / `to_shelter` | str                                                                                 | req     | shelter_code (เช่น `SH001`) — canonical doc เดียวใน `central_ops`, ไม่ replicate ผ่าน central แบบเดิมอีกต่อไป                                                   |
| `items`                       | [{`item_id`:str, `qty`:qty_str>0, `unit`:str}]                                      | req     | ≥1 รายการ                                                                                                                                                       |
| `status`                      | enum(`requested`,`shipped`,`received`,`cancelled`,`disputed`)                       | req     | ดูตาราง transition ด้านล่าง · `disputed` = CR-089                                                                                                               |
| `timeline`                    | {`requested`:{at,by}, `shipped`:{at,by}?, `received`:{at,by}?, `disputed`:{at,by}?} | req/sys | `disputed` เขียนตอน `requested → disputed` · คัดค้านซ้ำ = ทับค่าเดิม (เก็บครั้งล่าสุดครั้งเดียว) · resume **ไม่ลบ** · `cancelled` ยังไม่มี entry (CR-089 FR-11) |
| `driver_name`                 | str                                                                                 | opt/req | **req ตอน transition เป็น `shipped`** (ไม่ว่าง) หลังจากนั้น read-only · doc ที่ยังไม่ถึง `shipped` ไม่มี field นี้ (CR-089 FR-01/FR-02)                         |
| `vehicle_plate`               | str                                                                                 | opt/req | เงื่อนไขเดียวกับ `driver_name` (CR-089 FR-01/FR-02)                                                                                                             |
| `cancel_reason`               | str                                                                                 | opt/req | **req ตอน transition เป็น `cancelled`** (CR-089 FR-03)                                                                                                          |
| `dispute_reason`              | str                                                                                 | opt/req | **req ตอน transition เป็น `disputed`** · เก็บเฉพาะค่าล่าสุด — คัดค้านรอบใหม่ทับของเดิม ไม่มี dispute history (CR-089 FR-04/FR-05)                               |
| `notes`                       | str                                                                                 | opt     | —                                                                                                                                                               |

**Transition ที่อนุญาต (CR-059 + CR-089):**

| จาก         | ไป          | ใครทำได้                | field บังคับ                                   |
| ----------- | ----------- | ----------------------- | ---------------------------------------------- |
| `requested` | `shipped`   | ต้นทาง (`from_shelter`) | `driver_name`, `vehicle_plate`                 |
| `requested` | `cancelled` | ต้นทาง                  | `cancel_reason`                                |
| `requested` | `disputed`  | ต้นทาง                  | `dispute_reason` (+ เขียน `timeline.disputed`) |
| `disputed`  | `requested` | ต้นทาง                  | — (resume)                                     |
| `shipped`   | `received`  | ปลายทาง (`to_shelter`)  | —                                              |

- **`disputed` เข้าได้จาก `requested` เท่านั้น และออกได้กลับไป `requested` เท่านั้น** — ห้ามไป `shipped` /
  `received` / `cancelled` ตรงจาก `disputed` (CR-089 FR-07)
- คู่ `disputed` ↔ `requested` เป็น**คู่เดียวที่ย้อนกลับได้** ใน state machine นี้ — ที่เหลือยัง
  forward-only ตามเดิม
- ตอนสถานะเป็น `disputed` ปลายทางทำได้แค่อ่าน (CR-089 FR-06)
- ข้อบังคับเหล่านี้บังคับที่ **โค้ดฝั่ง server** เท่านั้น (`transition()` + `transfer.authorization.ts`) —
  `central_ops` ไม่มี `validate_doc_update` และ write path ทั้งหมดวิ่งผ่าน `adminRaw` ซึ่ง bypass
  อยู่แล้ว ⇒ **ห้ามเคลมว่าเป็น DB-level guard** (ถ้อยคำเดียวกับ §2.1)

**Migration (schema_v 2 → 3, CR-089):** purely additive — `driver_name` / `vehicle_plate` /
`cancel_reason` / `dispute_reason` / `timeline.disputed` เป็นของใหม่ที่มีค่าเมื่อ transition ที่เกี่ยวข้อง
เกิดขึ้นเท่านั้น
และ `disputed` เป็นค่า enum ใหม่ที่ไม่กระทบค่าเดิม · doc เดิม (schema_v 2) อ่านได้ปกติ — ไม่มี field ใหม่
= แสดงว่าง ไม่ throw · pre-prod ไม่มี production data จริง ไม่ต้อง backfill

แต่ละ transition เขียน `stock_ledger` คู่ที่ `shelter_{shelter_code}` ของแต่ละฝั่งตามปกติ (เฉพาะ doc
`stock_transfer` เองเท่านั้นที่ย้ายมา `central_ops` — `stock_ledger` ไม่ย้าย): shipped → `transfer_out`
(−) ฝั่งต้นทาง; received → `transfer_in` (+) ฝั่งปลายทาง

> **Write path (CR-059, approved architecture):** เขียนผ่าน BFF Endpoints ที่
> `frontend/src/routes/api/back-office/transfer/**` ด้วย `adminRaw` (`$lib/server/couch-admin.ts`) แบบ
> เดียวกับ `referral` (§5.4) — client เลิกเขียน `stock_transfer` ตรงผ่าน `/couch` proxy · **ไม่มี
> mirror-write เข้า `shelter_{code}` เลย** — ตัดสินใจยกเลิกทั้งสองทิศทางแล้ว (ดู CR-059 Decision Log
> entry 2026-08-22 "T-13 write-path implementation detail", รายการที่สอง ข้อ 1) หลังตรวจโค้ด `referral`
> จริงแล้วพบว่าไม่เคย mirror-write เอกสารเข้า `shelter_{code}` เช่นกัน และ `central_ops` `_security`
> ล็อกเฉพาะ `_admin` ทำให้ session ปกติอ่านตรงไม่ได้อยู่แล้ว: sync สถานะข้ามศูนย์ (เช่น "ส่งมอบสำเร็จ"
> อัตโนมัติ) ใช้ **refetch-on-interaction** แทน (`invalidateQueries` หลัง mutation ของฝั่งตัวเอง — อีกฝั่ง
> เห็นค่าล่าสุดเมื่อเปิดหน้า/refetch เอง) เหมือน `referral` ในปัจจุบัน — `stock_transfer` **ไม่ได้อยู่ใน**
> type-map ของ `startOperationsLiveQuery` ด้วยเหตุผลเดียวกัน · retry-safety ของ ledger ใช้
> **state-check idempotency** (`_find` หา `{type: 'stock_ledger', ref_id, item_id, reason}` ก่อนเขียนใน
> แต่ละ transition — ไม่ใช้ deterministic `_id`) ตาม Decision Log entry เดียวกัน ข้อ 2 — ทั้งสองข้อนี้
> **decided แล้ว ไม่ใช่ proposed อีกต่อไป** ตรงกับ implementation จริงใน
> `frontend/src/lib/features/operations/data/transfer.server-repository.ts`
>
> **ปิดแล้วโดย CR-089 (schema_v 2 → 3):** บังคับกรอกผู้ขับขี่/ทะเบียนรถก่อนอนุมัติส่งมอบ และสิทธิ์
> คัดค้าน/ระงับคำสั่ง — อยู่ใน field table ด้านบนแล้ว
>
> **อนุมัติแล้วตาม [CR-118](../changes/03-C-supply/CR-118-t13-transfer-lot-metadata.md) (schema_v 3 → 4):** การจัดสรรเบิกข้ามล็อต ("+ แบ่งจากอีกล็อต/โซน"),
> Destination Lot ID ใหม่ปลายทาง, การอ้างอิงล็อตต้นทางแบบ read-only — สเปกอนุมัติแล้ว (implementation จะทยอยเข้าตาม acceptance criteria)

---

## 6. DB `_users` (CouchDB system DB — central-managed)

CouchDB `_users` DB ไม่ใช่ operational doc ธรรมดา — ไม่มี common envelope; managed ผ่าน `/api/v1/users`
(ห่อ CouchDB admin API, central เท่านั้น) เอกสารนี้ระบุเฉพาะ field ที่โครงการ extend เพิ่มเข้า `_users` doc ตาม **CR-093 / CR-104 / CR-105 (Compound Scoped Roles, Profile Metadata, Security Questions, and Passphrase Reset)**, **CR-124 (Staff Google step-up MFA)** **CR-202 (Account Contact Phone Accepts Landline)**, **[CR-211](../changes/03-C-supply/CR-211-staff-qr-card.md) (Staff QR card)** และ **Issue #1246 (Staff & Volunteer PDPA & NDA Consent Gate)**

| Field                  | ชนิด                      | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                 | str                       | req | CouchDB username — alphanumeric (`sa01`, `staff01`, …) หรือเบอร์ 10 หลักก็ได้; ไม่บังคับให้เท่ากับ `phone`                                                                                                                                                                                                                                                                                                                                                    |
| `password`             | str                       | req | CouchDB hash จัดการโดย CouchDB เอง                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `display_name`         | str\|null                 | opt | ชื่อ-นามสกุลแสดงผล (UI บังคับกรอกตอนสร้าง)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `roles`                | [str]                     | req | Compound Scoped Roles: อย่างใดอย่างหนึ่ง — (a) `["system_admin"]` (Global Admin เข้าถึงได้ทุกศูนย์) หรือ (b) `["shelter:SH001", "shelter:SH002", "SH001:registration_staff", "SH002:medical_staff"]` (กุญแจ `shelter:{code}` + บทบาทแยกรายศูนย์ `{code}:{capability}`; รองรับ legacy แบน `["shelter:SH001", "registration_staff"]`) · capability `kiosk_staff` (CR-165) จัดการเครื่อง kiosk และ kiosk banner (CR-162) ของศูนย์ใน scope · capability `pr_staff` ([CR-203](../changes/14-kiosk/CR-203-pr-staff-role.md)) จัดการ kiosk banner + กลุ่ม และดูรายชื่อเครื่อง / reveal staff PIN ของศูนย์ใน scope — แก้เครื่องหรือ PIN ไม่ได้ · ไม่มี `banner_staff` |
| `personnel_type`       | enum(`staff`,`volunteer`) | req | แยกประเภท: `'staff'` (เจ้าหน้าที่ประจำ) หรือ `'volunteer'` (อาสาช่วยงานระบบ Staff-Capable ที่ได้รับสิทธิ์)                                                                                                                                                                                                                                                                                                                                                    |
| `organization`         | str\|null                 | opt | หน่วยงานต้นสังกัด — optional สำหรับทั้ง staff และ volunteer                                                                                                                                                                                                                                                                                                                                                                                                   |
| `position`             | str\|null                 | opt | ตำแหน่งหน้าที่ / วิชาชีพ (เช่น พยาบาลวิชาชีพ, เจ้าหน้าที่ป้องกันฯ)                                                                                                                                                                                                                                                                                                                                                                                            |
| `phone`                | str\|null                 | opt | มือถือ 10 หลัก (`^0\d{9}$` หลัง normalize) หรือ `null` — optional; ใช้เป็น alternate login identifier ได้ (unique ข้ามบัญชี; ห้ามชน `name` ของบัญชีอื่น, CR-105) เลิกรับเบอร์บ้าน 9 หลัก (CR-210 ถอน CR-202); บัญชีเดิมที่เก็บเบอร์ 9 หลักไว้ยังอ่านได้ แต่ต้องแก้เป็นมือถือหรือเว้นว่างเมื่อบันทึกฟอร์ม (CR-210 FR-14)                                                                                                                                                                                                                                                                  |
| `email`                | str\|null                 | opt | อีเมลติดต่อ                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `notes`                | str\|null                 | opt | หมายเหตุเพิ่มเติม                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `volunteer_id`         | str\|null                 | opt | ลิงก์สองทางไปยัง `volunteer:{ulid}`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `staff_token_hash`     | str\|null                 | sys | SHA-256 hex ตัวเล็ก 64 ตัวของ token บัตร QR เจ้าหน้าที่ ([CR-211](../changes/03-C-supply/CR-211-staff-qr-card.md)) — ไม่เก็บ plaintext · QR payload = `TKT-STF-HASH-` + hash ตัวใหญ่ (สร้างตอนแสดง ไม่เก็บ) · server `createUser` ออกให้ user ใหม่ที่ไม่มี `volunteer_id` และไม่ใช่ `personnel_type: volunteer` (ไม่ออกให้ service account) · แก้ได้ทาง `POST /api/v1/users/staff-card/rotate` เท่านั้น — `updateUser`/`updateOwnProfile` คงค่าเดิม, body ของ `POST /api/v1/users` ที่มี field นี้ถูก ignore · ไม่ออกใน response ใด ๆ (`UserSummary` ใช้ `has_staff_card: bool`) · user เดิมได้จาก one-off backfill `pnpm backfill:staff-card-token` · ไม่มี Mango index |
| `duty_window`          | object\|null              | opt | `{ start_ts: ISO, end_ts: ISO }` ช่วงเวลากะงานสำหรับตัดสิทธิ์อัตโนมัตินอกเวลา                                                                                                                                                                                                                                                                                                                                                                                 |
| `security_question`    | object\|null              | opt | `{ question_id: enum, answer_hash: str, salt: str, set_at: ISO }` สำหรับกู้คืนรหัสผ่านด้วยตนเอง (6 คำถามมาตรฐาน, Salted SHA-256)                                                                                                                                                                                                                                                                                                                              |
| `mfa`                  | object\|null              | opt | CR-124 / CR-ThaID — `null` / ขาด field = ไม่ enrolled MFA; ดูฟิลด์ย่อยด้านล่าง                                                                                                                                                                                                                                                                                                                                                                                |
| `active`               | bool                      | req | default `true` (เปิด/ปิดการเข้าใช้งานระบบ)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `must_change_password` | bool                      | opt | default `false` (บังคับเปลี่ยนรหัสผ่านและตั้งคำถามความปลอดภัยเมื่อเข้าสู่ระบบ)                                                                                                                                                                                                                                                                                                                                                                                |
| `affiliation_tags`     | [str]                     | opt | แท็กสังกัดหรือกลุ่มสังกัดเพิ่มเติม                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `edge_shelters` | [str] | opt | CR-171 — รหัสศูนย์ (`SH001`) ทุกศูนย์ที่ user **เคย** มี `shelter:{code}` · **append-only** (ห้ามลบค่าออก แม้ถอด role หรือลบ user) · ใช้เป็น selector ของ filtered `_users` replica ไป edge เท่านั้น — **ไม่ให้สิทธิ์ใด ๆ** (สิทธิ์ดูจาก `roles`) · doc ที่เขียนผ่าน `user-service` ต้องมีเสมอ |
| `deleted_at` | ts\|null | opt | CR-171 — เวลาที่ soft delete · `null`/ไม่มี = บัญชีปกติ |
| `deleted_by` | str\|null | opt | CR-171 — `_users` name ของผู้ลบ |
| `deleted_reason` | str\|null | opt | CR-273 (#1681) — เหตุผลที่ลบ (trim 5–500 ตัวอักษร, บังคับตอนลบ) · `null` เมื่อไม่ได้ถูกลบ |
| `deletion_history` | [object] | opt | CR-273 (#1681) — **append-only** ต่อท้ายทุกครั้งที่กู้คืน: `{ deleted_at, deleted_by, deleted_reason, restored_at, restored_by }` · ไม่มี = `[]` · guard v4 ห้าม non-admin แก้ · **ห้ามอยู่ใน response ของ `/api/v1/auth/me`, `listUsers` (`toSummary`) และ API ผู้ใช้ทั่วไป** (เจ้าของบัญชีไม่เห็น — กันที่ระดับแอป) |
| `consent` | object\|null | opt | ข้อมูลการยินยอม PDPA และสัญญาไม่เปิดเผยข้อมูลผู้ประสบภัย (`{ agreed: bool, agreed_at: ISO, version: str }`) บังคับสำหรับทุกบัญชีผู้ใช้บุคคล (`staff`, `volunteer`, `system_admin`) ก่อนเข้าสู่ระบบ ยกเว้น technical account `_admin` (#1246) |

**`mfa` (CR-124 Google MFA & CR-ThaID Staff ThaID Digital ID BORA):**

| Field                         | ชนิด         | req               | หมายเหตุ                                                                                                 |
| ----------------------------- | ------------ | ----------------- | -------------------------------------------------------------------------------------------------------- |
| `mfa.providers`               | array        | req เมื่อมี `mfa` | รายการ IdP ที่ผูกแล้ว                                                                                    |
| `mfa.providers[].type`        | enum         | req               | ค่า `"google"` หรือ `"thaid"`                                                                            |
| `mfa.providers[].subject`     | str          | req               | OIDC `sub` (stable identifier) — ห้ามใช้ email หรือเลขประจำตัวประชาชนดิบเป็น identity หลัก               |
| `mfa.providers[].email`       | str\|null    | opt               | สำหรับแสดงผลเท่านั้น (ใช้กับ provider `"google"`)                                                        |
| `mfa.providers[].name`        | str\|null    | opt               | ชื่อ-นามสกุลภาษาไทย สำหรับแสดงผลเท่านั้น (ใช้กับ provider `"thaid"`)                                     |
| `mfa.providers[].pid_masked`  | str\|null    | opt               | เลขประจำตัวประชาชนแบบบังตา เช่น `1-xxxx-xxxxx-12-3` สำหรับแสดงผลยืนยันตัวตน (ไม่เก็บ plain text 13 หลัก) |
| `mfa.providers[].linked_at`   | ISO ts       | req               | เวลาที่ผูกสำเร็จ                                                                                         |
| `mfa.providers[].verified_at` | ISO ts\|null | opt               | เวลา verify ล่าสุด (ถ้าเก็บ)                                                                             |

- `subject` (`sub`) หนึ่งค่าผูกได้กับ `_users` เพียงหนึ่งเอกสาร (ห้ามผูกซ้ำข้ามบัญชี)
- แต่ละ user มี `type:"google"` และ `type:"thaid"` ได้ไม่เกินอย่างละหนึ่งรายการใน `mfa.providers`
- ไม่เก็บ raw userinfo / metadata ทั้งก้อน — เก็บเฉพาะฟิลด์ในตารางนี้ตามหลัก Data Minimization (PDPA)

**กฎความปลอดภัยของ Compound Roles (CR-093 / CR-104 / CR-164):**

- กุญแจผ่านประตูฐานข้อมูล (`shelter:{code}`): กำหนดใน `_security.members.roles` ของฐานข้อมูล `shelter_{code}`
- กุญแจอ่าน DB กลาง (`registry` / `catalog`): กำหนดใน `_security.members.roles` ของ DB กลาง ให้รวม `shelter:{code}` ของทุกศูนย์ใน registry (CR-164) เพื่อให้ผู้ใช้ compound scoped roles และ flat roles อ่านรายชื่อศูนย์และ catalog ได้ โดยสิทธิ์การเขียนยังคุมด้วย `validate_doc_update` ของแต่ละ DB
- สิทธิ์การบันทึกเอกสาร (`{code}:{capability}`): ตรวจสอบใน `validate_doc_update` ของแต่ละศูนย์
- ผู้ดูแลระบบส่วนกลาง (`system_admin`): ไม่มี prefix รหัสศูนย์ และมีสิทธิ์ครอบคลุมทุกฐานข้อมูล
- dynamic time-bound role: Worker Sweeper จะเพิ่ม/ถอน `{code}:{capability}` ตามเวลากะงานจริง

**Service user `printing_service` ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md)):** CouchDB user ใน `_users` **ไม่มี role** —
เป็น DB admin (`_security.admins.names`) เฉพาะ `printing_devices` และ `printing_{code}` (§10.5) จึงแตะ DB อื่นไม่ได้ · server ใช้กับงานของ Pi,
housekeeping และจัดการเครื่องพิมพ์ · credential อยู่ใน env ฝั่ง server `COUCHDB_PRINTING_SERVICE_URL` เท่านั้น (ห้ามขึ้นต้น `PUBLIC_`) · สร้างแบบ
idempotent โดย `pnpm seed` และ `pnpm redeploy:access` (แบบเดียวกับ `public_writer`) · ไม่ตั้ง env นอก dev → route ของ printer ตอบ `503`
(fail closed ห้าม fallback ไป server admin)

**การลบ user (CR-171) — soft delete เท่านั้น:**

- ห้าม `DELETE` doc ใน `_users` (tombstone ไม่ผ่าน selector ของ edge → edge ไม่รู้ว่าถูกลบ)
- ลบ = PUT doc เดิมด้วย `roles: []`, `shelter_id: null`, `active: false`, `password` สุ่มใหม่, `deleted_at`, `deleted_by`, `deleted_reason` — field อื่นรวม PII และ `edge_shelters` คงเดิม
- `edge_shelters`, `deleted_at`, `deleted_by` ถูก guard ใน `_users/_design/tent_guard` (v4 เพิ่ม `deleted_reason`, `deletion_history` — CR-273) — non-admin แก้ไม่ได้ และ non-admin `DELETE` doc user ไม่ได้ (CR-171 FR-12)
- doc ที่ `deleted_at` ไม่ว่างไม่ใช่ user สำหรับ management API / login ด้วยเบอร์ / OAuth login · ชื่อของบัญชีที่ถูกลบถูกจองไว้กับบัญชีเดิม — สร้างชื่อเดิมซ้ำได้ `CONFLICT` (ห้ามเขียนทับ doc เดิม)
- **กู้คืน** (CR-273, #1681): SA (ทุกบัญชี) หรือผู้จัดการศูนย์ (เฉพาะบัญชีที่ `edge_shelters` มีศูนย์ตน, role เฉพาะศูนย์ตนและเป็น capability เจ้าหน้าที่เท่านั้น ห้าม `shelter_manager`) ผ่าน `POST /api/v1/users/restore` — PUT doc เดิมครั้งเดียว: ต่อท้าย `deletion_history` ด้วยรอบที่ถูกลบ (ปิดเมื่อ / โดย / เหตุผล / กู้คืนเมื่อ / โดย) แล้ว `deleted_at`/`deleted_by`/`deleted_reason` → `null`, `active: true`, `roles` ใหม่ (ห้ามว่าง), รหัสผ่านใหม่ + `must_change_password: true`, `security_question: null`, `mfa: null`, staff ได้ `staff_token_hash` ใหม่ · ปฏิเสธถ้า `phone` หรือ `volunteer_id` ถูกบัญชีที่ใช้งานอยู่ใช้แล้ว · audit `user.restored`

---

## 7. Index & view สรุปต่อ db (deploy ใน `_design/app` ตอน provisioning)

| DB | Mango indexes | Views (map/reduce) |
| --- | --- | --- |
| `shelter_*` | evacuee kiosk lookup: (type, phone), (type, person_id.number), (type, household_id), (type, card_snapshot.address_no), (type, first_name), (type, last_name), (type, nickname), (type, emergency_contact.phone) — CR-229 · movement: (evacuee_id, occurred_at) · screening: (evacuee_id, screened_at) · `station_log`: (evacuee_id, station, occurred_at) — CR-192 · stock_ledger: (item_id, occurred_at), (type, lot.lot_no) — ddoc `stock-ledger-lot-no` (ค้นใบบริจาคด้วยเลขล็อต; #821), (type, occurred_at, _id) desc — ddoc `stock-ledger-by-occurred-at` (หน้าเคลื่อนไหวคลังอ่านตามช่วงวันที่ แบ่งหน้าด้วย bookmark, CR-281 ส่วน C, #1545) · `fuel_cylinder`: (item_master_id, cylinder_code) · `gas_ledger`: (cylinder_id, occurred_at) · `requisition_ticket`: (status, requisition_type, ticket_no) · `distribution_log`: (type, distributed_at) — #1300 · (type, recipient_id, status) — แท็บอาหารของโปรไฟล์ผู้ประสบภัย #1646 · (type, ticket_id, distributed_at) — ประวัติการแจกต่อตั๋ว (CR-281 ส่วน A, #1549) · `bulk_return_pool`: (item_id, status) (legacy v1/v2 — frozen) · `bulk_return_entry`: (type, pool_id) · `bulk_return_entry_move`: (type, to_pool_id) (CR-193) · donation: status, tracking_token_hash, campaign_id, (logistics.slot.date), (type, status, received_at) — ddoc `donation-received-list` (รายการ "รับแล้ว"), (type, status, donor.phone_hash, received_at) — ddoc `donation-received-phone` (ค้นด้วยเบอร์; #821), (type, booking_ref) — ddoc `donation-booking-ref` (ค้นด้วยเลขใบ; #821) · donation_slot: (date), (date, from) · medical: evacuee_id · shift_assignment: (type, date) · (type, date, status) · (type, date, shift) · (type, volunteer_id) · (type, job_id) — ddoc ชื่อเดียวกับ index `volunteer-*` (CR-281 ส่วน D, #1534/#1605) · volunteer: (phone), (phone_hash), (tracking_token_hash), (status), (personnel_type), (checked_in) · job: (status), (tier, status) · job_application: (type, job_id) · (type, volunteer_id) — ใช้ `volunteer-type-job` / `volunteer-type-volunteer` ร่วมกับ shift_assignment · sop_override: (active) · food_sphere_standard: (target_segment, req_group_id, effective_date) · requirement_group: (name) · replenishment_policy: (scope_type, target_id) | `occupancy` (count evacuees by stay status) · `demographics_by_age` (count in-shelter evacuees — `active` + `room_confirmed`, CR-170 — by birth year; dynamic age-bucket in API) · `demographics_by_country` (count in-shelter evacuees by country) · `registrations_by_date_status` (count check-in/out movements by date + `preregister`: evacuees with `registered_via` ∈ web/kiosk/api, not cancelled, by `created_at` date — CR-170 amend) · `station_logs_by_station` (raw `station_log` events, no reduce — key `[YYYY-MM-DD(+07) ของ occurred_at, station, channel, evacuee_id]` → `{action, occurred_at, actor}` (`actor` = `device_id` for kiosk, `created_by` for staff — CR-192 amendment 2); BFF pairs start/complete and ranks per actor — CR-192, view manifest v5) · `stock_balance` (client Decimal sum qty_str by item; CR-038) · `gas_balance` (client Decimal sum gas_ledger.qty_kg by active cylinder) · `latest_screening` · `meals_served` (sum by date+meal) · `needs_open` · `slot_availability` · `bulk_return_pool_item_totals` (`_sum` — [qty, count] ต่อ pool/item/entry จาก entry + move และหักยอด void; `_design/app` เวอร์ชัน 7 — v4 เป็นของ CR-170 amend, v5 ของ CR-192, v6 ของ CR-193 (#658); CR-193, §2.31.3) · `donation_received_by_name` (emit เฉพาะ `donation` ที่ `status = received` มี `donor.name`: key `[ชื่อ normalize แล้ว (NFKC · lowercase · trim · ยุบช่องว่าง) ทั้งก้อน, received_at]` และ `[แต่ละคำ, received_at]` — แต่ละ key ไม่เกินครั้งเดียวต่อใบ, value `null`) · `donation_received_by_item` (ใบเดียวกัน: key `[item_id, received_at]` ต่อ `item_id` ที่ไม่ซ้ำในใบ, value `null`) — ค้นใบที่รับแล้ว (CR-214, #821, view manifest v7) · `distribution_log_by_ticket` (key `[ticket_id, all / override / expired / voided]` และ `[ticket_id, person, recipient_type, recipient_id ?? _id]` เฉพาะที่ไม่ voided, value `null`, `_count` — ตัวเลขแผงประวัติการแจกต่อตั๋ว, CR-281 ส่วน A, #1549) · `distribution_log_by_ticket_item` (log ที่ไม่ voided: key `[ticket_id, item_id]`, value `qty × 10^4` เป็นจำนวนเต็ม, `_sum` — ยอดแจกต่อรายการของการ์ดแจกบนหน้าด่านแจก ไม่มีข้อมูลผู้รับ, CR-281 ส่วน A, #1549) · `distribution_log_by_item_recipient` (log ที่ไม่ voided: key `[item_id, recipient_id \| null]`, value `[qty × 10^4, 1]`, `_sum` — ยอดแจกและผู้รับต่อสินค้าของแท็บของแจกครั้งเดียว ไม่มีข้อมูลส่วนบุคคลนอกจาก `recipient_id`, CR-281 ส่วน B, #1550) · `stock_ledger_movements` (key `[กลุ่ม, รายละเอียด, YYYY-MM-DD(+07) ของ occurred_at]` + `['in','donation_source', วัน, ref_id]` + `['self_purchased','item', item_id]`, value `null`, `_count` — การ์ดสรุปและยอดรวมของหน้าเคลื่อนไหวคลัง ไม่มีข้อความอิสระหรือชื่อบุคคล, CR-281 ส่วน C, #1545) · `volunteer_people` (key `[กลุ่ม, ลำดับ, _id]` ไม่มีข้อมูลส่วนบุคคล, `_count` — นับและแบ่งหน้าแท็บรายชื่ออาสา, CR-281 ส่วน E, #1635) |
| `registry` | shelter: status · shelter: code (unique) · location_district: (province_id) · location_subdistrict: (district_id) · kiosk_banner: (type, shelter_code) — index เดียวกันนี้ใช้กับ `kiosk_banner_group` ด้วย (selector `type` + `shelter_code` · ไม่เพิ่ม index ใหม่ — 2026-10-21) · kiosk_banner_group: (type, tv_code) `kiosk-banner-group-by-tv-code` (2026-11-10 · CR-162 #1299 · ทีมเสนอ / รอ PO ยืนยัน) | — |
| `catalog` | item_master: (category, distribution_type, type_class) · item_category: (system_key, is_protected) · recipe: (deactivated) · sop_profile: active · food_sphere_standard: (target_segment, req_group_id, effective_date) · requirement_group: (name) · replenishment_policy: (scope_type, target_id) | — |
| `central_ops` | export_job: (status, requested_by) · search_audit: occurred_at · singleton `requirement_group_configuration:central` (no Mango index) | — |
| `audit_log` | — | `_design/audit` ([CR-259](../changes/01-core/CR-259-audit-log.md)): `by_occurred_at` · `by_shelter` (`shelter_code`, `occurred_at`) · `by_entity` (`entity.type`, `entity.id`, `occurred_at`) · `by_actor` (`actor.name`, `occurred_at`) — อ่านเรียงใหม่ → เก่า (`descending=true`) |
| `printing_devices` | print_device: (type, shelter_code) · (type) — ดู §10.5 ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md)) · registry `printing_db:*` อ่านด้วย `_all_docs` | — |
| `printing_{code}` | print_job: (printer_id, status, created_at) · (printer_id, created_at) · (status, finished_at) · (status, lease_until) · (status, expires_at) — ดู §10.5 · design doc `_design/print_access` มีแค่ VDU (ไม่มี view) | — |

> **Draft `draft-centralized-requirement-groups`:** `requirement_group:(name)` ใน `catalog` และ `shelter_*` เป็น legacy index ระหว่าง cutover; singleton ใน `central_ops` ใช้ `_id` เดียวและไม่ต้องมี Mango index.

## 8. Validation rules (สรุปที่ `validate_doc_update` ต้องบังคับ)

ตาม CR-110 client เขียนแบบ **Online-only Remote-First** ไปยัง remote endpoint ที่ระบบเลือกไว้.
CR-059 ไม่เพิ่ม Central→Edge fallback หรือ local write queue; design doc / `validate_doc_update`
ต้อง deploy บน remote shelter database ที่รับ write.

1. `type` อยู่ใน whitelist ของ db นั้น (รวม `station_log` — CR-192; ไม่ตรวจค่า `channel` ฝั่ง server, #850; รวม `evacuee_qr` — CR-233; รวม `lot_counter` — CR-244); `_id` ขึ้นต้นด้วย `{type}:`
2. append-only types (`movement`, `screening`, `people_import_log`, `station_log`, `stock_ledger`, `kitchen_requisition`, `meal_service`, `meal_service_receipt`, `audit`, `search_audit`, `distribution_issue`, `distribution_issue_idempotency`) — ปฏิเสธ update/delete ทุกกรณี. **`evacuee_qr` (CR-233) เป็นข้อยกเว้นระดับ doc:** ถูก `PUT` ซ้ำได้เพื่อเพิ่ม entry ท้าย `prints[]` เท่านั้น — `newDoc.prints` ต้องมี `oldDoc.prints` เป็นส่วนนำหน้าครบทุก entry (ห้ามลบ/แก้/สลับ), `printed_at` เพิ่มขึ้นเข้มงวด, `hash` ตรง `^[0-9a-f]{6}$` และไม่ซ้ำกันใน `prints[]`, `source` อยู่ใน enum §1.9, `schema_v` เป็น 1 หรือ 2 และ `marker` (ถ้ามี) เป็น `red`/`yellow`/null และห้ามเปลี่ยนใน entry เดิม (A2, proposed 2026-11-10), ปฏิเสธ `DELETE`, และปฏิเสธการเขียนของ session ผู้ใช้ทั่วไป (เขียนได้เฉพาะ admin credential ฝั่ง server). `distribution_log` เป็น log ถาวรที่ห้ามลบ แต่อนุญาตเฉพาะการเปลี่ยนแปลงสถานะคืน/void ตาม lifecycle
3. state machine types (`stock_transfer`, `donation`, `referral`, `shelter_incident`, …) — ปฏิเสธ transition ถอยหลัง (ตามลำดับ enum / กราฟของ type นั้น)
4. role→type เขียนได้ตาม role-permission-matrix (ตรวจ `userCtx.roles` แบบ Compound Scoped Roles `{shelter_code}:{role}`)
5. `shelter_code` ใน doc ต้องตรงกับ db
6. required fields ครบ + enum ถูกต้อง (โครงสร้างลึกตรวจฝั่ง client/Zod — validate_doc_update ตรวจเท่าที่จำเป็นกัน doc พัง ไม่ duplicate ทุก rule)
7. master `sop_profile` (catalog) เขียน/แก้ไขได้เฉพาะบทบาท `system_admin` เท่านั้น (replicate ลงเครื่องแบบ read-only)
8. `sop_override` (shelter_*) ต้องเขียนโดยบทบาท `shelter_manager` ที่มี `shelter_code` ตรงกับ database และเซสชันการทำงาน
9. `food_sphere_standard`, `replenishment_policy` ใน `catalog` (`source=SPHERE_BASELINE`) เขียน/แก้ไขได้เฉพาะบทบาท `system_admin`; ใน `shelter_*` (`source=SHELTER_OVERRIDE`) เขียน/แก้ไขได้เฉพาะบทบาท `shelter_manager` ที่มี `shelter_code` ตรงกับ database. **Draft `draft-centralized-requirement-groups`:** legacy `requirement_group` ในสอง DB เป็น read-only สำหรับ session/replication users; แก้ผ่าน BFF ไป `central_ops` เท่านั้น โดย SA เขียน baseline และ SM/WH เขียน override ของศูนย์ตน.
10. CR-059 request/batch บังคับ role และ transition graph ตาม §2.21–2.22; `distribution_issue` และ `distribution_issue_idempotency` เป็น append-only. Coordination record ตรวจ identity และโครงสร้าง `pending_claims` ตามชนิดเอกสาร
11. `item_category` ที่ `is_protected=true` ห้ามลบ; `system_key` และ `is_protected` immutable และแก้ `name`/`description`/`default_class` ได้เฉพาะ `system_admin` ตาม CR-119 (แก้ไข `default_class` ให้แก้ไขได้)
12. `unit_of_measure` ใน `catalog`: `code` เป็น immutable สำหรับทุกเอกสาร; เอกสารที่ `is_protected=true` ห้ามลบ, ห้ามแก้ `dimension` และห้ามเปลี่ยน `is_protected` จาก `true` เป็น `false` (ตรวจตรงเงื่อนไข `oldDoc.type === 'unit_of_measure' && oldDoc.is_protected === true && newDoc.is_protected !== true`). การเขียน master ทำได้เฉพาะบทบาท `system_admin` ที่ระดับ Application (CouchDB transport อนุญาต role `system_admin` หรือ `_admin` bypass) ตาม CR-125 unit-of-measure-master-data; ฐานข้อมูล `shelter_*` ไม่อนุญาตให้เขียน `unit_of_measure` เด็ดขาด
13. `requisition_ticket` บังคับ transition ตาม §2.29; `distribution_log` ห้ามลบและการ clear/void ต้องเก็บ audit fields ตาม §2.30
14. `stock_ledger` reason=`distribute`/`requisition`/`receive` ที่อ้าง ticket หรือ distribution log เขียนได้เฉพาะ role ตาม workflow (อย่างน้อย `warehouse_staff`, `supply_coordinator`, `shelter_manager` หรือ `system_admin`); **ข้อยกเว้น CR-227:** `{code}:donation_staff` เขียน `stock_ledger` ได้เฉพาะ `reason='donation'` + `qty > 0` ในศูนย์ตน (doc ใหม่เท่านั้น) — `adjust`/`distribute`/`requisition`/`receive`/merge, `distribution_batch`, `stock_lot_reservation` และ `requisition_ticket` ถูกปฏิเสธ; local validator ตรวจ invariant ที่อยู่ในเอกสารเท่านั้น
15. `bulk_return_pool` (schema_v 1 และ 2) อยู่ใน whitelist ของ `shelter_*`; schema_v 2 ต้องมี `claim_ids` เป็น array ของ string (ห้ามมี ID ซ้ำ และไม่อนุญาตให้ downgrade เป็น v1); บังคับ `unclaimed_quota >= 0` และ `claimed_qty + unclaimed_quota == total_received_qty` เสมอ; ปฏิเสธการตัดโควตาเมื่อ `unclaimed_quota <= 0`; transition `ACTIVE` → `CLOSED` หรือ `ACTIVE` → `EXHAUSTED` → `CLOSED`; ปิด pool ได้เฉพาะบทบาท `warehouse_staff`, `supply_coordinator` หรือ `shelter_manager`; การอัปเกรด lazy upgrade จาก v1 สู่ v2 ต้องกระทำพร้อมกับการตัดโควตาและเพิ่ม claim_id แรกในเอกสารเดียวกัน
16. `bulk_return_claim` (schema_v 1) อยู่ใน whitelist ของ `shelter_*`; เอกสารประสานงาน 1 ฉบับต่อ 1 `distribution_log` (`_id: bulk_return_claim:{distributionLogUlid}`); ฟิลด์ `_id`, `type`, `schema_v`, `shelter_code`, `distribution_log_id`, `item_id`, `created_at`, `created_by` เป็น immutable ถาวร; ฟิลด์ `operation_id`, `bulk_pool_id`, `claimed_qty` เป็น attempt-scoped immutable (ห้ามเปลี่ยนระหว่าง attempt, อนุญาตให้เขียนทับได้เฉพาะในการเปลี่ยนผ่าน `ABORTED` → `CLAIM_INTENT` ผ่าน CAS เท่านั้น); transition อนุญาตเฉพาะ `CLAIM_INTENT` → `POOL_CLAIMED` → `COMPLETE`, `CLAIM_INTENT` → `ABORTED`, และ `ABORTED` → `CLAIM_INTENT` (CAS re-initialization); ห้ามเปลี่ยนเป็น `ABORTED` เมื่อเข้าสู่ `POOL_CLAIMED` หรือ `COMPLETE` แล้ว; การเขียนสร้างหรือเปลี่ยนสถานะกระทำได้โดยบทบาทที่ได้รับอนุญาตหน้างาน (`registration_staff`, `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `system_admin`)
17. `loan_return_reservation` (schema_v 1) อยู่ใน whitelist ของ `shelter_*`; เอกสารประสานงาน 1 ฉบับต่อ 1 `distribution_log` (`_id: loan_return_reservation:{distributionLogUlid}`); ฟิลด์ `_id`, `type`, `schema_v`, `shelter_code`, `distribution_log_id`, `created_at`, `created_by` เป็น immutable ถาวร; ฟิลด์ `operation_id`, `mode`, `operation_by`, `qty_returned`, `return_condition`, `bulk_pool_id`, `claimed_qty`, `clear_reason` เป็น attempt-scoped immutable (เปลี่ยนได้เฉพาะตอน reinitialize `ABORTED`/`COMMITTED` → `RESERVED`); transition อนุญาตเฉพาะ `RESERVED` → `FENCED` → `COMMITTED`, `RESERVED` → `ABORTED`, `ABORTED` → `RESERVED`, และ `COMMITTED` → `RESERVED`; **`FENCED` → `ABORTED` ถูกปฏิเสธเด็ดขาดทุกกรณี**; ห้ามลบเอกสารนี้เด็ดขาด; Mode-specific RBAC บังคับทุก transition ตามตารางใน §2.33; abort จากสถานะ `RESERVED` อนุญาตเฉพาะเจ้าของสิทธิ์เดิม (`operation_by`/`created_by`) หรือ `shelter_manager`/`system_admin`
18. `shelter_incident` (schema_v 1) อยู่ใน whitelist ของ `shelter_*`; create/update ตาม §2.10 (เขียนโดย incident staff = SA หรือ SO/SM ของศูนย์ · ต่อท้าย timeline ทีละหนึ่ง entry ที่ `actor_id` = ผู้เขียน · ยกเลิกได้เฉพาะ SM) และ **ห้ามลบทุก role** รวม `system_admin` (CR-155)
19. `bulk_return_pool` schema_v 3, `bulk_return_entry`, `bulk_return_entry_move`, `bulk_return_entry_void` (CR-193, §2.31) และ **(อนุมัติ CR-193 ข้อ 35)** `bulk_return_loan_reopen` (§2.31.4 — append-only, เขียนโดย `shelter_manager` หรือ `warehouse_staff` ของศูนย์นั้น และ `system_admin`, `reason` 1–500, `loan_ids` ไม่ว่างไม่ซ้ำ) อยู่ใน whitelist ของ `shelter_*`; pool v1/v2 frozen (ปฏิเสธการสร้างและแก้ ข้อ 15 ใช้กับเอกสารเดิมที่อ่านอย่างเดียวเท่านั้น). pool v3: ห้ามลบ; transition forward-only `OPEN → SUBMITTED`, `SUBMITTED → RECEIVED`, `OPEN → CANCELLED`; เขียนได้เฉพาะ `warehouse_staff`, `supply_coordinator`, `shelter_manager`; `name` 1–80 ตัวอักษร; `lock.op` ∈ `SUBMIT`\|`CANCEL` ตั้งได้ตอน `OPEN` เท่านั้น; submit ต้องมี `items_summary`/`entry_ids` ไม่ว่าง; cancel ต้องมี `cancelled_at/by` และไม่มี snapshot/ผลรับ; receive ต้องมี `received_items` ครบทุก `item_id` ใน `items_summary` พร้อมกติกาส่วนต่าง/เหตุผล; field ที่เขียนหลัง freeze immutable. entry/move/void เป็น append-only เขียนโดย role ข้างต้นเพิ่ม `distribution_staff` และ `created_by` ตรงผู้เขียน; `returner_type=unspecified` ต้อง `returner_id=null` และ `loan_refs` ว่าง. กติกาข้ามเอกสาร (ยกเลิกเฉพาะตอนว่าง, void เฉพาะตอน pool `OPEN` และ `pool_id` ตรง, void แล้วย้ายไม่ได้, ชื่อไม่ซ้ำ, entry ที่มาช้า, fence ตัดสินจากสถานะสุดท้าย, entry ถูกตรึงกับ pool ที่ snapshot นับไว้ — CR-193 ข้อ 32–33) เป็น advisory ฝั่ง domain/application
20. `distribution_log` schema_v 1 หรือ 2 (§2.30): ตอนแก้ `schema_v` คงเดิมหรือ 1 → 2 เท่านั้น; `applied_bulk_entry_ids` มีได้เฉพาะ v2 และเปลี่ยนได้เฉพาะ path apply (เพิ่ม 1 id) / revert (ถอด 1 id) ของ bulk v3 โดย role `warehouse_staff`, `supply_coordinator`, `shelter_manager`, `distribution_staff`; `bulk_pool_id` เดิมต้องคงที่; void ไม่ได้เมื่อ `applied_bulk_entry_ids` ไม่ว่าง
21. `print_job` ใน `printing_{code}` ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md), §10.5 — `_design/print_access`): `printing_service` แก้ได้เฉพาะ `print_job` ที่มีอยู่ตาม state machine §10.4 (ห้ามเปลี่ยน field ต้นทาง · write ไป terminal ต้องมี `finished_at` และไม่มี `_attachments` · ลบได้เฉพาะงาน terminal) · ผู้ใช้อื่นสร้างได้อย่างเดียว: `pending`, `schema_v 1`, `created_by == userCtx.name`, `shelter_code` ตรงกับ DB, role ตาม `source` (`walk_in` / `evacuee_qr` → `{CODE}:registration_staff` หรือ `{CODE}:shelter_manager` · `test` → `{CODE}:shelter_manager` · หรือ `system_admin`; ไม่ใช่ SA ต้องมี `shelter:{CODE}`), `label_count` 1–20 = จำนวน `label-NNN.png` (`image/png`, `length` ≤ 65536) · `printing_devices` ไม่มี VDU (เข้าถึงได้แค่ `printing_service`)
22. `lot_counter` (schema_v 1, §2.1.1 — CR-244): `_id` ตรง `lot_counter:L-{6 หลัก}`; `last` int ≥ 0 และ `new.last > old.last`; ห้ามลบ (ยกเว้น `_admin`); เขียนได้โดย `warehouse_staff` / `supply_coordinator` / `shelter_manager` / `donation_staff` ของศูนย์ (ไม่รวม `distribution_staff`) — กฎ `_id`/`last`/ลบวางก่อน `_admin` bypass (มีผลกับ admin และ `repl:<code>`)
23. `audit_log` (§11, [CR-259](../changes/01-core/CR-259-audit-log.md) — `_design/audit`): รับเฉพาะ `type = audit_event` · มี `oldDoc` หรือ `_deleted` → reject (append-only ทั้ง `_admin`) · field บังคับตาม §11.1 ครบ · `_id` ขึ้นต้น `audit_event:` · `_security` ไม่มี member role นอกจาก `_admin`
24. `updated_by` ใน `shelter_{code}` และ `catalog` ([CR-260](../changes/01-core/CR-260-audit-log-phase-c.md)): ผู้เขียนที่ไม่ใช่ `_admin` / `repl:<CODE>` ถ้า `newDoc.updated_by` มีค่าต้องเท่ากับ `userCtx.name` (รวม tombstone `_deleted`) · ไม่มีค่า → ผ่าน (worker บันทึกผู้ทำ `unknown`) · การลบจาก client เป็น `PUT` tombstone `{ _id, _rev, _deleted: true, updated_by, updated_at }` ไม่ใช้ HTTP `DELETE`
25. donation `channel: m6` ใน `shelter_*` ([CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md) D-2b) — ใช้กับผู้เขียนที่ไม่ใช่ `_admin` / `repl:<CODE>`; ใบ M6 = `channel: m6` หรือ `_id` ขึ้นต้น `donation:m6-` (ดูทั้ง `oldDoc` และ `newDoc`): **สร้างไม่ได้** (sync worker สร้างด้วยสิทธิ์ admin เท่านั้น) · **ลบ (`_deleted: true`) ไม่ได้** · ห้ามเปลี่ยน `type` / `channel` ของใบ M6 (และห้ามเปลี่ยนใบอื่นให้เป็น `m6`) · แก้ใบ M6 ได้เฉพาะ `{code}:warehouse_staff` / `{code}:shelter_manager` / `{code}:donation_staff` (`supply_coordinator` ไม่ได้ — `donation_staff` เพิ่มโดย decision sync 2026-12-15) · `stock_ledger` ที่ `ref_id` ขึ้นต้น `donation:m6-` เขียนได้เฉพาะ `warehouse_staff` / `shelter_manager` / `donation_staff` ของศูนย์เช่นกัน · design doc redeploy ตาม string diff ไม่ต้อง bump version · ไม่เปลี่ยนรูปร่าง doc / `schema_v`

---

## 9. MongoDB Read Models

### 9.1 `public_shelters` (MongoDB)

Read model สำหรับฉายข้อมูลศูนย์พักพิงออกสู่ Public Portal (ค้นหาและดูรายละเอียดศูนย์พักพิง) **และ**
Partner API EXT-002/003/005/006 (`docs/adr/0002-partner-integration-architecture.md`) โดย Worker
เป็นผู้คัดลอกข้อมูลจาก CouchDB มาเขียนลงที่นี่แบบต่อเนื่อง (`worker/src/worker/projectors/shelter.py`,
`.../occupancy.py`). ตารางนี้ถูกปรับให้ตรงกับ field ที่มีจริงในโค้ด ณ CR-111 (field ที่มาจาก EXT-002/003,
`e4d69d95`, ไม่เคยถูกบันทึกลง schema.md มาก่อน ถูกเพิ่มพร้อมกันคราวนี้).

> **ศูนย์ `operation_status = cancelled` ไม่มีแถวในตารางนี้** (draft-shelter-cancelled-status): worker ลบแถว
> `public_shelters` พร้อม `public_persons`, `shelter_occupants`, `public_needs`, `shelter_stocks`, `public_jobs`
> ของศูนย์นั้น และข้าม change ของ DB `shelter_{code}` จนกว่าจะเปลี่ยนสถานะกลับ (แล้ว rescan DB นั้นใหม่).
> ข้อยกเว้นนี้ไม่ขัดกับ "Soft Delete" ด้านล่าง — `closed` และการลบ/archive จริงยังคงแถวไว้เหมือนเดิม.

> **ศูนย์ที่ถูกลบ (`shelter.deleted_at ≠ null`) ไม่มีแถวในตารางนี้** ([CR-277](../changes/01-core/CR-277-shelter-soft-delete.md), `PROJECTION_VERSION` 27):
> worker classify เป็น HIDDEN แบบเดียวกับ `cancelled` (ลบแถวทุกตาราง `public_*` ของศูนย์และข้าม change ของ `shelter_{code}`) ·
> restore → classify ตาม `operation_status` เดิมแล้ว rescan DB นั้นใหม่.

> **ศูนย์ `is_external = true` ยัง project เข้าตารางนี้** ([CR-252](../changes/00-baseline/CR-252-external-shelter.md), schema_v 10; ต่างจาก `cancelled`) ด้วย `status = location_status = unknown` (ไม่ใช่ HIDDEN, ไม่ใช่ `open`) และ `capacity` = ค่าที่กรอกใน shelter doc (ไม่กรอก = `0`)
> (`backfill_capacity()` ของ External ไม่ fallback zones/100 — CR-252 decision sync 2026-11-13) · worker ข้าม listener/bootstrap/occupancy ของศูนย์นั้น (`occupancy*` คงค่า default) · `accepts_booking = false` เสมอ · FastAPI `status_ui` map `unknown` → `"UNKNOWN"` (ห้าม fallback `CLOSED`)

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `_id` | str | req | `shelter_code` (เช่น `SH001`) |
| `shelter_code` | str | req | รหัสศูนย์พักพิง |
| `registry_id` | str\|null | opt | อ้างอิง `_id` ของเอกสาร `shelter` ต้นทางใน CouchDB `registry` |
| `name` | str | req | ชื่อศูนย์พักพิง (`name_th` ฝั่ง partner API) |
| `name_short` | str\|null | opt | ชื่อย่อสำหรับแสดงบนแผนที่ (EXT-002 `name_short`) — จาก `shelter.name_short` (§3.1, schema_v 12; decision sync 2026-11-24) trim, ว่าง → `null` |
| `site_kind` | str | req | ประเภทจุดพักพิง (CR-067) — code จาก `master_data:site_kind` ส่งตามที่เก็บใน `shelter.site_kind` (§3.1); ไม่มี field → `evacuation_center` ([CR-198](../changes/01-core/CR-198-shelter-site-kind-master-data.md)). ไม่ project label (master ไม่ถูก project ลง Mongo) — หน้า public ดึง label จาก BFF `GET /api/public/v1/config/site-kinds`. ตัวนับหน้า `/shelters` นับแยกทุก code (CR-198 D-3) — SPA คำนวณ `summary.counts_by_site_kind` จากรายการศูนย์ที่ได้รับ ไม่ใช่ field ที่ project ลง Mongo |
| `status` | enum(`open`,`closed`,`full`,`standby`,`unknown`) | req | สถานะของศูนย์พักพิง (public portal ใช้ field นี้) · `unknown` = ศูนย์ External (CR-252) |
| `location_status` | enum(`open`,`closed`,`full`,`standby`,`unknown`) | req | มิเรอร์ `status` — ชื่อ field ตาม partner ODT (EXT-002 "State Separation": operational status, **ไม่ใช่** record status) |
| `is_external` | bool | req | default `false` ([CR-252](../changes/00-baseline/CR-252-external-shelter.md)) — จาก `shelter.is_external` (§3.1); `true` ⇒ public UI แสดง chip "ไม่ทราบสถานะ" + ความจุสูงสุด (ถ้ากรอก) + ข้อความ "ติดต่อ ณ ศูนย์พักพิง" แทน occupancy, ไม่มีปุ่มจอง/ลงทะเบียน; EXT-002/003 คืน `is_external = true` |
| `external_url` | str\|null | opt | default `null` (CR-252) — จาก `shelter.external_url` (https เท่านั้น) |
| `is_active` | bool | req | default `true`; record status ของทะเบียน (partner ODT "Soft Delete") — `false` เฉพาะเมื่อ CouchDB ส่ง signal ลบ/archive จริง ไม่ผูกกับ `location_status=closed` (ปิดปกติยังคง `true`) |
| `location_type` | str | req | default `"shelter"` — ชุดอ้างอิงเดียวกับ M6 (partner ODT) |
| `location_subtype` | str\|null | opt | เช่น `school`, `temple` (`shelter_type` เดิมจาก registry) |
| `project_level` | enum(`community`,`lao`,`provincial`)\|null | opt | **ใหม่ (decision sync 2026-11-24)** — จาก `shelter.project_level`; ค่านอก enum → `null` |
| `location` | {`type`:`"Point"`, `coordinates`:[lng,lat]}\|null | opt | GeoJSON — index `2dsphere` |
| `geo` | {`lat`:num, `lng`:num}\|null | opt | พิกัดแบบเดิม (คงไว้ให้ public portal ที่ใช้อยู่) |
| `capacity` | int | req | ความจุที่รองรับได้ทั้งหมด · External = ค่า `capacity` ที่กรอก, `0` เมื่อไม่ได้กรอก (CR-252 decision sync 2026-11-13; ไม่นับ occupancy) · Internal ที่ `capacity = 0` และมี `zones` (ปิดทุกโซน) = `0` ไม่ fallback ([CR-275](../changes/00-baseline/CR-275-shelter-capacity-from-zones.md) FR-18, PROJECTION_VERSION 26) |
| `province` / `district` / `subdistrict` | str\|null | opt | ชื่อเขตการปกครองแบบ free text (DOPA code แปลที่ API layer เท่านั้น — `thirdparty_locations/dopa_codes.py`, ไม่ทับ CouchDB) |
| `address` | str\|null | opt | ที่อยู่ประกอบ (`compose_address`, CR-023 structured fields หรือ legacy `location.address`) |
| `contact_name` / `contact_phone` | str\|null | opt | ผู้ติดต่อ — ODT ขอเป็นตำแหน่งงาน ไม่ใช่ชื่อบุคคล |
| `operating_org` | str\|null | opt | หน่วยงานที่ดูแล — จาก `shelter.operating_org` (§3.1, schema_v 12) trim, ว่าง → `null` |
| `accepts_delivery` | bool | req | default `true` — **ไม่ถูกอ่านแล้ว** (decision sync 2026-11-24): EXT-002/003 คำนวณ `accepts_delivery` ที่ API = `is_active` **และ** ไม่ใช่ External **และ** `location_status != closed` (`apiapp/utils/shelter_booking.py`) |
| `delivery_note` | str\|null | opt | ข้อจำกัดการเข้าถึงสำหรับรถส่งของ — จาก `shelter.delivery_note` (§3.1, schema_v 12) trim, ว่าง → `null` |
| `opened_at` / `closed_at` | ts\|null | opt | จาก registry `opened_at`/`closed_at` |
| `occupancy_total` | int | req | default `0`; **Partner field** — นับ **In-shelter** (`active` + `room_confirmed`) สำหรับ EXT-005 (decision sync 2026-11-02; เดิม `active` only ตาม CR-111). Public portal / booking ใช้คีย์ `occupancy` = **Forecast** (CR-112) แยกจาก field นี้ |
| `occupancy` | int | opt | **Forecast** (CR-112) — stay ∈ {`pre_registered`,`arriving`,`active`,`room_confirmed`,`temporary_leave`}; ไม่นับ Unassigned Registration จน claim · = ผลรวม `occupancy_by_status` ของสถานะเหล่านี้ (decision sync 2026-10-26) |
| `present` | int | opt | **Present** (CR-112) — stay ∈ {`active`,`room_confirmed`,`temporary_leave`} |
| `in_zone` | int | opt | **In-zone** (CR-112) — stay = `room_confirmed` เท่านั้น |
| `occupancy_breakdown` | {`male`,`female`,`gender_unspecified`,`child_under_5`,`elderly_over_60`,`pregnant`,`bedridden`,`disabled`: int} | req | **ใหม่ (CR-111, EXT-005)** — default ทุก field `0`; `male`/`female` จาก `evacuee.gender`, `gender_unspecified` = จำนวน `evacuee.gender` เป็น `null`/ไม่มี key/`'other'` (**เพิ่ม — decision sync 2026-10-09**), `child_under_5`/`elderly_over_60` จาก `evacuee.age`, `pregnant`/`bedridden`/`disabled` จาก `evacuee.special_needs` (free-form, match แบบ case-insensitive). **Invariant (กลุ่มเพศแบ่งส่วนแบบไม่ซ้อนทับ):** `male + female + gender_unspecified = occupancy_total`; กลุ่มอื่น (อายุ/special_needs) ยังซ้อนทับกันได้ ผลรวมไม่จำเป็นต้องเท่า `occupancy_total` (ODT EXT-005 note). เปิดเผยผ่าน `GET /external/locations/{code}/occupancy` (`breakdown.gender_unspecified`). ไม่มี `schema_v` ของ projection — additive; หลัง deploy ต้อง re-project ด้วย worker bootstrap เพื่อเติมค่าให้ศูนย์ที่มีอยู่ (doc เดิมไม่มี key → อ่านเป็น `0` จนกว่าจะ refresh) |
| `occupancy_by_status` | {str: int}\|null | opt | **ใหม่ (decision sync 2026-10-26, PDPA D8)** — default `null` = แถวยังไม่ถูก re-project → backend fallback นับ `public_persons` (legacy); จำนวน evacuee ต่อ `current_stay.status` ใน `shelter_{code}` นับ **ทุกคน** รวมคนที่ `privacy.search_excluded = true` (ไม่มีแถว `public_persons`); ไม่มี key = `0`. แหล่งของ public `occupancy`/`present`/`in_zone` และ transparency `occupancy_total` (`worker/.../occupancy.py` `count_stay_statuses`) |
| `occupancy_by_zone` | {str: {str: int}}\|null | opt | **ใหม่ ([CR-254](../changes/12-public/CR-254-public-zone-occupancy.md))** — default `null` = แถวยังไม่ถูก re-project → API คืน `zones[].present = null` ทุกโซน (ไม่ fallback นับ `public_persons`); `{current_stay.zone: {current_stay.status: count}}` จาก evacuee ชุดเดียวกับ `occupancy_by_status` (นับคน `privacy.search_excluded = true` ด้วย) · ข้าม evacuee ที่ไม่มี zone · ไม่ตรวจ zone code กับ `zones[]` (FastAPI join กับ `raw_data.zones` ตอนอ่าน แล้วรวมเฉพาะสถานะ Present). แหล่งของ `zones[].present` ใน `GET /public/v1/shelters/{code}` (`worker/.../occupancy.py` `count_zone_stay_statuses`, PROJECTION_VERSION 19) |
| `donation_points` | [{`id`:str, `name`:str, `types`:[str], `geo`:{`lat`:num, `lng`:num}, `location_note`:str\|null}] | req | **ใหม่ (CR-205, #812)** — default `[]`; worker คัดจาก `raw_data.common_areas.sub_storage[]` เฉพาะจุดที่ `accepts_donations = true` **และ** มี `lat`/`lng` ที่ไม่ใช่ (0,0) · `id` = `sub_storage[].id` · `types` เป็น key ของ enum (รองรับ doc เดิมที่มี `type` เดี่ยว แปลงเป็น `types[]` เสมอ) · **ห้ามส่ง `area_m2`** · FastAPI อ่านจาก field นี้เท่านั้น ห้ามอ่านจุดเก็บจาก `raw_data` (มีจุดที่ไม่ได้ติ๊กด้วย) · คืนเฉพาะ `GET /public/v1/shelters/{code}` ไม่อยู่ใน list · แถวที่ยังไม่ re-project ไม่มี key → `[]` |
| `parking_points` | [{`id`:str, `name`:str, `note`:str\|null, `geo`:{`lat`:num, `lng`:num}, `vehicles`:[{`type`:str, `max_capacity`:int\|null}]}] | req | **CR-253** — default `[]`; เฉพาะจุดที่มี `id`, ชื่อ และพิกัดจริง; `parking_policy.availability = none` ⇒ `[]` (แถวนี้ตกหล่นจาก CR-253 — เพิ่มย้อนหลัง) |
| `parking_vehicle_types` | [enum(`motorcycle`,`car`,`truck`,`boat`)] | req | **CR-253** — default `[]`; ประเภทรถที่ศูนย์รับได้ (คำนวณจากจุดจอด หรือ `parking_policy.supported_vehicles` เดิม) |
| `profile` | object\|null | opt | **ใหม่ (decision sync 2026-11-24, PROJECTION_VERSION 24)** — ส่วนของ registry ที่ Partner EXT-003 เผยแพร่: `area_m2`, `area_type`, `power_source`, `water_source`, `communications[]`, `vhf_channel`, `central_kitchen`, `helipad`, `logistics_area_m2`, `toilets{male,female,accessible}`, `showers`, `risk{elevation_m,constraints,secondary_muster_point}`, `vulnerable_groups[]` (= `admission_policy.supported_vulnerable_groups` ตามที่เก็บ ไม่อนุมานเพิ่ม), `pet_policy{policy,categories[{category,conditions[],max_capacity}]}`, `luggage_policy{limitation,max_per_family,rules[],rules_other}`, `zones[{code,name,type,capacity,status}]` (ไม่มีข้อมูล audit ของโซน / `short_name` / `specifics`) · worker เขียนทุกครั้งที่ project (ไม่เคยเป็น `null` หลัง re-project); `null` = แถวยังไม่ถูก re-project → API คืน `null` / `[]` · section ที่ผิดรูปทิ้งเฉพาะ field ของ section นั้น · API **ห้าม** อ่าน field เหล่านี้จาก `raw_data` |
| `raw_data` | {str:Any} | req | โครงสร้าง JSON ต้นฉบับจากเอกสาร `shelter` ใน CouchDB `registry` เพื่อใช้สำหรับการฉายข้อมูลแบบละเอียด โดยไม่ต้องกำหนด Field ยิบย่อยใน Schema |
| `updated_at` | ts | req | เวลาที่ sync ข้อมูลล่าสุด — รวมถึงตอน occupancy fields เปลี่ยนด้วย |

### 9.2 `public_jobs` (MongoDB)

Read model สำหรับฉายข้อมูลประกาศงานจิตอาสาออกสู่ Public Job Board (`/volunteers/jobs`) โดย Worker Projector จะคัดลอกข้อมูลจาก CouchDB มาเขียนลงที่นี่ โดยตัดข้อมูลส่วนบุคคล (PII) ออกทั้งหมด

| Field             | ชนิด                                  | req | หมายเหตุ                                                                                                                                                                |
| ----------------- | ------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`             | str                                   | req | `job_id` (เช่น `job:01J6M...`)                                                                                                                                          |
| `shelter_code`    | str                                   | req | รหัสศูนย์พักพิง                                                                                                                                                         |
| `shelter_name`    | str                                   | req | ชื่อศูนย์พักพิงสำหรับแสดงผล                                                                                                                                             |
| `title`           | str                                   | req | ชื่องานภารกิจจิตอาสา                                                                                                                                                    |
| `description`     | str\|null                             | opt | รายละเอียดงานและคำแนะนำ                                                                                                                                                 |
| `tier`            | enum(`operational`,`staff-capable`)   | req | ประเภทงาน                                                                                                                                                               |
| `skills`          | [str]                                 | req | รายการทักษะที่ต้องการ                                                                                                                                                   |
| `shifts`          | [`JobShiftItem`]                      | req | รายการกะย่อยรายวัน พร้อมโควตาและจำนวนที่รับแล้ว                                                                                                                         |
| `quota`           | int                                   | req | โควตารวม                                                                                                                                                                |
| `slots_confirmed` | int                                   | req | ยอดรับแล้วรวม (🟢)                                                                                                                                                      |
| `slots_remaining` | int                                   | req | ยอดยังขาดรวม (⚪)                                                                                                                                                       |
| `status`          | enum(`open`,`full`,`paused`,`closed`) | req | สถานะเปิดรับสมัคร (projector map `almost_full` เดิม → `open`)                                                                                                           |
| `is_urgent`       | bool                                  | req | default `false` — คัดลอกจาก `job.is_urgent` (§2.17); หน้าแรก public นับเฉพาะงานนี้ในการ์ดจิตอาสา ([CR-185](../changes/12-public/CR-185-public-jobs-is-urgent.md), #709) |
| `updated_at`      | ts                                    | req | เวลาที่ sync ข้อมูลล่าสุด                                                                                                                                               |

### 9.3 `shelter_stocks` (MongoDB) — **ใหม่ (CR-111, EXT-004/006)**

Read model per ศูนย์+รายการสินค้า สำหรับ Partner API `GET /external/locations/{code}/stock`
(scope `location-stock-read`) และ `critical_items` ใน EXT-006 summary. Worker คำนวณใหม่ทั้งชุดทุกครั้งที่
`stock_ledger`/`stock_threshold_override` ในศูนย์นั้นเปลี่ยน (`worker/mongo/stock.py::refresh_shelter_stock`
— full-rescan pattern เดียวกับ `refresh_on_hand`, CR-032/T-22). ไม่มี read path จาก CouchDB สำหรับ partner
(ADR 0002 — MongoDB-only partner plane).

| Field               | ชนิด                                                    | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`               | str                                                     | req | `{shelter_code}:{item_id}` เช่น `SH001:item_master:rice`                                                                                                                                                                                                                                                                                  |
| `shelter_code`      | str                                                     | req | รหัสศูนย์พักพิง                                                                                                                                                                                                                                                                                                                           |
| `item_id`           | str                                                     | req | อ้างอิง `item_master`/`supply_item` ใน CouchDB `catalog` (SoR อยู่ที่นั่น ไม่ทับ schema)                                                                                                                                                                                                                                                  |
| `m6_reference_id`   | int\|null                                               | opt | รหัสอ้างอิงฝั่ง M6 — เป็น `null` เสมอจนกว่าจะมี catalog alignment CR ในอนาคต (ADR 0002 §5)                                                                                                                                                                                                                                                |
| `m6_item_code`      | str\|null                                               | opt | จาก `item_master.SKU` ถ้ามี                                                                                                                                                                                                                                                                                                               |
| `name_th`           | str                                                     | req | ชื่อสินค้าภาษาไทย                                                                                                                                                                                                                                                                                                                         |
| `type_code`         | enum(`food`,`genaral`,`medical-equipment`,`medication`) | req | แมพจาก `item_master.category`/`item_category.name` แบบ best-effort keyword match (`worker/projectors/stock.py::category_to_type_code`) — `genaral` เป็นตัวสะกดของ M6 เอง ตั้งใจคงไว้ตามคำ (ไม่ใช่ typo ของเรา)                                                                                                                            |
| `unit_label`        | str                                                     | req | จาก `item_master.base_unit` (หรือ `supply_item.unit` — legacy)                                                                                                                                                                                                                                                                            |
| `unit_ratio`        | num                                                     | req | คงที่ `1` ในสไลซ์นี้ — ตัวนับอยู่ในหน่วยฐานเดียวกับ ledger เสมออยู่แล้ว (schema §2.1 invariant)                                                                                                                                                                                                                                           |
| `quantity_on_hand`  | num                                                     | req | ผลรวม `stock_ledger.qty` ของ item นั้นในศูนย์ (เหมือน `on_hand_decimals`, T-22) — เก็บแม้เท่ากับ `0` (ไม่ลบแถวเหมือน `public_needs`)                                                                                                                                                                                                      |
| `source`            | enum(`m6_transfer`,`direct_donation`)                   | req | default `direct_donation` จนกว่าจะมี catalog alignment                                                                                                                                                                                                                                                                                    |
| `reorder_threshold` | num\|null                                               | opt | ใช้ภายในสำหรับ derive `critical_items` (EXT-006) เท่านั้น — ไม่ใช่ field ที่ partner ODT เอกสาร EXT-004 เอง; คำนวณจาก `stock_threshold_override` (CR-094, ศูนย์นั้น) หรือ fallback ไป `item_master.consumption_rate`/`target_reserve_days` คูณ `occupancy_total` (สูตรเดียวกับ `calculateReorderLevel`, `frontend/.../threshold-calc.ts`) |
| `updated_at`        | ts                                                      | req | เวลาที่คำนวณ balance ล่าสุด                                                                                                                                                                                                                                                                                                               |

**Index:** `(shelter_code)` · `(shelter_code, item_id)` unique

### 9.4 `third_party_access_logs` (MongoDB) — **ใหม่ (CR-111, EXT-007)**

Audit trail ของทุกครั้งที่มีการเรียก EXT-007 (`GET .../occupants`) และ EXT-008–011 (booking/residency, CR-154) ไม่ว่าจะได้รับอนุญาตหรือไม่ — ตาม
partner ODT "นโยบายควบคุมการเข้าถึงข้อมูลส่วนบุคคล" (PDPA) และ ADR 0002 §6. TTL 1 ปี — เก็บไว้นานพอสำหรับ
ตรวจสอบย้อนหลัง แล้ว purge อัตโนมัติ (ไม่ใช่ collection ที่ควรโตไม่จำกัด).

| Field           | ชนิด                                                                                                                                                                                       | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`           | str                                                                                                                                                                                        | req | ULID                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `client_id`     | str                                                                                                                                                                                        | req | จาก JWT claims (`sub`) — ไม่ใช่จาก request body                                                                                                                                                                                                                                                                                                                                                                      |
| `module_name`   | str\|null                                                                                                                                                                                  | req | `M2`/`M6`/`M7` จาก claims; `null` เมื่อ client ไม่มี module (CR-154 FR-62)                                                                                                                                                                                                                                                                                                                                           |
| `endpoint`      | str                                                                                                                                                                                        | req | `"EXT-007"` · `"EXT-008"`–`"EXT-011"` (CR-154)                                                                                                                                                                                                                                                                                                                                                                       |
| `location_code` | str                                                                                                                                                                                        | req | จาก path param / body — ไม่ตรวจว่ามีจริงก่อน log (log ทุก attempt ตาม ODT); EXT-009/010 = ศูนย์ของ booking; EXT-011 = ศูนย์ที่พบ หรือ `""` เมื่อไม่พบ — **ห้ามเก็บ CID/phone** (CR-154)                                                                                                                                                                                                                              |
| `purpose`       | str                                                                                                                                                                                        | req | จาก query param; `""` เมื่อผู้เรียกไม่ส่งมา (denied_missing_purpose ก็ยัง log); EXT-008–010 ไม่มี purpose → `""` เสมอ                                                                                                                                                                                                                                                                                                |
| `ip`            | str                                                                                                                                                                                        | req | `client_ip()` เดียวกับที่ใช้ทั้งระบบ (`apiapp/utils/request_meta.py`)                                                                                                                                                                                                                                                                                                                                                |
| `status`        | enum(`granted`,`denied_missing_purpose`,`denied_insufficient_scope`,`denied_validation_error`,`granted_location_not_found`,`granted_no_data_source`,`granted_full`, `denied_<error code>` อื่นตาม CR-154) | req | ผลลัพธ์ของ attempt นั้น — `granted` = สำเร็จ (EXT-007 ข้อมูลจริง, EXT-008–012); `denied_validation_error` ใช้กับ EXT-008–012 (EXT-012 รวม body ผิดชนิด — CR-181); `granted_full` = สำเร็จแบบไม่ masked (EXT-007 / EXT-012 ที่มี scope `pii-full` — CR-257)                                                                                                                                                                                                                                                     |
| `result_count`  | int                                                                                                                                                                                        | req | default `0` — จำนวนรายการที่คืนกลับจริง (ODT ขอให้เก็บ). EXT-007 = จำนวน occupant ในหน้าที่คืนเมื่อ `granted` (ข้อมูลจริงแล้ว), `0` เมื่อ `denied`; EXT-012 = จำนวนรายการใน `result` (0–10) เมื่อ `granted`, `0` เมื่อ `denied` (CR-181). EXT-008 = **N = `persons_count`** เมื่อ `granted` (CR-169 C6/FR-50 — 1 แถว/request ไม่ว่ากี่คน), `0` เมื่อ `denied`; EXT-009/010 = `1` เมื่อ `granted`, `0` เมื่อ `denied` |
| `created_at`    | ts                                                                                                                                                                                         | req | เวลาที่เรียก                                                                                                                                                                                                                                                                                                                                                                                                         |

> **CR-154:** `status` ของ EXT-008–011 = `granted` (สำเร็จ) หรือ `denied_<error code>` (เช่น `denied_insufficient_scope`, `denied_missing_purpose`, `denied_validation_error`, `denied_location_not_found`, `denied_location_not_bookable`, `denied_duplicate_booking`, `denied_booking_not_found`, `denied_booking_not_cancellable`, `denied_residency_not_found`); **#751:** EXT-008 ที่ใช้ `booking-bypass` กับศูนย์ที่ไม่ผ่านกติกา `accepts_booking` = `granted_bypass` (นับ `result_count = persons_count` เหมือน `granted`; replay ด้วย `Idempotency-Key` log `granted`); `result_count` = 1 เมื่อ granted (EXT-008: `persons_count` — ดูแถว `result_count` ข้างบน)

**Index:** `(client_id, created_at)` · `(location_code)` · `(created_at)` TTL `expireAfterSeconds` 1 ปี

### 9.5 `unassigned_registrations` (MongoDB) — **ใหม่ (CR-113)** · **schema_v 3** ([CR-140](../changes/00-baseline/CR-140-persistent-unassigned-family.md))

คิวกลาง **Unassigned Registration** — ครัวเรือนที่ลงทะเบียนล่วงหน้าแต่ยังไม่เลือกศูนย์ · **ไม่ใช่** doc ใน `shelter_*` · **ไม่ใช่** Evacuee จน claim · **ไม่** สร้าง stub ใน `public_persons` จน claim + worker project จาก Couch · **ไม่นับ** Forecast รายศูนย์

SoR ของคิวกลางจน claim = Mongo collection นี้ · เขียนตรงจาก FastAPI (ไม่ผ่าน Couch CDC)

> **schema_v 3** — pets มี `pet_id` + claim lifecycle; เอกสาร `open`/`closed` (ไม่ hard-delete หลัง claim ครบ); late join reopen · CR-140  
> **schema_v 2** — #255 / CR-113 amend (photo GridFS + field parity)  
> **schema_v 1** — baseline CR-113

| Field                   | ชนิด                                                | req | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                   | str                                                 | req | ULID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `schema_v`              | int                                                 | req | **`3`** for new writes (CR-140); **`1`/`2`** still readable without backfill                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `reserved_household_id` | str                                                 | req | `household:{ulid}` จองตั้งแต่สร้าง — ใช้ตอน claim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `members`               | [{`reserved_evacuee_id`, `status`, person fields…}] | req | แต่ละคนมี `reserved_evacuee_id` (`evacuee:{ulid}`), `status`: enum(`open`,`claimed`,`cancelled`), + claim meta (`claimed_shelter_code`/`claimed_at`/`claimed_by` — `claimed_by` = `session.name` เมื่อเจ้าหน้าที่ claim หรือ `kiosk:{device_id}` เมื่อ kiosk claim, CR-189), + ฟิลด์คนตามที่ public UnifiedRegistrationForm เก็บ: name, phone, person_id, country, nickname, religion, religion_other, vulnerable_groups, disability_other_detail, special_needs, birth_year/age, **emergency_contact** (omit เมื่อ name/phone/relation ว่างทั้งหมด), **photo** (`gfs:{oid}` → GridFS; claim เกิด Couch `image:{ulid}` + `evacuee.photo`). **ไม่** เก็บ medical_* / vehicles / assets บนคิวสาธารณะ |
| `household`             | object                                              | req | housing_type, residence_landmark, dorm_name/dorm_building/dorm_floor/dorm_room (CR-148), geo/address, **pets[]** (ตารางย่อย), … (ไม่รวม vehicles/assets จาก public)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `status`                | enum(`open`,`closed`)                               | req | **`open`** เมื่อมีสมาชิกหรือสัตว์ `open` ≥1 · **`closed`** เมื่อไม่มี `open` เหลือ (history) — **ห้าม** hard-delete หลัง claim; `system_admin` purge ทั้งใบยังได้ · reader เก่าที่เห็น `claimed`/`partial_claim` ถือเทียบเท่าไม่มี `open` สำหรับ list/stats จนกว่าจะ reopen                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `registered_via`        | enum(`web`,`staff`,…)                               | req | ช่องทางสร้าง                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `created_at`            | ts                                                  | req | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**`household.pets[]` (Mongo queue — schema_v 3):**

| Field                                                | ชนิด                               | req             | หมายเหตุ                                                                      |
| ---------------------------------------------------- | ---------------------------------- | --------------- | ----------------------------------------------------------------------------- |
| `pet_id`                                             | str                                | req (เขียนใหม่) | `pet:{ulid}` — stable ต่อแถว; ของเก่าไม่มี → mint ตอน claim ครั้งถัดไป        |
| `status`                                             | enum(`open`,`claimed`,`cancelled`) | req (เขียนใหม่) | ของเก่าไม่มี → ถือ **`open`** จน claim                                        |
| `species`                                            | enum(`dog`,`cat`,`other`)          | req             | —                                                                             |
| `count`                                              | int≥1                              | req             | ของใหม่บังคับ `1` ต่อแถว; legacy `count>1` = claim ทั้งแถวเป็นหน่วยเดียว (v1) |
| `notes` / `has_cage` / `image_url`                   | …                                  | opt             | `image_url` = optional `gfs:{oid}`                                            |
| `claimed_shelter_code` / `claimed_at` / `claimed_by` | …                                  | opt             | ตั้งตอน claim                                                                 |

Couch `household.pets` schema **ไม่เปลี่ยน** — claim append เฉพาะสัตว์ที่ติ๊กเข้า HH ที่ศูนย์นั้น

**Indexes:** unique partial บน identity ของสมาชิกที่ยัง `open` (national_id / passport / ANON — `uniq_open_person_id_numbers`) · `open_phones` เป็น index ธรรมดา `by_open_phones` **ไม่ unique** (เบอร์ซ้ำได้ — decision sync 2026-11-12, #1049; `uniq_open_phones` เดิมถูก drop ตอน startup) · `(created_at)` · member status · `by_member_evacuee_id` บน `members.reserved_evacuee_id` (kiosk check-in หาใบจาก evacuee id, CR-189) · (optional) pet status

Query ด้วย citizen id ต้องใส่ `open_person_id_numbers.0: {$exists: true}` ด้วย เพื่อให้ใช้ partial index `uniq_open_person_id_numbers` ได้ (CR-189 FR-KUC-18a)

**Photo (GridFS):** bucket `unassigned_registration_photos` · `POST /public/v1/unassigned-registrations/photos` · สมาชิกเก็บ `photo: gfs:{oid}` · สัตว์เลี้ยงเก็บ `pets[].image_url: gfs:{oid}` · claim อ่าน GridFS → birth Couch `image:{ulid}` (+ attachments) แล้วตั้ง `evacuee.photo` / `household.pets[].image_url`

**Claim (option B):** staff ติ๊กสมาชิกและ/หรือสัตว์ที่ยัง `open` → **mark claimed ใน Mongo ก่อน** (คน+สัตว์) → birth/append Couch `evacuee`(+`household`[+`image`]) ด้วย reserved ids ที่ `pre_registered` · คัดลอก nickname / religion / emergency_contact เมื่อมี · append เฉพาะ pets ที่ติ๊ก · Couch ล้ม → revert Mongo (คน+สัตว์) · `_bulk_docs` conflict = OK · ที่ไม่ติ๊กคง `open` · เมื่อไม่มี `open` เหลือ → ตั้งเอกสาร `closed` (**ไม่** hard-delete) · late join (`join_registration_id`) เข้าใบเดิมได้แม้ `closed` → reopen เป็น `open` · `JOIN_TARGET_NOT_FOUND` เฉพาะเมื่อไม่มี `_id` · `system_admin` ลบทั้งใบได้ · รายละเอียดดู [CR-113](../changes/00-baseline/CR-113-unassigned-registration-mongo.md) + [CR-140](../changes/00-baseline/CR-140-persistent-unassigned-family.md)

**Kiosk claim ([CR-189](../changes/14-kiosk/CR-189-kiosk-claim-unassigned.md)):** kiosk claim สมาชิกเข้าศูนย์ของ kiosk ได้ตอน check-in ผ่าน BFF + service secret (`verify_external_secret`). ใช้ option B เดียวกับข้างบน ต่างกันตามนี้:

- FastAPI `prepare` mark claimed ใน Mongo แล้วคืน Couch docs ที่ build แล้ว (+ รูป base64) ส่วน kiosk BFF เป็นผู้เขียน Couch ด้วย `adminFetch` (FastAPI ไม่ถือ credential Couch)
- `shelter_code` มาจาก scanner principal เท่านั้น · `claimed_by` = `kiosk:{device_id}` และ Couch `created_by` ใช้ค่าเดียวกัน
- claim เฉพาะสมาชิกที่ `open` หรือ `claimed` เข้าศูนย์เดียวกันแล้ว (`prepare` ซ้ำ idempotent เพื่อซ่อม orphan claim) · `claimed` ศูนย์อื่น → `ALREADY_CLAIMED` · `cancelled` → `MEMBER_NOT_OPEN`
- บัตรประชาชน / ThaiD: citizen id ต้องตรง `person_id` ของสมาชิกคนใดคนหนึ่งในใบ (`required_person_id`) มิฉะนั้น `PERSON_MISMATCH` ก่อน mark
- ~~ไม่ claim สัตว์เลี้ยง (คง `open` ให้เจ้าหน้าที่)~~ → **(CR-189 A1, #1043 — approved 2026-11-02 by Soravit Sukkarn)** `prepare` claim สัตว์ `open` ทั้งหมดของใบพร้อมสมาชิก (`pets[].claimed_by` = `kiosk:{device_id}`) เว้นแต่ศูนย์ `feature_flags.allow_pets` ไม่เป็น `true` (คง `open`) · household มีใน Couch แล้ว → BFF append เข้า `pets[]` เดิม · `prepare` ซ้ำไม่ส่งสัตว์ที่ `claimed` แล้ว (Couch pet ไม่มี id) · Couch `household` schema ไม่เปลี่ยน
- Couch ล้ม → `revert` ย้อนเฉพาะสมาชิก (A1: และสัตว์ใน `pet_ids`; **A2 2026-11-02:** ผลเขียน household กำกวม (ไม่มี HTTP status) → ไม่ revert สัตว์ + log · แถวสัตว์ legacy ที่ไม่มี `pet_id` / `status` ถูกเติมก่อน claim) ที่ `claimed_by = kiosk:{device_id}` และ `claimed_shelter_code` ตรง แล้วคำนวณ `open_person_id_numbers` / `open_phones` ใหม่ และตั้งเอกสารกลับเป็น `open` · update แบบมีเงื่อนไข (`open_*` ต้องยังเท่าค่าที่อ่าน) ไม่ save ทับทั้งฉบับ · เรียกซ้ำได้

**Migration (schema_v 2 → 3):** additive pet claim fields + `closed` document status — ไม่ backfill batch; อ่าน pets เก่าโดย default `status=open`; เขียนใหม่ stamp `schema_v: 3` + mint `pet_id`

### 9.6 `third_party_clients` (MongoDB) — Partner OAuth2 clients (ADR 0002, EXT-001; **CR-135**, **CR-136**)

Credential ของระบบพันธมิตร (M2/M6/M7) สำหรับ `POST /external/token` (`grant_type=client_credentials`) ·
สร้าง/แก้ไข/เพิกถอน/ลบโดย `system_admin` ผ่านหน้า **System Management → API Keys** (BFF
`/api/v1/thirdparty-clients` → FastAPI `/v1/admin/thirdparty-clients`) · ไม่มี `schema_v` (Beanie
document, เพิ่ม field แบบ additive)

| Field                       | ชนิด                                                                                                                                                    | req             | หมายเหตุ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                       | str                                                                                                                                                     | req             | ULID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `client_id`                 | str                                                                                                                                                     | sys             | **ระบบ generate** ตอนสร้าง: `tpc_` + `secrets.token_urlsafe(16)` (≤64 ตัวอักษร ตาม `TokenRequest.client_id`) — ไม่รับจาก request body · client เดิมที่ตั้งชื่อเอง (เช่น `m6-warehouse-logistics`) ยังใช้ได้ตามเดิม                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `client_secret_hash`        | str                                                                                                                                                     | sys             | SHA-256 ของ plaintext `tps_…` — ใช้ตรวจ `/external/token` เท่านั้น (unchanged)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `secret_issued_at`          | ts\|null                                                                                                                                                | sys             | **ใหม่** — เวลาที่ secret ปัจจุบันถูก (re)generate; plaintext ไม่ได้เก็บ/เข้ารหัสไว้เลย แต่ derive แบบ deterministic จาก `HMAC-SHA256(key=THIRDPARTY_SECRET_SALT, msg=client_id + secret_issued_at)` (server-only env var, ไม่ใช่ DB) ทุกครั้งที่ต้อง "ดูซ้ำ" · ไม่ใช้ในเส้นทาง auth · `null` สำหรับ client ที่สร้างก่อน field นี้ (ดูซ้ำไม่ได้ — ต้อง revoke แล้วสร้างใหม่)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `name`                      | str\|null                                                                                                                                               | req (สร้างใหม่) | ชื่อที่ admin ตั้งเอง, trim, 1–100 ตัวอักษร, **unique แบบไม่สนตัวพิมพ์เฉพาะกับแถวที่ยังไม่ถูกลบ** (`deleted_at = null`) — ซ้ำ → `409`; client ที่ถูก soft-delete แล้วไม่นับกันชื่อ (ใช้ชื่อเดิมสร้างใหม่ได้) · `null` ได้เฉพาะ doc เดิมก่อน field นี้ (UI แสดง `client_id` แทน)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `description`               | str\|null                                                                                                                                               | opt             | คำอธิบายเพิ่มเติมของคีย์, trim, ≤500 ตัวอักษร; ว่าง → `null`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `module_name`               | enum(`M2`,`M6`,`M7`)\|null                                                                                                                              | opt             | **CR-154:** เพิ่ม `M2` (ระบบประเมินความพร้อมและจัดการกลุ่มเปราะบาง); **ไม่บังคับ (FR-62)** — module เป็นแค่ preset ของ scope ในฟอร์ม, ไม่เลือก → `null` (JWT claim / `TokenResponse.module_name` / access log เป็น `null` ด้วย, UI แสดง "ไม่ระบุ") — โมดูลพันธมิตร (UI: "Module" radio) — ฝังใน JWT claim `module_name` + `TokenResponse.module_name` + `third_party_access_logs.module_name` (semantics เดิม)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `allowed_scopes`            | [enum(`location-read`,`location-stock-read`,`occupancy-read`,`occupancy-pii-read`,`booking-write`,`booking-bypass`,`residency-read`,`occupant-search`,`pii-full`)] | req             | **#751:** `booking-bypass` (EOC override ของ EXT-008 — ข้ามกติกา `accepts_booking` รวม `closed`; ต้องมี `booking-write` คู่กันจึงใช้ได้) เป็น sensitive scope — ไม่ preset ใด ๆ (รวม M7), admin ติ๊กรายกรณี; **CR-154:** `booking-write` (EXT-008–010) และ `residency-read` (EXT-011) เป็น sensitive scope เหมือน `occupancy-pii-read` — ไม่ preset; **#736 (CR-181):** `occupant-search` (EXT-012 ค้นคนด้วยชื่อ/เลขบัตร/พาสปอร์ต/เบอร์) เป็น sensitive scope เช่นกัน — ไม่ preset, admin ติ๊กเองรายกรณี; **CR-257:** `pii-full` (ปลด mask ของ EXT-007 / EXT-012 — ใช้คู่ `occupancy-pii-read` / `occupant-search` เท่านั้น, อย่างเดียวไม่ให้สิทธิ์ใด) เป็น sensitive scope — ไม่ preset, admin ติ๊กรายกรณี; `M2` preset = `location-read` · ≥1 ค่า · **preset ตาม module** เมื่อเลือกในฟอร์ม: `M6` → `location-read`, `location-stock-read` · `M7` → `location-read`, `location-stock-read`, `occupancy-read` · `occupancy-pii-read` ไม่อยู่ใน preset ใด ๆ · **แก้ไขได้ซ้ำๆ ภายหลัง** ผ่าน `PATCH` แต่**เฉพาะตอน `is_active = true`** เท่านั้น (revoke แล้วแก้ไม่ได้ — `409`) |
| `is_active`                 | bool                                                                                                                                                    | req             | default `true`; revoke → `false` (ไม่ลบ doc)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `deleted_at`                | ts\|null                                                                                                                                                | sys             | **ใหม่** — soft-delete timestamp; ตั้งได้เฉพาะตอน `is_active = false` (ต้อง revoke ก่อนถึงลบได้ — `409` ถ้ายัง active) · list ไม่คืนแถวที่ `deleted_at != null` (ซ่อนจาก UI แต่ไม่ hard-delete จาก Mongo — เก็บไว้เพื่อ audit)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `created_at` / `updated_at` | ts                                                                                                                                                      | sys             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Index:** `(client_id)` unique · `(name)` unique partial (`name` เป็น string **และ** `deleted_at = null`) collation `{locale: "en", strength: 2}` — deployment ที่มี index เก่า (ก่อน CR-136 รอบล่าสุด) ต้อง `db.third_party_clients.dropIndex("name_unique_ci")` ก่อน ไม่งั้น Beanie จะ error `IndexKeySpecsConflict` ตอน startup (Mongo ไม่ auto-update partialFilterExpression ของ index ที่มีอยู่แล้ว)

**Reveal secret (view again):** `POST /api/v1/thirdparty-clients/{id}/secret` body `{password}` — BFF
verify `password` ของ **ผู้ใช้ที่ login อยู่เอง** กับ CouchDB `_session` (ไม่สร้าง cookie ใหม่, ไม่กระทบ
session ปัจจุบัน) ก่อน แล้วค่อยเรียก FastAPI `GET .../{id}/secret` เพื่อคำนวณ derive `client_secret` ซ้ำจาก
`client_id` + `secret_issued_at` — รหัสผ่านผิด → `401`; client ไม่มี `secret_issued_at` (สร้างก่อน field
นี้ หรือถูกลบ) → `404`. ไม่มี step-up token ข้ามคำขอ — ต้องกรอกรหัสผ่านทุกครั้งที่ต้องการดู

**Regenerate secret:** `POST /v1/admin/thirdparty-clients/{id}/regenerate-secret` — ออก
`client_secret` ใหม่ให้ `client_id` เดิม (เขียนทับ `client_secret_hash` และตั้ง `secret_issued_at` ใหม่);
secret เก่าใช้ authenticate ไม่ได้ทันทีที่สำเร็จ ไม่มี grace period · เฉพาะตอน `is_active = true` (revoke
แล้ว → `409`) · UI ต้องผ่าน confirm dialog เตือนก่อนเสมอ (CR-136 §D)

### 9.7 `external_bookings` (MongoDB) — **ใหม่ (CR-154, EXT-008–010)**

Buffer ของ partner booking (M2) — FastAPI insert ตอนรับคำขอ, worker inbound (`worker/src/worker/inbound/external_bookings.py`, poll 3s)
เขียน CouchDB `household` + `evacuee` (`pre_registered`, `registered_via: api`, `gender: null`) ลง `shelter_{code}` แล้ว **ล้าง PII**
ใน buffer. ไม่มี `schema_v` (Beanie document, เพิ่ม field แบบ additive).

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `_id` | str | req | `BP-{ulid}` ต่อแถว (CR-169 C4) — แถวที่เขียนก่อน CR-169 เป็น `_id = booking_id = BK-…` ยังอ่านได้ (ไม่ต้อง migrate). **อย่า assume `_id == booking_id`** |
| `booking_id` | str | req | `BK-{ulid}` — **รหัสกลุ่ม** ร่วมกันทุกแถวใน request เดียว (คืนให้ partner, ใช้กับ EXT-009/010). แถวเดิมที่ `booking_id = _id` = กลุ่มขนาด 1 |
| `person_seq` | int | req | ลำดับคนใน `persons[]` เริ่ม 0 · default `0` (แถวเดิม) |
| `group_size` | int | req | จำนวนคนทั้งกลุ่ม · default `1` (แถวเดิม) |
| `committed` | bool | req | `false` ระหว่างที่ API ยัง insert แถวของกลุ่มไม่ครบ (staged insert, FR-31); worker ข้ามแถว `committed = false` (FR-32); default `true` (แถวเดิม) |
| `bypass` | bool | req | **ใหม่ (#751)** — `true` เฉพาะแถวที่จองด้วย `booking-bypass` กับศูนย์ที่ไม่ผ่านกติกา `accepts_booking`; default `false` (แถวเดิมไม่มี key = `false`) · additive ไม่ bump `schema_v` · worker ไม่อ่าน |
| `client_id` | str | req | จาก JWT claims (`sub`) — ใช้ตรวจเจ้าของตอน cancel/get |
| `module_name` | str | req | จาก claims |
| `shelter_code` | str | req | จาก `location_code` ใน request |
| `cid` | str\|null | req | plaintext — ใช้ระหว่างรอเขียน Couch; **ล้างเป็น `null`** เมื่อ `written`/`cancelled`/`rejected` |
| `cid_hash` | str | req | `sha256(cid)` (เหมือน `public_persons.national_id_hash`) — ใช้ตรวจซ้ำ |
| `first_name` / `last_name` / `phone` | str\|null | req | ล้างเป็น `null` พร้อม `cid`; `phone` เก็บแบบ normalize (`0XXXXXXXXX`) |
| `state` | enum(`pending`,`written`,`cancelled`,`rejected`) | req | `pending` → worker → `written` · cancel ก่อนเขียน → `cancelled` · ซ้ำตอนเขียน → `rejected` |
| `cancel_requested` | bool | req | default `false` — EXT-009 หลัง `written`; worker เปลี่ยน stay เป็น `cancelled` ถ้ายัง `pre_registered` และ household เป็น `cancelled` เฉพาะเมื่อไม่มีสมาชิกที่ยังถืออยู่ (§1.3 derive rules 2–4 + CR-169 decision #613; กฎเดียวกับ reconcile) · audit doc ของการยกเลิก stay/household มี `_id` คงที่ (`audit:ext-cancel-stay:{แถว _id}`, `audit:ext-cancel-household:{household_id}`) |
| `cancel_reason` | str\|null | opt | จาก body EXT-009 (≤200) |
| `cancel_flag_token` | str\|null | opt | id ของ EXT-009 request ที่ตั้ง `cancel_requested` และยังไม่จบ (CR-169 FR-40, decision sync 2026-10-17 #612 + review รอบ 2 ของ PR #635). ตั้งพร้อม flag ตอน 2a/2b; ล้างเป็น `null` **เฉพาะ** 2 กรณี: request สำเร็จ → ล้าง token (flag คงไว้ = FINISHED, ส่งต่อให้ worker) ก่อนตอบ 200 — ล้างไม่ได้ → ย้อน flag แล้วตอบ 500 (ไม่มีกำหนดเวลาถือ flag สูงสุด — กฎ "ถือ flag ได้ไม่เกิน 60 วินาที" ไม่รับ, review รอบ 3 ของ PR #635) · 409 หรือ error → ย้อน flag ที่ request นี้ตั้ง (retry แบบมีขอบเขต, กันการถูก cancel) พร้อมล้าง token. **ย้อนไม่สำเร็จหรือ process ตายก่อนย้อน → flag + token คงอยู่** (ไม่ล้าง token). worker **ไม่ยกเลิก** แถวที่ยังมี token; token ที่อายุเกิน 2 นาที (ตาม `cancel_flag_set_at`; ไม่มี → ใช้ `updated_at`) = request ที่ตายแล้ว → worker ย้อน flag (`cancel_requested=false`, ล้าง `cancel_reason`/token/`cancel_flag_set_at`; guard ด้วย token เดิม) โดยไม่ยกเลิกอะไรใน CouchDB เพราะ partner ไม่เคยได้ 200. flag ที่ไม่มี token = FINISHED (legacy หรือ request จบแล้ว). ระหว่างรอ flag ของ request อื่น (งบรวม 1 วินาที/request) หมดเวลาแล้วอ่านแถวซ้ำอีกครั้งก่อนตอบ 409 (token หาย → FINISHED ข้าม; flag ถูกย้อน → OPEN ยกเลิกต่อ). ความเสี่ยงที่ยอมรับ (review รอบ 3; ทุกกรณีต้อง Mongo ล้มกลางคำสั่งหรือช้าเกิน 1 นาที; ปิดได้จริงด้วย #616 เท่านั้น): ล้าง token ได้บางแถวแล้ว Mongo ล้ม (แถวนั้นจบแล้วขณะตอบ 500) · ล้าง token นานเกิน TTL 2 นาที (worker อาจย้อน flag แล้วขณะตอบ 200) · access log `granted` แต่ commit ตอบ 500 · client ตัดการเชื่อมต่อกลาง commit (ไม่แน่นอนว่าแถวใด commit หรือถูกย้อน). ไม่ใช่ field ใน response |
| `cancel_flag_set_at` | ts\|null | opt | เวลาที่ตั้ง `cancel_flag_token` (นาฬิกาของ API; = `updated_at` ของการตั้ง flag) — ล้างพร้อม token · worker ใช้ตัดสิน token ค้าง (> 2 นาที); clock skew ระหว่าง host เป็นความเสี่ยงที่ยอมรับ (API ไม่มีกำหนดเวลาถือ flag; review รอบ 3 ของ PR #635) · decision sync 2026-10-17 (review รอบ 2 ของ PR #635) · additive ไม่ต้อง backfill · ไม่ใช่ field ใน response |
| `reject_reason` | str\|null | opt | `duplicate` · `not_cancellable` |
| `evacuee_id` / `household_id` | str\|null | opt | `evacuee:{ulid}` / `household:{ulid}` — สร้างไว้ก่อนเขียน Couch เพื่อ retry แบบ idempotent |
| `stay_status` | str\|null | opt | **ใหม่ (decision sync 2026-10-26, PDPA D8)** — `current_stay.status` ล่าสุดของ `evacuee_id` ที่ worker เห็น (เขียนเฉพาะ evacuee ที่มี `booking_ref`; `$set` field นี้อย่างเดียว ไม่แตะ `updated_at` ซึ่ง EXT-009 ใช้เป็น marker). EXT-009 ใช้เมื่อคนนั้นไม่มีแถว `public_persons` (search-excluded); `null` = worker ยังไม่เห็น → ถือว่า `pre_registered` (FR-32 เดิม) |
| `reconciled_at` | ts\|null | opt | **ใหม่ (#613)** — worker reconcile pass ทำแถว `cancelled` / `rejected` ที่จองไว้ (ดู Reconcile ด้านล่าง) เสร็จแล้ว ตั้งครั้งเดียว; ไม่มี / `null` = ยังไม่ reconcile (แถวก่อน deploy รวมอยู่ด้วย). ความล้มเหลวชั่วคราว (CouchDB error, stay/household เปลี่ยนระหว่างทำ) → ไม่ตั้ง |
| `reconcile_outcome` | enum(`cancelled`,`advanced`,`missing`,`noop`)\|null | opt | **ใหม่ (#613)** — ผลของ reconcile: `cancelled` = ยกเลิก stay และ/หรือ household ที่จองไว้ (รวมรอบที่เขียน audit ที่ค้างจากรอบก่อนของ doc ที่ timestamp ตรงกับ marker ของ doc นั้นให้ครบ); `advanced` = stay เลย `pre_registered` แล้ว ไม่แตะ (log warning, ไม่มี PII); `missing` = ไม่มี doc `evacuee`/`household` ที่จองไว้ใน `shelter_{code}` (shelter DB หายก็นับเป็น `missing` เพราะ GET ได้ 404 เหมือนกัน; error ชั่วคราว/5xx ไม่นับ); `noop` = ไม่มีอะไรต้องทำ: stay/household ถูกยกเลิกไปแล้วโดยคนอื่น (เช่น staff — timestamp ของ doc ไม่ตรงกับ marker ของ doc นั้น หรือไม่มี marker) → ไม่เขียน audit ของ partner, หรือถูกยกเลิกโดย reconcile และ audit ครบแล้ว |
| `reconcile_stay_cancelled_at` | string(ISO-8601)\|null | opt | **ใหม่ (#613, decision sync review รอบ 3)** — timestamp ที่ reconcile จะเขียนเป็น `current_stay.since` ของ stay (`evacuee_id`) ตอนยกเลิก; ตั้ง _ก่อน_ เขียนด้วยค่าเดียวกันทุกครั้งที่พยายามยกเลิก (ตั้งใหม่ทุก attempt). เก็บเป็น string ตรงตัวกับค่าที่เขียนลง CouchDB (ไม่ใช่ `datetime` ของ Mongo ซึ่งตัดเหลือ ms). รอบ retry เขียน audit ของ partner ของ stay ที่ `cancelled` **เฉพาะเมื่อ `current_stay.since` = ค่านี้**; ไม่ตรง (หรือ `null`) = ยกเลิกโดยคนอื่น → ไม่เขียน audit ของ partner. marker ที่ค้างจากการเขียนที่ไม่เกิดขึ้นไม่ต้องคืนเป็น `null` (การยกเลิกโดยคนอื่นไม่มีทางได้ timestamp เดียวกัน). additive, ไม่มี `schema_v` bump |
| `reconcile_household_cancelled_at` | string(ISO-8601)\|null | opt | **ใหม่ (#613, decision sync review รอบ 3)** — เหมือน `reconcile_stay_cancelled_at` แต่สำหรับ household (`household_id`): timestamp ที่ reconcile จะเขียนเป็น `updated_at` ของ household ตอนยกเลิก (รวม roll-up จากการยกเลิก stay ซึ่งใช้ timestamp เดียวกับ stay). รอบ retry เขียน audit ของ partner ของ household ที่ `cancelled` **เฉพาะเมื่อ `updated_at` = ค่านี้**. additive, ไม่มี `schema_v` bump |
| `created_at` / `updated_at` | ts | req | — |

**Index:** `(shelter_code, cid_hash)` unique partial (`state ∈ {pending, written}`) — กันซ้ำภายในศูนย์ + race (FR-30, คงเดิม) · `(booking_id, person_seq)` **ใหม่ (CR-169)** — ดึงทั้งกลุ่มตามลำดับ · `(state, updated_at)` · `(state, reconciled_at)` **ใหม่ (#613)** — query ของ reconcile pass · `(client_id)` · `(cancel_requested)`

**Reconcile (#613/#683, worker `inbound/external_bookings.py` `reconcile_terminal_bookings`):** sweeper รันทุก poll (`POLL_INTERVAL_SECONDS`) ส่วน reconcile อยู่ใน loop เดียวกันแต่รันอย่างน้อยทุก `RECONCILE_INTERVAL_SECONDS` ≈ 60 วินาที หยิบได้สูงสุด 50 แถวที่ `state ∈ {cancelled, rejected}` · มี `evacuee_id` หรือ `household_id` · `reconciled_at` ไม่มี/`null` (เก่าสุดก่อน). GET doc ที่จองไว้ใน `shelter_{code}` ตรง ๆ (ไม่ใช้ Mango). ไม่มีทั้งคู่ (รวมกรณี shelter DB หาย ซึ่ง GET ได้ 404) → `missing`; stay เลย `pre_registered` → ไม่แตะ stay แต่ยังตรวจ household ต่อด้านล่าง (#683 — นับสมาชิกคนนี้เป็นสมาชิกปกติ; ผลลัพธ์ดูท้ายประโยค); stay `pre_registered` → ตั้ง `reconcile_stay_cancelled_at` (และ `reconcile_household_cancelled_at` ถ้าแถวจอง household ไว้) เป็น timestamp เดียวกับที่จะเขียนบนแถวก่อน แล้วยกเลิกด้วย timestamp นั้น (`cancelled`); แล้ว GET household: ถ้ายัง `pre_registered` → ตั้ง `reconcile_household_cancelled_at` เป็น timestamp ใหม่ก่อน และถ้าไม่มีสมาชิกที่ยังถืออยู่เหลือ (`pre_registered` · `kiosk_registered` · `arriving` · `active` · `room_confirmed` · `temporary_leave`, §1.3 derive rules 2–4 + CR-169 decision #613; สมาชิก `checked_out` / `transferred` / `deceased` / `cancelled` ไม่ถือ household ไว้) → ยกเลิก household ด้วย timestamp นั้น (`cancelled`). **`reconcile_outcome`:** ยกเลิก/audit อะไรในรอบนี้ → `cancelled`; ไม่มี และ stay เลย `pre_registered` (household ถูกถือไว้หรือถูกยกเลิกโดยคนอื่น) → `advanced`; อื่น → `noop`. ผลลงแถวด้วย CAS บน `state` + `reconciled_at` ว่าง (ไม่เขียนทับแถวที่เปลี่ยนแล้ว). การยกเลิก stay/household ใช้ helper ชุดเดียวกับ EXT-009 cancel path (`_cancel_stay` / `_cancel_household_if_empty`) แต่ reconcile เรียก `_cancel_stay(strict=True)` และเรียก `_cancel_household_if_empty` ตรง ๆ: audit หรือ household ที่ล้มหลังจากยกเลิก stay แล้ว → raise ให้แถวไม่ถูก reconcile (EXT-009 path ทำแบบ best-effort, log แล้วตอบ 200 ต่อ) · audit doc ใช้ `_id` คงที่ (ดู `cancel_requested` ข้างบน) และเขียนได้ครั้งเดียว. **Marker ราย doc และ audit ของ reconcile (decision sync review รอบ 3):** doc ใน CouchDB ไม่มี `updated_by` จึงตัดสินว่าใครยกเลิกจาก timestamp — ก่อนยกเลิก stay หรือ household ทุกครั้ง worker ตั้ง marker ของ doc นั้นบนแถว (`reconcile_stay_cancelled_at` / `reconcile_household_cancelled_at`, CAS บน `state` + `reconciled_at` ว่าง) เป็น timestamp ที่จะเขียน (`current_stay.since` / `updated_at`) แล้วเขียนด้วยค่าเดียวกัน — การยกเลิกที่ไม่ผ่าน marker ไม่มี. marker ตั้งใหม่ทุกครั้งที่พยายามยกเลิก และไม่ต้องคืนเป็น `null` เมื่อการยกเลิกไม่เกิดขึ้น (ไม่ตรงกับ timestamp ของคนอื่นอยู่แล้ว). **ความล้มเหลวของ audit ใน reconcile = transient:** stay/household ถูกยกเลิกแล้วแต่เขียน audit ไม่สำเร็จ → ไม่ตั้ง `reconciled_at`; รอบถัดไปเจอ stay/household `cancelled` ที่ยังไม่มี audit doc **และ `current_stay.since` (stay) / `updated_at` (household) ตรงกับ marker ของ doc นั้น** → เขียน audit (id คงที่ ไม่ซ้ำ) แล้วบันทึก `cancelled`. ตัดสินราย doc: ไม่ตรง (ยกเลิกโดยคนอื่น เช่น staff — รวมกรณี marker ค้างจากการเขียนที่ล้มแล้ว staff ยกเลิกทีหลัง และกรณีรอบเดียวกันยกเลิก stay แต่ household ถูก staff ยกเลิกไปก่อน) → ไม่เขียน audit ของ partner ของ doc นั้น (doc นั้นนับเป็น `noop`). (EXT-009 cancel path ยังเป็น best-effort: audit ล้มเหลวได้ แถวยังเป็น `cancelled`.) household ที่ยังมีสมาชิกสถานะ `arriving` / `active` / `room_confirmed` / `temporary_leave` / `kiosk_registered` / `pre_registered` จะไม่ถูกยกเลิก ทั้งใน reconcile และ EXT-009 path. ไม่มีการเปลี่ยน `schema_v` ของ CouchDB. ความล้มเหลวของแถว (CouchDB error, ยกเลิกไม่สำเร็จ, stay เปลี่ยนระหว่างทำ) → ไม่ตั้ง `reconciled_at` และ **ลองใหม่ทุกรอบ** (ไม่มี backoff ตามเวลา ตามที่ตัดสินใจไว้ใน CR-169 decision sync #613); แถวที่ fail ก่อนหน้าถูกจัดไว้หลังแถวที่ยังไม่เคย fail ใน batch เดียวกัน เพื่อไม่ให้แถวที่ fail ซ้ำดันแถวใหม่ตกจาก batch. ไม่มี persisted field ของ worker สำหรับ fail count (อยู่ในหน่วยความจำ รีเซ็ตเมื่อ restart).

**Group (CR-169 C4):** 1 แถวต่อคน · ไม่ใช้ Mongo transaction (standalone, ไม่มี replica set) — API insert ทุกแถวด้วย `committed = false` → ครบแล้ว `update_many({booking_id}, {$set: {committed: true}})` แล้วตอบ 201; `BulkWriteError` (writeErrors code 11000) กลางทาง → `delete_many({booking_id, committed: false})` แล้วตอบ 409 · worker sweeper ลบแถว `committed = false` ที่ค้างเกิน 60 วินาที พร้อมแถว `state = pending` ของกลุ่มเดียวกัน (FR-33) · แถว `written` / `cancelled` / `rejected` ไม่ถูกแตะ

**Cancel กลุ่ม (CR-169 #612, decision sync 2026-10-17):** flag `cancel_requested` ทั้งกลุ่มด้วย `update_many` (guard `state: written`, `cancel_requested: false`) ก่อน แล้วค่อยยกเลิกแถว `pending` ด้วย `update_many` · **ความเสี่ยงที่ยอมรับ (owner decision):** หลังยกเลิกแถว `pending` แบบ bulk แล้ว ถ้าแถวที่ worker เพิ่งเขียนกลางทางยกเลิกไม่ได้ จะยังตอบ 409 ทั้งที่แถว `pending` อื่นถูกยกเลิกไปแล้ว (ย้อนไม่ได้เพราะล้าง PII) · partner retry ได้ผลถูก · **ปิดจริงได้เฉพาะด้วย #616** (atomic group commit) · **token (review รอบ 2 ของ PR #635):** worker ไม่แตะ flag ที่ยังมี `cancel_flag_token` (กัน worker ยกเลิก stay ระหว่างที่ request ยังอาจย้อน flag) · ย้อน flag ล้ม → flag + token ค้าง → request อื่นที่ยกเลิกกลุ่มเดียวกันได้ 409 หลังรอ 1 วินาทีจนกว่า worker ย้อน flag ที่อายุเกิน 2 นาที แล้ว retry ได้ · ระหว่างนั้น EXT-010 ยังรายงานแถวนั้นเป็น `CANCELLED` (FR-42 นับ `cancel_requested` โดยไม่ดู token) แล้วกลับเป็น `BOOKED` หลัง worker ย้อน

**Bookability (#751):** EXT-008 จองได้เมื่อ `public_shelters.location_status != closed` และ `raw_data.feature_flags.accepts_pre_registration == true` (ไม่มี flag = จองไม่ได้; ไม่ต้อง bump `PROJECTION_VERSION` — อ่านจาก `raw_data`) — `booking-bypass` ข้ามกติกานี้ (404 ยังตรวจก่อน) · **Rollout:** ศูนย์ที่ไม่เคยเปิด switch จะตอบ 409 หลัง deploy — แจ้ง M2 + ให้ staff เปิด switch ก่อน

**Migration (CR-169):** ไม่ bump `schema_v` (Beanie doc) — field ใหม่ทั้งหมดมี default (`person_seq = 0`, `group_size = 1`, `committed = true`) → แถวเดิมคือกลุ่มขนาด 1 ไม่ต้อง backfill; index ใหม่สร้างตอน Beanie init

**booking_status (EXT-010):** รายคน: `pending`/`written` → `BOOKED` · `cancelled` หรือ `cancel_requested` → `CANCELLED` · `rejected` → `REJECTED` · **aggregate ของกลุ่ม:** ไม่มีคนที่เปิดอยู่และมี `CANCELLED` ≥ 1 → `CANCELLED` · มี `REJECTED` → `REJECTED` · อื่น → `BOOKED` (CR-169 FR-42)

### 9.8 `external_booking_idempotency` (MongoDB) — **ใหม่ (#614, decision sync CR-169 2026-10-17)**

แถวของ `Idempotency-Key` ที่ partner ส่งกับ `POST /external/bookings` (EXT-008) ใช้ตอบ request ซ้ำด้วย `booking_id` เดิม. Beanie document (`tent_model.external_booking_idempotency`), ไม่มี `schema_v`, **ไม่มี PII** (เก็บเฉพาะ hash ของคำขอ).

| Field          | ชนิด                            | req | หมายเหตุ                                                                                                                                                                               |
| -------------- | ------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`          | str                             | req | `IK-{ulid}`                                                                                                                                                                            |
| `client_id`    | str                             | req | จาก JWT claims — key ผูกกับ client เดียว (client อื่นใช้ key เดียวกันได้)                                                                                                              |
| `key`          | str                             | req | ค่า header `Idempotency-Key` (1–255 ตัวอักษร)                                                                                                                                          |
| `request_hash` | str                             | req | `sha256` ของคำขอที่ normalize แล้ว: `location_code` + `persons[]` ทั้งหมด (`cid` แทนด้วย `national_id_hash` ก่อน hash; ชื่อ/เบอร์ถูก hash แต่ไม่เก็บ) — **ห้ามเก็บ CID/ชื่อ/เบอร์ดิบ** |
| `booking_id`   | str                             | req | `BK-{ulid}` ที่รอบแรกจองไว้ (ตั้งแต่แถวเป็น `in_progress`)                                                                                                                             |
| `status`       | enum(`in_progress`,`completed`) | req | `in_progress` ก่อน stage แถว `external_bookings` · `completed` หลัง commit สำเร็จ (รวม G5) · default `in_progress`                                                                     |
| `created_at`   | ts                              | req | เวลาที่รอบแรกเริ่ม — TTL อ้างอิงฟิลด์นี้; ถูกตั้งใหม่เมื่อ claim key ที่ค้าง (ดู claim ด้านล่าง)                                                                                       |

**Index:** `(client_id, key)` unique (`uniq_idempotency_key_per_client`) — key ซ้ำได้เฉพาะภายใน client เดียวกัน (ชนกันที่ index นี้) · `(created_at)` **TTL 86400 วินาที** (`ttl_idempotency_created_at`) — หมดอายุ 24 ชม. หลังรอบแรก

**Lifecycle (EXT-008):**

- ไม่มี header → ไม่สร้างแถว
- มี header → หลัง validate body แล้ว ก่อนตรวจ shelter/duplicate: มีแถวเดิม → hash ต่าง = `idempotency_key_reused` (409) · hash เดียวกัน + `in_progress` อายุ ≤ 60 วินาที (`created_at`) = `idempotency_in_progress` (409) · hash เดียวกัน + `in_progress` อายุ > 60 วินาที = ตัดสินจากแถวจริงของ `booking_id` (ดูด้านล่าง) · hash เดียวกัน + `completed` = 201 body เดิม
- ไม่มีแถว → ตรวจ shelter ตามปกติ → insert แถว `in_progress` ก่อนตรวจ duplicate (unique; ถ้าชนกับรอบที่ชนะก่อน ให้ตอบตามแถวนั้น; คำขอที่ overlap จึงไม่ถูกนับเป็น duplicate ของตัวเอง) → ตรวจ duplicate → stage `external_bookings`
- insert แถว key ที่ error หรือถูก cancel ระหว่างนั้น → ลบแถวของ request นั้นเอง (ไม่แตะแถวของรอบอื่น)
- รอบแรกล้มโดยยังไม่มี booking (4xx/5xx รวม `duplicate_booking`) → **ลบแถว** (`release`) เพื่อให้ retry ทำได้ · ยกเว้น flip ตอบ error / ถูกยกเลิก แล้วลบแถว `pending` ของ `booking_id` ไม่สำเร็จ → ไม่ release (ดูข้อรอบแรกถูกยกเลิกด้านล่าง)
- commit สำเร็จ หรือ G5 (flip ตอบ error แต่ทุกแถวของ `booking_id` `committed: true` ครบ `group_size`) → `status = completed`
- รอบแรกถูกยกเลิกกลางคัน (client หลุด) ระหว่าง commit → รอ flip จบก่อนนับ: ทุกแถว `committed: true` ครบ → `status = completed` (แถว `external_bookings` คงไว้); ไม่ครบ → ลบแถว `pending` ของ `booking_id` และ **ลบแถว key** (เหมือน release) · ถ้าลบแถว `pending` ไม่สำเร็จ (retry ครบแล้ว) → **ไม่ release แถว key** (คง `in_progress`) เพื่อให้ retry ด้วย key เดิมที่อายุ > 60 วินาทีจัดการกลุ่มตามกติกา `in_progress` ค้างด้านล่าง (ถ้า release แล้วแถวที่ค้างจะกัน CID เหล่านี้ด้วย `duplicate_booking`)
- **ทุกการเขียนแถว key ของรอบหนึ่ง guard ด้วย lease ของรอบนั้นเอง** (`_id` + `status: in_progress` + `created_at` ที่รอบนั้นตั้งไว้ หรือที่ claim ตั้งไว้) — ทั้ง release (ลบแถว) และ mark `completed` · ถ้า lease หายแล้ว (key ถูก claim ไป ซึ่งตั้ง `created_at` ใหม่ หรือแถวเป็น `completed` แล้ว) การเขียนนั้น match ไม่ได้และ**ไม่เปลี่ยนอะไร** — รอบที่เสีย lease ไม่ลบหรือเขียนทับแถว key ของรอบอื่นเด็ดขาด (เจ้าของ lease ปัจจุบันหรือ retry ถัดไปตัดสินจากแถวจริงแทน); แถว `completed` ไม่ถูก release
- commit ล้ม/ถูกยกเลิกและ **นับแถว committed ไม่ได้** (read error): มี key → release แถว key ด้วย lease ก่อน แล้วลบแถว `pending` ของ `booking_id` **เฉพาะเมื่อแถว key หายไปแล้ว** (ไม่มีรอบอื่นถือ booking นี้); ถ้าแถว key ยังอยู่ (ถูก claim/completed โดยรอบอื่น ซึ่งอาจตอบ 201 booking นี้ไปแล้ว) → ไม่แตะแถว `external_bookings` (เจ้าของ lease / sweeper จัดการ) · ไม่มี key → ลบแถว `pending` ตามเดิม · ทั้งสองกรณีตอบ 500 `internal_error`
- ไม่มีการ migrate: collection ใหม่ สร้าง index ตอน Beanie init

**`in_progress` ค้าง (decision sync CR-169 2026-10-17, จาก code review PR #666):** แถว key เก็บ `booking_id` ตั้งแต่ตอน insert ดังนั้น request ที่เจอแถว `in_progress` อายุ > 60 วินาที (รอบแรกอาจถูก kill ก่อน release/complete) ตัดสินจากแถว `external_bookings` ที่มี `booking_id` นั้น:

- **committed ครบ `group_size`** → **201** body เดิม (`booking_id` เดิม, ไม่สร้างแถวใหม่) และ mark key เป็น `completed`
- **ไม่มีแถว `committed: true` เลย** หรือ **committed บางส่วนแต่ไม่เหลือแถว `committed: false`** → **claim** (ลำดับด้านล่าง). ได้สิทธิ์ → คำขอนี้ทำเป็นคำขอใหม่ (`booking_id` ใหม่, insert key ใหม่); ไม่ได้สิทธิ์ → **409** `idempotency_in_progress`
  - **claim:** (1) **lease** — `update` ด้วย `_id` + `status: in_progress` + `created_at` เดิม ตั้ง `created_at` = ตอนนี้ (guard ด้วยค่าเดิม → คำขอที่แข่งกันได้สิทธิ์เพียงคำขอเดียว; คำขออื่นเห็นแถวอายุน้อยและ fence ของรอบเดิมไม่ผ่านอีก) · (2) ลบแถว `committed: false` ของ `booking_id` เดิม (ต้องสำเร็จก่อนนับ ถ้าไม่สำเร็จ → 409) · (3) นับแถว `committed: true` ของ `booking_id` เดิมอีกครั้ง:
    - ครบ `group_size` (flip ที่ค้างจบก่อน lease) → mark key `completed` → **201** booking เดิม
    - ไม่มีเลย → ลบแถว key ด้วย `_id` + `status: in_progress` + `created_at` ที่ lease ตั้งไว้ (`deleted_count = 1` ได้เพียงครั้งเดียว) → คำขอนี้ทำเป็นคำขอใหม่
    - บางส่วน (flip แข่งกับ lease) → ลบแถว `state: pending` ที่เหลือของ `booking_id` (เทียบเท่า phase 2 ของ sweeper ไม่ให้ PII ค้าง) → **409** `idempotency_in_progress`; แถว key คงอยู่ที่ `in_progress` และรอบ retry ถัดไป (อายุ > 60 วินาทีหลัง lease) เข้าเงื่อนไข "ไม่มีแถว committed" · ถ้าลบไม่สำเร็จ (retry ครบแล้ว) ก็ตอบ 409 เหมือนกัน กลุ่มค้างแบบ committed บางส่วนที่ไม่มีแถว staged ซึ่ง sweeper ไม่กวาด → retry ถัดไป (อายุ > 60 วินาที) claim อีกครั้งและลองลบใหม่
  - `created_at` ของแถว key ถูกตั้งใหม่ทุกครั้งที่ claim สำเร็จ (lease) — TTL 24 ชม. นับจากค่านี้
- **fence ก่อน commit (ทุกรอบที่ key ถูกสร้าง):** หลัง insert แถว staged และก่อน flip `committed` ตรวจว่าแถว key ยังเป็นของรอบนี้ (`_id` + `status: in_progress` + `created_at` ที่รอบนี้ตั้งไว้); ถ้าถูก claim แล้ว (lease เปลี่ยน `created_at` หรือแถวถูกลบ) → ลบแถว staged ของรอบนี้ ตอบ **409** `idempotency_in_progress` และไม่ commit · ถ้า flip มาถึงหลัง claim ลบแถว staged ไปแล้ว flip จะ match น้อยกว่า `group_size` → shortfall → **500** `internal_error` ตามกติกาเดิม (ไม่มีแถวที่ commit)
- **committed บางส่วน และยังมีแถว `committed: false`** → **409** `idempotency_in_progress` และคำขอนี้ไม่แก้ไขแถวใด ๆ · worker sweeper (`sweep_stale_staged`, FR-33) กวาดกลุ่มนี้เมื่อแถว staged อายุเกิน 60 วินาที: phase 1 ลบแถว `committed: false`, phase 2 ลบแถว `state: pending` ที่เหลือของ `booking_id` (รวมแถว `committed: true`) → หลังกวาด กลุ่มไม่มีแถว committed แล้ว รอบ retry ถัดไปจึงเข้า claim ได้ (ไม่ใช่ 409 จนหมด TTL)
- อายุ ≤ 60 วินาที → 409 `idempotency_in_progress` ไม่แตะข้อมูล

---

### 9.9 `m5_transfers` (MongoDB) — **ใหม่ (draft CR referral-m5)**

ใบส่งต่อที่ระบบนี้ส่งเข้า M5 (TRF-002) หนึ่งแถวต่อชุด FastAPI เป็นเจ้าของ (upsert ตอนส่งสำเร็จ, refresh ทุกครั้งที่ sync) · worker apply แถวที่ `rev > applied_rev` ลง referral ใน `central_ops` แล้ว compare-and-set `applied_rev` · Beanie `tent_model.m5_transfer`, ไม่มี `schema_v` · **ไม่มีเลขบัตรเต็ม ชื่อ หรืออาการ** · ผู้เขียนหลายราย: ใช้ `$set` / `$inc` เท่านั้น ห้าม `save()`/replace

| Field                  | ชนิด                                              | req | หมายเหตุ |
| ---------------------- | ------------------------------------------------- | --- | -------- |
| `_id`                  | str                                               | req | `external_ref` = `TENT-{shelter_code}-{batch_id}` (idempotency key ของ M5) |
| `batch_id`             | ulid                                              | req | ตั้งตอน insert เท่านั้น |
| `shelter_code`         | str                                               | req | ศูนย์ต้นทาง |
| `referral_ids`         | [str]                                             | req | referral ในชุด ตามลำดับ `patients[]` ที่ส่ง |
| `code`                 | str                                               | req | เลขใบ M5 `TRF-YYYYMMDD-NNNN` (unique) |
| `status`               | enum(`awaiting_review`,`pending`,`rejected`,`in_transit`,`arrived`,`cancelled`) | req | สถานะล่าสุดจาก M5 |
| `destination` / `original_destination` | {`facility_id`, `name`}\|null    | opt | `original_destination` มีค่าเมื่อ สธ. เปลี่ยนโรงพยาบาล |
| `review`               | {`note`, `by`, `at`}\|null                         | opt | ผลพิจารณาของ สธ. |
| `activity`             | [{`action`, `by`, `at`, `note`}]                  | opt | ประวัติของใบจาก M5 |
| `patients`             | [{`referral_id`, `acuity`, `national_id_masked`}] | opt | เลขบัตรแบบปิดบังตามที่ M5 ส่งกลับเท่านั้น |
| `rev`                  | int                                               | req | `$inc` ทุกครั้งที่ snapshot เปลี่ยน |
| `applied_rev`          | int                                               | req | worker ตั้ง (CAS) หลัง apply สำเร็จ |
| `fetched_at` / `created_at` / `updated_at` | ts                    | req | — |

**Index:** `code` unique · `status` · `batch_id`

### 9.10 `m5_outbound_logs` (MongoDB) — **ใหม่ (draft CR referral-m5, PDPA D1)**

หนึ่งแถวต่อการเรียก M5 ทุกครั้ง (AUTH-001, TRF-001 … TRF-006) · **ไม่เก็บ payload และ PII** · Beanie `tent_model.m5_outbound_log`

| Field           | ชนิด      | req | หมายเหตุ |
| --------------- | --------- | --- | -------- |
| `_id`           | ulid      | req | — |
| `endpoint`      | str       | req | รหัส API ตามคู่มือ M5 |
| `method`        | str       | req | — |
| `external_ref` / `code` | str\|null | opt | ใบที่เกี่ยวข้อง |
| `patient_count` | int\|null | opt | เฉพาะ TRF-002 |
| `http_status`   | int\|null | opt | null = timeout / network |
| `error`         | str\|null | opt | `code` / `error` ของ M5 หรือ `timeout` / `network` |
| `actor`         | str\|null | opt | ผู้ใช้ที่สั่ง หรือ `m5:sync` |
| `duration_ms`   | int       | req | — |
| `at`            | ts        | req | — |

**Index:** `at` · `external_ref`

### 9.11 `m6_withdrawals` (MongoDB) — **ใหม่ (draft CR central-warehouse-m6)**

ใบเบิกที่ศูนย์ส่งเข้าคลังกลาง M6 (RES-005) หนึ่งแถวต่อใบเบิก · **source of truth ของใบเบิก** (ไม่มี doc ใน CouchDB) · FastAPI insert ตอนส่งสำเร็จ แล้ว refresh จาก RES-006 ทุกครั้งที่ sync / เปิดดูรายใบ · worker apply แถวที่ `rev > applied_rev` (สร้าง donation `m6` เมื่อ `in_transit` / `received`, คัดผลยืนยันลง `donation.external`) แล้ว compare-and-set `applied_rev` · หลาย writer ใช้แถวเดียวกัน → เขียนด้วย `$set` รายฟิลด์ + `$inc rev` เท่านั้น ห้าม `save()` · Beanie `tent_model.m6_withdrawal`

| Field | ชนิด | req | หมายเหตุ |
| ----- | ---- | --- | -------- |
| `_id` | str | req | `external_ref` = `TENT-{shelter_code}-{ulid}` (idempotency key ของ M6) |
| `shelter_code` | str | req | ศูนย์ที่ขอ · ทุก endpoint กรองด้วยค่านี้ ศูนย์อื่นมองไม่เห็น |
| `request_code` | str | req | เลขใบเบิกของ M6 (unique) |
| `status` | enum(`pending`,`approved`,`partially_approved`,`in_transit`,`issued`,`received`,`rejected`,`cancelled`) | req | สถานะล่าสุดจาก M6 · ยังเปิด (sync poll ต่อ) = `pending`, `approved`, `partially_approved`, `in_transit` |
| `source_warehouse_code` / `source_warehouse_name` | str / str\|null | req / opt | คลังต้นทาง |
| `lines` | [{`item_code`, `name`, `unit`, `type_code`?, `qty`:int, `qty_fulfilled`:int\|null}] | req | `name` / `unit` / `type_code` เก็บจากตอนขอเบิก (RES-006 ไม่ส่งมา) ไม่ถูกเขียนทับ · sync รวม `qty_fulfilled` ตาม `item_code` · qty จาก M6 ที่เป็น float (`469.0`) แปลงเป็นจำนวนเต็ม |
| `reason` | str | req | เหตุผลการเบิก |
| `requested_by` | {`name`, `username`?} | req | ผู้ใช้ที่ส่ง (ชื่อแสดงจากโปรไฟล์) |
| `contact_role` / `contact_phone` | str\|null | opt | ผู้ติดต่อที่กรอกในตะกร้า |
| `submitted_at` / `approved_at` / `completed_at` | ts\|null | opt | เวลาตามที่ M6 รายงาน (RES-006) |
| `cancelled_at` / `cancelled_by` / `cancel_reason` | ts / {`name`, `username`?} / str (\|null) | opt | เขียนเมื่อยกเลิกผ่านระบบนี้ (RES-008) |
| `donation_id` | str\|null | opt | `donation:m6-{request_code}` หลัง worker สร้าง donation |
| `confirmed_at` / `confirm_error` | ts / str (\|null) | opt | ผลยืนยันรับกลับ M6 (RES-007) · worker คัดลง `donation.external` |
| `rev` | int | req | `$inc` ทุกครั้งที่ snapshot เปลี่ยน |
| `applied_rev` | int | req | worker ตั้ง (CAS) หลัง apply สำเร็จ |
| `fetched_at` / `created_at` / `updated_at` | ts | req | — |

**Index:** `request_code` unique · `(shelter_code, created_at desc)` · `status`

### 9.12 `m6_confirm_outbox` (MongoDB) — **ใหม่ (draft CR central-warehouse-m6)**

คิวยืนยันรับของกลับ M6 (RES-007) · worker insert หนึ่งแถวเมื่อ donation `m6` ของใบเบิกเป็น `received` และใบเบิกยังไม่มี `confirmed_at` · FastAPI `/v1/integrations/m6/sync` ส่งแถวที่ถึงเวลา และ retry แบบ backoff (30 วินาที × 2ⁿ สูงสุด 1 ชั่วโมง) จนตั้ง `done_at` · `request_not_in_transit` จาก M6 ถือว่าสำเร็จถ้า RES-006 ตอบ `received` · Beanie `tent_model.m6_confirm_outbox`

| Field | ชนิด | req | หมายเหตุ |
| ----- | ---- | --- | -------- |
| `_id` | str | req | `request_code` → เขียนครั้งเดียวต่อใบเบิก |
| `external_ref` / `shelter_code` / `donation_id` | str | req | — |
| `received_by` | [{`name`, `username`?}] | req | ผู้รับคนสุดท้าย (login) · ไม่พบ → `[{name: "ศูนย์ {shelter_code}"}]` |
| `note` | str | req | สรุปรายการที่ขาด / ไม่รับ · "รับครบ" · "ไม่ได้รับของ" (D20) |
| `attempts` | int | req | จำนวนครั้งที่ล้ม |
| `last_error` | str\|null | opt | code ของ M6 หรือ `M6_UNAVAILABLE` / `M6_CREDENTIAL_INVALID` / `M6_NOT_CONFIGURED` |
| `next_attempt_at` | ts\|null | opt | null = ส่งได้ทันที |
| `done_at` | ts\|null | opt | ตั้งเมื่อ M6 รับการยืนยันแล้ว |
| `created_at` | ts | req | — |

**Index:** `(done_at, next_attempt_at)`

### 9.13 `m6_outbound_logs` (MongoDB) — **ใหม่ (draft CR central-warehouse-m6)**

หนึ่งแถวต่อการเรียก M6 ทุกครั้ง (AUTH-001, AUTH-002, RES-001 … RES-008) · **ไม่เก็บ payload** · Beanie `tent_model.m6_outbound_log`

| Field | ชนิด | req | หมายเหตุ |
| ----- | ---- | --- | -------- |
| `_id` | ulid | req | — |
| `endpoint` | str | req | รหัส API ตามคู่มือ M6 |
| `method` | str | req | — |
| `external_ref` / `request_code` | str\|null | opt | ใบเบิกที่เกี่ยวข้อง |
| `line_count` | int\|null | opt | เฉพาะ RES-005 |
| `http_status` | int\|null | opt | null = timeout / network |
| `error` | str\|null | opt | `detail` / `error` / `code` ของ M6 หรือ `timeout` / `network` |
| `actor` | str\|null | opt | ผู้ใช้ที่สั่ง หรือ `m6:sync` |
| `duration_ms` | int | req | — |
| `at` | ts | req | — |

**Index:** `at` · `request_code`

## 10. Station print server — DB `printing_devices` + `printing_{shelter_code}` ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md))

> **สรุป:** staff สั่งพิมพ์ label QR 80×60 mm ไปเครื่องพิมพ์ที่ต่อ Raspberry Pi · เครื่องอยู่ DB `printing_devices`
> (ทั้งระบบ, `printing_service` เท่านั้น) · คิวงานอยู่ DB `printing_{shelter_code}` (ต่อศูนย์, staff ของศูนย์เขียนได้ภายใต้ VDU) ·
> ทุก type เป็น doc type ใหม่ `schema_v 1` — ไม่ bump type อื่น · endpoint ดู [api-contract §2.9](./api-contract.md) ·
> topology / retention ดู [data-model §1, §6, §7](./data-model.md)

- **อยู่บน central เท่านั้น:** ไม่ replicate ลง edge / device และ worker ไม่ sync เข้า MongoDB (CR-222 FR-1).
- **ชื่อ DB:** `printing_` + `shelter_code` ตัวเล็ก (แบบเดียวกับ `shelter_{shelter_code}`) · `shelter_code` ต้องผ่าน `^[A-Z0-9]+$`
  และชื่อที่ได้ต้องไม่ชน `printing_devices` — ไม่ผ่าน → ไม่สร้าง DB (`printingDbName`).
- **credential:** server ใช้ CouchDB user `printing_service` (§6) กับงานของ Pi, housekeeping, จัดการเครื่อง และรายการเครื่องของ tablet ·
  งานที่ staff สั่ง (สร้างงาน, ดูสถานะ, test-print) อ่าน/เขียนด้วย `AuthSession` ของผู้เรียก · server admin ใช้เฉพาะตอน provision / ลบ DB (§10.5).
- **Envelope:** ทุก type มี `_id` / `type` / `schema_v` ตาม §0; ข้อยกเว้นราย type ระบุในแต่ละหัวข้อ.

### 10.1 `print_device` — `print_device:{device_id}` · **schema_v 1** (DB `printing_devices`)

ทะเบียนเครื่องพิมพ์ (Pi + CUPS) หนึ่ง doc ต่อเครื่อง · `_id` deterministic (ข้อยกเว้นจาก ULID) และใช้เป็น `printer_id` ของงาน (§10.4).

| Field             | ชนิด                                          | req | หมายเหตุ                                                                                                                                                                                         |
| ----------------- | --------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `device_id`       | str                                           | req | `^[a-z0-9][a-z0-9-]{2,62}$` · unique (เป็นส่วนของ `_id`) · Pi ส่งมาใน header `x-device-id`                                                                                                       |
| `name`            | str                                           | req | ชื่อเรียกเครื่อง trim แล้ว 1–80 ตัว                                                                                                                                                              |
| `shelter_code`    | str                                           | req | ศูนย์ของเครื่อง (ตัวใหญ่) — งานของเครื่องอยู่ใน `printing_{shelter_code}`                                                                                                                         |
| `station`         | str\|null                                     | req | จุดบริการ · ว่าง = `null`                                                                                                                                                                        |
| `secret_hash`     | str                                           | req | SHA-256 hex ของ device secret (`sk_print_` + 64 hex) · เทียบด้วย `timingSafeEqual` ผ่าน `$lib/server/device-auth/`                                                                                |
| `secret_prefix`   | str                                           | req | 16 ตัวแรกของ secret สำหรับแสดงใน back-office                                                                                                                                                     |
| `status`          | enum(`active`,`inactive`)                     | req | สร้างใหม่ = `active` · `inactive` → auth ไม่ผ่าน (`401 DEVICE_AUTH_FAILED`) และงานค้างเป็น `failed (printer_inactive)`                                                                            |
| `last_seen_at`    | ts\|null                                      | sys | heartbeat ล่าสุดตามนาฬิกา server · สร้างใหม่ = `null`                                                                                                                                             |
| `queue_state`     | enum(`ready`,`disabled`,`missing`,`unknown`)  | sys | สถานะคิว CUPS ที่ Pi รายงาน · ค่านอก enum เก็บเป็น `unknown` · สร้างใหม่ = `unknown`                                                                                                              |
| `agent_version`   | str\|null                                     | sys | version ของ agent ที่ส่งมากับ `hello` · ≤ 64 ตัว                                                                                                                                                 |
| `local_ips`       | [str]                                         | sys | LAN IPv4 / IPv6 ที่ Pi รายงาน — เก็บเฉพาะ IP ที่ถูกต้อง ≤ 8 ค่า · ไม่มี field = ยังไม่เคยรายงาน                                                                                                       |
| `created_at`      | ts                                            | req | —                                                                                                                                                                                                |
| `updated_at`      | ts                                            | req | เปลี่ยนเมื่อแก้จาก back-office (heartbeat ไม่แตะ)                                                                                                                                                |
| `created_by`      | str                                           | req | `_users` name ของผู้สร้าง                                                                                                                                                                        |

- **ห้าม** เก็บ secret ตัวจริงในที่ใดเลย — secret แสดงครั้งเดียวตอนสร้าง / rotate (FR-6).
- **"online"** (คำนวณ ไม่เก็บ) = `status = active` + `queue_state = ready` + `last_seen_at` ห่างจากนาฬิกา server ≤ 90 วิ (FR-30).
- **heartbeat** เขียนเฉพาะ `last_seen_at` / `queue_state` / `agent_version` / `local_ips` อย่างมากครั้งละ 20 วิ เว้นแต่ค่าเปลี่ยน
  (`hello` เขียนเสมอ) · ชน `_rev` → ทิ้ง · ไม่แตะ `printing_{code}` (FR-24, FR-50).
- **แก้จาก back-office** แบบ read-modify-write retry ≤ 4 ครั้งเมื่อชน `_rev` โดยคง field heartbeat ล่าสุด (FR-34).
- **ปิดเครื่อง / ลบเครื่อง:** เขียน `inactive` ก่อน แล้ว fail งาน `pending` / `printing` เป็น `printer_inactive` · ลบ → fail งานเป็น
  `printer_deleted` ก่อน แล้วจึงลบ doc (FR-15).

### 10.2 `printing_db` — `printing_db:{SHELTER_CODE}` · **schema_v 1** (DB `printing_devices`)

registry ของ DB `printing_{code}` ที่ provision แล้ว — housekeeping วนตาม doc เหล่านี้ (ครบทุก DB แม้เครื่องของศูนย์ถูกลบหมดแล้ว).
เขียนครั้งเดียวตอน provision `printing_{code}` (server admin, §10.5) · ลบในขั้นที่ 3 ของการปิดศูนย์.
**Envelope:** ไม่มี `created_by` / `updated_at` (ข้อยกเว้นจาก §0).

| Field          | ชนิด            | req | หมายเหตุ                                         |
| -------------- | --------------- | --- | ------------------------------------------------ |
| `_id`          | str             | req | `printing_db:` + `shelter_code` ตัวใหญ่          |
| `type`         | `"printing_db"` | req | —                                                |
| `schema_v`     | int             | req | `1`                                              |
| `shelter_code` | str             | req | ตัวใหญ่ · ตรงกับชื่อ DB `printing_{code}`         |
| `created_at`   | ts              | req | เวลาที่ provision ครั้งแรก (มีอยู่แล้ว → ไม่เขียนทับ) |

### 10.3 `print_housekeeping` — `print_housekeeping` (singleton) · **schema_v 1** (DB `printing_devices`)

สถานะการรัน housekeeping ล่าสุด เก็บใน DB (ไม่ใช่ memory) เพราะแต่ละรอบอาจถูกเรียกโดยคนละ process (FR-17a).
เขียนทับทุกรอบด้วย `printing_service` (ชน `_rev` → อ่าน `_rev` ใหม่ 1 ครั้ง).
**Envelope:** ไม่มี `shelter_code` / `created_at` / `created_by` (ข้อยกเว้นจาก §0) · `_id` คงที่.

| Field               | ชนิด                   | req | หมายเหตุ                                                                                           |
| ------------------- | ---------------------- | --- | -------------------------------------------------------------------------------------------------- |
| `_id`               | str                    | req | `print_housekeeping`                                                                               |
| `type`              | `"print_housekeeping"` | req | —                                                                                                  |
| `schema_v`          | int                    | req | `1`                                                                                                |
| `last_run_at`       | ts\|null               | req | เวลาที่รอบล่าสุดจบ                                                                                 |
| `last_retention_at` | ts\|null               | req | เวลาที่ retention (ลบงานเก่า + `_compact`) รันล่าสุด · รอบถัดไปรัน retention เมื่อห่าง ≥ 1 ชม.          |
| `last_error`        | str\|null              | req | ข้อความ error ของรอบล่าสุด ต่อกันด้วย `; ` ตัดที่ 500 ตัว · ไม่มี error = `null` · ไม่มี secret / ข้อมูลบุคคล |

### 10.4 `print_job` — `print_job:{ulid}` · **schema_v 1** · state machine (DB `printing_{shelter_code}`)

งานพิมพ์หนึ่งงาน = label 1–20 รูปไปเครื่องเดียว. staff สร้าง (ผ่าน BFF หรือเขียนตรงผ่าน `/couch` — VDU บังคับรูปแบบ, §10.5) ·
`printing_service` เปลี่ยนสถานะ. **Envelope:** ไม่มี `updated_at` (ข้อยกเว้นจาก §0).

| Field          | ชนิด                                                    | req | หมายเหตุ                                                                                                                                         |
| -------------- | ------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `shelter_code` | str                                                     | req | ต้องตรงกับชื่อ DB (เทียบแบบไม่สนตัวพิมพ์) · BFF เขียน `shelter_code` ของเครื่อง                                                                     |
| `printer_id`   | str                                                     | req | `print_device:{device_id}` (§10.1) ของศูนย์เดียวกัน                                                                                               |
| `status`       | enum(`pending`,`printing`,`printed`,`failed`,`expired`) | req | สร้าง = `pending` · ดู state machine ด้านล่าง                                                                                                     |
| `label_count`  | int                                                     | req | 1–20 · เท่ากับจำนวน `_attachments` ตอนสร้าง                                                                                                        |
| `source`       | enum(`walk_in`,`evacuee_qr`,`test`)                     | req | ที่มาของงาน → กำหนด role ที่สั่งพิมพ์ได้ (FR-29a) · `test` มาจาก back-office test-print เท่านั้น                                                       |
| `created_at`   | ts                                                      | req | นาฬิกา server (BFF) · ตอน claim ไม่เชื่อค่านี้ถ้าอยู่ในอนาคตเกิน 5 วิ                                                                                   |
| `created_by`   | str                                                     | req | ต้องเท่ากับ `userCtx.name` ของผู้เขียน                                                                                                            |
| `expires_at`   | ts                                                      | req | `created_at + 120 วิ` (`JOB_TTL_SEC`) · ตอน claim / sweep ใช้ `min(expires_at, created_at + 120 วิ)`                                               |
| `claimed_at`   | ts\|null                                                | sys | เวลาที่ Pi claim · สร้าง = `null`                                                                                                                 |
| `lease_until`  | ts\|null                                                | sys | `claimed_at + lease_sec` โดย `lease_sec = 90 + 5 × label_count` · สร้าง = `null`                                                                  |
| `finished_at`  | ts\|null                                                | sys | ตั้งในทุก write ที่ไปสถานะ terminal · สร้าง = `null`                                                                                               |
| `printed`      | int                                                     | sys | จำนวน label ที่ CUPS รายงาน `completed` · สร้าง = `0`                                                                                              |
| `error_code`   | str\|null                                               | sys | ฝั่ง agent: `printer_timeout` · `queue_disabled` · `lp_failed` — ฝั่ง server: `agent_restart` · `lease_expired` · `printer_inactive` · `printer_deleted` · `invalid_label` · ไม่มี error = `null` |
| `_attachments` | {`label-NNN.png`: attachment}                           | req | รูป label (`image/png`) ชื่อ `label-000.png` … ต่อเนื่อง · มี**เฉพาะ**ระหว่าง `pending` / `printing` — write ที่ไป terminal ต้องไม่มี `_attachments`        |

**รูป label (ตรวจที่ BFF ตอนสร้าง และตรวจซ้ำตอน claim):** PNG magic bytes · ≤ 64 KB ต่อรูป · รวม ≤ 1 MB ต่องาน · IHDR
width × height = `kioskLabelDots()` = **639 × 479** · (bit depth, color type) ∈ {(8,6), (8,2), (8,0), (1,0)} (FR-29).

**State machine (FR-8, FR-9):**

| จาก        | ไป         | เมื่อ / โดย                                                                                                     |
| ---------- | ---------- | -------------------------------------------------------------------------------------------------------------- |
| —          | `pending`  | staff สร้าง (cookie ของตัวเอง)                                                                                  |
| `pending`  | `printing` | Pi claim (`printing_service`) — ตั้ง `claimed_at`, `lease_until`; ชน `_rev` → ข้ามไปงานถัดไป                      |
| `pending`  | `expired`  | หมดอายุตาม `min(expires_at, created_at + 120 วิ)` หรือ `created_at` อยู่ในอนาคตเกิน 5 วิ (ตอน claim หรือ sweep)       |
| `pending`  | `failed`   | label ไม่ผ่านตอน claim (`invalid_label`) · ปิดเครื่อง (`printer_inactive`) · ลบเครื่อง (`printer_deleted`)        |
| `printing` | `printed`  | Pi รายงานผลโดยไม่มี `error_code`                                                                                |
| `printing` | `failed`   | Pi รายงาน `error_code` · Pi เรียก `hello` ใหม่ (`agent_restart`) · เลย `lease_until` (`lease_expired`) · ปิด / ลบเครื่อง |

`printed` / `failed` / `expired` เป็น terminal — ไม่ย้อนกลับ · ทุกการตัดสินเรื่องเวลาใช้นาฬิกา server (FR-16).

**Retention:** งาน terminal ที่ `finished_at` เก่ากว่า 7 วัน ถูกลบ (`_deleted`) แล้ว `_compact` — ดู §10.5 และ data-model §7.

### 10.5 `_security` / `_revs_limit` / VDU / index / provisioning

**`_security` และ `_revs_limit` (FR-2, FR-3):**

| DB                 | `admins`                         | `members`                                                                 | `_revs_limit` |
| ------------------ | -------------------------------- | ------------------------------------------------------------------------- | ------------- |
| `printing_devices` | `names: ["printing_service"]`    | `names: ["printing_service"]` — browser / staff อ่านเขียนไม่ได้             | 10            |
| `printing_{code}`  | `names: ["printing_service"]`    | `names: ["printing_service"]`, `roles: ["shelter:{CODE}", "system_admin"]` | 100           |

`{CODE}` = `shelter_code` ตัวใหญ่ · staff ที่มี `shelter:{CODE}` อ่านงานทุกงานของศูนย์ (รวมรูป label ระหว่าง `pending` / `printing`) ได้ผ่าน `/couch`
— CouchDB กันการอ่านระดับ doc ไม่ได้ (FR-31, ความเสี่ยงที่ยอมรับใน CR-222).

**VDU — `_design/print_access` ใน `printing_{code}` (FR-51):** source เดียวทุกศูนย์ (หา `{CODE}` จาก `userCtx.db`) · ตาราง role สร้างจาก
`PRINT_SOURCE_CAPABILITIES` ชุดเดียวกับที่ BFF ใช้ · ES5.

- `_admin` → ผ่านทุกกรณี · ผู้อื่นแก้ `_design/*` ไม่ได้
- `userCtx.name == "printing_service"`:
  - สร้าง doc ใหม่ไม่ได้ · แก้ได้เฉพาะ `print_job` ที่มีอยู่
  - `created_by`, `shelter_code`, `printer_id`, `source`, `label_count`, `created_at`, `expires_at` ห้ามเปลี่ยน
  - `status` เปลี่ยนตาม state machine §10.4 เท่านั้น (`pending` → `printing` | `expired` | `failed` · `printing` → `printed` | `failed`)
  - write ไป terminal ต้องมี `finished_at` และไม่มี `_attachments`
  - ลบ (`_deleted`) ได้เฉพาะงานที่ `oldDoc.status` เป็น terminal (retention)
- ผู้ใช้อื่น (staff / SA):
  - สร้าง doc ใหม่เท่านั้น — มี `oldDoc` หรือ `_deleted` → reject (กันการแก้ / ลบ / เพิ่ม attachment ทีหลัง)
  - `_id` ขึ้นต้น `print_job:` · `type = print_job` · `schema_v = 1` · `status = pending` · `created_by == userCtx.name`
  - `shelter_code` ตรงกับชื่อ DB
  - `userCtx.roles` มี `system_admin` หรือมีทั้ง `shelter:{CODE}` และ role ตาม `source`: `walk_in` / `evacuee_qr` → `{CODE}:registration_staff`
    หรือ `{CODE}:shelter_manager` · `test` → `{CODE}:shelter_manager` · `source` อื่น → reject · role แบบ flat ไม่มี prefix ศูนย์ไม่นับ
  - `printer_id` ขึ้นต้น `print_device:` · `label_count` เป็นจำนวนเต็ม 1–20
  - `_attachments` มีจำนวนเท่ากับ `label_count` ชื่อ `label-000.png` … ต่อเนื่อง · `content_type = image/png` · `length` ≤ 65536 byte
    ต่อรูป (ไม่มี `length` → reject) · ไม่ตั้ง `max_attachment_size` ระดับ server
- VDU **ตรวจไม่ได้**: byte / IHDR ของ PNG, เครื่องมีอยู่และ online, เวลาจริง → server ตรวจซ้ำตอน claim ด้วย `printing_service` + นาฬิกา server
  (FR-12a): หมดเวลา → `expired` · จำนวนรูป ≠ `label_count` หรือรูปไม่ผ่านเกณฑ์ §10.4 หรือ `printer_id` / `shelter_code` ไม่ตรงเครื่องที่ poll →
  `failed (invalid_label)` ไม่ส่งรูปให้ Pi
- `printing_devices` ไม่มี VDU (เข้าถึงได้แค่ `printing_service`)

**Mango index (json):**

| DB                 | ชื่อ index                          | fields                                 | ใช้กับ                                      |
| ------------------ | ----------------------------------- | -------------------------------------- | ------------------------------------------- |
| `printing_devices` | `print-device-shelter`              | `type`, `shelter_code`                 | รายการเครื่องต่อศูนย์ / ตาม scope           |
| `printing_devices` | `print-doc-type`                    | `type`                                 | —                                           |
| `printing_{code}`  | `print-job-printer-status-created`  | `printer_id`, `status`, `created_at`   | claim งาน `pending` เก่าสุด · `hello` · ปิดเครื่อง |
| `printing_{code}`  | `print-job-printer-created`         | `printer_id`, `created_at`             | งานล่าสุดของเครื่อง (back-office)            |
| `printing_{code}`  | `print-job-status-finished`         | `status`, `finished_at`                | retention                                   |
| `printing_{code}`  | `print-job-status-lease`            | `status`, `lease_until`                | sweep `printing` ที่เลย lease               |
| `printing_{code}`  | `print-job-status-expires`          | `status`, `expires_at`                 | sweep `pending` ที่หมดอายุ                  |

registry `printing_db:*` อ่านด้วย `_all_docs` ช่วง key `printing_db:` (ไม่ใช้ index).

**Provisioning (FR-4) — server admin เฉพาะ module `printing-provision.ts` (idempotent):**

- `printing_devices` + `_security` + `_revs_limit` + index — ครั้งแรกที่ route ใด ๆ ของ printer ใช้ DB
- `printing_{code}` + `_security` + `_revs_limit` + `_design/print_access` (เขียนใหม่เมื่อ source เปลี่ยน) + index → แล้วเขียน `printing_db:{CODE}` —
  ตอนสร้างเครื่องแรกของศูนย์ (lazy) · housekeeping ไม่สร้าง DB
- **ปิดศูนย์** (`closed` หรือ `cancelled`, O-11) ทันทีไม่รอ DB ว่าง ตามลำดับ: (1) เครื่องทุกเครื่องของศูนย์เป็น `inactive` (งานค้าง → `failed (printer_inactive)`)
  → (2) ลบ `printing_{code}` → (3) ลบ `printing_db:{CODE}` · รันซ้ำได้ · ระหว่างยังไม่มี flow ปิดศูนย์ในระบบ ops รัน `frontend/scripts/close-shelter-printing.ts`
  (dry-run เป็นค่าเริ่มต้น)

**Migration:** doc type ใหม่ทั้งหมด `schema_v 1` — ไม่มี backfill · server ที่เคยรัน build ก่อนหน้า (DB `printing` เดียว) ลบ DB `printing` ด้วยมือ
แล้วสร้างเครื่องใหม่ใน back-office (secret ใหม่) — ไม่มี script migration.

---

## 11. DB `audit_log` — audit log กลาง (central เท่านั้น · [CR-259](../changes/01-core/CR-259-audit-log.md))

> DB กลางเก็บ event "ใคร / เมื่อไร / ทำอะไร / เปลี่ยนอะไร" ของการเขียนที่ผ่าน BFF + สำเนาของ doc `audit` (§2.12) จากทุกศูนย์ที่ worker tail.
> สร้างด้วย `pnpm sync:central` · **ไม่** replicate ไป device หรือ edge · ไม่มี `audit_log` บน edge (ช่วงโหมด edge ไม่มี event) ·
> `_security` ไม่มี member role นอกจาก `_admin` — browser อ่าน/เขียนตรงผ่าน `/couch` ไม่ได้ · อ่านผ่าน `GET /api/back-office/audit-log` เท่านั้น ·
> เก็บถาวร ไม่มี TTL ไม่มี job ลบ · ขอบเขตปัจจุบัน = เฟส A+B ของ EPIC #1357 (เฟส C: ข้อมูลที่ browser เขียนตรง แยก CR)

> **CR-260 (เฟส C):** worker สร้าง event จาก `_changes` ของ `shelter_{code}` และ `catalog` (`source: worker_diff`, เปิดด้วย `AUDIT_DIFF_ENABLED`) สำหรับ type ใน `AUDITED_TYPES` ([CR-260](../changes/01-core/CR-260-audit-log-phase-c.md) §Change) · ไม่สร้าง event ย้อนหลังตอน bootstrap · append-only types และ doc ประสานงานไม่มี event

> **CR-277:** event ของศูนย์เพิ่ม `shelter.soft_deleted` (`action = delete`) และ `shelter.restored` (`action = other`) — `entity.type = shelter`, `shelter_code` = รหัสศูนย์, actor = SA ผู้ทำ ([CR-277](../changes/01-core/CR-277-shelter-soft-delete.md) FR-18; `shelter.hard_deleted` มากับการลบถาวร)

### 11.1 `audit_event` — `audit_event:{ulid}` · **append-only** · schema_v 1

| Field | ชนิด | req | หมายเหตุ |
| --- | --- | --- | --- |
| `_id` | str | sys | `audit_event:{ulid}` · สำเนาจาก doc `audit` ใช้ ULID เดียวกับต้นทาง (คัดลอกซ้ำได้ผลเดิม · 409 = มีแล้ว) · `source = worker_diff` ใช้ `audit_event:rev:` + sha256 ของ `{db}`, `{doc_id}`, `{rev}` คั่นด้วย pipe (replay ไม่ซ้ำ) |
| `type` / `schema_v` | `audit_event` / `1` | req | — |
| `occurred_at` | ts | req | เวลาที่เกิดการเปลี่ยน · สำเนา = `occurred_at` ของต้นทาง |
| `created_at` / `updated_at` | ts | req | เวลาที่เขียน event · เท่ากันเสมอ |
| `created_by` | str | req | = `actor.name` |
| `actor` | {`name`:str, `kind`:enum(`user`,`system`,`worker`,`unknown`)} | req | `user` = จาก session (import ใช้ `imported_by`) · `system` = seed / script · `worker` = สำเนาที่ต้นทางเขียนโดย worker · `unknown` = doc ไม่มี `updated_by` — `worker_diff` ไม่ใช้ `created_by` (CR-260 FR-C16) |
| `action` | enum(`create`,`update`,`delete`,`status_change`,`other`) | req | หมวดสำหรับกรอง · สำเนาจาก doc `audit` = `other` · `worker_diff`: rev 1 = `create`, `_deleted` = `delete`, `status` / `operation_status` / `deactivated` / `active` เปลี่ยน = `status_change`, นอกนั้น `update` |
| `event` | str | req | `{entity_type}.{verb}` (snake_case) เช่น `shelter.updated`, `user.roles_changed` · สำเนา = `audit.{action}` หรือ `reason` เมื่อ `action = other` (เช่น `role_grant.issued`) · ชุดค่าอยู่ใน const ของ `lib/server/audit-log.ts` จุดเดียว |
| `entity` | {`type`:str, `id`:str, `label`:str\|null} | req | `type` ∈ `shelter`, `user`, `master_data`, `api_key`, `thirdparty_client` หรือ `target_type` ของสำเนา · `label` = ชื่อที่อ่านได้ ณ เวลาเกิด |
| `shelter_code` | str\|null | req | รหัสศูนย์ของ entity · ผู้ใช้ = ศูนย์ของ role ที่เปลี่ยน (หนึ่ง event ต่อศูนย์) หรือ `null` · master data global, API key, third-party client = `null` |
| `changes` | [{`field`:str, `from`?:any, `to`?:any}] | opt | field ระดับบนสุดที่เปลี่ยน · ไม่มีเมื่อ `create` / `delete` · `from`/`to` ตาม §11.2: `bff` / `worker_copy` = field ใน value allowlist และค่าเป็น scalar หรือ array ของ string · `worker_diff` = ทุก field ยกเว้น value denylist และค่าที่ยาวเกิน 2,000 ตัวอักษร (JSON) |
| `changes_unknown` | bool | opt | `true` เมื่อ `worker_diff` อ่าน rev ก่อนหน้าไม่ได้ (ถูก compaction) จึงไม่มี `changes` (CR-260) |
| `reason` | str\|null | opt | สำเนาคัดลอก `reason` ของต้นทาง |
| `source` | enum(`bff`,`worker_copy`,`worker_diff`) | req | — |
| `source_ref` | str\|null | opt | `_id` ของ doc `audit` ต้นทาง · `worker_diff` = `_id` ของ doc ที่เปลี่ยน |

**ใครเขียน:** `recordAudit()` (`lib/server/audit-log.ts`, server-only) เรียกหลังการเขียนหลักสำเร็จ ลองใหม่ได้ 3 ครั้งด้วย `_id` เดิม · ล้มเหลว → log error พร้อม event ทั้งก้อน ไม่ rollback และไม่ทำให้ request หลักล้มเหลว · worker คัดลอก doc `audit` ทุกตัวของศูนย์ที่ tail (รวมตอน `--bootstrap`) โดย **ไม่** คัดลอก `context` · role grant ไม่เรียก `recordAudit` ซ้ำ (มาจากสำเนาเท่านั้น) · **`worker_diff` (CR-260):** worker อ่าน rev ก่อนหน้าแล้วคำนวณ `changes` ด้วยกติกาเดียวกัน · `entity.label` ของผู้อพยพ / ครัวเรือนเป็น `null` เสมอ · ความล้มเหลวชั่วคราว (5xx / 408 / 429 / network ทั้งตอนอ่าน rev ก่อนหน้าและเขียน `audit_log`) ค้าง checkpoint ไว้ retry รอบถัดไปเหมือน `worker_copy`; 4xx ถาวรหรือ build error log แล้วไปต่อ; rev ก่อนหน้าถูก compaction (404) บันทึก `changes_unknown: true`

**ใครอ่าน:** BFF `GET /api/back-office/audit-log` — SA เห็นทุก event รวม `shelter_code = null` · `shelter_manager` เห็นเฉพาะ `shelter_code` ของศูนย์ที่ถือ role (ขอศูนย์อื่น → 403) · role อื่น → 403 · `actor` แปลงเป็น `display_name` ตอนอ่าน (fallback username)

### 11.2 ค่า `from` / `to` ของ `changes`

ห้ามเก็บค่าของรหัสผ่าน, token, secret ของ API key, เลขบัตร, เบอร์โทร, อีเมล, ข้อมูลการแพทย์ไม่ว่ากรณีใด

**ก. event ฝั่ง BFF (`source = bff`, CR-259 FR-30) — value allowlist** · ไม่อยู่ใน allowlist = เก็บแค่ `field` (default ปิด)

| `entity.type` | เก็บ `from` / `to` |
| --- | --- |
| `shelter` | `name`, `operation_status`, `capacity`, `site_kind`, `shelter_type`, `project_level`, `area_m2`, `area_type`, `floor_count`, `province`, `district`, `subdistrict` |
| `user` | `roles`, `display_name`, `active` |
| `master_data` | — (field เท่านั้น) |
| `api_key` | `name`, `scopes`, `status`, `expires_at` |
| `thirdparty_client` | `name`, `status`, `allowed_scopes` |

**ข. event จาก worker (`source = worker_diff`, CR-260 FR-C17) — value denylist** · เก็บ `from` / `to` ทุก field (รวมค่า object / array) ยกเว้นตารางนี้ และค่าที่ยาวเกิน 2,000 ตัวอักษรเมื่อเป็น JSON → เก็บแค่ `field` · type ที่จะเพิ่มเข้า `AUDITED_TYPES` ต้องกำหนดแถวในตารางนี้ก่อน (CR-260 FR-C22) · ค่าเดียวกับ `VALUE_DENYLIST` ใน `worker/src/worker/audit_diff.py`

| `entity.type` | ไม่เก็บค่า (field เท่านั้น) |
| --- | --- |
| `item_category`, `item_master`, `recipe`, `unit_of_measure`, `food_sphere_standard`, `requirement_group`, `replenishment_policy` | — |
| `evacuee` | `first_name`, `last_name`, `nickname`, `phone`, `age`, `birth_year`, `person_id`, `photo`, `card_snapshot`, `emergency_contact`, `religion`, `religion_other`, `vulnerable_groups`, `disability_other_detail`, `special_needs`, `consent` |
| `household` | `label`, `notes`, `vehicles`, `assets`, `community`, `municipality_zone`, `residence_landmark`, `address_no`, `village_no`, `subdistrict`, `district`, `province`, `postal_code`, `dorm_name`, `dorm_building`, `dorm_floor`, `dorm_room` |
| `medical` | ทุก field |

**Migration:** DB และ doc type ใหม่ `schema_v 1` — ไม่มี event ย้อนหลังของการ CRUD ก่อน deploy · worker bootstrap คัดลอก doc `audit` ที่มีอยู่ (idempotent ด้วย `_id`)
