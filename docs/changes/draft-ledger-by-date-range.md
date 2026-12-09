---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: หน้าเคลื่อนไหวคลังอ่าน stock_ledger ตามช่วงวันที่และแบ่งหน้าที่ CouchDB แทนการโหลด ledger ทั้งศูนย์
status: proposed
date: 2026-12-09
updated: 2026-12-09
requested_by: "@mhapong (#1545)"
decided_by: <รอ @Jackyzaz>
layer: volatile
affects:
  - docs/data/schema.md §7 (ตาราง index/view ของ `shelter_*`)
  - Mango index ใหม่ `stock-ledger-by-occurred-at` (`frontend/src/lib/server/shelter-access-design.ts`)
  - view manifest `_design/app` v9 → v10 (เพิ่ม view `stock_ledger_movements`; ถ้า #1651 merge ก่อน = v10 → v11)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/server/shelters.admin.ts, frontend/src/lib/features/shelters/server/provisioner.ts, frontend/scripts/redeploy-access.ts
  - frontend/src/lib/features/operations/domain/ledger-query.ts (ใหม่)
  - frontend/src/lib/features/operations/data/operations.repository.ts, operations.remote.ts (+ test)
  - frontend/src/lib/features/operations/application/queries.ts
  - frontend/src/lib/features/operations/ui/ledger/ledger-movements.svelte, self-purchased-summary.svelte, ledger-filters.svelte
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`stock_ledger` คง schema_v 7)
---

# หน้าเคลื่อนไหวคลังอ่าน stock_ledger ตามช่วงวันที่และแบ่งหน้าที่ CouchDB

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "เคลื่อนไหวคลัง" และ "สรุปยอดซื้อเอง" เลิกโหลด `stock_ledger` ทั้งศูนย์ (`useLedger()` → `allByType`) รายการอ่านด้วย `_find` ตามช่วงวันที่ทีละ 50 แถวด้วย `bookmark` การ์ดสรุปและยอดรวมมาจาก reduce view ป้ายเลขอ้างอิงอ่านเฉพาะแถวในหน้า
> - **ทำไม:** ledger เป็น append-only ~60–100 แถว/วัน (~4,000–6,000 แถวใน 60 วัน) และโตไม่หยุด แต่หน้าเริ่มที่ "วันนี้" ป้ายเลขอ้างอิงของทั้ง ledger ยังส่งชื่อผู้บริจาคทุกคนมาที่เบราว์เซอร์
> - **dev ต้อง build:** Mango index `(type, occurred_at, _id)`, view `stock_ledger_movements` (`_count`), เมธอดอ่านหน้า/นับใน repository, แท็บเคลื่อนไหวอ่านแบบแบ่งหน้า, สรุปซื้อเองอ่านเฉพาะสินค้าที่มีล็อตซื้อเอง
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` เพิ่ม index 1 ตัว และ view 1 ตัว (§7) URL state ของแท็บ (`ledger-url-state.ts`) คงเดิม

## Requirements

### Index และ view

| ID   | ข้อกำหนด |
| ---- | -------- |
| FR-1 | เพิ่ม Mango index `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` ใน `shelter-access-design.ts`: `fields: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `ddoc` = `name` = `stock-ledger-by-occurred-at`, `type: 'json'` (รูปแบบเดียวกับ `DONATION_RECEIVED_MANGO_INDEX`) |
| FR-2 | index FR-1 มีแค่ `type`, `occurred_at`, `_id` ตัวกรองประเภท เหตุผลปรับยอด และคำค้น เป็นเงื่อนไขใน selector เท่านั้น ไม่อยู่ใน index (เหตุผลใน Why) |
| FR-3 | เพิ่ม view `stock_ledger_movements` ใน `_design/app` (manifest +1) ใช้เฉพาะเอกสาร `type = stock_ledger` ที่ `occurred_at` parse ได้ value = `null`, reduce `_count` |
| FR-4 | `day` ของแถว = `YYYY-MM-DD` ของ `occurred_at` หลังบวก +07:00 (วิธีเดียวกับ `registrations_by_date_status` / `station_logs_by_station`) |
| FR-5 | `group` ของแถวต้องตรงกับ `toLedgerRow().group`: `self_purchased` เมื่อ `lot.self_purchased = true` และ `reason = adjust` และ `adjust_reason = found` และ `qty` ไม่ขึ้นต้นด้วย `-` ไม่งั้นตาม `LEDGER_GROUP_BY_REASON` (`reason` นอก enum ไม่ emit) |
| FR-6 | แต่ละเอกสาร emit key ตามตารางด้านล่าง key ห้ามมีค่าอื่นจากเอกสาร (ไม่มี `note`, `lot.note`, `lot.storage_zone`, `created_by`, `qty`) |

