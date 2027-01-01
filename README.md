# Smart Shelter — ศูนย์พักพิงอัจฉริยะ

> Working title ในโค้ด: **"Tent"** (`tent`)

แพลตฟอร์มบริหารจัดการศูนย์พักพิงผู้ประสบภัยน้ำท่วม พัฒนาภายใต้โครงการวิจัย
**"การพัฒนารูปแบบศูนย์พักพิงอัจฉริยะ (Smart Shelter) อย่างมีส่วนร่วม เพื่อรองรับภัยพิบัติน้ำท่วม
ในพื้นที่เทศบาลนครหาดใหญ่ จังหวัดสงขลา"** (Participatory Development of a Smart Shelter Model
to Support Flood Disaster Relief in Hat Yai Municipality, Songkhla Province) โดยมหาวิทยาลัย
สงขลานครินทร์ ภายใต้กรอบแผนงาน "น้ำมั่นคง ไม่ท่วม ไม่แล้ง" (ววน.)

## ที่มา

อุทกภัยหาดใหญ่ปี 2568 (19–29 พ.ย.) เผยช่องว่างสำคัญของการจัดการศูนย์พักพิง — ระบบลงทะเบียน
และบริหารฐานข้อมูลแบบกระดาษ (paper-based) ทำให้ลงทะเบียนช้า (15–30 นาที/ครอบครัว) ติดตามยอด
ผู้พักพิงไม่ได้แบบ real-time จัดสรรทรัพยากร (อาหาร น้ำ เวชภัณฑ์) ไม่แม่นยำ และดูแลกลุ่มเปราะบาง
ได้ยาก โครงการมุ่งแก้เฉพาะ **"ระบบจัดการภายในศูนย์พักพิง"** (ไม่รวมระบบเตือนภัยก่อนน้ำท่วม
หรือการฟื้นฟูหลังภัย)

## ขอบเขตของโครงการวิจัย

วัตถุประสงค์ 3 ประการ:

1. ศึกษา/วิเคราะห์สภาพปัญหาและศักยภาพศูนย์พักพิงที่มีอยู่ในพื้นที่หาดใหญ่
2. พัฒนารูปแบบศูนย์พักพิงที่เหมาะกับบริบทใน 3 ระดับ — ชุมชน, อปท., เมือง
3. พัฒนาแพลตฟอร์มบริหารจัดการศูนย์พักพิงตามบริบทพื้นที่ทั้ง 3 ระดับ

**repo นี้คือผลผลิตข้อที่ (3)** — ตัวแพลตฟอร์ม ส่วนผลผลิตอื่น (รายงานสถานการณ์ + แผนที่ความเสี่ยง
GIS, Model 3 ระดับ, SOP, ข้อเสนอเชิงนโยบาย) อยู่นอก codebase นี้

## "อัจฉริยะ" หมายถึงอะไร

ตามข้อเสนอ ความ Smart ครอบคลุม 4 มิติ:

| มิติ                      | ใจความ                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1. Local Participation    | ออกแบบร่วม (co-design) กับ อปท./ชุมชน/อาสาสมัคร — SOP สะท้อนบริบทจริง                                     |
| 2. Real-time Registration | ลงทะเบียนดิจิทัลเหลือ 2–3 นาที/ครอบครัว (QR / ThaID / เจ้าหน้าที่), ญาติค้นหาผู้ประสบภัยออนไลน์ได้        |
| 3. Resource Planning      | คำนวณ/แจ้งเตือนปริมาณอาหาร–น้ำ–เวชภัณฑ์–อาสาสมัครต่อวัน อิงยอดผู้พักพิง real-time + มาตรฐาน Sphere (2018) |
| 4. Strategic Dashboard    | สรุปข้อมูลเชิงกลยุทธ์ ส่งต่อ One Data / EOC ระดับอำเภอ–จังหวัด                                            |

## สถานะปัจจุบันของ codebase

ระยะ prototype — domain และ data layer ของ Smart Shelter เริ่มเป็นรูปเป็นร่างใน
`frontend/src/lib/features/` (people, operations, users, …) บน architecture ดังนี้:

**Topology (central-first + LAN fallback):**

```
Browser  ──HTTP──>  Node (/api/couch)  ──>  FastAPI staff  ──>  central (CouchDB 3.5)
   │                                                              │ (LAN failover)
   └─────HTTP (LAN)───────────────────────────────────────────>  edge (CouchDB @ศูนย์)
```

App เป็น Remote-first คุยกับ CouchDB Server ผ่าน HTTP โดยใช้ Session Cookie (ไร้ PouchDB / Local DB บนอุปกรณ์)

สิ่งที่มีในโค้ดตอนนี้:

