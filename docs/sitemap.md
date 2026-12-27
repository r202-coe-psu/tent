---
title: Smart Shelter — Sitemap & Endpoint Map
status: draft for review
created: 2026-06-11
updated: 2026-12-28 # CR-267 §11 (2026-12-28, ข้อเสนอรอ PO) — เพิ่ม `/back-office/overview/donations` · decision sync 2026-12-15 — ใบ M6 แสดงที่ `/back-office/stock-donations` ด้วย + `donation_staff` รับได้ (แก้ CR-274 D-2 / D-2a) · CR-274 D-8..D-11 (2026-12-15) §2.8 — `/new` การ์ด 3 ใบในหน้าเดียว + ค่าเริ่มต้นตาม health gate M5, ไม่มีตัวกรอง resource (เดิม), ตัวกรองช่องทางใต้ประเภทส่งผู้ป่วย, เมนู M6 ชื่อ "สิ่งของจากคลังกลาง" · 2026-12-14 # CR-274 §2.8 — เมนูส่งต่อตามงาน (`/back-office/referrals/new?task=…`), `/back-office/onedata/m5*` redirect, `/back-office/onedata/m6` ย้ายเข้าเมนู "2. บริหารทรัพยากร" + รับของ M6 · CR-267 (เดิม draft meal-coverage-report) §8 — `/back-office/overview/{evacuees,food}` "ภาพรวมศูนย์" (SA, SM) · draft CR central-warehouse-m6 (2026-11-12, implemented on `feat/m6-central-warehouse`, CR number pending) — `/back-office/onedata/m6` คลังกลาง (D18; SA, SM, `warehouse_staff`) · draft CR referral-m5 D17 — `/back-office/onedata/m5` (OneData Platform menu)
note: แตกจาก api-contract.md v1 + role-permission-matrix — map หน้าจอ (SPA route) ↔ endpoint/doc action แบ่งตามระบบ Intake / Backoffice / Public; CR-155 route `/back-office/incidents` (แทน `/reports` ของ CR-040)
---

# Smart Shelter — Sitemap & Endpoint Map

เอกสารนี้สรุป **โครงหน้าจอ (sitemap) และ endpoint ที่ควรมี** ของระบบทั้งหมด แบ่งเป็น 2 ระบบหลัก
ตามผู้ใช้งาน + 1 ชั้นสาธารณะ:

1. **ระบบรับคนเข้าศูนย์พักพิง (Intake)** — งานหน้างาน: ลงทะเบียน คัดกรอง QR เข้า-ออก
2. **ระบบ Backoffice** — บริหารจัดการศูนย์: zoning, inventory, donation, kitchen, volunteer, รายงาน, provisioning
3. **Public plane** — ไม่ต้อง login (family search, donor, transparency) — อยู่นอกสองระบบแรก

ทั้งสองระบบแรกเป็น **SPA ตัวเดียวกัน** (เมนูแยกตาม role) และเป็น **offline-first**: งานปฏิบัติการ
เกือบทั้งหมด **ไม่มี REST endpoint** — เป็นการเขียน doc ลง PouchDB ฝั่ง client ก่อน แล้ว sync ผ่าน
`/couch` (Plane A ใน [api-contract.md](data/api-contract.md)). ปกติ `/couch` ชี้ central; จะชี้
LAN Edge เฉพาะช่วง WAN/central outage และห้าม sync ยาวไปทั้งสองที่พร้อมกัน. endpoint จริงมีเฉพาะงานที่
CouchDB ทำเองไม่ได้ (`/api/v1/*`, Plane B, central-only) กับชั้นสาธารณะ (`/public/v1/*`, Plane C).
ระหว่าง Edge-only fallback `/api/v1/*` ใช้ไม่ได้จนกว่า central จะกลับมา.
ดังนั้นตารางข้างล่างคอลัมน์ "Endpoint / Data action" จะบอกว่าแต่ละหน้า **คุยกับอะไรจริง ๆ**

Role ย่อ (ดู [role-permission-matrix](prd/role-permission-matrix.md)): **SA** system_admin ·
**SM** shelter_manager · **VOL** volunteer · **KS** kitchen_staff · **WS** warehouse_staff

