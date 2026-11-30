-- form_reminders_v3 — งวดที่ต้องส่งตั้งได้ต่อฟอร์ม (เดือนนี้ / เดือนก่อน) + กำหนดส่งวันสุดท้ายของเดือนได้ + เริ่มเตือนวันที่ X
-- ทำไม: เจ้าของทำเงินเดือนวันสุดท้ายของเดือน (หลังยอดขายบ่ายวันสุดท้ายจบ) และใช้ข้อมูลของ "เดือนนั้น"
--       ระบบเดิมตั้งตายตัว: งวด = เดือนก่อน, ส่งภายในวันที่ 5 ของเดือนถัดไป → เตือนช้ากว่าวันทำเงินเดือน
-- ค่าตั้งต้นของคอลัมน์ใหม่ = พฤติกรรมเดิม (เดือนก่อน / เริ่มเตือนวันที่ 1)

alter table public.data_forms add column if not exists period_offset int not null default -1;  -- 0 = ข้อมูลเดือนนี้ (ส่งในเดือนเดียวกัน) · -1 = ข้อมูลเดือนก่อน (ส่งต้นเดือนถัดไป)
alter table public.data_forms add column if not exists remind_from_day int;                     -- เริ่มเตือนวันที่ (null = 1)
-- due_day: 1-31 · เกินจำนวนวันของเดือน = วันสุดท้ายของเดือน (31 = "วันสุดท้ายของเดือน" เสมอ)
alter table public.data_forms drop constraint if exists data_forms_due_day_check, add constraint data_forms_due_day_check check (due_day between 1 and 31);

