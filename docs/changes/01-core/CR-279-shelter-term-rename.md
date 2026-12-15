---
id: CR-279
title: ปรับคำ "ศูนย์อพยพ" เป็น "ศูนย์พักพิง" ให้สอดคล้องทั้งเว็บไซต์ และ migrate ข้อมูลเดิม (#1717)
status: approved
date: 2026-12-15
requested_by: Saktanuth Praditukrit (Peak) (issue #1717)
decided_by: Soravit Sukkarn (Team Lead)
layer: volatile
affects:
  - docs/master-data/README.md §1.3 (`site_kind` `evacuation_center` `label_th`)
  - docs/data/partner-api.md (`site_kind` description)
  - docs/features/public-portal-landing-spec.html
  - docs/task-breakdown/02-people.md (`transferred_shelter` label)
  - frontend UI / i18n / seed / master-data / shelter-import / dashboard-export / tests (PR #1723)
  - frontend/scripts/migrate-shelter-term.ts (`pnpm migrate:shelter-term`)
  - no schema_v bump
why: ปรับคำศัพท์ภาษาไทยของคำว่า shelter ให้สอดคล้องกันทั้งเว็บไซต์ จาก "ศูนย์อพยพ" เป็น "ศูนย์พักพิง"
migration: รัน `pnpm migrate:shelter-term --write --confirm` บน CouchDB `registry` (`master_data`, `shelter`); ไม่ bump `schema_v`
---

# ปรับคำ "ศูนย์อพยพ" เป็น "ศูนย์พักพิง" ให้สอดคล้องทั้งเว็บไซต์

- **CR:** CR-279
- **สถานะ:** Approved by Soravit Sukkarn (Team Lead)
- **เปิดโดยใคร:** Saktanuth Praditukrit (Peak)
- **Module อะไร:** all
- **วันที่:** 15/12/2026
- **วันที่อนุมัติ:** 2026-12-15
- **Issue:** [#1717](https://github.com/r202-coe-psu/tent/issues/1717)

# Summary

- แก้คําในเว็ปไซต์ ทุกจุด จาก ศูนย์อพยพ ไปเป็น ศูนย์พักพิง

# Why

- เพื่อให้คําว่า shelter ในภาษาไทย ของ website มัน consistency กัน โดยทําการเปลี่ยนจาก ศูนย์อพยพ เป็น ศูนย์พักพิง

# Changes

## ข้อความบนหน้าเว็บ (code)

- **Staff UI:** ปุ่ม/aria-label "เลือกศูนย์พักพิง" (backoffice shelter select), รายการศูนย์ (shelter list), หน้าจัดการผู้ใช้, การ์ดโซนในโปรไฟล์ผู้พักพิง ("ศูนย์พักพิง:")
- **Public portal:** ตัวกรองกลุ่ม "ศูนย์พักพิง" / "ศูนย์พักพิงภายนอก", ชิปค้นหา "รวม/เฉพาะศูนย์พักพิงภายนอก", badge "ศูนย์พักพิงภายนอก", ข้อความ "ศูนย์พักพิงปิดแล้ว"
- **Dashboard / Export:** KPI และชีต Excel "อยู่ในศูนย์พักพิง", "ย้ายไปศูนย์พักพิงอื่น", "ออกจากศูนย์พักพิงแล้ว"; ภาพรวมระบบ "ศูนย์พักพิง N ศูนย์"
- **Master data ประเภทศูนย์:** `evacuation_center` label_th เป็น "ศูนย์พักพิง" (seed + fallback `site-kind.ts`) และคำอธิบายในหน้า Master Data
- **Shelter import:** ตัวอย่าง template "ศูนย์พักพิง (Evacuation Center)"
- **Seed / mock:** ชื่อศูนย์ตัวอย่าง (ม.อ., เทศบาลนครหาดใหญ่, เทศบาลเมืองบ้านพรุ), mock ของบอร์ดอาสา
- **PWA:** คำอธิบายใน `site.webmanifest`
- **คำแปลอังกฤษของข้อมูลเก่า:** `LEGACY_SHELTER_TYPE_EN` แปลได้ทั้ง "ศูนย์อพยพ" และ "ศูนย์พักพิง" เป็น "Evacuation Center"
- **Tests:** อัปเดต unit/DOM test, e2e และ backend test ให้ใช้คำใหม่

## ข้อมูลใน database (migrate script)

- Script: `frontend/scripts/migrate-shelter-term.ts` (`pnpm migrate:shelter-term`)
- **ที่แก้ (CouchDB `registry`):**
  - `master_data`: `items[].label_th` / `label` / `label_th_short` / `description`
  - `shelter`: `name`, `shelter_type`
- **MongoDB:** ไม่ต้องรันแยก เพราะ sync worker จะ re-project `public_shelters` ให้เองเมื่อ shelter doc เปลี่ยน
- **ที่ไม่แก้:** doc ประเภทอื่น เช่น audit log และประวัติ (ใช้ `--scan-all` เพื่อดูรายการที่ยังเหลือ แล้วค่อยตัดสินใจเป็นรายกรณี)
- ทุก doc ที่แก้จะประทับ `updated_at` และ `updated_by: migration:<runId>`; รันซ้ำได้ (idempotent)

วิธีรัน (จาก `frontend/`, ต้องมี `COUCHDB_ADMIN_URL`):

```bash
pnpm migrate:shelter-term --scan-all          # dry-run: ดูรายการที่จะแก้ + คำที่ยังเหลือใน DB อื่น
pnpm migrate:shelter-term --write --confirm   # เขียนจริง
```

## ไม่เปลี่ยน

- "ผู้อพยพ", "เส้นทางอพยพ", "เรืออพยพ" (ความหมายต่างจาก shelter)
- label_en ยังเป็น "Evacuation Center"

# Decision

- Approved by Soravit Sukkarn (Team Lead) (2026-12-15)

# Changes Log

- 15/12/2026: เปลี่ยนคำ ศูนย์อพยพ → ศูนย์พักพิง ในหน้าเว็บ 42 ไฟล์ (frontend, seed, e2e, backend test); unit test ผ่าน
- 15/12/2026: เพิ่ม migrate script `pnpm migrate:shelter-term` สำหรับข้อมูลใน CouchDB `registry`; ทดสอบกับ local DB แล้ว: แก้ 4 doc (master_data site_kind 1, shelter 3), รันซ้ำได้ 0, Mongo `public_shelters` อัปเดตตาม
- 15/12/2026: Approved as `CR-279` by Soravit Sukkarn (Team Lead)

# Affects

- `docs/master-data/README.md` §1.3 (`site_kind` ตาราง `evacuation_center` `label_th`)
- `docs/data/partner-api.md` (คำอธิบาย `site_kind` `evacuation_center`)
- `docs/features/public-portal-landing-spec.html` (แก้ใน PR #1723)
- `docs/task-breakdown/02-people.md` (`transferred_shelter` label)
- `frontend/src/lib/constants/i18n/*`, `frontend/src/lib/components/backoffice-shelter-select.svelte`, `frontend/static/site.webmanifest`
- `frontend/src/lib/features/{master-data,public-portal,shelters,shelter-import,data-export,people,system-overview,users,volunteers,operations}/**`
- `frontend/src/routes/(protected)/back-office/overview/evacuees/dashboard-kpi-cards.svelte`
- `frontend/scripts/seed/{master-defs,registry-shelters}.ts`
- `frontend/scripts/migrate-shelter-term.ts` และ `frontend/scripts/migrations/shelter-term.ts` (`pnpm migrate:shelter-term`)
- `frontend/e2e/**`, `backend/tests/test_evacuee.py`
- **ไม่ bump `schema_v`**

# Impact

- **Schema / Data model:** ไม่มี `schema_v` bump; โครงสร้าง doc ของ `master_data` และ `shelter` คงเดิม เปลี่ยนเฉพาะค่าข้อความภาษาไทย
- **CouchDB `registry` & Edge replication:** การรัน `pnpm migrate:shelter-term --write --confirm` แก้ไข `master_data` (`items[].label_th` / `label` / `label_th_short` / `description`) และ `shelter` (`name`, `shelter_type`) พร้อมประทับ `updated_at` / `updated_by: migration:<runId>`; เอกสารใน `registry` จะ replicate ไปยัง edge ตามรอบปกติ
- **MongoDB & Public API cache:**
  - `public_shelters` ใน MongoDB จะถูก sync worker re-project อัตโนมัติเมื่อเอกสาร `shelter` ใน `registry` เปลี่ยน (ไม่ต้องรัน migration ฝั่ง Mongo แยก)
  - `GET /api/public/v1/config/site-kinds` อ่านจาก `registry` โดยตรงและมี `Cache-Control: public, max-age=300` — ป้ายประเภทศูนย์ฝั่ง public จะอัปเดตภายในไม่เกิน 5 นาทีหลังรัน migration
  - หมายเหตุ: หากมีศูนย์ที่ตั้ง `shelter.name_short` เป็นคำเดิม (`ศูนย์อพยพ...`) script ปัจจุบันแก้เฉพาะ `name` และ `shelter_type` (ไม่แก้ `name_short`) — ตรวจรายการที่เหลือได้ด้วย `--scan-all`
- **Backward compatibility:** `LEGACY_SHELTER_TYPE_EN` รองรับการแปลเป็น `"Evacuation Center"` ทั้งจาก `"ศูนย์อพยพ"` และ `"ศูนย์พักพิง"` เพื่อไม่ให้ข้อมูลเก่าหรือการแสดงผลภาษาอังกฤษพัง
- **Docs & Tests:** เอกสาร canonical ที่ระบุใน `# Affects` ควรอัปเดตตามเพื่อให้สอดคล้องกับโค้ด; unit/DOM/E2E และ backend tests อัปเดตใน PR #1723