---

## 0. ส่วนกลาง (ทุก role)

| Route                       | หน้าที่                                                                         | FR   | Endpoint / Data action                          |
| --------------------------- | ------------------------------------------------------------------------------- | ---- | ----------------------------------------------- |
| `/login`                    | login กับ central ก่อน; fallback ไป edge server ของศูนย์ตนเมื่อ WAN/central ขาด | FR-1 | `POST /couch/_session` (central; edge fallback) |
| _(ทุกหน้า — session check)_ | whoami / ตรวจ session ของ active remote, derive เมนูจาก `userCtx.roles`         | FR-1 | `GET /couch/_session`                           |
| `/logout` (action)          | ออกจากระบบ — local PouchDB ยังใช้ต่อได้ offline                                 | FR-1 | `DELETE /couch/_session`                        |
| `/me`                       | โปรไฟล์ผู้ใช้ + สถานะ sync / needsReauth                                        | —    | local (`authStore`)                             |

**Sync background (ไม่มี UI):** PouchDB ⇄ central `shelter_{code}` (live, สองทาง) เป็นค่า default;
สลับไป edge เฉพาะ WAN/central outage; local-only ถ้าไม่เห็นทั้งคู่ · pull `registry`, `catalog`
จาก active remote ทุก 5 นาที · auto-mint เมื่อ WAN ถึง central (`POST /api/v1/mint` — ดู §1)

---

## 1. ระบบรับคนเข้าศูนย์พักพิง (Intake)

ผู้ใช้หลัก: **VOL + SM** (scope ศูนย์ตน) — เส้นหลักของ flow หน้างาน: **ลงทะเบียน → คัดกรอง →
ออกบัตร/QR → เช็คอิน** (T-48..T-51) ทุกการเขียน = เขียน local ก่อนเสมอ, UI ห้าม block รอ network

| Route                                 | หน้าที่                                                                                                                                                                   | FR          | Endpoint / Data action                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `/people`                             | ค้นหา + รายชื่อผู้พักพิง (ชื่อ / เบอร์ / official code)                                                                                                                   | FR-10       | local Mango query — ไม่มี network call                                                                                            |
| `/people/register`                    | ลงทะเบียนบุคคล — required ขั้นต่ำ `first_name+last_name+gender`; duplicate hint จากชื่อ/เบอร์ก่อน save, override ได้                                                      | FR-4..5     | `put evacuee:{ulid}` · override → `put audit:{ulid}`                                                                              |
| `/people/[id]`                        | โปรไฟล์ + แก้ไขข้อมูล + ประวัติเข้า-ออก                                                                                                                                   | FR-5, FR-13 | `put evacuee` (แก้) · Mango `movement(evacuee_id, occurred_at)`                                                                   |
| `/people/[id]/screening`              | คัดกรอง: vulnerability flags, medical notes, fast-track                                                                                                                   | FR-6..8     | `put screening:{ulid}` (append-only) + `put medical:{ulid}`                                                                       |
| `/people/[id]/card`                   | บัตร/QR ประจำตัว — QR = `evacuee:{ULID}@{hash6}` ไม่มี PII/health; เปิดดูแสดง QR placeholder (ไม่เขียน log) · ออกใหม่เมื่อกดพิมพ์ ใบเก่าสแกนไม่ผ่าน (CR-233 FR-EQR-21a-b) | FR-9        | อ่าน local; code ออกโดย `POST /api/v1/mint` (app เรียกอัตโนมัติเมื่อ WAN ถึง central) · QR ออกโดย `POST /api/v1/evacuee-qr/issue` |
| `/checkin`                            | สแกน QR / ค้นชื่อ → check-in / check-out / ย้าย; occupancy guard เตือนเกิน capacity (warning-only)                                                                        | FR-11..13   | `put movement:{ulid}` (append-only) + update `evacuee.current_stay` · view `occupancy`                                            |
| `/households`                         | รายการครัวเรือน + ค้นหา + check-in/out รายครัวเรือน                                                                                                                       | FR-23       | local Mango query                                                                                                                 |
| `/households/new`, `/households/[id]` | สร้างครัวเรือน + ผูกสมาชิก + ออก Household ID/QR + บันทึก pet/asset/vehicle                                                                                               | FR-21..24   | `put household:{ulid}`                                                                                                            |
| `/import`                             | fallback: import ข้อมูลจากกระดาษ/Excel (assisted)                                                                                                                         | FR-19..20   | batch `put evacuee` (`registered_via: "import"`)                                                                                  |

