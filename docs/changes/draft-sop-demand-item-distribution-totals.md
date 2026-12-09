---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: อ่านยอดแจกและผู้รับต่อสินค้าของแท็บ "ของแจกครั้งเดียว" จาก view แทนการโหลด `distribution_log` และผู้พักพิงทั้งศูนย์
status: proposed
date: 2026-12-09
updated: 2026-12-09
requested_by: "@mhapong (#1550)"
decided_by: <รอ @Jackyzaz>
layer: volatile
affects:
  - docs/data/schema.md §2.30 (บรรทัด view ของ `distribution_log`), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → v10 (เพิ่ม view `distribution_log_by_item_recipient`; เป็น v10 → v11 ถ้า draft #1635 / PR #1651 merge ก่อน)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts (+ views.test.ts)
  - frontend/src/lib/features/distribution/data/food-supplies/item-distributions.ts (+ test), data/food-supplies/index.ts, application/query/read-queries.ts, index.ts
  - frontend/src/lib/features/people/data (อ่าน view `occupancy` ที่มีอยู่) + barrel `$lib/features/people`
  - frontend/src/lib/features/sop-ratios/application/shelter-people-queries.ts (+ test ใหม่)
  - frontend/src/lib/features/sop-ratios/ui/one-time-demand-tab.svelte
  - frontend/e2e/sop-one-time-demand.test.ts (ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` ไม่เพิ่ม Mango index ไม่แตะ VDU (`_design/access`)
---

# อ่านยอดแจกและผู้รับต่อสินค้าของแท็บ "ของแจกครั้งเดียว" จาก view

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "ของแจกครั้งเดียว" (`one-time-demand-tab.svelte`) เลิกอ่าน `distribution_log` ทั้งศูนย์ (`listItemDistributions` → `allDocsByType`) และเลิกโหลดเอกสารผู้พักพิงทั้งศูนย์เพื่อนับคน ยอดแจกต่อสินค้าและผู้รับมาจาก view ใหม่ `distribution_log_by_item_recipient` (`_sum`) จำนวนและ id ผู้พักพิงในศูนย์มาจาก view `occupancy` ที่มีอยู่แล้ว
> - **ทำไม:** ศูนย์ 2,000 คน เปิด 60 วัน เปิดแท็บหนึ่งครั้งอ่าน `distribution_log` ~360,000 เอกสาร เพื่อใช้แค่ log ของของแจกครั้งเดียว ~5 รายการ และส่ง `override_reason` / `allergen_conflicts` (ข้อมูลการแพ้) ของผู้รับทุกคนมาที่เบราว์เซอร์
> - **dev ต้อง build:** view ใหม่ (manifest +1), adapter อ่าน view 2 แบบ (ยอดต่อสินค้า, ผู้รับที่ยังอยู่ในศูนย์), ตัวนับคนอ่าน view `occupancy`; รายการในแท็บยังกรองและแบ่งหน้าในเบราว์เซอร์ตามเดิม
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` ไม่เพิ่ม Mango index เพิ่ม view 1 ตัวใน `_design/app`

## ผลวัด (ที่มาของขอบเขต)

วัดเมื่อ 2026-12-09 (คอมเมนต์ใน #1550) ประเมินจากโค้ดที่สร้างเอกสาร สำหรับศูนย์ผู้ประสบภัย 2,000 คน เปิด 60 วัน ขอบเขตเปลี่ยนจาก "แบ่งหน้ารายการที่ DB" เป็น "อ่าน `distribution_log` ตาม `item_id`"

| ข้อมูลที่แท็บอ่าน | ขนาด | ที่ใช้จริง | ใน CR นี้ |
| --- | --- | --- | --- |
| แถวในตาราง (1 แถวต่อของแจกครั้งเดียวที่ active) | ~5 แถว (local 5 จาก item master 34) | ทั้งหมด | คงกรอง/แบ่งหน้าในเบราว์เซอร์ (`PAGE_SIZE` 25) |
| `stock_ledger` ของสินค้าเหล่านั้น (`useLedgerByItems`) | อ่านผ่าน `ledger-type-itemid-idx` อยู่แล้ว | — | ไม่เปลี่ยน |
| `distribution_log` (`useItemDistributions`) | ~360,000 เอกสารเต็ม | ยอดรวมและผู้รับของ ~5 สินค้า | view `distribution_log_by_item_recipient` |
| `evacuee` (`useShelterPeopleCounts`) | ~2,000 เอกสารเต็ม | จำนวน + id ของคนในศูนย์ | view `occupancy` |

## Requirements

### View `distribution_log_by_item_recipient`

| ID | ข้อกำหนด |
| --- | --- |
| FR-1 | เพิ่ม view `distribution_log_by_item_recipient` ใน `SHELTER_DASHBOARD_VIEWS` (`_design/app`) reduce `_sum` และ bump `SHELTER_VIEW_MANIFEST.version` +1 พร้อมบรรทัดคอมเมนต์ประวัติเวอร์ชัน |
| FR-2 | map emit เฉพาะเอกสาร `type = distribution_log` ที่ `item_id` เป็น string ไม่ว่าง และ `status ≠ voided` |
| FR-3 | key = `[item_id, recipient_id]` — `recipient_id` ที่ไม่ใช่ string หรือเป็นสตริงว่าง → `null` (ผู้รับ `outside`) ห้ามมีค่าอื่นจากเอกสารใน key |
| FR-4 | value = `[qty_units, 1]` — `qty_units` = `qty` × 10,000 เป็นจำนวนเต็ม แปลงจากสตริงโดยแยกส่วนจำนวนเต็ม/ทศนิยมแล้ว pad ทศนิยมเป็น 4 หลัก ห้ามใช้ `parseFloat` · `qty` ที่เป็น number (เอกสารเก่า) แปลงด้วย `String()` ก่อน · `qty` ที่ไม่ตรง `^\d+(\.\d{1,4})?$` หลัง trim → `qty_units = 0` แต่ยัง emit แถว (เท่ากับ `qtyStr` ปัจจุบันที่ให้ `'0'`) |
| FR-5 | ฝั่ง client แปลงผลรวมกลับด้วย `new Decimal(qty_units).div(10000)` แล้ว `persistQty` ไม่ผ่าน float |

### ยอดแจกต่อสินค้า (ป้อน CR-236 FR-19 "อยู่ที่จุดแจก")

| ID | ข้อกำหนด |
| --- | --- |
| FR-6 | `getItemDistributionTotals(shelterCode, itemIds)` อ่าน view ด้วยคำขอเดียว `POST …/_view/distribution_log_by_item_recipient/queries` หนึ่ง query ต่อ `item_id` = `{ startkey: [id], endkey: [id, {}], group_level: 1 }` คืน `Map<item_id, qty_str>`; สินค้าที่ไม่มีแถว = ไม่อยู่ใน map |
| FR-7 | `itemIds` ว่าง → ไม่ส่งคำขอ คืน map ว่าง |
| FR-8 | `unitsAtCounter` (domain) ไม่เปลี่ยน: caller ส่งยอดรวมเป็น `CounterLogRow` หนึ่งแถวต่อสินค้า (`{ item_id, qty: ยอดรวม }`) |

### ผู้รับที่ยังอยู่ในศูนย์ (ป้อน CR-236 FR-16 "รับแล้ว")

| ID | ข้อกำหนด |
| --- | --- |
| FR-9 | `listItemRecipientsAmong(shelterCode, itemIds, recipientIds)` อ่าน view ด้วย `POST …/_view/distribution_log_by_item_recipient` body `{ keys, group: true }` โดย `keys` = ทุกคู่ `[item_id, recipient_id]` ของ `itemIds` × `recipientIds`; `recipientIds` = key ทั้งหมดของ `presentRecipientKeys` (รวม alias `user:*` ของจิตอาสาที่เป็นบัญชีเจ้าหน้าที่) |
| FR-10 | แบ่ง `keys` เป็นชุดละไม่เกิน 1,000 คู่ ส่งพร้อมกันไม่เกิน 4 คำขอ |
| FR-11 | ผู้รับแล้ว = แถวที่ `value[1] > 0` เท่านั้น (key ที่ไม่มีแถว หรือแถวที่นับได้ 0 = ยังไม่ได้รับ) คืนเป็น `OneTimeRecipient[]` (`{ item_id, recipient_id }`) |
| FR-12 | `countCurrentRecipients` (domain) ไม่เปลี่ยน ตัวเลข "รับแล้ว" และ tooltip แยกประเภทคนต้องเท่าเดิมบนข้อมูลเดียวกัน |
| FR-13 | ห้ามอ่าน view แบบ `group_level=2` ทั้งช่วงของสินค้า หรือ `reduce=false` (จะได้ `recipient_id` ของผู้รับที่ย้ายออกแล้วและ `outside`) |
| FR-14 | `itemIds` หรือ `recipientIds` ว่าง → ไม่ส่งคำขอ คืน array ว่าง |

### จำนวนคนในศูนย์

| ID | ข้อกำหนด |
| --- | --- |
| FR-15 | จำนวนผู้พักพิงในศูนย์อ่านจาก view `occupancy` ที่มีอยู่ (`group=true`) แล้วรวมด้วย `inShelterFromStatusCounts` ไม่เรียก `peopleRepository().listEvacuees()` — ใช้ทั้งแท็บของแจกครั้งเดียวและแท็บ Food Sphere (`useShelterPeopleCounts` ตัวเดียวกัน) |
| FR-16 | id ผู้พักพิงในศูนย์ (ใช้สร้าง `recipientIds` ของ FR-9) อ่านจาก `occupancy` แบบ `reduce=false`, `keys = IN_SHELTER_STATUSES`, ไม่ `include_docs` ใช้ `rows[].id` · อ่านเฉพาะเมื่อแท็บของแจกครั้งเดียวต้องใช้ แท็บ Food Sphere อ่านแค่ FR-15 |
| FR-17 | จิตอาสาและเจ้าหน้าที่อ่านแบบเดิม (`volunteerRepositoryFor(code).list()`, `listShelterStaff`) |
| FR-18 | ผลรวม FR-15 + จิตอาสา + เจ้าหน้าที่ ต้องเท่ากับ `countShelterPeople` บนข้อมูลเดียวกัน (CR-223) |

### แท็บและ error

| ID | ข้อกำหนด |
| --- | --- |
| FR-19 | `one-time-demand-tab.svelte` คงการ์ดสรุป ตัวกรองจากการ์ด ช่องค้นหา และ "ดูเพิ่ม" ทีละ 25 แถวในเบราว์เซอร์ (CR-236 FR-17, FR-18) |
| FR-20 | view ไม่มี (`404`) หรืออ่านไม่สำเร็จ → query เป็น error → แท็บแสดง alert "โหลดข้อมูลของแจกครั้งเดียวไม่สำเร็จ" เดิม ห้ามแสดงเป็น 0 (CR-056 §11 ข้อ 6) |
| FR-21 | การ refresh คงตาม CR-236 FR-16: ไม่อัปเดตสด อ่านตอนเปิดแท็บหรือเมื่อเกิน stale time; query key ไม่อยู่ใต้ prefix `logs` ของ live query |
| FR-22 | ลบ `listItemDistributions` และ export ใน barrel เมื่อไม่มีผู้ใช้อื่น ห้ามเหลือทางอ่าน `allDocsByType('distribution_log')` ในแท็บนี้ |

### ความปลอดภัยข้อมูล

| ID | ข้อกำหนด |
| --- | --- |
| SEC-1 | view index เก็บแค่ `item_id`, `recipient_id` และจำนวน ไม่มี `household_id`, `collected_by_recipient_id`, `distributed_by`, `override_reason` (อาจมีข้อความแพ้อาหาร), `allergen_conflicts`, `recipient_qr_override`, `notes` |
| SEC-2 | คำขอ FR-6 (`group_level=1`) ตอบกลับไม่มี `recipient_id` (key มีแค่ `[item_id]`) |
| SEC-3 | คำขอ FR-9 ส่งเฉพาะ id ที่หน้ามีอยู่แล้ว และตอบกลับมีเฉพาะ id ในชุดนั้น ไม่มี id ของผู้รับที่ย้ายออกแล้ว |
| SEC-4 | เปิดแท็บแล้ว response จาก CouchDB ไม่มีเอกสาร `distribution_log` และเอกสาร `evacuee` ฉบับเต็ม ตรวจด้วย e2e ที่ดัก network |
| SEC-5 | สิทธิ์อ่าน view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members ที่อ่าน `distribution_log` ได้อยู่แล้ว) ไม่เปิด endpoint ใหม่ ไม่ใช้ admin credential ฝั่ง client |
| SEC-6 | ไม่เก็บผลใน `localStorage` / `sessionStorage`; cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น |
| SEC-7 | log ที่ถูก void หรือเอกสารที่ถูกลบ/purge หายจาก view เมื่อ index อัปเดตครั้งถัดไป ไม่ต้องตามลบจากที่อื่นเมื่อมีคำขอลบข้อมูล |

## Why

- #1550: ต้นทุนจริงของแท็บไม่ใช่รายการ (~5 แถว) แต่คือข้อมูลที่ป้อนแท็บ (ดู "ผลวัด") `distribution_log` โตตามจำนวนคน × วัน × มื้อ เพราะ log อาหารทุกมื้ออยู่ใน type เดียวกัน
- แท็บต้องการจาก `distribution_log` แค่ 2 อย่าง ต่อสินค้า ไม่แยกตามช่วงเวลาและไม่แยกตามสถานะ (นับทุกสถานะยกเว้น `voided` — CR-236 FR-16, FR-19):
  1. ยอดรวม `qty` ทุกผู้รับ รวม `outside` → `unitsAtCounter`
  2. ผู้รับ distinct ที่ยังอยู่ในศูนย์ → `countCurrentRecipients`
- เลือก view (b) แทน Mango (a):

| | (a) Mango `(type, item_id, status)` + `_find` + `fields` | (b) view `[item_id, recipient_id]` `_sum` (เลือก) |
| --- | --- | --- |
| แถวที่ส่งกลับ — ยอดรวม | 1 แถวต่อ log ของสินค้า (~2,000+ ต่อสินค้า โตตามการแจก) | 1 แถวต่อสินค้า |
| แถวที่ส่งกลับ — รับแล้ว | 1 แถวต่อ log รวมผู้รับที่ย้ายออก | ≤ 1 แถวต่อ (สินค้า, คนในศูนย์) |
| id ผู้รับที่ออกจาก DB | `recipient_id` ของทุก log รวมคนที่ย้ายออกและ `outside` | เฉพาะ id ที่ client ส่งไป (SEC-3) |
| `status ≠ voided` | `$ne` ใช้ช่วง index ไม่ได้ CouchDB กรองหลังอ่าน | กรองใน map ตอนสร้าง index |
| อ่านเอกสาร | `recipient_id`/`qty` ไม่อยู่ใน index → ไม่ใช่ covering index ต้องอ่านเอกสารทุก log | อ่านจาก index อย่างเดียว |
| รอบคำขอ | แบ่งหน้าด้วย `bookmark` ต่อสินค้า | 1 คำขอยอดรวม + ชุดละ 1,000 key |
| ต้นทุน deploy | นิยาม `pool-type-itemid-status-idx` มีอยู่แต่ไม่เคย deploy → เพิ่มใน `redeploy:access` | bump view manifest + candidate/warm/promote |

- `qty_units` เป็นจำนวนเต็มทำให้ `_sum` แม่นยำ: VDU (`parseDecimal4`) บังคับ `qty` ทศนิยมไม่เกิน 4 หลัก ผลรวมแม่นยำถึง ~9 × 10^11 หน่วยต่อสินค้า (`Number.MAX_SAFE_INTEGER` ÷ 10,000) ต่างจาก `bulk_return_pool_item_totals` ที่ใช้ `parseFloat`
- นับคน: view `occupancy` (emit `current_stay.status`, `_count`) มีอยู่แล้วใน `_design/app` และนิยาม "ในศูนย์" ของแท็บ (`isInShelterStayStatus` = `active` + `room_confirmed`) อ่านจาก key ของ view นี้ได้ตรง ๆ จึงไม่เพิ่ม view นับคน
- ไม่ทำผ่าน BFF: client มีสิทธิ์อ่าน DB ของศูนย์อยู่แล้ว endpoint ใหม่ต้องใช้ admin credential ฝั่ง server เพิ่มพื้นที่เสี่ยงโดยไม่ลดข้อมูลที่ client เห็น
- ไม่ทำ index `(type, ticket_id, …)` ของ `distribution_log` ที่นี่ — อยู่ใน draft CR ของ #1549 (PR แยก) view นี้ไม่ทับกัน

## พฤติกรรมที่เปลี่ยน

- ตัวเลขบนหน้าจอเท่าเดิม (FR-12, FR-18) ยกเว้นเอกสาร `evacuee` ที่ไม่ผ่าน guard `isEvacuee` แต่มี `current_stay.status` ในศูนย์ — เดิมไม่นับ หลังเปลี่ยน view `occupancy` นับ (เอกสารเสียรูป กรณีหายาก ตรงกับตัวเลขบน dashboard ที่อ่าน view เดียวกันอยู่แล้ว)
- ก่อน view deploy: แท็บแสดง alert error แทนตัวเลข (FR-20)

## นอก CR นี้

- จิตอาสาและเจ้าหน้าที่ยังโหลดรายการทั้งศูนย์เพื่อนับ (FR-17) — ใช้ view/ตัวกรองจาก #1635 และ #1605 ได้เมื่อเสร็จ
- `listLotReservationClaims` อ่าน `stock_lot_reservation` ทั้งศูนย์ — ยังไม่วัด (claim ถูกลบเมื่อ ledger commit จึงคาดว่าเล็ก)
- Mango index ของ `distribution_log` ตาม `ticket_id` — draft CR ของ #1549
- ทำให้ "รับแล้ว" อัปเดตสด (CR-236 decision log 2026-11-07 ไม่ทำเพราะต้องอ่าน log ทั้งศูนย์) — view นี้ทำให้เป็นไปได้ แต่ไม่เปลี่ยนใน CR นี้

> [NEEDS DECISION: `_sum` ของ `qty_units` (จำนวนเต็ม × 10^4) ใน view ขัดกับแนว CR-038 "client Decimal sum qty_str" หรือไม่ — ถ้าต้องคง qty_str ใน view ทางเลือกคือ emit `qty` เป็นสตริง + `_count` แล้วรวมยอดด้วย `reduce=false` ต่อสินค้า (ได้ 1 แถวต่อ log กลับมา ประหยัดน้อยลงแต่ไม่มี `recipient_id` ถ้า emit value เป็น `qty` อย่างเดียว)]
>
> [NEEDS DECISION: ลำดับเลข view manifest — draft #1635 / PR #1651 จองไว้ v10; CR นี้ใช้เลขถัดไป ณ ตอน merge (v10 หรือ v11) และ deploy view ทั้งสองรอบเดียวได้ถ้า merge ใกล้กัน]

## Acceptance (TDD — เขียนเทสต์ให้ fail ก่อน แล้วจึงเขียนโค้ด)

ลำดับ: เทสต์แต่ละข้อต้อง fail บน `develop` ก่อนแก้โค้ด

1. unit `frontend/src/lib/features/shelters/domain/views.test.ts` (map ผ่าน `emit` mock เดิม)
   - `distribution_log_by_item_recipient emits [item_id, recipient_id] with exact qty units` — `"1"` → 10000, `"12.5"` → 125000, `"0.0001"` → 1, number `3` → 30000
   - `distribution_log_by_item_recipient skips voided logs and other doc types`
   - `distribution_log_by_item_recipient emits a null recipient for an outside recipient`
   - `distribution_log_by_item_recipient emits 0 units for an unparsable qty but still counts the log`
   - `distribution_log_by_item_recipient key and value carry no other document field` — fixture มี `household_id`, `override_reason`, `allergen_conflicts`, `distributed_by`, `notes` (SEC-1)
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
   - `one-time demand tab downloads no distribution_log or evacuee documents` — ดัก response: ไม่มีคำขอ `_all_docs` ที่คืน `distribution_log:*` และไม่มี body ที่มี `"type":"distribution_log"` หรือ `"type":"evacuee"` (SEC-4)
   - `one-time demand tab shows the error alert when the view is missing` — route view เป็น `404` แล้วเห็น alert ไม่เห็น 0 (FR-20)
7. staging หลัง deploy: `tent_view.version` = เลขใหม่ทุกศูนย์; เปิดแท็บในศูนย์ staging ที่ใหญ่ที่สุด ตัวเลขเท่ากับก่อนเปลี่ยน และ network ไม่มี `_all_docs` ของ `distribution_log`

## Impact

- `_design/app`: index ใหม่มี 1 แถวต่อ log ที่ไม่ voided ของทุกสินค้า (รวมอาหารรายมื้อ) ~360,000 แถวในศูนย์ใหญ่ เปลี่ยน view ใน design doc เดียวทำให้ทุก view ใน `_design/app` build ใหม่ตอน warm candidate (lifecycle candidate/warm/promote เดิม) หลัง promote อัปเดตแบบ incremental
- ทุก request ที่อ่าน view ใหม่ครั้งแรกหลัง log ใหม่ต้องรอ index อัปเดตส่วนที่เพิ่ม (ปกติเล็ก)
- client: แท็บของแจกครั้งเดียวส่งคำขอ ~1 (ยอดรวม) + ⌈(คนในศูนย์ × สินค้า) ÷ 1,000⌉ (ผู้รับ) + 2 (`occupancy`) แทน `_all_docs` ทั้ง type สองครั้ง; แท็บ Food Sphere อ่าน `occupancy` `group=true` แทนเอกสารผู้พักพิงทั้งศูนย์
- ไม่กระทบ VDU, Mango index, worker, FastAPI, public plane

## Migration

- ไม่ bump `schema_v` ไม่ backfill (view สร้างจากเอกสารเดิม)
- deploy view ก่อนโค้ด: `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `pnpm deploy:shelter-views --promote --write --confirm` บน staging ก่อน production และ central ก่อน edge ถ้าโค้ดขึ้นก่อน แท็บแสดง error (FR-20) จนกว่า promote เสร็จ
- ไม่ต้อง `pnpm redeploy:access` (ไม่แตะ VDU / Mango index)

## Decision log

- 2026-12-09 — proposed (#1550, sub-issue ของ #1502); ผลวัดเปลี่ยนขอบเขตจากแบ่งหน้ารายการเป็นอ่าน `distribution_log` ตาม `item_id`; เลือก view `_sum` แทน Mango index เพราะแท็บต้องการยอดรวมและผู้รับ distinct ต่อสินค้า และไม่ส่ง id ผู้รับที่ย้ายออกกลับมา; นับผู้พักพิงด้วย view `occupancy` ที่มีอยู่; รอ @Jackyzaz approve
