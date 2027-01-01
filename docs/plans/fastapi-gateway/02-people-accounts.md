---
title: ขั้น B1 — บัญชี และผู้พักพิง
status: ยังไม่เริ่ม
created: 2027-01-01
updated: 2027-01-01
---

# ขั้น B1 — บัญชี และผู้พักพิง

> **สรุป (TL;DR)**
>
> - **ได้อะไร:** โค้ดที่แตะบัญชีผู้ใช้และข้อมูลผู้พักพิงด้วยรหัส admin ออกจาก Node
> - **ขอบเขต:** 56 route ใน 2 กลุ่ม — `accounts` 29, `people` 27
> - **ไม่รวม:** กติกาผู้พักพิงที่รันใน browser (`people.remote.ts`) อยู่ในขั้น C
> - **FR:** 2, 5, 6, 14, 18, 24

ต้องจบ [01-gateway.md](01-gateway.md) ก่อน

## แบบที่ใช้กับทุกกลุ่มในขั้น B

1. เขียน `*.http.contract.ts` ของทุก route ในกลุ่ม รันกับเส้นเดิมให้ผ่าน (status, body, `Set-Cookie`, error code) · ใช้ `+server.test.ts` ที่มีอยู่เป็นแหล่งของเคส
2. เขียนโมดูลใน `backend/apiapp/modules/<กลุ่ม>/` ด้วย **path และรูปแบบคำตอบเดิม** (`/api/...`) Node จึงส่งต่อได้โดยไม่แปลงอะไร
3. เลือกตัวตนที่ใช้กับ CouchDB ตามลำดับ: session ของผู้ใช้ → บัญชีบริการจำกัดสิทธิ์ → server admin (เฉพาะงานที่ FR-6 อนุญาต)
4. รันชุด contract เดียวกันกับเส้นใหม่ ผลต้องเท่ากัน
5. เปลี่ยนค่าเริ่มต้นของกลุ่มเป็น `fastapi` ใน commit แยก แล้วลองถอยกลับหนึ่งครั้ง
6. ยังไม่ลบโค้ดเดิม (ลบในขั้น 06)

## 2.1 เครื่องมือกลาง

- [ ] `backend/apiapp/core/couch/` (ใหม่): client ที่แยกชัดว่าใช้ตัวตนไหน — `as_user(cookie)`, `as_service(name)`, `as_server_admin()` · ต้นแบบ: `couch-as-user.ts`, `couch-public-writer.ts`, `couch-printing-service.ts`, `couch-admin.ts`
- [ ] `core/access.py`: แปลงส่วนที่เหลือของ `frontend/src/lib/auth/roles.ts` พร้อมเคสจาก `roles.test.ts`
- [ ] `core/errors.py` (ใหม่): รูปแบบ error และข้อความเดียวกับ `session-auth.ts` (`UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION` 422, `CONFLICT`, `DEPENDENCY_UNAVAILABLE` 503)
- [ ] `core/audit.py` (ใหม่): เขียน audit ผลเหมือน `frontend/src/lib/server/audit-log.ts`
- [ ] `updated_by` ต้องเป็นผู้ใช้จริงทุกครั้งที่เขียนฐานข้อมูลที่ตรวจเรื่องนี้ (CR-260, `frontend/src/lib/db/audited-db.ts`)
- [ ] `frontend/src/lib/testing/contract/http.ts` (ใหม่): ตัวช่วยยิง HTTP ตาม `CONTRACT_API_URL` ใช้บัญชีชุดเดิมใน `accounts.ts`
- [ ] **พิสูจน์ก่อน:** บัญชีบริการที่เป็น admin ของฐาน `_users` อย่างเดียว (ไม่ใช่ server admin) อ่าน เขียน และเปลี่ยนรหัสผ่านใน `_users` ได้ครบหรือไม่ · ถ้าไม่ได้ ใช้ server admin เฉพาะใน `fastapi-staff` และบันทึกข้อยกเว้นของ FR-6 ใน CR

**เอกสาร design ของ CouchDB ไม่ต้องแปลงเป็น Python** · `validate_doc_update` และ view เป็น JavaScript ที่ `shelter-access-design.ts`, `users-guard-design.ts` สร้าง และสคริปต์ใน `frontend/scripts/` ใช้ร่วมอยู่ → เพิ่มสคริปต์ export เป็น JSON ให้ FastAPI อ่าน และเทสต์ที่ล้มเมื่อ JSON ไม่ตรงกับต้นฉบับ

## 2.2 กลุ่ม `accounts` (29 route)

| Route                                           | จำนวน | โค้ดเดิมหลัก                                                                    |
| ----------------------------------------------- | ----- | ------------------------------------------------------------------------------- |
| `/api/v1/auth/**`                               | 16    | `user-service.ts`, `google-oauth.ts`, `thaid-oauth.ts`, `pending-link.ts`       |
| `/api/v1/users/**`                              | 5     | `user-service.ts` (2,176 บรรทัด), `staff-card-service.ts`, `password-policy.ts` |
| `/api/v1/me/**`                                 | 3     | `user-service.ts`, `my-access-notice.ts`                                        |
| `/api/v1/volunteer-access/**`                   | 3     | `volunteer-access-grant.ts`, `cross-shelter-verification.ts`                    |
| `/api/public/v1/login-methods`, `/api/register` | 2     | `login-methods.ts`                                                              |