> **ตั้งใจไม่มี:** `POST /evacuees` หรือ REST CRUD ใด ๆ สำหรับ evacuee/movement/screening —
> validation อยู่ที่ Zod ฝั่ง client + `validate_doc_update` ฝั่ง server (ดู api-contract §7)

---

## 2. ระบบ Backoffice (บริหารจัดการศูนย์)

ผู้ใช้: **SM** (ศูนย์ตน — สิทธิ์ครอบ VOL/KS/WS), **WS**, **KS**, **SA** (global)

### 2.1 Dashboard & รายงาน — SM

| Route                            | หน้าที่                                                                                                                                                                       | FR                                              | Endpoint / Data action                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `/dashboard`                     | occupancy, capacity, vulnerable/fast-track count, เข้า-ออกวันนี้, last-updated                                                                                                | FR-14                                           | views `occupancy`, `latest_screening` (local)                                              |
| `/exports`                       | สั่ง export evacuees/movements/stock/donations เป็น csv/xlsx + ติดตามสถานะ + download                                                                                         | FR-15..16                                       | `POST /api/v1/exports` · `GET /api/v1/exports/{id}` (ต้องมี WAN; ทุก export เขียน `audit`) |
| `/back-office/overview/evacuees` | "ภาพรวมศูนย์" แท็บผู้พักพิง (dashboard ผู้พักพิงเดิมจาก `/back-office/evacuee-management?tab=dashboard`); `/back-office/overview` redirect มาที่นี่; SA + SM ของศูนย์ที่เลือก | CR-170, draft-meal-coverage-report FR-MCR-51/52 | Couch shelter DB (local)                                                                   |
| `/back-office/overview/food`     | "ภาพรวมศูนย์" แท็บแจกจ่ายอาหาร (รายงานการรับอาหาร ช่วงวันที่, เดิม `?tab=meals`); SA + SM ของศูนย์ที่เลือก                                                                    | draft-meal-coverage-report FR-MCR-51..62        | `distribution_log` ตามช่วงวัน, `meal_service`, `movement` (local)                          |
| `/back-office/overview/donations` | "ภาพรวมศูนย์" แท็บของบริจาค (งานรอประเมิน, นัดส่ง, เลยกำหนด, สถิติตามช่วงวันที่, export CSV); SA + SM ของศูนย์ที่เลือก                                                        | CR-267 §11 FR-MCR-91..102 (รอ PO อนุมัติ)       | `GET /api/back-office/shelter/{code}/dashboard/donations?from&to`                          |

### 2.2 Zoning — SM (assign: VOL ทำได้)

| Route           | หน้าที่                                             | FR    | Endpoint / Data action                                         |
| --------------- | --------------------------------------------------- | ----- | -------------------------------------------------------------- |
| `/zones`        | กำหนดโซน + capacity ของศูนย์; ดู occupancy ราย zone | FR-25 | แก้ zones ใน registry ผ่าน central (SA/SM) · view `occupancy`  |
| `/zones/assign` | จัด/ย้าย person·household เข้าโซน                   | FR-26 | `put movement` (action: transfer) + update `current_stay.zone` |

### 2.3 Inventory & Supply — WS (SM ดู dashboard ได้)

| Route                   | หน้าที่                                          | FR    | Endpoint / Data action                                                          |
| ----------------------- | ------------------------------------------------ | ----- | ------------------------------------------------------------------------------- |
| `/inventory`            | stock dashboard + reorder alert + ตั้ง threshold | FR-31 | view `stock_balance` · catalog `supply_item.reorder_level`                      |
| `/inventory/receive`    | รับของเข้า (inbound)                             | FR-28 | `put stock_ledger:{ulid}` (+qty, append-only)                                   |
| `/inventory/distribute` | จ่ายของออก (outbound)                            | FR-29 | `put stock_ledger:{ulid}` (−qty)                                                |
| `/inventory/transfers`  | โอนของข้ามศูนย์: สร้างคำขอ → ส่ง → ยืนยันรับ     | FR-30 | `put stock_transfer` (state machine `requested→shipped→received`, forward-only) |

