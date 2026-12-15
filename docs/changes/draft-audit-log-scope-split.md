---
id: draft
title: แยกที่เก็บ Audit Log ตาม scope และยุบ DB audit_log
status: draft
date: 2026-12-15
requested_by: Saktanuth Praditukrit (Peak) — GitHub #1693
decided_by:
layer: stable-core
affects:
  - docs/data/schema.md §2.12 `audit` (+`changes`, bump schema_v) · §11 DB `audit_log` (ลบ)
  - docs/data/data-model.md (ตาราง DB · `registry`)
  - docs/prd/role-permission-matrix.md (แถว Audit Log) · docs/features/audit-privacy-rbac-flow-spec.html
  - CR-259 (db `audit_log`) · CR-260 (worker audit diff)
  - frontend: lib/server/audit-log.ts · audit-log-design.ts · shelter-access-design.ts · registry-design.ts · scripts/sync-central-db.ts · features/audit-log/** · BFF routes ที่เขียน audit
  - worker: audit_log.py (ลบ) · audit_diff.py · couch/processor.py · couch/bootstrap.py · config.py
  - config: AUDIT_DIFF_ENABLED default true (.env.example, docker-compose*.yml)
---
# Docs Header

- ชื่อ Doc: CR — แยกที่เก็บ Audit Log ตาม scope และยุบ DB audit_log
- สถานะ: Draft
- เปิดโดย: Saktanuth Praditukrit (Peak)
- Module: ทุกส่วนที่เกี่ยวกับ Audit log
- วันที่: 15/12/2026

# Summary

- เดิมตอนนี้ระบบ Audit log ถูกเก็บอยู่ใน Database ที่ชื่อว่า audit_log สำหรับ log ที่ไม่ได้ระบุศูนย์เจาะจง และ log ที่อยู่ประจำศูนย์ จะอยู่ใน Database ประจำศูนย์ (เช่น sh_001) ในลักษณะรูปแบบ audit:......
  และมี worker กลางที่คอย sync audit ประจำศูนย์มาไว้ใน db audit_log ทำให้ db audit_log จะเก็บ log ทั้งของที่ไม่ได้ระบุศูนย์เจาะจง และของแต่ละศูนย์
  สิ่งที่จะทำคือเอา audit_log db ออกแล้วไปใส่ใน registry สำหรับ log ที่ไม่ได้ระบุศูนย์เฉพาะเจาะจงเท่านั้น และตัด worker ที่ทำหน้าที่ sync audit log จากแต่ละศูนย์เข้าใส่ใน db ที่เก็บ log กลาง

# Why

- ลดความซ้ำซ้อนในการเก็บข้อมูล เนื่องจากแบบเดิม จะเก็บ log ของเฉพาะศูนย์จะอยู่ใน db ทั้ง 2 อัน
- ให้แต่ละ log มีที่เก็บตาม scope ของข้อมูล
- ลดการพึ่ง Worker

# Changes

- **Schema** — `audit` (§2.12) เพิ่ม field `changes` และ field ที่ยังขาด + bump `schema_v` · เพิ่ม doc audit ใน `registry` · ลบ DB `audit_log` (§11)
- **BFF** — log ที่ผูกศูนย์เขียนลง DB ศูนย์ · log ที่ไม่ผูกศูนย์เขียนลง `registry`
- **Worker** — ลบงาน sync `audit` จากศูนย์ขึ้นกลาง · worker diff เขียนลง DB ศูนย์ · เปิด `AUDIT_DIFF_ENABLED` เป็นค่า default
- **กันปลอม log** — `audit` แก้ / ลบไม่ได้ และ `actor` ต้องตรงกับคนที่ล็อกอิน
- **หน้า Audit Log / ประวัติ** — อ่านจาก `registry` + DB ศูนย์แทน `audit_log` · สิทธิ์ SA / SM เหมือนเดิม
- **ข้อมูลเดิม** — ย้าย log ใน `audit_log` ไป DB ที่ตรง scope แล้วลบ DB

# Decision

	ก่อนหน้านี้จะมี deny list ที่มาจาก audit log worker เก่าด้วย (มีเฉพาะ log ของ evacuee) หลักการทํางานคือ ถ้า field ไหนใน evacuee อยู่ใน deny list มันจะ save ลง log เเค่บอกว่า field นั้นถูกเเก้ เเต่จะไม่ได้บอกว่าถูกเเก้จากค่าอะไร เเละค่าใหม่ที่เเก้คือค่าอะไร เช่น deny list ของ evacuee คือ phone field

```
"changes": [
  { "field": "phone" },
  { "field": "status", "from": "active", "to": "temporary_leave" }
]
```

มันจะ save phone เเค่บอกว่าถูกเเก้ เเต่ไม่ได้บอกว่าเเก้จากค่าอะไร เเละ เเก้เป็นอะไร เเตกต่างจาก field status

decision ที่อยากจะถามคือ เราจะยังเอา allow list ไว้อยู่ไหม หรือเอาออกไปเลยดี หรือมีกังวลเรื่อง ข้อมูลส่วนบุคคล หรือเปล่าเลยมี feature นี้

# Changes Log

- 15/12/2026 — สร้าง draft