| key | emit เมื่อ | ใช้ทำอะไร |
| --- | --- | --- |
| `[group, '', day]` | ทุกแถว | ตัวเลขบนการ์ด 5 ใบ, ยอดรวมของตัวกรองประเภท |
| `['out', 'requisition', day]` | `reason = requisition` | hint "ครัวกลาง n" |
| `['adjust', 'written_off', day]` | `group = adjust` และ `qty` ขึ้นต้นด้วย `-` | hint "ตัดออก n" |
| `['adjust', 'reason:' + r, day]` | `group = adjust`; `r` = `adjust_reason` ถ้าอยู่ใน `adjustReasonSchema` ไม่งั้น `other` (ตรงกับ `resolveAdjustReason`) | ยอดรวมเมื่อเลือกเหตุผลปรับยอด |
| `['transfer', reason, day]` | `reason` ∈ `transfer_out`, `transfer_in` | hint "ส่งออก n · รับเข้า n" |
| `['in', 'donation_source', day, ref_id]` | `reason = donation` และมี `ref_id` | hint "จาก n ใบบริจาค" (นับ `ref_id` ไม่ซ้ำ) |
| `['self_purchased', 'item', item_id]` | `group = self_purchased` | รายการสินค้าที่มีล็อตซื้อเอง (FR-30) |

