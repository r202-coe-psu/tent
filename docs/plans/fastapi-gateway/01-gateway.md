---
title: ขั้น A — ตัวกลาง, flag และ profile edge
status: กำลังทำ
created: 2027-01-01
updated: 2027-01-02
---

# ขั้น A — ตัวกลาง, flag และ profile edge

> **สรุป (TL;DR)**
>
> - **ได้อะไร:** หน้าเว็บเลิกต่อ CouchDB ตรง ทุกคำขอผ่าน Node → FastAPI `staff`
> - **แก้น้อย:** browser เรียก CouchDB ผ่านโค้ดกลาง 3 ไฟล์ จึงไม่ต้องแก้ทีละฟีเจอร์
> - **FR:** 1–5, 7, 9–19, 23, 25

อ่าน [README](README.md) ก่อน โดยเฉพาะ "กติกาที่ใช้ทุกขั้น"

## ของเดิมที่ต้องรู้

| เรื่อง                   | ที่อยู่                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| FastAPI เริ่มทำงาน       | `backend/apiapp/run.py` — `lifespan` เรียก `init_beanie` เสมอ จึงเริ่มโดยไม่มี MongoDB ไม่ได้ |
| โหลด router              | `backend/apiapp/core/router.py` — โหลดทุก `modules/*/router.py` เปิดปิดไม่ได้                 |
| ตรวจ session เจ้าหน้าที่ | `backend/apiapp/core/staff_session.py`                                                        |
| Browser → CouchDB        | `frontend/src/lib/db/{couch.ts,couch-db.ts,changes-subscriber.ts}` ใช้ `COUCH_URL`            |
| ที่มาของ `COUCH_URL`     | `PUBLIC_COUCH_PROXY` เป็นค่า **ตอน build** เปลี่ยนด้วย restart ไม่ได้                         |
| ตัวอย่างทำงานแทนผู้ใช้   | `frontend/src/lib/server/couch-as-user.ts` (ส่งเฉพาะ `AuthSession`)                           |
| สวิตช์ edge เดิม         | `frontend/src/lib/server/edge-mode.ts`                                                        |

## งาน

### 1.0 ปรับ `CLAUDE.md` ก่อนเขียนโค้ด

Claude อ่านไฟล์นี้ทุก session และกติกาเดิมขัดกับแผน ถ้าไม่แก้ก่อน งานขั้นนี้จะถูกเขียนตามสถาปัตยกรรมเก่า

- [x] เพิ่มหัวข้อ "กำลังย้ายสถาปัตยกรรม" ไว้ต้นไฟล์: เส้นทางเป้าหมาย, ลิงก์แผนและ CR ฉบับร่าง, ขั้นที่ทำอยู่ · เขียนแยกให้ชัดว่าอะไรใช้ได้แล้ว อะไรยังเป็นเป้าหมาย
- [x] กติกาสำหรับโค้ดใหม่: route ใน Node ใช้ส่งต่ออย่างเดียว ห้ามเพิ่มโค้ดที่ใช้รหัส admin ใน `frontend/src/lib/server` หรือ `routes/api` · ระบุว่าข้อนี้ชนะ skill เดิมที่ยังสอนให้ใช้ `couch-admin.ts` (แก้ skill ในข้อ 4.5)
- [x] แก้ข้อที่ขัด: ตาราง "Two data planes", "No browser → FastAPI gateway", "browser talks to CouchDB directly", "Admin credentials … `src/routes/api/**`"
- [x] `frontend/CONTRIBUTING.md` §3 §4 และ `frontend/CONVENTIONS.md` ให้ตรงกัน เพราะ `CLAUDE.md` ระบุว่าสองไฟล์นี้ชนะเมื่อขัดกัน

### 1.1 Role, profile และทะเบียนโมดูล (FR-3, 4, 9–12)

- [x] `core/config.py`: เพิ่ม `API_ROLE`, `DEPLOY_PROFILE`, `MODULES_OFF`, `MODULE_ROUTES`
- [x] `core/modules.py` (ใหม่): ทะเบียนโมดูลชุดเดียว
  ```python
  @dataclass(frozen=True)
  class Module:
      name: str
      roles: frozenset[str]              # {"staff"}, {"public"} · health อยู่ทั้งสอง role
      profiles: frozenset[str]           # {"central"}, {"central", "edge"}
      edge_readonly: bool = False
      group: str | None = None           # กลุ่มย้ายของ MODULE_ROUTES
  ```
- [x] `core/router.py`: โหลดเฉพาะโมดูลที่ role และ profile อนุญาต · โมดูลใน `modules/` ที่ไม่มีในทะเบียน → ไม่เริ่มทำงาน
- [x] โมดูลที่ไม่ได้โหลดต้องตอบ `403 MODULE_DISABLED` ไม่ใช่ 404 → ลงทะเบียน handler สั้น ๆ ตาม path จริงใน `router.routes` ของโมดูลที่ปิด ต่อท้าย router ที่เปิด · ห้ามใช้ prefix เพราะ `thirdparty_*` ใช้ `/external` ร่วมกัน และ `volunteers` ใช้ `/public/v1`
- [x] `run.py`: role `staff` ข้าม `init_beanie` / `close_beanie`, ไม่เปิด CORS (วันนี้ `*` พร้อม credentials), ไม่ใส่ GZip และไม่เขียน query string ลง access log · `/v1/health` ต้องตอบได้ทั้งสอง role (Dockerfile ใช้ path นี้)
- [x] ค่าผิดใน production → ไม่เริ่มทำงาน: ค่าว่าง, ค่าที่ไม่รู้จัก, `edge` + `public`
- [x] โมดูลเดิมทั้งหมดเป็น role `public` รวม `/staff/v1/unassigned-registrations` เพราะข้อมูลอยู่ใน MongoDB · role `public` ยังเรียก `/_session` ของ CouchDB เพื่อตรวจ cookie ได้เหมือนเดิม โดยไม่มีรหัส
- [x] `backend/scripts/run-dev-staff`: role `staff` ที่พอร์ต 9002 (9001 เป็นของ `frontend/e2e/mock-api.js`)

**เทสต์:** `backend/tests/test_module_registry.py` (ใหม่) ครบทุกคู่ role × profile · `test_router_discovery.py` (แก้) · รัน role `staff` โดยไม่มี MongoDB

### 1.2 Compose (FR-17)

