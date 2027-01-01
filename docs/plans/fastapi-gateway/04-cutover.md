---
title: ขั้น B3 — ปิดทางเก่า
status: ยังไม่เริ่ม
created: 2027-01-01
updated: 2027-01-01
---

# ขั้น B3 — ปิดทางเก่า

> **สรุป (TL;DR)**
>
> - **ได้อะไร:** Node ไม่มีรหัสฐานข้อมูลและไม่มีทางเครือข่ายไปถึงฐานข้อมูล
> - **เริ่มได้เมื่อ:** ขั้น A และ B1–B2 จบ และทุกกลุ่ม route เป็น `fastapi`
> - **หลังข้อ 4.4 ถอยกลับด้วย flag ไม่ได้** ต้องใช้ image เก่า
> - **FR:** 1, 2, 14, 18, 20–22

ทำบน staging ครบทุกข้อก่อน แล้วค่อยทำซ้ำที่ production และ edge

## งาน (เรียงตามลำดับ)

### 4.1 ถอดรหัสออกจาก Node (FR-21)

- [ ] ลบจาก `frontend` ในทุก compose: `COUCHDB_ADMIN_URL`, `COUCHDB_PUBLIC_WRITER_URL`, `COUCHDB_PRINTING_SERVICE_URL`, token ของ worker, `GOOGLE_OAUTH_*`, `THAID_OAUTH_*`, GCP key
- [ ] รัน e2e ครบบน staging โดยยังเก็บโค้ดเดิมไว้

### 4.2 แยกเครือข่าย (FR-20)

- [ ] เพิ่ม `networks` ในทุก compose

  | Network | Service                                                                                    |
  | ------- | ------------------------------------------------------------------------------------------ |
  | `web`   | `nginx`, `frontend`, `fastapi`, `fastapi-staff`                                            |
  | `data`  | `couchdb`, `mongodb`, `fastapi`, `fastapi-staff`, worker ทั้งหมด, `nginx` (เพื่อ `/sync/`) |

- [ ] `frontend` อยู่ใน `web` อย่างเดียว และตัด `depends_on: couchdb`
- [ ] ไฟล์ `*.no-nginx.yml` เปิดพอร์ตของ CouchDB และ FastAPI ที่ `127.0.0.1` ให้ nginx ของ host · ห้ามเปิดพอร์ตของ `fastapi-staff`

### 4.3 ปิด `/couch/` และคุม `/sync/` (FR-21, 22)

- [ ] nginx ทั้ง central และ edge: `location ^~ /couch/ { return 404; }` · ก่อนปิดให้ดู log ว่าไม่มีแท็บเก่าเรียกแล้ว
- [ ] `/sync/` รับเฉพาะผู้ใช้ที่ขึ้นต้นด้วย `repl_` (ดูจาก `$remote_user` ของ Basic auth) และไม่ส่ง `Cookie` ต่อไป CouchDB
- [ ] ยกเว้น `GET /sync/_up` เพราะ `scripts/edge-watchdog.sh` เรียกโดยไม่ส่งรหัส
- [ ] ตรวจทุก job ของ edge ด้วย `scripts/edge-init.sh` และดูว่าสถานะ replication เป็น `running`
- [ ] เครื่องที่ใช้ nginx ของ host: แก้ขั้นตอนใน `SETUP-CENTRAL.md`

### 4.4 ลบโค้ดเส้นทางเดิม (FR-14, 18)

- [ ] ลบ `+server.ts` ของกลุ่มที่ย้ายแล้ว และโค้ดใน `frontend/src/lib/server`, `frontend/src/lib/features/*/server*` ที่ไม่มีใครใช้
- [ ] **เก็บไว้:** ไฟล์ที่ `frontend/scripts/` ใช้ เช่น `shelter-access-design.ts`, `registry-redeploy.ts`, `central-db-security.ts`, `couch-credentials.ts` · สคริปต์ชุดนี้คนดูแลรันมือด้วยรหัส admin ไม่ได้อยู่ใน container ของ Node
- [ ] ลบ `MODULE_ROUTES` ของกลุ่ม route และ `EDGE_MODE` · คงส่วนของกลุ่ม browser ไว้จนจบขั้น C
- [ ] เพิ่ม ESLint rule ห้ามใช้ `COUCHDB_` ใน `frontend/src/**` และห้าม `routes/api/**` import โค้ดที่ใช้รหัส admin

