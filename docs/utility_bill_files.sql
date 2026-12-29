-- ============================================================
-- เก็บไฟล์ PDF ของบิลและใบเสร็จค่าน้ำ-ไฟไว้ให้โหลดในแอป · ต้องมี utility_mail_receipts.sql ก่อน
-- ถังไฟล์ส่วนตัว utility-bills (ไม่มีลิงก์สาธารณะ โหลดผ่านลิงก์ชั่วคราว) + ตาราง utility_bill_files (ไฟล์ไหนของมิเตอร์ไหน เดือนไหน)
-- สิทธิ์: ใครเห็นสถานะบิลของมิเตอร์ไหน โหลดไฟล์ของมิเตอร์นั้นได้ (กติกาเดียวกับ utility_bills) · แอปอ่านได้อย่างเดียว เขียนได้เฉพาะ edge function
-- ไม่แก้ยอด สถานะบิล ผู้รับ หรือเวลาเริ่มส่งต่อ · ไฟล์เก่าเก็บย้อนหลังด้วย files_since: เก็บไฟล์อย่างเดียว ไม่แตะบิล ไม่ส่งเมล
-- ย้อนกลับ: utility_bill_files_rollback.sql
-- ============================================================
begin;

-- 1) ถังไฟล์ส่วนตัว: PDF เท่านั้น ไม่เกิน 10 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('utility-bills', 'utility-bills', false, 10485760, array['application/pdf']);

-- 2) ไฟล์ 1 ไฟล์ = เมล 1 ฉบับ · ใบเสร็จที่จ่ายหลายเดือนมีหลายแถวชี้ไฟล์เดียวกัน · เดือนว่าง = อ่านเดือนไม่ออก
create table public.utility_bill_files (
  id           uuid primary key default gen_random_uuid(),
  meter_id     uuid not null references public.utility_meters(id) on delete cascade,
  kind         text not null check (kind in ('bill', 'receipt')),
  period_year  integer,
  period_month integer,
  mail_id      text not null references public.utility_mails(id) on delete cascade,
  received_at  timestamptz not null,
  path         text not null,
  saved_at     timestamptz,                          -- null = ยังอัปโหลดไม่สำเร็จ แอปจะไม่เห็น
  created_at   timestamptz not null default now(),
  unique nulls not distinct (mail_id, period_year, period_month)
);
create index utility_bill_files_path_idx on public.utility_bill_files (path);
create index utility_bill_files_meter_idx on public.utility_bill_files (meter_id, period_year);
alter table public.utility_bill_files enable row level security;
revoke all on public.utility_bill_files from public, anon, authenticated;
grant select, insert, update, delete on public.utility_bill_files to service_role;
grant select on public.utility_bill_files to authenticated;
create policy utility_bill_files_read on public.utility_bill_files for select to authenticated
  using (saved_at is not null and exists (select 1 from public.utility_meters m where m.id = meter_id));

-- 3) โหลดไฟล์ได้เมื่อเห็นแถวของไฟล์นั้นใน utility_bill_files เท่านั้น · ไม่มี policy ให้ใครอัปโหลด แก้ หรือลบผ่านแอป
create policy "utility bills read by meter" on storage.objects for select to authenticated
  using (bucket_id = 'utility-bills' and exists (select 1 from public.utility_bill_files f where f.path = objects.name));

-- 4) ช่องช่วยจำ
alter table public.utility_mails add column file_tries smallint not null default 0, add column file_run uuid;
alter table public.utility_mail_config add column files_since timestamptz;   -- ตั้งไว้ = รอบถัดไปเก็บไฟล์ย้อนถึงวันนี้ แล้วล้างเอง

create function public.utility_mail_window() returns timestamptz
language sql stable security definer set search_path = '' as $fn$
  -- ย้อนจากรอบสำเร็จล่าสุดอีก 3 วัน (กันเมลมาช้า) แต่ไม่เกิน 45 วัน
  select greatest(coalesce(max(started_at) - interval '3 days', now() - interval '45 days'), now() - interval '45 days')
    from public.utility_mail_runs where status = 'done';
