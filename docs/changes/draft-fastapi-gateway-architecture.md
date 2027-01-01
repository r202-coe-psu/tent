---
id: draft
title: FastAPI เป็นตัวกลางเดียวถึงฐานข้อมูล, Node เป็น proxy, และ flag สำหรับ central / edge
status: proposed
date: 2026-12-31
updated: 2027-01-02
requested_by: เจ้าของโครงการ
decided_by: เจ้าของโครงการ (ทิศทางเคาะแล้ว 2026-12-31 — ตัว CR รออนุมัติ)
layer: stable
related:
  - docs/adr/0004-fastapi-gateway-and-deploy-profiles.md (เหตุผลและทางเลือกที่ตัดทิ้ง)
  - docs/plans/fastapi-gateway/README.md (แผนลงมือทำรายขั้น)
affects:
  - docs/adr/0002-partner-integration-architecture.md §2, §7 · docs/adr/0003-outbound-integration-plane.md (ข้อ "FastAPI ไม่ถือรหัส CouchDB" เหลือเฉพาะ role public)
  - docs/changes/01-core/CR-033-remote-first-architecture-program-index.md (Package 8 — เส้น browser → CouchDB ตรง)
  - docs/changes/01-core/CR-064-edge-disaster-continuity.md (OD-1)
  - docs/changes/01-core/CR-171-users-edge-shelters-soft-delete.md (FR-13 `EDGE_MODE`)
  - docs/data/api-contract.md §1, §2, §6 · docs/data/data-model.md §1, §6
  - docs/couchdb-replication/SETUP-EDGE.md · README.md
  - CLAUDE.md · frontend/CONTRIBUTING.md §3, §4 · frontend/CONVENTIONS.md
  - docs/task-breakdown/ (task ใหม่ตามขั้น A–C — เพิ่มหลังอนุมัติ)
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
- Node อยู่เครือข่ายเดียวกับ MongoDB จึงต่อถึงได้โดยตรง (MongoDB ไม่ได้เปิดพอร์ตออกนอก compose ของ production)
- กติกางานกระจายอยู่ใน browser และ Node จึงไม่มีจุดเดียวสำหรับตรวจสิทธิ์ เก็บ log หรือปิดฟีเจอร์
- ทางเลือกที่ตัดทิ้งพร้อมเหตุผลอยู่ใน [ADR-0004](../adr/0004-fastapi-gateway-and-deploy-profiles.md)

## Change

### Before → After

| เรื่อง               | Before                                   | After                                                                                    |
| -------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| งานเจ้าหน้าที่       | browser → `/couch/` → CouchDB            | browser → Node → FastAPI `staff` → CouchDB                                               |
| งานสาธารณะ           | Node → FastAPI และบางส่วน Node → CouchDB | Node → FastAPI `public` → MongoDB · การเขียนที่ต้องลง CouchDB ไปที่ role `staff` (FR-24) |
| Partner              | nginx → FastAPI                          | nginx → FastAPI `public` (เส้นเดิม)                                                      |
| รหัส CouchDB ใน Node | server admin ทั้ง central และ edge       | ไม่มี                                                                                    |
| Edge                 | CouchDB + nginx + Node                   | เพิ่ม FastAPI `staff` (ไม่มี MongoDB)                                                    |
| ตัวบอกว่าเป็น edge   | `EDGE_MODE` (กันแค่การเขียน `_users`)    | `DEPLOY_PROFILE=edge`                                                                    |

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
- **FR-24** การเขียนจากผู้ไม่ login ที่ต้องลง CouchDB (จองที่พัก, บริจาค, อาสาสมัคร) ต้องผ่าน role `staff` ด้วยบัญชี `public_writer` · role `public` ไม่ถือรหัส CouchDB
- **FR-25** หน้าเว็บเรียก CouchDB ผ่าน gateway `/api/couch` ของ FastAPI ซึ่งรับเฉพาะฐานข้อมูลและคำสั่งที่หน้าเว็บใช้จริง · เมื่อกลุ่มใดย้ายกติกามา FastAPI แล้ว gateway ต้องปฏิเสธการเขียนเอกสารของกลุ่มนั้น
- **FR-26** Endpoint ใหม่ของ FastAPI สำหรับหน้าเว็บต้องอยู่ใต้ `/api/v1/` และตั้งชื่อตามงาน · ฟีเจอร์ใหม่ห้ามใช้ `/api/couch`
- **FR-27** `/api/couch` เป็นทางผ่านชั่วคราว ต้องลบในขั้นสุดท้าย หลังย้ายการอ่าน, session และสัญญาณอัปเดตสดไป endpoint ตาม FR-26

**B. Flag**

