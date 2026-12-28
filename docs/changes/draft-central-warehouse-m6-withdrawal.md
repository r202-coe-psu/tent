---
id: draft
title: คลังกลาง (M6) — หน้าดูคลัง/ขอเบิก/ติดตามสถานะ และรับของเข้าศูนย์ผ่าน donation channel `m6`
status: proposed
date: 2026-11-10
updated: 2026-12-11
requested_by: project owner
decided_by: project owner (approve แผน 2026-11-12 · เลข CR ออกหลังทดสอบ)
layer: stable # เพิ่ม outbound integration plane (ใช้ร่วมกับ draft-referral-m5-hospital-integration) + worker สร้าง donation จากระบบภายนอก — ต้อง review ก่อน
affects:
  - docs/data/schema.md §2.3 (donation — enum `channel` เพิ่ม `m6`, field ใหม่ `external`, `received_summary.nothing_received` (D20), ข้อยกเว้น `expires_at` / `tracking_token_hash` / `phone_hash` / `_id`)
  - schema_v donation 11 → 12 (additive)
  - docs/data/schema.md §9 (Mongo collection ใหม่ `m6_withdrawals`, `m6_confirm_outbox`, `m6_outbound_logs` — §9.11–9.13)
  - docs/data/api-contract.md (BFF `/api/back-office/central-warehouse/*` §2.11, `/api/back-office/integrations/status` §2.10; FastAPI `/v1/integrations/m6/*` §5.4; donation reject / redirect / receive / close ของใบ `m6` — D19, D20)
  - docs/prd/role-permission-matrix.md (สิทธิ์ดูคลังกลาง / ขอเบิก / ยกเลิก)
  - docs/sitemap.md (หน้าใหม่ `/back-office/onedata/m6` — D18)
  - docs/adr/0003-outbound-integration-plane.md (outbound plane ร่วมกับ M5 — แทนการแก้ ADR-0002)
  - docs/task-breakdown/04-donation.md (T-16 DoD — donation channel `m6`, D19, D20)
  - packages/tent-model (Beanie `M6Withdrawal`, `M6ConfirmOutbox`, `M6OutboundLog`)
  - backend/apiapp/modules/integrations_m6 (ใหม่) + integrations status (ร่วมกับ M5 — route อยู่ใน `integrations_m5/router.py`)
  - worker/src/worker/inbound/m6_withdrawals.py (loop ใหม่ `m6_withdrawals` → donation, donation received → `m6_confirm_outbox`, tick `/v1/integrations/m6/sync`) + `worker/src/worker/inbound/donations.py` (stamp `schema_v` 12)
  - worker/src/worker/quota/expiry.py (ไม่ expire donation channel `m6`)
  - worker/src/worker/projectors/donation.py (ไม่ project donation channel `m6` — D4)
  - worker config (`M6_SYNC_INTERVAL_S`) + backend env `M6_BASE_URL` / `M6_CLIENT_ID` / `M6_CLIENT_SECRET`
  - frontend/src/lib/features/central-warehouse (feature ใหม่) + frontend/src/lib/features/integrations (health gate ร่วม M5/M6) + frontend/src/lib/features/donations (reader/UI รองรับ channel `m6`, `domain/m6.ts`)
  - frontend/src/lib/server/donation-intake.ts + frontend/src/routes/api/back-office/donations/[query]/{+server,reject,redirect,close} (D19 `M6_NOT_REFUSABLE`, D20 ปิดใบไม่ได้รับของ)
  - frontend/src/routes/(protected)/back-office/onedata/m6 (ใหม่ — D18) + frontend/src/routes/api/back-office/central-warehouse (BFF)
related:
  - draft-referral-m5-hospital-integration (ใช้ outbound plane และ health gate ร่วมกัน)
source: A_M6_API_Services_External.docx — "M6 Resource API — Integration Guide" v3.1 (20–24 ส.ค. 2569, ทีม M6; ไม่ได้เก็บใน repo)
---

# คลังกลาง (M6) — ขอเบิกของจากคลังกลาง และรับของเข้าศูนย์ผ่าน donation

## สรุป (TL;DR)

เพิ่มหน้าใหม่ `/back-office/onedata/m6` (เมนู OneData ระบบบริหารทรัพยากร (M6) — D18) ให้เจ้าหน้าที่ศูนย์ทำ 3 อย่าง:

1. ดูคลังกลางและสต็อกของ M6 (RES-001/002/003)
2. ส่งคำขอเบิก (RES-005)
3. ติดตามสถานะ (RES-006) และยกเลิกตอนที่ยัง `pending` (RES-008)

เมื่อ M6 ส่งของออกจากคลัง (`in_transit`) worker จะสร้าง **donation `channel: m6`** ในศูนย์ จากนั้นเจ้าหน้าที่รับของด้วย flow donation เดิม (สแกน, `stock_ledger`, รับทีละจุด, รับไม่ครบ) เมื่อรับครบ ระบบจะยืนยันกลับไป M6 ให้เอง (RES-007)

