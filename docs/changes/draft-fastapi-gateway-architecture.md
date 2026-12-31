---
id: draft
title: FastAPI เป็นตัวกลางเดียวถึงฐานข้อมูล, Node เป็น proxy, และ flag สำหรับ central / edge
status: proposed
date: 2026-12-31
updated: 2026-12-31
requested_by: เจ้าของโครงการ
decided_by: เจ้าของโครงการ (ทิศทางเคาะแล้ว 2026-12-31 — ตัว CR รออนุมัติ)
layer: stable
related:
  - docs/adr/0004-fastapi-gateway-and-deploy-profiles.md (เหตุผลและทางเลือกที่ตัดทิ้ง)
affects:
  - docs/adr/0002-partner-integration-architecture.md §2, §7 · docs/adr/0003-outbound-integration-plane.md (ข้อ "FastAPI ไม่ถือรหัส CouchDB" เหลือเฉพาะ role public)
  - docs/changes/01-core/CR-033-remote-first-architecture-program-index.md (Package 8 — เส้น browser → CouchDB ตรง)
  - docs/changes/01-core/CR-064-edge-disaster-continuity.md (OD-1)
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md (FR-13 `EDGE_MODE`)
  - docs/data/api-contract.md §1, §2, §6 · docs/data/data-model.md §1, §6
  - docs/couchdb-replication/SETUP-EDGE.md · README.md
  - CLAUDE.md · frontend/CONTRIBUTING.md §3, §4 · frontend/CONVENTIONS.md
  - docs/task-breakdown/ (task ใหม่ตาม phase — เพิ่มหลังอนุมัติ)
  - backend/apiapp/** · frontend/src/lib/db/** · frontend/src/lib/features/*/data · frontend/src/lib/server/** · frontend/src/routes/api/**
  - docker-compose*.yml · nginx/ · nginx-edge/ · .env.example · .env.edge.example
  - ไม่ bump `schema_v`
---

# FastAPI เป็นตัวกลางเดียว + Node เป็น proxy + flag central / edge

> **สรุป (TL;DR)**
>
> - **เปลี่ยนอะไร:** ทุกคำขอที่แตะฐานข้อมูลต้องผ่าน FastAPI · Node เหลือเสิร์ฟหน้าเว็บและส่งต่อ ไม่ถือรหัสฐานข้อมูล
> - **ทำไม:** วันนี้ Node รับอินเทอร์เน็ตและถือรหัส admin ของ CouchDB ในตัวเดียวกัน และ `/couch/` เปิดให้ทุกคน
> - **dev build:** FastAPI image เดียวสอง role (`staff`, `public`) · profile `central` / `edge` · เปิดปิดรายโมดูล · ย้ายทีละกลุ่มและถอยกลับได้
> - **กระทบ spec:** stable core (auth, เส้นทางข้อมูล, edge image) · ไม่ bump `schema_v`

## Why

ข้อมูลวัดจาก repo วันที่ 2026-12-31

- route ของ Node 187 จาก 222 ตัวใช้รหัส admin ของ CouchDB ได้ ในจำนวนนี้เป็น route สาธารณะ 40 จาก 59 ตัว
- `/couch/` เปิดออกภายนอกทั้งหมด รวม `/couch/_utils`
- MongoDB ใน compose ของ production ไม่มีรหัสผ่าน และอยู่เครือข่ายเดียวกับ Node
- กติกางานกระจายอยู่ใน browser และ Node จึงไม่มีจุดเดียวสำหรับตรวจสิทธิ์ เก็บ log หรือปิดฟีเจอร์
- ทางเลือกที่ตัดทิ้งพร้อมเหตุผลอยู่ใน [ADR-0004](../adr/0004-fastapi-gateway-and-deploy-profiles.md)

## Change

### Before → After

| เรื่อง               | Before                                   | After                                      |
| -------------------- | ---------------------------------------- | ------------------------------------------ |
| งานเจ้าหน้าที่       | browser → `/couch/` → CouchDB            | browser → Node → FastAPI `staff` → CouchDB |
| งานสาธารณะ           | Node → FastAPI และบางส่วน Node → CouchDB | Node → FastAPI `public` → MongoDB          |
| Partner              | nginx → FastAPI                          | nginx → FastAPI `public` (เส้นเดิม)        |
| รหัส CouchDB ใน Node | server admin ทั้ง central และ edge       | ไม่มี                                      |
| Edge                 | CouchDB + nginx + Node                   | เพิ่ม FastAPI `staff` (ไม่มี MongoDB)      |
| ตัวบอกว่าเป็น edge   | `EDGE_MODE` (กันแค่การเขียน `_users`)    | `DEPLOY_PROFILE=edge`                      |

### Requirements

**A. ตัวกลาง**

- **FR-1** Browser และ Node ต้องไม่ต่อ CouchDB หรือ MongoDB โดยตรง ยกเว้นกลุ่มที่ยังเป็น `legacy` (FR-14)
- **FR-2** Node ต้องส่งต่อ cookie ของผู้ใช้ไปยัง FastAPI โดยไม่มีกติกางานและไม่ถือรหัสฐานข้อมูล
- **FR-3** FastAPI ใช้ image เดียวและเลือกหน้าที่ด้วย `API_ROLE=staff|public` · container หนึ่งตัวถือรหัสได้ฝั่งเดียว
- **FR-4** Role `staff` ต้องเริ่มทำงานและตอบ health check ได้โดยไม่มี MongoDB
- **FR-5** Role `staff` ต้องตรวจ session กับ CouchDB ทุกคำขอ และทำงานของผู้ใช้ด้วย session ของผู้ใช้คนนั้น เพื่อให้ `validate_doc_update` ยังตรวจซ้ำ · `EXTERNAL_API_SECRET` ใช้เข้าถึงข้อมูลเจ้าหน้าที่ไม่ได้
- **FR-6** งานที่ session ของผู้ใช้ทำไม่ได้ (เช่น ค้นบัญชีจากเบอร์โทร) ต้องใช้บัญชีบริการจำกัดสิทธิ์ · รหัส server admin ใช้ได้เฉพาะงานเปิดศูนย์และจัดการฐานข้อมูลที่ central
- **FR-7** สัญญาณอัปเดตสดต้องผ่าน FastAPI และคงพฤติกรรมตาม CR-033 (event channel, ลองใหม่ 3 รอบ, แบนเนอร์)
- **FR-8** `jobs-worker` ต้องเรียก FastAPI แทน `/api/internal/*` ของ Node

**B. Flag**

- **FR-9** `DEPLOY_PROFILE=central|edge` กำหนดใน compose · ค่าว่างหรือค่าที่ไม่รู้จักใน production → service ไม่เริ่มทำงาน · `edge` คู่กับ `API_ROLE=public` → ไม่เริ่มทำงาน
- **FR-10** ต้องมีทะเบียนโมดูลชุดเดียวใน FastAPI ระบุ role, profile ที่ใช้ได้, อ่านอย่างเดียวหรือไม่ และกลุ่มย้าย · โมดูลนอก role หรือ profile ต้องไม่ถูกโหลด
- **FR-11** `MODULES_OFF` (รายชื่อคั่นด้วย comma, ค่าเริ่มต้นว่าง) ปิดโมดูลที่ profile อนุญาต · เปิดโมดูลที่ profile ไม่อนุญาตไม่ได้ · ชื่อที่ไม่รู้จัก → service ไม่เริ่มทำงาน
- **FR-12** คำขอถึงโมดูลที่ปิดหรือไม่มีใน profile ต้องได้ `403 MODULE_DISABLED` · เขียนโมดูลที่อ่านอย่างเดียวได้ `403 MODULE_READ_ONLY`
- **FR-13** หน้าเว็บต้องอ่านสถานะโมดูลจาก FastAPI เพื่อซ่อนเมนู · ห้ามใช้หน้าเว็บเป็นตัวบังคับสิทธิ์
- **FR-14** แต่ละกลุ่มย้ายมีเส้นทาง `legacy|fastapi` · ค่าเริ่มต้นอยู่ในโค้ด · `MODULE_ROUTES` (เช่น `stock=legacy`) ใช้ถอยกลับ · ลบทั้งกลไกใน phase 5
- **FR-15** การเปลี่ยน flag มีผลหลัง restart · ไม่มีหน้าจอเปิดปิดในรอบนี้
- **FR-16** ห้ามตั้งชื่อ flag ชุดนี้ว่า `feature_flags` เพราะชื่อนี้คือนโยบายรายศูนย์ใน doc `shelter`

**C. Edge**

- **FR-17** Edge ทุกศูนย์ใช้ `docker-compose.edge.yml` ชุดเดียว ต่างกันได้เฉพาะค่าประจำศูนย์ใน `.env`
- **FR-18** `DEPLOY_PROFILE=edge` ต้องคงพฤติกรรม CR-171 FR-14–FR-17 (ไม่เขียน `_users`) แล้วจึงลบ `EDGE_MODE`
- **FR-19** Edge ต้องทำงานของโมดูลที่เปิดไว้ได้ครบขณะ WAN ขาด

**D. ปิดทางเก่า**

- **FR-20** แยกเครือข่าย: Node ต่อได้เฉพาะ FastAPI · MongoDB ต้องมีรหัสผ่าน
- **FR-21** เมื่อทุกกลุ่มเป็น `fastapi`: ปิด `/couch/` ที่ nginx ทั้ง central และ edge และลบ `COUCHDB_ADMIN_URL`, `COUCHDB_PUBLIC_WRITER_URL`, `COUCHDB_PRINTING_SERVICE_URL` ออกจาก Node
- **FR-22** `/sync/` ยังเปิดเพื่อ replication ของ edge แต่ต้องรับเฉพาะบัญชี `repl_*` · session หรือรหัสของเจ้าหน้าที่ใช้ผ่านเส้นนี้ไม่ได้

### โมดูลตาม profile (ร่างแรก)

| Edge เปิด                                                                          | Edge อ่านอย่างเดียว                                          | Central เท่านั้น                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ผู้พักพิง, คัดกรองสุขภาพ, โซน, แจกจ่าย, คลังของศูนย์, ครัว, เหตุการณ์, งานประจำวัน | บัญชีผู้ใช้, ข้อมูลศูนย์, ข้อมูลหลัก, catalog, อัตราส่วน SOP | หน้าสาธารณะ, ลงทะเบียนล่วงหน้า, บริจาค, อาสาสมัครฝั่งสาธารณะ, partner, M5/M6, นำเข้าศูนย์, ปิดศูนย์, ส่งต่อผู้ป่วย, โอนของข้ามศูนย์, เครื่องพิมพ์ผ่าน Pi, audit log ส่วนกลาง |

- ช่องอ่านอย่างเดียวตรงกับ replication ปัจจุบัน: `registry`, `catalog` และ `_users` ลง edge ทางเดียว
- ส่งต่อผู้ป่วยและโอนของข้ามศูนย์อยู่ central เพราะ `central_ops` ไม่ replicate ลง edge

### ลำดับงาน

| Phase                 | งาน                                                                                                   | จบเมื่อ                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 1 ฐาน                 | FR-3–FR-5, FR-7, FR-9–FR-16, รหัส MongoDB                                                             | FastAPI `staff` รันที่ central และ edge โดยยังไม่มีฟีเจอร์ย้าย |
| 2 นำร่อง              | `incidents`                                                                                           | ใช้งานจริงที่ central และ edge ทดสอบ และลองถอยกลับแล้ว         |
| 3 ข้อมูลอ่อนไหว       | `people` (ผู้พักพิง, สุขภาพ, โซน, รูป, consent) และ `accounts` (login, บัญชีผู้ใช้)                   | contract test ผ่านทั้งสองเส้นทาง                               |
| 4 คลังและส่วนที่เหลือ | `stock` (แจกจ่าย, คลัง, ครัว, catalog, tickets) สลับพร้อมกันทั้งกลุ่ม · จากนั้นโมดูลที่เหลือ และ FR-8 | ไม่มีกลุ่มใดเป็น `legacy`                                      |
| 5 ปิดงาน              | FR-20–FR-22, ลบโค้ดเส้นทางเดิมและ FR-14                                                               | Acceptance ผ่านทุกข้อ                                          |

- ระหว่าง phase 1–4 ห้ามเปลี่ยนรูปแบบเอกสารของกลุ่มที่กำลังย้าย ไม่อย่างนั้นจะถอยกลับไม่ได้
- การย้ายต้องคงสิทธิ์เดิมทุกข้อ การปรับสิทธิ์ให้แคบลงเป็น CR แยก

## Impact

- **ความปลอดภัยได้เต็มที่ phase 5:** ก่อนหน้านั้น `/couch/` ยังเปิดและ Node ยังถือรหัส admin
- **ความเสี่ยงที่เหลือหลัง phase 5:** ถ้า Node ถูกเจาะ ผู้โจมตียังใช้สิทธิ์ของคนที่ล็อกอินผ่านช่วงนั้นได้
- **ขนาดงาน:** ราว 77,000 บรรทัดรวมเทสต์ (ค่าประมาณ)
- **Edge:** เพิ่ม 1 container ต่อศูนย์ · ต้องอัปเดต SETUP-EDGE
- **ไม่กระทบ:** รูปแบบเอกสาร, replication, การสลับ edge แบบ network-only และการ login ใหม่ (CR-064 OD-2, OD-3), สัญญา API ของ partner
- **นอกขอบเขต:** ย้ายอาสาสมัครไป MongoDB, การลบข้อมูลตามกำหนด, การปรับสิทธิ์ข้อมูลสุขภาพ, Redis

## Migration

N/A — ไม่ bump `schema_v` และไม่แปลงข้อมูลเดิม ทั้งสองเส้นทางเขียนเอกสารรูปแบบเดียวกันใน CouchDB เดียวกัน

- **ถอยกลับ:** ตั้ง `MODULE_ROUTES=<กลุ่ม>=legacy` แล้ว restart ทำได้จนถึงก่อน phase 5

## Acceptance

1. `pnpm test:contract` ผ่านกับเส้นทาง FastAPI ทุกกลุ่ม โดยผลเหมือนเส้นทางเดิม
2. จาก container ของ Node ต่อ CouchDB และ MongoDB ไม่ได้ และ env ไม่มีรหัสฐานข้อมูล
3. จากภายนอก `/couch/` และ `/couch/_utils` ตอบ 404 · login ของเจ้าหน้าที่ผ่าน `/sync/` ไม่ได้ · replication ของ edge ยังทำงาน
4. FastAPI `staff` เริ่มทำงานได้โดยไม่มี MongoDB · container `public` ไม่มีรหัส CouchDB
5. คำขอที่มี `EXTERNAL_API_SECRET` แต่ไม่มี session ผู้ใช้ อ่านข้อมูลเจ้าหน้าที่ไม่ได้
6. ปิดโมดูลด้วย `MODULES_OFF` แล้วเรียก API ตรงได้ `403 MODULE_DISABLED` แม้ไม่ผ่านหน้าเว็บ
7. ตัด WAN ที่ edge ทดสอบ: login, ลงทะเบียน, จัดโซน, แจกจ่าย และครัวทำงานได้ และข้อมูลขึ้น central ครบเมื่อ WAN กลับ
8. เทสต์อัตโนมัติครอบคลุม 3 ชุด: `central` เปิดครบ, `edge` เปิดครบ และ `legacy` เทียบ `fastapi` รายกลุ่ม

## Open questions

> **[NEEDS DECISION]** ต้องตอบก่อนเริ่ม phase ที่ระบุ

| #   | คำถาม                                                             | ข้อเสนอ                                            | ก่อน phase |
| --- | ----------------------------------------------------------------- | -------------------------------------------------- | ---------- |
| Q1  | ตู้ kiosk ต้องใช้ที่ edge ตอน WAN ขาดไหม                          | ใช้ (เฉพาะรายงานตัวคนที่ลงทะเบียนกับศูนย์นั้นแล้ว) | 3          |
| Q2  | เส้นทาง `legacy` ของแต่ละกลุ่มเก็บไว้นานเท่าไรหลังสลับครบทุกศูนย์ | 30 วัน                                             | 2          |
| Q3  | งานนี้เข้า phase ปัจจุบันของโครงการหรือ backlog                   | เจ้าของโครงการกำหนด                                | 1          |

## Decision log

- 2026-12-31 — เจ้าของโครงการเลือก FastAPI เป็นตัวกลางทั้งหมด และ Node เป็น proxy
- 2026-12-31 — เจ้าของโครงการเลือก flag รายโมดูลและ flag `central` / `edge` · รับได้ว่าต้อง restart เมื่อเปลี่ยน
- 2026-12-31 — ตารางโมดูลตาม profile ถูกต้องคร่าว ๆ (ปรับได้ก่อนอนุมัติ)
- 2026-12-31 — บันทึกด้วย CR + ADR
- 2026-12-31 — proposed
