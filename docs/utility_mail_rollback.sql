-- ย้อนกลับ: ถอยโค้ดหน้าเว็บและลบ edge function check-utility-mail ก่อน แล้วค่อยรัน
-- ที่จะหายไป: ผู้รับบิล ประวัติการส่ง และบันทึกรอบเช็ก (ประวัติการแก้ผู้รับยังอยู่ใน audit_log)
-- ที่ไม่ถอย: ยอดและสถานะบิลที่เติมไปแล้วใน data_form_submissions / utility_bills (เป็นข้อมูลจริงจากบิล)
-- อย่าลืม: ถอนสิทธิ์สคริปต์ที่ myaccount.google.com/permissions
begin;
select cron.unschedule('utility-mail-daily');
drop function if exists public.utility_mail_daily();
drop function if exists public.utility_forward_resend(uuid);
drop function if exists public.utility_mail_finish(text, text);
drop function if exists public.utility_mail_sent(text, uuid, boolean, text);
drop function if exists public.utility_mail_apply(text, jsonb);
drop function if exists public.utility_mail_fill(uuid, text, integer, integer, numeric);
drop function if exists public.utility_mail_want(text, text[]);
drop function if exists public.utility_mail_plan(text);
drop function if exists public.utility_mail_kick(text);
drop function if exists public.utility_mail_run_of(text);
drop function if exists public.utility_mail_begin(text, uuid);
drop table if exists public.utility_bill_forwards, public.utility_mails, public.utility_mail_runs,
  public.utility_bill_recipients, public.utility_meter_accounts, public.utility_mail_config;
drop function if exists public.utility_mail_touch();
commit;