- **การเรียก M6 อยู่ใน FastAPI ที่เดียว** browser เรียกผ่าน BFF เท่านั้น
- **Health gate ใช้ตัวเดียวกับ M5** ถ้าติดต่อไม่ได้จะแสดง "เชื่อมต่อกับระบบกลางไม่ได้" และปิดทุก action
- **schema:** donation `schema_v` 11 → 12 แบบ additive
- **สิทธิ์:** SA, `shelter_manager` และ `warehouse_staff` ของศูนย์ (D2)
- **ใบ `m6` ปฏิเสธ / ส่งต่อไม่ได้ (D19)** ของที่ไม่ครบบันทึกเป็น "รับไม่ครบ" · ของไม่มาเลย → "ปิดใบ — ไม่ได้รับของ" (D20)

**สถานะการตัดสิน:** owner ตัดสิน D1–D5 (2026-11-10) และ approve แผน implement พร้อม D18 (2026-11-12) · D19, D20 (2026-11-12) · D6 ใช้ค่าเริ่มต้นจนกว่าทีม M6 ตอบ (spike M6 staging 2026-11-12 ยืนยันบางข้อแล้ว)

## Why

- ศูนย์ที่ของขาดตอนนี้ขอได้แค่จากศูนย์อื่น (`stock_transfer`) หรือรอผู้บริจาค ยังไม่มีช่องทางขอจากคลังกลางของจังหวัดหรือเขต (M6)
- M6 เปิด API ให้ระบบภายนอกดูคลังและสต็อก ขอเบิก ติดตาม และยืนยันรับ ตาม Integration Guide v3.1
- การรับของเข้าศูนย์มี flow ที่ครบอยู่แล้วใน donation (รับทีละรายการ, รับทีละจุด, รับไม่ครบ, ไม่รับรายบรรทัด, ลง `stock_ledger`) ถ้าใช้ซ้ำจะไม่ต้องสร้างระบบรับของใหม่ และของจาก M6 จะเข้าสต็อกด้วยกติกาเดียวกับของบริจาค
- ADR-0002 รองรับเฉพาะทิศที่ M6 อ่านข้อมูล tent (EXT-004/006) ยังไม่มีทิศที่ tent เรียก M6

## Change

### 1. Flow

```
[/back-office/onedata/m6]
 1. ดูคลังกลาง          RES-001 คลัง · RES-002 สต็อก · RES-003 ค้นของ
 2. ตะกร้า → ขอเบิก     RES-005 → pending
 3. ติดตามสถานะ         poll RES-006:
      pending ─(M6)─► approved / partially_approved ─(M6)─► in_transit ─(RES-007)─► received
         │                                         └─(M6)─► issued (ปิดทันที, ไม่มีการขนส่ง)
         ├─(M6)─► rejected
         └─(RES-008, เฉพาะ pending)─► cancelled
 4. in_transit          worker สร้าง donation channel = m6, status = verifying
[/back-office/stock-donations — flow เดิม]
 5. ของถึงศูนย์         สแกนรับ → stock_ledger → donation.status = received
 6. ยืนยันกลับ M6       worker เขียน m6_confirm_outbox → FastAPI เรียก RES-007
```

**ทำไมสร้าง donation ตอน `in_transit` ไม่ใช่ตอน `approved`** (ดู D1):
- `qty_fulfilled` (จำนวนที่จ่ายจริง) มีค่าแน่นอนตอนนี้
- ของออกจากคลังแล้วจริง
- RES-007 ยืนยันรับได้เฉพาะใบที่ `in_transit`
- ถ้าสร้างตอน `approved` ต้องแก้ `items[]` ภายหลัง ซึ่งขัดกับกฎ "แก้รายการหลังประเมินไม่ได้" (CR-196)

**สถานะ `issued`** ใช้กับการจ่ายภายในคลังเดียวกันที่ไม่มีการขนส่ง ไม่น่าเกิดกับคำขอที่ปลายทางเป็นศูนย์ ถ้าเกิดขึ้น ให้ถือเป็นใบจบโดยไม่สร้าง donation และแสดง "M6 ปิดใบโดยไม่มีการจัดส่ง ประสาน M6"

### 2. หน้าใหม่ `/back-office/onedata/m6`

| แท็บ | เนื้อหา | API |
|---|---|---|
| คลังกลาง | รายการคลัง (ชื่อ, อำเภอ, แผนที่เมื่อ `lat`/`lng` ไม่เป็น null) → เลือกคลัง → ตารางสต็อก (ชื่อ, `type_code`, `unit`, `available`) ค้นหาได้และกรองประเภทตาม `resource_types` ของ key | RES-001, RES-002 |
| ค้นหาของ | ค้นจาก catalog กลาง แสดง `warehouses_count` และเลือกคลังเพื่อดูว่าคลังนั้นมีของหรือไม่ | RES-003 |
| ตะกร้าขอเบิก | ใบเบิก 1 ใบต่อคลังต้นทาง · จำนวนเต็ม ≥ 1 · หน่วยล็อกตาม `unit` ของคลัง · เตือนเมื่อจำนวนเกิน `available` (ยังส่งได้ เพราะ M6 พิจารณาเอง) · `reason` บังคับ | RES-005 |
| คำขอของศูนย์ | รายการใบเบิกพร้อมสถานะ · จำนวนที่ขอเทียบกับ `qty_fulfilled` · เวลา `submitted_at` / `approved_at` / `completed_at` · ลิงก์ไปใบ donation เมื่อสร้างแล้ว · ใบ `pending` มีปุ่มยกเลิกพร้อมเหตุผล | RES-006, RES-008 |