### 2.4 Donation — WS/SM

| Route                     | หน้าที่                                                                             | FR            | Endpoint / Data action                             |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------- | -------------------------------------------------- |
| `/donations`              | รายการ pre-declaration จาก public + บันทึกรับของจริงหน้างาน + audit trail           | FR-32..33, 35 | `put donation` (state `declared→received→expired`) |
| `/donations/campaigns`    | ประกาศความต้องการของศูนย์ (needs ที่ public เห็น) + cut-off + smart redirect config | FR-36..37     | `put donation_campaign` · view `needs_open`        |
| `/donations/transparency` | จัดทำ/publish transparency report 🔒 (governance ก่อนเปิด)                          | FR-38         | publish ผ่าน central → Plane C                     |

### 2.5 Kitchen & Food — KS (SM ครอบ)

| Route                   | หน้าที่                                                                      | FR    | Endpoint / Data action                                                             |
| ----------------------- | ---------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------- |
| `/kitchen/meal-plans`   | แผนมื้ออาหารจาก occupancy × recipe + แสดง "stock ทำได้กี่กล่อง" (producible) | FR-39 | `put meal_plan` · views `occupancy`, `stock_balance` + producible calc ฝั่ง client |
| `/kitchen/requisitions` | เบิกวัตถุดิบ — ตัด stock ตรง (no approval)                                   | FR-40 | `put kitchen_requisition` + `put stock_ledger` (−qty) คู่กัน                       |
| `/kitchen/service`      | บันทึกแจกอาหารจริงต่อมื้อ + kitchen dashboard                                | FR-41 | `put meal_service` (append-only) · view `meals_served`                             |

### 2.6 Volunteer — SM, VC

| Route                             | หน้าที่                                                                                                       | FR    | Endpoint / Data action                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------- |
| `/back-office/volunteers`         | แดชบอร์ดจัดการจิตอาสาหลังบ้าน: ประกาศงานภารกิจ, กะย่อยรายวัน, ทะเบียนอาสา (แท็บ: กระดานงาน / กะงาน / ทะเบียน) | FR-43 | `put job:{ulid}` · Mango `job_application` · `volunteer:{ulid}`     |
| `/back-office/volunteers/checkin` | จุดรับรายงานตัวแท็บเล็ตหน้าศูนย์ (POS Layout 40/60 + กล้องสแกน QR + Walk-in ด่วน 30 วินาที + Kiosk Mode)      | FR-42 | `put shift_assignment` (check_in_at) · `put volunteer` (checked_in) |

### 2.7 SOP & Resource Calculation — SM ดู / SA config

| Route        | หน้าที่                                                                 | FR        | Endpoint / Data action                               |
| ------------ | ----------------------------------------------------------------------- | --------- | ---------------------------------------------------- |
| `/resources` | daily resource calculation (น้ำ/อาหาร/ของใช้ ต่อ occupancy) + dashboard | FR-45..46 | views + `sop_profile` (catalog, read-only บน device) |

### 2.8 Shelter Incident Log & Referral

