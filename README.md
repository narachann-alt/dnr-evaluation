# DNR Evaluation

ระบบประเมินการจัดการเรียนการสอน โรงเรียนดาวนายร้อย (DAONAIROI SCHOOL)
ทำงานบน **Cloudflare อย่างเดียว**: Worker (API + หน้าเว็บ) และ D1 (ฐานข้อมูล)

> สถานะ: แกนระบบใช้งานได้ครบวงจรในเครื่องทดสอบ **ยังไม่ได้นำขึ้น Cloudflare จริง** วิธีติดตั้งอยู่ใน [DEPLOYMENT.md](DEPLOYMENT.md)

นักเรียนไม่มีบัญชีและไม่ต้องล็อกอิน: เปิดลิงก์หรือสแกน QR → กรอกรหัส ชื่อ นามสกุล → ตอบ → ส่ง

[REQUIREMENTS](REQUIREMENTS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATABASE_SCHEMA](DATABASE_SCHEMA.md) · [PERMISSIONS](PERMISSIONS.md) · [API_SPECIFICATION](API_SPECIFICATION.md) · [SECURITY](SECURITY.md) · [DEVELOPMENT_PLAN](DEVELOPMENT_PLAN.md) · [TESTING](TESTING.md)

```
src/worker/    API สิทธิ์ ฐานข้อมูล สูตรคะแนน
src/student/   หน้าประเมินของนักเรียน
src/web/       ระบบหลังบ้าน
dist/          หน้าเว็บที่ build แล้ว ต้องอยู่ใน GitHub ด้วย
tests/api.mjs  ชุดทดสอบ
```

พัฒนาในเครื่อง: `npm install` → คัดลอก `.env.example` เป็น `.dev.vars` → `npm run dev` · แก้หน้าเว็บแล้วต้อง `npm run build` ก่อนส่งขึ้น
