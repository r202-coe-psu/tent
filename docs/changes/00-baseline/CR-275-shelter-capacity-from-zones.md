---
id: CR-275
title: Shelter — ความจุศูนย์ = ผลรวมความจุโซนที่เปิด, มี「โซนปกติ」อัตโนมัติ, เลิกกรอก Max Capacity
status: approved
date: 2026-12-11
requested_by: ดีไซน์ Shelter Setting ใหม่ (5 แท็บ) — GitHub #1658
decided_by: "Soravit Sukkarn (Team Lead)"
layer: volatile
amends: CR-039 คอลัมน์ 17「ความจุสูงสุด (คน)」(บังคับ → ใช้เฉพาะศูนย์ภายนอก; ศูนย์อื่น derive จากโซน)
affects:
  - docs/data/schema.md §3.1 shelter `capacity` (derived) · `zones[].is_default` (field ใหม่) · invariant「ผลรวม zone capacity ≤ capacity」(เลิกใช้)
  - docs/prd/phase-r2-foundation.md (zone capacity rule) · docs/task-breakdown/02-people.md (zone capacity rule, PRD FR-25)
  - no schema_v bump (additive optional field; doc เดิมยัง valid)
  - frontend/src/lib/features/shelters/domain/schema.ts (`zoneSchema.is_default`, `shelterBaseSchema.capacity` ≥ 0, `refineExternalInvariants`)
  - frontend/src/lib/features/shelters/domain/zone-capacity.ts · shelter-form.ts · shelter-tabs.ts (ใหม่)
  - frontend/src/lib/features/shelters/ui/zones-section.svelte · shelter-form-page.svelte (ใหม่/เขียนใหม่) · ลบ capacity-section / capacity-zone-guideline / capacity-guide
  - frontend/src/lib/server/shelter-zones.ts (`applyZoneTransition`)
  - frontend BFF /api/back-office/shelter (POST) · /api/back-office/shelter/{code} (PATCH)
  - frontend/src/lib/features/shelter-import/domain/import-row.ts · columns.ts (โซนปกติ 10 คน, capacity derived, คงโซนเดิมตอนอัปเดต)
  - frontend/scripts/seed/registry-shelters.ts (seed ศูนย์เป็น schema_v ล่าสุด)
  - worker/src/worker/projectors/shelter.py (`backfill_capacity`) · PROJECTION_VERSION 25 → 26
  - docs/data/schema.md §9.1 `public_shelters.capacity`
---

# CR-275 — ความจุศูนย์คำนวณจากโซน

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** `capacity` ของศูนย์ไม่ใช่ค่าที่กรอกเองอีกต่อไป — server คำนวณ = **ผลรวม `capacity` ของโซนที่ไม่ปิด** (`status ≠ closed`); เลิกช่อง Max Capacity, ข้อความแนะนำ m²/คน และปุ่ม sync ความจุ
> - **ทุกศูนย์ (ที่ไม่ใช่ external) ต้องมีโซนอย่างน้อย 1 โซน:** ถ้าไม่มี ระบบสร้าง「โซนปกติ」(`is_default = true`) ให้ — เปลี่ยนชื่อได้ ลบไม่ได้
> - **ผลต่อข้อมูลอื่น:** ปิด/เปิดโซนเปลี่ยนความจุศูนย์ทันที (ฝั่ง server); ศูนย์ที่ปิดทุกโซนมี `capacity = 0` ได้
> - **import:** แถวศูนย์ที่ไม่มีแถวโซน → ได้โซนปกติ (ทั่วไป, 10 คน); ความจุศูนย์ derive จากโซน คอลัมน์ความจุใช้เฉพาะศูนย์ภายนอก
> - **public:** worker ไม่ fallback เมื่อ `capacity = 0` ที่มาจากปิดทุกโซน (`PROJECTION_VERSION` 25 → 26)
> - **seed:** ศูนย์ใน seed เขียนเป็น `schema_v` ล่าสุดพร้อมความจุ = ผลรวมโซน (เลิก doc รุ่น v1 ที่ทำข้อมูลหายตอน migrate)
> - **ไม่ bump `schema_v`** — เพิ่ม `zones[].is_default` เป็น optional; ศูนย์ external ไม่เข้ากติกานี้
> - **ที่มา:** ดีไซน์ #1658 จัดหน้า Shelter Setting เป็น 5 แท็บ (ข้อมูลทั่วไป · ตั้งค่าฟีเจอร์ · จุดบริการ · ข้อมูลสถานที่ · ข้อมูลนโยบาย) บันทึกรายแท็บ — ส่วนจัดหน้าเป็น UI ล้วน ไม่ต้อง CR; CR นี้ครอบคลุมเฉพาะกติกาข้อมูลที่ดีไซน์เปลี่ยน

