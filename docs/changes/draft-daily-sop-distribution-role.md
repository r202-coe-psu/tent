---
id: draft
title: Daily SOP — เพิ่ม Role "จุดแจกจ่าย" (DST) ให้ distribution_staff ประเมินงานของตนเอง (amend CR-153)
status: proposed
date: 2026-11-23
updated: 2026-11-29
requested_by: "@Fishcanwalk — ทดสอบมือ #1422 ข้อ 7 (2026-11-22): distribution_staff เปิด /back-office/dailysop แล้วไม่มีแบบประเมินให้ทำ"
decided_by: kong — เคาะ D1–D7 2026-11-29
decision_date: 2026-11-29
layer: volatile
affects:
  - docs/changes/07-B-sop/CR-153-daily-sop-role-assessments.md (9 Role → 10 Role, ตาราง Role mapping, ภาคผนวก A: SC 10 → 7 ข้อ + DST 3 ข้อ ใน `daily-sop-role-v2`, ข้อความ "schema_v 1 รองรับทะเบียนรุ่นเดียว" → รองรับ v1 และ v2; ถ้อยคำเรื่องเอกสารที่ไม่ระบุ `question_set_version` บรรทัด 102, 176 และ 236 → ถือเป็น v1 เสมอ ตาม FR-15)
  - docs/data/schema.md §2.34 `daily_sop_role_assessment` (`role_code` enum 9 → 10 ค่า +`DST`, `question_set_version` รับ `daily-sop-role-v1` และ `daily-sop-role-v2`)
  - schema_v — ไม่ bump (คง 1) ตาม D3; รูปร่างเอกสารไม่เปลี่ยน
  - docs/prd/role-permission-matrix.md (ตาม D6: เพิ่มแถว DST ใน §1.1 และปรับหัวข้อ "13 บทบาท" เป็น 14; เพิ่มคอลัมน์ DST ในตาราง §3 ให้มีค่าครบทุกแถว (28 แถว); แถว Daily SOP 3 แถว: UI visibility, CouchDB read, Write)
  - docs/features/daily-sop-assessment-flow.md
  - frontend/src/lib/features/daily-sop/domain/daily-sop.ts (`DAILY_SOP_ROLES`, `DAILY_SOP_ROLE_SCHEMA_VERSION` / รุ่นทะเบียน), domain/daily-sop.questions.ts, ui/daily-sop-page.svelte
  - frontend/src/lib/features/portal/domain/portal-menu.ts (เมนู `daily-sop` ปัจจุบันตั้ง `everyone: true` — เปลี่ยนเป็นซ่อนเมื่อ `assessableRoles(...)` ว่าง ตาม D5)
  - frontend/src/lib/server/shelter-access-design.ts (VDU: role_code enum, capability ของ DST, question set แยกตามรุ่น v1/v2)
  - frontend/src/lib/features/daily-sop/** tests, VDU tests, e2e `daily-sop-role-assessment.test.ts` และ `daily-sop.test.ts` (assertion ตรึง 9 Role)
  - docs/changes/03-C-supply/CR-263-sop-parameters-page-guard.md FR-5 (บรรทัด 39: "SA/SM เห็นครบ 9 role" → 10 role; แก้เฉพาะตัวเลขตอนปิด CR นี้ ส่วนหลักการ `/back-office/dailysop` เปิดได้ทุก role ไม่เพิ่ม guard คงเดิม)
---

# draft — Daily SOP: Role "จุดแจกจ่าย" (DST) สำหรับ distribution_staff

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เพิ่ม Role ที่ 10 ของแบบประเมินประจำวัน `DST` (จุดแจกจ่าย) ให้ `distribution_staff` ประเมินงานจุดแจกของตนเอง; ย้ายคำถาม D-SC-08/09/10 จาก SC ไป DST (เป็น `D-DST-01..03`); รวม 79 ข้อเท่าเดิม (SC 7 + DST 3).
> - **ทำไม:** `distribution_staff` เข้า `/back-office/dailysop` จากปุ่มใน `/portal` (#845 / #1422) ได้ แต่ CR-153 ไม่มี Role ให้ จึงเห็น "บัญชีนี้ยังไม่มีแบบประเมินที่สามารถทำได้ในศูนย์นี้".
> - **Dev ต้อง build:** Role `DST` + ทะเบียนคำถามรุ่น `daily-sop-role-v2` (v1 ยัง valid), VDU รับ `role_code: DST` จาก `distribution_staff` และ SM ตามรุ่นทะเบียน, ซ่อนปุ่มใน `/portal` ของ role ที่ไม่มีแบบประเมิน, เพิ่มคอลัมน์ DST ใน role matrix, เทสต์ UI/VDU/e2e.
> - **กระทบ:** schema §2.34 (`role_code` +`DST`, `question_set_version` v1/v2), `schema_v` คงที่ (ไม่ bump), role-permission matrix, VDU (stable core — ต้อง review และ redeploy `_design/access` ทุกศูนย์).

---

## 1. การตัดสิน

### 1.1 ผลตัดสิน (kong, 2026-11-29)

| ID  | เรื่อง                                   | ผลตัดสิน                                                                                                                                                                                                                                                                                                      |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | ชุดคำถามของ DST                          | **ย้าย** D-SC-08 (จัดคิว/สุภาพ), D-SC-09 (จำนวนตรงสิทธิ), D-SC-10 (ช่องทางแจ้งไม่ได้รับ) จาก SC ไป DST → SC เหลือ 7 ข้อ (D-SC-01..07), DST 3 ข้อ, รวม 79 ข้อเท่าเดิม; **D-SC-03 คงที่ SC**; รหัสใน DST เป็น `D-DST-01..03` (D-SC-08 → D-DST-01, D-SC-09 → D-DST-02, D-SC-10 → D-DST-03) ถ้อยคำเดิมทุกตัวอักษร |
| D2  | ผู้ประเมิน DST                           | `distribution_staff` ของศูนย์นั้น + `shelter_manager` ของศูนย์นั้น (เหมือนทุก Role ใน CR-153); `supply_coordinator` / `warehouse_staff` ประเมิน DST ไม่ได้                                                                                                                                                    |
| D3  | รุ่นทะเบียนคำถามและ `schema_v`           | เพิ่มรุ่น `daily-sop-role-v2` (v1 + DST + SC ที่ลดเหลือ 7 ข้อ); เอกสารใหม่ใช้ v2, เอกสาร v1 เดิมยัง valid และอ่านได้; VDU รับทั้งสองรุ่น; **ไม่ bump `schema_v`** (รูปร่างเอกสารไม่เปลี่ยน) แต่แก้คำอธิบาย `question_set_version` ใน schema §2.34                                                             |
| D4  | เอกสาร SC ที่สร้างไว้แล้วในวันที่ deploy | เอกสารที่สร้างก่อน deploy คง v1 จนจบวัน (แก้ไขได้ตามกติกาเดิมของ CR-153); เอกสารที่สร้างหลังจากนั้นใช้ v2                                                                                                                                                                                                     |
| D5  | role อื่นที่ไม่มีแบบประเมิน              | `donation_staff`, `kiosk_staff`, `pr_staff`: **ซ่อนปุ่ม "การประเมินประจำวัน" ใน `/portal`** เมื่อ `assessableRoles(...)` ว่าง; ไม่เพิ่ม Role แบบประเมินให้ role เหล่านี้ใน CR นี้ (ถ้าต้องการ ให้เสนอชุดคำถามใน CR ถัดไป); ไม่เพิ่ม guard                                                                     |
| D6  | โครงสร้าง role matrix                    | เพิ่มคอลัมน์ใหม่ DST (`distribution_staff`) ใน `docs/prd/role-permission-matrix.md` แทนการ map ไปคอลัมน์เดิม                                                                                                                                                                                                  |
| D7  | label ของ Role SC                        | v2 เปลี่ยน label SC เป็น "คลังและพัสดุ"; เอกสาร v1 คง `role_label` เดิม "คลัง พัสดุ และการแจกจ่าย"; VDU และ Zod ตรวจ `role_label` ตามรุ่นทะเบียน                                                                                                                                                              |

## 2. Requirements

| ID     | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1   | `DAILY_SOP_ROLES` มี Role `DST` — label "จุดแจกจ่าย", `role_key: distribution_staff`, capabilities `['distribution_staff']`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| FR-2   | `distribution_staff` ของศูนย์ที่เลือกเห็น Role DST ในหน้า `/back-office/dailysop` และเริ่ม/บันทึก/ทำให้ Completed ได้ในวันปัจจุบัน (Bangkok) ตามกติกาเดิมของ CR-153                                                                                                                                                                                                                                                                                                                                                                                  |
| FR-3   | ทะเบียนรุ่น `daily-sop-role-v2`: DST = `D-DST-01..03` (ถ้อยคำเท่า D-SC-08..10 ของ v1, ไม่มี metric field → `metric_spec: null`), SC = `D-SC-01..07`, Role อื่นเท่า v1; รวม 10 Role / 79 ข้อ; ลำดับและรหัสคำถามคงที่ในแต่ละรุ่น                                                                                                                                                                                                                                                                                                                       |
| FR-4   | ทะเบียนรุ่น `daily-sop-role-v1` คงเดิม (9 Role / 79 ข้อ, SC 10 ข้อ) ไม่แก้ไข                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| FR-5   | เอกสารที่สร้างหลัง deploy ใช้ `question_set_version: daily-sop-role-v2` ทุก Role; เอกสารที่สร้างก่อน deploy คงรุ่นเดิม (D4)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| FR-6a  | VDU (`shelter-access-design.ts`) รับ `role_code: DST` เมื่อผู้เขียนถือ capability scoped `{shelter}:distribution_staff` (D2)                                                                                                                                                                                                                                                                                                                                                                                                                         |
| FR-6b  | VDU รับ `role_code: DST` เมื่อผู้เขียนถือ capability แบบ legacy bare ตามกติกาข้อ 4 ของ CR-153                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| FR-6c  | VDU รับ `role_code: DST` เมื่อผู้เขียนเป็น SM ของศูนย์เดียวกัน                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| FR-6d  | VDU ปฏิเสธผู้ไม่มีสิทธิ์ที่เขียน `role_code: DST` เหมือน Role อื่น รวมถึง `supply_coordinator` / `warehouse_staff` (D2)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| FR-7a  | VDU รับเอกสาร v1 ด้วยชุด 9 Role เดิม: v1 + `role_code: DST` ต้องถูกปฏิเสธ; v1 + SC 10 ข้อ ยัง valid                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| FR-7b  | VDU ตรวจ controls ของเอกสาร v2 ตามทะเบียน v2 ครบ: SC = `D-SC-01..07`, DST = `D-DST-01..03`; controls ไม่ตรงรุ่น (เช่น v2 + SC 10 ข้อ) ต้องถูกปฏิเสธ                                                                                                                                                                                                                                                                                                                                                                                                  |
| FR-8   | `distribution_staff` ประเมิน Role อื่นไม่ได้ (รวม SC)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| FR-9   | จำนวน Role ที่ SM เห็นในหน้า dailysop ("/ N ตำแหน่ง" ตามแถวที่แสดง) นับ DST รวมเป็น 10 Role                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| FR-10  | acceptance ของ CR-153 ที่ตรึง "9 Role / 79 ข้อ" ปรับเป็น "10 Role / 79 ข้อ" สำหรับ v2 (v1 คง 9 Role / 79 ข้อ); e2e/unit ที่ตรึง 9 Role ต้องปรับตาม                                                                                                                                                                                                                                                                                                                                                                                                   |
| FR-11  | schema §2.34: `role_code` enum มี `DST` (10 ค่า); `question_set_version` รับ `daily-sop-role-v1` / `daily-sop-role-v2`; `schema_v` คงที่ 1; ไม่ต้องแปลงเอกสารเดิม                                                                                                                                                                                                                                                                                                                                                                                    |
| FR-12  | label ของ Role SC ตามรุ่นทะเบียน — v1 = "คลัง พัสดุ และการแจกจ่าย", v2 = "คลังและพัสดุ"; VDU และ Zod (`daily-sop.ts`) ตรวจ `role_label` ตามรุ่นทะเบียนของเอกสาร (D7)                                                                                                                                                                                                                                                                                                                                                                                 |
| FR-13  | `/portal` ซ่อนเมนู "การประเมินประจำวัน" (`daily-sop` ใน `portal-menu.ts`, เปลี่ยนจาก `everyone: true` เป็นเงื่อนไขจาก `assessableRoles(...)`) เมื่อ `assessableRoles(roles, selectedShelterCode)` ว่าง (`donation_staff`, `kiosk_staff`, `pr_staff`); เช็กตามศูนย์ที่เลือกอยู่ใน portal (`selectedShelterCode` เดียวกับที่ `isPortalItemVisible` ใช้ และตรงกับ `getShelterCode()` ที่หน้า dailysop ส่งให้ `assessableRoles`) และคำนวณใหม่เมื่อสลับศูนย์; เส้นทาง `/back-office/dailysop` ยังเปิดได้ทุก role ตาม CR-263 (FR-5/AC-6) และไม่เพิ่ม guard |
| FR-14a | `docs/prd/role-permission-matrix.md` §1.1 มีแถวตัวย่อ `DST` = `distribution_staff` ("เจ้าหน้าที่แจกจ่าย" ตามคำอธิบายใน `roles.ts`) และหัวข้อ §1.1 เปลี่ยนจาก "13 บทบาท" เป็น "14 บทบาท"; ตัวย่อ `DST` ตรงกับรหัส Role ของ Daily SOP                                                                                                                                                                                                                                                                                                                  |
| FR-14b | ตาราง §3 ของ role matrix มีคอลัมน์ `DST` ครบทุกแถว (28 แถว); ค่าแต่ละแถวอ้างจากโค้ดจริงของ `distribution_staff` ได้แก่ คำอธิบายบทบาทใน `frontend/src/lib/auth/roles.ts`, `canAccessDistributionDesk` และ guard/VDU ของแถวนั้น; แถวที่ไม่มีหลักฐานในโค้ดว่า `distribution_staff` ทำได้ ให้ใส่ `—`; ตาราง §3.1 (บัตร QR) มีคอลัมน์ `distribution_staff` อยู่แล้ว ไม่เปลี่ยน                                                                                                                                                                            |
| FR-14c | แถว Daily SOP ใน §3: UI visibility = `own`, CouchDB read = `scope`, Write = `own`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| FR-15  | เอกสารที่ไม่ระบุ `question_set_version` ถือเป็น `daily-sop-role-v1` เสมอ ทั้งก่อนและหลัง deploy (ไม่ตีเป็น "ชุดปัจจุบัน"); VDU ตรวจ controls ตามทะเบียน v1; เอกสาร v2 และเอกสาร `role_code: DST` ต้องระบุ `question_set_version: daily-sop-role-v2` ชัดเจน; การ omit และ version เปลี่ยนไม่ได้หลังสร้าง (ตามกติกาเดิมของ CR-153)                                                                                                                                                                                                                     |

## 3. Acceptance

- **AC-1** login เป็น `distribution_staff` (SH001) เปิด `/back-office/dailysop` → เห็น Role "จุดแจกจ่าย" แทนข้อความ "ยังไม่มีแบบประเมิน"
- **AC-2** ตอบครบทุกข้อ (3 ข้อ) แล้วบันทึก → เอกสาร `daily_sop_role_assessment:SH001:{วันนี้}:DST` status `Completed`, `question_set_version: daily-sop-role-v2`
- **AC-3** `kitchen_staff` เขียนเอกสาร `role_code: DST` ตรงผ่าน CouchDB → VDU ปฏิเสธ (403)
- **AC-4** `distribution_staff` เขียนเอกสาร `role_code: SC` → VDU ปฏิเสธ; `supply_coordinator` เขียน `role_code: DST` → VDU ปฏิเสธ
- **AC-5** เอกสาร v1 ที่สร้างก่อน deploy (รวม SC 10 ข้อ) ยังเปิดดูและแก้ (วันปัจจุบัน) ได้
- **AC-6** SM เห็น "/ 10 ตำแหน่ง" ในวันที่ใช้ v2
- **AC-7** เอกสาร SC ที่สร้างหลัง deploy มี controls `D-SC-01..07` (7 ข้อ); เอกสาร v2 ที่มี SC 10 ข้อถูก VDU ปฏิเสธ
- **AC-8** เอกสาร `question_set_version: daily-sop-role-v1` ที่มี `role_code: DST` ถูก VDU ปฏิเสธ
- **AC-9** login เป็น `donation_staff` / `kiosk_staff` / `pr_staff` เปิด `/portal` → ไม่เห็นปุ่ม "การประเมินประจำวัน"; เปิด `/back-office/dailysop` ตรง URL → ยังเข้าได้และเห็นข้อความ "ยังไม่มีแบบประเมิน"
- **AC-10** role matrix §1.1 มีแถว DST, หัวข้อเป็น "14 บทบาท", และตาราง §3 มีคอลัมน์ DST ทุกแถวมีค่า
- **AC-13** บัญชีที่เป็น `donation_staff` ที่ศูนย์ A และ `supply_coordinator` ที่ศูนย์ B: เลือกศูนย์ A ใน portal → ไม่เห็นเมนู "การประเมินประจำวัน"; สลับเป็นศูนย์ B → เห็นเมนู
- **AC-11** เอกสาร v2 ของ SC ที่มี `role_label` "คลัง พัสดุ และการแจกจ่าย" ถูก VDU ปฏิเสธ; เอกสาร v1 ของ SC ที่มี `role_label` "คลังและพัสดุ" ถูกปฏิเสธเช่นกัน
- **AC-12** เอกสาร `role_code: DST` ที่ไม่ระบุ `question_set_version` ถูก VDU ปฏิเสธ; เอกสาร SC 7 ข้อที่ไม่ระบุ `question_set_version` ถูกปฏิเสธ (ตีเป็น v1 แล้ว controls ไม่ครบ 10 ข้อ); เอกสาร SC 10 ข้อที่ไม่ระบุ `question_set_version` ยัง valid

## 4. Why

- ที่มา: ทดสอบมือ #1422 ข้อ 7 (2026-11-22) — ปุ่ม "การประเมินประจำวัน" ใน `/portal` (คำตัดสิน kong 2026-11-22, คอมเมนต์ใน #845) ทำให้ `distribution_staff` เข้าหน้าได้ แต่ CR-153 ไม่มี Role ให้ role นี้
- @Fishcanwalk (2026-11-23): `distribution_staff` ต้องประเมินตัวเองได้; @mhapong เลือก "Role ใหม่ของฝ่ายแจกจ่าย" แทนการให้ประเมิน SC และให้ track ด้วย CR file
- ตัดทิ้ง: ให้ `distribution_staff` ประเมิน Role SC — SC มีข้อเรื่องคลัง (ตรวจนับ, หมดอายุ, รับบริจาค) ที่ฝ่ายแจกไม่ได้ดูแล
- D1: เลือกย้ายแทนคัดลอก (ฝ่ายคลังและฝ่ายแจกไม่ต้องตอบซ้ำ) และแทนชุดคำถามใหม่ 5 ข้อจาก PO (ไม่ต้องรอข้อกำหนดเพิ่ม; ชุด 5 ข้อที่ร่างไว้ดูได้ใน git history ของ PR #1508)
- D3: ไม่ bump `schema_v` เพราะรูปร่างเอกสารไม่เปลี่ยน; ข้อโต้แย้งที่ยอมรับความเสี่ยง — การเพิ่มค่า `DST` ใน enum `role_code` เปลี่ยน allowlist ที่ VDU ตรวจ และ CR-153 เดิมกำหนด "schema_v 1 รองรับทะเบียนรุ่นเดียว" จึงตีความเป็นการเปลี่ยนรูป doc ได้ (CR-153 ไม่ bump ตอนเปลี่ยนถ้อยคำ 2026-10-25 แต่ไม่ได้เปลี่ยน enum)
- D5: ไม่พาผู้ใช้ไปหน้าที่ไม่มีแบบประเมิน และไม่เพิ่มชุดคำถามโดยไม่มีข้อกำหนดจากเจ้าของงาน; ตัวเลือกที่ตัดทิ้ง — เพิ่ม Role ให้ทุก role (ไม่มีข้อกำหนด), ยอมรับข้อความเดิม (ผู้ใช้ยังเข้าทางตัน)
- D1 (D-SC-03 คงที่ SC): ข้อนี้ครอบคลุมการ "เบิก" จากคลังด้วย ซึ่งเป็นงานฝั่งคลัง; ถ้าย้ายไป DST ฝ่ายคลังจะไม่มีข้อตรวจเรื่องเบิกเกินจำนวนผู้พักพิง; ข้อแลกเปลี่ยน — DST เหลือ 3 ข้อ
- D1 (รหัส `D-DST-xx`): เอกสาร v1 เดิมเก็บ D-SC-08..10 ใต้ SC; ถ้า v2 ใช้รหัสเดิมใต้ DST รหัสเดียวกันจะหมายถึงคนละ Role ข้ามรุ่น; รหัสใหม่ทำให้รหัสไม่ซ้ำข้ามรุ่น (ตีความ "คงรหัสเดิม" ใน CR-153 ว่าใช้กับข้อที่ไม่เปลี่ยน)
- D6: ตัดทิ้งการ map `distribution_staff` ไปคอลัมน์ SC เพราะทำให้ดูเหมือนสิทธิ์เท่า SC; ข้อแลกเปลี่ยน — ต้องเติมค่าคอลัมน์ DST ทุกแถว
- D7: หลังย้ายข้อแจกจ่ายออก label เดิมของ SC ยังมีคำว่า "การแจกจ่าย"; ต้องเปลี่ยนเฉพาะ v2 เพราะ `role_label` ถูก snapshot และ VDU/Zod ตรวจให้ตรง label ของ Role; ข้อแลกเปลี่ยน — ต้องให้ VDU ตรวจ label ตามรุ่นทะเบียน (แตะ stable core เพิ่ม); ทางเลือกที่ตัดทิ้ง — คง label เดิมทั้งสองรุ่น
- ความสัมพันธ์กับ CR-263: `/back-office/dailysop` เปิดได้ทุก role และไม่เพิ่ม guard (FR-5/AC-6; decision sync 2026-11-16 ใน role-permission-matrix) — CR นี้คงหลักนี้; D5 ซ่อนเฉพาะปุ่มใน portal; CR-263 FR-5 มีตัวเลข "9 role" ที่จะล้าสมัย จึงแก้เฉพาะตัวเลขเป็น 10 ตอนปิด CR นี้
- ฐานโค้ด: ปุ่มใน `/portal` และข้อความ "ยังไม่มีแบบประเมินที่สามารถทำได้ในศูนย์นี้" merge เข้า `develop` แล้วใน PR #1422 (2026-11-26, commit `42a81e01c`); FR-13 ไม่ต้องรอ PR อื่น

## 5. Impact

- **Docs:** CR-153 (ตาราง Role mapping, ภาคผนวก A, จำนวน Role/ข้อ, ข้อความรุ่นทะเบียน), `docs/data/schema.md` §2.34, `docs/prd/role-permission-matrix.md` (แถว DST ใน §1.1, หัวข้อ 13 → 14 บทบาท, คอลัมน์ DST + เติมค่าทุกแถวของ §3), `docs/features/daily-sop-assessment-flow.md`
- **Frontend:** `features/daily-sop/domain/daily-sop.ts`, `daily-sop.questions.ts` (ทะเบียน v1 + v2), หน้า `daily-sop-page.svelte` (ไม่น่าต้องแก้ถ้า render จาก `DAILY_SOP_ROLES`), ปุ่มใน `/portal`
- **CouchDB:** `_design/access` VDU ใน `frontend/src/lib/server/shelter-access-design.ts` → ต้อง redeploy design doc ทุก shelter DB หลัง merge และก่อนเปิด UI ที่สร้างเอกสาร v2 (layer ของ VDU = stable core ตาม CLAUDE.md → ต้อง review ก่อน)
- **Tests:** domain (`assessableRoles`, ทะเบียนคำถาม v1/v2), VDU (สิทธิ์ DST/SC, รุ่นทะเบียน, controls), DOM ของหน้า dailysop, e2e ที่ตรึง 9 Role, portal (ซ่อนปุ่ม)
- **ผู้ใช้:** `distribution_staff` เห็นแบบประเมิน 1 Role (3 ข้อ); ฝ่ายคลังตอบ 7 ข้อ (จาก 10); `donation_staff` / `kiosk_staff` / `pr_staff` ไม่เห็นปุ่มใน portal

## 6. Migration

- ไม่แปลงเอกสารเดิม; เอกสาร v1 คง valid และอ่านได้ (SC 10 ข้อ ไม่มี DST)
- เอกสารใหม่หลัง deploy ใช้ `daily-sop-role-v2`
- `schema_v` คงที่ 1; ไม่มี migration script
- redeploy `_design/access` ทุกศูนย์ก่อนเปิด UI v2

## 7. Decision log

- 2026-11-22 — kong: เพิ่มปุ่มเข้า `/back-office/dailysop` ใน `/portal` (#845 / PR #1422)
- 2026-11-23 — @Fishcanwalk: `distribution_staff` ต้องประเมินตัวเองได้; @mhapong เลือก Role ใหม่ (DST) และ track ด้วย CR file
- 2026-11-23 — proposed (ร่าง CR)
- 2026-11-27 — แก้ตาม review: เพิ่ม D5 (role ที่เหลือ, จากคอมเมนต์ #1422) และ D6 (โครงสร้าง matrix), อ้าง CR-263, `affects` ครบ, แตก FR-4/FR-7 ให้ atomic
- 2026-11-28 — เสนอชุดคำถาม DST 5 ข้อใน D1 และแนะนำตัวเลือก D5(ข) เพื่อไม่พา role ที่ไม่มีแบบประเมินไปยังหน้าทางตัน
- 2026-11-29 — kong เคาะ: D1 = (ก) ย้าย D-SC-08/09/10 ไป DST; D2, D3, D4, D5, D6 ตามข้อเสนอ. ผู้ร่างเสนอรายละเอียดเพิ่ม 4 ข้อ พร้อมเหตุผล และ kong เห็นชอบทั้งหมด: D-SC-03 คงที่ SC (ไม่ย้าย); รหัสใน DST เป็น `D-DST-01..03`; D6 = เพิ่มคอลัมน์ DST; D7 = เปลี่ยน label SC เป็น "คลังและพัสดุ" ใน v2 (v1 คง label เดิม). ยังไม่ approve CR
- 2026-11-29 — แก้ตามรีวิว #1508: แก้ข้อเท็จจริงว่า #1422 merge แล้ว (ระบุ `portal-menu.ts`) และเพิ่ม FR-15 / AC-12 ว่าเอกสารที่ไม่ระบุ `question_set_version` ถือเป็น v1 เสมอ เพื่อไม่ให้คำว่า "ชุดปัจจุบัน" ใน CR-153 ตีความเป็น v2; FR-13 ระบุว่าเช็กตามศูนย์ที่เลือก (AC-13); FR-14 แตกเป็น 14a/14b/14c โดยเพิ่มแถว DST ใน §1.1 (13 → 14 บทบาท) และระบุแหล่งค่าของคอลัมน์ DST; `affects` เพิ่ม CR-263 FR-5 (แก้เฉพาะตัวเลข 9 → 10 role)