| Route                                       | หน้าที่                                                                                                                                                                                                                                                                                                                                                                                                      | FR                                    | Endpoint / Data action                                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `/back-office/incidents` (`/new`, `/{id}`)  | บันทึกเหตุการณ์ประจำวัน — เฉพาะ SO / SM ของศูนย์ / SA (CR-155 amend 2026-10-20) · เข้าจาก portal tile `security-incidents` (ฝ่ายรักษาความปลอดภัย)                                                                                                                                                                                                                                                            | FR-47                                 | `put`/`update shelter_incident:{ulid}` (state machine, append timeline) · `GET /api/v1/shelters/{code}/staff?capabilities=` |
| `/back-office/referrals` (`/new`, `/{id}`) | **ส่งต่อ** (CR-274) — SA, SM ของศูนย์ (ทุกประเภท), `medical_staff` (เฉพาะ `medical-emergency` — CR M5 D8/D16) · SM เห็น flag medical-emergency แต่ **medical detail = null** · `/new` การ์ด 3 ใบในหน้าเดียว กดแล้วฟอร์มแสดงด้านล่าง (D-8): "ส่งผ่านระบบส่งต่อผู้ป่วย" (`?task=hospital&dispatch_mode=m5`), "บันทึกติดตามการส่งผู้ป่วย" (`?task=hospital&dispatch_mode=tracking`), "ย้ายไปศูนย์อื่น" (`?task=transfer`) · เข้า `/new` เปล่า → เปิด `m5` เมื่อ health gate M5 = `ready` ไม่เช่นนั้นเปิด `tracking` · `medical_staff` เห็น 2 ใบแรก · ไม่มีทางเข้าสร้าง `resource` (D-1) · รายการเดียวกรองประเภท (`?referral_type=` — `medical-emergency` / `capacity`; ไม่มีตัวกรอง resource (เดิม) — D-9) และช่องทาง (`?dispatch_mode=` — แสดงใต้ประเภทส่งผู้ป่วย — D-11) ที่ BFF · ชุดที่ส่งผ่าน M5 เปิดที่ `/{id}/batch` URL เดียว (D-3) | FR-48 · CR-274 FR-1..6 | `put referral` (state `draft→sent→accepted                                                                                  | rejected→closed`) |
| `/back-office/onedata/m5` (`/new`, `/{id}`) | **redirect เท่านั้น** (CR-274 FR-6, 308) — `/m5` → `/back-office/referrals?referral_type=medical-emergency&dispatch_mode=m5` (D-11) · `/m5/new` → `/back-office/referrals/new?task=hospital&dispatch_mode=m5` · `/m5/{id}` → `/back-office/referrals/{id}/batch` · ไม่มีเมนู OneData Platform แล้ว (FR-7) | draft CR referral-m5 D17 (superseded บางส่วนโดย CR-274) | — (หน้าปลายทางใช้ `GET /api/back-office/referral`, `POST /api/back-office/referral/batch` — api-contract §2.10) |
| `/back-office/onedata/m6`                   | **บริหารทรัพยากร → สิ่งของจากคลังกลาง** (CR-274 FR-7, ชื่อตาม D-10 — เมนูถัดจาก "บริจาค"; รหัส OneData M6 เป็นข้อความรองเท่านั้น) — 5 แท็บ: คลังกลาง (คลัง + สต็อก), ค้นหาของ, ตะกร้าขอเบิก, คำขอของศูนย์ (ติดตามสถานะ / ยกเลิกใบ `pending`), **รับของ** (`?tab=receive` — ใบ donation `channel: m6` ที่รอรับ / รับแล้ว + สแกนรับ — CR-274 FR-8) · เมนูนี้ SA, SM, `warehouse_staff` เท่านั้น — ไม่รวม `supply_coordinator` / `donation_staff` (guard `requireCentralWarehouseAccess`) · health gate ไม่ `ready` = ปิดทุก action ของคลังกลาง · `/back-office/stock-donations` แสดงใบ `channel: m6` ด้วย และ `donation_staff` รับ / ปิดใบ M6 ที่นั่นได้ (decision sync 2026-12-15 แก้ D-2 / D-2a; `supply_coordinator` → BFF `403`) | draft CR central-warehouse-m6 D2, D18 · CR-274 FR-7, FR-8, FR-16 | `GET /api/back-office/integrations/status`, `/api/back-office/central-warehouse/*` (api-contract §2.11), `/api/back-office/donations?channel=m6` (+ `[query]/**`) |

### 2.9 Administration — SA, SM (ตาม scope ศูนย์)

