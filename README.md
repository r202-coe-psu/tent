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

**Topology**

```
CENTRAL
  เจ้าหน้าที่ ──> Node ──> FastAPI staff ──> CouchDB ──(sync worker)──> MongoDB
                   └── งานที่ยังไม่ย้าย: Node ──> CouchDB                  ▲
  ประชาชน ────> Node ──> FastAPI public ──────────────────────────────────┤
  หน่วยงานภายนอก ─────> FastAPI public ───────────────────────────────────┘

EDGE (เครื่องที่ศูนย์ ใช้งานต่อได้ตอนเน็ตขาด)
  เจ้าหน้าที่ ──> Node ──> FastAPI staff ──> CouchDB <──(replication)──> CouchDB ของ central
```

- App เป็น Remote-first: ใช้ session cookie ของ CouchDB ไม่มี PouchDB และไม่เก็บฐานข้อมูลบนอุปกรณ์
- FastAPI เป็น image เดียว เลือกหน้าที่ด้วย `API_ROLE=staff|public` และชนิดเครื่องด้วย `DEPLOY_PROFILE=central|edge`
- Edge ไม่มี MongoDB, worker และ FastAPI `public` · วิธีติดตั้ง: [SETUP-EDGE](docs/couchdb-replication/SETUP-EDGE.md)
- กำลังย้ายงานที่ต่อฐานข้อมูลจาก Node ไป FastAPI ทีละกลุ่ม: [แผน](docs/plans/fastapi-gateway/README.md)

สิ่งที่มีในโค้ดตอนนี้:

- **Domain model** — evacuee, household, medical, movement, stock, donation, donation campaign
  (`features/people`, `features/operations`)
- **Role-based access** — CouchDB `_session`; roles: `system_admin` | `shelter:{code}` + function roles
- **Remote-first** — เรียก CouchDB ผ่าน `/api/couch` ของ Node ซึ่งส่งต่อไป FastAPI `staff` (same-origin, first-party cookie)
- **งานที่ต้องใช้สิทธิ์ admin** — Node `/api/*` ถือรหัส CouchDB ฝั่ง server (ของเดิม ห้ามเพิ่ม จะย้ายไป FastAPI `staff`)

> demo เก่า (shelter A/B/C) ถูกย้ายไป `demo/` แล้ว — ไม่ได้ build ใน production

## Tech stack (ย่อ)

- **Frontend**: SvelteKit 2 + Svelte 5 (runes) + TypeScript, Tailwind CSS v4, shadcn-svelte
- **Data**: client-side ล้วน — TanStack Query + Remote CouchDB client (`$lib/db/`)
- **Backend**: FastAPI (Python 3.14) สอง role · `staff` คุยกับ CouchDB 3.5 · `public` อ่าน MongoDB 8
- **Worker**: Python · คัดลอกข้อมูลจาก CouchDB ไป MongoDB (`worker`) และงานเบื้องหลัง (`jobs-worker`)
- **Deploy**: SPA/PWA เสิร์ฟด้วย Node server (`adapter-node`, `ssr = false`) — Node รัน `/api/*` server endpoints ด้วย

## เริ่มต้นใช้งาน

