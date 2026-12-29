// ============ หน้า "บิลน้ำไฟ" (ทุกที่รวมกัน) — logic ล้วน ============
// 1 แถว = มิเตอร์ × เดือนบิล · เดือนที่มีแต่ไฟล์ (ไม่มีแถวใน utility_bills) = bill: null ไม่นับเป็นบิลและไม่เข้ายอดรวม
import { bkkDate, billKey, billState, billTotal, filesFor } from './utilityBills.js';

const money = (n) => Math.round(n * 100) / 100;
const sumBills = (rows) => {
  const out = { n: 0, total: 0, electric: 0, water: 0 };
  rows.forEach(({ bill, meter }) => {
    if (!bill) return;
    const t = billTotal(bill);
    out.n += 1; out.total += t; out[meter.kind === 'water' ? 'water' : 'electric'] += t;
  });
  return { n: out.n, total: money(out.total), electric: money(out.electric), water: money(out.water) };
};
const isUnpaid = (r) => !!r.bill && r.bill.status !== 'paid';
const isPaid = (r) => r.bill?.status === 'paid';

// ลำดับมิเตอร์: ที่เดียวกันอยู่ติดกัน ตามลำดับที่ตั้งไว้
function orderMeters(meters) {
  const list = (meters || []).filter((m) => m.active !== false).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  const sites = [...new Set(list.map((m) => m.site))];
  return { sites, list: sites.flatMap((s) => list.filter((m) => m.site === s)) };
}

// filter: year/month (0 = ทั้งหมด) · site ('' = ทุกที่) · status 'all' | 'unpaid' | 'paid'
// keep: Set ของ billKey ที่เพิ่งกดจ่ายในหน้านี้ → ยังโชว์ในตัวกรอง "ยังไม่จ่าย" ให้กดยกเลิกได้
// → { sites, years, totals: { all, unpaid, paid }, months: [{ key, year, month, sites: [{ site, rows, sum }], sum, unpaid }], loose, waiting }
// totals ไม่ขึ้นกับ status (ใช้เป็นปุ่มเลือกสถานะ) · months คือรายการที่โชว์จริง เดือนใหม่ก่อน
function billOverview(meters, bills, files, { year = 0, month = 0, site = '', status = 'all', keep = new Set(), today = bkkDate() } = {}) {
  const { sites, list } = orderMeters(meters);
  const known = new Set(list.map((m) => m.id));
  const mine = list.filter((m) => !site || m.site === site);
  const billOf = new Map((bills || []).filter((b) => known.has(b.meterId)).map((b) => [billKey(b), b]));
  const dated = (files || []).filter((f) => known.has(f.meterId) && f.periodMonth);
  const loose = (files || []).filter((f) => known.has(f.meterId) && !f.periodMonth);
  const looseYear = (f) => Number(bkkDate(f.receivedAt).slice(0, 4));
  const periods = [...new Set([...billOf.values(), ...dated].map((x) => x.periodYear * 100 + x.periodMonth))].sort((a, b) => b - a);
  const years = [...new Set([...periods.map((p) => Math.floor(p / 100)), ...loose.map(looseYear)])].sort((a, b) => b - a);

  const groups = periods.map((p) => ({ y: Math.floor(p / 100), m: p % 100 }))
    .filter(({ y, m }) => (!year || y === year) && (!month || m === month))
    .map(({ y, m }) => ({
      y, m,
      rows: mine.map((meter) => {
        const bill = billOf.get(billKey({ meterId: meter.id, periodYear: y, periodMonth: m })) || null;
        return { meter, bill, files: filesFor(dated, meter.id, y, m), state: bill && billState(bill, today) };
      }).filter((r) => r.bill || r.files.bill.length || r.files.receipt.length),
    }));
  const all = groups.flatMap((g) => g.rows);
  const show = status === 'unpaid' ? (r) => isUnpaid(r) || (!!r.bill && keep.has(billKey(r.bill))) : status === 'paid' ? isPaid : () => true;

  const months = groups.map(({ y, m, rows }) => {
    const shown = rows.filter(show);
    return {
      key: `${y}-${m}`, year: y, month: m,
      sites: sites.map((s) => { const own = shown.filter((r) => r.meter.site === s); return { site: s, rows: own, sum: sumBills(own) }; }).filter((x) => x.rows.length),
      sum: sumBills(shown), unpaid: sumBills(shown.filter(isUnpaid)),
    };
  }).filter((g) => g.sites.length);

  // มิเตอร์ที่ยังไม่มีบิลของเดือนปัจจุบัน (ยอดรวมของเดือนนี้จึงยังไม่ครบ)
  const [ty, tm] = today.split('-').map(Number);
  const waiting = status === 'all' && (!year || year === ty) && (!month || month === tm)
    ? mine.filter((meter) => !billOf.has(billKey({ meterId: meter.id, periodYear: ty, periodMonth: tm }))) : [];
  const byId = new Map(mine.map((x) => [x.id, x]));
  return {
    sites, years, months, waiting,
    totals: { all: sumBills(all), unpaid: sumBills(all.filter(isUnpaid)), paid: sumBills(all.filter(isPaid)) },
    loose: status === 'all' && !month ? loose.filter((f) => byId.has(f.meterId) && (!year || looseYear(f) === year)).map((file) => ({ meter: byId.get(file.meterId), file })) : [],
  };
}

export { billOverview };
