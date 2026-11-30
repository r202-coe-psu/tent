---
title: Sync-worker overhaul — ลดการสแกนซ้ำ, runtime กลาง, แยก processor
status: draft for review
created: 2026-11-30
updated: 2026-11-30
issue: "#1602"
related: "#1479 (phase 5), #1492 (CR ที่ใช้บันทึก decision sync — PR ปิดแล้ว 2026-11-29), docs/data/couchdb-mongodb-sync.md"
note: แผน implement ราย phase — phase 0–3 เป็น refactor ภายใน worker ไม่เปลี่ยน spec · phase 4–5 แตะ stable core (กลไก sync / compose) ต้องมี decision sync ก่อนเริ่ม
---

# Sync-worker overhaul

> **สรุป (TL;DR)**
> - **เปลี่ยนอะไร:** refactor `sync-worker` (`worker/`) ทีละ phase — (1) เลิกสแกน shelter DB ทั้งก้อนทุก change → coalesce ต่อศูนย์แล้วสแกนรอบเดียว, (2) runtime กลาง `JobRunner` + healthcheck ที่ตรวจงาน sync จริง, (3) แยก gate/handler ออกจาก `process_change`
> - **ทำไม:** bulk import / check-in / รับของเป็น O(N²) (ศูนย์ 3,000 คน = สแกนหลายพันรอบ) และ healthcheck ปัจจุบันไม่รู้ว่า feed ค้าง
> - **dev build:** phase 0 metric → phase 1 dirty set + refresher → phase 2 `JobRunner` + healthcheck + checkpoint batch + `BufferDrain` → phase 3 `gate.py` + handler registry · test เดิมใน `worker/tests/` ต้องผ่านทุก phase
> - **กระทบ spec:** phase 0–3 **ไม่กระทบ** (ไม่เปลี่ยน Mongo shape, ไม่ bump `PROJECTION_VERSION`) · phase 4 แตะ `couchdb-mongodb-sync.md` §3.1 · phase 5 แตะ compose (container `jobs-worker`) → ทั้งสองต้องมี decision sync ก่อนเริ่ม

## 1. ขอบเขต & การจัดชั้น

| Phase | งาน | ขนาด | ชั้น (change-management §1) | ต้องบันทึกก่อนเริ่ม |
| --- | --- | --- | --- | --- |
| 0 | วัด baseline | S | ภายใน worker | ไม่ |
| 1 | ตัดการสแกนซ้ำ (O1, O2) | M | ภายใน worker — ความล่าช้า aggregate ≤ ช่วง flush (ข้อตัดสินใจ D2) | ไม่ (บันทึกรวมใน decision sync ของแผน) |
| 2 | runtime กลาง + healthcheck (M1–M3, M5, O3) | M | ภายใน worker | ไม่ |
| 3 | แยก processor (M4) | M | ภายใน worker | ไม่ |
| 4 | feed `_db_updates` (O4) | L | **stable core** — กลไก sync §3.1 | **ใช่** — decision sync เพิ่มเติม |
| 5 | container `jobs-worker` (O5) | M | **stable core** — compose/runtime | **ใช่** — CR ของ #1479 |
| 6 | parity TS ↔ Python (M6) | S–M | ภายใน worker + test | ไม่ |

- 1 phase = 1 PR ขึ้นไป · ขนาดเป็นค่าประมาณ
- ลำดับ: **0 → 1 → 2 → 3** แล้วตัดสินใจ 4 และ 5 จากตัวเลขของ phase 0/1 · phase 5 ต้องหลัง phase 2 (ใช้ `JobRunner`) · phase 6 ทำได้ทุกเมื่อ
- `sync-worker` ยังเป็น process เดียว · ไม่ rewrite ทั้งก้อน

## 2. ข้อตัดสินใจ (owner)

