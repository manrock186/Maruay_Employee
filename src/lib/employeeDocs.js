// เอกสารแรงงานต่างชาติ (ตาราง employee_documents) — logic ล้วน ไม่แตะ DB/จอ
// 1 แถว = 1 เอกสาร: ชนิด + ไฟล์ + วันเริ่ม + วันหมดอายุ · ชนิดเดียวกันมีได้หลายแถว (เช่น เล่มเก่า/เล่มใหม่)
import { isForeign } from './format.js';

export const DOC_TYPES = [
  { value: 'passport',    label: 'พาสปอร์ต (Passport)',          hint: 'เล่มจากประเทศเดิม',                                      noti: 'passport_expiry', notiTitle: 'พาสปอร์ตใกล้หมดอายุ' },
  { value: 'home_card',   label: 'บัตรแรงงานประเทศต้นทาง',       hint: 'ออกที่ประเทศเดิม (Overseas Worker Identification Card)', noti: 'homecard_expiry', notiTitle: 'บัตรแรงงานประเทศต้นทางใกล้หมดอายุ' },
  { value: 'work_permit', label: 'ใบอนุญาตทำงาน ออกที่ไทย (Work permit)', hint: '',                                               noti: 'permit_expiry',   notiTitle: 'ใบอนุญาตทำงานใกล้หมดอายุ' },
  { value: 'pink_card',   label: 'บัตรสีชมพู (ถ้ามี)',             hint: '',                                                        noti: 'pinkcard_expiry', notiTitle: 'บัตรสีชมพูใกล้หมดอายุ', optional: true },
  { value: 'other',       label: 'อื่นๆ (พิมพ์ชื่อเอง)',           hint: '',                                                        noti: 'otherdoc_expiry', notiTitle: 'เอกสารใกล้หมดอายุ' },
];
// ชนิดที่หน้ารายละเอียดบอกว่า "ยังไม่ได้ใส่" — ไม่รวมบัตรสีชมพู (มีหรือไม่มีก็ได้) และอื่นๆ
export const MAIN_DOC_TYPES = DOC_TYPES.filter((t) => t.value !== 'other' && !t.optional);
const typeOf = (v) => DOC_TYPES.find((t) => t.value === v) || DOC_TYPES[DOC_TYPES.length - 1];
export const docName = (d) => (d.docType === 'other' ? (d.title?.trim() || 'เอกสารอื่น') : typeOf(d.docType).label);

export const newDoc = (docType, id) => ({ id, docType, title: '', files: [], startDate: '', endDate: '' });

// แถวจาก DB → แถวในฟอร์ม (null → '' ให้ช่องกรอกใช้ได้)
export const toFormDoc = (r) => ({ id: r.id, docType: r.docType, title: r.title || '', files: Array.isArray(r.files) ? r.files : [], startDate: r.startDate || '', endDate: r.endDate || '' });

// เรียงตามชนิด แล้วตามลำดับที่เพิ่ม
export const docsOf = (rows, employeeId) => {
  const rank = (d) => DOC_TYPES.findIndex((t) => t.value === d.docType);
  return (rows || []).filter((d) => d.employeeId === employeeId)
    .sort((a, b) => rank(a) - rank(b) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id)));
};

const isBlank = (d) => !d.files.length && !d.startDate && !d.endDate && !d.title.trim();
const same = (a, b) => a.docType === b.docType && a.title.trim() === b.title.trim() && a.startDate === b.startDate && a.endDate === b.endDate
  && a.files.length === b.files.length && a.files.every((f, i) => f === b.files[i]);

// ข้อความเตือนก่อนบันทึก (null = ผ่าน)
export function docsError(initial, docs) {
  const saved = new Set(initial.map((d) => d.id));
  for (const d of docs) {
    if (!saved.has(d.id) && isBlank(d)) continue; // กด + แล้วไม่ได้กรอก = ไม่นับ
    if (d.docType === 'other' && !d.title.trim()) return 'กรุณาพิมพ์ชื่อเอกสารในช่อง "อื่นๆ"';
    if (d.startDate && d.endDate && d.endDate < d.startDate) return `${docName(d)}: วันหมดอยู่ก่อนวันเริ่ม`;
  }
  return null;
}

