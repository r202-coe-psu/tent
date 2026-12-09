---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: อ่านประวัติการแจกของตั๋วทีละหน้าที่ CouchDB ด้วย Mango index (type, ticket_id, distributed_at) แทนการโหลด distribution_log ทั้งศูนย์
status: proposed
date: 2026-12-09
updated: 2026-12-09
requested_by: "@mhapong (#1549)"
decided_by: <รอ @Jackyzaz>
layer: volatile
affects:
  - docs/data/schema.md §2.30 (บรรทัด index/view ของ distribution_log), §7 (แถว `shelter_*`: index ของ distribution_log + view ใหม่)
  - Mango index ใหม่ `distlog-type-ticket-distributed-at-idx` บน `shelter_*`
  - view manifest `_design/app` v9 → เวอร์ชันถัดไปที่ว่างตอน implement (เพิ่ม view `distribution_log_by_ticket`)
  - frontend/src/lib/server/shelter-access-design.ts (+ test), shelters.admin.ts
  - frontend/src/lib/features/shelters/server/provisioner.ts
  - frontend/scripts/redeploy-access.ts, frontend/scripts/seed/registry-shelters.ts
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts (+ views.test.ts)
  - frontend/src/lib/features/distribution/domain/food-supplies (schema แถวประวัติ + ตัวสร้าง query)
  - frontend/src/lib/features/distribution/data/food-supplies/distribution-log.repository.ts (+ test)
  - frontend/src/lib/features/distribution/application/query/read-queries.ts, keys.ts, application/queries.ts
  - frontend/src/lib/features/distribution/ui/common/DistributionHistory.svelte, ui/model/distribution-history.ts (+ test), ui/model/loan-return.ts
  - frontend/e2e/distribution/distribution-desk-handover.test.ts (+ spec ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`distribution_log` คง schema_v 3)
---