ต้องมี: Docker, Node.js 24 และ pnpm (`corepack enable`) · ต้องมี [uv](https://docs.astral.sh/uv/) ด้วย
ถ้าจะ commit หรือรัน FastAPI / worker นอก Docker

```bash
# 1. ที่ repo root: git hooks และค่าตั้ง
pnpm install
cp .env.example .env
cp couchdb-session-example.ini couchdb-session.ini
cp frontend/.env.example frontend/.env

# 2. บริการหลังบ้าน (ครั้งแรก build image ของ FastAPI และ worker)
docker compose up -d

# 3. ข้อมูลตัวอย่าง และหน้าเว็บ
cd frontend
pnpm install
pnpm seed
pnpm db:sync      # สร้างฐานที่เหลือ (audit log, งานข้ามศูนย์) ถ้าไม่ทำ เข้าระบบครั้งแรกไม่ผ่าน
pnpm dev          # http://localhost:5173
```

เข้าระบบเจ้าหน้าที่ที่ <http://localhost:5173/admin-login> ด้วยบัญชีตัวอย่าง `sa01` (ผู้ดูแลระบบ) หรือ `staff01`
รหัสผ่านคือ `SEED_STAFF_PASSWORD` ใน [`frontend/scripts/seed/users.ts`](frontend/scripts/seed/users.ts)
· ครั้งแรกต้องกดยอมรับข้อตกลงก่อน · หน้า `/login` ไม่มีช่องรหัสผ่าน เพราะข้อมูลตัวอย่างปิดไว้

บริการที่ `docker compose up -d` เปิด:

| Service         | พอร์ต | หน้าที่                                                                                   |
| --------------- | ----- | ----------------------------------------------------------------------------------------- |
| `couchdb`       | 5984  | ฐานข้อมูลหลัก (Fauxton: <http://localhost:5984/_utils>)                                   |
| `mongodb`       | 27017 | ข้อมูลสำหรับหน้าสาธารณะ (`mongodb://localhost:27017/tentdb`)                              |
| `worker`        | —     | คัดลอกจาก CouchDB ไป MongoDB ต่อเนื่อง                                                    |
| `jobs-worker`   | —     | งานเบื้องหลัง เช่น นำเข้าศูนย์ ปิดศูนย์                                                   |
| `fastapi`       | 9000  | role `public`: หน้าสาธารณะและหน่วยงานภายนอก                                               |
| `fastapi-staff` | 9002  | role `staff`: ทุกคำขอของเจ้าหน้าที่ไป CouchDB · **ถ้าไม่ได้รัน เจ้าหน้าที่ login ไม่ได้** |

แก้โค้ด FastAPI หรือ worker ให้หยุด container ตัวนั้น แล้วรันเองที่ repo root:

```bash
uv sync --all-packages
docker compose stop fastapi-staff && ./backend/scripts/run-dev-staff     # :9002
docker compose stop fastapi && ./backend/scripts/run-dev                 # :9000
docker compose stop worker && uv run --project worker sync-worker        # --bootstrap = คัดลอกใหม่ทั้งหมด
```

## การตรวจคุณภาพโค้ด (Quality Gate: pre-commit & pre-push)

repo root ใช้ **[Lefthook](https://github.com/evilmartians/lefthook)** เป็น quality gate ก่อน commit และ push:

- **pre-commit:** ตรวจ format และ lint (frontend, backend, worker)
- **pre-push:** ไม่รันเทสต์ แค่ตรวจว่า commit ที่กำลัง push ผ่าน `pnpm verify` แล้ว ถ้ายังไม่ผ่านจะไม่ให้ push

**ก่อน push ให้รัน unit tests แยกต่างหาก** (frontend Vitest, backend และ worker pytest เฉพาะส่วนที่แก้):

```bash
git commit ...
pnpm verify          # ที่ repo root · ทำงานอย่างอื่นรอได้ แต่อย่าแก้ไฟล์จนกว่าจะเสร็จ
git push             # ใช้เวลาไม่กี่วินาที
```

`pnpm verify` จดผลไว้ในเครื่อง ครั้งต่อไปจึงรันเฉพาะส่วนที่แก้เพิ่ม · แก้เฉพาะเอกสารไม่ต้องรัน · แยกออกจาก push เพราะ GitHub ตัดการเชื่อมต่อเมื่อ hook รันนานหลายนาที

> ⚠️ **ข้อตกลงสำคัญ (Strict Rule):**
> **ห้าม commit หรือ push โดยใช้ `--no-verify` (หรือ `LEFTHOOK=0`) โดยเด็ดขาด**
> ทุกการ commit และ push ต้องผ่านการตรวจสอบคุณภาพโค้ดให้เรียบร้อยเสมอ หากพบข้อผิดพลาดให้แก้ไขโค้ดให้ถูกต้องแทนการข้ามการตรวจสอบ

```bash
# ทดสอบ hook ด้วยตนเอง
pnpm exec lefthook run pre-commit
pnpm exec lefthook run pre-push   # ตรวจ commit ปัจจุบันว่า push ได้หรือยัง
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

Services: CouchDB, frontend, MongoDB, sync worker, jobs worker, FastAPI `public` (`127.0.0.1:9000`), FastAPI `staff` (ไม่เปิดพอร์ต).
เครื่องที่ศูนย์ใช้ `docker-compose.edge.yml` แทน: [SETUP-EDGE](docs/couchdb-replication/SETUP-EDGE.md).
ตั้ง `DATABASE_URI` / `SECRET_KEY` / `EXTERNAL_API_SECRET` ใน `.env` บน server
(ค่าเดียวสำหรับ worker + FastAPI).

Volume dirs:

- staging: `/mnt/tent-data/couchdb/data`, `/mnt/tent-data/mongodb/data`
- production: `../deployment/tent/data` (Couch), `../deployment/tent/mongodb/data` (Mongo)

Host nginx ต้องมีเส้นทางเหล่านี้ นอกนั้นส่งไปที่ `frontend` ทั้งหมด:

- `/couch/` → ผ่านแอป ไม่ต่อ CouchDB ตรง: [SETUP-CENTRAL ขั้น 6](docs/couchdb-replication/SETUP-CENTRAL.md)
- `/external/` → FastAPI `public` (`127.0.0.1:9000`) สำหรับหน่วยงานภายนอก
- `/sync/` → CouchDB สำหรับเครื่อง edge: [SETUP-CENTRAL ขั้น 4B](docs/couchdb-replication/SETUP-CENTRAL.md)
- `/api/internal/` → ปิดจากภายนอก (worker เรียกภายใน Docker เท่านั้น)

**ห้ามเปิดทางจาก browser ไป FastAPI ตรง** (CR-063): หน้าสาธารณะเรียก `/api/public/v1/*` ของ Node
ตัวอย่างเต็มอยู่ที่ [`nginx/nginx.conf`](nginx/nginx.conf) ซึ่ง `docker-compose.staging.yml` และ
`docker-compose.production.yml` ใช้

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
