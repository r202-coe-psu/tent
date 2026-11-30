---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: แจ้งเหตุที่ไม่มีสิทธิ์ใช้งานที่ /portal และแยกตัวกรองบัญชีตามสิทธิ์ (amend CR-221)
status: proposed
date: 2026-11-30
updated: 2026-11-30
requested_by: "@mhapong (#1077)"
decided_by: <รอ @fishcanwalk>
layer: volatile
affects:
  - docs/changes/06-A-volunteer/CR-221-coordinator-grant-edit-and-roles.md (เพิ่ม FR-29, FR-30 และแก้ FR-9 ตัวกรอง)
  - frontend/src/routes/api/v1/me/access-notice/+server.ts (ใหม่)
  - frontend/src/lib/features/volunteers/server/my-access-notice.ts (ใหม่)
  - frontend/src/lib/features/me/{domain/access-notice.ts, ui/my-access-notice.svelte, application, data}
  - frontend/src/lib/features/portal/ui/portal-menu.svelte, frontend/src/routes/(protected)/portal/+page.svelte
  - frontend/src/lib/features/volunteers/domain/volunteer-access-status.ts, ui/volunteer-filter-bar.svelte, ui/people-tab.svelte
  - ไม่เปลี่ยนรูป doc ไม่ bump schema_v
---

# แจ้งเหตุที่ไม่มีสิทธิ์ใช้งานที่ /portal และแยกตัวกรองบัญชีตามสิทธิ์