**Payload ของ RES-005** BFF ประกอบฝั่ง server ด้วยข้อมูลศูนย์จาก CouchDB:

| ฟิลด์ | ค่า |
|---|---|
| `requester.location_code` | `shelter_code` |
| `requester.location_type` | `shelter` |
| `requester.location_name` | ชื่อศูนย์ |
| `requester.contact_name` | ผู้ใช้จาก session |
| `requester.contact_role` | ตำแหน่ง (กรอกในตะกร้า) |
| `requester.contact_phone` | เบอร์ (กรอกในตะกร้า) |
| `requester.external_ref` | `TENT-{shelter_code}-{ulid}` |
| `destination.location_code` / `name` | ศูนย์ปัจจุบัน |
| `destination.type` | `shelter` |
| `destination.lat` / `lng` / `address` | จาก `shelter.location` ถ้าศูนย์ไม่มีพิกัดหรือที่อยู่ บล็อกการส่งพร้อมข้อความให้ไปตั้งค่าศูนย์ |

### 3. สถาปัตยกรรม (outbound plane ร่วมกับ M5)

```
Browser ─► BFF /api/back-office/central-warehouse/*   (session + SA / shelter_manager / warehouse_staff, ผูก shelter_code จาก session)
             ▼  Bearer EXTERNAL_API_SECRET
          FastAPI /v1/integrations/m6/*   ── M6_BASE_URL / M6_CLIENT_ID / M6_CLIENT_SECRET (env backend เท่านั้น)
             · token: access 1 ชม. ต่ออายุก่อนหมด ≥ 60 วินาทีด้วย AUTH-002
               refresh token หมุนทุกครั้ง (เก็บทับ) · invalid_grant → กลับไปใช้ AUTH-001
             · cache RES-001 / RES-002 (ต่อคลัง) / RES-003 ไว้ 60 วินาที
             · Mongo m6_withdrawals (key = external_ref) + POST /v1/integrations/m6/sync
               (sync worker เคาะทุก 45 วินาที: poll RES-006 เฉพาะใบที่ยังไม่จบ + ส่ง m6_confirm_outbox)
               FastAPI รันหลาย process จึงไม่ poll เองใน lifespan
             ▼
            M6 (staging-m6-api / onedata-logis-api)

worker ─► m6_withdrawals ที่เป็น in_transit และยังไม่มี donation ─► สร้าง donation ใน shelter_{code}
worker ─► donation channel m6 ที่เพิ่ง received ─► m6_confirm_outbox ─► FastAPI เรียก RES-007 (retry ได้)
```

- **credential ใช้ใบเดียวทั้งระบบ** (M6 ผูก key กับ module ไม่ใช่กับศูนย์) ทุก endpoint ของ FastAPI ที่อ่านหรือเขียนใบเบิกต้องรับ `shelter_code` จาก BFF และกรองตามนั้น ห้ามศูนย์หนึ่งเห็นใบของศูนย์อื่น
- **scope ที่ขอจาก M6:** `read`, `request`, `confirm` เท่านั้น ไม่ขอ `goods-in` / `catalog-write` (RES-004) และ `warehouse-write` / `members-manage` (RES-009–016) ดูหัวข้อ "นอก scope"
- **FastAPI ไม่ได้รับ CouchDB credential** (ADR-0002) donation จึงสร้างโดย worker แบบเดียวกับ `external_bookings`
- **ใบเบิกไม่มี doc ใน CouchDB** source of truth คือ Mongo `m6_withdrawals` เพราะเป็นข้อมูลที่ M6 เป็นเจ้าของ CouchDB เห็นเฉพาะ donation ที่เกิดจากใบเบิก

### 4. Health gate ร่วม (แทน endpoint แยกรายระบบใน draft M5)

| ชั้น | Endpoint | พฤติกรรม |
|---|---|---|
| FastAPI | `GET /v1/integrations/status` | `{m5: {...}, m6: {configured, token_ok, reachable, resource_types, checked_at, error}}` cache ผลการตรวจ upstream ไว้ 30–60 วินาที |
| BFF | `GET /api/back-office/integrations/status` | timeout 3 วินาที · ตอบ `state` ต่อระบบ: `ready` · `central_unreachable` · `<sys>_unavailable` · `<sys>_not_configured` · `<sys>_credential_invalid` |
| UI | `useIntegrationStatus('m6')` (refetch ทุก 30 วินาที, `retry: false`) | ถ้าไม่ใช่ `ready`: หน้าคลังกลางแสดง "เชื่อมต่อกับระบบกลางไม่ได้" พร้อมปุ่มลองใหม่ และปิดทุก action · แท็บ "คำขอของศูนย์" แสดง snapshot ล่าสุดจาก Mongo ได้ถ้า FastAPI ตอบ แต่ปิดปุ่มยกเลิก |

