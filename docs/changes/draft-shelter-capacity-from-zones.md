---
id: draft
title: Shelter — ความจุศูนย์ = ผลรวมความจุโซนที่เปิด, มี「โซนปกติ」อัตโนมัติ, เลิกกรอก Max Capacity
status: draft
date: 2026-12-11
requested_by: ดีไซน์ Shelter Setting ใหม่ (5 แท็บ) — GitHub #1658
decided_by:
layer: volatile
affects:
  - docs/data/schema.md §3.1 shelter `capacity` (derived) · `zones[].is_default` (field ใหม่) · invariant「ผลรวม zone capacity ≤ capacity」(เลิกใช้)
  - docs/prd/phase-r2-foundation.md (zone capacity rule) · docs/task-breakdown/02-people.md (zone capacity rule, PRD FR-25)
  - no schema_v bump (additive optional field; doc เดิมยัง valid)
  - frontend/src/lib/features/shelters/domain/schema.ts (`zoneSchema.is_default`, `shelterBaseSchema.capacity` ≥ 0, `refineExternalInvariants`)
  - frontend/src/lib/features/shelters/domain/zone-capacity.ts · shelter-form.ts · shelter-tabs.ts (ใหม่)
  - frontend/src/lib/features/shelters/ui/zones-section.svelte · shelter-form-page.svelte (ใหม่/เขียนใหม่) · ลบ capacity-section / capacity-zone-guideline / capacity-guide
  - frontend/src/lib/server/shelter-zones.ts (`applyZoneTransition`)
  - frontend BFF /api/back-office/shelter (POST) · /api/back-office/shelter/{code} (PATCH)
---

# draft-shelter-capacity-from-zones — ความจุศูนย์คำนวณจากโซน

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** `capacity` ของศูนย์ไม่ใช่ค่าที่กรอกเองอีกต่อไป — server คำนวณ = **ผลรวม `capacity` ของโซนที่ไม่ปิด** (`status ≠ closed`); เลิกช่อง Max Capacity, ข้อความแนะนำ m²/คน และปุ่ม sync ความจุ
> - **ทุกศูนย์ (ที่ไม่ใช่ external) ต้องมีโซนอย่างน้อย 1 โซน:** ถ้าไม่มี ระบบสร้าง「โซนปกติ」(`is_default = true`) ให้ — เปลี่ยนชื่อได้ ลบไม่ได้
> - **ผลต่อข้อมูลอื่น:** ปิด/เปิดโซนเปลี่ยนความจุศูนย์ทันที (ฝั่ง server); ศูนย์ที่ปิดทุกโซนมี `capacity = 0` ได้
> - **ไม่ bump `schema_v`** — เพิ่ม `zones[].is_default` เป็น optional; ศูนย์ external ไม่เข้ากติกานี้
> - **ที่มา:** ดีไซน์ #1658 จัดหน้า Shelter Setting เป็น 5 แท็บ (ข้อมูลทั่วไป · ตั้งค่าฟีเจอร์ · จุดบริการ · ข้อมูลสถานที่ · ข้อมูลนโยบาย) บันทึกรายแท็บ — ส่วนจัดหน้าเป็น UI ล้วน ไม่ต้อง CR; CR นี้ครอบคลุมเฉพาะกติกาข้อมูลที่ดีไซน์เปลี่ยน

---

## Requirements

**Domain / data**

