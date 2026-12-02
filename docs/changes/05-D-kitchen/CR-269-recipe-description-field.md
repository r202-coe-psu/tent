---
id: CR-269
title: Recipe เพิ่ม field `description` และคงกฎจำนวนเต็มของหน่วยนับ — แก้สูตรอาหารที่ validate พัง
status: approved
date: 2026-11-30
updated: 2026-12-02
requested_by: ทีมหน้างาน (แก้ไขสูตรอาหารไม่ได้) — GitHub #1553
decided_by: "Soravit Sukkarn (Team Lead)"
decision_date: 2026-12-02
layer: volatile
affects:
  - docs/data/schema.md §4.3 `recipe` (+`description` opt)
  - no schema_v bump (additive optional field; doc เดิมยัง valid)
  - frontend/src/lib/features/catalog/domain (`recipeInputSchema`, `createRecipe`, type `Recipe`)
  - frontend/src/lib/features/catalog/ui/recipe-form.svelte
  - frontend/src/lib/features/catalog/ui/recipe-tab.svelte (sheet รายละเอียดสูตร)
  - frontend/scripts/seed/recipe-defs.ts (ย้ายออกจาก `master-seed.ts`)
  - frontend/scripts/migrate-recipe-whole-qty.ts (ใหม่)
  - frontend/package.json (`migrate:recipe-whole-qty`)
---

# CR-269 — สูตรอาหาร: field `description` + ตัดวัตถุดิบที่นับเป็นจำนวนเต็มไม่ได้

> **สรุป (TL;DR):**
>
> - **ปัญหา:** สูตรที่ staff แปลงมาจากอินเทอร์เน็ตมีวัตถุดิบเช่น น้ำมันพืช/น้ำปลา บันทึกเป็นเศษของขวด (เช่น 0.015 ขวด) แต่ `bottle` เป็นหน่วยนับ ต้องเป็นจำนวนเต็ม → แก้ไขสูตรแล้ว validate ไม่ผ่าน「หน่วยนับต้องเป็นจำนวนเต็ม」
> - **เปลี่ยนอะไร:** (a) คงกฎจำนวนเต็มของหน่วยนับไว้; วัตถุดิบที่แสดงเป็นจำนวนเต็มไม่ได้ให้เอาออกจาก `ingredients` (แก้ seed สูตรสต็อกตามนี้) · (b) เพิ่ม field `description` (optional) ใน `recipe` ไว้จดเครื่องปรุง/ปริมาณที่ไม่ตัดสต็อก
> - **กระทบ:** schema.md §4.3 · catalog domain + recipe form/detail sheet · seed `recipe-defs.ts` · migration script ใหม่ — ไม่ bump `schema_v`; ข้อมูลเดิม migrate ด้วย script ครั้งเดียว (FR-7)

> **สถานะ:** approved 2026-12-02 โดย Soravit Sukkarn (Team Lead) — รันเลขจาก `draft-recipe-description-field`

---

## Requirements

**Domain / data**

- FR-1 — กฎ whole-qty ของหน่วยนับ ([CR-248](../03-C-supply/CR-248-count-unit-whole-qty.md), `wholeQtyError`) **คงเดิม**: วัตถุดิบหน่วยนับ (เช่น `bottle`) ต้องเป็นจำนวนเต็ม.
- FR-2 — วัตถุดิบในสูตรที่แสดงเป็นจำนวนเต็มของหน่วยนับไม่ได้ (เช่น น้ำมัน 0.015 ขวด) **ไม่ถูกเก็บใน `ingredients`**; บันทึกเป็นข้อความใน `description` แทน.
- FR-3 — `recipe.description`: `str`, optional, free text, trim, ความยาว ≤ 2000 ตัวอักษร, **ไม่มี field เมื่อว่าง** (ไม่เก็บ `""`).
- FR-4 — `recipeInputSchema` / `createRecipe` / type `Recipe` รองรับ `description`; doc เดิมที่ไม่มี field ยัง valid.

**UI**

