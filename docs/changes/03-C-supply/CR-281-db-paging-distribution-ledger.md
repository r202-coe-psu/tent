---
id: CR-281
title: กรองและแบ่งหน้าที่ CouchDB แทนการโหลดทั้งศูนย์ — ประวัติการแจกของตั๋ว, ของแจกครั้งเดียว (SOP), หน้าเคลื่อนไหวคลัง และหน้าจิตอาสา
status: approved
date: 2026-12-09
updated: 2026-12-18
requested_by: "@mhapong (#1549, #1550, #1545 — sub-issue ของ #1502; #1534, #1605, #1635 — หน้าจิตอาสา)"
decided_by: kong
layer: volatile
affects:
  # ส่วน A (#1549)
  - docs/data/schema.md §2.30 (บรรทัด index/view ของ distribution_log), §7 (แถว `shelter_*`: index ของ distribution_log + view ใหม่)
  - Mango index ใหม่ `distlog-type-ticket-distributed-at-idx` บน `shelter_*`
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `distribution_log_by_ticket` และ `distribution_log_by_ticket_item`; bump ครั้งเดียวกับส่วน B, C, E ตามข้อ bump view manifest ครั้งเดียวของส่วนร่วม)
  - frontend/src/lib/server/shelter-access-design.ts (+ test), shelters.admin.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts
  - frontend/scripts/redeploy-access.ts, frontend/scripts/seed/registry-shelters.ts
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts (+ views.test.ts)
  - frontend/src/lib/features/distribution/domain/food-supplies (schema แถวประวัติ + ตัวสร้าง query)
  - frontend/src/lib/features/distribution/data/food-supplies/distribution-log.repository.ts (+ test)
  - frontend/src/lib/features/distribution/application/query/read-queries.ts, keys.ts, application/queries.ts
  - frontend/src/lib/features/distribution/ui/common/DistributionHistory.svelte, ui/model/distribution-history.ts (+ test), ui/model/loan-return.ts
  - frontend/src/lib/features/distribution/ui/frontline/FoodDistributionCard.svelte, SuppliesDistributionCard.svelte, ui/model/frontline-handover.ts (+ test) — ยอดแจกต่อรายการ (กลุ่มข้อ "การ์ดแจกบนหน้าด่านแจก: ยอดแจกต่อรายการ" ของส่วน A)
  - frontend/e2e/distribution/distribution-desk-handover.test.ts (+ spec ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`distribution_log` คง schema_v 3)
  # ส่วน B (#1550)
  - docs/data/schema.md §2.30 (บรรทัด view ของ `distribution_log`), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `distribution_log_by_item_recipient`; bump ครั้งเดียวกับส่วน A, C, E ตามข้อ bump view manifest ครั้งเดียวของส่วนร่วม)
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
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `stock_ledger_movements`; bump ครั้งเดียวกับส่วน A, B, E ตามข้อ bump view manifest ครั้งเดียวของส่วนร่วม)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/server/shelters.admin.ts, frontend/src/lib/features/shelters/server/provisioner.ts, frontend/scripts/redeploy-access.ts
  - frontend/src/lib/features/operations/domain/ledger-query.ts (ใหม่)
  - frontend/src/lib/features/operations/data/operations.repository.ts, operations.remote.ts (+ test)
  - frontend/src/lib/features/operations/application/queries.ts
  - frontend/src/lib/features/operations/ui/ledger/ledger-movements.svelte, self-purchased-summary.svelte, ledger-filters.svelte
  - frontend/src/lib/features/donations/index.ts, domain/received-search.ts (export `normalizeDonorNameKey` ผ่าน barrel และตัวสร้างคำขออ่านเฉพาะ `_id` ของ view `donation_received_by_name` — ค้นชื่อผู้บริจาค)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`stock_ledger` คง schema_v 7)
  # ส่วน D (#1534, #1605)
  - docs/data/schema.md §7 (แถว `shelter_*` — index ของ shift_assignment และ job_application)
  - docs/data/schema.md §2.9, §2.18 (บรรทัด `**Index:**` ให้ตรงกับ index ที่ deploy จริง)
  - frontend/src/lib/server/shelter-access-design.ts (`VOLUNTEER_MANGO_INDEXES` + `VOLUNTEER_MANGO_WARMUP_SELECTORS`)
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts (ลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่าพร้อมคอมเมนต์หัว)
  - frontend/src/lib/server/shelter-access-design.test.ts (ddoc ชื่อเดียวกับ index, warm-up ครบทุก index)
  - frontend/src/lib/server/shelters.admin.ts (`deployVolunteerMangoIndexes`) + shelters.admin.test.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts (เรียก deploy ตอนสร้างศูนย์ใหม่) + provisioner.test.ts
  - frontend/scripts/redeploy-access.ts (สร้าง + warm-up index ให้ศูนย์ที่มีอยู่)
  - frontend/scripts/seed/registry-shelters.ts (seed)
  - frontend/src/lib/features/volunteers/data/*.remote.ts (query ที่ใช้ index ชุดนี้ — #1605)
  - ไม่ bump schema_v (ไม่มี field ใหม่ รูป doc เดิม)
  # ส่วน E (#1635)
  - docs/data/schema.md §2.8 (บรรทัด view ของ volunteer), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `volunteer_people`; bump ครั้งเดียวกับส่วน A, B, C ตามข้อ bump view manifest ครั้งเดียวของส่วนร่วม)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts, volunteer.remote.ts (+ test)
  - frontend/src/lib/features/volunteers/application/queries.ts
  - frontend/src/lib/features/volunteers/ui/people-tab.svelte, volunteer-stat-pills.svelte, volunteer-approval-chips.svelte
  - frontend/src/lib/features/volunteers/data/volunteer.remote.ts create/update (เติม `skill_verifications` pending)
  - worker/src/worker/inbound/volunteer_profile_updates.py (เติม `skill_verifications` pending)
  - หน้าแก้ catalog `volunteer_skills` (เติม pending หลังบันทึก ตามกลุ่มข้อ "ทักษะรอตรวจบนเอกสาร" ของส่วน E)
  - worker: handler บน `_changes` feed เดิมของเอกสาร `config:volunteer_skills` (ลบ pending เมื่อเลิกควบคุม ตามกลุ่มข้อ "ทักษะรอตรวจบนเอกสาร" ของส่วน E)
  - frontend/scripts/backfill-volunteer-skill-review.ts (ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`skill_verifications` มีอยู่แล้วตั้งแต่ CR-094)
---

# กรองและแบ่งหน้าที่ CouchDB แทนการโหลดทั้งศูนย์ (ส่วน A–E)

| | |
| --- | --- |
| ชื่อ Doc | กรองและแบ่งหน้าที่ CouchDB แทนการโหลดทั้งศูนย์ — ประวัติการแจกของตั๋ว, ของแจกครั้งเดียว (SOP), หน้าเคลื่อนไหวคลัง, หน้าจิตอาสา |
| สถานะ | approved (kong, 2026-12-18) |
| เปิดโดย | @mhapong |
| Module | shelters · distribution · sop-ratios · operations (คลัง) · volunteers |
| วันที่ | 2026-12-09 (แก้ล่าสุด 2026-12-18) |

## Summary

- **เปลี่ยน:** หน้าแจกของ คลัง และจิตอาสาเลิกอ่าน `distribution_log` / `stock_ledger` / `shift_assignment` / `job_application` / `volunteer` ทั้งศูนย์มาที่ browser อ่านทีละหน้าด้วย Mango index + `bookmark` และนับ/รวมด้วย view
- **dev ต้อง build:** Mango index 7 ตัว + view 5 ตัว (bump view manifest ครั้งเดียว) และเปลี่ยน repository / query / UI ของแต่ละหน้า
- **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` · แก้ `schema.md` §2.8, §2.9, §2.18, §2.30, §7 (index/view) · ส่วน E เติมค่า `skill_verifications` ที่ขาดในเอกสารเดิม

| ส่วน | หน้า | issue | index / view ใหม่ |
| --- | --- | --- | --- |
| A | แผงประวัติการแจกของตั๋ว + การ์ดแจกบนหน้าด่านแจก | #1549 | index `(type, ticket_id, distributed_at)` · view `distribution_log_by_ticket` (`_count`) · view `distribution_log_by_ticket_item` (`_sum`) |
| B | แท็บของแจกครั้งเดียว (SOP) | #1550 | view `distribution_log_by_item_recipient` (`_sum`) · ใช้ view `occupancy` เดิมนับคน |
| C | หน้าเคลื่อนไหวคลัง (ledger) | #1545 | index `(type, occurred_at, _id)` · view `stock_ledger_movements` (`_count`) |
| D | หน้าจิตอาสา: ผู้สมัคร ตารางกะ กระดานงาน | #1534, #1605 | Mango index `volunteer-*` 5 ตัวของ `shift_assignment` / `job_application` |
| E | แท็บรายชื่อและการอนุมัติอาสา | #1635 | view `volunteer_people` (`_count`) |

## Why

**ทุกส่วน:** ศูนย์ 2,000 คน เปิด 60 วัน มี `distribution_log` ~360,000 เอกสาร (~0.3 GB) และ `stock_ledger` ~4,000–6,000 แถว ทั้งสองโตไม่หยุด แต่หน้าเหล่านี้โหลดทั้งศูนย์มากรองใน browser จึงช้าลงทุกวันที่ศูนย์เปิด (เครื่องที่ด่านแจกเน็ตไม่ดีอาจค้าง) และข้อมูลส่วนบุคคล (การแพ้อาหาร ชื่อ เบอร์ เลขบัตร ชื่อผู้บริจาค) ของทุกคนไปอยู่ในเครื่องเจ้าหน้าที่ทั้งที่หน้าแสดงแค่ไม่กี่แถว ผลวัดอยู่ในคอมเมนต์ของ #1549, #1550, #1545

### ส่วน A — แผงประวัติการแจกของตั๋ว
- แผง "ประวัติการแจกของตั๋วนี้" (`DistributionHistory.svelte`) อ่าน `distribution_log` ทั้งศูนย์ด้วย `allDocsByType` ไม่มี limit แล้วกรอง `ticket_id` และตัดหน้าใน browser ตั๋วอาหารใบเดียวมี ~2,000 log แต่แสดงทีละ 20 และ browser ได้เอกสารเต็ม รวม `allergen_conflicts` และ `household_id` ของผู้รับที่ไม่เกี่ยวกับตั๋ว
- การ์ดแจกบนหน้าด่านแจก (`FoodDistributionCard`, `SuppliesDistributionCard`) อ่าน log ทั้งศูนย์เพื่อคำนวณ "แจกแล้ว / คงเหลือ" ต่อรายการ
- `schema.md` §7 ไม่ตรงของจริง: เขียน index `(ticket_id, item_id, recipient_id, status)` ที่ไม่เคยถูกสร้าง และไม่มี `(type, distributed_at)` ที่ deploy จริง (sub-issue #1674)

### ส่วน B — แท็บของแจกครั้งเดียว (SOP)
- แท็บแสดงแค่ ~5 แถว แต่คอลัมน์ "อยู่ที่จุดแจก" และ "รับแล้ว" อ่าน `distribution_log` ทั้งศูนย์ (`listItemDistributions`) เพื่อใช้ log ของของแจกครั้งเดียว ~5 รายการ เพราะ log อาหารทุกมื้ออยู่ใน type เดียวกัน
- ตัวนับคน (`useShelterPeopleCounts`) โหลดเอกสาร `evacuee` ทั้งศูนย์ (~2,000) เพื่อเอาแค่จำนวนและ id
- `override_reason` / `allergen_conflicts` ของผู้รับทุกคนและเอกสารผู้พักพิงเต็มถูกส่งมาที่ browser ทั้งที่แท็บไม่แสดง

### ส่วน C — หน้าเคลื่อนไหวคลัง
- แท็บ "เคลื่อนไหวคลัง" (`ledger-movements.svelte`) เรียก `useLedger()` โหลด ledger ทั้งศูนย์ทุกครั้งที่เปิด แม้ช่วงเริ่มต้นคือ "วันนี้" แล้วกรองช่วงวัน ประเภท คำค้น และแบ่งหน้าใน browser
- `useLedgerRefLabels` อ่านเอกสารต้นทางของ `ref_id` ทุกแถวเพื่อทำป้าย ซึ่งรวมชื่อผู้บริจาค · แท็บ "สรุปยอดซื้อเอง" ใช้ ledger ทั้งศูนย์ชุดเดียวกัน

### ส่วน D — Mango index ของหน้าจิตอาสา
- หน้าจิตอาสาหลังบ้านเรียก `allByType('shift_assignment')` / `allByType('job_application')` แล้วกรองใน browser ทุกครั้งที่เปิด งาน #1605 (โค้ดอยู่ใน PR #1520 ยังไม่ merge) จะเปลี่ยนเป็น `_find` แต่ถ้าไม่มี index ที่ตรง selector CouchDB อ่านทั้ง DB แล้วตอบสำเร็จพร้อม `warning` เท่านั้น ปัญหาจึงไม่โผล่ในหน้าจอ และ #1534 (แบ่งหน้าแท็บผู้สมัครจาก DB) ทำไม่ได้จนกว่าจะมี index
- `schema.md` §2.9, §2.18 และ §7 ไม่ตรงกับ index ที่โค้ดใช้ · `volunteer.repository.ts` บน develop มี `VOLUNTEER_MANGO_INDEXES` ชุดเก่า 13 ตัวที่ไม่มีใคร import และไม่เคย deploy ถ้าประกาศชุดใหม่ชื่อเดียวกันใน `shelter-access-design.ts` จะมี constant ซ้ำ 2 ที่

### ส่วน E — แท็บรายชื่อและการอนุมัติอาสา
- แท็บ "รายชื่อและการอนุมัติ" เรียก `useVolunteers()` โหลดโปรไฟล์อาสาทุกคน (รวมชื่อ เบอร์ เลขบัตร) แล้วนับ เรียง กรอง และแบ่งหน้า (ทีละ 10) ใน browser ตัวเลขบนแท็บคำนวณจากชุดเต็มนี้ ศูนย์ที่มีอาสาหลายพันคนจึงช้าและข้อมูลส่วนบุคคลของทุกคนออกจาก DB แม้ดูแค่ 10 คน
- walk-in ที่เจ้าหน้าที่ลงทะเบียน และการเพิ่มทักษะจากหลังบ้าน/พอร์ทัล ไม่สร้าง entry `skill_verifications` แบบ `pending` (สร้างเฉพาะตอนสมัครผ่านหน้าสาธารณะ) view อ่าน catalog ทักษะไม่ได้ จึงนับ "ทักษะรอตรวจ" จากเอกสารอย่างเดียวไม่ได้ถ้าไม่เติม entry นี้

## Changes

### ส่วนร่วมของทุกส่วน
- view ใหม่ทั้ง 5 ตัว (A 2 ตัว, B, C, E) เข้า `_design/app` ใน **การ bump view manifest ครั้งเดียว** เป็นเลขถัดไปที่ว่างตอน implement (develop ตอนร่างคือ v9) คำว่า "เวอร์ชันถัดไป" ในส่วน A–E หมายถึงการ bump ครั้งนี้ ทำเป็น PR เดียวที่เพิ่มนิยาม view ทั้ง 5 + เทสต์ของ map + bump (`Refs` #1549, #1550, #1545, #1635) merge ก่อน PR โค้ดของแต่ละส่วน ซึ่งยังแยก 1 issue = 1 PR · เหตุผล: เปลี่ยน `_design/app` แต่ละครั้ง CouchDB สร้าง index ของทุก view ใน ddoc ใหม่ทุกศูนย์
- index ใหม่ (A, C, D) สร้างผ่านทางเดียวกับ index เดิมของ `shelter_*` (provisioner / `redeploy:access` / seed) อ่านด้วย `_find` + `limit` + `bookmark` ห้ามใช้ `skip` ของ `_find`
- ทุก query คืนเฉพาะ field ที่หน้าแสดง (`fields`) ไม่เก็บผลลง `localStorage` / `sessionStorage` (cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น)
- สิทธิ์อ่าน index/view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members) ไม่เพิ่ม endpoint/BFF ไม่ใช้ admin credential ฝั่ง client
- คำค้นที่ผู้ใช้พิมพ์ ตัดช่องว่าง จำกัด 100 ตัวอักษร และ escape อักขระพิเศษของ regex ทุกตัวก่อนใส่ `$regex` (กัน regex injection / ReDoS)
- เมื่อ `_find` ตอบ 400 (ยังไม่มี index) หรือ view ตอบ 404 (ยังไม่ deploy) หรือเน็ตหลุด หน้าต้องแสดง error พร้อม toast ห้ามแสดง `0` หรือ "ไม่มีข้อมูล" แทน
- ลำดับ deploy ของทุกส่วน: staging ก่อน production, central ก่อน edge, **index/view ก่อนโค้ดที่ใช้** · index: `pnpm redeploy:access --write --confirm` · view: `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm`
- `schema.md`: แก้ §2.8, §2.9, §2.18, §2.30 และ §7 ให้ตรงกับ constant ที่ provisioner / `redeploy-access.ts` deploy จริง (constant ที่ deploy เป็น canonical) · ไม่เพิ่ม field ไม่ bump `schema_v` · หน้าที่วัดแล้วไม่ต้องย้าย (#1544, #1546, #1547, #1548) ไม่อยู่ใน CR นี้
- ไม่กระทบ FastAPI, public plane, `validate_doc_update` (ส่วน E กระทบ worker ตามที่ระบุในส่วน E)

### ส่วน A — แผงประวัติการแจกของตั๋ว (#1549)

**Index และ view**
- เพิ่ม index `{ fields: ['type', 'ticket_id', 'distributed_at'] }` ชื่อ `distlog-type-ticket-distributed-at-idx` เป็น constant `DISTRIBUTION_LOG_TICKET_MANGO_INDEX` ใน `shelter-access-design.ts` และ deploy ทุกทางที่ deploy index ของ `distribution_log` อยู่แล้ว: `shelters.admin.ts` (`deployDistributionLogDayMangoIndex` วันนี้ deploy 2 ตัว คือ `(type, distributed_at)` กับ `(type, recipient_id, status)` เพิ่มตัวนี้เป็นตัวที่ 3 หรือแยกฟังก์ชัน), `provisioner.ts`, `scripts/redeploy-access.ts` (ตัวนับ dry-run เพิ่ม 1), `scripts/seed/registry-shelters.ts`
- ลบ 2 entry ของ `distribution_log` ออกจาก `TICKET_DISTRIBUTION_MANGO_INDEXES` (อาร์เรย์นี้ไม่มีใคร import): `distlog-type-ticket-item-recipient-status-idx` ซึ่งไม่เคย deploy และ `distlog-type-recipient-status-idx` ซึ่งซ้ำกับ `DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX` ที่ deploy อยู่แล้ว (#1646, ใช้ในแท็บอาหารของโปรไฟล์ผู้ประสบภัย) **index ตามผู้รับตัวนี้ยังอยู่ ไม่แตะ และต้องอยู่ใน §7** · entry ของ `requisition_ticket` / `bulk_return_pool` ในอาร์เรย์เดียวกันไม่แตะ
- `schema.md` §7 แถว `distribution_log` เป็น `(type, distributed_at)` · `(type, recipient_id, status)` · `(type, ticket_id, distributed_at)`
- view `distribution_log_by_ticket` (`_count`, value `null`) emit เฉพาะ `type = distribution_log` ที่ `ticket_id` เป็น string: `[ticket_id, 'all']` ทุกเอกสาร · `[ticket_id, 'override']` ถ้า `is_override === true` · `[ticket_id, 'expired']` ถ้า `is_expired_warning === true` · `[ticket_id, 'voided']` ถ้า `status = voided` · `[ticket_id, 'person', recipient_type, recipient_id ?? _id]` ถ้า `status ≠ voided` ห้าม emit field อื่น
- view `distribution_log_by_ticket_item` (`_sum`) emit เฉพาะ `ticket_id` และ `item_id` เป็น string ไม่ว่างและ `status ≠ voided`: key `[ticket_id, item_id]` value `qty_units` (วิธีแปลงเดียวกับส่วน B ใช้ฟังก์ชันตัวเดียวกัน) ไม่มีข้อมูลผู้รับ

**อ่านรายการทีละหน้า**
- repository เพิ่มเมธอดอ่านหน้า (เช่น `findTicketHistoryPage`) ส่ง `_find` หนึ่งครั้งต่อหน้า: selector `type: 'distribution_log'` + `ticket_id` รวมกับเงื่อนไขชิปและคำค้นด้วย `$and`, `sort: [{ type: 'desc' }, { ticket_id: 'desc' }, { distributed_at: 'desc' }]` (ต้องครบสาม field ทิศเดียวกัน) `limit: 20`, `bookmark` ของหน้าก่อน · แผงนี้ห้ามเรียก `list` / `listWithSkipped` / `_all_docs`
- `fields` = `_id`, `item_id`, `qty`, `recipient_type`, `recipient_id`, `status`, `is_returnable`, `is_override`, `override_reason`, `is_expired_warning`, `clear_reason`, `bulk_pool_id`, `distributed_at` เท่านั้น ไม่ส่ง `allergen_conflicts`, `household_id`, `collected_by_recipient_id`, `recipient_qr_override`, `notes`, `distributed_by`, `voided_by`, `returned_by`, `meal_service_id`, `recipe_id`
- ชิป: `override` → `is_override: true` · `expired` → `is_expired_warning: true` · `voided` → `status: 'voided'` · `all` → ไม่เพิ่มเงื่อนไข
- ค้นหา: `$or` ของ `override_reason` `$regex` `(?i)` · `recipient_id` เท่ากับคำค้นเมื่อขึ้นต้น `evacuee:` / `volunteer:` / `user:` · `recipient_id $in` id ที่ชื่อตรงคำค้น (ผู้ประสบภัย: `searchEvacueesPage` ผ่าน barrel `$lib/features/people` หน้าแรกไม่เกิน 50 id · เจ้าหน้าที่: staff directory ที่แผงอ่านอยู่แล้ว · จิตอาสา: การค้นชื่อของส่วน E ผ่าน barrel `$lib/features/volunteers` ไม่เกิน 50 id) ส่วน A จึง implement หลังโค้ดส่วน E merge
- ตัวกรองหรือคำค้นเปลี่ยน → เริ่มหน้าแรกใหม่ (query key ใหม่) · parse แถวด้วย schema แถวประวัติเฉพาะ แถวที่ parse ไม่ผ่านข้ามเหมือนวันนี้ แต่ **ตัดสินว่าหมดหน้าจากจำนวนแถวที่ CouchDB ตอบมา (ครบ 20 = ยังมีหน้าถัดไป) ไม่ใช่จากจำนวนหลังทิ้งแถวเสีย**
- ชื่อผู้รับ resolve เฉพาะ id ในหน้าที่โหลดแล้ว
- ปุ่ม "แสดงเพิ่ม" ใช้ `createInfiniteQuery` (`getNextPageParam` = `bookmark` เมื่อหน้านั้นมี 20 แถว) ไม่มีคำค้น: "เหลือ n" = ตัวเลขของชิป − แถวที่โหลดแล้ว · มีคำค้น: ไม่รู้ยอดรวม ปุ่มไม่มีตัวเลขและซ่อนเมื่อหน้าล่าสุดสั้นกว่า 20 · "แสดงน้อยลง" เหลือหน้าแรกใน cache แล้ว scroll กลับหัวแผง

**ตัวเลขบนแผง**
- ตัวเลขหัวแผง ชิปทั้ง 4 และ "แจกแล้ว n ครั้ง" อ่านจาก view `distribution_log_by_ticket` คำขอเดียว (`startkey=[ticket_id]`, `endkey=[ticket_id, {}]`, `group_level=2`) · "ครั้ง" = แถว `person`
- "m คน" = จำนวนแถว `startkey=[ticket_id, 'person']`, `endkey=[ticket_id, 'person', {}]`, `group_level=4` คืน 1 แถวต่อผู้รับที่ไม่ซ้ำ (ตั๋วอาหาร ~2,000 แถว มีแต่ id) ยอมรับได้ (ตัดสิน 2026-12-16)
- ขณะแผงปิดอ่านเฉพาะตัวเลขหัวแผงและชิป · รายการและ "m คน" อ่านเมื่อเปิดแผง · query key อยู่ใต้ `distributionKeys.shelter(code), 'logs'` ให้ invalidation และ live-query เดิม refresh ได้
- ข้อความ ป้าย ชิป ลำดับ และการแสดงผลต่อแถวเท่าเดิม ยกเว้นปุ่ม "แสดงเพิ่ม" เมื่อมีคำค้น

**การ์ดแจกบนหน้าด่านแจก: ยอดแจกต่อรายการ**
- `FoodDistributionCard` / `SuppliesDistributionCard` อ่านยอดแจกต่อรายการจาก view `distribution_log_by_ticket_item` คำขอเดียวต่อตั๋ว (`startkey=[ticket_id]`, `endkey=[ticket_id, {}]`, `group_level=2`) แปลงกลับด้วย Decimal ตามส่วน B ส่งเข้าการคำนวณ "แจกแล้ว / คงเหลือ" เดิม (`getItemCapacitySummary`, `subQty`) และเลิกเรียก `useDistributionLogs({ ticket_id })` · รายการที่ไม่มีแถว = แจกแล้ว 0 · log `voided` ไม่นับ ตัวเลขและการปิดปุ่มเมื่อของหมดเท่ากับวันนี้ทุกกรณี
- **ขณะ view ยังไม่ตอบ (กำลังโหลด) หรือ view ล้ม** ให้แสดงสถานะโหลด/error และปิดปุ่มยืนยันแจก ห้ามถือว่าแจกแล้ว 0 (จะแจกเกินจำนวนที่ตั๋วได้รับ) วันนี้การ์ดคำนวณจาก `data ?? []` และไม่เช็ค `isPending` ต้องเพิ่ม

**ความปลอดภัยข้อมูล:** view `distribution_log_by_ticket` ไม่มีชื่อ เบอร์ หรือข้อมูลสุขภาพ id ผู้รับอยู่เฉพาะแถว `person` · view `distribution_log_by_ticket_item` ไม่มีข้อมูลผู้รับ · ตรวจด้วยเทสต์ว่า `fields` ของคำขออ่านหน้าไม่รวม field ต้องห้ามข้างบน

**พฤติกรรมที่เปลี่ยน:** ค้นชื่อผู้ประสบภัยใช้กติกาค้นชื่อของ CR-229 (ต่างจาก substring ของชื่อเต็มวันนี้เล็กน้อย) · ค้น id ผู้รับเป็นแบบตรงทั้งค่า · มีคำค้นแล้วปุ่ม "แสดงเพิ่ม" ไม่มีจำนวนที่เหลือ

**นอก CR นี้:** ผู้อ่านที่ยังสแกน `distribution_log` ทั้งศูนย์เมื่อเลือกผู้รับ (การตรวจมื้อซ้ำของ `FoodDistributionCard`, `LoanReturnCard`, `ShiftReconciliationCard`, `TicketLoanSummary`, `TicketDetailShell`, workflow `reconciliation-workflow.ts` / `distribution-workflow.ts`) จะย้ายใน CR ถัดไปที่อ่านตาม `recipient_id` จาก DB

**Deploy:** index (`redeploy:access`) → view → โค้ด · ถ้าโค้ดขึ้นก่อน `_find` ตอบ 400 และ view ตอบ 404 แผงและการ์ดแสดง error

### ส่วน B — แท็บของแจกครั้งเดียว (#1550)

- view `distribution_log_by_item_recipient` (`_sum`) ใน `SHELTER_DASHBOARD_VIEWS` emit เฉพาะ `type = distribution_log` ที่ `item_id` เป็น string ไม่ว่างและ `status ≠ voided` · key `[item_id, recipient_id]` (`recipient_id` ไม่ใช่ string หรือว่าง → `null` = ผู้รับ `outside`) · value `[qty_units, 1]` โดย `qty_units` = `qty` × 10,000 เป็นจำนวนเต็ม แปลงจากสตริงแยกส่วนจำนวนเต็ม/ทศนิยมแล้ว pad ทศนิยม 4 หลัก ห้าม `parseFloat` · `qty` ที่เป็น number (เอกสารเก่า) แปลงด้วย `String()` ก่อน · `qty` ที่ไม่ตรง `^\d+(\.\d{1,4})?$` → `qty_units = 0` แต่ยัง emit แถว · ฝั่ง client แปลงกลับด้วย `new Decimal(qty_units).div(10000)` ไม่ผ่าน float
- **ยอดแจกต่อสินค้า** ("อยู่ที่จุดแจก"): `getItemDistributionTotals(shelterCode, itemIds)` ส่ง `POST …/_view/distribution_log_by_item_recipient/queries` คำขอเดียว หนึ่ง query ต่อ `item_id` (`startkey: [id]`, `endkey: [id, {}]`, `group_level: 1`) คืน `Map<item_id, qty_str>` · `itemIds` ว่างไม่ส่งคำขอ · `unitsAtCounter` (domain) ไม่เปลี่ยน
- **ผู้รับที่ยังอยู่ในศูนย์** ("รับแล้ว"): `listItemRecipientsAmong(shelterCode, itemIds, recipientIds)` ส่ง `POST …/_view/distribution_log_by_item_recipient` body `{ keys, group: true }` โดย `keys` = ทุกคู่ `[item_id, recipient_id]` ของ `itemIds` × `recipientIds` (key ทั้งหมดของ `presentRecipientKeys` รวม alias `user:*` ของจิตอาสาที่เป็นเจ้าหน้าที่) แบ่งชุดละไม่เกิน 1,000 คู่ พร้อมกันไม่เกิน 4 คำขอ · ผู้รับแล้ว = แถวที่ `value[1] > 0` · ห้ามอ่านแบบ `group_level=2` ทั้งช่วงหรือ `reduce=false` (จะได้ id ของผู้รับที่ย้ายออกแล้วและ `outside`) · `countCurrentRecipients` (domain) ไม่เปลี่ยน
- **จำนวนคนในศูนย์:** จำนวนอ่านจาก view `occupancy` เดิม (`group=true`) รวมด้วย `inShelterFromStatusCounts` ไม่เรียก `listEvacuees()` (ใช้ทั้งแท็บนี้และแท็บ Food Sphere) · id ผู้พักพิงในศูนย์อ่านจาก `occupancy` แบบ `reduce=false`, `keys = IN_SHELTER_STATUSES`, ไม่ `include_docs` ใช้ `rows[].id` อ่านเฉพาะเมื่อแท็บนี้ต้องใช้ · จิตอาสาและเจ้าหน้าที่อ่านแบบเดิม · ผลรวม `occupancy` + จิตอาสา + เจ้าหน้าที่ ต้องเท่ากับ `countShelterPeople` บนข้อมูลเดียวกัน (CR-223)
- **แท็บและ error:** `one-time-demand-tab.svelte` คงการ์ดสรุป ตัวกรองจากการ์ด ช่องค้นหา และ "ดูเพิ่ม" ทีละ 25 แถวในเบราว์เซอร์ (CR-236) · view ไม่มี (404) หรืออ่านไม่สำเร็จ → alert "โหลดข้อมูลของแจกครั้งเดียวไม่สำเร็จ" เดิม ห้ามแสดง 0 · คง CR-236: ไม่อัปเดตสด อ่านตอนเปิดแท็บหรือเมื่อเกิน stale time (query key ไม่อยู่ใต้ prefix `logs`) · ลบ `listItemDistributions` และ export ใน barrel เมื่อไม่มีผู้ใช้อื่น
- **ความปลอดภัยข้อมูล:** view เก็บแค่ `item_id`, `recipient_id` และจำนวน (ไม่มี `household_id`, `override_reason`, `allergen_conflicts`, `notes` ฯลฯ) · คำขอยอดต่อสินค้า (`group_level=1`) ตอบกลับไม่มี `recipient_id` · คำขอผู้รับส่งเฉพาะ id ที่หน้ามีอยู่และตอบเฉพาะ id ในชุดนั้น · เปิดแท็บแล้ว response ไม่มีเอกสาร `distribution_log` และ `evacuee` ฉบับเต็ม (e2e ดัก network) · log ที่ถูก void หรือเอกสารที่ถูกลบหายจาก view เมื่อ index อัปเดต ไม่ต้องตามลบที่อื่น
- **เหตุผลที่เลือก view `_sum` แทน Mango `(type, item_id, status)`:** แท็บต้องการแค่ยอดรวมต่อสินค้าและผู้รับ distinct ที่ยังอยู่ในศูนย์ view ส่ง 1 แถวต่อสินค้า (Mango ส่ง ~2,000+ แถวต่อสินค้า) ส่ง id เฉพาะที่ client ถาม (Mango ส่ง `recipient_id` ของทุก log รวมคนที่ย้ายออก) กรอง `status ≠ voided` ใน map ได้ (`$ne` ใช้ช่วง index ไม่ได้) และอ่านจาก index อย่างเดียว ไม่อ่านเอกสาร · `qty_units` เป็นจำนวนเต็ม ผลรวมแม่นถึง ~9 × 10^11 หน่วยต่อสินค้า (VDU `parseDecimal4` บังคับทศนิยมไม่เกิน 4 หลัก) · นับคนใช้ view `occupancy` ที่มีอยู่และนิยาม "ในศูนย์" ตรงกับ key · ไม่ทำผ่าน BFF เพราะ client มีสิทธิ์อ่านอยู่แล้ว endpoint ใหม่ต้องใช้ admin credential เพิ่มพื้นที่เสี่ยงโดยไม่ลดข้อมูลที่ client เห็น
- **พฤติกรรมที่เปลี่ยน:** ตัวเลขบนหน้าจอเท่าเดิม ยกเว้นเอกสาร `evacuee` ที่ไม่ผ่าน guard `isEvacuee` แต่มี `current_stay.status` ในศูนย์ (เดิมไม่นับ หลังเปลี่ยน view `occupancy` นับ ตรงกับ dashboard ที่อ่าน view เดียวกัน) · ก่อน view deploy แท็บแสดง alert error
- **นอก CR นี้:** จิตอาสาและเจ้าหน้าที่ยังโหลดรายการทั้งศูนย์เพื่อนับ (ใช้ view ของส่วน E และ index ของส่วน D ได้ภายหลัง) · `listLotReservationClaims` ยังไม่วัด · ทำให้ "รับแล้ว" อัปเดตสด (CR-236 ไม่ทำ)
- **Deploy:** view เท่านั้น ไม่ต้อง `redeploy:access` · ถ้าโค้ดขึ้นก่อน แท็บแสดง error จนกว่า promote เสร็จ · index ของ view ใหม่มี 1 แถวต่อ log ที่ไม่ voided (~360,000 แถวในศูนย์ใหญ่) build ตอน warm ตาม lifecycle candidate/warm/promote เดิม

### ส่วน C — หน้าเคลื่อนไหวคลัง (#1545)

**Index และ view**
- index `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX`: `fields: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `ddoc` = `name` = `stock-ledger-by-occurred-at` มีแค่ 3 field ตัวกรองประเภท เหตุผลปรับยอด และคำค้นอยู่ใน selector เท่านั้น (ช่วงวันที่มีทุกคำขอและจำกัดจำนวนแถวที่ CouchDB ไล่ · `$in` / `$nor` / `$regex` ไล่ index ไม่ได้ · `_id` ตัดสินลำดับเมื่อ `occurred_at` เท่ากันให้ bookmark ไม่ซ้ำไม่ข้าม)
- view `stock_ledger_movements` (`_count`, value `null`) ใช้เฉพาะ `type = stock_ledger` ที่ `occurred_at` parse ได้ · `day` = `YYYY-MM-DD` หลังบวก +07:00 (เหมือน `registrations_by_date_status`) · `group` ต้องตรง `toLedgerRow().group` (`self_purchased` เมื่อ `lot.self_purchased = true` และ `reason = adjust` และ `adjust_reason = found` และ `qty` ไม่ขึ้นต้น `-` ไม่งั้นตาม `LEDGER_GROUP_BY_REASON` · `reason` นอก enum ไม่ emit) · key ห้ามมีค่าอื่นจากเอกสาร:

| key | emit เมื่อ | ใช้ทำอะไร |
| --- | --- | --- |
| `[group, '', day]` | ทุกแถว | การ์ด 5 ใบ ยอดรวมของตัวกรองประเภท |
| `['out', 'requisition', day]` | `reason = requisition` | hint "ครัวกลาง n" |
| `['adjust', 'written_off', day]` | `group = adjust` และ `qty` ขึ้นต้น `-` | hint "ตัดออก n" |
| `['adjust', 'reason:' + r, day]` | `group = adjust`; `r` = `adjust_reason` ถ้าอยู่ใน `adjustReasonSchema` ไม่งั้น `other` | ยอดรวมเมื่อเลือกเหตุผลปรับยอด |
| `['transfer', reason, day]` | `reason` ∈ `transfer_out`, `transfer_in` | hint "ส่งออก n · รับเข้า n" |
| `['in', 'donation_source', day, ref_id]` | `reason = donation` และมี `ref_id` | hint "จาก n ใบบริจาค" (นับ `ref_id` ไม่ซ้ำ) |
| `['self_purchased', 'item', item_id]` | `group = self_purchased` | รายการสินค้าที่มีล็อตซื้อเอง |

**อ่านรายการตามช่วงวันที่**
- แท็บเคลื่อนไหวคลังห้ามเรียก `useLedger()` / `listLedger()` / `allByType('stock_ledger')`
- ช่วงวันที่มาจาก `resolveDayRange(parseLedgerParams(...))` แปลงเป็น `occurred_at` แบบวันกรุงเทพ: `$gte` = `from`T00:00:00+07:00, `$lt` = วันถัดจาก `to` T00:00:00+07:00 (แปลงเป็น ISO UTC `…Z`) ด้านที่เป็น `null` ไม่ใส่ ช่วง "ทั้งหมด" ใช้ `occurred_at: { $gt: null }`
- selector `type: 'stock_ledger'` + ช่วงวันที่ + ตัวกรอง **รวมทุกเงื่อนไขด้วย `$and`** (เหตุผลปรับยอด "อื่น ๆ" และคำค้นต่างก็เป็น `$or` เมื่อเลือกพร้อมกันต้องไม่ทับกัน) · `sort: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `use_index: 'stock-ledger-by-occurred-at'`, `limit: 50` ไม่ใช้ `skip` · ลำดับ = `occurred_at` ใหม่ → เก่า แล้ว `_id` มาก → น้อย
- ประเภท → `reason`: `in` = `$in [receive, donation, distribution_return]` · `out` = `$in [distribute, requisition]` · `transfer` = `$in [transfer_out, transfer_in]` · `self_purchased` = เงื่อนไขซื้อเองของ `group` ตาม view · `adjust` = `reason: 'adjust'` และ `$nor` เงื่อนไขซื้อเอง
- เหตุผลปรับยอด (เฉพาะ `type = adjust`): ค่าอื่นนอกจาก `other` → `adjust_reason: <ค่า>` · `other` → `$or: [{ adjust_reason: { $exists: false } }, { adjust_reason: { $nin: <enum ที่ไม่ใช่ other> } }]`
- คำค้น `q`: `$or` ของ `$regex` บน `ref_id`, `lot.lot_no`, `lot.note`, `lot.storage_zone`, `note`, `created_by` · `item_id $in` สินค้าที่ชื่อมีคำค้น (จาก `useSupplyItems` + `useItemMasters`) · `lot.storage_point_id $in` จุดเก็บที่ชื่อมีคำค้น · `reason: 'adjust'` ร่วมกับเหตุผลปรับยอดที่ป้ายภาษาไทยมีคำค้น · `ref_id $regex ^<prefix>:` ของชนิดเอกสารที่ป้ายมีคำค้น
- **ค้นชื่อผู้บริจาค:** แปลงคำค้นด้วย `normalizeDonorNameKey` (วันนี้ยังไม่ export ผ่าน barrel ของ `donations` ต้องเพิ่ม ตามกติกา barrel) แล้วอ่าน view `donation_received_by_name` ด้วยคีย์แบบเดียวกับ `received-search.ts` (CR-214): `startkey=[q, {}]`, `endkey=[q]`, `descending=true` ตรงทั้งชื่อหรือทั้งคำ ไม่ `include_docs` (ต้นแบบอ่านทีละหน้าพร้อมเอกสาร ส่วนนี้ต้องการแค่ `_id`) · **อ่านวนทีละ 1,000 แถวจนหมด** ตามกติกา "การอ่านที่ต้องครบ" (หน้าถัดไปใช้ `startkey` / `startkey_docid` ของแถวสุดท้าย และ `skip=1`) ได้ `_id` ใบบริจาคครบทุกใบที่ตรง แล้วเพิ่ม `ref_id $in` เข้า `$or` ของคำค้น · **เพดานนิรภัย 2,000 ใบ:** ถ้าตรงเกิน 2,000 หยุดอ่าน ใช้ 2,000 ใบล่าสุดที่อ่านได้ และแสดงหมายเหตุใต้ช่องค้นหา "ผลค้นชื่อผู้บริจาคแสดงจากใบบริจาค 2,000 ใบล่าสุดที่ตรง พิมพ์ชื่อให้เจาะจงขึ้นเพื่อดูใบเก่ากว่า" · ไม่พบชื่อ = ไม่เพิ่มเงื่อนไข · ไม่กรองช่วงวันที่ที่คีย์ของ view (`received_at` ของใบบริจาคไม่รับประกันตรงกับ `occurred_at` ของแถว เช่น บันทึกรับย้อนหลัง ตัดใบที่ควรตรงออกได้) · ระหว่างอ่านแสดง skeleton และตัวหมุน "กำลังค้นชื่อผู้บริจาค…" ใต้ช่องค้นหา ห้ามแสดง "ไม่พบรายการ" ก่อนอ่านเสร็จ · อ่านชื่อล้ม: ห้ามแสดงผลที่ไม่มีเงื่อนไขชื่อเหมือนค้นสำเร็จ แสดง error ในพื้นที่ค้นหาตามข้อกำหนดร่วม · รายการ `_id` เก็บเป็น query ของ TanStack Query ใต้ `operationsKeys.ledger()` key มีคำค้นที่ normalize แล้ว เปลี่ยนหน้าไม่อ่าน view ซ้ำ (ใบบริจาคที่เพิ่งรับหลังอ่านรายการ `_id` แล้วอาจไม่ขึ้นจนกว่าจะเปลี่ยนคำค้นหรือโหลดหน้าใหม่ ยังไม่ได้ตรวจกลไก invalidate ของ ledger ตอน implement ให้ตรวจและผูกถ้ามี) · อ่านเฉพาะ key และ `_id` ไม่อ่านเอกสาร `donation` · ต้องมีเทสต์: ชื่อตรงเกิน 1,000 ใบ (ลูปอ่านครบทุกหน้าของ view) · เกิน 2,000 ใบ (หยุดพร้อมป้าย) · ผู้บริจาคที่ใบล่าสุดอยู่นอกช่วงวันที่ ค้นช่วงที่มีใบเก่าแล้วต้องเจอ · คำเดียวที่ตรงชื่อหลายคน ได้ใบของทุกคน · อ่านชื่อล้มแล้วไม่แสดงผลเหมือนสำเร็จ · ระหว่างโหลดไม่ขึ้น "ไม่พบรายการ"
- **ข้อจำกัดที่ทราบของการค้นชื่อผู้บริจาค:** เวลาของ `_find` ที่มี `ref_id $in` โตตามจำนวนแถวในช่วงวันที่ที่เลือก คูณจำนวนรหัส (กรณีแย่สุด คือไม่มีแถวตรงเลยหรือแถวที่ตรงอยู่ท้ายสุดของการเรียง ต้องไล่เกือบทั้งช่วง) · วัดบน CouchDB ในเครื่อง ข้อมูลสังเคราะห์ ไม่มีเครือข่าย รันครั้งเดียวต่อจุด: รหัส 2,000 ตัว ledger 5,000 แถว 1.05 วินาที, 20,000 แถว 4.05 วินาที, 60,000 แถว 13.32 วินาที · รหัส 50–200 ตัวเพิ่มเวลาจากการค้นข้อความอย่างเดียวราว 0–1 วินาที (ค้นข้อความ `$regex` 6 field อย่างเดียว ไม่มีใครตรง ใช้ 3.78 วินาทีที่ 60,000 แถว และ 9.36 วินาทีที่ 150,000 แถว ซึ่งเป็นการไล่ช่วงวันที่ที่มีอยู่แล้วโดยไม่เกี่ยวกับชื่อผู้บริจาค) · ที่ขนาดของ CR (ledger ทั้งศูนย์ 4,000–6,000 แถว) ไม่น่าถึง 2 วินาที (ประมาณจากตาราง ยังไม่ได้วัดที่ขนาดนั้นกับ `$regex`) · **เมื่อไหร่ต้องกลับมาแก้:** ledger ต่อศูนย์เกินราว 20,000 แถว หรือวัดบน staging แล้วค้นชื่อผู้บริจาคเกิน 5 วินาที (เกณฑ์ที่ผู้ approve เสนอ ไม่ได้วัดจากผู้ใช้) ให้ลดเพดานรหัส หรือเปลี่ยนเป็น view ที่ใช้ `ref_id` ของแถว ledger เป็นคีย์ (วัดแล้วเฉพาะขั้นแปลงรหัสใบบริจาคเป็นรหัสแถว 0.05 วินาทีที่ 60,000 และ 150,000 แถว ยังไม่ได้ออกแบบการรวมผลกับคำค้นอื่นและการแบ่งหน้า) · Mango index บน `(type, ref_id)` ลองแล้วไม่ช่วย (ยังไล่ทั้งช่วง)
- หน้าถัดไปใช้ `bookmark` ของหน้าก่อน (cache) หน้าที่ยังไม่มี bookmark (เปิดจาก `?lpage=n`, reload, กดเลขหน้าตอนไม่มีคำค้น) ส่งคำขอเดียว `fields: ['_id']`, `limit: (n − 1) × 50` เอา bookmark แล้วอ่านหน้า n · ถ้าได้ `_id` น้อยกว่า `(n − 1) × 50` แสดงหน้าสุดท้ายแทนหน้าว่าง · เปลี่ยนตัวกรองแล้วกลับหน้า 1
- **สถานะโหลด:** ทุกการอ่านที่ผู้ใช้ต้องรอ (รายการ, การ์ด 5 ใบและ hint, ตัวเลข "จาก N", ค้นชื่อผู้บริจาค, เปลี่ยนหน้า) แสดง skeleton (`components/ui/skeleton`) ของโครงที่กำลังรอ พร้อมตัวหมุนและข้อความ "กำลังโหลดข้อมูล…" (`components/loading-screen.svelte` เมื่อรอทั้งพื้นที่, `Loader2` + `animate-spin` ข้างข้อความเมื่อรอเฉพาะส่วน เช่นใต้ช่องค้นหา ข้างตัวเลข "จาก N") ห้ามแสดง 0, "ไม่พบรายการ" หรือ "ยังไม่มีรายการ" ก่อนอ่านเสร็จ ปุ่มก่อนหน้า/ถัดไปปิดเฉพาะระหว่างอ่านหน้ารายการเอง (ตัวเลข "จาก N" ที่กำลังโหลดไม่ปิดปุ่ม) ส่งออก CSV ปิดระหว่างอ่าน
- **ที่มาของเพดานแถว (วิธีคำนวณ ใช้ปรับค่าตอน implement):** **เพดานแถว = (เวลาที่ยอมรับ ÷ (เวลาเซิร์ฟเวอร์ต่อหน้า + RTT)) × แถวต่อหน้า** · วัดบน CouchDB ในเครื่อง ข้อมูลสังเคราะห์ อ่าน view 1,000 แถวต่อหน้า 31 หน้า (30,000 แถว) median 22 ms สูงสุด 43 ms รวม 0.73 วินาที (ไม่มีเครือข่าย) · สมมติ RTT 100 ms: หน้าละราว 0.12 วินาที → 20,000 แถว = 20 หน้า ≈ 2.4 วินาที, ที่ RTT 300 ms ≈ 6.4 วินาที จึงใช้ 20,000 กับรายชื่ออาสาส่วน E · CSV อ่านหน้าละ 200 แถว งบ 30 วินาที ÷ 0.12 = 250 หน้า × 200 = 50,000 แถว · **ข้อควรระวัง:** การอ่าน view ครั้งแรกหลัง deploy ต้องสร้าง index (30,000 เอกสารใช้ 3.7 ถึง 4.4 วินาทีในเครื่อง ศูนย์ที่ข้อมูลมากใช้นานกว่านี้) ต้อง warm view ตอน deploy ตามข้อ Deploy · ค่า RTT และเวลา `_find` บน staging ต้องวัดซ้ำตอน implement แล้วคำนวณเพดานใหม่ด้วยสูตรนี้
- **การอ่านที่ต้องครบ (ใช้ทุกจุดที่อ่าน "ทั้งหมดที่ตรง" ใน CR นี้):** วน `_find` / view ทีละ 1,000 แถวด้วย `bookmark` หรือ `startkey_docid` จนหน้าสั้นกว่า 1,000 · ห้ามเรียก `_find` โดยไม่ใส่ `limit` (CouchDB ตอบแค่ 25 แถวเมื่อไม่ใส่) · ระหว่างอ่านแสดง skeleton และข้อความความคืบหน้า "อ่านแล้ว n รายการ…" · มีเพดานนิรภัยต่อจุด (ค่าตั้งต้นด้านล่าง ปรับตามผลวัดตอน implement) ถ้าถึงเพดาน หยุดอ่าน แสดงผลเท่าที่ได้พร้อมป้ายบอกว่าไม่ครบ และคำแนะนำให้ทำให้เจาะจงขึ้น (ช่วงวันที่แคบลง) ห้ามตัดเงียบ ๆ · เพดานตั้งต้น: ค้นชื่อผู้บริจาค 2,000 ใบ (เกินแสดงผลจากใบล่าสุดพร้อมป้าย) · ส่งออก CSV 50,000 แถว (เกินหยุดที่ 50,000 แถวล่าสุดและแจ้งในกล่องส่งออกก่อนดาวน์โหลด ไม่เปลี่ยนรูปแบบไฟล์) · รายชื่ออาสาในแท็บส่วน E 20,000 คนต่อศูนย์
- ไม่มีแถวในหน้าแรก: `_find` `{ type: 'stock_ledger', occurred_at: { $gt: null } }` `limit: 1` เพื่อเลือกข้อความ "ยังไม่มีรายการเคลื่อนไหวคลังในระบบ" หรือ "ไม่พบรายการตามตัวกรองที่เลือก"
- query key อยู่ใต้ `operationsKeys.ledger()` · `ledger-url-state.ts` ไม่เปลี่ยน (key, default `today`, `LEDGER_PAGE_SIZE = 50`, `resolveDayRange`)

**ตัวเลขบนการ์ดและยอดรวม**
- การ์ด 5 ใบและ hint อ่านจาก view ในคำขอเดียว `POST …/_design/app/_view/stock_ledger_movements/queries` หนึ่ง query ต่อ key prefix (`[group, '']` ×5, `['out','requisition']`, `['adjust','written_off']`, `['adjust','reason:*']` ×7, `['transfer', …]` ×2) ด้วย `startkey [..., from]` / `endkey [..., to]` (`reduce=true`) ช่วงที่เปิดด้านใดใช้ `startkey [...]` / `endkey [..., {}]`
- **prefix ใบบริจาค `['in','donation_source']` ยาว 4 ช่อง (`day` แล้วตามด้วย `ref_id`)** อ่านด้วย `group_level=4` และ **`endkey` ต้องเป็น `[..., to, {}]` เสมอ** (ไม่ใช่ `[..., to]`) เพราะใน CouchDB array ที่สั้นกว่าเรียงก่อน array ที่ยาวกว่า `[..., to]` จะตัดแถววัน `to` ทิ้ง ช่วง "วันนี้" (from = to) จะได้ 0 ใบเสมอ แล้วนับ `ref_id` ไม่ซ้ำฝั่ง browser · key อื่นของ view ยาว 3 ช่อง ใช้ `to` ตรง ๆ ได้ · ต้องมีเทสต์ช่วง from = to ที่มีใบบริจาควันนั้น
- "จาก N รายการ" และเลขหน้า: **แสดงเฉพาะเมื่อไม่มีคำค้น** — `type = all` ใช้ผลรวม `[group, '']` 5 ตัว, `type = g` ใช้ `[g, '']`, `type = adjust` + เหตุผล `r` ใช้ `['adjust','reason:r']` · **มีคำค้น: ไม่แสดง "จาก N" และไม่นับ** footer เหลือ "แสดง a–b" กับปุ่มก่อนหน้า/ถัดไป (ไม่มีเลขหน้า เพราะไม่รู้จำนวนหน้ารวม) · มีหน้าถัดไปเมื่อหน้านี้ได้ครบ 50 แถว ถ้าหน้าถัดไปว่าง (หน้านี้พอดี 50 แถวสุดท้าย) ปิดปุ่มถัดไปและอยู่หน้าเดิม · `?lpage=n` ยังเปิดตรงได้ด้วยวิธี bookmark ข้างบน
- view ไม่มีหรือ `tent_view.version` ไม่ตรง manifest: การ์ดแสดง "—" ไม่แสดง 0 footer ไม่แสดง "จาก N" และ toast ครั้งเดียวว่าข้อมูลสรุปยังไม่พร้อม รายการ `_find` ยังใช้ได้

**ป้ายเลขอ้างอิง ส่งออก และสรุปยอดซื้อเอง**
- `useLedgerRefLabels` รับ `ref_id` ของแถวในหน้าปัจจุบันเท่านั้น (ไม่เกิน 50) · ปุ่มส่งออก CSV อ่านทุกแถวของตัวกรองปัจจุบันตอนกดเท่านั้น วน `_find` เดียวกับรายการทีละ 200 แถวด้วย `bookmark` ผลไม่เก็บใน query cache ปุ่ม disable ระหว่างอ่านและแสดง "กำลังส่งออก n แถว…" ถึง 50,000 แถวหยุดและแจ้งในกล่องส่งออกว่าไฟล์มีแค่ 50,000 แถวล่าสุด ให้ย่อช่วงวันที่ รูปแบบ CSV เท่าเดิม
- สรุปยอดซื้อเอง อ่านเมื่อเปิด accordion เท่านั้น: รายการสินค้าที่มีล็อตซื้อเองจาก view (`startkey ['self_purchased','item']`, `endkey ['self_purchased','item',{}]`, `group_level=3`) แล้วประวัติของสินค้าเหล่านั้นด้วย `listLedgerByItems(itemIds)` เดิม (index `ledger-type-itemid-idx`) คำนวณด้วย `summarizeSelfPurchased` เดิม ไม่แก้สูตร ห้ามใช้ `_sum` ของ CouchDB กับ `qty` (§2.1: คำนวณด้วย Decimal ฝั่ง client) · เปลี่ยนช่วงวันที่ไม่อ่าน DB ใหม่

**ความปลอดภัยข้อมูล:** เปิดแท็บแล้ว browser อ่านเอกสาร `stock_ledger` เฉพาะแถวในหน้า และเอกสารต้นทาง (`donation`, `requisition_ticket`, `meal_service`, `stock_transfer`) เฉพาะ `ref_id` ของแถวในหน้า (e2e ดัก network) · view ไม่เก็บข้อความอิสระหรือชื่อบุคคล key มีแค่รหัสกลุ่ม วันที่ `ref_id` `item_id` · CSV ยังกัน formula injection ด้วย `csvCell` เดิม

**พฤติกรรมที่เปลี่ยน:** คำค้นไม่ตรงข้อความป้ายของเอกสารต้นทางแล้ว (วันนี้ `ledger-view.ts` เทียบข้อความป้ายใน browser ด้วย `includes` พิมพ์ส่วนของคำก็เจอ) ค้นได้: ชนิดเอกสาร (`ใบบริจาค` ฯลฯ), `ref_id`, **ชื่อผู้บริจาคแบบตรงทั้งชื่อหรือทั้งคำ** (ตามกติกา normalize ของ view `donation_received_by_name` ไม่ใช่ส่วนของคำ พิมพ์ "ป้า" ไม่เจอ "ร้านป้าแดง" ตามนิยามของ view ยังไม่ได้ลองกับข้อมูลจริง) · เลขตั๋วเบิก, `RCV-…`, "SH001 → SH002" ค้นไม่ได้แล้ว · ตอนมีคำค้นไม่แสดง "จาก N" และเลขหน้า (เหลือ "แสดง a–b" กับปุ่มก่อนหน้า/ถัดไป) · หน้าที่ n เปิดตรงส่ง 2 คำขอ · แถวใหม่ระหว่างดูอาจเลื่อนไป 1 แถว (bookmark อิงตำแหน่ง) · ขอบวันใช้เวลากรุงเทพ

**นอก CR นี้:** ผู้เรียก `useLedger()` ที่ยังโหลด ledger ทั้งศูนย์ (`stock-table.svelte`, ฟอร์มเบิก/ปรับยอด/ตรวจนับ/รวมสินค้า, `PhysicalLotPicker.svelte`, `ticket-detail.svelte`, `food-sphere-stock-tab.svelte`, `listLedgerByItem`) เสนอแยกตาม #1502 · สรุปซื้อเองยังอ่านประวัติทั้งหมดของสินค้าที่เคยมีล็อตซื้อเอง

**Deploy:** index (`redeploy:access`) → view → โค้ด · ถ้าโค้ดขึ้นก่อน index `_find` ที่มี `sort` ตอบ error ถ้าก่อน view การ์ดแสดง "—" · CouchDB build index ครั้งแรกบนศูนย์ที่มี ledger มากใช้เวลาตอน warm

### ส่วน D — Mango index ของหน้าจิตอาสา (#1534, #1605)

- เพิ่ม index 5 ตัวใน DB `shelter_*` (ชนิด `json`, `ddoc` = `name`, ชื่อขึ้นต้น `volunteer-`, 1 ddoc ต่อ 1 index เพื่อให้ rollback ระบุเป้าหมายได้ ถ้าไม่ระบุ CouchDB ตั้ง ddoc เป็น hash) ประกาศเป็น `VOLUNTEER_MANGO_INDEXES` ใน `shelter-access-design.ts` พร้อม `VOLUNTEER_MANGO_WARMUP_SELECTORS`:

| ชื่อ | fields | ใช้กับ |
| --- | --- | --- |
| `volunteer-type-date` | `type`, `date` | ตัวเลขบนหัว hub และตารางกะรายวัน `list({ date })` |
| `volunteer-assignment-type-date-status` | `type`, `date`, `status` | ตารางกะ: วันที่ + สถานะ, นับต่อสถานะ |
| `volunteer-assignment-type-date-shift` | `type`, `date`, `shift` | ตารางกะ: วันที่ + ช่วงกะ |
| `volunteer-type-volunteer` | `type`, `volunteer_id` | เช็คเอาต์ (หากะอื่นที่คนเดียวกันยังเช็คอิน), กะและใบสมัครของอาสาหนึ่งคน (ใช้ร่วมสองชนิดเอกสาร) |
| `volunteer-type-job` | `type`, `job_id` | assignment และใบสมัครทั้งหมดของงานหนึ่ง (ใช้ร่วมสองชนิดเอกสาร) |

- ไม่เพิ่ม `(type, status)`: `referral-type-status-idx` มี fields นี้อยู่แล้วในทุก DB `shelter_*` (query ปิดกะอัตโนมัติ `{type: 'shift_assignment', status: 'checked_in'}` #1604 ใช้ตัวนั้น) · ไม่ลบหรือเปลี่ยน index เดิม ไม่สร้าง index ที่ fields ซ้ำกับของเดิม
- ทุกเส้นทางสร้างศูนย์/ศูนย์เดิมต้องได้ index ครบ: `provisioner.ts` เรียก `deployVolunteerMangoIndexes` ใน `shelters.admin.ts` (ศูนย์ใหม่) · `registry-shelters.ts` (seed) · `redeploy-access.ts` (ศูนย์เดิมและศูนย์ External ที่ `provisioner.ts` สร้างเป็น DB เปล่าตาม CR-252) การรันซ้ำต้องไม่ error (`POST /_index` ตอบ `exists`)
- warm-up: ทุก index ต้องมี selector ใน `VOLUNTEER_MANGO_WARMUP_SELECTORS` และ `redeploy-access.ts` warm-up ครบหลังสร้าง (`warmUpVolunteerMangoIndexes` แบบ `warmUpKioskLookupMangoIndexes` ของ CR-229) · `provisioner.ts` และ seed ไม่ต้อง warm-up เพราะ DB ยังว่าง
- **ลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่า** (13 ตัว) ใน `volunteer.repository.ts` พร้อมคอมเมนต์หัว ใน PR เดียวกับที่ประกาศชุดใหม่ หลัง merge ต้องมี `VOLUNTEER_MANGO_INDEXES` ที่เดียว ชุดเก่าไม่เคย deploy จึงไม่ต้องลบอะไรใน DB · ไม่มีตัวไหนย้ายตามชื่อเดิม: ที่ fields ซ้ำใช้ชื่อใหม่ (`shift-assignment-type-date-shift-idx` → `volunteer-assignment-type-date-shift`; ชุด `job_id` / `volunteer_id` + `status` → `volunteer-type-job` / `volunteer-type-volunteer`) ที่เหลือ (`volunteer-type-status-idx` ซ้ำ `referral-type-status-idx`; `job-type-shelter-status-idx`; `shift-assignment-type-duty-window-idx`; `tracking_token`, `tracking_token_hash`, `phone_hash` ของ 5 ตัว) ไม่เอาเพราะไม่มี query ในตารางข้างล่าง · ค้น `tracking_token` / `phone_hash` วันนี้เป็น `_find` ที่ไม่มี index อยู่แล้ว ลบแล้วไม่ช้าลง ถ้าต้องมี index ให้ query เหล่านี้เพิ่มผ่าน CR
- **ทุก query ในตารางนี้ต้องได้ index ที่ไม่ใช่ `_all_docs`** เมื่อตรวจด้วย `_explain` (ตรวจบน CouchDB ในเครื่อง 2026-11-29 · แถว `date, shift` และแถวส่วน E ตรวจเพิ่ม 2026-12-18):

| selector | index ที่ CouchDB เลือก |
| --- | --- |
| `{type: 'shift_assignment', date}` · `{type: 'shift_assignment', date: {$in}}` (หน้ามอบหมาย) | `volunteer-type-date` |
| `{type: 'shift_assignment', date, status}` | `volunteer-assignment-type-date-status` |
| `{type: 'shift_assignment', date, shift}` | `volunteer-assignment-type-date-shift` |
| `{type: 'shift_assignment', status: 'checked_in'}` · `{type: 'job_application', status: 'pending_review'}` · `{type: 'volunteer', status: 'active'}` + `fields` (หัว hub) | `referral-type-status-idx` |
| `{type: 'shift_assignment', volunteer_id, status}` | `referral-type-status-idx` หรือ `volunteer-type-volunteer` (field นำหน้าเท่ากัน CouchDB เลือกเอง) |
| `{type: 'shift_assignment', job_id, shift_id: {$in}}` · `{type: 'shift_assignment' หรือ 'job_application', job_id: {$in}}` (กระดานงาน ตัวเลือกกะ) · `{type: 'job_application', job_id}` + `fields` (แท็บผู้สมัคร) | `volunteer-type-job` |
| `{type: 'job_application', volunteer_id}` | `volunteer-type-volunteer` |
| `{type: 'volunteer', created_at: {$gt: null}}` + ค้นข้อความ / `source` / `personnel_type` / `skills $elemMatch` (ส่วน E) | `referral-list-created-asc-idx` (มีอยู่แล้ว ไม่ใช่ index ของชุดนี้) |

- โค้ดไม่ใช้ `use_index` / `allow_fallback: false` เพราะ selector ของ `list()` ประกอบตามตัวกรองหลายแบบ ถ้า query ใหม่ต้องกรองด้วย field ที่ index ชุดนี้ไม่รองรับ ให้แก้รายการ index และตารางนี้ใน PR เดียวกัน
- **เช็กตอน rollout:** `_find` ที่ไม่มี index จะตอบสำเร็จพร้อม `warning` ไม่ error จึงต้องตรวจด้วย `_explain` ว่าไม่ใช่ `_all_docs` และ `redeploy:access` รายงาน "0 created, 5 existing" เมื่อรันซ้ำ
- `schema.md`: แก้ `**Index:**` ของ §2.9 และ §2.18 และแถว §7 ให้ตรงกับชุดนี้
- **ไม่กระทบ:** รูป doc, `schema_v`, `validate_doc_update`, สิทธิ์, UI · ศูนย์ละ 5 index เพิ่มใช้ดิสก์และเวลาเขียนเล็กน้อย
- **Deploy:** รัน `redeploy-access.ts --write --confirm` ให้ index ขึ้นครบ **ก่อน** deploy โค้ด #1605/#1534 (ถ้าโค้ดขึ้นก่อน หน้าจิตอาสาอ่านทั้ง DB เงียบ ๆ) ที่ central ก่อน edge (edge ได้ ddoc ผ่าน replication ไม่มี warm-up query แรกบน edge รอ CouchDB สร้าง index) · dev ที่เคยสร้าง index มือไว้ (ddoc เป็น hash และมี `volunteer-assignment-type-job` / `volunteer-application-type-job` ซ้ำ) ต้องลบแล้วรัน `redeploy-access.ts` ใหม่ · rollback: `DELETE /{db}/_index/_design/{ddoc}/json/{name}` (`{ddoc}` = `{name}`) ถ้าลบ โค้ดยังทำงานแต่อ่านทั้ง DB

### ส่วน E — แท็บรายชื่อและการอนุมัติอาสา (#1635)

**View**
- view `volunteer_people` ใน `_design/app` (`_count`) ใช้เฉพาะ `type = volunteer` · key มีแค่ ชื่อกลุ่ม ตัวเลขลำดับ และ `_id` ห้ามมีค่าอื่นจากเอกสาร value `null`
- **"ต้องตรวจ"** = สถานะตัวตนไม่ใช่ `verified` (`identity_verification.status` หรือ `identity_verified` ถ้าไม่มี) **หรือ** มีทักษะที่ entry ใน `skill_verifications` เป็น `pending` **และทักษะนั้นยังอยู่ใน `skills` ของเอกสาร** (อาสาที่เอาทักษะออกจากโปรไฟล์ตัวเองจึงไม่ค้างในกลุ่มต้องตรวจ)
- แต่ละเอกสาร emit: `['all', rank, _id]` ทุกคน (rank 0 = ต้องตรวจและ active, 1 = พร้อมและ active, 2 = ปิดใช้งาน) · `['pending', closed, _id]` ถ้าต้องตรวจ · `['ready', closed, _id]` ถ้าไม่ต้องตรวจ · `['pending:identity', closed, _id]` ถ้าตัวตนยังไม่ผ่าน · `['pending:skill', closed, _id]` ถ้ามีทักษะรอตรวจ (`closed` = 1 เมื่อ `status = inactive` ไม่งั้น 0)
- ตัวเลขบนแท็บและชิปทั้งหมดอ่านด้วยคำขอเดียว `group_level=1`

**ทักษะรอตรวจบนเอกสาร**
- เมื่อเขียน `skills` ทักษะที่เป็นทักษะควบคุมตาม catalog ของศูนย์ (`volunteer_skills`, category `controlled`) และยังไม่มี entry ใน `skill_verifications` ต้องได้ entry `{ status: 'pending' }` ในการเขียนครั้งเดียวกัน entry เดิม (`verified` / `rejected` / `pending`) ไม่แตะ · จุดที่ต้องทำ: `VolunteerRemoteRepository.create` และ `.update` (walk-in, ลงทะเบียนโดยเจ้าหน้าที่, dialog จัดการข้อมูล) และ worker `volunteer_profile_updates.py` (อาสาแก้ทักษะจากพอร์ทัล) จุดที่ทำอยู่แล้วคงเดิม
- สคริปต์ `pnpm backfill:volunteer-skill-review` เติม entry ให้เอกสารเดิมทุกศูนย์ dry-run เป็นค่าเริ่มต้น `--write` จึงเขียน รันซ้ำได้ (รอบสองไม่มีอะไรเปลี่ยน) read-modify-write ตาม `_rev` ไม่แตะ field อื่น
- หน้าแก้ catalog `volunteer_skills` เติม entry ทันทีหลังบันทึกสำเร็จเมื่อเพิ่มทักษะเข้าหมวดควบคุม (เฉพาะศูนย์ที่ catalog นั้นมีผลและผู้ใช้มีสิทธิ์เขียน): หาเอกสารที่มีทักษะนั้นด้วย `_find` (`skills` `$elemMatch` `$in`) ทีละไม่เกิน 50 เขียนด้วย `_bulk_docs` ตาม `_rev` เอกสารที่อ่านมาใช้เขียนเท่านั้น ไม่เก็บใน cache ไม่เก็บใน web storage ไม่แสดงบนหน้าจอ · หน้าแสดงความคืบหน้า (เติมแล้ว n จาก m คน) ถ้าล้มกลางทาง (ปิดหน้า เน็ตหลุด `409`) แจ้ง toast และมีปุ่ม "เติมต่อ" ที่รันซ้ำได้ โดยผลหลัง "เติมต่อ" ต้องเท่ากับการรันเต็มรอบเดียว
- ทักษะที่ถูกเลิกเป็นทักษะควบคุม: worker ลบ entry `pending` ของทักษะนั้น entry `verified` / `rejected` คงไว้เป็นประวัติ และเขียน audit log ต่อเอกสาร (ระบุ code ทักษะ ไม่มีข้อมูลส่วนบุคคล) ทำใน worker process เดิมเท่านั้น เป็น handler บน `_changes` feed ที่ worker อ่านอยู่แล้ว เมื่อเห็นเอกสาร `config:volunteer_skills` เปลี่ยน ไม่เพิ่ม container, process หรือ feed ใหม่ · ประมวลผลทีละไม่เกิน 50 เอกสาร (`_find` เฉพาะเอกสารที่มี entry `pending` ของทักษะนั้น, `_bulk_docs` ตาม `_rev`) รันซ้ำได้โดยไม่เปลี่ยนอะไร

**แท็บรายชื่อ**
- ไม่มีตัวกรองอื่น: อ่านหน้าจาก view ด้วย `startkey`/`endkey` ของแท็บ, `limit = 10`, `skip = (หน้า − 1) × 10`, `reduce=false`, ไม่ `include_docs` แล้วอ่านเอกสารเต็มของ `_id` ในหน้าด้วย `_all_docs` `keys`
- มีตัวกรองอื่น: อ่าน `_id` ทั้งหมดของแท็บจาก view (`reduce=false` ไม่ `include_docs`) แล้วตัดด้วย `_id` ที่ตรงตัวกรอง คงลำดับของ view แบ่งหน้าจากรายการ `_id` แล้วอ่านเอกสารเต็มเฉพาะหน้า · ค้นหา ทักษะ ช่องทาง ประเภทบุคลากร: `_find` `type = volunteer` + `created_at: { $gt: null }` + เงื่อนไข (`source`, `personnel_type`, `skills $elemMatch`, ค้นข้อความด้วย `$or` ของ `$regex` บน `first_name` `last_name` `nickname` `phone` `volunteer_code` `occupation`) `fields: ['_id']` **และ `limit: 1000` วน `bookmark` จนหน้าสั้นกว่า 1000 (ไม่ใส่ `limit` จะได้แค่ 25 แถว) ตามกติกา "การอ่านที่ต้องครบ" เพดาน 20,000 คน** · `created_at: { $gt: null }` ทำให้ CouchDB ใช้ index `referral-list-created-asc-idx` `(type, created_at)` ที่มีอยู่แล้วในทุก DB `shelter_*` อ่านเฉพาะเอกสาร `volunteer` ไม่ใช่ทั้ง DB (ไม่เพิ่ม index ใหม่: ลอง index `(type)` ตัวเดียวบน CouchDB ในเครื่อง 2026-12-18 แล้ว index นั้นแย่ง query ของส่วน D สองแบบไปจาก `volunteer-type-date` และ `volunteer-type-job` คือ `date: {$in}` กับ `type: {$in}` + `job_id: {$in}`) · เอกสาร `volunteer` ทุกใบมี `created_at` (field บังคับของ `BaseDoc`) ใบที่ไม่มีจะไม่ขึ้นในผลค้นหา · V-xxx และเบอร์โทรยังตรงแบบเดิม (ไม่สนขีด/ช่องว่าง) · ตัวกรองบัญชีใช้ `_id` จาก `useShelterVolunteerAccounts` ตัวกรองกะวันนี้ใช้ `volunteer_id` จาก `useTodayAttendance` ไม่อ่านโปรไฟล์เพิ่ม
- เอกสารที่แสดงในตารางใช้ `fields` ไม่รวม `national_id`, `national_id_hash`, `phone_hash`, `tracking_token`, `tracking_token_hash` (dialog ที่ต้องใช้อ่านเอกสารเต็มของคนนั้นตอนเปิด) · หน้าที่เกินหน้าสุดท้ายแสดงหน้าสุดท้าย · เปลี่ยนตัวกรองแล้วกลับหน้า 1
- **เหตุผลที่ใช้ `skip` บน view ได้ ทั้งที่ A และ C ห้าม:** ที่ห้ามคือ `skip` ของ Mango `_find` ซึ่ง CouchDB อ่านเอกสารเต็มของทุกแถวที่ข้ามมาตรวจ selector ส่วน `skip` บน view แบบ `reduce=false` ไม่ `include_docs` เดินข้ามแถวใน index อย่างเดียว แต่ละแถวมีแค่ key กับ `null` ไม่อ่านเอกสารและไม่มีข้อมูลส่วนบุคคล · แท็บใช้ `PaginationControls` แบบเลขหน้า กดข้ามไปหน้า n ได้ `bookmark` / `startkey` ทำไม่ได้ถ้าไม่รู้ key แถวแรกของหน้านั้น · ไม่แพงกว่าวิธีข้ามหน้าของส่วน C จำนวนแถวที่ข้ามสูงสุด = จำนวนอาสาในแท็บของศูนย์เดียว · มีตัวกรองอื่นไม่ใช้ `skip` เพราะอ่าน `_id` ทั้งแท็บมาตัดก่อนแบ่งหน้าอยู่แล้ว
- **เหตุผลที่ใช้ view แทนการเก็บ flag บนเอกสาร (ตัดสิน 2026-12-05):** เอกสาร `volunteer` ถูกเขียนจากอย่างน้อย 7 จุด (repository ฝั่งเว็บ, BFF สมัครงาน, BFF เช็คอินพอร์ทัล, worker Python 3 ตัว, seed/สคริปต์ migrate) flag ต้องคำนวณให้ตรงทุกจุด และ "ทักษะที่ต้องมีใบรับรอง" มาจาก catalog ที่ SM แก้ได้ทุกเมื่อ flag จะเก่าทันที · Mango จัดเรียงตามค่าที่คำนวณข้าม field และนับจำนวนไม่ได้

**ความปลอดภัยข้อมูล:** view ไม่เก็บข้อมูลส่วนบุคคล (key มีแค่กลุ่ม ลำดับ `_id`) ลบหรือแก้เอกสารแล้วแถวหายเมื่อ index อัปเดต ไม่ต้องตามลบที่อื่นเมื่อมีคำขอลบข้อมูล · เปิดแท็บแล้ว response มีข้อมูลส่วนบุคคลเฉพาะคนในหน้า (ไม่เกิน 10 คน) ตรวจด้วย e2e ที่ดัก network · ไม่เก็บรายชื่อหรือผลค้นหาใน web storage

**พฤติกรรมที่เปลี่ยน:**
- **ลำดับรายชื่อเปลี่ยน:** วันนี้ไม่ได้เรียงเลย (คืนตามลำดับ `_id` น้อยไปมาก) หลังเปลี่ยนเรียงตาม key ของ view: ต้องตรวจก่อน ปิดใช้งานท้ายสุด ในกลุ่มเดียวกันเรียงตาม `_id` เทสต์ e2e ที่เทียบลำดับกับของเดิมต้องแก้ตาม
- **ทักษะรอตรวจ:** วันนี้เทียบ `skills` กับ catalog ตอนเปิดหน้า หลังเปลี่ยนใช้ entry `pending` บนเอกสารและทักษะที่ยังอยู่ใน `skills` ตัวเลขบนแท็บตรงกับป้ายบนการ์ด "ในกรณีปกติ" ป้าย "รอตรวจใบรับรองทักษะ" บนการ์ดยังเทียบ catalog เหมือนเดิม
- **ค้นหา:** ทำใน DB ด้วย `$regex` ที่ escape แล้ว ผลเหมือนเดิมสำหรับชื่อ ชื่อเล่น อาชีพ รหัส V-xxx และเบอร์โทร

**นอก CR นี้:** หน้ามอบหมายงาน หน้าบัญชีอาสา หน้าเช็คอินหน้างาน และ Audit Trail ในแท็บตารางกะ (#1635 ข้อ 3–4) ยังโหลดโปรไฟล์ทั้งศูนย์ จะเสนอแยกหลัง CR นี้ใช้งานได้

**Impact และ Deploy:** `_design/app` สร้าง index ใหม่ครั้งแรกตอน deploy (candidate/warm/promote) · worker `volunteer_profile_updates.py` ต้องอ่าน catalog `volunteer_skills` ของศูนย์ และมี handler ใหม่บน `_changes` feed เดิม ไม่เพิ่ม process/container (RAM เพิ่มเฉพาะชุดละ 50 เอกสารขณะทำงาน) · หน้าแก้ catalog: เบราว์เซอร์ของ SM/SA อ่านและเขียนเอกสารอาสาที่มีทักษะนั้น (ไม่แสดง ไม่เก็บ) · **รัน `pnpm backfill:volunteer-skill-review --write` ทุกศูนย์ และ deploy view ก่อนโค้ดแท็บรายชื่อขึ้น** ถ้าไม่รัน walk-in ที่มีทักษะควบคุมจะไม่ขึ้นในกลุ่ม "ต้องตรวจ" ถ้าโค้ดขึ้นก่อน view guard แจ้งว่าเวอร์ชัน view ไม่ตรง

## Decision

ตัดสินแล้ว (2026-12-16; approved 2026-12-18 โดย kong):
1. [A] ค้นชื่อจิตอาสาบนแผงประวัติใช้การค้นของส่วน E · A implement หลัง E
2. [A] ตัวเลข "คน" บนแผงประวัติคงไว้ ยอมรับคำขอ ~2,000 แถว (id อย่างเดียว) เมื่อเปิดแผง
3. [A] รวมการ์ดแจกบนหน้าด่านแจกเข้า CR นี้ (view `distribution_log_by_ticket_item`) ผู้อ่านตาม `recipient_id` ยังอยู่นอก CR
4. [B] ใช้ `_sum` ของ `qty_units` (จำนวนเต็ม) ไม่ขัด `schema.md` §2.1 ที่ห้ามพึ่ง `_sum` ของ float/string · ทางที่ไม่เลือก: emit `qty` เป็นสตริงแล้วอ่าน `reduce=false` ได้ 1 แถวต่อ log (2,000+ ต่อสินค้า) ไม่แก้ต้นเหตุของ #1550 · ข้อห้าม `_sum` กับ `qty` ของ `stock_ledger` (ส่วน C) คงเดิม
5. [C] ตอนมีคำค้น **ไม่แสดง "จาก N" และไม่นับ** — ผู้ใช้ (@mhapong) เคาะ 2026-12-18 · เหตุผล: การนับต้องอ่านวน `_find` ถึง 50,000 แถวทุกครั้งที่คำค้นเปลี่ยน และทำให้ต้องมีสถานะ "กำลังนับ" เพดาน และข้อขัดกันเรื่องปุ่มเปลี่ยนหน้า ส่วนการ์ด 5 ใบยังบอกยอดรวมต่อกลุ่มของช่วงวันที่ · ผลต่อผู้ใช้: ตอนค้นไม่รู้จำนวนผลรวมและไม่มีเลขหน้า · ตอนไม่มีคำค้นคงทุกอย่างเดิม (ตัวเลขจาก view) · ทางที่ไม่เลือก: นับด้วยการอ่านวน (ร่างเดิมของ CR นี้ เพดาน 50,000 แถว), เปลี่ยนเป็นปุ่ม "โหลดเพิ่ม" (ยังไม่ได้ตัดสิน)
6. [C] การค้นชื่อผู้บริจาคบนหน้าเคลื่อนไหวคลัง **อยู่ใน CR นี้** แบบอ่านรหัสใบบริจาคครบทุกใบ (วนทีละ 1,000 แถว) แล้วใส่ `ref_id $in` ใน `_find` เดิม เพดานนิรภัย 2,000 ใบ พร้อมหมายเหตุบนหน้า · ผู้ approve (kong) เคาะ 2026-12-18 ระหว่างรีวิว แทนการตัดออกที่ @mhapong สั่งไว้เช้าวันเดียวกัน · เหตุผล: ฟีเจอร์นี้ใช้ได้วันนี้ (ลองในแอปในเครื่องแล้ว) การตัดออกทำให้ผู้ใช้ค้นชื่อผู้บริจาคจากหน้านี้ไม่ได้ · ผลวัดและข้อจำกัดอยู่ในส่วน C ข้อ "ข้อจำกัดที่ทราบของการค้นชื่อผู้บริจาค" · ทางที่ไม่เลือก: (1) view ใหม่ที่ใช้ `ref_id` ของแถว ledger เป็นคีย์ (เร็วคงที่ 0.05 วินาทีเฉพาะขั้นแปลงรหัส แต่ไม่แก้คอขวดหลักคือการไล่ช่วงวันที่ของการค้นข้อความ และต้องออกแบบการรวมผลกับคำค้นอื่นและการแบ่งหน้า เก็บไว้เป็นทางของ CR ถัดไปถ้า ledger โตเกินข้อจำกัด) (2) เก็บคีย์ชื่อผู้บริจาคบนแถว ledger (ชื่อลบตาม retention แต่ ledger เป็น append-only, ต้อง backfill) (3) กรองช่วงวันที่ที่คีย์ของ view (`received_at` ไม่รับประกันตรงกับ `occurred_at`) (4) ตัดออกจาก CR (ผู้ใช้ค้นชื่อผู้บริจาคจากหน้านี้ไม่ได้)
7. [G] bump view manifest ครั้งเดียวใน PR view แยก merge ก่อน PR โค้ดของแต่ละส่วน
8. [G] การแก้ `schema.md` อยู่ใน PR เอกสารนี้ merge พร้อม CR หลัง approve เท่านั้น

ตัดสินก่อนหน้า: [D] ใช้ 5 index (ตัด `(type, job_id, status)` และไม่เพิ่ม `(type, status)`), ไม่ใช้ `allow_fallback: false`, ระบุ `ddoc` ทุก index, ศูนย์ใหม่ไม่ warm-up · [E] ใช้ view แทน flag บนเอกสาร, ความปลอดภัยข้อมูลเป็นหลัก, หน้าเว็บเติม `pending` ทันทีหลังบันทึก catalog, worker ลบ `pending` ของทักษะที่เลิกควบคุมโดยอยู่ใน worker เดิมตัวเดียว · ผู้ approve CR = @fishcanwalk (เปลี่ยนจาก @Jackyzaz ตามที่ผู้ใช้สั่ง 2026-12-17)

## Changes Log

- 2026-11-24 [D] proposed จากงานแบ่งหน้าแท็บผู้สมัครและตารางกะจาก DB (#1534)
- 2026-11-27 [D] แก้ตาม review: warm-up เป็นงานใหม่, `affects` ครบ, ทำเครื่องหมายประเด็นที่รอเจ้าของตัดสิน
- 2026-11-29 [D] เคาะ (kong): ศูนย์ใหม่ไม่ warm-up; ระบุ `ddoc` ทุก index; แก้ตาม review รอบ 2 (@fishcanwalk, PR #1556): ระบุ `provisioner.ts` และศูนย์ External, รวม `(type, job_id)` เป็น `volunteer-type-job`, เพิ่ม `(type, date)` และ `(type, volunteer_id)` ตาม query จริงของ #1605, ตรวจด้วย `_explain`, ไม่ใช้ `allow_fallback: false`, ลำดับ deploy index ก่อนโค้ด/central ก่อน edge · #1605 ส่วนที่เหลือใช้ index ชุดนี้และ `referral-type-status-idx`
- 2026-11-30 [D] ตัด `volunteer-application-type-job-status` เหลือ 5 index เพราะแท็บผู้สมัครกรอง/แบ่งหน้าจากข้อมูลย่อของงาน และลบ `pageForJob` ที่ไม่มีผู้เรียก (ถ้าต้องกลับไปแบ่งหน้าใน DB ให้เพิ่มคืนผ่าน CR)
- 2026-12-05 [D] แยก draft CR ออกจาก PR โค้ด #1520 เป็น PR เอกสารแยก ตาม review ของ @fishcanwalk
- 2026-12-05 [E] proposed (#1635) ผู้ใช้เลือก: view แทน flag, ความปลอดภัยข้อมูลเป็นหลัก · ตอนร่างพบว่า walk-in / แก้ทักษะไม่สร้าง `pending` จึงเพิ่มส่วน "ทักษะรอตรวจบนเอกสาร"
- 2026-12-07 [E] ผู้ใช้ตัดสิน: เติม `pending` ทันทีหลังบันทึก catalog; worker ลบ `pending` ของทักษะที่เลิกควบคุม ใน worker เดิมตัวเดียว ทีละ 50 เอกสาร
- 2026-12-09 [A] proposed (#1549) หลังวัดขนาดข้อมูล · [B] proposed (#1550) ผลวัดเปลี่ยนขอบเขตเป็นอ่านตาม `item_id` เลือก view `_sum` นับผู้พักพิงด้วย `occupancy` · [C] proposed (#1545) index ตัวเดียว reduce view เฉพาะการ์ด/ยอดรวม สรุปซื้อเองใช้ประวัติรายสินค้า
- 2026-12-09 รวมร่าง #1643 (D) และ #1651 (E) และร่าง #1666, #1667, #1668 (A, B, C) เข้า CR เดียวตามที่ผู้ใช้สั่ง
- 2026-12-11 [E] ตอบ review #1676 (@fishcanwalk): ทำไม A/C ห้าม `skip` แต่ E ใช้ได้ เพิ่มเหตุผลในส่วน E
- 2026-12-12 แก้ตาม review #1676: ตัดข้อความที่อ้าง #1635 / #1651 / #1549 เป็น PR แยกและเลข manifest ตายตัว · ค้นชื่อจิตอาสาของส่วน A เปลี่ยนเป็นใช้การค้นของส่วน E · ส่วน D เพิ่มข้อลบ `VOLUNTEER_MANGO_INDEXES` ชุดเก่า
- 2026-12-16 แก้ตามรีวิวตัวเอง (เลข manifest, เลขบรรทัด, ประโยคความคืบหน้าส่วนตัว, เรียง log) · ผู้ใช้ตัดสิน NEEDS DECISION ทั้ง 8 ข้อ (ดู Decision) view ใหม่รวมเป็น 5 ตัว
- 2026-12-17 ผู้ใช้ (@mhapong) สั่ง: ลบ Acceptance และเลขข้อ FR/SEC และใช้รูปแบบ Docs Header · Summary · Why · Changes · Decision · Changes Log · เขียนใหม่ทั้งฉบับ (ยุบหัวข้อ เหตุผลลำดับ field/ผลวัด/ตารางข้อกำหนด/Impact/Migration เข้า Why และ Changes) และแก้ข้อผิดตามรีวิว @fishcanwalk 2026-12-16: index ตามผู้รับ `distlog-type-recipient-status-idx` ที่ develop deploy อยู่แล้วต้องคงใน §7 · endkey ของ prefix ใบบริจาคส่วน C · ลำดับรายชื่ออาสาส่วน E เป็นพฤติกรรมที่เปลี่ยน · ทักษะที่ถูกเอาออกจากโปรไฟล์ไม่ค้างในกลุ่มต้องตรวจ · เพดาน 50 ใบของค้นชื่อผู้บริจาค · รวม `$and` ของ selector ส่วน C · ตัดสินหน้าหมดจากแถวที่ CouchDB ตอบ · ปุ่มแจกรอ view โหลดเสร็จ
- 2026-12-17 ผู้ใช้ (@mhapong) สั่งเปลี่ยนผู้ approve จาก @Jackyzaz เป็น @fishcanwalk (ไม่ต้องขอ review จาก @Jackyzaz และ kong แล้ว)
- 2026-12-18 แก้ตามรีวิวรอบ 3 (@fishcanwalk): `_find` ของส่วน E ใส่ `created_at: { $gt: null }` ให้ใช้ index `(type, created_at)` ที่มีอยู่แล้ว (ทดสอบแล้วว่าไม่แย่ง query ของส่วน D) · เติมแถว `date, shift` และแถวส่วน E ในตาราง `_explain` ของส่วน D · รูปแบบ CR ไม่มี Acceptance และเลขข้อเป็นตามที่ผู้ใช้สั่ง 2026-12-17
- 2026-12-18 ผู้ใช้ (@mhapong) เคาะ: ค้นชื่อผู้บริจาคต้องได้ผลครบ ถ้าช้าให้แสดงสถานะโหลด ตัดเพดาน 50 ใบทิ้ง (ส่วน C และ Decision ข้อ 6) เปลี่ยนเป็นอ่านวนครบทีละ 1,000 แถว มีเพดานนิรภัย 5,000 ใบกันค้าง · เหตุผล: ที่ CR เดิมอ้างว่า `$in` หลายพันตัวช้าไม่ตรงกับผลวัด · ตัดทิ้ง: แบ่งหน้าตามใบบริจาค (ลำดับไม่ตรงเวลาเคลื่อนไหว รวมกับคำค้นอื่นไม่ได้), เก็บคีย์ชื่อบนแถว ledger (แก้ schema + backfill)
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: ทุกการโหลดต้องมี loading หรือ skeleton ให้ผู้ใช้รู้ · เพิ่มข้อกำหนดสถานะโหลดของส่วน C, cache รายการรหัสใบบริจาค (`staleTime` 30 วินาที invalidate พร้อมรายการ ledger) และเทสต์ตามสถานการณ์ที่ผู้ใช้เห็นผลไม่ครบ · ตัดทิ้ง: กรองช่วงวันที่ที่คีย์ของ view เพราะ `received_at` กับ `occurred_at` อาจต่างกัน (บันทึกรับย้อนหลัง ใบที่รับหลายจุด) ทำให้ผลไม่ครบ
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: เพดานที่ตัดเงียบ ๆ ให้ใช้แบบเดียวกันทุกจุด (เพิ่มเพดาน + แสดงความคืบหน้า + ถึงเพดานแสดงผลบางส่วนพร้อมป้ายและคำแนะนำ) · เพิ่มกติกา "การอ่านที่ต้องครบ" ในส่วน C ใช้กับค้นชื่อผู้บริจาค (5,000 → 20,000 ใบ), นับ "จาก N", ส่งออก CSV, รายชื่ออาสาส่วน E · พบว่า `_find` ของส่วน E ที่มีตัวกรองไม่ระบุ `limit` (CouchDB ตอบ 25 แถวเมื่อไม่ใส่) จึงเพิ่ม `limit: 1000` วน `bookmark` · ค่าเพดานเป็นค่าตั้งต้น ไม่ได้วัดทุกจุด (วัดแล้วเฉพาะ `$in` ที่ 60,000 รหัสใน `_find` ใช้ 0.42 วินาที บนข้อมูลสังเคราะห์) · ตัดทิ้ง: ปฏิเสธไม่แสดงอะไรเมื่อเกินเพดาน
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: เพิ่มตัวหมุนบอกผู้ใช้ว่ากำลังโหลดข้อมูล และมี fallback · เพิ่มข้อ "Fallback เมื่อโหลดช้าหรือล้ม" ในส่วน C (timeout 30 วินาที, ข้อความ "ใช้เวลานานกว่าปกติ" เมื่อเกิน 8 วินาที พร้อมยกเลิก, ลองใหม่, ยกเลิกคำขอเก่าเมื่อเปลี่ยนตัวกรอง, ค้นชื่อผู้บริจาคล้มห้ามแสดงผลเหมือนสำเร็จ) · ค่า 30 และ 8 วินาทีเป็นค่าตั้งต้นที่ผมตั้งเอง ไม่ได้วัด
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: หาหลักการคำนวณค่า timeout และเพดาน · เพิ่มข้อ "ที่มาของค่า" ในส่วน C: แจ้งช้าที่ 10 วินาที (จาก 8), timeout 30 วินาทีต่อคำขอ (ต้องน้อยกว่า `proxy_read_timeout 300s`), เพดานแถว = (เวลาที่ยอมรับ ÷ (เวลาต่อหน้า + RTT)) × แถวต่อหน้า · เพดานส่งออก CSV ลดจาก 100,000 เป็น 50,000 แถวตามสูตร (หน้าละ 200 แถว) · วัดเฉพาะอ่าน view บนเครื่อง ค่า RTT เป็นข้อสมมติ
- 2026-12-18 แก้ข้อ "ที่มาของค่า": อ้าง `proxy_read_timeout 300s` ผิดที่ (เป็นของ `/sync/`) ที่ `/couch/` ใช้ค่าเริ่มต้น 60 วินาที ค่า timeout 30 วินาทีของ client ยังต่ำกว่า ไม่ต้องแก้ nginx
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: เอาการค้นชื่อผู้บริจาคออกจาก PR นี้ และเอา fallback ออกไปก่อน · ตัดออก: ข้อ "ค้นชื่อผู้บริจาค" ของส่วน C (view `donation_received_by_name`, อ่านวนครบ, เพดาน 20,000 ใบ, cache `staleTime` 30 วินาที, เทสต์ของข้อนี้), ข้อ "Fallback เมื่อโหลดช้าหรือล้ม" (timeout 30 วินาที, แจ้งช้าที่ 10 วินาที, ยกเลิก, ลองใหม่, แยกตามจุด) และส่วน timeout/nginx ในข้อ "ที่มาของค่า" · คงไว้: สถานะโหลด (skeleton/ตัวหมุน), กติกา "การอ่านที่ต้องครบ" และเพดานของจุดที่เหลือ, กติกา error ในส่วนร่วม (ห้ามแสดง 0 หรือ "ไม่มีข้อมูล" แทน error) · ผลกระทบ: ค้นชื่อผู้บริจาคบนหน้าเคลื่อนไหวคลังใช้ไม่ได้หลัง implement ส่วน C · บรรทัด Changes Log 2026-12-18 ก่อนหน้านี้ที่พูดถึงสองข้อนี้เป็นประวัติ ไม่ใช่ข้อกำหนดปัจจุบัน
- 2026-12-18 ผู้ใช้ (@mhapong) สั่ง: ตัดการนับ "จาก N" ตอนมีคำค้นออก · ตัดออก: ลูปนับ (`fields: ['_id']` วน `bookmark`), ข้อความ "กำลังนับ n รายการ…", เพดาน 50,000 แถวของการนับ และข้อความ "มากกว่า 50,000" · ผลกระทบ: ตอนมีคำค้นไม่มี "จาก N" และไม่มีเลขหน้า (เหลือ "แสดง a–b" กับปุ่มก่อนหน้า/ถัดไป) · แก้ข้อขัดกันเรื่องปุ่มเปลี่ยนหน้าระหว่างนับ: ปิดปุ่มเฉพาะระหว่างอ่านหน้ารายการเอง · ยังไม่ได้ตัดสิน: ปุ่ม "โหลดเพิ่ม" แทนเลขหน้า
- 2026-12-18 ผู้ approve (kong) เคาะระหว่างรีวิว PR นี้: เอาการค้นชื่อผู้บริจาคกลับเข้าส่วน C (แทนที่ @mhapong สั่งตัดออกเช้าวันเดียวกัน) แบบไม่เพิ่ม view ใหม่ · เพิ่ม: ข้อ "ค้นชื่อผู้บริจาค" (อ่านครบวนทีละ 1,000 แถว เพดาน 2,000 ใบ ใส่ `ref_id $in` ใน `_find` เดิม), ข้อ "ข้อจำกัดที่ทราบของการค้นชื่อผู้บริจาค" (ผลวัดและเกณฑ์กลับมาแก้), เพดานตั้งต้น 2,000 ใบ, สถานะโหลดของการค้นชื่อ, ไฟล์ `donations/index.ts` และ `received-search.ts` ใน `affects`, Decision ข้อ 6, "พฤติกรรมที่เปลี่ยน" (ตรงทั้งชื่อหรือทั้งคำ ต่างจากวันนี้ที่เป็น `includes`) · ไม่เอากลับ: timeout/ข้อ fallback, cache `staleTime`, การนับ "จาก N" ตอนมีคำค้น (ยังเป็นตามคำสั่ง @mhapong เดิม) · ผลวัด (CouchDB ในเครื่อง ข้อมูลสังเคราะห์ กรณีแย่สุด): ดูข้อจำกัดที่ทราบ · บรรทัด Changes Log 2026-12-18 ก่อนหน้านี้ที่ตัดการค้นชื่อออกเป็นประวัติ ไม่ใช่ข้อกำหนดปัจจุบัน
- 2026-12-18 approved โดย kong · รันเลข CR-281 จาก `draft-db-paging-distribution-ledger` ย้ายไป `docs/changes/03-C-supply/` ตาม `docs/change-management.md` §3 · เปลี่ยนการอ้าง "draft CR db-paging-distribution-ledger" ใน `docs/data/schema.md` เป็น CR-281 · เรื่องที่ผู้เขียนเปลี่ยนเองระหว่างรีวิว (ข้อตัดสินที่ 5: ไม่แสดง "จาก N" ตอนมีคำค้น, ปุ่ม "โหลดเพิ่ม" ยังไม่ได้ตัดสิน เลือกตอน implement) ผู้ approve รับไว้ตามที่เขียนใน CR