### อ่านรายการตามช่วงวันที่

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-10 | แท็บเคลื่อนไหวคลังห้ามเรียก `useLedger()` / `listLedger()` / `allByType('stock_ledger')` |
| FR-11 | ช่วงวันที่ยังมาจาก `resolveDayRange(parseLedgerParams(...))` ตามเดิม แปลงเป็นเงื่อนไข `occurred_at` แบบวันของกรุงเทพ: `$gte` = `from`T00:00:00+07:00 และ `$lt` = วันถัดจาก `to` T00:00:00+07:00 (ทั้งสองแปลงเป็น ISO UTC `…Z` ก่อนส่ง) ด้านที่เป็น `null` ไม่ใส่ ช่วง "ทั้งหมด" ใช้ `occurred_at: { $gt: null }` |
| FR-12 | ทุกคำขอรายการใช้ selector `type: 'stock_ledger'` + เงื่อนไข FR-11 + เงื่อนไขตัวกรอง (FR-14–FR-16), `sort: [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }]`, `use_index: 'stock-ledger-by-occurred-at'`, `limit: 50` (`LEDGER_PAGE_SIZE`) ห้ามใช้ `skip` |
| FR-13 | ลำดับ = `occurred_at` ใหม่ → เก่า แล้ว `_id` มาก → น้อย (เท่ากับ `buildLedgerRows` ปัจจุบัน) |
| FR-14 | ตัวกรองประเภท → `reason`: `in` = `$in [receive, donation, distribution_return]` · `out` = `$in [distribute, requisition]` · `transfer` = `$in [transfer_out, transfer_in]` · `self_purchased` = เงื่อนไขซื้อเองของ FR-5 · `adjust` = `reason: 'adjust'` และ `$nor` เงื่อนไขซื้อเองของ FR-5 |
| FR-15 | เหตุผลปรับยอด (มีผลเฉพาะ `type = adjust` ตาม `parseLedgerParams`): ค่าอื่นนอกจาก `other` → `adjust_reason: <ค่า>` · `other` → `$or: [{ adjust_reason: { $exists: false } }, { adjust_reason: { $nin: <enum ที่ไม่ใช่ other> } }]` |
| FR-16 | คำค้น `q`: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษ regex ทุกตัว ใส่เป็น `(?i)<escaped>` แล้วสร้าง `$or` ของ: `ref_id`, `lot.lot_no`, `lot.note`, `lot.storage_zone`, `note`, `created_by` ด้วย `$regex` · `item_id $in` สินค้าที่ชื่อ (จาก `useSupplyItems` + `useItemMasters` ที่หน้าโหลดอยู่แล้ว) มีคำค้น · `lot.storage_point_id $in` จุดเก็บที่ชื่อมีคำค้น · `reason: 'adjust'` ร่วมกับเหตุผลปรับยอดที่ป้ายภาษาไทย (`ADJUST_REASON_LABELS`) มีคำค้น · `ref_id $regex ^<prefix>:` ของชนิดเอกสารที่ป้าย (`REF_KIND_LABELS`) มีคำค้น ไม่ส่ง regex ที่ผู้ใช้พิมพ์ตรง ๆ |
| FR-17 | หน้าถัดไปใช้ `bookmark` ของหน้าก่อนหน้า (เก็บใน query cache) หน้าที่ยังไม่มี bookmark (เปิดจากลิงก์ `?lpage=n`, reload, กดเลขหน้าข้ามไป): ส่งคำขอเดียว selector/sort/`use_index` เดียวกัน `fields: ['_id']`, `limit: (n − 1) × 50` เพื่อเอา bookmark แล้วจึงอ่านหน้า n |
| FR-18 | ถ้าคำขอ FR-17 คืน `_id` น้อยกว่า `(n − 1) × 50` (หน้าเกินหน้าสุดท้าย) แสดงหน้าสุดท้ายแทนหน้าว่าง (`clampPage` เดิม) เปลี่ยนตัวกรองแล้วกลับหน้า 1 (`updateUrl` เดิม) |
| FR-19 | ไม่มีแถวในหน้าแรก: อ่าน `_find` `{ type: 'stock_ledger', occurred_at: { $gt: null } }` `limit: 1`, `fields: ['_id']` เพื่อเลือกข้อความ "ยังไม่มีรายการเคลื่อนไหวคลังในระบบ" หรือ "ไม่พบรายการตามตัวกรองที่เลือก" แบบเดิม |
| FR-20 | query key ทุกตัวของ CR นี้อยู่ใต้ `operationsKeys.ledger()` เพื่อให้ invalidation เดิม (`startOperationsLiveQuery`, mutation ที่ invalidate `operationsKeys.all`) ครอบคลุม |
| FR-21 | `ledger-url-state.ts` ไม่เปลี่ยน: key (`range`, `from`, `to`, `type`, `lreason`, `lq`, `lpage`), ค่า default (`today`), `LEDGER_PAGE_SIZE = 50` และ `resolveDayRange` คงเดิม |

