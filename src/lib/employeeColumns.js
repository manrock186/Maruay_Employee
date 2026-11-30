// ข้อมูลพนักงาน "ไม่มีรูป" — ใช้ตอนเปิดแอป / ดึงใหม่ตอนกลับมาที่แท็บ / คิดแจ้งเตือน
// รูป (photo) เป็น base64 ในตาราง ~15-60 KB ต่อคน = 99% ของขนาดตาราง employees (37 คน ≈ 1.2 MB)
// → โหลดข้อมูลหลักก่อนให้หน้าขึ้นเร็ว แล้วค่อยเติมรูปตามหลัง (fillMissing)
//
// ⚠ เพิ่มคอลัมน์ใหม่ใน employees → เพิ่มชื่อที่นี่ด้วย
// ถ้าลืม: ตอนเปิดแอปคอลัมน์นั้นจะมาช้ากว่าคอลัมน์อื่นนิดหน่อย (มากับรอบโหลดรูป select('*')) — ไม่หาย แต่ช้า
export const EMPLOYEE_LITE_COLUMNS = [
  'id', 'business_id', 'zone_id', 'position_id', 'manager_id', 'name', 'phone', 'email', 'address',
  'start_date', 'birth_date', 'national_id', 'emergency_contact', 'notes', 'created_at', 'nickname', 'nationality',
  'has_work_permit', 'work_permit_expiry', 'has_passport', 'work_permit_docs', 'passport_docs', 'employee_number',
  'additional_business_ids', 'base_salary', 'holiday_quota', 'has_social_security', 'room_fee', 'status',
  'resigned_date', 'resign_reason', 'resign_note', 'passport_expiry', 'id_card_expiry', 'application_docs',
  'on_probation', 'probation_salary', 'probation_months', 'salary_split', 'commission_pct', 'business_positions',
  'holiday_scheme', 'holiday_weekdays', 'holiday_include_public',
].join(',');

// เติม "เฉพาะ field ที่แถวปัจจุบันยังไม่มี" จากแถวของแหล่งอื่น (ส่วนใหญ่คือ photo)
// · field ที่แถวปัจจุบันมีอยู่แล้วชนะเสมอ → ข้อมูลเก่ากว่าไม่ทับสิ่งที่เพิ่งบันทึก/realtime เพิ่งส่งมา
// · strip (ถ้าให้มา) ถูกเรียกกับส่วนที่จะเติมก่อน → คนที่ไม่มีสิทธิ์เงินเดือนไม่ได้ field เงินกลับมา
// · ไม่มีอะไรต้องเติม = คืนแถวเดิม (ref เดิม) ไม่ทำให้ re-render เปล่าๆ
export function fillMissing(rows, sourceRows, strip) {
  if (!Array.isArray(rows) || !Array.isArray(sourceRows) || !sourceRows.length) return rows;
  const byId = new Map(sourceRows.map((r) => [r.id, r]));
  let changed = false;
  const out = rows.map((r) => {
    const s = byId.get(r.id);
    if (!s) return r;
    let add = null;
    for (const k of Object.keys(s)) if (!(k in r)) (add ||= {})[k] = s[k];
    if (add && strip) strip(add);
    if (!add || !Object.keys(add).length) return r;
    changed = true;
    return { ...add, ...r };
  });
  return changed ? out : rows;
}

// ฟอร์มแก้ไขพนักงาน: ส่ง photo ไปบันทึกเฉพาะตอนผู้ใช้เปลี่ยนรูปจริง (หรือเพิ่มคนใหม่)
// กันเคสเปิดฟอร์มก่อนรูปโหลดเสร็จ → รูปในฟอร์มว่าง → กดบันทึกแล้วรูปเดิมถูกลบ
export function photoPatch(initial, photo) {
  if (initial?.id && (photo || '') === (initial?.photo || '')) return {};
  return { photo };
}
