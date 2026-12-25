-- ย้อนกลับ docs/employee_documents.sql — ถอยโค้ดหน้าเดิมขึ้นก่อน แล้วค่อยรัน
-- ช่องเดิมใน employees (พาสปอร์ต/ใบอนุญาตทำงาน) ยังอยู่ครบและเป็นค่าล่าสุด · ไฟล์ใน storage ไม่ถูกแตะ
-- ที่จะหายไป: วันเริ่ม + เอกสารชนิด บัตรแรงงานประเทศต้นทาง/บัตรสีชมพู/อื่นๆ ที่กรอกหลังขึ้นหน้าใหม่
begin;
drop table if exists public.employee_documents;
drop function if exists public.sync_employee_document_columns();
commit;
