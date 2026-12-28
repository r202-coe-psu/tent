---
id: draft
title: Citizen privacy portal — ประชาชน login ด้วย ThaID เพื่อจัดการความยินยอม ขอลบข้อมูล และร้องเรียน PDPA
status: proposed
date: 2026-12-08
updated: 2026-12-09 # review PR #1661: แก้ as-is ให้ตรง develop
requested_by: feedback (issue #764, #765)
decided_by: <เจ้าของโครงการ + DPO>
layer: stable
affects:
  - docs/data/schema.md (doc type ใหม่: คำร้องขอลบข้อมูล, เรื่องร้องเรียน PDPA — ฐานข้อมูลที่เก็บ + VDU)
  - docs/data/api-contract.md (citizen endpoints ใหม่ใต้ `/api/public/v1/citizen/*`)
  - docs/prd/role-permission-matrix.md (บทบาท DPO / ผู้ดูแลคำร้อง)
  - docs/features/pdpa-consent-block-spec.md §1 (หน้าถอน/เปลี่ยนความยินยอมที่อยู่นอกขอบเขต)
  - docs/sitemap.md (`/consent-portal`, `/contact`)
  - frontend/src/lib/server/thaid-oauth.ts (mode `citizen_portal`, citizen session cookie)
  - frontend/src/routes/api/v1/auth/oauth/thaid/{start,callback}
  - frontend/src/routes/(public)/{consent-portal,contact}
  - T-43 (ลบ/anonymize ตามคำร้อง)
why: issue #764 ขอให้ประชาชนสลับสถานะความยินยอม ถอนความยินยอม และขอลบข้อมูลเองได้ ส่วน #765 ขอช่องทางร้องเรียน PDPA ที่ยืนยันตัวตนด้วย ThaID
migration: N/A (doc type ใหม่ ไม่แตะ doc เดิม — ยกเว้นการสลับความยินยอมซึ่งพึ่ง draft-consent-retention-choice)
---

# Citizen privacy portal (ThaID) — ความยินยอม · ขอลบข้อมูล · ร้องเรียน

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** เพิ่มหน้า public 2 หน้าที่ต้อง login ด้วย ThaID: `/consent-portal` (ดู/สลับสถานะความยินยอม, ถอนและขอลบข้อมูล — #764) และ `/contact` (ส่งเรื่องร้องเรียน PDPA พร้อมเลขอ้างอิง — #765)
> - **ทำไม layer = stable:** เพิ่มทางเข้าแบบไม่ใช่ staff ที่อ่าน/เขียน CouchDB ของทุกศูนย์ด้วยสิทธิ์ admin, auth mode ใหม่ของ ThaID และ doc type ใหม่ — ต้อง review ก่อน
> - **สถานะโค้ด:** มี implementation เดิมบน branch `feat/issue-764-citizen-consent-portal` (`67323ef59`) และ `feat/issue-765-thaid-contact-us` (`b1e6e3bb7`) ทำเมื่อ 2026-10-27 (ไม่มีบน GitHub) ก่อน FR-34 / CR-194 และก่อนลบ BFF rate limiter (#627) — **ไม่ rebase ต่อ** จะออกแบบใหม่ตามที่ CR นี้ approve
> - **พึ่ง:** draft-consent-retention-choice (#763) สำหรับการสลับชั่วคราว ↔ ถาวร

## Why

- **#764:** ประชาชนต้องดูสถานะความยินยอม สลับ ชั่วคราว ↔ ถาวร ถอนความยินยอม และขอลบข้อมูลตนเองหรือสมาชิกครอบครัวได้ โดยมี modal ยืนยัน 2 ชั้น ("ลบภายใน 90 วัน" และ "ครั้งหน้าต้องลงทะเบียนใหม่ทั้งหมด")
- **#765:** ช่องทางร้องเรียน PDPA (สงสัยข้อมูลรั่ว, ขอเข้าถึง/สำเนา, ขอแก้ไข, อื่น ๆ) ที่ดึงชื่อและเลขบัตรจาก ThaID แบบแก้ไม่ได้ ได้เลขอ้างอิงไว้ติดตาม และกันสแปมได้
- pdpa-consent-block-spec §1 ระบุว่าหน้าถอน/เปลี่ยนความยินยอมและประวัติแบบ append-only ยังอยู่นอกขอบเขตและ "จะทำพร้อมงานถอนความยินยอม" — CR นี้คืองานนั้น

## Implementation เดิม (สำหรับ review — ไม่ใช้ต่อ)

| ส่วน | ทำอย่างไร | ปัญหาเมื่อเทียบกับ develop |
| --- | --- | --- |
| Auth | ThaID mode `consent_portal` (ชื่อเดิม — CR นี้เสนอ `citizen_portal`) → cookie `thaid_citizen_claim` (HMAC, อายุ 5 นาที) ใช้แบบ peek ไม่ consume | อายุ 5 นาทีคือ "session" ทั้งหมด · ไม่มี logout/rotate · ยังไม่มี spec ว่า citizen session ต่างจาก staff `_session` อย่างไร |
| หาผู้อพยพ | วนทุก shelter DB ด้วย `adminRaw` + `_find` `person_id.number` | ใช้ admin credentials จาก public endpoint · N คำขอต่อศูนย์ · ต้องมี index · คนเดียวอยู่หลายศูนย์ได้ |
| สลับความยินยอม | เขียน `consent_type` ระดับบนสุด | ขัดกับ `evacuee.consent` (FR-34) |
| คำร้องลบ | doc `pdpa_deletion_request` ใน shelter DB, `due_at` = +90 วัน | doc type ไม่อยู่ใน schema/VDU (เขียนด้วย admin จึงข้าม VDU) · ไม่มีหน้า staff/DPO รับเรื่อง · ไม่ผูกกับ T-43 |
| ร้องเรียน | doc `pdpa_complaint` ใน registry DB เก็บชื่อเต็ม + เบอร์ + อีเมล | PII ใหม่ใน registry · ไม่มีหน้า DPO · ไฟล์แนบเป็นแค่ข้อความ |
| Rate limit | `complaintIpLimiter` ใน `rate-limiter.ts` | ไฟล์นี้ถูกลบออกจาก develop แล้ว (#627) |

## Change (เสนอ — รอตัดสิน)

1. **Citizen auth:** ThaID mode `citizen_portal` ออก cookie session ของประชาชน (signed, httpOnly, อายุตาม Q-1) แยกจาก `_session` ของ staff — ไม่ให้สิทธิ์ CouchDB ใด ๆ, ทุกอย่างผ่าน BFF
2. **API (BFF, server-only):**
   - `GET /api/public/v1/citizen/consent-profile` — รายการ evacuee ที่ `person_id.number` ตรงกับ claim (และสมาชิกครัวเรือนตาม Q-3) พร้อมสถานะ consent
   - `PATCH /api/public/v1/citizen/consent` — สลับ `consent.retention` (ตาม draft-consent-retention-choice) โดยสร้าง `consent.ref` ใหม่, `channel: web` และเขียนประวัติตาม Q-4
   - `POST /api/public/v1/citizen/deletion-request` — สร้างคำร้อง `due_at` = +90 วัน
   - `POST /api/public/v1/citizen/complaints` — สร้างเรื่องร้องเรียน + เลขอ้างอิง `CMP-xxxxxxxx`
3. **Doc type ใหม่** (ฐานข้อมูลตาม Q-2): `privacy_request` (`kind`: `erasure` | `complaint` · `status`: `pending` | `in_progress` | `done` | `rejected` · `due_at` · `ref` · `citizen_id_masked` · ช่องติดต่อ) + VDU
4. **ฝั่ง staff:** หน้ารายการคำร้องสำหรับ DPO (Q-5) — ไม่มีหน้านี้ คำร้องจะไม่มีใครเห็น · พิจารณาวางต่อจาก `/admin/consent` ที่ sitemap วางไว้แล้ว (FR-52, ยังไม่มี route)
5. **กันสแปม:** reCAPTCHA gate ที่มีอยู่ (`$lib/server/security/recaptcha-gate.ts`) + จำกัดจำนวนคำร้องเปิดต่อ citizen id (แทน IP rate limiter ที่ถูกลบ)

## คำถามที่ต้องตัดสินก่อน approve

- **Q-1** อายุ citizen session และการ logout
- **Q-2** เก็บคำร้องที่ไหน: shelter DB ของ evacuee, `registry`, หรือ DB ใหม่สำหรับ DPO (central เท่านั้น แบบ `audit_log`)
- **Q-3** ขอลบ/สลับแทน "สมาชิกในครอบครัว" ได้แค่ไหน — ผู้ลงทะเบียน (`given_by = self`) ทำแทน `household_member` ได้หรือไม่ ผู้เยาว์ใช้ ThaID ไม่ได้
- **Q-4** ประวัติความยินยอมแบบ append-only (pdpa-consent-block-spec D9) — ทำใน CR นี้หรือไม่
- **Q-5** ใครรับเรื่อง (บทบาท DPO ใน role-permission-matrix) และ 90 วันนับจากอะไร · ลบจริงหรือ anonymize ตาม CR-194 D-6
- **Q-6** ถอนความยินยอมขณะยังพักอยู่ในศูนย์ — ผลต่อการให้บริการ (pdpa-consent-block-spec §10, D21)
- **Q-7** ไฟล์แนบของเรื่องร้องเรียน: รับไฟล์จริงหรือไม่ (ขนาด/ชนิด/ที่เก็บ)

## Impact

ThaID OAuth helper + callback, BFF routes ใหม่ 4 ตัว, schema + VDU ของ doc type ใหม่, หน้า public 2 หน้า, หน้า staff สำหรับ DPO, i18n TH/EN, unit + e2e test, sitemap, api-contract, role matrix

## Migration

N/A — doc type ใหม่

## Decision log

- 2026-12-08 — proposed (rebase branch #764/#765 พบว่าขัดกับ develop จึงหยุดและเปิด CR ก่อนเขียนโค้ดใหม่)
- 2026-12-09 — review PR #1661: แก้ข้อเท็จจริง as-is ให้ตรงกับ develop (ข้อความ policy/terms, `notice_version`, ชื่อ ThaID mode, affects) และระบุว่า commit ของ branch เดิมไม่มีบน GitHub