- **`resource_types` เป็นค่าว่าง** (key ยังไม่ได้รับสิทธิ์ประเภทใด) ถือว่า `m6_credential_invalid` และแสดง "ยังไม่ได้รับสิทธิ์เบิกของจาก M6 ติดต่อผู้ดูแลระบบ"
- **ด่านสุดท้าย:** BFF ที่เขียนไป M6 ตอบ `503 CENTRAL_UNAVAILABLE` หรือ `503 M6_UNAVAILABLE` เอง
- **donation channel `m6` ที่สร้างแล้ว** รับของได้แม้ gate ไม่ผ่าน เพราะการรับเป็น CouchDB ล้วน ส่วนการยืนยันกลับ M6 ค้างใน outbox จนกว่าจะติดต่อได้

### 5. donation (§2.3) — schema_v 11 → 12

| Field | เปลี่ยน | หมายเหตุ |
|---|---|---|
| `channel` | enum เพิ่ม `m6` | สร้างโดย worker เท่านั้น ห้าม UI หรือ BFF สร้าง donation `m6` เอง |
| `external` | ใหม่ · sys · {`system`: `m6`, `request_code`: str, `external_ref`: str, `source_warehouse_code`: str, `source_warehouse_name`: str?, `confirmed_at`: ts?, `confirm_error`: str?} | worker เขียนตอนสร้าง และเขียน `confirmed_at` / `confirm_error` หลังเรียก RES-007 |
| `donor` | ค่าเมื่อ `channel = m6` | `{name: "คลังกลาง M6 · {ชื่อคลัง}", phone: null, phone_hash: ""}` ไม่มี PII · `phone_hash` ว่างได้เฉพาะ `channel = m6` (D5) |
| `items[]` | ค่าเมื่อ `channel = m6` | 1 รายการต่อ `lines[]` ที่ `qty_fulfilled > 0` · `qty = qty_fulfilled` (qty_str) · `unit` = หน่วยของ M6 · `item_id` จาก mapping (D3) ถ้าไม่พบใช้ `free_text = name` (ต้องจับคู่ตอนรับตาม CR-143) · `review_status = approved` |
| `status` | เริ่มที่ `verifying` · ไปได้แค่ `received` (D19) | M6 อนุมัติแล้ว ไม่ต้องผ่าน `pending_review` · ห้าม `rejected` / `redirected` |
| `received_summary` | ใหม่ `nothing_received`: bool? (D20) | `true` เมื่อ staff ปิดใบโดยไม่มีจุดใดบันทึกรับ · `total_items: 0` · ทุกรายการเป็น shortfall (`counted` 0) |
| `logistics` | ไม่ใส่ | `logistics` บังคับเฉพาะ `channel = public` |
| `expires_at` | ไม่ตั้ง · worker `quota/expiry.py` ข้าม channel `m6` | ของระหว่างขนส่งอาจเกิน TTL 72 ชม. |
| `tracking_token_hash` / `booking_ref` | `booking_ref` = `request_code` · ไม่มี tracking token | ไม่มีหน้าติดตามสำหรับ donor |

**Invariant ใหม่:**
- `channel = m6` → ต้องมี `external.system = m6`
- 1 `request_code` = donation ไม่เกิน 1 ใบ: ใช้ `_id` deterministic `donation:m6-{request_code}` เพื่อให้ worker สร้างซ้ำได้ปลอดภัย (D5) — เป็นข้อยกเว้นของ pattern `donation:{ulid}` เฉพาะ `channel = m6`
- `channel = m6` → `phone_hash` ว่างได้ (ข้อยกเว้นของ req เดิมใน §2.3)
- `channel = m6` → ไม่มี `rejected` / `redirected` (D19): BFF ตอบ `422 M6_NOT_REFUSABLE` ที่ `…/reject`, `…/redirect` และการตรวจรับที่ไม่รับทุกบรรทัด
- `channel = m6` + ยังเปิดอยู่ (`declared` / `pending_review` / `verifying`) + ไม่มี `point_receipts` → `…/close` ได้ (D20) เป็น `received` + `received_summary.nothing_received: true`