$fn$;

-- หาบิลของใบเสร็จ 1 บรรทัด: จากเลขที่ใบแจ้งก่อน ไม่เจอค่อยใช้เดือนที่จดเลขกับยอดที่ตรงกันพอดี (ย้ายออกมาจาก utility_mail_apply ไม่เปลี่ยนกติกา)
create function public.utility_receipt_bill(p_meter uuid, p_line jsonb) returns uuid
language sql stable security definer set search_path = '' as $fn$
  select coalesce(
    (select b.id from public.utility_mails x join public.utility_bills b
        on b.meter_id = x.meter_id and b.period_year = x.period_year and b.period_month = x.period_month
      where x.kind = 'bill' and x.outcome = 'ok' and x.invoice_no = p_line ->> 'invoice' and x.meter_id = p_meter
        and b.amount = (p_line ->> 'amount')::numeric limit 1),
    (select b.id from public.utility_bills b where b.meter_id = p_meter
        and b.period_year = extract(year from (p_line ->> 'readDate')::date) and b.period_month = extract(month from (p_line ->> 'readDate')::date)
        and b.amount = (p_line ->> 'amount')::numeric));
$fn$;

create function public.utility_file_saved(p_nonce text, p_mail text) returns boolean
language plpgsql security definer set search_path = '' as $fn$
begin
  if public.utility_mail_run_of(p_nonce) is null then return false; end if;
  update public.utility_bill_files set saved_at = now() where mail_id = p_mail and saved_at is null;
  return found;
end $fn$;

-- 5) แก้ 4 ฟังก์ชันเดิม
create or replace function public.utility_mail_plan(p_nonce text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce); v_since timestamptz;
begin
  if v_run is null then return null; end if;
  -- ช่วงปกติ หรือย้อนถึง files_since ถ้าตั้งไว้ให้เก็บไฟล์ย้อนหลัง
  select least(public.utility_mail_window(), c.files_since) into v_since from public.utility_mail_config c where c.id = 1;
  return jsonb_build_object('since', floor(extract(epoch from v_since)));
end $fn$;

