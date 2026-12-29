-- ============================================================
-- เช็กบิลน้ำ-ไฟจากเมล + ส่งต่อบิลให้ผู้จัดการ (ปุ่ม "เช็กบิลตอนนี้" และรอบอัตโนมัติทุกวัน)
-- ต้องมี utility_bill_status.sql ก่อน · ตารางใหม่ทั้งหมด ไม่ alter ตารางเดิม
-- ที่จะเขียนในตารางเดิม (กติกาเดียวกับงานเช็กเมลเดิม): เติมช่องยอดที่ "ว่าง" ใน data_form_submissions และสถานะใน utility_bills
--   ไม่ทับยอดเดิม · ไม่เปลี่ยนจ่ายแล้วกลับเป็นยังไม่จ่าย
-- ทางเดินของข้อมูล: แอป/pg_cron → edge function check-utility-mail → Google Apps Script ของเจ้าของ (อ่านเมล ส่งเมล)
--   สคริปต์รับแค่ "เลขรอบ" ใช้ได้ครั้งเดียวต่อรอบ แล้วกลับมาถามฟังก์ชันว่าต้องทำอะไร → คนนอกที่ได้ลิงก์ไปสั่งอะไรไม่ได้
-- เลขบัญชีมิเตอร์และอีเมลผู้รับใส่แยกนอก repo · ย้อนกลับ: utility_mail_rollback.sql
-- ============================================================
begin;

-- 1) ตั้งค่า (แถวเดียว)
create table public.utility_mail_config (
  id            integer primary key default 1 check (id = 1),
  script_url    text check (script_url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$'),
  forward_on    boolean not null default false,      -- สวิตช์รวมของการส่งต่อ
  forward_since timestamptz not null default now(),  -- บิลที่เข้าเมลก่อนเวลานี้ไม่ส่ง (ตั้งใหม่ทุกครั้งที่เปิดสวิตช์)
  updated_at    timestamptz not null default now()
);
insert into public.utility_mail_config (id) values (1);

-- 2) เลขบัญชี/ทะเบียนลูกค้า → มิเตอร์ (ไม่มีใครอ่านผ่านแอปได้)
create table public.utility_meter_accounts (
  meter_id   uuid primary key references public.utility_meters(id) on delete cascade,
  utility    text not null check (utility in ('electric', 'water')),
  account_no text not null check (account_no ~ '^[1-9][0-9]{4,11}$'),  -- ตัดศูนย์ข้างหน้าออกแล้ว
  unique (utility, account_no)
);

-- 3) ผู้รับบิลแยกตามที่ตั้ง (utility_meters.site)
create table public.utility_bill_recipients (
  id         uuid primary key default gen_random_uuid(),
  site       text not null,
  name       text not null check (length(btrim(name)) between 1 and 80),
  email      text not null check (length(email) <= 200 and email ~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  active     boolean not null default true,
  since      timestamptz not null default now(),     -- ส่งเฉพาะบิลที่เข้าเมลหลังเวลานี้
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (site, email)
);

-- 4) แต่ละรอบที่เช็ก
create table public.utility_mail_runs (
  id          uuid primary key default gen_random_uuid(),
  nonce_hash  text not null unique,
  source      text not null check (source in ('button', 'daily')),
  started_by  uuid,
  started_at  timestamptz not null default now(),
  kicked_at   timestamptz,
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  error       text,
  items       jsonb not null default '[]'            -- สิ่งที่เจอในรอบนี้ ไว้โชว์หลังกดปุ่ม
);
create unique index utility_mail_runs_one_running on public.utility_mail_runs (status) where status = 'running';