- [ ] แยกงานย่อย: ค้นและอ่านบัญชี → สร้าง/แก้/ลบ → รหัสผ่านและคำถามกู้คืน → Google/ThaID → บัตรเจ้าหน้าที่ → สิทธิ์ชั่วคราวของผู้ประสานงาน
- [ ] **ออก cookie ให้ผู้ login ด้วย Google/ThaID:** ของเดิมอ่าน secret ของ CouchDB ผ่าน `/_node/_local/_config` ซึ่งต้องใช้ server admin → ให้ `fastapi-staff` รับ secret ทาง env (ค่าเดียวกับ `couchdb-session.ini`) · เทียบ cookie ที่ได้กับ `mintAuthSessionCookie` ด้วยเคสใน `google-oauth.test.ts`
- [ ] **Key ที่ใช้เซ็น cookie `mfa_ok`, OAuth state และ cookie อื่น** ดึงจาก `GOOGLE_OAUTH_CLIENT_SECRET` / `EXTERNAL_API_SECRET` ต้องใช้ key และรูปแบบเดิม ไม่อย่างนั้นคนที่กำลัง login จะหลุดตอนสลับ
- [ ] ย้าย `GOOGLE_OAUTH_*`, `THAID_OAUTH_*`, `MFA_STEPUP_ENABLED` ไป `fastapi-staff` · redirect URI ไม่เปลี่ยนเพราะ path เดิม
- [ ] เขียน `_users` ที่ edge → ปฏิเสธด้วยข้อความเดิมของ CR-171 (`EDGE_USERS_READONLY_MESSAGE`)
- [ ] กติกาที่ห้ามหาย: SM จัดการได้เฉพาะศูนย์ตัวเอง, ห้ามลบ SA คนสุดท้าย, ห้ามแตะบัญชี bootstrap admin, บัญชีที่ถูก soft delete login ไม่ได้ทุกทาง
- [ ] reCAPTCHA / captcha: ย้ายการตรวจไปพร้อม route ที่ใช้ (`security/recaptcha-gate`, `security/captcha`) และ GCP key

## 2.3 กลุ่ม `people` (27 route)

| Route                                                   | จำนวน | ไปที่ role | โค้ดเดิมหลัก                                                        |
| ------------------------------------------------------- | ----- | ---------- | ------------------------------------------------------------------- |
| `/api/public/v1/registrations/**`                       | 5     | `staff`    | `features/public-register/*.server.ts`, `features/people/server.ts` |
| `/api/public/v1/thaid/**`                               | 5     | `staff`    | `thaid-oauth.ts`, `thaid-scan-session.ts`                           |
| `/api/public/v1/unassigned-registrations/**`            | 2     | `public`   | `fastapi.ts` (ข้อมูลอยู่ MongoDB อยู่แล้ว)                          |
| `/api/public/v1/households`, `/api/public/v1/occupants` | 2     | `public`   | `fastapi.ts`                                                        |
| `/api/staff/v1/unassigned-registrations/**`             | 4     | `public`   | `fastapi.ts`                                                        |
| `/api/back-office/shelter/[code]/dashboard/**`          | 6     | `staff`    | `view-version-guard`, `shelter-access-design.ts`                    |
| `/api/back-office/shelter/[code]/zones/**`              | 2     | `staff`    | `shelter-zones.ts`                                                  |
| `/api/v1/evacuee-qr/issue`                              | 1     | `staff`    | `evacuee-qr-service.ts`                                             |

- [ ] **จองที่พักจากหน้าสาธารณะเขียน CouchDB** จึงต้องเข้า role `staff` ด้วยบัญชี `public_writer` (FR-24) ไม่ใช่ role `public`
- [ ] คำตอบของ route สาธารณะต้องไม่มีข้อมูลเพิ่มจากเดิมแม้แต่ field เดียว · เพิ่มเทสต์ที่ล้มเมื่อมี field ที่ไม่รู้จัก
- [ ] `thaid/scan-session/[id]/events` เป็น SSE และ session อยู่ในหน่วยความจำ → ใช้ร่วมกับ kiosk ให้ดู [03-other-routes.md](03-other-routes.md#สถานะที่อยู่ในหน่วยความจำของ-node) ก่อนเริ่ม
- [ ] สถานะนับคนบน dashboard: เทียบตัวเลขกับเส้นเดิมบนข้อมูล seed ชุดเดียวกัน

## จบเมื่อ

- [ ] ชุด contract (`*.contract.ts` และ `*.http.contract.ts`) ผ่านเท่ากันทั้งสองเส้นทาง ทั้งสองกลุ่ม
- [ ] ทดสอบจริง: login ด้วยรหัสผ่าน, Google, ThaID · ลืมรหัสผ่าน · สร้างและลบบัญชี · จองที่พัก · รับคนจากคิวไม่ระบุศูนย์
- [ ] ที่ edge: login ได้และแก้บัญชีไม่ได้ ข้อความเดิม
- [ ] ค่าเริ่มต้นของ `accounts` และ `people` เป็น `fastapi` และลองถอยกลับแล้ว

## ถอยกลับ

`MODULE_ROUTES=accounts=legacy,people=legacy` ที่ `frontend` และ `fastapi-staff` แล้ว restart · หลังขั้น 04 ต้องเปิด `docker-compose.rollback.yml` ด้วย · ทำได้จนถึงก่อนขั้น 06

## บันทึกระหว่างทำ

_(ผลพิสูจน์เรื่อง `_users`, สิ่งที่ต่างจากแผน)_
