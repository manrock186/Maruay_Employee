-- ตรวจหลังรัน docs/employee_documents.sql (อ่านอย่างเดียว) — ทุกแถวต้องได้ ok = true
with d as (select * from public.employee_documents), e as (select * from public.employees)
select 'พาสปอร์ต: วันหมดและไฟล์ตรงกับของเดิมทุกคน' as "ตรวจ", not exists (
  select 1 from e where (has_passport is true or passport_expiry is not null or cardinality(coalesce(passport_docs, '{}')) > 0)
    and not exists (select 1 from d where d.employee_id = e.id and d.doc_type = 'passport'
      and d.end_date is not distinct from e.passport_expiry and d.files = coalesce(e.passport_docs, '{}'))) as ok
union all
select 'ใบอนุญาตทำงาน: วันหมดและไฟล์ตรงกับของเดิมทุกคน', not exists (
  select 1 from e where (has_work_permit is true or work_permit_expiry is not null or cardinality(coalesce(work_permit_docs, '{}')) > 0)
    and not exists (select 1 from d where d.employee_id = e.id and d.doc_type = 'work_permit'
      and d.end_date is not distinct from e.work_permit_expiry and d.files = coalesce(e.work_permit_docs, '{}')))
union all
select 'จำนวนไฟล์รวมเท่าเดิม', (select coalesce(sum(cardinality(files)), 0) from d where doc_type in ('passport', 'work_permit'))
  = (select coalesce(sum(cardinality(coalesce(passport_docs, '{}')) + cardinality(coalesce(work_permit_docs, '{}'))), 0) from e)
union all
select 'เปิดการจำกัดสิทธิ์แล้ว และมี 4 กฎ', (select relrowsecurity from pg_class where oid = 'public.employee_documents'::regclass)
  and (select count(*) = 4 from pg_policies where schemaname = 'public' and tablename = 'employee_documents')
union all
select 'คนที่ไม่ล็อกอินไม่มีสิทธิ์ใดๆ', not (has_table_privilege('anon', 'public.employee_documents', 'select')
  or has_table_privilege('anon', 'public.employee_documents', 'insert')
  or has_table_privilege('anon', 'public.employee_documents', 'update')
  or has_table_privilege('anon', 'public.employee_documents', 'delete'));
