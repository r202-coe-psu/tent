---
title: "Full-System Role Permission Matrix (R2-R4 & V10)"
status: approved
created: 2026-06-04
updated: 2026-12-15 # decision sync 2026-12-15 — DON รับของ M6 ที่หน้า "บริจาค" (แก้ CR-274 D-2 / D-2a) · CR-274 D-9, D-10 (2026-12-15) §3: ใบ `resource` เดิมไม่แสดงในรายการส่งต่อ (เปิดทาง URL) · เมนู M6 ชื่อ "สิ่งของจากคลังกลาง" · 2026-12-14 # CR-274 (approved 2026-12-11, #1251) §3: แถว Referral (ชื่อ/ลิงก์ + หมายเหตุ `resource` ไม่มีทางเข้าสร้างใน UI) · รับของ / ปิดใบ donation `channel: m6` ย้ายจากแถว Donation ไปแถว Central Warehouse (M6) — SA, SM, WS (`donation_staff` ไม่ได้อีก) · 2026-12-11 # CR-276 + CR-211 A3 (Jackyzaz, 2026-12-11, PR #1650) §3.1: SM ดู/ออก QR ใหม่ให้ user อื่นได้เฉพาะ user ในศูนย์ที่ทำงานอยู่ (`shelter_code`) · CR-262 + A1 (approved 2026-11-18, #1447) แถว Evacuee status revert ใน §3 (override ทุกสถานะ → ทุกสถานะ): SA เต็ม, SM ในศูนย์ตน, REG ไม่ได้ · CR-259 (approved, #1357) แถว Audit Log ใน §3: SA ทุกศูนย์ / SM scope · Amendment CR-227 A1 (proposed, #477) หมายเหตุใต้ตาราง §3: scope ของแถว Donation = capability ในศูนย์นั้น · CR-252 (approved 2026-11-12, #1242) แถวใหม่ Shelter registry / Profile management ใน §3: ตั้ง `is_external` ตอนสร้างเฉพาะ SA, immutable หลังสร้าง, SM แก้ศูนย์ External ไม่ได้ · draft CR central-warehouse-m6 (2026-11-12, implemented on `feat/m6-central-warehouse`, CR number pending) แถว Central Warehouse (M6) ใน §3: SA / SM / WS ดูคลังกลาง ขอเบิก และยกเลิกใบเบิกได้ — `supply_coordinator` ไม่ได้ (D2) · draft CR referral-m5 (implemented, CR number pending) แถว Referral — medical-emergency ใน §3: MED สร้าง/ส่ง/ถอน referral ทางการแพทย์ได้ (D8, D16) · CR-228 (approved 2026-11-04, PR #1118) แถว Volunteer Verification (ผลจากศูนย์อื่น) ใน §3; CR-235 (approved 2026-11-06 โดย kong, #1189) แถว Stock Parameter Overrides: WS แก้ replenishment_policy / requirement_group / food_sphere_standard ของศูนย์ตนได้ + บังคับที่ validate_doc_update (supply_coordinator ไม่ได้); CR-230 (approved 2026-11-06 โดย kong, #1186) แถว Shelter Storage Points: WS แก้ sub_storage ได้; decision sync หน้า readiness (#478, PR #1181) เข้าได้เฉพาะ SA + SM ของศูนย์นั้น; 2026-11-04 CR-227 (approved 2026-11-04, #1121) donation_staff บทบาทที่ 13 + คอลัมน์ DON + แถว Donation ใน §3; 2026-11-04 CR-213 / CR-221 (+ Amendment A1, approved 2026-11-04 โดย Soravit Sukkarn) แถว VC §1 และ User Management: VC ออกสิทธิ์แบบมีวันหมดให้จิตอาสา; 2026-11-02 CR-217 Amendment A1 (approved 2026-11-02 โดย kong, PR #1076) แถว Recipe บังคับใน validate_doc_update ด้วย; 2026-10-30 CR-211 (approved 2026-10-30, #1011) ตารางบัตร QR เจ้าหน้าที่ใต้ §3; 2026-10-29 #879 ข้อ 1 ตัดการส่งต่อผู้ป่วยออกจากคำอธิบาย MED; 2026-10-28 CR-203 (approved 2026-10-27, #930) pr_staff บทบาทที่ 12 + คอลัมน์ PR แถว kiosk; CR-204 แยกแถว Stock Distribution (WS/SM เบิกจ่าย, SC ไม่ได้); 2026-10-26 CR-153 แยก Daily SOP UI visibility กับ CouchDB read; 2026-10-24 CR-153 amendment Daily SOP Read = UI-visibility; 2026-10-20 CR-153 Daily SOP rows; CR-155 amend incident log เฉพาะ SA/SM/SO; 2026-10-18 CR-165 kiosk_staff แทน banner_staff (11th role) + CR-162 path `/back-office/kiosks/banners`; 2026-10-11 CR-162 banner_staff; เดิม: CR-093 (Compound Roles) & CR-104 (Volunteer Backoffice, 10-Role Taxonomy, Health Policy); decision sync 2026-10-10; CR-155 shelter_incident แทน shelter_report; CR-230 (approved 2026-11-06 โดย kong, #1186) แถว Shelter Storage Points: WS แก้ sub_storage ได้; decision sync หน้า readiness (#478, PR #1181) เข้าได้เฉพาะ SA + SM ของศูนย์นั้น; 2026-11-05 CR-222 (proposed — รอ PO approve PR โค้ด) แถว Label Printer + Print Job; 2026-11-04 CR-227 (approved 2026-11-04, #1121) donation_staff บทบาทที่ 13 + คอลัมน์ DON + แถว Donation ใน §3; 2026-11-04 CR-213 / CR-221 (+ Amendment A1, approved 2026-11-04 โดย Soravit Sukkarn) แถว VC §1 และ User Management: VC ออกสิทธิ์แบบมีวันหมดให้จิตอาสา; 2026-11-02 CR-217 Amendment A1 (approved 2026-11-02 โดย kong, PR #1076) แถว Recipe บังคับใน validate_doc_update ด้วย; 2026-10-30 CR-211 (approved 2026-10-30, #1011) ตารางบัตร QR เจ้าหน้าที่ใต้ §3; 2026-10-29 #879 ข้อ 1 ตัดการส่งต่อผู้ป่วยออกจากคำอธิบาย MED; 2026-10-28 CR-203 (approved 2026-10-27, #930) pr_staff บทบาทที่ 12 + คอลัมน์ PR แถว kiosk; CR-204 แยกแถว Stock Distribution (WS/SM เบิกจ่าย, SC ไม่ได้); 2026-10-26 CR-153 แยก Daily SOP UI visibility กับ CouchDB read; 2026-10-24 CR-153 amendment Daily SOP Read = UI-visibility; 2026-10-20 CR-153 Daily SOP rows; CR-155 amend incident log เฉพาะ SA/SM/SO; 2026-10-18 CR-165 kiosk_staff แทน banner_staff (11th role) + CR-162 path `/back-office/kiosks/banners`; 2026-10-11 CR-162 banner_staff; เดิม: CR-093 (Compound Roles) & CR-104 (Volunteer Backoffice, 10-Role Taxonomy, Health Policy); decision sync 2026-10-10; CR-155 shelter_incident แทน shelter_report
note: decision sync 2026-10-10 — VC may access /back-office/volunteers (job board/shifts), REG may access Station 2 medical screening; portal groups menus by department (ฝ่าย): ทะเบียน(REG; TRG/MED เห็นเฉพาะ Station 2), ครัว(KS), พัสดุและคลัง(SC, warehouse_staff alias), อาสาสมัคร(VC), รักษาความปลอดภัย(SO), อาคารสถานที่(FAC), บริหารศูนย์(SM), ส่วนกลาง(SA)
closes: K-12 (A1 RBAC phase-blocker)
affects:
  - docs/data/schema.md §6 _users
  - frontend/src/lib/auth/roles.ts
  - frontend/src/lib/server/shelter-access-design.ts
  - docs/changes/14-kiosk/CR-162-kiosk-banner.md
  - docs/changes/14-kiosk/CR-165-kiosk-management-back-office.md
  - docs/changes/07-B-sop/CR-153-daily-sop-role-assessments.md
  - docs/changes/03-C-supply/CR-204-stock-distribute-shelter-manager.md
  - docs/changes/05-D-kitchen/CR-217-kitchen-staff-recipe-write.md
  - docs/changes/01-core/CR-227-donation-staff-role.md
  - docs/changes/03-C-supply/CR-230-warehouse-storage-point-management.md
  - docs/changes/03-C-supply/CR-235-warehouse-stock-parameter-access.md
