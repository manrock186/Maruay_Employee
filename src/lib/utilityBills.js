// ============ สถานะจ่ายบิลน้ำ-ไฟ (utility_meters / utility_bills) — logic ล้วน ============
// ยอดที่ใช้คิดคอมยังอยู่ใน data_form_submissions เหมือนเดิม · สถานะจ่ายอยู่คนละตาราง จึงไม่กระทบคอม/ช่องที่ขาด/ความคืบหน้า
// 1 แถวของ utility_bills = มิเตอร์ × เดือนบิล (ค.ศ.) · ไม่มีแถว = ยังไม่มีบิล หรือยังไม่มีใครเช็ก
//
// กติกาสถานะ (ห้ามเดาว่า "ค้าง" ถ้าไม่มีใครเช็กหลังวันครบกำหนด):
//   paid  จ่ายแล้ว
//   over  เลยกำหนด      = เลยวันครบกำหนด และเช็ก "หลัง" วันครบกำหนดแล้วยังไม่จ่าย
//   check รอเช็ก         = เลยวันครบกำหนด แต่เช็กครั้งสุดท้ายก่อนหรือในวันครบกำหนด → ไม่รู้ว่าจ่ายไปหรือยัง
//   soon  ครบกำหนดใน ≤ 7 วัน (หรือยังไม่จ่ายและไม่รู้วันครบกำหนด)
//   later ยังไม่ถึงกำหนด
import { MONTH_ABBR } from './dataForms.js';

const SOON_DAYS = 7;
const RANK = { over: 0, check: 1, soon: 2, later: 3, paid: 4 };
const KIND_LABEL = { electric: 'ค่าไฟ', water: 'ค่าน้ำ' };