### 4.5 เปลี่ยนรหัสที่ Node เคยถือ

- [ ] CouchDB server admin ทั้ง central และ edge, `public_writer`, `printing_service`, token ของ worker, `EXTERNAL_API_SECRET`
- [ ] ก่อนเปลี่ยน `EXTERNAL_API_SECRET` ต้องแจ้งเวลา เพราะ cookie `mfa_ok` และ URL รูป banner ที่เซ็นไว้จะใช้ไม่ได้
- [ ] รหัส `repl_*` ของ edge ไม่ต้องเปลี่ยน (Node ไม่เคยถือ)

### 4.6 เอกสาร

- [ ] `SETUP-EDGE.md`, `SETUP-CENTRAL.md`, `data-model.md` §1, `api-contract.md` §1, skill 4 ตัวใน `frontend/.agents/skills/` (และต้นฉบับใน `docs/skills/`) ที่อ้าง `couch-admin.ts` หรือเรียก `/couch` (`couchdb-bestpractices`, `security-rbac-bestpractices`, `project-structure-architecture`, `pr-code-review`)
- [ ] `CLAUDE.md` และ README ทุกไฟล์: เอาข้อความของ route เดิมใน Node ออก · หัวข้อ "กำลังย้ายสถาปัตยกรรม" เหลือเฉพาะขั้น C

## ตรวจรับ (ตรงกับ Acceptance ข้อ 2–6 ของ CR)

```sh
# Node ไม่มีรหัสและไปไม่ถึงฐานข้อมูล: ต้องไม่มีผลลัพธ์ และต้องขึ้น unreachable ทั้งสองบรรทัด
docker exec tent-frontend-production env | grep -E 'COUCHDB_|DATABASE_URI'
for u in http://couchdb:5984 http://mongodb:27017; do
  docker exec tent-frontend-production node -e "fetch('$u').then(()=>console.log('REACHABLE')).catch(()=>console.log('unreachable'))"
done

# จากภายนอก: ต้องได้ 404 404 401 200
for p in couch/ couch/_utils/ sync/_all_dbs sync/_up; do
  curl -s -o /dev/null -w "%{http_code} $p\n" "https://<domain>/$p"
done
```

- [ ] login ของเจ้าหน้าที่ผ่าน `/sync/_session` ไม่ได้ ทั้งแบบ cookie และ Basic
- [ ] compose ของ production และ staging ไม่มี `ports:` ที่ `mongodb`
- [ ] container `fastapi` (public) ไม่มีรหัส CouchDB · `fastapi-staff` ไม่มี `DATABASE_URI`
- [ ] ส่ง `EXTERNAL_API_SECRET` โดยไม่มี session → อ่านข้อมูลเจ้าหน้าที่ไม่ได้
- [ ] ปิดโมดูลด้วย `MODULES_OFF` แล้วเรียก API ตรง → `403 MODULE_DISABLED`
- [ ] ตัด WAN ที่ edge ทดสอบ แล้วทำซ้ำข้อ 1.8

## ถอยกลับ

| ก่อนข้อ 4.4                                 | หลังข้อ 4.4                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| คืน env และ network แล้วใช้ `MODULE_ROUTES` | ใช้ image ก่อนหน้า พร้อม compose, nginx และรหัสชุดก่อนหน้า · ข้อมูลไม่ต้องแปลงกลับ |

## บันทึกระหว่างทำ

_(วันที่ปิดจริงของแต่ละเครื่อง)_
