---
id: draft
title: Recipe เพิ่ม field `description` และคงกฎจำนวนเต็มของหน่วยนับ — แก้สูตรอาหารที่ validate พัง
status: proposed
date: 2026-11-30
requested_by: ทีมหน้างาน (แก้ไขสูตรอาหารไม่ได้) — GitHub #1553
decided_by:
layer: volatile
affects:
  - docs/data/schema.md §4.3 `recipe` (+`description` opt)
  - no schema_v bump (additive optional field; doc เดิมยัง valid)
  - frontend/src/lib/features/catalog/domain (`recipeInputSchema`, `createRecipe`, type `Recipe`)
  - frontend/src/lib/features/catalog/ui/recipe-form.svelte
  - frontend/scripts/seed/master-seed.ts (`recipesDef`)
---

# draft-recipe-description-field — สูตรอาหาร: field `description` + ตัดวัตถุดิบที่นับเป็นจำนวนเต็มไม่ได้

> **สรุป (TL;DR):**
>
> - **ปัญหา:** สูตรที่ staff แปลงมาจากอินเทอร์เน็ตมีวัตถุดิบเช่น น้ำมันพืช/น้ำปลา บันทึกเป็นเศษของขวด (เช่น 0.015 ขวด) แต่ `bottle` เป็นหน่วยนับ ต้องเป็นจำนวนเต็ม → แก้ไขสูตรแล้ว validate ไม่ผ่าน「หน่วยนับต้องเป็นจำนวนเต็ม」
> - **เปลี่ยนอะไร:** (a) คงกฎจำนวนเต็มของหน่วยนับไว้; วัตถุดิบที่แสดงเป็นจำนวนเต็มไม่ได้ให้เอาออกจาก `ingredients` (แก้ seed สูตรสต็อกตามนี้) · (b) เพิ่ม field `description` (optional) ใน `recipe` ไว้จดเครื่องปรุง/ปริมาณที่ไม่ตัดสต็อก
> - **กระทบ:** schema.md §4.3 · catalog domain + recipe form · seed `recipesDef` — ไม่ bump `schema_v`, ไม่ต้อง migrate

> **สถานะ:** ข้อเสนอ — **รอเจ้าของโครงการยืนยัน** (คำถามเปิดด้านล่าง)

---

## Requirements

**Domain / data**

- FR-1 — กฎ whole-qty ของหน่วยนับ (CR/#1148, `wholeQtyError`) **คงเดิม**: วัตถุดิบหน่วยนับ (เช่น `bottle`) ต้องเป็นจำนวนเต็ม.
- FR-2 — วัตถุดิบในสูตรที่แสดงเป็นจำนวนเต็มของหน่วยนับไม่ได้ (เช่น น้ำมัน 0.015 ขวด) **ไม่ถูกเก็บใน `ingredients`**; บันทึกเป็นข้อความใน `description` แทน.
- FR-3 — `recipe.description`: `str`, optional, free text, trim, ความยาว ≤ 2000 ตัวอักษร, **ไม่มี field เมื่อว่าง** (ไม่เก็บ `""`).
- FR-4 — `recipeInputSchema` / `createRecipe` / type `Recipe` รองรับ `description`; doc เดิมที่ไม่มี field ยัง valid.

**UI**

- FR-5 — `recipe-form.svelte` มีช่องหมายเหตุ (textarea) ผูก `description` แสดงตัวนับ/จำกัด 2000 ตัวอักษร.

**Seed**

- FR-6 — `master-seed.ts` `recipesDef`: ตัดวัตถุดิบที่เป็นเศษของหน่วยนับออกจากสูตรสต็อก; ใส่รายการที่ตัดไว้ใน `description` ตามเหมาะสม.

## Acceptance

- [ ] แก้ไขสูตรที่เคยพัง (น้ำมัน/น้ำปลาเป็นเศษขวด) แล้วบันทึกได้หลังเอาวัตถุดิบนั้นออก.
- [ ] วัตถุดิบหน่วยนับที่เป็นเศษยังถูก reject ด้วย「หน่วยนับต้องเป็นจำนวนเต็ม」.
- [ ] กรอก/แก้/ล้าง `description` ได้; ค่าว่างไม่ถูกเขียนลง doc; > 2000 ตัวอักษร reject.
- [ ] Tests: domain (`recipeInputSchema` description trim/limit/ว่าง) · seed recipes ผ่าน validation.

## Why

Staff แปลงสูตรที่พบบนอินเทอร์เน็ตเข้าระบบ แล้วบันทึกน้ำมันพืช/น้ำปลาเป็นเศษขวด (เช่น 0.015 ขวด) แต่ `bottle` เป็นหน่วยนับที่ต้องเป็นจำนวนเต็มตามกฎ whole-qty (CR/#1148) จึงแก้ไขสูตรเหล่านั้นไม่ได้ (validate ไม่ผ่าน). การผ่อนกฎจำนวนเต็มจะทำให้สต็อกหน่วยนับเพี้ยน จึงคงกฎไว้และให้วัตถุดิบที่ไม่ได้ตัดสต็อกไปอยู่ในหมายเหตุของสูตรแทน.

## Change

| ก่อน                                                      | หลัง                                        |
| --------------------------------------------------------- | ------------------------------------------- |
| วัตถุดิบเศษของหน่วยนับอยู่ใน `ingredients` → แก้ไขไม่ผ่าน | เอาออกจาก `ingredients`; จดใน `description` |
| `recipe` ไม่มีช่องหมายเหตุ                                | `recipe.description` (str, opt, ≤ 2000)     |

## Open questions (default ที่เลือก — รอเจ้าของโครงการยืนยัน)

- Q1 — ความยาวสูงสุดของ `description`: default **2000 ตัวอักษร** — _awaiting owner confirmation_.
- Q2 — `description` ใช้กับ recipe `override` ของศูนย์ด้วยหรือไม่: default **ใช้ได้ทุก recipe doc (รวม override)** — _awaiting owner confirmation_.
- Q3 — สูตรเดิมใน production ที่มีเศษหน่วยนับ: default **ไม่ migrate อัตโนมัติ**; staff แก้เองเมื่อเปิดแก้ไข — _awaiting owner confirmation_.

## Impact

- `docs/data/schema.md` §4.3 `recipe` — เพิ่มแถว `description` (opt); `updated:` → 2026-11-30.
- `frontend/src/lib/features/catalog` — domain (`recipeInputSchema`, `createRecipe`, type `Recipe`), `ui/recipe-form.svelte`.
- `frontend/scripts/seed/master-seed.ts` — `recipesDef`.

## Migration

N/A — field optional เพิ่มเติม, doc เดิมยัง valid, ไม่ bump `schema_v` (ตามแนวทางเดียวกับ field optional อื่นใน schema.md).

## Decision log

- 2026-11-30 — proposed (รอเจ้าของโครงการยืนยัน)
