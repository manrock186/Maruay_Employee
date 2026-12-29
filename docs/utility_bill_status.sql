-- ============================================================
-- สถานะจ่ายบิลน้ำ-ไฟ (จ่ายแล้ว / ยังไม่จ่าย / เลยกำหนด) สำหรับหน้า "ส่งข้อมูล" และหน้าภาพรวม
-- ตารางใหม่ 2 ตาราง ไม่แตะ data_forms / data_form_submissions / คอมมิชชั่น เลย
-- (ยอดในฟอร์มยังเป็นตัวที่ใช้คิดคอมเหมือนเดิม สถานะอยู่คนละที่กัน)
-- ย้อนกลับ: utility_bill_status_rollback.sql
-- ============================================================
begin;

-- 1) ทะเบียนมิเตอร์: มิเตอร์นี้ของธุรกิจไหน และตรงกับช่องไหนในฟอร์ม
create table public.utility_meters (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('electric', 'water')),
  site        text not null,                 -- ชื่อที่ใช้จัดกลุ่มบนหน้าจอ เช่น บ้านใบไม้ / มารวยมอลล์
  label       text not null default '',      -- ชื่อย่อยของมิเตอร์ เช่น 3/46
  business_id uuid references public.businesses(id) on delete set null,  -- null = ไม่ใช่ธุรกิจในแอป
  form_id     uuid references public.data_forms(id) on delete set null,
  row_key     text,                          -- key ของแถวใน ledger · null = ยังไม่มีช่องในฟอร์ม
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (form_id, row_key)
);

-- 2) บิล 1 ใบ = มิเตอร์ × เดือนบิล (ปี ค.ศ. เหมือนฟอร์ม) · ไม่มีแถว = ยังไม่มีบิลหรือยังไม่มีใครเช็ก
create table public.utility_bills (
  id             uuid primary key default gen_random_uuid(),
  meter_id       uuid not null references public.utility_meters(id) on delete cascade,
  period_year    integer not null check (period_year between 2020 and 2100),
  period_month   integer not null check (period_month between 1 and 12),
  amount         numeric(12,2),
  late_fee       numeric(12,2),
  due_date       date,
  status         text not null check (status in ('unpaid', 'paid')),
  paid_date      date,                        -- จ่ายแล้วแต่ไม่รู้วัน = null ได้
  checked_at     timestamptz not null default now(),   -- รู้สถานะนี้เมื่อไร
  checked_source text not null check (checked_source in ('mea_web', 'mwa_web', 'mail', 'manual')),
  checked_by     uuid,                        -- คนที่กดเอง (manual)
  note           text,
  undo           jsonb,                       -- สถานะก่อนมีคนกด "จ่ายแล้ว" ไว้คืนค่าเมื่อกดยกเลิก · {} = ก่อนหน้านั้นไม่มีแถวนี้
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (meter_id, period_year, period_month),
  constraint utility_bills_paid_check check (status = 'paid' or paid_date is null)
);
create index utility_bills_unpaid_idx on public.utility_bills (due_date) where status = 'unpaid';

-- 3) ใครเห็นมิเตอร์ไหน: เจ้าของ = ทั้งหมด · ผู้จัดการธุรกิจ = ธุรกิจที่ดูแล · คนกรอกฟอร์ม = มิเตอร์ที่อยู่ในฟอร์มตัวเอง
create function public.can_view_utility_meter(m_business uuid, m_form uuid) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select exists (
    select 1 from public.user_profiles p
    where p.id = auth.uid()
      and (p.role = 'owner'
        or (p.role = 'business_manager' and m_business = any (coalesce(p.business_ids, '{}'::uuid[])))
        or exists (select 1 from public.data_forms f
                   where f.id = m_form and f.active and f.assignee_user_id = p.id))
  );
$fn$;
revoke all on function public.can_view_utility_meter(uuid, uuid) from public, anon;
grant execute on function public.can_view_utility_meter(uuid, uuid) to authenticated, service_role;

alter table public.utility_meters enable row level security;
alter table public.utility_bills  enable row level security;
revoke all on public.utility_meters, public.utility_bills from public, anon, authenticated;
grant select, insert, update, delete on public.utility_meters, public.utility_bills to authenticated, service_role;

create policy utility_meters_read on public.utility_meters for select to authenticated
  using (public.can_view_utility_meter(business_id, form_id));
