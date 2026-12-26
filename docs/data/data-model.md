---
title: Smart Shelter — Data Model (CouchDB remote-first) v3
status: draft for review
created: 2026-06-11
updated: 2026-12-25
note: CR-270 Amendment A1 (2026-12-22, #1758) — แถว `referral_close_job` / `shelter_close_job`: ผู้เรียก route ปิดศูนย์คือ `jobs-worker` (Python) แทน `shelter-close-worker` (Node) · ไม่มี `import-worker` แล้ว; ออกแบบใหม่ทั้งหมด — ไม่สืบทอดจาก docs/data v2.0 (retired 2026-06-11); decision sync 2026-06-15 เลือก MongoDB projection สำหรับ public tier และ EOC read-model; decision sync 2026-11-24: เพิ่มแถว view `demographics_by_country_age` / `prereg_by_created` (§4) โดยไม่ต้องมี CR (บันทึก view ที่ #1502 เพิ่ม ไม่เปลี่ยน field/rule/schema_v)
---

# Smart Shelter — Data Model v3 (CouchDB remote-first)

ระบบหลักเป็น **remote-first**: app เขียนไปที่ **active endpoint** โดยตรง (central ก่อนเสมอ, edge เฉพาะ failover)
และทำ retry/failover ตามสถานะเครือข่าย. ปกติ endpoint คือ CouchDB central; Edge ใช้เฉพาะตอน WAN/central
เข้าไม่ได้. Public tier และ deferred EOC/Open API read-model อ่านจาก MongoDB projection ที่ sync จาก central.

**Decisions ที่ฝังในรุ่นนี้ (เคาะ 2026-06-11):**

| Decision             | ค่า                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medical masking      | **ไม่มี** — staff ทุก role เห็น medical เต็ม (สถานการณ์ฉุกเฉิน)                                                                                                                                                                                                                                                                                                                                                             |
| Registration minimum | `first_name` + `last_name` + `gender` (key ต้องมี; "ไม่ระบุ" → เก็บ `null` — decision sync 2026-10-09) + `phone` (กรอก "ไม่มี" ได้ → เก็บ `null`)                                                                                                                                                                                                                                                                           |
| Scale assumptions    | ≤350 shelters · ≤20,000 คน/ศูนย์ (ใหญ่สุด) · ≤50 devices/ศูนย์                                                                                                                                                                                                                                                                                                                                                              |
| Retention            | CouchDB (SoR): purge/anonymize PII ของ `evacuee`/`household`/`medical` เมื่อครบ 2 ปีหลังปิดศูนย์ (ตาม pdpa-consent-block-spec — [CR-194](../changes/01-core/CR-194-public-person-data-retention.md)); donor PII ใน `donation` ≤3 เดือน · public plane (Mongo `public_persons`): `closed_at` + `retention_months_after_close` (default 3 เดือน, CR-183) · local db บน device อายุ 1 เดือน (SOP wipe) · PSU = data controller |
| EOC / Open API       | deferred service แยก ใช้ **MongoDB projection** จาก Central CouchDB — ไม่มี operational doc type ในรุ่นนี้                                                                                                                                                                                                                                                                                                                  |
| Public tier          | ทำงานบน **MongoDB projection** ที่ sync จาก central — ดู [couchdb-mongodb-sync](./couchdb-mongodb-sync.md) · [public-tier-flow-spec](../features/public-tier-flow-spec.html)                                                                                                                                                                                                                                                |

---

## 1. Topology — central-first + LAN fallback

```
                      normal path
device app  ⇄ WAN ⇄  central (CouchDB)
    │                    ⇅
    │ fallback only      │ edge fallback replica / backlog
    └────── LAN ─────⇄ edge server (CouchDB @ศูนย์)
```

- app ใช้ **remote-first write** ไปที่ active endpoint โดยตรง; UI แสดงสถานะส่งข้อมูล/ลองใหม่ตามผลลัพธ์จาก endpoint
- active endpoint ของ device มีได้ **เป้าหมายเดียวต่อเวลา**:
  1. **Central CouchDB** เมื่อ reachable (โหมดปกติ)
  2. **Edge CouchDB บน LAN** เฉพาะเมื่อ WAN/central เข้าไม่ได้
  3. **ไม่มี local-only write queue ในรุ่นนี้**: ถ้าเข้าไม่ได้ทั้ง central/edge ให้ mutation fail พร้อมสถานะ reconnect/retry
- ห้ามยิง write path พร้อมกันไปทั้ง central และ edge; ตอนสลับเป้าหมายต้องปิด traffic ไป endpoint เดิมก่อน
- Edge เป็น **LAN continuity/fallback replica** ไม่ใช่ normal client hub; เมื่อ WAN กลับมา edge จะ sync backlog กลับ central ด้วย checkpoint ของ replicator

| DB                        | central                                           | edge (fallback replica)                        | device                                                    | Normal active endpoint                                                                                                                                                                               | Edge fallback / server replication                                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shelter_{shelter_code}`  | ✓ (ทุกศูนย์)                                      | ✓ (เฉพาะศูนย์ตน)                               | no disconnected read cache (status-only when unreachable) | app write/read ผ่าน central (live+retry)                                                                                                                                                             | app failover read/write ผ่าน edge เฉพาะ outage · edge ⇄ central sync backlog                                                                                                                                                                   |
| `registry`                | ✓ master                                          | ✓ replica                                      | no disconnected read cache (status-only when unreachable) | app read จาก central (pull/read-through)                                                                                                                                                             | central → edge; app read จาก edge เฉพาะ outage                                                                                                                                                                                                 |
| `shelter_import_audit`    | ✓ private                                         | —                                              | no browser access                                         | server-side `adminRaw` + SA-only BFF                                                                                                                                                                 | —                                                                                                                                                                                                                                              |
| `audit_log`               | ✓ เท่านั้น                                        | —                                              | no browser access                                         | server-side BFF เท่านั้น · audit ที่ไม่ผูกศูนย์ (schema.md §11)                                                                                                                                      |                                                                                                                                                                                                                                                |
| `catalog`                 | ✓ master                                          | ✓ replica                                      | no disconnected read cache (status-only when unreachable) | app read จาก central (pull/read-through)                                                                                                                                                             | central → edge; app read จาก edge เฉพาะ outage                                                                                                                                                                                                 |
| `_users`                  | ✓ master                                          | ✓ **filtered replica** (เฉพาะ user ของศูนย์ตน) | —                                                         | central `_session`                                                                                                                                                                                   | central → edge ผ่าน DB `edge_users_<code>` (service `edge-users-copy` ของ central เลือกศูนย์จาก `edge_shelters` มี `{id}` หรือ role `shelter:{id}` — CR-171/CR-247; append-only จึงส่งการถอดสิทธิ์/soft delete ตามไปด้วย) เพื่อ fallback login |
| `central_ops`             | ✓ เท่านั้น                                        | —                                              | —                                                         | central-only service/read model & cross-tenant store                                                                                                                                                 | — (search_audit, export_job, `counter:shelter`, `referral`, `referral_close_job`, `referral_close_lock` — CR-168, `shelter_close_job`, `shelter_close_lock` — CR-243)                                                                          |
| `printing_devices`        | ✓ เท่านั้น                                        | —                                              | no browser access                                         | server-side เท่านั้น ด้วย service user `printing_service` (เครื่องพิมพ์ `print_device`, registry `printing_db`, `print_housekeeping`) — [CR-222](../changes/14-kiosk/CR-222-station-print-server.md) | — (ไม่ replicate, worker ไม่ sync เข้า MongoDB)                                                                                                                                                                                                |
| `printing_{shelter_code}` | ✓ เท่านั้น (สร้างตอนเพิ่มเครื่องพิมพ์แรกของศูนย์) | —                                              | no disconnected read cache                                | คิวงานพิมพ์ `print_job` ของศูนย์: staff สร้างงานด้วย cookie ตัวเองผ่าน BFF (VDU บังคับ) · Pi / housekeeping ผ่าน BFF ด้วย `printing_service` — CR-222                                                | — (ไม่ replicate, worker ไม่ sync เข้า MongoDB · WAN ล่ม = พิมพ์ผ่านเครื่องพิมพ์ไม่ได้ ใช้พรีวิว PDF แทน)                                                                                                                                      |

- 1 ศูนย์ = 1 db → ปิดศูนย์ = หยุด replication + purge ทั้ง db ที่ central, ล้าง edge server ทั้งเครื่อง
- **ปิดศูนย์ (`closed` หรือ `cancelled`) — งานพิมพ์ ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md) O-11):** ทำทันทีไม่รอ DB ว่าง ตามลำดับ
  (1) ตั้งเครื่องพิมพ์ทุกเครื่องของศูนย์เป็น `inactive` (งาน `pending` / `printing` → `failed (printer_inactive)`) → (2) ลบ DB `printing_{shelter_code}`
  → (3) ลบ `printing_db:{SHELTER_CODE}` ออกจาก `printing_devices` · รันซ้ำได้ · ระหว่างยังไม่มี flow ปิดศูนย์ในระบบ ops รัน
  `frontend/scripts/close-shelter-printing.ts <CODE>` (dry-run เป็นค่าเริ่มต้น, `--confirm` เพื่อทำจริง) — schema.md §10.5
- ศูนย์ 20,000 คน: traffic ปกติวิ่งกับ **central**; ถ้า WAN/central ล่มระหว่าง onboarding จึง failover ไป
  **LAN กับ edge fallback** — ใช้ retry/backoff ที่ระดับ client และจัด batch ที่ระดับ edge⇄central replicator
- edge→central ตอน WAN กลับมาหลังขาดนาน: backlog จากช่วง LAN fallback ไหลเป็น batch อัตโนมัติ (checkpoint ของ
  replicator) — ไม่ต้องมี logic พิเศษ

## 2. Conventions

- ทุก doc มี: `type`, `schema_v` (int), `created_at`/`updated_at` (ISO-8601 UTC), `created_by` (user id), `shelter_code`
- `_id = "{type}:{ulid}"` — client สร้าง ULID ตอน offline ได้ทันที **ULID คือ idempotency key ในตัว**:
  retry เขียน doc เดิม → 409 → ถือว่าสำเร็จ ไม่เกิด record ซ้ำ
- ห้ามใช้ CouchDB-generated id; ห้าม sequence กลางตอน offline — ข้อยกเว้นเดียวคือ `shelter.code`
  ที่ mint จาก central counter (`central_ops:counter:shelter`) ตอน provisioning ศูนย์ (central-only,
  ต้องมี WAN — ไม่ใช่ offline write); operational doc ทุกตัวยังใช้ ULID เท่านั้น
- enum เก็บเป็น string ตายตัว (ภาษาอังกฤษ lower_snake) — label ภาษาไทยอยู่ฝั่ง UI

## 3. Doc types — `shelter_{shelter_code}`

> ระดับ field เต็มทุก type (required/enum/default/index) อยู่ที่ **[schema.md](./schema.md)** — หัวข้อนี้คือภาพรวม + ตัวอย่าง

### 3.1 People (baseline FR-4..13)

| type        | mutability                      | สาระ                                                                     |
| ----------- | ------------------------------- | ------------------------------------------------------------------------ |
| `evacuee`   | mutable (LWW)                   | ตัวตน + สถานะการพักปัจจุบัน                                              |
| `medical`   | mutable (LWW), **purge แยกได้** | ข้อมูล screening/แพทย์ของ evacuee — แยก doc เพื่อ purge ก่อนตามวงจร PDPA |
| `household` | mutable (LWW)                   | ครัวเรือน — สมาชิกอ้าง evacuee id                                        |
| `movement`  | **append-only**                 | event เข้า/ออก/ย้าย — ห้ามแก้ ห้ามลบ                                     |
| `screening` | **append-only**                 | event คัดกรองแต่ละครั้ง (ผลสรุปล่าสุดดูผ่าน view)                        |

```js
// evacuee:{ulid}
{
  type: "evacuee", schema_v: 2,
  // ---- minimum (บังคับแค่นี้ — เคาะ 2026-06-11) ----
  first_name: "สมชาย", last_name: "ใจดี", gender: "male|female|other" | null,  // null = ไม่ระบุ (default ฟอร์ม; 'other' = legacy อ่าน/preserve เท่านั้น)
  phone: "0812345678" | null,         // required ใน UI — ผู้ลงทะเบียนกด/กรอก "ไม่มี" → เก็บ null
                                      // ใช้ค้นใน FAM search (เบอร์เต็มเท่านั้น) — ไม่ส่งกลับใน public response
  country: "THAILAND",                // ประเทศต้นทาง (เพิ่มใน v2 — CR-007)
  // ---- optional เติมทีหลัง ----
  nickname, birth_year,
  person_id: { cardType: "national_id|passport|pink_card|other", number }, // เอกสารแสดงตน (v2 — CR-028)
  religion,
  special_needs: ["elderly","disabled","pregnant","infant", ...],
  emergency_contact: { name, phone, relation },
  household_id,                       // -> household:{ulid}
  current_stay: { status: "registered|checked_in|checked_out|transferred",
                  zone, since },      // denormalized เพื่อ UI; ความจริงอยู่ที่ movement events
  privacy: { search_excluded: false },// FAM opt-out (default ค้นเจอ)
  registered_via: "app|import|paper"
}

// movement:{ulid}  (append-only)
{ type: "movement", evacuee_id, action: "check_in|check_out|transfer_out|transfer_in",
  zone, destination, reason, occurred_at, recorded_by }

// medical:{ulid}   (1 doc / evacuee — _id เก็บใน evacuee ไม่ได้ ใช้ index หา)
{ type: "medical", evacuee_id, blood_group, conditions: [], medications: [],
  allergies: [], notes, track: "normal|fast_track" }
```

`current_stay` ขัดกับ movement ได้ตอน conflict — กติกา: **movement events ชนะเสมอ**, มี repair job
ฝั่ง central เทียบ view กับ snapshot แล้วแก้ snapshot

### 3.2 Operations (R2–R3)

| type                                         | mutability             | สาระ                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stock_ledger`                               | **append-only**        | รับ/จ่าย/ปรับ stock ราย item (+qty/−qty เป็น `qty_str`) — balance = **client** Decimal sum (CR-038; ไม่พึ่ง `_sum` ของ float)                                                                                                                                                                                                                                                                |
| `stock_transfer`                             | state machine          | โอนของข้ามศูนย์: `requested→shipped→received` (เขียนฝั่งต้นทาง replicate ผ่าน central)                                                                                                                                                                                                                                                                                                       |
| `donation`                                   | state machine          | pre-declaration จาก public tier หรือบันทึกหน้างาน: `declared→received→expired`                                                                                                                                                                                                                                                                                                               |
| `donation_campaign`                          | mutable (LWW)          | ความต้องการของศูนย์ (needs ที่ public เห็นเป็น aggregate)                                                                                                                                                                                                                                                                                                                                    |
| `meal_plan`                                  | mutable (LWW)          | แผนมื้ออาหารรายวัน — อ้าง `recipe` + ปริมาณ (กล่อง/หม้อ) ต่อมื้อ                                                                                                                                                                                                                                                                                                                             |
| `kitchen_requisition`                        | **append-only**        | เบิกวัตถุดิบ — สร้าง `stock_ledger` คู่กัน (qty ติดลบ)                                                                                                                                                                                                                                                                                                                                       |
| `meal_service`                               | **append-only**        | บันทึกแจกอาหารจริงต่อมื้อ                                                                                                                                                                                                                                                                                                                                                                    |
| `volunteer`                                  | mutable (LWW)          | อาสาสมัคร (คนละ doc กับ `_users` — อาสาไม่มี login ก็ได้; มี tracking_token ออก Digital Ticket; รหัสอาสา `V-{NNN}`, เช็คอิน/ยืนยันตัวตน, ศูนย์ปัจจุบัน — v2 CR-041 + CR-094)                                                                                                                                                                                                                 |
| `job`                                        | state machine          | งานประกาศรับสมัครอาสาประจำศูนย์ (`operational` \| `staff-capable`, โควตา 3 สี `confirmed`/`dispatched`/`remaining`, template กะ, `draft`/`paused`/ด่วนพิเศษ) — v2 CR-041 + CR-094, job CRUD อยู่ใน back-office                                                                                                                                                                               |
| `job_application`                            | state machine          | ใบสมัครงานอาสา (`pending_review→confirmed                                                                                                                                                                                                                                                                                                                                                    | rejected                                                                                                             | cancelled`, tracking_token) — v2 CR-041 + CR-094 |
| `shift_assignment`                           | mutable (LWW)          | ตารางเวร + duty_window + เช็คอิน/เช็คเอาต์หน้างาน (QR หรือ manual override) + dispatch — v3 CR-094, บังคับ Time-Bound Write Access ที่ CouchDB (role grant ตามกะ)                                                                                                                                                                                                                            |
| `volunteer_transfer`                         | state machine          | คำขอโอนย้ายอาสาข้ามศูนย์ (`pending→accepted                                                                                                                                                                                                                                                                                                                                                  | rejected`) — doc ใหม่ CR-094 §3.5, accepted แล้วอัปเดต `volunteer.current_shelter_code`                              |
| `shelter_incident`                           | state machine (ห้ามลบ) | บันทึกเหตุการณ์ประจำวันในศูนย์ — staff ทุกคนเปิดได้ · timeline append-only · แทน `shelter_report` — [CR-155](../changes/08-E-reports/CR-155-shelter-incident-log.md)                                                                                                                                                                                                                         |
| `referral`                                   | state machine          | ส่งต่อหน่วยงานนอก/ข้ามศูนย์: `draft→sent→accepted                                                                                                                                                                                                                                                                                                                                            | rejected→closed`, `draft→closed`(CR-048),`sent→closed`ถอนคำขอ (CR-167) (จัดเก็บที่`central_ops` — ดู schema.md §5.4) |
| `referral_close_job` / `referral_close_lock` | job + lock             | ปิด referral ทั้งศูนย์ด้วย worker (CR-168): job doc เดียว + cursor, lock ต่อศูนย์ — `schema.md` §5.4.1–5.4.2 · ประมวลผลโดย service `referral-worker` (Node, image เดียวกับ frontend) แยกจาก Python `sync-worker` และ `jobs-worker` · ไม่ใช้ Redis · Python projection ไม่ consume doc type นี้                                                                                               |
| `shelter_close_job` / `shelter_close_lock`   | job + lock             | ปิดศูนย์ด้วย durable job (CR-243): job doc เดียว + cursor + lease, lock ต่อศูนย์ (CAS) — `schema.md` §5.4.3–5.4.4 · อยู่ใน `central_ops` ไม่ใช่ `shelter_{code}` · view `jobs_claimable` (`_design/shelter_close`) · ประมวลผลทีละ chunk ผ่าน `/api/internal/shelter-close/worker/next` ที่ service `jobs-worker` (Python, job `shelter-close` — CR-270 phase 5) เรียก · ไม่ใช้ Redis · Python projection ไม่ consume doc type นี้ |
| `audit`                                      | **append-only**        | การกระทำสำคัญ (override duplicate-hint, แก้ retroactive, export, ลบ) และการแก้ไขข้อมูลศูนย์ / ผู้ใช้ / ผู้พัก / ข้อมูลแพทย์ · ผูกศูนย์ → `shelter_{code}` · ไม่ผูกศูนย์ → DB `audit_log` (schema.md §2.12, §11, #1693)                                                                                                                                                                       |

State machine บน CouchDB = เขียน doc ใหม่ทั้ง doc พร้อม `status` ใหม่ (LWW) — ตัว transition ที่ขัดกัน
ตอน sync ใช้กติกา **forward-only**: สถานะที่"ไปข้างหน้า"กว่าชนะ (received > shipped > requested)

### 3.3 `registry` / `catalog` (central-managed, อ่านอย่างเดียวบน device; edge เป็น fallback replica)

```js
// registry:  shelter:{ulid}
{ type: "shelter",
  code: "SH001",                          // sys — unique, immutable; mint จาก central counter
                                          // (central_ops:counter:shelter) ตอน provisioning;
                                          // เป็นชื่อ db shelter_{code} + อ้างข้ามศูนย์ทุกที่ (shelter_code)
                                          // pattern ^SH\d{3,}$: 1–999 pad 3 หลัก, ≥1000 กว้างตามจริง (SH1000)
  site_kind: "evacuation_center",         // req — code ของ master_data:site_kind (global-only; CR-198)
                                          // seed: evacuation_center (default) | host_house; SA เพิ่มได้
                                          // ต้อง active ตอนเขียน; doc ไม่มี field → evacuation_center
  name, status: "open|closed", capacity,
  zones: [{ code, name, capacity }],
  area_m2: 1200,                          // opt — พื้นที่ปิดรวม m² (Sphere ≥3.5 m²/คน)
  facilities: {                           // opt — นับจริง ใช้คำนวณ Sphere ratio vs occupancy
    toilets_female: 10, toilets_male: 10, toilets_accessible: 2,
    showers: 8, water_points: 3, handwashing_stations: 6
  },
  location, contact, opened_at, closed_at }
// registry:  config:app
{ type: "config", public_otp_required: false, duplicate_hint_threshold: 0.8, ... }

// catalog:   item:{ulid}
{ type: "supply_item", name, category, unit, reorder_level }
// catalog:   sop_profile:{ulid}
{ type: "sop_profile", name, ratios: { water_l_per_person_day: 3, ... } }
// catalog:   recipe:{ulid}   — สูตรต่อ 1 หน่วยเสิร์ฟ (กล่อง) ใช้ทั้งคำนวณแผนและประมาณการจาก stock
{ type: "recipe", name: "ข้าวไข่เจียว", serving_unit: "box",
  ingredients: [ { item_id: "item:01H...", quantity: "0.15", uom: "kg" }, ... ],
  tags: ["halal", "soft_food"] }
```

## 4. Read models = CouchDB views (ไม่เก็บ aggregate เป็น doc)

| View (design doc `_design/app`)                                                                                                                                                                                                                   | ใช้ทำ                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `occupancy` — map movement → reduce `_count` ตาม status                                                                                                                                                                                           | dashboard FR-14, occupancy guard FR-12                                                       |
| `occupancy_by_zone` — map evacuee ที่มี `current_stay.zone` → key `[zone, status]` reduce `_count` (CR-226, manifest v8)                                                                                                                          | dashboard กราฟความเต็มรายโซน (นับ Present ต่อโซน)                                            |
| `demographics_by_country_age` — map evacuee ที่อยู่ในศูนย์ (`active` / `room_confirmed`) → key `[country, birth_year]` reduce `_count` (#1502, manifest v9; decision sync 2026-11-24 — ไม่ต้องมี CR)                                              | หน้าภาพรวมระบบ: อายุ × สัญชาติ (แทน `_find` ทั้งศูนย์)                                       |
| `prereg_by_created` — map evacuee ลงทะเบียนล่วงหน้า (`current_stay.status = pre_registered` หรือ `registered_via` ∈ web/kiosk/backoffice/import) → key `created_at` reduce `_count` (#1502, manifest v9; decision sync 2026-11-24 — ไม่ต้องมี CR) | หน้าภาพรวมระบบ: แบ่งหน้ารายการลงทะเบียนล่วงหน้าที่ DB (descending + limit, total จาก reduce) |
| `stock_balance` — **client** Decimal sum ของ `stock_ledger.qty` (`qty_str`) ต่อ item (CR-038; อย่าพึ่ง `_sum` ของ float)                                                                                                                          | stock dashboard, reorder alert                                                               |
| `latest_screening` — map screening by (evacuee, ts)                                                                                                                                                                                               | ผลคัดกรองล่าสุด                                                                              |
| `meals_served` — reduce `_sum` ต่อวัน/มื้อ                                                                                                                                                                                                        | kitchen dashboard                                                                            |
| `needs_open` — donation_campaign − donation(declared+received)                                                                                                                                                                                    | GET /public/v1/needs                                                                         |

**Producible boxes (FR-39 ส่วนขยาย — "stock ทำได้กี่กล่อง"):** คำนวณฝั่ง client ด้วย Decimal ไม่ใช่ view
(ต้อง join ข้าม db) — `producible(recipe) = min( stock_balance[item] / qty_per_box[item] )`
ต่อทุก ingredient ของ recipe; UI หน้า meal plan แสดงต่อเมนูว่า stock ปัจจุบันทำได้สูงสุดกี่กล่อง
เทียบกับจำนวนที่แผนต้องการ (occupancy × ratio) — ขาดเท่าไรส่งเข้า requisition/จัดหา

Mango indexes: `evacuee(last_name, first_name)`, `evacuee(phone)`,
`movement(evacuee_id, occurred_at)`, `donation(status)`, `medical(evacuee_id)` — สร้างผ่าน
design doc เดียวกัน deploy พร้อม db provisioning

## 5. Conflict policy

| กลุ่ม                                        | นโยบาย                                                                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| append-only (movement, ledger, screening, …) | ไม่มี conflict — `_id` ULID ไม่ชนกัน ห้าม update                                                                                                          |
| mutable (evacuee, household, …)              | LWW ด้วย `updated_at`; CouchDB เลือก winner เองแล้ว repair job ฝั่ง central ตรวจ `_conflicts` ทุกชม. → เก็บ revision แพ้ลง `audit` แล้วลบ conflict branch |
| state machine (donation, transfer, referral) | forward-only: สถานะปลายทางไกลกว่าชนะ                                                                                                                      |
| `current_stay` snapshot                      | movement view ชนะ — repair job sync snapshot                                                                                                              |

## 6. Security & validation

- Auth = CouchDB `_session` cookie — app login กับ **central** ก่อนเสมอ (ผ่าน proxy `/couch`);
  ถ้า WAN/central เข้าไม่ได้จึง login กับ **edge fallback** ของศูนย์ตน เพราะ `_users` ถูก
  filtered-replicate ลง edge (เฉพาะ user ที่ `edge_shelters` มี `{id}` หรือมี role `shelter:{id}` นั้น — §1) → login ได้แม้ WAN ขาด; ไม่มี JWT layer
- role ที่มาจาก grant มีวันหมด (`role_grants`): ปกติ worker ที่ central ถอนแล้วไหลลง edge · central ติดต่อไม่ได้ต่อเนื่อง ≥ 15 นาที
  service `edge-grant-sweep` บน edge ถอน grant ที่หมดอายุของศูนย์ตัวเองแทน แล้วลบ revision ของตัวเองเมื่อ revision ของ central มาถึง ([CR-242](../changes/01-core/CR-242-edge-role-grant-expiry.md))
- central และ edge ออก `_session` cookie แยกกันตาม origin/remote; session ของ edge ใช้ได้แค่
  เรียก edge fallback endpoint เท่านั้น และ **ไม่** grant สิทธิ์เรียก `/api/v1/*` หรือ service API ของ central
- เมื่อ central กลับมา app ต้อง validate/login central session แล้วสลับ active endpoint กลับ central;
  ระหว่างสลับยังคงกติกา active endpoint เดียว
- สร้าง/แก้ user ทำที่ central เท่านั้น (ผ่าน `/api/v1/users`) — เปลี่ยนรหัสผ่านต้องมี WAN ถึง central
- `_users` doc: `roles: ["system_admin"]` หรือ `["shelter:{id}", "registration_staff", "kitchen_staff", ...]`
  (1 user 1 shelter — role `shelter:{id}` ตัวเดียวเสมอ; `shelter_manager` ครอบสิทธิ์ REG/KS/WS);
  `affiliation_tags: ["volunteer"]` เป็น metadata เท่านั้น ไม่ให้สิทธิ์และไม่เปลี่ยน shelter scope
- `shelter_{shelter_code}._security.members.roles = ["shelter:{id}"]` + admins = `system_admin` —
  ตั้งเหมือนกันทั้ง central และ edge (provisioning จัดให้)
- `registry` และ `catalog` `_security.members.roles`: รวม flat roles เดิม (`shelter_manager`, `registration_staff`,
  `kitchen_staff`, `warehouse_staff`) ∪ `shelter:{code}` ของทุกศูนย์ใน registry (CR-164) เพื่อให้ผู้ใช้ทุก capability
  ที่มี scope ศูนย์อ่าน DB กลางได้; admins = `system_admin`; การเขียน `registry` จำกัดเฉพาะ `system_admin` เท่านั้น
  และ `catalog` ควบคุมด้วย `validate_doc_update`
- `validate_doc_update` ต่อ shelter db บังคับ: type whitelist, append-only types ปฏิเสธ update/delete,
  ตาราง role→type ที่เขียนได้ (ตาม role-permission-matrix; public/API redaction ทำใน service layer) —
  design docs ชุดเดียว deploy ทั้ง central และ edge เพราะ edge อาจรับ write ตอน LAN fallback
- **Station print server ([CR-222](../changes/14-kiosk/CR-222-station-print-server.md), schema.md §10.5):**
  - `printing_devices._security`: admins / members `names = ["printing_service"]` — browser และ staff อ่าน/เขียนไม่ได้
  - `printing_{shelter_code}._security`: admins `names = ["printing_service"]` · members `names = ["printing_service"]`,
    `roles = ["shelter:{CODE}", "system_admin"]` + VDU `_design/print_access` — staff สร้างงาน `pending` ได้อย่างเดียว ตาม role ของ `source`
    (`walk_in` / `evacuee_qr` → `{CODE}:registration_staff` | `{CODE}:shelter_manager` · `test` → `{CODE}:shelter_manager` · หรือ `system_admin`);
    `printing_service` เปลี่ยนสถานะตาม state machine และลบได้เฉพาะงาน terminal
  - service user `printing_service`: CouchDB user ไม่มี role, เป็น DB admin เฉพาะสอง DB นี้ · env ฝั่ง server `COUCHDB_PRINTING_SERVICE_URL` ·
    ไม่ตั้ง env นอก dev → route ของ printer ตอบ `503` (ห้าม fallback ไป server admin) · server admin ใช้เฉพาะตอน provision / ลบ DB
  - Pi ไม่มี CouchDB user — ยืนยันตัวกับ BFF ด้วย device secret (`x-device-id` + `x-device-secret`, เก็บแค่ SHA-256 hash ใน `print_device`)
  - ข้อจำกัดที่ยอมรับ: staff ที่มี `shelter:{CODE}` อ่านงานทุกงานของศูนย์ (รวมรูป label ระหว่างงานยังไม่จบ) ผ่าน `/couch` ได้ — ระดับเดียวกับ `shelter_{code}`
- edge server = เครื่องของโครงการ อยู่ในศูนย์: disk encryption + อยู่ในวงจร wipe ตอนปิดศูนย์
- device ไม่เก็บ `_users`; disconnected policy เป็น status-only จึงไม่ใช้ read-only local cache เมื่อไม่มี endpoint ให้เชื่อมต่อ

## 7. Retention (PDPA — PSU เป็น data controller)

**CouchDB (SoR)** — นาฬิกานับจาก `shelter.closed_at`; ข้อมูลส่วนบุคคลจากการลงทะเบียน (`evacuee`, `household`, `medical`) เก็บ 2 ปี (ตาม pdpa-consent-block-spec — [CR-194](../changes/01-core/CR-194-public-person-data-retention.md)); donor PII ใน `donation` ไม่อยู่ใน consent block จึงคง 3 เดือน:

| ข้อมูล                                                                                                            | นโยบาย                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `medical`                                                                                                         | purge ทันทีที่ครบ 2 ปีหลัง `shelter.closed_at` (ลำดับแรก)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `evacuee`, `household`                                                                                            | แทนที่ด้วย tombstone ไร้ PII (`{type, anonymized: true}`) เมื่อครบ 2 ปีหลังปิดศูนย์                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `movement`, `screening`, ledger, audit                                                                            | เก็บต่อได้ (อ้างถึงแค่ ULID — ไร้ PII หลัง tombstone) จนจบโครงการ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| donor PII ใน `donation`                                                                                           | ลบ `donor.name`/`phone`/`line_id`/`email` และ `logistics.vehicle_plate` ภายใน 3 เดือนหลังปิดศูนย์ (เหลือ `phone_hash` + ยอด) · **สถานะจริง (2026-10-29):** ยังไม่มีงานลบอัตโนมัติฝั่ง CouchDB — worker ลบเฉพาะ buffer ใน Mongo (`DonationBuffer`) และ projection สาธารณะ; PII ใน CouchDB `donation` ยังอยู่จนกว่าจะมีงานลบ                                                                                                                                                                                                                                         |
| local disconnected cache                                                                                          | ไม่ใช้ใน policy นี้ (status-only เมื่อไม่มี endpoint)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| edge server                                                                                                       | wipe ทั้งเครื่อง (db + `_users` replica) เป็นขั้นตอนปิดศูนย์ — ก่อนนาฬิกา 2 ปีเริ่มนับที่ central                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `print_job` + รูป label (`printing_{shelter_code}`, [CR-222](../changes/14-kiosk/CR-222-station-print-server.md)) | **ไม่ใช้นาฬิกาปิดศูนย์:** รูป label (ชื่อ-นามสกุล, โซน, checklist, QR) ถูกเอาออกใน write เดียวกับที่งานไปสถานะ terminal (≤ 120 วิ + lease) · revision เก่าที่ยังมีรูปหายเมื่อ `_compact` รอบถัดไป (≤ ~1 ชม.) · doc ที่ไม่มีรูปลบเมื่อ `finished_at` เก่ากว่า **7 วัน** — housekeeping ทุกชั่วโมงลบด้วย `printing_service` ผ่าน `_bulk_docs` (`_deleted: true`, ทีละ ≤ 100 doc, ≤ 50 รอบต่อครั้ง) แล้ว `_compact` เสมอ (แม้ไม่มีอะไรถูกลบ) · ไม่ใช้ `_purge` เพราะ CouchDB 3.5 ต้องใช้ server admin — tombstone เหลือแค่ `_id` / `_rev` · ปิดศูนย์ → ลบทั้ง DB (§1) |
| `print_device` (`printing_devices`)                                                                               | ไม่มีข้อมูลบุคคล · ลบเมื่อลบเครื่องใน back-office · ปิดศูนย์ตั้ง `inactive` แต่ไม่ลบ doc · `_compact` ทุกชั่วโมงเพื่อทิ้ง revision ของ heartbeat                                                                                                                                                                                                                                                                                                                                                                                                                   |

**Public plane (MongoDB projection) ของศูนย์ปิด** ([CR-183](../changes/11-famsearch/CR-183-closed-shelter-search-retention.md)) —
นาฬิกา retention = `shelter.closed_at` (server stamp ตอนเปลี่ยนเป็น `closed`, schema §3.1) +
`config:app.retention_months_after_close` เดือน (default `3`):

| Collection                                            | เมื่อศูนย์เปลี่ยนเป็น `closed`                                                                       | เมื่อ `now ≥ closed_at + retention_months_after_close`                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `public_shelters`                                     | คงแถวไว้ `status = closed` ([ADR-0002](../adr/0002-partner-integration-architecture.md) Soft Delete) | คงแถวไว้ — retention ห้ามลบเพราะศูนย์ปิด                                          |
| `public_persons`                                      | คงไว้ — ยังค้นเจอใน public search พร้อม `shelter_status = closed`                                    | ลบทีละ doc พร้อม `_retention_audit` (`trigger: "scheduled"`, verify + idempotent) |
| `public_needs`, `shelter_stocks`, `shelter_occupants` | ลบทันที (ข้อมูล operational ปัจจุบัน)                                                                | —                                                                                 |

- `closed_at = null` บนศูนย์ `closed` → retention **ไม่ลบ** `public_persons` และ log warning (CR-183 D-5 —
  ความเสี่ยงที่ยอมรับ: PII คงบน public plane เกินระยะ public plane ของ CR-183 จนกว่าจะแก้ข้อมูล; ศูนย์ legacy backfill ด้วย
  `pnpm migrate:shelter-closed-at`)
- เปิดศูนย์ใหม่ (`closed` → สถานะอื่น) → `closed_at = null` (นาฬิกาหยุด); ปิดใหม่ = นับใหม่
- กฎนี้ครอบเฉพาะ Mongo projection — purge/anonymize ฝั่ง CouchDB ตามตารางด้านบนยังเป็นงาน T-43

Purge จริงบน CouchDB ใช้ `_purge` ที่ central + บังคับ client ที่มี cache เก่าทำ refresh/resync ใหม่
(replication checkpoint อาจถูก invalidate หลัง purge — ตั้งใจ)

> **เผื่อ EOC (deferred):** `_purge` ไม่โผล่ใน `_changes` feed — ETL/MongoDB projection
> จะไม่เห็นการลบ ดังนั้น retention job ต้องลบข้อมูลฝั่ง MongoDB projection แยกเองเป็นขั้นตอน
> เดียวกับ purge เสมอ

## 8. Tooling

- **Seed script** (แทน e2e `mock-api.js` เดิม): สคริปต์ feed sample docs ทุก type ลง CouchDB docker —
  ใช้ทั้ง dev และ Playwright e2e ชี้ CouchDB จริง
- Provisioning script: mint `shelter.code` จาก central counter (`central_ops:counter:shelter` —
  read-modify-write `value+1`, ชน `_rev` → retry) → สร้าง `shelter_{shelter_code}` + `_security` +
  design docs ที่ central, ติดตั้ง edge fallback replica (db เดียวกัน + filtered `_users` replication +
  replication docs edge⇄central สำหรับ fallback/backlog) (ดู api-contract §3)
- Edge server image: docker compose ชุดเดียว (CouchDB + proxy) — เครื่องศูนย์ boot แล้วใส่
  `shelter_code` + central URL + credentials ก็เป็น LAN fallback; ไม่ใช่ normal client hub
