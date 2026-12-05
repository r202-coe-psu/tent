---
id: draft
title: เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A, #1251)
status: proposed
date: 2026-11-29
updated: 2026-11-29
requested_by: Dev Team B (แผน A 2026-11-20, issue #1251)
decided_by: 
layer: volatile # เปลี่ยนโครงเมนู / route / ข้อความ — ไม่แตะ envelope, auth, sync, `_id` และไม่เปลี่ยน role/permission
affects:
  - docs/sitemap.md §2.8 (แถว `/referrals`, `/back-office/onedata/m5*`, `/back-office/onedata/m6`)
  - docs/prd/role-permission-matrix.md §3 (ชื่อ/ลิงก์ของแถว Referral — medical-emergency, Referral — capacity / resource, Central Warehouse (M6); ไม่เปลี่ยนสิทธิ์)
  - docs/changes/draft-referral-m5-hospital-integration.md (D17 — superseded บางส่วน)
  - docs/changes/draft-central-warehouse-m6-withdrawal.md (D18 — superseded บางส่วน)
  - docs/data/api-contract.md §2.10, §2.11 (เฉพาะถ้าเปลี่ยน path ของ BFF — ตามข้อ FR-9)
  - schema_v — ไม่เปลี่ยน (referral ยัง `schema_v` 3, ไม่เพิ่ม/ลบ field)
  - frontend/src/lib/components/backoffice-navbar/static.ts (+ static.test.ts, static.guards.test.ts)
  - frontend/src/lib/features/portal/domain/portal-menu.ts, portal-menu-labels.ts (+ portal-menu.test.ts)
  - frontend/src/routes/(protected)/back-office/referrals/**, onedata/m5/**, onedata/m6/**
  - frontend/src/lib/features/referrals/ui (referral-create-form, m5-gate-alert, referral.ui-helpers)
  - frontend/src/lib/features/donations (ป้าย channel `m6` — ตามข้อ FR-8)
---

# เมนูส่งต่อ / OneData — จัดตามงานของผู้ใช้ (แผน A)

## สรุป (TL;DR)

- **เปลี่ยนอะไร:** จัดเมนูส่งต่อและ OneData ใหม่ให้ชื่อและตำแหน่งเมนูตรงกับ**งานที่ผู้ใช้ทำ** ไม่ตรงกับระบบที่เชื่อมต่อ (M5 / M6) ตอนนี้งานเดียวกันมีหลายทางเข้า
- **เพื่อใคร/ทำไม:** เจ้าหน้าที่หน้างาน (SM, `medical_staff`, `warehouse_staff`, `supply_coordinator`) สับสนเพราะ "ส่งผู้ป่วยไป รพ." มี 2 เมนู, "ขอของ" มี 3 ทาง และชื่อเมนูมีรหัส M5/M6 ที่ไม่รู้จัก
- **dev ต้อง build:** เมนูส่งต่อเหลือ 2 ทาง · รายการส่งต่อรวมเป็นรายการเดียว + ตัวกรอง · หน้ารายละเอียดชุดเหลือ URL เดียว · ย้าย "ขอของจากคลังกลาง" ไปเมนู 2 ข้างคลัง · ตัดประเภท "ขอสนับสนุนทรัพยากร" ออกจากเมนูส่งต่อ · เหลือ M5/M6 เป็นตัวหนังสือรอง
- **กระทบ:** ไม่มี field ใหม่ ไม่ bump `schema_v` ไม่เปลี่ยนสิทธิ์ใคร · เปลี่ยน nav, route, ข้อความ UI, `sitemap.md`, ชื่อแถวใน `role-permission-matrix.md` · **supersede D17 (CR M5) และ D18 (CR M6)** · มี 4 เรื่องที่ owner ยังไม่ตัดสิน (ดู "เรื่องที่ต้องตัดสิน")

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
| **ส่งผู้ป่วยไปโรงพยาบาล** | ส่งผู้ป่วยฉุกเฉินไป รพ. | `medical-emergency` | `m5` (ทางหลัก) · `tracking` (ทางสำรอง — ใช้เมื่อ OneData ใช้ไม่ได้ หรือประสาน รพ. เอง) |
| **ย้ายไปศูนย์อื่น** | ย้ายผู้เข้าพักไปศูนย์อื่นเพราะศูนย์เต็ม | `capacity` | — |

- เมนู 4 "OneData ระบบส่งต่อผู้ป่วย (M5)" ถูกยุบเข้าทางเข้า "ส่งผู้ป่วยไปโรงพยาบาล"
- ค่า `dispatch_mode`, กฎ transition, health gate และ field ของ referral **คงเดิมทั้งหมด** (D3, D5, D9, D11 ของ CR M5 ไม่เปลี่ยน)

### 2. รายการและหน้ารายละเอียด — เหลืออย่างละหนึ่ง

- `/back-office/referrals` เป็นรายการส่งต่อเดียว แสดงทั้งใบ `tracking` และชุด `m5` พร้อมตัวกรอง **ประเภท** (`medical-emergency` / `capacity`) และ **ช่องทาง** (`m5` / `tracking`)
- หน้ารายละเอียดชุดเหลือ URL เดียว URL เก่าอีกตัวต้อง redirect ไป URL ที่คงไว้ (เลือก URL ใดดู "เรื่องที่ต้องตัดสิน" ข้อ 3)
- `/back-office/onedata/m5` (รายการแยก) ถูกยุบ — เปิด URL เก่าต้อง redirect ไปรายการส่งต่อพร้อมตัวกรองช่องทาง `m5`

### 3. ขอของจากคลังกลาง — ย้ายไปเมนู 2 "บริหารทรัพยากร"

- หน้า M6 (`/back-office/onedata/m6`) ย้ายไปอยู่ในเมนู 2 ข้าง "คลัง" ชื่อเมนู = ชื่องาน (เช่น "ขอของจากคลังกลาง") ไม่มีรหัส M6 เป็นชื่อหลัก
- กลุ่มเมนู "4. OneData Platform" ถูกลบ (ไม่เหลือรายการ) ลำดับเลขของกลุ่มถัดไป ("5. ตั้งค่าระบบ") เปลี่ยนเป็น 4
- สิทธิ์เข้าเมนูคงเดิม (SA, SM, `warehouse_staff`; **ไม่รวม** `supply_coordinator` — D2 ของ CR M6)

### 4. ตัดประเภท "ขอสนับสนุนทรัพยากร" ออกจากเมนูส่งต่อ

- ตัวเลือก `resource` ถูกเอาออกจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ
- ใบ `resource` ที่มีอยู่แล้วต้องยังเปิดดูได้ (อ่านอย่างเดียว หรือคงสถานะเดิม) — วิธีจัดการ: ดู "เรื่องที่ต้องตัดสิน" ข้อ 1

### 5. ชื่อเมนูใช้ชื่องาน รหัส M5/M6 เป็นตัวหนังสือรอง

- ชื่อหลักใช้ชื่องาน รหัสระบบ (M5 / M6, OneData) แสดงเป็นข้อความรอง (caption / badge) เท่านั้น
- ใช้กับ: navbar (`static.ts`), portal menu (`portal-menu.ts`, `portal-menu-labels.ts`), หัวหน้าหน้า, `m5-gate-alert`
- คำว่า "เบิก" ใช้ความหมายเดียว: **เบิกของในศูนย์** (คำร้องเบิกจ่าย) · งานขอของจากคลังกลางใช้คำว่า "ขอ" ไม่ใช้ "เบิก"

### 6. ของจาก M6 — แสดงที่ไหน

ยังไม่ตัดสิน — ดู "เรื่องที่ต้องตัดสิน" ข้อ 2

## Requirements

| id | ข้อกำหนด |
| --- | --- |
| FR-1 | เมนูส่งต่อต้องมีทางเข้าเพียง 2 ทาง: "ส่งผู้ป่วยไปโรงพยาบาล" และ "ย้ายไปศูนย์อื่น" |
| FR-2 | "ส่งผู้ป่วยไปโรงพยาบาล" ต้องใช้ `dispatch_mode: m5` เป็นค่าเริ่มต้นเมื่อ health gate = `ready` |
| FR-3 | เมื่อ health gate ≠ `ready` ต้องยังบันทึกแบบ `tracking` ได้ และแสดงว่าเป็นทางสำรอง |
| FR-4 | `/back-office/referrals` ต้องแสดงใบทุกประเภท/ช่องทางในรายการเดียว พร้อมตัวกรองประเภทและช่องทาง ค่าตัวกรองอยู่ใน URL |
| FR-5 | หน้ารายละเอียดชุดต้องมี URL เดียว URL อีกตัวต้อง redirect (HTTP/route-level) ไป URL นั้น |
| FR-6 | `/back-office/onedata/m5` และ `/back-office/onedata/m5/new` ต้อง redirect ไปหน้าที่ตรงกันในเมนูส่งต่อ |
| FR-7 | หน้าขอของจากคลังกลาง (M6) ต้องอยู่ในเมนู 2 ข้าง "คลัง" และกลุ่ม "OneData Platform" ต้องถูกลบจาก navbar และ portal menu |
| FR-8 | ของที่รับจาก M6 (donation `channel: m6`) ต้องแสดงตามผลตัดสินข้อ 2 ใน "เรื่องที่ต้องตัดสิน" |
| FR-9 | ถ้า path ของหน้า M6 เปลี่ยน ต้องคง BFF `/api/back-office/central-warehouse/*` และ `/api/back-office/referral/**` เดิมไว้ (เปลี่ยนเฉพาะ route หน้า) — ถ้าเปลี่ยน BFF ต้องแก้ `api-contract.md` §2.10/§2.11 ในงานเดียวกัน |
| FR-10 | ประเภท `resource` ต้องหายจากฟอร์มสร้างและการ์ดเลือกประเภทในเมนูส่งต่อ (รายละเอียดตามผลตัดสินข้อ 1) |
| FR-11 | ชื่อหลักของทุกเมนู/หน้าที่ระบุใน §5 ต้องไม่ใช้รหัส "M5"/"M6" เป็นข้อความหลัก |
| FR-12 | สิทธิ์เข้าแต่ละเมนู/route ต้องไม่เปลี่ยนจากเดิม (ดู "สิทธิ์" ด้านล่าง) |
| FR-13 | `medical_staff` ต้องเห็นทางเข้าเกี่ยวกับ "ส่งผู้ป่วยไปโรงพยาบาล" เพียงทางเดียว และไม่เห็น "ย้ายไปศูนย์อื่น" (คงกฎ D8/D16 ของ CR M5: เห็นเฉพาะ `medical-emergency`) |

### สิทธิ์ (ไม่เปลี่ยน)

| เมนู / หน้า | บทบาท |
| --- | --- |
| ส่งผู้ป่วยไปโรงพยาบาล | SA, SM, `medical_staff` ของศูนย์ |
| ย้ายไปศูนย์อื่น | SA, SM |
| ขอของจากคลังกลาง | SA, SM, `warehouse_staff` (ไม่รวม `supply_coordinator`) |

## Acceptance

| id | เงื่อนไขที่ตรวจได้ |
| --- | --- |
| AC-1 | SM เห็นเมนูส่งต่อ 2 ทางตาม FR-1 และไม่เห็นกลุ่ม "OneData Platform" |
| AC-2 | `medical_staff` เห็น "ส่งผู้ป่วยไปโรงพยาบาล" ทางเดียว ไม่มีเมนูซ้ำ และเปิด "ย้ายไปศูนย์อื่น" ไม่ได้ (route guard ไม่เปลี่ยน) |
| AC-3 | รายการส่งต่อแสดงชุด M5 และใบ `tracking` รวมกัน กรองด้วยประเภท/ช่องทางได้ และรีเฟรชแล้วตัวกรองยังอยู่ |
| AC-4 | เปิด URL รายละเอียดชุดเก่า → redirect ไป URL เดียวที่คงไว้ · เปิด `/back-office/onedata/m5*` → redirect |
| AC-5 | `warehouse_staff` เห็น "ขอของจากคลังกลาง" ในเมนู 2 · `supply_coordinator` ไม่เห็นและเข้า route ไม่ได้ |
| AC-6 | ฟอร์มส่งต่อไม่มีตัวเลือก "ขอสนับสนุนทรัพยากร" · ใบ `resource` เดิมยังเปิดดูได้ |
| AC-7 | `rg "M5|M6"` ใน label ของ navbar / portal menu ไม่พบรหัสเป็นข้อความหลัก (พบเฉพาะข้อความรอง) |
| AC-8 | health gate ≠ `ready`: ส่งผ่าน M5 ถูกปิด บันทึก `tracking` ได้ — พฤติกรรมเดิมของ CR M5 ไม่เปลี่ยน |
| AC-9 | ตรวจหน้าจอจริงใน browser ครบทุก role ที่กระทบ: SA, SM, `medical_staff`, `warehouse_staff`, `supply_coordinator` |
| AC-10 | `static.test.ts`, `static.guards.test.ts`, `portal-menu.test.ts`, `referral.ui-helpers.test.ts` ผ่าน · `pnpm check` และ `svelte-autofixer` ของ `.svelte` ที่แก้ผ่าน |

## Impact

| ส่วน | สิ่งที่ต้องแก้ |
| --- | --- |
| docs | `sitemap.md` §2.8 (ย้าย/ยุบแถว, redirect) · `role-permission-matrix.md` §3 (ชื่อแถว + ลิงก์ CR, สิทธิ์คงเดิม) · CR M5 D17 และ CR M6 D18 → เพิ่มบันทึก "superseded โดยร่างนี้" ใน Decision log ของทั้งสองฉบับ |
| nav | `static.ts` (ลบกลุ่ม 4, ย้าย M6 ไปเมนู 2, เปลี่ยนชื่อ), `portal-menu.ts` + `portal-menu-labels.ts` |
| routes | `referrals/**` (ตัวกรอง, ทางเข้า 2 ทาง), `onedata/m5/**` (redirect), `onedata/m6` (ย้าย/เปลี่ยนชื่อ + redirect) |
| UI | `referral-create-form.svelte` (เอา `resource` ออก, ตัดกล่องแนะนำ OneData ที่ชี้ไปอีกเมนู), `m5-gate-alert.svelte` (ข้อความอ้างเมนู "การส่งต่อผู้เข้าพัก"), `referral.ui-helpers.ts` |
| donation | ป้าย `channel: m6` ตามผลตัดสินข้อ 2 |
| test | unit test ของ nav/portal/guards/ui-helpers · e2e ที่อ้างเมนู/URL เก่า |
| ไม่กระทบ | schema, `validate_doc_update`, worker, FastAPI, BFF (ถ้าไม่ย้าย path ตาม FR-9) |

## Migration

N/A — ไม่เปลี่ยนรูปร่าง doc ที่ persist (`schema_v` ไม่เปลี่ยน) ใบ referral ประเภท `resource` ที่มีอยู่ไม่ถูกลบหรือแปลง ลิงก์/bookmark เก่าของ route ที่ย้ายใช้ redirect (FR-5, FR-6)

## เรื่องที่ต้องตัดสิน

> **[NEEDS DECISION 1] "ขอสนับสนุนทรัพยากร" (`resource`) — ตัดทิ้ง หรือรวมเข้ากับ M6**
> - (ก) ตัดออกจากเมนูส่งต่อเฉย ๆ — งานขอของใช้หน้าขอของจากคลังกลาง (M6) ทางเดียว · ข้อควรตัดสิน: ใบ `resource` เดิมให้อ่านอย่างเดียวหรือคงสถานะเดิม
> - (ข) รวมเข้า M6 — ฟอร์ม `resource` กลายเป็นอีกช่องทางในหน้าขอของ · ต้องกำหนดว่าขอจาก "องค์กรภายนอก" (ที่ฟอร์ม `resource` รองรับอยู่) ยังทำได้ที่ไหน
> - ข้อสังเกตจาก #1251: M6 ครอบคลุมเฉพาะคลังกลาง ถ้า `resource` ใช้ขอจากองค์กรภายนอกอื่น การตัดทิ้ง (ก) จะทำให้ใช้งานส่วนนั้นไม่ได้
>
> **[NEEDS DECISION 2] ของที่รับจาก M6 (donation `channel: m6`) แสดงที่ไหน**
> - (ก) คงไว้ในเมนู "บริจาค" แต่ติดป้ายชัดว่ามาจากคลังกลาง
> - (ข) แยกไปไว้กับหน้าขอของจากคลังกลาง
>
> **[NEEDS DECISION 3] URL รายละเอียดชุดที่คงไว้** — `/back-office/referrals/[id]/batch` หรือ `/back-office/onedata/m5/[id]` (ข้อเสนอ: คง `/back-office/referrals/[id]/batch` เพราะ FR-4 รวมรายการไว้ที่ `/back-office/referrals` แล้ว)
>
> **[NEEDS DECISION 4] path และชื่อของหน้า M6 หลังย้าย** — คง `/back-office/onedata/m6` (แก้เฉพาะเมนู/ชื่อ) หรือย้ายไป path ใต้ทรัพยากร (เช่น `/back-office/supply/central-warehouse`) · ผลต่อ FR-9 และ `sitemap.md`

## Decision log

- 2026-11-20 — owner เลือกแผน A ใน #1251 (เปลี่ยน D17 ของ CR M5 และ D18 ของ CR M6)
- 2026-11-29 — proposed (ร่างนี้) · ยังไม่ approve · รอ owner ตัดสิน 4 ข้อด้านบน
