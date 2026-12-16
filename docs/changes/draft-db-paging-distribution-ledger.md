---
id: draft # draft (ตอน proposed) -> CR-NNN เมื่อเจ้าของโครงการ approve
title: กรองและแบ่งหน้าที่ CouchDB แทนการโหลดทั้งศูนย์ — ประวัติการแจกของตั๋ว, ของแจกครั้งเดียว (SOP), หน้าเคลื่อนไหวคลัง และหน้าจิตอาสา
status: proposed
date: 2026-12-09
updated: 2026-12-16
requested_by: "@mhapong (#1549, #1550, #1545 — sub-issue ของ #1502; #1534, #1605, #1635 — หน้าจิตอาสา)"
decided_by: <รอ @Jackyzaz>
layer: volatile
affects:
  # ส่วน A (#1549)
  - docs/data/schema.md §2.30 (บรรทัด index/view ของ distribution_log), §7 (แถว `shelter_*`: index ของ distribution_log + view ใหม่)
  - Mango index ใหม่ `distlog-type-ticket-distributed-at-idx` บน `shelter_*`
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `distribution_log_by_ticket` และ `distribution_log_by_ticket_item`; bump ครั้งเดียวกับส่วน B, C, E ตาม G-FR-1)
  - frontend/src/lib/server/shelter-access-design.ts (+ test), shelters.admin.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts
  - frontend/scripts/redeploy-access.ts, frontend/scripts/seed/registry-shelters.ts
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts (+ views.test.ts)
  - frontend/src/lib/features/distribution/domain/food-supplies (schema แถวประวัติ + ตัวสร้าง query)
  - frontend/src/lib/features/distribution/data/food-supplies/distribution-log.repository.ts (+ test)
  - frontend/src/lib/features/distribution/application/query/read-queries.ts, keys.ts, application/queries.ts
  - frontend/src/lib/features/distribution/ui/common/DistributionHistory.svelte, ui/model/distribution-history.ts (+ test), ui/model/loan-return.ts
  - frontend/src/lib/features/distribution/ui/frontline/FoodDistributionCard.svelte, SuppliesDistributionCard.svelte, ui/model/frontline-handover.ts (+ test) — ยอดแจกต่อรายการ (A-FR-23 ถึง A-FR-28)
  - frontend/e2e/distribution/distribution-desk-handover.test.ts (+ spec ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`distribution_log` คง schema_v 3)
  # ส่วน B (#1550)
  - docs/data/schema.md §2.30 (บรรทัด view ของ `distribution_log`), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `distribution_log_by_item_recipient`; bump ครั้งเดียวกับส่วน A, C, E ตาม G-FR-1)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts (+ views.test.ts)
  - frontend/src/lib/features/distribution/data/food-supplies/item-distributions.ts (+ test), data/food-supplies/index.ts, application/query/read-queries.ts, index.ts
  - frontend/src/lib/features/people/data (อ่าน view `occupancy` ที่มีอยู่) + barrel `$lib/features/people`
  - frontend/src/lib/features/sop-ratios/application/shelter-people-queries.ts (+ test ใหม่)
  - frontend/src/lib/features/sop-ratios/ui/one-time-demand-tab.svelte
  - frontend/e2e/sop-one-time-demand.test.ts (ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` ไม่เพิ่ม Mango index ไม่แตะ VDU (`_design/access`)
  # ส่วน C (#1545)
  - docs/data/schema.md §7 (ตาราง index/view ของ `shelter_*`)
  - Mango index ใหม่ `stock-ledger-by-occurred-at` (`frontend/src/lib/server/shelter-access-design.ts`)
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `stock_ledger_movements`; bump ครั้งเดียวกับส่วน A, B, E ตาม G-FR-1)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/server/shelters.admin.ts, frontend/src/lib/features/shelters/server/provisioner.ts, frontend/scripts/redeploy-access.ts
  - frontend/src/lib/features/operations/domain/ledger-query.ts (ใหม่)
  - frontend/src/lib/features/operations/data/operations.repository.ts, operations.remote.ts (+ test)
  - frontend/src/lib/features/operations/application/queries.ts
  - frontend/src/lib/features/operations/ui/ledger/ledger-movements.svelte, self-purchased-summary.svelte, ledger-filters.svelte
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`stock_ledger` คง schema_v 7)
  # ส่วน D (#1534, #1605)
  - docs/data/schema.md §7 (แถว `shelter_*` — index ของ shift_assignment และ job_application)
  - docs/data/schema.md §2.9, §2.18 (บรรทัด `**Index:**` ให้ตรงกับ index ที่ deploy จริง)
  - frontend/src/lib/server/shelter-access-design.ts (`VOLUNTEER_MANGO_INDEXES` + `VOLUNTEER_MANGO_WARMUP_SELECTORS`)
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts (ลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่าพร้อมคอมเมนต์หัว, D-FR-9)
  - frontend/src/lib/server/shelter-access-design.test.ts (ddoc ชื่อเดียวกับ index, warm-up ครบทุก index)
  - frontend/src/lib/server/shelters.admin.ts (`deployVolunteerMangoIndexes`) + shelters.admin.test.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts (เรียก deploy ตอนสร้างศูนย์ใหม่) + provisioner.test.ts
  - frontend/scripts/redeploy-access.ts (สร้าง + warm-up index ให้ศูนย์ที่มีอยู่)
  - frontend/scripts/seed/registry-shelters.ts (seed)
  - frontend/src/lib/features/volunteers/data/*.remote.ts (query ที่ใช้ index ชุดนี้ — #1605)
  - ไม่ bump schema_v (ไม่มี field ใหม่ รูป doc เดิม)
  # ส่วน E (#1635)
  - docs/data/schema.md §2.8 (บรรทัด view ของ volunteer), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `volunteer_people`; bump ครั้งเดียวกับส่วน A, B, C ตาม G-FR-1)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts, volunteer.remote.ts (+ test)
  - frontend/src/lib/features/volunteers/application/queries.ts
  - frontend/src/lib/features/volunteers/ui/people-tab.svelte, volunteer-stat-pills.svelte, volunteer-approval-chips.svelte
  - frontend/src/lib/features/volunteers/data/volunteer.remote.ts create/update (เติม `skill_verifications` pending)
  - worker/src/worker/inbound/volunteer_profile_updates.py (เติม `skill_verifications` pending)
  - หน้าแก้ catalog `volunteer_skills` (เติม pending หลังบันทึก, E-FR-2d)
  - worker: handler บน `_changes` feed เดิมของเอกสาร `config:volunteer_skills` (ลบ pending เมื่อเลิกควบคุม, E-FR-2e)
  - frontend/scripts/backfill-volunteer-skill-review.ts (ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`skill_verifications` มีอยู่แล้วตั้งแต่ CR-094)
---

# กรองและแบ่งหน้าที่ CouchDB แทนการโหลดทั้งศูนย์ (ส่วน A–E)

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** หน้าแจกของ คลัง และจิตอาสาเลิกอ่าน `distribution_log` / `stock_ledger` / `shift_assignment` / `job_application` / `volunteer` ทั้งศูนย์มาที่ browser — อ่านทีละหน้าด้วย Mango index + `bookmark` และนับ/รวมด้วย view
> - **เพื่อ:** ศูนย์ 2,000 คน 60 วันมี `distribution_log` ~360,000 เอกสาร และ `stock_ledger` ~4,000–6,000 แถวที่โตไม่หยุด (ผลวัดในคอมเมนต์ของ #1549, #1550, #1545)
> - **dev ต้อง build:** Mango index 7 ตัว + view 5 ตัว (bump view manifest ครั้งเดียว) และเปลี่ยน repository/query/UI ของแต่ละหน้าตามส่วน A–C
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` · แก้ `schema.md` §2.8, §2.9, §2.18, §2.30 และ §7 (index/view)

| ส่วน | หน้า | issue | index / view ใหม่ |
| --- | --- | --- | --- |
| A | แผงประวัติการแจกของตั๋ว + การ์ดแจกบนหน้าด่านแจก | #1549 | index `(type, ticket_id, distributed_at)` · view `distribution_log_by_ticket` (`_count`) · view `distribution_log_by_ticket_item` (`_sum`) |
| B | แท็บของแจกครั้งเดียว (SOP) | #1550 | view `distribution_log_by_item_recipient` (`_sum`) · ใช้ view `occupancy` เดิมนับคน |
| C | หน้าเคลื่อนไหวคลัง (ledger) | #1545 | index `(type, occurred_at, _id)` · view `stock_ledger_movements` (`_count`) |
| D | หน้าจิตอาสา: ผู้สมัคร ตารางกะ กระดานงาน | #1534, #1605 | Mango index `volunteer-*` 5 ตัวของ `shift_assignment` / `job_application` |
| E | แท็บรายชื่อและการอนุมัติอาสา | #1635 | view `volunteer_people` (`_count`) |

## ส่วนร่วมของทุกส่วน

| ID | ข้อกำหนด |
| --- | --- |
| G-FR-1 | view ใหม่ทั้ง 5 ตัว (A 2 ตัว, B, C, E) เข้า `_design/app` ใน **การ bump view manifest ครั้งเดียว** เป็นเลขถัดไปที่ว่างตอน implement (develop ตอนร่างคือ v9) — คำว่า "เวอร์ชันถัดไป" / "manifest +1" ในส่วน A–E หมายถึงการ bump ครั้งนี้ ไม่ใช่ bump แยกต่อส่วน · ทำเป็น PR เดียวที่เพิ่มนิยาม view ทั้ง 5 + เทสต์ของ map + bump (`Refs` #1549, #1550, #1545, #1635) merge ก่อน PR โค้ดของแต่ละส่วน ซึ่งยังแยก 1 issue = 1 PR · เหตุผล: เปลี่ยน `_design/app` แต่ละครั้ง CouchDB สร้าง index ของทุก view ใน ddoc ใหม่ทุกศูนย์ |
| G-FR-2 | index ใหม่ (A, C, D) สร้างผ่านทางเดียวกับ index เดิมของ `shelter_*` (provisioner / `redeploy:access` / seed) และอ่านด้วย `_find` + `limit` + `bookmark` ห้ามใช้ `skip` |
| G-FR-3 | ทุก query คืนเฉพาะ field ที่หน้าแสดง (`fields`) และไม่เก็บผลลง web storage |
| G-FR-4 | หน้าที่วัดแล้วไม่ต้องย้าย (#1544, #1546, #1547, #1548) ไม่อยู่ใน CR นี้ |

**ตัดสินแล้ว (2026-12-16)** (รายละเอียดอยู่ในแต่ละส่วน):

1. [A] ค้นชื่อจิตอาสา (A-FR-10): ใช้การค้นของ E-FR-9 · A implement หลัง E
2. [A] ตัวเลข "คน" (A-FR-18): คงไว้ ยอมรับคำขอ ~2,000 แถว (id อย่างเดียว) เมื่อเปิดแผง
3. [A] ขอบเขต: รวมการ์ดแจกบนหน้าด่านแจกเข้า CR นี้ (A-FR-23 ถึง A-FR-28)
4. [B] ใช้ `_sum` ของ `qty_units` (จำนวนเต็ม) ไม่ขัด schema.md §2.1 ที่ห้าม `_sum` ของ float/string
5. [C] มีคำค้นแล้วนับยอดด้วยการอ่าน `_id` ทั้งหมดที่ตรงคำค้น (C-FR-24)
6. [C] เพิ่มการค้นชื่อผู้บริจาคผ่าน view `donation_received_by_name` (C-FR-16a)
7. [G] bump view manifest ครั้งเดียวใน PR view แยก (G-FR-1)
8. [G] การแก้ `schema.md` อยู่ใน PR เอกสารนี้ merge พร้อม CR หลัง approve เท่านั้น

## ส่วน A — แผงประวัติการแจกของตั๋ว (#1549): อ่านประวัติการแจกของตั๋วทีละหน้าที่ CouchDB

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แผง "ประวัติการแจกของตั๋วนี้" เลิกอ่าน `distribution_log` ทั้งศูนย์ (`_all_docs` ทั้ง prefix) แล้วกรองใน browser · รายการอ่านทีละ 20 แถวด้วย `_find` + `limit` + `bookmark` (ห้าม `skip`) เรียง `distributed_at` ใหม่ → เก่า · ตัวเลขบนแผงอ่านจาก view `_count`
> - **เพื่อ:** ศูนย์ 2,000 คน 60 วันมี ~360,000 log; ตั๋วอาหารใบเดียวมี ~2,000 log (#1549) · ส่งเฉพาะ field ที่แผงแสดง ไม่ส่ง `allergen_conflicts`, `household_id` ฯลฯ ไปที่ browser
> - **dev ต้อง build:** Mango index `(type, ticket_id, distributed_at)` + view `distribution_log_by_ticket` (`_count`) · เมธอด repository อ่านหน้า/ตัวเลข · แผงใช้ infinite query
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` · แก้ drift §7: index `distribution_log` ที่เขียนไว้ไม่เคยถูกสร้าง หลัง CR นี้ §7 = index ที่ deploy จริง

### ปัญหาที่พบ

- แผง "ประวัติการแจกของตั๋วนี้" (`DistributionHistory.svelte`) เรียก `useDistributionLogs({ ticket_id })` → `DistributionLogRemoteRepository.listWithSkipped` ซึ่งอ่าน `distribution_log` ของทั้งศูนย์ด้วย `allDocsByType` ไม่มี limit แล้วค่อยกรอง `ticket_id` และตัดหน้าใน browser
- ทุกครั้งที่เปิดแผง browser ได้เอกสารเต็มของทุก log ในศูนย์ รวม `allergen_conflicts` และ `household_id` ของผู้รับที่ไม่เกี่ยวกับตั๋วที่ดูอยู่
- `schema.md` §7 เขียน index ของ `distribution_log` ไว้ 2 ตัวที่ไม่เคยถูกสร้าง ส่วน index `(type, distributed_at)` ที่ deploy จริงไม่อยู่ใน §7 (sub-issue #1674)

### ทำไมต้องแก้

- **โหลดเกินจำเป็นและโตไม่หยุด:** ศูนย์ 2,000 คน เปิด 60 วัน มี ~360,000 log (~0.3 GB) เปิดแผงครั้งเดียวต้องดึงทั้งหมด ทั้งที่ตั๋วใบหนึ่งใช้ ~2,000 log และแสดงทีละ 20 แถว เครื่องที่ด่านแจกซึ่งเน็ตไม่ดีจะช้าหรือค้าง และช้าลงทุกวันที่ศูนย์เปิด
- **ข้อมูลส่วนบุคคลออกจาก DB เกินจำเป็น:** ข้อมูลการแพ้อาหารของคนทั้งศูนย์ไปอยู่ในหน่วยความจำของเครื่องเจ้าหน้าที่ทุกครั้งที่เปิดแผง
- **เอกสารไม่ตรงของจริง:** dev ที่อ่าน §7 จะเข้าใจว่ามี index ที่ไม่มีอยู่จริง

### Requirements

#### Index และ view

| ID   | ข้อกำหนด |
| ---- | -------- |
| A-FR-1 | เพิ่ม Mango index `{ index: { fields: ['type', 'ticket_id', 'distributed_at'] }, name: 'distlog-type-ticket-distributed-at-idx', type: 'json' }` เป็น constant `DISTRIBUTION_LOG_TICKET_MANGO_INDEX` ใน `shelter-access-design.ts` |
| A-FR-2 | deploy index A-FR-1 ทุกทางที่ deploy `DISTRIBUTION_LOG_DAY_MANGO_INDEX` อยู่วันนี้: `shelters.admin.ts` (`deployDistributionLogDayMangoIndex` → deploy ทั้งสอง index หรือแยกฟังก์ชันใหม่), `provisioner.ts` (ศูนย์ใหม่, step `distribution-log-*-mango`), `scripts/redeploy-access.ts` (ศูนย์เดิม, `pnpm redeploy:access`; ตัวนับ dry-run เพิ่ม 1), `scripts/seed/registry-shelters.ts` (`deployMangoIndexes`) |
| A-FR-3 | ลบ 2 entry ของ `distribution_log` ออกจาก `TICKET_DISTRIBUTION_MANGO_INDEXES` (`distlog-type-ticket-item-recipient-status-idx`, `distlog-type-recipient-status-idx`) constant นี้ไม่ถูก import ที่ไหนเลย จึงไม่เคย deploy · entry ของ `requisition_ticket` / `bulk_return_pool` ในก้อนเดียวกันไม่แตะใน CR นี้ |
| A-FR-4 | เพิ่ม view `distribution_log_by_ticket` ใน `_design/app` (bump view manifest เป็นเวอร์ชันถัดไปที่ว่างตอน implement) reduce `_count` value `null` emit เฉพาะ `type = distribution_log` ที่ `ticket_id` เป็น string |
| A-FR-5 | map ของ A-FR-4 emit ต่อเอกสาร: `[ticket_id, 'all']` ทุกเอกสาร · `[ticket_id, 'override']` ถ้า `is_override === true` · `[ticket_id, 'expired']` ถ้า `is_expired_warning === true` · `[ticket_id, 'voided']` ถ้า `status = voided` · `[ticket_id, 'person', recipient_type, recipient_id ?? _id]` ถ้า `status ≠ voided` · ห้าม emit field อื่น |

#### อ่านรายการทีละหน้า

| ID    | ข้อกำหนด |
| ----- | -------- |
| A-FR-6  | repository เพิ่มเมธอดอ่านหน้า (เช่น `findTicketHistoryPage(ticketId, { filter, search, bookmark })`) ส่ง `_find` หนึ่งครั้งต่อหน้า: selector `{ type: 'distribution_log', ticket_id }` + เงื่อนไข A-FR-8/A-FR-9, `sort: [{ type: 'desc' }, { ticket_id: 'desc' }, { distributed_at: 'desc' }]`, `limit: 20` (`HISTORY_PAGE_SIZE`), `fields` ตาม A-SEC-1, ส่ง `bookmark` ของหน้าก่อนเมื่อมี |
| A-FR-7  | ห้ามใช้ `skip` · ห้ามเรียก `list` / `listWithSkipped` / `_all_docs` จากแผงนี้ |
| A-FR-8  | ชิปตัวกรองแปลงเป็นเงื่อนไขใน selector: `override` → `is_override: true` · `expired` → `is_expired_warning: true` · `voided` → `status: 'voided'` · `all` → ไม่เพิ่ม |
| A-FR-9  | ค้นหา: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษ regex ทุกตัวแล้วใช้ `$or` ของ (a) `override_reason` `$regex` `(?i)` (b) `recipient_id` เท่ากับคำค้นเมื่อคำค้นขึ้นต้น `evacuee:` / `volunteer:` / `user:` (c) `recipient_id` `$in` รายการ id ที่ชื่อตรงคำค้น ตาม A-FR-10 |
| A-FR-10 | id จากชื่อ: ผู้ประสบภัยใช้ `searchEvacueesPage` ผ่าน barrel `$lib/features/people` (index ชื่อของ CR-229) หน้าแรกไม่เกิน 50 id · เจ้าหน้าที่จับจาก staff directory ที่แผงอ่านอยู่แล้ว · จิตอาสาใช้การค้นชื่อของ E-FR-9 (ส่วน E: `_find` `type = volunteer` + `$regex` บนชื่อ, `fields: ['_id']`) ผ่าน barrel `$lib/features/volunteers` หน้าแรกไม่เกิน 50 id · ส่วน A implement หลังโค้ดส่วน E merge |
| A-FR-11 | ตัวกรองหรือคำค้นเปลี่ยน → เริ่มหน้าแรกใหม่ (query key ใหม่) ไม่ใช้ bookmark เดิม |
| A-FR-12 | แถวที่ได้ parse ด้วย schema แถวประวัติเฉพาะ (pick ตาม A-SEC-1 ไม่มี `superRefine` ของเอกสารเต็ม) แถวที่ parse ไม่ผ่านข้ามเหมือน `list` วันนี้ |
| A-FR-13 | ชื่อผู้รับ resolve เฉพาะ id ในหน้าที่โหลดแล้ว (`useEvacueeNames`, `useVolunteerNames`, staff directory เมื่อมีแถว staff) ไม่ resolve id ของทั้งตั๋ว |

#### ปุ่ม "แสดงเพิ่ม" / "แสดงน้อยลง"

| ID    | ข้อกำหนด |
| ----- | -------- |
| A-FR-14 | ใช้ `createInfiniteQuery` · `getNextPageParam` = `bookmark` ของหน้าล่าสุด เมื่อหน้านั้นมี 20 แถว; หน้าที่สั้นกว่า 20 = หมด (คืน `undefined`) |
| A-FR-15 | ไม่มีคำค้น: "เหลือ n" = ตัวเลขของชิปที่เลือก (A-FR-17) − จำนวนแถวที่โหลดแล้ว ปุ่มแสดง `แสดงเพิ่มอีก {min(20, n)} รายการ (เหลือ {n})` เหมือนเดิม |
| A-FR-16 | มีคำค้น: ไม่รู้ยอดรวม ปุ่มแสดง `แสดงเพิ่ม` (ไม่มีตัวเลข) และซ่อนเมื่อหน้าล่าสุดสั้นกว่า 20 |
| A-FR-16a | "แสดงน้อยลง" เหลือหน้าแรกหน้าเดียวใน cache ของ query นั้น แล้ว scroll กลับหัวแผงเหมือนเดิม |

#### ตัวเลขบนแผง

| ID    | ข้อกำหนด |
| ----- | -------- |
| A-FR-17 | ตัวเลขบนหัวแผง (`ทั้งหมด`), ชิป `ทั้งหมด` / `กรณีพิเศษ` / `เกินเวลาปลอดภัย` / `ยกเลิกแล้ว` และ "แจกแล้ว n ครั้ง" มาจาก view A-FR-4 คำขอเดียว: `startkey=[ticket_id]`, `endkey=[ticket_id, {}]`, `group_level=2` · "ครั้ง" = แถว `person` |
| A-FR-18 | "m คน" = จำนวนแถวของ view A-FR-4 `startkey=[ticket_id, 'person']`, `endkey=[ticket_id, 'person', {}]`, `group_level=4` · คำขอนี้คืน 1 แถวต่อผู้รับที่ไม่ซ้ำของทั้งตั๋ว (ตั๋วอาหาร ~2,000 แถว มีแค่ id ไม่มีชื่อ) ยอมรับได้ ตัดสิน 2026-12-16 |
| A-FR-19 | ขณะแผงปิด อ่านเฉพาะ A-FR-17 (หัวแผงต้องมีตัวเลข) · A-FR-6 และ A-FR-18 ยิงเมื่อเปิดแผงเท่านั้น |
| A-FR-20 | view หรือ `_find` ล้ม (404 view ยังไม่ deploy, 400 ไม่มี index สำหรับ sort, เน็ตหลุด) → แสดงสถานะ error พร้อม toast ห้ามแสดง `0` หรือ "ยังไม่มีการแจกจากตั๋วนี้" แทน |
| A-FR-21 | query key ของ A-FR-6/A-FR-17/A-FR-18 อยู่ใต้ `distributionKeys.shelter(code), 'logs'` ให้ `invalidateDistributionLogs` และ live-query เดิม refresh ได้โดยไม่ต้องแก้ invalidation |
| A-FR-22 | ข้อความ ป้าย ชิป ลำดับ และการแสดงผลต่อแถวบนแผงเท่าเดิม ยกเว้น A-FR-16 |

#### การ์ดแจกบนหน้าด่านแจก: ยอดแจกต่อรายการ

| ID    | ข้อกำหนด |
| ----- | -------- |
| A-FR-23 | เพิ่ม view `distribution_log_by_ticket_item` ใน `_design/app` (bump ตาม G-FR-1) reduce `_sum` · map emit เฉพาะ `type = distribution_log` ที่ `ticket_id` และ `item_id` เป็น string ไม่ว่าง และ `status ≠ voided` · key = `[ticket_id, item_id]` · value = `qty_units` แปลงจาก `qty` ด้วยกติกาเดียวกับ B-FR-4 (ใช้ฟังก์ชันแปลงตัวเดียวกันในทั้งสอง view) ห้าม emit field อื่น |
| A-FR-24 | `FoodDistributionCard.svelte` และ `SuppliesDistributionCard.svelte` อ่านยอดแจกต่อรายการจาก view A-FR-23 คำขอเดียวต่อตั๋ว `startkey=[ticket_id]`, `endkey=[ticket_id, {}]`, `group_level=2` แปลงกลับตาม B-FR-5 แล้วส่งเข้าการคำนวณ "แจกแล้ว / คงเหลือ" เดิม (`getItemCapacitySummary`, `subQty` ด้วย Decimal) · สองการ์ดเลิกเรียก `useDistributionLogs({ ticket_id })` |
| A-FR-25 | รายการของตั๋วที่ไม่มีแถวใน view = แจกแล้ว `0` |
| A-FR-26 | ตัวเลข "แจกแล้ว", "คงเหลือ" และการปิดปุ่มเมื่อของหมด เท่ากับที่คำนวณจาก log ทั้งตั๋ววันนี้ทุกกรณี (log `voided` ไม่นับ) |
| A-FR-27 | view ล้ม (404 ยังไม่ deploy, เน็ตหลุด) → การ์ดแสดงสถานะ error และปิดปุ่มยืนยันแจก ห้ามถือว่าแจกแล้ว `0` (จะทำให้แจกเกินจำนวนที่ได้รับ) |
| A-FR-28 | query key อยู่ใต้ `distributionKeys.shelter(code), 'logs'` ให้ invalidation หลังบันทึกแจกหรือยกเลิก log และ live-query เดิม refresh โดยไม่ต้องแก้ |

#### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด |
| ----- | -------- |
| A-SEC-1 | `fields` ของ A-FR-6 = `_id`, `item_id`, `qty`, `recipient_type`, `recipient_id`, `status`, `is_returnable`, `is_override`, `override_reason`, `is_expired_warning`, `clear_reason`, `bulk_pool_id`, `distributed_at` เท่านั้น · ไม่ส่ง `allergen_conflicts`, `household_id`, `collected_by_recipient_id`, `recipient_qr_override`, `notes`, `distributed_by`, `voided_by`, `returned_by`, `meal_service_id`, `recipe_id` |
| A-SEC-2 | view A-FR-4 ไม่มีชื่อ เบอร์ หรือข้อมูลสุขภาพใน key/value · id ผู้รับอยู่ใน key เฉพาะแถว `person` (A-FR-5) · view A-FR-23 ไม่มีข้อมูลผู้รับเลย |
| A-SEC-3 | สิทธิ์อ่าน = `_security` members ของ DB ศูนย์เดิม ไม่เพิ่ม endpoint/BFF ไม่ใช้ admin credential ฝั่ง client |
| A-SEC-4 | ไม่เก็บแถวประวัติ ผลค้นหา หรือ id ผู้รับใน `localStorage` / `sessionStorage` · cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น |
| A-SEC-5 | คำค้นไม่ส่งเป็น regex ดิบ (A-FR-9 escape ก่อน) กัน regex injection / ReDoS |

### Index: เหตุผลลำดับ field

- `type` ก่อน: DB ศูนย์มีหลาย doc type ทุก index ของ `shelter_*` ขึ้นต้นด้วย `type`
- `ticket_id` ต่อมา: เงื่อนไขเท่ากับ ทำให้ log ของตั๋วเดียวอยู่ติดกันใน index · `_find` อ่านเฉพาะช่วงของตั๋วนั้น (≤ ~2,000 แถว) ไม่ใช่ 360,000
- `distributed_at` ท้ายสุด: แผงเรียงใหม่ → เก่า · index ส่งแถวตามลำดับ sort ได้เลย ไม่ต้อง sort ในหน่วยความจำ และ `bookmark` ต่อหน้าได้ · แถวที่ `distributed_at` เท่ากันเรียงตาม `_id` ใน index (คงที่ข้ามหน้า)
- `sort` ต้องระบุครบสาม field ทิศเดียวกัน (A-FR-6) ตามข้อกำหนดของ CouchDB Mango · index `(type, distributed_at)` เดิม (#1300) ไม่ครอบ sort นี้ จึงไม่ถูกเลือกผิดตัว
- ตัวกรองชิป/คำค้น (A-FR-8, A-FR-9) เป็นเงื่อนไขกรองภายในช่วงของตั๋ว ไม่ต้องมี index เพิ่ม; ชิปที่มีแถวน้อย (เช่น `ยกเลิกแล้ว`) CouchDB สแกนได้ถึงทั้งช่วงของตั๋วต่อหน้า ยอมรับได้เพราะช่วงถูกจำกัดที่ตั๋วเดียว

### เหตุผลที่เลือกแนวทางนี้

- #1549 (วัด 2026-12-09): `DistributionHistory.svelte` → `useDistributionLogs({ ticket_id })` → `DistributionLogRemoteRepository.listWithSkipped` อ่าน `allDocsByType('distribution_log')` ทั้งศูนย์ไม่มี limit แล้วกรอง `ticket_id` และ `slice` ใน browser · ศูนย์ 2,000 คน 60 วัน ≈ 360,000 log (~0.3 GB)
- ตัวเลขบนแผง (หัวแผง ชิป "ครั้ง" "คน") ต้องรู้ทั้งตั๋ว Mango นับไม่ได้ จึงใช้ view `_count` (#1549: "นับรวม/สรุปใช้ view แบบ reduce")
- การ์ดแจกใช้ view `_sum` ต่อ `[ticket_id, item_id]` (A-FR-23) ไม่ใช้ `_find`: การ์ดต้องการแค่ยอดรวมต่อรายการ `_find` ต้องส่ง log ทั้งตั๋ว (~2,000 แถว) มาบวกเอง · ใช้หน่วยจำนวนเต็มแบบเดียวกับส่วน B จึงรวมยอดได้แม่น
- ใช้ `_find` + `fields` แทน view `include_docs` สำหรับรายการ เพราะ `include_docs` ส่งเอกสารเต็ม (รวม `allergen_conflicts`) ตัด field ไม่ได้
- ใช้ `bookmark` ไม่ใช้ `skip`: `skip` ให้ CouchDB อ่านทิ้งแถวก่อนหน้าทุกครั้ง หน้าลึกช้าลงเป็นเส้นตรง · ตรงกับสัญญา `findPage` ใน `$lib/db/repository.ts`
- drift §7: `schema.md` §7 เขียน `distribution_log: (ticket_id, item_id, recipient_id, status), (recipient_id, status)` แต่สอง index นี้อยู่แค่ใน `TICKET_DISTRIBUTION_MANGO_INDEXES` ที่ไม่มีใคร import (CR-193 D5 บันทึกไว้ว่าเป็นช่องว่างเดิม) ส่วน `(type, distributed_at)` ของ #1300 deploy จริงแต่ไม่อยู่ใน §7 · หลัง CR นี้ **constant ที่ provisioner / `redeploy-access.ts` deploy เป็น canonical** และ §7 ต้องตรงกับมัน: `distribution_log: (type, distributed_at), (type, ticket_id, distributed_at)`

### พฤติกรรมที่เปลี่ยน

- ค้นหาทำใน DB: ค้นชื่อผู้ประสบภัยใช้กติกาค้นชื่อของ CR-229 (อาจต่างจาก substring ของชื่อเต็มใน browser วันนี้เล็กน้อย) · ค้น id ผู้รับเป็นแบบตรงทั้งค่า ไม่ใช่ substring
- มีคำค้นแล้วปุ่ม "แสดงเพิ่ม" ไม่มีจำนวนที่เหลือ (A-FR-16)

### นอก CR นี้

- **ผู้อ่านที่ยังสแกน `distribution_log` ทั้งศูนย์หลัง CR นี้:** การตรวจมื้อซ้ำของ `FoodDistributionCard` (`useDistributionLogs({ recipient_id })` เมื่อเลือกผู้รับ), `LoanReturnCard` (ตาม `recipient_id` เมื่อเลือกผู้รับ), `ShiftReconciliationCard` (แท็บปิดรอบ), `TicketLoanSummary`, `TicketDetailShell`, workflow `reconciliation-workflow.ts` / `distribution-workflow.ts` (`listWithSkipped({ ticket_id })`) · หลัง CR นี้ แท็บแจกอาหาร/ของใช้เปิดหน้าโดยไม่โหลด log ทั้งศูนย์ แต่ยังโหลดเมื่อเลือกผู้รับ — ย้ายในร่าง CR ถัดไปที่อ่านตาม `recipient_id` จาก DB
- index `(recipient_id, status)` ที่ลบออกจาก §7: เพิ่มกลับใน CR ที่ย้ายการอ่านตามผู้รับไป DB
- drift §7 ของ `requisition_ticket` `(status, requisition_type, ticket_no)` (deploy จริงคือ `(type, requisition_type, status)`, `(type, meal_plan_id)`) ไม่แก้ใน CR นี้

### Acceptance / Test plan (เขียน test ที่ fail ก่อน แล้วค่อยแก้โค้ด)

**unit (Vitest)**

- `shelter-access-design.test.ts` — `DISTRIBUTION_LOG_TICKET_MANGO_INDEX` มี fields `['type', 'ticket_id', 'distributed_at']` · อยู่ในชุดที่ provisioner, `redeploy-access.ts` และ seed deploy · `TICKET_DISTRIBUTION_MANGO_INDEXES` ไม่มี entry ของ `distribution_log`
- `views.test.ts` — map ของ `distribution_log_by_ticket`: log ปกติ, override, expired, voided (ไม่มีแถว `person`), ผู้รับ `outside` ที่ `recipient_id = null` (แถว `person` ใช้ `_id`), เอกสารที่ไม่ใช่ `distribution_log` ไม่ emit · ทุก key มีแค่ `ticket_id`, ชื่อกลุ่ม, `recipient_type`, id · view manifest version เพิ่มขึ้น
- `distribution-log.repository.test.ts` — `findTicketHistoryPage` ส่ง body `_find` ตาม A-FR-6 (selector, sort 3 field desc, `limit: 20`, `fields` ตาม A-SEC-1) · ส่ง `bookmark` ของหน้าก่อน · **ไม่มี key `skip`** · ไม่เรียก `_all_docs` · ชิปแต่ละตัวได้เงื่อนไขตาม A-FR-8 · คำค้นมีอักขระ regex พิเศษถูก escape และตัดที่ 100 ตัว · ตัวเลขอ่าน `_view/distribution_log_by_ticket` ด้วย `group_level=2` และ "คน" ด้วย `group_level=4` ช่วง `person`
- `distribution-history.test.ts` — แปลงแถว view เป็นตัวเลขชิป/ครั้ง/คน ตรงกับ `summarizeHistory` เดิมบนชุดข้อมูลเดียวกัน · "เหลือ n" ตาม A-FR-15 · `getNextPageParam` คืน `undefined` เมื่อหน้าสั้นกว่า 20
- `views.test.ts` — map ของ `distribution_log_by_ticket_item`: emit `[ticket_id, item_id]` กับ `qty_units` ตาม B-FR-4 · log `voided` และเอกสารที่ไม่มี `ticket_id`/`item_id` ไม่ emit
- `frontline-handover.test.ts` — ยอดจากแถว view ให้ "แจกแล้ว / คงเหลือ" เท่ากับ `getItemCapacitySummary` บน log ชุดเดียวกัน (รวม log `voided`, ทศนิยม 4 หลัก) · รายการไม่มีแถว = 0 (A-FR-25)
- DOM test ของการ์ดแจก — view ตอบ 404: แสดง error และปุ่มยืนยันแจกถูกปิด (A-FR-27)
- DOM test ของ `DistributionHistory` — แผงปิด: ยิงเฉพาะคำขอตัวเลข (A-FR-19) · เปิดแผง: ยิง `_find` หน้าแรก · กด "แสดงเพิ่ม": ยิงหน้าเดียวพร้อม `bookmark` · view ตอบ 404: แสดง error ไม่แสดง `0` (A-FR-20)

**e2e (Playwright, `frontend/e2e/distribution/`)**

- ปรับ `distribution-desk-handover.test.ts` (T2-x ที่กด "ประวัติการแจกของตั๋วนี้", "แสดงเพิ่มอีก 1 รายการ (เหลือ 1)", "แสดงน้อยลง") ให้ผ่านโดยไม่เปลี่ยนข้อความที่ assert
- spec ใหม่ `distribution-history-paging.test.ts` — ตั๋วที่มี log > 20: ดัก network แล้วยืนยันว่าเปิดแผงไม่มีคำขอ `_all_docs` ของ `distribution_log` จากแผงนี้ · response `_find` ไม่มี `allergen_conflicts` / `household_id` · หน้าแรก 20 แถวเรียงใหม่ → เก่า · "แสดงเพิ่ม" ได้แถวต่อโดยไม่ซ้ำ · ชิปและคำค้นเริ่มหน้าแรกใหม่ · ตัวเลขหัวแผงและชิปเท่ากับจำนวน log จริงของตั๋ว
- เปิดแท็บแจกอาหารและของใช้: ดัก network ไม่มีคำขอ `_all_docs` ของ `distribution_log` จนกว่าจะเลือกผู้รับ · ตัวเลข "แจกแล้ว / คงเหลือ" ของการ์ดเท่ากับก่อนเปลี่ยน
- กับ CouchDB จริง: `_explain` ของ query A-FR-6 เลือก index `distlog-type-ticket-distributed-at-idx`

**deploy**

- `pnpm redeploy:access --write --confirm` แล้วทุกศูนย์มี index A-FR-1 (`GET /{db}/_index`) · `tent_view.version` = เวอร์ชันใหม่ทุกศูนย์

### Impact

- CouchDB สร้าง index A-FR-1 และ view A-FR-4 ครั้งแรกตอน deploy ศูนย์ที่มี log มากใช้เวลา build (view ผ่าน lifecycle candidate/warm/promote เดิม)
- แท็บแจกอาหาร/ของใช้บนหน้าด่านแจกเปิดโดยไม่โหลด log ทั้งศูนย์ (A-FR-24) ยกเว้นเมื่อเลือกผู้รับ (ดู "นอก CR นี้")
- view manifest: view A-FR-4 และ A-FR-23 เข้าใน bump ครั้งเดียวกับ view ของส่วน B, C, E ตาม G-FR-1
- ไม่กระทบ FastAPI, public plane, worker, VDU (`validate_doc_update` ไม่เปลี่ยน)

### Migration

- ไม่ bump `schema_v` ไม่เปลี่ยนเอกสารเดิม
- ลำดับ deploy (staging ก่อน production, central ก่อน edge): (1) `pnpm redeploy:access --write --confirm` (index A-FR-1) (2) `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view A-FR-4, A-FR-23) (3) โค้ดแผงประวัติและการ์ดแจก · ถ้าโค้ดขึ้นก่อน: `_find` ตอบ 400 (ไม่มี index สำหรับ sort) และ view ตอบ 404 แผงต้องแสดง error ตาม A-FR-20

## ส่วน B — แท็บของแจกครั้งเดียว (SOP) (#1550): อ่านยอดแจกและผู้รับต่อสินค้าของแท็บ "ของแจกครั้งเดียว" จาก view

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "ของแจกครั้งเดียว" (`one-time-demand-tab.svelte`) เลิกอ่าน `distribution_log` ทั้งศูนย์ (`listItemDistributions` → `allDocsByType`) และเลิกโหลดเอกสารผู้พักพิงทั้งศูนย์เพื่อนับคน ยอดแจกต่อสินค้าและผู้รับมาจาก view ใหม่ `distribution_log_by_item_recipient` (`_sum`) จำนวนและ id ผู้พักพิงในศูนย์มาจาก view `occupancy` ที่มีอยู่แล้ว
> - **ทำไม:** ศูนย์ 2,000 คน เปิด 60 วัน เปิดแท็บหนึ่งครั้งอ่าน `distribution_log` ~360,000 เอกสาร เพื่อใช้แค่ log ของของแจกครั้งเดียว ~5 รายการ และส่ง `override_reason` / `allergen_conflicts` (ข้อมูลการแพ้) ของผู้รับทุกคนมาที่เบราว์เซอร์
> - **dev ต้อง build:** view ใหม่ (manifest ตาม G-FR-1), adapter อ่าน view 2 แบบ (ยอดต่อสินค้า, ผู้รับที่ยังอยู่ในศูนย์), ตัวนับคนอ่าน view `occupancy`; รายการในแท็บยังกรองและแบ่งหน้าในเบราว์เซอร์ตามเดิม
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` ไม่เพิ่ม Mango index เพิ่ม view 1 ตัวใน `_design/app`

### ปัญหาที่พบ

- แท็บ "ของแจกครั้งเดียว" (`one-time-demand-tab.svelte`) แสดงแค่ ~5 แถว แต่การคำนวณคอลัมน์ "อยู่ที่จุดแจก" และ "รับแล้ว" อ่าน `distribution_log` ทั้งศูนย์ผ่าน `listItemDistributions` → `allDocsByType`
- ตัวนับคนในศูนย์ (`useShelterPeopleCounts`) โหลดเอกสาร `evacuee` ทั้งศูนย์เพื่อเอาแค่จำนวนและ id
- log อาหารทุกมื้ออยู่ใน type `distribution_log` เดียวกัน แท็บจึงอ่าน log อาหารทั้งหมดเพื่อใช้แค่ log ของของแจกครั้งเดียวไม่กี่รายการ

### ทำไมต้องแก้

- **โหลดเกินจำเป็นและโตไม่หยุด:** เปิดแท็บหนึ่งครั้งอ่าน ~360,000 log + ~2,000 เอกสารผู้พักพิง (ศูนย์ 2,000 คน 60 วัน) ขนาดโตตามคน × วัน × มื้อ ทั้งที่ผลที่ใช้คือตัวเลขต่อสินค้าไม่กี่ตัว
- **ข้อมูลส่วนบุคคลออกจาก DB เกินจำเป็น:** `override_reason`, `allergen_conflicts` ของผู้รับทุกคน และเอกสารผู้พักพิงเต็มทุกคนถูกส่งมาที่ browser ทั้งที่แท็บไม่ได้แสดง

### ผลวัด (ที่มาของขอบเขต)

วัดเมื่อ 2026-12-09 (คอมเมนต์ใน #1550) ประเมินจากโค้ดที่สร้างเอกสาร สำหรับศูนย์ผู้ประสบภัย 2,000 คน เปิด 60 วัน ขอบเขตเปลี่ยนจาก "แบ่งหน้ารายการที่ DB" เป็น "อ่าน `distribution_log` ตาม `item_id`"

| ข้อมูลที่แท็บอ่าน | ขนาด | ที่ใช้จริง | ใน CR นี้ |
| --- | --- | --- | --- |
| แถวในตาราง (1 แถวต่อของแจกครั้งเดียวที่ active) | ~5 แถว (local 5 จาก item master 34) | ทั้งหมด | คงกรอง/แบ่งหน้าในเบราว์เซอร์ (`PAGE_SIZE` 25) |
| `stock_ledger` ของสินค้าเหล่านั้น (`useLedgerByItems`) | อ่านผ่าน `ledger-type-itemid-idx` อยู่แล้ว | — | ไม่เปลี่ยน |
| `distribution_log` (`useItemDistributions`) | ~360,000 เอกสารเต็ม | ยอดรวมและผู้รับของ ~5 สินค้า | view `distribution_log_by_item_recipient` |
| `evacuee` (`useShelterPeopleCounts`) | ~2,000 เอกสารเต็ม | จำนวน + id ของคนในศูนย์ | view `occupancy` |

### Requirements

#### View `distribution_log_by_item_recipient`

| ID | ข้อกำหนด |
| --- | --- |
| B-FR-1 | เพิ่ม view `distribution_log_by_item_recipient` ใน `SHELTER_DASHBOARD_VIEWS` (`_design/app`) reduce `_sum` และ bump `SHELTER_VIEW_MANIFEST.version` ตาม G-FR-1 พร้อมบรรทัดคอมเมนต์ประวัติเวอร์ชัน |
| B-FR-2 | map emit เฉพาะเอกสาร `type = distribution_log` ที่ `item_id` เป็น string ไม่ว่าง และ `status ≠ voided` |
| B-FR-3 | key = `[item_id, recipient_id]` — `recipient_id` ที่ไม่ใช่ string หรือเป็นสตริงว่าง → `null` (ผู้รับ `outside`) ห้ามมีค่าอื่นจากเอกสารใน key |
| B-FR-4 | value = `[qty_units, 1]` — `qty_units` = `qty` × 10,000 เป็นจำนวนเต็ม แปลงจากสตริงโดยแยกส่วนจำนวนเต็ม/ทศนิยมแล้ว pad ทศนิยมเป็น 4 หลัก ห้ามใช้ `parseFloat` · `qty` ที่เป็น number (เอกสารเก่า) แปลงด้วย `String()` ก่อน · `qty` ที่ไม่ตรง `^\d+(\.\d{1,4})?$` หลัง trim → `qty_units = 0` แต่ยัง emit แถว (เท่ากับ `qtyStr` ปัจจุบันที่ให้ `'0'`) |
| B-FR-5 | ฝั่ง client แปลงผลรวมกลับด้วย `new Decimal(qty_units).div(10000)` แล้ว `persistQty` ไม่ผ่าน float |

#### ยอดแจกต่อสินค้า (ป้อน CR-236 FR-19 "อยู่ที่จุดแจก")

| ID | ข้อกำหนด |
| --- | --- |
| B-FR-6 | `getItemDistributionTotals(shelterCode, itemIds)` อ่าน view ด้วยคำขอเดียว `POST …/_view/distribution_log_by_item_recipient/queries` หนึ่ง query ต่อ `item_id` = `{ startkey: [id], endkey: [id, {}], group_level: 1 }` คืน `Map<item_id, qty_str>`; สินค้าที่ไม่มีแถว = ไม่อยู่ใน map |
| B-FR-7 | `itemIds` ว่าง → ไม่ส่งคำขอ คืน map ว่าง |
| B-FR-8 | `unitsAtCounter` (domain) ไม่เปลี่ยน: caller ส่งยอดรวมเป็น `CounterLogRow` หนึ่งแถวต่อสินค้า (`{ item_id, qty: ยอดรวม }`) |

#### ผู้รับที่ยังอยู่ในศูนย์ (ป้อน CR-236 FR-16 "รับแล้ว")

| ID | ข้อกำหนด |
| --- | --- |
| B-FR-9 | `listItemRecipientsAmong(shelterCode, itemIds, recipientIds)` อ่าน view ด้วย `POST …/_view/distribution_log_by_item_recipient` body `{ keys, group: true }` โดย `keys` = ทุกคู่ `[item_id, recipient_id]` ของ `itemIds` × `recipientIds`; `recipientIds` = key ทั้งหมดของ `presentRecipientKeys` (รวม alias `user:*` ของจิตอาสาที่เป็นบัญชีเจ้าหน้าที่) |
| B-FR-10 | แบ่ง `keys` เป็นชุดละไม่เกิน 1,000 คู่ ส่งพร้อมกันไม่เกิน 4 คำขอ |
| B-FR-11 | ผู้รับแล้ว = แถวที่ `value[1] > 0` เท่านั้น (key ที่ไม่มีแถว หรือแถวที่นับได้ 0 = ยังไม่ได้รับ) คืนเป็น `OneTimeRecipient[]` (`{ item_id, recipient_id }`) |
| B-FR-12 | `countCurrentRecipients` (domain) ไม่เปลี่ยน ตัวเลข "รับแล้ว" และ tooltip แยกประเภทคนต้องเท่าเดิมบนข้อมูลเดียวกัน |
| B-FR-13 | ห้ามอ่าน view แบบ `group_level=2` ทั้งช่วงของสินค้า หรือ `reduce=false` (จะได้ `recipient_id` ของผู้รับที่ย้ายออกแล้วและ `outside`) |
| B-FR-14 | `itemIds` หรือ `recipientIds` ว่าง → ไม่ส่งคำขอ คืน array ว่าง |

#### จำนวนคนในศูนย์

| ID | ข้อกำหนด |
| --- | --- |
| B-FR-15 | จำนวนผู้พักพิงในศูนย์อ่านจาก view `occupancy` ที่มีอยู่ (`group=true`) แล้วรวมด้วย `inShelterFromStatusCounts` ไม่เรียก `peopleRepository().listEvacuees()` — ใช้ทั้งแท็บของแจกครั้งเดียวและแท็บ Food Sphere (`useShelterPeopleCounts` ตัวเดียวกัน) |
| B-FR-16 | id ผู้พักพิงในศูนย์ (ใช้สร้าง `recipientIds` ของ B-FR-9) อ่านจาก `occupancy` แบบ `reduce=false`, `keys = IN_SHELTER_STATUSES`, ไม่ `include_docs` ใช้ `rows[].id` · อ่านเฉพาะเมื่อแท็บของแจกครั้งเดียวต้องใช้ แท็บ Food Sphere อ่านแค่ B-FR-15 |
| B-FR-17 | จิตอาสาและเจ้าหน้าที่อ่านแบบเดิม (`volunteerRepositoryFor(code).list()`, `listShelterStaff`) |
| B-FR-18 | ผลรวม B-FR-15 + จิตอาสา + เจ้าหน้าที่ ต้องเท่ากับ `countShelterPeople` บนข้อมูลเดียวกัน (CR-223) |

#### แท็บและ error

| ID | ข้อกำหนด |
| --- | --- |
| B-FR-19 | `one-time-demand-tab.svelte` คงการ์ดสรุป ตัวกรองจากการ์ด ช่องค้นหา และ "ดูเพิ่ม" ทีละ 25 แถวในเบราว์เซอร์ (CR-236 FR-17, B-FR-18) |
| B-FR-20 | view ไม่มี (`404`) หรืออ่านไม่สำเร็จ → query เป็น error → แท็บแสดง alert "โหลดข้อมูลของแจกครั้งเดียวไม่สำเร็จ" เดิม ห้ามแสดงเป็น 0 (CR-056 §11 ข้อ 6) |
| B-FR-21 | การ refresh คงตาม CR-236 FR-16: ไม่อัปเดตสด อ่านตอนเปิดแท็บหรือเมื่อเกิน stale time; query key ไม่อยู่ใต้ prefix `logs` ของ live query |
| B-FR-22 | ลบ `listItemDistributions` และ export ใน barrel เมื่อไม่มีผู้ใช้อื่น ห้ามเหลือทางอ่าน `allDocsByType('distribution_log')` ในแท็บนี้ |

#### ความปลอดภัยข้อมูล

| ID | ข้อกำหนด |
| --- | --- |
| B-SEC-1 | view index เก็บแค่ `item_id`, `recipient_id` และจำนวน ไม่มี `household_id`, `collected_by_recipient_id`, `distributed_by`, `override_reason` (อาจมีข้อความแพ้อาหาร), `allergen_conflicts`, `recipient_qr_override`, `notes` |
| B-SEC-2 | คำขอ B-FR-6 (`group_level=1`) ตอบกลับไม่มี `recipient_id` (key มีแค่ `[item_id]`) |
| B-SEC-3 | คำขอ B-FR-9 ส่งเฉพาะ id ที่หน้ามีอยู่แล้ว และตอบกลับมีเฉพาะ id ในชุดนั้น ไม่มี id ของผู้รับที่ย้ายออกแล้ว |
| B-SEC-4 | เปิดแท็บแล้ว response จาก CouchDB ไม่มีเอกสาร `distribution_log` และเอกสาร `evacuee` ฉบับเต็ม ตรวจด้วย e2e ที่ดัก network |
| B-SEC-5 | สิทธิ์อ่าน view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members ที่อ่าน `distribution_log` ได้อยู่แล้ว) ไม่เปิด endpoint ใหม่ ไม่ใช้ admin credential ฝั่ง client |
| B-SEC-6 | ไม่เก็บผลใน `localStorage` / `sessionStorage`; cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น |
| B-SEC-7 | log ที่ถูก void หรือเอกสารที่ถูกลบ/purge หายจาก view เมื่อ index อัปเดตครั้งถัดไป ไม่ต้องตามลบจากที่อื่นเมื่อมีคำขอลบข้อมูล |

### เหตุผลที่เลือกแนวทางนี้

- #1550: ต้นทุนจริงของแท็บไม่ใช่รายการ (~5 แถว) แต่คือข้อมูลที่ป้อนแท็บ (ดู "ผลวัด") `distribution_log` โตตามจำนวนคน × วัน × มื้อ เพราะ log อาหารทุกมื้ออยู่ใน type เดียวกัน
- แท็บต้องการจาก `distribution_log` แค่ 2 อย่าง ต่อสินค้า ไม่แยกตามช่วงเวลาและไม่แยกตามสถานะ (นับทุกสถานะยกเว้น `voided` — CR-236 FR-16, B-FR-19):
  1. ยอดรวม `qty` ทุกผู้รับ รวม `outside` → `unitsAtCounter`
  2. ผู้รับ distinct ที่ยังอยู่ในศูนย์ → `countCurrentRecipients`
- เลือก view (b) แทน Mango (a):

| | (a) Mango `(type, item_id, status)` + `_find` + `fields` | (b) view `[item_id, recipient_id]` `_sum` (เลือก) |
| --- | --- | --- |
| แถวที่ส่งกลับ — ยอดรวม | 1 แถวต่อ log ของสินค้า (~2,000+ ต่อสินค้า โตตามการแจก) | 1 แถวต่อสินค้า |
| แถวที่ส่งกลับ — รับแล้ว | 1 แถวต่อ log รวมผู้รับที่ย้ายออก | ≤ 1 แถวต่อ (สินค้า, คนในศูนย์) |
| id ผู้รับที่ออกจาก DB | `recipient_id` ของทุก log รวมคนที่ย้ายออกและ `outside` | เฉพาะ id ที่ client ส่งไป (B-SEC-3) |
| `status ≠ voided` | `$ne` ใช้ช่วง index ไม่ได้ CouchDB กรองหลังอ่าน | กรองใน map ตอนสร้าง index |
| อ่านเอกสาร | `recipient_id`/`qty` ไม่อยู่ใน index → ไม่ใช่ covering index ต้องอ่านเอกสารทุก log | อ่านจาก index อย่างเดียว |
| รอบคำขอ | แบ่งหน้าด้วย `bookmark` ต่อสินค้า | 1 คำขอยอดรวม + ชุดละ 1,000 key |
| ต้นทุน deploy | นิยาม `pool-type-itemid-status-idx` มีอยู่แต่ไม่เคย deploy → เพิ่มใน `redeploy:access` | bump view manifest + candidate/warm/promote |

- `qty_units` เป็นจำนวนเต็มทำให้ `_sum` แม่นยำ: VDU (`parseDecimal4`) บังคับ `qty` ทศนิยมไม่เกิน 4 หลัก ผลรวมแม่นยำถึง ~9 × 10^11 หน่วยต่อสินค้า (`Number.MAX_SAFE_INTEGER` ÷ 10,000) ต่างจาก `bulk_return_pool_item_totals` ที่ใช้ `parseFloat`
- นับคน: view `occupancy` (emit `current_stay.status`, `_count`) มีอยู่แล้วใน `_design/app` และนิยาม "ในศูนย์" ของแท็บ (`isInShelterStayStatus` = `active` + `room_confirmed`) อ่านจาก key ของ view นี้ได้ตรง ๆ จึงไม่เพิ่ม view นับคน
- ไม่ทำผ่าน BFF: client มีสิทธิ์อ่าน DB ของศูนย์อยู่แล้ว endpoint ใหม่ต้องใช้ admin credential ฝั่ง server เพิ่มพื้นที่เสี่ยงโดยไม่ลดข้อมูลที่ client เห็น
- ไม่ทำ index `(type, ticket_id, …)` ของ `distribution_log` ในส่วนนี้ — อยู่ในส่วน A (#1549) view นี้ไม่ทับกัน

### พฤติกรรมที่เปลี่ยน

- ตัวเลขบนหน้าจอเท่าเดิม (B-FR-12, B-FR-18) ยกเว้นเอกสาร `evacuee` ที่ไม่ผ่าน guard `isEvacuee` แต่มี `current_stay.status` ในศูนย์ — เดิมไม่นับ หลังเปลี่ยน view `occupancy` นับ (เอกสารเสียรูป กรณีหายาก ตรงกับตัวเลขบน dashboard ที่อ่าน view เดียวกันอยู่แล้ว)
- ก่อน view deploy: แท็บแสดง alert error แทนตัวเลข (B-FR-20)

### นอก CR นี้

- จิตอาสาและเจ้าหน้าที่ยังโหลดรายการทั้งศูนย์เพื่อนับ (B-FR-17) — ใช้ view ของส่วน E (#1635) และ index ของส่วน D (#1605) ได้เมื่อเสร็จ
- `listLotReservationClaims` อ่าน `stock_lot_reservation` ทั้งศูนย์ — ยังไม่วัด (claim ถูกลบเมื่อ ledger commit จึงคาดว่าเล็ก)
- Mango index ของ `distribution_log` ตาม `ticket_id` — อยู่ในส่วน A (#1549)
- ทำให้ "รับแล้ว" อัปเดตสด (CR-236 decision log 2026-11-07 ไม่ทำเพราะต้องอ่าน log ทั้งศูนย์) — view นี้ทำให้เป็นไปได้ แต่ไม่เปลี่ยนใน CR นี้

> **ตัดสินแล้ว (2026-12-16):** ใช้ `_sum` ของ `qty_units` (B-FR-4) ไม่ขัด schema.md §2.1 ที่ห้ามพึ่ง `_sum` ของ float/string เพราะ `qty_units` เป็นจำนวนเต็ม และฝั่ง client แปลงกลับด้วย Decimal (B-FR-5) · ทางเลือกที่ไม่เลือก: emit `qty` เป็นสตริงแล้วอ่าน `reduce=false` ได้ 1 แถวต่อ log (2,000+ ต่อสินค้า) ไม่แก้ต้นเหตุของ #1550 · C-FR-33 คงเดิม (ใช้กับ `qty` ของ `stock_ledger`)
>
> ลำดับเลข view manifest: ตาม G-FR-1 (view ของส่วน A, B, C, E เข้าใน bump ครั้งเดียว)

### Acceptance (TDD — เขียนเทสต์ให้ fail ก่อน แล้วจึงเขียนโค้ด)

ลำดับ: เทสต์แต่ละข้อต้อง fail บน `develop` ก่อนแก้โค้ด

1. unit `frontend/src/lib/features/shelters/domain/views.test.ts` (map ผ่าน `emit` mock เดิม)
   - `distribution_log_by_item_recipient emits [item_id, recipient_id] with exact qty units` — `"1"` → 10000, `"12.5"` → 125000, `"0.0001"` → 1, number `3` → 30000
   - `distribution_log_by_item_recipient skips voided logs and other doc types`
   - `distribution_log_by_item_recipient emits a null recipient for an outside recipient`
   - `distribution_log_by_item_recipient emits 0 units for an unparsable qty but still counts the log`
   - `distribution_log_by_item_recipient key and value carry no other document field` — fixture มี `household_id`, `override_reason`, `allergen_conflicts`, `distributed_by`, `notes` (B-SEC-1)
   - ค่าที่คาดของ `SHELTER_VIEW_MANIFEST.version` เป็นเลขใหม่
2. unit `frontend/src/lib/features/distribution/data/food-supplies/item-distributions.test.ts`
   - `getItemDistributionTotals reads one group_level=1 query per item and never _all_docs`
   - `getItemDistributionTotals converts summed units back to qty_str without float drift` — log `0.1` + `0.2` → `"0.3"`
   - `listItemRecipientsAmong sends only item × present-recipient keys in batches of at most 1,000`
   - `listItemRecipientsAmong ignores rows whose count is 0`
   - `item distribution reads send no request when itemIds or recipientIds is empty`
   - `item distribution reads reject instead of returning empty when the view is missing (404)`
3. unit ใน `frontend/src/lib/features/people/data/` (ไฟล์ test ของ adapter ที่เพิ่มเมธอด)
   - `counts in-shelter evacuees from the occupancy view grouped by status`
   - `lists in-shelter evacuee ids from occupancy rows without include_docs`
4. unit `frontend/src/lib/features/sop-ratios/application/shelter-people-queries.test.ts` (ใหม่)
   - `shelter people counts match countShelterPeople on the same fixture`
   - `shelter people counts never call listEvacuees`
5. unit `frontend/src/lib/features/sop-ratios/domain/one-time-demand.test.ts`
   - `buildOneTimeDemandRows gives the same rows from view totals and present recipients as from raw logs` — fixture มี log `voided`, ผู้รับ `outside`, ผู้รับที่ย้ายออก, จิตอาสาที่บันทึกด้วย `user:*`
6. e2e `frontend/e2e/sop-one-time-demand.test.ts` (ใหม่)
   - `one-time demand tab shows received and at-counter figures read from the view` — seed log ของของแจกครั้งเดียว (รวม `voided`, `outside`, ผู้รับที่ย้ายออก) ตัวเลข "รับแล้ว" และ "+N อยู่ที่จุดแจก" ตรงค่าที่คำนวณจาก seed
   - `one-time demand tab downloads no distribution_log or evacuee documents` — ดัก response: ไม่มีคำขอ `_all_docs` ที่คืน `distribution_log:*` และไม่มี body ที่มี `"type":"distribution_log"` หรือ `"type":"evacuee"` (B-SEC-4)
   - `one-time demand tab shows the error alert when the view is missing` — route view เป็น `404` แล้วเห็น alert ไม่เห็น 0 (B-FR-20)
7. staging หลัง deploy: `tent_view.version` = เลขใหม่ทุกศูนย์; เปิดแท็บในศูนย์ staging ที่ใหญ่ที่สุด ตัวเลขเท่ากับก่อนเปลี่ยน และ network ไม่มี `_all_docs` ของ `distribution_log`

### Impact

- `_design/app`: index ใหม่มี 1 แถวต่อ log ที่ไม่ voided ของทุกสินค้า (รวมอาหารรายมื้อ) ~360,000 แถวในศูนย์ใหญ่ เปลี่ยน view ใน design doc เดียวทำให้ทุก view ใน `_design/app` build ใหม่ตอน warm candidate (lifecycle candidate/warm/promote เดิม) หลัง promote อัปเดตแบบ incremental
- ทุก request ที่อ่าน view ใหม่ครั้งแรกหลัง log ใหม่ต้องรอ index อัปเดตส่วนที่เพิ่ม (ปกติเล็ก)
- client: แท็บของแจกครั้งเดียวส่งคำขอ ~1 (ยอดรวม) + ⌈(คนในศูนย์ × สินค้า) ÷ 1,000⌉ (ผู้รับ) + 2 (`occupancy`) แทน `_all_docs` ทั้ง type สองครั้ง; แท็บ Food Sphere อ่าน `occupancy` `group=true` แทนเอกสารผู้พักพิงทั้งศูนย์
- ไม่กระทบ VDU, Mango index, worker, FastAPI, public plane

### Migration

- ไม่ bump `schema_v` ไม่ backfill (view สร้างจากเอกสารเดิม)
- deploy view ก่อนโค้ด: `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `pnpm deploy:shelter-views --promote --write --confirm` บน staging ก่อน production และ central ก่อน edge ถ้าโค้ดขึ้นก่อน แท็บแสดง error (B-FR-20) จนกว่า promote เสร็จ
- ไม่ต้อง `pnpm redeploy:access` (ไม่แตะ VDU / Mango index)

## ส่วน C — หน้าเคลื่อนไหวคลัง (ledger) (#1545): หน้าเคลื่อนไหวคลังอ่าน stock_ledger ตามช่วงวันที่และแบ่งหน้าที่ CouchDB

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "เคลื่อนไหวคลัง" และ "สรุปยอดซื้อเอง" เลิกโหลด `stock_ledger` ทั้งศูนย์ (`useLedger()` → `allByType`) รายการอ่านด้วย `_find` ตามช่วงวันที่ทีละ 50 แถวด้วย `bookmark` การ์ดสรุปและยอดรวมมาจาก reduce view ป้ายเลขอ้างอิงอ่านเฉพาะแถวในหน้า
> - **ทำไม:** ledger เป็น append-only ~60–100 แถว/วัน (~4,000–6,000 แถวใน 60 วัน) และโตไม่หยุด แต่หน้าเริ่มที่ "วันนี้" ป้ายเลขอ้างอิงของทั้ง ledger ยังส่งชื่อผู้บริจาคทุกคนมาที่เบราว์เซอร์
> - **dev ต้อง build:** Mango index `(type, occurred_at, _id)`, view `stock_ledger_movements` (`_count`), เมธอดอ่านหน้า/นับใน repository, แท็บเคลื่อนไหวอ่านแบบแบ่งหน้า, สรุปซื้อเองอ่านเฉพาะสินค้าที่มีล็อตซื้อเอง
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` เพิ่ม index 1 ตัว และ view 1 ตัว (§7) URL state ของแท็บ (`ledger-url-state.ts`) คงเดิม

### ปัญหาที่พบ

- แท็บ "เคลื่อนไหวคลัง" (`ledger-movements.svelte`) เรียก `useLedger()` → `allByType('stock_ledger')` โหลด ledger ทั้งศูนย์ทุกครั้งที่เปิดแท็บ แล้วกรองช่วงวัน ประเภท คำค้น และแบ่งหน้าใน browser แม้ช่วงเริ่มต้นคือ "วันนี้"
- `useLedgerRefLabels` อ่านเอกสารต้นทางของ `ref_id` ทุกแถวใน ledger เพื่อทำป้ายเลขอ้างอิง ซึ่งรวมชื่อผู้บริจาค
- แท็บ "สรุปยอดซื้อเอง" ใช้ ledger ทั้งศูนย์ชุดเดียวกัน

### ทำไมต้องแก้

- **โตไม่หยุด:** ledger เป็น append-only ~60–100 แถว/วัน (~4,000–6,000 แถวใน 60 วัน) ไม่มีวันลด หน้าที่ส่วนใหญ่ดูแค่ "วันนี้" จึงช้าลงทุกวันที่ศูนย์เปิด
- **ข้อมูลส่วนบุคคลออกจาก DB เกินจำเป็น:** ชื่อผู้บริจาคของทุกใบในประวัติถูกส่งมาที่เครื่อง ทั้งที่หน้าแสดงทีละ 50 แถว

### Requirements

#### Index และ view

| ID   | ข้อกำหนด |
| ---- | -------- |
| C-FR-1 | เพิ่ม Mango index `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` ใน `shelter-access-design.ts`: `fields: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `ddoc` = `name` = `stock-ledger-by-occurred-at`, `type: 'json'` (รูปแบบเดียวกับ `DONATION_RECEIVED_MANGO_INDEX`) |
| C-FR-2 | index C-FR-1 มีแค่ `type`, `occurred_at`, `_id` ตัวกรองประเภท เหตุผลปรับยอด และคำค้น เป็นเงื่อนไขใน selector เท่านั้น ไม่อยู่ใน index (เหตุผลใน "เหตุผลที่เลือกแนวทางนี้") |
| C-FR-3 | เพิ่ม view `stock_ledger_movements` ใน `_design/app` (bump manifest ตาม G-FR-1) ใช้เฉพาะเอกสาร `type = stock_ledger` ที่ `occurred_at` parse ได้ value = `null`, reduce `_count` |
| C-FR-4 | `day` ของแถว = `YYYY-MM-DD` ของ `occurred_at` หลังบวก +07:00 (วิธีเดียวกับ `registrations_by_date_status` / `station_logs_by_station`) |
| C-FR-5 | `group` ของแถวต้องตรงกับ `toLedgerRow().group`: `self_purchased` เมื่อ `lot.self_purchased = true` และ `reason = adjust` และ `adjust_reason = found` และ `qty` ไม่ขึ้นต้นด้วย `-` ไม่งั้นตาม `LEDGER_GROUP_BY_REASON` (`reason` นอก enum ไม่ emit) |
| C-FR-6 | แต่ละเอกสาร emit key ตามตารางด้านล่าง key ห้ามมีค่าอื่นจากเอกสาร (ไม่มี `note`, `lot.note`, `lot.storage_zone`, `created_by`, `qty`) |

| key | emit เมื่อ | ใช้ทำอะไร |
| --- | --- | --- |
| `[group, '', day]` | ทุกแถว | ตัวเลขบนการ์ด 5 ใบ, ยอดรวมของตัวกรองประเภท |
| `['out', 'requisition', day]` | `reason = requisition` | hint "ครัวกลาง n" |
| `['adjust', 'written_off', day]` | `group = adjust` และ `qty` ขึ้นต้นด้วย `-` | hint "ตัดออก n" |
| `['adjust', 'reason:' + r, day]` | `group = adjust`; `r` = `adjust_reason` ถ้าอยู่ใน `adjustReasonSchema` ไม่งั้น `other` (ตรงกับ `resolveAdjustReason`) | ยอดรวมเมื่อเลือกเหตุผลปรับยอด |
| `['transfer', reason, day]` | `reason` ∈ `transfer_out`, `transfer_in` | hint "ส่งออก n · รับเข้า n" |
| `['in', 'donation_source', day, ref_id]` | `reason = donation` และมี `ref_id` | hint "จาก n ใบบริจาค" (นับ `ref_id` ไม่ซ้ำ) |
| `['self_purchased', 'item', item_id]` | `group = self_purchased` | รายการสินค้าที่มีล็อตซื้อเอง (C-FR-30) |

#### อ่านรายการตามช่วงวันที่

| ID    | ข้อกำหนด |
| ----- | -------- |
| C-FR-10 | แท็บเคลื่อนไหวคลังห้ามเรียก `useLedger()` / `listLedger()` / `allByType('stock_ledger')` |
| C-FR-11 | ช่วงวันที่ยังมาจาก `resolveDayRange(parseLedgerParams(...))` ตามเดิม แปลงเป็นเงื่อนไข `occurred_at` แบบวันของกรุงเทพ: `$gte` = `from`T00:00:00+07:00 และ `$lt` = วันถัดจาก `to` T00:00:00+07:00 (ทั้งสองแปลงเป็น ISO UTC `…Z` ก่อนส่ง) ด้านที่เป็น `null` ไม่ใส่ ช่วง "ทั้งหมด" ใช้ `occurred_at: { $gt: null }` |
| C-FR-12 | ทุกคำขอรายการใช้ selector `type: 'stock_ledger'` + เงื่อนไข C-FR-11 + เงื่อนไขตัวกรอง (C-FR-14–C-FR-16), `sort: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `use_index: 'stock-ledger-by-occurred-at'`, `limit: 50` (`LEDGER_PAGE_SIZE`) ห้ามใช้ `skip` |
| C-FR-13 | ลำดับ = `occurred_at` ใหม่ → เก่า แล้ว `_id` มาก → น้อย (เท่ากับ `buildLedgerRows` ปัจจุบัน) |
| C-FR-14 | ตัวกรองประเภท → `reason`: `in` = `$in [receive, donation, distribution_return]` · `out` = `$in [distribute, requisition]` · `transfer` = `$in [transfer_out, transfer_in]` · `self_purchased` = เงื่อนไขซื้อเองของ C-FR-5 · `adjust` = `reason: 'adjust'` และ `$nor` เงื่อนไขซื้อเองของ C-FR-5 |
| C-FR-15 | เหตุผลปรับยอด (มีผลเฉพาะ `type = adjust` ตาม `parseLedgerParams`): ค่าอื่นนอกจาก `other` → `adjust_reason: <ค่า>` · `other` → `$or: [{ adjust_reason: { $exists: false } }, { adjust_reason: { $nin: <enum ที่ไม่ใช่ other> } }]` |
| C-FR-16 | คำค้น `q`: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษ regex ทุกตัว ใส่เป็น `(?i)<escaped>` แล้วสร้าง `$or` ของ: `ref_id`, `lot.lot_no`, `lot.note`, `lot.storage_zone`, `note`, `created_by` ด้วย `$regex` · `item_id $in` สินค้าที่ชื่อ (จาก `useSupplyItems` + `useItemMasters` ที่หน้าโหลดอยู่แล้ว) มีคำค้น · `lot.storage_point_id $in` จุดเก็บที่ชื่อมีคำค้น · `reason: 'adjust'` ร่วมกับเหตุผลปรับยอดที่ป้ายภาษาไทย (`ADJUST_REASON_LABELS`) มีคำค้น · `ref_id $regex ^<prefix>:` ของชนิดเอกสารที่ป้าย (`REF_KIND_LABELS`) มีคำค้น ไม่ส่ง regex ที่ผู้ใช้พิมพ์ตรง ๆ |
| C-FR-16a | ชื่อผู้บริจาค: normalize คำค้นด้วย `normalizeDonorNameKey` แล้วอ่าน view `donation_received_by_name` แบบเดียวกับการค้นใบที่รับแล้ว (`received-search.ts`, CR-214): `startkey=[q, {}]`, `endkey=[q]`, `descending=true`, `limit=50` (ตรงทั้งชื่อหรือทั้งคำ ไม่ใช่ substring) ได้ `_id` ใบบริจาค แล้วเพิ่ม `ref_id $in` ของ `_id` เหล่านั้นเข้า `$or` ของ C-FR-16 · ไม่พบชื่อ = ไม่เพิ่มเงื่อนไข · อ่านเฉพาะ key และ `_id` ของ view ไม่อ่านเอกสาร `donation` |
| C-FR-17 | หน้าถัดไปใช้ `bookmark` ของหน้าก่อนหน้า (เก็บใน query cache) หน้าที่ยังไม่มี bookmark (เปิดจากลิงก์ `?lpage=n`, reload, กดเลขหน้าข้ามไป): ส่งคำขอเดียว selector/sort/`use_index` เดียวกัน `fields: ['_id']`, `limit: (n − 1) × 50` เพื่อเอา bookmark แล้วจึงอ่านหน้า n |
| C-FR-18 | ถ้าคำขอ C-FR-17 คืน `_id` น้อยกว่า `(n − 1) × 50` (หน้าเกินหน้าสุดท้าย) แสดงหน้าสุดท้ายแทนหน้าว่าง (`clampPage` เดิม) เปลี่ยนตัวกรองแล้วกลับหน้า 1 (`updateUrl` เดิม) |
| C-FR-19 | ไม่มีแถวในหน้าแรก: อ่าน `_find` `{ type: 'stock_ledger', occurred_at: { $gt: null } }` `limit: 1`, `fields: ['_id']` เพื่อเลือกข้อความ "ยังไม่มีรายการเคลื่อนไหวคลังในระบบ" หรือ "ไม่พบรายการตามตัวกรองที่เลือก" แบบเดิม |
| C-FR-20 | query key ทุกตัวของ CR นี้อยู่ใต้ `operationsKeys.ledger()` เพื่อให้ invalidation เดิม (`startOperationsLiveQuery`, mutation ที่ invalidate `operationsKeys.all`) ครอบคลุม |
| C-FR-21 | `ledger-url-state.ts` ไม่เปลี่ยน: key (`range`, `from`, `to`, `type`, `lreason`, `lq`, `lpage`), ค่า default (`today`), `LEDGER_PAGE_SIZE = 50` และ `resolveDayRange` คงเดิม |

#### ตัวเลขบนการ์ดและยอดรวม

| ID    | ข้อกำหนด |
| ----- | -------- |
| C-FR-22 | การ์ดสรุป 5 ใบและ hint อ่านจาก view C-FR-3 ในคำขอเดียว `POST …/_design/app/_view/stock_ledger_movements/queries`: หนึ่ง query ต่อ key prefix (`[group, '']` ×5, `['out','requisition']`, `['adjust','written_off']`, `['adjust','reason:*']` ×7, `['transfer', …]` ×2) ด้วย `startkey [..., from]` / `endkey [..., to]` (`reduce=true`) และ `['in','donation_source']` ด้วย `group_level=4` แล้วนับ `ref_id` ไม่ซ้ำฝั่งเบราว์เซอร์ ช่วงที่เปิดด้านใดใช้ `startkey [...]` / `endkey [..., {}]` |
| C-FR-23 | ตัวเลข "จาก N รายการ": ไม่มีคำค้น → `type = all` ใช้ผลรวม `[group, '']` 5 ตัว, `type = g` ใช้ `[g, '']`, `type = adjust` + เหตุผล `r` ใช้ `['adjust','reason:r']` |
| C-FR-24 | มีคำค้น: "จาก N รายการ" นับจากคำขอแยกที่ใช้ selector เดียวกับ C-FR-12 (รวมคำค้น) `fields: ['_id']`, `limit: 1000` วนด้วย `bookmark` จนหน้าสั้นกว่า 1000 แล้วนับ `_id` · ยิงเมื่อคำค้นเปลี่ยนเท่านั้น (ไม่ยิงตอนเปลี่ยนหน้า) และอยู่ใต้ query key ของ C-FR-20 · ระหว่างนับแสดง "แสดง a–b" และปุ่มก่อนหน้า/ถัดไป (ถัดไปใช้ได้เมื่อหน้าปัจจุบันมีครบ 50 แถว) |
| C-FR-25 | `_design/app` ไม่มี view นี้หรือ `tent_view.version` ไม่ตรง manifest: การ์ดแสดง "—" ไม่แสดง 0 (CR-056 §11 ข้อ 6) footer ไม่แสดง "จาก N" และแจ้ง toast ครั้งเดียวว่าข้อมูลสรุปยังไม่พร้อม รายการ (C-FR-12) ยังใช้ได้ |

#### ป้ายเลขอ้างอิงและส่งออก

| ID    | ข้อกำหนด |
| ----- | -------- |
| C-FR-26 | `useLedgerRefLabels` รับ `ref_id` ของแถวในหน้าปัจจุบันเท่านั้น (ไม่เกิน 50) cache ป้ายเดิมของ `resolveLedgerRefLabels` ใช้ต่อ |
| C-FR-27 | ปุ่มส่งออก CSV อ่านทุกแถวของตัวกรองปัจจุบันตอนกดเท่านั้น: วน `_find` selector/sort C-FR-12 ทีละ 200 แถวด้วย `bookmark` จนหน้าสั้นกว่า 200 หรือ bookmark ไม่ขยับ แล้ว resolve ป้ายเลขอ้างอิงของแถวที่ส่งออก ผลไม่เก็บใน query cache ปุ่มถูก disable ระหว่างอ่าน รูปแบบ CSV (`ledgerToCsv`, ชื่อไฟล์) เท่าเดิม |

#### สรุปยอดซื้อเอง

| ID    | ข้อกำหนด |
| ----- | -------- |
| C-FR-30 | อ่านข้อมูลเมื่อเปิด accordion "สรุปยอดซื้อเอง" เท่านั้น (accordion ปิดอยู่ = ไม่มีคำขอ) |
| C-FR-31 | รายการสินค้าที่มีล็อตซื้อเอง: view C-FR-3 `startkey ['self_purchased','item']`, `endkey ['self_purchased','item',{}]`, `group_level=3` |
| C-FR-32 | ประวัติของสินค้าเหล่านั้นอ่านด้วย `listLedgerByItems(itemIds)` เดิม (index `ledger-type-itemid-idx`, bookmark ทีละ 1000) แล้วคำนวณด้วย `summarizeSelfPurchased(histories, range)` เดิม ไม่แก้สูตร |
| C-FR-33 | ห้ามใช้ `_sum` ของ CouchDB กับ `qty` (schema.md §2.1: ยอดคำนวณด้วย Decimal ฝั่ง client) |
| C-FR-34 | เปลี่ยนช่วงวันที่ของสรุปซื้อเองไม่อ่าน DB ใหม่ (กรองช่วงจากประวัติที่อ่านแล้ว) |

#### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด |
| ----- | -------- |
| C-SEC-1 | เปิดแท็บเคลื่อนไหวคลังแล้ว เบราว์เซอร์อ่านเอกสาร `stock_ledger` เฉพาะแถวในหน้า และอ่านเอกสารต้นทาง (`donation` ที่มีชื่อผู้บริจาค, `requisition_ticket`, `meal_service`, `stock_transfer`) เฉพาะ `ref_id` ของแถวในหน้า ตรวจด้วย e2e ที่ดัก network |
| C-SEC-2 | view C-FR-3 ไม่เก็บข้อความอิสระหรือชื่อบุคคล key มีแค่รหัสกลุ่ม วันที่ `ref_id` (`_id` ของเอกสาร) และ `item_id` (C-FR-6) |
| C-SEC-3 | สิทธิ์อ่าน index และ view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members) ไม่เพิ่ม endpoint/BFF ไม่ใช้ admin credential ฝั่ง client |
| C-SEC-4 | คำค้นผ่าน C-FR-16 เท่านั้น (escape + จำกัดความยาว) กัน regex injection / ReDoS |
| C-SEC-5 | ไม่เก็บแถว ledger ผลค้นหา หรือ bookmark ใน `localStorage`/`sessionStorage` cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น CSV ยังกัน formula injection ด้วย `csvCell` เดิม |

### เหตุผลที่เลือกแนวทางนี้

- #1545 (sub-issue ของ #1502): `ledger-movements.svelte` โหลด `stock_ledger` ทั้งศูนย์ทุกครั้งที่เปิดแท็บ แล้วกรองช่วงวัน/ประเภท/คำค้นและแบ่งหน้าในเบราว์เซอร์ แม้ช่วงเริ่มต้นคือ "วันนี้" `useLedgerRefLabels` ยังอ่านเอกสารต้นทางของ `ref_id` ทุกแถว ซึ่งรวมชื่อผู้บริจาค ผลวัด 2026-12-09: ศูนย์ 2,000 คน เปิด 60 วัน ~4,000–6,000 แถว และโตไม่หยุด
- **index มีแค่ `(type, occurred_at, _id)`:**
  - ช่วงวันที่มีทุกคำขอ (default "วันนี้") และเป็นตัวจำกัดจำนวนแถวที่ CouchDB ต้องไล่ ตัวกรองอื่นไล่เฉพาะแถวในช่วงนั้น
  - ตัวกรองประเภทแปลงเป็น `reason $in` หลายค่า และ `self_purchased`/`adjust` ต้องดู `lot.self_purchased` + `adjust_reason` + `qty` Mango ใช้ `$in` หรือ `$nor` ไล่ index ไม่ได้ ใส่ `reason` ไว้หน้า `occurred_at` จึงไม่ช่วย และจะทำให้ sort ตามเวลาไม่ได้
  - คำค้นเป็น `$regex` ข้ามหลาย field ใส่ใน index ไม่ได้
  - หน้านี้ไม่มีตัวกรองสินค้าหรือจุดเก็บแยก (สินค้าและจุดเก็บค้นผ่านคำค้น C-FR-16) index `(type, item_id)` เดิมจึงไม่เกี่ยว
  - `_id` เป็นตัวตัดสินลำดับเมื่อ `occurred_at` เท่ากัน (เบิกหลายล็อตเขียนเวลาเดียวกัน) ให้ bookmark เดินต่อได้ไม่ซ้ำไม่ข้าม
- **reduce view สำหรับการ์ดและยอดรวม:** การ์ด 5 ใบและ "จาก N รายการ" แสดงยอดของทั้งช่วงที่เลือก รวมช่วง "ทั้งหมด" Mango นับไม่ได้ การนับจากแถวที่โหลดคือการโหลดทั้งช่วง view `_count` ตอบเป็นตัวเลขโดยไม่ส่งเอกสาร hint "จาก n ใบบริจาค" นับไม่ซ้ำ จึงอ่านเป็นแถว `(day, ref_id)` ซึ่งมีไม่เกินจำนวนใบบริจาคในช่วง
- **สรุปซื้อเองไม่ใช้ reduce:** ตัวเลขเป็นจำนวนสินค้า (`qty_str` ทศนิยม) และยอดคงเหลือต้อง replay รายล็อต `_sum` ของ float ผิดกฎ §2.1 `summarizeSelfPurchased` คำนวณต่อสินค้า ประวัติของสินค้าที่มีล็อตซื้อเองจึงให้ผลเท่ากับ ledger ทั้งศูนย์ ไม่ต้องเพิ่ม index ใหม่
- **วันตามเวลากรุงเทพ:** view ตัดวันที่ด้วย +07:00 แบบ view เดิม และ `occurred_at` ทุกแถวเป็น ISO UTC `Z` (Zod `datetime()`) เทียบเป็น string ได้
- **ไม่ใช้ `skip`:** `skip` ให้ CouchDB อ่านแล้วทิ้งทุกครั้งที่เปลี่ยนหน้า bookmark เดินต่อจากตำแหน่งเดิม การกระโดดข้ามหน้า (C-FR-17) อ่านแค่ `_id` จึงไม่ส่งเนื้อเอกสาร

### พฤติกรรมที่เปลี่ยน

- **คำค้นไม่ตรงข้อความป้ายของเอกสารต้นทาง:** วันนี้คำค้นตรงกับป้ายที่ resolve แล้ว เช่น "ผู้บริจาค <ชื่อ>", "ตั๋วเบิก <เลข>", "ใบรับจากครัว RCV-…", "โอนย้าย SH001 → SH002" หลังเปลี่ยนค้นได้: ชนิดเอกสาร (`ใบบริจาค` ฯลฯ), `ref_id` และชื่อผู้บริจาค (C-FR-16a ตามกติกา normalize ของ `donation_received_by_name` ไม่ใช่ substring ของป้าย) · เลขตั๋วเบิก, `RCV-…` และ "SH001 → SH002" ค้นไม่ได้แล้ว
- **ค้นหาแล้วยอดรวมมาทีหลัง:** "จาก N" แสดงหลังคำขอนับของ C-FR-24 จบ คำค้นกว้างที่ตรงหลายพันแถวใช้หลายคำขอ
- **กระโดดไปหน้าไกล:** หน้าที่ n เปิดตรงจะส่ง 2 คำขอ (C-FR-17) เปลี่ยนหน้าทีละหน้าส่ง 1 คำขอ ตัวเลขหน้าและ URL `lpage` เท่าเดิม
- **แถวใหม่ระหว่างดู:** แถวที่เพิ่งบันทึกขึ้นหน้า 1 หลัง invalidate หน้าที่ดูอยู่อาจเลื่อนไป 1 แถว (bookmark อิงตำแหน่ง)
- **ขอบวัน:** วันของช่วงใช้เวลากรุงเทพ (C-FR-11) วันนี้แถวถูกจัดวันตามเวลาเครื่อง ต่างกันเฉพาะเครื่องที่ไม่ได้ตั้งเขต Asia/Bangkok
- **สรุปซื้อเอง:** อ่านเมื่อเปิด accordion ตัวเลขเท่าเดิม

### นอก CR นี้

ผู้เรียก `useLedger()` ที่ยังโหลด ledger ทั้งศูนย์: `stock-table.svelte`, ฟอร์มเบิก/ปรับยอด/ตรวจนับ/รวมสินค้า, `PhysicalLotPicker.svelte`, `ticket-detail.svelte`, `food-sphere-stock-tab.svelte` และ `listLedgerByItem` (`item-history.svelte`) ซึ่งโหลดทั้ง ledger แล้วกรองตาม item ใน repository จะเสนอแยกตาม #1502 ถ้าเปิดแท็บสต็อกในหน้าเดียวกัน ledger ทั้งศูนย์ยังถูกโหลดโดยแท็บนั้น

### Acceptance (TDD — เขียนเทสต์ให้ fail ก่อน แล้วจึง implement)

ลำดับ: 1 → 2 → 3 ต้อง fail บนโค้ดปัจจุบันก่อนแก้

1. **unit `operations/domain/ledger-query.test.ts` (ใหม่):**
   - `ledgerDayBounds`: `today` 2026-12-09 → `$gte 2026-12-08T17:00:00.000Z`, `$lt 2026-12-09T17:00:00.000Z` · ช่วงเปิดด้านเดียว · `all` → `$gt: null`
   - `ledgerSelector`: ทุกค่าของ `type` × `reason` ได้ selector ตาม C-FR-14/C-FR-15 · ไม่มี key `skip` ในคำขอ
   - `ledgerSearchClause`: escape อักขระพิเศษ regex ทุกตัว · ตัดที่ 100 ตัวอักษร · คำค้นตรงชื่อสินค้า → `item_id $in` · ตรงชื่อจุดเก็บ → `lot.storage_point_id $in` · "หมดอายุ" → `adjust_reason $in ['expired']` · "ใบบริจาค" → `ref_id $regex ^donation:`
2. **unit `shelters/domain/views.test.ts`** เพิ่ม `stock_ledger_movements`: emit ครบตามตาราง C-FR-6 ทุกกลุ่ม · แถวซื้อเองได้ `self_purchased` ไม่ใช่ `adjust` · แถว adjust ที่ไม่มี `adjust_reason` ได้ `reason:other` · `occurred_at` 16:59:59Z กับ 17:00:00Z ตกคนละวัน · เอกสารที่ไม่ใช่ ledger หรือ `occurred_at` เสียไม่ emit · ไม่มี `note`/`lot.note`/`created_by`/`qty` ใน key หรือ value · **parity:** `group` จาก map เท่ากับ `toLedgerRow().group` ทุก fixture · manifest version เพิ่มตาม G-FR-1
3. **unit `operations/ui/ledger/ledger-counts.test.ts` (ใหม่):** การ์ดที่สร้างจากแถว view เท่ากับ `summarizeRows(filterByRange(...))` บน fixture เดียวกัน (รวมใบบริจาคเดียวที่รับสองวันนับ 1) · view ไม่พร้อม → การ์ด "—" ไม่ใช่ 0 (C-FR-25)
4. **unit `operations/domain/self-purchased.test.ts`:** `summarizeSelfPurchased(ledger ทั้งหมด, r)` เท่ากับ `summarizeSelfPurchased(ประวัติของสินค้าที่มีแถวซื้อเอง, r)`
5. **unit `operations/data/operations.remote.test.ts`:** `listLedgerPage` ส่ง `_find` ตาม C-FR-12 พร้อม `bookmark` ที่ได้รับ · `ledgerBookmarkAt(n)` ส่ง `fields: ['_id']`, `limit: (n − 1) × 50` · `countLedgerMovements` ส่ง `POST …/queries` ครั้งเดียว · ไม่มีคำขอใดมี `skip`
6. **unit `operations/application/use-ledger-ref-labels.test.ts`:** ref ids ที่ส่งไปอ่านเป็นของแถวในหน้าเท่านั้น
7. **unit `server/shelter-access-design.test.ts`:** นิยาม `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` ตาม C-FR-1 และอยู่ในรายการตรวจชื่อ index ไม่ซ้ำ · `provisioner.test.ts`: มี step deploy index นี้
8. **integration `operations/data/operations.remote.integration.test.ts` (CouchDB จริง):** seed 120 แถวหลายกลุ่มหลายวัน · ทุกชุดตัวกรอง (ช่วง × ประเภท × เหตุผล × คำค้นไทย) ได้แถวและลำดับเท่ากับ `filterLedger(buildLedgerRows(...))` · เดินทุกหน้าด้วย bookmark ไม่ซ้ำไม่ขาด · `_explain` ใช้ `stock-ledger-by-occurred-at`
9. **e2e `e2e/stock-ledger-movements-paging.test.ts` (ใหม่):**
   - เปิดแท็บเคลื่อนไหว: ไม่มีคำขอ `_all_docs` ช่วง `stock_ledger:` และไม่มี `_find` ที่ไม่มี `occurred_at` · อ่านเอกสาร `donation:*` เฉพาะ `ref_id` ในหน้า (C-SEC-1)
   - seed วันนี้ > 50 แถว: หน้า 2 ส่ง `_find` พร้อม `bookmark` · reload `?lpage=2` ได้แถวชุดเดิม · "จาก N" ถูก
   - ช่วง "ทั้งหมด": ตัวเลขการ์ดเท่ากับจำนวนที่ seed
   - accordion สรุปซื้อเองปิด: ไม่มีคำขอของสรุป · เปิดแล้วตัวเลขเท่ากับก่อนเปลี่ยน
10. เทสต์เดิมต้องผ่านโดยไม่แก้ assertion: `ledger-view.test.ts`, `ledger-url-state.test.ts`, `e2e/stock-ledger-refs.test.ts`, `e2e/stock-self-purchased.test.ts`
11. deploy แล้วทุกศูนย์มี index `stock-ledger-by-occurred-at` และ `tent_view.version` = เลข manifest ใหม่

### Impact

| ไฟล์ | เปลี่ยน |
| --- | --- |
| `frontend/src/lib/server/shelter-access-design.ts` (+ test) | เพิ่ม `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` |
| `frontend/src/lib/server/shelters.admin.ts` | re-export + deploy index ร่วมกับ `deployTransferLedgerMangoIndexes` |
| `frontend/src/lib/features/shelters/server/provisioner.ts` (+ test) | ศูนย์ใหม่ได้ index ตอน provisioning |
| `frontend/scripts/redeploy-access.ts` | ศูนย์เดิมได้ index ผ่าน `pnpm redeploy:access` |
| `frontend/src/lib/features/shelters/domain/views.ts`, `view-manifest.ts` (+ test) | view `stock_ledger_movements`, bump manifest ตาม G-FR-1 |
| `frontend/src/lib/features/operations/domain/ledger-query.ts` (ใหม่, + test) | selector, ขอบวัน, คำค้น (pure) |
| `frontend/src/lib/features/operations/data/operations.repository.ts`, `operations.remote.ts` (+ test, integration test) | `listLedgerPage`, `ledgerBookmarkAt`, `countLedgerMovements`, `listSelfPurchasedItemIds`, `listLedgerForExport` |
| `frontend/src/lib/features/operations/application/queries.ts` | `useLedgerPage`, `useLedgerMovementCounts`, `useSelfPurchasedSummary` ใต้ `operationsKeys.ledger()` |
| `frontend/src/lib/features/operations/ui/ledger/ledger-movements.svelte` | เลิก `useLedger`, อ่านหน้า/นับ/ป้ายเฉพาะหน้า |
| `frontend/src/lib/features/operations/ui/ledger/self-purchased-summary.svelte` | รับข้อมูลจาก `useSelfPurchasedSummary` อ่านเมื่อเปิด accordion |
| `frontend/src/lib/features/operations/ui/ledger/ledger-filters.svelte` | footer/ปุ่มส่งออกตาม C-FR-24/C-FR-27 (ถ้าจำเป็น) |
| `frontend/e2e/stock-ledger-movements-paging.test.ts` (ใหม่) | e2e ตาม Acceptance 9 |

- CouchDB สร้าง index Mango ใหม่และ index ของ `_design/app` ครั้งแรกตอน deploy ศูนย์ที่มี ledger มากใช้เวลา build ตอน warm (view lifecycle candidate/warm/promote เดิม)
- สรุปซื้อเองยังอ่านประวัติทั้งหมดของสินค้าที่เคยมีล็อตซื้อเอง (เช่นข้าวสารทั้งประวัติ) ถ้ายังช้าจะเสนอแยก
- ไม่กระทบ worker, FastAPI, public plane, `validate_doc_update`

### Migration

- ไม่ bump `schema_v` ไม่แก้เอกสารเดิม
- deploy (staging ก่อน production, central ก่อน edge) **ก่อน** โค้ดหน้าใหม่ขึ้น:
  1. `pnpm redeploy:access --write --confirm` (Mango index)
  2. `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view)
- ถ้าโค้ดขึ้นก่อน index: `_find` ที่มี `sort` ตอบ error รายการแสดงข้อความผิดพลาด ถ้าโค้ดขึ้นก่อน view: การ์ดแสดง "—" (C-FR-25)
- เลข manifest: view C-FR-3 เข้าใน bump ครั้งเดียวกับ view ของส่วน A, B, E ตาม G-FR-1 (develop ตอนร่างคือ v9)

## ส่วน D — หน้าจิตอาสา: ผู้สมัคร ตารางกะ กระดานงาน (Mango index) (#1534, #1605): Mango index ของงานอาสาสำหรับการอ่านแบบกรองจาก DB

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เพิ่ม Mango index 5 ตัว (`volunteer-*`) ใน DB `shelter_*` สำหรับ `shift_assignment` และ `job_application`
> - **ทำไม:** งาน #1605 (โค้ดอยู่ใน PR #1520 ยังไม่ merge) จะเปลี่ยนหน้าจิตอาสาหลังบ้านจากโหลดเอกสารทั้งชนิดมากรองใน browser เป็น `_find` ที่กรองใน CouchDB และ #1534 จะแบ่งหน้าจาก DB `_find` ที่ไม่มี index รองรับจะอ่านเอกสารทั้ง DB
> - **dev ต้องทำ:** ประกาศ index ใน `shelter-access-design.ts` ให้ทุกเส้นทาง deploy (`provisioner.ts`, `redeploy-access.ts`, seed) สร้าง, warm-up ใน `redeploy-access.ts`, รันบน staging/production **ก่อน** โค้ดที่ใช้ index ขึ้น
> - **กระทบ schema/scope:** แก้รายการ index ใน `docs/data/schema.md` §2.9, §2.18, §7 เท่านั้น ไม่มี field ใหม่ ไม่ bump `schema_v`

### ปัญหาที่พบ

- หน้าจิตอาสาหลังบ้าน (ตัวเลขบนหัว hub, ตารางกะรายวัน, หน้าเช็คอิน, แท็บผู้สมัคร, กระดานงาน) บน develop ยังเรียก `allByType('shift_assignment')` / `allByType('job_application')` แล้วกรองใน browser ทุกครั้งที่เปิดหน้า
- งาน #1605 (PR #1520 ยังไม่ merge) จะเปลี่ยนเป็น `_find` ที่กรองใน CouchDB แต่ยังไม่มี index ที่ตรงกับ selector CouchDB จะอ่านเอกสารทั้ง DB แล้วตอบสำเร็จพร้อม `warning` เท่านั้น ไม่ error ปัญหาจึงไม่โผล่ให้เห็นในหน้าจอ
- บรรทัด `**Index:**` ใน `schema.md` §2.9, §2.18 และแถว §7 ไม่ตรงกับ index ที่โค้ดใช้
- `volunteer.repository.ts` บน develop มี `VOLUNTEER_MANGO_INDEXES` ชุดเก่า 13 ตัว ที่ไม่มีไฟล์ไหน import และไม่เคย deploy ถ้าประกาศชุดใหม่ใน `shelter-access-design.ts` โดยไม่ลบ จะมี constant ชื่อเดียวกัน 2 ที่ (PR #1520 ตอนนี้มีทั้งสองชุด)

### ทำไมต้องแก้

- **กรองใน DB แล้วยังไม่เร็วขึ้น:** ไม่มี index `_find` ก็ยังไล่ทุกเอกสาร และ #1534 (แบ่งหน้าแท็บผู้สมัครจาก DB) ทำไม่ได้จนกว่าจะมี index
- **โตตามอายุศูนย์:** `shift_assignment` เพิ่มตามจำนวนอาสา × กะ × วัน ตารางกะซึ่งเปิดบ่อยที่สุดจะช้าลงเรื่อย ๆ
- **ต้อง deploy ก่อนโค้ด:** ถ้าโค้ดที่ใช้ `_find` ขึ้นก่อน index production จะอ่านทั้ง DB เงียบ ๆ โดยไม่มีใครรู้

### Requirements

| ID    | ข้อกำหนด                                                                                                                                                                                                                                                                                                                            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-FR-1  | DB `shelter_*` ทุกใบต้องมี index ทั้ง 5 ตัวในตาราง Change (ศูนย์ External ได้จาก `redeploy-access.ts` ตาม D-FR-2)                                                                                                                                                                                                                     |
| D-FR-2  | ศูนย์ที่สร้างใหม่ต้องได้ index ครบตั้งแต่ provisioning (`provisioner.ts` เรียก `deployVolunteerMangoIndexes` ใน `shelters.admin.ts`) และ seed (`registry-shelters.ts`) ยกเว้นศูนย์ External ที่ `provisioner.ts` สร้างเป็น DB เปล่าตาม CR-252 FR-11 ไม่มี index ตอนสร้าง `redeploy-access.ts` จะสร้างให้ภายหลังเหมือน index ชุดอื่น |
| D-FR-3  | ศูนย์ที่มีอยู่แล้วต้องได้ index ครบเมื่อรัน `redeploy-access.ts` การรันซ้ำต้องไม่ error (`POST /_index` ตอบ `exists`)                                                                                                                                                                                                               |
| D-FR-4  | ทุก index ต้องมี warm-up selector ใน `VOLUNTEER_MANGO_WARMUP_SELECTORS` และ `redeploy-access.ts` ต้อง warm-up ครบทุกตัวหลังสร้าง (ลูป `warmUpVolunteerMangoIndexes` แบบเดียวกับ `warmUpKioskLookupMangoIndexes` ของ CR-229)                                                                                                         |
| D-FR-4a | `provisioner.ts` (ผ่าน `deployVolunteerMangoIndexes` ใน `shelters.admin.ts`) และ `registry-shelters.ts` ไม่ต้อง warm-up หลังสร้าง เพราะ DB ที่เพิ่งสร้างยังว่าง (ตรงกับ CR-229 ที่ warm-up เฉพาะ `redeploy-access.ts`)                                                                                                              |
| D-FR-5  | ชื่อ index ต้องขึ้นต้นด้วย `volunteer-` ไม่ชนกับชื่อ index เดิม                                                                                                                                                                                                                                                                     |
| D-FR-6  | ไม่ลบหรือเปลี่ยน index เดิมของ DB และไม่สร้าง index ที่ fields ซ้ำกับ index เดิม                                                                                                                                                                                                                                                    |
| D-FR-7  | ทุก index ต้องระบุ `ddoc` เอง ใช้ 1 ddoc ต่อ 1 index และตั้งชื่อเดียวกับ `name` เพื่อให้ rollback ระบุเป้าหมายได้                                                                                                                                                                                                                   |
| D-FR-8  | ทุก query ในตาราง "Query ที่ต้องใช้ index" ต้องได้ index ที่ไม่ใช่ `_all_docs` เมื่อตรวจด้วย `_explain`                                                                                                                                                                                                                             |
| D-FR-9  | ลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่าใน `frontend/src/lib/features/volunteers/data/volunteer.repository.ts` พร้อมคอมเมนต์หัวที่อธิบายชุดนั้น ใน PR เดียวกับที่ประกาศชุดใหม่ใน `shelter-access-design.ts` หลัง merge ต้องมี `VOLUNTEER_MANGO_INDEXES` ที่เดียว index ชุดเก่าไม่เคย deploy จึงไม่ต้องลบอะไรใน DB (D-FR-6 ไม่เกี่ยว) ตัวที่ไม่ย้ายมาชุดใหม่ดูตาราง "index ชุดเก่าใน `volunteer.repository.ts`" |

### เหตุผลที่เลือกแนวทางนี้

หน้าจิตอาสาหลังบ้านบน develop เรียก `allByType('shift_assignment')` และ `allByType('job_application')` แล้วกรองใน browser
ทุกครั้งที่เปิดหน้า ทั้งตัวเลขบนหัว hub ตารางกะรายวัน หน้าเช็คอิน และแท็บผู้สมัคร (#1534, #1605)

งาน #1605 (PR #1520 ยังไม่ merge) จะเปลี่ยน `list()` ที่มีตัวกรองเป็น Mango `_find` แต่ `_find` ที่ไม่มี index ตรงกับ selector CouchDB จะอ่านเอกสารทั้ง DB
แล้วตอบสำเร็จพร้อม `warning` เท่านั้น (ไม่ error) การกรองใน DB จึงไม่เร็วขึ้นจนกว่าจะมี index

index ของ CouchDB ใช้ได้ก็ต่อเมื่อ selector มี field นำหน้าของ index ครบ index `(type, date, status)` จึงใช้กับคำถาม
"วันที่อย่างเดียว" ไม่ได้ ชุด index นี้จึงต้องมี `(type, date)` แยก

### Change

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

#### index ชุดเก่าใน `volunteer.repository.ts` (ลบตาม D-FR-9)

ชุดเก่า 13 ตัวเป็นข้อมูลล้วนที่ไม่มีไฟล์ไหน import และไม่เคย deploy (ตรวจบน develop 2026-12-12) ไม่มีตัวไหนย้ายไปชุดใหม่ตามชื่อเดิม:

| index เก่า | fields | ในชุดใหม่ |
| --- | --- | --- |
| `shift-assignment-type-date-shift-idx` | `type`, `date`, `shift` | fields ซ้ำกับ `volunteer-assignment-type-date-shift` — ใช้ชื่อใหม่ |
| `job-application-type-job-status-idx` | `type`, `job_id`, `status` | ไม่เอา — ใช้ `volunteer-type-job` (Decision log [D] 2026-11-30) |
| `shift-assignment-type-job-status-idx` | `type`, `job_id`, `status` | ไม่เอา — fields ซ้ำกับตัวบน ใช้ `volunteer-type-job` |
| `job-application-type-volunteer-status-idx` | `type`, `volunteer_id`, `status` | ไม่เอา — ใช้ `volunteer-type-volunteer` |
| `shift-assignment-type-volunteer-date-idx` | `type`, `volunteer_id`, `date` | ไม่เอา — ใช้ `volunteer-type-volunteer` |
| `volunteer-type-status-idx` | `type`, `status` | ไม่เอา — fields ซ้ำกับ `referral-type-status-idx` |
| `job-type-shelter-status-idx` | `type`, `shelter_code`, `status` | ไม่เอา — ไม่มี query ในตาราง "Query ที่ต้องใช้ index" |
| `shift-assignment-type-duty-window-idx` | `type`, `duty_window.start_ts`, `duty_window.end_ts` | ไม่เอา — ไม่มี query ในตาราง |
| `job-application-type-tracking-token-idx` | `type`, `tracking_token` | ไม่เอา — ไม่มี query ในตาราง |
| `volunteer-type-tracking-token-idx` | `type`, `tracking_token` | ไม่เอา — fields ซ้ำกับตัวบน ไม่มี query ในตาราง |
| `job-application-type-tracking-token-hash-idx` | `type`, `tracking_token_hash` | ไม่เอา — ไม่มี query ในตาราง |
| `volunteer-type-tracking-token-hash-idx` | `type`, `tracking_token_hash` | ไม่เอา — fields ซ้ำกับตัวบน ไม่มี query ในตาราง |
| `volunteer-type-phone-hash-idx` | `type`, `phone_hash` | ไม่เอา — ไม่มี query ในตาราง |

ค้น `tracking_token` / `phone_hash` ของ `volunteer.remote.ts` และ `job-application.remote.ts` บน develop เป็น `_find` ที่ไม่มี index อยู่แล้ว (ชุดเก่าไม่เคย deploy) การลบชุดเก่าจึงไม่ทำให้ช้าลง ถ้าต้องมี index ให้ query เหล่านี้ให้เพิ่มผ่าน CR ตามย่อหน้าท้าย "Query ที่ต้องใช้ index"

#### Query ที่ต้องใช้ index (ตรวจด้วย `_explain` บน CouchDB ในเครื่อง 2026-11-29)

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

### Acceptance

- `_explain` ของทุก selector ในตาราง "Query ที่ต้องใช้ index" ชี้ index ตามตาราง (ไม่ใช่ `_all_docs`) และ `_find` ไม่มี `warning`
- `shelter-access-design.test.ts` ผ่าน: ทุก index ขึ้นต้น `volunteer-`, `ddoc` = `name`, warm-up selector ครบทุก index และ fields ตรงกับ index
- `shelters.admin.test.ts` ผ่าน: `deployVolunteerMangoIndexes` POST ครบ 5 ตัว และ error ระบุชื่อ index
- `provisioner.test.ts` ผ่าน: ศูนย์ปกติมีขั้น `volunteer-mango`, ศูนย์ External ไม่มีขั้น `*-mango`
- รัน `redeploy-access.ts --write --confirm` ซ้ำบนศูนย์เดิมแล้ว exit 0 และรายงาน `0 created, 5 existing`
- `git grep -n 'VOLUNTEER_MANGO_INDEXES = '` เจอที่เดียว (`shelter-access-design.ts`) และ `volunteer.repository.ts` ไม่มีคอมเมนต์หัวของชุดเก่า (D-FR-9)

### Impact

- **Doc:** `docs/data/schema.md` §2.9, §2.18 (บรรทัด `**Index:**`) และ §7 แถว `shelter_*`
- **Code:** `shelter-access-design.ts`, `shelters.admin.ts`, `provisioner.ts`, `redeploy-access.ts`, `seed/registry-shelters.ts`, `volunteers/data/volunteer.repository.ts` (ลบชุดเก่า D-FR-9)
- **Test:** `shelter-access-design.test.ts`, `shelters.admin.test.ts`, `provisioner.test.ts`
- **Runtime:** ศูนย์ละ 5 index เพิ่ม ใช้ดิสก์และเวลาเขียนเพิ่มเล็กน้อย การสร้างครั้งแรกบน DB ใหญ่ใช้เวลา (warm-up ทำให้เสร็จก่อนผู้ใช้เข้ามา)
- **ไม่กระทบ:** รูป doc, `schema_v`, `validate_doc_update`, สิทธิ์, UI

### Migration

- `schema_v`: ไม่ bump
- **ลำดับ deploy:**
  1. รัน `redeploy-access.ts --write --confirm` ให้ index ขึ้นครบ **ก่อน** deploy โค้ดของ #1605/#1534 ถ้าโค้ดขึ้นก่อน หน้าจิตอาสาจะอ่านทั้ง DB จนกว่า index จะมี
  2. รันที่ central ก่อน edge (แบบ CR-229): edge ได้ ddoc ของ index ผ่าน replication และไม่มี warm-up query แรกบน edge จะรอ CouchDB สร้าง index
- ศูนย์ที่มีอยู่: `POST /_index` ซ้ำได้ ถ้ามีแล้วตอบ `exists`
- Dev: index ชุดเดิมที่สร้างมือบน CouchDB ของ dev (ddoc เป็น hash และมี `volunteer-assignment-type-job` / `volunteer-application-type-job` ที่ซ้ำกัน) ต้องลบแล้วรัน `redeploy-access.ts` ใหม่ เพื่อไม่ให้ index ซ้ำกัน (D-FR-6 ไม่นับ index ที่สร้างมือชุดนี้)
- Rollback: `DELETE /{db}/_index/_design/{ddoc}/json/{name}` โดย `{ddoc}` = `{name}` ตาม D-FR-7 ถ้าลบ index โค้ดยังทำงานได้ แต่อ่านทั้ง DB เหมือนก่อน CR นี้

## ส่วน E — แท็บรายชื่อและการอนุมัติอาสา (#1635): แบ่งหน้าแท็บ "รายชื่อและการอนุมัติ" จาก CouchDB ด้วย view

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "รายชื่อและการอนุมัติ" เลิกโหลดโปรไฟล์อาสาทั้งศูนย์ (`useVolunteers()`) ตัวเลขบนแท็บ ลำดับ และการแบ่งหน้ามาจาก view `volunteer_people` ใน `_design/app` เบราว์เซอร์อ่านเอกสารเต็มเฉพาะ 10 คนในหน้าที่แสดง
> - **ความปลอดภัยข้อมูลเป็นหลัก:** view เก็บแค่ `_id` กับกลุ่ม ไม่มีชื่อ เบอร์ เลขบัตร หรือ token ตัวกรองอื่นส่งกลับแค่ `_id` ข้อมูลส่วนบุคคลออกจาก DB เฉพาะคนที่แสดงบนหน้าจอ
> - **dev ต้อง build:** view ใหม่ (manifest เวอร์ชันถัดไป ตาม G-FR-1), เมธอดอ่าน view/อ่านตาม id ใน repository, แท็บรายชื่ออ่านแบบแบ่งหน้า, ทุกจุดที่เขียน `skills` เติม `skill_verifications` pending ให้ทักษะควบคุม + สคริปต์เติมของเดิม
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` เพิ่ม view 1 ตัว เติมค่า `skill_verifications` ที่ขาดในเอกสารเดิม

### ปัญหาที่พบ

- แท็บ "รายชื่อและการอนุมัติ" เรียก `useVolunteers()` โหลดโปรไฟล์อาสาทุกคนในศูนย์ รวมชื่อ เบอร์ และเลขบัตร แล้วนับ เรียง กรอง และแบ่งหน้า (ทีละ 10 คน) ใน browser
- ตัวเลขบนแท็บ (ทั้งหมด / รออนุมัติ / พร้อม ฯลฯ) คำนวณจากชุดเต็มนี้

### ทำไมต้องแก้

- **ข้อมูลส่วนบุคคลออกจาก DB เกินจำเป็น:** ชื่อ เบอร์ และเลขบัตรของอาสาทุกคนไปอยู่ที่เครื่องเจ้าหน้าที่ทุกครั้งที่เปิดหน้า แม้จะดูแค่ 10 คน
- **ช้าตามจำนวนผู้สมัคร:** ศูนย์ที่มีอาสาหลายพันคนเปิดแท็บช้า และช้าลงเมื่อมีผู้สมัครเพิ่ม

### Requirements

#### View

| ID   | ข้อกำหนด                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E-FR-1 | เพิ่ม view `volunteer_people` ใน `_design/app` (bump manifest ตาม G-FR-1) ใช้เฉพาะเอกสาร `type = volunteer` reduce `_count`                                                                                                                                                                                                                                      |
| E-FR-2 | "ต้องตรวจ" ของเอกสารหนึ่ง = สถานะตัวตนไม่ใช่ `verified` (`identity_verification.status` หรือ `identity_verified` ถ้าไม่มี) **หรือ** มี entry ใน `skill_verifications` ที่ `status = pending`                                                                                                                                                                         |
| E-FR-3 | key ของแต่ละแถวมีแค่ ชื่อกลุ่ม ตัวเลขลำดับ และ `_id` ห้ามมีค่าอื่นจากเอกสาร value = `null`                                                                                                                                                                                                                                                                           |
| E-FR-4 | แต่ละเอกสาร emit แถวตามกลุ่มที่อยู่: `['all', rank, _id]` ทุกคน (rank 0 = ต้องตรวจและ active, 1 = พร้อมและ active, 2 = ปิดใช้งาน) · `['pending', closed, _id]` ถ้าต้องตรวจ · `['ready', closed, _id]` ถ้าไม่ต้องตรวจ · `['pending:identity', closed, _id]` ถ้าตัวตนยังไม่ผ่าน · `['pending:skill', closed, _id]` ถ้ามีทักษะรอตรวจ (`closed` = 1 เมื่อ `status = inactive` ไม่งั้น 0) |
| E-FR-5 | ตัวเลขบนแท็บและชิปทั้งหมดอ่านด้วยคำขอเดียว `group_level=1`                                                                                                                                                                                                                                                                                                     |

#### ทักษะรอตรวจบนเอกสาร

view อ่าน catalog ทักษะไม่ได้ จึงต้องให้ `skill_verifications` บนเอกสารเป็นที่มาของ "ทักษะรอตรวจ" ทุกกรณี วันนี้ entry `pending` ถูกสร้างเฉพาะตอนสมัครผ่านหน้าสาธารณะ (`public-application.ts`) และ worker รับใบสมัคร (`volunteer_applications.py`) อาสา walk-in ที่เจ้าหน้าที่ลงทะเบียน และการเพิ่มทักษะจากหลังบ้าน/พอร์ทัล ไม่มี entry นี้

| ID     | ข้อกำหนด                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-FR-2a  | เมื่อเขียน `skills` ทักษะที่เป็นทักษะควบคุมตาม catalog ของศูนย์ (`volunteer_skills`, category `controlled`) และยังไม่มี entry ใน `skill_verifications` ต้องได้ entry `{ status: 'pending' }` ในการเขียนครั้งเดียวกัน entry เดิม (`verified`/`rejected`/`pending`) ไม่แตะ |
| E-FR-2b  | จุดที่ต้องทำตาม E-FR-2a: `VolunteerRemoteRepository.create` และ `.update` (walk-in, ลงทะเบียนโดยเจ้าหน้าที่, dialog จัดการข้อมูล) และ worker `volunteer_profile_updates.py` (อาสาแก้ทักษะจากพอร์ทัล) จุดที่ทำอยู่แล้วคงเดิม                                                |
| E-FR-2c  | สคริปต์ `pnpm backfill:volunteer-skill-review` เติม entry ตาม E-FR-2a ให้เอกสารเดิมทุกศูนย์ แบบ dry-run เป็นค่าเริ่มต้น `--write` จึงเขียน รันซ้ำได้ (รอบสองไม่มีอะไรเปลี่ยน) เขียนด้วย read-modify-write ตาม `_rev` และไม่แตะฟิลด์อื่น                                          |
| E-FR-2d  | หน้าแก้ catalog `volunteer_skills` เติม entry ตาม E-FR-2a ทันทีหลังบันทึกสำเร็จ เมื่อการบันทึกเพิ่มทักษะเข้าหมวดควบคุม ทำเฉพาะศูนย์ที่ catalog นั้นมีผลและผู้ใช้มีสิทธิ์เขียน                                                                                                        |
| E-FR-2d1 | หาเฉพาะเอกสารที่มีทักษะที่เพิ่งเป็นทักษะควบคุมด้วย `_find` (`skills` `$elemMatch` `$in` รายการทักษะนั้น) ทีละไม่เกิน 50 เอกสาร เขียนด้วย `_bulk_docs` ตาม `_rev` เอกสารอื่นไม่อ่าน                                                                                        |
| E-FR-2d2 | เอกสารที่อ่านมาใช้เขียนเท่านั้น: ไม่เก็บใน cache ของ TanStack Query, ไม่เก็บใน web storage, ไม่แสดงบนหน้าจอ ทิ้งหลังเขียนแต่ละชุด                                                                                                                                     |
| E-FR-2d3 | หน้าแสดงความคืบหน้า (เติมแล้ว n จาก m คน) ถ้าล้มกลางทาง (ปิดหน้า, เน็ตหลุด, `409`) ต้องแจ้งด้วย toast และมีปุ่ม "เติมต่อ" ที่รันซ้ำได้โดยไม่ซ้ำ entry (E-FR-2a ไม่แตะ entry เดิม) สคริปต์ E-FR-2c ใช้เก็บตกได้เหมือนเดิม                                                                 |
| E-FR-2e  | ทักษะที่ถูกเลิกเป็นทักษะควบคุม: worker ลบ entry `skill_verifications` ของทักษะนั้นที่ `status = pending` ออก entry `verified`/`rejected` คงไว้เป็นประวัติ และเขียน audit log ต่อเอกสารว่าลบเพราะ catalog เปลี่ยน (ระบุ code ทักษะ ไม่มีข้อมูลส่วนบุคคล)                         |
| E-FR-2e1 | E-FR-2e ทำใน worker process เดิมเท่านั้น: เป็น handler บน `_changes` feed ที่ worker อ่านอยู่แล้ว เมื่อเห็นเอกสาร `config:volunteer_skills` เปลี่ยน ไม่เพิ่ม container, process หรือ `_changes` feed ใหม่                                                                |
| E-FR-2e2 | handler ประมวลผลทีละไม่เกิน 50 เอกสาร (`_find` เฉพาะเอกสารที่มี entry `pending` ของทักษะนั้น, `_bulk_docs` ตาม `_rev`) ไม่โหลดเอกสารทั้งศูนย์เข้าหน่วยความจำ รันซ้ำได้โดยไม่เปลี่ยนอะไร (entry ที่ลบแล้วไม่มีให้ลบอีก)                                                         |

#### แท็บรายชื่อ

| ID    | ข้อกำหนด                                                                                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E-FR-6  | ไม่มีตัวกรองอื่น (ค้นหา ทักษะ ช่องทาง ประเภท บัญชี กะวันนี้): อ่านหน้าจาก view ด้วย `startkey`/`endkey` ของแท็บ, `limit = 10`, `skip = (หน้า − 1) × 10`, `reduce=false` ไม่ `include_docs` แล้วอ่านเอกสารเต็มของ `_id` ในหน้าด้วย `_all_docs` `keys` (เหตุผลที่ใช้ `skip` ได้: ดู "เหตุผลที่เลือกแนวทางนี้" ของส่วนนี้) |
| E-FR-7  | ลำดับ = ลำดับ key ของ view: ต้องตรวจก่อน ปิดใช้งานท้ายสุด ในกลุ่มเดียวกันเรียงตาม `_id` (ULID = ลำดับที่สร้าง) ตรงกับลำดับปัจจุบัน                                                                                                                                                                   |
| E-FR-8  | มีตัวกรองอื่น: อ่าน `_id` ทั้งหมดของแท็บจาก view (`reduce=false` ไม่ `include_docs`) แล้วตัดด้วย `_id` ที่ตรงตัวกรองอื่น (E-FR-9–E-FR-11) คงลำดับของ view แบ่งหน้าจากรายการ `_id` นั้น แล้วอ่านเอกสารเต็มเฉพาะหน้า                                                                                           |
| E-FR-9  | ค้นหา ทักษะ ช่องทาง ประเภทบุคลากร: `_find` selector `type = volunteer` ร่วมกับเงื่อนไขของตัวกรอง (`source`, `personnel_type`, `skills $elemMatch`, ค้นข้อความด้วย `$or` ของ `$regex` บน `first_name` `last_name` `nickname` `phone` `volunteer_code` `occupation`) โดยตั้ง `fields: ['_id']` |
| E-FR-10 | ข้อความค้นหา: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษของ regex ทุกตัวก่อนใส่ `$regex` (กัน regex injection/ReDoS) ไม่ส่ง regex ที่ผู้ใช้พิมพ์ตรง ๆ คำค้น V-xxx และเบอร์โทรยังตรงแบบเดิม (ไม่สนขีด/ช่องว่าง)                                                                                          |
| E-FR-11 | ตัวกรองบัญชีใช้ `_id` จากรายการบัญชีที่หน้าอ่านอยู่แล้ว (`useShelterVolunteerAccounts`) ตัวกรองกะวันนี้ใช้ `volunteer_id` จากกะของวันนี้ (`useTodayAttendance`) ไม่อ่านโปรไฟล์เพิ่ม                                                                                                                      |
| E-FR-12 | เอกสารที่อ่านมาแสดงในตาราง ใช้ `fields` ไม่รวม `national_id`, `national_id_hash`, `phone_hash`, `tracking_token`, `tracking_token_hash` dialog ที่ต้องใช้ค่าเหล่านี้อ่านเอกสารเต็มของคนนั้นตอนเปิดเท่านั้น                                                                                          |
| E-FR-13 | หน้าที่เกินหน้าสุดท้าย (รายการหดระหว่างดู) แสดงหน้าสุดท้ายแทนหน้าว่าง เปลี่ยนตัวกรองแล้วกลับหน้า 1                                                                                                                                                                                                 |
| E-FR-14 | ตัวเลข ตัวกรอง และลำดับบนหน้าจอเท่าเดิม ยกเว้นกรณีใน "พฤติกรรมที่เปลี่ยน"                                                                                                                                                                                                                   |

#### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------- |
| E-SEC-1 | เปิดแท็บรายชื่อแล้ว response จาก CouchDB มีข้อมูลส่วนบุคคลเฉพาะคนในหน้าที่แสดง (ไม่เกิน 10 คน) ตรวจด้วย e2e ที่ดัก network                |
| E-SEC-2 | view index ไม่เก็บข้อมูลส่วนบุคคล (E-FR-3) ลบหรือแก้เอกสารแล้วแถวใน view หายเมื่อ index อัปเดตครั้งถัดไป ไม่ต้องตามลบจากที่อื่นเมื่อมีคำขอลบข้อมูล |
| E-SEC-3 | สิทธิ์อ่าน view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members) ไม่เปิด endpoint ใหม่ ไม่ใช้ admin credential ฝั่ง client             |
| E-SEC-4 | ไม่เก็บรายชื่อหรือผลค้นหาไว้ใน `localStorage`/`sessionStorage` cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น                   |

### เหตุผลที่เลือกแนวทางนี้

- #1635: แท็บรายชื่อโหลดโปรไฟล์อาสาทั้งศูนย์แล้วกรองในเบราว์เซอร์ ศูนย์ที่มีอาสาหลายพันคนช้า และส่งชื่อ เบอร์ เลขบัตรของทุกคนไปที่เครื่องเจ้าหน้าที่ทุกครั้งที่เปิดหน้า แม้จะดูแค่ 10 คน
- ใช้ view แทนการเก็บ flag บนเอกสาร (ตัดสินใจ 2026-12-05) เพราะ:
  - เอกสาร `volunteer` ถูกเขียนจากอย่างน้อย 7 จุด (repository ฝั่งหน้าเว็บ, BFF สมัครงานสาธารณะ, BFF เช็คอินพอร์ทัล, worker Python 3 ตัว, seed/สคริปต์ migrate) flag บนเอกสารต้องคำนวณให้ตรงกันทุกจุด
  - "ทักษะที่ต้องมีใบรับรอง" มาจาก master data `volunteer_skills` ของแต่ละศูนย์ ซึ่ง SM แก้ได้ทุกเมื่อ flag ที่เก็บไว้จะเก่าทันทีที่ catalog เปลี่ยน
  - view คำนวณกลุ่มจากเอกสารเองใน DB ไม่ต้องเพิ่ม field ส่วนทักษะรอตรวจต้องให้ entry `pending` บนเอกสารครบ (E-FR-2a–2d) ซึ่งเป็น field ที่มีอยู่แล้ว
- Mango จัดเรียงตามค่าที่คำนวณข้ามฟิลด์ (E-FR-2) และนับจำนวนไม่ได้ จึงใช้ view สำหรับกลุ่ม ลำดับ และตัวเลข
- **ใช้ `skip` บน view ได้ (E-FR-6) แม้ G-FR-2, A-FR-7 และ C-FR-12 ห้าม:**
  - ที่ห้ามคือ `skip` ของ Mango `_find`: CouchDB อ่านเอกสารเต็มของทุกแถวที่ข้ามมาตรวจ selector ก่อนทิ้ง หน้าลึกจึงอ่านเอกสารเพิ่มตามจำนวนแถวที่ข้าม
  - E-FR-6 ใช้ `skip` บน view `volunteer_people` แบบ `reduce=false` ไม่ `include_docs`: CouchDB เดินข้ามแถวใน index ของ view อย่างเดียว แต่ละแถวมีแค่ key `[กลุ่ม, ตัวเลข, _id]` กับ value `null` ไม่อ่านเอกสาร และไม่มีข้อมูลส่วนบุคคล (E-FR-3)
  - แท็บรายชื่อใช้ `PaginationControls` แบบเลขหน้า กดไปหน้าไหนก็ได้ `bookmark` หรือ `startkey` จากแถวสุดท้ายของหน้าก่อนเดินได้ทีละหน้า ข้ามไปหน้า n ไม่ได้ถ้าไม่รู้ key แถวแรกของหน้านั้น
  - ไม่แพงกว่าวิธีข้ามหน้าของส่วน C (C-FR-17 อ่าน `_id` ด้วย `limit = (n − 1) × 50`): วิธีนั้นไม่ส่งเนื้อเอกสารกลับ แต่ CouchDB ยังอ่านเอกสารเพื่อตรวจ selector ส่วนที่ index ไม่ครอบ ส่วน view ไม่อ่านเอกสารเลย จำนวนแถวที่ข้ามสูงสุด = จำนวนอาสาในแท็บนั้นของศูนย์เดียว
  - กรณีมีตัวกรองอื่น (E-FR-8) ไม่ใช้ `skip` เพราะอ่าน `_id` ทั้งแท็บมาตัดก่อนแบ่งหน้าอยู่แล้ว

### พฤติกรรมที่เปลี่ยน

- **ทักษะรอตรวจ:** ตอนนี้หน้าเทียบ `skills` กับ catalog ณ ตอนเปิดหน้า หลังเปลี่ยนใช้ entry `pending` บนเอกสาร (E-FR-2a–2d ทำให้ตรงกันในกรณีปกติ) ป้าย "รอตรวจใบรับรองทักษะ" บนการ์ดยังเทียบ catalog เหมือนเดิม
- **ค้นหา:** ทำใน DB ด้วย `$regex` ที่ escape แล้ว ผลเหมือนเดิมสำหรับชื่อ ชื่อเล่น อาชีพ รหัส V-xxx และเบอร์โทร

### นอก CR นี้

หน้ามอบหมายงาน หน้าบัญชีอาสา หน้าเช็คอินหน้างาน และ Audit Trail ในแท็บตารางกะ (#1635 ข้อ 3–4) ยังโหลดโปรไฟล์ทั้งศูนย์ จะเสนอแยกหลัง CR นี้ใช้งานได้ หน้าเหล่านี้ใช้ view และวิธีค้นหาใน CR นี้ซ้ำได้

### Acceptance

- unit: map function ของ view ให้แถวตาม E-FR-4 ครบทุกกรณี (ตัวตนยังไม่ผ่าน, ทักษะรอตรวจ, ทั้งสอง, พร้อม, ปิดใช้งาน, เอกสารที่ไม่ใช่ volunteer ไม่ emit) และไม่มีค่าอื่นนอกจากกลุ่ม ตัวเลข `_id` ใน key
- unit: E-FR-2a ที่ create/update และ worker (ทักษะควบคุมใหม่ได้ `pending`, entry เดิมไม่เปลี่ยน, ทักษะทั่วไปไม่ได้ entry) และสคริปต์ E-FR-2c รันซ้ำไม่เปลี่ยนอะไร
- unit: E-FR-2d เติมเฉพาะเอกสารที่มีทักษะที่เพิ่งเป็นทักษะควบคุม ทีละไม่เกิน 50, ล้มกลางทางแล้วกด "เติมต่อ" ได้ผลเท่ากับรันรอบเดียว, ไม่มีเอกสารอาสาค้างใน query cache หลังเติมเสร็จ
- pytest: E-FR-2e ลบเฉพาะ entry `pending` ของทักษะที่เลิกควบคุม, `verified`/`rejected` คงเดิม, มี audit ต่อเอกสาร, รันซ้ำไม่เปลี่ยนอะไร, ทำงานบน `_changes` feed เดิม (ไม่มี task/feed ใหม่ใน `main.py`)
- unit: escape ข้อความค้นหา (อักขระพิเศษ regex ทุกตัว, ยาวเกิน 100, V-xxx มี/ไม่มีขีด, เบอร์มีขีด)
- e2e: เปิดแท็บรายชื่อในศูนย์ที่มีอาสามากกว่า 10 คน response ไม่มีโปรไฟล์ของคนนอกหน้าที่แสดง (E-SEC-1) ตัวเลขบนแท็บ ชิป และลำดับเท่ากับก่อนเปลี่ยน
- deploy view แล้ว `tent_view.version` = เลข manifest ใหม่ตาม G-FR-1 บนทุกศูนย์

### Impact

- `_design/app` สร้าง index ใหม่ครั้งแรกตอน deploy (ผ่าน view lifecycle candidate/warm/promote เดิม) ศูนย์ที่มีเอกสารมากใช้เวลา build index ตอน warm
- worker: `volunteer_profile_updates.py` ต้องอ่าน catalog `volunteer_skills` ของศูนย์ (E-FR-2b) และมี handler ใหม่บน `_changes` feed เดิมสำหรับ E-FR-2e ไม่เพิ่ม process/container จึงไม่เพิ่ม RAM ตอน deploy นอกจากชุดละ 50 เอกสารขณะทำงาน
- หน้าแก้ catalog: หลังบันทึกที่เพิ่มทักษะควบคุม เบราว์เซอร์ของ SM/SA อ่านและเขียนเอกสารอาสาที่มีทักษะนั้น (E-FR-2d) ข้อมูลไม่แสดงบนหน้าจอและไม่ถูกเก็บ
- ไม่กระทบ FastAPI, public plane, VDU

### Migration

- ไม่ bump `schema_v` แต่มีการเติมค่าในเอกสารเดิม: รัน E-FR-2c `--write` ทุกศูนย์ก่อนโค้ดแท็บรายชื่อขึ้น ถ้าไม่รัน อาสา walk-in ที่มีทักษะควบคุมจะไม่ขึ้นในแท็บ "ต้องตรวจ"
- deploy: `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view manifest ใหม่ตาม G-FR-1) บน staging ก่อน production และ central ก่อน edge ก่อนโค้ดแท็บรายชื่อขึ้น ถ้าโค้ดขึ้นก่อน view guard จะแจ้งว่า view เวอร์ชันไม่ตรง

## Decision log

- [D] 2026-11-24 — proposed (จากงานแบ่งหน้าแท็บผู้สมัครและตารางกะจาก DB, #1534)
- [D] 2026-11-27 — แก้ตาม review: warm-up เป็นงานใหม่, เพิ่ม Acceptance, `affects` ครบ, ทำเครื่องหมายประเด็นที่รอเจ้าของตัดสิน
- [D] 2026-11-29 — เคาะ (kong): ผู้ approve = kong; ศูนย์ใหม่ไม่ warm-up (D-FR-4a); ระบุ `ddoc` ทุก index (D-FR-7); selector/sort ให้ผู้ทำตัดสินใจใน PR โค้ด
- [D] 2026-11-29 — แก้ตาม review: ระบุ `provisioner.ts` เป็นจุดสร้างศูนย์ใหม่ (และเรื่องศูนย์ External), รวม index `(type, job_id)` ที่ซ้ำกันเป็น `volunteer-type-job`
- [D] 2026-11-29 — แก้ตาม review รอบ 2 (@fishcanwalk, PR #1556) และรวม CR นี้เข้า PR #1520 พร้อมโค้ด: เพิ่ม `(type, date)` และ `(type, volunteer_id)` ตาม query จริงของ #1605, ไม่เพิ่ม `(type, status)` เพราะซ้ำกับ `referral-type-status-idx`, Acceptance ตรวจด้วย `_explain`, ไม่ใช้ `allow_fallback: false`, Migration บอกลำดับ deploy (index ก่อนโค้ด, central ก่อน edge), แก้ตัวอย่าง ddoc เป็น `donation-received-phone`, D-FR-4a อ้าง `provisioner.ts`
- [D] 2026-11-29 — #1605 ส่วนที่เหลือ: กระดานงาน ตัวเลือกกะ หน้ามอบหมาย และตัวเลขบนหัว hub อ่านด้วย `$in` หรือสถานะ เพิ่มแถวในตาราง query (ใช้ index ชุดนี้และ `referral-type-status-idx` ไม่เพิ่ม index)
- [D] 2026-11-30 — ตัด `volunteer-application-type-job-status` `(type, job_id, status)` เหลือ 5 index: แท็บผู้สมัครเปลี่ยนไปกรองและแบ่งหน้าจากข้อมูลย่อของงาน (`{type, job_id}` → `volunteer-type-job`) ไม่มี query ใดกรอง `job_id` + `status` แล้ว (D-FR-8) และลบ `pageForJob` ที่ไม่มีผู้เรียก ถ้าต้องกลับไปแบ่งหน้าใน DB ให้เพิ่มคืนผ่าน CR
- [D] 2026-12-05 — แยก draft CR ออกจาก PR โค้ด #1520 มาเป็น PR เอกสารแยก ตาม review ของ @fishcanwalk โค้ดยังอยู่ใน #1520
- [E] 2026-12-05 — proposed (#1635); ผู้ใช้เลือก: ใช้ view แทนการเก็บ flag บนเอกสาร, ยึดความปลอดภัยข้อมูลเป็นหลัก, track เป็น draft CR ใน PR เอกสารแยก ให้ @fishcanwalk approve · ตอนร่างพบว่า walk-in/แก้ทักษะไม่สร้าง entry `pending` จึงเพิ่ม E-FR-2a–2e
- [E] 2026-12-07 — ผู้ใช้ตัดสิน NEEDS DECISION 2 ข้อ: (1) E-FR-2d ให้หน้าเว็บเติม entry `pending` ทันทีหลังบันทึก catalog (ไม่ต้องรอรันสคริปต์) (2) E-FR-2e ให้ worker ลบ entry `pending` ของทักษะที่เลิกควบคุม โดยต้องอยู่ใน worker ตัวเดิมตัวเดียว ไม่เพิ่ม process/container เพื่อไม่ให้กิน RAM ตอน deploy · เพิ่ม E-FR-2d1–2d3, E-FR-2e1–2e2 ให้ทำเป็นชุดละ 50 เอกสาร
- [A] 2026-12-09 — proposed (#1549) หลังวัดขนาดข้อมูลใน comment ของ issue · รอ @Jackyzaz ตัดสิน NEEDS DECISION 3 ข้อ (A-FR-10 ค้นชื่อจิตอาสา, A-FR-18 ตัวเลข "คน", ขอบเขตการ์ดแจกบนหน้าเดียวกัน)
- [B] 2026-12-09 — proposed (#1550, sub-issue ของ #1502); ผลวัดเปลี่ยนขอบเขตจากแบ่งหน้ารายการเป็นอ่าน `distribution_log` ตาม `item_id`; เลือก view `_sum` แทน Mango index เพราะแท็บต้องการยอดรวมและผู้รับ distinct ต่อสินค้า และไม่ส่ง id ผู้รับที่ย้ายออกกลับมา; นับผู้พักพิงด้วย view `occupancy` ที่มีอยู่; รอ @Jackyzaz approve
- [C] 2026-12-09 — proposed (#1545); ผลวัดในคอมเมนต์ issue: ต้องย้ายไป DB · เลือก index `(type, occurred_at, _id)` ตัวเดียว ตัวกรองอื่นอยู่ใน selector · reduce view เฉพาะการ์ด/ยอดรวม · สรุปซื้อเองใช้ประวัติรายสินค้าแทน `_sum` · track เป็น draft CR ใน PR เอกสารแยก ให้ @Jackyzaz approve
- 2026-12-09 — รวมร่าง #1643 (ส่วน D) และ #1651 (ส่วน E) เข้า CR นี้ตามที่ผู้ใช้สั่ง ("รวมทั้ง 3 ตัวเลย") · ID ของส่วน D/E ใส่ prefix `D-` / `E-` · ข้อตัดสินเดิมของสองร่างยกมาไว้ใน log ด้านล่างครบ
- 2026-12-09 — รวมร่าง 3 ฉบับ (#1666, #1667, #1668) เป็น CR เดียวตามที่ผู้ใช้สั่ง ("เรื่องเดียวกันแต่คนละหน้าให้รวม CR เดียว") · ID ของ requirement ใส่ prefix ตามส่วน (A-, B-, C-) และส่วนร่วม (G-)
- [E] 2026-12-11 — ตอบคำถาม review #1676 (@fishcanwalk): ทำไม A/C ห้าม `skip` แต่ E-FR-6 ใช้ได้ · เพิ่มเหตุผลใน "เหตุผลที่เลือกแนวทางนี้" ของส่วน E และระบุ "ไม่ `include_docs`" ใน E-FR-6 ข้อกำหนดอื่นไม่เปลี่ยน
- 2026-12-12 — แก้ตาม review #1676: ตัดข้อความที่ยังอ้าง #1635 / #1651 / #1549 เป็น PR แยกและเลข manifest ตายตัว (v10/v11) ในส่วน A, B, C, E ให้ตรงกับ G-FR-1 · A-FR-10 เปลี่ยนตัวเลือกเป็น (ก) ใช้ค้นชื่อของ E-FR-9 (ข) ไม่รองรับค้นชื่อจิตอาสา (ยังรอตัดสิน) · ส่วน D เพิ่ม D-FR-9 ลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่าใน `volunteer.repository.ts` พร้อมตาราง index เก่าที่ไม่เอา · ส่วน D ระบุว่าโค้ด #1605 ยังอยู่ใน PR #1520 ที่ยังไม่ merge
- 2026-12-16 — แก้ตามรีวิวตัวเอง: Acceptance ส่วน E ไม่ระบุเลข manifest ตายตัว · "manifest +1" ในส่วน B, C อ้าง G-FR-1 · D-FR-9 ตัดเลขบรรทัดออก ใช้ชื่อ constant · ตัดประโยคความคืบหน้าส่วนตัวใน Migration ส่วน D · เรียง Decision log ตามวันที่ · ลบบรรทัดว่างและ `>` ที่ค้าง · G-FR-1 (bump ครั้งเดียวกับการแยก PR ต่อ issue) และการแก้ `schema.md` ก่อน approve ยังรอตัดสิน
- 2026-12-16 — ผู้ใช้ตัดสิน NEEDS DECISION ทั้งหมด (รอ @Jackyzaz approve): (1) [A] A-FR-10 จิตอาสาใช้การค้นของ E-FR-9 ส่วน A implement หลัง E (2) [A] A-FR-18 คงตัวเลข "คน" ยอมรับคำขอ ~2,000 แถวเมื่อเปิดแผง (3) [A] รวมการ์ดแจกเข้า CR นี้: เพิ่ม view `distribution_log_by_ticket_item` และ A-FR-23 ถึง A-FR-28 ผู้อ่านตาม `recipient_id` ยังอยู่นอก CR (4) [B] ใช้ `_sum` ของ `qty_units` (5) [C] C-FR-24 นับยอดตอนค้นหาด้วยการอ่าน `_id` ทั้งหมดที่ตรงคำค้น (6) [C] เพิ่ม C-FR-16a ค้นชื่อผู้บริจาคผ่าน `donation_received_by_name` (7) [G] G-FR-1 bump ครั้งเดียวใน PR view แยกก่อน PR โค้ดของแต่ละส่วน (8) [G] การแก้ `schema.md` อยู่ใน PR นี้ merge หลัง approve เท่านั้น · view ใหม่รวมเป็น 5 ตัว