- [x] ไฟล์ที่ต้องแก้: `docker-compose.yml`, `docker-compose.{production,production.no-nginx,staging,staging.no-nginx,edge}.yml`, `.env.example`, `.env.edge.example`
- [x] service `fastapi` เดิม → `API_ROLE=public` คงชื่อไว้เพราะ nginx และ worker อ้างถึง
- [x] เพิ่ม `fastapi-staff` → `API_ROLE=staff` ที่ central และ edge · ห้ามมี location ใน nginx ที่ชี้มาที่ service นี้
- [x] `frontend`: เพิ่ม `FASTAPI_STAFF_URL`, `DEPLOY_PROFILE`, `MODULE_ROUTES`
- [x] `frontend`: ตั้ง `BODY_SIZE_LIMIT=10M` ทุกไฟล์ — วันนี้รูปผ่าน `/couch/` ที่ nginx รับได้ 10M แต่ Node ที่ central รับ 4M และที่ edge ไม่ได้ตั้งค่า (adapter-node ใช้ 512K)
- [x] `fastapi-staff` ใช้ 2 worker บน central และ 1 บน edge (`FASTAPI_STAFF_WORKERS`) — ผลวัดอยู่ท้ายไฟล์ ข้อจำกัดอยู่ใน [03-other-routes.md](03-other-routes.md#สถานะที่อยู่ในหน่วยความจำของ-node)

### 1.3 Gateway ไป CouchDB (FR-5, 7, 25)

- [x] `backend/apiapp/modules/couch_gateway/` (ใหม่) ที่ path `/api/couch` · ส่งต่อด้วย `AuthSession` ของผู้ใช้เท่านั้น ไม่แนบรหัสใด ๆ
- [x] รับเฉพาะรายการนี้ (สำรวจจากโค้ดที่ browser เรียกจริง) นอกนั้นตอบ 403

  | Method            | Path                                     |
  | ----------------- | ---------------------------------------- |
  | GET               | `/_up`                                   |
  | GET, POST, DELETE | `/_session`                              |
  | GET, PUT, DELETE  | `/{db}/{doc_id}`                         |
  | GET, PUT          | `/{db}/{doc_id}/{attachment}`            |
  | GET, POST         | `/{db}/_all_docs`                        |
  | POST              | `/{db}/_find`, `/{db}/_bulk_docs`        |
  | POST              | `/{db}/_design/app/_view/{view}/queries` |
  | GET               | `/{db}/_changes` (เฉพาะ `feed=longpoll`) |

- [x] ฐานข้อมูลที่รับ: `registry`, `catalog` และ `shelter_<รหัสศูนย์>` · ต้องกัน `shelter_import_audit` ซึ่งขึ้นต้นเหมือนกันแต่เป็นฐานข้อมูลส่วนกลาง

จุดที่พลาดง่าย

- **Path:** ใช้ `raw_path` ห้าม decode แล้วประกอบใหม่ เพราะ `_id` มี `:` ที่ถูก encode · การตรวจ allowlist ใช้ path ที่ decode หนึ่งครั้ง และปฏิเสธ id ที่ decode แล้วขึ้นต้นด้วย `_` (`_design%2Faccess`, `%5Fsecurity`) · รับทั้ง `:` และ `%3A`
- **Cookie ขากลับ:** ส่ง `Set-Cookie` กลับทุกคำขอ ไม่ใช่แค่ `/_session` เพราะ CouchDB ต่ออายุ session ระหว่างใช้งาน
- **Header ขาไป:** ตัด `Authorization`, `X-Auth-CouchDB-*`, cookie ตัวอื่น และ hop-by-hop
- **Header ขากลับ:** ตัด `Content-Encoding` และ `Content-Length` ถ้า client แตกไฟล์ให้แล้ว
- **Error:** ส่ง status และ body ของ CouchDB กลับเหมือนเดิม หน้าเว็บแยก 401 / 403 / 409 จาก `reason`
- **ปฏิเสธนอกรายการ:** ไม่มี `AuthSession` ตอบ 401, มีแล้วตอบ 403 ตามที่ contract บันทึกไว้ · body ห้ามใช้ `error: "forbidden"` เพราะหน้าเว็บจะอ่านเป็นกติกาเอกสาร
- **Connection:** httpx จำกัด 100 ต่อ client ต้องแยก client ของ `_changes` ออกจากคำขอปกติ (แบบ `worker/src/worker/couch/client.py`)
- **Timeout:** long-poll ใช้ 5 วินาที ตั้งเวลารอของ gateway ให้ยาวกว่า และยกเลิกคำขอไป CouchDB เมื่อ browser หลุด
- **Log:** ห้ามเขียน body และ query string ลง log

**เทสต์:** pytest ของ allowlist ทุกแถวและทุกทางที่ต้องถูกปฏิเสธ (`_utils`, `_users`, `_all_dbs`, `_node`, `_replicator`, `..`, path ที่ encode ซ้อน) แล้วรันชุด contract ผ่าน gateway

```sh
# CouchDB ชั่วคราวของชุดเทสต์อยู่ที่ 15984 ให้ gateway ชี้ไปที่นั่น
(cd backend && COUCHDB_URL=http://localhost:15984 ./scripts/run-dev-staff)
# อีก terminal
cd frontend && CONTRACT_APP_URL=http://localhost:9002/api/couch pnpm test:contract
```

- ผลที่ต่างได้มีช่องเดียวใน `access.contract.json`: `system_admin` อ่าน `audit_log` ไม่ได้ เพราะ gateway ไม่เปิดให้ (browser ไม่ได้อ่านฐานนี้ตรง)
- วัดโหลดกับ 1 worker: เริ่มที่ 500 หน้าจอ × 3 long-poll (ปรับตามจำนวนผู้ใช้จริง) แล้วบันทึกค่า p95 ไว้ในไฟล์นี้

### 1.4 Node ส่งต่อ (FR-2, 14)

- [x] `frontend/src/lib/server/gateway/forward.ts` (ใหม่): ส่งคำขอไป FastAPI โดยคง path เดิม · ส่ง cookie, body แบบ stream และ IP ของผู้ใช้ · ตัด `Origin` ขาไปและ `Access-Control-*` ขากลับ · ส่ง `Set-Cookie` กลับครบทุกตัว (`getSetCookie()`)
- [x] `forward.ts` เติม `SameSite=Lax` ให้ cookie `AuthSession` ขากลับ และ `Secure` เมื่อ `ORIGIN` เป็น https · cookie ที่ CouchDB ออกตอน login ด้วยรหัสผ่านมีแค่ `HttpOnly` ส่วน login ด้วย Google/ThaID มีครบแล้ว (`setAuthSessionCookie`) · คง `Max-Age` เดิมจาก CouchDB
- [x] `frontend/src/lib/server/gateway/module-routes.ts` (ใหม่): อ่าน `MODULE_ROUTES` จาก `$env/dynamic/private` และจับคู่ path กับกลุ่ม
- [x] `frontend/src/hooks.server.ts`: กลุ่มที่เป็น `fastapi` → ส่งต่อ ไม่เข้า `+server.ts`
- [x] ห้ามส่งต่อ `/api/internal/*` จากภายนอกทุกกรณี · nginx ของ edge วันนี้กันไว้แค่เส้นนำเข้าศูนย์
- [x] `frontend/src/routes/api/couch/[...path]/+server.ts`: เส้น `legacy` ของกลุ่ม `couch` ส่งตรงไป CouchDB ด้วย cookie ของผู้ใช้ ใช้ allowlist เดียวกัน

### 1.5 เปลี่ยนที่อยู่ในหน้าเว็บ (FR-1)

- [x] `PUBLIC_COUCH_PROXY=/api/couch` ใน compose ทุกไฟล์, `Dockerfile.prod`, `frontend/.env.example` · ต้อง build image ใหม่
- [x] nginx ทั้ง central และ edge: `location /couch/` ชี้ไป `http://frontend:3000/api/couch/` เพื่อให้แท็บที่เปิดค้างด้วยโค้ดเก่ายังใช้ได้ (ปิดจริงในขั้น 04)
- [x] `_utils` ถูกปิดในจุดนี้ · แก้ `couch-ingress.test.ts` จาก `it.fails` เป็น `it` และตรวจให้ตรงกับวิธีที่ใช้ปิด
- [x] เครื่องที่ไม่ใช้ nginx ใน compose ต้องแก้ nginx ของ host เอง → เพิ่มใน `docs/couchdb-replication/SETUP-CENTRAL.md`
- [x] e2e: จุดที่เขียน URL `/couch` จริงมีราว 11 ไฟล์ (ที่เหลือเป็น import `helpers/couch`) → รวมเป็นค่าเดียวใน `e2e/helpers/couch.ts` · `mock-couch.ts` ดัก `/api/**` ทั้งหมด ต้องยกเว้น `/api/couch`
- [ ] **งานของ devops (นอก repo):** แก้ nginx ของ host บน staging และ production ตาม [SETUP-CENTRAL ขั้น 6](../../couchdb-replication/SETUP-CENTRAL.md) หลัง deploy แอปรุ่นนี้ · จนกว่าจะทำ `/couch/_utils` และ CouchDB ยังเปิดจากภายนอก และเทสต์ใน repo ตรวจแทนไม่ได้

### 1.6 สถานะโมดูลบนหน้าเว็บ (FR-13)

- [x] FastAPI `GET /api/v1/modules` → `{ profile, modules: { <ชื่อ>: "on" | "readonly" | "off" }, routes: { <กลุ่ม>: "legacy" | "fastapi" } }` · ต้องมี session
- [x] ซ่อนเมนูจากค่านี้: `frontend/src/lib/features/portal/domain/portal-menu.ts`, `frontend/src/lib/components/backoffice-navbar/static.ts`
- [x] เข้า URL ของโมดูลที่ปิดโดยตรง → แสดงหน้า "ไม่เปิดใช้ที่เครื่องนี้" ไม่ใช่หน้า error

### 1.7 นำร่องด้วย `incidents`

- [x] `backend/apiapp/core/access.py` (ใหม่): แปลงเฉพาะฟังก์ชันที่ใช้จาก `frontend/src/lib/auth/roles.ts` · ห้ามใช้ `_is_shelter_manager` / `_has_registration_staff` ใน `staff_session.py` กับงานใหม่ เพราะสองตัวนี้ยอมรับ role ของศูนย์อื่น
- [x] `backend/apiapp/modules/incidents/` (ใหม่): อ่าน สร้าง แก้ ด้วย session ของผู้ใช้ · กติกาจาก `features/incidents/domain/` (เลขที่รายวัน, การเปลี่ยนสถานะ, เขียนซ้ำเมื่อชน)
- [x] `frontend/src/lib/features/incidents/data/`: adapter ใหม่ที่เรียก `/api/v1/incidents` เลือกตาม `routes.incidents` · `IncidentRepository.update` รับ callback ส่งผ่าน HTTP ไม่ได้ จึงเพิ่ม method ที่รับ `IncidentAction` ให้ทั้งสอง adapter
- [x] `scripts/test-contract.sh`: เพิ่ม `CONTRACT_API_URL` ให้ `incident.contract.ts` รันได้ทั้งสอง adapter
- [x] บันทึกสิ่งที่เรียนรู้ไว้ท้ายไฟล์นี้ ใช้เป็นแบบให้ขั้น C

### 1.8 Edge (FR-17–19, 23)

- [x] `isEdgeMode()` อ่าน `DEPLOY_PROFILE=edge` ก่อน แล้วค่อย `EDGE_MODE` · เทสต์เดิมของ CR-171 ต้องผ่านทั้งสองแบบ
- [ ] ตรวจตารางโมดูลใน CR กับการใช้งานจริงที่เครื่อง edge ทดสอบ แล้วแก้ทะเบียนกับ CR ให้ตรงกัน
- [ ] ตัด WAN แล้วทดสอบ: login, ลงทะเบียน, จัดโซน, แจกจ่าย, ครัว, kiosk ทำได้เท่าเดิม · ต่อ WAN แล้วข้อมูลขึ้น central ครบ
- [x] `docs/couchdb-replication/SETUP-EDGE.md`: เพิ่ม `fastapi-staff` และค่าใหม่ใน `.env`

### 1.10 ปิดช่องที่ค้างจากขั้น A (เจ้าของโครงการตัดสิน 2027-01-02)

- [x] Edge ปฏิเสธงานของ central ที่ server และซ่อนเมนู (FR-29)
- [x] Edge ไม่เขียนทะเบียนตู้ kiosk (FR-30)
- [x] `/api/v1/incidents` ให้เฉพาะเจ้าหน้าที่เหตุการณ์อ่าน (CR-155 IL-P1)
- [x] `/api/couch` ไม่รับการเขียน `shelter_incident` เมื่อ `incidents=fastapi` ทั้งที่ FastAPI และเส้น `legacy` ใน Node (FR-25)

### 1.9 ปรับ README ตามของที่รันได้จริง

ทำท้ายขั้น เพราะชื่อ service, พอร์ต และคำสั่งเพิ่งนิ่งตอนนี้

- [x] `README.md`: แผนภาพ topology, tech stack, รายชื่อ service, วิธีรัน `fastapi-staff` · ลบคำแนะนำให้ nginx proxy `/public-api/` ซึ่งขัดกับ CR-063 อยู่ก่อนแล้ว
- [x] `frontend/README.md`: `PUBLIC_COUCH_PROXY` และเส้นทาง `/couch` · `backend/README.md`: สอง role และทะเบียนโมดูล
- [x] `CLAUDE.md`: คำสั่งรัน และย้ายสิ่งที่เสร็จแล้วจาก "เป้าหมาย" เป็น "ใช้ได้แล้ว"

## จบขั้น A เมื่อ

- [x] คนที่เพิ่ง clone ทำตาม `README.md` แล้วเปิดหน้าเจ้าหน้าที่ผ่าน `fastapi-staff` ได้
- [x] `pnpm test:contract` ผ่านทั้งเส้นเดิม, ผ่าน FastAPI ตรง และผ่าน Node
- [ ] DevTools ของหน้าเจ้าหน้าที่ไม่มีคำขอไป `/couch/` และ `/couch/_utils` เข้าไม่ได้จากภายนอก
- [x] `central` และ `edge` เริ่มทำงานได้ด้วย compose ของตัวเอง และ edge ไม่มี MongoDB
- [x] สลับ `MODULE_ROUTES=couch=legacy` แล้ว restart ใช้งานต่อได้
- [x] `pnpm test`, `pnpm check` และ pytest ผ่าน

## ถอยกลับ

| อาการ                     | ทำ                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Gateway มีปัญหา           | `MODULE_ROUTES=couch=legacy` ที่ `frontend` แล้ว restart (หลังขั้น 04 เปิด `docker-compose.rollback.yml` ด้วย) |
| `incidents` มีปัญหา       | `MODULE_ROUTES=incidents=legacy` ที่ `fastapi-staff` และ `frontend` แล้ว restart                               |
| Node ส่งต่อไม่ได้ทั้งระบบ | คืน `location /couch/` เดิมใน nginx และใช้ image เก่า                                                          |

## บันทึกระหว่างทำ

_(ผลวัดโหลด, แบบของ incidents)_

- ก่อนเขียนโค้ด เทียบแผนกับโค้ดจริงแล้วแก้ในหัวข้อด้านบน: พอร์ต dev 9002, `roles` แทน `role`, handler ตาม path จริง, CORS/GZip/log ของ role `staff`, connection pool, 401 ของผู้ไม่ login, ขอบเขต e2e, เพิ่ม `docker-compose.yml` ใน 1.2
- กติกา "Node ส่งต่ออย่างเดียว" มีข้อยกเว้นเดียวคือเส้น `legacy` ของข้อ 1.4 (เขียนไว้ใน `CLAUDE.md`)
- `CLAUDE.md` มีรายการ "ยังไม่มี" ต้องอัปเดตทุกข้อที่ทำเสร็จ ไม่รอถึง 1.9
- `sop-ratio.remote.ts` เรียก view จาก browser อยู่แล้ว (allowlist เปิดไว้) ทั้งที่ CONTRIBUTING ห้าม ยังไม่แก้เอกสารข้อนี้
- 1.1: ค่าผิดของ flag หยุดตั้งแต่สร้างแอป ไม่ใช่ใน lifespan เพราะ `fastapi run --workers N` จะ restart worker วนไม่จบ · กลุ่มที่ `MODULE_ROUTES` รู้จักอยู่ใน `GROUP_DEFAULTS` ของ `core/modules.py` (วันนี้ `couch`, `incidents`) ขั้นถัดไปต้องเพิ่มกลุ่มของตัวเองที่นี่
- 1.1: โมดูล `edge_readonly` ที่ได้ body ผิดรูปแบบตอบ 422 ก่อน 403 ยังไม่มีโมดูลไหนใช้
- 1.2: เปลี่ยน flag ต้องใช้ `docker compose up -d` เพราะ `docker compose restart` ไม่อ่านค่าใหม่
- 1.2: เครื่องที่ `.env` ตั้ง `BODY_SIZE_LIMIT=4M` ไว้เองจะยังเป็น 4M ต้องลบหรือแก้ตอน deploy · edge ที่ดึง frontend image สำเร็จรูปจะ build backend เองถ้าไม่ตั้ง `BACKEND_IMAGE`
- `scripts/run-dev` และ `run-prod` ใช้ `--project backend` ซึ่ง uv 0.13.10 หา path ไม่เจอ เป็นมาก่อนงานนี้ ต้องแก้ใน 1.9 เพราะ README สั่งให้ใช้
- 1.3: วัดโหลดในเครื่อง dev (8 core ใช้ร่วมกับ CouchDB และตัวยิง) gateway 1 worker, 500 หน้าจอ × 3 long-poll (`timeout=5000`, session จริง) พร้อมคำขอปกติ 100 ครั้ง/วินาที (`_session`, `_find`, `_all_docs`) ตัวเลขเป็นมิลลิวินาทีของคำขอปกติ

  | กรณี                                       | p50  | p95  | p99   | error | CPU ของ worker | RAM     |
  | ------------------------------------------ | ---- | ---- | ----- | ----- | -------------- | ------- |
  | ตรงไป CouchDB ไม่มี long-poll              | 7.8  | 17.5 | 18.8  | 0     | —              | —       |
  | ตรงไป CouchDB มี long-poll                 | 7.5  | 17.3 | 18.3  | 0     | —              | —       |
  | gateway ไม่มี long-poll                    | 8.3  | 18.0 | 19.5  | 0     | 29%            | 108 MB  |
  | gateway มี long-poll                       | 8.6  | 18.7 | 21.3  | 0     | 55%            | 176 MB  |
  | มี long-poll + เขียนลงศูนย์ 5 ครั้ง/วินาที | 15.8 | 65.2 | 237.4 | 0     | 68%            | 257 MB* |
  | มี long-poll + เขียน `registry` ทุก 10 วิ  | 12.2 | 610  | 1,310 | 15**  | 61%            | 181 MB  |

  \* วัดหลังทดสอบโหลดเกินใน process เดียวกัน · \*\* `ECONNRESET` ที่ตัวยิง ไม่มี error ฝั่ง gateway น่าจะเป็น connection ที่ว่างครบ 5 วินาทีแล้ว uvicorn ปิด ข้อ 1.4 ต้องให้ Node ปิดก่อน

  - **1 worker พอสำหรับงานปกติ แต่ไม่พอเมื่อมีการเขียน `registry` หรือ `catalog`** เพราะปลุก 500 หน้าจอพร้อมกัน คำขออื่นรอราว 1.3 วินาที และหลังจากนั้น long-poll น่าจะหมดเวลาพร้อมกันทุก 5 วินาทีต่อไป (ยังไม่ได้วัดแยก) (ตรงไป CouchDB กรณีเดียวกัน p95 17.8, p99 40.3)
  - ทางเลือกที่วัดแล้วกับกรณี `registry`: 2 worker p95 20.1, p99 147 · เปลี่ยน httpx เป็น aiohttp (dependency ใหม่) p95 60.7, p99 238, CPU ตอนปกติ 40% · gateway ไม่เก็บสถานะในหน่วยความจำ จึงเพิ่ม worker ได้ตั้งแต่ตอนนี้ → เจ้าของโครงการเลือก 1 worker จากตัวเลขชุดนี้ แล้วเปลี่ยนเป็น 2 เมื่อวัดซ้ำในข้อ 1.4 (ดูด้านล่าง)
  - เพดานของ 1 worker: 700 หน้าจอ p95 478 · 1,000 หน้าจอ + 300 คำขอ/วินาที รอหลายวินาที แต่กลับมาปกติเมื่อโหลดลด

- 1.3: httpx หนึ่ง transport ต่อหลาย connection ใช้ไม่ได้ที่ขนาดนี้ (p95 2,720 ที่ 500 หน้าจอ) และหลังโหลดเกินแล้วค้างถาวร จึงใช้ transport ละ 1 connection ดู `couch_gateway/upstream.py`
- 1.3: middleware สองตัวเปลี่ยนเป็น ASGI ตรง เพราะแบบเดิมปิดคำตอบที่ CouchDB ส่งมาขาดครึ่งให้ดูเหมือนครบ
- 1.3: `COUCHDB_URL` ของ role `staff` ที่มีรหัสหรือ path → ไม่เริ่มทำงาน · `_changes` รับเฉพาะ 4 พารามิเตอร์ที่หน้าเว็บส่ง และ `timeout` ไม่เกิน 30 วินาที
- 1.3: CouchDB ล็อกบัญชี 5 นาทีเมื่อรหัสผิด 5 ครั้งโดยนับตามชื่อ + IP จาก `X-Forwarded-For` · gateway ตัด header นี้ ทุกคนจึงเป็น IP เดียวกัน และใครก็ล็อกบัญชีคนอื่นได้ → **เจ้าของโครงการเลือกให้ส่ง IP จริงต่อ (2027-01-01)** ทำใน 1.4: Node ส่ง `X-Real-IP` จาก `getClientAddress` และ gateway ส่งต่อ CouchDB เป็น `X-Forwarded-For` ค่าเดียว ไม่รับค่าที่ browser ใส่มาเอง
- 1.4: Node ส่งต่อด้วย `node:http` ไม่ใช่ `fetch` เพราะ `fetch` แก้ path (`..`, `%2e%2e`) และแตกไฟล์บีบอัดเอง · path ดิบได้จาก `event.platform.req.url` ซึ่งมีเฉพาะ adapter-node ส่วน `vite dev` / `vite preview` ใช้ URL ที่ถูก normalize แล้ว · ไม่จำกัดจำนวน connection, ปิดตัวที่ว่างเกิน 3 วินาที (uvicorn ปิดที่ 5) และไม่ยิงซ้ำเอง
- 1.4: `MODULE_ROUTES` ผิด หรือมีกลุ่มเป็น `fastapi` แต่ไม่มี `FASTAPI_STAFF_URL` → Node ไม่เริ่มทำงาน · `server/cluster.mjs` ออกทันทีถ้า worker ตัวแรกเริ่มไม่ได้ (เดิมสร้าง worker ใหม่วนไม่จบ) · ค่าเริ่มต้นและรูปแบบตรวจด้วย `backend/tests/fixtures/module_routes_cases.json` ชุดเดียวทั้งสองฝั่ง
- 1.4: กลุ่มใหม่ต้องเพิ่ม path ใน `GROUP_PREFIXES` ของ `gateway/module-routes.ts` · `incidents` ได้ path ในข้อ 1.7 · error ของกลุ่มอื่นนอกจาก `couch` ใช้รูป `{ error: { code, message } }`
- 1.4: allowlist ของเส้น `legacy` เป็นสำเนาใน `gateway/couch-allowlist.ts` แก้ฝั่งเดียวไม่ได้ · path ที่ encode ผิด (`%zz`, `%FF`) SvelteKit ตอบ 400 ก่อนถึง route จึงไม่ใช่ 401/403 แบบ FastAPI
- 1.4: edge ไม่เคยตั้ง `ADDRESS_HEADER` ทุกคนจึงเป็น IP ของ nginx → เพิ่มใน `docker-compose.edge.yml` ให้เหมือน central · ถ้ามี proxy อื่นอยู่หน้า nginx ต้องเพิ่ม `XFF_DEPTH` ไม่อย่างนั้นการล็อกบัญชีจะนับรวมทุกคนอีก
- 1.4: ทดสอบกับ CouchDB 3.5 จริงทั้งสองเส้น: รหัสผิด 5 ครั้งจาก IP A แล้ว A ถูกล็อก ส่วน B ยัง login ได้ · ปิด browser แล้ว long-poll ที่ CouchDB จบใน 0.3 วินาที · `pnpm test:contract` ผ่าน Node 147/147 ทั้ง `legacy` และ `fastapi`
- 1.4: **บั๊กที่เจอตอนทำ 1.7 แก้แล้ว:** route ใน Node ที่เรียก `fetch('/api/couch/_session')` เอง (`/api/v1/auth/me`, consent, MFA, Google / ThaID) ตอบ 500 บน server ที่ build แล้ว เพราะ `event.platform` ของคำขอภายในยังเป็นคำขอของ browser → ใช้ `isSubRequest` ใน `rawTarget` · e2e จับไม่ได้เพราะรันบน `vite preview` ซึ่งไม่มี `platform` ชุดเต็มตอนจบขั้น A จึงต้องรันกับ `node build` ด้วย
- 1.4: วัดโหลดผ่าน Node 1 process (เครื่องและวิธีเดียวกับ 1.3: 500 หน้าจอ × 3 long-poll + 100 คำขอ/วินาที) เป็นมิลลิวินาทีของคำขอปกติ

  | เส้นทาง                          | p50     | p95    | p99       | error | CPU ของ Node | RAM ของ Node |
  | -------------------------------- | ------- | ------ | --------- | ----- | ------------ | ------------ |
  | `legacy` (3 รอบ)                 | 9.5–9.8 | 21–23  | 25–29     | 0     | 47%          | 473–491 MB   |
  | `fastapi` (5 รอบ)                | 13–28   | 31–396 | 265–1,154 | 0     | 37–48%       | 476–524 MB   |
  | FastAPI ตรง ไม่ผ่าน Node (9 รอบ) | 11–15   | 25–360 | 35–685    | 0–3*  | —            | —            |

  \* `ECONNRESET` ที่ตัวยิง ผ่าน Node ไม่พบ · ไม่ได้นับอีกรอบของ `fastapi` ที่ p95 4,077 เพราะมี Vitest และ ESLint รันพร้อมกัน (ยังไม่ได้พิสูจน์ว่าเป็นสาเหตุ)

  - **หางที่ยาวมาจาก FastAPI 1 worker ไม่ใช่ Node:** ยิงสองทางพร้อมกันสองรอบ ได้ p95 316/463 ผ่าน Node กับ 285/369 ตรง และ p99 724/737 กับ 730/737 · โค้ดก่อนข้อ 1.4 ก็แกว่ง (p99 35–633)
  - วันที่วัด 1.3 ได้ p99 21 และ CPU ของ worker 55% ครั้งนี้ 63–79% แปลว่า 500 หน้าจอใกล้เพดานของ 1 worker บนเครื่องนี้แล้ว ต้องวัดซ้ำบนเครื่องจริงก่อนสลับหน้าเว็บ

- 1.4: **วัด 1 เทียบ 2 worker สลับกันอย่างละ 3 รอบ** (ผ่าน Node 1 process, 500 หน้าจอ × 3 long-poll + 100 คำขอ/วินาที, ช่วงละ 16 วินาที, ไม่มีงานอื่นรัน) เป็นมิลลิวินาทีของคำขอปกติ

  | กรณี                                   | 1 worker (p95 ของ 3 รอบ) | 2 worker (p95 ของ 3 รอบ) |
  | -------------------------------------- | ------------------------ | ------------------------ |
  | ใช้งานปกติ                             | 22 · 12,423 · 2,757      | 22 · 41 · 51             |
  | มีการเขียน `registry` 2 ครั้งในช่วงวัด | 625 · 3,418 · 2,269      | 102 · 370 · 433          |
  - ตัวเลข 1 worker ของข้อ 1.3 (p95 18.7) เป็นรอบที่โชคดี ใช้ตัดสินใจไม่ได้ → **เจ้าของโครงการเลือก 2 worker บน central (2027-01-01)** · RAM เพิ่มราว 200 MB
  - ผลข้างเคียง: role `staff` ห้ามเก็บสถานะในหน่วยความจำของ process ตั้งแต่ตอนนี้ ดู [03-other-routes.md](03-other-routes.md#สถานะที่อยู่ในหน่วยความจำของ-node)

- 1.5: nginx ใช้ `proxy_pass http://frontend:3000/api/couch/;` ซึ่งถอดรหัส path ก่อนส่งต่อ เอกสารที่ `_id` มี `/` หรือ `+` จึงใช้ผ่าน `/couch/` ไม่ได้ · config เดิมก็ไม่ได้เหมือนกัน (วัดกับ nginx จริงทั้งสองแบบ) และ `/api/couch` ใช้ได้ จึงไม่ทำ config ให้ซับซ้อนเพื่อแท็บเก่า
- 1.5: `/couch/` ไม่รับรหัสแบบ Basic แล้ว (gateway ตัด `Authorization`) → งานที่ใช้รหัส admin ต้องไปทาง `/sync/` · staging e2e และ job ลบข้อมูลค้างของ Jenkins ต้องเปลี่ยน URL **ก่อน** devops แก้ nginx
- 1.5: เก็บ proxy `/couch` ของ Vite ไว้ให้ `frontend/.env` เก่าที่ยังเป็น `PUBLIC_COUCH_PROXY=/couch` ใช้ต่อได้ ลบพร้อมข้อ 4.3
- 1.5: เทสต์ที่ parse URL ของ CouchDB ต้องใส่ base เอง เพราะ `COUCH_URL` ใน `.env.test` เป็น path (`/api/couch`) ไม่ใช่ URL เต็ม · e2e ใช้ `COUCH_PATH` / `BROWSER_COUCH` จาก `e2e/helpers/couch.ts`
- 1.5: เวลา e2e ทั้งชุด (943 ข้อ, 1 worker, เครื่องเดียวกัน): ผ่าน `fastapi` 48.0 นาที · ผ่าน `legacy` 43.8 นาที · ต่างกันราว 10% แต่รันอย่างละรอบเดียว และชุด `fastapi` มี 3 ข้อที่ล้มแล้วรอจนหมดเวลา จึงใช้เป็นค่าประมาณเท่านั้น
- 1.5: e2e ที่ล้ม 58 ข้อเป็นชุดเดียวกันทั้งโค้ดก่อนแก้, `legacy` และ `fastapi` → ไม่ได้เกิดจากงานนี้
  - สภาพเครื่องทดสอบ 12 ข้อ: `login` 3 (seed ปิดช่องรหัสผ่าน) · แผนที่ `donation` 6 และ `public-parking-pins` 3 (Chromium แบบ headless ไม่มี WebGL)
  - บัญชีทดสอบค้างที่หน้า NDA หรือหน้าตั้งค่าครั้งแรก 27 ข้อ: `users/ui-crud` 12, `sop-simulation` 9, `session-expired-modal` 6
  - เทสต์น่าจะเก่ากว่ากติกา (CR-093) 3 ข้อ: `users/access-control` · ยังไม่ยืนยัน
  - **ยังไม่รู้สาเหตุ 16 ข้อ อาจเป็นบั๊กจริง:** `public-pre-register-flow` 8, `catalog` 2, `referrals` 2, และอย่างละ 1 ใน `back-office-people-import`, `shelter-import`, `sop-parameters-lifecycle`, `stock-cycle-count`
- 1.5: `_changes` ตอบ header ทันทีเมื่อผ่านเส้นทางจริง ตัวส่งต่อใน e2e แบบเดิมกักไว้ 5 วินาที เทสต์ที่พึ่งจังหวะเดิมจึงล้ม (T4-9) แม้ใช้โค้ดก่อนแก้ที่ build ด้วย `/couch`
- 1.5: ช่องค้นหาผู้รับที่โต๊ะแจกค้างที่ "กำลังค้นหา..." ถ้ารายชื่อจิตอาสามาถึงก่อนผู้พักพิง เป็นบั๊กเดิมที่เห็นชัดขึ้นเมื่อคำขอช้าลง แก้แล้วใน `RecipientSearchPicker.svelte` · สาเหตุ: TanStack แจ้งเฉพาะ field ที่ถูกอ่าน และ `a.isPending || b.isPending` ไม่อ่านตัวหลังเมื่อตัวแรกเป็นจริง · มีรูปแบบนี้อีกราว 40 จุดที่ยังไม่ได้ตรวจทีละจุด ใครย้ายกลุ่มไหนให้ดูจุดนี้ด้วย
- 1.5: `couch` เป็น `fastapi` โดยค่าเริ่มต้นแล้ว เครื่อง dev ต้องรัน `fastapi-staff` จึงจะ login ได้ · `pnpm dev` ใช้ `http://localhost:9002` เองถ้าไม่ตั้ง `FASTAPI_STAFF_URL` ส่วน server ที่ build แล้วยังไม่เริ่มทำงานถ้าไม่มีค่า
- 1.5: `frontend` รอ `fastapi-staff` แค่ `service_started` ไม่ใช่ `service_healthy` เพราะถ้า FastAPI staff เสีย Compose จะไม่เริ่ม `frontend` ทำให้หน้าสาธารณะล่มไปด้วย และถอยกลับด้วย `MODULE_ROUTES=couch=legacy` ไม่ได้
- 1.6: `GET /api/v1/modules` บอกว่า "ชุดติดตั้งนี้มีโมดูลไหน" จาก profile และ `MODULES_OFF` ไม่ใช่ "process นี้ให้บริการโมดูลไหน" เพราะ role `staff` ปิดโมดูล `public` ทุกตัวในตัวเอง (`DeployFlags.offered` กับ `status`) · `MODULES_OFF` ของ `fastapi` และ `fastapi-staff` จึงต้องเป็นค่าเดียวกัน (compose ใช้ตัวแปรเดียวกันแล้ว)
- 1.6: หน้าไหนขึ้นกับโมดูลไหนอยู่ที่ `MODULE_OF_PAGE` ใน `features/deploy-modules/domain/module-status.ts` ที่เดียว ใช้ทั้งเมนูและ URL ตรง · ใส่เฉพาะหน้าที่ใช้ไม่ได้เลยถ้าไม่มีโมดูล ตอนนั้นมี 4 หน้า และเป็นเมนูใน `/portal` กับแถบข้างหลังบ้านแค่ "สิ่งของจากคลังกลาง" · ข้อ 1.7 เพิ่มหน้าที่ 5 (`/back-office/incidents`) และหน้านี้เปิดที่ edge ด้วย
- 1.6: ไม่ผูก "บริจาค" กับโมดูล `donations` และ "การส่งต่อ" กับ `integrations_m5` เพราะหน้าบริจาคของเจ้าหน้าที่ใช้ CouchDB ผ่าน Node ทั้งหมด และการส่งต่อแบบไม่ผ่าน M5 ยังใช้ได้ · เมนูที่ตาราง CR ให้เป็น central เท่านั้นแต่ยังไม่มีโมดูล (เช่น ส่งต่อผู้ป่วย) จึงยังแสดงที่ edge ต้องดูตอนตรวจตารางในข้อ 1.8
- 1.6: สถานะของ M6 (`/v1/integrations/status`) อยู่ในโมดูล `integrations_m5` ปิด M5 อย่างเดียวจะทำให้หน้า M6 ขึ้นว่าเชื่อมต่อระบบกลางไม่ได้ด้วย
- 1.6: ระหว่างรอคำตอบหรือเรียกไม่ได้ หน้าเว็บแสดงเมนูครบเหมือนเดิม และ 401/503 ของเส้นนี้ไม่เปิดหน้าต่าง login · error ใต้ `/api/v1/` ของ FastAPI ใช้รูป `{ error: { code, message } }` ตั้งแต่ข้อนี้
- 1.6: เมนู `/system-management` ยังไม่อ่านสถานะโมดูล (แผนระบุแค่สองไฟล์) หน้า "API Keys" ที่ edge จึงยังมีลิงก์ แต่เปิดแล้วเจอหน้า "ไม่เปิดใช้ที่เครื่องนี้"
- 1.7: **แบบสำหรับขั้น C — ไฟล์ของหนึ่งกลุ่ม** (สัญญาอยู่ใน [api-design.md](api-design.md#สัญญาของ-incidents))

  | ไฟล์                                                                       | หน้าที่                                                                         |
  | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
  | `packages/<กลุ่ม>-fixtures/cases.json`                                     | เคสของกติกาและตารางสิทธิ์ ทั้ง TypeScript, Python และ contract อ่านไฟล์เดียวกัน |
  | `backend/apiapp/modules/<กลุ่ม>/schemas.py`                                | ข้อมูลเข้า = Zod schema เดิม ข้อความไทยเดิม                                     |
  | `.../rules.py`                                                             | กติกาและสิทธิ์ ไม่มี I/O                                                        |
  | `.../use_case.py`                                                          | อ่าน ตรวจ เขียน และลองใหม่เมื่อชน                                               |
  | `.../router.py`                                                            | endpoint · ไม่ใส่ response model และ log เฉพาะชื่อคำสั่ง                        |
  | `frontend/.../data/<ชื่อ>.api.ts`                                          | adapter ใหม่ เรียกผ่าน `$lib/api/staff.ts`                                      |
  | `frontend/.../data/<ชื่อ>.adapter.ts`                                      | เลือก adapter จาก route                                                         |
  | ลงทะเบียน: `core/modules.py`, `GROUP_PREFIXES`, `MODULE_OF_PAGE`, fixtures | `GROUP_PREFIXES` รับกลุ่มละหนึ่ง path กลุ่มที่มีหลาย path ต้องขยายก่อน          |

  ของกลางที่ใช้ซ้ำได้เลย: `core/access.py` (เพิ่มฟังก์ชันเมื่อต้องใช้), `core/web_values.py` (ตัดช่องว่าง นับความยาว และเวลาแบบ JavaScript), `couch_gateway/database.py` (`ShelterDatabase`: อ่าน เขียน ประทับ `updated_by` ด้วย session ของผู้ใช้), `tests/couch_store.py` (CouchDB จำลอง)

- 1.7: **ลำดับงาน:** สัญญา → เคส JSON ที่ผ่านกับ domain เดิม → เปลี่ยน method ที่รับ callback เป็นคำสั่ง → contract ผ่านบนเส้นเดิม → Python → adapter ใหม่ → contract ผ่านทั้งสองเส้น (`CONTRACT_API_URL`) → ดูใน browser จริง → เปลี่ยนค่าเริ่มต้นเป็น patch แยก
- 1.7: **ระหว่างรอ `GET /api/v1/modules`** คำขอของกลุ่มรอคำตอบก่อน · ได้คำตอบแล้วใช้ค่านั้น · **เรียกไม่ได้ = `legacy`** เพราะการถอยกลับต้องใช้ได้ตอน FastAPI ล่ม และสองเส้นเขียนเอกสารเหมือนกัน · เลือกครั้งเดียวต่อหนึ่งคำสั่ง จึงไม่เขียนสองเส้น · กลุ่มที่ปิดทางลัด (FR-25) แล้วต้องเปลี่ยนข้อนี้ เพราะ `legacy` จะเขียนไม่ได้
- 1.7: หน้าเว็บยิงซ้ำเองเฉพาะการอ่านและการสร้าง (มี `id` จาก client) ไม่ยิงคำสั่งซ้ำ เพราะคำตอบที่หายไม่ได้แปลว่าไม่ได้เขียน · เส้นเดิมยิงซ้ำทุกคำขอ จึงได้บันทึก (`note`) ซ้ำได้เมื่อคำตอบแรกหาย
- 1.7: **สิทธิ์สามแหล่งไม่ตรงกันสองจุด** คงสิ่งที่ผู้ใช้ทำได้จริงวันนี้: (1) CouchDB ให้ทุกคนในศูนย์อ่านได้ แต่หน้าจอแสดงให้เฉพาะเจ้าหน้าที่เหตุการณ์ → API อ่านได้เท่า CouchDB (2) ผู้รับผิดชอบที่ไม่มี role เหตุการณ์: หน้าเว็บแสดงปุ่ม แต่ CouchDB ปฏิเสธ → API ปฏิเสธด้วยข้อความไทย
- 1.7: ยากกว่าที่คิด: เปรียบเทียบสิทธิ์สามแหล่งและเลือกว่าอะไรคือ 403, 409 หรือ 422 (เดิมเป็น error ชนิดเดียว) · รายละเอียดที่ JavaScript กับ Python ต่างกัน (`trim()`, `.length` ของ emoji, เวลา 3 หลัก) · ส่วนที่ง่ายกว่าที่คิด: adapter ใหม่ เพราะหน้าจอไม่ต้องแก้เลย
- 1.7: เวลาและเลขที่มาจากนาฬิกาของ server แล้ว ไม่ใช่ของเครื่องผู้ใช้ · สร้างพร้อมกันสองคำขอยังได้เลขที่ซ้ำกันได้เหมือนเดิม แต่ช่วงที่ชนสั้นลง
- 1.7: `/api/couch` ยังเขียน `shelter_incident` ได้ กติกาใน Python จึงยังข้ามได้ (เหลือ `validate_doc_update` กันไว้) จนกว่าจะปิดทางลัดตาม FR-25
- 1.7: คำตอบใต้ `/api/v1/` ไม่ส่ง `Set-Cookie` ต่ออายุ session ของ CouchDB ต่อ วันนี้ `_changes` บน `/api/couch` ต่ออายุให้ ต้องแก้ก่อนลบ `/api/couch` ในขั้นสุดท้าย
- 1.7: 404, 405 และ 422 ที่ FastAPI ตอบเองใต้ `/api/v1/` ใช้รูป `{ error: { code, message } }` แล้ว path อื่นเหมือนเดิม · ส่วน 500 ที่ไม่ได้ดักไว้ยังเป็นข้อความเปล่า หน้าเว็บอ่านเป็น "ต่อไม่ได้"
- 1.7: `incidents` เป็น `fastapi` โดยค่าเริ่มต้นแล้ว · server ที่ตั้งแค่ `MODULE_ROUTES=couch=legacy` จึงยังต้องมี `FASTAPI_STAFF_URL` ไม่อย่างนั้นไม่เริ่มทำงาน ถ้าจะไม่ใช้ FastAPI `staff` เลยต้องใส่ `couch=legacy,incidents=legacy`
- 1.8: `isEdgeMode()` เป็นจริงเมื่อ `DEPLOY_PROFILE=edge` **หรือ** `EDGE_MODE=true` สองค่าขัดกันถือว่าเป็น edge เพราะปฏิเสธการแก้บัญชีผู้ใช้เห็นทันที แต่ถ้าเขียนที่ edge บัญชีจะชนกันจน login ไม่ได้ · server ที่ build แล้วไม่เริ่มทำงานเมื่อ `DEPLOY_PROFILE` ว่างหรือสะกดผิด (ว่างได้ถ้ามี `EDGE_MODE=true`) จึงกระทบ `vite preview` และ `node build` ที่รันเองด้วย
- 1.8: **ตัด WAN แบบจำลอง** (central + edge ด้วย compose จริงสองชุดบนเครื่องเดียว): login, ลงทะเบียน, จัดโซน, แจกจ่าย, ครัว, แจ้งเหตุ และ route ของ kiosk (ยกเว้น PIN เจ้าหน้าที่) ใช้ได้ · ต่อ WAN แล้ว 83 เอกสารขึ้น central ใน 6 วินาที revision ตรงกัน · ยังไม่ได้ทดสอบ: เครื่อง edge จริง, ตู้ kiosk จริง, เครื่องอ่านบัตร, ThaID, เครื่องพิมพ์
- 1.8: บั๊กเดิมที่เจอ: ช่องค้นหาที่จุดลงทะเบียน (Station 1) หมุนไม่หยุดเมื่อคิวจาก central เรียกไม่ได้ ที่ edge จึงลงทะเบียนไม่ได้ แก้แล้วใน `station1-intake-search.svelte` เป็นรูปแบบ `a.isFetching || b.isFetching` เดียวกับข้อ 1.5
- 1.8: ทะเบียนตรงกับตารางใน CR แล้ว แต่หลายงานที่ CR ให้เป็น central เท่านั้นไม่มีโมดูล จึงยังเปิดใช้ได้ที่ edge · **รอเจ้าของงานตัดสิน:**
  - ส่งต่อผู้ป่วยและย้ายศูนย์: เปิดหน้าแล้ว edge สร้าง `central_ops` ของตัวเอง ซึ่งไม่ขึ้น central
  - แก้ข้อมูลศูนย์และประกาศ: CR ให้อ่านอย่างเดียว แต่ route ใน Node ใช้รหัส admin จึงเขียนได้ และไม่ขึ้น central
  - kiosk: edge เขียนเวลาใช้งานล่าสุดลง `registry` ทำให้ปิดตู้ที่ central แล้ว edge ยังใช้ได้ · PIN เจ้าหน้าที่ใช้ไม่ได้ เพราะ `scanner_secrets` ไม่ถูกส่งลงมา
  - เครื่องพิมพ์, บริจาคของ, จิตอาสา, นำเข้า/ปิดศูนย์, audit log และเมนู `/system-management` ยังแสดงที่ edge
- 1.8: สร้าง container ใหม่ด้วย `up -d` แล้วต้อง `restart nginx` ด้วย ไม่อย่างนั้น nginx ชี้ที่อยู่เดิมและตอบ 502
- 1.8: `.dockerignore` เดิมกันแค่ `.env` ที่ root ทำให้ `backend/.env` ติดเข้าไปใน image · แก้เป็น `**/.env` แล้ว image ที่ build ก่อนหน้านี้บนเครื่องที่มีไฟล์นี้ควร build ใหม่
- 1.9: ทำตาม README ใน clone ใหม่แล้วติดสองจุด: (1) `frontend/.env.example` ใส่ key ของ reCAPTCHA มาให้ แต่ไม่มีไฟล์ service account ทำให้ `pnpm dev` ล้มตอน login จึงเปลี่ยนเป็นค่าว่าง (2) `pnpm seed` ไม่สร้าง `central_ops` ทำให้กดยอมรับข้อตกลงไม่ผ่าน จึงเพิ่ม `pnpm db:sync` ใน README
- 1.9: `E2E_SERVER=node pnpm test:e2e` ใช้ `node build` แทน `vite preview` (ค่าเริ่มต้นเดิม) เพราะ `vite preview` ไม่มี `platform.req` จึงไม่เห็น 500 แบบที่แก้ไปใน 3b8741e8f5
- 1.9: ยังมีไฟล์ที่อ้าง `/public-api` ซึ่งขัดกับ CR-063: e2e ของ Partner API และ pre-register, `scripts/smoke_test_partner_api.py` · ยังไม่แก้ เพราะ nginx ของ host บน staging ยังเปิดเส้นนี้อยู่
- 1.9: **ตรวจจบขั้น A (2 ม.ค. 2570):** Vitest 21,198 · pytest 1,840 · `pnpm check` 0 error · contract บน server ที่ build แล้ว: Node เส้นเดิม 209, Node ค่าเริ่มต้น 275, `MODULE_ROUTES=couch=legacy` อย่างเดียว 275, FastAPI ตรง 275 · การลองใน clone ใหม่แก้ README ไปพร้อมกัน ยังไม่ได้ทำซ้ำจากศูนย์ด้วยฉบับสุดท้าย · central / edge ลองบนเครื่องเดียว
- 1.9: รัน `node build` โดยไม่มี nginx ต้อง build ด้วย `PUBLIC_COUCH_PROXY=/api/couch` · ถ้า `frontend/.env` ยังเป็น `/couch` route ที่ตรวจ session เช่น `/api/v1/auth/me` จะตอบ 500 (compose ทุกไฟล์ตั้ง `/api/couch` ให้แล้ว)
- 1.9: **e2e ชุดเต็มบน server ที่ build แล้ว (`E2E_SERVER=node`, ค่าเริ่มต้น `fastapi`):** ผ่าน 879, ไม่ผ่าน 57, ข้าม 4, ไม่ได้รัน 3 ใน 45 นาที · ทั้ง 57 อยู่ในรายการ 58 ข้อที่ไม่ผ่านบนเส้นเดิมเหมือนกัน (ข้อ 1.5) ไม่มีข้อใหม่
- **ค้างก่อนถือว่าขั้น A จบจริง:** devops แก้ nginx ของ host (1.5) และทดสอบเครื่อง edge จริง (1.8)
- 1.10: **edge:** รายการอยู่ที่เดียวใน `frontend/src/lib/server/gateway/central-only.ts` เรียกจาก `hooks.server.ts` ก่อน route ทุกตัว · นอกจากรายการที่ตกลงกัน เพิ่มเครื่องพิมพ์ QR, แบนเนอร์และทะเบียนตู้ kiosk, master data และ `app-config` เพราะเขียนลงฐานที่ไม่ขึ้น central เหมือนกัน · route ที่ย้ายไป FastAPI ในขั้นถัดไปต้องเอาออกจากรายการนี้ แล้วใช้ `profiles`/`edge_readonly` ใน `core/modules.py` แทน
- 1.10: **หน้าเว็บที่ edge** ซ่อนเมนูส่งต่อ, เครื่องพิมพ์, ตั้งค่าระบบส่วนกลาง, แท็บโอนย้ายในคลัง และกล่องส่งต่อในหน้าโปรไฟล์ผู้พักพิง · หน้าที่อ่านได้อย่างเดียวยังมีปุ่มบันทึก กดแล้วขึ้น "แก้ไขได้เฉพาะที่ระบบกลาง"
- 1.10: **การเขียนเหตุการณ์ผ่าน `/api/couch`** ตอบ `403 moved_to_api` ดูจากต้น `_id` (และ `type` ใน `_bulk_docs`) · ชนิดเอกสารของแต่ละกลุ่มอยู่ที่ `doc_types` ใน `core/modules.py` และ `GROUP_DOC_TYPES` ใน `gateway/module-routes.ts` ขั้นถัดไปเพิ่มของกลุ่มตัวเองทั้งสองที่ · เคสร่วมคือ `moved` ใน `couch_gateway_cases.json`
- 1.10: เมื่ออ่าน `/api/v1/modules` ไม่ได้ หน้าเว็บจะเลือกเส้น `legacy` ถ้า server เป็น `fastapi` การบันทึกครั้งนั้นได้ 403 ไม่ได้เขียนข้ามกติกา และลองใหม่ได้เมื่ออ่านสถานะได้
- 1.10: contract กับ CouchDB จริง: `incident.contract` ตรง 66, FastAPI ตรงแบบ `incidents=legacy` 209, แบบค่าเริ่มต้น 209 · `incident.contract` รันเส้นเดียวต่อรอบแล้ว (เดิมรันสองเส้น จึงเป็น 275) เพราะ server ที่ `incidents=fastapi` ไม่รับเส้นเดิม
- 1.10: e2e บน server ที่ build แล้ว (`edge-deployment`, `incidents`, `referrals`, `evacuee-profile-tabs`, `donation-staff`, `stock-incoming`): ไม่ผ่าน 2 ข้อของ `referrals` (#575) ซึ่งไม่ผ่านบนเส้นเดิมอยู่แล้ว · e2e ชุดเต็มยังไม่ได้รันซ้ำหลังข้อ 1.10 · ยังไม่ได้ลองบน stack edge ที่ sync กับ central จริง