# อ่านประวัติการแจกของตั๋วทีละหน้าที่ CouchDB

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แผง "ประวัติการแจกของตั๋วนี้" เลิกอ่าน `distribution_log` ทั้งศูนย์ (`_all_docs` ทั้ง prefix) แล้วกรองใน browser · รายการอ่านทีละ 20 แถวด้วย `_find` + `limit` + `bookmark` (ห้าม `skip`) เรียง `distributed_at` ใหม่ → เก่า · ตัวเลขบนแผงอ่านจาก view `_count`
> - **เพื่อ:** ศูนย์ 2,000 คน 60 วันมี ~360,000 log; ตั๋วอาหารใบเดียวมี ~2,000 log (#1549) · ส่งเฉพาะ field ที่แผงแสดง ไม่ส่ง `allergen_conflicts`, `household_id` ฯลฯ ไปที่ browser
> - **dev ต้อง build:** Mango index `(type, ticket_id, distributed_at)` + view `distribution_log_by_ticket` (`_count`) · เมธอด repository อ่านหน้า/ตัวเลข · แผงใช้ infinite query
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` · แก้ drift §7: index `distribution_log` ที่เขียนไว้ไม่เคยถูกสร้าง หลัง CR นี้ §7 = index ที่ deploy จริง

## Requirements

### Index และ view

| ID   | ข้อกำหนด |
| ---- | -------- |
| FR-1 | เพิ่ม Mango index `{ index: { fields: ['type', 'ticket_id', 'distributed_at'] }, name: 'distlog-type-ticket-distributed-at-idx', type: 'json' }` เป็น constant `DISTRIBUTION_LOG_TICKET_MANGO_INDEX` ใน `shelter-access-design.ts` |
| FR-2 | deploy index FR-1 ทุกทางที่ deploy `DISTRIBUTION_LOG_DAY_MANGO_INDEX` อยู่วันนี้: `shelters.admin.ts` (`deployDistributionLogDayMangoIndex` → deploy ทั้งสอง index หรือแยกฟังก์ชันใหม่), `provisioner.ts` (ศูนย์ใหม่, step `distribution-log-*-mango`), `scripts/redeploy-access.ts` (ศูนย์เดิม, `pnpm redeploy:access`; ตัวนับ dry-run เพิ่ม 1), `scripts/seed/registry-shelters.ts` (`deployMangoIndexes`) |
| FR-3 | ลบ 2 entry ของ `distribution_log` ออกจาก `TICKET_DISTRIBUTION_MANGO_INDEXES` (`distlog-type-ticket-item-recipient-status-idx`, `distlog-type-recipient-status-idx`) constant นี้ไม่ถูก import ที่ไหนเลย จึงไม่เคย deploy · entry ของ `requisition_ticket` / `bulk_return_pool` ในก้อนเดียวกันไม่แตะใน CR นี้ |
| FR-4 | เพิ่ม view `distribution_log_by_ticket` ใน `_design/app` (bump view manifest เป็นเวอร์ชันถัดไปที่ว่างตอน implement) reduce `_count` value `null` emit เฉพาะ `type = distribution_log` ที่ `ticket_id` เป็น string |
| FR-5 | map ของ FR-4 emit ต่อเอกสาร: `[ticket_id, 'all']` ทุกเอกสาร · `[ticket_id, 'override']` ถ้า `is_override === true` · `[ticket_id, 'expired']` ถ้า `is_expired_warning === true` · `[ticket_id, 'voided']` ถ้า `status = voided` · `[ticket_id, 'person', recipient_type, recipient_id ?? _id]` ถ้า `status ≠ voided` · ห้าม emit field อื่น |

### อ่านรายการทีละหน้า

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-6  | repository เพิ่มเมธอดอ่านหน้า (เช่น `findTicketHistoryPage(ticketId, { filter, search, bookmark })`) ส่ง `_find` หนึ่งครั้งต่อหน้า: selector `{ type: 'distribution_log', ticket_id }` + เงื่อนไข FR-8/FR-9, `sort: [{ type: 'desc' }, { ticket_id: 'desc' }, { distributed_at: 'desc' }]`, `limit: 20` (`HISTORY_PAGE_SIZE`), `fields` ตาม SEC-1, ส่ง `bookmark` ของหน้าก่อนเมื่อมี |
| FR-7  | ห้ามใช้ `skip` · ห้ามเรียก `list` / `listWithSkipped` / `_all_docs` จากแผงนี้ |
| FR-8  | ชิปตัวกรองแปลงเป็นเงื่อนไขใน selector: `override` → `is_override: true` · `expired` → `is_expired_warning: true` · `voided` → `status: 'voided'` · `all` → ไม่เพิ่ม |
| FR-9  | ค้นหา: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษ regex ทุกตัวแล้วใช้ `$or` ของ (a) `override_reason` `$regex` `(?i)` (b) `recipient_id` เท่ากับคำค้นเมื่อคำค้นขึ้นต้น `evacuee:` / `volunteer:` / `user:` (c) `recipient_id` `$in` รายการ id ที่ชื่อตรงคำค้น ตาม FR-10 |
| FR-10 | id จากชื่อ: ผู้ประสบภัยใช้ `searchEvacueesPage` ผ่าน barrel `$lib/features/people` (index ชื่อของ CR-229) หน้าแรกไม่เกิน 50 id · เจ้าหน้าที่จับจาก staff directory ที่แผงอ่านอยู่แล้ว · จิตอาสา `[NEEDS DECISION: ไม่มี server-side search ชื่อจิตอาสาบน develop — (ก) ไม่รองรับค้นชื่อจิตอาสาจนกว่า draft #1635 (volunteer search) จะ merge (ข) รอ #1635 ก่อน implement CR นี้]` |
| FR-11 | ตัวกรองหรือคำค้นเปลี่ยน → เริ่มหน้าแรกใหม่ (query key ใหม่) ไม่ใช้ bookmark เดิม |
| FR-12 | แถวที่ได้ parse ด้วย schema แถวประวัติเฉพาะ (pick ตาม SEC-1 ไม่มี `superRefine` ของเอกสารเต็ม) แถวที่ parse ไม่ผ่านข้ามเหมือน `list` วันนี้ |
| FR-13 | ชื่อผู้รับ resolve เฉพาะ id ในหน้าที่โหลดแล้ว (`useEvacueeNames`, `useVolunteerNames`, staff directory เมื่อมีแถว staff) ไม่ resolve id ของทั้งตั๋ว |

### ปุ่ม "แสดงเพิ่ม" / "แสดงน้อยลง"

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-14 | ใช้ `createInfiniteQuery` · `getNextPageParam` = `bookmark` ของหน้าล่าสุด เมื่อหน้านั้นมี 20 แถว; หน้าที่สั้นกว่า 20 = หมด (คืน `undefined`) |
| FR-15 | ไม่มีคำค้น: "เหลือ n" = ตัวเลขของชิปที่เลือก (FR-17) − จำนวนแถวที่โหลดแล้ว ปุ่มแสดง `แสดงเพิ่มอีก {min(20, n)} รายการ (เหลือ {n})` เหมือนเดิม |
| FR-16 | มีคำค้น: ไม่รู้ยอดรวม ปุ่มแสดง `แสดงเพิ่ม` (ไม่มีตัวเลข) และซ่อนเมื่อหน้าล่าสุดสั้นกว่า 20 |
| FR-16a | "แสดงน้อยลง" เหลือหน้าแรกหน้าเดียวใน cache ของ query นั้น แล้ว scroll กลับหัวแผงเหมือนเดิม |

### ตัวเลขบนแผง

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-17 | ตัวเลขบนหัวแผง (`ทั้งหมด`), ชิป `ทั้งหมด` / `กรณีพิเศษ` / `เกินเวลาปลอดภัย` / `ยกเลิกแล้ว` และ "แจกแล้ว n ครั้ง" มาจาก view FR-4 คำขอเดียว: `startkey=[ticket_id]`, `endkey=[ticket_id, {}]`, `group_level=2` · "ครั้ง" = แถว `person` |
| FR-18 | "m คน" = จำนวนแถวของ view FR-4 `startkey=[ticket_id, 'person']`, `endkey=[ticket_id, 'person', {}]`, `group_level=4` `[NEEDS DECISION: คำขอนี้ส่ง recipient id ที่ไม่ซ้ำของทั้งตั๋วมาที่ browser (ตั๋วอาหาร ~2,000 แถว, เฉพาะ id ไม่มีชื่อ) — (ก) คงตัวเลข "คน" ตาม FR-18 (ข) ตัด "· m คน" ออกจากแผง]` |
| FR-19 | ขณะแผงปิด อ่านเฉพาะ FR-17 (หัวแผงต้องมีตัวเลข) · FR-6 และ FR-18 ยิงเมื่อเปิดแผงเท่านั้น |
| FR-20 | view หรือ `_find` ล้ม (404 view ยังไม่ deploy, 400 ไม่มี index สำหรับ sort, เน็ตหลุด) → แสดงสถานะ error พร้อม toast ห้ามแสดง `0` หรือ "ยังไม่มีการแจกจากตั๋วนี้" แทน |
| FR-21 | query key ของ FR-6/FR-17/FR-18 อยู่ใต้ `distributionKeys.shelter(code), 'logs'` ให้ `invalidateDistributionLogs` และ live-query เดิม refresh ได้โดยไม่ต้องแก้ invalidation |
| FR-22 | ข้อความ ป้าย ชิป ลำดับ และการแสดงผลต่อแถวบนแผงเท่าเดิม ยกเว้น FR-16 |

### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด |
| ----- | -------- |
| SEC-1 | `fields` ของ FR-6 = `_id`, `item_id`, `qty`, `recipient_type`, `recipient_id`, `status`, `is_returnable`, `is_override`, `override_reason`, `is_expired_warning`, `clear_reason`, `bulk_pool_id`, `distributed_at` เท่านั้น · ไม่ส่ง `allergen_conflicts`, `household_id`, `collected_by_recipient_id`, `recipient_qr_override`, `notes`, `distributed_by`, `voided_by`, `returned_by`, `meal_service_id`, `recipe_id` |
| SEC-2 | view FR-4 ไม่มีชื่อ เบอร์ หรือข้อมูลสุขภาพใน key/value · id ผู้รับอยู่ใน key เฉพาะแถว `person` (FR-5) |
| SEC-3 | สิทธิ์อ่าน = `_security` members ของ DB ศูนย์เดิม ไม่เพิ่ม endpoint/BFF ไม่ใช้ admin credential ฝั่ง client |
| SEC-4 | ไม่เก็บแถวประวัติ ผลค้นหา หรือ id ผู้รับใน `localStorage` / `sessionStorage` · cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น |
| SEC-5 | คำค้นไม่ส่งเป็น regex ดิบ (FR-9 escape ก่อน) กัน regex injection / ReDoS |

## Index: เหตุผลลำดับ field

- `type` ก่อน: DB ศูนย์มีหลาย doc type ทุก index ของ `shelter_*` ขึ้นต้นด้วย `type`
- `ticket_id` ต่อมา: เงื่อนไขเท่ากับ ทำให้ log ของตั๋วเดียวอยู่ติดกันใน index · `_find` อ่านเฉพาะช่วงของตั๋วนั้น (≤ ~2,000 แถว) ไม่ใช่ 360,000
- `distributed_at` ท้ายสุด: แผงเรียงใหม่ → เก่า · index ส่งแถวตามลำดับ sort ได้เลย ไม่ต้อง sort ในหน่วยความจำ และ `bookmark` ต่อหน้าได้ · แถวที่ `distributed_at` เท่ากันเรียงตาม `_id` ใน index (คงที่ข้ามหน้า)
- `sort` ต้องระบุครบสาม field ทิศเดียวกัน (FR-6) ตามข้อกำหนดของ CouchDB Mango · index `(type, distributed_at)` เดิม (#1300) ไม่ครอบ sort นี้ จึงไม่ถูกเลือกผิดตัว
- ตัวกรองชิป/คำค้น (FR-8, FR-9) เป็นเงื่อนไขกรองภายในช่วงของตั๋ว ไม่ต้องมี index เพิ่ม; ชิปที่มีแถวน้อย (เช่น `ยกเลิกแล้ว`) CouchDB สแกนได้ถึงทั้งช่วงของตั๋วต่อหน้า ยอมรับได้เพราะช่วงถูกจำกัดที่ตั๋วเดียว

## Why

- #1549 (วัด 2026-12-09): `DistributionHistory.svelte` → `useDistributionLogs({ ticket_id })` → `DistributionLogRemoteRepository.listWithSkipped` อ่าน `allDocsByType('distribution_log')` ทั้งศูนย์ไม่มี limit แล้วกรอง `ticket_id` และ `slice` ใน browser · ศูนย์ 2,000 คน 60 วัน ≈ 360,000 log (~0.3 GB)
- ตัวเลขบนแผง (หัวแผง ชิป "ครั้ง" "คน") ต้องรู้ทั้งตั๋ว Mango นับไม่ได้ จึงใช้ view `_count` (#1549: "นับรวม/สรุปใช้ view แบบ reduce")
- ใช้ `_find` + `fields` แทน view `include_docs` สำหรับรายการ เพราะ `include_docs` ส่งเอกสารเต็ม (รวม `allergen_conflicts`) ตัด field ไม่ได้
- ใช้ `bookmark` ไม่ใช้ `skip`: `skip` ให้ CouchDB อ่านทิ้งแถวก่อนหน้าทุกครั้ง หน้าลึกช้าลงเป็นเส้นตรง · ตรงกับสัญญา `findPage` ใน `$lib/db/repository.ts`
- drift §7: `schema.md` §7 เขียน `distribution_log: (ticket_id, item_id, recipient_id, status), (recipient_id, status)` แต่สอง index นี้อยู่แค่ใน `TICKET_DISTRIBUTION_MANGO_INDEXES` ที่ไม่มีใคร import (CR-193 D5 บันทึกไว้ว่าเป็นช่องว่างเดิม) ส่วน `(type, distributed_at)` ของ #1300 deploy จริงแต่ไม่อยู่ใน §7 · หลัง CR นี้ **constant ที่ provisioner / `redeploy-access.ts` deploy เป็น canonical** และ §7 ต้องตรงกับมัน: `distribution_log: (type, distributed_at), (type, ticket_id, distributed_at)`

## พฤติกรรมที่เปลี่ยน

- ค้นหาทำใน DB: ค้นชื่อผู้ประสบภัยใช้กติกาค้นชื่อของ CR-229 (อาจต่างจาก substring ของชื่อเต็มใน browser วันนี้เล็กน้อย) · ค้น id ผู้รับเป็นแบบตรงทั้งค่า ไม่ใช่ substring
- มีคำค้นแล้วปุ่ม "แสดงเพิ่ม" ไม่มีจำนวนที่เหลือ (FR-16)

## นอก CR นี้

- **การ์ดแจกบนหน้าเดียวกันยังอ่านทั้งศูนย์:** `FoodDistributionCard.svelte` และ `SuppliesDistributionCard.svelte` เรียก `useDistributionLogs({ ticket_id })` (query key เดียวกับแผงประวัติวันนี้) เพื่อคำนวณยอดแจก/คงเหลือต่อรายการ และถูก mount คู่กับ `DistributionHistory` เสมอใน `FrontlineStationPage.svelte` · ผู้อ่านอื่นที่ยังสแกนทั้งศูนย์: `TicketLoanSummary`, `ShiftReconciliationCard`, `TicketDetailShell`, `LoanReturnCard` (ตาม `recipient_id`), workflow `reconciliation-workflow.ts` / `distribution-workflow.ts` (`listWithSkipped({ ticket_id })`)
  > [NEEDS DECISION: แผงประวัติวันนี้ไม่ได้ยิงคำขอเพิ่มบนหน้าด่านแจก (dedupe กับการ์ดแจก) ดังนั้น CR นี้อย่างเดียวไม่ลดการโหลดทั้งศูนย์ของหน้านั้น — (ก) ขยาย CR นี้ให้ครอบยอดแจกต่อรายการของการ์ดแจก (ต้องมี view `_sum` ของ `qty` ต่อ `[ticket_id, item_id]`) (ข) เปิด CR แยกต่อจาก CR นี้ทันที]
- index `(recipient_id, status)` ที่ลบออกจาก §7: เพิ่มกลับใน CR ที่ย้ายการอ่านตามผู้รับไป DB
- drift §7 ของ `requisition_ticket` `(status, requisition_type, ticket_no)` (deploy จริงคือ `(type, requisition_type, status)`, `(type, meal_plan_id)`) ไม่แก้ใน CR นี้

## Acceptance / Test plan (เขียน test ที่ fail ก่อน แล้วค่อยแก้โค้ด)

**unit (Vitest)**

- `shelter-access-design.test.ts` — `DISTRIBUTION_LOG_TICKET_MANGO_INDEX` มี fields `['type', 'ticket_id', 'distributed_at']` · อยู่ในชุดที่ provisioner, `redeploy-access.ts` และ seed deploy · `TICKET_DISTRIBUTION_MANGO_INDEXES` ไม่มี entry ของ `distribution_log`
- `views.test.ts` — map ของ `distribution_log_by_ticket`: log ปกติ, override, expired, voided (ไม่มีแถว `person`), ผู้รับ `outside` ที่ `recipient_id = null` (แถว `person` ใช้ `_id`), เอกสารที่ไม่ใช่ `distribution_log` ไม่ emit · ทุก key มีแค่ `ticket_id`, ชื่อกลุ่ม, `recipient_type`, id · view manifest version เพิ่มขึ้น
- `distribution-log.repository.test.ts` — `findTicketHistoryPage` ส่ง body `_find` ตาม FR-6 (selector, sort 3 field desc, `limit: 20`, `fields` ตาม SEC-1) · ส่ง `bookmark` ของหน้าก่อน · **ไม่มี key `skip`** · ไม่เรียก `_all_docs` · ชิปแต่ละตัวได้เงื่อนไขตาม FR-8 · คำค้นมีอักขระ regex พิเศษถูก escape และตัดที่ 100 ตัว · ตัวเลขอ่าน `_view/distribution_log_by_ticket` ด้วย `group_level=2` และ "คน" ด้วย `group_level=4` ช่วง `person`
- `distribution-history.test.ts` — แปลงแถว view เป็นตัวเลขชิป/ครั้ง/คน ตรงกับ `summarizeHistory` เดิมบนชุดข้อมูลเดียวกัน · "เหลือ n" ตาม FR-15 · `getNextPageParam` คืน `undefined` เมื่อหน้าสั้นกว่า 20
- DOM test ของ `DistributionHistory` — แผงปิด: ยิงเฉพาะคำขอตัวเลข (FR-19) · เปิดแผง: ยิง `_find` หน้าแรก · กด "แสดงเพิ่ม": ยิงหน้าเดียวพร้อม `bookmark` · view ตอบ 404: แสดง error ไม่แสดง `0` (FR-20)

**e2e (Playwright, `frontend/e2e/distribution/`)**

- ปรับ `distribution-desk-handover.test.ts` (T2-x ที่กด "ประวัติการแจกของตั๋วนี้", "แสดงเพิ่มอีก 1 รายการ (เหลือ 1)", "แสดงน้อยลง") ให้ผ่านโดยไม่เปลี่ยนข้อความที่ assert
- spec ใหม่ `distribution-history-paging.test.ts` — ตั๋วที่มี log > 20: ดัก network แล้วยืนยันว่าเปิดแผงไม่มีคำขอ `_all_docs` ของ `distribution_log` จากแผงนี้ · response `_find` ไม่มี `allergen_conflicts` / `household_id` · หน้าแรก 20 แถวเรียงใหม่ → เก่า · "แสดงเพิ่ม" ได้แถวต่อโดยไม่ซ้ำ · ชิปและคำค้นเริ่มหน้าแรกใหม่ · ตัวเลขหัวแผงและชิปเท่ากับจำนวน log จริงของตั๋ว
- กับ CouchDB จริง: `_explain` ของ query FR-6 เลือก index `distlog-type-ticket-distributed-at-idx`

**deploy**

- `pnpm redeploy:access --write --confirm` แล้วทุกศูนย์มี index FR-1 (`GET /{db}/_index`) · `tent_view.version` = เวอร์ชันใหม่ทุกศูนย์

## Impact

- CouchDB สร้าง index FR-1 และ view FR-4 ครั้งแรกตอน deploy ศูนย์ที่มี log มากใช้เวลา build (view ผ่าน lifecycle candidate/warm/promote เดิม)
- หน้าด่านแจกยังโหลด log ทั้งศูนย์ผ่านการ์ดแจกจนกว่า NEEDS DECISION ใน "นอก CR นี้" จะได้ข้อสรุป
- view manifest: draft #1635 (volunteer people) จอง v10 ไว้ CR ไหน merge ทีหลังใช้เลขถัดไป
- ไม่กระทบ FastAPI, public plane, worker, VDU (`validate_doc_update` ไม่เปลี่ยน)

## Migration

- ไม่ bump `schema_v` ไม่เปลี่ยนเอกสารเดิม
- ลำดับ deploy (staging ก่อน production, central ก่อน edge): (1) `pnpm redeploy:access --write --confirm` (index FR-1) (2) `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view FR-4) (3) โค้ดแผงประวัติ · ถ้าโค้ดขึ้นก่อน: `_find` ตอบ 400 (ไม่มี index สำหรับ sort) และ view ตอบ 404 แผงต้องแสดง error ตาม FR-20

## Decision log

- 2026-12-09 — proposed (#1549) หลังวัดขนาดข้อมูลใน comment ของ issue · รอ @Jackyzaz ตัดสิน NEEDS DECISION 3 ข้อ (FR-10 ค้นชื่อจิตอาสา, FR-18 ตัวเลข "คน", ขอบเขตการ์ดแจกบนหน้าเดียวกัน)
