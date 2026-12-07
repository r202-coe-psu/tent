---
id: draft # draft (ตอน proposed) -> เปลี่ยนเป็น CR-NNN เมื่อเจ้าของโครงการ approve
title: แบ่งหน้าแท็บ "รายชื่อและการอนุมัติ" จาก CouchDB ด้วย view โดยไม่ส่งข้อมูลส่วนบุคคลของอาสาทั้งศูนย์ไปที่เบราว์เซอร์
status: proposed
date: 2026-12-05
updated: 2026-12-07
requested_by: "@mhapong (#1635)"
decided_by: <รอ @fishcanwalk>
layer: volatile
affects:
  - docs/data/schema.md §2.8 (บรรทัด view ของ volunteer), §7 (ตาราง view ของ `shelter_*`)
  - view manifest `_design/app` v9 → v10 (เพิ่ม view `volunteer_people`)
  - frontend/src/lib/features/shelters/domain/views.ts, view-manifest.ts
  - frontend/src/lib/features/volunteers/data/volunteer.repository.ts, volunteer.remote.ts (+ test)
  - frontend/src/lib/features/volunteers/application/queries.ts
  - frontend/src/lib/features/volunteers/ui/people-tab.svelte, volunteer-stat-pills.svelte, volunteer-approval-chips.svelte
  - frontend/src/lib/features/volunteers/data/volunteer.remote.ts create/update (เติม `skill_verifications` pending)
  - worker/src/worker/inbound/volunteer_profile_updates.py (เติม `skill_verifications` pending)
  - หน้าแก้ catalog `volunteer_skills` (เติม pending หลังบันทึก, FR-2d)
  - worker: handler บน `_changes` feed เดิมของเอกสาร `config:volunteer_skills` (ลบ pending เมื่อเลิกควบคุม, FR-2e)
  - frontend/scripts/backfill-volunteer-skill-review.ts (ใหม่)
  - ไม่เพิ่ม field ไม่ bump `schema_v` (`skill_verifications` มีอยู่แล้วตั้งแต่ CR-094)
---

# แบ่งหน้าแท็บ "รายชื่อและการอนุมัติ" จาก CouchDB ด้วย view

> **สรุป (TL;DR):**
>
> - **เปลี่ยน:** แท็บ "รายชื่อและการอนุมัติ" เลิกโหลดโปรไฟล์อาสาทั้งศูนย์ (`useVolunteers()`) ตัวเลขบนแท็บ ลำดับ และการแบ่งหน้ามาจาก view `volunteer_people` ใน `_design/app` เบราว์เซอร์อ่านเอกสารเต็มเฉพาะ 10 คนในหน้าที่แสดง
> - **ความปลอดภัยข้อมูลเป็นหลัก:** view เก็บแค่ `_id` กับกลุ่ม ไม่มีชื่อ เบอร์ เลขบัตร หรือ token ตัวกรองอื่นส่งกลับแค่ `_id` ข้อมูลส่วนบุคคลออกจาก DB เฉพาะคนที่แสดงบนหน้าจอ
> - **dev ต้อง build:** view ใหม่ (manifest v10), เมธอดอ่าน view/อ่านตาม id ใน repository, แท็บรายชื่ออ่านแบบแบ่งหน้า, ทุกจุดที่เขียน `skills` เติม `skill_verifications` pending ให้ทักษะควบคุม + สคริปต์เติมของเดิม
> - **กระทบ schema:** ไม่มี field ใหม่ ไม่ bump `schema_v` เพิ่ม view 1 ตัว เติมค่า `skill_verifications` ที่ขาดในเอกสารเดิม

## Requirements

### View

| ID   | ข้อกำหนด                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-1 | เพิ่ม view `volunteer_people` ใน `_design/app` (manifest v9 → v10) ใช้เฉพาะเอกสาร `type = volunteer` reduce `_count`                                                                                                                                                                                                                                      |
| FR-2 | "ต้องตรวจ" ของเอกสารหนึ่ง = สถานะตัวตนไม่ใช่ `verified` (`identity_verification.status` หรือ `identity_verified` ถ้าไม่มี) **หรือ** มี entry ใน `skill_verifications` ที่ `status = pending`                                                                                                                                                                         |
| FR-3 | key ของแต่ละแถวมีแค่ ชื่อกลุ่ม ตัวเลขลำดับ และ `_id` ห้ามมีค่าอื่นจากเอกสาร value = `null`                                                                                                                                                                                                                                                                           |
| FR-4 | แต่ละเอกสาร emit แถวตามกลุ่มที่อยู่: `['all', rank, _id]` ทุกคน (rank 0 = ต้องตรวจและ active, 1 = พร้อมและ active, 2 = ปิดใช้งาน) · `['pending', closed, _id]` ถ้าต้องตรวจ · `['ready', closed, _id]` ถ้าไม่ต้องตรวจ · `['pending:identity', closed, _id]` ถ้าตัวตนยังไม่ผ่าน · `['pending:skill', closed, _id]` ถ้ามีทักษะรอตรวจ (`closed` = 1 เมื่อ `status = inactive` ไม่งั้น 0) |
| FR-5 | ตัวเลขบนแท็บและชิปทั้งหมดอ่านด้วยคำขอเดียว `group_level=1`                                                                                                                                                                                                                                                                                                     |