| Route                    | หน้าที่                                                                                                                                                                                                                                                                      | FR           | Endpoint / Data action                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------- |
| `/admin/shelters`        | เปิดศูนย์: สร้าง central db + `_security` + design docs + edge fallback replica/credentials/replication                                                                                                                                                                      | FR-2..3      | `POST /api/v1/shelters`                                                                  |
| `/admin/shelters/[code]` | แก้ config ศูนย์ + **ปิดศูนย์** (เริ่มนาฬิกา retention 2 ตัว: public search 3 เดือน (CR-183) และ CouchDB 2 ปี (ตาม pdpa-consent-block-spec — [CR-194](changes/01-core/CR-194-public-person-data-retention.md)))                                                              | FR-2         | `POST /api/v1/shelters/{code}/close`                                                     |
| `/back-office/users`     | จัดการบัญชีผู้ใช้: กำหนด 10 บทบาทแบบ Compound Scoped Roles (`{code}:{role}`) ป้องกันสิทธิ์ข้ามศูนย์, ออกสิทธิ์ให้อาสาช่วยงานระบบ (Staff-Capable), และเปลี่ยนรหัสผ่าน. พื้นผิว SPA: `/back-office/users` (ล็อกตามศูนย์), `/portal/system-management/users` (SA เลือกศูนย์ได้) | FR-1, FR-34  | `POST /api/v1/users` (ห่อ `_users`)                                                      |
| `/admin/catalog`         | master ข้ามศูนย์: supply item catalog, recipe, SOP ratio profile                                                                                                                                                                                                             | FR-27, FR-44 | เขียน `catalog` db ที่ central (device pull จาก central ปกติ; edge ได้ fallback replica) |
| `/admin/api-keys`        | issue/rotate/revoke EOC API key + scope (FD-14)                                                                                                                                                                                                                              | FR-50        | central service (R4 deferred)                                                            |
| `/admin/audit`           | ดู audit trail (override, retroactive edit, export, ลบ)                                                                                                                                                                                                                      | FR-16, 33    | Mango query `audit` ที่ central                                                          |
| `/admin/consent`         | search consent / opt-out (SM ทำใน scope ศูนย์ตนได้)                                                                                                                                                                                                                          | FR-52        | update `evacuee.privacy.search_excluded`                                                 |

> **Dev เท่านั้น:** route `src/routes/api/admin/*` ใน frontend ปัจจุบัน (users/shelter/demo) เป็น
> dev-server stand-in ของ Plane B — ไม่อยู่ใน static prod build และไม่ใช่ endpoint ของระบบจริง

---

## 3. Public plane (`/public/v1` — ไม่ login, อยู่นอกสองระบบ)

ทำงานบน **MongoDB read-model** ที่ sync จาก CouchDB (ดู [couchdb-mongodb-sync.md](data/couchdb-mongodb-sync.md));
ทุก endpoint rate-limited + anti-enumeration (NFR-24) — contract เต็มดู
[public-tier-flow-spec](features/public-tier-flow-spec.html)

**Public Routes (SPA):**

- `/` — Public Landing (Hero metrics, Quick-service cards)
- `/shelters` — Public Shelter Dashboard
- `/search` — Family Search
- `/donate` — Donation & Queue Booking
- `/volunteers/jobs` — Public Job Board & 30s Fast Application (CR-104)
- `/volunteer/ticket/[token]` — Digital Volunteer Ticket QR Pass & Self Check-in Button (CR-104)
- `/volunteer/portal` — Self-Service Schedule Lookup by Phone (CR-104)

