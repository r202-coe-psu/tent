---
id: CR-278
title: item_master.qty_per_person — เก็บเป็น qty_str ตาม schema.md (schema_v 6 → 7)
status: done
date: 2026-12-05
updated: 2026-12-18
requested_by: "#935 (parent #794 — Decimal qty ทั้งระบบ)"
decided_by: kong
layer: volatile
affects:
  - docs/data/schema.md §4.2 item_master (ไม่เปลี่ยนตาราง field — เพิ่ม note schema_v 7 + Migration)
  - schema_v item_master 6 → 7
  - docs/master-data/README.md (ตัวอย่าง `qty_per_person: 1` → `"1"`)
  - frontend/src/lib/features/catalog/domain/catalog.ts (ItemMaster type, itemMasterFieldsSchema, createItemMaster, upgradeItemMasterShape, ITEM_MASTER_SCHEMA_V)
  - frontend/src/lib/features/catalog/domain/quick-create.ts (validate packMultiplier)
  - frontend/src/lib/features/catalog/ui/item-master-form.svelte
  - frontend/src/lib/features/sop-ratios/domain/one-time-demand.ts (type ของ qty_per_person)
  - frontend/src/lib/features/operations/domain/item-merge.ts (รวมสินค้า เรียก `upgradeItemMasterShape` เขียน doc สินค้าต้นทาง จึงได้ `schema_v: 7` + `qty_per_person` เป็น string ตามไปด้วย) · item-merge.test.ts
  - frontend/scripts/seed/master-seed.ts
---

# item_master.qty_per_person — เก็บเป็น qty_str ตาม schema.md

> **สรุป (TL;DR)**
>
> - **เปลี่ยนอะไร:** `item_master.qty_per_person` เขียนลง CouchDB เป็น `qty_str` (เช่น `"0.1"`) แทน JSON number; reader รับทั้ง number (doc เก่า) และ string
> - **เพื่อใคร/ทำไม:** `docs/data/schema.md` §4.2 กำหนดเป็น `qty_str` อยู่แล้ว แต่โค้ดยังเขียน number — ขัด CR-038 (ปริมาณเก็บเป็น string เพื่อคำนวณด้วย Decimal ไม่เพี้ยนแบบ float)
> - **dev ต้อง build:** Zod ใช้ `qtyStrCoerceNonNegativeSchema` + `persistQty`, ฟอร์มส่ง string, quick-create validate ด้วย `qtyGt`, seed เขียน string
> - **กระทบ:** `item_master` schema_v 6 → 7 (เปลี่ยนชนิดค่าที่ persist); ไม่ backfill

## Requirements

- **FR-1** — `itemMasterFieldsSchema.qty_per_person` ต้องใช้ `qtyStrCoerceNonNegativeSchema` (optional): รับ number หรือ string, ค่าติดลบหรือไม่ใช่ตัวเลข → validation error
- **FR-2** — `createItemMaster` และเส้นทางแก้ไขในฟอร์ม (`item-master-form.svelte` → `upgradeItemMasterShape`) ต้องเขียน `qty_per_person` ผ่าน `persistQty` (ไม่มีค่า → ไม่ persist field) และ stamp `schema_v: 7` (`ITEM_MASTER_SCHEMA_V = 7`)
- **FR-3** — type `ItemMaster.qty_per_person` เป็น `string | number` (number = doc ≤ v6); โค้ดที่คำนวณต้องแปลงผ่าน Decimal / `$lib/utils/qty` เท่านั้น ห้าม `Number()` หรือคูณด้วย float
- **FR-4** — `upgradeItemMasterShape` แปลง `qty_per_person` ที่เป็น number เป็น `qty_str` เมื่อ doc เก่าถูกแก้และเขียนกลับ
- **FR-5** — `item-master-form.svelte` เก็บค่าในฟอร์มเป็น string ตามที่ผู้ใช้พิมพ์ (ไม่ `Number(val)`); เปิดแก้ doc เก่าที่เป็น number แสดงค่าเดิมถูกต้อง
- **FR-6** — `quick-create.ts` validate `packMultiplier` ด้วย `qtyGt(..., 0)` แทน `Number(...)`; ข้อความ error เดิม
- **FR-7** — `one-time-demand.ts` รับ `qty_per_person` เป็น `string | number | null`; เงื่อนไข "ไม่ได้ตั้งค่า" ต้องเปลี่ยนจาก `!item.qty_per_person` (ข้อความ `"0"` ถือว่ามีค่า ทำให้ความต้องการเป็น 0) เป็นเช็คแบบ Decimal: ว่าง / `null` / เท่ากับ 0 ทั้งแบบ number และ string (`"0"`, `"0.0"`) → ใช้ 1 และ flag `qtyPerPersonMissing` เหมือนเดิม
- **FR-8** — `master-seed.ts` เขียน `qty_per_person` เป็น string (`"1"`); ตัวอย่างใน `docs/master-data/README.md` ตรงกัน

