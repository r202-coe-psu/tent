---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: Mango index ของงานอาสา (shift_assignment, job_application) สำหรับการอ่านแบบกรองจาก DB
status: proposed
updated: 2026-12-05
date: 2026-11-24
requested_by: "@mhapong (#1534, #1605, PR #1520)"
decided_by: kong (รอ approve)
layer: volatile
affects:
  - docs/data/schema.md §7 (แถว `shelter_*` — index ของ shift_assignment และ job_application)
  - docs/data/schema.md §2.9, §2.18 (บรรทัด `**Index:**` ให้ตรงกับ index ที่ deploy จริง)
  - frontend/src/lib/server/shelter-access-design.ts (`VOLUNTEER_MANGO_INDEXES` + `VOLUNTEER_MANGO_WARMUP_SELECTORS`)
  - frontend/src/lib/server/shelter-access-design.test.ts (ddoc ชื่อเดียวกับ index, warm-up ครบทุก index)
  - frontend/src/lib/server/shelters.admin.ts (`deployVolunteerMangoIndexes`) + shelters.admin.test.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts (เรียก deploy ตอนสร้างศูนย์ใหม่) + provisioner.test.ts
  - frontend/scripts/redeploy-access.ts (สร้าง + warm-up index ให้ศูนย์ที่มีอยู่)
  - frontend/scripts/seed/registry-shelters.ts (seed)
  - frontend/src/lib/features/volunteers/data/*.remote.ts (query ที่ใช้ index ชุดนี้ — #1605)
  - ไม่ bump schema_v (ไม่มี field ใหม่ รูป doc เดิม)
---

# Mango index ของงานอาสาสำหรับการอ่านแบบกรองจาก DB

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เพิ่ม Mango index 5 ตัว (`volunteer-*`) ใน DB `shelter_*` สำหรับ `shift_assignment` และ `job_application`
> - **ทำไม:** หน้าจิตอาสาหลังบ้านเปลี่ยนจากโหลดเอกสารทั้งชนิดมากรองใน browser เป็น `_find` ที่กรองใน CouchDB (#1605) และจะแบ่งหน้าจาก DB (#1534) `_find` ที่ไม่มี index รองรับจะอ่านเอกสารทั้ง DB
> - **dev ต้องทำ:** ประกาศ index ใน `shelter-access-design.ts` ให้ทุกเส้นทาง deploy (`provisioner.ts`, `redeploy-access.ts`, seed) สร้าง, warm-up ใน `redeploy-access.ts`, รันบน staging/production **ก่อน** โค้ดที่ใช้ index ขึ้น
> - **กระทบ schema/scope:** แก้รายการ index ใน `docs/data/schema.md` §2.9, §2.18, §7 เท่านั้น ไม่มี field ใหม่ ไม่ bump `schema_v`

---

## Requirements

| ID    | ข้อกำหนด                                                                                                                                                                                                                                                                                                                            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1  | DB `shelter_*` ทุกใบต้องมี index ทั้ง 5 ตัวในตาราง Change (ศูนย์ External ได้จาก `redeploy-access.ts` ตาม FR-2)                                                                                                                                                                                                                     |
| FR-2  | ศูนย์ที่สร้างใหม่ต้องได้ index ครบตั้งแต่ provisioning (`provisioner.ts` เรียก `deployVolunteerMangoIndexes` ใน `shelters.admin.ts`) และ seed (`registry-shelters.ts`) ยกเว้นศูนย์ External ที่ `provisioner.ts` สร้างเป็น DB เปล่าตาม CR-252 FR-11 ไม่มี index ตอนสร้าง `redeploy-access.ts` จะสร้างให้ภายหลังเหมือน index ชุดอื่น |
| FR-3  | ศูนย์ที่มีอยู่แล้วต้องได้ index ครบเมื่อรัน `redeploy-access.ts` การรันซ้ำต้องไม่ error (`POST /_index` ตอบ `exists`)                                                                                                                                                                                                               |
| FR-4  | ทุก index ต้องมี warm-up selector ใน `VOLUNTEER_MANGO_WARMUP_SELECTORS` และ `redeploy-access.ts` ต้อง warm-up ครบทุกตัวหลังสร้าง (ลูป `warmUpVolunteerMangoIndexes` แบบเดียวกับ `warmUpKioskLookupMangoIndexes` ของ CR-229)                                                                                                         |
| FR-4a | `provisioner.ts` (ผ่าน `deployVolunteerMangoIndexes` ใน `shelters.admin.ts`) และ `registry-shelters.ts` ไม่ต้อง warm-up หลังสร้าง เพราะ DB ที่เพิ่งสร้างยังว่าง (ตรงกับ CR-229 ที่ warm-up เฉพาะ `redeploy-access.ts`)                                                                                                              |
| FR-5  | ชื่อ index ต้องขึ้นต้นด้วย `volunteer-` ไม่ชนกับชื่อ index เดิม                                                                                                                                                                                                                                                                     |
| FR-6  | ไม่ลบหรือเปลี่ยน index เดิมของ DB และไม่สร้าง index ที่ fields ซ้ำกับ index เดิม                                                                                                                                                                                                                                                    |
| FR-7  | ทุก index ต้องระบุ `ddoc` เอง ใช้ 1 ddoc ต่อ 1 index และตั้งชื่อเดียวกับ `name` เพื่อให้ rollback ระบุเป้าหมายได้                                                                                                                                                                                                                   |
| FR-8  | ทุก query ในตาราง "Query ที่ต้องใช้ index" ต้องได้ index ที่ไม่ใช่ `_all_docs` เมื่อตรวจด้วย `_explain`                                                                                                                                                                                                                             |

## Why

หน้าจิตอาสาหลังบ้านเคยเรียก `allByType('shift_assignment')` และ `allByType('job_application')` แล้วกรองใน browser
ทุกครั้งที่เปิดหน้า ทั้งตัวเลขบนหัว hub ตารางกะรายวัน หน้าเช็คอิน และแท็บผู้สมัคร (#1534, #1605)

#1605 เปลี่ยน `list()` ที่มีตัวกรองเป็น Mango `_find` แต่ `_find` ที่ไม่มี index ตรงกับ selector CouchDB จะอ่านเอกสารทั้ง DB
แล้วตอบสำเร็จพร้อม `warning` เท่านั้น (ไม่ error) การกรองใน DB จึงไม่เร็วขึ้นจนกว่าจะมี index

index ของ CouchDB ใช้ได้ก็ต่อเมื่อ selector มี field นำหน้าของ index ครบ index `(type, date, status)` จึงใช้กับคำถาม
"วันที่อย่างเดียว" ไม่ได้ ชุด index นี้จึงต้องมี `(type, date)` แยก

## Change

เพิ่ม index ใน DB `shelter_*` (ชนิด `json`, `ddoc` = `name`):

| ชื่อ                                    | fields                   | ใช้กับ                                                                                             |
| --------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| `volunteer-type-date`                   | `type`, `date`           | ตัวเลขบนหัว hub และตารางกะรายวัน: `list({ date })`                                                 |
| `volunteer-assignment-type-date-status` | `type`, `date`, `status` | ตารางกะ: กรองวันที่ + สถานะ, นับต่อสถานะ (tile)                                                    |
| `volunteer-assignment-type-date-shift`  | `type`, `date`, `shift`  | ตารางกะ: กรองวันที่ + ช่วงกะ                                                                       |
| `volunteer-type-volunteer`              | `type`, `volunteer_id`   | เช็คเอาต์ (หากะอื่นที่คนเดียวกันยังเช็คอินอยู่), กะและใบสมัครของอาสาหนึ่งคน (ใช้ร่วมสองชนิดเอกสาร) |
| `volunteer-type-job`                    | `type`, `job_id`         | assignment และใบสมัครทั้งหมดของงานหนึ่ง (ใช้ร่วมสองชนิดเอกสาร)                                     |

ไม่เพิ่ม `(type, status)`: index `referral-type-status-idx` (ชุด `REFERRAL_MANGO_INDEXES`) มี fields นี้อยู่แล้วในทุก DB `shelter_*`
query ที่กรองสถานะอย่างเดียว (ปิดกะอัตโนมัติ `{type: 'shift_assignment', status: 'checked_in'}`, #1604) ใช้ตัวนั้น

กลไกสร้าง index ใช้ของเดิม: ประกาศเป็น `VOLUNTEER_MANGO_INDEXES` ใน `shelter-access-design.ts` (คู่กับ `KIOSK_LOOKUP_MANGO_INDEXES`)
แล้วให้ `deployVolunteerMangoIndexes` ใน `shelters.admin.ts` (เรียกจาก `provisioner.ts`), `redeploy-access.ts`, `registry-shelters.ts`
อ่านไปสร้าง warm-up อยู่ใน `redeploy-access.ts` เท่านั้น (`warmUpVolunteerMangoIndexes` ยิง `_find` ที่ `use_index` ชี้ index นั้น)

แต่ละ index ระบุ `ddoc` เองเป็นชื่อเดียวกับ `name` (1 ddoc ต่อ 1 index) แบบเดียวกับ `donation-received-phone`
ถ้าไม่ระบุ CouchDB จะตั้งชื่อ ddoc เป็น hash ทำให้ rollback ตาม Migration ระบุเป้าหมายไม่ได้

### Query ที่ต้องใช้ index (ตรวจด้วย `_explain` บน CouchDB ในเครื่อง 2026-11-29)

| selector                                                                       | index ที่ CouchDB เลือก                                                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `{type: 'shift_assignment', date}`                                             | `volunteer-type-date`                                                                             |
| `{type: 'shift_assignment', date, status}`                                     | `volunteer-assignment-type-date-status`                                                           |
| `{type: 'shift_assignment', status: 'checked_in'}`                             | `referral-type-status-idx`                                                                        |
| `{type: 'shift_assignment', volunteer_id, status}`                             | `referral-type-status-idx` หรือ `volunteer-type-volunteer` (field นำหน้าเท่ากัน CouchDB เลือกเอง) |
| `{type: 'shift_assignment', job_id, shift_id: {$in}}`                          | `volunteer-type-job`                                                                              |
| `{type: 'job_application', job_id}` + `fields` (แท็บผู้สมัคร: ข้อมูลย่อของงาน) | `volunteer-type-job`                                                                              |
| `{type: 'job_application', volunteer_id}`                                      | `volunteer-type-volunteer`                                                                        |
| `{type: 'shift_assignment', date: {$in}}` (หน้ามอบหมาย)                        | `volunteer-type-date`                                                                             |
| `{type: 'shift_assignment', job_id: {$in}}` (กระดานงาน, ตัวเลือกกะ)            | `volunteer-type-job`                                                                              |
| `{type: 'job_application', job_id: {$in}}` (กระดานงาน)                         | `volunteer-type-job`                                                                              |
| `{type: 'job_application', status: 'pending_review'}` (ตัวเลขบนหัว hub)        | `referral-type-status-idx`                                                                        |
| `{type: 'volunteer', status: 'active'}` + `fields` (ตัวเลขบนหัว hub)           | `referral-type-status-idx`                                                                        |

โค้ดไม่ใช้ `use_index` / `allow_fallback: false` (ต่างจากหน้า "รับแล้ว" #821) เพราะ selector ของ `list()` ประกอบตามตัวกรอง
ที่ส่งมาหลายแบบ การบังคับ index ตัวเดียวจะทำให้บางแบบตอบ 400 ถ้า query ใหม่ต้องกรองด้วย field ที่ index ชุดนี้ไม่รองรับ
ให้แก้รายการ index ใน CR นี้และตาราง query ข้างบนใน PR เดียวกัน

## Acceptance

- `_explain` ของทุก selector ในตาราง "Query ที่ต้องใช้ index" ชี้ index ตามตาราง (ไม่ใช่ `_all_docs`) และ `_find` ไม่มี `warning`
- `shelter-access-design.test.ts` ผ่าน: ทุก index ขึ้นต้น `volunteer-`, `ddoc` = `name`, warm-up selector ครบทุก index และ fields ตรงกับ index
- `shelters.admin.test.ts` ผ่าน: `deployVolunteerMangoIndexes` POST ครบ 5 ตัว และ error ระบุชื่อ index
- `provisioner.test.ts` ผ่าน: ศูนย์ปกติมีขั้น `volunteer-mango`, ศูนย์ External ไม่มีขั้น `*-mango`
- รัน `redeploy-access.ts --write --confirm` ซ้ำบนศูนย์เดิมแล้ว exit 0 และรายงาน `0 created, 5 existing`

## Impact

- **Doc:** `docs/data/schema.md` §2.9, §2.18 (บรรทัด `**Index:**`) และ §7 แถว `shelter_*`
- **Code:** `shelter-access-design.ts`, `shelters.admin.ts`, `provisioner.ts`, `redeploy-access.ts`, `seed/registry-shelters.ts`
- **Test:** `shelter-access-design.test.ts`, `shelters.admin.test.ts`, `provisioner.test.ts`
- **Runtime:** ศูนย์ละ 5 index เพิ่ม ใช้ดิสก์และเวลาเขียนเพิ่มเล็กน้อย การสร้างครั้งแรกบน DB ใหญ่ใช้เวลา (warm-up ทำให้เสร็จก่อนผู้ใช้เข้ามา)
- **ไม่กระทบ:** รูป doc, `schema_v`, `validate_doc_update`, สิทธิ์, UI

## Migration

- `schema_v`: ไม่ bump
- **ลำดับ deploy:**
  1. รัน `redeploy-access.ts --write --confirm` ให้ index ขึ้นครบ **ก่อน** deploy โค้ดของ #1605/#1534 ถ้าโค้ดขึ้นก่อน หน้าจิตอาสาจะอ่านทั้ง DB จนกว่า index จะมี
  2. รันที่ central ก่อน edge (แบบ CR-229): edge ได้ ddoc ของ index ผ่าน replication และไม่มี warm-up query แรกบน edge จะรอ CouchDB สร้าง index
- ศูนย์ที่มีอยู่: `POST /_index` ซ้ำได้ ถ้ามีแล้วตอบ `exists`
- Dev: index ชุดเดิมที่สร้างมือบน CouchDB ของ dev (ddoc เป็น hash และมี `volunteer-assignment-type-job` / `volunteer-application-type-job` ที่ซ้ำกัน) ต้องลบแล้วรัน `redeploy-access.ts` ใหม่ เพื่อไม่ให้ index ซ้ำกัน (FR-6 ไม่นับ index ที่สร้างมือชุดนี้) ทำแล้วบน CouchDB ในเครื่องของผู้ทำ (9 DB) ยังไม่ได้ทำบน dev ที่ใช้ร่วมกัน
- Rollback: `DELETE /{db}/_index/_design/{ddoc}/json/{name}` โดย `{ddoc}` = `{name}` ตาม FR-7 ถ้าลบ index โค้ดยังทำงานได้ แต่อ่านทั้ง DB เหมือนก่อน CR นี้

## Decision log

- 2026-11-24 — proposed (จากงานแบ่งหน้าแท็บผู้สมัครและตารางกะจาก DB, #1534)
- 2026-11-27 — แก้ตาม review: warm-up เป็นงานใหม่, เพิ่ม Acceptance, `affects` ครบ, ทำเครื่องหมายประเด็นที่รอเจ้าของตัดสิน
- 2026-11-29 — เคาะ (kong): ผู้ approve = kong; ศูนย์ใหม่ไม่ warm-up (FR-4a); ระบุ `ddoc` ทุก index (FR-7); selector/sort ให้ผู้ทำตัดสินใจใน PR โค้ด
- 2026-11-29 — แก้ตาม review: ระบุ `provisioner.ts` เป็นจุดสร้างศูนย์ใหม่ (และเรื่องศูนย์ External), รวม index `(type, job_id)` ที่ซ้ำกันเป็น `volunteer-type-job`
- 2026-11-29 — แก้ตาม review รอบ 2 (@fishcanwalk, PR #1556) และรวม CR นี้เข้า PR #1520 พร้อมโค้ด: เพิ่ม `(type, date)` และ `(type, volunteer_id)` ตาม query จริงของ #1605, ไม่เพิ่ม `(type, status)` เพราะซ้ำกับ `referral-type-status-idx`, Acceptance ตรวจด้วย `_explain`, ไม่ใช้ `allow_fallback: false`, Migration บอกลำดับ deploy (index ก่อนโค้ด, central ก่อน edge), แก้ตัวอย่าง ddoc เป็น `donation-received-phone`, FR-4a อ้าง `provisioner.ts`
- 2026-11-29 — #1605 ส่วนที่เหลือ: กระดานงาน ตัวเลือกกะ หน้ามอบหมาย และตัวเลขบนหัว hub อ่านด้วย `$in` หรือสถานะ เพิ่มแถวในตาราง query (ใช้ index ชุดนี้และ `referral-type-status-idx` ไม่เพิ่ม index)
- 2026-11-30 — ตัด `volunteer-application-type-job-status` `(type, job_id, status)` เหลือ 5 index: แท็บผู้สมัครเปลี่ยนไปกรองและแบ่งหน้าจากข้อมูลย่อของงาน (`{type, job_id}` → `volunteer-type-job`) ไม่มี query ใดกรอง `job_id` + `status` แล้ว (FR-8) และลบ `pageForJob` ที่ไม่มีผู้เรียก ถ้าต้องกลับไปแบ่งหน้าใน DB ให้เพิ่มคืนผ่าน CR
- 2026-12-05 — แยก draft CR ออกจาก PR โค้ด #1520 มาเป็น PR เอกสารแยก ตาม review ของ @fishcanwalk โค้ดยังอยู่ใน #1520