-- 5) เมลที่อ่านแล้ว (กันอ่านซ้ำ และจับคู่ใบเสร็จกับบิล)
create table public.utility_mails (
  id           text primary key,                     -- id ของเมลใน Gmail
  run_id       uuid references public.utility_mail_runs(id) on delete set null,
  received_at  timestamptz not null,
  kind         text not null check (kind in ('bill', 'receipt', 'other')),
  outcome      text not null check (outcome in ('ok', 'unclear', 'untrusted', 'ignored')),
  meter_id     uuid references public.utility_meters(id) on delete set null,
  period_year  integer,
  period_month integer,
  invoice_no   text,
  note         text,
  created_at   timestamptz not null default now()
);
create index utility_mails_invoice_idx on public.utility_mails (invoice_no) where kind = 'bill';

-- 6) บันทึกการส่งต่อ: เมล 1 ฉบับ × อีเมลผู้รับ 1 คน = 1 แถว จองแถวก่อนส่งเสมอ → ไม่มีทางส่งซ้ำเอง
create table public.utility_bill_forwards (
  id           uuid primary key default gen_random_uuid(),
  mail_id      text not null references public.utility_mails(id) on delete cascade,
  recipient_id uuid references public.utility_bill_recipients(id) on delete set null,
  meter_id     uuid references public.utility_meters(id) on delete set null,
  run_id       uuid references public.utility_mail_runs(id) on delete set null,
  site         text not null,
  name         text not null,
  email        text not null,
  status       text not null check (status in ('sending', 'sent', 'failed', 'unsure', 'queued')),
  error        text,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  unique (mail_id, email)
);
create index utility_bill_forwards_time_idx on public.utility_bill_forwards (created_at desc);

-- 7) เวลาเริ่มส่งตั้งโดยฐานข้อมูล ไม่ใช่หน้าเว็บ: เปิดสวิตช์ / เพิ่มผู้รับ / เปลี่ยนอีเมล = เริ่มนับใหม่ ไม่ส่งบิลเก่าย้อนหลัง
create function public.utility_mail_touch() returns trigger
language plpgsql set search_path = '' as $fn$
begin
  new.updated_at := now();
  if tg_table_name = 'utility_mail_config' then
    new.forward_since := case when new.forward_on and not old.forward_on then now() else old.forward_since end;
  else
    new.name := btrim(new.name);
    new.email := lower(btrim(new.email));
    new.updated_by := auth.uid();
    if not exists (select 1 from public.utility_meters m where m.site = new.site and m.active) then
      raise exception 'ไม่มีที่ตั้งนี้ในทะเบียนมิเตอร์';
    end if;
    if tg_op = 'INSERT' then new.since := now();
    elsif new.email <> old.email or new.site <> old.site or (new.active and not old.active) then new.since := now();
    else new.since := old.since; end if;
  end if;
  return new;
end $fn$;
create trigger trg_utility_mail_config_touch before update on public.utility_mail_config
  for each row execute function public.utility_mail_touch();
create trigger trg_utility_bill_recipients_touch before insert or update on public.utility_bill_recipients
  for each row execute function public.utility_mail_touch();
create trigger trg_audit_utility_mail_config after insert or update or delete on public.utility_mail_config
  for each row execute function public.log_audit();
create trigger trg_audit_utility_bill_recipients after insert or update or delete on public.utility_bill_recipients
  for each row execute function public.log_audit();

-- 8) สิทธิ์: เจ้าของเท่านั้น · รอบเช็ก เมล และบันทึกการส่ง อ่านอย่างเดียว (ฟังก์ชันฝั่งเซิร์ฟเวอร์เป็นคนเขียน)
alter table public.utility_mail_config     enable row level security;
alter table public.utility_meter_accounts  enable row level security;
alter table public.utility_bill_recipients enable row level security;
alter table public.utility_mail_runs       enable row level security;
alter table public.utility_mails           enable row level security;
alter table public.utility_bill_forwards   enable row level security;
revoke all on public.utility_mail_config, public.utility_meter_accounts, public.utility_bill_recipients,
  public.utility_mail_runs, public.utility_mails, public.utility_bill_forwards from public, anon, authenticated;