### ตัวเลขบนการ์ดและยอดรวม

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-22 | การ์ดสรุป 5 ใบและ hint อ่านจาก view FR-3 ในคำขอเดียว `POST …/_design/app/_view/stock_ledger_movements/queries`: หนึ่ง query ต่อ key prefix (`[group, '']` ×5, `['out','requisition']`, `['adjust','written_off']`, `['adjust','reason:*']` ×7, `['transfer', …]` ×2) ด้วย `startkey [..., from]` / `endkey [..., to]` (`reduce=true`) และ `['in','donation_source']` ด้วย `group_level=4` แล้วนับ `ref_id` ไม่ซ้ำฝั่งเบราว์เซอร์ ช่วงที่เปิดด้านใดใช้ `startkey [...]` / `endkey [..., {}]` |
| FR-23 | ตัวเลข "จาก N รายการ": ไม่มีคำค้น → `type = all` ใช้ผลรวม `[group, '']` 5 ตัว, `type = g` ใช้ `[g, '']`, `type = adjust` + เหตุผล `r` ใช้ `['adjust','reason:r']` |
| FR-24 | มีคำค้น: ไม่แสดง "จาก N" แสดง "แสดง a–b" และปุ่มก่อนหน้า/ถัดไป ปุ่มถัดไปใช้ได้เมื่อหน้าปัจจุบันมีครบ 50 แถว `[NEEDS DECISION: ยอมรับการไม่มียอดรวมตอนค้นหา หรือให้อ่าน _id ทั้งหมดที่ตรงคำค้น (fields ['_id']) เพื่อนับ]` |
| FR-25 | `_design/app` ไม่มี view นี้หรือ `tent_view.version` ไม่ตรง manifest: การ์ดแสดง "—" ไม่แสดง 0 (CR-056 §11 ข้อ 6) footer ไม่แสดง "จาก N" และแจ้ง toast ครั้งเดียวว่าข้อมูลสรุปยังไม่พร้อม รายการ (FR-12) ยังใช้ได้ |

### ป้ายเลขอ้างอิงและส่งออก

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-26 | `useLedgerRefLabels` รับ `ref_id` ของแถวในหน้าปัจจุบันเท่านั้น (ไม่เกิน 50) cache ป้ายเดิมของ `resolveLedgerRefLabels` ใช้ต่อ |
| FR-27 | ปุ่มส่งออก CSV อ่านทุกแถวของตัวกรองปัจจุบันตอนกดเท่านั้น: วน `_find` selector/sort FR-12 ทีละ 200 แถวด้วย `bookmark` จนหน้าสั้นกว่า 200 หรือ bookmark ไม่ขยับ แล้ว resolve ป้ายเลขอ้างอิงของแถวที่ส่งออก ผลไม่เก็บใน query cache ปุ่มถูก disable ระหว่างอ่าน รูปแบบ CSV (`ledgerToCsv`, ชื่อไฟล์) เท่าเดิม |

### สรุปยอดซื้อเอง

| ID    | ข้อกำหนด |
| ----- | -------- |
| FR-30 | อ่านข้อมูลเมื่อเปิด accordion "สรุปยอดซื้อเอง" เท่านั้น (accordion ปิดอยู่ = ไม่มีคำขอ) |
| FR-31 | รายการสินค้าที่มีล็อตซื้อเอง: view FR-3 `startkey ['self_purchased','item']`, `endkey ['self_purchased','item',{}]`, `group_level=3` |
| FR-32 | ประวัติของสินค้าเหล่านั้นอ่านด้วย `listLedgerByItems(itemIds)` เดิม (index `ledger-type-itemid-idx`, bookmark ทีละ 1000) แล้วคำนวณด้วย `summarizeSelfPurchased(histories, range)` เดิม ไม่แก้สูตร |
| FR-33 | ห้ามใช้ `_sum` ของ CouchDB กับ `qty` (schema.md §2.1: ยอดคำนวณด้วย Decimal ฝั่ง client) |
| FR-34 | เปลี่ยนช่วงวันที่ของสรุปซื้อเองไม่อ่าน DB ใหม่ (กรองช่วงจากประวัติที่อ่านแล้ว) |

### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด |
| ----- | -------- |
| SEC-1 | เปิดแท็บเคลื่อนไหวคลังแล้ว เบราว์เซอร์อ่านเอกสาร `stock_ledger` เฉพาะแถวในหน้า และอ่านเอกสารต้นทาง (`donation` ที่มีชื่อผู้บริจาค, `requisition_ticket`, `meal_service`, `stock_transfer`) เฉพาะ `ref_id` ของแถวในหน้า ตรวจด้วย e2e ที่ดัก network |
| SEC-2 | view FR-3 ไม่เก็บข้อความอิสระหรือชื่อบุคคล key มีแค่รหัสกลุ่ม วันที่ `ref_id` (`_id` ของเอกสาร) และ `item_id` (FR-6) |
| SEC-3 | สิทธิ์อ่าน index และ view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members) ไม่เพิ่ม endpoint/BFF ไม่ใช้ admin credential ฝั่ง client |
| SEC-4 | คำค้นผ่าน FR-16 เท่านั้น (escape + จำกัดความยาว) กัน regex injection / ReDoS |
| SEC-5 | ไม่เก็บแถว ledger ผลค้นหา หรือ bookmark ใน `localStorage`/`sessionStorage` cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น CSV ยังกัน formula injection ด้วย `csvCell` เดิม |

