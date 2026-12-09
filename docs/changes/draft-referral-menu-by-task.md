---
id: draft
title: เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A, #1251)
status: proposed
date: 2026-11-29
updated: 2026-12-09
requested_by: Dev Team B (แผน A 2026-11-20, issue #1251)
decided_by: 
layer: volatile # เปลี่ยนโครงเมนู / route / ข้อความ / query param ของ BFF list — ไม่แตะ envelope, auth, sync, `_id` และไม่เปลี่ยน role/permission
affects:
  - docs/sitemap.md §2.8 (แถว `/referrals` — รวมแก้คำอธิบาย "SM เท่านั้น" ที่ล้าสมัย (`medical_staff` เข้าได้ตาม D8/D16 ของ CR M5), `/back-office/onedata/m5*`, `/back-office/onedata/m6`)
  - docs/prd/role-permission-matrix.md §3 (ชื่อ/ลิงก์ของแถว Referral — medical-emergency, Referral — capacity / resource, Central Warehouse (M6); ไม่เปลี่ยนสิทธิ์)
  - docs/changes/draft-referral-m5-hospital-integration.md (D17 — superseded บางส่วน)
  - docs/changes/draft-central-warehouse-m6-withdrawal.md (D18 — superseded บางส่วน)
  - docs/data/api-contract.md §2.10 (`GET /api/back-office/referral` — query `dispatch_mode` รับ `tracking` เพิ่ม + query ใหม่ `referral_type` ตาม FR-4a · ลบการอ้างหน้า `/back-office/onedata/m5`)
  - docs/data/api-contract.md §2.11 — ไม่เปลี่ยน (path หน้า `/back-office/onedata/m6` และ BFF `/api/back-office/central-warehouse/*` คงเดิม — ผลตัดสินข้อ 4)
  - schema_v — ไม่เปลี่ยน (referral ยัง `schema_v` 3, ไม่เพิ่ม/ลบ field)
  - frontend/src/lib/components/backoffice-navbar/static.ts (+ static.test.ts, static.guards.test.ts)
  - frontend/src/lib/features/portal/domain/portal-menu.ts, portal-menu-labels.ts (+ portal-menu.test.ts, portal-menu-labels.test.ts)
  - frontend/src/routes/(protected)/back-office/referrals/**, onedata/m5/** (เหลือเฉพาะ redirect — FR-6), onedata/m6/+page.svelte (ข้อความหน้า — FR-14; path คงเดิม)
  - frontend/src/routes/api/back-office/referral/+server.ts (+ server.test.ts) — `parseListQuery` รับ `dispatch_mode=tracking` และ `referral_type` (FR-4a)
  - frontend/src/lib/features/referrals/server/referral.server-repository.ts (`listPage` — selector ของ `dispatch_mode=tracking`, FR-4a)
  - frontend/src/lib/features/referrals/domain/referral.schema.ts (`referralListQuerySchema` — `dispatch_mode` จาก `z.literal('m5')` เป็น enum `m5`/`tracking` + `referral_type`) · data/application ของ referral list (ส่งตัวกรองไป BFF)
  - frontend/src/lib/features/referrals/ui (referral-create-form, medical-referral-form, capacity-referral-form, resource-referral-form, m5-referral-create, m5-referral-form, m5-gate-alert, referral-list, referral.m5.ui.ts, referral.ui-helpers)
  - frontend/src/lib/features/donations (ป้าย channel `m6` มีอยู่แล้วที่ `ui/m6-source-badge.svelte` — ตามข้อ FR-8)
  - frontend/e2e/referrals.test.ts, frontend/e2e/volunteer-access-roles.test.ts (อ้างเมนู/URL เก่า)
---

# เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A)

## สรุป (TL;DR)

- **เปลี่ยนอะไร:** จัดเมนูส่งต่อและ OneData ใหม่ให้ชื่อและตำแหน่งเมนูตรงกับ**งานที่ผู้ใช้ทำ** ไม่ตรงกับระบบที่เชื่อมต่อ (M5 / M6) ตอนนี้งานเดียวกันมีหลายทางเข้า
- **เพื่อใคร/ทำไม:** เจ้าหน้าที่หน้างาน (SM, `medical_staff`, `warehouse_staff`, `supply_coordinator`) สับสนเพราะ "ส่งผู้ป่วยไป รพ." มี 2 เมนู, "ขอของ" มี 3 ทาง และชื่อเมนูมีรหัส M5/M6 ที่ไม่รู้จัก
- **dev ต้อง build:** เมนูส่งต่อเหลือ 2 ทาง · รายการส่งต่อรวมเป็นรายการเดียว + ตัวกรอง · หน้ารายละเอียดชุดเหลือ URL เดียว · ย้าย "ขอของจากคลังกลาง" ไปเมนู 2 ข้างคลัง · ตัดประเภท "ขอสนับสนุนทรัพยากร" ออกจากเมนูส่งต่อ · เหลือ M5/M6 เป็นตัวหนังสือรอง
- **กระทบ:** ไม่มี field ใหม่ ไม่ bump `schema_v` ไม่เปลี่ยนสิทธิ์ใคร · เปลี่ยน nav, route, ข้อความ UI, query param ของ BFF list referral (`api-contract.md` §2.10), `sitemap.md`, ชื่อแถวใน `role-permission-matrix.md` · **supersede D17 (CR M5) และ D18 (CR M6)** · มี 3 เรื่องที่ owner ยังไม่ตัดสิน (ข้อ 1, 2, 5) (ดู "เรื่องที่ต้องตัดสิน")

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
6. คำว่า "เบิก" ใช้สองความหมาย: เบิกของในศูนย์ (คำร้องเบิกจ่าย) กับขอของจากคลังกลาง (M6)
7. ของจาก M6 อยู่ในเมนู "บริจาค"

> ที่มาของตารางและรายการข้างต้นคือการอ่านโค้ดบน develop (ยังไม่ได้ตรวจหน้าจอจริง) — ต้องตรวจจริงตาม AC-9

## Change

### 1. เมนูส่งต่อ (เมนู 1) — เหลือ 2 ทางตามงาน

| ทางเข้า (ชื่อบนเมนู/การ์ด) | งาน | ประเภท referral | ช่องทาง (`dispatch_mode`) |
| --- | --- | --- | --- |
| **ส่งผู้ป่วยไปโรงพยาบาล** | ส่งผู้ป่วยฉุกเฉินไป รพ. | `medical-emergency` | `m5` (ทางหลัก) · `tracking` (ทางสำรอง — ใช้เมื่อ health gate ≠ `ready`; การเลือก `tracking` เองเมื่อ gate = `ready` ดู "เรื่องที่ต้องตัดสิน" ข้อ 5) |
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
- ค่า `task` / `dispatch_mode` ที่ไม่รู้จัก หรือที่บทบาทนั้นใช้ไม่ได้ (เช่น `medical_staff` + `task=transfer`) → กลับไปขั้นเลือกงาน
- คง 2 ฟอร์มเดิม (D-6) — "ส่งผู้ป่วยไปโรงพยาบาล" ให้เลือกช่องทางก่อน แล้วเข้าฟอร์มของช่องทางนั้น:
  - `m5` → `m5-referral-create` (เลือกผู้ป่วยหลายคน = 1 ชุด ผูกด้วย `batch_id`)
  - `tracking` → `referral-create-form` + `medical-referral-form` (เลือกผู้ป่วยหลายคน = 1 ใบต่อคน ไม่มี `batch_id`, ไม่เขียน `dispatch_mode` — ไม่มีค่า = `tracking`)
- ตัดกล่องแนะนำ "ไปที่ OneData (M5)" ออกจากฟอร์ม `tracking`
- ค่า `dispatch_mode`, กฎ transition, health gate และ field ของ referral **คงเดิมทั้งหมด** (D3, D5, D9, D11 ของ CR M5 ไม่เปลี่ยน)

### 2. รายการและหน้ารายละเอียด — เหลืออย่างละหนึ่ง

- `/back-office/referrals` เป็นรายการส่งต่อเดียว แสดงทั้งใบ `tracking` และชุด `m5` พร้อมตัวกรอง **ประเภท** (`medical-emergency` / `capacity`) และ **ช่องทาง** (`m5` / `tracking`)
- ตัวกรองต้องทำที่ BFF (รายการแบ่งหน้าด้วย `bookmark` — กรองฝั่ง client แล้วหน้าแสดงไม่ครบ) · ก่อนเปลี่ยน: `GET /api/back-office/referral` รับ `dispatch_mode` ค่าเดียวคือ `m5` (ค่าอื่นตอบ `400`) และไม่มี query ประเภท (ประเภทกรองจากบทบาทผู้ใช้อย่างเดียว) · หลังเปลี่ยน: ดู FR-4a
- หน้ารายละเอียดชุดเหลือ URL เดียวคือ `/back-office/referrals/[id]/batch` · `/back-office/onedata/m5/[id]` redirect ไป URL นี้ด้วย `id` เดิม (ทั้งสอง route ใช้ `ReferralBatchView` กับ `id` ชุดเดียวกันอยู่แล้ว — D-3)
- `/back-office/onedata/m5` (รายการแยก) ถูกยุบ — เปิด URL เก่าต้อง redirect ไปรายการส่งต่อพร้อมตัวกรองช่องทาง `m5`

### 3. ขอของจากคลังกลาง — ย้ายไปเมนู 2 "บริหารทรัพยากร"

- หน้า M6 คง path `/back-office/onedata/m6` (D-4) — ย้ายเฉพาะรายการเมนูไปอยู่ในเมนู 2 ข้าง "คลัง" ชื่อเมนู = ชื่องาน (เช่น "ขอของจากคลังกลาง") ไม่มีรหัส M6 เป็นชื่อหลัก · guard `requireCentralWarehouseAccess` และ BFF คงเดิม
- กลุ่มเมนู "4. OneData Platform" ถูกลบ (ไม่เหลือรายการ) ลำดับเลขของกลุ่มถัดไป ("5. ตั้งค่าระบบ") เปลี่ยนเป็น 4
- สิทธิ์เข้าเมนูคงเดิม (SA, SM, `warehouse_staff`; **ไม่รวม** `supply_coordinator` — D2 ของ CR M6)

### 4. ตัดประเภท "ขอสนับสนุนทรัพยากร" ออกจากเมนูส่งต่อ

- ตัวเลือก `resource` ถูกเอาออกจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ
- ใบ `resource` ที่มีอยู่แล้วต้องยังเปิดดูได้ (อ่านอย่างเดียว หรือคงสถานะเดิม) — วิธีจัดการ: ดู "เรื่องที่ต้องตัดสิน" ข้อ 1

### 5. ชื่อเมนูใช้ชื่องาน รหัส M5/M6 เป็นตัวหนังสือรอง

- ชื่อหลักใช้ชื่องาน รหัสระบบ (M5 / M6, OneData) แสดงเป็นข้อความรอง (caption / badge) เท่านั้น
- ใช้กับ: navbar (`static.ts`), portal menu (`portal-menu.ts`, `portal-menu-labels.ts`), หัวหน้าหน้า, `m5-gate-alert`
- คำว่า "เบิก" ใช้ความหมายเดียว: **เบิกของในศูนย์** (คำร้องเบิกจ่าย) · งานขอของจากคลังกลางใช้คำว่า "ขอ" ไม่ใช้ "เบิก"
- ใช้กับข้อความบนหน้าขอของจากคลังกลางด้วย (เช่นแท็บ "ตะกร้าขอเบิก" → ใช้คำว่า "ขอ")

### 6. ของจาก M6 — แสดงที่ไหน

ยังไม่ตัดสิน — ดู "เรื่องที่ต้องตัดสิน" ข้อ 2 · สถานะปัจจุบัน: หน้า "บริจาค" มีป้ายแหล่งที่มา M6 อยู่แล้ว (`donations/ui/m6-source-badge.svelte`)

## Requirements

| id | ข้อกำหนด |
| --- | --- |
| FR-1 | หน้า `/back-office/referrals/new` ต้องมีทางเข้าเพียง 2 ทาง (การ์ด): "ส่งผู้ป่วยไปโรงพยาบาล" และ "ย้ายไปศูนย์อื่น" · URL ของแต่ละขั้นตามตาราง §1 · navbar มีรายการส่งต่อรายการเดียว |
| FR-2 | "ส่งผู้ป่วยไปโรงพยาบาล" ต้องใช้ `dispatch_mode: m5` เป็นค่าเริ่มต้นเมื่อ health gate = `ready` |
| FR-3 | เมื่อ health gate ≠ `ready` ต้องยังบันทึกแบบ `tracking` ได้ และแสดงว่าเป็นทางสำรอง (กรณี gate = `ready`: ตามผลตัดสินข้อ 5) |
| FR-4 | `/back-office/referrals` ต้องแสดงใบทุกประเภท/ช่องทางในรายการเดียว พร้อมตัวกรองประเภทและช่องทาง ค่าตัวกรองอยู่ใน URL |
| FR-4a | `GET /api/back-office/referral` ต้องรับ `dispatch_mode` = `m5` หรือ `tracking` (`tracking` = ใบที่ไม่มี `dispatch_mode` หรือมีค่า `tracking`) และ query `referral_type` (`medical-emergency` / `capacity` / `resource`) · ค่านอกนี้ตอบ `400` · `referral_type` ต้องตัดกับประเภทที่บทบาทผู้ใช้เห็นได้ (`medical_staff` ขอ `capacity` = รายการว่าง ไม่ใช่เห็นข้อมูล) · แก้ `api-contract.md` §2.10 ในงานเดียวกัน · `listPage` (`referral.server-repository.ts`): `tracking` ต้องจับทั้งใบที่ไม่มี field (`$exists: false`) และค่า `tracking` และรวมกับ `$or` ของศูนย์ที่มีอยู่ด้วย `$and` (ห้ามเขียนทับ `selector.$or`) · ประเภทใช้ `referral_types` ที่ repo รองรับอยู่แล้ว |
| FR-5 | หน้ารายละเอียดชุดต้องมี URL เดียว URL อีกตัวต้อง redirect ด้วย `redirect()` ใน `load` ของ `+page.ts` / `+layout.ts` (แอปเป็น SPA `ssr = false` ไม่มี HTTP redirect ฝั่ง server) |
| FR-6 | redirect ของ route M5 เดิม: `/back-office/onedata/m5` → `/back-office/referrals?dispatch_mode=m5` · `/back-office/onedata/m5/new` → `/back-office/referrals/new?task=hospital&dispatch_mode=m5` · `/back-office/onedata/m5/[id]` → `/back-office/referrals/[id]/batch` (FR-5) |
| FR-7 | หน้าขอของจากคลังกลาง (M6) ต้องอยู่ในเมนู 2 ข้าง "คลัง" และกลุ่ม "OneData Platform" ต้องถูกลบจาก navbar และ portal menu |
| FR-8 | ของที่รับจาก M6 (donation `channel: m6`) ต้องแสดงตามผลตัดสินข้อ 2 ใน "เรื่องที่ต้องตัดสิน" |
| FR-9 | path หน้า `/back-office/onedata/m6` และ BFF `/api/back-office/central-warehouse/*`, `/api/back-office/referral/**` ต้องคงเดิม (D-4) · การเปลี่ยน BFF ที่มีในร่างนี้มีเฉพาะ query ของ list ตาม FR-4a |
| FR-10 | ประเภท `resource` ต้องหายจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ (รายละเอียดตามผลตัดสินข้อ 1) · `referral-create-form` ต้องไม่มีการ์ดเลือกประเภท ประเภทถูกกำหนดจาก `task` ตาม §1 และเปลี่ยนในฟอร์มไม่ได้ |
| FR-11 | ชื่อหลักของทุกเมนู/หน้าที่ระบุใน §5 ต้องไม่ใช้รหัส "M5"/"M6" เป็นข้อความหลัก |
| FR-12 | สิทธิ์เข้าแต่ละเมนู/route ต้องไม่เปลี่ยนจากเดิม (ดู "สิทธิ์" ด้านล่าง) |
| FR-13 | `medical_staff` ต้องเห็นทางเข้าเกี่ยวกับ "ส่งผู้ป่วยไปโรงพยาบาล" เพียงทางเดียว และไม่เห็น "ย้ายไปศูนย์อื่น" (คงกฎ D8/D16 ของ CR M5: เห็นเฉพาะ `medical-emergency`) |
| FR-14 | ข้อความ UI ของงานขอของจากคลังกลาง (เมนู, หัวหน้า, แท็บ, ปุ่ม) ต้องไม่ใช้คำว่า "เบิก" — "เบิก" ใช้เฉพาะคำร้องเบิกจ่ายในศูนย์ |
| FR-15 | ทางเข้า "ส่งผู้ป่วยไปโรงพยาบาล" ต้องให้เลือกช่องทาง (`m5` / `tracking`) ก่อนเข้าฟอร์ม และเปิดฟอร์มตาม D-6 · การแสดงตัวเลือก `tracking` เมื่อ gate = `ready` ตามผลตัดสินข้อ 5 · ฟอร์มทั้งสองไม่เปลี่ยนรูปแบบข้อมูลที่บันทึก · ฟอร์มของ `task=hospital` สร้างได้เฉพาะ `medical-emergency` และฟอร์มของ `task=transfer` สร้างได้เฉพาะ `capacity` |

### สิทธิ์ (ไม่เปลี่ยน)

| เมนู / หน้า | บทบาท |
| --- | --- |
| ส่งผู้ป่วยไปโรงพยาบาล | SA, SM, `medical_staff` ของศูนย์ |
| ย้ายไปศูนย์อื่น | SA, SM |
| ขอของจากคลังกลาง | SA, SM, `warehouse_staff` (ไม่รวม `supply_coordinator`) |

## Acceptance

| id | เงื่อนไขที่ตรวจได้ |
| --- | --- |
| AC-1 | SM เปิด `/back-office/referrals/new` เห็นการ์ด 2 ใบตาม FR-1 · navbar ไม่มีกลุ่ม "OneData Platform" · รีเฟรชแต่ละขั้นในตาราง §1 แล้วยังอยู่ขั้นเดิม |
| AC-2 | `medical_staff` เห็น "ส่งผู้ป่วยไปโรงพยาบาล" ทางเดียว ไม่มีเมนูซ้ำ และเปิด "ย้ายไปศูนย์อื่น" ไม่ได้ (route guard ไม่เปลี่ยน) |
| AC-3 | รายการส่งต่อแสดงชุด M5 และใบ `tracking` รวมกัน กรองด้วยประเภท/ช่องทางได้ และรีเฟรชแล้วตัวกรองยังอยู่ · กรองแล้วกด "หน้าถัดไป" ยังได้เฉพาะใบที่ตรงตัวกรอง |
| AC-3a | `server.test.ts` ของ BFF referral: `dispatch_mode=tracking` คืนเฉพาะใบ tracking (รวมใบเก่าที่ไม่มี field) · `referral_type` ทำงาน · ค่าผิดตอบ `400` · `medical_staff` + `referral_type=capacity` ได้รายการว่าง |
| AC-4 | เปิด `/back-office/onedata/m5/[id]` → ไปที่ `/back-office/referrals/[id]/batch` ด้วย `id` เดิม · เปิด `/back-office/onedata/m5` → รายการส่งต่อที่กรอง `dispatch_mode=m5` · เปิด `/back-office/onedata/m5/new` → `/back-office/referrals/new?task=hospital&dispatch_mode=m5` · เปิด `/back-office/onedata/m6` → หน้าขอของจากคลังกลางตามเดิม |
| AC-5 | `warehouse_staff` เห็น "ขอของจากคลังกลาง" ในเมนู 2 · `supply_coordinator` ไม่เห็นและเข้า route ไม่ได้ |
| AC-6 | ฟอร์มส่งต่อไม่มีตัวเลือก "ขอสนับสนุนทรัพยากร" · ใบ `resource` เดิมยังเปิดดูได้ · ในขั้น `task=transfer` และ `task=hospital&dispatch_mode=tracking` ไม่มีการ์ดเลือกประเภท และใบที่สร้างมีประเภทตรงกับ `task` |
| AC-7 | ค่า `label` / `title` ของ navbar (`static.ts`) และ portal menu (`portal-menu-labels.ts`) ไม่มี "M5" / "M6" / "OneData" — ตรวจด้วย unit test ที่วนทุกรายการเมนู (ไม่ใช้ `rg` ทั้งไฟล์ เพราะจะเจอ comment และชื่อ test) · รหัสระบบอยู่ได้เฉพาะ field ข้อความรอง |
| AC-7a | หน้าขอของจากคลังกลางไม่มีคำว่า "เบิก" ในข้อความ UI (FR-14) |
| AC-8 | health gate ≠ `ready`: ปุ่มส่งเข้า M5 / แจ้งรถออก / ถอนชุด ถูกปิด แต่ฟอร์ม M5 ยังบันทึกร่างได้ (D3 ของ CR M5) · บันทึก `tracking` ได้ — พฤติกรรมเดิมของ CR M5 ไม่เปลี่ยน |
| AC-9 | ตรวจหน้าจอจริงใน browser ครบทุก role ที่กระทบ: SA, SM, `medical_staff`, `warehouse_staff`, `supply_coordinator` |
| AC-10 | `static.test.ts`, `static.guards.test.ts`, `portal-menu.test.ts`, `portal-menu-labels.test.ts`, `referral.ui-helpers.test.ts`, BFF referral `server.test.ts` ผ่าน · `e2e/referrals.test.ts`, `e2e/volunteer-access-roles.test.ts` อัปเดตตามเมนู/URL ใหม่และผ่าน · `pnpm check` และ `svelte-autofixer` ของ `.svelte` ที่แก้ผ่าน |

## Impact

| ส่วน | สิ่งที่ต้องแก้ |
| --- | --- |
| docs | `sitemap.md` §2.8 (ย้าย/ยุบแถว, redirect, แก้คำอธิบาย `/referrals` "SM เท่านั้น" ที่ล้าสมัย) · `role-permission-matrix.md` §3 (ชื่อแถว + ลิงก์ CR, สิทธิ์คงเดิม) · `api-contract.md` §2.10 (query ของ list — FR-4a) · CR M5 D17 และ CR M6 D18 → เมื่อร่างนี้ approve ให้เพิ่มบันทึก "superseded บางส่วนโดย CR นี้" ใน Decision log ของทั้งสองฉบับ (D-0) |
| nav | `static.ts` (ลบกลุ่ม 4, ย้าย M6 ไปเมนู 2, เปลี่ยนชื่อ), `portal-menu.ts` + `portal-menu-labels.ts` |
| routes | `referrals/**` (ตัวกรอง, ทางเข้า 2 ทาง, query `task` / `dispatch_mode` ของ `/new`), `onedata/m5/**` (เปลี่ยนเป็น redirect — FR-6), `onedata/m6` (path คงเดิม; แก้เฉพาะชื่อหัวหน้าและข้อความ) · `onedata/+layout.svelte` คงเดิม |
| BFF | `routes/api/back-office/referral/+server.ts` (`parseListQuery`) + `referral.schema.ts` (`referralListQuerySchema`) + `referral.server-repository.ts` (`listPage` selector) — FR-4a · path BFF คงเดิม |
| UI | `referral-create-form.svelte` (เอาการ์ดเลือกประเภทและ `selectedType` ภายในออก รับประเภทจาก `task` ผ่าน prop, เอา `resource` ออก, ตัดกล่องแนะนำ OneData ที่ชี้ไปอีกเมนู) · `referrals/new/+page.svelte` (อ่าน `task` / `dispatch_mode` แล้วเลือกขั้น/ฟอร์ม), หน้าเลือกช่องทางของ "ส่งผู้ป่วยไปโรงพยาบาล" (FR-15) · `medical-referral-form.svelte` / `m5-referral-create.svelte` / `m5-referral-form.svelte` คงฟอร์มเดิม แก้เฉพาะข้อความ/ลิงก์ (D-6), `resource-referral-form.svelte` (ตามผลตัดสินข้อ 1), `referral-list.svelte` (ตัวกรอง), `m5-gate-alert.svelte` (ข้อความอ้างเมนู "การส่งต่อผู้เข้าพัก"), `referral.m5.ui.ts`, `referral.ui-helpers.ts` · หน้าขอของจากคลังกลาง (คำว่า "เบิก" — FR-14) |
| donation | ป้าย `channel: m6` ตามผลตัดสินข้อ 2 (มี `m6-source-badge.svelte` อยู่แล้ว) |
| test | unit test ของ nav/portal/guards/ui-helpers · BFF referral `server.test.ts` · `e2e/referrals.test.ts`, `e2e/volunteer-access-roles.test.ts` |
| ไม่กระทบ | schema, `validate_doc_update`, worker, FastAPI, path ของ BFF, guard/สิทธิ์ (`roles.ts`, `guards/auth.ts`), `api-contract.md` §2.11 |

## Migration

N/A — ไม่เปลี่ยนรูปร่าง doc ที่ persist (`schema_v` ไม่เปลี่ยน) ใบ referral ประเภท `resource` ที่มีอยู่ไม่ถูกลบหรือแปลง ลิงก์/bookmark เก่าของ route ที่ย้ายใช้ redirect (FR-5, FR-6)

## เรื่องที่ต้องตัดสิน

### ตัดสินแล้ว

- **D-0 — วิธี track** ✅ (2026-12-08): บันทึกในไฟล์ CR นี้ (`docs/changes/draft-referral-menu-by-task.md`) เป็น CR แยก · เมื่อ approve ให้เพิ่มบันทึก "superseded บางส่วน" ใน Decision log ของ CR M5 (D17) และ CR M6 (D18) · ตัวเลือกที่ไม่เลือก: แก้ D17/D18 ในร่างเดิมโดยตรง, Notion / `decision sync` note
- **D-3 — URL รายละเอียดชุด** ✅ (2026-12-08): คง **`/back-office/referrals/[id]/batch`** · `/back-office/onedata/m5/[id]` redirect มา (FR-5, FR-6) · ตัวเลือกที่ไม่เลือก: คง `/back-office/onedata/m5/[id]`
- **D-4 — path หน้า M6** ✅ (2026-12-08): คง **`/back-office/onedata/m6`** · ย้ายเฉพาะรายการเมนูไปเมนู 2 และเปลี่ยนชื่อ (FR-7, FR-9) · ตัวเลือกที่ไม่เลือก: ย้ายไป path ใต้ทรัพยากร (เช่น `/back-office/supply/central-warehouse`)
- **D-6 — ฟอร์มของ "ส่งผู้ป่วยไปโรงพยาบาล"** ✅ (2026-12-08): **คง 2 ฟอร์มเดิม** เลือกช่องทางก่อนเข้าฟอร์ม (§1, FR-15) · ตัวเลือกที่ไม่เลือก: ฟอร์มเดียวสลับช่องทาง (ให้ `tracking` สร้างชุดได้ หรือคงใบต่อคน)

### ยังไม่ตัดสิน

> **[NEEDS DECISION 1] "ขอสนับสนุนทรัพยากร" (`resource`) — ตัดทิ้ง หรือรวมเข้ากับ M6**
> - (ก) ตัดออกจากเมนูส่งต่อเฉย ๆ — งานขอของใช้หน้าขอของจากคลังกลาง (M6) ทางเดียว · ข้อควรตัดสิน: ใบ `resource` เดิมให้อ่านอย่างเดียวหรือคงสถานะเดิม
> - (ข) รวมเข้า M6 — ฟอร์ม `resource` กลายเป็นอีกช่องทางในหน้าขอของ · ต้องกำหนดว่าขอจาก "องค์กรภายนอก" (ที่ฟอร์ม `resource` รองรับอยู่) ยังทำได้ที่ไหน
> - ข้อสังเกตจาก #1251: M6 ครอบคลุมเฉพาะคลังกลาง ถ้า `resource` ใช้ขอจากองค์กรภายนอกอื่น การตัดทิ้ง (ก) จะทำให้ใช้งานส่วนนั้นไม่ได้
>
> **[NEEDS DECISION 2] ของที่รับจาก M6 (donation `channel: m6`) แสดงที่ไหน**
> - (ก) คงไว้ในเมนู "บริจาค" แต่ติดป้ายชัดว่ามาจากคลังกลาง
> - (ข) แยกไปไว้กับหน้าขอของจากคลังกลาง
> - หมายเหตุ: หน้า "บริจาค" มีป้าย `m6-source-badge` อยู่แล้ว — (ก) อาจเหลือแค่ปรับข้อความป้าย
>
> **[NEEDS DECISION 5] เลือก `tracking` เองเมื่อ health gate = `ready`** — §1 เดิมเขียนว่า `tracking` ใช้ได้ "เมื่อประสาน รพ. เอง" แต่ FR-3 ครอบเฉพาะ gate ≠ `ready`
> - (ก) เลือกได้เสมอ — ขั้นเลือกช่องทาง (FR-15) แสดงทั้ง `m5` และ `tracking` · ค่าเริ่มต้น `m5`
> - (ข) ได้เฉพาะเมื่อ gate ≠ `ready` — gate `ready` แสดงแค่ `m5` · gate ≠ `ready` แสดง `tracking` เพิ่ม และ `m5` ยังเข้าได้เพื่อบันทึกร่าง (ปิดเฉพาะการส่ง — AC-8)
> - สถานะปัจจุบัน: `tracking` ใช้ได้เสมอ (เมนู "การส่งต่อผู้เข้าพัก" ไม่ดู gate) — (ข) จะเป็นการจำกัดเพิ่มจากเดิม

## Decision log

- 2026-11-20 — owner เลือกแผน A ใน #1251 (เปลี่ยน D17 ของ CR M5 และ D18 ของ CR M6)
- 2026-11-29 — proposed (ร่างนี้) · ยังไม่ approve · รอ owner ตัดสิน 4 ข้อด้านบน
- 2026-12-08 — review ร่าง: เพิ่ม FR-4a (ตัวกรองต้องทำที่ BFF — list เดิมรับ `dispatch_mode=m5` อย่างเดียว) · FR-5 เป็น `redirect()` ใน `load` · FR-14 / AC-7a คำว่า "เบิก" · AC-7 ตรวจด้วย unit test · เติม `affects` / Impact (ฟอร์ม referral, BFF, auth, e2e) · เพิ่มเรื่องที่ต้องตัดสินข้อ 0, 5, 6 · ยังไม่ approve
- 2026-12-08 — owner ตัดสิน D-0 (track ในไฟล์ CR นี้), D-3 (คง `/back-office/referrals/[id]/batch`), D-4 (คง `/back-office/onedata/m6`) · เหลือข้อ 1, 2, 5, 6 · ยังไม่ approve
- 2026-12-08 — owner ตัดสิน D-6 (คง 2 ฟอร์ม เลือกช่องทางก่อน) · ข้อ 5 ยังรอ · แก้ข้อมูลเดิมในร่าง: ฟอร์ม `tracking` เลือกผู้ป่วยได้หลายคน (1 ใบต่อคน) ไม่ใช่ทีละคน
- 2026-12-08 — review รอบ 2: กำหนด URL ของทางเข้า/ขั้นเลือกช่องทางเป็น query บน `/back-office/referrals/new` (§1, FR-1, FR-6, AC-1, AC-4) — ข้อเสนอของร่าง รอ owner ยืนยันตอน approve · เพิ่ม `referral.server-repository.ts` และกฎ selector ของ `tracking` ใน FR-4a · AC-8 / ข้อ 5: gate ≠ `ready` ปิดเฉพาะการส่ง M5 ยังบันทึกร่างได้ · เรียงเลข FR / D
- 2026-12-09 — review รอบ 3: `referral-create-form` เอาการ์ดเลือกประเภทออก ประเภทมาจาก `task` (§1, FR-10, FR-15, AC-6, Impact)
