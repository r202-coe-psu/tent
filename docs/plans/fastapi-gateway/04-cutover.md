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
> - **โค้ดเดิมยังเก็บไว้** จนกว่า production จะใช้งานได้จริง แล้วลบใน [06-cleanup.md](06-cleanup.md)
> - **FR:** 1, 2, 20–22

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
- [ ] เพิ่ม `docker-compose.rollback.yml` ที่คืนรหัสและ network `data` ให้ `frontend` · ถ้าไม่มีไฟล์นี้ โค้ดเดิมใน Node จะทำงานไม่ได้แม้สลับ flag กลับ · ทดสอบสลับไปกลับบน staging หนึ่งรอบ
- [ ] ไฟล์ `*.no-nginx.yml` เปิดพอร์ตของ CouchDB และ FastAPI ที่ `127.0.0.1` ให้ nginx ของ host · ห้ามเปิดพอร์ตของ `fastapi-staff`

### 4.3 ปิด `/couch/` และคุม `/sync/` (FR-21, 22)

- [ ] nginx ทั้ง central และ edge: `location ^~ /couch/ { return 404; }` · ก่อนปิดให้ดู log ว่าไม่มีแท็บเก่าเรียกแล้ว
- [ ] `/sync/` รับเฉพาะผู้ใช้ที่ขึ้นต้นด้วย `repl_` (ดูจาก `$remote_user` ของ Basic auth) และไม่ส่ง `Cookie` ต่อไป CouchDB
- [ ] ก่อนคุม `/sync/` ต้องหาทางอื่นให้ staging e2e และ job ลบข้อมูลค้างของ Jenkins ซึ่งใช้รหัส admin ผ่าน `/sync/` ตั้งแต่ข้อ 1.5
- [ ] ลบ proxy `/couch` ใน `frontend/vite.config.ts`
- [ ] ยกเว้น `GET /sync/_up` เพราะ `scripts/edge-watchdog.sh` เรียกโดยไม่ส่งรหัส
- [ ] ตรวจทุก job ของ edge ด้วย `scripts/edge-init.sh` และดูว่าสถานะ replication เป็น `running`
- [ ] เครื่องที่ใช้ nginx ของ host: แก้ขั้นตอนใน `SETUP-CENTRAL.md`

### 4.4 เปลี่ยนรหัสที่ Node เคยถือ

- [ ] CouchDB server admin ทั้ง central และ edge, `public_writer`, `printing_service`, token ของ worker, `EXTERNAL_API_SECRET`
- [ ] ก่อนเปลี่ยน `EXTERNAL_API_SECRET` ต้องแจ้งเวลา เพราะ cookie `mfa_ok` และ URL รูป banner ที่เซ็นไว้จะใช้ไม่ได้
- [ ] รหัส `repl_*` ของ edge ไม่ต้องเปลี่ยน (Node ไม่เคยถือ)

### 4.5 เอกสาร

- [ ] `SETUP-EDGE.md`, `SETUP-CENTRAL.md`, `data-model.md` §1, `api-contract.md` §1, skill 4 ตัวใน `frontend/.agents/skills/` (และต้นฉบับใน `docs/skills/`) ที่อ้าง `couch-admin.ts` หรือเรียก `/couch` (`couchdb-bestpractices`, `security-rbac-bestpractices`, `project-structure-architecture`, `pr-code-review`)
- [ ] `CLAUDE.md` และ README ทุกไฟล์: ระบุว่า route เดิมใน Node เก็บไว้ถอยกลับเท่านั้น ห้ามแก้หรือเรียกใช้เพิ่ม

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

| เมื่อ       | ทำ                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ก่อนขั้น 06 | เปิด `docker-compose.rollback.yml`, ตั้ง `MODULE_ROUTES=<กลุ่ม>=legacy` แล้ว restart · เมื่อกลับมาใช้ `fastapi` ให้ปิดไฟล์นี้และเปลี่ยนรหัสตามข้อ 4.4 อีกรอบ |
| หลังขั้น 06 | ใช้ image และ compose ก่อนหน้า · ข้อมูลไม่ต้องแปลงกลับ                                                                                                       |

## บันทึกระหว่างทำ

_(วันที่ปิดจริงของแต่ละเครื่อง)_
