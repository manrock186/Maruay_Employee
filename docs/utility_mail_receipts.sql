-- ============================================================
-- ส่งต่อใบเสร็จค่าน้ำ-ไฟ ให้ผู้รับที่เปิด "รับใบเสร็จด้วย" · ต้องมี utility_mail.sql ก่อน
-- เพิ่ม 2 คอลัมน์ใน utility_bill_recipients (ผู้รับเดิมทุกคน = ไม่รับใบเสร็จ) และแก้ 2 ฟังก์ชัน · ไม่แตะบิล ยอด หรือตารางอื่น
-- กติกาเดียวกับบิล: ผู้ส่งต้องผ่านการยืนยันของ Gmail · เฉพาะเมลที่เข้าหลังเปิด · 1 ฉบับต่อผู้รับ 1 คนครั้งเดียว · รู้มิเตอร์แต่จับคู่บิลไม่ได้ก็ยังส่ง
-- ย้อนกลับ: utility_mail_receipts_rollback.sql
-- ============================================================
begin;

alter table public.utility_bill_recipients
  add column receipts       boolean not null default false,  -- รับใบเสร็จด้วย
  add column receipts_since timestamptz;                     -- ส่งเฉพาะใบเสร็จที่เข้าเมลหลังเวลานี้ (ฐานข้อมูลตั้งเอง)

-- 1) เวลาเริ่มส่งใบเสร็จตั้งโดยฐานข้อมูล ไม่ใช่หน้าเว็บ (เพิ่ม 3 บรรทัด)
create or replace function public.utility_mail_touch() returns trigger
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
    -- ใบเสร็จ: ส่งเฉพาะที่เข้าเมลหลังเปิดรับใบเสร็จ
    if tg_op = 'UPDATE' and old.receipts and new.receipts then new.receipts_since := old.receipts_since;
    else new.receipts_since := case when new.receipts then now() end; end if;
  end if;
  return new;
end $fn$;

-- 2) บันทึกผลอ่านเมล + จองแถวส่งต่อ (เพิ่มใบเสร็จ)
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

commit;
