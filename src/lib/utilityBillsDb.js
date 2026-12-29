import { supabase, fromDB } from '../supabase.js';

// ============ สถานะจ่ายบิลน้ำ-ไฟ — อ่าน/เขียน DB ============
// RLS: เจ้าของ = ทั้งหมด · ผู้จัดการธุรกิจ = มิเตอร์ของธุรกิจที่ดูแล · คนกรอกฟอร์ม = มิเตอร์ที่อยู่ในฟอร์มของตัวเอง
// คนทั่วไปเขียนผ่าน RPC set_utility_bill_paid เท่านั้น (แก้ได้แค่สถานะกับวันจ่าย ไม่ใช่ยอดเงิน)
// อ่านไม่ได้ (เช่น ยังไม่ได้สร้างตาราง) = คืน null แล้วหน้าจอซ่อนส่วนนี้ — ส่วนอื่นของหน้าใช้งานได้ปกติ

const FILE_COLS = 'id, meter_id, kind, period_year, period_month, received_at, path';
const pack = (m, b, f) => {
  const err = m.error || b.error;
  if (err) { console.error('utility bills load error:', err); return null; }
  if (f.error) console.error('utility files load error:', f.error); // ไม่มีตารางไฟล์ = แค่ไม่มีปุ่มโหลด
  return { meters: fromDB(m.data || []), bills: fromDB(b.data || []), files: f.error ? null : fromDB(f.data || []) };
};

const readAll = async (billQuery, fileQuery) => pack(...await Promise.all([supabase.from('utility_meters').select('*').order('sort_order'), billQuery, fileQuery]));
// อ่านทั้งตารางทีละ 1000 แถว (เพดานต่อครั้งของ Supabase)
const readPages = async (query, size = 1000) => {
  const rows = [];
  for (;;) {
    const { data, error } = await query().order('id').range(rows.length, rows.length + size - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < size) return { data: rows, error: null };
  }
};

const recentFiles = () => supabase.from('utility_bill_files').select(FILE_COLS).order('received_at', { ascending: false }).limit(1000);

const utilityBills = {
  // หน้าภาพรวม: บิลที่ยังไม่จ่ายทุกเดือน + บิลของเดือนปัจจุบัน
  listOpen: (year, month) => readAll(supabase.from('utility_bills').select('*').or(`status.eq.unpaid,and(period_year.eq.${Number(year)},period_month.eq.${Number(month)})`), recentFiles()),
  // หน้า "บิลน้ำไฟ": ทุกบิลทุกปีที่เห็นได้
  listAll: async () => {
    const [m, b, f] = await Promise.all([
      supabase.from('utility_meters').select('*').order('sort_order'),
      readPages(() => supabase.from('utility_bills').select('*')),
      readPages(() => supabase.from('utility_bill_files').select(FILE_COLS)),
    ]);
    return pack(m, b, f);
  },
  // หน้าส่งข้อมูล: ทุกบิลของปี (จำกัดมิเตอร์ของฟอร์มที่ฝั่งหน้าจอ)
  listYear: (year) => readAll(supabase.from('utility_bills').select('*').eq('period_year', year), recentFiles()),
  // โหลดไฟล์ PDF: ลิงก์ชั่วคราว 60 วินาที · ใครโหลดอะไรได้ ฐานข้อมูลตรวจซ้ำตอนขอลิงก์
  download: async (path, name) => {
    const { data, error } = await supabase.storage.from('utility-bills').createSignedUrl(path, 60, { download: name });
    if (error || !data?.signedUrl) { console.error('utility file error:', error); alert('โหลดไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
    const a = document.createElement('a');
    a.href = data.signedUrl; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    return true;
  },
  // paid=true กดจ่ายแล้ว · paid=false ยกเลิกที่กดไว้ (คืนสถานะเดิม)
  setPaid: async (meterId, year, month, paid, paidDate = null) => {
    const { error } = await supabase.rpc('set_utility_bill_paid', { p_meter: meterId, p_year: year, p_month: month, p_paid: paid, p_paid_date: paidDate });
    if (error) { alert(`บันทึกสถานะบิลไม่สำเร็จ: ${error.message}`); return false; }
    return true;
  },
};

export { utilityBills };