## Why

- #1545 (sub-issue ของ #1502): `ledger-movements.svelte` โหลด `stock_ledger` ทั้งศูนย์ทุกครั้งที่เปิดแท็บ แล้วกรองช่วงวัน/ประเภท/คำค้นและแบ่งหน้าในเบราว์เซอร์ แม้ช่วงเริ่มต้นคือ "วันนี้" `useLedgerRefLabels` ยังอ่านเอกสารต้นทางของ `ref_id` ทุกแถว ซึ่งรวมชื่อผู้บริจาค ผลวัด 2026-12-09: ศูนย์ 2,000 คน เปิด 60 วัน ~4,000–6,000 แถว และโตไม่หยุด
- **index มีแค่ `(type, occurred_at, _id)`:**
  - ช่วงวันที่มีทุกคำขอ (default "วันนี้") และเป็นตัวจำกัดจำนวนแถวที่ CouchDB ต้องไล่ ตัวกรองอื่นไล่เฉพาะแถวในช่วงนั้น
  - ตัวกรองประเภทแปลงเป็น `reason $in` หลายค่า และ `self_purchased`/`adjust` ต้องดู `lot.self_purchased` + `adjust_reason` + `qty` Mango ใช้ `$in` หรือ `$nor` ไล่ index ไม่ได้ ใส่ `reason` ไว้หน้า `occurred_at` จึงไม่ช่วย และจะทำให้ sort ตามเวลาไม่ได้
  - คำค้นเป็น `$regex` ข้ามหลาย field ใส่ใน index ไม่ได้
  - หน้านี้ไม่มีตัวกรองสินค้าหรือจุดเก็บแยก (สินค้าและจุดเก็บค้นผ่านคำค้น FR-16) index `(type, item_id)` เดิมจึงไม่เกี่ยว
  - `_id` เป็นตัวตัดสินลำดับเมื่อ `occurred_at` เท่ากัน (เบิกหลายล็อตเขียนเวลาเดียวกัน) ให้ bookmark เดินต่อได้ไม่ซ้ำไม่ข้าม
- **reduce view สำหรับการ์ดและยอดรวม:** การ์ด 5 ใบและ "จาก N รายการ" แสดงยอดของทั้งช่วงที่เลือก รวมช่วง "ทั้งหมด" Mango นับไม่ได้ การนับจากแถวที่โหลดคือการโหลดทั้งช่วง view `_count` ตอบเป็นตัวเลขโดยไม่ส่งเอกสาร hint "จาก n ใบบริจาค" นับไม่ซ้ำ จึงอ่านเป็นแถว `(day, ref_id)` ซึ่งมีไม่เกินจำนวนใบบริจาคในช่วง
- **สรุปซื้อเองไม่ใช้ reduce:** ตัวเลขเป็นจำนวนสินค้า (`qty_str` ทศนิยม) และยอดคงเหลือต้อง replay รายล็อต `_sum` ของ float ผิดกฎ §2.1 `summarizeSelfPurchased` คำนวณต่อสินค้า ประวัติของสินค้าที่มีล็อตซื้อเองจึงให้ผลเท่ากับ ledger ทั้งศูนย์ ไม่ต้องเพิ่ม index ใหม่
- **วันตามเวลากรุงเทพ:** view ตัดวันที่ด้วย +07:00 แบบ view เดิม และ `occurred_at` ทุกแถวเป็น ISO UTC `Z` (Zod `datetime()`) เทียบเป็น string ได้
- **ไม่ใช้ `skip`:** `skip` ให้ CouchDB อ่านแล้วทิ้งทุกครั้งที่เปลี่ยนหน้า bookmark เดินต่อจากตำแหน่งเดิม การกระโดดข้ามหน้า (FR-17) อ่านแค่ `_id` จึงไม่ส่งเนื้อเอกสาร

