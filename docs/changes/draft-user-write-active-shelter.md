---
id: draft
title: จัดการผู้ใช้ (User Management) ตรวจสิทธิ์ SM ในศูนย์ที่ทำงานอยู่ แทนศูนย์แรก
status: proposed
date: 2026-11-11
updated: 2026-12-05
requested_by: RBAC audit follow-ups (#473 → #477 ส่วน user management; #1560 reset-password / staff-card / MFA unlink)
decided_by: <รอเจ้าของโครงการ>
layer: stable # เปลี่ยน authz ของ BFF (ไม่เปลี่ยน _session/envelope) — owner ยืนยัน 2026-11-28
affects:
  - docs/prd/role-permission-matrix.md §3 แถว User Management (ไม่เปลี่ยนตาราง — ดู "Why")
  - frontend/src/lib/server/couch-admin.ts (authorizeUserWrite, assertCanGrant, activeManagerShelter)
  - frontend/src/lib/server/user-service.ts (createOrMergeUser, listUsers, managerMayMutateTarget → updateUser/deleteUser/resetUserPasswordByAdmin/unlinkGoogleMfa/unlinkThaidMfa, การตรวจ permanent_roles)
  - frontend/src/lib/server/staff-card-service.ts (getStaffCardForAdmin, rotateStaffCard) — #1560
  - frontend/src/routes/api/v1/users/+server.ts
  - frontend/src/routes/api/v1/users/reset-password/+server.ts, users/staff-card/+server.ts, users/staff-card/rotate/+server.ts — #1560
  - frontend/src/routes/api/v1/auth/oauth/google/unlink/+server.ts, auth/oauth/thaid/unlink/+server.ts — #1560
  - frontend/src/lib/features/users (users.api, queries, ui: user-create-page, user-edit-page, user-management-page)
  - frontend/src/lib/features/volunteers/application/volunteer-access.ts (ส่งศูนย์ของอาสาสมัครไปกับ listUsers/createUser/updateUser)
  - frontend/src/lib/db/shelter.ts (resolveManagedShelterCode) + 3 หน้า route `back-office/users/**`
  - schema_v ไม่เปลี่ยน
---

# จัดการผู้ใช้ตรวจสิทธิ์ SM ในศูนย์ที่ทำงานอยู่ แทนศูนย์แรก

> **สรุป (TL;DR)**
>
> - **เปลี่ยนอะไร:** งานเขียนผู้ใช้ (สร้าง/merge/แก้/ลบ/ดูรายชื่อผู้ใช้ และรีเซ็ตรหัสผ่าน/ดู-ออก QR บัตรเจ้าหน้าที่/ถอด MFA — #1560) ของ SM ที่ดูแลหลายศูนย์ ต้องตรวจและใช้ศูนย์ที่ระบุใน request (`shelter_code`) แทนศูนย์แรกใน roles
> - **เพื่อใคร/ทำไม:** SM หลายศูนย์ ปัจจุบันถูกผูกกับศูนย์แรก ทำให้จัดการผู้ใช้ของศูนย์อื่นที่ตนเป็น SM ไม่ได้ และ grant ผิดศูนย์ได้
> - **dev ต้อง build:** ส่ง active shelter เข้า `authorizeUserWrite` → service (รวม `staff-card-service`) และให้ UI ส่ง `shelter_code` ทุกคำขอของหน้า users
> - **กระทบ:** ไม่เปลี่ยน schema, ไม่เปลี่ยนตารางสิทธิ์; เปลี่ยนพฤติกรรม API (SM หลายศูนย์ไม่ส่ง `shelter_code` ได้ 422 `VALIDATION`)

## Requirements

- **FR-1** — `authorizeUserWrite` ต้องรับ `requestedShelter` และคืน `shelterCode` ที่ resolve แล้วด้วย `resolveActiveShelter` (เช่นเดียวกับ `authorizeTransfer`, #1205)
- **FR-2** — non-SA ส่ง `shelter_code`: ใช้ศูนย์นั้นเมื่อถือ `shelter_manager` ในศูนย์นั้น ไม่ถือ → `403`
- **FR-3** — non-SA ไม่ส่ง `shelter_code`: นับเฉพาะศูนย์ที่ถือ `shelter_manager` (ไม่นับศูนย์ที่เป็นแค่ staff) — หลายศูนย์ → `422` (`VALIDATION`); ศูนย์เดียว → ใช้ศูนย์นั้น; ไม่มีศูนย์ที่เป็น SM เลย → `403`
- **FR-4** — `createOrMergeUser` (ทาง CONFLICT merge), `listUsers`, `managerMayMutateTarget` (ใช้ใน `updateUser`/`deleteUser`) และการตรวจ `permanent_roles` ใน `updateUser` ต้องใช้ศูนย์ที่ resolve แล้วจาก FR-1 ไม่ใช้ `managerShelterCodes(...)[0]`; `listUsers` ของ SM คืนเฉพาะผู้ใช้ของศูนย์นั้น (เดิมคืนทุกศูนย์ที่ดูแล)
- **FR-5** — SM ต้อง grant/แก้ role ได้เฉพาะ role ที่ขึ้นต้นด้วย `{ศูนย์ที่ resolve}:` (`assertCanGrant` เทียบกับศูนย์ที่ทำงานอยู่ ไม่ใช่ทุกศูนย์ที่ดูแล); กฎเดิม "เฉพาะ staff, ห้าม shelter_manager/system_admin" คงเดิม
- **FR-5a** — SM ห้ามแก้/ลบ/รีเซ็ตรหัสผ่าน/ถอด MFA ของผู้ใช้ที่เป็น `shelter_manager` ใน**ศูนย์ใดก็ได้** (ไม่จำกัดเฉพาะศูนย์ที่ caller ดูแล) เพราะการแก้รวมถึงยึดบัญชีได้ — มีแค่ SA ที่แก้ SM ได้ (รวมถึงการเพิ่ม role ในศูนย์ตนให้ SM ศูนย์อื่น)
- **FR-5b** — โปรไฟล์อาสาสมัครหนึ่งผูกได้บัญชีเดียว: `createOrMergeUser` และ `updateUser` (เมื่อเปลี่ยน `volunteer_id`) ปฏิเสธ (`409`) เมื่อ `volunteer_id` ผูกกับบัญชีอื่นที่ยังไม่ถูกลบอยู่แล้วในศูนย์ใดก็ได้ — เป็นกฎความถูกต้องของข้อมูล ใช้กับ SA ด้วย
- **FR-6** — SA: การตรวจสิทธิ์เดิมทุกประการ (กฎข้อมูล FR-5b ยังใช้)
- **FR-7** — หน้า `user-create-page`, `user-edit-page`, `user-management-page` และ `grantVolunteerAccess` ต้องส่ง `shelter_code` ของศูนย์ที่ active (ของอาสาสมัครสำหรับ `grantVolunteerAccess`) ไปกับทุกคำขอเขียน/อ่านรายชื่อ และไม่ใช้ `shelterCodeFromRoles` (ศูนย์แรก) เลือกศูนย์ — ใช้ศูนย์ที่เลือก ไม่มีก็ศูนย์แรกที่ตนเป็น SM (`resolveManagedShelterCode`); SA ไม่ส่ง
- **FR-8** — route อื่นที่เรียก `authorizeUserWrite` แต่ไม่มีศูนย์ให้ทำงานด้วย (app-config, api-keys, thirdparty-clients, partner-logos, …) ไม่ส่งศูนย์ → ตรวจแค่ "SA หรือ SM" เหมือนเดิม ไม่เปลี่ยนพฤติกรรม — route ของหน้า users ที่กระทำต่อผู้ใช้รายคนอยู่ใน FR-9..13 (#1560)
- **FR-9** — route ต่อไปนี้ต้องอ่าน `?shelter_code=` แล้วส่งเข้า `authorizeUserWrite` (กติกา FR-2/FR-3/FR-6 ใช้ตามเดิม): `POST /api/v1/users/reset-password`, `GET /api/v1/users/staff-card`, `POST /api/v1/users/staff-card/rotate`, `POST /api/v1/auth/oauth/google/unlink` และ `POST /api/v1/auth/oauth/thaid/unlink` (เฉพาะกรณีถอดของผู้อื่น — ถอดของตนเอง ไม่ส่ง `name` หรือ `name` = ตนเอง ไม่ผ่าน `authorizeUserWrite` และไม่เปลี่ยน)
- **FR-10** — `resetUserPasswordByAdmin`, `unlinkGoogleMfa`, `unlinkThaidMfa` ของ non-SA ต้องตรวจเป้าหมายกับศูนย์ที่ resolve จาก FR-9: เป้าหมายต้องมี `shelter:{ศูนย์นั้น}` ไม่มี → `403`; FR-5a (ห้ามแตะ SM ทุกศูนย์) ใช้ต่อ
- **FR-11** — `getStaffCardForAdmin` ของ non-SA: เป้าหมายต้องมี `shelter:{ศูนย์ที่ resolve}` และไม่เป็น SA/SM ของศูนย์ใด ไม่ผ่าน → `403` (เดิม: อยู่ในศูนย์ใดก็ได้ที่ caller ดูแล)
- **FR-12** — `rotateStaffCard` ของ non-SA: เป้าหมายต้องมี `shelter:{ศูนย์ที่ resolve}` **และ** ทุกศูนย์ของเป้าหมายต้องเป็นศูนย์ที่ caller ถือ `shelter_manager` (QR ใช้ข้ามศูนย์ การออกใหม่ทำให้บัตรเดิมในทุกศูนย์ใช้ไม่ได้) และไม่เป็น SA/SM ของศูนย์ใด ไม่ผ่าน → `403`
  > [NEEDS DECISION: เงื่อนไข "ทุกศูนย์ของเป้าหมายต้องอยู่ในศูนย์ที่ caller ดูแล" คงไว้ตามโค้ดเดิม (ผลคือ SM ศูนย์เดียวออก QR ใหม่ให้ staff ที่อยู่หลายศูนย์ไม่ได้) — หรือให้ตรวจแค่ศูนย์ที่ resolve เหมือน FR-11]
- **FR-13** — client: `adminResetPassword`, `getStaffCard`, `rotateStaffCard`, `unlinkGoogleMfa`, `unlinkThaidMfa` (`features/users/data/users.api.ts`) ต้องรับ `shelterCode` และส่งเป็น `?shelter_code=` เมื่อมีค่า; `user-management-page` ส่งศูนย์เดียวกับที่ใช้กับ `/api/v1/users` (`requestShelter`); SA ไม่ส่ง

## Acceptance

- SM ถือ `SH001:shelter_manager` + `SH002:shelter_manager` ทำงานใน SH002: สร้าง/แก้/ลบผู้ใช้ของ SH002 สำเร็จ (ก่อนแก้ถูกตรวจกับ SH001)
- ผู้ใช้ที่เป็น `shelter_manager` ใน SH002 แต่เป็นแค่ staff ใน SH001 ขอ `shelter_code=SH001` → `403` และไม่มีการเขียน `_users`
- SM หลายศูนย์ไม่ส่ง `shelter_code` → `422` (`VALIDATION`)
- SM พยายามตั้ง `permanent_roles` ของศูนย์อื่นนอกศูนย์ที่ resolve → `403`
- SA ทำงานเหมือนเดิม; test เดิมของ `/api/v1/users` ผ่าน
- SM หลายศูนย์ทำงานใน SH002 ขอ grant role ของ SH001 (ศูนย์ที่ตนก็ดูแล) → `403`
- SM ของ SH002 **ศูนย์เดียว** (หรือ SH001+SH002) เปลี่ยนรหัสผ่าน / รีเซ็ตรหัสผ่าน / ถอด Google MFA ของผู้ใช้ที่เป็น `SH001:shelter_manager` + `SH002:registration_staff` → `403` ไม่มีการเขียน
- SM ของ SH002 ที่เป็นแค่ staff ใน SH001 ไม่ส่ง `shelter_code` → ใช้ SH002
- สร้างบัญชีที่สอง หรือแก้บัญชีเดิมให้ผูกโปรไฟล์อาสาสมัครที่ผูกบัญชีอื่นแล้ว → `409` ไม่มีการเขียน
- มี test ฝั่ง server ครบทุก FR-1..5 และ test ว่า users API client กับ `grantVolunteerAccess` ส่ง `shelter_code`
- (#1560) SM ของ SH001 + SH002 ทำงานใน SH002 (`shelter_code=SH002`): รีเซ็ตรหัสผ่าน / ดูบัตร / ถอด Google หรือ ThaID MFA ของ staff ใน SH002 → สำเร็จ (ก่อนแก้ได้ `403` เพราะ resolve เป็น SH001)
- (#1560) SM เดียวกันทำงานใน SH002 กระทำต่อ staff ที่อยู่ใน SH001 อย่างเดียว ผ่านทั้ง 5 route → `403` และไม่มีการเขียน `_users` (ก่อนแก้ผ่าน)
- (#1560) SM หลายศูนย์เรียก 5 route โดยไม่ส่ง `shelter_code` → `422` (`VALIDATION`); SM ศูนย์เดียวไม่ส่ง → ใช้ศูนย์นั้น
- (#1560) ผู้ใช้ถอด MFA ของตนเองโดยไม่ส่ง `shelter_code` → สำเร็จเหมือนเดิม
- (#1560) มี test ฝั่ง server ของ FR-9..12 กรณี SM หลายศูนย์ทุก route และ test ว่า client ใน FR-13 ส่ง `shelter_code`

## Why

- #473 audit พบว่า BFF ตรวจ capability จาก "ศูนย์ใดก็ได้" แต่ทำงานกับศูนย์แรกใน roles; #1205 แก้ donations/referral/transfer แล้ว #1327 แก้ `stock/incoming` ส่วน user management ยังค้าง (บันทึกใน `docs/plans/rbac-audit-follow-ups-473-2026-10-30.md`)
- **spec เดิมกำหนดสิทธิ์รายศูนย์อยู่แล้ว:** `role-permission-matrix.md` แถว User Management ช่อง SM = `scope` ("สร้าง/แก้ไขผู้ใช้ประจำศูนย์ตน") และ §ข้ามหลายศูนย์ ระบุเป้าหมาย "ไม่มี Privilege Bleeding" การเปลี่ยนนี้จึงเป็นการทำให้ implementation ตรง spec ไม่ได้เพิ่มหรือลดสิทธิ์ที่ตารางกำหนด
- ถือเป็น **implementation ตาม spec เดิม** จึง track เป็น CR แบบเบา (ตัดสิน 2026-11-24)

## Impact

- **API:** `/api/v1/users` (GET/POST/PUT/DELETE) รับ `?shelter_code=`; SM หลายศูนย์ไม่ส่ง → `422` `VALIDATION` (เดิมตกไปศูนย์แรกเงียบ ๆ); `GET` ของ SM คืนเฉพาะศูนย์ที่ระบุ (เดิมทุกศูนย์ที่ดูแล)
- **UI:** 3 หน้า users + `grantVolunteerAccess` ส่ง `shelter_code`
- **ไม่กระทบ:** schema, `_users` doc shape, ตารางสิทธิ์, `validate_doc_update`
- **ตรวจแล้ว:** `grantCoordinatorRole` / `revokeCoordinatorGrant` (#1044) ไม่ใช้ `managerShelterCodes(...)[0]` จึงไม่แก้
- **API (#1560):** reset-password, staff-card, staff-card/rotate, Google/ThaID unlink (ของผู้อื่น) รับ `?shelter_code=`; SM หลายศูนย์ไม่ส่ง → `422`; SM กระทำต่อผู้ใช้นอกศูนย์ที่ทำงานอยู่ → `403` (เดิมผ่านถ้าอยู่ในศูนย์ใดก็ได้ที่ดูแล)
- **ไม่อยู่ใน CR นี้:** `listShelterStaffDirectory` (รับ `code` จาก URL และผ่าน `requireShelterScopeOrSA` อยู่แล้ว); `/api/v1/users/staff-card/resolve` (สแกนบัตร ไม่ใช่งานจัดการผู้ใช้); `resolveActiveShelter` นับทุก `shelter:` role ตอนไม่ระบุศูนย์ และข้อความ `422` vs `403` ของ SM gate-only (บันทึกใน #1560 ว่าอยู่นอก scope)
- **แยก PR:** ทำเป็น 2 commit ได้ (1) server + test (2) UI — ถ้าปล่อย (1) เดี่ยว SM หลายศูนย์จะได้ `422` บนหน้าผู้ใช้จนกว่า (2) จะตามมา จึงควร merge พร้อมกัน

## Migration

N/A — ไม่เปลี่ยนรูป doc ที่ persist; ไม่ bump `schema_v`

## Decision log

- 2026-11-11 — proposed (วิธี track = CR file ตามที่เจ้าของโครงการเลือก)
- 2026-11-13 — เติม scope ตามที่ implement จริง (listUsers, assertCanGrant, volunteer-access); เลขที่ CR ให้ lead รันตอน PR (ยังเป็น `draft`)
- 2026-11-24 — ผู้รับผิดชอบเลือก: ถือเป็น implementation ตาม spec เดิม, track เป็น CR แบบเบา (ไฟล์นี้)
- 2026-11-26 — แก้ตาม review PR #1523: เพิ่ม FR-5a (กัน SM แก้ SM ในทุกศูนย์ที่ดูแล), FR-5b (กัน volunteer_id ซ้ำฝั่ง server), FR-7 ใช้ `resolveManagedShelterCode` ในหน้า route ด้วย; แก้ status code `400` → `422` ให้ตรงกับ `VALIDATION`; owner ตัดสินให้ FR-8 คงเดิมและติดตาม route ที่เหลือใน #1560
- 2026-11-28 — แก้ตาม review รอบ 2 ของ PR #1523: FR-5a ขยายเป็นกัน SM ของ**ทุกศูนย์** (owner เลือกกันทุกการแก้ ไม่แยกเฉพาะ credential); FR-5b ครอบ `updateUser` และระบุว่าใช้กับ SA; FR-6 จำกัดเป็นการตรวจสิทธิ์; FR-3 นับเฉพาะศูนย์ที่เป็น SM และ SM ไม่มีศูนย์ → `403`; owner ยืนยัน `layer: stable`
- 2026-12-05 — owner เลือกขยาย CR นี้ (แทนการเปิด CR ใหม่) ให้ครอบ #1560: แก้ FR-8, เพิ่ม FR-9..13 และ Acceptance ของ reset-password / staff-card / MFA unlink; FR-12 รอ owner ตัดสิน (NEEDS DECISION)