**การยืนยันกลับ (RES-007):**
- **เงื่อนไข:** donation `m6` เปลี่ยนเป็น `received` โดยปิดครบทุกจุด, staff ปิดใบ หรือ staff ปิดใบแบบไม่ได้รับของ (D20)
- **payload:** `received_by = [{name, username}]` ของผู้รับคนสุดท้าย และ `note` = สรุป `received_summary.shortfalls` / รายการที่ไม่รับ (ถ้าไม่มีให้ใส่ "รับครบ") · `nothing_received` → `note` = "ไม่ได้รับของ" (D20)
- **error:**
  - `request_not_in_transit` → ถือว่าสำเร็จถ้า RES-006 บอกว่า `received` อยู่แล้ว
  - error อื่น → เก็บ `confirm_error` และ retry แบบ backoff
  - UI แสดง "ยังยืนยันกับ M6 ไม่สำเร็จ" ในใบ donation

**Public plane:** donation `m6` ไม่ถูก project ไป `public_donations`, transparency และไม่นับใน `needs_open` (D4)

### 6. API ใหม่

**FastAPI** (route ภายใน, Bearer `EXTERNAL_API_SECRET` เท่านั้น, ไม่เปิดผ่าน nginx):

| Method | Path | เรียก M6 |
|---|---|---|
| GET | `/v1/integrations/status` | ตรวจ token ใน cache |
| GET | `/v1/integrations/m6/warehouses` | RES-001 |
| GET | `/v1/integrations/m6/warehouses/{code}/stock?type_code=&search=` | RES-002 |
| GET | `/v1/integrations/m6/catalog/search?q=&type_code=&warehouse_code=&cursor=` | RES-003 |
| POST | `/v1/integrations/m6/withdrawals` (body + `shelter_code`) | RES-005 → upsert `m6_withdrawals` |
| GET | `/v1/integrations/m6/withdrawals?shelter_code=&status=` | อ่านจาก Mongo |
| GET | `/v1/integrations/m6/withdrawals/{request_code}?shelter_code=` | RES-006 สด แล้วอัปเดต Mongo |
| POST | `/v1/integrations/m6/withdrawals/{request_code}/cancel` | RES-008 |
| POST | `/v1/integrations/m6/sync` | RES-006 (ใบที่ยังไม่จบ) + RES-007 (จาก `m6_confirm_outbox`) · sync worker เป็นผู้เรียก |

**BFF:**
- `GET /api/back-office/integrations/status`
- `GET /api/back-office/central-warehouse/{warehouses,warehouses/[code]/stock,catalog}`
- `GET|POST /api/back-office/central-warehouse/withdrawals`
- `GET /api/back-office/central-warehouse/withdrawals/[code]`
- `POST /api/back-office/central-warehouse/withdrawals/[code]/cancel`

**การแปลง error ของ M6 ที่ FastAPI:**

| M6 | FastAPI ตอบ |
|---|---|
| `item_not_in_warehouse` / `unit_mismatch` (มี `expected_unit`) / `reference_not_found` | `422 M6_ITEM_NOT_IN_WAREHOUSE` / `M6_UNIT_MISMATCH` (+`expected_unit`) / `M6_REFERENCE_NOT_FOUND` |
| 4xx อื่นที่ไม่รู้จัก | `422 M6_BAD_REQUEST` |
| `resource_type_not_allowed` / 403 อื่น | `403 M6_FORBIDDEN` ไม่ retry |
| `request_not_cancellable` | `409 M6_NOT_CANCELLABLE` (FastAPI ดึง RES-006 อัปเดต snapshot ก่อนตอบ) |
| `stock_insufficient` / `insufficient_available` | `409 M6_STOCK_INSUFFICIENT` |
| `withdrawal not found` / `warehouse … not found` | `404 M6_NOT_FOUND` |
| 401 | ต่ออายุแล้วลองซ้ำ 1 ครั้ง · 401 ซ้ำติดกัน = `503 M6_CREDENTIAL_INVALID` + เปิด circuit |
| `invalid_client` | `503 M6_CREDENTIAL_INVALID` และเปิด circuit 5 นาที |
| timeout / 5xx | `503 M6_UNAVAILABLE` |
| ไม่ตั้ง env | `503 M6_NOT_CONFIGURED` |

### 7. Mongo (FastAPI เป็นเจ้าของ)

- **`m6_withdrawals`** key = `external_ref`
  - เก็บ `shelter_code`, `request_code`, `source_warehouse_code`, `status`, `lines[]` (`item_code`, `name`, `unit`, `qty`, `qty_fulfilled`), `reason`, `requested_by`, `submitted_at`, `approved_at`, `completed_at`, `cancel_reason`, `donation_id`, `fetched_at`
- **`m6_outbound_logs`**
  - เก็บทุกการเรียก M6: `endpoint`, `ref`, HTTP status, `error`, `at`, `actor`
  - ไม่เก็บ payload
- **`m6_confirm_outbox`**
  - worker เขียน, FastAPI ใช้งาน
  - เก็บ `request_code`, `donation_id`, `received_by`, `note`, `attempts`, `last_error`, `done_at`

## เรื่องที่ต้องตัดสิน (ก่อน approve)