grant select, insert, update, delete on public.utility_mail_config, public.utility_meter_accounts, public.utility_bill_recipients,
  public.utility_mail_runs, public.utility_mails, public.utility_bill_forwards to service_role;
grant select, update on public.utility_mail_config to authenticated;
grant select, insert, update, delete on public.utility_bill_recipients to authenticated;
grant select (id, source, started_by, started_at, finished_at, status, error, items) on public.utility_mail_runs to authenticated;
grant select on public.utility_mails, public.utility_bill_forwards to authenticated;
create policy utility_mail_config_owner on public.utility_mail_config for all to authenticated
  using (public."current_role"() = 'owner') with check (public."current_role"() = 'owner');
create policy utility_bill_recipients_owner on public.utility_bill_recipients for all to authenticated
  using (public."current_role"() = 'owner') with check (public."current_role"() = 'owner');
create policy utility_mail_runs_owner on public.utility_mail_runs for select to authenticated using (public."current_role"() = 'owner');
create policy utility_mails_owner on public.utility_mails for select to authenticated using (public."current_role"() = 'owner');
create policy utility_bill_forwards_owner on public.utility_bill_forwards for select to authenticated using (public."current_role"() = 'owner');

-- 9) เริ่มรอบ: คืนเลขรอบ (ใช้ครั้งเดียว อายุ 6 นาที) · ปุ่ม = เจ้าของเท่านั้น เว้น 1 นาที ทีละรอบ
create function public.utility_mail_begin(p_source text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_nonce text := encode(extensions.gen_random_bytes(32), 'hex');
  v_last  timestamptz;
  v_id    uuid;
begin
  perform pg_advisory_xact_lock(hashtext('utility_mail_begin'));
  if p_source = 'button' and not exists (select 1 from public.user_profiles p where p.id = p_user and p.role = 'owner') then
    return jsonb_build_object('ok', false, 'code', 'not_owner');
  end if;
  if not exists (select 1 from public.utility_mail_config c where c.script_url is not null) then
    return jsonb_build_object('ok', false, 'code', 'no_script');
  end if;
  -- รอบที่ค้างเกิน 6 นาทีถือว่าล้ม · แถวที่จองส่งไว้แต่ไม่ได้ยืนยัน = ไม่แน่ใจ ห้ามส่งซ้ำเอง
  update public.utility_mail_runs set status = 'failed', finished_at = now(), error = 'timeout'
    where status = 'running' and started_at < now() - interval '6 minutes';
  update public.utility_bill_forwards f set status = 'unsure'
    where f.status = 'sending' and not exists (select 1 from public.utility_mail_runs r where r.id = f.run_id and r.status = 'running');
  if exists (select 1 from public.utility_mail_runs r where r.status = 'running') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;
  select max(started_at) into v_last from public.utility_mail_runs where status = 'done';
  if p_source = 'button' and v_last > now() - interval '1 minute' then
    return jsonb_build_object('ok', false, 'code', 'wait', 'seconds', ceil(extract(epoch from v_last + interval '1 minute' - now())));
  end if;
  insert into public.utility_mail_runs (nonce_hash, source, started_by)
    values (encode(extensions.digest(v_nonce, 'sha256'), 'hex'), p_source, p_user) returning id into v_id;
  return jsonb_build_object('ok', true, 'run_id', v_id, 'nonce', v_nonce);
end $fn$;

create function public.utility_mail_run_of(p_nonce text) returns uuid
language sql stable security definer set search_path = '' as $fn$
  select r.id from public.utility_mail_runs r
  where r.nonce_hash = encode(extensions.digest(p_nonce, 'sha256'), 'hex')
    and r.status = 'running' and r.started_at > now() - interval '6 minutes';
$fn$;

-- เรียกสคริปต์ได้ครั้งเดียวต่อรอบ
create function public.utility_mail_kick(p_nonce text) returns text
language plpgsql security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce);
begin
  update public.utility_mail_runs set kicked_at = now() where id = v_run and kicked_at is null;
  if not found then return null; end if;
  return (select script_url from public.utility_mail_config where id = 1);
