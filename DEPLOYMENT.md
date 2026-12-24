# DEPLOYMENT

## ติดตั้งครั้งแรก

1. GitHub → สร้าง repository แบบ **Private** ชื่อ `dnr-evaluation` → Add file → Upload files → ลากไฟล์และโฟลเดอร์ทั้งหมดใน `dnr-evaluation` ขึ้นไป (รวม `dist`)
2. Cloudflare → Workers & Pages → Create → Import a repository → เลือก `dnr-evaluation`
   - Build command: **เว้นว่าง**
   - Deploy command: `npx wrangler deploy`
   ฐานข้อมูล D1 ชื่อ `dnr-evaluation` จะถูกสร้างให้อัตโนมัติ
3. เปิด Worker → Settings → Variables and Secrets → Add → Type **Secret** ชื่อ `SETUP_CODE` ใส่รหัสที่ตั้งเองอย่างน้อย 8 ตัว → Deploy
4. เปิดเว็บ `https://dnr-evaluation.<ชื่อบัญชี>.workers.dev` → กรอกรหัสติดตั้งและสร้างบัญชีผู้ดูแลคนแรก
5. ลบ `SETUP_CODE` ออกได้ เพราะติดตั้งซ้ำไม่ได้แล้ว

หากขั้น 2 แจ้งว่าไม่พบฐานข้อมูล: Storage & Databases → D1 → Create ชื่อ `dnr-evaluation` → คัดลอก Database ID → เพิ่ม `"database_id": "..."` ใน `wrangler.jsonc`

## ลำดับตั้งค่าในระบบ

ภาคเรียน → ห้องโครงการ/หลักสูตร → ห้องเรียน → รายวิชา → นำเข้าผู้สอน → นำเข้านักเรียน → มอบหมายการสอน → เพิ่มผู้ใช้ (รวมผู้รับรอง) → สร้างรอบ → เปิดใช้ → ส่ง QR

## อัปเดต

อัปโหลดไฟล์ใหม่ทับใน GitHub Cloudflare จะนำขึ้นเอง โครงสร้างฐานข้อมูลอัปเดตอัตโนมัติจาก `src/worker/schema.ts` ห้ามอัปเดตระหว่างเปิดรอบ ย้อนกลับได้ที่ Worker → Deployments

## สำรองข้อมูล

ยังไม่มีปุ่มสำรองในระบบ ใช้ `npx wrangler d1 export dnr-evaluation --remote --output backup.sql` ก่อนเปิดรอบและหลังเผยแพร่ ไฟล์นี้มีข้อมูลส่วนบุคคล เก็บในที่ปลอดภัย ยังไม่ได้ซ้อมกู้คืน