- FR-1 — `zones[].is_default`: `bool?` (optional). `true` = โซนปกติที่ระบบสร้าง; ไม่มี key อ่านเป็น `false` (ไม่ backfill).
- FR-2 — ศูนย์ที่ `is_external = false` ต้องมี `zones` ≥ 1 โซน. ฟอร์มไม่มีโซน → ระบบเติมโซนปกติ: `name = โซนปกติ`, `short_name = ปกติ`, `type = general`, `status = active`, `is_default = true`, `capacity = 0`, `code` = `Z{n}` ตัวถัดไปที่ยังว่าง.
- FR-3 — โซน `is_default = true` เปลี่ยนชื่อ/ประเภท/ความจุได้ แต่**ลบไม่ได้** (ปุ่มลบปิด).
- FR-4 — `capacity` ของศูนย์ (ไม่ใช่ external) = Σ `zones[].capacity` ที่ `status ≠ closed`. ค่านี้เป็น derived: server เขียนทับค่าที่ client ส่งมาเสมอเมื่อมี `zones` ในคำขอ.
- FR-5 — `capacity` ตรวจแบบ `int ≥ 0` ใน schema ฐาน (เพื่อให้ปิดทุกโซนแล้วเป็น `0` ได้); `POST` สร้างศูนย์และ import ยังต้อง `capacity > 0` เหมือนเดิม. `capacity ≤ 0` ของศูนย์ internal ที่สร้างใหม่ถูกปฏิเสธ.
- FR-6 — ความจุของแต่ละโซนในฟอร์มต้อง `> 0` (เหมือนเดิม).
- FR-7 — invariant เดิม「ผลรวม zone capacity ≤ `capacity`」ยกเลิก (ทั้งสองค่าเป็นผลรวมเดียวกันโดยนิยาม). ข้อความแนะนำความจุ/m² ต่อโซน (`capacity-guide`) เลิกใช้.
- ไม่เปลี่ยน: ศูนย์ `is_external = true` — `capacity` ยัง optional และกรอกเองได้ (CR-252 FR-6), ไม่มีโซน, ไม่ derive.

**BFF (staff, `/api/back-office/shelter`)**

- FR-8 — `POST` สร้างศูนย์: ตรวจ `zones ≥ 1` (ไม่ผ่าน → `VALIDATION` 422 `ศูนย์ต้องมีโซนที่พักอย่างน้อย 1 โซน`) แล้วตั้ง `capacity = Σ open zone capacity` ก่อนเขียน.
- FR-9 — `PATCH /{code}`: ถ้าคำขอมี `zones` (ศูนย์ internal) → ตรวจ `zones ≥ 1` แล้วตั้ง `capacity = Σ open zone capacity` ใน mutator เดียวกัน (atomic กับการเขียนโซน). ถ้าไม่มี `zones` ไม่แตะ `capacity` ที่ derive.
- FR-10 — close/reopen โซน (`applyZoneTransition`): patch เขียน `zones` + `capacity` ใหม่พร้อมกัน.

**Staff UI (Shelter Setting)**

- FR-11 — เลิกช่อง Max Capacity, ข้อความแนะนำ m²/คน และปุ่ม sync ความจุ. ตารางโซนแสดง「ความจุรวม」(ผลรวมโซนที่เปิด) + แถบสัดส่วนต่อโซน + ยอดรวมท้ายตาราง.
- FR-12 — หัวหน้าหน้าแสดง `ความจุรวม N คน (M โซน)`.
- FR-13 — หน้าแก้ไขแบ่งเป็น 5 แท็บ บันทึกรายแท็บ (PATCH เฉพาะ field ของแท็บ) — _UI ล้วน อยู่ในรายการเพื่อให้ตามรอยกับ #1658; ไม่กระทบ schema_. แท็บ「ข้อมูลทั่วไป」ส่ง `zones` + `capacity` ที่ derive แล้วเสมอ.

## Acceptance

- [ ] สร้างศูนย์ที่ไม่มีโซน → ถูกปฏิเสธ (422); ฟอร์มสร้างศูนย์มีโซนปกติให้อัตโนมัติ.
- [ ] แก้ความจุโซน/เพิ่ม/ลบโซนแล้วบันทึกแท็บทั่วไป → `capacity` ของ doc = Σ โซนที่เปิด (แม้ client ส่ง `capacity` อื่นมา).
- [ ] ปิดโซน → `capacity` ลดลงเท่าความจุโซนนั้นทันที; เปิดโซนกลับ → เพิ่มคืน; ปิดทุกโซน → `capacity = 0` และบันทึกได้.
- [ ] ลบโซนปกติไม่ได้; ลบโซนอื่นได้ตราบที่ยังเหลือ ≥ 1 โซน.
- [ ] ศูนย์ external ยังกรอก `capacity` เองได้และ BFF ไม่เขียนทับ.
- [ ] Tests: `zone-capacity.test.ts` · `shelter-tabs.test.ts` · schema/form tests (capacity 0 ผ่าน base, ไม่ผ่าน create/import) · server tests ของ POST และ PATCH (derive, ไม่มีโซน, external) · DOM test ของฟอร์ม 5 แท็บ.

