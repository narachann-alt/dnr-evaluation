# DATABASE SCHEMA (Cloudflare D1 / SQLite)

ตัวจริงอยู่ใน `src/worker/schema.ts` แก้โดยเพิ่มรายการใหม่ท้าย `MIGRATIONS` เท่านั้น

```mermaid
erDiagram
  branches ||--o{ groups : has
  terms ||--o{ groups : in
  programs ||--o{ groups : offers
  departments ||--o{ programs : owns
  students ||--o{ enrollments : has
  groups ||--o{ enrollments : contains
  teachers ||--o{ assignments : teaches
  groups ||--o{ assignments : receives
  subjects ||--o{ assignments : of
  teachers }o--o{ departments : belongs
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : given
  forms ||--o{ campaigns : snapshot
  users ||--o{ campaigns : approves
  campaigns ||--o{ members : snapshot
  campaigns ||--o{ targets : snapshot
  students ||--o{ participations : submitted
  targets ||--o{ responses : receives
  targets ||--o{ feedback : comments
```

**ไม่มีเส้นเชื่อมจาก students หรือ participations ไปยัง responses โดยตั้งใจ** ทั้งสองตารางเป็น `WITHOUT ROWID` ไม่มีเวลา และรหัสคำตอบเป็นค่าสุ่ม จึงไม่เหลือลำดับการส่ง

- **กันส่งซ้ำ:** Primary Key ของ `participations` คือรอบ + นักเรียน บันทึกพร้อมคำตอบใน transaction เดียว
- **groups** ใช้แทนทั้งห้องเรียนภายใน และรุ่น/กลุ่ม/เฟสของหลักสูตรภายนอก
- **campaigns** เก็บผู้รับรอง (บุคคลและตำแหน่ง) และจดชื่อ ตำแหน่ง เวลา ตอนกดรับรอง

## สูตรคะแนน

ใช้เฉพาะข้อที่ตั้งเป็น "คะแนนคุณภาพการสอน" (ค่าเริ่มต้นข้อ 1–4)
- คะแนนผู้ตอบ `cⱼ = Σ(wᵢxᵢⱼ) ÷ Σwᵢ` เฉพาะข้อที่ตอบ · `Mean = Σcⱼ ÷ n`
- `S.D. = √[(Σcⱼ² − (Σcⱼ)²/n) ÷ (n−1)]` ถ้า n = 1 แสดง "–"
- N/A และช่องว่างไม่เข้าทั้งตัวตั้งและตัวหาร · ปัด 2 ตำแหน่งก่อนแปลผล
- อัตราตอบ = คำตอบ ÷ (ผู้มีสิทธิ์ − ผู้แจ้งว่าไม่เคยเรียน)
- กลุ่มที่ตอบต่ำกว่าขั้นต่ำถูกซ่อน และซ่อนกลุ่มถัดไปเพิ่มเมื่อยังลบหาค่าได้