- FR-5 — `recipe-form.svelte` มีช่อง「รายละเอียดสูตร」(textarea) ผูก `description` จำกัดที่ input ด้วย `maxlength` 2000 ตัวอักษร (ไม่มีตัวนับ); sheet รายละเอียดสูตรใน `recipe-tab.svelte` แสดง `description` เมื่อมีค่า.
- FR-5a — `description` ใช้ได้กับทุก recipe doc รวม recipe `override` ของศูนย์ (Q2).

**Seed**

- FR-6 — สูตรสต็อกใน seed (`frontend/scripts/seed/recipe-defs.ts`, ย้ายออกจาก `master-seed.ts`): ตัดวัตถุดิบที่เป็นเศษของหน่วยนับออก; ใส่รายการที่ตัดไว้ใน `description` ตามเหมาะสม.

**Migration ข้อมูลเดิม**

- FR-7 — Migration script `frontend/scripts/migrate-recipe-whole-qty.ts` เรียกด้วย `pnpm migrate:recipe-whole-qty`.
  - **ขอบเขต:** recipe ใน catalog DB และ recipe `override` ใน `shelter_*` ทุก DB.
  - **การแปลง:** วัตถุดิบหน่วยนับ (`dimension: count`) ที่ `quantity` ไม่เป็นจำนวนเต็ม → ลบออกจาก `ingredients` แล้วต่อบรรทัด `<ชื่อ item> <quantity> <หน่วย>` ท้าย `description` (trim, ≤ 2000).
  - **ความปลอดภัย:** ค่าเริ่มต้นเป็น dry-run; เขียนจริงต้องใส่ `--write --confirm` · รันซ้ำได้ (idempotent) · เขียนด้วย `_rev` ล่าสุด.
  - **ข้ามแล้วรายงานให้คนแก้เอง:** ลบแล้ว `ingredients` ว่าง · `description` จะยาวเกิน 2000 · หา `item_master` ไม่เจอ.
  - **นอกขอบเขต:** recipe ที่ศูนย์สร้างเอง (ไม่ใช่ `override`) ใน `shelter_*` ที่มีเศษของหน่วยนับ ถูก**รายงานอย่างเดียว ไม่เขียน** ให้คนแก้เอง (เจ้าของยืนยัน 2026-12-02).
  - **Test:** ตรรกะแปลงข้อมูลแยกเป็น pure function และมี unit test.

## Acceptance

- [ ] แก้ไขสูตรที่เคยพัง (น้ำมัน/น้ำปลาเป็นเศษขวด) แล้วบันทึกได้หลังเอาวัตถุดิบนั้นออก.
- [ ] วัตถุดิบหน่วยนับที่เป็นเศษยังถูก reject ด้วย「หน่วยนับต้องเป็นจำนวนเต็ม」.
- [ ] กรอก/แก้/ล้าง `description` ได้; ค่าว่างไม่ถูกเขียนลง doc; > 2000 ตัวอักษร reject.
- [ ] recipe `override` ของศูนย์กรอก/แสดง `description` ได้เหมือน recipe กลาง.
- [ ] หลังรัน `pnpm migrate:recipe-whole-qty --write --confirm` ไม่มีสูตร (catalog + `shelter_*` override) ที่มีเศษของหน่วยนับเหลือ ยกเว้นรายการที่ script รายงานว่าข้าม; รันซ้ำแล้วไม่มีอะไรเปลี่ยน.
- [ ] Tests: domain (`recipeInputSchema` description trim/limit/ว่าง) · seed recipes ผ่าน validation · pure function ของ migration (แปลง/ข้าม/idempotent).

## Why

Staff แปลงสูตรที่พบบนอินเทอร์เน็ตเข้าระบบ แล้วบันทึกน้ำมันพืช/น้ำปลาเป็นเศษขวด (เช่น 0.015 ขวด) แต่ `bottle` เป็นหน่วยนับที่ต้องเป็นจำนวนเต็มตามกฎ whole-qty ([CR-248](../03-C-supply/CR-248-count-unit-whole-qty.md)) จึงแก้ไขสูตรเหล่านั้นไม่ได้ (validate ไม่ผ่าน). การผ่อนกฎจำนวนเต็มจะทำให้สต็อกหน่วยนับเพี้ยน จึงคงกฎไว้และให้วัตถุดิบที่ไม่ได้ตัดสต็อกไปอยู่ในหมายเหตุของสูตรแทน.

