---
id: CR-271
title: ปิดกะอัตโนมัติเมื่อเช็คอินค้างเกิน 1 วันหลังจบกะ (`checked_in` → `completed`)
status: approved
date: 2026-11-29
updated: 2026-12-10
requested_by: "@mhapong (#1604, PR #1520)"
decided_by: kong
decision_date: 2026-12-10
layer: volatile
amends: CR-116 (check-out), CR-207 FR-1 (ไม่เปลี่ยน — ใช้กับคนที่ไม่ได้เช็คอินเหมือนเดิม)
affects:
  - docs/data/schema.md §2.9 shift_assignment (กฎเพิ่ม ไม่เปลี่ยนฟิลด์ ไม่ bump `schema_v`)
  - frontend/src/lib/features/volunteers/domain/stale-check-in.ts (ใหม่)
  - frontend/src/lib/features/volunteers/data/shift-assignment.remote.ts (`closeStaleCheckIns`, `checkOut(..., at)`)
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts (interface)
  - frontend/src/lib/features/volunteers/application/queries.ts (`useCloseStaleCheckIns`)
  - frontend/src/routes/(protected)/back-office/volunteers/+page.svelte (เรียกตอนเปิด hub)
  - tests: domain/stale-check-in.test.ts, data/shift-assignment.remote.test.ts
---

# ปิดกะอัตโนมัติเมื่อเช็คอินค้างเกิน 1 วันหลังจบกะ

> **สรุป (TL;DR):**
>
> - อาสาสมัครที่เช็คอินแล้วแต่ไม่มีใครเช็คเอาต์ และกะจบไปแล้ว **ตั้งแต่ 24 ชั่วโมง** ขึ้นไป ระบบเขียน `status: completed` ลง CouchDB
> - เวลาเช็คเอาต์ที่บันทึก = เวลาจบกะ (`duty_window.end_ts`) ไม่ใช่เวลาที่ระบบปิด (ถ้า `check_in_at` ช้ากว่าเวลาจบกะ ใช้ `check_in_at` แทน)
> - ไม่เปลี่ยนฟิลด์ ไม่ bump `schema_v` · ไม่แตะคนที่ไม่ได้เช็คอิน (ยังเป็น "รอยืนยันการเข้างาน" ตาม CR-207)

## ปัญหาที่พบ

