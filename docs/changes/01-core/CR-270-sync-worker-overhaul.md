---
id: CR-270
title: Sync-worker overhaul — ลดการสแกนซ้ำ, runtime กลาง, แยก processor, container jobs-worker
status: approved
date: 2026-11-30
updated: 2026-12-22
requested_by: ทีม (issue #1602 — overhead + ดูแลยากของ sync-worker)
decided_by: Soravit Sukkarn (Team Lead) — approved 2026-12-07
layer: stable
affects:
  - docs/data/couchdb-mongodb-sync.md §3.1 (กลไก projection ต่อ change → coalesce ต่อศูนย์, checkpoint) · §8 (checkpoint, sync worker runtime) — แก้ตาม §5.0 ก่อนโค้ดของ phase 1–2
  - Amendment A1 (2026-12-22, #1758) — docs/data/data-model.md §2 (แถว `referral_close_job`, `shelter_close_job`) · schema.md §5.4.3 · api-contract.md §2.9.4 · couchdb-mongodb-sync.md §8 (env runtime + feed error)
  - no schema_v bump · no PROJECTION_VERSION bump (Mongo `public_*` และ `_sync_checkpoints` shape คงเดิม)
  - worker/src/worker/** (main.py, couch/processor.py, couch/checkpoint.py, couch/bootstrap.py, listeners/registry.py, mongo/shelter.py, mongo/occupant.py, inbound/*, printing/*) · worker/Dockerfile HEALTHCHECK · worker/tests/**
  - phase 5 (#1641) — docker-compose.yml, .staging, .staging.no-nginx, .production, .production.no-nginx · .env.example · frontend/server/shelter-import-worker.mjs · shelter-close-worker.mjs
issue: "#1602"
related: "#1641 (phase 5, issue ข.), #1479 (ปิด — not planned), docs/data/couchdb-mongodb-sync.md"
note: แผน implement ราย phase แยก 2 issue (D1) — issue ก. O1–O4 (phase 0–4, 6) · issue ข. O5 (phase 5, หลัง phase 2) · phase 0, 3, 6 เป็น refactor ภายใน worker · phase 1, 2, 4, 5 แตะ stable core (กลไก sync / compose) — บันทึกด้วย CR นี้ (D4)
---

# CR-270 — Sync-worker overhaul

> **สรุป (TL;DR)**
> - **เปลี่ยนอะไร:** refactor `sync-worker` (`worker/`) ทีละ phase — (1) เลิกสแกน shelter DB ทั้งก้อนทุก change → coalesce ต่อศูนย์แล้วสแกนรอบเดียว, (2) runtime กลาง `JobRunner` + healthcheck ที่ตรวจงาน sync จริง, (3) แยก gate/handler ออกจาก `process_change`
> - **ทำไม:** bulk import / check-in / รับของเป็น O(N²) (ศูนย์ 3,000 คน = สแกนหลายพันรอบ) และ healthcheck ปัจจุบันไม่รู้ว่า feed ค้าง
> - **dev build:** phase 0 metric → phase 1 dirty set + refresher → phase 2 `JobRunner` + healthcheck + checkpoint batch + `BufferDrain` → phase 3 `gate.py` + handler registry · test เดิมใน `worker/tests/` ต้องผ่านทุก phase
> - **กระทบ spec:** ไม่มี phase ใดเปลี่ยน Mongo shape (ไม่ bump `PROJECTION_VERSION`) · แต่ phase 1–2 เปลี่ยน**กลไก** sync ที่ `couchdb-mongodb-sync.md` §3.1, §8 บรรยายไว้ (ดู §5.0) · phase 4 แตะ §3.1 · phase 5 แตะ compose → phase 1, 2, 4, 5 บันทึกด้วย CR นี้ + แก้ spec ก่อนเริ่ม · phase 4 เป็นคำถามเปิด (D8) ต้องแก้ CR นี้เมื่อเคาะ

## 1. ขอบเขต & การจัดชั้น

| Phase | งาน | ขนาด | ชั้น (change-management §1) | ต้องบันทึกก่อนเริ่ม |
| --- | --- | --- | --- | --- |
| 0 | วัด baseline | S | ภายใน worker | ไม่ |
| 1 | ตัดการสแกนซ้ำ (O1, O2) | M | **stable core** — กลไก sync §3.1 (ประมวลผลต่อ change → coalesce, ความล่าช้า D2) | **ใช่** — แก้ spec ตาม §5.0 |
| 2 | runtime กลาง + healthcheck (M1–M3, M5, O3) | M | **stable core** — checkpoint §3.1, §8 (บันทึกต่อ change → batch) | **ใช่** — แก้ spec ตาม §5.0 |
| 3 | แยก processor (M4) | M | ภายใน worker | ไม่ |
| 4 | ลด connection ของ feed (O4) | L | **stable core** — กลไก sync §3.1 | **ใช่** — คำถามเปิด (D8) |
| 5 | container `jobs-worker` (O5) | M | **stable core** — compose/runtime | **ใช่** — issue ข. #1641 |
| 6 | parity TS ↔ Python (M6) | S–M | ภายใน worker + test | ไม่ |

- 1 phase = 1 PR ขึ้นไป · ขนาดเป็นค่าประมาณ
- **แยก 2 issue (D1):**
  - **issue ก. — O1–O4 + ดูแลยาก (M1–M4, M6):** phase 0 → 1 → 2 → 3 → (4 ถ้าเคาะ, ดู §5 phase 4) · phase 6 ทำได้ทุกเมื่อ
  - **issue ข. — O5:** phase 5 · เริ่มหลัง phase 2 ของ issue ก. merge แล้ว (ใช้ `JobRunner`)
- `sync-worker` ยังเป็น process เดียว · ไม่ rewrite ทั้งก้อน

## 2. ข้อตัดสินใจ (owner)

| # | วันที่ | เรื่อง | ตัดสินใจ |
| --- | --- | --- | --- |
| D1 | 2026-12-03 | ลำดับ / การแยกงาน | **แยก 2 issue** — ก. O1–O4 (phase 0 → 1 → 2 → 3, phase 4 เป็นคำถามเปิด D8) · ข. O5 (phase 5) **รอ phase 2 เสร็จ** แล้วทำตามลำดับ |
| D2 | 2026-12-03 | ความล่าช้าจาก coalesce (phase 1) | **ยอมรับ** — aggregate บน public plane (occupancy, occupants, on_hand, เพดาน quota, stock, needs) ล่าช้าเพิ่มได้ไม่เกิน ช่วง flush + เวลา 1 รอบ flush (ปกติ ~1–2 วิ, วัดตาม AC-1.8) · ไม่แยก quota ไป flush ทันที |
| D3 | 2026-12-03 | `edge-users-copy` | **คงเป็น container แยก** ไม่ย้ายเข้า `sync-worker` หรือ `jobs-worker` |
| D4 | 2026-12-07 | วิธี track | **CR ไฟล์** — CR-270 (ร่างเดิม `draft-sync-worker-overhaul`) · ไม่ใช้ CR ของ #1492 (PR ปิดแล้ว) — ดู §9 |
| D5 | 2026-12-03 | phase 5 | ใช้ container Python **`jobs-worker`** แทน loop ใน SvelteKit ของ #1479 ฉบับ 2026-11-25 — **แทนที่** แนวทางใน #1479 ทั้งหมด (container ใหม่, internal route + token คงไว้ — ดู §5 phase 5) · #1479 ปิดแบบ not planned · งานอยู่ที่ issue ข. #1641 — ดู §6 |
| D6 | 2026-12-03 | checkpoint vs flush (FR-1.10) | **(a)** checkpoint ขยับได้ถึง seq ที่ aggregate ซึ่ง mark ไว้ flush สำเร็จแล้วเท่านั้น — worker ตายระหว่างรอ flush = replay change เดิมหลัง restart |
| D7 | 2026-12-03 | เกณฑ์ healthcheck + checkpoint batch (phase 2) | **ตั้งค่าเริ่มต้นไปก่อน** (ดู FR-2.11) · ค่าอ่านจาก env · ที่ประกาศค่าต้องมี comment ในโค้ดว่าเป็นค่าชั่วคราว รอปรับจากตัวเลข phase 0 |
| D8 | 2026-12-03 | phase 4 (O4) | **คำถามเปิด** ไว้ discuss ภายหลัง · ไม่อยู่ในลำดับงานตอนนี้ · ทางเลือกที่ research ไว้อยู่ใน §5 phase 4 |

## 3. สภาพปัจจุบัน (as-is, `develop` @ `88b169509`)

`sync-worker` ถือ 3 บทบาทใน process เดียว:

- **A. Projection** — long-poll `_changes` 1 feed ต่อ shelter DB + `registry` → `couch/processor.py` → `projectors/*` (pure) → `mongo/*` (`public_*`)
- **B. Inbound** — loop poll Mongo buffer ทุก 3–15 วิ แล้วเขียนลง CouchDB (`worker/src/worker/inbound/*`: donations, donation_photos, volunteer_*, shift_responses, external_bookings, search_audit, m5_transfers, m6_withdrawals)
- **C. Scheduled** — retention ทุก 300 วิ (retention, quota expiry, photo sweep, role grants) · M5/M6 sync tick → FastAPI · print housekeeping → SvelteKit

**Diagram A — as-is: process `sync-worker`** (เส้นแดง = จุด overhead/ดูแลยาก)

```mermaid
flowchart LR
  subgraph COUCH["CouchDB central"]
    REG[("registry")]
    SDB[("shelter DB × N")]
  end

  subgraph SW["sync-worker · 1 process"]
    MAIN["main.py<br/>สร้าง task ด้วยมือ 11 ตัว<br/>ไม่มี supervision (M1)"]
    BOOT["maybe_bootstrap()<br/>บล็อกทุก task จนจบ (M3)"]
    LIS["listeners/registry.py<br/>1 long-poll feed ต่อศูนย์ (O4)"]
    PROC["couch/processor.py<br/>process_change if/elif (M4)"]
    REF["refresh_* ต่อ change<br/>occupancy · occupants · on_hand<br/>quota · stock · needs"]
    CP["checkpoint<br/>save ทุก change (O3)"]
    INB["inbound/* 9 loop<br/>โครงซ้ำกัน (M5)"]
    SCH["retention / quota expiry<br/>photo sweep / role grants<br/>m5/m6 tick / print housekeeping"]
  end

  MONGO[("MongoDB<br/>public_* + buffer")]
  FAPI["FastAPI"]
  SK["SvelteKit<br/>/api/internal/*"]
  HC["Docker HEALTHCHECK<br/>worker-healthcheck<br/>ดูแค่ print OK file (M2)"]

  MAIN --> BOOT --> LIS & INB & SCH
  REG -- "_changes" --> LIS
  SDB -- "_changes" --> LIS
  LIS --> PROC --> REF
  REF -- "_all_docs ทั้ง DB<br/>2–6 รอบต่อ change (O1)" --> SDB
  REF -- "upsert ทีละแถว (O2)" --> MONGO
  PROC --> CP --> MONGO
  INB -- "poll 3–15 วิ" --> MONGO
  INB -- "put" --> SDB
  SCH --> SDB
  SCH --> FAPI
  SCH --> SK
  HC -.-> SCH

  linkStyle 8,9,10 stroke:#d33,stroke-width:2px
```

### 3.1 Overhead

| # | ต้นเหตุ | หลักฐาน | ผลกระทบ |
| --- | --- | --- | --- |
| O1 | ทุก change สแกน shelter DB ทั้งก้อน (`_all_docs?include_docs`) | evacuee 1 change = 2 รอบ (`mongo/shelter.py:65` `refresh_occupancy`, `mongo/occupant.py:24` `refresh_shelter_occupants`) · `stock_ledger` (reason=donation) 1 แถว ≈ 4–6 รอบ (on_hand, `quota/reconcile.py`, stock, needs + catalog) · donation / campaign / supply_item re-project needs ทั้งศูนย์ | bulk import / check-in / รับของ = O(N²) |
| O2 | upsert occupant ทีละแถวทุก change | `mongo/occupant.py` | Mongo write หลักพันต่อ change |
| O3 | checkpoint บันทึกทุก change | `couch/checkpoint.py` `save_checkpoint` = `find_one` + `save` | 2 round-trip ต่อ change |
| O4 | long-poll 1 feed ต่อศูนย์ | `listeners/registry.py`, cap `COUCH_FEED_MAX_CONNECTIONS=500` (`config.py`) | connection/memory โตตามจำนวนศูนย์ |
| O5 | container ที่เป็นแค่ timer | `import-worker`, `shelter-close-worker` (Node ทั้ง runtime) | RAM ต่อ environment |

### 3.2 ดูแลยาก

| # | ปัญหา | หลักฐาน |
| --- | --- | --- |
| M1 | task ประกาศด้วยมือ ไม่มี supervision / heartbeat ต่อ loop · `registry-watch` ไม่ถูกเก็บ reference และไม่ถูก cancel ตอน shutdown | `main.py`, `listeners/registry.py:91` |
| M2 | healthcheck ไม่ตรวจงาน sync — `worker-healthcheck` → `printing/healthcheck.py` ดูแค่ OK file ของ print housekeeping, คืน healthy ถ้าไม่ได้ตั้งค่า · feed ค้าง / checkpoint ไม่ขยับ Docker ไม่รู้ | `worker/Dockerfile:24`, `pyproject.toml` |
| M3 | bootstrap บล็อกงานอื่น — รอ `maybe_bootstrap()` จบก่อนสร้าง task inbound / retention / role grants · bump `PROJECTION_VERSION` = donation ไม่ลง CouchDB และ role หมดอายุไม่ถูกถอดจน re-projection เสร็จ | `main.py:74` |
| M4 | `process_change` เป็น if/elif ยาว ปน gate (cancelled/external/closed/audit) + dispatch + side effect | `couch/processor.py:143` |
| M5 | inbound loop โครงเดียวกัน (หาแถวค้าง → apply → mark synced) เขียนซ้ำทุก buffer | `inbound/*` |
| M6 | logic port จาก TS (`donation_close.py` ← `donation-batch.ts`, `point-receipts.ts`) มี parity test เฉพาะ needs | `tests/test_needs_parity.py` |

## 4. โครงสร้างเป้าหมาย

```
worker/src/worker/
  runtime/      JobRunner (periodic + supervised + heartbeat), health, settings
  couch/        client, feeds, checkpoint (batched)
  projection/
    gate.py       cancelled / external / closed / audit
    handlers/     1 ไฟล์ต่อ doc type → คืน effects (upsert/delete + mark dirty)
    refresher.py  coalesce ต่อศูนย์ + สแกนรอบเดียวป้อนทุก aggregate
    projectors/   pure function (คงเดิม)
    sinks/        mongo writes (bulk_write)
  inbound/      BufferDrain base + handler ต่อ buffer
  scheduled/    retention, quota expiry, role grants, photo sweep, m5/m6 tick
  cli/
```

การย้ายไฟล์ทำในแต่ละ phase ที่เกี่ยวข้อง ไม่ทำ big-bang move

**Diagram B — target: process `sync-worker` หลัง phase 1–3** (ตัวเลขในวงเล็บ = phase ที่สร้าง)

```mermaid
flowchart LR
  subgraph COUCH["CouchDB central"]
    REG[("registry")]
    SDB[("shelter DB × N")]
  end

  subgraph SW["sync-worker · 1 process"]
    RUN["runtime/JobRunner (2)<br/>loop แยกต่อ job · restart เมื่อ crash<br/>heartbeat ต่อ job"]

    subgraph PJ["projection"]
      FEED["couch/feeds<br/>_changes ต่อศูนย์<br/>(phase 4: _db_updates + pool)"]
      GATE["gate.py (3)<br/>cancelled · external · closed · audit"]
      HND["handlers/ (3)<br/>@handles(doc type)<br/>คืน effects"]
      DIRTY["dirty set (1)<br/>shelter → {occupancy, occupants,<br/>on_hand, quota_settle, stock, needs}"]
      RFR["refresher.py (1)<br/>flush ทุก ~1–2 วิ<br/>สแกน 1 รอบ/ศูนย์ · cache catalog"]
      PRJ["projectors/<br/>pure (คงเดิม)"]
      SINK["sinks/ (1)<br/>bulk_write · occupants diff"]
      CPB["checkpoint batch (2)<br/>ทุก N change / T วิ"]
    end

    BOOT["bootstrap job (2)<br/>รันคู่ขนาน ไม่บล็อก"]
    DRAIN["inbound/BufferDrain (2)<br/>handler ต่อ buffer"]
    SCH["scheduled/<br/>retention · quota expiry<br/>photo sweep · role grants · m5/m6 tick"]
    HEALTH["runtime/health (2)<br/>heartbeat สด + feed lag ≤ เกณฑ์"]
  end

  MONGO[("MongoDB<br/>public_* + buffer")]
  FAPI["FastAPI"]
  HC["Docker HEALTHCHECK"]

  RUN --> FEED & BOOT & DRAIN & SCH
  REG & SDB -- "_changes" --> FEED
  FEED --> GATE --> HND
  HND -- "upsert/delete" --> SINK
  HND -- "mark dirty" --> DIRTY --> RFR
  RFR -- "_all_docs 1 รอบ/ศูนย์/flush" --> SDB
  RFR --> PRJ --> SINK --> MONGO
  RFR -- "flush สำเร็จ → safe seq ต่อ DB (FR-1.10)" --> CPB --> MONGO
  DRAIN -- "poll (index synced_to_couch)" --> MONGO
  DRAIN -- "put" --> SDB
  SCH --> SDB
  SCH --> FAPI
  RUN -.-> HEALTH
  HC -.-> HEALTH
```

**Diagram C — phase 1: coalesce ต่อศูนย์** (ตัวอย่าง bulk check-in 300 คนในศูนย์เดียว)

```mermaid
sequenceDiagram
  participant F as _changes feed
  participant H as handler (evacuee)
  participant D as dirty set
  participant R as refresher
  participant C as shelter DB
  participant M as MongoDB

  loop 300 changes ภายในช่วง flush
    F->>H: change
    H->>M: upsert projection ของ doc นั้น
    H->>D: mark shelter {occupancy, occupants}
  end
  Note over D: dedupe — ศูนย์เดียว = 1 entry
  R->>D: ทุก ~1–2 วิ: ดึงศูนย์ที่ dirty
  R->>C: _all_docs?include_docs (1 รอบ)
  R->>R: on_hand → quota settle → stock → needs<br/>(เฉพาะ aggregate ที่ถูก mark)
  R->>M: bulk_write (occupants แบบ diff)
  Note over F,M: เดิม: 300 × 2 = 600 full scan · ใหม่: 1 full scan ต่อรอบ flush
```

**Diagram D — container ต่อ environment** (ปัจจุบัน → หลัง phase 5)

```mermaid
flowchart TB
  subgraph NOW["ปัจจุบัน (central)"]
    direction LR
    A1["sync-worker<br/>Python<br/>projection + inbound + scheduled<br/>+ print housekeeping"]
    A2["edge-users-copy<br/>Python"]
    A3["import-worker<br/>Node timer"]
    A4["shelter-close-worker<br/>Node timer"]
  end

  subgraph NEXT["หลัง phase 5 (central)"]
    direction LR
    B1["sync-worker<br/>Python<br/>projection + inbound + scheduled"]
    B2["edge-users-copy<br/>Python (คงเดิม, D3)"]
    B3["jobs-worker<br/>Python · JobRunner<br/>import-shelter · shelter-close<br/>print-housekeeping"]
  end

  SK["SvelteKit<br/>/api/internal/* (คงเดิม)<br/>lease/chunk CR-243 · import CR-123/126"]

  A3 & A4 -- "POST" --> SK
  A1 -- "POST housekeeping" --> SK
  B3 -- "POST + token" --> SK
  NOW ==> NEXT
```

- worker image เดียวกัน (`worker/Dockerfile`) ใช้ 3 entrypoint: `sync-worker`, `edge-users-copy`, `jobs-worker`
- edge appliance (`docker-compose.edge.yml`) ไม่มี worker ใดอยู่แล้ว (ไม่มี FastAPI / Mongo / sync / import worker) → **ไม่เพิ่ม `jobs-worker` ที่ edge** · import / close / print housekeeping เป็นงานของ central เท่านั้น

### 4.1 Container บน production + ช่องทางเชื่อมต่อ

อ้างอิง `docker-compose.production.yml` + `nginx/nginx.conf` บน `develop` · ซ้าย = ingress, ขวา = ลึก · เลขบนเส้นอธิบายในตารางใต้ภาพ

**Diagram E — ส่วนที่เหมือนเดิมทั้งก่อนและหลัง phase 5** (phase 0–4 ไม่เพิ่ม/ลด container)

![Diagram E](assets/worker-containers-shared.png)

**Diagram F — ส่วนที่เปลี่ยนใน phase 5 (#1641):** ตัวตั้งเวลาที่เรียก `frontend` รวมเป็น `jobs-worker` ตัวเดียว · `import-worker`, `shelter-close-worker` ถูกลบทั้ง container · print housekeeping ย้ายออกจาก `sync-worker` เฉพาะ task — `sync-worker` (compose service `worker`) ยังรันต่อ

![Diagram F](assets/worker-containers-jobs.png)

| | ก่อน | หลัง phase 5 |
| --- | --- | --- |
| container ที่รันตลอด (`docker-compose.production.yml`) | 9 | 8 |
| container ที่รันตลอด (`docker-compose.production.no-nginx.yml`) | 8 | 7 |

ไม่นับ `couchdb-init` (`restart: "no"`, รันครั้งเดียว)

## 5. Requirements ราย phase

### 5.0 spec ที่ต้องแก้ก่อนเริ่ม phase 1–2

ข้อความใน `docs/data/couchdb-mongodb-sync.md` ที่จะไม่ตรงกับพฤติกรรมหลัง phase 1–2 · แก้ใน PR ของ phase นั้น (ก่อนโค้ด) โดยอ้าง CR นี้ (§9):

| ที่ | ข้อความปัจจุบัน | แก้เป็น | phase |
| --- | --- | --- | --- |
| §3.1 bullet "แต่ละ change" | แต่ละ change → projector → upsert/ลบ | projection ของ doc ยัง upsert/ลบต่อ change · aggregate (occupancy, occupants, on_hand, quota settle, stock, needs) mark dirty แล้วคำนวณรวมต่อศูนย์ทุกรอบ flush | 1 |
| §3.1 bullet "near-realtime" | near-realtime (วินาที) | เพิ่ม: aggregate ล่าช้าเพิ่มได้ไม่เกินช่วง flush + เวลา 1 รอบ flush (D2) | 1 |
| §3.1 bullet "checkpoint" | เก็บ `last_seq` ต่อ db … resume จุดเดิม | checkpoint ขยับได้ถึง safe seq ที่ aggregate flush สำเร็จแล้วเท่านั้น (FR-1.10) และบันทึกแบบ batch (FR-2.5) · restart แล้ว replay change หลัง checkpoint (handler idempotent) | 1, 2 |
| §8 bullet "checkpoint" | `{db, last_seq}` แหล่งความจริงเดียว | คง shape `{db, last_seq}` เดิม · เพิ่มว่าค่าอาจตามหลัง change ล่าสุดได้ไม่เกิน N change / T วิ + รอบ flush | 2 |
| §8 bullet "sync worker" | 3 loop | runtime กลาง `JobRunner` (projection, inbound, scheduled) · bootstrap ไม่บล็อก inbound/scheduled (FR-2.4) | 2 |

### Phase 0 — baseline

- **FR-0.1** — log/counter ต่อ DB: change ต่อวินาที
- **FR-0.2** — counter: จำนวน full scan (`_all_docs?include_docs`) ต่อ change
- **FR-0.3** — checkpoint lag = `CouchClient.db_update_seq` − `last_seq` ที่บันทึก ต่อ DB
- **FR-0.4** — gauge: จำนวน feed ที่เปิดอยู่
- **FR-0.5** — บันทึก RAM/CPU ของทุก container ผ่าน `docker stats`
- **FR-0.6** — scenario บน staging profile (`pnpm seed`, ~1k คน): bulk import 300 คน · bulk import 3,000 คน · bulk check-in · รับของบริจาคเป็นชุด
- metric ต้องเบา (log/counter ใน process) — ไม่เพิ่ม dependency (Prometheus ฯลฯ)

**Acceptance (phase 0)**
- [ ] AC-0.1 ตาราง baseline ของทุก scenario × ทุก metric โพสต์เป็น comment ใน #1602
- [ ] AC-0.2 metric ปิด/ลดระดับได้ด้วย log level โดยไม่แก้โค้ด

### Phase 1 — ตัดการสแกนซ้ำ (O1, O2)

- **FR-1.1** — handler ห้ามเรียก refresh aggregate เอง · ให้ mark shelter dirty พร้อมชุด aggregate ที่ต้องคำนวณใหม่: `occupancy`, `occupants`, `on_hand`, `quota_settle`, `stock`, `needs`
- **FR-1.2** — `refresher` flush ทุก ~1–2 วิ (ค่าตั้งผ่าน env) · ต่อศูนย์ที่ dirty **สแกน DB รอบเดียว** แล้วป้อนทุก aggregate ที่ถูก mark
- **FR-1.3** — ลำดับคำนวณคงเดิม: `on_hand` → settle quota → `stock` → `needs`
- **FR-1.4** — `catalog` อ่านครั้งเดียวต่อรอบ flush (cache ภายในรอบ)
- **FR-1.5** — occupants เขียนแบบ diff (upsert เฉพาะแถวที่เปลี่ยน, delete แถวที่หายไป) ด้วย `bulk_write` ครั้งเดียวต่อศูนย์
- **FR-1.6** — error ของศูนย์หนึ่งต้องไม่หยุด flush ของศูนย์อื่น · ศูนย์ที่ error ยังคง dirty ให้รอบถัดไปลองใหม่
- **FR-1.7** — ครอบคลุม path: change ปกติ, delete (id prefix), ศูนย์ปิด (`_process_closed_shelter_change`)
- **FR-1.8** — `_reproject_shelter_database` และ bootstrap ไม่เปลี่ยนพฤติกรรม
- **FR-1.9** — Mongo output shape ไม่เปลี่ยน → **ไม่ bump `PROJECTION_VERSION`**
- **FR-1.10** (D6) — checkpoint ของ DB หนึ่งขยับได้ถึง seq ที่ aggregate ทุกตัวซึ่ง change ≤ seq นั้น mark ไว้ **flush สำเร็จแล้ว** เท่านั้น · worker ตายระหว่างรอ flush → restart แล้ว replay change เดิม → mark dirty ใหม่ → flush · dirty set อยู่ใน memory ได้ ไม่ต้อง persist
- **FR-1.11** — ศูนย์ที่ flush error (FR-1.6) ทำให้ checkpoint ของ DB นั้นไม่ขยับจน flush สำเร็จ · log warning ทุกรอบที่ยังค้าง · error ติดกันเกิน `REFRESH_MAX_FAILED_ROUNDS` (ค่าเริ่มต้น 10, ชั่วคราวตาม D7) → log error · ถ้า checkpoint ค้างนานเกินเกณฑ์ feed stall (FR-2.11) healthcheck จะคืน unhealthy (FR-2.3) — ไม่ข้าม seq เอง
- **FR-1.12** — โครง dirty set: `shelter → {aggregates: set, db_seq: {db: seq สูงสุดที่ mark}}` · handler mark หลังประมวลผล change เสร็จ · ต่อ DB เก็บ `processed_seq` = seq ล่าสุดที่ handler ทำเสร็จ (feed ต่อ DB เป็นลำดับเดียว จึงเพิ่มขึ้นทางเดียว)
- **FR-1.13** — flush เริ่มด้วยการ **สลับ** dirty set (snapshot ของเดิม, แทนด้วยชุดว่าง) และจด `processed_seq` ของทุก DB ณ ตอนสลับ · mark ที่เข้ามาระหว่าง flush ลงชุดใหม่ → ถูก flush รอบถัดไป ไม่หาย · ศูนย์ใน snapshot ที่ error ถูก merge กลับเข้าชุดใหม่ (รวม `db_seq` เดิม)
- **FR-1.14** — safe seq ของ DB = `processed_seq` ที่จดตอนสลับ ถ้าทุกศูนย์ใน snapshot ที่มี `db_seq` ของ DB นั้น flush สำเร็จ · ถ้ามีศูนย์ error ให้คง safe seq เดิม · checkpoint เขียนได้ไม่เกิน safe seq
- **FR-1.15** — รอบ flush ไม่ซ้อนกัน · ถ้ารอบนานเกินช่วง flush ให้รอบถัดไปเริ่มทันทีหลังรอบเดิมจบ · log เวลาต่อรอบ (ใช้ใน AC-1.8)

**ไม่อยู่ใน phase นี้:** สแกนเฉพาะ type ผ่าน Mango index (ต้องแก้ provisioner ของ shelter DB)

**Acceptance (phase 1)**
- [ ] AC-1.1 test เดิมของ processor/projector ผ่านทั้งหมด
- [ ] AC-1.2 test ใหม่ของ refresher: N change ของศูนย์เดียวในรอบ flush เดียว → สแกน 1 ครั้ง
- [ ] AC-1.3 test ลำดับ `on_hand` → quota settle → `stock` → `needs`
- [ ] AC-1.4 test ศูนย์ A error → ศูนย์ B ยัง flush สำเร็จ และ A ยัง dirty
- [ ] AC-1.5 test occupants diff: ไม่มีการเปลี่ยน = 0 write
- [ ] AC-1.6 test FR-1.10: process หยุดหลัง mark dirty ก่อน flush → checkpoint ยังไม่ข้าม seq นั้น · restart แล้ว replay → aggregate ถูกต้อง
- [ ] AC-1.7 test FR-1.13: mark ระหว่าง flush → ไม่หาย, ถูก flush รอบถัดไป · checkpoint ไม่ข้าม seq ของ mark นั้นจนกว่าจะ flush
- [ ] AC-1.8 scenario bulk import 3,000 คน (FR-0.6): บันทึกเวลาต่อรอบ flush สูงสุด และความล่าช้า aggregate (change เข้า → aggregate ใน Mongo) โพสต์ใน #1602 — ใช้ยืนยัน/ปรับ D2
- [ ] AC-1.9 test FR-1.11: ศูนย์ error เกิน `REFRESH_MAX_FAILED_ROUNDS` → log error, checkpoint ไม่ขยับ
- [ ] AC-1.10 ตัวเลข scan ต่อ change และเวลา bulk import เทียบ baseline โพสต์ใน #1602

### Phase 2 — runtime กลาง + healthcheck (M1, M2, M3, M5, O3)

- **FR-2.1** — `JobRunner`: loop แยกต่อ job, fixed-period, try/except ต่อ job, restart เมื่อ crash, heartbeat ต่อ job · ต่อยอดจาก `worker/src/worker/jobs/runner.py` บน branch `feat/1479-jobs-worker`
- **FR-2.2** — ย้ายทุก task ใน `main.py` + `registry-watch` เข้า runner · shutdown ต้อง cancel ทุก task (รวม `registry-watch`)
- **FR-2.3** — healthcheck ใหม่แทน `printing/healthcheck.py`: unhealthy เมื่อ heartbeat ของ job ใดเก่าเกินเกณฑ์ **หรือ** feed ใด stall เกินเกณฑ์ (FR-2.11)
- **FR-2.3a** — ส่งสถานะข้ามโปรเซส: `worker-healthcheck` เป็นโปรเซสแยก (`worker/Dockerfile` `HEALTHCHECK … CMD worker-healthcheck`) จึงอ่าน memory ของ worker ไม่ได้ · runner เขียน **heartbeat file ต่อ job** (epoch ms) และ **progress file ต่อ feed** (`{last_checkpoint_at, lag}`) ใน `WORKER_HEALTH_DIR` (ค่าเริ่มต้น `/tmp/worker-health`) · ใช้รูปแบบเดียวกับ OK file ของ `jobs/runner.py` บน `feat/1479-jobs-worker` และ `printing/housekeeping.py` (เขียนทับทุกรอบ, ลบไฟล์เก่าตอน start เพราะ `/tmp` รอด `docker restart`) · `worker-healthcheck` อ่านไฟล์เหล่านี้อย่างเดียว
- **FR-2.3b** — ผู้รับผลเมื่อ unhealthy: `restart: unless-stopped` ไม่ restart ตาม health status และไม่มี service ใด `depends_on: condition: service_healthy` ของ worker · จึงให้ runner มี **watchdog ในโปรเซส**: job ที่ heartbeat เก่าเกินเกณฑ์ → runner restart job นั้น (FR-2.1) · ถ้า restart แล้วยังค้างเกิน 2 รอบเกณฑ์ หรือ feed stall → process exit code ≠ 0 → Docker restart ตาม `unless-stopped` · Docker HEALTHCHECK เป็นสัญญาณให้คนดู (`docker ps`, monitoring) ไม่ใช่กลไก restart
- **FR-2.4** — bootstrap รันเป็น job แยก · inbound, retention, role grants, scheduled เริ่มทันทีไม่รอ bootstrap · **feed ของ projection ยังรอ bootstrap จบเหมือนเดิม** (bootstrap จด `update_seq` ก่อนสแกนแล้ว `save_checkpoint` หลังสแกน — `couch/bootstrap.py` · ถ้า tail เปิดพร้อมกัน tail จะเริ่มจาก checkpoint เก่าแล้ว bootstrap เขียนทับให้ถอยหลังได้) · healthcheck ไม่นับ feed stall ระหว่าง bootstrap
- **FR-2.4a** — `save_checkpoint` ต้องไม่ถอยหลัง: เขียนเฉพาะเมื่อ seq ใหม่ > ค่าที่บันทึก (เทียบเลขนำหน้าของ seq บน single node) · ยกเว้น `--bootstrap` ที่ตั้งใจ reset
- **FR-2.5** — checkpoint แบบ batch: บันทึกทุก N change หรือทุก T วิ (อย่างใดถึงก่อน) ด้วย upsert ครั้งเดียว
- **FR-2.6** — checkpoint batch ต้องคง semantics ของ audit copy: `AuditCopyIncomplete` ต้องไม่ให้ checkpoint ข้าม seq ที่ copy ไม่สำเร็จ
- **FR-2.7** — ตรวจและบันทึกว่าทุก handler replay ซ้ำได้ (idempotent) เพราะ batch ทำให้ replay หลัง restart ยาวขึ้น
- **FR-2.8** — `BufferDrain` base สำหรับ inbound loop (หาแถวค้าง → apply → mark synced) · ย้าย inbound ทุกตัวมาใช้
- **FR-2.9** — ทุก buffer collection ต้องมี index บน `synced_to_couch`
- **FR-2.10** — phase 2 ต้อง merge **ก่อนหรือพร้อม** การถอด print housekeeping ออกจาก `sync-worker` (phase 5) — กัน healthcheck ว่าง
- **FR-2.11** (D7) — ค่าเริ่มต้นชั่วคราว อ่านจาก env · ที่ประกาศค่าในโค้ดต้องมี comment ว่า "ค่าชั่วคราว — ปรับจากตัวเลข phase 0 (#1602)":

| ค่า | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- |
| heartbeat staleness | 3× period ของ job (ขั้นต่ำ 60 วิ) | job ไม่ส่ง heartbeat นานเกินนี้ = unhealthy |
| feed stall | 300 วิ | DB ที่ checkpoint lag > 0 และ checkpoint ไม่ขยับนานเกินนี้ = unhealthy · ใช้เวลาแทนจำนวน seq เพราะ bulk import ทำให้ lag พุ่งได้ตามปกติ |
| checkpoint batch N / T | 100 change / 5 วิ | บันทึก checkpoint เมื่อถึงอย่างใดอย่างหนึ่งก่อน (ภายใต้ FR-1.10) |

ค่าเพิ่มเติมที่ phase 2 อ่านจาก env (ชื่อ env ครบทุกตัว) ดู **Amendment A1** ท้ายเอกสาร

**Acceptance (phase 2)**
- [ ] AC-2.1 test runner: job crash → restart · heartbeat อัปเดตทุกรอบ · shutdown cancel ครบ
- [ ] AC-2.2 จำลอง feed ค้าง → `worker-healthcheck` (โปรเซสแยก อ่านจาก `WORKER_HEALTH_DIR`) คืน unhealthy
- [ ] AC-2.2a จำลอง job ค้าง → runner restart job · ยังค้าง → process exit ≠ 0
- [ ] AC-2.2b ไฟล์ heartbeat เก่าจาก run ก่อนถูกลบตอน start (probe แรกไม่หลอกว่า healthy)
- [ ] AC-2.3 bump `PROJECTION_VERSION` แล้ว inbound + role grants ยังเดินระหว่าง re-projection
- [ ] AC-2.4 test `AuditCopyIncomplete` → checkpoint ไม่ข้าม seq นั้น
- [ ] AC-2.5 test inbound เดิมทั้งหมดผ่านหลังย้ายเข้า `BufferDrain`
- [ ] AC-2.6 test bootstrap: inbound เริ่มก่อน bootstrap จบ · feed ของ projection เริ่มหลัง bootstrap จบ · checkpoint ไม่ถอยหลัง (FR-2.4a)

### Phase 3 — แยก processor (M4)

- **FR-3.1** — แยก gate (cancelled / external / closed / audit) เป็น `projection/gate.py`
- **FR-3.2** — handler registry (เช่น `@handles("evacuee")`) 1 ไฟล์ต่อ doc type
- **FR-3.3** — handler คืน effects (upsert / delete / mark dirty) — ไม่เรียก Mongo ตรง · sink เป็นตัว apply
- **FR-3.4** — ไม่เปลี่ยนพฤติกรรม · `worker/tests/test_processor.py` เป็น regression suite

**Acceptance (phase 3)**
- [ ] AC-3.1 test เดิมผ่านทั้งหมดโดยไม่แก้ assertion
- [ ] AC-3.2 handler test ได้โดยไม่ mock I/O (assert บน effects)

### Phase 4 — ลด connection ของ feed (O4) · stable core · **คำถามเปิด (D8)**

ยังไม่อยู่ในลำดับงาน — เก็บไว้ discuss ภายหลัง · เมื่อเคาะแล้วต้องบันทึกใน CR นี้ (Decision log + แก้ §5 phase 4) ก่อนเริ่ม และแก้ `docs/data/couchdb-mongodb-sync.md` §3.1 ก่อนโค้ด

**สภาพตอนนี้:** `tail_database` (`couch/changes.py`) เปิด `_changes` แบบ continuous 1 connection ค้างต่อ DB · ฟังเฉพาะศูนย์ที่ยังมีคนบน public plane (`list_listened_shelters`, CR-183) + `registry` (+ `catalog` ถ้าเปิด audit diff) · เกิน 80% ของ `COUCH_FEED_MAX_CONNECTIONS=500` มี log warning · change เข้ามาก็ประมวลผลทันที (ปกติไม่ถึงวินาที)

**คำถามที่ต้องตอบ:** (1) ใช้เงื่อนไขอะไรสั่งเริ่ม เช่น จำนวนศูนย์ที่ฟัง ≥ x% ของ cap หรือ RAM ของ worker จาก phase 0 เกิน y · (2) เลือกทางไหนจากตารางด้านล่าง

| ทาง | วิธี | connection | latency ปกติ | ต้นทุนตอนว่าง | ความเสี่ยง / ต้องตรวจ |
| --- | --- | --- | --- | --- | --- |
| A. `_db_updates` + pool | 1 feed `_db_updates` บอกว่า DB ไหนเปลี่ยน → pool (เช่น 8) ดึง `_changes?feed=normal&since=` เฉพาะ DB นั้น | ~10 | ใกล้เดิม | ~0 | ต้องตรวจว่าใช้ได้บน `couchdb:3.5` single node (อาจต้องมี `_global_changes`) · ถ้า feed นี้หลุด ต้อง rescan ทุก DB |
| B. sequential (round-robin) | loop เดียววนทุก DB ที่ฟัง เรียก `_changes?feed=normal&since=<checkpoint>&limit=N` ทีละ DB แล้วนอนสั้นๆ | 1 (หรือ pool เล็ก) | ∝ จำนวนศูนย์ × RTT ต่อรอบ | N request ต่อรอบ แม้ไม่มี change | โค้ดง่ายสุด ไม่ต้องพึ่ง feature พิเศษ · ศูนย์เยอะ = รอบยาว ศูนย์ที่ bulk import อาจกินเวลารอบ (ต้องจำกัด `limit`) |
| C. sequential + `_dbs_info` | เหมือน B แต่ต้นรอบยิง `POST /_dbs_info` (≤100 DB ต่อ request, ค่า `max_db_number_for_dbs_info_req`) เทียบ `update_seq` กับ checkpoint → ดึง `_changes` เฉพาะ DB ที่เปลี่ยน | 1 (หรือ pool เล็ก) | ∝ จำนวนศูนย์ ÷ 100 + DB ที่เปลี่ยน | ~N/100 request ต่อรอบ | ต้องตรวจว่า `update_seq` จาก `_dbs_info` เทียบกับ `last_seq` จาก `_changes` ได้ตรงบน single node (บน cluster seq เป็น opaque string) |
| D. hybrid | continuous feed เฉพาะศูนย์ที่ active (มี change ใน X นาที) · ศูนย์เงียบใช้ B/C | ∝ ศูนย์ active | เดิมสำหรับศูนย์ active | ต่ำ | 2 กลไกคู่กัน · logic ย้ายศูนย์ระหว่าง 2 โหมด |
| E. ไม่เปลี่ยนกลไก | เพิ่ม cap / `nofile` หรือแยก worker เป็นหลาย process ตามช่วงศูนย์ | เท่าเดิม | เดิม | เดิม | ไม่แตะ stable core · RAM โตตามจำนวนศูนย์เหมือนเดิม |

- ทุกทางต้องคง FR-1.10 (checkpoint ต่อ DB) และ gate/handler เดิม — เปลี่ยนเฉพาะชั้น `couch/feeds`
- phase 0 FR-0.4 (จำนวน feed) + FR-0.5 (RAM) คือข้อมูลที่ใช้ตัดสิน

### Phase 5 — container `jobs-worker` (O5) · stable core (D5)

issue ข. #1641 (D1) · เริ่มหลัง phase 2 merge แล้ว · แทนแนว "loop ใน SvelteKit" ของ #1479 ฉบับ 2026-11-25

- **FR-5.1** — container ใหม่ `jobs-worker`: Python, ใช้ package `worker/` และ `worker/Dockerfile` เดียวกับ `sync-worker` / `edge-users-copy` · entrypoint ใหม่ `uv run --project worker jobs-worker`
- **FR-5.2** — รับ 3 job: `import-shelter`, `shelter-close`, `print-housekeeping` · loop แยกต่อ job บน `JobRunner` (phase 2)
- **FR-5.3** — ทำหน้าที่ตั้งเวลา + เรียก `/api/internal/...` route เดิมของ SvelteKit เท่านั้น · ไม่ย้าย logic · ไม่แตะ lease/chunk (CR-243) และ import (CR-123/126)
- **FR-5.4** — ลบ `frontend/server/shelter-import-worker.mjs`, `shelter-close-worker.mjs` และ service `import-worker`, `shelter-close-worker`
- **FR-5.5** — ถอด print housekeeping task + env ออกจาก `sync-worker` · ย้าย `printing/housekeeping.py` ไปใช้ใน `jobs-worker`
- **FR-5.6** — แก้ compose ทั้ง 5 ไฟล์ที่มี service ทั้งสอง (`docker-compose.yml`, `.staging`, `.staging.no-nginx`, `.production`, `.production.no-nginx`) และ `.env.example` · env `*_WORKER_TOKEN`, `PRINT_HOUSEKEEPING_TOKEN` ย้ายไป service ใหม่
- **FR-5.7** — internal route + token คงไว้ · nginx deny `/api/internal/` ตามเดิม · **ต่างจาก #1479 ฉบับ 2026-11-25** ที่สั่งลบ route เหล่านี้ (D5 แทนที่ข้อนั้น)
- **FR-5.8** — `jobs-worker` อยู่เฉพาะ compose ของ central (5 ไฟล์ใน FR-5.6) · **ไม่เพิ่มใน `docker-compose.edge.yml`** (edge ไม่มี worker ใดอยู่แล้ว) · ไม่มี env `JOBS_ENABLED`
- **FR-5.9** — `edge-users-copy` คงเป็น container แยก (D3)

ผลต่อ container ต่อ env: `sync-worker` + `edge-users-copy` + `jobs-worker` (ลด 1 จากปัจจุบัน)

**Acceptance (phase 5)**
- [ ] AC-5.1 import / close / print housekeeping ทำงานครบบน staging หลังถอด container Node
- [ ] AC-5.2 healthcheck ของ `jobs-worker` ล้มเมื่อ job ใด heartbeat เก่าเกินเกณฑ์
- [ ] AC-5.3 `docker-compose.edge.yml` ไม่มี service `jobs-worker` และ edge ยัง `up -d` ได้ตามเดิม

### Phase 6 — parity TS ↔ Python (M6)

- **FR-6.1** — golden fixture เป็น JSON ใช้ร่วมกัน รันได้ทั้ง Vitest และ pytest
- **FR-6.2** — ครอบคลุม `donation_close`, quota, occupancy

**Acceptance (phase 6)**
- [ ] AC-6.1 fixture เดียวกันผ่านทั้งสองฝั่ง · เปลี่ยน logic ฝั่งเดียวแล้ว test อีกฝั่งล้ม

## 6. Why

- **phase 1 มาก่อน:** ต้นทุนหลักคือการสแกนทั้ง DB ต่อ change (O1) ไม่ใช่จำนวน container — แก้ตรงนี้ได้ผลมากสุดและไม่เปลี่ยน Mongo shape (แต่ต้องแก้คำบรรยายกลไกใน spec — §5.0)
- **phase 4 เป็นคำถามเปิด:** เปลี่ยนกลไก feed เป็น stable core ความเสี่ยงสูง — ทำเมื่อข้อมูลบอกว่าคุ้ม
- **phase 5 รอ phase 2:** ใช้ `JobRunner` + healthcheck ของ phase 2 · แยกเป็น issue ข. ให้ review/merge ได้อิสระ
- **checkpoint หลัง flush (D6):** replay change เดิมถูกต้องเสมอเพราะ handler idempotent (FR-2.7) — ไม่ต้อง persist dirty set และไม่ต้อง re-project ทั้งศูนย์ตอน restart
- **`jobs-worker` แทน loop ใน SvelteKit (D5):**

| | loop ใน SvelteKit (#1479 ฉบับ 2026-11-25) | `jobs-worker` (เลือก) |
| --- | --- | --- |
| container ต่อ env | sync + edge-users-copy (ลด 2) | sync + edge-users-copy + jobs (ลด 1) |
| internal route + token | ลบทั้ง 3 | คงไว้ |
| HTTP hop | ไม่มี | มี (ใน network ของ compose) |
| cluster guard (`node:cluster`, `WEB_CONCURRENCY=3`) | ต้องทำ | ไม่ต้อง |
| กระทบ latency ของเว็บ | ต้องวัด | ไม่กระทบ |
| runner | เขียนใหม่ฝั่ง TS | ใช้ `JobRunner` ของ phase 2 |
| healthcheck | ปนกับ frontend | แยกต่อ container |

## 7. Rollback ราย phase

หลักร่วม: ไม่มี phase ใดเปลี่ยน shape ของ `_sync_checkpoints` (`{db, last_seq}`) หรือ `public_*` → revert deploy แล้วโค้ดเดิมอ่าน checkpoint ต่อได้ · checkpoint ใหม่ไม่เคยนำหน้าสิ่งที่ flush แล้ว (FR-1.10) → โค้ดเดิม resume แล้วอย่างแย่สุดแค่ replay ซ้ำ (idempotent)

| Phase | วิธี rollback | ข้อควรระวัง |
| --- | --- | --- |
| 0 | revert PR | metric อย่างเดียว ไม่มี state |
| 1 | revert PR · ไม่ต้อง bootstrap | aggregate ที่ flush แล้วถูกต้องอยู่แล้ว · โค้ดเดิม refresh ต่อ change ตามเดิม |
| 2 | revert PR · ไม่ต้อง bootstrap | index `synced_to_couch` (FR-2.9) เป็น additive คงไว้ได้ · ไฟล์ใน `WORKER_HEALTH_DIR` ถูกละเลย · Dockerfile HEALTHCHECK กลับเป็นของเดิมพร้อม revert |
| 3 | revert PR | refactor ล้วน (FR-3.4) |
| 4 | ตามทางที่เลือก (D8) — ต้องระบุตอนบันทึก | |
| 5 | revert PR ของ compose → container Node กลับมา | ลบ `shelter-import-worker.mjs` / `shelter-close-worker.mjs` (FR-5.4) ใน PR แยก **หลัง** AC-5.1 ผ่านบน staging เพื่อให้ revert compose อย่างเดียวพอ · lease (CR-243) กัน job ซ้อนช่วงสลับ |

## 8. สิ่งที่ไม่ทำ

- ไม่เพิ่ม queue (Redis/Kafka) — เกินโหลดปัจจุบัน
- ไม่เปลี่ยน Mongo เป็น replica set เพื่อใช้ change streams แทน poll buffer — poll ทุก 3 วิบน field ที่มี index ต้นทุนต่ำ
- ไม่ rewrite ทั้งก้อน / ไม่เปลี่ยนภาษา
- ไม่รวม `edge-users-copy` เข้า process อื่น

## 9. การติดตาม (D4)

- บันทึกด้วย **CR ไฟล์นี้** (`docs/changes/01-core/CR-270-sync-worker-overhaul.md`) · ไม่ใช้ CR ของ #1492 (PR ปิดแล้ว)
- ขอบเขตที่ CR นี้ครอบ = §2 D1–D8 + การแก้ spec ใน §5.0 (phase 1–2) + compose ของ phase 5
- approve แล้ว 2026-12-07: รันเลข CR-270 จาก `docs/changes/_index.md` บน `develop` · ย้ายเป็น `docs/changes/01-core/CR-270-sync-worker-overhaul.md` (diagram อยู่ `01-core/assets/worker-*.png`) · ลงแถวใน `_index.md` หมวด 01-core แล้ว
- PR ของแต่ละ phase อ้าง CR นี้ · แก้ `couchdb-mongodb-sync.md` ตาม §5.0 ใน PR ของ phase 1 / 2 พร้อมอัปเดต `updated:`
- phase 4 (D8) เคาะแล้ว → เพิ่มแถว Decision log + แก้ §5 phase 4 ใน CR นี้ก่อนเริ่ม
- ปิด CR (`status: done`) เมื่อ phase ที่อยู่ในลำดับงาน (0–3, 5, 6) merge ครบ

## 10. Checklist

- [x] รีวิว CR (Jackyzaz)
- [x] เลือกวิธี track = CR ไฟล์ (D4, 2026-12-07)
- [x] approve → CR-270 + ลง `_index.md` (2026-12-07)
- [x] ปิด #1479 (not planned) · แก้ body #1602 ให้ชี้มาแผนนี้และ #1641
- [ ] เปิด issue ก. (O1–O4) · issue ข. (O5) = #1641
- **issue ก.**
  - [ ] Phase 0 — baseline + ตารางผลใน #1602
  - [ ] Phase 1 — แก้ spec §5.0 + dirty set + refresher + occupants diff/`bulk_write` + checkpoint หลัง flush
  - [ ] Phase 2 — แก้ spec §5.0 + `JobRunner` + healthcheck + bootstrap ไม่บล็อก + checkpoint batch + `BufferDrain`
  - [ ] Phase 3 — `gate.py` + handler registry
  - [ ] Phase 4 — discuss คำถามเปิด D8 (ถ้าทำ → บันทึกก่อนเริ่ม)
  - [ ] Phase 6 — golden fixture parity
- **issue ข.**
  - [ ] Phase 5 — `jobs-worker` (หลัง phase 2)

## 11. อ้างอิง

- #1602 — issue ต้นทาง · #1641 — phase 5 (issue ข.) · #1479 — แนว loop ใน SvelteKit (ปิด, not planned) · #1492 — CR เดิม (ปิดแล้ว ไม่ใช้)
- branch `feat/1479-jobs-worker` — `jobs/runner.py` ใช้ต่อใน phase 2
- `docs/data/couchdb-mongodb-sync.md` — spec ของ sync (phase 4 แตะ §3.1)
- `docs/change-management.md` — นโยบายการบันทึกการเปลี่ยนแปลง

## Migration

N/A — ไม่ bump `schema_v` / `PROJECTION_VERSION` · shape ของ `_sync_checkpoints` และ `public_*` คงเดิม · phase 2 เพิ่ม index `synced_to_couch` บน buffer collection (additive) · rollback ราย phase ดู §7

## Decision log

- 2026-11-30 — ร่างแผนใน `docs/plans/sync-worker-overhaul.md` (#1602)
- 2026-12-03 — owner เคาะ D1–D3, D5–D8 (ดู §2)
- 2026-12-07 — D4: track ด้วย CR ไฟล์ · ย้ายแผนเป็น `docs/changes/draft-sync-worker-overhaul.md` · status `proposed`
- 2026-12-07 — **approved** โดย Soravit Sukkarn (Team Lead) · รันเลข CR-270 จาก `draft-sync-worker-overhaul` · ย้ายเข้าหมวด 01-core
- 2026-12-22 — Amendment A1 (review PR #1758, phase 5) — sync spec ใน `docs/data/` กับ `jobs-worker` + บันทึก env ของ runtime ที่ยังไม่อยู่ใน spec + กติกา feed error · track เป็น amendment ใน CR นี้ (owner เลือก) · status ของ amendment: **proposed** รอ approve

## Amendment A1 — 2026-12-22 (review PR #1758 · phase 5 + phase 2 env)

**สถานะ:** proposed · รอ approve · ไม่เปลี่ยนขอบเขต D1–D8 · ไม่ bump `schema_v` / `PROJECTION_VERSION`

**ที่มา:** review ของ PR #1758 (phase 5) พบว่า spec ใน `docs/data/` ยังบรรยาย container Node เดิม และมี env ของ runtime ที่โค้ดอ่านแต่ spec ไม่ได้บันทึก

### A1.1 sync spec กับ phase 5 (FR-5.2, FR-5.4, FR-5.5)

ผู้เรียก internal route ทั้ง 3 ตัวคือ `jobs-worker` (Python, `JobRunner`) · logic ยังอยู่ที่ route ของ SvelteKit (FR-5.3)

| เอกสาร | เดิม | ใหม่ |
| --- | --- | --- |
| `data-model.md` §2 แถว `referral_close_job` | แยกจาก Python `sync-worker` และ `import-worker` | แยกจาก Python `sync-worker` และ `jobs-worker` |
| `data-model.md` §2 แถว `shelter_close_job` | service `shelter-close-worker` (Node) | service `jobs-worker` (Python, job `shelter-close`) |
| `schema.md` §5.4.3 สถานะ | ประมวลผลโดย `shelter-close-worker` (Node, image เดียวกับ frontend) | `jobs-worker` (job `shelter-close`) เรียก `/api/internal/shelter-close/worker/next` · ประมวลผลที่ route ของ SvelteKit |
| `api-contract.md` §2.9.4 | sync worker (`worker`, task `print-housekeeping`) | `jobs-worker` (job `print-housekeeping`) |

### A1.2 env ของ runtime (FR-2.4, FR-2.11)

ค่าเริ่มต้นทุกตัวเป็นค่าชั่วคราวตาม FR-2.11 · env ตัวเลขที่ไม่ใช่ตัวเลขบวกจำกัด (รวม `inf`, `nan`, ≤ 0, parse ไม่ได้) → ใช้ค่าเริ่มต้น

| env | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- |
| `WORKER_HEALTH_DIR` | `/tmp/worker-health` | ที่เก็บ heartbeat/progress file (FR-2.3a) |
| `WORKER_HEARTBEAT_STALE_FACTOR` | 3 | heartbeat staleness = factor × period ของ job |
| `WORKER_HEARTBEAT_STALE_MIN_SECONDS` | 60 | staleness ขั้นต่ำ |
| `WORKER_FEED_STALL_SECONDS` | 300 | feed stall (FR-2.11) |
| `WORKER_CHECKPOINT_BATCH_CHANGES` / `WORKER_CHECKPOINT_BATCH_SECONDS` | 100 / 5 | checkpoint batch N / T (FR-2.5) |
| `WORKER_FEED_PROGRESS_SECONDS` | 30 | feed ที่ checkpoint ไม่ขยับ ถาม `update_seq` ทุกกี่วิ เพื่อวัด lag |
| `WORKER_SHUTDOWN_GRACE_SECONDS` | 5 | ตอน shutdown ให้ tick ที่ค้างอยู่จบภายในเวลานี้ แล้ว cancel |
| `WORKER_BOOTSTRAP_MAX_ATTEMPTS` | 3 | **FR-2.4b** — bootstrap crash ติดกันครบจำนวนนี้ (back-off 5 → 10 วิ) → process exit 1 ให้ Docker restart · กัน bootstrap ที่ไม่มีวันจบแต่ healthcheck ยังผ่าน |

### A1.3 feed error ตอน reconnect (FR-2.3)

- **FR-2.3c** — feed หยุด (ล้างสถานะ feed และ stall clock) เฉพาะเมื่อ CouchDB ตอบ `404` ว่าไม่มี DB
- `401`, `5xx` หรือ network/Mongo error ระหว่างเตรียม reconnect (ตรวจ DB, อ่าน checkpoint) = feed error → retry ทุก 5 วิ โดย**ไม่**รีเซ็ต stall clock · ค้างเกิน `WORKER_FEED_STALL_SECONDS` จึงนับเป็น stall ตาม FR-2.3b

### A1.4 compose (FR-5.6)

- `jobs-worker` ใน compose ทั้ง 5 ไฟล์รับ `SHELTER_IMPORT_WORKER_POLL_MS` / `SHELTER_IMPORT_WORKER_TIMEOUT_MS` จาก root `.env` (ไม่ตั้ง = ค่าเริ่มต้น 3000 / 120000) ให้ตรงกับที่ `.env.example` บอกไว้

**Acceptance (A1)**
- [x] AC-A1.1 `grep` `shelter-close-worker` / `import-worker` / `task print-housekeeping` ใน `docs/data/` ไม่พบในความหมายของผู้เรียกปัจจุบัน
- [x] AC-A1.2 test: `WORKER_*` เป็น `inf`/`nan` → ค่าเริ่มต้น (`worker/tests/test_runtime_runner.py`)
- [x] AC-A1.3 test: CouchDB error ตอน reconnect ไม่รีเซ็ต stall clock (`worker/tests/test_checkpoint_batch.py`)
