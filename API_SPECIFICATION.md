# API SPECIFICATION

Base `/api` · JSON · ข้อผิดพลาด `{error, message}` ตัวจริงอยู่ใน `src/worker/index.ts`

| นักเรียน (header `x-ev` หลังเริ่ม) | หน้าที่ |
|---|---|
| GET `/ev/info/{token}` | ชื่อรอบ ช่วงเวลา สถานะ |
| POST `/ev/start` | token, code, first, last → session |
| GET `/ev/form` · PUT `/ev/draft` · POST `/ev/submit` | แบบประเมิน บันทึกร่าง ส่ง |

| บุคลากร (คุกกี้ HttpOnly) | สิทธิ์ |
|---|---|
| `/auth/state` `/auth/setup` `/auth/login` `/auth/logout`, `/me` | – |
| `/branches` `/departments` `/terms` `/subjects` `/programs` `/groups` | master |
| `/teachers`, `/teachers/{id}/photo`, `/teachers/photo/{code}` | teachers |
| `/students`, `/import/teachers`, `/import/students` | students / teachers |
| `/assignments`, `/forms` | assignments / forms |
| `/campaigns`, `/campaigns/{id}/schedule` `unschedule` `closes` `approver` `finalize` | campaigns:edit |
| `/campaigns/{id}/progress` · `nonrespondents` | progress · nonrespondents |
| `/campaigns/{id}/approve` | **เฉพาะผู้รับรองที่ระบุไว้** |
| `/campaigns/{id}/publish` | campaigns:publish |
| `/campaigns/{id}/results?by=`, `/report/{campaign}/{teacher}` | results:view หรือผู้สอนเจ้าของผลที่เผยแพร่แล้ว |
| `/feedback` | feedback |
| `/users` `/roles` `/settings` `/logo` | users:manage |
| `/audit` | audit:view |