---

# Full-System Role Permission Matrix (R2-R4 & V10)

## 0. Document Purpose

เอกสารนี้คือแม่บทการควบคุมสิทธิ์การเข้าถึงข้อมูลและการปฏิบัติการของระบบ Smart Shelter (Canonical Role-Based Access Control Specification) ครอบคลุมสถาปัตยกรรม **10 Role Taxonomy**, **Compound Scoped Roles (บทบาทระบุศูนย์)**, **Time-Bound Dynamic Role Provisioning**, และ **Health & Screening Visibility Policy** ตามที่กำหนดใน [CR-093](../changes/01-core/CR-093-multi-shelter-compound-roles.md) และ [CR-104](../changes/06-A-volunteer/CR-104-volunteer-backoffice-and-user-management-v10.md).

---

## 1. Roles & Access Tiers

### 1.1 โครงสร้าง 14 บทบาทผู้ใช้งานภายใน (Internal Authenticated Roles)

| ตัวย่อ  | รหัสบทบาท (`RoleKey`)   | ชื่อบทบาท (ภาษาไทย)          | ขอบเขตความรับผิดชอบหลัก                                                                                                                                                                                                                                                               |
| :-----: | :---------------------- | :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **SA**  | `system_admin`          | ผู้ดูแลระบบส่วนกลาง          | มีสิทธิ์สูงสุดระดับสากล (Global Access) เข้าถึงและจัดการได้ทุกศูนย์พักพิง, จัดการบัญชีผู้ใช้, กำหนดค่าระบบส่วนกลาง และกู้คืนข้อมูล                                                                                                                                                    |
| **SM**  | `shelter_manager`       | ผู้จัดการศูนย์พักพิง         | ควบคุมการปฏิบัติงานทั้งหมดภายในศูนย์ของตนเอง มีอำนาจครอบคลุมสิทธิ์ของบทบาทที่ 3 ถึง 12 ทั้งหมดในศูนย์นั้น รวมถึงงานคัดกรองและการแพทย์                                                                                                                                                 |
| **REG** | `registration_staff`    | เจ้าหน้าที่รับลงทะเบียน      | บันทึกข้อมูลทะเบียนประวัติผู้อพยพ (Evacuees), ข้อมูลครัวเรือน, ยานพาหนะ, สัตว์เลี้ยง, การเช็คอิน-เช็คเอาต์ประจำวัน และออกบัตรประจำตัว                                                                                                                                                 |
| **TRG** | `triage_staff`          | เจ้าหน้าที่คัดกรอง           | คัดกรองกลุ่มเปราะบาง (ผู้สูงอายุ, ผู้พิการ, เด็ก, สตรีมีครรภ์) และคัดแยกผู้ป่วยเบื้องต้นเพื่อส่งต่อไปยังพื้นที่พักพิงที่เหมาะสม                                                                                                                                                       |
| **MED** | `medical_staff`         | เจ้าหน้าที่การแพทย์และพยาบาล | บันทึกข้อมูลสุขภาพ, ประวัติการรักษาพยาบาลเบื้องต้น, การจ่ายยา และการเฝ้าระวังโรคติดต่อ                                                                                                                                                                                                |
| **KS**  | `kitchen_staff`         | เจ้าหน้าที่ครัวกลาง          | วางแผนรายการอาหารประจำวัน (Meal Planning), คำนวณวัตถุดิบและแก๊สหุงต้ม, เบิกจ่ายวัตถุดิบ, และบันทึกยอดการแจกจ่ายอาหาร                                                                                                                                                                  |
| **SC**  | `supply_coordinator`    | ผู้ประสานงานพัสดุและคลัง     | รับมอบสิ่งของบริจาค, จัดการคลังพัสดุ, ตัดจ่ายสิ่งของจำเป็น, เบิกถุงยังชีพ, และควบคุมระดับสต็อกขั้นต่ำ                                                                                                                                                                                 |
| **DST** | `distribution_staff` | เจ้าหน้าที่แจกจ่าย | ปฏิบัติงานจุดแจกจ่ายอาหารและสิ่งของของศูนย์ รวมรับของจากคลัง ส่งมอบ ปิดกะ และส่งคืนของเหลือ |
| **VC**  | `volunteer_coordinator` | ผู้ประสานงานจิตอาสา          | สร้างประกาศภารกิจงานอาสา (`job`), ดูแลกระดานงาน, จัดสรรกะงาน, ดูแลจุดเช็คอินแท็บเล็ตหน้าศูนย์, และออกสิทธิ์ระบบให้อาสาช่วยงาน (มีวันหมด — CR-213, CR-221)                                                                                                                             |
| **SO**  | `security_officer`      | เจ้าหน้าที่รักษาความปลอดภัย  | ควบคุมความสงบเรียบร้อย, บันทึกเหตุการณ์ความไม่ปลอดภัย (Incidents), จัดการพื้นที่หวงห้าม, และเฝ้าระวังจุดเข้า-ออกศูนย์                                                                                                                                                                 |
| **FAC** | `facility_staff`        | เจ้าหน้าที่ฝ่ายอาคารสถานที่  | จัดการโซนที่พัก (Zoning), บริหารจัดการเต็นท์และพื้นที่นอน, ดูแลระบบไฟฟ้า น้ำประปา สุขาภิบาล และการซ่อมบำรุงอาคาร                                                                                                                                                                      |
| **KIO** | `kiosk_staff`           | เจ้าหน้าที่ดูแลตู้ Kiosk     | ดูแลตู้ kiosk ของศูนย์ตัวเอง — เครื่อง + staff PIN ([CR-165](../changes/14-kiosk/CR-165-kiosk-management-back-office.md)) และแบนเนอร์รูปภาพบนตู้ ([CR-162](../changes/14-kiosk/CR-162-kiosk-banner.md)) — ไม่มีสิทธิ์อื่นของศูนย์                                                     |
| **PR**  | `pr_staff`              | เจ้าหน้าที่ประชาสัมพันธ์     | ข่าวสารบนตู้ kiosk ของศูนย์ตัวเอง — banner + กลุ่ม banner, ผูกกลุ่มกับเครื่อง, ดูรายชื่อเครื่องและดู staff PIN (reveal + log) — ตั้งค่าเครื่องหรือแก้ PIN ไม่ได้ ([CR-203](../changes/14-kiosk/CR-203-pr-staff-role.md))                                                              |
| **DON** | `donation_staff`        | เจ้าหน้าที่รับบริจาค         | งานบริจาคครบวงจรในศูนย์ตัวเอง (รับของ/walk-in/อนุมัติ/ปฏิเสธ/ส่งต่อ/ปิด/ติดต่อผู้บริจาค, scan station, donation campaign, สร้างสินค้าใน catalog) — ดูคลังได้อย่างเดียว ปรับยอด/เบิกจ่าย/โอน/merge/จองล็อต/ตั๋วเบิกไม่ได้ ([CR-227](../changes/01-core/CR-227-donation-staff-role.md)) |

