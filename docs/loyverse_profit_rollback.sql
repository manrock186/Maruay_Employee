-- หยุดดึงกำไรจาก Loyverse อัตโนมัติ (ยอดที่ดึงไว้แล้วไม่ถูกลบ · ปุ่มในหน้าคอมยังใช้ได้)
select cron.unschedule('loyverse-profit-pull');
select cron.unschedule('loyverse-profit-check');
drop function public.loyverse_profit_pull();
drop function public.loyverse_profit_check();
delete from public.integration_secrets where name = 'loyverse_profit';
