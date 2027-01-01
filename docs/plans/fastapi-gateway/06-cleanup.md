---
title: ขั้นสุดท้าย — ลบโค้ดเดิม
status: ยังไม่เริ่ม
created: 2027-01-01
updated: 2027-01-01
---

# ขั้นสุดท้าย — ลบโค้ดเดิม

> **สรุป (TL;DR)**
>
> - **ได้อะไร:** เหลือเส้นทางเดียว ไม่มีโค้ดเดิมและ flag ชั่วคราวให้ดูแล
> - **ทำเมื่อไหร่:** หลังขึ้น production และเจ้าของโครงการยืนยันว่าใช้งานได้ · เป็น PR แยกจากการ merge ใหญ่
> - **หลังขั้นนี้ถอยกลับด้วย flag ไม่ได้** ต้องใช้ image เก่า
> - **FR:** 14, 18

## เริ่มได้เมื่อ

- [ ] production ใช้ `fastapi` ครบทุกกลุ่ม และไม่ได้เปิด `docker-compose.rollback.yml`
- [ ] edge ที่ใช้งานจริงทุกเครื่องอัปเดตแล้ว และผ่านการใช้งานตอน WAN ขาดอย่างน้อยหนึ่งเครื่อง
- [ ] เจ้าของโครงการยืนยันว่าใช้งานได้ (จดวันที่ไว้ท้ายไฟล์)

เพดาน 30 วันหลัง production ใช้ `fastapi` ครบทุกกลุ่ม ถ้าเกินให้แจ้งเจ้าของโครงการพร้อมเหตุผลที่ยังลบไม่ได้

## งาน

### 6.1 Route เดิมใน Node

- [ ] ลบ `+server.ts` ของกลุ่มที่ย้ายแล้ว และโค้ดใน `frontend/src/lib/server`, `frontend/src/lib/features/*/server*` ที่ไม่มีใครใช้
- [ ] **เก็บไว้:** ไฟล์ที่ `frontend/scripts/` ใช้ เช่น `shelter-access-design.ts`, `registry-redeploy.ts`, `central-db-security.ts`, `couch-credentials.ts` · สคริปต์ชุดนี้คนดูแลรันมือด้วยรหัส admin ไม่ได้อยู่ใน container ของ Node
- [ ] เพิ่ม ESLint rule ห้ามใช้ `COUCHDB_` ใน `frontend/src/**` และห้าม `routes/api/**` import โค้ดที่ใช้รหัส admin

### 6.2 Adapter เดิมใน browser

- [ ] ลบ adapter ที่ต่อ CouchDB ของกลุ่มที่ย้ายแล้ว และกติกาใน `domain/` ที่หน้าจอไม่ได้ใช้

### 6.3 Flag ชั่วคราว

- [ ] ลบ `MODULE_ROUTES`, `routes` ใน `/api/v1/modules`, `EDGE_MODE` และ `docker-compose.rollback.yml`
- [ ] คงไว้: `API_ROLE`, `DEPLOY_PROFILE`, `MODULES_OFF`

### 6.4 ลบ `/api/couch` (FR-27)

ทำหลัง 6.2 และต้องเปิดใช้ endpoint ใหม่ครบก่อนลบ · ยังไม่ได้ประเมินเวลา ให้ประเมินเมื่อจบขั้น C ซึ่งจะรู้ว่าเหลือการอ่านอะไรบ้าง

- [ ] สำรวจคำขอที่ยังไปที่ `/api/couch` แล้วย้ายการอ่านแต่ละตัวไป endpoint ตามงาน
- [ ] `_session` (login, logout, ใครกำลังใช้งาน) → `/api/v1/auth/...`
- [ ] `_changes` → `/api/v1/events` ส่งเฉพาะสัญญาณที่ผู้ใช้มีสิทธิ์เห็น และคงพฤติกรรมตาม FR-7
- [ ] `_up` → health check ของแอป
- [ ] ลบโมดูล `couch_gateway`, allowlist ทั้งสองฝั่ง และ route ใน Node

### 6.5 เอกสาร

- [ ] `CLAUDE.md`: ลบหัวข้อ "กำลังย้ายสถาปัตยกรรม" เหลือแต่สถาปัตยกรรมปัจจุบัน
- [ ] CR เป็น `status: done` ทั้งในไฟล์และ `_index.md`

## จบเมื่อ

- [ ] `pnpm test`, `pnpm check`, `pnpm test:contract`, pytest และ e2e ผ่าน · เทสต์ที่ลบได้มีแค่ของโค้ดที่ถูกลบ และต้องมีเทสต์ฝั่ง FastAPI ครอบพฤติกรรมเดียวกันแล้ว
- [ ] ค้น `/api/couch` ใน `frontend/src` ไม่เจอ และเรียกแล้วได้ 404
- [ ] ค้น `MODULE_ROUTES` และ `legacy` ของเส้นทางใน repo ไม่เจอ (ยกเว้นเอกสารย้อนหลัง)

## ถอยกลับ

ใช้ image และ compose ก่อนหน้า · ข้อมูลไม่ต้องแปลงกลับ

## บันทึกระหว่างทำ

_(วันที่เจ้าของโครงการยืนยัน, วันที่ลบ)_