end $fn$;

-- 10) สคริปต์ถามว่าต้องหาเมลตั้งแต่เมื่อไร แล้วส่ง id ที่เจอมาถามว่าใบไหนยังไม่ได้อ่าน
create function public.utility_mail_plan(p_nonce text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce); v_since timestamptz;
begin
  if v_run is null then return null; end if;
  -- ย้อนจากรอบสำเร็จล่าสุดอีก 3 วัน (กันเมลมาช้า) แต่ไม่เกิน 45 วัน
  select greatest(coalesce(max(started_at) - interval '3 days', now() - interval '45 days'), now() - interval '45 days')
    into v_since from public.utility_mail_runs where status = 'done';
  return jsonb_build_object('since', floor(extract(epoch from v_since)));
end $fn$;

create function public.utility_mail_want(p_nonce text, p_ids text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if public.utility_mail_run_of(p_nonce) is null then return null; end if;
  return coalesce((select jsonb_agg(id) from (
    select x.id from unnest(p_ids) with ordinality x(id, n)
      where not exists (select 1 from public.utility_mails m where m.id = x.id) and length(x.id) between 8 and 40
    union select f.mail_id from public.utility_bill_forwards f where f.status = 'queued'
    limit 15) t), '[]'::jsonb);
end $fn$;

-- 11) บันทึกผลอ่านเมล 1 ฉบับ + จองแถวส่งต่อ → คืนรายชื่อที่สคริปต์ต้องส่ง
-- p: { id, receivedAt, utility, kind: bill|receipt|other, outcome: ok|unclear|untrusted|ignored, account, invoice, year, month, amount, due,
--      note, lines: [{ invoice, readDate, amount, lateFee }], paidDate }
create function public.utility_mail_apply(p_nonce text, p jsonb) returns jsonb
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
  v_send  jsonb;