create or replace function public.run_form_reminders(p_today date default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Bangkok')::date);
  v_month_start date := date_trunc('month', v_today)::date;
  v_last int := extract(day from (date_trunc('month', v_today) + interval '1 month - 1 day'))::int;
  v_dom int := extract(day from v_today)::int;
  v_labels text[] := array['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  f record;
  s record;
  v_p date; v_py int; v_pm int; v_pk text; v_label text;
  v_due date; v_from int; v_late int; v_missing int; v_list text;
  v_sent int := 0;
begin
  -- เตือนของงวดที่ไม่ใช่ "งวดที่ต้องส่งตอนนี้" ของฟอร์มนั้น / ฟอร์มปิดใช้-ปิดเตือน / ผู้กรอกถูกเปลี่ยน → จบ (ซ่อนจากกระดิ่ง)
  update public.notifications n set resolved_at = now()
  where n.resolved_at is null and n.type in ('form_reminder', 'form_overdue', 'form_missing')
    and not exists (
      select 1 from public.data_forms d
      where d.id::text = split_part(n.dedupe_key, ':', 2) and d.active is not false and d.remind and d.assignee_user_id is not null
        and (n.user_id is null or n.user_id = d.assignee_user_id)
        and split_part(n.dedupe_key, ':', 3) = to_char(v_month_start + make_interval(months => coalesce(d.period_offset, -1)), 'YYYY-MM')
    );

  for f in select * from public.data_forms where active is not false and remind and assignee_user_id is not null loop
    v_p := (v_month_start + make_interval(months => coalesce(f.period_offset, -1)))::date;
    v_py := extract(year from v_p)::int;
    v_pm := extract(month from v_p)::int;
    v_pk := to_char(v_p, 'YYYY-MM');
    v_label := v_labels[v_pm] || ' ' || right((v_py + 543)::text, 2);
    v_due := v_month_start + (least(greatest(coalesce(f.due_day, 5), 1), v_last) - 1);
    v_from := least(greatest(coalesce(f.remind_from_day, 1), 1), extract(day from v_due)::int);
    v_late := v_today - v_due;
    select * into s from public.data_form_submissions where form_id = f.id and period_year = v_py and period_month = v_pm;
    v_missing := coalesce(jsonb_array_length(s.missing), 0);

    if s.id is null or s.status is distinct from 'submitted' then
      -- ผู้กรอก: วันเริ่มเตือน · 2 วันก่อนครบกำหนด จนถึงวันครบกำหนด (ทุกวัน) · หลังเลยกำหนดทุก 2 วัน
      if v_dom >= v_from and (v_dom = v_from or v_late >= -2 and (v_late <= 0 or v_late % 2 = 0)) then
        update public.notifications set resolved_at = now()
        where type = 'form_reminder' and resolved_at is null and dedupe_key like 'form_remind:' || f.id || ':' || v_pk || ':%'
          and dedupe_key <> 'form_remind:' || f.id || ':' || v_pk || ':' || v_today;
        insert into public.notifications (dedupe_key, user_id, type, severity, title, body)
        values ('form_remind:' || f.id || ':' || v_pk || ':' || v_today, f.assignee_user_id, 'form_reminder',
          case when v_late >= 0 then 'urgent' when v_late = -1 then 'warning' else 'info' end,
          case when v_late > 0 then 'เลยกำหนดส่งข้อมูลมา ' || v_late || ' วัน'
               when v_late = 0 then 'วันนี้ครบกำหนดส่งข้อมูล'
               when v_late = -1 then 'พรุ่งนี้ครบกำหนดส่งข้อมูล'
               else 'ถึงเวลาส่งข้อมูลประจำเดือน' end,
          f.name || ' งวด ' || v_label || ' — ส่งภายใน ' || to_char(v_due, 'DD/MM') || case when s.id is not null then ' (บันทึกร่างไว้แล้ว ยังไม่กดส่ง)' else '' end)
        on conflict (dedupe_key) do nothing;
        v_sent := v_sent + 1;
      end if;
      -- เจ้าของ: ตั้งแต่วันก่อนครบกำหนด (ยังมีเวลาตามก่อนทำเงินเดือน) แล้วทุกวันที่ผู้กรอกโดนเตือน
      if v_late >= -1 and (v_late <= 0 or v_late % 2 = 0) then
        update public.notifications set resolved_at = now()
        where type = 'form_overdue' and resolved_at is null and dedupe_key like 'form_overdue:' || f.id || ':' || v_pk || ':%'
          and dedupe_key <> 'form_overdue:' || f.id || ':' || v_pk || ':' || v_today;
        insert into public.notifications (dedupe_key, type, severity, title, body)
        values ('form_overdue:' || f.id || ':' || v_pk || ':' || v_today, 'form_overdue', case when v_late >= 0 then 'urgent' else 'warning' end,
          'ผู้จัดการยังไม่ส่งข้อมูล',
          f.name || ' งวด ' || v_label
            || case when v_late = -1 then ' — ครบกำหนดพรุ่งนี้' when v_late = 0 then ' — ครบกำหนดวันนี้' else ' — เลยกำหนด ' || v_late || ' วัน' end
            || case when s.id is not null then ' (มีร่างแต่ยังไม่กดส่ง)' else '' end)
        on conflict (dedupe_key) do nothing;
      end if;
    elsif v_missing > 0 and v_late >= -1 and (v_late <= 0 or (v_late + 1) % 3 = 0) then
      select string_agg(x, ', ') into v_list from (select jsonb_array_elements_text(s.missing) x limit 5) t;
      update public.notifications set resolved_at = now()
      where type = 'form_missing' and resolved_at is null and dedupe_key like 'form_missing:' || f.id || ':' || v_pk || ':%'
        and dedupe_key not like 'form_missing:' || f.id || ':' || v_pk || ':' || v_today || '%';
      insert into public.notifications (dedupe_key, user_id, type, severity, title, body)
      values ('form_missing:' || f.id || ':' || v_pk || ':' || v_today, f.assignee_user_id, 'form_missing', 'warning',
        'ข้อมูลที่ส่งยังไม่ครบ ' || v_missing || ' ช่อง',
        f.name || ' งวด ' || v_label || ' — ' || v_list || case when v_missing > 5 then ' …' else '' end)
      on conflict (dedupe_key) do nothing;
      insert into public.notifications (dedupe_key, type, severity, title, body)
      values ('form_missing:' || f.id || ':' || v_pk || ':' || v_today || ':owner', 'form_missing', 'warning',
        'ข้อมูลจากผู้จัดการยังไม่ครบ',
        f.name || ' งวด ' || v_label || ' — ขาด ' || v_missing || ' ช่อง: ' || v_list || case when v_missing > 5 then ' …' else '' end)
      on conflict (dedupe_key) do nothing;
      v_sent := v_sent + 1;
    end if;
  end loop;
  return jsonb_build_object('today', v_today, 'notified', v_sent);
end;
$function$;