## พฤติกรรมที่เปลี่ยน

- **คำค้นไม่ตรงข้อความป้ายของเอกสารต้นทาง:** วันนี้คำค้นตรงกับป้ายที่ resolve แล้ว เช่น "ผู้บริจาค <ชื่อ>", "ตั๋วเบิก <เลข>", "ใบรับจากครัว RCV-…", "โอนย้าย SH001 → SH002" หลังเปลี่ยนค้นได้แค่ชนิดเอกสาร (`ใบบริจาค` ฯลฯ) และ `ref_id` `[NEEDS DECISION: ยอมรับ หรือเพิ่มการค้นชื่อผู้บริจาคผ่าน view donation_received_by_name (ได้ _id ใบบริจาค → ref_id $in)]`
- **ค้นหาแล้วไม่มียอดรวม:** ตาม FR-24
- **กระโดดไปหน้าไกล:** หน้าที่ n เปิดตรงจะส่ง 2 คำขอ (FR-17) เปลี่ยนหน้าทีละหน้าส่ง 1 คำขอ ตัวเลขหน้าและ URL `lpage` เท่าเดิม
- **แถวใหม่ระหว่างดู:** แถวที่เพิ่งบันทึกขึ้นหน้า 1 หลัง invalidate หน้าที่ดูอยู่อาจเลื่อนไป 1 แถว (bookmark อิงตำแหน่ง)
- **ขอบวัน:** วันของช่วงใช้เวลากรุงเทพ (FR-11) วันนี้แถวถูกจัดวันตามเวลาเครื่อง ต่างกันเฉพาะเครื่องที่ไม่ได้ตั้งเขต Asia/Bangkok
- **สรุปซื้อเอง:** อ่านเมื่อเปิด accordion ตัวเลขเท่าเดิม

## นอก CR นี้

ผู้เรียก `useLedger()` ที่ยังโหลด ledger ทั้งศูนย์: `stock-table.svelte`, ฟอร์มเบิก/ปรับยอด/ตรวจนับ/รวมสินค้า, `PhysicalLotPicker.svelte`, `ticket-detail.svelte`, `food-sphere-stock-tab.svelte` และ `listLedgerByItem` (`item-history.svelte`) ซึ่งโหลดทั้ง ledger แล้วกรองตาม item ใน repository จะเสนอแยกตาม #1502 ถ้าเปิดแท็บสต็อกในหน้าเดียวกัน ledger ทั้งศูนย์ยังถูกโหลดโดยแท็บนั้น

## Acceptance (TDD — เขียนเทสต์ให้ fail ก่อน แล้วจึง implement)

ลำดับ: 1 → 2 → 3 ต้อง fail บนโค้ดปัจจุบันก่อนแก้

1. **unit `operations/domain/ledger-query.test.ts` (ใหม่):**
   - `ledgerDayBounds`: `today` 2026-12-09 → `$gte 2026-12-08T17:00:00.000Z`, `$lt 2026-12-09T17:00:00.000Z` · ช่วงเปิดด้านเดียว · `all` → `$gt: null`
   - `ledgerSelector`: ทุกค่าของ `type` × `reason` ได้ selector ตาม FR-14/FR-15 · ไม่มี key `skip` ในคำขอ
   - `ledgerSearchClause`: escape อักขระพิเศษ regex ทุกตัว · ตัดที่ 100 ตัวอักษร · คำค้นตรงชื่อสินค้า → `item_id $in` · ตรงชื่อจุดเก็บ → `lot.storage_point_id $in` · "หมดอายุ" → `adjust_reason $in ['expired']` · "ใบบริจาค" → `ref_id $regex ^donation:`