- อาสาที่เช็คอินแล้วแต่ไม่มีใครเช็คเอาต์ แถว `shift_assignment` ค้าง `status: checked_in` ไปตลอด เพราะทางเดียวที่เปลี่ยนเป็น `completed` คือการเช็คเอาต์ (QR / manual override / portal) ไม่มีตัวปิดอัตโนมัติ (เจอตอนทำ #1604)
- `volunteer.checked_in` ค้าง `true` การ์ดอาสา (`volunteer-card.svelte`) และแถวรายชื่อ (`roster-row.svelte`) แสดงว่าคนนั้นยังทำงานอยู่
- ตารางกะแสดงคนนั้นเป็น "ปฏิบัติหน้าที่อยู่" และตัวเลข "กำลังปฏิบัติงาน" บนหัว hub (`checkedInNow` ใน `hub-metrics.ts`) นับคนที่กลับไปแล้วของกะวันนั้น
- ประวัติกะไม่มีเวลาเช็คเอาต์ (`check_out_at` ว่าง)

## ทำไมต้องแก้

- **ตัวเลขและสถานะผิดทำให้ตัดสินใจผิด:** เจ้าหน้าที่ใช้ "กำลังปฏิบัติงาน" และสถานะบนการ์ดดูว่ามีคนทำงานอยู่เท่าไร จะเข้าใจว่ามีคนอยู่ทั้งที่ไม่มี และไม่เรียกคนเพิ่ม
- **ค้างไม่หายเอง:** ลืมเช็คเอาต์ครั้งเดียว สถานะค้างจนกว่าจะมีคนไล่เช็คเอาต์ย้อนหลังทีละแถว ซึ่งในช่วงเกิดเหตุแทบไม่มีใครทำ
- **ประวัติไม่ครบ:** กะที่ไม่มีเวลาเช็คเอาต์ ใช้ตรวจย้อนหลังว่าใครทำงานถึงเมื่อไรไม่ได้

## Change

**Before:** `checked_in` เปลี่ยนเป็น `completed` ได้เฉพาะเมื่อเจ้าหน้าที่หรืออาสาสมัครเช็คเอาต์ (QR / manual override / portal)

**After:**

- FR-1 — แถว `shift_assignment` ที่ `status = checked_in`, `shift ≠ flex` และ `now ≥ duty_window.end_ts + 24h` ถือว่า "เช็คอินค้าง"
- FR-2 — แถวที่เช็คอินค้างถูกเช็คเอาต์ด้วยค่า:
  - `status: completed`
  - `check_out_at: duty_window.end_ts` หรือ `check_in_at` ถ้าช้ากว่า (ชั่วโมงทำงานไม่ติดลบ)
  - `check_out_method: manual_override`
  - `check_out_reason: "ปิดกะอัตโนมัติ: ไม่ได้เช็คเอาต์ภายใน 1 วันหลังจบกะ"`
  - `check_out_by: "system:auto-close"`
- FR-3 — `volunteer.checked_in` อัปเดตตามกติกาเช็คเอาต์เดิม (ยังเป็น `true` ถ้ามีกะอื่นที่ยังเช็คอินอยู่)
- FR-4 — ตัวปิดทำงานเมื่อเจ้าหน้าที่เปิด `/back-office/volunteers` (ครั้งละหนึ่งรอบต่อการเปิดหน้า) ถ้าปิดได้ ≥ 1 แถว แจ้ง toast จำนวนแถว
- FR-5 — แถวที่ถูกเช็คเอาต์ไปแล้วระหว่างนั้น (หรือ 409) ข้ามไป รอบถัดไปลองใหม่
- `flex` ไม่มีเวลาจบตายตัว จึงไม่ถูกปิดอัตโนมัติ

**Acceptance:**

- เช็คอินค้าง กะจบ 24h ขึ้นไป → เปิด hub แล้วกลายเป็น "เสร็จสิ้น" และ `check_out_at` = เวลาจบกะ
- กะจบไม่ถึง 24h → ยังเป็น "ปฏิบัติหน้าที่อยู่"
- `assigned` / `standby` ที่ไม่ได้เช็คอิน → ไม่เปลี่ยน
- Audit Trail แสดงเช็คเอาต์นั้นพร้อมเหตุผลและผู้ทำ `system:auto-close`

## Impact

- ข้อมูล: เขียนสถานะลง DB (ไม่ใช่แค่แสดงผล) ด้วยฟิลด์เดิมทั้งหมด
- ขึ้นกับการมีเจ้าหน้าที่เปิด hub: ถ้าไม่มีใครเปิด แถวจะค้างจนกว่าจะมีคนเปิด (ไม่มี job ฝั่ง server)
- `_find` `{type: shift_assignment, status: checked_in}` ไม่มี index เฉพาะ ใช้ `referral-type-status-idx` `(type, status)` ที่ deploy ทุก DB `shelter_*` (ไม่รวม external ตาม CR-252 FR-11) ผลลัพธ์มีน้อย (เฉพาะคนที่เช็คอินอยู่)

## Migration

N/A — ไม่เปลี่ยนรูปเอกสาร แถวที่ค้างอยู่แล้วจะถูกปิดเมื่อเปิด hub ครั้งแรกหลัง deploy

## Decision log

- 2026-11-29 — proposed (@mhapong): ใช้กับคนที่เช็คอินแล้วเท่านั้น · เขียนลง DB · track เป็น CR draft ใน PR #1520
- 2026-12-05 — แก้ตาม review #1520: `check_out_at` ใช้ `check_in_at` แทนเวลาจบกะเมื่อเช็คอินช้ากว่า
- 2026-12-05 — แยก draft CR ออกจาก PR โค้ด #1520 มาเป็น PR เอกสารแยก ตาม review ของ @fishcanwalk โค้ดยังอยู่ใน #1520
- 2026-12-09 — เพิ่ม "ปัญหาที่พบ" และ "ทำไมต้องแก้" (ตรวจกับโค้ดบน develop) แทนหัวข้อ Why เดิม เนื้อหาข้อกำหนดไม่เปลี่ยน
- 2026-12-10 — แก้ตาม review #1648: `amends` ชี้ CR-116 (CR-108 เป็นเรื่อง public pre-registration) และระบุ index `referral-type-status-idx` ที่ใช้จริงใน Impact เนื้อหาข้อกำหนดไม่เปลี่ยน
- 2026-12-10 — approved (kong): รันเลข CR-271 จาก `draft-auto-close-stale-check-ins` อยู่หมวด 06-A-volunteer
