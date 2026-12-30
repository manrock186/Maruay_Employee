// ============ หน้า "บิลน้ำไฟ" (ทุกที่รวมกัน) — logic ล้วน ============
// 1 แถว = มิเตอร์ × เดือนบิล · เดือนที่มีแต่ไฟล์ (ไม่มีแถวใน utility_bills) = bill: null ไม่นับเป็นบิลและไม่เข้ายอดรวม
// บิลยังไม่มา = waiting: true (bill: null) เฉพาะเดือนนี้กับเดือนก่อน · ไม่นับเป็นบิล ไม่เข้ายอดรวม ไม่ขึ้นในตัวกรองยังไม่จ่าย/จ่ายแล้ว
import { bkkDate, billKey, billState, billTotal, daysBetween, filesFor, shortDate } from './utilityBills.js';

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

// ---- "ปกติมาวันที่ ..." ของแถวบิลยังไม่มา ----
// วันที่บิลมาเก็บเป็นตำแหน่งเทียบกับเดือนบิล: 18 = วันที่ 18 ของเดือนนั้น · 31 + 2 = วันที่ 2 ของเดือนถัดไป
// บิลเข้าเมลแล้ว 3 เดือนขึ้นไป = ใช้วันที่เข้าเมลจริง (12 เดือนล่าสุด) · น้อยกว่านั้น = คาดจากวันครบกำหนดช่วยด้วย จึงเขียนว่า "น่าจะ"
const REAL_MIN = 3;
const EST_GRACE = 3; // วันที่คาดเอง คลาดได้ 3 วันก่อนบอกว่าเลยมา
const slotOf = (date, p) => { const [y, m, d] = date.split('-').map(Number); return (y * 12 + m - (Math.floor(p / 100) * 12 + (p % 100))) * 31 + d; };
const slotDate = (slot, p) => {
  const k = Math.floor((slot - 1) / 31);
  const n = Math.floor(p / 100) * 12 + (p % 100) - 1 + k;
  const y = Math.floor(n / 12), m = (n % 12) + 1;
  const day = Math.min(slot - k * 31, new Date(Date.UTC(y, m, 0)).getUTCDate());
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
// บิลออกก่อนครบกำหนดราว 10 วัน (การไฟฟ้ารายเล็กและการประปา) หรือ 15 วัน (การไฟฟ้ารายใหญ่)
// จดหน่วยช้าสุดคือสิ้นเดือน กำหนด 10 วันจึงไม่เกินวันที่ 14 ของเดือนถัดไป · ช้ากว่านั้น = แบบ 15 วัน
const issuedFromDue = (due, p, kind) => {
  const gap = kind !== 'water' && slotOf(due, p) > 31 + 14 ? 15 : 10;
  return new Date(Date.parse(`${due}T00:00:00Z`) - gap * 86400000).toISOString().slice(0, 10);
};
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];

// → { text, late } · null = ไม่มีบิลเก่าให้ดู · bills/files = ของมิเตอร์นี้เท่านั้น
function usualArrival(meter, bills, files, year, month, today = bkkDate()) {
  const p = year * 100 + month;
  const real = new Map(), guess = new Map();
  (files || []).forEach((f) => {
    if (f.kind !== 'bill' || !f.periodMonth || !f.receivedAt) return;
    const at = f.periodYear * 100 + f.periodMonth;
    const s = slotOf(bkkDate(f.receivedAt), at);
    if (at < p && s > 0 && s <= 62 && !(real.get(at) <= s)) real.set(at, s);
  });
  (bills || []).forEach((b) => {
    const at = b.periodYear * 100 + b.periodMonth;
    if (at < p && b.dueDate && !real.has(at)) guess.set(at, slotOf(issuedFromDue(b.dueDate, at, meter.kind), at));
  });
  const sure = real.size >= REAL_MIN;
  const slots = [...(sure ? real : new Map([...guess, ...real]))].sort((a, b) => b[0] - a[0]).slice(0, 12).map((x) => x[1]);
  if (!slots.length) return null;
  const mid = middle(slots);
  const steady = slots.filter((s) => Math.abs(s - mid) <= 1).length >= slots.length * 0.8;
  const from = slotDate(sure && !steady ? Math.min(...slots) : mid, p);
  const to = slotDate(sure && !steady ? Math.max(...slots) : mid, p);
  const over = daysBetween(today, to);
  const late = over > (sure ? 0 : EST_GRACE) ? over : 0;
  const when = from !== to ? `ปกติมาช่วง ${shortDate(from, today)} ถึง ${shortDate(to, today)}` : `${sure ? 'ปกติมาวันที่' : 'น่าจะมาราววันที่'} ${shortDate(to, today)}`;
  return { text: when, late };
}