## Why

ฟอร์มเดิมให้กรอก Max Capacity แยกจากความจุโซน แล้วเตือนเมื่อผลรวมโซนเกิน — ผู้ใช้ต้องคีย์สองที่และค่าเพี้ยนกันได้ (ปิดโซนแล้ว capacity ศูนย์ไม่ลด ทำให้ยอดที่ public/ปฏิบัติการอ่านไปใช้สูงกว่าจริง). ดีไซน์ #1658 ให้ความจุศูนย์เป็นผลของโซนที่เปิดอยู่เท่านั้น จึงต้องมีโซนอย่างน้อยหนึ่งโซนเสมอ และต้อง derive ที่ server เพื่อให้ทุกเส้นทางเขียน (ฟอร์ม, close/reopen, API) ได้ค่าเดียวกัน.

## Migration

- CouchDB: ไม่มี batch และไม่ bump `schema_v` — `is_default` เป็น optional, doc เดิมที่ไม่มี key อ่านเป็น `false`. ศูนย์เดิมที่มีโซนอยู่แล้วไม่ถูกแก้จนกว่าจะมีการบันทึกครั้งถัดไป (ตอนนั้น `capacity` ถูก derive ใหม่ — ค่าอาจเปลี่ยนถ้าเดิมกรอกไม่ตรงผลรวมโซน).
- ศูนย์ที่มี `zones = []` (เช่น สร้างจาก import T-72): ฟอร์มเติมโซนปกติ (`capacity = 0`) ตอนเปิดแก้ไข และต้องกรอกความจุโซนก่อนบันทึก; **import ยังสร้างโดยไม่มีโซน** — ดู Open questions.
- Public / Mongo: `public_shelters.capacity` ยังอ่านจาก `capacity` ของ registry เหมือนเดิม; ไม่ bump `PROJECTION_VERSION`.

## Open questions

1. **Import (T-72):** ให้ importer สร้างโซนปกติ (`capacity = ` ค่าจากไฟล์) ด้วย หรือคงเดิมแล้วให้ฟอร์มเติมตอนแก้ไขครั้งแรก? (โค้ดตอนนี้เป็นอย่างหลัง)
2. **ศูนย์เดิมที่ `capacity` ≠ Σ โซน:** ปล่อย derive ตอนบันทึกครั้งถัดไป (ตอนนี้) หรือรัน backfill ครั้งเดียว?
3. **doc รุ่นเก่า (`schema_v` < 3):** การ migrate บน read ตั้ง `shelter_type`/`risk`/`utilities`/`common_areas` เป็น `null` ซึ่งทำข้อมูลหายเมื่อบันทึก (พบกับ seed SH001 รุ่น v1) — **นอกขอบเขต CR นี้** แต่ควรเปิดเรื่องแยก.

## Decision log

- 2026-12-11 — spec แก้ใน branch เดียวกับ CR: `schema.md` §3.1 (`capacity` derived, `zones[].is_default`, decision-sync note) · PRD R2 และ task-breakdown 02-people (กติกาผลรวมโซน) — ทุกจุดอ้างกลับมาที่ draft นี้
- 2026-12-11 — draft (โค้ดทำก่อนตามที่เจ้าของโครงการตกลง; CR เขียนตามหลังจากรายการ delta) — รอเจ้าของโครงการ review และ approve ก่อนรันเลข CR