create policy utility_meters_owner on public.utility_meters for all to authenticated
  using (public."current_role"() = 'owner') with check (public."current_role"() = 'owner');
create policy utility_bills_read on public.utility_bills for select to authenticated
  using (exists (select 1 from public.utility_meters m where m.id = meter_id));
create policy utility_bills_owner on public.utility_bills for all to authenticated
  using (public."current_role"() = 'owner') with check (public."current_role"() = 'owner');

-- 4) กด "จ่ายแล้ว" เอง: ทำได้เฉพาะมิเตอร์ที่ตัวเองเห็น · แก้ได้แค่สถานะกับวันจ่าย แก้ยอดเงินไม่ได้
--    p_paid = true  → จ่ายแล้ว (ถ้ามีใบเสร็จ/เว็บยืนยันว่าจ่ายแล้วอยู่ก่อน ไม่ทับ)
--    p_paid = false → ยกเลิกที่กดไว้ คืนสถานะเดิม · ยกเลิกได้เฉพาะรายการที่คนกดเอง · คืนค่า null ถ้าเดิมไม่มีแถว
create function public.set_utility_bill_paid(p_meter uuid, p_year integer, p_month integer, p_paid boolean, p_paid_date date default null)
returns public.utility_bills
language plpgsql security definer set search_path = '' as $fn$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_date  date := coalesce(p_paid_date, v_today);
  v_row   public.utility_bills;
begin
  if not exists (select 1 from public.utility_meters m
                 where m.id = p_meter and public.can_view_utility_meter(m.business_id, m.form_id)) then
    raise exception 'ไม่มีสิทธิ์แก้สถานะบิลนี้' using errcode = '42501';
  end if;
  if p_paid is null then raise exception 'ต้องระบุว่าจ่ายแล้วหรือยกเลิก'; end if;

  if p_paid then
    if v_date > v_today then raise exception 'วันที่จ่ายเป็นวันข้างหน้าไม่ได้'; end if;
    insert into public.utility_bills as b (meter_id, period_year, period_month, status, paid_date, checked_source, checked_by, undo)
    values (p_meter, p_year, p_month, 'paid', v_date, 'manual', auth.uid(), '{}')
    on conflict (meter_id, period_year, period_month) do update
      set undo = case when b.status = 'paid' then b.undo else jsonb_build_object('checked_at', b.checked_at,
                   'checked_source', b.checked_source, 'checked_by', b.checked_by) end,
          status = 'paid', paid_date = v_date, checked_source = 'manual',
          checked_by = auth.uid(), checked_at = now(), updated_at = now()
      where b.status = 'unpaid' or b.checked_source = 'manual';
  else
    select * into v_row from public.utility_bills b
      where b.meter_id = p_meter and b.period_year = p_year and b.period_month = p_month for update;
    if v_row.id is null or v_row.status <> 'paid' then
      return v_row;
    elsif v_row.checked_source <> 'manual' or v_row.undo is null then
      raise exception 'สถานะนี้มาจากใบเสร็จหรือเว็บการไฟฟ้า/ประปา ยกเลิกเองไม่ได้';
    elsif v_row.undo = '{}'::jsonb then
      delete from public.utility_bills where id = v_row.id;
      return null;
    end if;
    update public.utility_bills set status = 'unpaid', paid_date = null,
        checked_at = (v_row.undo ->> 'checked_at')::timestamptz, checked_source = v_row.undo ->> 'checked_source',
        checked_by = (v_row.undo ->> 'checked_by')::uuid, undo = null, updated_at = now()
      where id = v_row.id;
  end if;
  select * into v_row from public.utility_bills b
    where b.meter_id = p_meter and b.period_year = p_year and b.period_month = p_month;
  return v_row;
end $fn$;
revoke all on function public.set_utility_bill_paid(uuid, integer, integer, boolean, date) from public, anon;
grant execute on function public.set_utility_bill_paid(uuid, integer, integer, boolean, date) to authenticated;

-- 5) เก็บประวัติว่าใครแก้อะไรเมื่อไร แบบเดียวกับตารางอื่น
create trigger trg_audit_utility_meters after insert or update or delete on public.utility_meters
  for each row execute function public.log_audit();
create trigger trg_audit_utility_bills after insert or update or delete on public.utility_bills
  for each row execute function public.log_audit();

commit;