begin
  if v_run is null then return null; end if;
  perform 1 from public.utility_mail_runs where id = v_run for update;

  insert into public.utility_mails (id, run_id, received_at, kind, outcome, invoice_no, note)
    values (v_id, v_run, v_at, v_kind, v_out, p ->> 'invoice', v_note) on conflict (id) do nothing;
  v_new := found;

  if v_new then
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
        -- หาบิลจากเลขที่ใบแจ้งก่อน ไม่เจอค่อยใช้เดือนที่จดเลขกับยอดที่ตรงกันพอดี
        select b.* into v_b from public.utility_mails x join public.utility_bills b
            on b.meter_id = x.meter_id and b.period_year = x.period_year and b.period_month = x.period_month
          where x.kind = 'bill' and x.outcome = 'ok' and x.invoice_no = v_line ->> 'invoice' and x.meter_id = v_m.id
            and b.amount = (v_line ->> 'amount')::numeric limit 1;
        if v_b.id is null then
          select b.* into v_b from public.utility_bills b where b.meter_id = v_m.id
            and b.period_year = extract(year from (v_line ->> 'readDate')::date) and b.period_month = extract(month from (v_line ->> 'readDate')::date)
            and b.amount = (v_line ->> 'amount')::numeric;
        end if;
        if v_b.id is null then
          v_res := 'unclear';
          update public.utility_mails set outcome = 'unclear', note = 'ใบเสร็จไม่ตรงกับบิลใบไหน' where id = v_id;
        else
          update public.utility_bills b set status = 'paid', paid_date = (p ->> 'paidDate')::date, late_fee = nullif((v_line ->> 'lateFee')::numeric, 0),
              checked_at = v_at, checked_source = 'mail', checked_by = null, undo = null, updated_at = now()
            where b.id = v_b.id and not (b.status = 'paid' and b.checked_source = 'mail');
          v_res := case when found then 'paid' else 'same' end;
        end if;
        v_items := v_items || jsonb_build_object('type', v_res, 'mail', 'receipt', 'site', v_m.site, 'kind', v_m.kind, 'label', v_m.label,
          'year', v_b.period_year, 'month', v_b.period_month, 'amount', (v_line ->> 'amount')::numeric, 'paid', p ->> 'paidDate');
      end loop;
    end if;

    -- ส่งต่อเฉพาะ "บิล" ที่มาจากผู้ส่งจริงและรู้ว่าเป็นมิเตอร์ไหน (อ่านยอดไม่ออกก็ยังส่ง PDF ได้)
    if v_kind = 'bill' and v_m.id is not null and v_out in ('ok', 'unclear') then
      insert into public.utility_bill_forwards (mail_id, recipient_id, meter_id, run_id, site, name, email, status)
        select v_id, r.id, v_m.id, v_run, v_m.site, r.name, r.email, 'sending'
        from public.utility_bill_recipients r join public.utility_mail_config c on c.id = 1 and c.forward_on and v_at > c.forward_since
        where r.site = v_m.site and r.active and v_at > r.since
        on conflict (mail_id, email) do nothing;
    end if;
    update public.utility_mail_runs set items = items || v_items where id = v_run;
  end if;

  -- เจ้าของกดส่งใหม่: ส่งเฉพาะเมื่อผู้รับคนนั้นยังเปิดอยู่และอีเมลเดิม
  if not v_new then
    update public.utility_bill_forwards f set status = 'sending', run_id = v_run, error = null
      where f.mail_id = v_id and f.status = 'queued'
        and exists (select 1 from public.utility_bill_recipients r where r.id = f.recipient_id and r.active and r.email = f.email)
        and exists (select 1 from public.utility_mail_config c where c.id = 1 and c.forward_on);
    update public.utility_bill_forwards f set status = 'failed', error = 'ผู้รับถูกปิดหรือเปลี่ยนแล้ว' where f.mail_id = v_id and f.status = 'queued';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('fid', f.id, 'to', f.email, 'site', f.site, 'kind', m.kind, 'label', m.label,
      'year', x.period_year, 'month', x.period_month, 'amount', b.amount, 'due', b.due_date)), '[]'::jsonb) into v_send
    from public.utility_bill_forwards f join public.utility_mails x on x.id = f.mail_id left join public.utility_meters m on m.id = f.meter_id
      left join public.utility_bills b on b.meter_id = x.meter_id and b.period_year = x.period_year and b.period_month = x.period_month
    where f.mail_id = v_id and f.run_id = v_run and f.status = 'sending';
  return jsonb_build_object('send', v_send);
end $fn$;