---

## Requirements

**Domain / data**

- FR-1 — `zones[].is_default`: `bool?` (optional). `true` = โซนปกติที่ระบบสร้าง; ไม่มี key อ่านเป็น `false` (ไม่ backfill).
- FR-2 — ศูนย์ที่ `is_external = false` ต้องมี `zones` ≥ 1 โซน. ฟอร์มไม่มีโซน → ระบบเติมโซนปกติ: `name = โซนปกติ`, `short_name = ปกติ`, `type = general`, `status = active`, `is_default = true`, `capacity = 0`, `code` = `Z{n}` ตัวถัดไปที่ยังว่าง.
- FR-3 — โซน `is_default = true` เปลี่ยนชื่อ/ประเภท/ความจุได้ แต่**ลบไม่ได้** (บังคับที่ UI — ปุ่มลบปิด; ฝั่ง server บังคับ `zones ≥ 1` ตาม FR-9).
- FR-4 — `capacity` ของศูนย์ (ไม่ใช่ external) = Σ `zones[].capacity` ที่ `status ≠ closed`. ค่านี้เป็น derived: server ไม่รับค่า `capacity` ที่ client ส่งมา — เขียนทับจากผลรวมโซนเมื่อมี `zones` ในคำขอ และทิ้งค่าที่ client ส่งมาเมื่อไม่มี `zones`.
- FR-5 — `capacity` ตรวจแบบ `int ≥ 0` ใน schema ฐาน (เพื่อให้ปิดทุกโซนแล้วเป็น `0` ได้); `POST` สร้างศูนย์และ import ยังต้อง `capacity > 0` (= ต้องมีโซนที่เปิดและมีความจุรวม > 0). `capacity ≤ 0` ของศูนย์ internal ที่สร้างใหม่ถูกปฏิเสธ.
- FR-6 — ความจุของแต่ละโซนในฟอร์มต้อง `> 0` (เหมือนเดิม).
- FR-7 — invariant เดิม「ผลรวม zone capacity ≤ `capacity`」ยกเลิก (ทั้งสองค่าเป็นผลรวมเดียวกันโดยนิยาม). ข้อความแนะนำความจุ/m² ต่อโซน (`capacity-guide`) เลิกใช้.
- ไม่เปลี่ยน: ศูนย์ `is_external = true` — `capacity` ยัง optional และกรอกเองได้ (CR-252 FR-6), ไม่มีโซน, ไม่ derive.

**BFF (staff, `/api/back-office/shelter`)**

- FR-8 — `POST` สร้างศูนย์: สำหรับศูนย์ internal ตรวจ `zones ≥ 1` (ไม่ผ่าน → `VALIDATION` 422 `ศูนย์ต้องมีโซนที่พักอย่างน้อย 1 โซน`), คำนวณ `capacity = Σ open zone capacity` (ไม่ใช้ค่าที่ client ส่งมา) และตรวจว่าค่าที่คำนวณได้ต้อง `> 0` (ไม่ผ่าน → `VALIDATION` 422) ก่อนเขียน.
- FR-9 — `PATCH /{code}`: สำหรับศูนย์ internal ถ้าคำขอมี `zones` → ตรวจ `zones ≥ 1` แล้วตั้ง `capacity = Σ open zone capacity` ใน mutator เดียวกัน (atomic กับการเขียนโซน); ถ้าไม่มี `zones` → ทิ้ง `capacity` ที่ client ส่งมา (strip/ignore) และคงค่า `capacity` เดิมใน doc.
- FR-10 — close/reopen โซน (`applyZoneTransition`): patch เขียน `zones` + `capacity` ใหม่พร้อมกัน.

**Staff UI (Shelter Setting)**