- **FR-9** `DEPLOY_PROFILE=central|edge` กำหนดใน compose · ค่าว่างหรือค่าที่ไม่รู้จักใน production → service ไม่เริ่มทำงาน · `edge` คู่กับ `API_ROLE=public` → ไม่เริ่มทำงาน
- **FR-10** ต้องมีทะเบียนโมดูลชุดเดียวใน FastAPI ระบุ role, profile ที่ใช้ได้, อ่านอย่างเดียวหรือไม่ และกลุ่มย้าย · โมดูลนอก role หรือ profile ต้องไม่ถูกโหลด
- **FR-11** `MODULES_OFF` (รายชื่อคั่นด้วย comma, ค่าเริ่มต้นว่าง) ปิดโมดูลที่ profile อนุญาต · เปิดโมดูลที่ profile ไม่อนุญาตไม่ได้ · ชื่อที่ไม่รู้จัก → service ไม่เริ่มทำงาน
- **FR-12** คำขอถึงโมดูลที่ปิดหรือไม่มีใน profile ต้องได้ `403 MODULE_DISABLED` · เขียนโมดูลที่อ่านอย่างเดียวได้ `403 MODULE_READ_ONLY`
- **FR-13** หน้าเว็บต้องอ่านสถานะโมดูลจาก FastAPI เพื่อซ่อนเมนู · ห้ามใช้หน้าเว็บเป็นตัวบังคับสิทธิ์
- **FR-14** แต่ละกลุ่มย้ายมีเส้นทาง `legacy|fastapi` · ค่าเริ่มต้นอยู่ในโค้ด · `MODULE_ROUTES` (เช่น `stock=legacy`) ใช้ถอยกลับ · ลบหลังขึ้น production และเจ้าของโครงการยืนยันว่าใช้งานได้ ไม่เกิน 30 วันหลังสลับครบทุกศูนย์
- **FR-15** การเปลี่ยน flag มีผลหลัง restart · ไม่มีหน้าจอเปิดปิดในรอบนี้
- **FR-16** ห้ามตั้งชื่อ flag ชุดนี้ว่า `feature_flags` เพราะชื่อนี้คือนโยบายรายศูนย์ใน doc `shelter`

**C. Edge**

- **FR-17** Edge ทุกศูนย์ใช้ `docker-compose.edge.yml` ชุดเดียว ต่างกันได้เฉพาะค่าประจำศูนย์ใน `.env`
- **FR-18** `DEPLOY_PROFILE=edge` ต้องคงพฤติกรรม CR-171 FR-14–FR-17 (ไม่เขียน `_users`) แล้วจึงลบ `EDGE_MODE`
- **FR-19** Edge ต้องทำงานของโมดูลที่เปิดไว้ได้ครบขณะ WAN ขาด
- **FR-23** Kiosk ต้องทำงานเหมือนเดิมทุกข้อ ทั้ง API, หน้าจอ และพฤติกรรมที่ central และ edge · เปลี่ยนได้เฉพาะเส้นทางหลังบ้านจาก Node ไป FastAPI · ไม่เพิ่มความสามารถใหม่

**D. ปิดทางเก่า**

- **FR-20** แยกเครือข่าย: Node ต่อได้เฉพาะ FastAPI · MongoDB ต้องไม่เปิดพอร์ตออกนอก compose ของ production และ staging
- **FR-21** เมื่อ route ใน Node ทุกกลุ่มเป็น `fastapi` (จบขั้น B): ปิด `/couch/` ที่ nginx ทั้ง central และ edge และลบ `COUCHDB_ADMIN_URL`, `COUCHDB_PUBLIC_WRITER_URL`, `COUCHDB_PRINTING_SERVICE_URL` ออกจาก Node
- **FR-22** `/sync/` ยังเปิดเพื่อ replication ของ edge แต่ต้องรับเฉพาะบัญชี `repl_*` · session หรือรหัสของเจ้าหน้าที่ใช้ผ่านเส้นนี้ไม่ได้

### โมดูลตาม profile (ร่างแรก)

| Edge เปิด                                                                                           | Edge อ่านอย่างเดียว                                          | Central เท่านั้น                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ผู้พักพิง, คัดกรองสุขภาพ, โซน, แจกจ่าย, คลังของศูนย์, ครัว, เหตุการณ์, งานประจำวัน, kiosk (ตามเดิม) | บัญชีผู้ใช้, ข้อมูลศูนย์, ข้อมูลหลัก, catalog, อัตราส่วน SOP | หน้าสาธารณะ, ลงทะเบียนล่วงหน้า, บริจาค, อาสาสมัครฝั่งสาธารณะ, partner, M5/M6, นำเข้าศูนย์, ปิดศูนย์, ส่งต่อผู้ป่วย, โอนของข้ามศูนย์, เครื่องพิมพ์ผ่าน Pi, audit log ส่วนกลาง |

