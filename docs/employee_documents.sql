-- ============================================================
-- เอกสารแรงงานต่างชาติ — 1 แถวต่อ 1 เอกสาร (ชนิด + ไฟล์ + วันเริ่ม + วันหมดอายุ)
-- ลำดับ: รันไฟล์นี้ก่อน → ตรวจด้วย docs/employee_documents_verify.sql → ค่อยขึ้นโค้ดหน้าใหม่
-- ไม่ลบและไม่แก้ข้อมูลเดิมใน employees · ไม่แตะไฟล์ใน storage (เปิดดู/ลบไฟล์ = เจ้าของเท่านั้น ตาม policy เดิม)
-- ย้อนกลับ: docs/employee_documents_rollback.sql
-- ============================================================
begin;

-- 1) ตารางใหม่
create table public.employee_documents (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  doc_type    text not null check (doc_type in ('passport', 'home_card', 'work_permit', 'pink_card', 'other')),
  title       text,                             -- ชื่อที่พิมพ์เอง ใช้เฉพาะ doc_type = 'other'
  files       text[] not null default '{}',     -- path ใน bucket employee-docs
  start_date  date,
  end_date    date,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint employee_documents_title_check check (doc_type <> 'other' or coalesce(btrim(title), '') <> ''),
  constraint employee_documents_dates_check check (start_date is null or end_date is null or end_date >= start_date)
);
create index employee_documents_employee_idx on public.employee_documents (employee_id);

-- 2) สิทธิ์: เห็นเอกสารของ "พนักงานที่ตัวเองเห็นอยู่แล้ว" เท่านั้น (subquery ผ่าน RLS ของ employees)
alter table public.employee_documents enable row level security;
revoke all on public.employee_documents from public, anon, authenticated;
grant select, insert, update, delete on public.employee_documents to authenticated;
grant select, insert, update, delete on public.employee_documents to service_role;

create policy employee_documents_read on public.employee_documents for select to authenticated
  using (exists (select 1 from public.employees e where e.id = employee_id));
create policy employee_documents_insert on public.employee_documents for insert to authenticated
  with check (public."current_role"() in ('owner', 'business_manager', 'zone_manager')
    and exists (select 1 from public.employees e where e.id = employee_id));
create policy employee_documents_update on public.employee_documents for update to authenticated
  using (public."current_role"() in ('owner', 'business_manager', 'zone_manager')
    and exists (select 1 from public.employees e where e.id = employee_id))
  with check (public."current_role"() in ('owner', 'business_manager', 'zone_manager')
    and exists (select 1 from public.employees e where e.id = employee_id));
-- ลบแถว: เจ้าของ หรือคนที่เพิ่มแถวนั้นเอง
create policy employee_documents_delete on public.employee_documents for delete to authenticated
  using ((public."current_role"() = 'owner'
      or (created_by = auth.uid() and public."current_role"() in ('business_manager', 'zone_manager')))
    and exists (select 1 from public.employees e where e.id = employee_id));

-- 3) คัดลอกของเดิมมาเป็นแถว (ก่อนสร้าง trigger ข้อ 4 → employees ไม่ถูกแก้)
insert into public.employee_documents (employee_id, doc_type, files, end_date, created_by)
select id, 'passport', coalesce(passport_docs, '{}'), passport_expiry, null
from public.employees
where has_passport is true or passport_expiry is not null or cardinality(coalesce(passport_docs, '{}')) > 0;

insert into public.employee_documents (employee_id, doc_type, files, end_date, created_by)
select id, 'work_permit', coalesce(work_permit_docs, '{}'), work_permit_expiry, null
from public.employees
where has_work_permit is true or work_permit_expiry is not null or cardinality(coalesce(work_permit_docs, '{}')) > 0;

-- 4) หลังจากนี้ แก้แถวพาสปอร์ต/ใบอนุญาตทำงาน → เขียนกลับช่องเดิมใน employees ให้ตรงกันเสมอ
--    (ระบบอื่นที่อ่านช่องเดิมยังได้ค่าล่าสุด และถอยกลับไปใช้หน้าเดิมได้) · หลายใบ = ใช้วันหมดที่ไกลที่สุด
create function public.sync_employee_document_columns() returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare
  v_emp   uuid := coalesce(new.employee_id, old.employee_id);
  v_types text[] := array[old.doc_type, new.doc_type];
  v_has   boolean;
  v_end   date;
  v_files text[];
begin
  if 'passport' = any (v_types) then
    select nullif(count(*) > 0, false), max(d.end_date) into v_has, v_end
      from public.employee_documents d where d.employee_id = v_emp and d.doc_type = 'passport';
    select coalesce(array_agg(u.f order by d.created_at, d.id, u.n), '{}') into v_files
      from public.employee_documents d cross join lateral unnest(d.files) with ordinality u(f, n)
      where d.employee_id = v_emp and d.doc_type = 'passport';
    update public.employees e set has_passport = v_has, passport_expiry = v_end, passport_docs = v_files
      where e.id = v_emp
        and (e.has_passport, e.passport_expiry, coalesce(e.passport_docs, '{}')) is distinct from (v_has, v_end, v_files);
  end if;
  if 'work_permit' = any (v_types) then
    select nullif(count(*) > 0, false), max(d.end_date) into v_has, v_end
      from public.employee_documents d where d.employee_id = v_emp and d.doc_type = 'work_permit';
    select coalesce(array_agg(u.f order by d.created_at, d.id, u.n), '{}') into v_files
      from public.employee_documents d cross join lateral unnest(d.files) with ordinality u(f, n)
      where d.employee_id = v_emp and d.doc_type = 'work_permit';
    update public.employees e set has_work_permit = v_has, work_permit_expiry = v_end, work_permit_docs = v_files
      where e.id = v_emp
        and (e.has_work_permit, e.work_permit_expiry, coalesce(e.work_permit_docs, '{}')) is distinct from (v_has, v_end, v_files);
  end if;
  return null;
end $fn$;
revoke all on function public.sync_employee_document_columns() from public, anon, authenticated;

create trigger trg_sync_employee_document_columns
  after insert or update or delete on public.employee_documents
  for each row execute function public.sync_employee_document_columns();

-- 5) บันทึกประวัติการแก้ไข แบบเดียวกับตารางอื่น
create trigger trg_audit_employee_documents
  after insert or update or delete on public.employee_documents
  for each row execute function public.log_audit();

commit;
