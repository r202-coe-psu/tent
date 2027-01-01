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

| ขั้น   | ไฟล์                                           | งาน                                                   | ผลที่ได้                             | สถานะ       |
| ------ | ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------ | ----------- |
| 0      | README นี้                                     | อัปเดต Vite, อายุ session 8 ชั่วโมง                   | เริ่มเขียนโค้ดได้                    | ยังไม่เริ่ม |
| A      | [01-gateway.md](01-gateway.md)                 | FastAPI สอง role, flag, profile edge, gateway, นำร่อง | browser ไม่ต่อ CouchDB ตรง           | ยังไม่เริ่ม |
| B      | [02-people-accounts.md](02-people-accounts.md) | บัญชี และผู้พักพิง (56 route)                         | ข้อมูลอ่อนไหวออกจาก Node             | ยังไม่เริ่ม |
| B      | [03-other-routes.md](03-other-routes.md)       | route ที่เหลือใน Node (165 route)                     | ไม่มี route ไหนใช้รหัส admin ใน Node | ยังไม่เริ่ม |
| B      | [04-cutover.md](04-cutover.md)                 | ลบรหัสจาก Node, แยกเครือข่าย, ปิด `/couch/`           | Node ไม่มีทางถึงฐานข้อมูล            | ยังไม่เริ่ม |
| C      | [05-stock-rules.md](05-stock-rules.md)         | กติกาคลัง ครัว แจกจ่าย และที่เหลือใน browser          | กติกาอยู่ที่ FastAPI ที่เดียว        | ยังไม่เริ่ม |
| ปิดงาน | README นี้                                     | อนุมัติ CR, แก้ spec, merge ครั้งเดียว                | ขึ้น `develop`                       | ยังไม่เริ่ม |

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
| `fastapi-staff`   | `staff`    | CouchDB             | central, edge | 9001               |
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

`MODULE_ROUTES` สลับได้สองแบบตามที่อยู่ของโค้ดเดิม

- **กลุ่ม route** (`accounts`, `people`, `donations`, …): สลับที่ `hooks.server.ts` ของ Node
- **กลุ่ม browser** (`incidents`, `stock`, …): หน้าเว็บอ่านจาก `GET /api/modules` แล้วเลือก adapter

## กติกาที่ใช้ทุกขั้น

1. **เขียน contract test จากของเดิมก่อนย้าย** แล้วรันชุดเดียวกันกับเส้นทางใหม่ ผลต้องเท่ากัน
2. **คงสิทธิ์เดิมทุกข้อ** การทำให้แคบลงหรือกว้างขึ้นเป็น CR แยก
3. **ห้ามเปลี่ยนรูปแบบเอกสารของกลุ่มที่กำลังย้าย** ไม่อย่างนั้นถอยกลับไม่ได้
4. **หนึ่งข้อในเช็กลิสต์ = หนึ่ง commit ขึ้นไป** และโค้ดเดิมยังอยู่จนถึงขั้น 04
5. **ปิดไว้ก่อน:** โค้ดใหม่เริ่มด้วยค่า `legacy` แล้วเปลี่ยนค่าเริ่มต้นเป็น `fastapi` ใน commit แยก
6. ห้ามข้าม hook (`--no-verify`, `LEFTHOOK=0`) และห้ามปิดเทสต์เพื่อให้ผ่าน
7. **จบแต่ละขั้นให้อัปเดต `CLAUDE.md`** ว่าอะไรใช้ได้แล้ว · ห้ามเขียนสิ่งที่ยังไม่เสร็จเหมือนใช้ได้แล้ว
8. **ดึง `develop` เข้า branch นี้ทุกวัน** เพราะ merge ครั้งเดียวตอนท้าย · ถ้า `develop` แก้ route ที่ย้ายแล้ว ให้แก้ฝั่ง FastAPI ตามและเพิ่ม contract test

## ขั้น 0 — ก่อนเขียนโค้ด

- [ ] อายุ session 24 → 8 ชั่วโมง (`28800`): `couchdb-session-example.ini`, `couchdb-edge-example.ini`, `AUTH_SESSION_MAX_AGE_SEC` ใน `frontend/src/lib/server/google-oauth.ts` · ไฟล์จริงบนเครื่อง (`couchdb-session.ini`, `couchdb-edge.ini`) ไม่อยู่ใน repo ต้องแก้เองแล้ว restart CouchDB
- [ ] อัปเดต Vite ใน `frontend/` จาก 8.1.0 เป็น 8.1.7 ขึ้นไป (CVE-2026-140097 กระทบ dev server ที่เปิดออกเครือข่าย และ `pnpm dev` ใช้ `--host 0.0.0.0`) ระหว่างยังไม่อัปเดตให้รัน `pnpm exec vite dev`

## ปิดงาน — ก่อน merge

ทำเมื่อจบ A–C · ระหว่างทำ ใช้ CR ฉบับร่างเป็นกติกา ถ้าต้องเปลี่ยนกติกาให้แก้ฉบับร่างใน branch นี้พร้อมโค้ด

