---
id: draft
title: ลบศูนย์พักพิงแบบ soft delete + หน้าจัดการศูนย์ที่ถูกลบ (restore / ลบถาวร) สำหรับ system admin
status: proposed
date: 2026-12-11
updated: 2026-12-11
requested_by: ทีม (issue #1526 — grill session, ผู้เปิด @Hopewalk)
decided_by: <รอเจ้าของโครงการ>
layer: stable # ลบถาวรแตะ `_users.roles`/`role_grants` และ `_security` ของ catalog — ต้อง review ก่อน
affects:
  - docs/data/schema.md §3.1 `shelter` (field ใหม่ `deleted_at`, `deleted_by` + กฎ soft delete) · schema_v 12 → 13
  - docs/data/schema.md §9.1 `public_shelters` (ศูนย์ที่ถูกลบไม่มี projection)
  - docs/data/schema.md §11 `audit_event` (event ใหม่ 3 ตัว)
  - worker PROJECTION_VERSION 25 → 26 (worker/src/worker/projection_version.py)
  - worker/src/worker/projectors/shelter.py (`is_shelter_deleted`, `classify_registry_shelter`)
  - frontend/src/lib/features/shelters/domain/schema.ts (field ใหม่, migrate v12 → v13, `isShelterDeleted`)
  - frontend/src/lib/features/shelters/data/shelters.remote.ts (`listShelters`, `searchShelters`, `getShelter`)
  - frontend/src/lib/features/shelters/server.ts + ทุกจุดที่เรียก `isShelterCancelled` / `isShelterPublicHidden` / `isShelterBookable`
  - frontend/src/lib/server/shelters.admin.ts · frontend/src/lib/features/shelters/server/provisioner.ts (ถอด catalog scope)
  - frontend/src/lib/server/user-service.ts (ถอด `shelter:{code}` ของทุก user — ใช้ใน hard delete)
  - frontend/src/routes/api/back-office/shelter/+server.ts (GET กรองศูนย์ที่ถูกลบ)
  - frontend/src/routes/api/back-office/shelter/[code]/+server.ts (GET/PATCH ปฏิเสธศูนย์ที่ถูกลบ, DELETE = ลบถาวร)
  - frontend/src/routes/api/back-office/shelter/[code]/delete/+server.ts (ใหม่) · …/restore/+server.ts (ใหม่) · …/shelter/deleted/+server.ts (ใหม่)
  - frontend/src/routes/api/back-office/shelter/[code]/close/+server.ts · shelter-import (ปฏิเสธศูนย์ที่ถูกลบ)
  - frontend/src/routes/api/v1/shelters/** · api/back-office/transfer/destinations · api/public/v1/registrations/** · public-register/residence-match.server.ts
  - frontend/src/routes/(protected)/system-management/shelters/+page.svelte · …/deleted/+page.svelte (ใหม่) · …/[mode]/[[id]] (mode `view`)
  - frontend/src/lib/features/shelters/ui (ปุ่มลบในหน้าแก้ไข + dialog 3 แบบ)
  - frontend/src/lib/features/audit-log (event ใหม่)
related:
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md
  - docs/changes/draft-shelter-cancelled-status.md
  - docs/changes/02-people/CR-219-shelter-close-checkout.md
  - docs/changes/01-core/CR-259-audit-log.md
---

# ลบศูนย์พักพิงแบบ soft delete + หน้าจัดการศูนย์ที่ถูกลบ

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เอกสาร `shelter` ใน `registry` มี `deleted_at` / `deleted_by` · system admin ลบศูนย์ได้แบบ soft delete
>   (ศูนย์ต้องไม่มีผู้พักพิงค้าง), กู้คืน, และลบถาวร (registry + `shelter_{code}` + role ของ user + catalog scope)
> - **ผล:** ศูนย์ที่ถูกลบหายจากทุก list / picker / public plane / external API; กู้คืนแล้วกลับมาด้วย `operation_status` เดิม
> - **build:** BFF 4 endpoint ใหม่ (`requireSystemAdmin`) + กรองศูนย์ที่ถูกลบที่จุดรวม + worker ซ่อน projection
>   - หน้า `/system-management/shelters/deleted` + ปุ่ม/dialog
> - **กระทบ:** `shelter` schema_v 12 → 13 (additive) · worker `PROJECTION_VERSION` 25 → 26 · audit event ใหม่ 3 ตัว

---

## Why

- ศูนย์ที่สร้างผิด / ซ้ำ / ทดสอบ ยังค้างในระบบ ลบได้ทางเดียวคือแก้ CouchDB ด้วยมือ ซึ่งทิ้งฐาน `shelter_{code}`,
  role `shelter:{code}` ของ user และ scope ใน `catalog/_security` ไว้ครบ
- สถานะ `cancelled` (draft-shelter-cancelled-status) ซ่อนจาก public plane เท่านั้น ศูนย์ยังอยู่ในรายการ staff และ picker ทุกจุด
- ต้องมีช่วงกู้คืนได้ก่อนลบจริง เพราะลบถาวรเอาฐานข้อมูลของศูนย์ทิ้งทั้งก้อน — จึงแยกเป็น soft delete → hard delete
  แบบเดียวกับ user ใน CR-171

## Change

### Fields ใหม่ใน `shelter` (schema.md §3.1) — schema_v 13

| Field        | ชนิด      | req | หมายเหตุ                                                                                               |
| ------------ | --------- | --- | ------------------------------------------------------------------------------------------------------ |
| `deleted_at` | ts\|null  | sys | เวลาที่ soft delete (ISO UTC) · `null`/ไม่มี = ศูนย์ปกติ · เขียนโดย BFF เท่านั้น ค่าจาก client ถูกทิ้ง |
| `deleted_by` | str\|null | sys | `_users` name ของผู้ลบ · ล้างเป็น `null` ตอน restore                                                   |

### Before → After

| เรื่อง                                      | Before                     | After                                                                                                              |
| ------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ลบศูนย์                                     | ทำไม่ได้ (แก้ CouchDB มือ) | soft delete จากหน้าแก้ไข (SA)                                                                                      |
| ศูนย์ที่ถูกลบในรายการ staff / picker        | —                          | ไม่แสดง                                                                                                            |
| ศูนย์ที่ถูกลบใน public plane / external API | —                          | ไม่มี projection (เหมือน `cancelled`)                                                                              |
| กู้คืน                                      | —                          | SA restore — `operation_status` และ field อื่นเหมือนก่อนลบ                                                         |
| ลบถาวร                                      | —                          | SA ลบ registry doc + `shelter_{code}` + `shelter:{code}` ของ user + catalog scope (เฉพาะศูนย์ที่ soft delete แล้ว) |

### Requirements — ข้อมูล

- **FR-1** `shelter` เพิ่ม `deleted_at` (ts\|null) และ `deleted_by` (str\|null). ไม่มี key = `null`. `schema_v` 12 → 13.
- **FR-2** soft delete และ restore ห้ามเปลี่ยน `operation_status`, `closed_at` หรือ field อื่นนอกจาก `deleted_at`, `deleted_by`,
  `updated_at`, `updated_by`.
- **FR-3** Zod (`domain/schema.ts`) มี helper pure `isShelterDeleted(doc)` = `deleted_at` ไม่ว่าง. ทุกจุดในข้อ FR-4 ใช้ helper นี้ ห้ามเช็ก field ตรง.
- **FR-4** ศูนย์ที่ `isShelterDeleted` ต้องไม่ปรากฏใน:
  - `SheltersRemoteRepository.listShelters` / `searchShelters`; `getShelter` ตอบ "ไม่พบศูนย์พักพิง" เหมือนศูนย์ที่ไม่มีอยู่
  - `GET /api/back-office/shelter`, `GET /api/v1/shelters/**`, `api/back-office/transfer/destinations`,
    `api/public/v1/registrations/**`, `public-register/residence-match.server.ts`, system overview, referral shelter combobox
  - ตัวเลือกศูนย์ที่ทำงานอยู่ (active shelter switcher) ของ user ที่ยังถือ `shelter:{code}` ของศูนย์นั้น
  - กรองที่ helper ระดับ feature (`features/shelters/server.ts` และ `visibleShelters*`) ให้มากที่สุด แทนกรองราย route
- **FR-5** worker: `is_shelter_deleted(doc)` → `classify_registry_shelter` คืน `RetentionPhase.HIDDEN` (ไม่ listen, ไม่ bootstrap,
  ลบ projection ทั้งหมดของศูนย์ใน `public_*` แบบเดียวกับ `cancelled`). restore → classify ตามสถานะเดิมและ bootstrap ใหม่.
  `PROJECTION_VERSION` 25 → 26.

### Requirements — สิทธิ์และเงื่อนไข

- **FR-6** soft delete, restore, ลบถาวร และ list ศูนย์ที่ถูกลบ: เฉพาะ `system_admin`. ทุก endpoint เรียก `requireSystemAdmin`
  เป็นบรรทัดแรก → non-SA ได้ 403. (registry VDU อนุญาตเฉพาะ `_admin`/`system_admin` อยู่แล้ว — ไม่แก้ `validate_doc_update`,
  ไม่ bump `REGISTRY_DESIGN_VERSION`.)
- **FR-7** soft delete ต้องตรวจที่ server ด้วย `previewShelterClose` (อ่านสดจาก `shelter_{code}`): ถ้า `total > 0` → 409 พร้อมข้อความ
  "ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ" และจำนวนตามสถานะ.
  > [NEEDS DECISION D-1: ชุดสถานะที่บล็อก — (ก) ชุดเดียวกับการปิดศูนย์ `SHELTER_CLOSE_CHECKOUT_STATUSES` + `pre_registered` (แนะนำ: ปิดศูนย์แล้วลบได้แน่นอน)
  > หรือ (ข) เฉพาะยอดคนในศูนย์ CR-224 `active` + `room_confirmed`]
- **FR-8** soft delete ศูนย์ที่ถูกลบแล้ว → 409. soft delete ระหว่างมี shelter-close job ที่ยังไม่จบ (CR-243) → 409.
- **FR-9** restore ได้เฉพาะศูนย์ที่ `isShelterDeleted` — ศูนย์ปกติ → 409.
- **FR-10** ลบถาวรได้เฉพาะศูนย์ที่ `isShelterDeleted` — ศูนย์ปกติ → 409. request ต้องมี `confirm_code` ตรงกับ `code` ของศูนย์
  (เทียบหลัง trim + ตัวพิมพ์ใหญ่) ไม่ตรง → 400.
- **FR-11** ศูนย์ที่ถูกลบ: `PATCH /api/back-office/shelter/[code]`, ปิดศูนย์ (`…/close`), storage-points, zones → 404 เหมือนศูนย์ที่ไม่มีอยู่.
  `GET /api/back-office/shelter/[code]` → 404 ยกเว้น SA ส่ง `?include_deleted=1` (ใช้โดยหน้า view ของ FR-17).
- **FR-12** นำเข้าจาก Excel (shelter-import): แถวที่ตรงกับศูนย์ที่ถูกลบ (code หรือชื่อ) → ปฏิเสธแถว พร้อมข้อความ "ศูนย์นี้ถูกลบแล้ว" — import ห้ามชุบชีวิตหรือแก้ศูนย์ที่ถูกลบ.
- **FR-13** ชื่อศูนย์: ศูนย์ที่ soft delete ยังจองชื่อ (ตรวจชื่อซ้ำตอนสร้าง/import นับรวม) เพื่อให้ restore ไม่ชนชื่อ. ลบถาวรแล้วชื่อว่าง.
  รหัสศูนย์ไม่ถูกใช้ซ้ำ (ตัวนับ `shelter_counter` เดินหน้าอย่างเดียว — ไม่ต้องแก้).
  > [NEEDS DECISION D-2: ยืนยันว่าศูนย์ที่ soft delete จองชื่อต่อ]

### Requirements — ลบถาวร

- **FR-14** ลำดับขั้น (แต่ละขั้น idempotent; ขั้นที่ล้มให้ตอบ 500 พร้อม `steps[]` แล้วกดลบถาวรซ้ำได้):
  1. ทุก `_users` doc ที่ `roles` มี `shelter:{code}` หรือ `role_grants` อ้าง `{code}` → ถอดผ่าน `user-service` (ไม่ PUT `_users` ตรง).
     **คง `edge_shelters`** ตาม CR-171 FR-2 (append-only).
  2. ถอด `shelter:{code}` ออกจาก `catalog/_security` (ตรงข้าม `grantCatalogShelterScope`).
  3. `DELETE /shelter_{code}` (404 = ผ่าน).
  4. ลบ doc ใน `registry` ที่ `shelter_code = {code}` (`kiosk_banner`, `kiosk_banner_group`).
     > [NEEDS DECISION D-3: ลบ kiosk banner ของศูนย์ไปด้วย (แนะนำ) หรือเก็บไว้]
  5. ลบ `shelter:{ulid}` ใน `registry` เป็นขั้นสุดท้าย (ขั้นก่อนหน้าล้ม → ศูนย์ยังอยู่ในหน้าที่ถูกลบ กดซ้ำได้).
- **FR-15** ข้อมูลนอกฐานของศูนย์ที่อ้าง `{code}` **ไม่ลบ**: `audit_log` (append-only), `central_ops` (referral, transfer), donation ฝั่ง central.
  projection ใน Mongo หายไปแล้วตั้งแต่ soft delete (FR-5).
  > [NEEDS DECISION D-4: ยืนยันว่าเก็บ `central_ops` ที่อ้างศูนย์ไว้ — UI ที่แสดงรายการเหล่านี้ต้องรับมือ code ที่หาชื่อไม่เจอ (แสดง code แทนชื่อ)]
- **FR-16** user ที่ถูกถอดจนไม่เหลือศูนย์: คงบัญชีไว้ (`roles` ไม่มีศูนย์) ไม่ soft delete อัตโนมัติ.
  > [NEEDS DECISION D-5: คงบัญชี (แนะนำ — SA ตัดสินรายคนจากหน้าจัดการผู้ใช้) หรือ soft delete ตาม CR-171 FR-3]
- **FR-17** edge: ลบถาวรศูนย์ที่มี edge server ทำงานอยู่ทำให้ push replication ของ edge ล้มเหลว. dialog ลบถาวรต้องเตือน
  "ถ้าศูนย์นี้มี edge server ให้ถอด edge ก่อน" และ runbook (`docs/couchdb-replication/README.md`) เพิ่มขั้นถอด edge ก่อนลบถาวร.
  > [NEEDS DECISION D-6: เตือน + runbook (แนะนำ — central ไม่มีรายชื่อ edge ให้ตรวจ) หรือบังคับตรวจ edge ก่อนลบ]

### Requirements — audit

- **FR-18** บันทึก `audit_event` (CR-259, ผ่าน `recordAuditedWrite`) 3 event: `shelter.soft_deleted`, `shelter.restored`,
  `shelter.hard_deleted` — actor = SA ผู้ทำ, subject = `{code}`, hard delete เก็บ `steps[]` และจำนวน user ที่ถูกถอด role.

### Requirements — UI

- **FR-19** `/system-management/shelters`: ปุ่ม "จัดการศูนย์พักพิงที่ถูกลบ" ข้างปุ่ม "นำเข้าจาก Excel" (แสดงเฉพาะ SA) → ไป `/system-management/shelters/deleted`.
- **FR-20** `/system-management/shelters/deleted` (guard: SA):
  - ตารางแบบเดียวกับ `ShelterList` + คอลัมน์ "ลบเมื่อ" (วันเวลาไทย) และ "ลบโดย"; เรียงตาม "ลบเมื่อ" ใหม่สุดก่อน
  - ค้นหาด้วยชื่อ/รหัส และกรองประเภทศูนย์ (`site_kind`) เหมือนหน้ารายการเดิม
  - แต่ละแถวมีปุ่ม "กู้คืน" และ "ลบถาวร"; กดแถว → หน้ารายละเอียด
- **FR-21** หน้ารายละเอียด: route `[mode]/[[id]]` รองรับ mode `view` — ใช้ฟอร์มเดิม ทุก field disabled, ไม่มีปุ่มบันทึก,
  มีปุ่ม "กู้คืน" และ "ลบถาวร".
- **FR-22** หน้าแก้ไขศูนย์ (`/system-management/shelters/edit/[id]`): ปุ่ม "ลบศูนย์" (destructive, SA เท่านั้น).
- **FR-23** dialog ยืนยัน:
  - soft delete: แสดงชื่อ + รหัสศูนย์ และข้อความ "กู้คืนได้จากหน้าจัดการศูนย์พักพิงที่ถูกลบ"; ถ้า server ตอบ 409 (FR-7) แสดงจำนวนผู้พักพิงตามสถานะ + ลิงก์ไปปิดศูนย์
  - restore: ยืนยันธรรมดา "ศูนย์จะกลับมาด้วยสถานะ {operation_status เดิม}"
  - ลบถาวร: เตือน "กู้คืนไม่ได้", รายการสิ่งที่ถูกลบ (ข้อมูลผู้พักพิงและข้อมูลปฏิบัติการทั้งหมดของศูนย์, สิทธิ์ของผู้ใช้ N คน, kiosk banner),
    คำเตือน edge (FR-17), ช่องพิมพ์รหัสศูนย์ — ปุ่มกดได้เมื่อพิมพ์ตรงเท่านั้น
- **FR-24** หลังทำสำเร็จ: toast + invalidate query ของรายการศูนย์ทั้งสองหน้า; soft delete → กลับไป `/system-management/shelters`.

### API (BFF)

| Method   | Path                                      | ผล                                                                |
| -------- | ----------------------------------------- | ----------------------------------------------------------------- |
| `POST`   | `/api/back-office/shelter/[code]/delete`  | soft delete (FR-7, FR-8) → 200 doc                                |
| `POST`   | `/api/back-office/shelter/[code]/restore` | restore (FR-9) → 200 doc                                          |
| `DELETE` | `/api/back-office/shelter/[code]`         | ลบถาวร body `{ confirm_code }` (FR-10, FR-14) → 200 `{ steps[] }` |
| `GET`    | `/api/back-office/shelter/deleted`        | รายการศูนย์ที่ถูกลบ (summary + `deleted_at`, `deleted_by`)        |

## Acceptance

- SA soft delete ศูนย์ว่าง → doc มี `deleted_at`, `deleted_by`; `operation_status` ไม่เปลี่ยน; หายจากรายการ staff, picker,
  `/api/v1/shelters`, `/public/v1/shelters` และ `public_shelters` ใน Mongo หลัง worker รอบถัดไป.
- soft delete ศูนย์ที่มีผู้พักพิงตามชุดสถานะ D-1 → 409 และ doc ไม่เปลี่ยน.
- shelter_manager / non-SA เรียกทุก endpoint ใหม่ → 403 (unit test ต่อ endpoint).
- restore → ศูนย์กลับมาในรายการด้วย `operation_status` เดิม และ projection กลับมาใน Mongo.
- ลบถาวรศูนย์ที่ยังไม่ soft delete → 409; `confirm_code` ผิด → 400; สำเร็จ → `registry` ไม่มี doc, `GET /shelter_{code}` 404,
  ไม่มี `_users` ที่มี `shelter:{code}`, `catalog/_security` ไม่มี scope, `edge_shelters` ของ user คงเดิม.
- ลบถาวรล้มกลางทาง (mock ขั้น 3 ล้ม) → ศูนย์ยังอยู่ในหน้าที่ถูกลบ; เรียกซ้ำแล้วสำเร็จ.
- PATCH / ปิดศูนย์ / import ศูนย์ที่ถูกลบ → 404 / ปฏิเสธแถว.
- audit_log มี event ครบ 3 ตัว.
- E2E: SA ลบศูนย์ → ไม่อยู่ในรายการ → อยู่ในหน้าที่ถูกลบ → กู้คืน → กลับมา; ลบถาวรต้องพิมพ์รหัสก่อนปุ่มเปิด.
- pytest worker: doc ที่มี `deleted_at` classify เป็น `HIDDEN`; ล้าง `deleted_at` แล้ว classify ตามสถานะเดิม.

## Impact

- **Docs:** schema.md §3.1 (หมายเหตุ schema_v 13 + 2 แถว field), §9.1 (ศูนย์ที่ถูกลบไม่มี projection), §11 (event ใหม่);
  `docs/couchdb-replication/README.md` (runbook ถอด edge ก่อนลบถาวร — FR-17).
- **Code:** ตาม `affects`.
- **Test:** unit (domain helper, migrate v12 → v13, endpoint ทั้ง 4, ลำดับลบถาวร, กรองรายการ), pytest worker, E2E หนึ่งเส้น.
- **พฤติกรรมที่ผู้ใช้เห็น:** staff ที่ถือ role ของศูนย์ที่ soft delete เปิดหน้าศูนย์นั้นไม่ได้ (ไม่พบศูนย์) จนกว่าจะ restore —
  ฐาน `shelter_{code}` และ `_security` ยังอยู่ ข้อมูลไม่หาย.
- **ข้อจำกัดที่ยอมรับ:** ระหว่าง soft delete ฐาน `shelter_{code}` ยังเข้าถึงได้ทาง CouchDB โดยตรงด้วย role เดิม (ซ่อนที่ UI/BFF เท่านั้น).

## Migration

- `shelter` schema_v 12 → 13: additive — doc เดิมอ่านเป็น `deleted_at = null`, `deleted_by = null`; ขั้น migrate v12 → v13 ในโค้ดประทับเลขอย่างเดียว
  ไม่ต้อง backfill.
- worker `PROJECTION_VERSION` 25 → 26 → bootstrap รอบถัดไปไม่ต้องทำอะไรพิเศษ (ยังไม่มีศูนย์ที่ถูกลบ).
- ไม่แก้ `validate_doc_update` / `REGISTRY_DESIGN_VERSION`.
- ลำดับ deploy: worker ก่อน frontend ได้หรือหลังก็ได้ — ถ้า frontend ไปก่อน ศูนย์ที่ถูกลบในช่วงนั้นยังอยู่ใน public จนกว่า worker ใหม่ขึ้น.

## Decision log

- 2026-11-27 — requirement FR จาก grill session (issue #1526)
- 2026-12-11 — proposed (draft). รอตัดสิน D-1 … D-6 และ approve.
  - ตัดทิ้ง: ใช้ `operation_status = cancelled` แทน soft delete — ทำ restore กลับสถานะเดิมไม่ได้ และยังโผล่ในรายการ staff.
  - ตัดทิ้ง: ลบ `edge_shelters` ของ user ตอนลบถาวร — ขัด CR-171 FR-2 (append-only; ใช้กำหนดปลายทาง replication เท่านั้น ไม่ให้สิทธิ์).
  - ตัดทิ้ง: ทำลบถาวรเป็น async job แบบ CR-243 — ขั้นตอนน้อยและ idempotent กดซ้ำได้ ไม่คุ้มเพิ่ม job/worker.