| # | วันที่ | เรื่อง | ตัดสินใจ |
| --- | --- | --- | --- |
| D1 | 2026-11-29 | ลำดับ | phase 0 → 1 → 2 → 3 แล้ว**ดูตัวเลข phase 0/1 ก่อน**ตัดสินใจ phase 4, 5 |
| D2 | 2026-11-29 | ความล่าช้าจาก coalesce (phase 1) | **ยอมรับ** — aggregate บน public plane (occupancy, occupants, on_hand, เพดาน quota, stock, needs) ล่าช้าได้ไม่เกินช่วง flush (~1–2 วิ) · ไม่แยก quota ไป flush ทันที |
| D3 | 2026-11-29 | `edge-users-copy` | **คงเป็น container แยก** ไม่ย้ายเข้า `sync-worker` หรือ `jobs-worker` |
| D4 | 2026-11-29 | วิธี track | **decision sync ใน CR ของ #1492** (ไม่เปิด CR ไฟล์ใหม่) — ดู §8 |
| D5 | 2026-11-29 | phase 5 | ใช้ container Python **`jobs-worker`** (ข้อเสนอ Jackyzaz ใน #1602, owner เห็นด้วย) แทน loop ใน SvelteKit ของ #1479 ฉบับ 2026-11-25 — ดู §6 |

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

  subgraph SW["container: sync-worker (1 process)"]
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

  subgraph SW["container: sync-worker (1 process)"]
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
  FEED --> CPB --> MONGO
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
- ที่ edge: `JOBS_ENABLED=false` → `jobs-worker` ไม่รัน job

## 5. Requirements ราย phase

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
- **FR-1.10** — ก่อน checkpoint ข้าม seq ใด aggregate ที่ change นั้น mark ไว้ต้อง flush สำเร็จแล้ว (หรือถูก replay ได้หลัง restart) — กัน aggregate ค้างเมื่อ process ตายระหว่างรอ flush

> [NEEDS DECISION: FR-1.10 — เลือกระหว่าง (a) เลื่อน checkpoint ไปหลัง flush ของ batch นั้น หรือ (b) ยอมให้ restart ทำ re-project ทั้งศูนย์ที่ไม่แน่ใจ · issue ไม่ได้ระบุ]

**ไม่อยู่ใน phase นี้:** สแกนเฉพาะ type ผ่าน Mango index (ต้องแก้ provisioner ของ shelter DB)

**Acceptance (phase 1)**
- [ ] AC-1.1 test เดิมของ processor/projector ผ่านทั้งหมด
- [ ] AC-1.2 test ใหม่ของ refresher: N change ของศูนย์เดียวในรอบ flush เดียว → สแกน 1 ครั้ง
- [ ] AC-1.3 test ลำดับ `on_hand` → quota settle → `stock` → `needs`
- [ ] AC-1.4 test ศูนย์ A error → ศูนย์ B ยัง flush สำเร็จ และ A ยัง dirty
- [ ] AC-1.5 test occupants diff: ไม่มีการเปลี่ยน = 0 write
- [ ] AC-1.6 ตัวเลข scan ต่อ change และเวลา bulk import เทียบ baseline โพสต์ใน #1602

### Phase 2 — runtime กลาง + healthcheck (M1, M2, M3, M5, O3)

- **FR-2.1** — `JobRunner`: loop แยกต่อ job, fixed-period, try/except ต่อ job, restart เมื่อ crash, heartbeat ต่อ job · ต่อยอดจาก `worker/src/worker/jobs/runner.py` บน branch `feat/1479-jobs-worker`
- **FR-2.2** — ย้ายทุก task ใน `main.py` + `registry-watch` เข้า runner · shutdown ต้อง cancel ทุก task (รวม `registry-watch`)
- **FR-2.3** — healthcheck ใหม่แทน `printing/healthcheck.py`: unhealthy เมื่อ heartbeat ของ job ใดเก่าเกินเกณฑ์ **หรือ** checkpoint lag ของ feed ใดเกินเกณฑ์
- **FR-2.4** — bootstrap รันเป็น job คู่ขนาน · inbound, retention, role grants เริ่มทันทีไม่รอ bootstrap
- **FR-2.5** — checkpoint แบบ batch: บันทึกทุก N change หรือทุก T วิ (อย่างใดถึงก่อน) ด้วย upsert ครั้งเดียว
- **FR-2.6** — checkpoint batch ต้องคง semantics ของ audit copy: `AuditCopyIncomplete` ต้องไม่ให้ checkpoint ข้าม seq ที่ copy ไม่สำเร็จ
- **FR-2.7** — ตรวจและบันทึกว่าทุก handler replay ซ้ำได้ (idempotent) เพราะ batch ทำให้ replay หลัง restart ยาวขึ้น
- **FR-2.8** — `BufferDrain` base สำหรับ inbound loop (หาแถวค้าง → apply → mark synced) · ย้าย inbound ทุกตัวมาใช้
- **FR-2.9** — ทุก buffer collection ต้องมี index บน `synced_to_couch`
- **FR-2.10** — phase 2 ต้อง merge **ก่อนหรือพร้อม** การถอด print housekeeping ออกจาก `sync-worker` (phase 5) — กัน healthcheck ว่าง

> [NEEDS DECISION: เกณฑ์ healthcheck — heartbeat staleness (เช่น 3× period ของ job) และ checkpoint lag สูงสุด (จำนวน seq หรือวินาที) · ใช้ตัวเลข phase 0 เสนอ]
> [NEEDS DECISION: ค่า N / T ของ checkpoint batch]

**Acceptance (phase 2)**
- [ ] AC-2.1 test runner: job crash → restart · heartbeat อัปเดตทุกรอบ · shutdown cancel ครบ
- [ ] AC-2.2 จำลอง feed ค้าง → healthcheck คืน unhealthy
- [ ] AC-2.3 bump `PROJECTION_VERSION` แล้ว inbound + role grants ยังเดินระหว่าง re-projection
- [ ] AC-2.4 test `AuditCopyIncomplete` → checkpoint ไม่ข้าม seq นั้น
- [ ] AC-2.5 test inbound เดิมทั้งหมดผ่านหลังย้ายเข้า `BufferDrain`

### Phase 3 — แยก processor (M4)

- **FR-3.1** — แยก gate (cancelled / external / closed / audit) เป็น `projection/gate.py`
- **FR-3.2** — handler registry (เช่น `@handles("evacuee")`) 1 ไฟล์ต่อ doc type
- **FR-3.3** — handler คืน effects (upsert / delete / mark dirty) — ไม่เรียก Mongo ตรง · sink เป็นตัว apply
- **FR-3.4** — ไม่เปลี่ยนพฤติกรรม · `worker/tests/test_processor.py` เป็น regression suite

**Acceptance (phase 3)**
- [ ] AC-3.1 test เดิมผ่านทั้งหมดโดยไม่แก้ assertion
- [ ] AC-3.2 handler test ได้โดยไม่ mock I/O (assert บน effects)

### Phase 4 — feed `_db_updates` (O4) · stable core

เริ่ม**เฉพาะเมื่อ** ตัวเลข phase 0/1 แสดงว่าจำนวนศูนย์ใกล้ cap หรือ connection เป็นปัญหา และมี decision sync แล้ว

- **FR-4.1** — `_db_updates` 1 feed + worker pool จำกัดขนาด (เช่น 8) ดึง `_changes?feed=normal&since=` เฉพาะ DB ที่เปลี่ยน · connection ~500 → ~10
- **FR-4.2** — ก่อนเริ่ม: ตรวจว่า `_db_updates` ใช้ได้กับ CouchDB ที่ deploy (อาจต้องมี `_global_changes`)
- **FR-4.3** — แก้ `docs/data/couchdb-mongodb-sync.md` §3.1 ก่อนโค้ด

> [NEEDS DECISION: เกณฑ์ที่ trigger phase 4 (เช่น จำนวนศูนย์ ≥ x% ของ `COUCH_FEED_MAX_CONNECTIONS`)]

### Phase 5 — container `jobs-worker` (O5) · stable core (D5)

ตามข้อเสนอที่ owner เห็นด้วยใน #1602 (2026-11-29) — แทนแนว "loop ใน SvelteKit" ของ #1479 ฉบับ 2026-11-25

- **FR-5.1** — container ใหม่ `jobs-worker`: Python, ใช้ package `worker/` และ `worker/Dockerfile` เดียวกับ `sync-worker` / `edge-users-copy` · entrypoint ใหม่ `uv run --project worker jobs-worker`
- **FR-5.2** — รับ 3 job: `import-shelter`, `shelter-close`, `print-housekeeping` · loop แยกต่อ job บน `JobRunner` (phase 2)
- **FR-5.3** — ทำหน้าที่ตั้งเวลา + เรียก `/api/internal/...` route เดิมของ SvelteKit เท่านั้น · ไม่ย้าย logic · ไม่แตะ lease/chunk (CR-243) และ import (CR-123/126)
- **FR-5.4** — ลบ `frontend/server/shelter-import-worker.mjs`, `shelter-close-worker.mjs` และ service `import-worker`, `shelter-close-worker`
- **FR-5.5** — ถอด print housekeeping task + env ออกจาก `sync-worker` · ย้าย `printing/housekeeping.py` ไปใช้ใน `jobs-worker`
- **FR-5.6** — แก้ compose ทั้ง 5 ไฟล์ที่มี service ทั้งสอง (`docker-compose.yml`, `.staging`, `.staging.no-nginx`, `.production`, `.production.no-nginx`) และ `.env.example` · env `*_WORKER_TOKEN`, `PRINT_HOUSEKEEPING_TOKEN` ย้ายไป service ใหม่
- **FR-5.7** — internal route + token คงไว้ · nginx deny `/api/internal/` ตามเดิม
- **FR-5.8** — `JOBS_ENABLED` เปิดเฉพาะ central, ปิดที่ edge
- **FR-5.9** — `edge-users-copy` คงเป็น container แยก (D3)

ผลต่อ container ต่อ env: `sync-worker` + `edge-users-copy` + `jobs-worker` (ลด 1 จากปัจจุบัน)

**Acceptance (phase 5)**
- [ ] AC-5.1 import / close / print housekeeping ทำงานครบบน staging หลังถอด container Node
- [ ] AC-5.2 healthcheck ของ `jobs-worker` ล้มเมื่อ job ใด heartbeat เก่าเกินเกณฑ์
- [ ] AC-5.3 ที่ edge (`JOBS_ENABLED=false`) ไม่มี job รัน

### Phase 6 — parity TS ↔ Python (M6)

- **FR-6.1** — golden fixture เป็น JSON ใช้ร่วมกัน รันได้ทั้ง Vitest และ pytest
- **FR-6.2** — ครอบคลุม `donation_close`, quota, occupancy

**Acceptance (phase 6)**
- [ ] AC-6.1 fixture เดียวกันผ่านทั้งสองฝั่ง · เปลี่ยน logic ฝั่งเดียวแล้ว test อีกฝั่งล้ม

## 6. Why

- **phase 1 มาก่อน:** ต้นทุนหลักคือการสแกนทั้ง DB ต่อ change (O1) ไม่ใช่จำนวน container — แก้ตรงนี้ได้ผลมากสุดและไม่แตะ spec
- **phase 4/5 รอตัวเลข:** เปลี่ยนกลไก feed / compose เป็น stable core ความเสี่ยงสูง — ทำเมื่อข้อมูลบอกว่าคุ้ม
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

## 7. สิ่งที่ไม่ทำ

- ไม่เพิ่ม queue (Redis/Kafka) — เกินโหลดปัจจุบัน
- ไม่เปลี่ยน Mongo เป็น replica set เพื่อใช้ change streams แทน poll buffer — poll ทุก 3 วิบน field ที่มี index ต้นทุนต่ำ
- ไม่ rewrite ทั้งก้อน / ไม่เปลี่ยนภาษา
- ไม่รวม `edge-users-copy` เข้า process อื่น

## 8. การติดตาม (D4)

บันทึกเป็น **decision sync ใน CR ของ #1492** โดยเพิ่ม entry ใน `updated:` frontmatter (รูปแบบเดียวกับ CR-151):

> 2026-11-29 decision sync (#1602): แผนยกเครื่อง sync-worker — ลำดับ phase 0→1→2→3 แล้ววัดผลก่อนตัดสินใจ phase 4 (feed `_db_updates`) และ phase 5 · ยอมให้ aggregate บน public plane (occupancy / occupants / on_hand / เพดาน quota / stock / needs) ล่าช้าได้ไม่เกินช่วง flush ~1–2 วิ · `edge-users-copy` คงเป็น container แยก · phase 5 ใช้ container Python `jobs-worker` (ไม่รวม `edge-users-copy`) · phase 4 ต้องมี decision sync เพิ่มก่อนเริ่ม — decided_by `net-lynx`

> [NEEDS DECISION: PR #1492 ถูกปิดเมื่อ 2026-11-29 และไฟล์ CR (`draft-jobs-worker-consolidation.md` / `draft-background-jobs-in-sveltekit.md`) ไม่อยู่บน `develop` — ต้องเคาะว่า (a) เปิด draft CR ใหม่ของ #1479 ตามแนว `jobs-worker` (D5) แล้วใส่ entry นี้ หรือ (b) เปลี่ยนที่บันทึก]

## 9. Checklist

- [ ] รีวิวแผน (Jackyzaz)
- [ ] เขียน #1479 + draft CR ใหม่ตามแนว `jobs-worker` แล้วเพิ่ม decision sync (§8)
- [ ] Phase 0 — baseline + ตารางผลใน #1602
- [ ] Phase 1 — dirty set + refresher + occupants diff/`bulk_write`
- [ ] Phase 2 — `JobRunner` + healthcheck + bootstrap ไม่บล็อก + checkpoint batch + `BufferDrain`
- [ ] Phase 3 — `gate.py` + handler registry
- [ ] ตัดสินใจ phase 4 จากตัวเลข (ถ้าทำ → decision sync ก่อนเริ่ม)
- [ ] Phase 5 — `jobs-worker` (หลัง phase 2)
- [ ] Phase 6 — golden fixture parity

## 10. อ้างอิง

- #1602 — issue ต้นทาง · #1479 — phase 5 · #1492 — CR (ปิดแล้ว)
- branch `feat/1479-jobs-worker` — `jobs/runner.py` ใช้ต่อใน phase 2
- `docs/data/couchdb-mongodb-sync.md` — spec ของ sync (phase 4 แตะ §3.1)
- `docs/change-management.md` — นโยบายการบันทึกการเปลี่ยนแปลง