### ทักษะรอตรวจบนเอกสาร

view อ่าน catalog ทักษะไม่ได้ จึงต้องให้ `skill_verifications` บนเอกสารเป็นที่มาของ "ทักษะรอตรวจ" ทุกกรณี วันนี้ entry `pending` ถูกสร้างเฉพาะตอนสมัครผ่านหน้าสาธารณะ (`public-application.ts`) และ worker รับใบสมัคร (`volunteer_applications.py`) อาสา walk-in ที่เจ้าหน้าที่ลงทะเบียน และการเพิ่มทักษะจากหลังบ้าน/พอร์ทัล ไม่มี entry นี้

| ID     | ข้อกำหนด                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-2a  | เมื่อเขียน `skills` ทักษะที่เป็นทักษะควบคุมตาม catalog ของศูนย์ (`volunteer_skills`, category `controlled`) และยังไม่มี entry ใน `skill_verifications` ต้องได้ entry `{ status: 'pending' }` ในการเขียนครั้งเดียวกัน entry เดิม (`verified`/`rejected`/`pending`) ไม่แตะ |
| FR-2b  | จุดที่ต้องทำตาม FR-2a: `VolunteerRemoteRepository.create` และ `.update` (walk-in, ลงทะเบียนโดยเจ้าหน้าที่, dialog จัดการข้อมูล) และ worker `volunteer_profile_updates.py` (อาสาแก้ทักษะจากพอร์ทัล) จุดที่ทำอยู่แล้วคงเดิม                                                |
| FR-2c  | สคริปต์ `pnpm backfill:volunteer-skill-review` เติม entry ตาม FR-2a ให้เอกสารเดิมทุกศูนย์ แบบ dry-run เป็นค่าเริ่มต้น `--write` จึงเขียน รันซ้ำได้ (รอบสองไม่มีอะไรเปลี่ยน) เขียนด้วย read-modify-write ตาม `_rev` และไม่แตะฟิลด์อื่น                                          |
| FR-2d  | หน้าแก้ catalog `volunteer_skills` เติม entry ตาม FR-2a ทันทีหลังบันทึกสำเร็จ เมื่อการบันทึกเพิ่มทักษะเข้าหมวดควบคุม ทำเฉพาะศูนย์ที่ catalog นั้นมีผลและผู้ใช้มีสิทธิ์เขียน                                                                                                        |
| FR-2d1 | หาเฉพาะเอกสารที่มีทักษะที่เพิ่งเป็นทักษะควบคุมด้วย `_find` (`skills` `$elemMatch` `$in` รายการทักษะนั้น) ทีละไม่เกิน 50 เอกสาร เขียนด้วย `_bulk_docs` ตาม `_rev` เอกสารอื่นไม่อ่าน                                                                                        |
| FR-2d2 | เอกสารที่อ่านมาใช้เขียนเท่านั้น: ไม่เก็บใน cache ของ TanStack Query, ไม่เก็บใน web storage, ไม่แสดงบนหน้าจอ ทิ้งหลังเขียนแต่ละชุด                                                                                                                                     |
| FR-2d3 | หน้าแสดงความคืบหน้า (เติมแล้ว n จาก m คน) ถ้าล้มกลางทาง (ปิดหน้า, เน็ตหลุด, `409`) ต้องแจ้งด้วย toast และมีปุ่ม "เติมต่อ" ที่รันซ้ำได้โดยไม่ซ้ำ entry (FR-2a ไม่แตะ entry เดิม) สคริปต์ FR-2c ใช้เก็บตกได้เหมือนเดิม                                                                 |
| FR-2e  | ทักษะที่ถูกเลิกเป็นทักษะควบคุม: worker ลบ entry `skill_verifications` ของทักษะนั้นที่ `status = pending` ออก entry `verified`/`rejected` คงไว้เป็นประวัติ และเขียน audit log ต่อเอกสารว่าลบเพราะ catalog เปลี่ยน (ระบุ code ทักษะ ไม่มีข้อมูลส่วนบุคคล)                         |
| FR-2e1 | FR-2e ทำใน worker process เดิมเท่านั้น: เป็น handler บน `_changes` feed ที่ worker อ่านอยู่แล้ว เมื่อเห็นเอกสาร `config:volunteer_skills` เปลี่ยน ไม่เพิ่ม container, process หรือ `_changes` feed ใหม่                                                                |
| FR-2e2 | handler ประมวลผลทีละไม่เกิน 50 เอกสาร (`_find` เฉพาะเอกสารที่มี entry `pending` ของทักษะนั้น, `_bulk_docs` ตาม `_rev`) ไม่โหลดเอกสารทั้งศูนย์เข้าหน่วยความจำ รันซ้ำได้โดยไม่เปลี่ยนอะไร (entry ที่ลบแล้วไม่มีให้ลบอีก)                                                         |