ข้อมูลเดิมต้อง migrate (Q3): ถ้าไม่ migrate สูตรเดิมยังถูกเลือกไปวางแผนมื้ออาหารได้ และ `meal-calc` ปัดจำนวนขึ้น (CR-248 FR-3) เช่น สูตรสำหรับ 100 คนใช้น้ำมัน 0.015 ขวด มื้อ 150 คน ได้ 0.0225 แล้วถูกปัดเป็น 1 ขวด → เบิกเต็มขวดทุกมื้อ สต็อกถูกตัดเกินจริงจนกว่าจะมีคนเข้าไปแก้สูตร.

## Change

| ก่อน                                                      | หลัง                                        |
| --------------------------------------------------------- | ------------------------------------------- |
| วัตถุดิบเศษของหน่วยนับอยู่ใน `ingredients` → แก้ไขไม่ผ่าน | เอาออกจาก `ingredients`; จดใน `description` |
| `recipe` ไม่มีช่องหมายเหตุ                                | `recipe.description` (str, opt, ≤ 2000)     |
| สูตรเดิมที่มีเศษของหน่วยนับค้างอยู่ใน DB                  | migrate ด้วย script ครั้งเดียว (FR-7)       |

## Decisions (เจ้าของโครงการยืนยัน 2026-12-01)

- Q1 — ความยาวสูงสุดของ `description`: **2000 ตัวอักษร** (FR-3).
- Q2 — `description` ใช้กับ recipe `override` ของศูนย์ด้วย: **ใช่ ใช้ได้ทุก recipe doc รวม override** (FR-5a).
- Q3 — สูตรเดิมที่มีเศษของหน่วยนับ: **migrate ด้วย script ครั้งเดียว** แทน default เดิมที่ให้ staff แก้เอง (FR-7).

## Impact

- `docs/data/schema.md` §4.3 `recipe` — เพิ่มแถว `description` (opt); `updated:` → 2026-12-02.
- `frontend/src/lib/features/catalog` — domain (`recipeInputSchema`, `createRecipe`, type `Recipe`), `ui/recipe-form.svelte`, `ui/recipe-tab.svelte`.
- `frontend/scripts/seed/recipe-defs.ts` — สูตรสต็อกใน seed (ย้ายออกจาก `master-seed.ts`).
- `frontend/scripts/migrate-recipe-whole-qty.ts` — migration script ใหม่ (FR-7).
- `frontend/package.json` — script `migrate:recipe-whole-qty`.

## Migration

- **Schema:** ไม่ bump `schema_v` — `description` เป็น field optional เพิ่มเติม และ shape ของ doc ไม่เปลี่ยน (doc เดิมยัง valid).
- **ข้อมูล (FR-7):**
  1. รัน `pnpm migrate:recipe-whole-qty` (dry-run) แล้วตรวจรายการที่จะเปลี่ยนและรายการที่ถูกข้าม.
  2. รัน `pnpm migrate:recipe-whole-qty --write --confirm`.
  3. แก้รายการที่ script รายงานว่าข้ามหรืออยู่นอกขอบเขตด้วยมือ.

## Decision log

- 2026-11-30 — proposed (รอเจ้าของโครงการยืนยัน)
- 2026-12-01 — เจ้าของโครงการตอบ Q1–Q3 (Q3 → FR-7)
- 2026-12-02 — ปรับข้อความ FR-5/FR-6/Impact ให้ตรงกับ implementation ใน #1622 (`maxlength` ไม่มีตัวนับ, seed ย้ายไป `recipe-defs.ts`, แสดง `description` ใน sheet รายละเอียดสูตร)
- 2026-12-02 — FR-7: recipe ที่ศูนย์สร้างเอง (ไม่ใช่ override) รายงานอย่างเดียว ไม่เขียน (ตาม implementation ใน #1622) — เจ้าของโครงการยืนยันขอบเขตนี้ 2026-12-02
- 2026-12-02 — Approved โดย Soravit Sukkarn (Team Lead) กำหนดหมายเลข CR-269 (ต่อจาก CR-268) · ย้ายไฟล์ไปหมวด `05-D-kitchen/` · แก้อ้างอิงกฎ whole-qty เป็น CR-248