- **D1 — จุดที่สร้าง donation** ✅ ตัดสินแล้ว: **ตอน `in_transit`** (เหตุผลในหัวข้อ 1) ไม่เลือก: สร้างตอน `approved` แล้วแก้จำนวนภายหลัง ซึ่งต้องยกเว้นกฎ CR-196
- **D2 — สิทธิ์** ✅ ตัดสินแล้ว: **SA, `shelter_manager` และ `warehouse_staff` ของศูนย์** ดูคลังกลาง ขอเบิก และยกเลิกได้ ไม่มีขั้นอนุมัติภายในศูนย์ก่อนส่ง M6 ต้องแก้ `role-permission-matrix.md` · ยืนยันซ้ำ 2026-11-12: **ไม่รวม `supply_coordinator`** (แม้ guard คลังเดิม `canAccessWarehouse` จะรวม) จึงใช้ guard ใหม่ที่เช็ก 3 บทบาทตรงตัว และเอา `supply_coordinator` ออกจากเมนู M6 ที่ D17 เคยแสดงเป็น "เร็วๆ นี้"
- **D3 — การจับคู่ของ M6 กับ `item_master`** ✅ ตัดสินแล้ว: **จับจาก `item_master.sku` = `item_code`** ถ้าไม่พบให้ staff จับคู่ `free_text` ตอนรับด้วย flow เดิม ตาราง mapping ถาวร (`item_master.m6_reference_id`) เลื่อนไป catalog alignment CR ที่ ADR-0002 รอไว้
- **D4 — Public plane** ✅ ตัดสินแล้ว: **ไม่แสดง** donation `m6` ไม่ขึ้น transparency และไม่นับใน needs
- **D5 — รายละเอียด schema** ✅ ตัดสินแล้ว: **`phone_hash` ว่าง** เมื่อ `channel = m6` และ **`_id = donation:m6-{request_code}`** แบบ deterministic (ไม่เลือก: ulid + unique check ผ่าน `m6_withdrawals.donation_id`)
- **D6 — ผลการตรวจของทีม M6** ⏳ รอทีม M6 ตอบ (Integration Guide v3.1 ขัดกันเอง):
  1. RES-008 บอกว่าไม่รับ body แต่ dictionary บังคับ `cancelled_by.name` + `reason` และตัวอย่างสะกดเป็น `Cancelled_by`
  2. RES-007 `received_by` เป็น Array หรือ object
  3. RES-005 ตัวอย่างขาด `destination.address`, `requester.location_name` และ `contact_role` ที่ระบุว่าบังคับ
  4. qty ใน response เป็น int หรือ float (`20.0`)
  5. M6 มีแผนทำ webhook แทน polling หรือไม่
  6. key ใบเดียวของ tent ใช้ขอเบิกแทนหลายศูนย์ได้หรือไม่ (M6 ต้องแยกศูนย์จาก `requester.location_code`)
  - **ค่าเริ่มต้นระหว่างรอ (2026-11-12):** ข้อ 1 ส่ง `{cancelled_by: {name}, reason}` · ข้อ 2 ส่ง `received_by` เป็น Array `[{name, username}]` ตามหัวข้อ 5 · ข้อ 3 ส่งครบทุกฟิลด์ที่บังคับ · ข้อ 4 รับทั้ง int และ float แล้วปัดเป็นจำนวนเต็มเมื่อไม่มีเศษ · ข้อ 5 poll ต่อ · ข้อ 6 ใช้ key เดียว แยกศูนย์ด้วย `requester.location_code` · ยืนยันด้วย spike บน M6 staging แล้วแก้ client ถ้าไม่ตรง
  - **ข้อสังเกตจาก guide v2.1:** RES-006 `lines[]` มีแค่ `item_code`, `qty`, `qty_fulfilled` ไม่มี `name` / `unit` จึงเก็บ `name` / `unit` จากตอนขอเบิก (RES-005) ไว้ใน `m6_withdrawals.lines[]` และใช้ค่านั้นตอนสร้าง donation · M6 ไม่มี endpoint list ใบเบิก sync จึงเรียก RES-006 รายใบ
  - **spike บน M6 staging (2026-11-12):** AUTH-001, AUTH-002 (refresh token หมุนทุกครั้ง), RES-001, RES-002, RES-003 ผ่าน · ข้อ 4: qty มาเป็น float จริง (เช่น `469.0`) — FastAPI แปลงเป็นจำนวนเต็ม · `district` ของคลังเป็น `null` ได้ · `resource_types` มีค่า `genaral` (สะกดตาม M6) · ทดสอบผ่านหน้าจอจริง: RES-005 สร้างใบ (`REQ-20261112-5AB8`, `REQ-20261112-5D9D`), RES-006 ผ่าน sync worker, RES-008 ยกเลิกด้วย body `{cancelled_by, reason}` สำเร็จ (ข้อ 1 ใช้ได้) · RES-006 ส่ง `qty_fulfilled: 0` (ไม่ใช่ `null`) ระหว่าง `pending` · RES-007 ยังไม่ได้ยิงจริง (ต้องให้ M6 ส่งของเป็น `in_transit` ก่อน)