### แท็บรายชื่อ

| ID    | ข้อกำหนด                                                                                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-6  | ไม่มีตัวกรองอื่น (ค้นหา ทักษะ ช่องทาง ประเภท บัญชี กะวันนี้): อ่านหน้าจาก view ด้วย `startkey`/`endkey` ของแท็บ, `limit = 10`, `skip = (หน้า − 1) × 10`, `reduce=false` แล้วอ่านเอกสารเต็มของ `_id` ในหน้าด้วย `_all_docs` `keys`                                                                     |
| FR-7  | ลำดับ = ลำดับ key ของ view: ต้องตรวจก่อน ปิดใช้งานท้ายสุด ในกลุ่มเดียวกันเรียงตาม `_id` (ULID = ลำดับที่สร้าง) ตรงกับลำดับปัจจุบัน                                                                                                                                                                   |
| FR-8  | มีตัวกรองอื่น: อ่าน `_id` ทั้งหมดของแท็บจาก view (`reduce=false` ไม่ `include_docs`) แล้วตัดด้วย `_id` ที่ตรงตัวกรองอื่น (FR-9–FR-11) คงลำดับของ view แบ่งหน้าจากรายการ `_id` นั้น แล้วอ่านเอกสารเต็มเฉพาะหน้า                                                                                           |
| FR-9  | ค้นหา ทักษะ ช่องทาง ประเภทบุคลากร: `_find` selector `type = volunteer` ร่วมกับเงื่อนไขของตัวกรอง (`source`, `personnel_type`, `skills $elemMatch`, ค้นข้อความด้วย `$or` ของ `$regex` บน `first_name` `last_name` `nickname` `phone` `volunteer_code` `occupation`) โดยตั้ง `fields: ['_id']` |
| FR-10 | ข้อความค้นหา: ตัดช่องว่าง จำกัด 100 ตัวอักษร escape อักขระพิเศษของ regex ทุกตัวก่อนใส่ `$regex` (กัน regex injection/ReDoS) ไม่ส่ง regex ที่ผู้ใช้พิมพ์ตรง ๆ คำค้น V-xxx และเบอร์โทรยังตรงแบบเดิม (ไม่สนขีด/ช่องว่าง)                                                                                          |
| FR-11 | ตัวกรองบัญชีใช้ `_id` จากรายการบัญชีที่หน้าอ่านอยู่แล้ว (`useShelterVolunteerAccounts`) ตัวกรองกะวันนี้ใช้ `volunteer_id` จากกะของวันนี้ (`useTodayAttendance`) ไม่อ่านโปรไฟล์เพิ่ม                                                                                                                      |
| FR-12 | เอกสารที่อ่านมาแสดงในตาราง ใช้ `fields` ไม่รวม `national_id`, `national_id_hash`, `phone_hash`, `tracking_token`, `tracking_token_hash` dialog ที่ต้องใช้ค่าเหล่านี้อ่านเอกสารเต็มของคนนั้นตอนเปิดเท่านั้น                                                                                          |
| FR-13 | หน้าที่เกินหน้าสุดท้าย (รายการหดระหว่างดู) แสดงหน้าสุดท้ายแทนหน้าว่าง เปลี่ยนตัวกรองแล้วกลับหน้า 1                                                                                                                                                                                                 |
| FR-14 | ตัวเลข ตัวกรอง และลำดับบนหน้าจอเท่าเดิม ยกเว้นกรณีใน "พฤติกรรมที่เปลี่ยน"                                                                                                                                                                                                                   |

