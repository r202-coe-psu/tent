---
title: แผนย้ายไป FastAPI เป็นตัวกลาง
status: ready — เริ่มทำได้ · CR อนุมัติตอนปิดงาน
created: 2027-01-01
updated: 2027-01-01
branch: refactor/architecture
---

# แผนย้ายไป FastAPI เป็นตัวกลาง

> **สรุป (TL;DR)**
>
> - **เป้าหมาย:** browser → Node (ส่งต่อ) → FastAPI → ฐานข้อมูล โดย Node ไม่ถือรหัสฐานข้อมูล
> - **วิธี:** ย้ายเส้นทางก่อน แปลงกติกาทีหลัง ทุกขั้นถอยกลับได้ด้วย flag
> - **ลำดับ:** A ตัวกลางและ flag → B โค้ดที่ใช้รหัส admin ใน Node → C กติกาที่รันใน browser
> - **เริ่มที่:** [ขั้น 0](#ขั้น-0--ก่อนเขียนโค้ด) แล้วต่อด้วย [01-gateway.md](01-gateway.md)

- **ต้องได้อะไร (กติกาทั้งหมด):** [CR ฉบับร่าง](../../changes/draft-fastapi-gateway-architecture.md) — แผนชุดนี้อ้างเลข FR เท่านั้น ถ้าขัดกันให้ยึด CR
- **ทำไม:** [ADR-0004](../../adr/0004-fastapi-gateway-and-deploy-profiles.md)

## สถานะ

อัปเดตตารางนี้ทุกครั้งที่จบขั้น

| ขั้น            | ไฟล์                                           | งาน                                                   | ผลที่ได้                             | สถานะ       |
| --------------- | ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------ | ----------- |
| 0               | README นี้                                     | อัปเดต Vite, ล็อก Node, session 8 ชม.                 | เริ่มเขียนโค้ดได้                    | เสร็จ       |
| A               | [01-gateway.md](01-gateway.md)                 | FastAPI สอง role, flag, profile edge, gateway, นำร่อง | browser ไม่ต่อ CouchDB ตรง           | กำลังทำ     |
| B               | [02-people-accounts.md](02-people-accounts.md) | บัญชี และผู้พักพิง (56 route)                         | ข้อมูลอ่อนไหวออกจาก Node             | ยังไม่เริ่ม |
| B               | [03-other-routes.md](03-other-routes.md)       | route ที่เหลือใน Node (165 route)                     | ไม่มี route ไหนใช้รหัส admin ใน Node | ยังไม่เริ่ม |
| B               | [04-cutover.md](04-cutover.md)                 | ลบรหัสจาก Node, แยกเครือข่าย, ปิด `/couch/`           | Node ไม่มีทางถึงฐานข้อมูล            | ยังไม่เริ่ม |
| C               | [05-stock-rules.md](05-stock-rules.md)         | กติกาคลัง ครัว แจกจ่าย และที่เหลือใน browser          | กติกาอยู่ที่ FastAPI ที่เดียว        | ยังไม่เริ่ม |
| ปิดงาน          | README นี้                                     | อนุมัติ CR, แก้ spec, merge ครั้งเดียว                | ขึ้น `develop`                       | ยังไม่เริ่ม |
| หลัง production | [06-cleanup.md](06-cleanup.md)                 | ลบโค้ดเดิมและ flag ชั่วคราว (PR แยก)                  | เหลือเส้นทางเดียว                    | ยังไม่เริ่ม |

- เวลาเขียนโค้ดของ Claude โดยประมาณ: A 5–6 ชม. · B 21–28 ชม. · C 22–28 ชม. (ไม่รวมเวลาคนรีวิวและทดสอบ)
- เป้าหมายรอบแรก: A และ B ขึ้น staging · production รอทดสอบกับเครื่อง edge จริงอย่างน้อยหนึ่งเครื่อง

## ภาพรวม

```
เจ้าหน้าที่  browser → nginx → Node → FastAPI staff  → CouchDB      (central และ edge)
สาธารณะ     browser → nginx → Node → FastAPI public → MongoDB      (central)
partner               nginx ────────→ FastAPI public → MongoDB      (central)
worker ──────────────────────────────→ CouchDB, MongoDB             (เส้นเดิม)
edge replicator ──→ nginx /sync/ ────→ CouchDB central              (เส้นเดิม)
```

| Service (compose) | `API_ROLE` | ถือรหัส             | อยู่ที่       | พอร์ตในเครื่อง dev |
| ----------------- | ---------- | ------------------- | ------------- | ------------------ |
| `fastapi` (เดิม)  | `public`   | MongoDB, M5/M6      | central       | 9000               |
| `fastapi-staff`   | `staff`    | CouchDB             | central, edge | 9002               |
| `frontend`        | —          | ไม่มี (หลังขั้น 04) | central, edge | 5173               |

## Session ของเจ้าหน้าที่

CouchDB ออก cookie `AuthSession` ที่เซ็นไว้ · browser เป็นที่เก็บเดียว · Node และ FastAPI ส่งต่อโดยไม่เก็บ

```
login   browser → Node → FastAPI staff → CouchDB ตรวจรหัสผ่าน
        browser ← Node ← FastAPI staff ← Set-Cookie: AuthSession (HttpOnly)
ใช้งาน  browser ส่ง cookie → Node → FastAPI staff ถาม CouchDB ว่าเป็นใครและมี role อะไร → ทำงานด้วย cookie ใบเดียวกัน
```

- CouchDB ต่ออายุ cookie ให้ระหว่างใช้งาน · หน้าที่เปิดค้างไว้เรียกข้อมูลสดทุก 5 วินาที จึงไม่หมดอายุจนกว่าจะปิดหน้าหรือหลุดจากระบบเกิน 8 ชั่วโมง (เป็นแบบนี้อยู่แล้ววันนี้)
- ห้าม Node และ FastAPI เก็บ, cache หรือ log ค่า cookie และห้าม cache role ข้ามคำขอ เพราะการถอนสิทธิ์จะไม่มีผลทันที
- FastAPI ตรวจ session ที่ฟังก์ชันเดียว ถ้าวันหลังเปลี่ยนเป็น JWT จะแก้ที่เดียว

## Flag

| ตัวแปร           | ค่า                                             | อายุ     | ใครอ่าน                     |
| ---------------- | ----------------------------------------------- | -------- | --------------------------- |
| `API_ROLE`       | `staff` \| `public`                             | ถาวร     | FastAPI                     |
| `DEPLOY_PROFILE` | `central` \| `edge`                             | ถาวร     | FastAPI, Node               |
| `MODULES_OFF`    | รายชื่อโมดูลคั่นด้วย comma                      | ถาวร     | FastAPI                     |
| `MODULE_ROUTES`  | `<กลุ่ม>=legacy` หรือ `=fastapi` คั่นด้วย comma | ชั่วคราว | FastAPI, Node (ค่าเดียวกัน) |

คำว่า restart ในแผนชุดนี้หมายถึง `docker compose up -d <service>` เพราะ `docker compose restart` ไม่อ่านค่าใหม่จาก `.env`

`MODULE_ROUTES` สลับได้สองแบบตามที่อยู่ของโค้ดเดิม

- **กลุ่ม route** (`accounts`, `people`, `donations`, …): สลับที่ `hooks.server.ts` ของ Node
- **กลุ่ม browser** (`incidents`, `stock`, …): หน้าเว็บอ่านจาก `GET /api/modules` แล้วเลือก adapter

## กติกาที่ใช้ทุกขั้น

1. **เขียน contract test จากของเดิมก่อนย้าย** แล้วรันชุดเดียวกันกับเส้นทางใหม่ ผลต้องเท่ากัน
2. **คงสิทธิ์เดิมทุกข้อ** การทำให้แคบลงหรือกว้างขึ้นเป็น CR แยก
3. **ห้ามเปลี่ยนรูปแบบเอกสารของกลุ่มที่กำลังย้าย** ไม่อย่างนั้นถอยกลับไม่ได้
4. **หนึ่งข้อในเช็กลิสต์ = หนึ่ง commit ขึ้นไป** และโค้ดเดิมยังอยู่จนถึงขั้น 06
5. **ปิดไว้ก่อน:** โค้ดใหม่เริ่มด้วยค่า `legacy` แล้วเปลี่ยนค่าเริ่มต้นเป็น `fastapi` ใน commit แยก
6. ห้ามข้าม hook (`--no-verify`, `LEFTHOOK=0`) และห้ามปิดเทสต์เพื่อให้ผ่าน
7. **จบแต่ละขั้นให้อัปเดต `CLAUDE.md`** ว่าอะไรใช้ได้แล้ว · ห้ามเขียนสิ่งที่ยังไม่เสร็จเหมือนใช้ได้แล้ว
8. **ดึง `develop` เข้า branch นี้ทุกวัน** เพราะ merge ครั้งเดียวตอนท้าย · ถ้า `develop` แก้ route ที่ย้ายแล้ว ให้แก้ฝั่ง FastAPI ตามและเพิ่ม contract test

## ขั้น 0 — ก่อนเขียนโค้ด

- [x] อายุ session 24 → 8 ชั่วโมง (`28800`): `couchdb-session-example.ini`, `couchdb-edge-example.ini`, `AUTH_SESSION_MAX_AGE_SEC` ใน `frontend/src/lib/server/google-oauth.ts` · ไฟล์จริงบนเครื่อง (`couchdb-session.ini`, `couchdb-edge.ini`) ไม่อยู่ใน repo ต้องแก้เองแล้ว restart CouchDB (server ดูที่ "ปิดงาน")
- [x] อัปเดต Vite ใน `frontend/` จาก 8.1.0 เป็น 8.1.7 ขึ้นไป (CVE-2026-140097 กระทบ dev server ที่เปิดออกเครือข่าย และ `pnpm dev` ใช้ `--host 0.0.0.0`) ระหว่างยังไม่อัปเดตให้รัน `pnpm exec vite dev`
- [x] ล็อก Node ที่ 24.24.0 (แพตช์ความปลอดภัย ธ.ค. 2026, รองรับถึง เม.ย. 2028): `.nvmrc`, `frontend/Dockerfile`, `frontend/Dockerfile.prod`, `docker-compose.seed.yml` · Node ออกแพตช์ใหม่ต้องปรับเลขเอง

### บันทึกระหว่างทำ

- เพิ่มข้อล็อก Node จากผลเช็ค CVE ไม่มีในแผนเดิม
- `pnpm test` ตก 1 ตัวตั้งแต่ขึ้นปี 2027 ไม่เกี่ยวกับขั้นนี้: `kiosk-banner-order-list.dom.test.ts` ใช้วันที่ปี 2026 แต่หน้าจอเติมปีให้วันที่ของปีอื่น ต้องแก้ก่อนปิดงาน
- `pnpm lint` ทั้ง repo หน่วยความจำไม่พอที่ค่าเริ่มต้นของ Node (2 GB) จึงแบ่งไฟล์รันเป็นชุด

## ปิดงาน — ก่อน merge

ทำเมื่อจบ A–C · ระหว่างทำ ใช้ CR ฉบับร่างเป็นกติกา ถ้าต้องเปลี่ยนกติกาให้แก้ฉบับร่างใน branch นี้พร้อมโค้ด

- [ ] ดึง `develop` ล่าสุดเข้ามา แล้วรัน `pnpm test`, `pnpm check`, `pnpm test:contract`, pytest และ e2e ให้ผ่าน
- [ ] ตรวจ CR ฉบับร่างให้ตรงกับที่ทำจริง → เจ้าของโครงการอนุมัติ → รันเลขจาก `docs/changes/_index.md` บน `develop` → ย้ายไฟล์ไป `docs/changes/01-core/CR-NNN-<slug>.md` → เพิ่มแถวใน `_index.md` → แก้ลิงก์ใน ADR-0004, `CLAUDE.md` และแผนชุดนี้
- [ ] ADR-0004 เปลี่ยนเป็น `accepted`
- [ ] ตั้ง `timeout = 28800` ใน `couchdb-session.ini` ของ staging และ production และ `couchdb-edge.ini` ของ edge ทุกเครื่อง แล้ว restart CouchDB (เจ้าของโครงการทำ)
- [ ] แก้ spec ตามรายการ `affects` ของ CR: `api-contract.md` §1 §2 §6, `data-model.md` §1 §6, `docs/task-breakdown/`
- [ ] เปิด PR เดียวที่มีทั้งโค้ด, CR และ spec · โค้ดเดิมยังอยู่ใน PR นี้

## เริ่มในเครื่อง

ครั้งแรกให้สร้าง `.env` และ `frontend/.env` จากไฟล์ `.example` ตาม `CLAUDE.md`

```sh
git fetch origin && git switch refactor/architecture && git pull
nvm install                                     # Node ตาม .nvmrc
pnpm install && (cd frontend && pnpm install)   # root = git hooks, frontend = แอป
docker compose up -d                            # CouchDB, MongoDB, worker
(cd backend && ./scripts/run-dev)               # FastAPI :9000
(cd frontend && pnpm dev)
```

ตรวจว่าเครื่องพร้อมด้วย contract test ของเส้นทางเดิม (ต้องมี Docker สคริปต์เปิด CouchDB ชั่วคราวที่พอร์ต 15984 เอง)

```sh
cd frontend && pnpm exec svelte-kit sync && pnpm test:contract
```

## Prompt เริ่ม session

ใช้ข้อความเดียวกันทุกครั้ง · หนึ่ง session ต่อหนึ่งข้อ · Claude หาข้อถัดไปจากช่องที่ยังไม่ติ๊ก

```text
อ่าน docs/plans/fastapi-gateway/README.md แล้วหาข้อถัดไปที่ยังไม่ติ๊ก
ตามลำดับ: ขั้น 0 → 01 → 02 → 03 → 04 → 05 → ปิดงาน → 06
(06 เริ่มได้เมื่อผมยืนยันแล้วว่า production ใช้งานได้)
แล้วอ่านไฟล์ของขั้นนั้นทั้งไฟล์ และ FR ที่อ้างถึงใน CR ฉบับร่าง

ทำแค่ข้อเดียวแล้วหยุด (ขั้น 0 ทั้งขั้น = หนึ่งข้อ, ข้อย่อยเช่น 1.3 = หนึ่งข้อ,
ไฟล์ 03 และ 05 หนึ่งกลุ่ม = หนึ่งข้อ)

ก่อนเริ่ม
- อยู่ที่ branch refactor/architecture และ pull แล้ว ถ้ามีงานค้างที่ยังไม่ commit ให้บอกผมก่อน
- ถ้า origin/develop มี commit ใหม่ ให้ merge เข้ามาก่อน
- บอกผมสั้น ๆ ว่าจะทำข้อไหน แก้ไฟล์ไหน ทดสอบอย่างไร แล้วรอผมตอบ

ระหว่างทำ
- เรื่อง track การเปลี่ยน spec ตัดสินใจแล้ว: ใช้ CR ฉบับร่างใน branch นี้ อนุมัติตอนปิดงาน ไม่ต้องถามซ้ำ
- ถ้า CLAUDE.md หรือ skill ขัดกับแผนเรื่องเส้นทางข้อมูล ให้ยึดแผน กติกาอื่นใช้ตามเดิม
- ถ้าโค้ดจริงไม่ตรงกับแผน หรือต้องเปลี่ยนสิทธิ์ กติกา หรือรูปแบบข้อมูล ให้หยุดถามผม
- ห้ามข้าม hook ห้ามปิดหรือแก้เทสต์เดิมเพื่อให้ผ่าน

ตอนจบ
- รันเทสต์ของข้อนั้นจริง แล้วติ๊กเฉพาะช่องที่ผ่าน
- เขียนสิ่งที่ต่างจากแผนไว้ใน "บันทึกระหว่างทำ" และอัปเดตตารางสถานะถ้าจบขั้น
- commit แต่ยังไม่ push
- สรุปสั้น ๆ: ทำอะไรไป, ผลเทสต์, อะไรยังไม่ผ่านหรือยังไม่ได้ทดสอบ, ข้อต่อไปคืออะไร
```

## สิ่งที่ตัดสินใจแล้ว

| เรื่อง               | ข้อสรุป                                                                           |
| -------------------- | --------------------------------------------------------------------------------- |
| เปลี่ยน flag         | ต้อง restart ไม่มีหน้าจอเปิดปิด                                                   |
| Login เจ้าหน้าที่    | session ของ CouchDB เหมือนเดิม ไม่ใช้ JWT                                         |
| อายุ session         | 8 ชั่วโมงนับจากคำขอล่าสุด ตาม `api-contract.md` §1.1                              |
| ข้อมูลใน `_users`    | คงเดิม ไม่แยกข้อมูลส่วนตัวออกในรอบนี้                                             |
| Kiosk                | พฤติกรรมเดิมทุกข้อ ไม่เพิ่มอะไร                                                   |
| ลบโค้ดเดิม           | หลังขึ้น production และเจ้าของโครงการยืนยันว่าใช้งานได้ · เพดาน 30 วันหลังสลับครบ |
| จองล่วงหน้าและบริจาค | ทำงานแบบเดิม ไม่เปลี่ยนที่เก็บข้อมูล                                              |
| รหัสผ่าน MongoDB     | ไม่ตั้ง เพราะไม่ได้เปิดพอร์ตออกภายนอก · แยกเครือข่ายในขั้น 04 แทน                 |
| การ merge            | ครั้งเดียวเมื่อจบ A–C พร้อม CR · การลบโค้ดเดิมเป็น PR แยกทีหลัง                   |
| นอกขอบเขต            | ย้ายอาสาสมัครไป MongoDB, Redis, ปรับสิทธิ์ข้อมูลสุขภาพ, ลบข้อมูลตามกำหนด          |

## สิ่งที่ยังไม่ได้ตัดสินใจ

| เรื่อง                                 | ทำไมต้องเลือก                                        |
| -------------------------------------- | ---------------------------------------------------- |
| ทดสอบบน staging ก่อน merge ด้วยวิธีไหน | Jenkins deploy staging จาก branch `staging` เท่านั้น |

## สิ่งที่ยังไม่ได้พิสูจน์

| เรื่อง                                                        | พิสูจน์ที่ขั้น |
| ------------------------------------------------------------- | -------------- |
| FastAPI หนึ่ง process รับ long-poll ของเจ้าหน้าที่ทั้งระบบไหว | 1.3            |
| บัญชีบริการที่ไม่ใช่ server admin อ่านเขียน `_users` ได้ครบ   | 2.1            |
| รายการโมดูลที่ edge ต้องเปิด (ตารางใน CR เป็นร่างแรก)         | 1.8            |
