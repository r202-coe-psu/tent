---
id: CR-273
title: กู้คืนบัญชีผู้ใช้ที่ถูกลบ (soft delete) โดย SA / ผู้จัดการศูนย์ — แก้ CR-171 FR-6
status: approved
date: 2026-12-09
updated: 2026-12-23
requested_by: "@mhapong (#1681 — พบบน production)"
decided_by: kong
decision_date: 2026-12-11
layer: stable
amends: CR-171 FR-6 (ชื่อที่ถูกลบถูกจองถาวร → จองไว้กับบัญชีเดิม กู้คืนได้โดย SA หรือผู้จัดการศูนย์ที่บัญชีเคยอยู่)
affects:
  - docs/data/schema.md §6 (`_users` — กฎการลบ/กู้คืน; field ใหม่ `deleted_reason`, `deletion_history` (opt, additive); ไม่ bump `schema_v` เพราะ `_users` ไม่มี envelope)
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md (FR-6 — note amendment)
  - docs/changes/01-core/CR-259-audit-log.md (event ใหม่ `user.restored`)
  - frontend/src/lib/server/user-service.ts (`restoreUser`, `readDeletedUser`, ข้อความ `DeletedNameConflictError`, `deleteUser` รับ `reason`)
  - frontend/src/routes/api/v1/users/+server.ts (`DELETE` บังคับ `reason`)
  - `_users/_design/tent_guard` (`USERS_GUARD_DESIGN_VERSION` 3 → 4 — guard `deleted_reason`, `deletion_history`; develop อยู่ที่ v3 แล้วจาก `consent`)
  - frontend/src/lib/features/users/ui/user-management-page.svelte (ช่องเหตุผลในหน้ายืนยันการลบ) + user-edit-page.svelte (section ประวัติการปิดบัญชี)
  - frontend/src/routes/api/v1/users/restore/+server.ts (ใหม่ — `GET` สถานะ + `POST` กู้คืน, SA / ผู้จัดการศูนย์ตามขอบเขต FR-1)
  - frontend/src/routes/api/v1/users/deletion-history/+server.ts (ใหม่ — `GET` ประวัติการปิดบัญชีของบัญชีที่ใช้งานอยู่, FR-24)
  - frontend/src/lib/features/audit-log/domain/audit-event.ts (`userRestored`)
  - frontend/src/lib/features/users/data (client ของ restore endpoint) + barrel
  - frontend/src/lib/features/volunteers/ui/volunteer-access-dialog.svelte + application/volunteer-access.ts (ทางกู้คืนในหน้าออกสิทธิ์)
  - frontend/src/routes/api/v1/auth/me/+server.ts + `toSummary` ใน user-service.ts (ไม่แก้โค้ด — เพิ่มเทสต์ว่า response ไม่มี `deletion_history` / `deleted_reason`, FR-24)
  - tests: user-service.test.ts, api/v1/users/restore server test, api/v1/auth/me server test, volunteer-access-dialog.dom.test.ts
related:
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md
  - CR-221 (volunteer access — FR-10 บัญชีที่มีอยู่แล้ว, A1-7 ยืนยันตัวตนก่อนออกสิทธิ์)
  - docs/changes/01-core/CR-259-audit-log.md
---

# กู้คืนบัญชีผู้ใช้ที่ถูกลบโดย SA / ผู้จัดการศูนย์

> **สรุป (TL;DR):**
>
> - SA กู้คืนบัญชีที่ถูกลบ (soft delete ตาม CR-171) ได้ทุกบัญชี · ผู้จัดการศูนย์กู้คืนได้เฉพาะบัญชีที่เคยอยู่ศูนย์ตน และให้ role ได้เฉพาะศูนย์ตน · คงชื่อเดิม — ไม่ต้องตั้งชื่อใหม่ audit trail เดิมยังอ้างคนเดิม
> - กู้คืน = PUT doc เดิมในครั้งเดียว: ล้าง `deleted_at`/`deleted_by`, `active: true`, ใส่ `roles` ที่ผู้กู้คืนเลือก, ตั้งรหัสผ่านใหม่ + บังคับเปลี่ยนตอนเข้าครั้งแรก
> - หน้าออกสิทธิ์อาสา (`volunteer-access-dialog`) บอก SA / ผู้จัดการศูนย์ว่าบัญชีเดิมถูกลบ และมีปุ่ม "กู้คืนบัญชีและออกสิทธิ์"
> - **เก็บประวัติการปิดบัญชี:** ลบบัญชีต้องใส่เหตุผล · กู้คืนแล้วข้อมูล "ปิดเมื่อไหร่ ใครปิด เพราะอะไร ใครกู้คืน" ย้ายเข้า `deletion_history` (append-only) ไม่หาย · SA และผู้จัดการศูนย์ (เฉพาะบัญชีในศูนย์ตน) เห็นประวัติในหน้าแก้ไขผู้ใช้และแถบกู้คืน
> - field ใหม่ `deleted_reason`, `deletion_history` (opt) · ไม่ bump `schema_v` · audit `user.deleted` มี `reason` + event ใหม่ `user.restored` · แก้ CR-171 FR-6 (layer stable — ต้อง review)

