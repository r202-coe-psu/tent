---
id: draft
title: จัดการผู้ใช้ (User Management) ตรวจสิทธิ์ SM ในศูนย์ที่ทำงานอยู่ แทนศูนย์แรก
status: proposed
date: 2026-11-11
updated: 2026-12-09
requested_by: RBAC audit follow-ups (#473 → #477 ส่วน user management; #1560 reset-password / staff-card / MFA unlink)
decided_by: <รอเจ้าของโครงการ>
layer: stable # เปลี่ยน authz ของ BFF (ไม่เปลี่ยน _session/envelope) — owner ยืนยัน 2026-11-28
affects:
  - docs/prd/role-permission-matrix.md §3 แถว User Management (ไม่เปลี่ยนตาราง — ดู "Why")
  - docs/prd/role-permission-matrix.md §3.1 บัตร QR เจ้าหน้าที่ (FR-11 แคบลง — รอ owner ยืนยัน)
  - docs/data/api-contract.md §2.5 บัตร QR เจ้าหน้าที่ และ blockquote กติกา user management ใน §3 (ยังไม่มี reset-password)
  - docs/data/password-policy.md §2 (SM รีเซ็ตรหัสผ่านให้ผู้ใช้ — เพิ่มเงื่อนไขศูนย์ที่ resolve)
  - frontend/src/lib/server/couch-admin.ts (authorizeUserWrite, assertCanGrant, activeManagerShelter)
  - frontend/src/lib/server/user-service.ts (createOrMergeUser, listUsers, managerMayMutateTarget → updateUser/deleteUser/resetUserPasswordByAdmin/unlinkGoogleMfa/unlinkThaidMfa, การตรวจ permanent_roles)
  - frontend/src/lib/server/staff-card-service.ts (getStaffCardForAdmin, rotateStaffCard) — #1560
  - frontend/src/routes/api/v1/users/+server.ts
  - frontend/src/routes/api/v1/users/reset-password/+server.ts, users/staff-card/+server.ts, users/staff-card/rotate/+server.ts — #1560
  - frontend/src/routes/api/v1/auth/oauth/google/unlink/+server.ts, auth/oauth/thaid/unlink/+server.ts — #1560
  - frontend/src/lib/features/users (users.api, queries, ui: user-create-page, user-edit-page, user-management-page)
  - frontend/src/lib/features/users/index.ts (barrel — FR-13 เปลี่ยน signature ของ getStaffCard, rotateStaffCard, adminResetPassword, unlinkGoogleMfa, unlinkThaidMfa)
  - frontend/src/lib/features/volunteers/application/volunteer-access.ts (ส่งศูนย์ของอาสาสมัครไปกับ listUsers/createUser/updateUser)
  - frontend/src/lib/db/shelter.ts (resolveManagedShelterCode) + 3 หน้า route `back-office/users/**`
  - schema_v ไม่เปลี่ยน
---

# จัดการผู้ใช้ตรวจสิทธิ์ SM ในศูนย์ที่ทำงานอยู่ แทนศูนย์แรก

> **สรุป (TL;DR)**
>
> - **สถานะ:** FR-1..7 merged (#1523, `28fba4ec9`) · FR-5 ส่วน prefix ของ role และ FR-8..13 รอ build (#1560)
> - **เปลี่ยนอะไร:** งานเขียนผู้ใช้ (สร้าง/merge/แก้/ลบ/ดูรายชื่อผู้ใช้ และรีเซ็ตรหัสผ่าน/ดู-ออก QR บัตรเจ้าหน้าที่/ถอด MFA — #1560) ของ SM ที่ดูแลหลายศูนย์ ต้องตรวจและใช้ศูนย์ที่ระบุใน request (`shelter_code`) แทนศูนย์แรกใน roles
> - **เพื่อใคร/ทำไม:** SM หลายศูนย์ ปัจจุบันถูกผูกกับศูนย์แรก ทำให้จัดการผู้ใช้ของศูนย์อื่นที่ตนเป็น SM ไม่ได้ และ grant ผิดศูนย์ได้
> - **dev ต้อง build (ที่เหลือ):** route ของ #1560 (FR-9..13) ส่ง active shelter เข้า `authorizeUserWrite` → service (รวม `staff-card-service`) และ client ส่ง `shelter_code`; `assertCanGrant` ตรวจ prefix ของทุก role (FR-5)
> - **กระทบ:** ไม่เปลี่ยน schema; เปลี่ยนพฤติกรรม API (SM หลายศูนย์ไม่ส่ง `shelter_code` ได้ 422 `VALIDATION`); FR-11 แคบกว่าตาราง §3.1 (รอ owner ยืนยัน)

## Why

- #473 audit พบว่า BFF ตรวจ capability จาก "ศูนย์ใดก็ได้" แต่ทำงานกับศูนย์แรกใน roles; #1205 แก้ donations/referral/transfer แล้ว #1327 แก้ `stock/incoming`; user management แก้ route หลัก `/api/v1/users` แล้วใน #1523 (FR-1..7) เหลือ route รายบุคคล (reset-password, staff-card, MFA unlink) ที่ติดตามใน #1560
- **spec เดิมกำหนดสิทธิ์รายศูนย์อยู่แล้ว:** `role-permission-matrix.md` แถว User Management ช่อง SM = `scope` ("สร้าง/แก้ไขผู้ใช้ประจำศูนย์ตน") และ §1.2 (Compound Scoped Roles) ระบุเป้าหมาย "ไม่มี Privilege Bleeding" การเปลี่ยนนี้จึงเป็นการทำให้ implementation ตรง spec ไม่ได้เพิ่มหรือลดสิทธิ์ที่ตารางกำหนด — ยกเว้น FR-11 ที่แคบกว่า §3.1 (ดู Open questions)
- ถือเป็น **implementation ตาม spec เดิม** จึง track เป็น CR แบบเบา (ตัดสิน 2026-11-24)

## Change

### นิยามคำ

- **SA** — ผู้ใช้ที่ `isSystemAdmin(roles)` เป็นจริง คือถือ `system_admin` หรือ CouchDB `_admin` (`frontend/src/lib/auth/roles.ts`)
- **SM** — ผู้ใช้ที่ถือ `{code}:shelter_manager` อย่างน้อยหนึ่งศูนย์และไม่ใช่ SA
- **active shelter / ศูนย์ที่ resolve** — ค่า `?shelter_code=` ที่ UI ส่งมากับ request หลังผ่าน `resolveActiveShelter` (หรือศูนย์เดียวที่ SM ดูแลเมื่อไม่ส่ง ตาม FR-3) ไม่ใช่สถานะ session ฝั่งเซิร์ฟเวอร์

### Requirements

- **FR-1** — `authorizeUserWrite` ต้องรับ `requestedShelter` และคืน `shelterCode` ที่ resolve แล้วด้วย `resolveActiveShelter` (เช่นเดียวกับ `authorizeTransfer`, #1205)
- **FR-2** — non-SA ส่ง `shelter_code`: ใช้ศูนย์นั้นเมื่อถือ `shelter_manager` ในศูนย์นั้น ไม่ถือ → `403`
- **FR-3** — non-SA ไม่ส่ง `shelter_code`: นับเฉพาะศูนย์ที่ถือ `shelter_manager` (ไม่นับศูนย์ที่เป็นแค่ staff) — หลายศูนย์ → `422` (`VALIDATION`); ศูนย์เดียว → ใช้ศูนย์นั้น; ไม่มีศูนย์ที่เป็น SM เลย → `403`
- **FR-4** — `createOrMergeUser` (ทาง CONFLICT merge), `listUsers`, `managerMayMutateTarget` (ใช้ใน `updateUser`/`deleteUser`) และการตรวจ `permanent_roles` ใน `updateUser` ต้องใช้ศูนย์ที่ resolve แล้วจาก FR-1 ไม่ใช้ `managerShelterCodes(...)[0]`; `listUsers` ของ SM คืนเฉพาะผู้ใช้ของศูนย์นั้น (เดิมคืนทุกศูนย์ที่ดูแล)
- **FR-5** — SM grant/แก้ role ได้เฉพาะเมื่อ **ทุก role ที่มี prefix ศูนย์** (ทั้ง `shelter:{code}` และ `{code}:<capability>`) เป็นศูนย์ที่ resolve; มี role ของศูนย์อื่นแม้แต่ตัวเดียว → `403`; กฎเดิม "เฉพาะ staff, ห้าม shelter_manager/system_admin" คงเดิม
  - **สถานะ:** #1523 บังคับแล้วเฉพาะ entry `shelter:{code}` (`assertCanGrant` เทียบ `shelterCodesFromRoles` กับ `activeManagerShelter`) ส่วน `{code}:<capability>` ของศูนย์อื่น **โค้ดยังไม่ตรวจ** — เช่น roles `["shelter:SH002","SH002:registration_staff","SH001:registration_staff"]` ยังผ่าน (`isStaffOnly` ตรวจแค่ว่าเป็น role ระดับ staff) ส่วนนี้เป็น requirement ที่ต้อง build ใน #1560
  - **ทำไม:** role `SH001:…` ที่ติดมายังไม่มีผลเพราะไม่มี `shelter:SH001` แต่จะค้างใน `_users` และเริ่มมีผลทันทีเมื่อมีคนเพิ่ม `shelter:SH001` ให้ผู้ใช้คนนี้ภายหลัง
- **FR-5a** — SM ห้ามแก้/ลบ/รีเซ็ตรหัสผ่าน/ถอด MFA ของผู้ใช้ที่เป็น `shelter_manager` ใน**ศูนย์ใดก็ได้** (ไม่จำกัดเฉพาะศูนย์ที่ caller ดูแล) เพราะการแก้รวมถึงยึดบัญชีได้ — มีแค่ SA ที่แก้ SM ได้ (รวมถึงการเพิ่ม role ในศูนย์ตนให้ SM ศูนย์อื่น)
  - **แก้ไขตัวเอง:** ผลของกฎนี้คือ SM แก้/ลบ/รีเซ็ตรหัสผ่านของตนเองผ่าน `/api/v1/users` และ `/api/v1/users/reset-password` ไม่ได้ (ตนเองเป็น `shelter_manager`) — การเปลี่ยนรหัสผ่านและถอด MFA ของตนเองใช้ทาง self-service แยก (ไม่ผ่าน `authorizeUserWrite`, ดู FR-9) และไม่เปลี่ยน
- **FR-5b** — โปรไฟล์อาสาสมัครหนึ่งผูกได้บัญชีเดียว: `createOrMergeUser` และ `updateUser` (เมื่อเปลี่ยน `volunteer_id`) ปฏิเสธ (`409`) เมื่อ `volunteer_id` ผูกกับบัญชีอื่นที่ยังไม่ถูกลบอยู่แล้วในศูนย์ใดก็ได้ — เป็นกฎความถูกต้องของข้อมูล ใช้กับ SA ด้วย
- **FR-6** — SA: การตรวจสิทธิ์เดิมทุกประการ (กฎข้อมูล FR-5b ยังใช้)
- **FR-7** — หน้า `user-create-page`, `user-edit-page`, `user-management-page` และ `grantVolunteerAccess` ต้องส่ง `shelter_code` ของศูนย์ที่ active (ของอาสาสมัครสำหรับ `grantVolunteerAccess`) ไปกับทุกคำขอเขียน/อ่านรายชื่อ และไม่ใช้ `shelterCodeFromRoles` (ศูนย์แรก) เลือกศูนย์ — ใช้ศูนย์ที่เลือก ไม่มีก็ศูนย์แรกที่ตนเป็น SM (`resolveManagedShelterCode`); SA ไม่ส่ง
- **FR-8** — route อื่นที่เรียก `authorizeUserWrite` แต่ไม่มีศูนย์ให้ทำงานด้วย (app-config, api-keys, thirdparty-clients, partner-logos, …) ไม่ส่งศูนย์ → ตรวจแค่ "SA หรือ SM" เหมือนเดิม ไม่เปลี่ยนพฤติกรรม — route ของหน้า users ที่กระทำต่อผู้ใช้รายคนอยู่ใน FR-9..13 (#1560)
- **FR-9** — route ต่อไปนี้ต้องอ่าน `?shelter_code=` แล้วส่งเข้า `authorizeUserWrite` (กติกา FR-2/FR-3/FR-6 ใช้ตามเดิม): `POST /api/v1/users/reset-password`, `GET /api/v1/users/staff-card`, `POST /api/v1/users/staff-card/rotate`, `POST /api/v1/auth/oauth/google/unlink` และ `POST /api/v1/auth/oauth/thaid/unlink` (เฉพาะกรณีถอดของผู้อื่น — ถอดของตนเอง ไม่ส่ง `name` หรือ `name` = ตนเอง ไม่ผ่าน `authorizeUserWrite` และไม่เปลี่ยน)
- **FR-10** — `resetUserPasswordByAdmin`, `unlinkGoogleMfa`, `unlinkThaidMfa` ของ non-SA ต้องตรวจเป้าหมายกับศูนย์ที่ resolve จาก FR-9: เป้าหมายต้องมี `shelter:{ศูนย์นั้น}` ไม่มี → `403`; FR-5a (ห้ามแตะ SM ทุกศูนย์) ใช้ต่อ
  > [NEEDS DECISION: ช่องยึดบัญชีข้ามศูนย์ด้วยการเพิ่มเข้าศูนย์ก่อนแล้วค่อยรีเซ็ต — ดู Open questions ข้อ 1]
- **FR-11** — `getStaffCardForAdmin` ของ non-SA: เป้าหมายต้องมี `shelter:{ศูนย์ที่ resolve}` และไม่เป็น SA/SM ของศูนย์ใด ไม่ผ่าน → `403` (เดิม: อยู่ในศูนย์ใดก็ได้ที่ caller ดูแล)
  > [NEEDS DECISION: แคบกว่า matrix §3.1 / CR-211 FR-SQR-11 — ดู Open questions ข้อ 3]
- **FR-12** — `rotateStaffCard` ของ non-SA: เป้าหมายต้องมี `shelter:{ศูนย์ที่ resolve}` **และ** ทุกศูนย์ของเป้าหมายต้องเป็นศูนย์ที่ caller ถือ `shelter_manager` และไม่เป็น SA/SM ของศูนย์ใด ไม่ผ่าน → `403`
  - **ที่มา:** กติกา "ดูแลทุกศูนย์ของ user" ตัดสินแล้วใน [CR-211](./03-C-supply/CR-211-staff-qr-card.md) (FR-SQR-12, FR-SQR-30, decision log 2026-10-29) เพราะ QR ใช้ข้ามศูนย์ การออกใหม่ทำให้บัตรเดิมใช้ไม่ได้ในทุกศูนย์ — ตรงกับ matrix §3.1 และ `staff-card-service.ts` ปัจจุบัน CR นี้คงกติกาเดิม และเพิ่มแค่เงื่อนไข `shelter:{ศูนย์ที่ resolve}`
  - **trade-off (ยอมรับตาม CR-211):** SM ที่ดูแลศูนย์เดียวออก QR ใหม่ให้ staff ที่ทำงานหลายศูนย์ไม่ได้ ต้องให้ SA หรือ SM ที่ดูแลครบทุกศูนย์ของ staff คนนั้นทำ
- **FR-13** — client: `adminResetPassword`, `getStaffCard`, `rotateStaffCard`, `unlinkGoogleMfa`, `unlinkThaidMfa` (`features/users/data/users.api.ts`, export ผ่าน barrel `features/users/index.ts`) ต้องรับ `shelterCode` และส่งเป็น `?shelter_code=` เมื่อมีค่า; `user-management-page` ส่งศูนย์เดียวกับที่ใช้กับ `/api/v1/users` (`requestShelter`); SA ไม่ส่ง

### Open questions (รอ owner ตัดสิน — จาก review PR #1650)

1. **ยึดบัญชีข้ามศูนย์ผ่าน "เพิ่มเข้าศูนย์แล้วรีเซ็ต":** SM ของ SH002 เพิ่ม staff ที่อยู่ SH001 อย่างเดียวเข้า SH002 ด้วย `roles` ได้ (`updateUser`) จากนั้นเป้าหมายผ่าน FR-10 → รีเซ็ตรหัสผ่าน/ถอด MFA แล้วล็อกอินเป็นคนนั้นได้ (ได้สิทธิ์ใน SH001 ไปด้วย) — เลือก: (ก) reset/unlink ได้เฉพาะเมื่อ SM ดูแล**ทุกศูนย์**ของเป้าหมาย (แบบ FR-12) · (ข) ห้ามเพิ่มเข้าศูนย์ด้วย roles อย่างเดียวถ้าเป้าหมายมีศูนย์ที่ SM ไม่ได้ดูแล · (ค) ไม่แก้ใน CR นี้ บันทึกเป็น known risk พร้อมเหตุผล
2. **เป้าหมายอยู่นอกศูนย์ ตอบ `403` หรือ `404`:** ตอนนี้ FR-10..12 ตอบ `403` แต่ผู้ใช้ที่ไม่มีอยู่ได้ `422`/`404` ต่างกัน ทำให้ไล่เบอร์โทร (username) เพื่อรู้ว่ามีบัญชีในศูนย์อื่นได้ — แนวทางเดิมของระบบให้ข้อมูลนอก scope ตอบ `404` เหมือนไม่พบ (`api-contract.md` ~บรรทัด 643: "ไม่พบ หรือ … อยู่นอก scope → `404 NOT_FOUND` (ไม่บอกว่ามี id อยู่)" และ `staff-card-service.test.ts`)
3. **FR-11 แคบกว่า spec ที่อนุมัติแล้ว:** matrix §3.1 / CR-211 FR-SQR-11 / api-contract §2.5 ให้ SM ดูบัตรของผู้ใช้ในศูนย์ใดก็ได้ที่ตนดูแล FR-11 จำกัดเหลือศูนย์ที่ resolve — เป็นการลดสิทธิ์ ต้องยืนยันว่าจะเปลี่ยน (และแก้ matrix/api-contract) หรือคงตาม CR-211
4. **ถอด SM คนสุดท้ายของศูนย์:** ตอนนี้ไม่มีอะไรกัน (กันแค่ลบ SA คนสุดท้าย) — อยู่ใน CR นี้หรือ out of scope

### Acceptance

> **fixture:** SM หลายศูนย์ในทุกเคสถือ roles ตามลำดับ `["shelter:SH001","SH001:shelter_manager","shelter:SH002","SH002:shelter_manager"]` (SH001 มาก่อน) — "ศูนย์แรก" คือลำดับของ `shelter:` ใน `_users.roles` เคส "ก่อนแก้ได้ผลต่าง" จึงจริงเฉพาะลำดับนี้

- SM ถือ `SH001:shelter_manager` + `SH002:shelter_manager` ทำงานใน SH002: สร้าง/แก้/ลบผู้ใช้ของ SH002 สำเร็จ (ก่อนแก้ถูกตรวจกับ SH001)
- ผู้ใช้ที่เป็น `shelter_manager` ใน SH002 แต่เป็นแค่ staff ใน SH001 ขอ `shelter_code=SH001` → `403` และไม่มีการเขียน `_users`
- SM หลายศูนย์ไม่ส่ง `shelter_code` → `422` (`VALIDATION`)
- SM พยายามตั้ง `permanent_roles` ของศูนย์อื่นนอกศูนย์ที่ resolve → `403`
- SA ทำงานเหมือนเดิม; test เดิมของ `/api/v1/users` ผ่าน
- SM หลายศูนย์ทำงานใน SH002 ขอ grant role ของ SH001 (ศูนย์ที่ตนก็ดูแล) → `403`
- (FR-5) SM ของ SH002 POST/PUT roles `["shelter:SH002","SH002:registration_staff","SH001:registration_staff"]` → `403` และไม่มีการเขียน `_users`
- SM ของ SH002 **ศูนย์เดียว** (หรือ SH001+SH002) เปลี่ยนรหัสผ่าน / รีเซ็ตรหัสผ่าน / ถอด Google MFA ของผู้ใช้ที่เป็น `SH001:shelter_manager` + `SH002:registration_staff` → `403` ไม่มีการเขียน
- (FR-5a) SM แก้/รีเซ็ตรหัสผ่านของตนเองผ่าน `/api/v1/users` หรือ `/api/v1/users/reset-password` → `403`; ถอด MFA ของตนเองผ่าน self-service ยังทำได้
- SM ของ SH002 ที่เป็นแค่ staff ใน SH001 ไม่ส่ง `shelter_code` → ใช้ SH002
- สร้างบัญชีที่สอง หรือแก้บัญชีเดิมให้ผูกโปรไฟล์อาสาสมัครที่ผูกบัญชีอื่นแล้ว → `409` ไม่มีการเขียน
- มี test ฝั่ง server ครบทุก FR-1..5 และ test ว่า users API client กับ `grantVolunteerAccess` ส่ง `shelter_code`
- (#1560) SM ของ SH001 + SH002 ทำงานใน SH002 (`shelter_code=SH002`): รีเซ็ตรหัสผ่าน / ดูบัตร / ถอด Google หรือ ThaID MFA ของ staff ใน SH002 → สำเร็จ (ก่อนแก้ได้ `403` เพราะ resolve เป็น SH001)
- (#1560) SM เดียวกันทำงานใน SH002 กระทำต่อ staff ที่อยู่ใน SH001 อย่างเดียว ผ่านทั้ง 5 route → `403` และไม่มีการเขียน `_users` (ก่อนแก้ผ่าน) [NEEDS DECISION: `403` หรือ `404` — Open questions ข้อ 2]
- (#1560) SM ของ SH002 เพิ่ม staff ที่อยู่ SH001 อย่างเดียวเข้า SH002 แล้วรีเซ็ตรหัสผ่าน / ถอด MFA → ถูกปฏิเสธ ไม่มีการเขียน [NEEDS DECISION: ผลลัพธ์ขึ้นกับ Open questions ข้อ 1]
- (#1560) SM หลายศูนย์เรียก 5 route โดยไม่ส่ง `shelter_code` → `422` (`VALIDATION`); SM ศูนย์เดียวไม่ส่ง → ใช้ศูนย์นั้น
- (#1560) ผู้ใช้ถอด MFA ของตนเองโดยไม่ส่ง `shelter_code` → สำเร็จเหมือนเดิม
- (#1560) มี test ฝั่ง server ของ FR-9..12 กรณี SM หลายศูนย์ทุก route และ test ว่า client ใน FR-13 ส่ง `shelter_code`

## Impact

- **API:** `/api/v1/users` (GET/POST/PUT/DELETE) รับ `?shelter_code=`; SM หลายศูนย์ไม่ส่ง → `422` `VALIDATION` (เดิมตกไปศูนย์แรกเงียบ ๆ); `GET` ของ SM คืนเฉพาะศูนย์ที่ระบุ (เดิมทุกศูนย์ที่ดูแล)
- **UI:** 3 หน้า users + `grantVolunteerAccess` ส่ง `shelter_code`
- **ไม่กระทบ:** schema, `_users` doc shape, `validate_doc_update`; ตารางสิทธิ์ §3 แถว User Management ไม่เปลี่ยน (§3.1 ขึ้นกับ Open questions ข้อ 3)
- **ตรวจแล้ว:** `grantCoordinatorRole` / `revokeCoordinatorGrant` (#1044) ไม่ใช้ `managerShelterCodes(...)[0]` จึงไม่แก้
- **API (#1560):** reset-password, staff-card, staff-card/rotate, Google/ThaID unlink (ของผู้อื่น) รับ `?shelter_code=`; SM หลายศูนย์ไม่ส่ง → `422`; SM กระทำต่อผู้ใช้นอกศูนย์ที่ทำงานอยู่ → ถูกปฏิเสธ (เดิมผ่านถ้าอยู่ในศูนย์ใดก็ได้ที่ดูแล)
- **ไม่อยู่ใน CR นี้:**
  - `listShelterStaffDirectory` (รับ `code` จาก URL และผ่าน `requireShelterScopeOrSA` อยู่แล้ว)
  - `/api/v1/users/staff-card/resolve` (สแกนบัตร ไม่ใช่งานจัดการผู้ใช้)
  - `resolveActiveShelter` นับทุก `shelter:` role ตอนไม่ระบุศูนย์ (ตัวอย่าง "SM ศูนย์เดียวที่เป็น staff อีกศูนย์ได้ `422`" ใน #1560) — **ไม่เกิดกับ user routes** เพราะ `authorizeUserWrite` เลือกศูนย์เดียวที่ SM ดูแลให้อัตโนมัติ (FR-3) แต่เกิดจริงที่ `routes/api/back-office/{transfer,referral,central-warehouse}/_auth.ts` ซึ่งอยู่นอก scope ของ CR นี้ รวมทั้งข้อความ `422` vs `403` ของ SM gate-only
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
- 2026-12-09 — แก้ตาม review PR #1650 (ส่วนที่ไม่ต้องรอ owner): FR-5 ระบุว่าโค้ดยังไม่ตรวจ prefix ของ `{code}:<capability>` และเป็น requirement ที่ต้อง build; FR-12 ตัด NEEDS DECISION อ้าง CR-211 (FR-SQR-12/30) พร้อม trade-off; เพิ่มบรรทัดสถานะใน TL;DR; เติม `affects` (matrix §3.1, api-contract §2.5/§3, password-policy §2, barrel users); เพิ่มนิยามคำ, fixture ลำดับ roles, กรณีแก้ไขตัวเอง, Acceptance ของ FR-5; ระบุ route `back-office/*/_auth.ts` อยู่นอก scope; แก้ลิงก์เสียและอ้าง §1.2; จัดหัวข้อตาม `_template.md` (`## Change`) — Blocker 1 / Warning 2 / Warning 4 แยกเป็น Open questions รอ owner
