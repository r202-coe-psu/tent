---
id: draft
title: กู้คืนบัญชีผู้ใช้ที่ถูกลบ (soft delete) โดย SA — แก้ CR-171 FR-6
status: proposed
date: 2026-12-09
updated: 2026-12-09
requested_by: "@mhapong (#1681 — พบบน production)"
decided_by: <รอ @Jackyzaz>
layer: stable
amends: CR-171 FR-6 (ชื่อที่ถูกลบถูกจองถาวร → จองไว้กับบัญชีเดิม กู้คืนได้โดย SA)
affects:
  - docs/data/schema.md §6 (`_users` — กฎการลบ/กู้คืน; ไม่มี field ใหม่, ไม่ bump `schema_v` เพราะ `_users` ไม่มี envelope)
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md (FR-6 — note amendment เมื่อ approve)
  - docs/changes/01-core/CR-259-audit-log.md (event ใหม่ `user.restored`)
  - frontend/src/lib/server/user-service.ts (`restoreUser`, `readDeletedUser`, ข้อความ `DeletedNameConflictError`)
  - frontend/src/routes/api/v1/users/restore/+server.ts (ใหม่ — `GET` สถานะ + `POST` กู้คืน, SA เท่านั้น)
  - frontend/src/lib/features/audit-log/domain/audit-event.ts (`userRestored`)
  - frontend/src/lib/features/users/data (client ของ restore endpoint) + barrel
  - frontend/src/lib/features/volunteers/ui/volunteer-access-dialog.svelte + application/volunteer-access.ts (ทางกู้คืนในหน้าออกสิทธิ์)
  - tests: user-service.test.ts, api/v1/users/restore server test, volunteer-access-dialog.dom.test.ts
related:
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md
  - CR-221 (volunteer access — FR-10 บัญชีที่มีอยู่แล้ว, A1-7 ยืนยันตัวตนก่อนออกสิทธิ์)
  - docs/changes/01-core/CR-259-audit-log.md
---

# กู้คืนบัญชีผู้ใช้ที่ถูกลบโดย SA

> **สรุป (TL;DR):**
>
> - SA กู้คืนบัญชีที่ถูกลบ (soft delete ตาม CR-171) ได้ โดยคงชื่อเดิม — ไม่ต้องตั้งชื่อใหม่ audit trail เดิมยังอ้างคนเดิม
> - กู้คืน = PUT doc เดิมในครั้งเดียว: ล้าง `deleted_at`/`deleted_by`, `active: true`, ใส่ `roles` ที่ SA เลือก, ตั้งรหัสผ่านใหม่ + บังคับเปลี่ยนตอนเข้าครั้งแรก
> - หน้าออกสิทธิ์อาสา (`volunteer-access-dialog`) บอก SA ว่าบัญชีเดิมถูกลบ และมีปุ่ม "กู้คืนบัญชีและออกสิทธิ์"
> - ไม่มี field ใหม่ · ไม่ bump `schema_v` · เพิ่ม audit event `user.restored` · แก้ CR-171 FR-6 (layer stable — ต้อง review)

## ปัญหาที่พบ

