---
id: CR-277
title: ลบศูนย์พักพิงแบบ soft delete + หน้าจัดการศูนย์ที่ถูกลบ (restore / ลบถาวร) สำหรับ system admin
status: approved
date: 2026-12-11
updated: 2026-12-20
requested_by: ทีม (issue #1526 — grill session, ผู้เปิด @Hopewalk)
decided_by: kong
layer: stable # ลบถาวรแตะ `_users.roles`/`role_grants` และ `_security` ของ catalog — ต้อง review ก่อน
affects:
  - docs/data/schema.md §3.1 `shelter` (field ใหม่ `deleted_at`, `deleted_by` + กฎ soft delete) · schema_v 12 → 13
  - docs/data/schema.md §9.1 `public_shelters` (ศูนย์ที่ถูกลบไม่มี projection)
  - docs/data/schema.md §11 `audit_event` (event ใหม่ 3 ตัว)
  - worker PROJECTION_VERSION 26 → 27 (CR-275 merge ไปก่อนที่ 26) (worker/src/worker/projection_version.py)
  - worker/src/worker/projectors/shelter.py (`is_shelter_deleted`, `classify_registry_shelter`)
  - frontend/src/lib/features/shelters/domain/schema.ts (field ใหม่, migrate v12 → v13, `isShelterDeleted`)
  - frontend/src/lib/features/shelters/data/shelters.remote.ts (`listShelters`, `searchShelters`, `getShelter`)
  - frontend/src/lib/features/shelters/server.ts + ทุกจุดที่เรียก `isShelterCancelled` / `isShelterPublicHidden` / `isShelterBookable`
  - frontend/src/lib/server/shelters.admin.ts · frontend/src/lib/features/shelters/server/provisioner.ts (ถอด catalog scope · `findMasterByName` ข้าม tombstone)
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
>   (ศูนย์ต้องไม่มีผู้พักพิงค้าง), กู้คืน, และลบถาวร (`shelter_{code}` + role ของ user + catalog scope; `registry` เหลือ tombstone เก็บรหัสกับชื่อไว้แสดง)
> - **ผล:** ศูนย์ที่ถูกลบหายจากทุก list / picker / public plane / external API; กู้คืนแล้วกลับมาด้วย `operation_status` เดิม
> - **build:** BFF 4 endpoint ใหม่ (`requireSystemAdmin`) + กรองศูนย์ที่ถูกลบที่จุดรวม + worker ซ่อน projection
>   - หน้า `/system-management/shelters/deleted` + ปุ่ม/dialog
> - **กระทบ:** `shelter` schema_v 12 → 13 (additive) · worker `PROJECTION_VERSION` bump +1 (ดู Migration) · audit event ใหม่ 3 ตัว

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

| เรื่อง                                      | Before                     | After                                                                                                                                  |
| ------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| ลบศูนย์                                     | ทำไม่ได้ (แก้ CouchDB มือ) | soft delete จากหน้าแก้ไข (SA)                                                                                                          |
| ศูนย์ที่ถูกลบในรายการ staff / picker        | —                          | ไม่แสดง                                                                                                                                |
| ศูนย์ที่ถูกลบใน public plane / external API | —                          | ไม่มี projection (เหมือน `cancelled`)                                                                                                  |
| กู้คืน                                      | —                          | SA restore — `operation_status` และ field อื่นเหมือนก่อนลบ                                                                             |
| ลบถาวร                                      | —                          | SA ลบ `shelter_{code}` + `shelter:{code}` ของ user + catalog scope และแทน registry doc ด้วย tombstone (เฉพาะศูนย์ที่ soft delete แล้ว) |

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
  - tombstone ของศูนย์ที่ลบถาวร (FR-14 ขั้น 5) ก็ต้องไม่ปรากฏในจุดทั้งหมดนี้ — `isShelterDeleted` เป็นจริงสำหรับ tombstone ด้วย
  - กรองที่ helper ระดับ feature (`features/shelters/server.ts` และ `visibleShelters*`) ให้มากที่สุด แทนกรองราย route
- **FR-5** worker: `is_shelter_deleted(doc)` → `classify_registry_shelter` คืน `RetentionPhase.HIDDEN` (ไม่ listen, ไม่ bootstrap,
  ลบ projection ทั้งหมดของศูนย์ใน `public_*` แบบเดียวกับ `cancelled`). restore → classify ตามสถานะเดิมและ bootstrap ใหม่.
  `PROJECTION_VERSION` bump +1 (เลขจริงตามค่าตอน merge — ดู Migration).

### Requirements — สิทธิ์และเงื่อนไข

- **FR-6** soft delete, restore, ลบถาวร และ list ศูนย์ที่ถูกลบ: เฉพาะ `system_admin`. ทุก endpoint เรียก `requireSystemAdmin`
  เป็นบรรทัดแรก → non-SA ได้ 403. (registry VDU อนุญาตเฉพาะ `_admin`/`system_admin` อยู่แล้ว — ไม่แก้ `validate_doc_update`,
  ไม่ bump `REGISTRY_DESIGN_VERSION` — ตรวจตอน implement ว่า tombstone ผ่าน validate_doc_update และ view `by_code` / `by_name`.)
- **FR-7** soft delete ต้องตรวจที่ server ด้วย `previewShelterClose` (อ่านสดจาก `shelter_{code}`): ถ้า `total > 0` → 409 พร้อมข้อความ
  "ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ" และจำนวนตามสถานะ.
  **ตัดสินแล้ว D-1 (2026-12-12, kong):** ใช้ `total` ของ `previewShelterClose` ตรง ๆ — นับตาม `SHELTER_CLOSE_AFFECTED_STATUSES`
  (`active`, `room_confirmed`, `temporary_leave`, `arriving`, `kiosk_registered` และ `pre_registered`) ไม่ต้องเขียนตัวนับใหม่
  ปิดศูนย์ (CR-219) แล้วจะเหลือ 0 จึงลบได้
- **FR-8** soft delete ศูนย์ที่ถูกลบแล้ว → 409. soft delete ระหว่างมี shelter-close job ที่ยังไม่จบ (CR-243) → 409.
- **FR-9** restore ได้เฉพาะศูนย์ที่ `isShelterDeleted` — ศูนย์ปกติ → 409. tombstone (ลบถาวรแล้ว) → 409 "ศูนย์นี้ถูกลบถาวรแล้ว" ไม่มีอะไรให้กู้.
- **FR-10** ลบถาวรได้เฉพาะศูนย์ที่ `isShelterDeleted` — ศูนย์ปกติ → 409. tombstone → 404 (ขั้นตอนเสร็จแล้ว; กดซ้ำได้เฉพาะตอนที่ขั้น 1 ถึง 5 ยังไม่ครบ). request ต้องมี `confirm_code` ตรงกับ `code` ของศูนย์
  (เทียบหลัง trim + ตัวพิมพ์ใหญ่) ไม่ตรง → 400.
- **FR-11** ศูนย์ที่ถูกลบ: `PATCH /api/back-office/shelter/[code]`, ปิดศูนย์ (`…/close`), storage-points, zones → 404 เหมือนศูนย์ที่ไม่มีอยู่.
  `GET /api/back-office/shelter/[code]` → 404 ยกเว้น SA ส่ง `?include_deleted=1` (ใช้โดยหน้า view ของ FR-21).
- **FR-12** นำเข้าจาก Excel (shelter-import): แถวที่ตรงกับศูนย์ที่ถูกลบ (code หรือชื่อ) → ปฏิเสธแถว พร้อมข้อความ "ศูนย์นี้ถูกลบแล้ว" — import ห้ามชุบชีวิตหรือแก้ศูนย์ที่ถูกลบ.
- **FR-13** ชื่อศูนย์: ศูนย์ที่ soft delete ยังจองชื่อ (ตรวจชื่อซ้ำตอนสร้าง/import นับรวม) เพื่อให้ restore ไม่ชนชื่อ. ลบถาวรแล้วชื่อว่าง.
  รหัสศูนย์ไม่ถูกใช้ซ้ำ (ตัวนับ `shelter_counter` เดินหน้าอย่างเดียว — ไม่ต้องแก้).
  tombstone (FR-14 ขั้น 5) ไม่จองชื่อ: `findMasterByName` ต้องข้ามเอกสารที่ `hard_deleted_at` ไม่ว่าง
  (ถ้าตัวค้นคืนแถวเดียว ให้ปรับเป็นคืนทุกแถวแล้วกรอง — ตรวจตอน implement).
  **ตัดสินแล้ว D-2 (2026-12-12, kong):** ศูนย์ที่ soft delete จองชื่อต่อ

### Requirements — ลบถาวร

- **FR-14** ลำดับขั้น (แต่ละขั้น idempotent; ขั้นที่ล้มให้ตอบ 500 พร้อม `steps[]` แล้วกดลบถาวรซ้ำได้):
  1. ทุก `_users` doc ที่ `roles` มี `shelter:{code}` หรือ `role_grants` อ้าง `{code}` → ถอดผ่าน `user-service` (ไม่ PUT `_users` ตรง).
     **คง `edge_shelters`** ตาม CR-171 FR-2 (append-only).
  2. ถอด `shelter:{code}` ออกจาก `catalog/_security` (ตรงข้าม `grantCatalogShelterScope`).
  3. `DELETE /shelter_{code}` (404 = ผ่าน).
  4. ลบ doc ใน `registry` ที่ `shelter_code = {code}` (`kiosk_banner`, `kiosk_banner_group`).
     **ตัดสินแล้ว D-3 (2026-12-12, kong):** ลบ kiosk banner ของศูนย์ไปด้วย
  5. แทน `shelter:{ulid}` ใน `registry` ด้วย **tombstone** เป็นขั้นสุดท้าย (ขั้นก่อนหน้าล้ม → ศูนย์ยังอยู่ในหน้าที่ถูกลบ กดซ้ำได้).
     tombstone เก็บเฉพาะ `_id`, `type: 'shelter'`, `code`, `name`, `deleted_at`, `deleted_by`, `hard_deleted_at`,
     `hard_deleted_by` และ `schema_v` — field อื่นของศูนย์ถูกล้างออก. Zod (`domain/schema.ts`) ต้องรับรูปนี้ด้วย
     (`isShelterMasterDoc` ตรวจแค่ `type` กับ `code` อยู่แล้ว). ไม่ลบ doc ทิ้ง เพื่อให้หน้าจอที่อ้างรหัสศูนย์เก่าแสดงชื่อได้ (FR-15).
- **FR-15** ข้อมูลนอกฐานของศูนย์ที่อ้าง `{code}` **ไม่ลบ**: `audit_log` (append-only), `central_ops` (referral, transfer), donation ฝั่ง central.
  projection ใน Mongo หายไปแล้วตั้งแต่ soft delete (FR-5).
  **ตัดสินแล้ว D-4 (2026-12-12, kong):** เก็บ `central_ops` ไว้ และ UI ที่แสดงรายการเหล่านี้ (ใบส่งต่อ, การโอนย้าย ฯลฯ)
  ต้องแสดง **ชื่อ** ศูนย์ที่ถูกลบถาวร โดยหาชื่อจาก tombstone — ตัวหาชื่อจากรหัสอ่านทั้งศูนย์ปกติและ tombstone (ไม่กรองออก)
  ชื่อจาก tombstone ใช้แสดงเท่านั้น ไม่ปรากฏใน list / picker (FR-4). ใบส่งต่อเก็บแค่รหัสศูนย์ จึงไม่ต้องเพิ่ม field ในเอกสารส่งต่อ.
- **FR-16** user ที่ถูกถอดจนไม่เหลือศูนย์: คงบัญชีไว้ (`roles` ไม่มีศูนย์) ไม่ soft delete อัตโนมัติ.
  **ตัดสินแล้ว D-5 (2026-12-12, kong):** คงบัญชี — SA ตัดสินรายคนจากหน้าจัดการผู้ใช้. ข้อนี้ **แก้ CR-171 FR-3** เฉพาะกรณีถอดศูนย์จากการลบถาวรศูนย์
  (การลบ user และ manager ถอดศูนย์สุดท้ายตาม CR-171 FR-3 ยังเหมือนเดิม).
- **FR-17** edge: ลบถาวรศูนย์ที่มี edge server ทำงานอยู่ทำให้ push replication ของ edge ล้มเหลว. dialog ลบถาวรต้องเตือน
  "ถ้าศูนย์นี้มี edge server ให้ถอด edge ก่อน" และ runbook (`docs/couchdb-replication/README.md`) เพิ่มขั้นถอด edge ก่อนลบถาวร.
  **ตัดสินแล้ว D-6 (2026-12-12, kong):** เตือน + runbook (central ไม่มีรายชื่อ edge ให้ตรวจ จึงไม่บังคับ)

### Requirements — audit

- **FR-18** บันทึก `audit_event` (CR-259, ผ่าน `recordAuditedWrite`) 3 event: `shelter.soft_deleted`, `shelter.restored`,
  `shelter.hard_deleted` — actor = SA ผู้ทำ, subject = `{code}`, hard delete เก็บ `steps[]` และจำนวน user ที่ถูกถอด role.

### Requirements — UI

- **FR-19** `/system-management/shelters`: ปุ่ม "จัดการศูนย์พักพิงที่ถูกลบ" ข้างปุ่ม "นำเข้าจาก Excel" (แสดงเฉพาะ SA) → ไป `/system-management/shelters/deleted`.
- **FR-20** `/system-management/shelters/deleted` (guard: SA):
  - ตารางแบบเดียวกับ `ShelterList` + คอลัมน์ "ลบเมื่อ" (วันเวลาไทย) และ "ลบโดย"; เรียงตาม "ลบเมื่อ" ใหม่สุดก่อน
  - ไม่แสดง tombstone (ลบถาวรแล้ว) และ `GET /api/back-office/shelter/deleted` ไม่คืน tombstone
  - ค้นหาด้วยชื่อ/รหัส และกรองประเภทศูนย์ (`site_kind`) เหมือนหน้ารายการเดิม
  - แต่ละแถวมีปุ่ม "ดูรายละเอียด", "กู้คืน" และ "ลบถาวร"; กดแถวหรือกด "ดูรายละเอียด" → หน้ารายละเอียด
- **FR-21** หน้ารายละเอียด: route `[mode]/[[id]]` รองรับ mode `view` — ใช้ฟอร์มเดิม ทุก field disabled, ไม่มีปุ่มบันทึก,
  มีปุ่ม "กู้คืน" และ "ลบถาวร". หน้า view โหลดศูนย์ที่ถูกลบผ่าน `GET /api/back-office/shelter/[code]?include_deleted=1` (FR-11)
  ไม่ใช้ `getShelter` ของ repository ซึ่งตอบ "ไม่พบ" ตาม FR-4.
- **FR-22** หน้าแก้ไขศูนย์ (`/system-management/shelters/edit/[id]`): ปุ่ม "ลบศูนย์" (destructive, SA เท่านั้น).
- **FR-23** dialog ยืนยัน:
  - soft delete: กด "ลบศูนย์" → ระบบอ่านจำนวนผู้พักพิงก่อน (`GET …/close`, อ่านสดทุกครั้ง)
    - มีผู้พักพิง → เปิด dialog ปิดศูนย์ทันที (แสดงจำนวนตามสถานะ) พร้อม toast "ศูนย์นี้ยังมีผู้พักพิงอยู่ N คน ต้องปิดศูนย์ก่อนจึงจะลบได้"; ไม่เปิด dialog ลบ
    - ไม่มีผู้พักพิง → dialog ยืนยันลบ: แสดงชื่อ + รหัสศูนย์ และข้อความ "กู้คืนได้จากหน้าจัดการศูนย์พักพิงที่ถูกลบ"
    - server ตอบ 409 (FR-7) หลังกดยืนยันลบ (มีคนเข้ามาหลังตรวจ) → ปิด dialog ลบ แล้วเปิด dialog ปิดศูนย์พร้อม toast เดียวกัน
  - restore: ยืนยันธรรมดา "ศูนย์จะกลับมาด้วยสถานะ {operation_status เดิม}"
  - ลบถาวร: เตือน "กู้คืนไม่ได้", รายการสิ่งที่ถูกลบ (ข้อมูลผู้พักพิงและข้อมูลปฏิบัติการทั้งหมดของศูนย์, สิทธิ์ของผู้ใช้ N คน, kiosk banner; เหลือไว้เฉพาะรหัสกับชื่อศูนย์),
    คำเตือน edge (FR-17), ช่องพิมพ์รหัสศูนย์ — ปุ่มกดได้เมื่อพิมพ์ตรงเท่านั้น
- **FR-24** หลังทำสำเร็จ: toast + invalidate query ของรายการศูนย์ทั้งสองหน้า; soft delete → กลับไป `/system-management/shelters`.

### API (BFF)

| Method   | Path                                                  | ผล                                                                     |
| -------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `POST`   | `/api/back-office/shelter/[code]/delete`              | soft delete (FR-7, FR-8) → 200 doc                                     |
| `POST`   | `/api/back-office/shelter/[code]/restore`             | restore (FR-9) → 200 doc                                               |
| `DELETE` | `/api/back-office/shelter/[code]`                     | ลบถาวร body `{ confirm_code }` (FR-10, FR-14) → 200 `{ steps[] }`      |
| `GET`    | `/api/back-office/shelter/deleted`                    | รายการศูนย์ที่ถูกลบ (summary + `deleted_at`, `deleted_by`)             |
| `GET`    | `/api/back-office/shelter/[code]/hard-delete-preview` | จำนวน user ที่จะถูกถอด role (FR-23) → 200 `{ code, name, user_count }` |

## Acceptance

- SA soft delete ศูนย์ว่าง → doc มี `deleted_at`, `deleted_by`; `operation_status` ไม่เปลี่ยน; หายจากรายการ staff, picker,
  `/api/v1/shelters`, `/public/v1/shelters` และ `public_shelters` ใน Mongo หลัง worker รอบถัดไป.
- soft delete ศูนย์ที่มีผู้พักพิงตามชุดสถานะ D-1 → 409 และ doc ไม่เปลี่ยน.
- หน้าแก้ไข: กด "ลบศูนย์" ที่ศูนย์ที่มีผู้พักพิง → เปิด dialog ปิดศูนย์พร้อม toast และไม่เปิด dialog ลบ; ศูนย์ว่าง → เปิด dialog ยืนยันลบ (FR-23).
- หน้าแก้ไข: ศูนย์ว่างตอนตรวจแต่ server ตอบ 409 ตอนกดยืนยันลบ (มีคนเข้ามาหลังตรวจ) → dialog ลบปิด และ dialog ปิดศูนย์เปิด ไม่ใช่แค่ toast error (FR-23).
- shelter_manager / non-SA เรียกทุก endpoint ใหม่ → 403 (unit test ต่อ endpoint).
- restore → ศูนย์กลับมาในรายการด้วย `operation_status` เดิม และ projection กลับมาใน Mongo.
- ลบถาวรศูนย์ที่ยังไม่ soft delete → 409; `confirm_code` ผิด → 400; สำเร็จ → `registry` เหลือเฉพาะ tombstone (`code`, `name`, `hard_deleted_at`; ไม่มี field อื่นของศูนย์), `GET /shelter_{code}` 404,
  ไม่มี `_users` ที่มี `shelter:{code}`, `catalog/_security` ไม่มี scope, `edge_shelters` ของ user คงเดิม.
- ลบถาวรล้มกลางทาง (mock ขั้น 3 ล้ม) → ศูนย์ยังอยู่ในหน้าที่ถูกลบ; เรียกซ้ำแล้วสำเร็จ.
- หลังลบถาวร: tombstone ไม่อยู่ในรายการ staff / picker / หน้าที่ถูกลบ; สร้างศูนย์ใหม่ชื่อเดิมได้; ใบส่งต่อที่อ้างรหัสศูนย์นั้นแสดงชื่อเดิม.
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
- **ข้อมูลที่เก็บหลังลบถาวร:** tombstone ใน `registry` (รหัส + ชื่อ + เวลา/ผู้ลบ) — ไม่ใช่ข้อมูลผู้พักพิง
- **ข้อจำกัดที่ยอมรับ:** ระหว่าง soft delete ฐาน `shelter_{code}` ยังเข้าถึงได้ทาง CouchDB โดยตรงด้วย role เดิม (ซ่อนที่ UI/BFF เท่านั้น).

## Migration

- `shelter` schema_v 12 → 13: additive — doc เดิมอ่านเป็น `deleted_at = null`, `deleted_by = null`; ขั้น migrate v12 → v13 ในโค้ดประทับเลขอย่างเดียว
  ไม่ต้อง backfill.
- worker `PROJECTION_VERSION` bump +1 จากค่าตอน merge → bootstrap รอบถัดไปไม่ต้องทำอะไรพิเศษ (ยังไม่มีศูนย์ที่ถูกลบ).
  CR-275 (approved) ก็ขอ 25 → 26: ถ้าออกคนละรอบ ตัวที่ merge ทีหลังใช้ 27 (git รวมการแก้ที่เหมือนกันได้โดยไม่ฟ้อง ต้องดูค่าจริงตอนเปิด PR).
- ไม่แก้ `validate_doc_update` / `REGISTRY_DESIGN_VERSION`.
- ลำดับ deploy: worker ก่อน frontend ได้หรือหลังก็ได้ — ถ้า frontend ไปก่อน ศูนย์ที่ถูกลบในช่วงนั้นยังอยู่ใน public จนกว่า worker ใหม่ขึ้น.

## Decision log

- 2026-11-27 — requirement FR จาก grill session (issue #1526)
- 2026-12-11 — proposed (draft). รอตัดสิน D-1 … D-6 และ approve.
- 2026-12-12 — approved โดย kong · รันเลข CR-277 จาก `draft-shelter-soft-delete` (หมวด 01-core). ตัดสิน D-1 … D-6:
  - D-1: บล็อกตามชุดสถานะของการปิดศูนย์ (`previewShelterClose` `total`)
  - D-2: ศูนย์ที่ soft delete จองชื่อต่อ
  - D-3: ลบ kiosk banner ของศูนย์ตอนลบถาวร
  - D-4: เก็บ `central_ops` และแสดงชื่อศูนย์ที่ลบถาวร → เปลี่ยน FR-14 ขั้น 5 จากลบ registry doc เป็นแทนด้วย tombstone (เก็บ `code` + `name`)
  - D-5: คงบัญชี user ที่ไม่เหลือศูนย์ (แก้ CR-171 FR-3 เฉพาะกรณีลบถาวรศูนย์)
  - D-6: เตือน + runbook ไม่บังคับตรวจ edge
  - ตัดทิ้ง: ใช้ `operation_status = cancelled` แทน soft delete — ทำ restore กลับสถานะเดิมไม่ได้ และยังโผล่ในรายการ staff.
  - ตัดทิ้ง: ลบ `edge_shelters` ของ user ตอนลบถาวร — ขัด CR-171 FR-2 (append-only; ใช้กำหนดปลายทาง replication เท่านั้น ไม่ให้สิทธิ์).
  - ตัดทิ้ง: ทำลบถาวรเป็น async job แบบ CR-243 — ขั้นตอนน้อยและ idempotent กดซ้ำได้ ไม่คุ้มเพิ่ม job/worker.
- 2026-12-14 — build แบ่ง 2 PR (issue #1716):
  - **PR A** = FR-1..13, FR-18..24 ส่วน soft delete / restore / หน้าที่ถูกลบ / mode `view` · `PROJECTION_VERSION` 26 → 27 (CR-275 merge ไปก่อน) ·
    ยังไม่มีปุ่ม "ลบถาวร" ในหน้าที่ถูกลบและหน้า view.
  - **PR B** = ลบถาวร: FR-14..17, `DELETE /api/back-office/shelter/[code]`, tombstone, event `shelter.hard_deleted`, runbook edge,
    และ reader ที่วนทุกฐานศูนย์ (donation-intake, cross-shelter-verification, catalog unit-of-measure, registry-redeploy) ให้ข้าม tombstone.
  - รายละเอียดที่เลือกตอน build (ไม่เปลี่ยน requirement): `POST …/delete` ตอบ `{ ok, code, deleted_at, deleted_by }` และ 409 ของ FR-7 แนบ
    `{ total, by_status }` ไว้ข้าง error envelope · `POST …/restore` ตอบ `{ ok, code, operation_status }` · ใน dialog soft delete
    "ลิงก์ไปปิดศูนย์" เป็นปุ่มไปหน้าแก้ไขศูนย์ (แท็บข้อมูลทั่วไปที่เปลี่ยนสถานะเป็นปิดศูนย์) — **ถูกแทนที่ด้วยรายการ 2026-12-16 ด้านล่าง** ·
    PATCH ทิ้ง `deleted_at` / `deleted_by` ที่ client ส่งมา.
  - E2E หนึ่งเส้นตาม Acceptance (ลบ → หน้าที่ถูกลบ → กู้คืน และลบถาวรต้องพิมพ์รหัส) ทำใน PR B พร้อมลบถาวร.
- 2026-12-16 — ปรับ UI ตาม review ของ lead (Fishcanwalk) บน #1719 (ไม่เปลี่ยนกฎ — server ยังตอบ 409 ตาม FR-7):
  - **FR-23 soft delete:** กด "ลบศูนย์" แล้วระบบอ่านจำนวนผู้พักพิง (`GET …/close`) ก่อน ถ้ายังมีคน → เปิด dialog ปิดศูนย์ทันที
    (dialog นั้นแสดงจำนวนตามสถานะอยู่แล้ว) พร้อม toast "ต้องปิดศูนย์ก่อนจึงจะลบได้" แทน dialog ลบที่แสดงจำนวน + ปุ่มไปปิดศูนย์.
    ศูนย์ว่าง → dialog ยืนยันลบตามเดิม. ถ้ามีคนเข้ามาหลังตรวจ (server ตอบ 409) ก็ส่งไป dialog ปิดศูนย์เหมือนกัน.
  - **FR-20:** แต่ละแถวในหน้าศูนย์ที่ถูกลบมีปุ่ม "ดูรายละเอียด" (กดแถวยังเข้าได้เหมือนเดิม) และย้ายลิงก์กลับไปไว้เหนือหัวข้อแบบหน้าอื่น.
- 2026-12-16 — decision sync (รีวิว #1719): แก้ตัวข้อกำหนด FR-20, FR-23 และเพิ่ม 2 ข้อใน Acceptance ให้ตรงกับรายการ 2026-12-16 ด้านบน และใส่หมายเหตุแทนที่ที่บันทึก 2026-12-14. ไม่เปลี่ยนกฎ ไม่เปลี่ยน schema.
- 2026-12-18 — build PR B (ลบถาวร) · รายละเอียดที่เลือกตอน build (ไม่เปลี่ยน requirement):
  - `DELETE /api/back-office/shelter/[code]` ตอบ `{ ok, code, steps[], users_stripped }` · `steps[]` = `{ step, status: ok|failed, count?, error? }`
    ตามลำดับ `users` → `catalog-security` → `shelter-db` → `kiosk-banners` → `registry-tombstone` · ขั้นล้ม → 500 พร้อม `steps[]` ถึงขั้นที่ล้ม
  - endpoint เพิ่ม `GET /api/back-office/shelter/[code]/hard-delete-preview` (SA) → `{ code, name, user_count }` ให้ dialog แสดง "สิทธิ์ของผู้ใช้ N คน" (FR-23)
  - audit `shelter.hard_deleted` เก็บจำนวน user และผลทุกขั้นใน `reason` (`recordAuditedWrite` ไม่มี field metadata แยก)
  - ขั้น 1 ไม่บันทึก role-grant audit ราย grant เพราะ audit นั้นอยู่ใน `shelter_{code}` ที่ถูกลบในขั้น 3 · user ที่เป็น SA และถือ role ศูนย์ด้วย คง `system_admin`
  - D-4: ตัวหาชื่อจากรหัส (`useShelterNamesByCode`) อ่าน registry รวม tombstone · รายการโอนย้ายใช้เมื่อรหัสไม่อยู่ในรายการปลายทาง ·
    ใบส่งต่อ (รายการ, รายละเอียด, ชุดส่งต่อ, แผงในโปรไฟล์ผู้พักพิง) แสดง "ชื่อ (รหัส)" แทนรหัสอย่างเดียว — ทั้งศูนย์ปกติและศูนย์ที่ลบถาวร
  - runbook ถอด edge: `docs/couchdb-replication/README.md` §7.1
- 2026-12-20 — รีวิว PR B (ก่อนเปิด PR) · ไม่เปลี่ยน requirement:
  - ตาราง API เพิ่มแถว `GET …/[code]/hard-delete-preview` ที่บันทึกไว้ในรายการ 2026-12-18 ให้ตารางครบ
  - FR-18: ลบถาวรที่ล้มกลางทางก็บันทึก `shelter.hard_deleted` (event เดิม ไม่เพิ่ม enum) โดย `reason` ขึ้นต้น
    "ลบถาวรไม่สำเร็จ (ล้มที่ขั้น {step})" ตามด้วยจำนวน user และ `steps[]` — เพราะขั้นก่อนหน้าที่ทำไปแล้วย้อนไม่ได้ และรอบที่กดซ้ำนับ user ได้ 0
    (ถอดไปแล้ว) จำนวนจริงจึงอยู่ใน audit ของรอบที่ล้ม. กรณี 400/403/404/409 ยังไม่มีขั้นใดทำงาน จึงไม่บันทึก
