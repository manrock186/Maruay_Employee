-- ย้อนกลับ utility_bill_files.sql: คืน 4 ฟังก์ชันเดิม แล้วลบตารางกับช่องที่เพิ่ม · ยอดบิล สถานะ ผู้รับ และการส่งต่อไม่หาย
-- ถอดหน้าเว็บกับ edge function รุ่นนี้ก่อน (หน้าเว็บทำงานต่อได้ถ้าไม่มีตาราง แค่ไม่มีปุ่มโหลด)
-- ไฟล์ PDF ในถัง utility-bills ลบด้วย SQL ไม่ได้: ลบถังเองที่ Supabase > Storage · ระหว่างนั้นไม่มีใครเปิดได้เพราะไม่มี policy แล้ว
begin;

drop policy "utility bills read by meter" on storage.objects;

create or replace function public.utility_mail_plan(p_nonce text) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce); v_since timestamptz;
begin
  if v_run is null then return null; end if;
  -- ย้อนจากรอบสำเร็จล่าสุดอีก 3 วัน (กันเมลมาช้า) แต่ไม่เกิน 45 วัน
  select greatest(coalesce(max(started_at) - interval '3 days', now() - interval '45 days'), now() - interval '45 days')
    into v_since from public.utility_mail_runs where status = 'done';
  return jsonb_build_object('since', floor(extract(epoch from v_since)));
end $fn$;

create or replace function public.utility_mail_want(p_nonce text, p_ids text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if public.utility_mail_run_of(p_nonce) is null then return null; end if;
  return coalesce((select jsonb_agg(id) from (
    select x.id from unnest(p_ids) with ordinality x(id, n)
      where not exists (select 1 from public.utility_mails m where m.id = x.id) and length(x.id) between 8 and 40
    union select f.mail_id from public.utility_bill_forwards f where f.status = 'queued'
    limit 15) t), '[]'::jsonb);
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
  return jsonb_build_object('send', v_send);
end $fn$;

create or replace function public.utility_mail_finish(p_nonce text, p_error text default null) returns boolean
language plpgsql security definer set search_path = '' as $fn$
declare v_run uuid := public.utility_mail_run_of(p_nonce);
begin
  if v_run is null then return false; end if;
  update public.utility_mail_runs set status = case when p_error is null then 'done' else 'failed' end, error = left(p_error, 200), finished_at = now() where id = v_run;
  update public.utility_bill_forwards set status = 'unsure' where run_id = v_run and status = 'sending';
  return true;
end $fn$;

drop function public.utility_mail_window(), public.utility_receipt_bill(uuid, jsonb), public.utility_file_saved(text, text);
drop table public.utility_bill_files;
alter table public.utility_mails drop column file_tries, drop column file_run;
alter table public.utility_mail_config drop column files_since;

commit;