## ปัญหาที่พบ

- บน production: SA ออกสิทธิ์ให้อาสาสมัคร แล้วลบบัญชีนั้นที่หน้าผู้ใช้งาน ต่อมาออกสิทธิ์ให้อาสาคนเดิมอีกครั้งที่ `/back-office/volunteers?tab=people` → บันทึกแล้วได้ "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว กรุณาใช้ชื่ออื่น" (#1681)
- `deleteUser` (`user-service.ts`) ไม่ได้ลบ doc แต่ soft delete ตาม CR-171 FR-3 · `createUser` ตอบ `CONFLICT` ให้ชื่อที่ doc มี `deleted_at` ตาม FR-6 ("ชื่อที่ถูกลบถูกจองถาวร, กู้คืนบัญชี = ฟีเจอร์แยก ไม่อยู่ใน CR นี้") — ฟีเจอร์กู้คืนยังไม่มี
- หน้าออกสิทธิ์ของ SA ถือว่ามีบัญชีจาก `volunteer.user_name` ของโปรไฟล์ (`volunteer-access-dialog.svelte:103`) ซึ่งยังชี้บัญชีที่ถูกลบ จึงแสดง username แบบแก้ไม่ได้ แล้วพยายามสร้างชื่อเดิม → SA ไม่มีทางออกผ่าน UI
- การ์ดอาสาแสดง "ยังไม่มีบัญชีระบบ" (บัญชีที่ถูกลบไม่นับ — ถูกต้องตาม FR-5) ผู้ใช้จึงไม่รู้ว่าติดเพราะบัญชีเดิมถูกลบ
- ตอนลบเก็บแค่ `deleted_at` / `deleted_by` ไม่มีเหตุผล (`deleteUser`, `user-management-page.svelte` หน้า "ยืนยันการลบผู้ใช้งาน" ไม่มีช่องเหตุผล) · audit `user.deleted` เป็น `action: delete` จึงไม่บันทึก changes และไม่มี `reason` · ถ้ากู้คืนแล้วล้างสองค่านี้ บน doc จะไม่เหลือร่องรอยว่าบัญชีเคยถูกปิด

## ทำไมต้องแก้

- **อาสาที่ถูกลบบัญชีกลับมาทำงานไม่ได้:** ลบผิดหรืออาสากลับมาช่วยรอบใหม่ เกิดได้บ่อยในงานอาสา แต่ตอนนี้ต้องตั้ง username ใหม่ และ SA ทำในหน้านี้ไม่ได้เลย
- **ชื่อใหม่ทำให้ประวัติแตกเป็นสองคน:** audit log, `role_grant` และ `shift_assignment` อ้างบัญชีด้วย `name` — ออกบัญชีชื่อใหม่ให้คนเดิม ประวัติของคนเดียวกันจะแยกเป็นสองบัญชี ซึ่งเป็นเหตุผลเดียวกับที่ CR-171 จองชื่อไว้
- **SA ต้องรู้ว่าบัญชีถูกปิดเพราะอะไรก่อนกู้คืน:** บัญชีที่ถูกปิดเพราะทำผิดหรือเลิกเป็นอาสาไม่ควรถูกกู้คืนโดยไม่รู้ตัว และต้องตรวจย้อนหลังได้ว่าใครปิด ใครเปิดคืน
- **CR-171 ตั้งใจให้กู้คืนเป็นฟีเจอร์แยกอยู่แล้ว:** ตัวกู้คืนแก้ทั้งสองข้อโดยไม่ต้องยอมให้ชื่อที่ถูกลบถูกเอาไปใช้กับคนอื่น

### เหตุผลที่เลือกแนวทางนี้

- **กู้คืน ไม่ใช่ปล่อยชื่อคืน:** ถ้าปล่อยให้สร้างชื่อเดิมใหม่ (ทับ doc) audit ที่อ้างชื่อนั้นจะชี้คนละคนได้ — กู้คืนคงความหมายเดิม: ชื่อนี้ = คนนี้
- **SA และผู้จัดการศูนย์ (เฉพาะศูนย์ตน):** ผู้จัดการศูนย์ลบบัญชีได้อยู่แล้ว (ถอดศูนย์สุดท้าย → soft delete, CR-171 FR-3/FR-4) จึงกู้คืนได้ในขอบเขตเดียวกัน ไม่ต้องรอ SA ทุกครั้ง · จำกัดที่บัญชีที่ `edge_shelters` มีศูนย์ตน (เคยมี role ในศูนย์นั้น) และให้ role ได้เฉพาะศูนย์ตน — ไม่ดึงบัญชีของศูนย์อื่นกลับมา และไม่ให้สิทธิ์ข้ามศูนย์ · ผู้จัดการเห็นประวัติการปิดบัญชีของบัญชีในศูนย์ตนด้วย เพราะเป็นคนตัดสินใจกู้คืนหรือลบซ้ำ (OD-4)
- **กู้คืนพร้อม roles ในครั้งเดียว:** บัญชีที่กลับมาแบบ `roles: []` เข้าระบบได้แต่ใช้อะไรไม่ได้ และอาสาที่ไม่มี capability ผิดกติกา CR-221 — PUT เดียวไม่มีช่วงที่บัญชีค้างกลางทาง
- **ประวัติอยู่บน doc ของบัญชี ไม่ใช่ใน audit log อย่างเดียว:** audit log แยกตามศูนย์และต้องค้นตาม entity · ประวัติบน doc ติดไปกับบัญชี แสดงในหน้าผู้ใช้ได้ทันที และ replicate ไป edge พร้อมบัญชี · audit ยังบันทึกคู่กันเพื่อให้ตรวจข้ามระบบได้
- **รหัสผ่านใหม่ + บังคับเปลี่ยน:** รหัสเดิมถูกสุ่มทิ้งตอนลบ (FR-3) และไม่ควรมีใครรู้ — ใช้กติกาเดียวกับสร้างบัญชีใหม่

## Change

**Before:** บัญชีที่ `deleted_at` ไม่ว่างกลับมาใช้ไม่ได้ทุกทาง · สร้างชื่อเดิม → `CONFLICT` "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว กรุณาใช้ชื่ออื่น"

**After:** SA หรือผู้จัดการศูนย์ที่บัญชีเคยอยู่ กู้คืนบัญชีนั้นได้ (คงชื่อ) · สร้างชื่อเดิมยังเป็น `CONFLICT` (ห้ามเขียนทับ doc — FR-6 ส่วนนี้คงเดิม) แต่ข้อความชี้ทางกู้คืน

### Requirements — server

- **FR-1** `restoreUser(name, input, caller, options)` ใน `user-service.ts` — `options: VolunteerRoleOptions` (`verifyVolunteerRoles`) เหมือน `createOrMergeUser` เพราะตัวตรวจอยู่ใน feature volunteers · route `restore/+server.ts` ส่ง `{ verifyVolunteerRoles: assertVolunteerVerifiedForAccess }` จาก `$lib/features/volunteers/server/volunteer-access-grant` เหมือน `POST /api/v1/users` · ผู้ที่กู้คืนได้:
  - SA (`caller.isSA`): ทุกบัญชี
  - ผู้จัดการศูนย์: `code = activeManagerShelter(caller)` และ `edge_shelters` ของ doc ที่ถูกลบมี `code` (บัญชีเคยมี role ในศูนย์นั้น)
  - อื่น ๆ หรือผู้จัดการที่ไม่เข้าเงื่อนไข → `FORBIDDEN`
- **FR-2** อ่าน doc ด้วย `readUserDocIncludingDeleted` · ไม่มี doc → `NOT_FOUND` · `deleted_at` ว่าง (บัญชีปกติ) → `CONFLICT` "บัญชีนี้ยังใช้งานอยู่" · `repl:*` / bootstrap admin → `FORBIDDEN`
- **FR-3** `input` = `{ roles, password }` — `roles` ตรวจด้วยกติกาเดียวกับ `createOrMergeUser`:
  - อาสา (`personnel_type: volunteer`) ต้องมี capability ทุกศูนย์ที่ได้ `shelter:{code}`
  - อาสาที่ได้ role ในศูนย์ต้องยืนยันตัวตนในศูนย์นั้นแล้ว (`verifyVolunteerRoles`, CR-221 A1-7)
  - `roles` ว่าง → `VALIDATION` (กู้คืนต้องให้สิทธิ์อย่างน้อยหนึ่งศูนย์ หรือ `system_admin`)
  - ผ่าน `assertCanGrant(caller, roles)` เหมือน `POST /api/v1/users` ก่อนเขียน (route เรียก ไม่ใช่ `createOrMergeUser`): ห้ามให้ role server-admin · `system_admin` ให้ได้เฉพาะ SA และต้องเป็น role เดียว
  - ผู้จัดการศูนย์: `roles` ต้องเป็น role ของศูนย์ `code` เท่านั้น (`shelterCodesFromRoles(roles)` = `[code]`, ไม่มี `system_admin` หรือ role ระดับระบบ) และเป็น capability ของเจ้าหน้าที่เท่านั้น **ห้าม `shelter_manager`** (`assertCanGrant` → `isStaffOnly`) ไม่ตรง → `FORBIDDEN` · role ของศูนย์อื่นที่บัญชีเคยมีไม่กลับมา
- **FR-4** `password` ตรวจด้วย `validateProvisionedPassword` แบบเดียวกับสร้างบัญชี (อาสาใช้เบอร์มือถือเป็นรหัสเริ่มต้นได้)
- **FR-5** ตรวจก่อนเขียน (ข้อใดไม่ผ่าน → `CONFLICT` พร้อมข้อความบอกสาเหตุ, ไม่เขียนอะไร):
  - `phone` ของ doc ถูกบัญชีที่ยังใช้งานอยู่ใช้แล้ว (`assertPhoneAvailable` — ระหว่างที่ถูกลบ เบอร์ไม่ถูกจอง ตาม CR-171 FR-7)
  - `volunteer_id` ของ doc ผูกกับบัญชีอื่นที่ยังใช้งานอยู่แล้ว (`assertVolunteerProfileUnlinked`)
- **FR-6** เขียนด้วย PUT เดียวบน doc เดิม (`_rev` ล่าสุด, 409 → ตอบ `CONFLICT` ให้ลองใหม่):
  - ประวัติตาม FR-21 แล้ว `deleted_at: null`, `deleted_by: null`, `deleted_reason: null`, `active: true`
  - `roles` ตาม FR-3, `shelter_id` = `shelterCodeFromRoles(roles)`, `edge_shelters` = `mergeEdgeShelters` (CR-171 FR-1/FR-2)
  - `password` ตาม FR-4, `must_change_password: true`, `security_question: null` (ตั้งใหม่ใน `/force-setup`)
  - `mfa: null` — ผูก Google / ThaiD ใหม่หลังเข้าระบบ (ดู OD-3)
  - บัญชี staff (ไม่มี `volunteer_id` และ `personnel_type ≠ volunteer`): `staff_token_hash` ใหม่จาก `mintStaffTokenHash` — บัตร QR ใบเก่าใช้ไม่ได้
  - field อื่น (`name`, `display_name`, `personnel_type`, `volunteer_id`, `phone`, `email`, `consent`, …) คงเดิม
- **FR-7** อาสาที่กู้คืนพร้อม role ประจำศูนย์ บันทึก `auditPermanentRoles` เหมือนการสร้าง (fail-closed: audit ไม่สำเร็จ → ย้อนกลับด้วยการ PUT เอกสารก่อนกู้คืน (ที่อ่านไว้ตาม FR-2) กลับทั้งก้อนด้วย `_rev` ล่าสุด — รวม `deleted_*`, `deletion_history`, `roles: []`, รหัสผ่านที่สุ่มทิ้งตอนลบ, `mfa`, `security_question`, `staff_token_hash` — ไม่ใช่แก้เฉพาะบาง field เพื่อไม่ให้รายการประวัติของรอบนี้ค้างแล้วซ้ำตอนกู้คืนรอบหน้า หรือรหัสผ่านที่ผู้กู้คืนตั้งค้างอยู่ แล้วโยน error)
- **FR-8** `readDeletedUser(name, caller)` — ผู้ที่กู้คืนได้ตาม FR-1 · ผู้จัดการที่อยู่นอกขอบเขต → `null` (ไม่บอกว่ามีบัญชีที่ถูกลบ) · คืน `{ name, display_name, personnel_type, volunteer_id, deleted_at, deleted_by, deleted_by_display_name, deleted_reason }` ของ doc ที่ถูกลบ หรือ `null` ถ้าไม่ได้ถูกลบ / ไม่มี · ไม่คืน PII อื่น · คืน `deletion_history` (รอบก่อน ๆ) ด้วย ให้แถบกู้คืนบอกได้ว่าบัญชีเคยถูกปิดกี่ครั้ง
- **FR-9** `EDGE_MODE=true` → ทั้ง `restoreUser` และ endpoint ตอบ 403 เหมือนเส้นเขียน `_users` อื่น (CR-171 FR-13/FR-15)
- **FR-10** ข้อความ `DeletedNameConflictError` เปลี่ยนเป็น "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว ให้ผู้ดูแลระบบหรือผู้จัดการศูนย์กู้คืนบัญชี หรือใช้ชื่ออื่น" (ยังเป็น `CONFLICT`, ยังไม่ merge)

### Requirements — API

- **FR-11** `GET /api/v1/users/restore?name=` → `{ deleted: null | { … FR-8 } }` · ไม่ใช่ SA และไม่ใช่ผู้จัดการศูนย์ → 403
- **FR-12** `POST /api/v1/users/restore` body `{ name, roles, password }` → `{ ok: true }` · ไม่เข้า FR-1 / FR-3 → 403 (`roles` ว่างหรือผิดรูป → 400) · error map ตาม `serviceError` เดิม
- **FR-13** กู้คืนสำเร็จ → `recordAuditedWrites` event ใหม่ `user.restored` (`action: 'update'`, `entityType: 'user'`, `entityId: name`, before/after ไม่มี `password`/`salt`/`derived_key`; `reason` = `deleted_reason` ของรอบที่กู้คืน) · shelter codes = `auditShelterCodesFromRoles(roles)`

### Requirements — หน้าออกสิทธิ์อาสา (SA / ผู้จัดการศูนย์)

- **FR-14** SA หรือผู้จัดการศูนย์ของศูนย์อาสา เปิดหน้าออกสิทธิ์ของอาสาที่ `volunteer.user_name` ไม่ว่าง → เรียก FR-11 · ถ้าบัญชีนั้นถูกลบ:
  - ไม่แสดง "บัญชีนี้มีอยู่แล้ว การออกสิทธิ์ไม่เปลี่ยนรหัสผ่านเดิม"
  - แสดงแถบ "บัญชี `<name>` ถูกปิดเมื่อ `<วันที่ พ.ศ.>` โดย `<ชื่อผู้ปิด>` · เหตุผล: `<deleted_reason>` — กู้คืนบัญชีเดิมแล้วออกสิทธิ์" (ไม่มีเหตุผล → "ไม่ได้บันทึกเหตุผล")
  - username แสดงแบบอ่านอย่างเดียว (ชื่อเดิม) · มีช่องรหัสผ่านเริ่มต้น (ค่าเริ่ม = เบอร์มือถือ ตามกติกาเดิมของหน้า)
  - ปุ่มบันทึกเป็น "กู้คืนบัญชีและออกสิทธิ์" → เรียก FR-12 ด้วย `roles` ของศูนย์นี้ + role ที่เลือก
- **FR-15** กู้คืนสำเร็จ → toast "กู้คืนบัญชี (`<name>`) และออกสิทธิ์แล้ว" · โหลดสถานะการ์ดใหม่ (ขึ้นสถานะมีสิทธิ์)
- **FR-16** error จาก FR-5 แสดงเป็น toast + ข้อความใต้ปุ่ม (เช่น "เบอร์นี้ถูกบัญชีอื่นใช้แล้ว") ไม่ปิดหน้า

### Requirements — ประวัติการปิดบัญชี

- **FR-17** `DELETE /api/v1/users` ต้องมี `reason` ใน body JSON (ไม่ใส่ใน URL เพื่อไม่ให้ proxy log เหตุผล; string, trim แล้ว 5–500 ตัวอักษร) · ไม่มี / สั้นหรือยาวเกิน → `VALIDATION` (400) และไม่เขียนอะไร · `deleteUser(name, caller, reason)`
- **FR-18** หน้า "ยืนยันการลบผู้ใช้งาน" (`user-management-page.svelte`) มีช่อง "เหตุผลที่ลบ" บังคับ · ปุ่มลบกดได้เมื่อกรอกครบตาม FR-17 · ใต้ช่องบอกว่า "ไม่ต้องใส่ข้อมูลส่วนบุคคลหรือข้อมูลสุขภาพ"
- **FR-19** soft delete (CR-171 FR-3) เขียน `deleted_reason: reason` คู่กับ `deleted_at` / `deleted_by` ใน PUT เดียวกัน · ผู้จัดการถอดศูนย์ที่ยังเหลือศูนย์อื่น (ไม่ soft delete) → ไม่เขียน field นี้บน doc
- **FR-20** audit ของการลบ (`user.deleted` และ `user.roles_changed` จากการถอดศูนย์) ใส่ `reason` (field `reason` ของ `audit_event` §11 ที่มีอยู่แล้ว)
- **FR-21** กู้คืน (FR-6) ต่อท้าย `deletion_history` ด้วย `{ deleted_at, deleted_by, deleted_reason, restored_at, restored_by }` ของรอบนั้น ก่อนล้าง `deleted_*` — ใน PUT เดียวกับ FR-6 · `restored_at` = เวลาเซิร์ฟเวอร์, `restored_by` = `caller.name` · บัญชีที่ลบก่อน CR นี้ (`deleted_reason` ไม่มี) → `deleted_reason: null`
- **FR-22** `deletion_history` เป็น **append-only**: ทุกเส้นใน `user-service` ต้องคงรายการเดิมครบ (เหมือน `edge_shelters`, CR-171 FR-2) · `_users/_design/tent_guard` v4 ปฏิเสธ non-admin ที่แก้ `deleted_reason` หรือ `deletion_history` (`USERS_GUARD_DESIGN_VERSION` 3 → 4)
- **FR-23** หน้าแก้ไขผู้ใช้ `/system-management/users/[name]` (SA) และ `/back-office/users/[name]` (ผู้จัดการศูนย์ ตามบัญชีที่หน้านั้นเปิดได้อยู่แล้ว = มี role ในศูนย์ตน) มี section "ประวัติการปิดบัญชี" เมื่อ `deletion_history` ไม่ว่าง · เรียงใหม่ → เก่า · แต่ละรายการ: ปิดเมื่อ (วันที่ พ.ศ. + เวลา), ปิดโดย (`display_name`, ไม่มี → `name`), เหตุผล (`null` → "ไม่ได้บันทึกเหตุผล"), กู้คืนเมื่อ, กู้คืนโดย · ไม่มีประวัติ → ไม่แสดง section
- **FR-24** `GET /api/v1/users/deletion-history?name=` คืน `deletion_history` (ใหม่ → เก่า พร้อมชื่อที่แสดงของผู้ปิด / ผู้กู้คืน) เมื่อผู้เรียกเป็น SA หรือผู้จัดการศูนย์ที่บัญชีมี role ในศูนย์ตน (ดู OD-4) · ผู้ใช้อื่น (รวมเจ้าของบัญชีเองและผู้ประสานงาน) ไม่ได้ · ไม่ใส่ใน `listUsers`
  - **กันที่ระดับแอป (kong, 2026-12-11):** `deletion_history` และ `deleted_reason` ต้องไม่อยู่ใน response ใดที่ผู้ใช้ทั่วไปเรียก ได้แก่ `GET /api/v1/auth/me` (`profilePayload`), `listUsers` (`toSummary`) และสถานะบัญชีอาสาที่ผู้ประสานงานเรียกในหน้าออกสิทธิ์ · มีได้เฉพาะ FR-8 / FR-11 (แถบกู้คืนของ FR-14) และ FR-24 ที่จำกัดสิทธิ์ตามข้างบน · field ถูกเลือกทีละตัวใน `profilePayload` / `toSummary` อยู่แล้ว (allowlist) จึงไม่หลุดเอง — การเพิ่ม field เหล่านี้ใน response ต้องล้มเทสต์ (ดู Acceptance)

### Acceptance

- SA ลบบัญชีอาสา → เปิดหน้าออกสิทธิ์อาสาคนเดิม เห็นว่าบัญชีถูกลบ → กด "กู้คืนบัญชีและออกสิทธิ์" → การ์ดแสดงสิทธิ์ใหม่ · `_users` doc: `deleted_at: null`, `active: true`, `must_change_password: true`
- อาสาเข้าระบบด้วยชื่อเดิม + รหัสเริ่มต้น → ไป `/force-setup` → ตั้งรหัสและคำถามความปลอดภัย → ใช้งานได้ตาม role
- ผู้จัดการศูนย์ A กู้คืนบัญชีที่เคยอยู่ศูนย์ A พร้อม role ศูนย์ A → สำเร็จ · role ของศูนย์อื่นที่บัญชีเคยมีไม่กลับมา
- ผู้จัดการศูนย์ A กู้คืนบัญชีที่ `edge_shelters` ไม่มี A → 403 และ `GET` ได้ `deleted: null`
- ผู้จัดการศูนย์ A กู้คืนพร้อม role ศูนย์ B หรือ `system_admin` → 403
- ผู้ประสานงานจิตอาสาเรียก `GET` / `POST /api/v1/users/restore` → 403
- เบอร์ของบัญชีที่ถูกลบถูกบัญชีอื่นใช้แล้ว → `CONFLICT` และ doc ไม่เปลี่ยน
- กู้คืนบัญชีที่ยังใช้งานอยู่ → `CONFLICT`
- `volunteer_id` ของบัญชีที่ถูกลบผูกกับบัญชีอื่นที่ใช้งานอยู่แล้ว → `CONFLICT` และ doc ไม่เปลี่ยน (FR-5)
- กู้คืนบัญชี `repl:*` หรือ bootstrap admin → `FORBIDDEN` (FR-2)
- ผู้จัดการศูนย์ A กู้คืนพร้อม role `shelter_manager` ของศูนย์ A → 403 (FR-3, `assertCanGrant`)
- จำลอง audit ล้มตอนกู้คืนอาสา → บัญชีกลับเป็นเอกสารเดิมก่อนกู้คืนทั้งก้อน (`deleted_at` ไม่ว่าง, `deletion_history` ไม่เพิ่ม, รหัสผ่านที่ผู้กู้คืนตั้งใช้ไม่ได้) และกู้คืนซ้ำได้ ได้ประวัติ 1 รายการ (FR-7)
- Audit Trail มี `user.restored` พร้อมผู้ทำ
- ลบผู้ใช้โดยไม่กรอกเหตุผล → ปุ่มลบกดไม่ได้ · เรียก `DELETE` ตรงโดยไม่มี `reason` → 400 และ doc ไม่เปลี่ยน · `reason` 4 ตัวอักษร → 400, 5 ตัว → ผ่าน, 500 ตัว → ผ่าน, 501 ตัว → 400 (FR-17)
- ลบพร้อมเหตุผล → doc มี `deleted_at`, `deleted_by`, `deleted_reason` · Audit Trail `user.deleted` แสดงเหตุผล
- กู้คืน → `deletion_history` มี 1 รายการ (ปิดเมื่อ / โดย / เหตุผล / กู้คืนเมื่อ / โดย) และ `deleted_*` เป็น `null` · หน้าแก้ไขผู้ใช้ของ SA และของผู้จัดการศูนย์ที่บัญชีอยู่ แสดง section "ประวัติการปิดบัญชี" · ผู้จัดการศูนย์อื่น / ผู้ประสานงานไม่เห็น
- ลบ → กู้คืน → ลบ → กู้คืน อีกรอบ → `deletion_history` มี 2 รายการ รายการแรกไม่เปลี่ยน
- non-admin พยายาม PUT `_users` doc ตัวเองโดยแก้ `deletion_history` → guard ปฏิเสธ
- `EDGE_MODE=true` → 403
- หลังกู้คืนบัญชีที่มี `deletion_history` แล้วเจ้าของบัญชีเรียก `GET /api/v1/auth/me` และผู้ใช้ทั่วไปเรียก `GET /api/v1/users` → response ไม่มี `deletion_history` และ `deleted_reason` (FR-24)

## Impact

- ข้อมูล: field ใหม่ใน `_users` — `deleted_reason` (str|null), `deletion_history` ([object], append-only) · edge ได้ revision ใหม่ตามปกติ (`edge_shelters` ไม่ลด) · guard v4 ต้อง redeploy design doc ของ `_users`
- API: `DELETE /api/v1/users` ต้องมี `reason` — client เดิมที่ไม่ส่งจะได้ 400 (มีผู้เรียกเดียวคือหน้าผู้ใช้งาน แก้พร้อมกัน)
- ความปลอดภัย: บัญชีที่ถูกลบกลับมาเข้าระบบได้ แต่เฉพาะเมื่อ SA หรือผู้จัดการศูนย์ที่บัญชีเคยอยู่กู้คืน (role ได้เฉพาะศูนย์ตน) และต้องเปลี่ยนรหัสก่อนใช้งาน · OAuth ไม่กลับมาเอง (FR-6 `mfa: null`) · บัตร QR เก่าของ staff ใช้ไม่ได้ · ผู้จัดการกู้คืนแล้วให้ `shelter_manager` ไม่ได้ (FR-3) · ประวัติการปิดบัญชีไม่ถูกส่งไปถึงเจ้าของบัญชีทาง API ของแอป (FR-24)
- schema.md §6: แก้ bullet "ชื่อของบัญชีที่ถูกลบถูกจองถาวร" → จองไว้กับบัญชีเดิม กู้คืนได้โดย SA / ผู้จัดการศูนย์ที่บัญชีเคยอยู่
- CR-259: event `user.restored` เพิ่มในรายการ event ของ entity `user`
- ไม่อยู่ใน CR นี้: หน้ารายการบัญชีที่ถูกลบใน `/system-management/users` (OD-1 → #1683)

## Migration

ไม่ต้อง backfill — field ใหม่เป็น opt (ไม่มี = `null` / `[]`) · บัญชีที่ถูกลบก่อน deploy กู้คืนได้ทันที ได้รายการประวัติที่ `deleted_reason: null` · redeploy `_users/_design/tent_guard` v4 พร้อม deploy

## Open decisions

- **OD-1** ~~หน้ารายการ "บัญชีที่ถูกลบ" + ปุ่มกู้คืนใน `/system-management/users`~~ — **ตัดสินแล้ว 2026-12-09 (@mhapong):** แยกเป็น issue #1683 · CR นี้แก้เฉพาะเส้นอาสาที่เจอบน production + API ที่ใช้ร่วมได้
- **OD-2** ~~ผู้จัดการศูนย์กู้คืนได้ไหม~~ — **ตัดสินแล้ว 2026-12-09 (@mhapong):** ได้ ทั้ง SA และผู้จัดการศูนย์ · ผู้จัดการเฉพาะบัญชีที่ `edge_shelters` มีศูนย์ตน และให้ role ได้เฉพาะศูนย์ตน → FR-1, FR-3, FR-8, FR-11, FR-12, FR-14
- **OD-3** ~~`mfa` ตอนกู้คืน~~ — **ตัดสินแล้ว 2026-12-09 (@mhapong):** ล้างทั้งหมด (`mfa: null`, FR-6) เพราะระหว่างที่ถูกลบ subject เดิมอาจถูกผูกกับบัญชีอื่น ตาม CR-171 FR-8 → คงไว้เสี่ยง subject ซ้ำสองบัญชี · ผู้ใช้ผูก Google / ThaiD ใหม่หลังเข้าระบบ

- **OD-4** ~~ใครเห็นประวัติการปิดบัญชี~~ — **ตัดสินแล้ว 2026-12-09 (@mhapong):** SA (ทุกบัญชี) และผู้จัดการศูนย์ (เฉพาะบัญชีในศูนย์ตน) · ผู้ประสานงานและเจ้าของบัญชีไม่เห็น (กันที่ระดับแอป — ดู FR-24) → FR-8, FR-23, FR-24 (แก้จาก "SA เท่านั้น" ที่ตอบไว้ก่อนหน้าในวันเดียวกัน)
- **OD-5** ~~เหตุผลเป็นข้อความอิสระ หรือเลือกจากรายการ~~ — **ตัดสินแล้ว 2026-12-09 (@mhapong):** ข้อความอิสระ 5–500 ตัวอักษร → FR-17, FR-18 · ถ้าต้องการสถิติค่อยเพิ่มรายการใน CR ถัดไป

## Decision log

- 2026-12-09 — proposed (@mhapong, #1681): เลือก "กู้คืนบัญชีเดิม" แทน "ให้ SA ตั้ง username ใหม่" เพื่อคงประวัติของคนเดิมไว้ใต้ชื่อเดียว · track เป็น draft CR ใน PR docs
- 2026-12-09 — @mhapong: บัญชีที่กู้คืนต้องมี log ว่าเคยถูกปิดเมื่อไหร่ เพราะอะไร ใครปิด → เพิ่ม FR-17–FR-24 (เหตุผลบังคับตอนลบ, `deletion_history` append-only, section ประวัติในหน้าแก้ไขผู้ใช้) + OD-4, OD-5
- 2026-12-09 — @mhapong ตอบ OD-4: ประวัติการปิดบัญชีเห็นเฉพาะ SA · OD-5: เหตุผลเป็นข้อความอิสระ (5–500 ตัวอักษร)
- 2026-12-09 — @mhapong ตอบ OD-1: แยกหน้ารายการบัญชีที่ถูกลบเป็น #1683 · OD-2: SA และผู้จัดการศูนย์กู้คืนได้ (ผู้จัดการเฉพาะบัญชีที่เคยอยู่ศูนย์ตน, role เฉพาะศูนย์ตน) · OD-3: ล้าง `mfa` ทั้งหมด · ผู้ approve CR นี้: @fishcanwalk
- 2026-12-09 — @mhapong แก้ OD-4: ประวัติการปิดบัญชีให้ทั้ง SA และผู้จัดการศูนย์ (เฉพาะบัญชีในศูนย์ตน) เห็น · FR-8 คืน `deletion_history` · FR-23 เพิ่ม section ใน `/back-office/users/[name]`
- 2026-12-11 — kong ตัดสินตอน review PR #1682: เก็บ `deletion_history` บน doc `_users` ต่อไป และกันเจ้าของบัญชีที่ระดับแอป (ไม่ส่งใน `/auth/me`, `listUsers`, สถานะบัญชีอาสาของผู้ประสานงาน) ไม่ย้ายไป DB แยก (FR-24)
- 2026-12-11 — แก้ตามรีวิว PR #1682 (ไม่ใช่การตัดสินใหม่): FR-1 รับ `options` ตัวตรวจอาสา · FR-3 ใช้ `assertCanGrant` ผู้จัดการให้ `shelter_manager` ไม่ได้ · FR-7 ย้อนกลับด้วยการคืนเอกสารก่อนกู้คืนทั้งก้อน · FR-12 `roles` ว่างหรือผิดรูป → 400 · เพิ่ม Acceptance 5 ข้อและขอบความยาวเหตุผล · จัดลำดับ FR ใหม่ (1–13, 14–16, 17–24)
- 2026-12-11 — kong อนุมัติ CR นี้ (PR #1682) · รันเลข CR-273 จาก `draft-restore-deleted-user` · หมวด 01-core (แก้ CR-171) · note amendment ใน CR-171 FR-6 · schema.md §6 ชี้มา CR-273
- 2026-12-23 — @mhapong, **รอ Team Lead ยืนยัน**: VC กู้คืนบัญชีอาสาที่เคยอยู่ศูนย์ตนได้ ด้วย role ที่มีวันหมดเท่านั้น (ขยาย FR-1, FR-3) · FR-24 คงเดิม · รายละเอียดอยู่ใน [CR-221 Decision log 2026-12-23](../06-A-volunteer/CR-221-coordinator-grant-edit-and-roles.md#decision-log)