- **D18 — path หน้าคลังกลาง** ✅ ตัดสินแล้ว (2026-11-12): **`/back-office/onedata/m6`** ให้ตรงกับ D17 ของ M5 (`/back-office/onedata/m5`) · BFF คง `/api/back-office/central-warehouse/*` (ตัวเลือกที่ไม่เลือก: `/back-office/central-warehouse` ตามร่างเดิม)
- **D19 — ใบ `m6` ปฏิเสธหรือส่งต่อไม่ได้** ✅ ตัดสินแล้ว (2026-11-12):
  - **owner ตัดสิน:** donation `channel = m6` ห้าม `rejected` / `redirected` และห้ามตรวจรับแบบไม่รับทุกบรรทัด · BFF ตอบ `422 M6_NOT_REFUSABLE` (`{ success: false, error_code, error }`) ที่ `POST …/donations/[query]/reject`, `…/redirect` และ `POST …/donations/[query]` เมื่อทุกบรรทัดเป็น "ไม่รับ"
  - **เหตุผล:** worker ยืนยันกลับ M6 (RES-007) เฉพาะใบที่ `received` · ใบที่ถูกปฏิเสธจะค้าง `in_transit` ฝั่ง M6 โดยไม่มีทางปิด
  - ของที่มาไม่ครบหรือเสียหายบันทึกเป็น "รับไม่ครบ" / ไม่รับรายบรรทัด (ยังมีบรรทัดที่รับ ≥ 1) แล้ว `note` ของ RES-007 สรุปให้ M6
  - (ตัวเลือกที่ไม่เลือก: ให้ปฏิเสธได้แล้วส่ง RES-007 พร้อม note ว่าไม่รับ)
- **D20 — ปิดใบ m6 ที่ไม่ได้รับของ** ✅ ตัดสินแล้ว (2026-11-12):
  - **owner ตัดสิน:** staff กด "ปิดใบ — ไม่ได้รับของ" ได้เมื่อใบ `m6` ยังเปิด (`declared` / `pending_review` / `verifying`) และยังไม่มีจุดใดบันทึกรับ (`point_receipts` ว่าง) — ข้อยกเว้นของ CR-206 FR-MP-28 เฉพาะ `m6`
  - ผล: `status: received`, `received_summary.nothing_received: true`, `total_items: 0`, ทุกรายการเป็น shortfall (`counted` 0), `closed_reason: staff_close` · ไม่มีแถว `stock_ledger`
  - worker ส่ง RES-007 ด้วย `note` = "ไม่ได้รับของ"
  - ใบที่มีจุดบันทึกรับแล้วปิดด้วย "ปิดใบ" เดิม (CR-206) ได้ผล `received` เสมอ
> [NEEDS DECISION: ใบเบิกที่ M6 เป็น `in_transit` แต่ไม่มีบรรทัดใด `qty_fulfilled > 0` → worker ไม่สร้าง donation (หัวข้อ 5 `items[]`) จึงไม่มีใบให้ "ปิดใบ — ไม่ได้รับของ" (D20) และไม่มี RES-007 · ใบค้าง `in_transit` ฝั่ง M6 และ sync poll ต่อไม่สิ้นสุด]

## นอก scope (CR แยกถ้าต้องการ)

- **RES-004 ฝากของเข้าคลัง M6:** เช่น ส่งต่อของบริจาคส่วนเกินของศูนย์ไปคลังกลาง ต้องใช้ scope `goods-in` / `catalog-write`
- **RES-009–016 เปิดคลังและจัดการบุคลากร:** เช่น ให้ศูนย์เปิดคลังชั่วคราวใน M6 RES-011 ส่ง `national_id`, เบอร์ และที่อยู่ของ staff ออกไป M6 จึงเป็นประเด็น PDPA ที่ต้องตัดสินแยก

## Impact

- **docs:**
  - `schema.md` §2.3 (`channel`, `external`, invariant, `schema_v` 12) และ §9 (Mongo 3 collection)
  - `api-contract.md`
  - `role-permission-matrix.md` (D2: SA / `shelter_manager` / `warehouse_staff`)
  - `sitemap.md`
  - ADR-0003 ร่วมกับ M5 (เขียนแล้ว)
  - `04-donation.md` T-16 DoD
- **backend:**
  - `integrations_m6`: client (httpx), token + refresh, cache, router, schemas, use case (sync = poll RES-006 + ส่ง outbox RES-007 — ไม่มี poller ในตัว)
  - integrations status ร่วม
  - tests mock M6 ครบ error ในหัวข้อ 6
- **worker:**
  - loop `m6_withdrawals` → donation (idempotent)
  - loop donation `m6` received → outbox
  - `quota/expiry.py` ข้าม channel `m6` · projector donation ข้าม `m6`
- **frontend:**
  - feature ใหม่ `central-warehouse` (domain / data / application / ui ตาม CONVENTIONS)
  - route ใหม่
  - `donations` reader รับ v12 และ `channel: m6`
  - UI รายการ donation และหน้า scan แสดงที่มา "คลังกลาง M6 · {คลัง}" และสถานะการยืนยันกับ M6