- [ ] ดึง `develop` ล่าสุดเข้ามา แล้วรัน `pnpm test`, `pnpm check`, `pnpm test:contract`, pytest และ e2e ให้ผ่าน
- [ ] ตรวจ CR ฉบับร่างให้ตรงกับที่ทำจริง → เจ้าของโครงการอนุมัติ → รันเลขจาก `docs/changes/_index.md` บน `develop` → ย้ายไฟล์ไป `docs/changes/01-core/CR-NNN-<slug>.md` → เพิ่มแถวใน `_index.md` → แก้ลิงก์ใน ADR-0004, `CLAUDE.md` และแผนชุดนี้
- [ ] ADR-0004 เปลี่ยนเป็น `accepted`
- [ ] แก้ spec ตามรายการ `affects` ของ CR: `api-contract.md` §1 §2 §6, `data-model.md` §1 §6, `docs/task-breakdown/`
- [ ] เปิด PR เดียวที่มีทั้งโค้ด, CR และ spec

## เริ่มในเครื่อง

ครั้งแรกให้สร้าง `.env` และ `frontend/.env` จากไฟล์ `.example` ตาม `CLAUDE.md`

```sh
git fetch origin && git switch refactor/architecture && git pull
pnpm install && (cd frontend && pnpm install)   # root = git hooks, frontend = แอป
docker compose up -d                            # CouchDB, MongoDB, worker
(cd backend && ./scripts/run-dev)               # FastAPI :9000
(cd frontend && pnpm dev)
```

ตรวจว่าเครื่องพร้อมด้วย contract test ของเส้นทางเดิม (ต้องมี Docker สคริปต์เปิด CouchDB ชั่วคราวที่พอร์ต 15984 เอง)

```sh
cd frontend && pnpm exec svelte-kit sync && pnpm test:contract
```

คำสั่งเริ่มงานสำหรับ Claude ในเครื่อง

> อ่าน `docs/plans/fastapi-gateway/README.md` และ `01-gateway.md` แล้วทำข้อ 1.0 ให้ผ่านเกณฑ์ของข้อนั้น commit แล้วหยุดให้ตรวจ

## สิ่งที่ตัดสินใจแล้ว

| เรื่อง               | ข้อสรุป                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| เปลี่ยน flag         | ต้อง restart ไม่มีหน้าจอเปิดปิด                                          |
| Login เจ้าหน้าที่    | session ของ CouchDB เหมือนเดิม ไม่ใช้ JWT                                |
| อายุ session         | 8 ชั่วโมงนับจากคำขอล่าสุด ตาม `api-contract.md` §1.1                     |
| ข้อมูลใน `_users`    | คงเดิม ไม่แยกข้อมูลส่วนตัวออกในรอบนี้                                    |
| Kiosk                | พฤติกรรมเดิมทุกข้อ ไม่เพิ่มอะไร                                          |
| เส้นทาง `legacy`     | ลบได้ทันทีเมื่อทดสอบผ่านครบ เพดาน 30 วัน                                 |
| จองล่วงหน้าและบริจาค | ทำงานแบบเดิม ไม่เปลี่ยนที่เก็บข้อมูล                                     |
| รหัสผ่าน MongoDB     | ไม่ตั้ง เพราะไม่ได้เปิดพอร์ตออกภายนอก · แยกเครือข่ายในขั้น 04 แทน        |
| การ merge            | ครั้งเดียวเมื่อจบทุกขั้น พร้อม CR                                        |
| นอกขอบเขต            | ย้ายอาสาสมัครไป MongoDB, Redis, ปรับสิทธิ์ข้อมูลสุขภาพ, ลบข้อมูลตามกำหนด |

## สิ่งที่ยังไม่ได้ตัดสินใจ

| เรื่อง                                                                | ทำไมต้องเลือก                                                                 |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ลบโค้ดเส้นทางเดิม (ข้อ 4.4 และท้ายขั้น C) ก่อนหรือหลังขึ้น production | ถ้าลบก่อน merge production จะถอยด้วย `MODULE_ROUTES` ไม่ได้ ต้องถอยทั้ง image |
| ทดสอบบน staging ก่อน merge ด้วยวิธีไหน                                | Jenkins deploy staging จาก branch `staging` เท่านั้น                          |

## สิ่งที่ยังไม่ได้พิสูจน์

| เรื่อง                                                        | พิสูจน์ที่ขั้น |
| ------------------------------------------------------------- | -------------- |
| FastAPI หนึ่ง process รับ long-poll ของเจ้าหน้าที่ทั้งระบบไหว | 1.3            |
| บัญชีบริการที่ไม่ใช่ server admin อ่านเขียน `_users` ได้ครบ   | 2.1            |
| รายการโมดูลที่ edge ต้องเปิด (ตารางใน CR เป็นร่างแรก)         | 1.8            |
