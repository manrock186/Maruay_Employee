# CLAUDE.md — Maruay_Employee
Claude Code อ่านไฟล์นี้อัตโนมัติทุกครั้ง · ทำตามเสมอ · ตอบภาษาไทย

## ก่อนเริ่มงาน
- อ่าน `.claude/DEV_SETUP.md` (โครงระบบ สูตร สิทธิ์) และรายการบนสุดของ `.claude/HANDOFF.md` (งานล่าสุด)
- repo ใช้หลายเครื่อง → `git pull` ก่อนเริ่ม

## ฐานข้อมูล (Supabase prod · ref `okvkwvfrfyujngjqtcqw` · ข้อมูลพนักงานและเงินเดือนจริง)
- **ห้ามรัน migration ก่อน Golfz อนุมัติ** — แสดง SQL เต็ม + แผน rollback แล้วรออนุมัติทุกครั้ง
- **ห้ามรัน `supabase db reset` เด็ดขาด** — ล้างข้อมูลจริงทั้งหมด
- `alter` / `drop` / `update` / `delete` → เสนอ SQL ให้ตรวจก่อนรัน
- `create table` / `insert` seed → รันหลังได้รับอนุมัติในแชท
- `select` / verify → รันเองได้
- ทุกครั้งที่เขียนข้อมูล ต้องมี query ตรวจผล + แผน rollback
- สร้างตารางใหม่ใน `public` → ต้องเปิด RLS + `GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table> TO authenticated, service_role` (Supabase เลิกให้สิทธิ์อัตโนมัติตั้งแต่ 30 ต.ค. 2026 · ไม่ให้ `anon` ยกเว้นตั้งใจเปิดสาธารณะ)
- ห้ามเดาชื่อคอลัมน์ — ตรวจ schema จริงก่อน

## Phase 0
- งานที่แตะการคิดเงิน (เงินเดือน คอมมิชชั่น ประกันสังคม) → ส่งแบบที่จะทำให้ Golfz ตรวจก่อนลงมือ

## ความปลอดภัย
- **repo นี้ public** — ห้ามใส่ชื่อ เบอร์โทร เลขบัตร หรือข้อมูลระบุตัวพนักงานในโค้ด เอกสาร หรือ commit message · ใช้จำนวน/ตำแหน่ง/id แทน
- ห้าม commit `.env*` รหัสผ่าน หรือ token

## ก่อนจบงาน
- `npm run lint` + `npm test` + `npm run build` ต้องผ่าน (build อย่างเดียวจับการลืม import ไม่ได้)
- เพิ่มสรุปบนสุดของ `.claude/HANDOFF.md` · อัปเดต `DEV_SETUP.md` ถ้า context เปลี่ยน
