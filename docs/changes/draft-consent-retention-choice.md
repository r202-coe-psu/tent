---
id: draft
title: ให้ผู้ลงทะเบียนเลือกระยะเวลาเก็บข้อมูล (ชั่วคราว / ถาวร) ใน evacuee.consent
status: proposed
date: 2026-12-08
updated: 2026-12-09 # review PR #1661: แก้ as-is ให้ตรง develop
requested_by: feedback (issue #763)
decided_by: <เจ้าของโครงการ + DPO>
layer: volatile
affects:
  - docs/data/schema.md §1.1 (`evacuee.consent` เพิ่ม `retention`, `retention_expires_at`) · evacuee schema_v 15 → 16
  - docs/features/pdpa-consent-block-spec.md §3, §4 (ช่องใหม่ในการ์ด, FR-34 VDU)
  - docs/changes/01-core/CR-194-public-person-data-retention.md (ขัดกับ D-1 — ต้องตัดสินว่า supersede บางส่วนหรือไม่)
  - docs/data/data-model.md §7 Retention
  - frontend/src/lib/features/consent/ (domain schema, consentVduClause, block UI, notice i18n + notice_version)
  - frontend/src/lib/server/shelter-access-design.ts (ติดตั้ง `consentVduClause()` ลง VDU ของ `shelter_*`)
  - frontend/src/lib/constants/i18n/public-policy.ts · public-term.ts (หัวข้อ retention TH/EN)
  - frontend/src/lib/features/people/ (createEvacuee, unified registration)
  - frontend/src/lib/features/public-register/ (booking-form) + routes/api/public/v1/{registrations,unassigned-registrations}
  - frontend/src/lib/features/kiosk/ (kiosk register consent)
  - backend/apiapp/modules/unassigned_registrations/ (`members[].consent`) + openapi regen
  - T-43 (purge job ต้องอ่านวันหมดอายุรายคน)
why: issue #763 ขอให้ประชาชนเลือกได้ว่าจะให้เก็บข้อมูลชั่วคราวหรือถาวร (เพื่อเตรียมการอพยพครั้งหน้า)
migration: evacuee เดิมไม่มี `consent.retention` → อ่านเป็นค่า default (ดู Q-3); ไม่ backfill อัตโนมัติจนกว่า DPO ตัดสิน
---

# ให้ผู้ลงทะเบียนเลือกระยะเวลาเก็บข้อมูล (ชั่วคราว / ถาวร)

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เพิ่มตัวเลือกบังคับในการ์ด「ข้อตกลงและความยินยอม」 ให้เลือก **ชั่วคราว** หรือ **ถาวร** แล้วเก็บไว้ใน `evacuee.consent` (ไม่ใช่ field ระดับบนสุดของ evacuee)
> - **ทำไม:** issue #763 จาก feedback ภาคสนาม
> - **ขัดกับของเดิม:** CR-194 (approved 2026-10-26) กำหนดเก็บ 2 ปีหลังปิดศูนย์ แต่ #763 ใช้ "31 ธ.ค. ของปีปัจจุบัน" (ข้อความ policy/terms บน develop ยังเป็น "จนถึง 31 ธ.ค. 2569" — FR-17 ของ CR-194 ยังไม่ลง) — **ต้องตัดสินก่อน** (Q-1, Q-2)
> - **สถานะโค้ด:** มี implementation เดิมบน branch `feat/issue-763-consent-retention-options` (commit `74a6cc46b`, 2026-10-22 — ไม่มีบน GitHub) ซึ่งทำก่อน FR-34 / CR-194 merge — **ไม่ rebase ต่อ** จะเขียนใหม่บน develop หลัง CR นี้ approve

## Why

issue #763 ขอให้แบบฟอร์มลงทะเบียน (`/pre-register` ทั้งระบุศูนย์และไม่ระบุศูนย์ และ Station 1 walk-in) มีตัวเลือกบังคับ 1 ใน 2:

1. **ชั่วคราว:** เก็บถึง 31 ธ.ค. ของปีปัจจุบัน
2. **ถาวร:** เก็บตลอดไป เพื่อเตรียมการอพยพในอนาคต

และกดยืนยันไม่ได้ถ้ายังไม่เลือก

## As-is (develop)

- `evacuee.consent` (schema_v 15, pdpa-consent-block-spec §4) เก็บผลยินยอมพร้อม `ref`, `given_at`, `notice_version` และ VDU ตรวจ key ครบชุด (FR-34)
- CR-194 D-1: ข้อมูลส่วนบุคคลใน CouchDB เก็บ **2 ปีหลัง `shelter.closed_at`** (`config:app.personal_data_retention_months`, default 24) แล้ว purge/anonymize (T-43)
- หน้า `/policy` และ `/term` (TH/EN) **ยังระบุ "จนถึงวันที่ 31 ธันวาคม พ.ศ. 2569"** — CR-194 FR-17 กำหนดให้เปลี่ยนเป็น "2 ปีหลังปิดศูนย์พักพิง" ก่อน 31 ธ.ค. 2569 แต่ยังไม่ได้ทำ (ข้อขัดแย้งใน Q-1 จึงเป็นกับกติกาที่ approve แล้ว ไม่ใช่กับข้อความที่ใช้งานอยู่)

Implementation เดิมของ #763 เพิ่ม `consent_type` / `consent_expires_at` / `consented_at` ที่ระดับบนสุดของ evacuee ซึ่งซ้ำกับ `consent.given_at` และไม่ผ่านการตรวจของ VDU

## Change (เสนอ)

| หัวข้อ | ก่อน | หลัง |
| --- | --- | --- |
| การ์ดความยินยอม | ไม่มีตัวเลือกระยะเวลา | ตัวเลือกบังคับ `temporary` / `permanent` ทุกช่องทาง (staff, kiosk, web) |
| ที่เก็บ | — | `evacuee.consent.retention`: enum(`temporary`,`permanent`) · `evacuee.consent.retention_expires_at`: ts\|null (`null` เมื่อ `permanent`) |
| เวลายินยอม | `consent.given_at` | ใช้ `consent.given_at` เดิม (ไม่เพิ่ม `consented_at`) |
| VDU (FR-34) | ตรวจ 9 key | ตรวจ `retention` enum + `retention_expires_at` ts\|null เมื่อมี key (opt เพื่ออ่าน doc เดิม) |
| `notice_version` | `2026-11-08` (ค่าคงที่ `CONSENT_NOTICE_VERSION`) | เวอร์ชันใหม่ (ข้อความระยะเวลาใหม่) |
| schema_v | 15 | 16 |
| Public pre-register (Mongo) | `members[].consent` | เพิ่ม 2 field เดียวกัน, BFF + FastAPI ใช้ Zod/Pydantic ชุดเดียวกัน |
| Purge job (T-43) | นาฬิกาเดียว 2 ปีหลังปิดศูนย์ | ตาม Q-2 |

## คำถามที่ต้องตัดสินก่อน approve

- **Q-1 ความหมายของ "ชั่วคราว":** 31 ธ.ค. ของปีปัจจุบัน (ตาม #763) หรือ 2 ปีหลังปิดศูนย์ (ตาม CR-194)? ถ้าลงทะเบียนวันที่ 28 ธ.ค. ข้อมูลจะหมดอายุภายใน 3 วัน ขณะที่ยังพักอยู่ในศูนย์ — ต้องมีกติกาว่าหมดอายุก่อนออกจากศูนย์ได้หรือไม่
- **Q-2 ความสัมพันธ์กับ CR-194:** "ถาวร" ขัดกับนาฬิกา 2 ปีของ CR-194 และหลักการจำกัดระยะเวลาเก็บ (PDPA ม.37(3)) — DPO ต้องรับรองว่า "ถาวร" ทำได้ภายใต้ฐานความยินยอม และต้องระบุว่า CR นี้ supersede CR-194 D-1 บางส่วน
- **Q-3 doc เดิม:** evacuee ที่ลงทะเบียนก่อนเปลี่ยนนี้ (และ backfill) ถือเป็น `temporary` ตาม CR-194 หรือต้องขอให้เลือกใหม่เมื่อเจอที่จุดลงทะเบียน
- **Q-4 ระดับ:** เลือกครั้งเดียวต่อครัวเรือน (ทุกสมาชิกใช้ค่าเดียวกันแบบ `consent.ref`) หรือรายคน
- **Q-5 ข้อความ:** ข้อความ notice / `/policy` / `/term` ใหม่ต้องผ่าน DPO

## Impact

- โค้ด: consent domain + VDU, ฟอร์มลงทะเบียน 3 ช่องทาง, BFF public 2 route, FastAPI unassigned registrations + `pnpm openapi:update`, i18n policy/term
- Worker: projector ไม่ต้องส่ง field ใหม่ไป public plane (ยืนยันด้วย test)
- Test: unit ของ consent schema + VDU, e2e ฟอร์มลงทะเบียน
- พึ่งพา: draft-citizen-privacy-portal (#764 ใช้ field นี้ในการสลับสถานะ)

## Migration

bump evacuee schema_v 15 → 16. ไม่ backfill อัตโนมัติ — doc ที่ไม่มี `consent.retention` อ่านตาม Q-3

## Decision log

- 2026-12-08 — proposed (rebase branch #763 พบว่าขัดกับ FR-34 และ CR-194 จึงหยุดและเปิด CR ก่อนเขียนโค้ดใหม่)
- 2026-12-09 — review PR #1661: แก้ข้อเท็จจริง as-is ให้ตรงกับ develop (ข้อความ policy/terms, `notice_version`, ชื่อ ThaID mode, affects) และระบุว่า commit ของ branch เดิมไม่มีบน GitHub