> **CR-165 FR-SBO-41 / CR-162** — บทบาทที่ 11 คือ `kiosk_staff` (compound `{code}:kiosk_staff`, อยู่ใน `STAFF_CAPABILITIES` — SM ของศูนย์และ SA grant/revoke ได้) · `banner_staff` ของ CR-162 ฉบับ 2026-10-11 ถูกแทนที่และไม่มีใน `roles.ts`
>
> **[CR-203](../changes/14-kiosk/CR-203-pr-staff-role.md) (#930)** — บทบาทที่ 12 คือ `pr_staff` (compound `{code}:pr_staff`, อยู่ใน `STAFF_CAPABILITIES` — SM ของศูนย์และ SA grant/revoke ได้) · user ที่มีแค่ `kiosk_staff` และ/หรือ `pr_staff` ในศูนย์ที่เลือกเข้า back-office ได้เฉพาะหน้า kiosk (FR-SBO-29): มี `kiosk_staff` → `/back-office/kiosks/**` · `pr_staff` อย่างเดียว → `/back-office/kiosks/banners/**` เท่านั้น
>
> **[CR-227](../changes/01-core/CR-227-donation-staff-role.md) (#1121)** — บทบาทที่ 13 คือ `donation_staff` (compound `{code}:donation_staff`, อยู่ใน `STAFF_CAPABILITIES` — SM ของศูนย์และ SA grant ได้ และ VC ออกสิทธิ์แบบจำกัดเวลาตาม CR-213 ได้) เป็นบทบาท**เสริม**จาก `warehouse_staff` — ไม่ย้ายสิทธิ์ ผู้ใช้ `warehouse_staff` เดิมทำงานบริจาคได้เหมือนเดิม · ในศูนย์ตัวเอง DON เขียน `stock_ledger` ได้เฉพาะ `reason = donation` (qty > 0) ผ่าน flow บริจาค, สร้าง/แก้/ลบสินค้า catalog ของศูนย์ได้ (merge ไม่ได้), เปิดหน้า `/back-office/supply` และ `/back-office/stock-donations` ได้ (หน้าคลังอ่านอย่างเดียว) — เข้า `/back-office/distribution`, ตั๋วเบิก, โอนย้ายไม่ได้

| หมวดงาน / เอกสาร                                                                                          | การกระทำ (Action)                                                  | SA  |  SM   |  KIO  |  PR   | บทบาทอื่น |
| :-------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :-: | :---: | :---: | :---: | :-------: |
| **Kiosk Device** (`/back-office/kiosks`)                                                                  | สร้าง / แก้ไข / เปิดปิด / ตั้งหรือสุ่ม staff PIN / ลบ              |  ✓  | scope | scope |   —   |     —     |
| **Kiosk Device** (รายชื่อในหน้ากลุ่ม banner)                                                              | ดูรายชื่อเครื่อง / ดู staff PIN (reveal + log)                     |  ✓  | scope | scope | scope |     —     |
| **Kiosk Banner** (`/back-office/kiosks/banners`)                                                          | ดู / สร้าง / แก้ไข / เปิดปิด / จัดลำดับ / ลบ                       |  ✓  | scope | scope | scope |     —     |
| **Kiosk Banner Group**                                                                                    | ดู / สร้าง / แก้ชื่อ / ผูกเครื่อง / ลบ                             |  ✓  | scope | scope | scope |     —     |
| **Label Printer** (`/back-office/printers`, [CR-222](../changes/14-kiosk/CR-222-station-print-server.md)) | ดู / สร้าง / แก้ไข / เปิดปิด / reveal + rotate secret / test-print |  ✓  | scope |   —   |   —   |     —     |
| **Print Job** (สั่งพิมพ์ label QR, CR-222 FR-29a)                                                         | `walk_in` / `evacuee_qr` จากหน้าลงทะเบียน / โปรไฟล์                |  ✓  | scope |   —   |   —   | REG scope |

> scope = เฉพาะศูนย์ที่ถือ `{code}:shelter_manager` / `{code}:kiosk_staff` / `{code}:pr_staff` (คอลัมน์ PR = CR-203) · Label Printer / Print Job = CR-222 (O-3: `kiosk_staff` จัดการเครื่องพิมพ์ไม่ได้ ต่างจาก scanner; FR-29a: `test` เฉพาะ SA/SM) · เครื่องหรือ banner ของศูนย์อื่นที่เรียกด้วย `{id}` ตอบ `404` · `pr_staff` เรียก API เขียนเครื่อง / ตั้ง PIN ได้ `403`

---

### 1.2 สถาปัตยกรรมบทบาทระบุศูนย์ (Compound Scoped Roles Architecture)

เพื่อรองรับให้ผู้ใช้งาน 1 บัญชีสามารถปฏิบัติงานข้ามหลายศูนย์พักพิงและถือครองหลายบทบาทได้อย่างปลอดภัย โดยไม่มีปัญหาสิทธิ์รั่วไหลข้ามศูนย์ (Privilege Bleeding):

1. **โครงสร้างใน `_users.roles`:**
   - บันทึกในรูปแบบ `["shelter:{code}", "{code}:{role_key}"]` เช่น:
     `["shelter:SH001", "shelter:SH002", "SH001:volunteer_coordinator", "SH001:facility_staff", "SH002:supply_coordinator"]`
2. **ข้อยกเว้นสำหรับ `system_admin`:**
   - บันทึกเป็นบทบาทเดี่ยว `["system_admin"]` โดยไม่มีรหัสศูนย์นำหน้า และได้รับสิทธิ์เต็มทุกศูนย์โดยอัตโนมัติ
3. **การตรวจสอบสิทธิ์ระดับฐานข้อมูล (`validate_doc_update`):**
   - ฟังก์ชันความปลอดภัยของแต่ละฐานข้อมูล `shelter_{code}` จะตรวจสอบบทบาทเฉพาะของศูนย์ตนเองอย่างเคร่งครัด

---

### 1.3 Non-user access tiers (ไม่อยู่ใน `_users`)

| ตัวย่อ  | Tier                   | รายละเอียด                                                                                        |
| :-----: | :--------------------- | :------------------------------------------------------------------------------------------------ |
| **VOL** | Operational Volunteer  | อาสาสมัครทั่วไป (ช่วยงานครัว, ยกของ, แจกของ) **ไม่มีบัญชีผู้ใช้** ใช้เพียง Digital Ticket QR Code |
| **DN**  | Donor (public)         | ผู้บริจาค ไม่ต้องล็อกอิน สร้างคำขอและติดตามผ่าน `tracking_token`                                  |
| **PUB** | Public / anonymous     | ประชาชนทั่วไป เข้าชมกระดานงานอาสา ค้นหาศูนย์พักพิง รายงานความโปร่งใส                              |
| **FAM** | Family search (public) | ค้นหาครอบครัวผู้ประสบภัยแบบ Masked PII (ชื่อ-นามสกุล, สถานะพักพิง)                                |
| **API** | API consumer (machine) | บริการเชื่อมต่อภายนอก (One Data / Hat Yai ROD) ด้วย API Key                                       |

---

## 2. นโยบายการมองเห็นข้อมูลสุขภาพและการคัดกรอง (Health & Screening Policy)

- **ลักษณะของข้อมูล:** ข้อมูลโรคและอาการในระบบเป็นข้อมูลการคัดกรองเบื้องต้นระยะสั้นหน้างาน (Non-sensitive Short-Term Screening Flags) เช่น อาการไข้, ท้องเสีย, บาดแผล, โรคประจำตัว (หอบหืด, เบาหวาน), หรือข้อจำกัดทางกายภาพ
- **สิทธิ์การมองเห็น (Read Access):** **เจ้าหน้าที่ทุกบทบาทที่ได้รับอนุญาตเข้าถึงศูนย์พักพิงนั้น (`shelter:{code}`) สามารถอ่านข้อมูลอาการคัดกรองได้ทั้งหมด** เพื่อการเตรียมความพร้อมในการปฏิบัติงาน:
  - ฝ่ายครัว (`kitchen_staff`): จัดอาหารเฉพาะโรค / อาหารสำหรับผู้ป่วย
  - ฝ่ายสถานที่ (`facility_staff`): จัดโซนพักใกล้ห้องน้ำ หรือแยกโซนลดการแพร่เชื้อ
  - ฝ่ายความปลอดภัย (`security_officer`): เข้าช่วยเหลือผู้มีข้อจำกัดทางร่างกายเมื่อมีเหตุฉุกเฉิน
- **สิทธิ์การบันทึกข้อมูล (Write Access):** สงวนไว้เฉพาะ `medical_staff`, `triage_staff`, และ `shelter_manager`

---

## 3. Action Matrix — สิทธิ์การปฏิบัติการในระดับศูนย์พักพิง

> **decision sync 2026-10-10** — VC เข้า `/back-office/volunteers` (Job Board/กะงาน) ได้ และ REG เข้า Station 2 คัดกรองการแพทย์ได้ (แถว Volunteer Job Board / Triage & Screening); การจัดการผู้ใช้ยังเป็น SM/SA เท่านั้น. หน้า portal จัดกลุ่มเมนูตามฝ่าย: ทะเบียน(REG; TRG/MED เห็นเฉพาะ Station 2), ครัว(KS), พัสดุและคลัง(SC, `warehouse_staff` เป็น alias), อาสาสมัคร(VC), รักษาความปลอดภัย(SO), อาคารสถานที่(FAC), บริหารศูนย์(SM), ส่วนกลาง(SA).

> **decision sync 2026-11-05** — หน้า `/back-office/shelters/readiness` และ `/readiness/[id]` เข้าได้เฉพาะ SA และ SM ของศูนย์นั้น (`shelter:{code}` + `shelter_manager`) ตาม guard `requireShelterReadiness` (#478, PR #1181); REG, FAC และ role อื่นเข้าไม่ได้ รวมถึง staff ที่มี `shelter:{code}`. เป็นการบันทึกสิทธิ์ที่ลงโค้ดแล้ว ไม่ได้เพิ่ม scope ใหม่ (decided_by: kong). หน้า dailysop และ sop-parameters ยังรอตัดสินใน #845.

| หมวดงาน / เอกสาร                                                                            | การกระทำ (Action)                                                                                                                                                                          | SA  |  SM   |  REG  |  TRG  |  MED  |  KS   |  SC   |  DON  |  VC   |  SO   |  FAC  | DST |
| :------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Evacuee / Household**                                                                     | บันทึกทะเบียนประวัติ, เช็คอิน/เอาต์                                                                                                                                                        |  ✓  | scope | scope |   —   |   —   |   —   |   —   |   —   |   —   |   —   |   —   | — |
| **Evacuee status revert** ([CR-262](../changes/02-people/CR-262-evacuee-status-revert.md)) | เปลี่ยนสถานะการพักพิงด้วยตนเองจากสถานะใดก็ได้ไปสถานะอื่นใดก็ได้ (`revert_status`, CR-262 A1; เช่น `arriving`→`pre_registered`, `room_confirmed`→`active`, `checked_out`→`active`) กรณีบันทึกผิดคน · บังคับระบุเหตุผล · บังคับที่ domain + UI และ `validate_doc_update` (movement `revert_status` + evacuee ถอย `current_stay.status` จาก `active`/`room_confirmed`) · REG ได้เฉพาะตัวเลือกเดินหน้าปกติ | ✓ | scope | — | — | — | — | — | — | — | — | — | — |
| **Triage & Screening**                                                                      | บันทึกผลคัดกรองกลุ่มเปราะบาง/อาการ                                                                                                                                                         |  ✓  | scope | scope | scope | scope |   —   |   —   |   —   |   —   |   —   |   —   | — |
| **Medical Record**                                                                          | บันทึกเวชระเบียน, การรักษา, จ่ายยา                                                                                                                                                         |  ✓  | scope |   —   |   —   | scope |   —   |   —   |   —   |   —   |   —   |   —   | — |
| **Health Flags (Read)**                                                                     | ดูข้อมูลโรค/อาการคัดกรองเพื่อเตรียมงาน                                                                                                                                                     |  ✓  | scope | scope | scope | scope | scope | scope |   —   | scope | scope | scope | — |
| **Meal Planning & Service**                                                                 | แผนอาหาร, บันทึกแจกจ่ายมื้ออาหาร                                                                                                                                                           |  ✓  | scope |   —   |   —   |   —   | scope |   —   |   —   |   —   |   —   |   —   | — |
| **Kitchen Requisition**                                                                     | เบิกวัตถุดิบทำอาหารตัดสต็อก                                                                                                                                                                |  ✓  | scope |   —   |   —   |   —   | scope | scope |   —   |   —   |   —   |   —   | — |
| **Recipe (Create / Edit / Delete)**                                                         | สร้าง / แก้ไข / ลบสูตรอาหาร (`recipe`) ในฐาน shelter ของศูนย์ตน (CR-217) · catalog กลางเป็นของ SA                                                                                          |  ✓  | scope |   —   |   —   |   —   | scope | scope |   —   |   —   |   —   |   —   | — |
| **Inventory & Supply**                                                                      | รับของบริจาค, สต็อก                                                                                                                                                                        |  ✓  | scope |   —   |   —   |   —   |   —   | scope | read  |   —   |   —   |   —   | — |
| **Donation (Intake & Campaign)**                                                            | รับของบริจาค (receive/walk-in), อนุมัติ/ปฏิเสธ/ปิด/ส่งต่อ, ติดต่อผู้บริจาค, scan station, สร้าง/แก้ไข donation campaign, สร้าง/แก้ไข/ลบสินค้า catalog ของศูนย์ตน (CR-227) · รวมรับของ / ปิดใบ `channel: m6` ที่หน้า "บริจาค" (decision sync 2026-12-15 แก้ [CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md) D-2a) |  ✓  | scope |   —   |   —   |   —   |   —   |  WS   | scope |   —   |   —   |   —   | — |
| **Stock Distribution**                                                                      | เบิกจ่ายพัสดุออกจากคลังโดยตรง (ตัดจ่าย)                                                                                                                                                    |  ✓  | scope |   —   |   —   |   —   |   —   |  WS   |   —   |   —   |   —   |   —   | — |
| **Shelter Storage Points**                                                                  | จัดการจุดเก็บของ `sub_storage` ของศูนย์ตน ([CR-230](../changes/03-C-supply/CR-230-warehouse-storage-point-management.md))                                                                  |  ✓  | scope |   —   |   —   |   —   |   —   |  WS   |   —   |   —   |   —   |   —   | — |
| **Stock Parameter Overrides**                                                               | สร้าง/แก้/ปิด override `replenishment_policy` / `requirement_group` / `food_sphere_standard` ของศูนย์ตน ([CR-235](../changes/03-C-supply/CR-235-warehouse-stock-parameter-access.md))      |  ✓  | scope |   —   |   —   |   —   |   —   |  WS   |   —   |   —   |   —   |   —   | — |
| **Volunteer Job Board**                                                                     | สร้างประกาศภารกิจงานอาสา, จัดกะ                                                                                                                                                            |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   | scope |   —   |   —   | — |
| **Volunteer Check-in**                                                                      | รับรายงานตัวอาสาหน้างาน (POS/Kiosk)                                                                                                                                                        |  ✓  | scope | scope |   —   |   —   |   —   |   —   |   —   | scope |   —   |   —   | — |
| **Volunteer Verification (ผลจากศูนย์อื่น)**                                                 | ดูผลยืนยันตัวตน / รับรองทักษะจากศูนย์อื่น (ไม่มีชื่อผู้ยืนยัน) และกดรับลงโปรไฟล์ศูนย์ตน (CR-228)                                                                                           |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   | scope |   —   |   —   | — |
| **Shelter Incident Log** ([CR-155](../changes/08-E-reports/CR-155-shelter-incident-log.md)) | เฉพาะ SA/SM/SO (incident staff) เข้าเมนู/route · เปิดบันทึก + เพิ่มบันทึกสังเกตการณ์ · เปลี่ยนสถานะ/ส่งต่อ/ปิด = เจ้าของเคสหรือ SM · ยกเลิก = SM · ลบไม่ได้ทุก role · role อื่นไม่มีสิทธิ์ |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   |   —   | scope |   —   | — |
| **Zoning & Facilities**                                                                     | จัดการโซน, เต็นท์, ทรัพย์สินอาคาร                                                                                                                                                          |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   |   —   |   —   | scope | — |
| **Shelter registry / Profile management** ([CR-252](../changes/00-baseline/CR-252-external-shelter.md)) | ตั้ง `is_external` ตอนสร้างศูนย์ (ตอนสร้างเท่านั้น, immutable หลังสร้าง) · เปลี่ยน `is_external` / `operation_status` ของศูนย์ External | ✓ | — | — | — | — | — | — | — | — | — | — | — |
| **Referral — capacity / resource** ([CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md) D-1) | งาน "ย้ายไปศูนย์อื่น": สร้าง / ส่ง / ถอน / ตอบรับ referral ประเภท capacity · `resource`: ไม่มีทางเข้าสร้างใน UI ตั้งแต่ CR-274 · API ยังรับ (D-1d) · ใบ `resource` เดิมทำต่อได้จนปิดใบ (D-1e) — ไม่แสดงในรายการส่งต่อ เปิดหน้ารายละเอียดทาง URL (D-9) | ✓ | scope | — | — | — | — | — | — | — | — | — | — |
| **Referral — medical-emergency** ([draft CR referral-m5](../changes/draft-referral-m5-hospital-integration.md) D8, D16 · [CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md)) | งาน "ส่งผู้ป่วยไปโรงพยาบาล": สร้าง referral ทางการแพทย์ (ช่องทางบันทึกติดตาม / ส่งผ่านระบบส่งต่อผู้ป่วย M5), ส่ง / แจ้งรถออก / ถอนชุด M5 · MED เห็นเฉพาะประเภทนี้ในรายการส่งต่อ | ✓ | scope | — | — | scope | — | — | — | — | — | — | — |
| **Central Warehouse (M6)** ([draft CR central-warehouse-m6](../changes/draft-central-warehouse-m6-withdrawal.md) D2 · [CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md) D-2a) | เมนู "สิ่งของจากคลังกลาง" (D-10): ดูคลังกลางและสต็อก M6, ส่งใบเบิก, ติดตาม และยกเลิกใบ `pending`, **รับของ / ปิดใบ donation `channel: m6`** (`/back-office/onedata/m6`; ใบเดียวกันรับที่หน้า "บริจาค" ได้ด้วย — DON รับที่นั่น ไม่เห็นเมนูนี้) · ไม่มีขั้นอนุมัติในศูนย์ก่อนส่ง M6 | ✓ | scope | — | — | — | — | WS | — | — | — | — | — |
| **Shelter Readiness Assessment**                                                            | ประเมินความพร้อมศูนย์ (`/back-office/shelters/readiness`)                                                                                                                                  |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   |   —   |   —   |   —   | — |
| **Daily SOP (UI visibility)**                                                               | หน้า Daily SOP แสดงเฉพาะ Role ที่ประเมินได้ (frontend เท่านั้น)                                                                                                                            |  ✓  | scope |  own  |  own  |  own  |  own  |  own  |   —   |  own  |  own  |  own  | own |
| **Daily SOP (CouchDB read)**                                                                | อ่านเอกสารทุก Role ในฐาน shelter ตาม `_security` (ข้อจำกัดที่ทราบ)                                                                                                                         |  ✓  | scope | scope | scope | scope | scope | scope |   —   | scope | scope | scope | scope |
| **Daily SOP (Write)**                                                                       | บันทึกแบบประเมินของวันนี้                                                                                                                                                                  |  ✓  | scope |  own  |  own  |  own  |  own  |  own  |   —   |  own  |  own  |  own  | own |
| **User Management**                                                                         | สร้าง/แก้ไขผู้ใช้ประจำศูนย์ตน · VC: grant จิตอาสา (note)                                                                                                                                   |  ✓  | scope |   —   |   —   |   —   |   —   |   —   |   —   | grant |   —   |   —   | — |
| **Audit Log** ([CR-259](../changes/01-core/CR-259-audit-log.md)) | ดู audit log (`/back-office/audit-log`, แถบ "ประวัติการแก้ไข", `GET /api/back-office/audit-log`) — อ่านอย่างเดียว | ✓ | scope | — | — | — | — | — | — | — | — | — | — |
> **Amendment [CR-227 A1](../changes/01-core/CR-227-donation-staff-role.md) (proposed 2026-11-16, #477)** — `scope` ของแถว **Donation** = ศูนย์ที่ผู้ใช้ถือ `{code}:shelter_manager` / `{code}:warehouse_staff` / `{code}:donation_staff` **ในศูนย์นั้น** (BFF ตรวจในศูนย์ที่ถูกกระทำ ไม่ใช่ศูนย์ใดก็ได้) · การเป็นสมาชิก `shelter:{code}` อย่างเดียวไม่พอ · role แบบไม่ผูกศูนย์ (เช่น `warehouse_staff`) นับเฉพาะผู้ใช้ที่เป็นสมาชิกศูนย์เดียว · ผู้ใช้หลายศูนย์ต้องระบุศูนย์ตอน walk-in และตอนเปิดรายการ "รับแล้ว" (ไม่ระบุ = 400)

> **CR-259 (2026-11-17, approved โดย Soravit Sukkarn, Team Lead, #1357)** — แถว Audit Log: SA เห็น event ทุกศูนย์รวม event ที่ไม่ผูกศูนย์ (`shelter_code = null`) · SM `scope` = เฉพาะ event ของศูนย์ที่ถือ `{code}:shelter_manager` (ขอศูนย์อื่น → 403) · role อื่นเข้าเมนู/route ไม่ได้และ API ตอบ 403 · ไม่มีใครแก้หรือลบ event ได้ (DB `audit_log` append-only, `_admin` เท่านั้น) · บังคับที่ route guard + BFF

> **CR-252 (2026-11-12, approved โดย Soravit Sukkarn, Team Lead, #1242)** — แถว Shelter registry / Profile management: ตั้ง `is_external` ได้เฉพาะ `system_admin` และเฉพาะตอนสร้างศูนย์ (ศูนย์ที่บริหารในระบบอื่น); หลังสร้างสลับชนิด External ↔ ปกติไม่ได้ (UI, PATCH, import). `shelter_manager` ยังแก้โปรไฟล์ศูนย์ปกติของศูนย์ตนได้ตามเดิม แต่เปลี่ยน `is_external` หรือ `operation_status` ของศูนย์ External ไม่ได้ (FR-10); ค่า `operation_status` ของศูนย์ External = `unknown` เสมอ (ข้อยกเว้น: `system_admin` เปลี่ยนเป็น `cancelled` เพื่อถอดออกจาก public). บังคับที่ Zod (client) + BFF `/api/**` PATCH ฝั่ง server — ไม่เพิ่ม `validate_doc_update`.

> **CR-213 / CR-221 (approved 2026-10-29 / 2026-11-01, #955 / #1044)** — แถว User Management ช่อง VC = `grant`: VC ใช้ `/api/v1/volunteer-access` ออก / แก้ / ถอน grant ที่มีวันหมด (≤ สิ้นวันที่ +7, 11 role ยกเว้น VC / Kiosk / SM — รวม `donation_staff` ตาม CR-227) ให้บัญชีจิตอาสาที่ยืนยันตัวตนในศูนย์ตนแล้วเท่านั้น สร้าง / แก้ผู้ใช้อื่นผ่าน `/api/v1/users` ไม่ได้ · **CR-221 Amendment A1 (approved 2026-11-04 โดย Soravit Sukkarn, Team Lead, PR #1123):** SM ให้บัญชีจิตอาสาหลาย role ถาวรต่อศูนย์ได้ VC ออก grant 1 role ข้าง role ถาวรได้แต่แตะ role ถาวรไม่ได้ ([CR-221](../changes/06-A-volunteer/CR-221-coordinator-grant-edit-and-roles.md))

> **CR-228 (approved 2026-11-04 โดย Soravit Sukkarn, Team Lead, PR #1118)** — แถว Volunteer Verification (ผลจากศูนย์อื่น): endpoint อ่าน `GET /api/v1/volunteer-access/cross-shelter-verifications` บังคับ role ที่ server · การกดรับบังคับที่ UI เท่านั้น ชั้นเขียนพึ่ง `validate_doc_update` ของ `shelter_*` (CR-228 FR-11, Decision Q1) ([CR-228](../changes/06-A-volunteer/CR-228-cross-shelter-verification-reference.md))

> **CR-217 (2026-11-01, approved, #802)** — แถว Recipe: KS สร้าง แก้ไข และลบ `recipe` ในศูนย์ตนได้ (สร้างจาก production board หรือหน้า catalog); catalog กลาง (ไม่ระบุศูนย์) เป็นของ SA เท่านั้น. บังคับสิทธิ์ทั้งฝั่ง client และ `validate_doc_update` ของ `shelter_*` (role อื่นเขียน `recipe` ไม่ได้ · CR-217 Amendment A1, 2026-11-02) ([CR-217](../changes/05-D-kitchen/CR-217-kitchen-staff-recipe-write.md))

> **draft CR central-warehouse-m6 D2 (2026-11-10, ยืนยันซ้ำ 2026-11-12)** — แถว Central Warehouse (M6): `WS` ในคอลัมน์ SC = เฉพาะ `{code}:warehouse_staff` (`supply_coordinator` ไม่เห็นเมนูและเข้า route / BFF ไม่ได้) · บังคับที่ route guard `requireCentralWarehouseAccess` และ BFF `authorizeCentralWarehouse` · ~~การรับของที่ M6 ส่งมา (donation `channel: m6`) ใช้สิทธิ์ตามแถว Donation (Intake & Campaign) เดิม (รวม DON)~~ — **แทนที่โดย [CR-274](../changes/09-F-referral/CR-274-referral-menu-by-task.md) D-2a (2026-12-09)**: รับของ / ปิดใบ donation `channel: m6` อยู่แถว Central Warehouse (M6) — SA, SM, `{code}:warehouse_staff` เท่านั้น · `donation_staff` / `supply_coordinator` ทำไม่ได้ · บังคับที่ BFF donations (`403` ทุก route ใต้ `[query]/**` และ `channel=m6`) และ `validate_doc_update` ของ `shelter_*` (D-2b)

> **decision sync 2026-12-15 (PattanachaiHope, แก้ CR-274 D-2 / D-2a)** — ใบ donation `channel: m6` แสดงทั้งหน้า "บริจาค" และแท็บรับของใน `/back-office/onedata/m6` · `{code}:donation_staff` รับ / ปิดใบ M6 ได้ (BFF `canHandleM6In` + `validate_doc_update`) · `supply_coordinator` ยังทำไม่ได้ · เมนู "สิ่งของจากคลังกลาง" ยังเป็น SA, SM, WS เท่านั้น · รอ Team Lead รับทราบ

> **CR-235 (2026-11-06, approved โดย kong, #1189)** — แถว Stock Parameter Overrides: `WS` ในคอลัมน์ SC = เฉพาะ `{code}:warehouse_staff` (`supply_coordinator` ทำไม่ได้) สร้าง/แก้/ปิด override ของ `replenishment_policy`, `requirement_group`, `food_sphere_standard` ของศูนย์ตน และบังคับที่ `validate_doc_update` ของ shelter DB (role อื่นเขียนหรือลบไม่ได้); `sop_override` คงเป็น SA/SM แต่บังคับที่ `validate_doc_update` ด้วย และ master คงเป็น SA.

> **Draft `draft-centralized-requirement-groups`:** สิทธิ์ SA / SM / WS ในแถวนี้ไม่เปลี่ยน; เฉพาะ `requirement_group` ย้ายไปเขียนผ่าน central BFF และ CouchDB revision เดียว. Legacy records เป็น read-only; `replenishment_policy` / `food_sphere_standard` ยังใช้ VDU เดิม.

> **CR-230 (2026-11-06, approved โดย kong, #1186)** — แถว Shelter Storage Points: `WS` ในคอลัมน์ SC = เฉพาะ `{code}:warehouse_staff` (`supply_coordinator` ทำไม่ได้) เพิ่ม/แก้/ลบ `common_areas.sub_storage[]` ของศูนย์ตนผ่าน endpoint เฉพาะ (ลบไม่ได้ถ้ายังมี lot คงเหลือ → 409); field อื่นของ shelter doc ยังแก้ได้เฉพาะ SM/SA.

> **CR-204 (2026-10-27, approved)** — แถว Stock Distribution: `WS` ในคอลัมน์ SC = เฉพาะ `{code}:warehouse_staff`; `supply_coordinator` ดูสต็อกและรับเข้าได้แต่เบิกจ่ายไม่ได้ (คง [CR-156](../changes/03-C-supply/CR-156-stock-redesign-amendment.md) §H FR-H1); SM ของศูนย์เบิกจ่ายได้ (GitHub #837)

> **CR-153 (2026-10-24)** — แยกสิทธิ์อ่าน Daily SOP เป็น UI visibility (`own`; SM/SA เห็นครบ 9 Role) กับ CouchDB read (shelter-wide ตาม `_security`); การจำกัดเป็นการแสดงผลใน UI เท่านั้น ไม่ใช่ access control.
>
> **CR-153 (2026-10-20)** — เพิ่มแถว Daily SOP จดสิทธิ์ที่ CR-153 กำหนดไว้แล้ว ไม่เพิ่มสิทธิ์ใหม่. `own` = เฉพาะ Role ของตนในศูนย์ตน (SC รวม `warehouse_staff`); `scope` ในแถว Write = ทุก Role ในศูนย์ตน (SM); SA ทุกศูนย์; เขียนได้เฉพาะวันนี้ตามเวลา Asia/Bangkok
>
> **CR-153 amendment (2026-10-24)** — แถว Read เปลี่ยนเป็น UI-visibility: `own` = UI แสดงเฉพาะ Role ของตน (SC รวม `warehouse_staff`); SM `scope` และ SA เห็นครบ 9 Role. การอ่านเอกสารระดับ DB (CouchDB `_security`) ยังเป็นทั้งศูนย์สำหรับสมาชิก shelter — ไม่ใช่ access control; notes/observations จึงยังห้ามมีข้อมูลส่วนบุคคล

### 3.1 บัตร QR เจ้าหน้าที่ ([CR-211](../changes/03-C-supply/CR-211-staff-qr-card.md))

| การกระทำ                                                    | SA  |  SM   | `distribution_staff` | staff อื่น | หมายเหตุ                                                                                    |
| :---------------------------------------------------------- | :-: | :---: | :------------------: | :--------: | :------------------------------------------------------------------------------------------ |
| ดูบัตรของตัวเอง (portal "ดูบัตรของฉัน") / ดาวน์โหลด / พิมพ์ |  ✓  |   ✓   |          ✓           |     ✓      | user ที่มี `volunteer_id` เห็นบัตรจิตอาสาแทน · `active: false` ไม่เห็นบัตร                  |
| ดู / พิมพ์บัตรของ user อื่น                                 |  ✓  | scope |          —           |     —      | SM: user ที่อยู่ในศูนย์ที่ทำงานอยู่ (`shelter_code`) และไม่ใช่ SA/SM · นอกศูนย์ → 404 เหมือนไม่พบ (A3)                                |
| หมุน QR (ออกใหม่, QR เก่าใช้ไม่ได้ทุกศูนย์)                 |  ✓  | scope |          —           |     —      | SM: user ต้องอยู่ในศูนย์ที่ทำงานอยู่ และ SM ต้องดูแล**ทุก**ศูนย์ใน roles ของ user นั้น และไม่ใช่ SA/SM · หมุนของตัวเองไม่ได้        |
| สแกน / resolve QR staff ที่หน้าแจก                          |  ✓  | scope |        scope         |     —      | ตาม `canAccessDistributionDesk` ของศูนย์นั้น · แจกได้เฉพาะเจ้าหน้าที่ที่มี role ในศูนย์นั้น |

> scope = เฉพาะศูนย์ที่ถือ `{code}:shelter_manager` / `{code}:distribution_staff` · ปุ่มพิมพ์/หมุนบัตรซ่อนสำหรับ user ที่มี `volunteer_id` หรือ `personnel_type: volunteer`

---

## 4. กลไกการควบคุมสิทธิ์ตามเวลากะงาน (Time-Bound Dynamic Role Provisioning)

สำหรับอาสาช่วยงานระบบ (Staff-Capable Volunteer):

1. **การเปิดสิทธิ์ (Grant):** เมื่อสแกนเช็คอินเข้างานที่จุดรับรายงานตัวในเวลากะงาน ($\pm 5$ นาที) ระบบจะเพิ่มบทบาทชั่วคราว เช่น `SH001:registration_staff` เข้าในเอกสาร `_users` ของอาสา
2. **การถอนสิทธิ์ (Revoke):**
   - เมื่อสแกนเช็คเอาต์ออกงาน
   - หรือเมื่อหมดเวลากะงาน ตัวกวาดสิทธิ์อัตโนมัติ (Background Worker Sweeper) จะถอนบทบาทออกจาก `_users` อัตโนมัติ
3. **ผลลัพธ์:** การส่งคำขอเขียนข้อมูลลง CouchDB นอกเวลากะงานจะถูกปฏิเสธด้วย `403 Forbidden` ทันทีในระดับฐานข้อมูล

---

## 5. การจัดการความปลอดภัยของบัญชีผู้ใช้และการกู้คืนรหัสผ่าน (Account Security & Recovery)

1. **Username เป็นเบอร์โทรศัพท์ 10 หลัก (CR-105):** บัญชีผู้ปฏิบัติงานทั่วไป (Staff/Volunteer) ใช้เบอร์โทรศัพท์เป็น Username เพื่อความสะดวกในการใช้งานภาคสนาม
2. **การกู้คืนรหัสผ่านด้วยตนเอง (Self-Service Recovery):**
   - ผู้ใช้สามารถตอบคำถามความปลอดภัยที่เคยตั้งไว้ (จาก 6 คำถามมาตรฐาน) ที่หน้า `/forgot-password` เพื่อตั้งรหัสผ่านใหม่และเข้าใช้งานระบบได้ทันทีโดยไม่ต้องพึ่งพาแอดมิน
3. **การรีเซ็ตรหัสผ่านโดยผู้จัดการศูนย์/แอดมิน (Admin Reset):**
   - SM / SA สามารถกดออกรหัสผ่านชั่วคราวแบบจำง่าย (Memorable Temporary Passphrase เช่น `Safe-Camp-2026!`) จากพูล 100 คำศัพท์เพื่อแจ้งให้ผู้ใช้นำไปเข้าสู่ระบบ
   - ระบบจะบังคับให้ผู้ใช้ตั้งรหัสผ่านถาวรและบันทึกคำถามความปลอดภัยทันทีที่หน้า `/force-setup`
4. **ความต่อเนื่องในการ Deploy (Zero-Admin Deploy):**
   - ผู้ใช้เดิมที่มีรหัสผ่านอยู่แล้วสามารถล็อกอินได้ตามปกติ และจะถูกนำทางไปบันทึกคำถามความปลอดภัยโดยไม่ต้องเปลี่ยนรหัสผ่านเดิม