## Acceptance

- บันทึก `qty_per_person = 0.1` จากฟอร์ม → doc เก็บ `"0.1"` และ `schema_v: 7`
- doc เก่า (`schema_v 6`) ที่เก็บ `0.25` (number) อ่านได้ แสดง `0.25` ในฟอร์มและ master sheet; แก้แล้วบันทึก → `"0.25"` + `schema_v: 7`
- ค่าติดลบ หรือข้อความที่ไม่ใช่ตัวเลข → ฟอร์มขึ้น error ไม่มีการเขียน
- one-time demand: 3 คน × `"0.1"` → ต้องแจก `0.3` (ไม่ใช่ `0.30000000000000004`); `"0"` → ใช้ 1 และ flag ว่าไม่ได้ตั้งค่า
- quick-create: `packMultiplier` `"0"`, `"-1"`, `"abc"` → error `จำนวนต่อแพ็คต้องมากกว่า 0`; `"0.5"` ผ่าน
- unit test: schema coerce (number / string / ค่าผิด), `createItemMaster` persist string, `upgradeItemMasterShape` แปลง number, one-time-demand ด้วยค่า string และ number รวม `"0"` และ `"0.0"` (ต้องใช้ 1 และ flag), quick-create validation
- ทุก `.svelte` ที่แก้ผ่าน `svelte-autofixer`; `pnpm test` และ `pnpm check` ผ่าน

## Why

- CR-038 ย้ายปริมาณทุกตัวใน CouchDB เป็น `qty_str` เพื่อเลี่ยงความเพี้ยนของ float; `time_multiplier`, `capacity_kg`, `conversions[].multiplier` ใน `item_master` ย้ายแล้ว เหลือ `qty_per_person`
- `docs/data/schema.md` §4.2 ระบุ `qty_per_person` เป็น `qty_str` อยู่แล้ว — CR นี้ทำให้โค้ดตรง spec และบันทึก schema_v ที่เปลี่ยนเพราะค่าที่ persist เปลี่ยนชนิด

## Impact

- **Data:** doc `item_master` ใหม่/ที่ถูกแก้ เก็บ `qty_per_person` เป็น string; doc เดิมคงเป็น number จนกว่าจะถูกแก้
- **ไม่กระทบ:** worker/backend/public plane (ไม่มีโค้ดอ่าน field นี้), ตารางสิทธิ์, API contract
- **ไม่อยู่ใน CR นี้:** `CustomIngredientInput.qty_per_person` ใน `kitchen/domain/meal-calc.ts` — เป็นค่าที่กรอกในฟอร์มแผนอาหาร ไม่ได้อ่านจาก `item_master` และคำนวณด้วย Decimal อยู่แล้ว (issue #935 อ้างถึงจุดนี้ก่อนโค้ดเปลี่ยน)

## Migration

- **schema_v 6 → 7:** ไม่ backfill — reader รับทั้ง number (≤ v6) และ string (v7); writer ใหม่ (สร้าง/แก้ในฟอร์ม, รวมสินค้า, seed) เขียน `qty_str` + stamp `schema_v 7` ผ่าน `upgradeItemMasterShape`
- `validate_doc_update` ไม่ตรวจชนิดของ field นี้ — ไม่ต้องแก้

## Decision log

- 2026-12-05 — proposed (วิธี track = CR ไฟล์ใหม่ ตามที่ผู้รับผิดชอบเลือก)
- 2026-12-12 — approved โดย kong · รันเลข CR-278 จาก `draft-item-master-qty-per-person-qty-str` (หมวด 03-C-supply) · แก้ FR-7 จากรีวิว: เงื่อนไข "ไม่ได้ตั้งค่า" ของ one-time demand ต้องเช็คแบบ Decimal เพื่อให้ `"0"` ใช้ 1 และ flag
- 2026-12-18 — done: build FR-1..8 (#935) · quick-create validate ผ่าน `qtyStrCoercePositiveSchema` (refine `qtyGt(…, 0)` ตัวเดียวกับตอนบันทึก) · seed stamp `ITEM_MASTER_SCHEMA_V` แทน `4` · ฟอร์มแสดง error ใต้ช่อง "จำนวนต่อคน"