| Endpoint                                           | หน้าที่                                                                                                               | FR        | Auth                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------- |
| `POST /public/v1/occupants`                        | ค้นญาติ — คืน masked directory (`first_name`, `last_name`, `nickname`, `shelter_status` เท่านั้น); เคารพ opt-out 100% | FR-53     | — (audit ทุกครั้ง)            |
| `GET /public/v1/needs`                             | shortage รายศูนย์ (counts only, no-PII) เพื่อ direct การบริจาค                                                        | FR-32     | —                             |
| `POST /public/v1/donations`                        | donor pre-declaration + reservation                                                                                   | FR-32, 35 | reCAPTCHA v3 + Rate Limit     |
| `GET /public/v1/donations/{tracking_token}`        | ติดตามสถานะการบริจาคของตน                                                                                             | FR-35, 37 | `tracking_token`              |
| `GET /public/v1/transparency/*`                    | รายงานความโปร่งใส (aggregate) 🔒                                                                                      | FR-38     | —                             |
| `GET /public/v1/jobs`                              | รายการ Job Board เปิดรับสมัครของศูนย์ต่าง ๆ พร้อมยอดโควตากะย่อยรายวัน 2 สี `[ 🟢 รับแล้ว \| ⚪ ยังขาด ]`              | FR-43     | —                             |
| `POST /public/v1/jobs/{id}/apply`                  | ยื่นใบสมัครงานอาสาสมัครด่วน 30s (No-Auth, No-SMS OTP) → ออก `tracking_token` + Digital Ticket QR                      | FR-42     | reCAPTCHA v3 + Rate Limit     |
| `GET /public/v1/volunteer/ticket/{token}`          | ตรวจสอบสถานะการสมัคร / ตารางกะงาน / Digital Ticket QR Code / ปุ่ม Self Check-in                                       | FR-42     | `tracking_token`              |
| `POST /public/v1/volunteer/ticket/{token}/cancel`  | กดยกเลิกการสมัครล่วงหน้าด้วยตนเอง (BFF เขียน CouchDB ตาม CR-212; route ของ FastAPI ไม่มีใครเรียกแล้ว)                 | FR-42     | `tracking_token` / token ถาวร |
| `POST /public/v1/volunteer/ticket/{token}/checkin` | Self Check-in สแกนป้ายคิวอาร์โค้ดประจำศูนย์เพื่อยืนยันการมาถึงศูนย์หน้างาน                                            | FR-42     | `tracking_token`              |
| `POST /public/v1/volunteer/portal/lookup`          | ค้นหาตารางงานทั้งหมดที่เคยลงทะเบียนไว้ด้วยเบอร์โทรศัพท์ (อ่านอย่างเดียว)                                              | FR-42     | rate-limit + reCAPTCHA        |

**EOC / Open API (R4 deferred — service แยก):** `GET` aggregate API + API key per consumer
(FR-49, 51) — ไม่มี endpoint รายบุคคล, no-PII, audited; spec จะนิยามใน P-03

---

## 4. สรุป endpoint ทั้งระบบ (ทุก plane)

| Plane                      | Endpoint                                                                                                           | ใช้โดย                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| A — Sync                   | `POST/GET/DELETE /couch/_session`                                                                                  | ทุก role (login/whoami/logout) |
| A — Sync                   | replicate `shelter_{code}` ⇄ active remote · `registry` ← · `catalog` ← (central ปกติ; edge fallback เฉพาะ outage) | PouchDB background             |
| B — Service (central-only) | `POST /api/v1/mint`                                                                                                | app อัตโนมัติ (intake §1)      |
| B — Service (central-only) | `POST /api/v1/shelters` · `POST /api/v1/shelters/{code}/close`                                                     | SA (backoffice §2.9)           |
| B — Service (central-only) | `POST /api/v1/users`                                                                                               | SA                             |
| B — Service (central-only) | `POST /api/v1/exports` · `GET /api/v1/exports/{id}`                                                                | SM/SA (backoffice §2.1)        |
| C — Public                 | 5 endpoints ตาม §3                                                                                                 | DN / FAM / PUB                 |

**สิ่งที่ตั้งใจ "ไม่มี"** (ยืนยันตาม api-contract §7): REST CRUD ของ doc ปฏิบัติการทุกชนิด ·
JWT/refresh token · EOC human dashboard ในระบบหลัก · endpoint อ่านข้อมูลรายบุคคลใน public plane

## Traceability

- Endpoint จริง + plane → [api-contract.md](data/api-contract.md)
- Doc types / views → [data-model.md](data/data-model.md) §3–4 · field เต็ม → [schema.md](data/schema.md) · ER diagram → [schema-er-diagram.md](data/schema-er-diagram.md)
- สิทธิ์ราย action → [role-permission-matrix.md](prd/role-permission-matrix.md)
- FR ราย phase → [PRD index](prd/index.md) · task → [task-breakdown](task-breakdown/_index.md)