### ความปลอดภัยข้อมูล

| ID    | ข้อกำหนด                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------- |
| SEC-1 | เปิดแท็บรายชื่อแล้ว response จาก CouchDB มีข้อมูลส่วนบุคคลเฉพาะคนในหน้าที่แสดง (ไม่เกิน 10 คน) ตรวจด้วย e2e ที่ดัก network                |
| SEC-2 | view index ไม่เก็บข้อมูลส่วนบุคคล (FR-3) ลบหรือแก้เอกสารแล้วแถวใน view หายเมื่อ index อัปเดตครั้งถัดไป ไม่ต้องตามลบจากที่อื่นเมื่อมีคำขอลบข้อมูล |
| SEC-3 | สิทธิ์อ่าน view = สิทธิ์อ่าน DB ของศูนย์เดิม (`_security` members) ไม่เปิด endpoint ใหม่ ไม่ใช้ admin credential ฝั่ง client             |
| SEC-4 | ไม่เก็บรายชื่อหรือผลค้นหาไว้ใน `localStorage`/`sessionStorage` cache ของ TanStack Query อยู่ในหน่วยความจำเท่านั้น                   |

## Why

- #1635: แท็บรายชื่อโหลดโปรไฟล์อาสาทั้งศูนย์แล้วกรองในเบราว์เซอร์ ศูนย์ที่มีอาสาหลายพันคนช้า และส่งชื่อ เบอร์ เลขบัตรของทุกคนไปที่เครื่องเจ้าหน้าที่ทุกครั้งที่เปิดหน้า แม้จะดูแค่ 10 คน
- ใช้ view แทนการเก็บ flag บนเอกสาร (ตัดสินใจ 2026-12-05) เพราะ:
  - เอกสาร `volunteer` ถูกเขียนจากอย่างน้อย 7 จุด (repository ฝั่งหน้าเว็บ, BFF สมัครงานสาธารณะ, BFF เช็คอินพอร์ทัล, worker Python 3 ตัว, seed/สคริปต์ migrate) flag บนเอกสารต้องคำนวณให้ตรงกันทุกจุด
  - "ทักษะที่ต้องมีใบรับรอง" มาจาก master data `volunteer_skills` ของแต่ละศูนย์ ซึ่ง SM แก้ได้ทุกเมื่อ flag ที่เก็บไว้จะเก่าทันทีที่ catalog เปลี่ยน
  - view คำนวณกลุ่มจากเอกสารเองใน DB ไม่ต้องเพิ่ม field ส่วนทักษะรอตรวจต้องให้ entry `pending` บนเอกสารครบ (FR-2a–2d) ซึ่งเป็น field ที่มีอยู่แล้ว
- Mango จัดเรียงตามค่าที่คำนวณข้ามฟิลด์ (FR-2) และนับจำนวนไม่ได้ จึงใช้ view สำหรับกลุ่ม ลำดับ และตัวเลข

## พฤติกรรมที่เปลี่ยน

- **ทักษะรอตรวจ:** ตอนนี้หน้าเทียบ `skills` กับ catalog ณ ตอนเปิดหน้า หลังเปลี่ยนใช้ entry `pending` บนเอกสาร (FR-2a–2d ทำให้ตรงกันในกรณีปกติ) ป้าย "รอตรวจใบรับรองทักษะ" บนการ์ดยังเทียบ catalog เหมือนเดิม
- **ค้นหา:** ทำใน DB ด้วย `$regex` ที่ escape แล้ว ผลเหมือนเดิมสำหรับชื่อ ชื่อเล่น อาชีพ รหัส V-xxx และเบอร์โทร

>

## นอก CR นี้