- FR-11 — เลิกช่อง Max Capacity, ข้อความแนะนำ m²/คน และปุ่ม sync ความจุ. ตารางโซนแสดง「ความจุรวม」(ผลรวมโซนที่เปิด) + แถบสัดส่วนต่อโซน + ยอดรวมท้ายตาราง.
- FR-12 — หัวหน้าหน้าแสดง `ความจุรวม N คน (M โซน)`.
- FR-13 — หน้าแก้ไขแบ่งเป็น 5 แท็บ บันทึกรายแท็บ (PATCH เฉพาะ field ของแท็บ) — _UI ล้วน อยู่ในรายการเพื่อให้ตามรอยกับ #1658; ไม่กระทบ schema_. แท็บ「ข้อมูลทั่วไป」ส่ง `zones` + `capacity` ที่ derive แล้วเสมอ.

**Import (T-72, แก้ CR-039)**

- FR-14 — แถวศูนย์ internal ที่ไม่มีแถวใน sheet โซนเลย → ระบบเติมโซนปกติ 1 โซน: `name = โซนปกติ`, `short_name = ปกติ`, `type = general`, `status = active`, `capacity = 10`, `is_default = true`, `code = Z1`.
- FR-15 — `capacity` ของแถวศูนย์ internal = Σ ความจุโซนที่ไม่ปิด (ตาม FR-4); คอลัมน์「ความจุสูงสุด (คน)」ไม่บังคับอีกต่อไปและใช้เฉพาะศูนย์ภายนอก (ค่าที่กรอกในแถวศูนย์ internal ไม่ถูกใช้). คำอธิบายคอลัมน์ใน template เปลี่ยนตาม.
- FR-16 — แถวโซนทุกแถวของศูนย์ปิดอยู่ (ผลรวมโซนที่เปิด = 0) → แถวนั้น error ที่คอลัมน์「ความจุโซน (คน)」ข้อความ "ความจุศูนย์คำนวณจากผลรวมความจุโซนที่เปิด — ต้องมีโซนที่เปิดและมีความจุรวมมากกว่า 0".
- FR-17 — import แบบ「อัปเดตศูนย์ที่มีอยู่」: ไฟล์ไม่มีแถวโซนของศูนย์นั้น และศูนย์ที่เก็บไว้มีโซนอยู่แล้ว → **ไม่ส่ง `zones` และ `capacity`** (คงโซนเดิมแทนการล้าง); ศูนย์ที่เก็บไว้ไม่มีโซน → เขียนโซนปกติตาม FR-14. ไฟล์มีแถวโซน → แทนที่โซนเดิมและ derive `capacity` ตาม FR-15 (เหมือนเดิม).

**Public plane (worker → `public_shelters`)**

- FR-18 — `backfill_capacity()`: ศูนย์ internal ที่ `capacity = 0` และมี `zones` (= ปิดทุกโซน) → `public_shelters.capacity = 0`; เดิม fallback เป็นผลรวมความจุ**ทุกโซนรวมที่ปิด** หรือ 100 ทำให้หน้าสาธารณะแสดงที่ว่างเต็ม. กรณีอื่นคงเดิม (`capacity > 0` ใช้ค่านั้น · ไม่มี `capacity` → ผลรวมโซน → 100 · external ตาม CR-252). bump `PROJECTION_VERSION` 25 → 26.
- ไม่ต้องแก้ FastAPI: detail ใช้ `raw_data.capacity or public_shelters.capacity` → ได้ `0` ทั้งคู่ (`capacity.available = 0`, `occupancy_rate = 0`).
- หน้าสาธารณะของศูนย์ที่**ไม่มีโซนเลย** (ข้อมูลเดิมก่อน backfill): ส่วน「โซน」ไม่แสดง (`shelter-zones.svelte` ซ่อนเมื่อไม่มีโซน) และความจุแสดงค่า `capacity` ที่เก็บไว้ตามเดิม — ไม่ต้องแก้.

**Seed**