2. **unit `shelters/domain/views.test.ts`** เพิ่ม `stock_ledger_movements`: emit ครบตามตาราง FR-6 ทุกกลุ่ม · แถวซื้อเองได้ `self_purchased` ไม่ใช่ `adjust` · แถว adjust ที่ไม่มี `adjust_reason` ได้ `reason:other` · `occurred_at` 16:59:59Z กับ 17:00:00Z ตกคนละวัน · เอกสารที่ไม่ใช่ ledger หรือ `occurred_at` เสียไม่ emit · ไม่มี `note`/`lot.note`/`created_by`/`qty` ใน key หรือ value · **parity:** `group` จาก map เท่ากับ `toLedgerRow().group` ทุก fixture · manifest version +1
3. **unit `operations/ui/ledger/ledger-counts.test.ts` (ใหม่):** การ์ดที่สร้างจากแถว view เท่ากับ `summarizeRows(filterByRange(...))` บน fixture เดียวกัน (รวมใบบริจาคเดียวที่รับสองวันนับ 1) · view ไม่พร้อม → การ์ด "—" ไม่ใช่ 0 (FR-25)
4. **unit `operations/domain/self-purchased.test.ts`:** `summarizeSelfPurchased(ledger ทั้งหมด, r)` เท่ากับ `summarizeSelfPurchased(ประวัติของสินค้าที่มีแถวซื้อเอง, r)`
5. **unit `operations/data/operations.remote.test.ts`:** `listLedgerPage` ส่ง `_find` ตาม FR-12 พร้อม `bookmark` ที่ได้รับ · `ledgerBookmarkAt(n)` ส่ง `fields: ['_id']`, `limit: (n − 1) × 50` · `countLedgerMovements` ส่ง `POST …/queries` ครั้งเดียว · ไม่มีคำขอใดมี `skip`
6. **unit `operations/application/use-ledger-ref-labels.test.ts`:** ref ids ที่ส่งไปอ่านเป็นของแถวในหน้าเท่านั้น
7. **unit `server/shelter-access-design.test.ts`:** นิยาม `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` ตาม FR-1 และอยู่ในรายการตรวจชื่อ index ไม่ซ้ำ · `provisioner.test.ts`: มี step deploy index นี้
8. **integration `operations/data/operations.remote.integration.test.ts` (CouchDB จริง):** seed 120 แถวหลายกลุ่มหลายวัน · ทุกชุดตัวกรอง (ช่วง × ประเภท × เหตุผล × คำค้นไทย) ได้แถวและลำดับเท่ากับ `filterLedger(buildLedgerRows(...))` · เดินทุกหน้าด้วย bookmark ไม่ซ้ำไม่ขาด · `_explain` ใช้ `stock-ledger-by-occurred-at`
9. **e2e `e2e/stock-ledger-movements-paging.test.ts` (ใหม่):**
   - เปิดแท็บเคลื่อนไหว: ไม่มีคำขอ `_all_docs` ช่วง `stock_ledger:` และไม่มี `_find` ที่ไม่มี `occurred_at` · อ่านเอกสาร `donation:*` เฉพาะ `ref_id` ในหน้า (SEC-1)
   - seed วันนี้ > 50 แถว: หน้า 2 ส่ง `_find` พร้อม `bookmark` · reload `?lpage=2` ได้แถวชุดเดิม · "จาก N" ถูก
   - ช่วง "ทั้งหมด": ตัวเลขการ์ดเท่ากับจำนวนที่ seed
   - accordion สรุปซื้อเองปิด: ไม่มีคำขอของสรุป · เปิดแล้วตัวเลขเท่ากับก่อนเปลี่ยน
10. เทสต์เดิมต้องผ่านโดยไม่แก้ assertion: `ledger-view.test.ts`, `ledger-url-state.test.ts`, `e2e/stock-ledger-refs.test.ts`, `e2e/stock-self-purchased.test.ts`
11. deploy แล้วทุกศูนย์มี index `stock-ledger-by-occurred-at` และ `tent_view.version` = เลข manifest ใหม่

