# Backend — FastAPI

Image เดียว รันได้สองหน้าที่ เลือกด้วย `API_ROLE`:

| Role     | คุยกับ  | ใครเรียก                                                                     | พอร์ตตอน dev |
| -------- | ------- | ---------------------------------------------------------------------------- | ------------ |
| `public` | MongoDB | หน้าสาธารณะ (ผ่าน Node) และหน่วยงานภายนอก (`/external/v1/*`)                 | 9000         |
| `staff`  | CouchDB | เจ้าหน้าที่ (ผ่าน Node) ใช้ cookie `AuthSession` ของแต่ละคน ไม่ถือรหัส admin | 9002         |

Browser ไม่เรียก FastAPI ตรงทั้งสอง role (CR-063) · แผนการย้ายงานเข้ามา:
[docs/plans/fastapi-gateway](../docs/plans/fastapi-gateway/README.md)

## ทะเบียนโมดูล

`apiapp/core/modules.py` คือรายชื่อโมดูลทั้งหมด แต่ละตัวบอกว่าอยู่ role ไหน เปิดที่ `central` / `edge` หรือไม่
และอ่านอย่างเดียวที่ edge หรือไม่

- **โมดูลที่มี `router.py` ต้องอยู่ในทะเบียน ไม่เช่นนั้น FastAPI ไม่เริ่มทำงาน** ส่วนตัว router ระบบหาเจอเอง ไม่ต้องแก้ `main.py`
- โมดูลที่ไม่อยู่ใน role / profile นี้ หรือถูกปิด ตอบ `403 MODULE_DISABLED`
- role `staff` บอกสถานะทุกโมดูลที่ `GET /api/v1/modules` (ต้อง login)

| ตัวแปร           | ค่า                                   | ถ้าว่าง                         |
| ---------------- | ------------------------------------- | ------------------------------- |
| `API_ROLE`       | `staff` \| `public`                   | `public` · production ไม่เริ่ม  |
| `DEPLOY_PROFILE` | `central` \| `edge`                   | `central` · production ไม่เริ่ม |
| `MODULES_OFF`    | ชื่อโมดูล คั่นด้วย comma              | ไม่ปิดอะไร                      |
| `MODULE_ROUTES`  | `<กลุ่ม>=legacy` \| `<กลุ่ม>=fastapi` | ค่าใน `GROUP_DEFAULTS`          |

อ่านครั้งเดียวตอนเริ่ม แก้แล้วต้องเริ่มใหม่ · ค่าที่ไม่รู้จัก → ไม่เริ่มทำงาน · `MODULE_ROUTES` ต้องเท่ากับของ `frontend`

## เริ่มต้นใช้งาน

วิธีปกติคือ `docker compose up -d` ที่ repo root ([README](../README.md)) ซึ่งเปิดทั้งสอง role ให้แล้ว

รันเองเพื่อ debug (ต้องมี [uv](https://docs.astral.sh/uv/) ซึ่งติดตั้ง Python 3.14 ให้):

```bash
# ที่ repo root
uv sync --all-packages
docker compose stop fastapi fastapi-staff     # คืนพอร์ต 9000 และ 9002

./backend/scripts/run-dev          # role public :9000 (auto-reload)
./backend/scripts/run-dev-staff    # role staff  :9002 (auto-reload)
```

เรียกจากโฟลเดอร์ไหนก็ได้ · `run-dev` ต้องตั้ง `DATABASE_URI`, `SECRET_KEY`, `EXTERNAL_API_SECRET` เอง
ใน `backend/.env` (`APP_ENV=dev` อ่านไฟล์นี้) เช่น `DATABASE_URI=mongodb://localhost:27017/tentdb`
ค่า `EXTERNAL_API_SECRET` ต้องตรงกับ `frontend/.env` · `run-dev-staff` ไม่ต้องตั้งอะไร

- API docs: <http://localhost:9000/docs> (ปิดใน production)
- ตรวจว่ารันอยู่: `GET /v1/health`

## เพิ่มโมดูล

```bash
uv run forge generate products     # สร้าง apiapp/modules/products/
```

1. เพิ่มโมดูลใน `MODULES` ของ `apiapp/core/modules.py`
2. โมดูล role `public`: เพิ่ม Document Model ใน `apiapp/infrastructure/database.py` · template ของ `forge` ใช้ MongoDB จึงใช้กับ role `staff` ไม่ได้ ให้ดู `apiapp/modules/incidents/` เป็นแบบ
3. Endpoint ใหม่ของหน้าเว็บอยู่ใต้ `/api/v1/` และตั้งชื่อตามงาน ไม่ใช่ตามเอกสารในฐานข้อมูล
4. role `staff` รันหลาย worker ห้ามเก็บสถานะในหน่วยความจำของ process

## หลักการสำคัญ

### Clean Architecture

- **Modules** ขึ้นอยู่กับ **Core** (import จาก `apiapp.core.*`)
- **Core** ไม่ขึ้นอยู่กับ **Modules**
- **Models** อยู่ภายใน module ของตัวเองเพื่อความเป็นระเบียบ
- **Use Case** จัดการ Business Logic และการเชื่อมต่อ Data Access ในตัว

### Dependency Injection

- ใช้ FastAPI's `Depends()` สำหรับ dependencies ทั้งหมด
- สร้าง dependency providers ใน `modules/{feature}/use_case.py`
- Inject use cases และ services ผ่าน dependencies
- ไม่สร้าง object ของ Use Case/Service โดยตรงใน routers

### โครงสร้าง Module

แต่ละ feature module ต้องมีโครงสร้างตามนี้:

```
modules/{feature}/
├── __init__.py
├── model.py        # Database Model (Beanie Document)
├── schemas.py      # Pydantic schemas (DTOs)
├── use_case.py     # Business Logic & Data Access
└── router.py       # API endpoints
```

## คู่มือการพัฒนา

### การเขียน Code

1. **ใช้ Double Quotes** เป็นหลัก

   ```python
   # ✅ ถูกต้อง
   name = "John Doe"
   message = "Welcome to our API"

   # ❌ หลีกเลี่ยง
   name = "John Doe"
   ```

2. **ใช้ Type Hints ทุกที่**

   ```python
   async def get_user(user_id: str) -> User | None:
       return await self.model.get(PydanticObjectId(user_id))
   ```

3. **ใช้ Dependency Injection**
   ```python
   @router.get("/users/me")
   async def get_current_user(current_user: User = Depends(get_current_active_user)):
       return current_user
   ```

### สิ่งที่ควรหลีกเลี่ยง

1. **ไม่ควร import model โดยตรงใน router**

   ```python
   # ❌ ไม่ถูกต้อง
   from apiapp.models.user_model import User

   user = await User.find_one({"email": email})

   # ✅ ถูกต้อง
   user = await user_use_case.get_by_email(email)
   ```

2. **ไม่ควรใส่ business logic ใน router**

   ```python
   # ❌ ไม่ถูกต้อง
   @router.post("/users")
   async def create_user(data: UserRequest):
       if len(data.password) < 8:
           raise HTTPException(400, "Password too short")


   # ✅ ถูกต้อง - ใส่ logic ใน use_case
   @router.post("/users")
   async def create_user(data: UserRequest, user_use_case: UserUseCase = Depends(get_user_use_case)):
       return await user_use_case.create_user(data)
   ```

## การทดสอบ

```bash
cd backend
uv run pytest tests
```