// filter: year/month (0 = ทั้งหมด) · site ('' = ทุกที่) · status 'all' | 'unpaid' | 'paid'
// keep: Set ของ billKey ที่เพิ่งกดจ่ายในหน้านี้ → ยังโชว์ในตัวกรอง "ยังไม่จ่าย" ให้กดยกเลิกได้
// older: บิลค้างของเดือนที่เก่ากว่าเดือน/ปีที่เลือก (ตามสถานที่ที่เลือก ไม่ขึ้นกับ status) → หน้าจอโชว์เป็นการ์ดแยก ไม่รวมใน totals และไม่ซ้ำกับ months
//        ไม่ได้เลือกปี = months มีครบทุกเดือนแล้ว จึงว่าง · n/total/over นับเฉพาะที่ยังไม่จ่าย (ที่เพิ่งกดจ่ายยังโชว์แถวไว้ให้ยกเลิกได้)
// → { sites, years, older: { groups: [{ key, year, month, site, rows, sum }], n, total, over }, totals: { all, unpaid, paid }, months: [{ key, year, month, sites: [{ site, rows, sum }], sum, unpaid, waiting }], loose }
// totals ไม่ขึ้นกับ status (ใช้เป็นปุ่มเลือกสถานะ) · months คือรายการที่โชว์จริง เดือนใหม่ก่อน
function billOverview(meters, bills, files, { year = 0, month = 0, site = '', status = 'all', keep = new Set(), today = bkkDate() } = {}) {
  const { sites, list } = orderMeters(meters);
  const known = new Set(list.map((m) => m.id));
  const mine = list.filter((m) => !site || m.site === site);
  const billOf = new Map((bills || []).filter((b) => known.has(b.meterId)).map((b) => [billKey(b), b]));
  const dated = (files || []).filter((f) => known.has(f.meterId) && f.periodMonth);
  const loose = (files || []).filter((f) => known.has(f.meterId) && !f.periodMonth);
  const looseYear = (f) => Number(bkkDate(f.receivedAt).slice(0, 4));
  const periodOf = (x) => x.periodYear * 100 + x.periodMonth;
  const [ty, tm] = today.split('-').map(Number);
  const cur = ty * 100 + tm;
  const prev = tm === 1 ? (ty - 1) * 100 + 12 : cur - 1;
  // เดือนก่อน: บอกว่ายังไม่มาเฉพาะมิเตอร์ที่แอปติดตามอยู่แล้วในเดือนนั้น (เพิ่มมิเตอร์ทีหลัง = ไม่รู้ว่าบิลเก่ามาหรือยัง)
  const firstOf = new Map();
  billOf.forEach((b) => { const p = periodOf(b); if (!(firstOf.get(b.meterId) <= p)) firstOf.set(b.meterId, p); });
  const addedIn = (m) => (m.createdAt ? Number(bkkDate(m.createdAt).slice(0, 7).replace('-', '')) : Infinity);
  const isDue = (m, p) => p === cur || (p === prev && (firstOf.get(m.id) < p || addedIn(m) <= p));
  const periods = [...new Set([...[...billOf.values(), ...dated].map(periodOf), ...(list.length ? [cur] : [])])].sort((a, b) => b - a);
  const years = [...new Set([...periods.map((p) => Math.floor(p / 100)), ...loose.map(looseYear)])].sort((a, b) => b - a);

  const groups = periods.map((p) => ({ y: Math.floor(p / 100), m: p % 100 }))
    .filter(({ y, m }) => (!year || y === year) && (!month || m === month))
    .map(({ y, m }) => ({
      y, m,
      rows: mine.map((meter) => {
        const bill = billOf.get(billKey({ meterId: meter.id, periodYear: y, periodMonth: m })) || null;
        const own = filesFor(dated, meter.id, y, m);
        const hasFile = own.bill.length + own.receipt.length > 0;
        const waiting = !bill && !hasFile && isDue(meter, y * 100 + m);
        const usual = waiting ? usualArrival(meter, [...billOf.values()].filter((b) => b.meterId === meter.id), dated.filter((f) => f.meterId === meter.id), y, m, today) : null;
        return { meter, bill, files: own, state: bill && billState(bill, today), waiting, usual, hasFile };
      }).filter((r) => r.bill || r.hasFile || r.waiting),
    }));
  const all = groups.flatMap((g) => g.rows);
  const show = status === 'unpaid' ? (r) => isUnpaid(r) || (!!r.bill && keep.has(billKey(r.bill))) : status === 'paid' ? isPaid : () => true;

  const months = groups.map(({ y, m, rows }) => {
    const shown = rows.filter(show);
    return {
      key: `${y}-${m}`, year: y, month: m,
      sites: sites.map((s) => { const own = shown.filter((r) => r.meter.site === s); return { site: s, rows: own, sum: sumBills(own) }; }).filter((x) => x.rows.length),
      sum: sumBills(shown), unpaid: sumBills(shown.filter(isUnpaid)), waiting: shown.filter((r) => r.waiting).length,
    };
  }).filter((g) => g.sites.length);

  const from = year ? year * 100 + (month || 1) : 0;
  const kept = (b) => b.status !== 'paid' || keep.has(billKey(b));
  const oldGroups = periods.filter((p) => p < from).flatMap((p) => {
    const y = Math.floor(p / 100), m = p % 100;
    const rows = mine.map((meter) => ({ meter, bill: billOf.get(billKey({ meterId: meter.id, periodYear: y, periodMonth: m })) })).filter((r) => r.bill && kept(r.bill))
      .map((r) => ({ ...r, files: filesFor(dated, r.meter.id, y, m), state: billState(r.bill, today) }));
    return sites.map((site) => { const own = rows.filter((r) => r.meter.site === site); return { key: `${p}-${site}`, year: y, month: m, site, rows: own, sum: sumBills(own.filter(isUnpaid)) }; }).filter((g) => g.rows.length);
  });
  const oldDue = oldGroups.flatMap((g) => g.rows).filter(isUnpaid);
  const older = { groups: oldGroups, n: oldDue.length, total: sumBills(oldDue).total, over: oldDue.filter((r) => r.state.code === 'over').length };

  const byId = new Map(mine.map((x) => [x.id, x]));
  return {
    sites, years, months, older,
    totals: { all: sumBills(all), unpaid: sumBills(all.filter(isUnpaid)), paid: sumBills(all.filter(isPaid)) },
    loose: status === 'all' && !month ? loose.filter((f) => byId.has(f.meterId) && (!year || looseYear(f) === year)).map((file) => ({ meter: byId.get(file.meterId), file })) : [],
  };
}

// ตัวกรองตอนเปิดหน้า = เดือนปัจจุบัน (เวลาไทย)
const thisMonthFilter = (today = bkkDate()) => { const [year, month] = today.split('-').map(Number); return { year, month }; };

export { billOverview, usualArrival, thisMonthFilter };