## Impact

| ไฟล์ | เปลี่ยน |
| --- | --- |
| `frontend/src/lib/server/shelter-access-design.ts` (+ test) | เพิ่ม `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX` |
| `frontend/src/lib/server/shelters.admin.ts` | re-export + deploy index ร่วมกับ `deployTransferLedgerMangoIndexes` |
| `frontend/src/lib/features/shelters/server/provisioner.ts` (+ test) | ศูนย์ใหม่ได้ index ตอน provisioning |
| `frontend/scripts/redeploy-access.ts` | ศูนย์เดิมได้ index ผ่าน `pnpm redeploy:access` |
| `frontend/src/lib/features/shelters/domain/views.ts`, `view-manifest.ts` (+ test) | view `stock_ledger_movements`, manifest +1 |
| `frontend/src/lib/features/operations/domain/ledger-query.ts` (ใหม่, + test) | selector, ขอบวัน, คำค้น (pure) |
| `frontend/src/lib/features/operations/data/operations.repository.ts`, `operations.remote.ts` (+ test, integration test) | `listLedgerPage`, `ledgerBookmarkAt`, `countLedgerMovements`, `listSelfPurchasedItemIds`, `listLedgerForExport` |
| `frontend/src/lib/features/operations/application/queries.ts` | `useLedgerPage`, `useLedgerMovementCounts`, `useSelfPurchasedSummary` ใต้ `operationsKeys.ledger()` |
| `frontend/src/lib/features/operations/ui/ledger/ledger-movements.svelte` | เลิก `useLedger`, อ่านหน้า/นับ/ป้ายเฉพาะหน้า |
| `frontend/src/lib/features/operations/ui/ledger/self-purchased-summary.svelte` | รับข้อมูลจาก `useSelfPurchasedSummary` อ่านเมื่อเปิด accordion |
| `frontend/src/lib/features/operations/ui/ledger/ledger-filters.svelte` | footer/ปุ่มส่งออกตาม FR-24/FR-27 (ถ้าจำเป็น) |
| `frontend/e2e/stock-ledger-movements-paging.test.ts` (ใหม่) | e2e ตาม Acceptance 9 |

- CouchDB สร้าง index Mango ใหม่และ index ของ `_design/app` ครั้งแรกตอน deploy ศูนย์ที่มี ledger มากใช้เวลา build ตอน warm (view lifecycle candidate/warm/promote เดิม)
- สรุปซื้อเองยังอ่านประวัติทั้งหมดของสินค้าที่เคยมีล็อตซื้อเอง (เช่นข้าวสารทั้งประวัติ) ถ้ายังช้าจะเสนอแยก
- ไม่กระทบ worker, FastAPI, public plane, `validate_doc_update`

## Migration

- ไม่ bump `schema_v` ไม่แก้เอกสารเดิม
- deploy (staging ก่อน production, central ก่อน edge) **ก่อน** โค้ดหน้าใหม่ขึ้น:
  1. `pnpm redeploy:access --write --confirm` (Mango index)
  2. `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view)
- ถ้าโค้ดขึ้นก่อน index: `_find` ที่มี `sort` ตอบ error รายการแสดงข้อความผิดพลาด ถ้าโค้ดขึ้นก่อน view: การ์ดแสดง "—" (FR-25)
- เลข manifest: develop ตอนนี้ v9, #1651 ขอ v10 ใครเข้าก่อนได้ v10 อีกตัว rebase เป็น v11

## Decision log

- 2026-12-09 — proposed (#1545); ผลวัดในคอมเมนต์ issue: ต้องย้ายไป DB · เลือก index `(type, occurred_at, _id)` ตัวเดียว ตัวกรองอื่นอยู่ใน selector · reduce view เฉพาะการ์ด/ยอดรวม · สรุปซื้อเองใช้ประวัติรายสินค้าแทน `_sum` · track เป็น draft CR ใน PR เอกสารแยก ให้ @Jackyzaz approve