> **สรุป (TL;DR):**
>
> - **เปลี่ยนอะไร:** บัญชีที่ login ได้แต่ไม่มี role ในศูนย์ใดเลย เห็นข้อความบอกเหตุและผู้ที่ต้องติดต่อที่ `/portal` แทน "ยังไม่มีเมนู…"; ตัวกรองบัญชีในแท็บรายชื่อแยก "มีสิทธิ์" ออกจาก "สิทธิ์หมดอายุหรือไม่มีสิทธิ์"
> - **ทำไม:** grant หมดอายุหรือถูกเพิกถอนแล้วบัญชียัง login ได้ (CR-213 FR-12) ผู้ใช้เห็นเมนูว่างโดยไม่รู้เหตุ และตัวกรอง "มีบัญชีแล้ว" นับคนที่ใช้ระบบไม่ได้แล้วรวมอยู่ (#1077)
> - **dev ต้องทำ:** endpoint `GET /api/v1/me/access-notice`, กล่องข้อความที่ `/portal`, ตัวเลือกตัวกรองใหม่
> - **กระทบ schema/scope:** ไม่มี field ใหม่ ไม่ bump `schema_v` อ่าน audit `role_grant.*` ที่มีอยู่แล้ว (CR-213 FR-14)

## สิ่งที่ทำแล้วก่อน CR นี้ (#1044, CR-221)

portal จิตอาสาแสดงสถานะสิทธิ์ต่อศูนย์ (FR-26 ถึง FR-28), ป้ายในหลังบ้านแยก `lapsed` (FR-9), coordinator เห็นสถานะ (FR-25) CR นี้ไม่แตะส่วนเหล่านั้น

## Requirements

| ID     | ข้อกำหนด                                                                                                                                                                                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-29  | `/portal` ของบัญชีที่ไม่มี role `shelter:*` ในศูนย์ใดเลยและไม่ใช่ `system_admin` ต้องแสดงกล่องแจ้งเหตุแทนข้อความ "ยังไม่มีเมนูสำหรับบทบาทของคุณในศูนย์นี้" บัญชีที่มี role ในศูนย์อื่นยังเห็นข้อความเดิม                                                                                         |
| FR-29a | grant ล่าสุดที่สิ้นสุด (audit `role_grant.expired` / `revoked` / `verification_revoked` ทุกศูนย์ เลือกอันใหม่สุด) → หัวข้อ "หมดอายุแล้ว" / "ถูกเพิกถอนแล้ว" / "สิ้นสุดเพราะผลยืนยันตัวตนถูกยกเลิก" พร้อม role ชื่อศูนย์ วันที่สิ้นสุด และ "ติดต่อผู้ประสานงานอาสาสมัครของศูนย์เพื่อขอสิทธิ์ใหม่" |
| FR-29b | ไม่เคยมี grant สิ้นสุด (ไม่เคยได้สิทธิ์ หรือสมัครเองแบบ public) → "บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด" + ติดต่อผู้ประสานงานอาสาสมัครหรือผู้จัดการศูนย์ (ใช้ข้อความเดียวกันทั้งสองกรณี)                                                                                                    |
| FR-29c | `GET /api/v1/me/access-notice` ตอบเฉพาะบัญชีที่ login อยู่ (`_session`): `{ kind: 'none' }` หรือ `{ kind: 'ended', shelter_code, shelter_name, role, reason, ended_at }` ห้ามคืนผู้ที่เพิกถอน; ศูนย์ที่อ่าน audit ไม่ได้ข้ามไป ไม่ทำให้ทั้งคำขอล้ม                                               |
| FR-30  | ตัวกรอง "บัญชีใช้งาน" ในแท็บรายชื่อมี 4 ค่า: ทั้งหมด / "มีบัญชี มีสิทธิ์ใช้งาน" (`active`) / "มีบัญชี แต่สิทธิ์หมดอายุหรือไม่มีสิทธิ์" (`lapsed`, `deactivated`) / "ยังไม่มีบัญชี" (`none`) แทน "มีบัญชีแล้ว" ที่นับทุกสถานะที่ไม่ใช่ `none`                                                     |

## Why

- ผู้ใช้ที่สิทธิ์หมดอายุเห็น "เข้าสู่ระบบสำเร็จ" แล้วเจอเมนูว่าง ไม่รู้ว่าต้องขอสิทธิ์ใหม่จากใคร
- staff กรอง "มีบัญชีแล้ว" เพื่อหาคนที่ใช้ระบบได้ แต่ได้คนที่สิทธิ์หมดอายุปนมา
- audit การสิ้นสุด grant มีอยู่ในทุก DB ศูนย์แล้ว (CR-213 FR-14, index `role-grant-audit-by-target`) จึงไม่ต้องเก็บข้อมูลใหม่

## Acceptance

- บัญชีที่ grant หมดอายุ เปิด `/portal` เห็น "สิทธิ์ใช้งานระบบของคุณหมดอายุแล้ว" พร้อม role ศูนย์ และวันที่
- บัญชีที่ไม่เคยได้สิทธิ์เห็น "บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด"
- บัญชีที่มี role ในศูนย์อื่นเห็นข้อความเดิม
- ตัวกรอง "มีบัญชี มีสิทธิ์ใช้งาน" ไม่มีคนที่สิทธิ์หมดอายุ และ "มีบัญชี แต่สิทธิ์หมดอายุหรือไม่มีสิทธิ์" มีคนเหล่านั้น
- เทสต์: `my-access-notice.test.ts`, `access-notice.test.ts`, `volunteer-access-status.test.ts`

## Impact

- **Runtime:** endpoint อ่าน audit ด้วย `_find` บน index เดิม ศูนย์ละ 1 คำขอ เรียกเฉพาะตอน `/portal` ไม่มีเมนู
- **ไม่กระทบ:** รูป doc, `schema_v`, `validate_doc_update`, สิทธิ์, portal จิตอาสาแบบ public

## Migration

ไม่มี (ไม่มี field ใหม่)

## Decision log

- 2026-11-30 — proposed (#1077); ผู้ approve = @fishcanwalk; ใช้ draft CR ไฟล์ใน PR; ข้อความกรณีไม่เคยได้สิทธิ์และสมัครเองใช้ข้อความเดียวกัน (FR-29b)