- **Domain model** — evacuee, household, medical, movement, stock, donation, donation campaign
  (`features/people`, `features/operations`)
- **Role-based access** — CouchDB `_session`; roles: `system_admin` | `shelter:{code}` + function roles
- **Remote-first** — เรียก CouchDB ผ่าน `/api/couch` ของ Node ซึ่งส่งต่อไป FastAPI `staff` (same-origin, first-party cookie)
- **Admin ops** — dev-server API routes (`/api/register`, `/api/admin/users`) ถือ admin credentials ฝั่ง server

> demo เก่า (shelter A/B/C) ถูกย้ายไป `demo/` แล้ว — ไม่ได้ build ใน production

## Tech stack (ย่อ)

- **Frontend**: SvelteKit 2 + Svelte 5 (runes) + TypeScript, Tailwind CSS v4, shadcn-svelte
- **Data**: client-side ล้วน — TanStack Query + Remote CouchDB client (`$lib/db/`)
- **Backend**: CouchDB 3.5 (cookie session auth ผ่าน `/api/couch` ของ Node → FastAPI `staff`)
- **Deploy**: SPA/PWA เสิร์ฟด้วย Node server (`adapter-node`, `ssr = false`) — Node รัน `/api/*` server endpoints ด้วย

## เริ่มต้นใช้งาน

```bash
# 0. Git hooks (repo root — ครั้งแรกหลัง clone)
pnpm install          # ติดตั้ง lefthook + register pre-commit hook

# 1. ยก CouchDB, Worker, FastAPI (:9000) และ FastAPI staff (:9002) ขึ้น (ต้องมี .env — copy จาก .env.example)
#    เจ้าหน้าที่ login ผ่าน FastAPI staff ถ้าไม่ได้รัน จะ login ไม่ได้ และ log ของ pnpm dev จะบอกสาเหตุ
cp .env.example .env
cp couchdb-session-example.ini couchdb-session.ini
docker compose up -d

# 2. seed CouchDB (จาก frontend/)
cd frontend
pnpm install
pnpm seed

# 3. Sync worker — bootstrap + continuous _changes (เลือกอย่างใดอย่างหนึ่ง)
# ผ่าน Docker (รันอัตโนมัติเมื่อ docker compose up)
# หรือ local debug:
cd ..
uv sync --project worker
uv run --project worker sync-worker
# re-sync ทั้งก้อน: uv run --project worker sync-worker --bootstrap

# 4. ดู MongoDB ด้วย Compass: mongodb://localhost:27017/tentdb
#    collections: public_shelters, public_persons, _sync_checkpoints

# 5. frontend dev server
cd frontend
pnpm dev          # http://localhost:5173
```

## การตรวจคุณภาพโค้ด (Quality Gate: pre-commit & pre-push)