- FR-19 — seed shelter (`scripts/seed/registry-shelters.ts`) เขียน doc เป็น `schema_v` ปัจจุบัน (เดิม `schema_v: 1` + `status: open` ซึ่ง migrate บน read แล้วตั้ง `shelter_type`/`area_type`/`risk`/`utilities`/`common_areas` เป็น `null` — บันทึกครั้งแรกทำข้อมูลหาย): ใช้ `operation_status`, `site_kind` (ไม่ระบุ → ค่า default), zone `type` อยู่ใน enum ปัจจุบัน (`family` → `general`), `pet_policy.policy` ที่ไม่ถูกต้อง (`not_allowed`) → `no_pets`, `capacity` = Σ โซนที่เปิด (ไม่กำหนดตัวเลขเอง), field ที่ schema มี default เติมให้ครบ.
- FR-20 — seed ซ้ำบน doc ที่มีอยู่: ยก `schema_v` เป็นปัจจุบัน, ลบ `status` เดิม, คง `operation_status` ที่มีอยู่ (ไม่มี → `active`), เขียนทับเฉพาะ field ที่ seed กำหนด — field ที่เจ้าหน้าที่ตั้งเองนอก seed (เช่น `feature_flags`) คงเดิม.

## Acceptance

- [ ] สร้างศูนย์ที่ไม่มีโซน หรือมีแต่โซนที่ปิด (`Σ open zone capacity = 0`) → ถูกปฏิเสธ (422) แม้ client ส่ง `capacity > 0` มา; ฟอร์มสร้างศูนย์มีโซนปกติให้อัตโนมัติ.
- [ ] แก้ความจุโซน/เพิ่ม/ลบโซนแล้วบันทึกแท็บทั่วไป → `capacity` ของ doc = Σ โซนที่เปิด (แม้ client ส่ง `capacity` อื่นมา); `PATCH` ศูนย์ internal ที่ไม่มี `zones` แต่ส่ง `capacity` มา → server ทิ้ง `capacity` และคงค่าเดิมใน doc.
- [ ] ปิดโซน → `capacity` ลดลงเท่าความจุโซนนั้นทันที; เปิดโซนกลับ → เพิ่มคืน; ปิดทุกโซน → `capacity = 0` และบันทึกได้.
- [ ] ลบโซนปกติไม่ได้; ลบโซนอื่นได้ตราบที่ยังเหลือ ≥ 1 โซน.
- [ ] ศูนย์ external ยังกรอก `capacity` เองได้และ BFF ไม่เขียนทับ.
- [ ] import แถวที่ไม่มีแถวโซน → ศูนย์ได้โซนปกติ 10 คน และ `capacity = 10`; มีแถวโซน → `capacity` = ผลรวมโซนที่เปิด โดยไม่สนคอลัมน์ความจุ; ศูนย์ภายนอกยังใช้คอลัมน์ความจุ.
- [ ] import อัปเดตศูนย์ที่มีโซนอยู่แล้วด้วยไฟล์ที่ไม่มีแถวโซน → โซนและ `capacity` เดิมไม่เปลี่ยน.
- [ ] ปิดทุกโซนของศูนย์ → หน้าสาธารณะแสดงความจุ 0 / ว่าง 0 (ไม่ใช่ผลรวมโซนที่ปิด หรือ 100) หลัง worker re-project.
- [ ] seed ใหม่ (`pnpm seed`) → SH001–SH004 เป็น `schema_v` ปัจจุบัน; เปิดหน้าแก้ไขแล้วบันทึก → `shelter_type`, `risk`, `utilities`, `common_areas` ไม่หาย.
- [ ] Tests: `zone-capacity.test.ts` · `shelter-tabs.test.ts` · schema/form tests (capacity 0 ผ่าน base, ไม่ผ่าน create/import) · server tests ของ POST และ PATCH (derive, ไม่มีโซน, external) · DOM test ของฟอร์ม 5 แท็บ.

## Why

ฟอร์มเดิมให้กรอก Max Capacity แยกจากความจุโซน แล้วเตือนเมื่อผลรวมโซนเกิน — ผู้ใช้ต้องคีย์สองที่และค่าเพี้ยนกันได้ (ปิดโซนแล้ว capacity ศูนย์ไม่ลด ทำให้ยอดที่ public/ปฏิบัติการอ่านไปใช้สูงกว่าจริง). ดีไซน์ #1658 ให้ความจุศูนย์เป็นผลของโซนที่เปิดอยู่เท่านั้น จึงต้องมีโซนอย่างน้อยหนึ่งโซนเสมอ และต้อง derive ที่ server เพื่อให้ทุกเส้นทางเขียน (ฟอร์ม, close/reopen, API) ได้ค่าเดียวกัน.

## Migration

