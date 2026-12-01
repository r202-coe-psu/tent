---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: ลดข้อมูลลับและข้อมูลส่วนบุคคลที่ค้างในเบราว์เซอร์ (ตั๋วจองหมดอายุ 30 วัน + เสนอ cookie session ให้พอร์ทัลอาสา)
status: proposed
date: 2026-12-01
updated: 2026-12-01
requested_by: "@mhapong (#1516)"
decided_by: <รอ @fishcanwalk>
layer: stable # ส่วน B แตะ auth ของพอร์ทัลอาสา (stable core) ส่วน A เป็น volatile
affects:
  - frontend/src/lib/features/public-register/data/ticket-storage.ts (+ test) — ส่วน A
  - frontend/src/lib/features/public-register/ui/ticket-history.svelte — ส่วน A
  - frontend/src/lib/constants/i18n/public-pre-register.ts — ส่วน A
  - frontend/src/lib/features/volunteer-portal/** + BFF `/api/public/v1/volunteer/**` — ส่วน B (ยังไม่ทำ)
  - docs/changes/06-A-volunteer/CR-127-volunteer-permanent-tracking-token.md (R-1..R-3 จดจำเครื่อง) — ส่วน B แทนที่วิธีเก็บ
  - ไม่มี field ใหม่ ไม่ bump schema_v
---

# ลดข้อมูลลับและข้อมูลส่วนบุคคลที่ค้างในเบราว์เซอร์

> **สรุป (TL;DR):**
>
> - **ส่วน A (ทำใน PR นี้):** ใบลงทะเบียนจองศูนย์ที่เก็บในเครื่อง (มีชื่อ-นามสกุลประชาชน) ถูกลบเองเมื่อจองครบ 30 วัน และมีปุ่ม "ล้างข้อมูลในเครื่องนี้"
> - **ส่วน B (เสนอ ยังไม่ทำ):** พอร์ทัลอาสาเลิกเก็บ token `TKT-VOL-…` ใน `localStorage`/`sessionStorage` เปลี่ยนเป็น session cookie `HttpOnly` ที่ BFF ออกให้และเพิกถอนได้
> - **ไม่เปลี่ยน:** อายุ "จดจำเครื่องนี้" ยังเป็น 7 วันตาม CR-127
> - **กระทบ schema:** ไม่มี

## Requirements

### ส่วน A — ตั๋วจองในเครื่อง (volatile, ทำใน PR นี้)

| ID   | ข้อกำหนด                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1 | ใบลงทะเบียนใน `localStorage` key `smartshelter_public_booking_tickets` ที่ `booked_at` เก่ากว่า 30 วัน ถูกลบออกจากเครื่องเมื่อหน้าอ่านรายการ |
| FR-2 | ใบที่อ่าน `booked_at` ไม่ได้ไม่ถูกลบอัตโนมัติ (กันลบ QR เดียวของประชาชนผิดพลาด)                                                              |
| FR-3 | รายการ "ใบลงทะเบียนของฉัน" มีปุ่ม "ล้างข้อมูลในเครื่องนี้" ลบทุกใบหลังยืนยัน และบอกว่าใบจะถูกลบเองหลังจองครบ 30 วัน                          |
| FR-4 | กติกาเดิมคงไว้: ใบที่เซิร์ฟเวอร์ยืนยันว่าเข้าศูนย์แล้ว (`verified`) ถูกลบเอง, ใบที่ไม่พบไม่ลบเอง, เก็บไม่เกิน 20 ใบ                          |

### ส่วน B — session cookie ของพอร์ทัลอาสา (stable core, รอ approve ก่อนลงมือ)

| ID    | ข้อกำหนด                                                                                                                                                        |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-5  | เข้าพอร์ทัลด้วย token แล้ว BFF ตรวจ token และออก session ที่เพิกถอนได้ ส่งกลับเป็น cookie `HttpOnly; Secure; SameSite=Lax; Path=/` สคริปต์ในหน้าอ่านไม่ได้      |
| FR-6  | หลังเข้าสู่ระบบ ไม่มี `TKT-VOL-…` ใน `localStorage` หรือ `sessionStorage`                                                                                       |
| FR-7  | ไม่ติ๊ก "จดจำเครื่องนี้" = session cookie (หมดเมื่อปิดเบราว์เซอร์ และฝั่งเซิร์ฟเวอร์หมดอายุเท่ากับ session ปัจจุบัน 30 นาที); ติ๊ก = cookie อายุ 7 วัน (CR-127) |
| FR-8  | ออกจากระบบ → ลบ cookie และเพิกถอน session ฝั่งเซิร์ฟเวอร์ทันที                                                                                                  |
| FR-9  | token ถูกเพิกถอนหรือเปลี่ยน → session ที่ออกจาก token นั้นใช้ไม่ได้                                                                                             |
| FR-10 | การเข้าด้วยเบอร์โทรใช้ session cookie แบบเดียวกัน (ไม่เก็บเบอร์ใน `sessionStorage`)                                                                             |

## Why

- token `TKT-VOL-…` เป็น credential ถาวร (CR-127) เก็บใน `localStorage` 7 วันเมื่อติ๊กจดจำ ถ้ามี XSS หรือคนอื่นใช้เบราว์เซอร์ต่อ จะเปิดพอร์ทัลและข้อมูลส่วนตัวของอาสาคนนั้นได้ CSP ปัจจุบัน (nonce, ไม่มี `unsafe-inline`, `e2e/csp.test.ts`) ลดความเสี่ยง XSS แต่ไม่กันกรณีเครื่องใช้ร่วม
- ตั๋วจองเก็บชื่อ-นามสกุลประชาชนค้างในเครื่องไม่มีวันหมดอายุ

## Acceptance

- ส่วน A: `ticket-storage.test.ts` — เก็บครบ 30 วัน, เกินแล้วหาย, `booked_at` อ่านไม่ได้ไม่หาย, ทุกใบหมดแล้ว key ถูกลบ; กดล้างแล้วรายการว่าง
- ส่วน B (ตอนทำ): e2e ตรวจว่าไม่มี token ใน web storage หลังเข้า; ออกจากระบบแล้ว cookie หาย และใช้ cookie เดิมเรียก BFF ไม่ได้; ผู้ใช้ที่จดจำไว้แบบเดิมเข้าได้ต่อ (ดู Migration)

## Impact

- ส่วน A: เฉพาะ client ของหน้าจองศูนย์สาธารณะ
- ส่วน B: BFF `/api/public/v1/volunteer/**` ต้องอ่าน session จาก cookie แทน credential ใน body/header, ต้องมีที่เก็บ session ฝั่งเซิร์ฟเวอร์ (เพิกถอนได้) — เป็นการเปลี่ยน auth ของพอร์ทัล ต้อง review ก่อนตาม CLAUDE.md

## Migration

- ส่วน A: ไม่มี ใบเก่าที่เกิน 30 วันถูกลบเมื่อเปิดหน้าครั้งถัดไป
- ส่วน B: เปิดพอร์ทัลแล้วพบ `volunteer-portal-remembered` เดิม → ส่งไปแลกเป็น cookie (อายุที่เหลือเท่าเดิม) → ลบค่าเดิมจาก `localStorage`; แลกไม่สำเร็จ → ลบค่าเดิมและแสดงหน้าเข้าสู่ระบบ

## Decision log

- 2026-12-01 — proposed (#1516); ผู้ใช้เลือก: ทำระยะสั้นก่อน + ร่าง CR ส่วน cookie, คงอายุจดจำ 7 วัน, ตั๋วจองหมดอายุ 30 วัน + ปุ่มล้าง, ให้ @fishcanwalk approve
