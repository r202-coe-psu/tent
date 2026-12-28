---
id: CR-282
title: แยกที่เก็บ Audit Log ตาม scope และเลิก sync log ศูนย์ขึ้น audit_log
status: approved
date: 2026-12-15
updated: 2026-12-21
requested_by: Saktanuth Praditukrit (Peak) — GitHub #1693
decided_by: Soravit Sukkarn (Team Lead)
layer: stable
why: log ของศูนย์ถูกเก็บซ้ำทั้งใน shelter_{code} และ audit_log และขึ้นกับ worker
migration: ลบ doc ที่ worker sync มาจากศูนย์ (source worker_copy / worker_diff) ออกจาก audit_log หลังตรวจว่ามีอยู่ใน shelter_{code} ครบ · doc audit v1 ใช้ต่อได้ (additive)
affects:
  - docs/data/schema.md §2.12 `audit` (schema_v 1 → 2) · §11 DB `audit_log` (เก็บเฉพาะ log ที่ไม่ผูกศูนย์) · §11.2 denylist
  - docs/data/data-model.md (ตาราง DB `audit_log` · §7 Retention / Purge ของ `audit`)
  - docs/prd/role-permission-matrix.md (แถว Audit Log) · docs/features/audit-privacy-rbac-flow-spec.html · docs/sitemap.md
  - CR-259 (scope ของ DB `audit_log`) · CR-260 (ยกเลิกเฉพาะ worker diff + `AUDIT_DIFF_ENABLED`)
  - frontend: lib/server/audit-log.ts · audit-log-design.ts · shelter-access-design.ts · scripts/sync-central-db.ts · features/audit-log/** · BFF routes ที่เขียน audit
  - frontend: features/shared/domain/audit.ts · features/people/data/people.remote.ts
  - frontend: routes/(protected)/back-office/audit-log/** · routes/(protected)/system-management/audit-log/** (ใหม่) · system-management navbar · routes/api/back-office/audit-log/+server.ts
  - worker: audit_log.py · audit_diff.py (ลบทั้งคู่) · couch/processor.py · couch/bootstrap.py · main.py · config.py
  - config: ลบ AUDIT_DIFF_ENABLED (.env.example, docker-compose*.yml)
---
# แยกที่เก็บ Audit Log ตาม scope และเลิก sync log ศูนย์ขึ้น audit_log

# Summary

- เดิมตอนนี้ระบบ Audit log ถูกเก็บอยู่ใน Database ที่ชื่อว่า audit_log สำหรับ log ที่ไม่ได้ระบุศูนย์เจาะจง และ log ที่อยู่ประจำศูนย์ จะอยู่ใน Database ประจำศูนย์ (เช่น sh_001) ในลักษณะรูปแบบ audit:......
  และมี worker กลางที่คอย sync audit ประจำศูนย์มาไว้ใน db audit_log ทำให้ db audit_log จะเก็บ log ทั้งของที่ไม่ได้ระบุศูนย์เจาะจง และของแต่ละศูนย์
- สิ่งทที่จะทํา
  - log ของศูนย์เก็บใน `shelter_{code}` ที่เดียว
  - ลบ worker ที่ sync audit จากศูนย์ขึ้น `audit_log`
  - ลบสำเนา log ศูนย์ที่ค้างอยู่ใน `audit_log` ออก
  - เพิ่ม scope ของค่าที่เก็บใน log ในเเต่ละข้อมูล

# Why

- **log ศูนย์เก็บซ้ำ 2 ที่:** log ของศูนย์อยู่ทั้งใน `shelter_{code}` และใน `audit_log` (worker sync มา) ข้อมูลซ้ำ ใช้พื้นที่เพิ่ม และสองฝั่งอาจไม่ตรงกันเมื่อ sync ช้าหรือล้มเหลว
- **ไม่มีที่เก็บหลักที่ชัดเจน:** log ศูนย์ควรมีที่เก็บหลักที่เดียวคือ DB ของศูนย์นั้น ส่วน `audit_log` ควรเก็บเฉพาะ log ส่วนกลางที่ไม่ผูกศูนย์ ทำให้รู้ทันทีว่า log แต่ละแบบอยู่ที่ไหน
- **ลดการพึ่ง worker:** ถ้า worker หยุดหรือล่าช้า หน้า Audit Log ที่อ่านจาก `audit_log` จะไม่เห็น log ล่าสุดของศูนย์ การให้ BFF/browser เขียนลง DB ปลายทางตรงช่วยตัดจุดล้มเหลวนี้
- **คงความปลอดภัยของ log ส่วนกลาง:** `audit_log` ยังอ่านได้เฉพาะ `_admin` (CR-259) และไม่ถูก replicate ไป edge จึงไม่เปิดเผย log ส่วนกลาง (API key, third-party client, ผู้ใช้) ให้ staff ศูนย์อื่น

# Changes

| เรื่อง                                                                                 | ก่อน                                                                                          | หลัง                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ที่เก็บ log ศูนย์                                                                | `shelter_{code}` + สำเนาใน `audit_log`                                                 | `shelter_{code}` ที่เดียว                                                                                                                                                                                                                                                                                                                              |
| ที่เก็บ log ส่วนกลาง (API key, third-party client, master data, ผู้ใช้) | `audit_log`                                                                                     | `audit_log` (เหมือนเดิม, `_admin` อ่านได้เท่านั้น, central เท่านั้น)                                                                                                                                                                                                                                                        |
| คนเขียน log แก้ evacuee / medical                                                  | worker diff                                                                                       | browser เขียน `audit:*` ลง DB ศูนย์ที่ `people.remote.ts`                                                                                                                                                                                                                                                                                     |
| Worker                                                                                       | sync `audit:*` ขึ้น `audit_log` + worker diff                                             | ลบทั้งคู่ และลบ flag `AUDIT_DIFF_ENABLED`                                                                                                                                                                                                                                                                                                        |
| ไม่บันทึกเลย (`AUDIT_EXCLUDED_FIELDS`)                                         | `_rev`, envelope (`type`, `schema_v`, `created_*`, `updated_*`) ไม่อยู่ใน diff | เหมือนเดิม + field ที่ CouchDB สร้างจากรหัสผ่าน (`salt`, `derived_key`, `iterations`, `pbkdf2_prf`, `password_scheme`, `password_sha`) — ไม่บันทึกแม้ชื่อ field                                                                                                                                        |
| เก็บแค่ชื่อ field (`AUDIT_MASKED_FIELDS`)                                       | field ใน denylist เก็บแค่ชื่อ field                                                  | `{field, masked: true}` ไม่เก็บค่า: credential ทุก type (`password*`, `*_hash`, `*secret*`, `*token*`) · `evacuee` → `person_id`, `card_snapshot`, `photo` · `user` → `security_question`, `mfa` · `medical` เมื่อผู้พักไม่มี health consent (CR-260 A1) · field อื่นเก็บ `from` / `to` |
| `/back-office/audit-log`                                                                   | SA เห็นทุกศูนย์, SM เห็นศูนย์ตัวเอง                                    | SM และ SA เห็นเฉพาะศูนย์ที่ใช้งานอยู่                                                                                                                                                                                                                                                                                              |
| `/system-management/audit-log`                                                             | ไม่มี                                                                                        | ใหม่ · SA เท่านั้น (`requireAdmin`) · เห็นทุกศูนย์ + log ส่วนกลาง พร้อมตัวกรองศูนย์ / ส่วนกลาง                                                                                                                                                                                                      |

- **Schema** — type `audit` (§2.12) bump `schema_v` 1 → 2 แบบ additive: เพิ่ม field opt `event`, `changes`, `source` (`bff` / `browser`), `target_label`, `actor_kind` · `action` เพิ่ม `update` / `delete` / `status_change` · `reason` เป็น opt · doc v1 เดิมยังอ่านได้
- **BFF** — log ที่ผูกศูนย์เขียนลง `shelter_{code}` · log ที่ไม่ผูกศูนย์เขียนลง `audit_log`
- **ผู้พัก** — เขียน log ไม่สำเร็จ → retry แล้ว toast เตือน ไม่ rollback ข้อมูล
- **กันปลอม log** — `audit` แก้ / ลบไม่ได้ · `created_by` ต้องตรงกับคนที่ล็อกอิน · `source: bff` เขียนได้เฉพาะ admin
- **CR-260** — ยกเลิกเฉพาะ worker diff และ `AUDIT_DIFF_ENABLED` · คง `updated_by`, tombstone delete และ BFF events ไว้
- **การอ่านหน้า system-management** — BFF อ่าน `audit_log` + `shelter_{code}` แล้วรวมเรียงตามเวลา · เลือกศูนย์ได้เพื่อไม่ต้องอ่านทุก DB
- **ไม่อยู่ใน CR นี้** — สิทธิ์อ่านราย doc (staff ยังอ่าน log ตรงผ่าน `/couch` ได้) · writer ผู้พักนอก `people.remote.ts` · log ของครัวเรือน / catalog (ซ่อนแท็บประวัติ catalog และครัวเรือน)

# Decision

- ก่อนหน้านี้จะมี deny list ที่มาจาก audit log worker เก่าด้วย หลักการทํางานคือ ถ้า field ไหนใน evacuee อยู่ใน deny list มันจะ save ลง log เเค่บอกว่า field นั้นถูกเเก้ เเต่จะไม่ได้บอกว่าถูกเเก้จากค่าอะไร เเละค่าใหม่ที่เเก้คือค่าอะไร เช่น deny list ของ evacuee คือ phone field

```
"changes": [
  { "field": "phone" },
  { "field": "status", "from": "active", "to": "temporary_leave" }
]
```

มันจะ save phone เเค่บอกว่าถูกเเก้ เเต่ไม่ได้บอกว่าเเก้จากค่าอะไร เเละ เเก้เป็นอะไร เเตกต่างจาก field status decision ที่อยากจะถามคือ เราจะยังเอา allow list ไว้อยู่ไหม หรือเอาออกไปเลยดี (เอาไว้เหมือนเดิม เเต่เปลี่ยนชื่อเรียกเเละเปลี่ยน scope ว่าเราจะกําหนดว่า field ไหนจะเก็บไว้ field ไหน จะไม่ต้องเก็บ change ใน log)

- ตอนนี้ log ในหน้าของ /back-office/audit-log แสดง log ของทุกศูนย์ถ้า User นั้นเป็น System admin เเต่ถ้าเป็น Shelter manager จะเเสดงเเค่ศูนย์ของตนเอง ส่วนตัวคิดว่า หน้านี้วางผิดที่และอาจทําให้งงได้ เลยคิดว่าหน้า /back-office/audit-log จะปรับให้แสดงเเค่ scope ของศูนย์นั้นไปเลยดีไหม เเล้วก็ทําหน้า /system-management/audit-log ขึ้นมาใหม่ สําหรับเห็น log ทุกศูนย์เเละ log ของส่วนกลางได้ (ตัดสินเเล้วว่าทําตามนี้ได้เลย)

# Changes Log

- 15/12/2026 — สร้าง draft
- 17/12/2026 — update decision
- 19/12/2026 — update docs
- 21/12/2026 — แถว denylist แยกเป็น `AUDIT_EXCLUDED_FIELDS` (ไม่บันทึก) และ `AUDIT_MASKED_FIELDS` (เก็บแค่ชื่อ field) ตาม CR-260 A1
- 21/12/2026 — approved โดย Soravit Sukkarn (Team Lead) · รันเลข CR-282 (ย้ายจาก `draft-audit-log-scope-split.md` เข้า `01-core/`)
