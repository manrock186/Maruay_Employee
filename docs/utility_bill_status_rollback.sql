-- ย้อนกลับ: ถอยโค้ดหน้าเว็บก่อน แล้วค่อยรัน · ฟอร์ม ยอดเงิน และคอมมิชชั่นไม่ถูกแตะ
-- ที่จะหายไป: ทะเบียนมิเตอร์และสถานะบิลทั้งหมด (ประวัติยังอยู่ใน audit_log)
begin;
drop function if exists public.set_utility_bill_paid(uuid, integer, integer, boolean, date);
drop table if exists public.utility_bills;
drop table if exists public.utility_meters;
drop function if exists public.can_view_utility_meter(uuid, uuid);
commit;
