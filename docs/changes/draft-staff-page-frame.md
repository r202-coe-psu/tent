---
id: draft
title: กรอบหน้าหลังบ้านแบบเดียวกันทุกหน้า และแท็บเส้นใต้แทนแท็บ pill (#1628)
status: proposed
date: 2026-12-28
updated: 2026-12-28
requested_by: ทีม (GitHub #1628)
decided_by: รอเจ้าของโครงการอนุมัติ
layer: volatile
affects:
  - frontend/src/lib/components/staff-page-shell.svelte
  - frontend/src/routes/(protected)/back-office
  - frontend/src/routes/(protected)/onsite/+layout.svelte
  - frontend/src/routes/(public)/design-system
  - .agents/skills/civic-design-system และ frontend/.agents/skills/civic-design-system
why: หน้าหลังบ้านกำหนดความกว้างและระยะขอบเอง ขอบซ้ายของหัวข้อจึงกระโดดเมื่อเปลี่ยนเมนู และคู่มือไม่ได้บอกว่าหน้าไหนใช้ความกว้างแบบไหน
migration: ไม่มี ไม่แตะข้อมูลและ schema_v
---

# draft-staff-page-frame

## กติกา

1. หน้าหลังบ้านใช้ `StaffPageShell` และไม่กำหนดความกว้างหรือระยะขอบของหน้าเอง
2. หน้าตารางและบอร์ดใช้เต็มความกว้าง หน้าฟอร์มและหน้ารายละเอียดกว้างไม่เกิน `7xl`
3. ทุกความกว้างชิดซ้าย ระยะขอบเท่ากับแถบหัว (16px บนมือถือ, 24px ตั้งแต่จอ 640px)
4. แต่ละหน้ามี `h1` เดียว เมื่อหน้ามีหัวข้อจาก `StaffPageShell` ชื่อในแถบหัวเป็นข้อความธรรมดา
5. แท็บทั่วไปใช้แบบเส้นใต้ตาม `/design-system` ข้อ 14
6. `/onsite` ใช้หัวหน้าเพจแบบส่วนลงทะเบียนตามเดิม บนจอตั้งแต่ 1024px ผู้ที่เห็น sidebar หลังบ้านจะไม่เห็นแถบบนที่ซ้ำกับ sidebar

## สิ่งที่แทนข้อสรุปเดิม

- #467 (2026-10-28) เลือกแท็บแบบ pill เทา ข้อ 5 แทนข้อสรุปนั้น เพราะ `/design-system` ที่เขียนใหม่ใน PR #1775 (2026-12-24) กำหนดแบบเส้นใต้
- #467 ให้แถบหัวเลิกใช้ `h1` ทุกหน้าพร้อมกัน ข้อ 4 เปลี่ยนเฉพาะหน้าที่ย้ายแล้ว หน้าที่ยังไม่ย้ายจึงไม่ขาด `h1`

## ขอบเขต

- **รอบแรก:** จัดการผู้เข้าพัก, คลัง, บันทึกเหตุการณ์, บัญชีอาสาสมัคร และแถบบนของ `/onsite`
- **รอบถัดไป:** หน้าอื่นในรายชื่อยกเว้นของ `back-office/page-frame.test.ts` แยกตาม feature
- **ไม่รวม:** `/back-office/sop-parameters` เพราะ PR #1799 ลบหน้านี้