repo root ใช้ **[Lefthook](https://github.com/evilmartians/lefthook)** เป็น quality gate ก่อน commit และ push:

- **pre-commit:** ตรวจ format และ lint (frontend, backend, worker)
- **pre-push:** ตรวจ unit tests (frontend Vitest, backend และ worker pytest)

> ⚠️ **ข้อตกลงสำคัญ (Strict Rule):**
> **ห้าม commit หรือ push โดยใช้ `--no-verify` (หรือ `LEFTHOOK=0`) โดยเด็ดขาด**
> ทุกการ commit และ push ต้องผ่านการตรวจสอบคุณภาพโค้ดให้เรียบร้อยเสมอ หากพบข้อผิดพลาดให้แก้ไขโค้ดให้ถูกต้องแทนการข้ามการตรวจสอบ

```bash
# ทดสอบ hook ด้วยตนเอง
pnpm exec lefthook run pre-commit
pnpm exec lefthook run pre-push
```

ตั้งค่าอยู่ใน [`lefthook.yml`](lefthook.yml) ที่ repo root — ต้อง `pnpm install` ที่ root
(แยกจาก `frontend/`) หลัง clone เพื่อให้ hook ทำงาน

คำสั่งที่ใช้บ่อย (รันใน `frontend/`):

- `pnpm dev` — Vite dev server
- `pnpm lint` — format + ESLint check
- `pnpm check` — type-check (รันเองก่อนเปิด PR; ไม่อยู่ใน hook)
- `pnpm test` — unit tests (Vitest)
- `pnpm test:e2e` — Playwright e2e
- `pnpm seed` — Staging/local full seed (alias ของ `seed:staging`: ~1,000 ผู้เข้าพัก + ops)
- `pnpm seed:master` — Platform init เท่านั้น (`master_data` + catalog/SOP/config) — ใช้ร่วม prod/staging
- `pnpm seed:staging` — Full staging demo (master + users + 3 ศูนย์ + volume people)
- `pnpm seed:bulk-evacuees --shelter=SH001 --count=100000` — เพิ่มผู้อพยพจำนวนมากเข้าศูนย์ (load/demo test)
  - `--shelter` **จำเป็น** (ไม่มีค่าเริ่มต้น); `--count` สูงสุด 999,999 — ถ้าไม่ใส่จะถามในเทอร์มินัล (ค่าเริ่มต้น 100000) และ prompt ใช้ได้เฉพาะ TTY; ถ้าไม่ใช่ TTY ต้องส่ง `--count=<n>`
  - **local dev เท่านั้น**: ปฏิเสธการรันถ้า `COUCHDB_ADMIN_URL` ไม่ใช่ CouchDB ในเครื่อง; ต้องรัน `pnpm seed:master` ก่อน (สคริปต์แค่อ่าน `master_data:vulnerable_group`, ไม่เขียน master data) และ shelter DB ต้องมีอยู่แล้ว
  - ใช้ id prefix `seed-bulk:` จึงไม่ชนกับ staging volume; แบ่งเขียนเป็นชุดละประมาณ 2,000 คน (ตัดที่ขอบครัวเรือน จึงอาจเกินเล็กน้อย)
  - รันซ้ำด้วย `--count` เดิมจะข้าม (เช็ก evacuee คนสุดท้าย); ถ้าเปลี่ยน `--count` เอกสารเดิมจะถูกเก็บไว้ (ชน id แล้วข้าม) จึงควร unseed ก่อนเปลี่ยนขนาด
  - sync worker จะ re-project ทุก evacuee ที่เปลี่ยน (`refresh_occupancy` สแกนทั้ง shelter DB) ทำให้ seed 100k ช้ามาก: หยุด `sync-worker` ก่อน seed/unseed ชุดใหญ่ แล้วรัน `uv run --project worker sync-worker --bootstrap` หลังเสร็จ
- `pnpm unseed:bulk-evacuees --shelter=SH001` — dry-run นับ bulk evacuee (`seed-bulk:`) ใน shelter นั้น; เพิ่ม `--confirm` เพื่อลบเฉพาะชุดนี้ (staging volume ไม่ถูกลบ)
  - `--shelter` **จำเป็น**; local dev เท่านั้น (ปฏิเสธ CouchDB ที่ไม่ใช่ในเครื่อง); ถ้ามีเอกสารลบไม่สำเร็จจะรายงานจำนวนที่ลบจริงและออกด้วย exit code ≠ 0
  - เอกสารที่อ้างถึง bulk evacuee (เช่น distribution, referral) จะกลายเป็น orphan หลัง unseed
  - ชุดใหญ่ควรหยุด `sync-worker` ก่อน แล้ว bootstrap ใหม่หลังเสร็จ (เหตุผลเดียวกับ seed)
- `pnpm unseed --confirm` — Wipe all CouchDB databases except `_users`
- `pnpm unseed:master-data --confirm` — ลบเฉพาะเอกสาร `master_data:*` ใน `registry` (ไม่กระทบ shelter, catalog, หรือ users)
- `pnpm unseed:master --confirm` — ลบ `master_data`, `config`, และฐานข้อมูล `catalog`
- `pnpm unseed:stock --shelter=SH001 --confirm` — ลบ stock docs (`stock_ledger`, threshold override, lot reservation, shelter `item_master`) ใน shelter นั้น **และ** ลบ `item_master` + `supply_item` ใน `catalog`; ใช้ `--shelter=all` สำหรับทุก `shelter_*`

การจัดการข้อมูลตัวอย่างด้วย Docker Compose (รันที่ repo root; ต้องมี `couchdb` / `mongodb` จาก base compose):

- **Seed** (Couch อย่างเดียว — staging profile):
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm seed`
- **Master only**:
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml --profile master run --rm seed-master`
- **Unseed** (ลบ Couch DBs ยกเว้น `_users`):
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm unseed`
- **Unseed master_data only**:
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm unseed-master-data`
- **Unseed master (master_data + config + catalog)**:
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml --profile master run --rm unseed-master`
- **Wipe Mongo** (`dropDatabase` ตาม `DATABASE_URI`):
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm mongo-wipe`
- **Bootstrap Mongo** (project จาก Couch แล้ว exit):
  `docker compose -f docker-compose.yml -f docker-compose.seed.yml run --rm bootstrap`
- **Full reset** (unseed → wipe Mongo → seed staging → bootstrap; **หยุด worker ก่อน**):
  ```bash
  docker compose -f docker-compose.yml stop worker
  docker compose -f docker-compose.yml -f docker-compose.seed.yml --profile reset run --rm reset
  docker compose -f docker-compose.yml start worker
  ```
  ใช้กับ staging ได้เช่นกัน ถ้า base compose มี service ชื่อ `couchdb` + `mongodb` (และ ideally `worker`)

### Staging greenfield (ล้างแล้ว seed ใหม่)

```bash
# บนเครื่องที่ชี้ compose ไป staging (เช่น docker-compose.staging.no-nginx.yml)
docker compose -f docker-compose.staging.no-nginx.yml stop worker
docker compose -f docker-compose.staging.no-nginx.yml -f docker-compose.seed.yml --profile unseed run --rm unseed
docker compose -f docker-compose.staging.no-nginx.yml -f docker-compose.seed.yml --profile mongo-wipe run --rm mongo-wipe
docker compose -f docker-compose.staging.no-nginx.yml -f docker-compose.seed.yml run --rm seed
# optional: pnpm seed:thailand (ชี้ COUCHDB_ADMIN_URL ไป staging)
docker compose -f docker-compose.staging.no-nginx.yml -f docker-compose.seed.yml --profile bootstrap run --rm bootstrap
docker compose -f docker-compose.staging.no-nginx.yml start worker
```

หรือจาก `frontend/` ด้วย `COUCHDB_ADMIN_URL` ชี้ staging: `pnpm unseed --confirm` → `pnpm seed:staging` แล้ว bootstrap worker

คำสั่ง worker (จาก repo root):

- `uv run --project worker pytest worker/tests` — projector unit tests
- `uv run --project worker sync-worker` — CouchDB → MongoDB sync
- `uv run --project worker sync-worker --bootstrap` — force full re-sync แล้ววิ่ง continuous
- `uv run --project worker sync-worker --bootstrap-only` — bootstrap แล้ว exit (ใช้ใน compose reset)

## Staging / production deploy (public plane)

Jenkins staging ใช้ `docker-compose.staging.no-nginx.yml`; production ใช้
`docker-compose.production.no-nginx.yml` (nginx อยู่บน **host** ทั้งคู่):

```bash
docker compose -f docker-compose.staging.no-nginx.yml up -d --build
docker compose -f docker-compose.production.no-nginx.yml up -d --build
```

Services: CouchDB, frontend, MongoDB, sync worker, FastAPI (`127.0.0.1:9000`), FastAPI `staff` (ไม่เปิดพอร์ต).
Host nginx ต้องส่ง `/couch/` ผ่านแอป: [SETUP-CENTRAL ขั้น 6](docs/couchdb-replication/SETUP-CENTRAL.md).
ตั้ง `DATABASE_URI` / `SECRET_KEY` / `EXTERNAL_API_SECRET` ใน `.env` บน server
(ค่าเดียวสำหรับ worker + FastAPI).

Volume dirs:

- staging: `/mnt/tent-data/couchdb/data`, `/mnt/tent-data/mongodb/data`
- production: `../deployment/tent/data` (Couch), `../deployment/tent/mongodb/data` (Mongo)

Host nginx ต้อง proxy `/public-api/` ไป FastAPI (strip prefix → `/public/v1/*`;
อย่า proxy ทั้ง `/public` — SPA อยู่ที่ SvelteKit). Compose stack ที่ใช้ `nginx/` ใน repo
ทำให้อยู่แล้ว; ถ้า host nginx แยก ให้ mirror:

```nginx
location /public-api/ {
    rewrite ^/public-api/(.*)$ /$1 break;
    proxy_pass http://127.0.0.1:9000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

ตัวอย่างเต็มสำหรับ compose-nginx อยู่ที่ [`nginx/nginx.conf`](nginx/nginx.conf)
(`docker-compose.staging.yml` / `docker-compose.production.yml` — proxy ไป `http://fastapi:9000`)

### Discord notifications (CI/CD)

Jenkins (`Jenkinsfile`, `Jenkinsfile.e2e-staging`, `Jenkinsfile.e2e-janitor`) ส่งผล build/deploy เข้า Discord
ผ่าน webhook (Secret text credential `tent-discord-webhook-ci`) และ PR/issue ใหม่บน GitHub ส่งผ่าน GitHub
repo webhook ไปที่ `<discord webhook url>/github` (ไม่มี code/workflow ใน repo) —
วิธีตั้งค่า, env contract และ security notes ดู [`ci/README.md`](ci/README.md)

## แหล่งอ้างอิง

- ข้อเสนอโครงการฉบับสมบูรณ์: [docs/source/psu-smart-shelter-f-20260522.txt](docs/source/psu-smart-shelter-f-20260522.txt)
- เอกสารสถาปัตยกรรม (เบื้องต้น): [docs/architecture.html](docs/architecture.html)

---

_โครงสร้าง repo ยังเปลี่ยนได้ — เอกสารนี้จะ update ตามความคืบหน้า_