- บน production: SA ออกสิทธิ์ให้อาสาสมัคร แล้วลบบัญชีนั้นที่หน้าผู้ใช้งาน ต่อมาออกสิทธิ์ให้อาสาคนเดิมอีกครั้งที่ `/back-office/volunteers?tab=people` → บันทึกแล้วได้ "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว กรุณาใช้ชื่ออื่น" (#1681)
- `deleteUser` (`user-service.ts`) ไม่ได้ลบ doc แต่ soft delete ตาม CR-171 FR-3 · `createUser` ตอบ `CONFLICT` ให้ชื่อที่ doc มี `deleted_at` ตาม FR-6 ("ชื่อที่ถูกลบถูกจองถาวร, กู้คืนบัญชี = ฟีเจอร์แยก ไม่อยู่ใน CR นี้") — ฟีเจอร์กู้คืนยังไม่มี
- หน้าออกสิทธิ์ของ SA ถือว่ามีบัญชีจาก `volunteer.user_name` ของโปรไฟล์ (`volunteer-access-dialog.svelte:103`) ซึ่งยังชี้บัญชีที่ถูกลบ จึงแสดง username แบบแก้ไม่ได้ แล้วพยายามสร้างชื่อเดิม → SA ไม่มีทางออกผ่าน UI
- การ์ดอาสาแสดง "ยังไม่มีบัญชีระบบ" (บัญชีที่ถูกลบไม่นับ — ถูกต้องตาม FR-5) ผู้ใช้จึงไม่รู้ว่าติดเพราะบัญชีเดิมถูกลบ

## ทำไมต้องแก้

- **อาสาที่ถูกลบบัญชีกลับมาทำงานไม่ได้:** ลบผิดหรืออาสากลับมาช่วยรอบใหม่ เกิดได้บ่อยในงานอาสา แต่ตอนนี้ต้องตั้ง username ใหม่ และ SA ทำในหน้านี้ไม่ได้เลย
- **ชื่อใหม่ทำให้ประวัติแตกเป็นสองคน:** audit log, `role_grant` และ `shift_assignment` อ้างบัญชีด้วย `name` — ออกบัญชีชื่อใหม่ให้คนเดิม ประวัติของคนเดียวกันจะแยกเป็นสองบัญชี ซึ่งเป็นเหตุผลเดียวกับที่ CR-171 จองชื่อไว้
- **CR-171 ตั้งใจให้กู้คืนเป็นฟีเจอร์แยกอยู่แล้ว:** ตัวกู้คืนแก้ทั้งสองข้อโดยไม่ต้องยอมให้ชื่อที่ถูกลบถูกเอาไปใช้กับคนอื่น

### เหตุผลที่เลือกแนวทางนี้

- **กู้คืน ไม่ใช่ปล่อยชื่อคืน:** ถ้าปล่อยให้สร้างชื่อเดิมใหม่ (ทับ doc) audit ที่อ้างชื่อนั้นจะชี้คนละคนได้ — กู้คืนคงความหมายเดิม: ชื่อนี้ = คนนี้
- **SA เท่านั้น:** บัญชีหนึ่งถือ role ได้หลายศูนย์ และ doc ที่ถูกลบยังเก็บ PII ของคนนั้น การกู้คืนทั้งบัญชีจึงเป็นงานระดับระบบ (ผู้จัดการศูนย์เปิด → ดู OD-2)
- **กู้คืนพร้อม roles ในครั้งเดียว:** บัญชีที่กลับมาแบบ `roles: []` เข้าระบบได้แต่ใช้อะไรไม่ได้ และอาสาที่ไม่มี capability ผิดกติกา CR-221 — PUT เดียวไม่มีช่วงที่บัญชีค้างกลางทาง
- **รหัสผ่านใหม่ + บังคับเปลี่ยน:** รหัสเดิมถูกสุ่มทิ้งตอนลบ (FR-3) และไม่ควรมีใครรู้ — ใช้กติกาเดียวกับสร้างบัญชีใหม่

## Change

**Before:** บัญชีที่ `deleted_at` ไม่ว่างกลับมาใช้ไม่ได้ทุกทาง · สร้างชื่อเดิม → `CONFLICT` "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว กรุณาใช้ชื่ออื่น"

**After:** SA กู้คืนบัญชีนั้นได้ (คงชื่อ) · สร้างชื่อเดิมยังเป็น `CONFLICT` (ห้ามเขียนทับ doc — FR-6 ส่วนนี้คงเดิม) แต่ข้อความชี้ทางกู้คืน

### Requirements — server

- **FR-1** `restoreUser(name, input, caller)` ใน `user-service.ts` — `caller.isSA` เท่านั้น อื่น ๆ → `FORBIDDEN`
- **FR-2** อ่าน doc ด้วย `readUserDocIncludingDeleted` · ไม่มี doc → `NOT_FOUND` · `deleted_at` ว่าง (บัญชีปกติ) → `CONFLICT` "บัญชีนี้ยังใช้งานอยู่" · `repl:*` / bootstrap admin → `FORBIDDEN`
- **FR-3** `input` = `{ roles, password }` — `roles` ตรวจด้วยกติกาเดียวกับ `createOrMergeUser`:
  - อาสา (`personnel_type: volunteer`) ต้องมี capability ทุกศูนย์ที่ได้ `shelter:{code}`
  - อาสาที่ได้ role ในศูนย์ต้องยืนยันตัวตนในศูนย์นั้นแล้ว (`verifyVolunteerRoles`, CR-221 A1-7)
  - `roles` ว่าง → `VALIDATION` (กู้คืนต้องให้สิทธิ์อย่างน้อยหนึ่งศูนย์ หรือ `system_admin`)
- **FR-4** `password` ตรวจด้วย `validateProvisionedPassword` แบบเดียวกับสร้างบัญชี (อาสาใช้เบอร์มือถือเป็นรหัสเริ่มต้นได้)
- **FR-5** ตรวจก่อนเขียน (ข้อใดไม่ผ่าน → `CONFLICT` พร้อมข้อความบอกสาเหตุ, ไม่เขียนอะไร):
  - `phone` ของ doc ถูกบัญชีที่ยังใช้งานอยู่ใช้แล้ว (`assertPhoneAvailable` — ระหว่างที่ถูกลบ เบอร์ไม่ถูกจอง ตาม CR-171 FR-7)
  - `volunteer_id` ของ doc ผูกกับบัญชีอื่นที่ยังใช้งานอยู่แล้ว (`assertVolunteerProfileUnlinked`)
- **FR-6** เขียนด้วย PUT เดียวบน doc เดิม (`_rev` ล่าสุด, 409 → ตอบ `CONFLICT` ให้ลองใหม่):
  - `deleted_at: null`, `deleted_by: null`, `active: true`
  - `roles` ตาม FR-3, `shelter_id` = `shelterCodeFromRoles(roles)`, `edge_shelters` = `mergeEdgeShelters` (CR-171 FR-1/FR-2)
  - `password` ตาม FR-4, `must_change_password: true`, `security_question: null` (ตั้งใหม่ใน `/force-setup`)
  - `mfa: null` — ผูก Google / ThaiD ใหม่หลังเข้าระบบ (ดู OD-3)
  - บัญชี staff (ไม่มี `volunteer_id` และ `personnel_type ≠ volunteer`): `staff_token_hash` ใหม่จาก `mintStaffTokenHash` — บัตร QR ใบเก่าใช้ไม่ได้
  - field อื่น (`name`, `display_name`, `personnel_type`, `volunteer_id`, `phone`, `email`, `consent`, …) คงเดิม
- **FR-7** อาสาที่กู้คืนพร้อม role ประจำศูนย์ บันทึก `auditPermanentRoles` เหมือนการสร้าง (fail-closed: audit ไม่สำเร็จ → PUT doc กลับเป็นสถานะถูกลบ แล้วโยน error)
- **FR-8** `readDeletedUser(name, caller)` — SA เท่านั้น · คืน `{ name, display_name, personnel_type, volunteer_id, deleted_at, deleted_by }` ของ doc ที่ถูกลบ หรือ `null` ถ้าไม่ได้ถูกลบ / ไม่มี · ไม่คืน PII อื่น
- **FR-9** `EDGE_MODE=true` → ทั้ง `restoreUser` และ endpoint ตอบ 403 เหมือนเส้นเขียน `_users` อื่น (CR-171 FR-13/FR-15)
- **FR-10** ข้อความ `DeletedNameConflictError` เปลี่ยนเป็น "ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว ให้ผู้ดูแลระบบกู้คืนบัญชี หรือใช้ชื่ออื่น" (ยังเป็น `CONFLICT`, ยังไม่ merge)

### Requirements — API

- **FR-11** `GET /api/v1/users/restore?name=` → `{ deleted: null | { … FR-8 } }` · non-SA → 403
- **FR-12** `POST /api/v1/users/restore` body `{ name, roles, password }` → `{ ok: true }` · non-SA → 403 · error map ตาม `serviceError` เดิม
- **FR-13** กู้คืนสำเร็จ → `recordAuditedWrites` event ใหม่ `user.restored` (`action: 'update'`, `entityType: 'user'`, `entityId: name`, before/after ไม่มี `password`/`salt`/`derived_key`) · shelter codes = `auditShelterCodesFromRoles(roles)`

### Requirements — หน้าออกสิทธิ์อาสา (SA)

- **FR-14** SA เปิดหน้าออกสิทธิ์ของอาสาที่ `volunteer.user_name` ไม่ว่าง → เรียก FR-11 · ถ้าบัญชีนั้นถูกลบ:
  - ไม่แสดง "บัญชีนี้มีอยู่แล้ว การออกสิทธิ์ไม่เปลี่ยนรหัสผ่านเดิม"
  - แสดงแถบ "บัญชี `<name>` ถูกลบเมื่อ `<วันที่ พ.ศ.>` — กู้คืนบัญชีเดิมแล้วออกสิทธิ์"
  - username แสดงแบบอ่านอย่างเดียว (ชื่อเดิม) · มีช่องรหัสผ่านเริ่มต้น (ค่าเริ่ม = เบอร์มือถือ ตามกติกาเดิมของหน้า)
  - ปุ่มบันทึกเป็น "กู้คืนบัญชีและออกสิทธิ์" → เรียก FR-12 ด้วย `roles` ของศูนย์นี้ + role ที่เลือก
- **FR-15** กู้คืนสำเร็จ → toast "กู้คืนบัญชี (`<name>`) และออกสิทธิ์แล้ว" · โหลดสถานะการ์ดใหม่ (ขึ้นสถานะมีสิทธิ์)
- **FR-16** error จาก FR-5 แสดงเป็น toast + ข้อความใต้ปุ่ม (เช่น "เบอร์นี้ถูกบัญชีอื่นใช้แล้ว") ไม่ปิดหน้า

### Acceptance

- SA ลบบัญชีอาสา → เปิดหน้าออกสิทธิ์อาสาคนเดิม เห็นว่าบัญชีถูกลบ → กด "กู้คืนบัญชีและออกสิทธิ์" → การ์ดแสดงสิทธิ์ใหม่ · `_users` doc: `deleted_at: null`, `active: true`, `must_change_password: true`
- อาสาเข้าระบบด้วยชื่อเดิม + รหัสเริ่มต้น → ไป `/force-setup` → ตั้งรหัสและคำถามความปลอดภัย → ใช้งานได้ตาม role
- ผู้จัดการศูนย์ / ผู้ประสานงานเรียก `POST /api/v1/users/restore` → 403
- เบอร์ของบัญชีที่ถูกลบถูกบัญชีอื่นใช้แล้ว → `CONFLICT` และ doc ไม่เปลี่ยน
- กู้คืนบัญชีที่ยังใช้งานอยู่ → `CONFLICT`
- Audit Trail มี `user.restored` พร้อมผู้ทำ
- `EDGE_MODE=true` → 403

## Impact

- ข้อมูล: แก้ doc `_users` ที่มีอยู่ ไม่มี field ใหม่ · edge ได้ revision ใหม่ตามปกติ (`edge_shelters` ไม่ลด)
- ความปลอดภัย: บัญชีที่ถูกลบกลับมาเข้าระบบได้ แต่เฉพาะเมื่อ SA กู้คืน และต้องเปลี่ยนรหัสก่อนใช้งาน · OAuth ไม่กลับมาเอง (FR-6 `mfa: null`) · บัตร QR เก่าของ staff ใช้ไม่ได้
- schema.md §6: แก้ bullet "ชื่อของบัญชีที่ถูกลบถูกจองถาวร" → จองไว้กับบัญชีเดิม กู้คืนได้โดย SA
- CR-259: event `user.restored` เพิ่มในรายการ event ของ entity `user`
- ไม่อยู่ใน CR นี้: หน้ารายการบัญชีที่ถูกลบใน `/system-management/users` (OD-1)

## Migration

N/A — ไม่เปลี่ยนรูปเอกสาร · บัญชีที่ถูกลบอยู่แล้วกู้คืนได้ทันทีหลัง deploy

## Open decisions

- **OD-1** หน้ารายการ "บัญชีที่ถูกลบ" + ปุ่มกู้คืนใน `/system-management/users` (สำหรับบัญชี staff) — **เสนอ:** แยกเป็น issue ถัดไป CR นี้แก้เฉพาะเส้นอาสาที่เจอบน production + API ที่ใช้ร่วมได้
- **OD-2** ผู้จัดการศูนย์กู้คืนได้ไหม (เฉพาะบัญชีที่ `edge_shelters` มีศูนย์ตน) — **เสนอ:** ไม่ได้ SA เท่านั้น · ผู้จัดการเห็นข้อความ FR-10
- **OD-3** `mfa` ตอนกู้คืน: ล้างทั้งหมด หรือคงไว้เฉพาะ `subject` ที่ไม่ถูกบัญชีอื่นผูกแล้ว — **เสนอ:** ล้างทั้งหมด (ระหว่างถูกลบ subject เดิมอาจถูกผูกกับบัญชีอื่น ตาม CR-171 FR-8 → คงไว้เสี่ยง subject ซ้ำสองบัญชี)

## Decision log

- 2026-12-09 — proposed (@mhapong, #1681): เลือก "กู้คืนบัญชีเดิม" แทน "ให้ SA ตั้ง username ใหม่" เพื่อคงประวัติของคนเดิมไว้ใต้ชื่อเดียว · track เป็น draft CR ใน PR docs