create or replace function public.utility_mail_want(p_nonce text, p_ids text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if public.utility_mail_run_of(p_nonce) is null then return null; end if;
  return coalesce((select jsonb_agg(t.id order by t.pri, t.n) from (
    select u.id, min(u.pri) pri, min(u.n) n from (
      select x.id, 1 pri, x.n from unnest(p_ids) with ordinality x(id, n)
        where not exists (select 1 from public.utility_mails m where m.id = x.id) and length(x.id) between 8 and 40
      union all select f.mail_id, 2, 0 from public.utility_bill_forwards f where f.status = 'queued'
      -- อ่านแล้วแต่ยังไม่ได้เก็บไฟล์ (ลองรอบละครั้ง ไม่เกิน 3 รอบ)
      union all select m.id, 3, 0 from public.utility_mails m where m.kind in ('bill', 'receipt') and m.outcome in ('ok', 'unclear') and m.meter_id is not null
        and m.file_tries < 3 and m.file_run is distinct from public.utility_mail_run_of(p_nonce)
        and not exists (select 1 from public.utility_bill_files f where f.mail_id = m.id and f.saved_at is not null)) u
    group by u.id order by 2, 3 limit 15) t), '[]'::jsonb);
end $fn$;

create or replace function public.utility_mail_apply(p_nonce text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_run  uuid := public.utility_mail_run_of(p_nonce);
  v_id   text := p ->> 'id';
  v_at   timestamptz := (p ->> 'receivedAt')::timestamptz;
  v_kind text := p ->> 'kind';
  v_out  text := p ->> 'outcome';
  v_y    integer := (p ->> 'year')::integer;
  v_mo   integer := (p ->> 'month')::integer;
  v_amt  numeric := (p ->> 'amount')::numeric;
  v_due  date := (p ->> 'due')::date;
  v_note text := left(p ->> 'note', 300);
  v_new  boolean;
  v_m    public.utility_meters;
  v_b    public.utility_bills;
  v_line jsonb;
  v_res  text;
  v_cur  integer := extract(year from now() at time zone 'Asia/Bangkok')::integer * 12 + extract(month from now() at time zone 'Asia/Bangkok')::integer;
  v_items jsonb := '[]'::jsonb;
  v_one   public.utility_bills;
  v_send  jsonb;
  v_old   boolean := v_at < public.utility_mail_window();  -- เมลเก่าก่อนช่วงปกติ (รอบเก็บไฟล์ย้อนหลัง) → เก็บไฟล์อย่างเดียว ไม่แตะบิล ไม่ส่งต่อ
  v_mail  public.utility_mails;
  v_path  text;
begin
  if v_run is null then return null; end if;
  perform 1 from public.utility_mail_runs where id = v_run for update;

  insert into public.utility_mails (id, run_id, received_at, kind, outcome, invoice_no, note)
    values (v_id, v_run, v_at, v_kind, v_out, p ->> 'invoice', v_note) on conflict (id) do nothing;
  v_new := found;

  if v_new and v_old then
    select a.meter_id into v_m.id from public.utility_meter_accounts a join public.utility_meters m on m.id = a.meter_id and m.active
      where a.utility = p ->> 'utility' and a.account_no = ltrim(p ->> 'account', '0');
    update public.utility_mails set meter_id = v_m.id, outcome = case when v_m.id is null and v_out = 'ok' then 'unclear' else v_out end,
        period_year = case when v_kind = 'bill' then v_y end, period_month = case when v_kind = 'bill' then v_mo end where id = v_id;
  elsif v_new then
    select m.* into v_m from public.utility_meter_accounts a join public.utility_meters m on m.id = a.meter_id and m.active
      where a.utility = p ->> 'utility' and a.account_no = ltrim(p ->> 'account', '0');
    if v_out in ('ok', 'unclear') and v_kind in ('bill', 'receipt') and v_m.id is null then
      v_out := 'unclear'; v_note := concat_ws(' · ', v_note, 'ไม่พบมิเตอร์ในทะเบียน');
    end if;
    update public.utility_mails set meter_id = v_m.id, outcome = v_out, note = v_note where id = v_id;

    if v_out in ('unclear', 'untrusted') then
      v_items := v_items || jsonb_build_object('type', v_out, 'mail', v_kind, 'site', v_m.site, 'kind', v_m.kind, 'label', v_m.label);

    elsif v_kind = 'bill' and v_out = 'ok' then
      update public.utility_mails set period_year = v_y, period_month = v_mo where id = v_id;
      -- สถานะบิล: เพิ่มแถวใหม่ หรือเติมเฉพาะยอด/กำหนดจ่ายที่ยังว่าง
      insert into public.utility_bills as b (meter_id, period_year, period_month, amount, due_date, status, checked_at, checked_source)
        values (v_m.id, v_y, v_mo, v_amt, v_due, 'unpaid', v_at, 'mail')
        on conflict (meter_id, period_year, period_month) do update
          set amount = coalesce(b.amount, excluded.amount), due_date = coalesce(b.due_date, excluded.due_date), updated_at = now()
          where b.amount is null or b.due_date is null;
      v_res := case when found then 'bill' else 'same' end;
      select * into v_b from public.utility_bills b where b.meter_id = v_m.id and b.period_year = v_y and b.period_month = v_mo;
      if v_b.amount is distinct from v_amt or v_b.due_date is distinct from v_due then v_res := 'differs'; end if;
      -- ช่องยอดในฟอร์ม "ส่งข้อมูล": เฉพาะเดือนนี้กับเดือนก่อน และเฉพาะช่องที่ว่าง
      if v_m.form_id is not null and v_m.row_key is not null and v_y * 12 + v_mo between v_cur - 1 and v_cur then
        if public.utility_mail_fill(v_m.form_id, v_m.row_key, v_y, v_mo, v_amt) and v_res = 'same' then v_res := 'bill'; end if;
      end if;
      v_items := v_items || jsonb_build_object('type', v_res, 'site', v_m.site, 'kind', v_m.kind, 'label', v_m.label,
        'year', v_y, 'month', v_mo, 'amount', v_amt, 'due', v_due, 'had', case when v_res = 'differs' then v_b.amount end);

    elsif v_kind = 'receipt' and v_out = 'ok' then
      for v_line in select * from jsonb_array_elements(p -> 'lines') loop
        v_b := null; v_res := null;
        select * into v_b from public.utility_bills b where b.id = public.utility_receipt_bill(v_m.id, v_line);
        if v_b.id is null then
          v_res := 'unclear';
          update public.utility_mails set outcome = 'unclear', note = 'ใบเสร็จไม่ตรงกับบิลใบไหน' where id = v_id;
        else
          update public.utility_bills b set status = 'paid', paid_date = (p ->> 'paidDate')::date, late_fee = nullif((v_line ->> 'lateFee')::numeric, 0),
              checked_at = v_at, checked_source = 'mail', checked_by = null, undo = null, updated_at = now()
            where b.id = v_b.id and not (b.status = 'paid' and b.checked_source = 'mail');
          v_res := case when found then 'paid' else 'same' end;
          v_one := v_b;
        end if;
        v_items := v_items || jsonb_build_object('type', v_res, 'mail', 'receipt', 'site', v_m.site, 'kind', v_m.kind, 'label', v_m.label,
          'year', v_b.period_year, 'month', v_b.period_month, 'amount', (v_line ->> 'amount')::numeric, 'paid', p ->> 'paidDate');
      end loop;
      -- ใบเสร็จของบิลใบเดียวที่รู้เดือน → จดเดือนไว้ใช้ในหัวเมลที่ส่งต่อ
      if jsonb_array_length(p -> 'lines') = 1 and v_one.id is not null then
        update public.utility_mails set period_year = v_one.period_year, period_month = v_one.period_month where id = v_id;
      end if;
    end if;

    -- ส่งต่อบิล (ผู้รับทุกคน) และใบเสร็จ (เฉพาะคนที่เปิดรับใบเสร็จ) ที่มาจากผู้ส่งจริงและรู้ว่าเป็นมิเตอร์ไหน อ่านยอดไม่ออกก็ยังส่ง PDF ได้
    if v_kind in ('bill', 'receipt') and v_m.id is not null and v_out in ('ok', 'unclear') then
      insert into public.utility_bill_forwards (mail_id, recipient_id, meter_id, run_id, site, name, email, status)
        select v_id, r.id, v_m.id, v_run, v_m.site, r.name, r.email, 'sending'
        from public.utility_bill_recipients r join public.utility_mail_config c on c.id = 1 and c.forward_on and v_at > c.forward_since
        where r.site = v_m.site and r.active and v_at > r.since and (v_kind = 'bill' or (r.receipts and v_at > r.receipts_since))
        on conflict (mail_id, email) do nothing;
    end if;
    update public.utility_mail_runs set items = items || v_items where id = v_run;
  end if;

  -- เก็บไฟล์ PDF: เฉพาะเมลจากผู้ส่งจริงที่รู้มิเตอร์ · จองแถวก่อน แล้วฟังก์ชันอัปโหลดไฟล์และยืนยันด้วย utility_file_saved
  select * into v_mail from public.utility_mails where id = v_id;
  if v_mail.kind in ('bill', 'receipt') and v_mail.meter_id is not null and v_mail.outcome in ('ok', 'unclear') then
    if (p ->> 'hasFile')::boolean and v_id ~ '^[A-Za-z0-9_-]+$' and not exists (select 1 from public.utility_bill_files f where f.mail_id = v_id and f.saved_at is not null) then
      v_path := v_mail.meter_id || '/' || v_mail.kind || '/' || v_id || '.pdf';
      insert into public.utility_bill_files (meter_id, kind, period_year, period_month, mail_id, received_at, path)
        select distinct v_mail.meter_id, v_mail.kind, t.y, t.m, v_id, v_mail.received_at, v_path from (
          select v_y y, v_mo m where v_mail.kind = 'bill' and v_y is not null
          union all select coalesce(x.period_year, b.period_year), coalesce(x.period_month, b.period_month)
            from jsonb_array_elements(case when v_mail.kind = 'receipt' then p -> 'lines' end) l
            left join lateral (select period_year, period_month from public.utility_mails where kind = 'bill' and meter_id = v_mail.meter_id
              and invoice_no = l ->> 'invoice' and period_month is not null limit 1) x on true  -- เดือนจากเมลบิลเลขที่เดียวกัน
            left join public.utility_bills b on b.id = public.utility_receipt_bill(v_mail.meter_id, l)
            where coalesce(x.period_month, b.period_month) is not null) t
        on conflict do nothing;
      if not exists (select 1 from public.utility_bill_files f where f.mail_id = v_id) then  -- ไม่รู้ว่าเป็นของเดือนไหน ก็ยังเก็บ
        insert into public.utility_bill_files (meter_id, kind, mail_id, received_at, path) values (v_mail.meter_id, v_mail.kind, v_id, v_mail.received_at, v_path);
      end if;
      update public.utility_mails set file_tries = file_tries + 1, file_run = v_run where id = v_id;
    elsif not (p ->> 'hasFile')::boolean then update public.utility_mails set file_tries = 3 where id = v_id; -- เมลไม่มี PDF ไม่ต้องอ่านซ้ำ
    end if;
  end if;

  -- เจ้าของกดส่งใหม่: ส่งเฉพาะเมื่อผู้รับคนนั้นยังเปิดอยู่และอีเมลเดิม
  if not v_new then
    update public.utility_bill_forwards f set status = 'sending', run_id = v_run, error = null
      where f.mail_id = v_id and f.status = 'queued'
        and exists (select 1 from public.utility_bill_recipients r where r.id = f.recipient_id and r.active and r.email = f.email and (v_kind = 'bill' or r.receipts))
        and exists (select 1 from public.utility_mail_config c where c.id = 1 and c.forward_on);
    update public.utility_bill_forwards f set status = 'failed', error = 'ผู้รับถูกปิดหรือเปลี่ยนแล้ว' where f.mail_id = v_id and f.status = 'queued';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('fid', f.id, 'to', f.email, 'mail', x.kind, 'site', f.site, 'kind', m.kind, 'label', m.label,
      'year', x.period_year, 'month', x.period_month,
      'amount', case when x.kind = 'bill' then b.amount else (select sum((l ->> 'amount')::numeric + coalesce((l ->> 'lateFee')::numeric, 0)) from jsonb_array_elements(p -> 'lines') l) end,
      'due', case when x.kind = 'bill' then b.due_date end, 'paid', case when x.kind = 'receipt' then p ->> 'paidDate' end)), '[]'::jsonb) into v_send
    from public.utility_bill_forwards f join public.utility_mails x on x.id = f.mail_id left join public.utility_meters m on m.id = f.meter_id
      left join public.utility_bills b on b.meter_id = x.meter_id and b.period_year = x.period_year and b.period_month = x.period_month
    where f.mail_id = v_id and f.run_id = v_run and f.status = 'sending';
  return jsonb_build_object('send', v_send, 'file', v_path);
end $fn$;

create or replace function public.utility_mail_finish(p_nonce text, p_error text default null) returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce);
begin
  if v_run is null then return false; end if;
  update public.utility_mail_runs set status = case when p_error is null then 'done' else 'failed' end, error = left(p_error, 200), finished_at = now() where id = v_run;
  update public.utility_bill_forwards set status = 'unsure' where run_id = v_run and status = 'sending';
  if p_error is null then update public.utility_mail_config set files_since = null where id = 1 and files_since is not null; end if; -- เก็บย้อนหลังครบแล้ว กลับไปช่วงปกติ
  return true;
end $fn$;

revoke all on function public.utility_mail_window(), public.utility_receipt_bill(uuid, jsonb), public.utility_file_saved(text, text) from public, anon, authenticated;
grant execute on function public.utility_file_saved(text, text) to service_role;

commit;
