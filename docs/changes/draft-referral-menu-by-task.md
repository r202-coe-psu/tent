---
id: draft
title: เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A, #1251)
status: proposed
date: 2026-11-29
updated: 2026-12-09
requested_by: Dev Team B (แผน A 2026-11-20, issue #1251)
decided_by: 
layer: volatile # เปลี่ยนโครงเมนู / route / ข้อความ / query param ของ BFF list + สิทธิ์ `donation_staff` รับของ M6 (D-2a) — แตะการบังคับสิทธิ์ฝั่ง server (`validate_doc_update` ของ shelter DB — D-2b) ต้อง review ก่อน implement · ไม่แตะ envelope, auth (`_session`), sync, `_id`
affects:
  - docs/sitemap.md §2.8 (แถว `/referrals` — รวมแก้คำอธิบาย "SM เท่านั้น" ที่ล้าสมัย (`medical_staff` เข้าได้ตาม D8/D16 ของ CR M5), `/back-office/onedata/m5*`, `/back-office/onedata/m6`)
  - docs/prd/role-permission-matrix.md §3 (ชื่อ/ลิงก์ของแถว Referral — medical-emergency, Referral — capacity / resource (`resource` เลิกสร้างใหม่ทาง UI ใช้ M6 แทน — D-1 · API ยังรับ — D-1d · ใบเดิมทำต่อได้จนปิดใบ — D-1e · บทบาทคงเดิม SA, SM), Central Warehouse (M6) · **เปลี่ยนสิทธิ์**: การรับของ / ปิดใบ donation `channel: m6` ย้ายจากแถว Donation มาอยู่แถว Central Warehouse (M6) — SA, SM, WS; `donation_staff` ไม่ได้ (D-2a) · แก้หมายเหตุ CR M6 D2 ใต้ตาราง)
  - docs/data/api-contract.md (Back-office ใบ `channel = m6` — `POST /api/back-office/donations/[query]`, `…/close` ของใบ `m6` ตอบ `403` เมื่อผู้เรียกไม่ใช่ SA / SM / WS ของศูนย์ · รายการ back-office ของหน้า "บริจาค" ไม่คืนใบ `m6`)
  - docs/changes/draft-referral-m5-hospital-integration.md (D17 — superseded บางส่วน)
  - docs/changes/draft-central-warehouse-m6-withdrawal.md (D18 — superseded บางส่วน)
  - docs/data/api-contract.md §2.10 (`GET /api/back-office/referral` — query `dispatch_mode` รับ `tracking` เพิ่ม + query ใหม่ `referral_type` ตาม FR-4a · ลบการอ้างหน้า `/back-office/onedata/m5`)
  - docs/data/api-contract.md §2.11 — ไม่เปลี่ยน (path หน้า `/back-office/onedata/m6` และ BFF `/api/back-office/central-warehouse/*` คงเดิม — D-4)
  - docs/data/schema.md (ส่วน authorization / `validate_doc_update` ของ shelter DB — กฎใหม่ของ donation `channel: m6` และ `stock_ledger` ของ M6 — D-2b)
  - frontend/src/lib/server/shelter-access-design.ts (+ shelter-access-design.test.ts) — `validate_doc_update` ของ shelter DB (FR-16, D-2b)
  - schema_v — ไม่เปลี่ยน (writer เดิม: ใบ `dispatch_mode = m5` เขียน `schema_v: 3` · ใบอื่น (`tracking` / `capacity` / `resource`) เขียน `schema_v: 2` · ไม่เพิ่ม/ลบ field)
  - frontend/src/lib/components/backoffice-navbar/static.ts (+ static.test.ts, static.guards.test.ts)
  - frontend/src/lib/features/portal/domain/portal-menu.ts (ชื่อเมนูภาษาไทย · ย้ายการ์ด `onedata-m6` ไปฝ่าย `supply` คง `roles: [WH]` · ลบการ์ด `onedata-m5` — FR-7), portal-menu-labels.ts (ชื่อภาษาอังกฤษ) (+ portal-menu.test.ts, portal-menu-labels.test.ts)
  - frontend/src/routes/(protected)/back-office/referrals/**, onedata/m5/** (เหลือเฉพาะ redirect — FR-6), onedata/m6/+page.svelte (ชื่อหัวหน้า — §5; path คงเดิม)
  - frontend/src/routes/api/back-office/referral/+server.ts (+ server.test.ts) — `parseListQuery` รับ `dispatch_mode=tracking` และ `referral_type` (FR-4a)
  - frontend/src/lib/features/referrals/server/referral.server-repository.ts (`listPage` — selector ของ `dispatch_mode=tracking`, FR-4a)
  - frontend/src/lib/features/referrals/domain/referral.schema.ts (`referralListQuerySchema` และ `referralFilterSchema` (ที่ `listPage()` ใช้ตรวจค่า) — `dispatch_mode` จาก `z.literal('m5')` เป็น enum `m5`/`tracking` + `referral_type` ทั้งสอง schema) · data/application ของ referral list (ส่งตัวกรองไป BFF)
  - frontend/src/lib/features/referrals/ui (referral-create-form, medical-referral-form, capacity-referral-form, resource-referral-form (เลิกใช้ในฟอร์มสร้าง — D-1), m5-referral-create, m5-referral-form, m5-gate-alert, referral-list (ตัวกรอง + `groupHref` ของชุด M5 — FR-5), referral-batch-view (ปุ่มย้อนกลับ — FR-5), referral.m5.ui.ts, referral.ui-helpers)
  - frontend/src/routes/api/back-office/donations (`+server.ts`, `[query]/+server.ts`, `[query]/close/+server.ts`, `received/search`) — ตรวจสิทธิ์ใบ `m6` (FR-16) และกรอง `m6` ออกจากรายการของหน้า "บริจาค" (FR-8)
  - frontend/src/lib/features/donations/ui (+ `index.ts` barrel) ← ย้าย component จาก frontend/src/routes/(protected)/back-office/stock-donations/components (`received-donations-list`, `scan-station`, `close-m6-empty-dialog`) เพื่อให้หน้า `onedata/m6` ใช้ได้ (FR-8, FR-17, D-2)
  - frontend/e2e/referrals.test.ts, frontend/e2e/volunteer-access-roles.test.ts (อ้างเมนู/URL เก่า)
---

# เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A)

## สรุป (TL;DR)

- **เปลี่ยนอะไร:** จัดเมนูส่งต่อและ OneData ใหม่ให้ชื่อและตำแหน่งเมนูตรงกับ**งานที่ผู้ใช้ทำ** ไม่ตรงกับระบบที่เชื่อมต่อ (M5 / M6) ตอนนี้งานเดียวกันมีหลายทางเข้า
- **เพื่อใคร/ทำไม:** เจ้าหน้าที่หน้างาน (SM, `medical_staff`, `warehouse_staff`, `supply_coordinator`) สับสนเพราะ "ส่งผู้ป่วยไป รพ." มี 2 เมนู, "ขอของ" มี 3 ทาง และชื่อเมนูมีรหัส M5/M6 ที่ไม่รู้จัก
- **dev ต้อง build:** เมนูส่งต่อเหลือ 2 ทาง · รายการส่งต่อรวมเป็นรายการเดียว + ตัวกรอง · หน้ารายละเอียดชุดเหลือ URL เดียว · ย้าย "ขอของจากคลังกลาง" ไปเมนู 2 ข้างคลัง · เลิกสร้างใบ "ขอสนับสนุนทรัพยากร" (`resource`) ใหม่ ให้ใช้ขอของจากคลังกลาง (M6) แทน · เหลือ M5/M6 เป็นตัวหนังสือรอง
- **กระทบ:** ไม่มี field ใหม่ ไม่ bump `schema_v` · **เปลี่ยนสิทธิ์ 1 จุด:** `donation_staff` รับของ M6 ไม่ได้อีก (D-2a) บังคับที่ BFF + กฎใหม่ใน `validate_doc_update` ของ shelter DB (D-2b — ต้อง review ก่อน implement) · เปลี่ยน nav, route, ข้อความ UI, query param ของ BFF list referral (`api-contract.md` §2.10), `sitemap.md`, ชื่อแถวใน `role-permission-matrix.md` · **supersede D17 (CR M5) และ D18 (CR M6)** · owner ตัดสินครบทุกข้อแล้ว (ดู "เรื่องที่ต้องตัดสิน") — รอ approve

## Why

เมนูปัจจุบันจัดตามระบบที่เชื่อม (OneData M5 / M6) งานเดียวกันจึงมีหลายทางเข้า

| ผู้ใช้อยากทำ | ทางเข้าบน develop (ก่อนเปลี่ยน) |
| --- | --- |
| ส่งผู้ป่วยไปโรงพยาบาล | ① เมนู 1 "การส่งต่อผู้เข้าพัก" → ส่งต่อทางการแพทย์ (บันทึกติดตามอย่างเดียว) ② เมนู 4 "OneData ระบบส่งต่อผู้ป่วย (M5)" |
| ย้ายคนไปศูนย์อื่น | เมนู 1 "การส่งต่อผู้เข้าพัก" → ศูนย์เต็ม (`capacity`) |
| ขอของ / ทรัพยากร | ① "การส่งต่อผู้เข้าพัก" → ขอสนับสนุนทรัพยากร (`resource`) ② เมนู 4 "OneData M6" ขอเบิกจากคลังกลาง ③ คลัง → แท็บโอนย้ายระหว่างศูนย์ |
| รับของที่ได้จากคลังกลาง | เมนู "บริจาค" (donation `channel: m6`) |

จุดที่ทำให้สับสน (อ้างจาก #1251):

1. ฟอร์ม `/back-office/referrals/new` เลือก "ส่งต่อทางการแพทย์" ไว้ก่อน แต่ตัวเลือกนี้บอกให้ไปใช้ OneData (M5)
2. ชุด M5 แสดงทั้งในรายการ `/back-office/referrals` และหน้า OneData M5 · หน้ารายละเอียดชุดมี 2 URL (`/back-office/referrals/[id]/batch`, `/back-office/onedata/m5/[id]`)
3. `medical_staff` เห็นสองเมนูที่ทำงานเดียวกัน
4. ชื่อเมนูมีรหัส "M5 / M6" ที่ผู้ใช้หน้างานไม่รู้จัก
5. "ขอสนับสนุนทรัพยากร" อยู่ในเมนู 1 "ทะเบียนและกำลังพล" ทั้งที่เป็นเรื่องทรัพยากร และซ้อนกับ M6
6. ของจาก M6 อยู่ในเมนู "บริจาค"

> ที่มาของตารางและรายการข้างต้นคือการอ่านโค้ดบน develop (ยังไม่ได้ตรวจหน้าจอจริง) — ต้องตรวจจริงตาม AC-9

## Change

### 1. เมนูส่งต่อ (เมนู 1) — เหลือ 2 ทางตามงาน

| ทางเข้า (ชื่อบนเมนู/การ์ด) | งาน | ประเภท referral | ช่องทาง (`dispatch_mode`) |
| --- | --- | --- | --- |
| **ส่งผู้ป่วยไปโรงพยาบาล** | ส่งผู้ป่วยฉุกเฉินไป รพ. | `medical-emergency` | `m5` (ทางหลัก) · `tracking` (ทางสำรอง — ใช้เมื่อ OneData ไม่พร้อม (health gate ≠ `ready`) หรือเมื่อเจ้าหน้าที่ประสาน รพ. เอง — D-5) |
| **ย้ายไปศูนย์อื่น** | ย้ายผู้เข้าพักไปศูนย์อื่นเพราะศูนย์เต็ม | `capacity` | — |

- ทางเข้าทั้งสองเป็น **การ์ด 2 ใบในหน้า `/back-office/referrals/new`** · navbar คงรายการเดียวในเมนู 1 ชี้ไปรายการส่งต่อ `/back-office/referrals`
- เมนู 4 "OneData ระบบส่งต่อผู้ป่วย (M5)" ถูกยุบเข้าทางเข้า "ส่งผู้ป่วยไปโรงพยาบาล"
- URL ของแต่ละขั้น (หน้าเดียว `/back-office/referrals/new` แยกด้วย query — ค่าอยู่ใน URL รีเฟรชแล้วอยู่ขั้นเดิม):

| ขั้น | URL | แสดง |
| --- | --- | --- |
| เลือกงาน | `/back-office/referrals/new` | การ์ด "ส่งผู้ป่วยไปโรงพยาบาล" และ "ย้ายไปศูนย์อื่น" (`medical_staff` เห็นการ์ดเดียว → ไปขั้นถัดไปทันที) |
| เลือกช่องทาง | `/back-office/referrals/new?task=hospital` | ตัวเลือก `m5` / `tracking` (FR-15) |
| ฟอร์ม M5 | `/back-office/referrals/new?task=hospital&dispatch_mode=m5` | `m5-referral-create` |
| ฟอร์ม tracking | `/back-office/referrals/new?task=hospital&dispatch_mode=tracking` | `referral-create-form` + `medical-referral-form` |
| ย้ายไปศูนย์อื่น | `/back-office/referrals/new?task=transfer` | `referral-create-form` + `capacity-referral-form` |

- `referral-create-form` ต้องไม่มีการ์ดเลือกประเภทแล้ว — ประเภทมาจาก `task` (`hospital` → `medical-emergency`, `transfer` → `capacity`) ส่งเข้าฟอร์มทาง prop · ก่อนเปลี่ยน: ฟอร์มเก็บประเภทเป็น state ภายใน (`selectedType`, ค่าเริ่มต้น `medical-emergency`) และมีการ์ด 3 ประเภทให้สลับเอง
- ค่า `task` / `dispatch_mode` ที่ไม่รู้จัก หรือที่บทบาทนั้นใช้ไม่ได้ (เช่น `medical_staff` + `task=transfer`) → หน้า `/back-office/referrals/new` ตรวจ query แล้วพากลับไปขั้นเลือกงาน · route guard (`requireReferralAccess` ใน `referrals/+layout.ts`) ไม่ตรวจ `task` และไม่เปลี่ยน — ตัวกันจริงคือการตรวจ query บนหน้านี้ + BFF `POST /api/back-office/referral` ที่ตอบ `403` เมื่อบทบาทสร้างประเภทนั้นไม่ได้
- คง 2 ฟอร์มเดิม (D-6) — "ส่งผู้ป่วยไปโรงพยาบาล" ให้เลือกช่องทางก่อน แล้วเข้าฟอร์มของช่องทางนั้น:
  - `m5` → `m5-referral-create` (เลือกผู้ป่วยหลายคน = 1 ชุด ผูกด้วย `batch_id`)
  - `tracking` → `referral-create-form` + `medical-referral-form` (เลือกผู้ป่วยหลายคน = 1 ใบต่อคน ไม่มี `batch_id`, ไม่เขียน `dispatch_mode` — ไม่มีค่า = `tracking`)
- ตัดกล่องแนะนำ "ไปที่ OneData (M5)" ออกจากฟอร์ม `tracking`
- **D17 ของ CR M5 ถูกแทนที่** ตามแผน A ใน #1251 (เดิม: M5 แยกเมนู OneData และฟอร์มส่งต่อเดิมบันทึก `tracking` อย่างเดียว) · **D3 ของ CR M5 คงเดิม** (เจ้าหน้าที่เลือกโหมดเองทีละใบ)
- ค่า `dispatch_mode`, กฎ transition, health gate และ field ของ referral **คงเดิมทั้งหมด** (D3, D5, D9, D11 ของ CR M5 ไม่เปลี่ยน)

### 2. รายการและหน้ารายละเอียด — เหลืออย่างละหนึ่ง

- `/back-office/referrals` เป็นรายการส่งต่อเดียว แสดงทั้งใบ `tracking` และชุด `m5` พร้อมตัวกรอง **ประเภท** (`medical-emergency` / `capacity` · ค่าเริ่มต้นไม่แสดงใบ `resource` — SA, SM เลือกตัวกรอง "ขอสนับสนุนทรัพยากร (เดิม)" เพื่อดูใบเดิมได้, D-1e) และ **ช่องทาง** (`m5` / `tracking`)
- ช่องทางมีเฉพาะใบ `medical-emergency` (ใบ `capacity` / `resource` ไม่มี field `dispatch_mode`) — เลือกตัวกรองช่องทางใดก็ตามแล้วรายการต้องมีเฉพาะ `medical-emergency`
- ตัวกรองต้องทำที่ BFF (รายการแบ่งหน้าด้วย `bookmark` — กรองฝั่ง client แล้วหน้าแสดงไม่ครบ) · ก่อนเปลี่ยน: `GET /api/back-office/referral` รับ `dispatch_mode` ค่าเดียวคือ `m5` (ค่าอื่นตอบ `400`) และไม่มี query ประเภท (ประเภทกรองจากบทบาทผู้ใช้อย่างเดียว) · หลังเปลี่ยน: ดู FR-4a
- หน้ารายละเอียดชุดเหลือ URL เดียวคือ `/back-office/referrals/[id]/batch` · `/back-office/onedata/m5/[id]` redirect ไป URL นี้ด้วย `id` เดิม (ทั้งสอง route ใช้ `ReferralBatchView` กับ `id` ชุดเดียวกันอยู่แล้ว — D-3)
- ลิงก์ที่ยังชี้หน้าเก่าต้องเปลี่ยนด้วย (ไม่พึ่ง redirect):
  - `referral-list.svelte` `groupHref`: ชุด M5 ปัจจุบันไป `oneDataM5BatchPath(id)` → เปลี่ยนเป็น `/back-office/referrals/[id]/batch` · ชุด M5 ที่มีผู้ป่วย 1 คนยังต้องเปิด `/batch` (ไม่ใช่หน้ารายละเอียดใบ) ไม่เช่นนั้นแผงปุ่มส่งเข้า M5 / แจ้งรถออกจะหายไป · ใบ `tracking` / `capacity` คงกฎเดิม (`count > 1` → `/batch`, 1 ใบ → `/back-office/referrals/[id]`)
  - `referral-batch-view.svelte`: ปุ่มย้อนกลับปัจจุบัน hardcode "กลับไป OneData (M5)" ไป `ONEDATA_M5_PATH` → เปลี่ยนเป็นกลับไปรายการส่งต่อ `/back-office/referrals` (ชื่อปุ่มไม่มีรหัส M5 — §5)
- `/back-office/onedata/m5` (รายการแยก) ถูกยุบ — เปิด URL เก่าต้อง redirect ไปรายการส่งต่อพร้อมตัวกรองช่องทาง `m5`

### 3. ขอของจากคลังกลาง — ย้ายไปเมนู 2 "บริหารทรัพยากร"

- หน้า M6 คง path `/back-office/onedata/m6` (D-4) — ย้ายเฉพาะรายการเมนูไปอยู่ในเมนู 2 ข้าง "คลัง" ชื่อเมนู = ชื่องาน (เช่น "ขอของจากคลังกลาง") ไม่มีรหัส M6 เป็นชื่อหลัก · guard `requireCentralWarehouseAccess` และ BFF คงเดิม
- กลุ่มเมนู "4. OneData Platform" ถูกลบ (ไม่เหลือรายการ) ลำดับเลขของกลุ่มถัดไป ("5. ตั้งค่าระบบ") เปลี่ยนเป็น 4
- หน้า Portal (`portal-menu.ts`): ลบฝ่าย `onedata` · ย้ายการ์ด `onedata-m6` ไปฝ่าย **`supply` ("ฝ่ายพัสดุและคลัง")** โดยคง `roles: [WH]` (ไม่เปลี่ยนเป็น `SC` — `supply_coordinator` ยังเข้าไม่ได้ตาม D2 ของ CR M6) · ลบการ์ด `onedata-m5` · การ์ด `referrals` คงอยู่ฝ่าย `management`
- สิทธิ์เข้าเมนูคงเดิม (SA, SM, `warehouse_staff`; **ไม่รวม** `supply_coordinator` — D2 ของ CR M6)

### 4. เลิกสร้างใบ "ขอสนับสนุนทรัพยากร" (`resource`) — ใช้ขอของจากคลังกลาง (M6) แทน

- ตัวเลือก `resource` ถูกเอาออกจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ · **ไม่มีทางเข้าสร้างใบ `resource` ใหม่ใน UI ที่ไหนอีก** (D-1) · งานขอของ / ทรัพยากรให้ใช้หน้าขอของจากคลังกลาง `/back-office/onedata/m6` (เมนู 2 ข้าง "คลัง" — §3) · หน้า M6 ไม่เพิ่มส่วนใหม่
- `resource-referral-form.svelte` ไม่ถูกใช้ในฟอร์มสร้างอีก (ลบได้ในงานนี้ ถ้าไม่มีที่อื่นใช้)
- **ซ่อนเฉพาะ UI** (D-1d): BFF `POST /api/back-office/referral` และ `_auth.ts` ไม่เปลี่ยน — SA, SM ที่เรียก API ตรงยังสร้าง `referral_type: resource` ได้ · ข้อจำกัดนี้ยอมรับแล้ว ให้บันทึกเป็นหมายเหตุใต้แถว "Referral — capacity / resource" ใน `role-permission-matrix.md` §3 ("`resource`: ไม่มีทางเข้าสร้างใน UI ตั้งแต่ CR นี้ · API ยังรับ")
- **ใบ `resource` เดิม** (D-1e): ข้อมูลไม่เปลี่ยน ไม่ลบ ไม่แปลง (field, กฎ transition, `schema_v` เท่าเดิม) · ยังเปลี่ยนสถานะต่อได้ตามกฎเดิม (ส่ง / ถอน / ตอบรับ) จนปิดใบ ด้วยสิทธิ์เดิม SA, SM · หน้ารายละเอียด `/back-office/referrals/[id]` เดิม
- ใบ `resource` แสดงในรายการส่งต่อ `/back-office/referrals` **เฉพาะเมื่อเลือกตัวกรองประเภท "ขอสนับสนุนทรัพยากร (เดิม)"** (`referral_type=resource`) · ตัวเลือกนี้แสดงเฉพาะ SA, SM · ค่าเริ่มต้นของรายการไม่แสดง `resource`

### 5. ชื่อเมนูใช้ชื่องาน รหัส M5/M6 เป็นตัวหนังสือรอง

- ชื่อหลักใช้ชื่องาน รหัสระบบ (M5 / M6, OneData) แสดงเป็นข้อความรอง (caption / badge) เท่านั้น
- ใช้กับ: navbar (`static.ts`), portal menu (`portal-menu.ts` ชื่อภาษาไทย, `portal-menu-labels.ts` ชื่อภาษาอังกฤษ), หัวหน้าหน้า, `m5-gate-alert`, ปุ่มย้อนกลับของ `referral-batch-view`
- คำว่า "เบิก" ในหน้าขอของจากคลังกลาง (เช่นแท็บ "ตะกร้าขอเบิก") **คงตาม UI เดิม** ไม่ต้องเปลี่ยน (D-7)

### 6. ของจาก M6 — แสดงที่ไหน

- ของที่รับจาก M6 (donation `channel: m6`) ย้ายไปแสดงและรับเข้าที่หน้าขอของจากคลังกลาง `/back-office/onedata/m6` (D-2) และไม่แสดงในหน้า "บริจาค" `/back-office/stock-donations` อีก
- ก่อนเปลี่ยน: รายการ, การรับของ (scan station) และ "ปิดใบ — ไม่ได้รับของ" (`close-m6-empty-dialog`, D20 ของ CR M6) อยู่ในหน้า "บริจาค"
- ข้อมูลไม่เปลี่ยน: ยังเป็น doc `donation` `channel: m6` เดิม (`_id`, field, `schema_v` เท่าเดิม) และ worker ยังสร้างเหมือนเดิม — ย้ายเฉพาะหน้าจอ
- ใครรับของ M6 ได้หลังย้าย: SA, SM, `warehouse_staff` ของศูนย์ (สิทธิ์เดียวกับหน้า M6) · `donation_staff` รับของ M6 ไม่ได้อีก (D-2a — เปลี่ยนสิทธิ์)

## Requirements

| id | ข้อกำหนด |
| --- | --- |
| FR-1 | หน้า `/back-office/referrals/new` ต้องมีทางเข้าเพียง 2 ทาง (การ์ด): "ส่งผู้ป่วยไปโรงพยาบาล" และ "ย้ายไปศูนย์อื่น" · URL ของแต่ละขั้นตามตาราง §1 · navbar มีรายการส่งต่อรายการเดียว |
| FR-2 | ขั้นเลือกช่องทางของ "ส่งผู้ป่วยไปโรงพยาบาล" ต้องเลือก `m5` ไว้ก่อนเมื่อ OneData พร้อม (health gate = `ready`) และเจ้าหน้าที่เปลี่ยนเป็น `tracking` ได้เอง · เมื่อ OneData ไม่พร้อม ระบบบังคับเป็น `tracking` สำหรับการส่ง — ปิดเฉพาะการส่งเข้า M5 ฟอร์ม M5 ยังบันทึกร่างได้ (D-5b, D3 ของ CR M5) |
| FR-3 | ต้องบันทึกแบบ `tracking` ได้เมื่อ OneData ไม่พร้อม หรือเมื่อเจ้าหน้าที่ประสาน รพ. เอง และแสดงว่าเป็นทางสำรอง · ไม่บังคับใส่เหตุผลเมื่อเลือก `tracking` ตอน OneData พร้อม (D-5a) |
| FR-4 | `/back-office/referrals` ต้องแสดงใบ `medical-emergency` และ `capacity` ทุกช่องทางในรายการเดียว พร้อมตัวกรองประเภทและช่องทาง ค่าตัวกรองอยู่ใน URL · ค่าเริ่มต้นไม่แสดง `resource` · SA, SM มีตัวเลือกประเภท "ขอสนับสนุนทรัพยากร (เดิม)" เพื่อดูใบ `resource` เดิม (D-1e) |
| FR-4a | `GET /api/back-office/referral` ต้องรับ `dispatch_mode` = `m5` หรือ `tracking` และ query `referral_type` (`medical-emergency` / `capacity` / `resource`) · ค่านอกนี้ตอบ `400` · **`dispatch_mode=tracking` = ใบ `medical-emergency` ที่ไม่มี field `dispatch_mode` หรือมีค่า `tracking` เท่านั้น** — ต้องไม่คืนใบ `capacity` / `resource` (ซึ่งไม่มี field นี้เลย) · `dispatch_mode=m5` คืนเฉพาะใบ `medical-emergency` เช่นกัน · `referral_type` ต้องตัดกับประเภทที่บทบาทผู้ใช้เห็นได้ (`medical_staff` ขอ `capacity` หรือ `resource` = รายการว่าง ไม่ใช่เห็นข้อมูล) · แก้ `api-contract.md` §2.10 ในงานเดียวกัน · schema: แก้ทั้ง `referralListQuerySchema` (BFF `parseListQuery`) และ `referralFilterSchema` (ที่ `listPage()` ใช้ตรวจค่าก่อน query) — ปัจจุบันทั้งคู่ล็อก `dispatch_mode: z.literal('m5')` ถ้าแก้ตัวเดียวการกรอง `tracking` จะ error · `listPage` (`referral.server-repository.ts`): `tracking` ต้องจับทั้งใบที่ไม่มี field (`$exists: false`) และค่า `tracking` บวกเงื่อนไข `referral_type: medical-emergency` และรวมกับ `$or` ของศูนย์ที่มีอยู่ด้วย `$and` (ห้ามเขียนทับ `selector.$or`) · ประเภทใช้ `referral_types` ที่ repo รองรับอยู่แล้ว · ไม่ส่ง `referral_type` = คืนเฉพาะ `medical-emergency` / `capacity` (D-1e) |
| FR-5 | หน้ารายละเอียดชุดต้องมี URL เดียว URL อีกตัวต้อง redirect ด้วย `redirect()` ใน `load` ของ `+page.ts` / `+layout.ts` (แอปเป็น SPA `ssr = false` ไม่มี HTTP redirect ฝั่ง server) · ลิงก์ในแอปต้องชี้ URL ใหม่ตรง ๆ ตาม §2: `groupHref` ของ `referral-list.svelte` ส่งชุด M5 (รวมชุดที่มีผู้ป่วย 1 คน) ไป `/back-office/referrals/[id]/batch` · ปุ่มย้อนกลับของ `referral-batch-view.svelte` กลับไป `/back-office/referrals` |
| FR-6 | redirect ของ route M5 เดิม: `/back-office/onedata/m5` → `/back-office/referrals?dispatch_mode=m5` · `/back-office/onedata/m5/new` → `/back-office/referrals/new?task=hospital&dispatch_mode=m5` · `/back-office/onedata/m5/[id]` → `/back-office/referrals/[id]/batch` (FR-5) |
| FR-7 | หน้าขอของจากคลังกลาง (M6) ต้องอยู่ในเมนู 2 ข้าง "คลัง" และกลุ่ม "OneData Platform" ต้องถูกลบจาก navbar และ portal menu · Portal (`portal-menu.ts`): การ์ด `onedata-m6` ย้ายไปฝ่าย `supply` ("ฝ่ายพัสดุและคลัง") คง `roles: [WH]` · ลบการ์ด `onedata-m5` · การ์ด `referrals` คงในฝ่าย `management` (§3) |
| FR-8 | donation `channel: m6` ต้องแสดงในหน้า `/back-office/onedata/m6` (รายการ + รับของ + ปิดใบไม่ได้รับของ) และต้องไม่แสดงในรายการ/scan station ของหน้า "บริจาค" (D-2) · สิทธิ์รับของตาม FR-16 |
| FR-9 | path หน้า `/back-office/onedata/m6` และ BFF `/api/back-office/central-warehouse/*`, `/api/back-office/referral/**` ต้องคงเดิม (D-4) · path ไม่เปลี่ยน แต่พฤติกรรม BFF เปลี่ยน 3 จุด: query ของ referral list (FR-4a), donations BFF กรอง `m6` ออกจากรายการของหน้า "บริจาค" (FR-8) และตอบ `403` ใบ `m6` (FR-16) |
| FR-10 | ประเภท `resource` ต้องหายจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ และไม่มีทางเข้าสร้างใบ `resource` ใหม่ใน UI ที่ไหน (D-1) · หน้า M6 ไม่เพิ่มส่วน `resource` · BFF `POST /api/back-office/referral` ไม่เปลี่ยน (ซ่อนเฉพาะ UI — D-1d) · ใบ `resource` เดิม: ข้อมูลและกฎ transition ไม่เปลี่ยน เปลี่ยนสถานะต่อได้จนปิดใบด้วยสิทธิ์เดิม SA, SM และเปิดหน้ารายละเอียดได้ (D-1e) · `referral-create-form` ต้องไม่มีการ์ดเลือกประเภท ประเภทถูกกำหนดจาก `task` ตาม §1 และเปลี่ยนในฟอร์มไม่ได้ |
| FR-11 | ชื่อหลักของทุกเมนู/หน้าที่ระบุใน §5 ต้องไม่ใช้รหัส "M5"/"M6" เป็นข้อความหลัก |
| FR-12 | สิทธิ์เข้าแต่ละเมนู/route ต้องไม่เปลี่ยนจากเดิม (ดู "สิทธิ์" ด้านล่าง) ยกเว้นการรับของ M6 ตาม FR-16 |
| FR-13 | `medical_staff` ต้องเห็นทางเข้าเกี่ยวกับ "ส่งผู้ป่วยไปโรงพยาบาล" เพียงทางเดียว และไม่เห็น "ย้ายไปศูนย์อื่น" (คงกฎ D8/D16 ของ CR M5: เห็นเฉพาะ `medical-emergency`) |
| FR-14 | ~~ห้ามใช้คำว่า "เบิก" ในหน้าขอของจากคลังกลาง~~ — **ยกเลิก** (D-7: คำว่า "เบิก" คงตาม UI เดิม) · คง id ไว้ไม่เรียงเลขใหม่ |
| FR-15 | ทางเข้า "ส่งผู้ป่วยไปโรงพยาบาล" ต้องให้เลือกช่องทาง (`m5` / `tracking`) ก่อนเข้าฟอร์ม และเปิดฟอร์มตาม D-6 · ตัวเลือก `tracking` แสดงเสมอ (D-5) · ฟอร์มทั้งสองไม่เปลี่ยนรูปแบบข้อมูลที่บันทึก · ฟอร์มของ `task=hospital` สร้างได้เฉพาะ `medical-emergency` และฟอร์มของ `task=transfer` สร้างได้เฉพาะ `capacity` |
| FR-16 | การรับของ / ปิดใบ donation `channel: m6` ทำได้เฉพาะ SA, SM, `warehouse_staff` ของศูนย์ (D-2a) · บังคับที่ BFF `POST /api/back-office/donations/[query]` และ `…/close` (ใบ `m6` + ผู้เรียกไม่ใช่ 3 บทบาทนี้ → `403`) ไม่ใช่แค่ซ่อน UI · **และ** บังคับที่ `validate_doc_update` ของ shelter DB (D-2b) เพราะผู้ใช้เขียน CouchDB ตรงได้ (remote-first): (1) แก้ doc `donation` ที่ `oldDoc.channel = m6` ได้เฉพาะ SA, SM, `warehouse_staff` · (2) `stock_ledger` ที่ `ref_id` ขึ้นต้นด้วย `donation:m6-` เขียนได้เฉพาะ SA, SM, `warehouse_staff` (ข้อยกเว้น `donation_staff` ของ CR-227 ไม่ใช้กับ M6) · กฎทั้งสองต้องวาง**หลัง** bypass ของ `_admin` / `repl:{code}` (`isCouchAdmin` ใน `shelter-access-design.ts`) — donations BFF เขียนด้วย admin (`adminRaw`), worker สร้างใบ `m6` ด้วย admin และ edge replicate ด้วย `repl:{code}` ทั้งสามต้องผ่านเหมือนเดิม · ใบ channel อื่นคงสิทธิ์แถว Donation เดิม (รวม `donation_staff`) |
| FR-17 | component รับของ M6 (`received-donations-list`, `scan-station`, `close-m6-empty-dialog`) ต้องย้ายจาก `routes/(protected)/back-office/stock-donations/components` ไป `$lib/features/donations/ui` และ export ผ่าน barrel `$lib/features/donations` · หน้า `stock-donations` และ `onedata/m6` import ผ่าน barrel เท่านั้น (กฎ layering — ไม่ import ข้าม route) |

### สิทธิ์

| เมนู / หน้า | บทบาท |
| --- | --- |
| ส่งผู้ป่วยไปโรงพยาบาล | SA, SM, `medical_staff` ของศูนย์ |
| ย้ายไปศูนย์อื่น | SA, SM |
| ขอของจากคลังกลาง | SA, SM, `warehouse_staff` (ไม่รวม `supply_coordinator`) — ไม่เปลี่ยน |
| สร้างใบ `resource` ใหม่ | ไม่มีทางเข้าใน UI · API คงเดิม (SA, SM — D-1d) |
| ใบ `resource` เดิม (ดูในรายการ / เปลี่ยนสถานะ) | SA, SM — ไม่เปลี่ยน (D-1e) |
| รับของ / ปิดใบ donation `channel: m6` | **ก่อน:** SA, SM, WS, `donation_staff` (แถว Donation) → **หลัง:** SA, SM, `warehouse_staff` (D-2a) |

## Acceptance

| id | เงื่อนไขที่ตรวจได้ |
| --- | --- |
| AC-1 | SM เปิด `/back-office/referrals/new` เห็นการ์ด 2 ใบตาม FR-1 · navbar ไม่มีกลุ่ม "OneData Platform" · รีเฟรชแต่ละขั้นในตาราง §1 แล้วยังอยู่ขั้นเดิม |
| AC-2 | `medical_staff` เห็น "ส่งผู้ป่วยไปโรงพยาบาล" ทางเดียว ไม่มีเมนูซ้ำ · เปิด `/back-office/referrals/new?task=transfer` ตรง ๆ → หน้าพากลับไปขั้นเลือกงาน (การตรวจ query บนหน้า — §1; route guard `requireReferralAccess` ปล่อยผ่านและไม่เปลี่ยน) · `POST /api/back-office/referral` ด้วย `referral_type: capacity` → `403` (BFF test) |
| AC-3 | รายการส่งต่อแสดงชุด M5 และใบ `tracking` รวมกัน กรองด้วยประเภท/ช่องทางได้ และรีเฟรชแล้วตัวกรองยังอยู่ · กรองแล้วกด "หน้าถัดไป" ยังได้เฉพาะใบที่ตรงตัวกรอง |
| AC-3a | `server.test.ts` ของ BFF referral: `dispatch_mode=tracking` คืนเฉพาะใบ `medical-emergency` แบบ tracking (รวมใบเก่าที่ไม่มี field) — มีใบ `capacity` / `resource` ในฐานข้อมูลแล้วต้องไม่ติดมา · `dispatch_mode=m5` คืนเฉพาะใบ M5 · `referral_type` ทำงาน (รวม `resource` สำหรับ SA / SM) · ค่าผิดตอบ `400` · `medical_staff` + `referral_type=capacity` หรือ `resource` ได้รายการว่าง · unit test ของ `referralFilterSchema` รับ `dispatch_mode: 'tracking'` |
| AC-4 | เปิด `/back-office/onedata/m5/[id]` → ไปที่ `/back-office/referrals/[id]/batch` ด้วย `id` เดิม · กดชุด M5 ในรายการส่งต่อ (รวมชุดที่มีผู้ป่วย 1 คน) → ไป `/back-office/referrals/[id]/batch` ตรง ๆ และเห็นแผงปุ่มส่งเข้า M5 / แจ้งรถออก · ปุ่มย้อนกลับในหน้าชุดกลับไป `/back-office/referrals` · เปิด `/back-office/onedata/m5` → รายการส่งต่อที่กรอง `dispatch_mode=m5` · เปิด `/back-office/onedata/m5/new` → `/back-office/referrals/new?task=hospital&dispatch_mode=m5` · เปิด `/back-office/onedata/m6` → หน้าขอของจากคลังกลางตามเดิม |
| AC-5 | `warehouse_staff` เห็น "ขอของจากคลังกลาง" ในเมนู 2 · `supply_coordinator` ไม่เห็นและเข้า route ไม่ได้ |
| AC-6 | ฟอร์มส่งต่อไม่มีตัวเลือก "ขอสนับสนุนทรัพยากร" และไม่มีหน้าไหนใน UI สร้างใบ `resource` ใหม่ได้ (หน้า M6 ไม่มีส่วน `resource`) · รายการส่งต่อค่าเริ่มต้นไม่แสดงใบ `resource` · SM เลือกตัวกรอง "ขอสนับสนุนทรัพยากร (เดิม)" แล้วเห็นใบ `resource` เดิม เปิดหน้ารายละเอียดและเปลี่ยนสถานะต่อได้จนปิดใบ · `medical_staff` ไม่เห็นตัวเลือกนี้ · ในขั้น `task=transfer` และ `task=hospital&dispatch_mode=tracking` ไม่มีการ์ดเลือกประเภท และใบที่สร้างมีประเภทตรงกับ `task` |
| AC-6a | donation `channel: m6` ที่ worker สร้าง: เห็นและรับของได้ที่ `/back-office/onedata/m6` · ไม่โผล่ในหน้า "บริจาค" · ปิดใบ "ไม่ได้รับของ" ได้จากหน้า M6 |
| AC-6b | `donation_staff` เรียก `POST /api/back-office/donations/[query]` หรือ `…/close` กับใบ `m6` → `403` และไม่มีอะไรถูกเขียน · ใบ channel อื่นยังรับได้ตามเดิม (BFF test) · `shelter-access-design.test.ts`: `donation_staff` PUT ตรงไป CouchDB — แก้ donation `channel: m6` → `forbidden` · เขียน `stock_ledger` `ref_id: donation:m6-…` → `forbidden` · `stock_ledger` `reason: donation` ของใบ channel อื่น → ผ่าน · `warehouse_staff` / SM ทำทั้งสองอย่างได้ · `_admin` และ `repl:{code}` ของศูนย์นั้นเขียนทั้งสองอย่างได้ (BFF / worker / edge replication ไม่ถูกปฏิเสธ) |
| AC-7 | ค่า `label` / `title` ของ navbar (`static.ts`) และ portal menu ทั้งชื่อภาษาไทย (`portal-menu.ts`) และภาษาอังกฤษ (`portal-menu-labels.ts`) ไม่มี "M5" / "M6" / "OneData" — ตรวจด้วย unit test ที่วนทุกรายการเมนูของทั้ง 3 ไฟล์ (ไม่ใช้ `rg` ทั้งไฟล์ เพราะจะเจอ comment และชื่อ test) · รหัสระบบอยู่ได้เฉพาะ field ข้อความรอง · `portal-menu.test.ts`: การ์ด `onedata-m6` อยู่ฝ่าย `supply` และ `supply_coordinator` ไม่เห็น · ไม่มีฝ่าย `onedata` และการ์ด `onedata-m5` |
| AC-7a | ~~หน้าขอของจากคลังกลางไม่มีคำว่า "เบิก"~~ — **ยกเลิก** (D-7) |
| AC-8 | health gate ≠ `ready` (D-5b): ปุ่มส่งเข้า M5 / แจ้งรถออก / ถอนชุด ถูกปิด แต่ฟอร์ม M5 ยังบันทึกร่างได้ (D3 ของ CR M5) · บันทึก `tracking` ได้ — พฤติกรรมเดิมของ CR M5 ไม่เปลี่ยน |
| AC-8a | OneData พร้อม: ขั้นเลือกช่องทางเลือก `m5` ไว้ก่อน · เปลี่ยนเป็น `tracking` แล้วบันทึกได้ (FR-2, FR-3) |
| AC-9 | ตรวจหน้าจอจริงใน browser ครบทุก role ที่กระทบ: SA, SM, `medical_staff`, `warehouse_staff`, `supply_coordinator` |
| AC-10 | `static.test.ts`, `static.guards.test.ts`, `portal-menu.test.ts`, `portal-menu-labels.test.ts`, `referral.ui-helpers.test.ts`, BFF referral `server.test.ts`, test ของ donations BFF, `shelter-access-design.test.ts` ผ่าน · `e2e/referrals.test.ts`, `e2e/volunteer-access-roles.test.ts` อัปเดตตามเมนู/URL ใหม่และผ่าน · `pnpm check` และ `svelte-autofixer` ของ `.svelte` ที่แก้ผ่าน |

## Impact

| ส่วน | สิ่งที่ต้องแก้ |
| --- | --- |
| docs | `sitemap.md` §2.8 (ย้าย/ยุบแถว, redirect, แก้คำอธิบาย `/referrals` "SM เท่านั้น" ที่ล้าสมัย) · `role-permission-matrix.md` §3 (ชื่อแถว + ลิงก์ CR · หมายเหตุแถว "Referral — capacity / resource": `resource` ไม่มีทางเข้าสร้างใน UI, API ยังรับ, ใบเดิมทำต่อได้จนปิดใบ — D-1d, D-1e · **เปลี่ยนสิทธิ์**: รับของ / ปิดใบ M6 ย้ายจากแถว Donation ไปแถว Central Warehouse (M6) — `donation_staff` ไม่ได้ (D-2a) · สิทธิ์อื่นคงเดิม) · `schema.md` (กฎ VDU ใหม่ — D-2b) · `api-contract.md` §2.10 (query ของ list — FR-4a) · CR M5 D17 และ CR M6 D18 → เมื่อร่างนี้ approve ให้เพิ่มบันทึก "superseded บางส่วนโดย CR นี้" ใน Decision log ของทั้งสองฉบับ (D-0) |
| nav | `static.ts` (ลบกลุ่ม 4, ย้าย M6 ไปเมนู 2, เปลี่ยนชื่อ), `portal-menu.ts` (ลบฝ่าย `onedata` + การ์ด `onedata-m5`, ย้ายการ์ด `onedata-m6` ไปฝ่าย `supply` คง `roles: [WH]`, ชื่อภาษาไทย) + `portal-menu-labels.ts` (ชื่อภาษาอังกฤษ) — FR-7 |
| routes | `referrals/**` (ตัวกรอง, ทางเข้า 2 ทาง, query `task` / `dispatch_mode` ของ `/new`), `onedata/m5/**` (เปลี่ยนเป็น redirect — FR-6), `onedata/m6` (path คงเดิม; แก้เฉพาะชื่อหัวหน้า — §5) · `onedata/+layout.svelte` คงเดิม |
| BFF | `routes/api/back-office/referral/+server.ts` (`parseListQuery`) + `referral.schema.ts` (`referralListQuerySchema` **และ** `referralFilterSchema`) + `referral.server-repository.ts` (`listPage` selector — `tracking` จำกัดเฉพาะ `medical-emergency`) — FR-4a · `POST /api/back-office/referral` ไม่เปลี่ยน (D-1d) · donations BFF (`[query]/+server.ts`, `[query]/close/+server.ts`) ตรวจสิทธิ์ใบ `m6` (FR-16) + รายการ/search ของหน้า "บริจาค" กรอง `m6` ออก (FR-8) · path BFF คงเดิม |
| UI | `referral-create-form.svelte` (เอาการ์ดเลือกประเภทและ `selectedType` ภายในออก รับประเภทจาก `task` ผ่าน prop, เอา `resource` ออก, ตัดกล่องแนะนำ OneData ที่ชี้ไปอีกเมนู) · `referrals/new/+page.svelte` (อ่าน `task` / `dispatch_mode` แล้วเลือกขั้น/ฟอร์ม), หน้าเลือกช่องทางของ "ส่งผู้ป่วยไปโรงพยาบาล" (FR-15) · `medical-referral-form.svelte` / `m5-referral-create.svelte` / `m5-referral-form.svelte` คงฟอร์มเดิม แก้เฉพาะข้อความ/ลิงก์ (D-6), `resource-referral-form.svelte` (ไม่ใช้ในฟอร์มสร้างอีก — D-1) · `referral-list.svelte` (ตัวกรอง รวมตัวเลือก "ขอสนับสนุนทรัพยากร (เดิม)" เฉพาะ SA / SM — D-1e · `groupHref` ชุด M5 → `/back-office/referrals/[id]/batch` — FR-5), `referral-batch-view.svelte` (ปุ่มย้อนกลับ "กลับไป OneData (M5)" → กลับไปรายการส่งต่อ — FR-5), `m5-gate-alert.svelte` (ข้อความอ้างเมนู "การส่งต่อผู้เข้าพัก"), `referral.m5.ui.ts` (`oneDataM5BatchPath` / `ONEDATA_M5_PATH` เลิกใช้ในลิงก์), `referral.ui-helpers.ts` · หน้าขอของจากคลังกลาง: คำว่า "เบิก" คงเดิม (D-7) |
| donation | ย้าย `received-donations-list`, `scan-station`, `close-m6-empty-dialog` จาก route `stock-donations/components` ไป `$lib/features/donations/ui` + export ผ่าน barrel (FR-17) · หน้า `stock-donations` กรอง `channel: m6` ออก · หน้า `onedata/m6` ใช้ component เหล่านี้รับของ M6 (D-2) · BFF/query ของ donation ต้องกรองตาม channel ได้ · `role-permission-matrix.md` หมายเหตุ CR M6 D2 ("การรับของ M6 ใช้สิทธิ์แถว Donation") (D-2a) |
| VDU | `shelter-access-design.ts` — กฎใหม่ของ donation `channel: m6` และ `stock_ledger` `ref_id: donation:m6-*` (FR-16, D-2b) · deploy design doc ใหม่ไปทุก shelter DB ตามกลไกเดิมของ `shelter-access-design` |
| test | unit test ของ nav/portal/guards/ui-helpers · BFF referral `server.test.ts` · donations BFF test · `shelter-access-design.test.ts` (AC-6b) · `e2e/referrals.test.ts`, `e2e/volunteer-access-roles.test.ts` |
| ไม่กระทบ | รูปร่าง doc / `schema_v`, worker, FastAPI, path ของ BFF, route guard (`roles.ts`, `guards/auth.ts` — หน้า M6 ใช้ `requireCentralWarehouseAccess` เดิม), `api-contract.md` §2.11 |

## Migration

N/A — ไม่เปลี่ยนรูปร่าง doc ที่ persist (`schema_v` ไม่เปลี่ยน) ใบ referral ประเภท `resource` ที่มีอยู่ไม่ถูกลบหรือแปลง และยังทำต่อได้จนปิดใบ (D-1e) ลิงก์/bookmark เก่าของ route ที่ย้ายใช้ redirect (FR-5, FR-6)

## เรื่องที่ต้องตัดสิน

### ตัดสินแล้ว

- **D-0 — วิธี track** ✅ (2026-12-08): บันทึกในไฟล์ CR นี้ (`docs/changes/draft-referral-menu-by-task.md`) เป็น CR แยก · เมื่อ approve ให้เพิ่มบันทึก "superseded บางส่วน" ใน Decision log ของ CR M5 (D17) และ CR M6 (D18) · ตัวเลือกที่ไม่เลือก: แก้ D17/D18 ในร่างเดิมโดยตรง, Notion / `decision sync` note
- **D-1 — "ขอสนับสนุนทรัพยากร" (`resource`)** ✅ (แก้ 2026-12-09 ตาม review รอบ 2 บน PR #1608): **เลิกใช้ `resource` แบบเก่า** — ตัดออกจากเมนูส่งต่อ ไม่มีทางเข้าสร้างใหม่ใน UI งานขอของ / ทรัพยากรให้ใช้ M6 ที่วางทางเข้าไว้ข้างเมนูคลังแทน (§3, §4) · แทนที่ D-1 (ข) เดิม · ตัวเลือกที่ไม่เลือก: (ข) ย้ายฟอร์ม `resource` ไปเป็นส่วน "ขอสนับสนุนจากองค์กรภายนอก" ในหน้า M6 (ตัดสินไว้ก่อนหน้า แล้วถูกแทนที่)
- ~~**D-1b — ใครใช้ส่วน "ขอสนับสนุนจากองค์กรภายนอก"**~~ — **ตกไป** (2026-12-09) เพราะไม่มีส่วนนี้ในหน้า M6 แล้ว (D-1)
- ~~**D-1c — ใบ `resource` แสดงในรายการที่ไหน (เฉพาะหน้า M6)**~~ — **ตกไป** (2026-12-09) แทนที่ด้วย D-1e
- **D-1d — BFF ปฏิเสธการสร้าง `resource` ไหม** ✅ (2026-12-09): **ซ่อนเฉพาะ UI** · BFF `POST /api/back-office/referral` และ `_auth.ts` ไม่เปลี่ยน — SA, SM ที่เรียก API ตรงยังสร้างได้ (ข้อจำกัดที่ยอมรับ บันทึกเป็นหมายเหตุใน `role-permission-matrix.md` §3) · ตัวเลือกที่ไม่เลือก: API ตอบ `400` เมื่อ `referral_type: resource` และแก้แถวสิทธิ์ให้เหลือการสร้างแค่ `capacity`
- **D-1e — ใบ `resource` เดิมที่ยังค้าง (`draft` / `sent`)** ✅ (2026-12-09): **ทำต่อได้จนปิดใบ** — เปลี่ยนสถานะตามกฎเดิม (ส่ง / ถอน / ตอบรับ) ด้วยสิทธิ์เดิม SA, SM · แสดงในรายการส่งต่อเมื่อเลือกตัวกรอง "ขอสนับสนุนทรัพยากร (เดิม)" (เฉพาะ SA, SM) ค่าเริ่มต้นไม่แสดง · ตัวเลือกที่ไม่เลือก: อ่านอย่างเดียว (BFF ปฏิเสธ transition ทุกแบบ)
- **D-2 — ของที่รับจาก M6 แสดงที่ไหน** ✅ (2026-12-09): **(ข) ย้ายไปไว้กับหน้าขอของจากคลังกลาง** `/back-office/onedata/m6` · ไม่แสดงในหน้า "บริจาค" · ข้อมูลไม่เปลี่ยน (FR-8, AC-6a) · ตัวเลือกที่ไม่เลือก: (ก) คงไว้ในหน้า "บริจาค" แล้วติดป้าย
- **D-2a — ใครรับของ M6 ได้** ✅ (2026-12-09): **(ข) เฉพาะ SA, SM, `warehouse_staff`** · `donation_staff` รับของ M6 ไม่ได้อีก — **เปลี่ยนสิทธิ์** (FR-12, FR-16, AC-6b, `role-permission-matrix.md` §3) · ตัวเลือกที่ไม่เลือก: (ก) คงสิทธิ์เดิมโดยเปิดส่วนรับของในหน้า M6 ให้ `donation_staff`
- **D-2b — บังคับ FR-16 ที่ไหน** ✅ (2026-12-09): **(ก) BFF + `validate_doc_update`** ของ shelter DB — ปิดช่องเขียน CouchDB ตรงของ `donation_staff` (FR-16, AC-6b) · ต้อง review ก่อน implement (การบังคับสิทธิ์ฝั่ง server) · ตัวเลือกที่ไม่เลือก: (ข) กั้นแค่ BFF แล้วบันทึกข้อจำกัด
- **D-3 — URL รายละเอียดชุด** ✅ (2026-12-08): คง **`/back-office/referrals/[id]/batch`** · `/back-office/onedata/m5/[id]` redirect มา (FR-5, FR-6) · ตัวเลือกที่ไม่เลือก: คง `/back-office/onedata/m5/[id]`
- **D-4 — path หน้า M6** ✅ (2026-12-08): คง **`/back-office/onedata/m6`** · ย้ายเฉพาะรายการเมนูไปเมนู 2 และเปลี่ยนชื่อ (FR-7, FR-9) · ตัวเลือกที่ไม่เลือก: ย้ายไป path ใต้ทรัพยากร (เช่น `/back-office/supply/central-warehouse`)
- **D-5 — ใครเลือกช่องทาง M5 / tracking** ✅ (2026-12-09): **(ก)** ระบบเลือก `m5` ไว้ก่อน เจ้าหน้าที่เปลี่ยนเป็น `tracking` ได้เอง · OneData ไม่พร้อม = บังคับ `tracking` · ครอบทั้ง 2 กรณีใน #1251 แผน A ("ทางสำรองตอน OneData ใช้ไม่ได้หรือประสาน รพ. เอง") และคง D3 ของ CR M5 · ที่มา: แผน A ที่ owner เลือก 2026-11-20 + review บน PR #1608 · ตัวเลือกที่ไม่เลือก: (ข) ระบบเลือกตามสถานะ OneData อย่างเดียว — ขัดกับข้อตกลงใน #1251 (คอมเมนต์ 2026-11-20: `tracking` ใช้เมื่อ "OneData ใช้ไม่ได้ หรือประสาน รพ. เอง") และขัด D3 ของ CR M5 (staff เลือกโหมดต่อใบ) · ถ้าเลือก (ข) จะต้องกำหนดเพิ่มว่าเปิด `/back-office/referrals/new?task=hospital&dispatch_mode=tracking` ตรง ๆ ตอน gate = `ready` ให้ระบบพากลับไป `dispatch_mode=m5` หรือไม่ · ภายใต้ (ก) ที่เลือก URL นี้เปิดฟอร์ม `tracking` ได้ตามปกติ
- **D-5a — เหตุผลเมื่อเลือก `tracking` ตอน OneData พร้อม** ✅ (2026-12-09): **ไม่บังคับ** · ไม่เพิ่ม field ไม่เปลี่ยน `schema_v` · ตัวเลือกที่ไม่เลือก: บังคับใส่เหตุผล (ต้องเพิ่ม field ใน referral + bump `schema_v`)
- **D-5b — ขอบเขตของ "บังคับ `tracking`" ตอน OneData ไม่พร้อม** ✅ (2026-12-09): **ปิดเฉพาะการส่งเข้า M5** ฟอร์ม M5 ยังบันทึกร่างได้ (คง D3 ของ CR M5, AC-8) · ตัวเลือกที่ไม่เลือก: ปิดตัวเลือก `m5` ทั้งหมด
- **D-6 — ฟอร์มของ "ส่งผู้ป่วยไปโรงพยาบาล"** ✅ (2026-12-08): **คง 2 ฟอร์มเดิม** เลือกช่องทางก่อนเข้าฟอร์ม (§1, FR-15) · ตัวเลือกที่ไม่เลือก: ฟอร์มเดียวสลับช่องทาง (ให้ `tracking` สร้างชุดได้ หรือคงใบต่อคน)
- **D-7 — คำว่า "เบิก" ในหน้าขอของจากคลังกลาง (M6)** ✅ (2026-12-09, review รอบ 2 บน PR #1608): **คงคำว่า "เบิก" ตาม UI เดิม** ไม่ต้องเปลี่ยนข้อความในหน้า M6 และ `central-warehouse/**` · ยกเลิก FR-14, AC-7a · ตัวเลือกที่ไม่เลือก: ใช้คำว่า "ขอ" แทน "เบิก" ในงานขอของจากคลังกลาง (ข้อเสนอเดิมของร่าง)

### ยังไม่ตัดสิน

ไม่มี — ตัดสินครบแล้ว

## Decision log

- 2026-11-20 — owner เลือกแผน A ใน #1251 (เปลี่ยน D17 ของ CR M5 และ D18 ของ CR M6)
- 2026-11-29 — proposed (ร่างนี้) · ยังไม่ approve · รอ owner ตัดสิน 4 ข้อด้านบน
- 2026-12-08 — review ร่าง: เพิ่ม FR-4a (ตัวกรองต้องทำที่ BFF — list เดิมรับ `dispatch_mode=m5` อย่างเดียว) · FR-5 เป็น `redirect()` ใน `load` · FR-14 / AC-7a คำว่า "เบิก" · AC-7 ตรวจด้วย unit test · เติม `affects` / Impact (ฟอร์ม referral, BFF, auth, e2e) · เพิ่มเรื่องที่ต้องตัดสินข้อ 0, 5, 6 · ยังไม่ approve
- 2026-12-08 — owner ตัดสิน D-0 (track ในไฟล์ CR นี้), D-3 (คง `/back-office/referrals/[id]/batch`), D-4 (คง `/back-office/onedata/m6`) · เหลือข้อ 1, 2, 5, 6 · ยังไม่ approve
- 2026-12-08 — owner ตัดสิน D-6 (คง 2 ฟอร์ม เลือกช่องทางก่อน) · ข้อ 5 ยังรอ · แก้ข้อมูลเดิมในร่าง: ฟอร์ม `tracking` เลือกผู้ป่วยได้หลายคน (1 ใบต่อคน) ไม่ใช่ทีละคน
- 2026-12-08 — review รอบ 2: กำหนด URL ของทางเข้า/ขั้นเลือกช่องทางเป็น query บน `/back-office/referrals/new` (§1, FR-1, FR-6, AC-1, AC-4) — ข้อเสนอของร่าง รอ owner ยืนยันตอน approve · เพิ่ม `referral.server-repository.ts` และกฎ selector ของ `tracking` ใน FR-4a · AC-8 / ข้อ 5: gate ≠ `ready` ปิดเฉพาะการส่ง M5 ยังบันทึกร่างได้ · เรียงเลข FR / D
- 2026-12-09 — review รอบ 3: `referral-create-form` เอาการ์ดเลือกประเภทออก ประเภทมาจาก `task` (§1, FR-10, FR-15, AC-6, Impact)
- 2026-12-09 — D-5 = (ก) ตามแผน A ใน #1251 (owner เลือก 2026-11-20: "ทางสำรองตอน OneData ใช้ไม่ได้หรือประสาน รพ. เอง") และ review บน PR #1608 · แก้ FR-2, FR-3, FR-15, §1 · ระบุว่า D17 ถูกแทนที่ และ D3 คงเดิม · เพิ่มข้อ 5a (เหตุผลเมื่อเลือก tracking) และ 5b (ขอบเขตของการบังคับ tracking — FR-2 ขัดกับ AC-8 / D3)
- 2026-12-09 — owner ตัดสิน D-5a (ไม่บังคับเหตุผล) และ D-5b (ปิดเฉพาะการส่ง M5 ยังบันทึกร่างได้) · แก้ FR-2, FR-3, AC-8 · เหลือข้อ 1, 2
- 2026-12-09 — owner ตัดสิน D-2 = (ข) ของที่รับจาก M6 ย้ายไปหน้าขอของจากคลังกลาง · เพิ่มข้อ 2a (สิทธิ์ `donation_staff` รับของ M6) · แก้ §6, FR-8, AC-6a, Impact, `affects`
- 2026-12-09 — owner ตัดสิน D-2a = (ข) รับของ M6 เฉพาะ SA, SM, `warehouse_staff` — `donation_staff` ไม่ได้ (เปลี่ยนสิทธิ์) · เพิ่ม FR-16, AC-6b · แก้ FR-12, ตารางสิทธิ์, `layer`, `affects` (role matrix + api-contract + donations BFF) · เหลือข้อ 1
- 2026-12-09 — owner ตัดสิน D-1 = (ก) ตัด `resource` ทิ้ง · เพิ่มข้อ 1a (ใบเดิมเปลี่ยนสถานะต่อได้ไหม) · แก้ §4, FR-10, AC-6, Impact
- 2026-12-09 — owner เปลี่ยน D-1 จาก (ก) ตัดทิ้ง เป็น **(ข) รวมเข้า M6** · ลบข้อ 1a (ไม่ต้องใช้แล้ว เพราะ `resource` ยังใช้งานได้) · เพิ่มข้อ 1b (สิทธิ์) และ 1c (ที่แสดงรายการ) · แก้ TL;DR, §4, FR-10, AC-6, Impact, `affects`
- 2026-12-09 — owner ตัดสิน D-1b = (ก) คงสิทธิ์ SA, SM และ D-1c = (ก) ใบ `resource` แสดงเฉพาะหน้า M6 · ตัดสินครบทุกข้อ รอ approve
- 2026-12-09 — review รอบ 4: owner ตัดสิน D-2b = (ก) บังคับ FR-16 ที่ BFF + `validate_doc_update` (VDU เดิมยอมให้ `donation_staff` เขียน donation / `stock_ledger` `reason: donation` ตรง) · เพิ่ม FR-17 (ย้าย component รับของ M6 เข้า feature barrel) · แก้ FR-9, FR-16, AC-6b, Impact (role matrix ไม่ใช่ "สิทธิ์คงเดิม", แถว VDU), `affects`, `layer` · เรียงลำดับ AC
- 2026-12-09 — review รอบ 5: FR-16 ระบุให้กฎ VDU ใหม่อยู่หลัง bypass ของ `_admin` / `repl:{code}` · AC-6b เพิ่มเคส admin / edge replication · TL;DR พูดถึงกฎ VDU (D-2b)
- 2026-12-09 — review รอบ 2 บน PR #1608 (การตัดสินใจเพิ่มเติม): D-1 เปลี่ยนเป็น **เลิกใช้ `resource` แบบเก่า ใช้ M6 แทน** (D-1b, D-1c ตกไป) · owner ตัดสิน D-1d = ซ่อนเฉพาะ UI (API ไม่เปลี่ยน) และ D-1e = ใบเดิมทำต่อได้จนปิดใบ แสดงในรายการส่งต่อผ่านตัวกรองประเภท (SA, SM) · D-7 = คงคำว่า "เบิก" ตาม UI เดิม (ยกเลิก FR-14, AC-7a, Why ข้อ 6 เดิม, §5) · แก้ TL;DR, §4, FR-4, FR-10, AC-6, ตารางสิทธิ์, Impact, Migration, `affects`
- 2026-12-09 — review รอบ 2 บน PR #1608 (blocker / warning): FR-4a / AC-3a จำกัด `dispatch_mode` ให้จับเฉพาะ `medical-emergency` + แก้ `referralFilterSchema` คู่กับ `referralListQuerySchema` · FR-7 / §3 ระบุการ์ด M6 ใน Portal ย้ายไปฝ่าย `supply` คง `roles: [WH]` · AC-7 ตรวจชื่อไทย (`portal-menu.ts`) และอังกฤษ · FR-5 / §2 / AC-4 เพิ่ม `groupHref` ชุด M5 และปุ่มย้อนกลับของ `referral-batch-view.svelte` · AC-2 / §1 ระบุตัวกันจริง (ตรวจ query บนหน้า + BFF `403`) · `affects` แก้ข้อความ `schema_v` ให้ตรง writer (M5 = 3, อื่น = 2) · D-5 ระบุว่า (ข) ขัด #1251 / D3 และเรื่อง URL `dispatch_mode=tracking` ตอน gate `ready`