- CouchDB: ไม่มี batch และไม่ bump `schema_v` — `is_default` เป็น optional, doc เดิมที่ไม่มี key อ่านเป็น `false`. ศูนย์เดิมที่มีโซนอยู่แล้วไม่ถูกแก้จนกว่าจะมีการบันทึกครั้งถัดไป (ตอนนั้น `capacity` ถูก derive ใหม่ — ค่าอาจเปลี่ยนถ้าเดิมกรอกไม่ตรงผลรวมโซน).
- ศูนย์ที่มี `zones = []` อยู่แล้ว (import ก่อน CR นี้): ฟอร์มเติมโซนปกติ (`capacity = 0`) ตอนเปิดแก้ไข และต้องกรอกความจุโซนก่อนบันทึก. import หลัง CR นี้ได้โซนปกติตาม FR-14 — หมายเหตุ: หากใช้ import แบบอัปเดตกับศูนย์เดิมที่ `zones = []` โดยไฟล์ไม่มีแถวโซน FR-17 จะเติมโซนปกติ (10 คน) และแทนที่ `capacity` เดิมของศูนย์นั้นเป็น `10`.
- Public / Mongo: bump `PROJECTION_VERSION` 25 → 26 → worker full bootstrap ครั้งเดียวหลัง deploy เพื่อ re-project `public_shelters.capacity` (FR-18).
- **Backfill ความจุของศูนย์เดิม: เลื่อนไปทำทีหลัง** (คำตอบรีวิว) — ระหว่างนี้ศูนย์เดิมถูก derive ตอนบันทึกครั้งถัดไป; หน้าสาธารณะของศูนย์ที่ไม่มีโซนแสดงตาม FR-18 bullet สุดท้าย.
- Seed: รัน `pnpm seed` ใหม่หลัง merge เพื่อยก SH001–SH004 ที่เป็น `schema_v: 1` (FR-20). ข้อมูลที่หายไปแล้วจากการบันทึก doc v1 ไม่ถูกกู้อัตโนมัติ — seed ซ้ำจะเขียน field ที่ seed กำหนดกลับให้.

## คำตอบจากรีวิว (PR #1691, 2026-12-11)

1. Import: ให้ importer สร้างโซนปกติเป็นโซนทั่วไป ความจุ 10 คน → FR-14..FR-17.
2. ศูนย์เดิมที่ `capacity` ≠ Σ โซน: ปล่อยไปก่อน ค่อยทำ backfill ภายหลัง — แต่ตรวจหน้าสาธารณะกรณีไม่มีโซน → ผลตรวจอยู่ใน FR-18 (พบช่องโหว่กรณีปิดทุกโซน แก้ใน CR นี้).
3. doc รุ่นเก่า / seed: **ไม่เกินขอบเขต** — ระบบเดิมรันโดยไม่นับตามความจุ จึงต้องอัปเดต seed → FR-19, FR-20.

## Decision log

- 2026-12-11 — approved โดย Soravit Sukkarn (Team Lead) · รันเลขจาก `draft-shelter-capacity-from-zones` เป็น `CR-275` (หมวด `00-baseline`) · แก้ไข Blocker/Warning จากรีวิว PR #1691 (FR-3, FR-4, FR-8, FR-9, Migration, `schema.md` §3.1)
- 2026-12-11 — รีวิว PR #1691 ตอบคำถามที่เปิดไว้ 3 ข้อ (ดูหัวข้อด้านบน) → เพิ่ม FR-14..FR-20; FR-15 (คอลัมน์ความจุใช้เฉพาะศูนย์ภายนอก) และ FR-17 (คงโซนเดิมตอน import อัปเดต) เป็นผลตามจาก FR-4 + FR-14 ที่ทีมเสนอ รอยืนยันในรีวิว

- 2026-12-11 — spec แก้ใน branch เดียวกับ CR: `schema.md` §3.1 (`capacity` derived, `zones[].is_default`, decision-sync note) · PRD R2 และ task-breakdown 02-people (กติกาผลรวมโซน) — ทุกจุดอ้างกลับมาที่ CR นี้
- 2026-12-11 — draft (โค้ดทำก่อนตามที่เจ้าของโครงการตกลง; CR เขียนตามหลังจากรายการ delta) — รอเจ้าของโครงการ review และ approve ก่อนรันเลข CR