// เทียบกับของเดิม → เขียนเฉพาะแถวที่เปลี่ยน (คนอื่นแก้แถวอื่นอยู่จะไม่ถูกทับ)
// removedFiles = ไฟล์ที่ไม่เหลืออยู่ในแถวไหนเลย → ลบจาก storage "หลัง" บันทึกสำเร็จเท่านั้น
export function diffDocs(initial, docs) {
  const before = new Map(initial.map((d) => [d.id, d]));
  const kept = docs.filter((d) => before.has(d.id) || !isBlank(d));
  const upserts = kept.filter((d) => !before.has(d.id) || !same(before.get(d.id), d));
  const ids = new Set(kept.map((d) => d.id));
  const deletes = initial.filter((d) => !ids.has(d.id)).map((d) => d.id);
  const left = new Set(kept.flatMap((d) => d.files));
  const removedFiles = [...new Set(initial.flatMap((d) => d.files))].filter((f) => !left.has(f));
  return { upserts, deletes, removedFiles, changed: upserts.length > 0 || deletes.length > 0 };
}

// ---------- วันหมดอายุ ----------
// 'YYYY-MM-DD' → วันที่ตามเวลาเครื่อง (new Date('YYYY-MM-DD') เป็นเที่ยงคืน UTC จำนวนวันจึงเพี้ยนได้)
export const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
export const daysLeft = (s, today = new Date()) => {
  const d = parseDay(s);
  return d ? Math.round((d - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000) : null;
};
const inWarnRange = (s, warnMonths, today) => {
  const cutoff = new Date(today.getFullYear(), today.getMonth() + warnMonths, today.getDate());
  return parseDay(s) <= cutoff;
};
// tone: none | ok | warn | bad
export function expiryStatus(endDate, warnMonths = 2, today = new Date()) {
  const n = daysLeft(endDate, today);
  if (n == null) return { tone: 'none', text: 'ยังไม่ใส่วันหมด' };
  const on = parseDay(endDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  if (n < 0) return { tone: 'bad', text: `หมดอายุแล้ว ${on}` };
  if (n === 0) return { tone: 'bad', text: 'หมดอายุวันนี้' };
  return { tone: inWarnRange(endDate, warnMonths, today) ? 'warn' : 'ok', text: `หมด ${on} · เหลือ ${n} วัน` };
}

// เอกสารที่ใช้เตือน: ชนิดเดียวกันหลายใบ → ดูใบที่หมดช้าที่สุด (ต่อเล่มใหม่แล้วไม่เตือนเล่มเก่า) · "อื่นๆ" แยกตามชื่อ
export function latestDocs(docs) {
  const best = new Map();
  for (const d of docs) {
    if (!d.endDate) continue;
    const key = d.docType === 'other' ? `other:${(d.title || '').trim()}` : d.docType;
    if (!best.has(key) || best.get(key).endDate < d.endDate) best.set(key, d);
  }
  return [...best.values()];
}

// รายการแจ้งเตือน (รูปแบบเดียวกับ syncNotifications) — employees = เฉพาะคนที่ยังทำงานอยู่
export function docAlerts(employees, rows, warnMonths, today = new Date()) {
  const out = [];
  for (const e of employees) {
    if (!isForeign(e.nationality)) continue;
    for (const d of latestDocs((rows || []).filter((r) => r.employeeId === e.id))) {
      if (!inWarnRange(d.endDate, warnMonths, today)) continue;
      const t = typeOf(d.docType);
      const n = daysLeft(d.endDate, today);
      const other = d.docType === 'other';
      out.push({
        dedupeKey: other ? `${t.noti}:${e.id}:${d.id}` : `${t.noti}:${e.id}`,
        businessId: e.businessId, zoneId: e.zoneId, type: t.noti, severity: n < 0 ? 'urgent' : 'warning', title: t.notiTitle,
        body: `${e.nickname || e.name} — ${other ? `${docName(d)} · ` : ''}${n < 0 ? 'หมดอายุแล้ว' : `เหลือ ${n} วัน`}`,
      });
    }
  }
  return out;
}

// แจ้งเตือน 1 รายการ → เอกสารตัวที่เตือน (หน้าภาพรวมใช้คิดวันที่เหลือ ณ ตอนนี้)
export function docOfAlert(noti, rows) {
  const t = DOC_TYPES.find((x) => x.noti === noti.type);
  if (!t) return null;
  const [, empId, docId] = String(noti.dedupeKey || '').split(':');
  if (t.value === 'other') return (rows || []).find((r) => r.id === docId) || null;
  return latestDocs((rows || []).filter((r) => r.employeeId === empId && r.docType === t.value))[0] || null;
}
