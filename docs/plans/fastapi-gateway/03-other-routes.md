---
title: ขั้น B2 — route ที่เหลือใน Node
status: ยังไม่เริ่ม
created: 2027-01-01
updated: 2027-01-01
---

# ขั้น B2 — route ที่เหลือใน Node

> **สรุป (TL;DR)**
>
> - **ได้อะไร:** ไม่เหลือ route ใน Node ที่ใช้รหัสฐานข้อมูล
> - **ขอบเขต:** 165 route ใน 9 กลุ่ม ทำทีละกลุ่มตามลำดับในตาราง (`/api/health` อีก 1 ตัวอยู่ใน Node ต่อไป)
> - **ระวังที่สุด:** kiosk (ห้ามเปลี่ยนพฤติกรรม) และ state ที่อยู่ในหน่วยความจำ
> - **FR:** 2, 6, 8, 14, 23, 24

ใช้ "แบบที่ใช้กับทุกกลุ่ม" ใน [02-people-accounts.md](02-people-accounts.md#แบบที่ใช้กับทุกกลุ่มในขั้น-b)

## ลำดับกลุ่ม

| #   | กลุ่ม           | Route | Role               | Edge           | โค้ดเดิมหลัก                                                                                                               |
| --- | --------------- | ----- | ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | `shelters`      | 22    | `staff`            | อ่านอย่างเดียว | `shelters.admin.ts`, `features/shelters/server`, `shelter-close*.ts`, `shelter-{soft,hard}-delete.ts`, `storage-points.ts` |
| 2   | `donations`     | 19    | `staff`            | central        | `donation-*.ts`, `lot-number.ts`, `features/operations/server.ts`                                                          |
| 3   | `volunteers`    | 17    | `staff` / `public` | central        | `features/volunteers/server/public-*.ts`, `features/volunteer-portal/server.ts`                                            |
| 4   | `kiosk`         | 29    | `staff`            | ตามเดิม        | `features/kiosk/server`, `features/kiosk-devices/server.ts`, `scanners/`, `kiosk-banners/`                                 |
| 5   | `printing`      | 10    | `staff`            | central        | `printers/` ด้วยบัญชี `printing_service`                                                                                   |
| 6   | `cross-shelter` | 22    | `staff`            | central        | `features/referrals/server`, `transfer.server-repository.ts`, `withdrawal.server.ts`, `integrations.ts`                    |
| 7   | `content`       | 36    | `staff` / `public` | อ่านอย่างเดียว | `system-overview/`, `master-data-server.ts`, `thailand-location.ts`, `audit-log-reader.ts`, `announcements-server.ts`      |
| 8   | `partner-admin` | 7     | `staff`            | central        | `fastapi.ts` + audit                                                                                                       |
| 9   | `jobs`          | 3     | `staff`            | central        | `shelter-import/server/job-store.ts`, `shelter-close-worker-run.ts`, `print-housekeeping.server.ts`                        |

Path ของแต่ละกลุ่ม

| กลุ่ม           | Path                                                                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shelters`      | `back-office/shelter/**` (นอกจาก dashboard, zones), `back-office/shelter-import/**`, `v1/shelters/**`, `public/v1/shelters/**`                                                                        |
| `donations`     | `back-office/donations/**`, `back-office/stock/incoming`, `public/v1/donations/**`, `public/v1/needs`                                                                                                 |
| `volunteers`    | `public/v1/volunteer/**`                                                                                                                                                                              |
| `kiosk`         | `v1/kiosk/**`, `back-office/kiosk-banners/**`, `back-office/kiosk-banner-groups/**`                                                                                                                   |
| `printing`      | `back-office/printers/**`, `staff/v1/print-jobs/**`, `staff/v1/printers`, `v1/printer/**`                                                                                                             |
| `cross-shelter` | `back-office/transfer/**`, `back-office/referral/**`, `back-office/central-warehouse/**`, `back-office/integrations/**`                                                                               |
| `content`       | `back-office/{announcements,audit-log,master-data,overview,thailand-location}/**`, `public/v1/{announcements,config,recaptcha,system-banner,transparency}/**`, `v1/{app-config,thailand-location}/**` |
| `partner-admin` | `v1/api-keys/**`, `v1/thirdparty-clients/**`                                                                                                                                                          |
| `jobs`          | `internal/**`                                                                                                                                                                                         |

- [ ] 1 `shelters` · [ ] 2 `donations` · [ ] 3 `volunteers` · [ ] 4 `kiosk` · [ ] 5 `printing` · [ ] 6 `cross-shelter` · [ ] 7 `content` · [ ] 8 `partner-admin` · [ ] 9 `jobs`

## แบ่ง role อย่างไร

| ข้อมูลอยู่ที่                                                                          | ไปที่                                                                   |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| CouchDB                                                                                | `staff`                                                                 |
| MongoDB ล้วน และเป็นหน้าสาธารณะ                                                        | `public` · route เดิมที่เรียก FastAPI อยู่แล้วให้เหลือเป็นการส่งต่อ     |
| ผู้ไม่ login เขียน CouchDB (บริจาค, สมัครอาสา)                                         | `staff` ด้วย `public_writer` (FR-24)                                    |
| MongoDB แต่ต้องตรวจสิทธิ์เจ้าหน้าที่และเขียน audit ลง CouchDB (`partner-admin`, M5/M6) | เข้าที่ `staff` ก่อน แล้ว `staff` เรียก `public` ภายในเครือข่าย compose |

- การเรียกจาก `staff` ไป `public` ใช้ secret แยกจาก `EXTERNAL_API_SECRET` ที่ Node ถืออยู่ เพื่อไม่ให้ Node เรียกงานผู้ดูแลได้เอง

## สถานะที่อยู่ในหน่วยความจำของ Node

Node หลาย worker คุยกันผ่าน `frontend/server/cluster.mjs` แต่ uvicorn หลาย worker ไม่มีทางคุยกัน

| ของ                                          | ที่อยู่เดิม                                                    | ถ้ากระจายหลาย worker  |
| -------------------------------------------- | -------------------------------------------------------------- | --------------------- |
| คิวตรวจ PIN ของ kiosk (กันเดารหัส)           | `server/staff-pin-turns.mjs`, `scanners/staff-pin-throttle.ts` | จำกัดจำนวนครั้งไม่ได้ |
| Session สแกน ThaID (kiosk, ลงทะเบียน, login) | `thaid-scan-session.ts` (Map + EventEmitter)                   | สแกนแล้วหน้าจอไม่รู้  |
| Cache ภาพรวมระบบ, รอบทำความสะอาดงานพิมพ์     | `system-overview/index.ts`, `print-housekeeping.server.ts`     | ทำซ้ำได้ แต่ไม่ผิด    |

- **ข้อสรุป:** `fastapi-staff` บน central ใช้ **2 worker** เพราะ 1 worker รับ long-poll ไม่ไหว (ผลวัดใน [01-gateway.md](01-gateway.md)) → สองรายการแรกต้องมีที่เก็บร่วม **ก่อน** ย้ายกลุ่ม `kiosk` และ ThaID · **ใช้ Redis** (FR-28, เจ้าของโครงการเลือก 2027-01-02): ปิดการเขียนลงดิสก์, ทุก key มีเวลาหมดอายุ, ต่อได้เฉพาะ `fastapi-staff`
- Lock อื่น (`shelter-name-lock.ts`, `security-mutation-lock.ts`) เป็นเอกสารใน CouchDB อยู่แล้ว ย้ายได้ตามปกติ

## จุดระวังรายกลุ่ม

**`shelters`**

- เปิดศูนย์ใหม่ต้องใช้ server admin (สร้างฐานข้อมูล, `_security`, design) → เป็นที่เดียวร่วมกับการปิดและลบศูนย์ที่ใช้ `as_server_admin()`
- หลังเปิดศูนย์ สิทธิ์ใน `_security` ต้องตรงกับที่ `provisioner.ts` สร้าง รวม `public_writer` และ role `repl:<CODE>` ของ edge · เทียบเอกสารทั้งฉบับกับเส้นเดิม

**`donations`**

- รับของเข้าคลังเขียนหลายเอกสารและออกเลข lot (`lot-number.ts`) ต้องได้เลขไม่ซ้ำเมื่อยิงพร้อมกัน · สูตรสถานะปิดงานใช้ `packages/donation-close-fixtures/cases.json` ร่วมกับ worker

**`kiosk`** (FR-23)

- ตู้และสคริปต์ใน `kiosk/` ห้ามต้องอัปเดต: path, header (`x-device-id`), status, error code และข้อความเดิมทั้งหมด
- บันทึกคำขอและคำตอบจริงของทุก route ไว้เป็นชุดเทสต์ก่อนเริ่ม แล้วเล่นซ้ำกับเส้นใหม่
- เวลาหน่วงเมื่อ PIN ผิด (1 วินาที) และการจำกัดคิวต่อเครื่องต้องเท่าเดิม
- URL รูป banner เซ็นด้วย key จาก `EXTERNAL_API_SECRET` ต้องใช้สูตรเดิม

**`printing`**

- Pi ใช้ long-poll ที่ `v1/printer/jobs/next` · timeout ของ Node ต้องยาวกว่า และ nginx จำกัด 2 การเชื่อมต่อต่อเครื่อง

**`jobs`** (FR-8)

- เปลี่ยน `SHELTER_IMPORT_WORKER_URL`, `SHELTER_CLOSE_WORKER_URL`, `PRINT_HOUSEKEEPING_URL` ของ `jobs-worker` เป็น `http://fastapi-staff:9000` · token เดิม
- งานนำเข้าและปิดศูนย์ที่ค้างอยู่ตอนสลับต้องทำต่อได้ เพราะสถานะอยู่ในเอกสารงาน

## จบเมื่อ

- [ ] contract ผ่านเท่ากันทั้งสองเส้นทางครบทุกกลุ่ม
- [ ] ทดสอบ kiosk กับเครื่องจริงอย่างน้อยหนึ่งเครื่อง และเครื่องพิมพ์ผ่าน Pi หนึ่งเครื่อง
- [ ] ค่าเริ่มต้นทุกกลุ่มเป็น `fastapi`
- [ ] ลองถอด `COUCHDB_ADMIN_URL`, `COUCHDB_PUBLIC_WRITER_URL`, `COUCHDB_PRINTING_SERVICE_URL` ออกจาก `frontend` บน staging แล้ว e2e ผ่าน

## ถอยกลับ

`MODULE_ROUTES=<กลุ่ม>=legacy` ที่ `frontend` และ `fastapi-staff` แล้ว restart · หลังขั้น 04 ต้องเปิด `docker-compose.rollback.yml` ด้วย · ทำได้จนถึงก่อนขั้น 06 · กลุ่ม `jobs` ให้คืนค่า URL ของ `jobs-worker`

## บันทึกระหว่างทำ

_(สิ่งที่ต่างจากแผน รายกลุ่ม)_
