---
id: draft-centralized-requirement-groups
title: Food Sphere requirement groups — central atomic configuration
status: proposed
date: 2026-11-29
updated: 2026-12-07
requested_by: project owner, PR #1600 implementation
layer: volatile
affects:
  - docs/data/schema.md §4.7, §5.0, §7, §8
  - docs/data/data-model.md central_ops
  - docs/prd/role-permission-matrix.md (requirement_group row)
  - storage location and write policy for requirement_group
  - frontend/src/lib/features/sop-ratios
why: baseline and shelter override writes can race across two CouchDB databases; one central revision must serialize updates and validate uniqueness against every effective shelter configuration.
migration: freeze edits, deploy legacy write guards, run the migration dry-run and then --write --confirm; retain old records read-only. If central is unavailable, return 503 for writes and show only already-loaded query cache with a stale notice.
---

# Food Sphere requirement groups — central atomic configuration

## สรุป

- **เปลี่ยนอะไร:** ย้าย requirement group ทั้ง baseline และ override ของทุกศูนย์ จาก `catalog` + `shelter_*` ไปเป็นเอกสารกลางเอกสารเดียว `central_ops/requirement_group_configuration:central` เขียนผ่าน BFF เท่านั้น
- **ทำไม:** กฎ "1 สินค้า อยู่ได้ 1 กลุ่ม active" (#1282) ต้องตรวจ baseline และ override พร้อมกัน ซึ่งทำแบบ atomic ข้ามสอง database ไม่ได้
- **Dev ต้อง build:** BFF `/api/v1/sop-ratios/requirement-groups`, การตรวจสินค้าซ้ำทุก scope, guard บล็อกการเขียนแบบเดิม, สคริปต์ migration
- **กระทบ:** ที่เก็บและสิทธิ์เขียนของ `requirement_group`, schema.md §4.7/§5.0/§7/§8, data-model.md `central_ops`, role-permission-matrix

## ขอบเขต (เทียบกับ issue #1282)

| ส่วน | อยู่ใน #1282 | เหตุผลที่อยู่ใน CR นี้ |
| --- | --- | --- |
| กฎ 1 สินค้า 1 กลุ่ม active + validation ตอนบันทึก | ใช่ | — |
| ย้ายไปเอกสารกลาง | ไม่ | ตรวจกฎข้าม `catalog` กับ `shelter_*` แบบ atomic ไม่ได้ ถ้าไม่รวมไว้ที่เดียว การเขียนพร้อมกันจะหลุดกฎได้ |
| Guard บล็อกการเขียน `requirement_group` แบบเดิม | ไม่ | ถ้ายังเขียนแบบเดิมได้ ข้อมูลจะมีสองที่และกฎถูกข้ามได้ |
| เขียนผ่าน BFF แทน session ตรง | ไม่ | การตรวจทุก scope และ compare-and-set ต้องทำฝั่ง server ที่เดียว ผู้มีสิทธิ์ (SA / SM / WH) ไม่เปลี่ยน |

## Why

### ทางเลือกที่พิจารณา

| ทางเลือก | ข้อดี | ข้อเสีย | ผล |
| --- | --- | --- | --- |
| A. คงที่เก็บเดิม (`catalog` + `shelter_*`) แล้วตรวจในแอป | ไม่ต้อง migrate | ตรวจข้ามสอง database ไม่ atomic: SA แก้ baseline พร้อมกับศูนย์แก้ override แล้วสินค้าซ้ำหลุดได้ | ตัด |
| B. แยกเอกสารต่อศูนย์ใน `central_ops` (baseline 1 + override ศูนย์ละ 1) | ศูนย์ไม่แย่ง revision กัน | ตรวจข้ามเอกสารยังไม่ atomic เมื่อ baseline เปลี่ยนพร้อม override | ตัด |
| **C. เอกสารกลางเอกสารเดียว** | revision เดียวเรียงลำดับทุกการเขียน ตรวจครบทุก scope ในครั้งเดียว | ทุกศูนย์แย่ง revision เดียวกัน (retry ≤3) และเอกสารโตตามจำนวนศูนย์ | **เลือก** |

ทางเลือก C ยอมรับการแย่ง revision ได้ เพราะ requirement group เป็นค่า config ที่แก้นาน ๆ ครั้ง ไม่ใช่งานหน้างานรายวัน

### ทำไมไม่ fallback ไป edge

- โดยทั่วไป CLAUDE.md ให้ edge CouchDB เป็นที่เขียนสำรองเมื่อ central ใช้ไม่ได้ แต่ CR นี้ยกเว้นเฉพาะ requirement group
- ถ้าให้ edge รับการเขียน config จะมีสองสำเนาที่แก้ได้ ซึ่งคือปัญหา race เดิมที่ CR นี้แก้
- เอกสารกลางไม่ replicate ไป edge (data-model.md `central_ops`)
- ผลกระทบตอน central ล่มจำกัดอยู่ที่การแก้ config: หน้าวิเคราะห์ยังแสดงข้อมูลที่โหลดไว้แล้วได้ พร้อมแจ้งว่าข้อมูลอาจไม่เป็นปัจจุบัน

## Change

- **FR-1:** baseline และ override ของทุกศูนย์เก็บใน `central_ops/requirement_group_configuration:central`
- **FR-2:** อ่านและเขียนผ่าน `/api/v1/sop-ratios/requirement-groups` เท่านั้น โดย BFF ตรวจ session, ขอบเขตศูนย์ และ capability
- **FR-3:** SA แก้ baseline และ override ของทุกศูนย์ได้ ส่วน shelter manager และ warehouse staff แก้ได้เฉพาะ override ของศูนย์ตัวเอง
- **FR-4:** ใช้ `_rev` ของเอกสารกลางเป็นจุด compare-and-set เมื่อ revision ชนกัน ให้โหลดใหม่ ตรวจสินค้าไม่ซ้ำใน item-map ของ baseline และของ configuration ที่มีผลของทุกศูนย์ แล้วลองใหม่ได้สูงสุด 3 ครั้ง
- **FR-5:** เก็บเอกสาร `requirement_group` เดิมใน `catalog` และ `shelter_*` ไว้อ้างอิงย้อนหลัง แต่บล็อกการเขียนจาก session และ replication โค้ดแอปไม่อ่านและไม่เขียนเอกสารเหล่านี้อีก
- **FR-6:** เมื่อ central ใช้ไม่ได้ ให้ระงับการแก้ requirement group (การเขียนตอบ 503) หน้าที่มีข้อมูล query อยู่แล้วแสดงต่อได้พร้อมข้อความว่าข้อมูลอาจไม่เป็นปัจจุบัน ไม่มี write queue และไม่ fallback ไป edge
- **FR-7:** migration ไม่เขียนทับเอกสารกลางที่มีอยู่แล้ว และไม่ลบเอกสารต้นทาง
- **FR-8:** การ seed master ใหม่สร้างเอกสารกลางเฉพาะเมื่อ `catalog` ไม่มี `requirement_group` เดิมและยังไม่มีฐานข้อมูลศูนย์ กรณีอื่นต้องรัน migration ก่อน

## Impact

- `docs/data/schema.md` §4.7, §5.0, §7, §8 · `docs/data/data-model.md` `central_ops` · `docs/prd/role-permission-matrix.md`
- `frontend/src/lib/features/sop-ratios` (domain, data, application, server, ui)
- `_design/access` ของ `catalog` และทุก `shelter_*`
- สคริปต์ `pnpm migrate:requirement-groups`

## Migration (Cutover)

### ภาพรวม

| ขั้น | ทำอะไร | ต้องได้ก่อนไปขั้นถัดไป |
| --- | --- | --- |
| 1 | Freeze: แจ้งเจ้าหน้าที่หยุดแก้ requirement group | — |
| 2 | ขณะแอปเก่ายังให้บริการ รัน `pnpm migrate:requirement-groups` (dry-run) แล้วแก้ conflict ผ่าน UI เดิม | ขึ้น `validated … DRY RUN` (G1) |
| 3 | Backup | ไฟล์ export ครบ (G2) |
| 4 | Deploy guard: `pnpm sync:central --write --confirm` แล้วต่อด้วย `pnpm redeploy:access --write --confirm` | การเขียนแบบเดิมได้ 403 ทั้งสองฐาน (G3) |
| 5 | รัน dry-run ซ้ำ | ต้อง clean (G1) |
| 6 | `pnpm migrate:requirement-groups --write --confirm` ครั้งเดียว | สร้างเอกสารกลางสำเร็จ |
| 7 | Verify แล้วจึง deploy BFF และ client | ผลเทียบเท่าของเดิม (G4) |
| 8 | กลับมาแก้ไขได้ตามปกติ | — |

### ข้อกำหนดของแต่ละขั้น

- **ขั้น 2 รันก่อน guard:** dry-run เป็นการอ่านอย่างเดียว ไม่ต้องมี guard เมื่อ guard ทำงานแล้ว แม้แต่ SA ก็แก้ legacy group ผ่าน UI ไม่ได้ (403 `requirement_group is managed through the central service`) สินค้าซ้ำที่เหลือจึงแก้ได้ด้วย admin credentials เท่านั้น
- **ขั้น 2 รายงานทีละรายการ:** dry-run รายงาน conflict ครั้งละหนึ่งรายการ ให้แก้แล้วรันซ้ำ ขั้นนี้เป็นขั้นเดียวที่อนุญาตให้แก้ผ่าน UI เดิม (controlled remediation)
- **ขั้น 4 ต้องผ่าน gate:** throwaway session user เขียน legacy `requirement_group` ลง `catalog` และ `shelter_*` หนึ่งฐาน ต้องได้ 403 ทั้งสองฐาน
- **ขั้น 5 ถ้ามี conflict:** แปลว่ามีการเขียนหลุดเข้ามาก่อน guard ให้แก้ด้วย admin credentials แล้วรันใหม่
- **ขั้น 6 รันได้ครั้งเดียว:** สร้างเอกสารกลางด้วย `PUT` ธรรมดา การรันซ้ำหรือการสร้างพร้อมกันจะถูกปฏิเสธ (409 / "already exists")
- **ขั้น 7 ลำดับบังคับ:** ห้ามรันแอปใหม่ก่อนขั้น 6 เพราะถ้ายังไม่มีเอกสารกลาง ทุกการอ่านและเขียนจะตอบ 503
- **การเขียนพร้อมกัน:** สคริปต์ไม่บังคับ freeze สิ่งที่กันการเขียนแบบเดิมที่หลุดเข้ามาระหว่าง validate กับการสร้างเอกสารคือ guard ของขั้น 4 สคริปต์ไม่ตรวจว่า guard ทำงานอยู่ gate ของขั้น 4 จึงบังคับ หลังขั้น 6 revision เดียวของเอกสารกลางจะเรียงลำดับทุกการเขียน (FR-4)

ลำดับนี้ทดสอบแล้วบน CouchDB 3.5 ชั่วคราวที่ seed ด้วยโค้ดเดิม (legacy group 5 กลุ่ม, 4 ศูนย์)

### หยุดและห้ามไปต่อเมื่อ

- dry-run ไม่ clean
- ไม่มี backup
- gate ขั้น 4 ไม่ได้ 403 ครบทั้งสองฐาน
- สคริปต์รายงาน "central configuration already exists" แปลว่ามีคน migrate ไปแล้ว ให้ตรวจสอบ ห้ามเขียนทับ
- ฐานข้อมูลศูนย์ใดไม่มี registry entry
- request ใดตอบ 5xx การ `PUT` ครั้งเดียวสำเร็จทั้งหมดหรือไม่สำเร็จเลย ให้ตรวจเอกสารก่อนลองใหม่

## Backup, verification และ rollback

### Backup (ก่อนขั้น 4)

- Export เอกสาร `requirement_group` เดิมทั้งหมดจาก `catalog` และทุก `shelter_*` (ใช้ `_find` ตาม `type`)
- บันทึก `_design/access` ปัจจุบันของ `catalog` และทุก `shelter_*`
- ก่อนขั้น 6 ใน `central_ops` ยังไม่มีอะไรต้องสำรอง

### Restore

- เอกสารข้อมูล: `PUT` กลับ**โดยไม่ใส่ `_rev`** (CouchDB สร้างใหม่ทับ tombstone ถ้าส่ง `_rev` ของ tombstone จะได้ 409)
- design document: `PUT` พร้อม `_rev` ปัจจุบัน
- ผลซ้อม: baseline group กับ override ที่ถูกลบกู้คืนได้ และเอกสารเดิมทุกตัวตรงกับไฟล์ export (ไม่นับ `_rev`)

### Verification หลังขั้น 6 (release gate)

- เอกสารกลางต้องมีอยู่
- สำหรับ baseline และทุกศูนย์ configuration ที่มีผลซึ่ง API ใหม่ส่งกลับ (`GET …/requirement-groups[?shelterCode=]`) ต้องเท่ากับของเดิม ของเดิมคือ baseline ซ้อนทับด้วย override ของศูนย์ตาม `_id` โดย override ที่ inactive ยังถือเป็นการ override
- ผลต้องเป็น ไม่มีกลุ่มขาด ไม่มีกลุ่มเกิน ไม่มีฟิลด์ไม่ตรง
- เปรียบเทียบทุกฟิลด์ ยกเว้น `_rev`, `schema_v`, `created_at`, `updated_at`, `created_by`, `updated_by` เทียบปริมาณตามค่าทศนิยม และ `status` ที่ไม่มีให้อ่านเป็น `active`
- เอกสารเดิมต้องไม่เปลี่ยน (`_rev` เดิม) และการเขียนผ่าน session ต้องยังถูกปฏิเสธ

### Rollback

| ช่วงเวลา | ทำอย่างไร | ผลซ้อม |
| --- | --- | --- |
| ก่อนขั้น 6 | Restore `_design/access` ที่บันทึกไว้ ข้อมูลเดิมไม่เคยถูกแก้ แอปเก่าใช้งานต่อได้ | หลัง restore SA และ SM เขียนแบบเดิมที่ valid ได้อีกครั้ง |
| หลังขั้น 6 ก่อน deploy แอปใหม่ | Export แล้วลบเอกสารกลาง และ restore `_design/access` ยังไม่มีอะไรอื่นเขียนลงเอกสารกลาง | เอกสารเดิมเหมือนก่อน migrate ทุกประการรวม `_rev` และ API ใหม่ตอบ 503 เมื่อไม่มีเอกสาร |
| หลัง deploy แอปใหม่ | Roll forward เท่านั้น เอกสารเดิมไม่มีการแก้ไขหลัง cutover ถ้าย้อนกลับ การแก้ไขเหล่านั้นจะหาย เว้นแต่ export เอกสารกลางแล้ว apply กลับด้วยมือ `audit_log` เป็น append-only จึงคงอยู่ | — |

## Release gates

ทุก gate เป็นข้อบังคับ ผู้ปฏิบัติงานบันทึกหลักฐานในตั๋ว rollout และไม่มี gate ใดข้ามได้เพราะ gate ถัดไปผ่าน

| Gate | ผ่านเมื่อ | หลักฐานที่ต้องบันทึก |
| --- | --- | --- |
| G1 dry-run clean | `pnpm migrate:requirement-groups` (read-only) แสดง `validated N baseline group(s), M shelter(s), K override(s)` และ `DRY RUN` โดยไม่มี conflict หรือ schema error | ผลลัพธ์เต็มและเวลา ทั้งก่อนและหลัง guard (ขั้น 2 และ 5) |
| G2 backup กู้คืนได้ | มีไฟล์ export ของ `requirement_group` เดิมทั้งหมดและ `_design/access` ทั้งหมด และกู้เอกสารที่ลบแล้วหนึ่งตัวบนฐานทดลองด้วย `PUT` ไม่ใส่ `_rev` ได้ตรงกับ export (ไม่นับ `_rev`) | ชื่อไฟล์ export, จำนวนเอกสาร, `sha256` ของแต่ละไฟล์, ผลซ้อม restore |
| G3 guard ทำงาน (Guard Option A) | (a) `pnpm redeploy:access --write --confirm` รายงาน `failed=0`; (b) throwaway session ของ SA และ SM เขียน `requirement_group` เดิมที่ **valid ครบ** ลง `catalog` และ `shelter_*` หนึ่งฐาน ได้ HTTP 403 พร้อมข้อความ `requirement_group is managed through the central service`; (c) `_design/access` ของ `catalog` และทุก `shelter_*` มีข้อความนั้น | status และข้อความของการเขียนทั้งสอง, รายชื่อฐานที่ตรวจในข้อ (c) |
| G4 ผลเทียบเท่าของเดิม | หลัง `--write` configuration ที่มีผลจากเอกสารกลางเท่ากับของเดิม ตามเกณฑ์ใน Verification และเอกสารเดิมมี `_rev` ตรงกับ snapshot ก่อน `--write` | ผลการเปรียบเทียบ, `_rev` ของเอกสารกลาง, `sha256` ของ configuration ที่มีผล, ไฟล์ snapshot |

- **G3(b) ต้องใช้เอกสารที่ valid ครบ:** เอกสารที่กฎเดิมก็ปฏิเสธอยู่แล้ว (ฟิลด์ขาด, `created_by` ผิด) จะได้ 403 แม้ไม่มี guard ทำให้ gate ผ่านด้วยเหตุผลที่ผิด
- **เครื่องมือ G4** (`pnpm verify:requirement-groups` พร้อม unit test) ส่งมอบใน CR และ PR ของตัวเอง rollout เริ่มไม่ได้จนกว่าเครื่องมือนี้จะอยู่ใน repository
- **Guard precheck อัตโนมัติ** (สคริปต์ปฏิเสธ `--write` เมื่อ guard ยังไม่ทำงาน) เป็น CR และ PR แยก เป็นส่วนเสริม ไม่ใช่เงื่อนไขของ CR นี้ ระหว่างนี้ผู้ปฏิบัติงานทำ G3 ด้วยมือ

## คำศัพท์

| คำ | ความหมาย |
| --- | --- |
| baseline | ค่า requirement group ส่วนกลางที่ทุกศูนย์ใช้ ถ้าศูนย์ไม่ได้ override |
| override | ค่าที่ศูนย์ตั้งเองทับ baseline เฉพาะศูนย์นั้น |
| configuration ที่มีผล (effective configuration) | baseline ที่ซ้อนทับด้วย override ของศูนย์ คือค่าที่ศูนย์นั้นใช้จริง |
| `_rev` / revision | เลขรุ่นของเอกสาร CouchDB เปลี่ยนทุกครั้งที่เขียน |
| compare-and-set | เขียนได้เฉพาะเมื่อ `_rev` ยังเป็นรุ่นที่อ่านมา ถ้ามีคนเขียนก่อน การเขียนจะชน (409) แล้วต้องโหลดใหม่ |
| tombstone | ร่องรอยที่ CouchDB เก็บไว้หลังลบเอกสาร |
| guard | กฎใน `_design/access` (`validate_doc_update`) ที่ปฏิเสธการเขียน `requirement_group` แบบเดิม |
| Guard Option A | ผู้ปฏิบัติงานตรวจด้วยมือว่า guard ทำงาน (gate G3) ต่างจาก Option B ที่ให้สคริปต์ตรวจเอง |
| throwaway session user | ผู้ใช้ทดสอบที่สร้างไว้ใช้ครั้งเดียวสำหรับตรวจ gate |
| dry-run | รันสคริปต์แบบอ่านอย่างเดียว ไม่เขียนอะไร |

## Decision log

- 2026-11-29 — proposed
- 2026-12-03 — เพิ่มลำดับ rollout, release gates G1–G4, เงื่อนไขหยุด, วิธี restore และขอบเขต rollback
- 2026-12-07 — แยกออกจาก PR #1600 เป็น PR ของตัวเอง เพิ่มสรุป ขอบเขตเทียบ issue ทางเลือกที่พิจารณา เหตุผลที่ไม่ fallback ไป edge และคำศัพท์ จัดรูปแบบใหม่โดยไม่เปลี่ยนกฎ