- **ops:** credential staging และ production แยกกัน และต้องผ่านการทดสอบบน staging ก่อนตามที่ M6 กำหนด

## Migration

- donation `schema_v` 11 → 12 เป็น additive (ค่า enum `channel` ใหม่ + field `external` + `received_summary.nothing_received`)
- writer ทุกตัว stamp 12: worker channel `m6`, worker channel `public` (`inbound/donations.py` — ให้ตรงกับ walk-in) และ walk-in / donor edit ฝั่ง frontend (`DONATION_SCHEMA_V`)
- doc เดิมไม่ต้อง backfill
- reader ที่ไม่รู้จัก `m6` ต้องไม่ล้ม: deploy reader v12 ก่อน แล้วจึงเปิด worker loop และ M6 env

## Decision log

- 2026-11-10 — proposed (ร่างจาก M6 Integration Guide v3.1 เทียบกับ flow donation และสต็อกปัจจุบัน; รอ D1–D6)
- 2026-11-10 — owner ตัดสิน D1 สร้าง donation ตอน `in_transit` · D2 SA + `shelter_manager` + `warehouse_staff` · D3 จับคู่ด้วย `sku` + `free_text` ตอนรับ · D4 ไม่แสดงบน public plane · D5 `phone_hash` ว่าง + `_id = donation:m6-{request_code}` · เพิ่ม `sync` endpoint ให้ worker เคาะ · D6 ยังรอทีม M6 · ยังไม่ approve — รอ owner approve ก่อนเริ่ม implement
- 2026-11-12 — owner approve แผน implement (เลข CR-NNN ออกหลังทดสอบบน staging) · D18 หน้าอยู่ที่ `/back-office/onedata/m6` · ยืนยัน D2 3 บทบาท ไม่รวม `supply_coordinator` · D6 ใช้ค่าเริ่มต้นจนกว่าทีม M6 ตอบ · ทำบน branch `feat/m6-central-warehouse` (แตกจาก `feat/m5-referral`)
- 2026-11-12 — spike บน M6 staging: AUTH-001/002 (refresh token หมุน), RES-001/002/003 ผ่าน · qty มาเป็น float (`469.0`) · `district` เป็น `null` ได้ · `resource_types` มี `genaral` · ทดสอบ RES-005/006/008 ผ่านหน้าจอจริงบน staging (RES-007 ยังไม่ได้ยิง) · ปิดช่อง D19 ที่การรับทีละจุด: จุดสุดท้ายที่ทำให้ใบ `m6` ถูกปฏิเสธทั้งใบได้ 422 `M6_NOT_REFUSABLE`
- 2026-11-12 — owner ตัดสิน D19 ใบ `m6` ปฏิเสธ / ส่งต่อ / ไม่รับทุกบรรทัดไม่ได้ (`422 M6_NOT_REFUSABLE`) — ของที่ขาดบันทึกเป็น "รับไม่ครบ" · D20 "ปิดใบ — ไม่ได้รับของ" ได้ผล `received` + `received_summary.nothing_received: true` และ RES-007 note "ไม่ได้รับของ"
- 2026-11-12 — implement บน branch `feat/m6-central-warehouse` (Mongo models, FastAPI `integrations_m6`, BFF `central-warehouse`, worker loop + expiry + projector, donation v12 + UI, หน้า `/back-office/onedata/m6`) และ sync docs (`schema.md` §2.3 §9.11–9.13, `api-contract.md` §2.10 §2.11 §5.4, ADR-0003, sitemap, role matrix, `04-donation.md`) · เปลี่ยนจากร่าง: error ของ M6 ใช้ code ขึ้นต้น `M6_` ทุกตัว (§6) · ไม่มี outbound infra ร่วมกับ M5 (client แยกเพราะ M6 ใช้ refresh grant) · route status ร่วมอยู่ใน `integrations_m5/router.py` · donation `public` ก็ stamp v12 · worker สร้าง donation ทั้งตอน `in_transit` และ `received` (กรณีพลาดสถานะ `in_transit`) · ยังไม่ได้ `pnpm openapi:update`, ทดสอบ RES-005–008 กับ M6 staging, e2e และเลข CR
- 2026-12-11 — **D18 superseded บางส่วนโดย [CR-274](09-F-referral/CR-274-referral-menu-by-task.md)** (#1251 แผน A): คง path `/back-office/onedata/m6` และ BFF `/api/back-office/central-warehouse/*` เดิม แต่ย้ายรายการเมนูไปเมนู 2 "บริหารทรัพยากร" ข้างคลัง (และย้ายการ์ดใน Portal ไปฝ่าย `supply` คง `roles: [WH]`), ย้ายการรับของ M6 (`channel: m6`) จากหน้า "บริจาค" มาไว้ในหน้า M6 และจำกัดสิทธิ์รับของ/ปิดใบ M6 เฉพาะ SA, SM, `warehouse_staff` (ไม่รวม `donation_staff`) ทั้ง BFF และ VDU