หน้ามอบหมายงาน หน้าบัญชีอาสา หน้าเช็คอินหน้างาน และ Audit Trail ในแท็บตารางกะ (#1635 ข้อ 3–4) ยังโหลดโปรไฟล์ทั้งศูนย์ จะเสนอแยกหลัง CR นี้ใช้งานได้ หน้าเหล่านี้ใช้ view และวิธีค้นหาใน CR นี้ซ้ำได้

## Acceptance

- unit: map function ของ view ให้แถวตาม FR-4 ครบทุกกรณี (ตัวตนยังไม่ผ่าน, ทักษะรอตรวจ, ทั้งสอง, พร้อม, ปิดใช้งาน, เอกสารที่ไม่ใช่ volunteer ไม่ emit) และไม่มีค่าอื่นนอกจากกลุ่ม ตัวเลข `_id` ใน key
- unit: FR-2a ที่ create/update และ worker (ทักษะควบคุมใหม่ได้ `pending`, entry เดิมไม่เปลี่ยน, ทักษะทั่วไปไม่ได้ entry) และสคริปต์ FR-2c รันซ้ำไม่เปลี่ยนอะไร
- unit: FR-2d เติมเฉพาะเอกสารที่มีทักษะที่เพิ่งเป็นทักษะควบคุม ทีละไม่เกิน 50, ล้มกลางทางแล้วกด "เติมต่อ" ได้ผลเท่ากับรันรอบเดียว, ไม่มีเอกสารอาสาค้างใน query cache หลังเติมเสร็จ
- pytest: FR-2e ลบเฉพาะ entry `pending` ของทักษะที่เลิกควบคุม, `verified`/`rejected` คงเดิม, มี audit ต่อเอกสาร, รันซ้ำไม่เปลี่ยนอะไร, ทำงานบน `_changes` feed เดิม (ไม่มี task/feed ใหม่ใน `main.py`)
- unit: escape ข้อความค้นหา (อักขระพิเศษ regex ทุกตัว, ยาวเกิน 100, V-xxx มี/ไม่มีขีด, เบอร์มีขีด)
- e2e: เปิดแท็บรายชื่อในศูนย์ที่มีอาสามากกว่า 10 คน response ไม่มีโปรไฟล์ของคนนอกหน้าที่แสดง (SEC-1) ตัวเลขบนแท็บ ชิป และลำดับเท่ากับก่อนเปลี่ยน
- deploy view แล้ว `tent_view.version = 10` บนทุกศูนย์

## Impact

- `_design/app` สร้าง index ใหม่ครั้งแรกตอน deploy (ผ่าน view lifecycle candidate/warm/promote เดิม) ศูนย์ที่มีเอกสารมากใช้เวลา build index ตอน warm
- worker: `volunteer_profile_updates.py` ต้องอ่าน catalog `volunteer_skills` ของศูนย์ (FR-2b) และมี handler ใหม่บน `_changes` feed เดิมสำหรับ FR-2e ไม่เพิ่ม process/container จึงไม่เพิ่ม RAM ตอน deploy นอกจากชุดละ 50 เอกสารขณะทำงาน
- หน้าแก้ catalog: หลังบันทึกที่เพิ่มทักษะควบคุม เบราว์เซอร์ของ SM/SA อ่านและเขียนเอกสารอาสาที่มีทักษะนั้น (FR-2d) ข้อมูลไม่แสดงบนหน้าจอและไม่ถูกเก็บ
- ไม่กระทบ FastAPI, public plane, VDU

## Migration

- ไม่ bump `schema_v` แต่มีการเติมค่าในเอกสารเดิม: รัน FR-2c `--write` ทุกศูนย์ก่อนโค้ดแท็บรายชื่อขึ้น ถ้าไม่รัน อาสา walk-in ที่มีทักษะควบคุมจะไม่ขึ้นในแท็บ "ต้องตรวจ"
- deploy: `pnpm deploy:shelter-views --deploy-candidate --write --confirm` แล้ว `--promote --write --confirm` (view manifest v10) บน staging ก่อน production และ central ก่อน edge ก่อนโค้ดแท็บรายชื่อขึ้น ถ้าโค้ดขึ้นก่อน view guard จะแจ้งว่า view เวอร์ชันไม่ตรง

## Decision log

- 2026-12-05 — proposed (#1635); ผู้ใช้เลือก: ใช้ view แทนการเก็บ flag บนเอกสาร, ยึดความปลอดภัยข้อมูลเป็นหลัก, track เป็น draft CR ใน PR เอกสารแยก ให้ @fishcanwalk approve · ตอนร่างพบว่า walk-in/แก้ทักษะไม่สร้าง entry `pending` จึงเพิ่ม FR-2a–2e
- 2026-12-07 — ผู้ใช้ตัดสิน NEEDS DECISION 2 ข้อ: (1) FR-2d ให้หน้าเว็บเติม entry `pending` ทันทีหลังบันทึก catalog (ไม่ต้องรอรันสคริปต์) (2) FR-2e ให้ worker ลบ entry `pending` ของทักษะที่เลิกควบคุม โดยต้องอยู่ใน worker ตัวเดิมตัวเดียว ไม่เพิ่ม process/container เพื่อไม่ให้กิน RAM ตอน deploy · เพิ่ม FR-2d1–2d3, FR-2e1–2e2 ให้ทำเป็นชุดละ 50 เอกสาร