const bkkDate = (v = new Date()) => new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }); // 'YYYY-MM-DD'
const dayNum = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const daysBetween = (a, b) => dayNum(a) - dayNum(b);
// '2026-12-28' → '28 ธ.ค.' (ใส่ปีเมื่อคนละปีกับ today)
const shortDate = (s, today = bkkDate()) => {
  if (!s) return '';
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTH_ABBR[m - 1]}${y === Number(today.slice(0, 4)) ? '' : ` ${String(y + 543).slice(2)}`}`;
};
const billTotal = (b) => Math.round(((Number(b?.amount) || 0) + (Number(b?.lateFee) || 0)) * 100) / 100;

// ข้อความบอกว่ารู้สถานะนี้เมื่อไร
function ageText(b, today = bkkDate()) {
  const on = bkkDate(b.checkedAt);
  if (b.checkedSource === 'manual') return `กดเองในแอปเมื่อ ${shortDate(on, today)}`;
  const n = daysBetween(today, on);
  return `เช็กล่าสุด ${shortDate(on, today)}${n > 0 ? ` (${n} วันก่อน)` : ''}`;
}

// → { code, rank, text, age }
function billState(b, today = bkkDate()) {
  const out = (code, text) => ({ code, rank: RANK[code], text, age: ageText(b, today) });
  if (b.status === 'paid') return out('paid', b.paidDate ? `จ่ายแล้ว ${shortDate(b.paidDate, today)}` : 'จ่ายแล้ว');
  if (!b.dueDate) return out('soon', 'ยังไม่จ่าย ไม่ทราบวันครบกำหนด');
  const late = daysBetween(today, b.dueDate);
  if (late > 0) return daysBetween(bkkDate(b.checkedAt), b.dueDate) > 0 ? out('over', `เลยกำหนด ${late} วัน`) : out('check', 'ครบกำหนดแล้ว รอเช็ก');
  return out(-late <= SOON_DAYS ? 'soon' : 'later', late === 0 ? 'ครบกำหนดวันนี้' : `ครบกำหนดใน ${-late} วัน`);
}

const meterName = (m) => `${KIND_LABEL[m?.kind] || ''}${m?.label ? ` ${m.label}` : ''}`.trim();
const billPeriodText = (b) => `บิล ${MONTH_ABBR[b.periodMonth - 1]} ${String(b.periodYear + 543).slice(2)}`;

// จัดกลุ่มตามสถานที่ (site) สำหรับหน้าภาพรวม · bills = บิลที่ยังไม่จ่าย + ที่เพิ่งกดจ่ายในหน้านี้ + บิลเดือนนี้
// justPaid: Set ของ meterId@ปี-เดือน ที่เพิ่งกดในหน้านี้ (ยังโชว์ไว้ให้ยกเลิกได้)
// → { sites: [{ site, rows: [{ bill, meter, state }], unpaid, total, rank }], clear: [site], counts: { over|check|soon|later: { n, total } }, waiting }
const billKey = (b) => `${b.meterId}@${b.periodYear}-${b.periodMonth}`;
function groupBills(meters, bills, { today = bkkDate(), justPaid = new Set() } = {}) {
  const byId = new Map((meters || []).filter((m) => m.active !== false).map((m) => [m.id, m]));
  const counts = Object.fromEntries(['over', 'check', 'soon', 'later'].map((k) => [k, { n: 0, total: 0 }]));
  const sites = new Map();
  [...byId.values()].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)).forEach((m) => { if (!sites.has(m.site)) sites.set(m.site, []); });
  (bills || []).forEach((bill) => {
    const meter = byId.get(bill.meterId);
    if (!meter) return;
    const state = billState(bill, today);
    if (state.code === 'paid' && !justPaid.has(billKey(bill))) return;
    if (counts[state.code]) { counts[state.code].n += 1; counts[state.code].total += billTotal(bill); }
    sites.get(meter.site).push({ bill, meter, state });
  });
  const list = [...sites.entries()].map(([site, rows]) => {
    rows.sort((a, b) => a.state.rank - b.state.rank || String(a.bill.dueDate || '').localeCompare(String(b.bill.dueDate || '')) || (a.meter.sortOrder || 0) - (b.meter.sortOrder || 0));
    const unpaid = rows.filter((r) => r.state.code !== 'paid');
    return { site, rows, unpaid: unpaid.length, total: Math.round(unpaid.reduce((s, r) => s + billTotal(r.bill), 0) * 100) / 100, rank: rows.length ? rows[0].state.rank : 9 };
  });
  // มิเตอร์ที่ยังไม่มีบิลของเดือนปัจจุบัน
  const [y, mo] = today.split('-').map(Number);
  const has = new Set((bills || []).filter((b) => b.periodYear === y && b.periodMonth === mo).map((b) => b.meterId));
  return {
    sites: list.filter((x) => x.rows.length).sort((a, b) => a.rank - b.rank || b.total - a.total),
    clear: list.filter((x) => !x.rows.length).map((x) => x.site),
    counts,
    waiting: [...byId.keys()].filter((id) => !has.has(id)).length,
  };
}

// สถานะของช่องยอดเงิน 1 ช่องในตาราง "ส่งข้อมูล" → { code, text, bill, meter } · null = ไม่ต้องโชว์ (ไม่ใช่มิเตอร์น้ำไฟ / เดือนข้างหน้า / ยอด 0)
function cellBillState(meters, bills, { rowKey, year, month, amount, today = bkkDate() }) {
  const meter = (meters || []).find((m) => m.rowKey === rowKey && m.active !== false);
  if (!meter) return null;
  const bill = (bills || []).find((b) => b.meterId === meter.id && b.periodYear === year && b.periodMonth === month) || null;
  if (bill) return { ...billState(bill, today), bill, meter };
  if (`${year}-${String(month).padStart(2, '0')}` > today.slice(0, 7)) return null;
  const blank = amount == null || String(amount).trim() === '';
  if (!blank && Number(amount) === 0) return null;
  return { code: blank ? 'none' : 'unknown', text: blank ? 'ยังไม่มีบิล' : 'ไม่ทราบว่าจ่ายหรือยัง', age: '', bill: null, meter };
}

// ---- ไฟล์ PDF (utility_bill_files): 1 แถว = ไฟล์ 1 ไฟล์ของมิเตอร์ × เดือน · เดือนว่าง = อ่านเดือนจากไฟล์ไม่ออก ----
const filesFor = (files, meterId, year, month) => {
  const own = (files || []).filter((f) => f.meterId === meterId && f.periodYear === year && f.periodMonth === month)
    .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));
  return { bill: own.filter((f) => f.kind === 'bill'), receipt: own.filter((f) => f.kind === 'receipt') };
};
// ชื่อไฟล์ตอนโหลด เช่น "ใบเสร็จค่าไฟ บ้านใบไม้ 3-46 พ.ย. 2569.pdf"
const billFileName = (meter, f) => {
  const when = f.periodMonth ? `${MONTH_ABBR[f.periodMonth - 1]} ${f.periodYear + 543}` : `เข้าเมล ${shortDate(bkkDate(f.receivedAt), '')}`;
  return `${f.kind === 'receipt' ? 'ใบเสร็จ' : 'บิล'}${KIND_LABEL[meter?.kind] || ''} ${meter?.site || ''} ${meter?.label || ''} ${when}.pdf`.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ');
};
// หน้าต่าง "บิลย้อนหลัง" ของ 1 ที่ใน 1 ปี → { months: [{ month, rows: [{ meter, bill, files }] }], loose: [{ meter, file }] } เดือนใหม่ก่อน
function billArchive(meters, bills, files, { site, year }) {
  const own = (meters || []).filter((m) => m.site === site && m.active !== false).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const months = [];
  for (let month = 12; month >= 1; month -= 1) {
    const rows = own.map((meter) => ({ meter, bill: (bills || []).find((b) => b.meterId === meter.id && b.periodYear === year && b.periodMonth === month) || null, files: filesFor(files, meter.id, year, month) }))
      .filter((r) => r.bill || r.files.bill.length || r.files.receipt.length);
    if (rows.length) months.push({ month, rows });
  }
  const loose = own.flatMap((meter) => (files || []).filter((f) => f.meterId === meter.id && !f.periodMonth && Number(bkkDate(f.receivedAt).slice(0, 4)) === year).map((file) => ({ meter, file })));
  return { months, loose };
}

export { filesFor, billFileName, billArchive };
export { SOON_DAYS, KIND_LABEL, bkkDate, daysBetween, shortDate, billTotal, ageText, billState, meterName, billPeriodText, billKey, groupBills, cellBillState };