- ช่องอ่านอย่างเดียวตรงกับ replication ปัจจุบัน: `registry`, `catalog` และ `_users` ลง edge ทางเดียว
- ส่งต่อผู้ป่วยและโอนของข้ามศูนย์อยู่ central เพราะ `central_ops` ไม่ replicate ลง edge

### ลำดับงาน

ย้ายเส้นทางก่อน แปลงกติกาทีหลัง · รายละเอียดรายขั้นอยู่ใน [แผนลงมือทำ](../plans/fastapi-gateway/README.md)

| ขั้น | งาน                                                                                                          | FR                        | จบเมื่อ                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------- |
| A    | FastAPI สอง role, flag, profile edge, gateway `/api/couch`, นำร่อง `incidents`                               | 1–5, 7, 9–19, 23, 25      | หน้าเว็บไม่เรียก CouchDB ตรง และ `_utils` เข้าจากภายนอกไม่ได้ |
| B    | ย้ายโค้ดที่ใช้รหัส admin ออกจาก Node เริ่มจากบัญชีและผู้พักพิง แล้วปิดทางเก่า                                | 2, 5, 6, 8, 14, 18, 20–24 | Node ไม่มีรหัสและไปไม่ถึงฐานข้อมูล                            |
| C    | ย้ายกติกาที่รันใน browser เริ่มจาก `stock` (แจกจ่าย, คลัง, ครัว, catalog, tickets) ซึ่งสลับพร้อมกันทั้งกลุ่ม | 2, 7, 14, 19, 25          | gateway ไม่รับการเขียนของทุกกลุ่ม และ Acceptance ผ่านทุกข้อ   |

- ระหว่างย้าย ห้ามเปลี่ยนรูปแบบเอกสารของกลุ่มที่กำลังย้าย ไม่อย่างนั้นจะถอยกลับไม่ได้
- การย้ายต้องคงสิทธิ์เดิมทุกข้อ การปรับสิทธิ์ให้แคบลงเป็น CR แยก
- การลบโค้ดเดิมทำหลังขึ้น production เป็น PR แยก (FR-14)

## Impact

- **ความปลอดภัยได้ทีละขั้น:** จบ A ปิดทาง browser → CouchDB ตรง · จบ B Node ไม่ถือรหัส · ก่อนจบ C กติกาบางส่วนยังรันใน browser คนที่มีบัญชีและเรียก API ตรงข้ามได้ เหลือกฎสิทธิ์ของ CouchDB กันไว้
- **ความเสี่ยงที่เหลือหลังจบทุกขั้น:** ถ้า Node ถูกเจาะ ผู้โจมตียังใช้สิทธิ์ของคนที่ล็อกอินผ่านช่วงนั้นได้
- **ขนาดงาน:** ราว 77,000 บรรทัดรวมเทสต์ (ค่าประมาณ)
- **Edge:** เพิ่ม 1 container ต่อศูนย์ · ต้องอัปเดต SETUP-EDGE
- **ไม่กระทบ:** รูปแบบเอกสาร, replication, การสลับ edge แบบ network-only และการ login ใหม่ (CR-064 OD-2, OD-3), สัญญา API ของ partner
- **นอกขอบเขต:** ความสามารถใหม่ของ kiosk, ย้ายอาสาสมัครไป MongoDB, การลบข้อมูลตามกำหนด, การปรับสิทธิ์ข้อมูลสุขภาพ, Redis

## Migration

N/A — ไม่ bump `schema_v` และไม่แปลงข้อมูลเดิม ทั้งสองเส้นทางเขียนเอกสารรูปแบบเดียวกันใน CouchDB เดียวกัน

- **ถอยกลับ:** ตั้ง `MODULE_ROUTES=<กลุ่ม>=legacy` แล้ว restart ทำได้จนถึงก่อนลบโค้ดเดิม · หลังจบขั้น B กลุ่มที่เป็น route ใน Node ต้องคืนรหัสและเครือข่ายให้ Node ชั่วคราวด้วย

## Acceptance

1. `pnpm test:contract` ผ่านกับเส้นทาง FastAPI ทุกกลุ่ม โดยผลเหมือนเส้นทางเดิม
2. จาก container ของ Node ต่อ CouchDB และ MongoDB ไม่ได้ และ env ไม่มีรหัสฐานข้อมูล
3. จากภายนอก `/couch/` และ `/couch/_utils` ตอบ 404 · login ของเจ้าหน้าที่ผ่าน `/sync/` ไม่ได้ · replication ของ edge ยังทำงาน
4. FastAPI `staff` เริ่มทำงานได้โดยไม่มี MongoDB · container `public` ไม่มีรหัส CouchDB
5. คำขอที่มี `EXTERNAL_API_SECRET` แต่ไม่มี session ผู้ใช้ อ่านข้อมูลเจ้าหน้าที่ไม่ได้
6. ปิดโมดูลด้วย `MODULES_OFF` แล้วเรียก API ตรงได้ `403 MODULE_DISABLED` แม้ไม่ผ่านหน้าเว็บ
7. ตัด WAN ที่ edge ทดสอบ: login, ลงทะเบียน, จัดโซน, แจกจ่าย และครัวทำงานได้ และข้อมูลขึ้น central ครบเมื่อ WAN กลับ
8. เทสต์อัตโนมัติครอบคลุม 3 ชุด: `central` เปิดครบ, `edge` เปิดครบ และ `legacy` เทียบ `fastapi` รายกลุ่ม