-- เติมช่องยอดที่ว่าง 1 ช่อง และเอาออกจากรายการที่ขาด · คืน true เมื่อเติมจริง
create function public.utility_mail_fill(p_form uuid, p_key text, p_year integer, p_month integer, p_amount numeric) returns boolean
language plpgsql security definer set search_path = '' as $fn$
begin
  if not exists (select 1 from public.data_forms f, jsonb_array_elements(f.fields #> '{0,rows}') r
                 where f.id = p_form and f.active and f.key like 'utility\_bills%' and r ->> 'key' = p_key) then return false; end if;
  insert into public.data_form_submissions (form_id, period_year, period_month, answers, status, missing)
    values (p_form, p_year, p_month, '{"ledger":{}}'::jsonb, 'draft', '[]'::jsonb) on conflict (form_id, period_year, period_month) do nothing;
  update public.data_form_submissions s
    set answers = jsonb_set(case when s.answers ? 'ledger' then s.answers else s.answers || '{"ledger":{}}'::jsonb end, array['ledger', p_key],
          coalesce(s.answers #> array['ledger', p_key], '{}'::jsonb) || jsonb_build_object('amount', to_char(p_amount, 'FM9999999990.00')), true),
        missing = (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from jsonb_array_elements(coalesce(s.missing, '[]'::jsonb)) with ordinality t(x, o)
          where x #>> '{}' <> (select concat_ws(' ', r ->> 'group', r ->> 'label', nullif(r ->> 'sub', '')) || ' · ยอดสุทธิ'
            from public.data_forms f, jsonb_array_elements(f.fields #> '{0,rows}') r where f.id = s.form_id and r ->> 'key' = p_key)),
        updated_at = now()
    where s.form_id = p_form and s.period_year = p_year and s.period_month = p_month
      and coalesce(s.answers #>> array['ledger', p_key, 'amount'], '') = '';
  return found;
end $fn$;

-- 12) สคริปต์รายงานผลการส่งแต่ละฉบับ และจบรอบ
create function public.utility_mail_sent(p_nonce text, p_fid uuid, p_ok boolean, p_error text default null) returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce);
begin
  update public.utility_bill_forwards f set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then now() end, error = left(p_error, 200)
    where f.id = p_fid and f.run_id = v_run and f.status = 'sending';
  return found;
end $fn$;

create function public.utility_mail_finish(p_nonce text, p_error text default null) returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce);
begin
  if v_run is null then return false; end if;
  update public.utility_mail_runs set status = case when p_error is null then 'done' else 'failed' end, error = left(p_error, 200), finished_at = now() where id = v_run;
  update public.utility_bill_forwards set status = 'unsure' where run_id = v_run and status = 'sending';
  return true;
end $fn$;

-- 13) เจ้าของกดส่งใหม่ (เฉพาะที่ส่งไม่สำเร็จหรือไม่แน่ใจ) → ไปกับรอบเช็กถัดไป
create function public.utility_forward_resend(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $fn$
begin
  if public."current_role"() is distinct from 'owner' then raise exception 'เฉพาะเจ้าของ' using errcode = '42501'; end if;
  update public.utility_bill_forwards set status = 'queued', error = null where id = p_id and status in ('failed', 'unsure');
  return found;
end $fn$;

-- 14) รอบอัตโนมัติ: pg_cron เรียกทุกวัน 10:20 น. (หลังงานเช็กเมลเดิม 10:00 น.) · ยังไม่ใส่ลิงก์สคริปต์ = ไม่ทำอะไร
create function public.utility_mail_daily() returns void
language plpgsql security definer set search_path = '' as $fn$
declare v jsonb := public.utility_mail_begin('daily');
begin
  if not (v ->> 'ok')::boolean then return; end if;
  perform net.http_post(url := 'https://okvkwvfrfyujngjqtcqw.supabase.co/functions/v1/check-utility-mail',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := jsonb_build_object('action', 'kick', 'n', v ->> 'nonce'));
end $fn$;

revoke all on function public.utility_mail_touch(), public.utility_mail_begin(text, uuid), public.utility_mail_run_of(text), public.utility_mail_kick(text),
  public.utility_mail_plan(text), public.utility_mail_want(text, text[]), public.utility_mail_apply(text, jsonb),
  public.utility_mail_fill(uuid, text, integer, integer, numeric), public.utility_mail_sent(text, uuid, boolean, text),
  public.utility_mail_finish(text, text), public.utility_forward_resend(uuid), public.utility_mail_daily() from public, anon, authenticated;
grant execute on function public.utility_mail_begin(text, uuid), public.utility_mail_kick(text), public.utility_mail_plan(text), public.utility_mail_want(text, text[]),
  public.utility_mail_apply(text, jsonb), public.utility_mail_sent(text, uuid, boolean, text), public.utility_mail_finish(text, text) to service_role;
grant execute on function public.utility_forward_resend(uuid) to authenticated;

select cron.schedule('utility-mail-daily', '20 3 * * *', 'select public.utility_mail_daily()');  -- 03:20 UTC = 10:20 น. ไทย

commit;
