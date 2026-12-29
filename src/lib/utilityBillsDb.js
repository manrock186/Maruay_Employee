import { supabase, fromDB } from '../supabase.js';

// ============ สถานะจ่ายบิลน้ำ-ไฟ — อ่าน/เขียน DB ============
// RLS: เจ้าของ = ทั้งหมด · ผู้จัดการธุรกิจ = มิเตอร์ของธุรกิจที่ดูแล · คนกรอกฟอร์ม = มิเตอร์ที่อยู่ในฟอร์มของตัวเอง
// คนทั่วไปเขียนผ่าน RPC set_utility_bill_paid เท่านั้น (แก้ได้แค่สถานะกับวันจ่าย ไม่ใช่ยอดเงิน)
// อ่านไม่ได้ (เช่น ยังไม่ได้สร้างตาราง) = คืน null แล้วหน้าจอซ่อนส่วนนี้ — ส่วนอื่นของหน้าใช้งานได้ปกติ

const readAll = async (billQuery) => {
  const [m, b] = await Promise.all([supabase.from('utility_meters').select('*').order('sort_order'), billQuery]);
  const err = m.error || b.error;
  if (err) { console.error('utility bills load error:', err); return null; }
  return { meters: fromDB(m.data || []), bills: fromDB(b.data || []) };
};

const utilityBills = {
  // หน้าภาพรวม: บิลที่ยังไม่จ่ายทุกเดือน + บิลของเดือนปัจจุบัน
  listOpen: (year, month) => readAll(supabase.from('utility_bills').select('*').or(`status.eq.unpaid,and(period_year.eq.${Number(year)},period_month.eq.${Number(month)})`)),
  // หน้าส่งข้อมูล: ทุกบิลของปี (จำกัดมิเตอร์ของฟอร์มที่ฝั่งหน้าจอ)
  listYear: (year) => readAll(supabase.from('utility_bills').select('*').eq('period_year', year)),
  // paid=true กดจ่ายแล้ว · paid=false ยกเลิกที่กดไว้ (คืนสถานะเดิม)
  setPaid: async (meterId, year, month, paid, paidDate = null) => {
    const { error } = await supabase.rpc('set_utility_bill_paid', { p_meter: meterId, p_year: year, p_month: month, p_paid: paid, p_paid_date: paidDate });
    if (error) { alert(`บันทึกสถานะบิลไม่สำเร็จ: ${error.message}`); return false; }
    return true;
  },
};

export { utilityBills };
