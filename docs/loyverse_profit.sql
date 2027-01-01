-- ดึงกำไร POS จาก Loyverse เข้าคอมก้อนที่ 1 ทุกวันสุดท้ายของเดือน 18:00 น. (เวลาไทย) ครั้งเดียวต่อเดือน
-- ต้องมี edge function loyverse-profit และ Secret LOYVERSE_COMMISSION_TOKEN ก่อน · ย้อนกลับ: loyverse_profit_rollback.sql
-- ไม่แก้ตารางเดิม ไม่แก้ข้อมูลเดิม

-- 1) กุญแจภายในให้ pg_cron เรียก edge function (สุ่มในฐานข้อมูล ไม่มีใครต้องเห็น · integration_secrets ไม่มี policy แอปอ่านไม่ได้)
insert into public.integration_secrets (name, value)
values ('loyverse_profit', jsonb_build_object('key', encode(extensions.gen_random_bytes(32), 'hex')))
on conflict (name) do nothing;

-- 2) วันสุดท้ายของเดือนเท่านั้น → สั่งดึง
create function public.loyverse_profit_pull() returns void
language plpgsql security definer set search_path to '' as $$
declare v_day date := (now() at time zone 'Asia/Bangkok')::date;
begin
  if extract(day from v_day + 1) <> 1 then return; end if;
  perform net.http_post(
    url := 'https://okvkwvfrfyujngjqtcqw.supabase.co/functions/v1/loyverse-profit',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select value ->> 'key' from public.integration_secrets where name = 'loyverse_profit')),
    body := jsonb_build_object('action', 'save', 'year', extract(year from v_day)::int, 'month', extract(month from v_day)::int),
    timeout_milliseconds := 90000);
end $$;

-- 3) 18:10 น. ตรวจว่าวันนี้ยอดเข้าแล้วหรือบันทึกคอมแล้ว · ถ้ายัง → แจ้งเจ้าของ (business_id/user_id ว่าง = เห็นเฉพาะเจ้าของ)
create function public.loyverse_profit_check() returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_day date := (now() at time zone 'Asia/Bangkok')::date;
  v_biz uuid := 'fa96ec25-ec1c-4901-b887-19c3d02de75d'; -- ตลาดมารวยปิ่นเกล้า
begin
  if extract(day from v_day + 1) <> 1 then return; end if;
  if exists (select 1 from public.commission_pools p
    where p.business_id = v_biz and p.period_year = extract(year from v_day)::int and p.period_month = extract(month from v_day)::int
      and (jsonb_array_length(coalesce(p.entries, '[]'::jsonb)) > 0
        or ((p.pos_import ->> 'importedAt')::timestamptz at time zone 'Asia/Bangkok')::date = v_day)) then return; end if;
  insert into public.notifications (dedupe_key, type, severity, title, body)
  values ('loyverse_profit:' || to_char(v_day, 'YYYY-MM'), 'loyverse_profit_failed', 'warning', 'ดึงกำไรจาก Loyverse ไม่สำเร็จ',
    'ยอดเดือนนี้ยังไม่เข้าหน้าคอมมิชชั่น — เปิดหน้าคอมแล้วกด "ดึงจาก Loyverse" หรือนำเข้าไฟล์แทน')
  on conflict (dedupe_key) do nothing;
end $$;

revoke all on function public.loyverse_profit_pull() from public, anon, authenticated;
revoke all on function public.loyverse_profit_check() from public, anon, authenticated;

-- 4) ตั้งเวลา (UTC) 11:00 = 18:00 น. ไทย · วันที่ 28–31 แล้วฟังก์ชันเช็กเองว่าเป็นวันสุดท้ายไหม
select cron.schedule('loyverse-profit-pull', '0 11 28-31 * *', 'select public.loyverse_profit_pull()');
select cron.schedule('loyverse-profit-check', '10 11 28-31 * *', 'select public.loyverse_profit_check()');

-- ตรวจผล
select jobname, schedule, active from cron.job where jobname like 'loyverse-profit%';
select name, length(value ->> 'key') as key_len from public.integration_secrets where name = 'loyverse_profit';