## Decision log

- 2026-12-31 — เจ้าของโครงการเลือก FastAPI เป็นตัวกลางทั้งหมด และ Node เป็น proxy
- 2026-12-31 — เจ้าของโครงการเลือก flag รายโมดูลและ flag `central` / `edge` · รับได้ว่าต้อง restart เมื่อเปลี่ยน
- 2026-12-31 — ตารางโมดูลตาม profile ถูกต้องคร่าว ๆ (ปรับได้ก่อนอนุมัติ)
- 2026-12-31 — บันทึกด้วย CR + ADR
- 2026-12-31 — proposed
- 2026-12-31 — kiosk: คงพฤติกรรมเดิม ไม่เพิ่มอะไร (FR-23)
- 2026-12-31 — เส้นทาง `legacy`: ลบได้ทันทีเมื่อทดสอบผ่านครบ เพดาน 30 วัน (FR-14)
- 2026-12-31 — เข้า phase ปัจจุบันของโครงการ เป้าหมายของเจ้าของโครงการคือเสร็จภายในสัปดาห์นี้
- 2027-01-01 — ลำดับงานเปลี่ยนเป็น A → B → C (ย้ายเส้นทางก่อน แปลงกติกาทีหลัง) และเก็บแผนที่ `docs/plans/fastapi-gateway/`
- 2027-01-01 — เพิ่ม FR-24, FR-25 จากการสำรวจโค้ดตอนเขียนแผน (รออนุมัติพร้อม CR)
- 2027-01-01 — login ของเจ้าหน้าที่คง session ของ CouchDB (`AuthSession`) ไม่เปลี่ยนเป็น JWT · เหตุผล: ถอด role, เปลี่ยนรหัสผ่าน หรือลบบัญชีแล้วมีผลทันที และเส้นทางเดิมกับใหม่ใช้ cookie เดียวกันจึงถอยกลับได้ · partner ใช้ JWT ตามเดิม
- 2027-01-01 — ข้อมูลใน `_users` คงเดิม ไม่แยกข้อมูลส่วนตัวออกในรอบนี้
- 2027-01-01 — อายุ session 8 ชั่วโมงนับจากคำขอล่าสุด ตาม `api-contract.md` §1.1 (ไฟล์ตั้งค่าตัวอย่างวันนี้เป็น 24 ชั่วโมง)
- 2027-01-01 — ไม่ตั้งรหัสผ่าน MongoDB เพราะไม่ได้เปิดพอร์ตออกภายนอก ใช้การแยกเครือข่าย (FR-20) กัน Node แทน
- 2027-01-01 — ลบโค้ดเส้นทางเดิมหลังขึ้น production และมั่นใจว่าใช้งานได้ แทนมติ 2026-12-31 ที่ให้ลบได้ทันทีเมื่อทดสอบผ่าน (FR-14)
- 2027-01-01 — เพิ่ม FR-26, FR-27: endpoint ต้องสื่อความหมาย และ `/api/couch` ต้องลบในขั้นสุดท้าย (เจ้าของโครงการเลือก · เพิ่มงานจากเดิม ยังไม่ประเมินเวลา)
- 2027-01-01 — `fastapi-staff` ใช้ 2 worker บน central เพราะ 1 worker ค้างหลายวินาทีที่ 500 หน้าจอ · คิว PIN ของ kiosk และ session สแกน ThaID ต้องมีที่เก็บร่วมก่อนย้าย
- 2027-01-02 — หลักการตั้งชื่อและรายชื่อ endpoint อยู่ที่ `docs/plans/fastapi-gateway/api-design.md`: คำสั่งรวมที่ `/{id}/actions`, ข้อมูลที่หน้าตาเหมือนกันรวมด้วย `{type}`, route เดิมคง path ไว้ · เหตุผล: แยกทุกคำสั่งได้ราว 210 ตัว มากเกินไป
- 2027-01-02 — เพิ่ม `shelter-readiness` และ `data-export` เข้าขั้น C เพราะยังเขียน CouchDB จาก browser แต่ตกจากแผน
