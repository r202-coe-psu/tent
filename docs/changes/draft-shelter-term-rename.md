# ปรับคำ "ศูนย์อพยพ" เป็น "ศูนย์พักพิง" ให้สอดคล้องทั้งเว็บไซต์

- **สถานะ: Draft**
- **เปิดโดยใคร:** Saktanuth Praditukrit (Peak)
- **Module อะไร:** all
- **วันที่:** 15/12/2026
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

- team lead

# Changes Log

- 15/12/2026: เปลี่ยนคำ ศูนย์อพยพ → ศูนย์พักพิง ในหน้าเว็บ 42 ไฟล์ (frontend, seed, e2e, backend test); unit test ผ่าน
- 15/12/2026: เพิ่ม migrate script `pnpm migrate:shelter-term` สำหรับข้อมูลใน CouchDB `registry`; ทดสอบกับ local DB แล้ว: แก้ 4 doc (master_data site_kind 1, shelter 3), รันซ้ำได้ 0, Mongo `public_shelters` อัปเดตตาม
