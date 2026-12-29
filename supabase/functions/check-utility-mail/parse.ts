// อ่านบิล/ใบเสร็จจากไฟล์ PDF ของการไฟฟ้านครหลวง (MEA) และการประปานครหลวง (MWA)
// กติกา: อ่านไม่ครบหรือตัวเลขในใบไม่ตรงกันเอง = "unclear" ห้ามเดา · แปลงปี พ.ศ. เป็น ค.ศ. ตรงนี้ที่เดียว

export const SENDERS: Record<string, { domain: string; utility: 'electric' | 'water' }> = {
  'ebill@mea.or.th': { domain: 'mea.or.th', utility: 'electric' },
  'no-reply@mwa.co.th': { domain: 'mwa.co.th', utility: 'water' },
};

export type Parsed = {
  utility: 'electric' | 'water'; kind: 'bill' | 'receipt' | 'other'; outcome: 'ok' | 'unclear' | 'untrusted' | 'ignored';
  account?: string; invoice?: string; year?: number; month?: number; amount?: number; due?: string; paidDate?: string;
  lines?: { invoice: string; readDate: string; amount: number; lateFee: number }[]; note?: string;
};

const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const num = (s: string) => Number(s.replace(/[*,]/g, ''));
const uniq = (t: string, re: RegExp) => [...new Set([...t.matchAll(re)].map((m) => m[1]))];
const year = (y: number) => (y < 100 ? y + 2500 : y) - 543;
export const isoDate = (d: number, m: number, y: number) => {
  const dt = new Date(Date.UTC(year(y), m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : '';
};
const slash = (s: string) => { const [d, m, y] = s.split('/').map(Number); return isoDate(d, m, y); };
const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;

// เมลมาจากผู้ส่งจริงไหม — ดูผลตรวจที่ Gmail บันทึกไว้เอง (Authentication-Results ของ mx.google.com) ไม่ดูแค่ชื่อผู้ส่ง
export function authOk(results: string, domain: string) {
  const own = results.split('\n').filter((l) => /^\s*mx\.google\.com\s*;/i.test(l)).slice(0, 1).join(' ');
  const d = domain.replace(/\./g, '\\.');
  return new RegExp(`dmarc=pass\\b[^;]*header\\.from=${d}(?![\\w.-])`, 'i').test(own)
    || new RegExp(`dkim=pass\\b[^;]*header\\.[id]=@?(?:[\\w-]+\\.)*${d}(?![\\w.-])`, 'i').test(own);
}

// ตัวหนังสือใน PDF เรียงเป็นบรรทัดตามตำแหน่งบนหน้า
// deno-lint-ignore no-explicit-any
export async function pdfLines(doc: any): Promise<string> {
  let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 5); i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    const rows: { y: number; t: [number, string][] }[] = [];
    for (const it of items) {
      if (!it.str?.trim()) continue;
      const [x, y] = [it.transform[4], it.transform[5]];
      let r = rows.find((q) => Math.abs(q.y - y) < 3);
      if (!r) rows.push(r = { y, t: [] });
      r.t.push([x, it.str]);
    }
    out += rows.sort((a, b) => b.y - a.y).map((r) => r.t.sort((a, b) => a[0] - b[0]).map((q) => q[1]).join(' ')).join('\n') + '\n';
  }
  return out;
}

export function kindOf(subject: string): Parsed['kind'] {
  return /ใบเสร็จ/.test(subject) ? 'receipt' : /ใบแจ้งค่า(ไฟฟ้า|น้ำ)/.test(subject) ? 'bill' : 'other';
}
const accountInSubject = (s: string) => s.match(/(?:บัญชีแสดงสัญญา|ทะเบียนลูกค้า)\s*(\d{8,10})/)?.[1];

function meaBill(t: string): Partial<Parsed> | null {
  const ca = uniq(t, /Ref No\.1\)\s+(\d{9})\b/g), inv = uniq(t, /Ref No\.2\)\s+(\d{11})\b/g);
  const due = uniq(t, /\(Payment Due Date\)\s+(\d\d\/\d\d\/\d\d)\b/g), total = uniq(t, /\(Amount\)\s+([\d,]+\.\d\d)/g);
  const cur = uniq(t, /เดือนปัจจุบัน\s+([\d,]+\.\d\d)/g), per = uniq(t, /ด[ืื]?อน\s+(\d\d\/\d\d)\b/g);
  if ([ca, inv, due, total, cur, per].some((x) => x.length !== 1)) return null;
  const [m, y] = per[0].split('/').map(Number);
  const o = { account: ca[0], invoice: inv[0], due: slash(due[0]), amount: num(cur[0]), year: year(y), month: m };
  return m >= 1 && m <= 12 && o.amount <= num(total[0]) ? o : null;
}
function meaReceipt(t: string): Partial<Parsed> | null {
  const ca = uniq(t, /\(Contract Account\)\s*:\s*(\d{9})\b/g);
  const d = t.match(/\(Date\)\s*:\s*(\d{1,2})\s+(\S+)\s+(\d{4})/);
  const lines = [...t.matchAll(/(\d\d)\/(\d\d)\/(\d{4})\s+(\d{11})\s+[\d,]+\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s+\d+\s+([\d,]+\.\d\d)/g)]
    .map((m) => ({ readDate: isoDate(+m[1], +m[2], +m[3]), invoice: m[4], amount: num(m[7]), lateFee: num(m[8]), ok: Math.abs(num(m[5]) + num(m[6]) - num(m[7])) < 0.02 }));
  const paid = d && MONTHS.includes(d[2]) ? isoDate(+d[1], MONTHS.indexOf(d[2]) + 1, +d[3]) : '';
  const total = uniq(t, /\(Total Amount\)\s*:\s*([\d,]+\.\d\d)/g);
  if (ca.length !== 1 || !paid || !lines.length || lines.some((l) => !l.ok || !l.readDate) || total.length !== 1) return null;
  if (Math.abs(lines.reduce((s, l) => s + l.amount + l.lateFee, 0) - num(total[0])) > 0.02) return null; // มีบิลอื่นหรือค่าธรรมเนียมที่อ่านไม่ออก
  return { account: ca[0], paidDate: paid, lines: lines.map(({ ok: _, ...l }) => l) };
}
function mwaBill(t: string): Partial<Parsed> | null {
  const id = t.match(/\d\d-\d\d\s+(\d{10})\s+\d{3}-\d{3}\s+(\d+)-\d\s+\d\d\/\d\d\/\d{4}/);
  const read = t.match(/\(Consumption\)[^\n]*\n(\d\d\/\d\d\/\d\d)\s+\d+\s+\d\d\/\d\d\/\d\d\s/);
  const due = uniq(t, /ภายในวันที่\s+(\d\d\/\d\d\/\d{4})/g), cur = uniq(t, /งวดปัจจุบัน\s+([\d,]+\.\d\d)/g), total = uniq(t, /\(Grand Total\)\s+(\*[\d,*]*\.\d\d)/g);
  if (!id || !read || due.length !== 1 || cur.length !== 1 || total.length !== 1 || num(cur[0]) > num(total[0])) return null;
  const r = slash(read[1]);
  return r ? { account: id[1], invoice: id[2], due: slash(due[0]), amount: num(cur[0]), year: +r.slice(0, 4), month: +r.slice(5, 7) } : null;
}
// ใบเสร็จประปา: วันที่ในตารางคือวันที่ออกบิล · ยังไม่เคยเห็นใบที่มีค่าปรับ ถ้ายอดรวมไม่ตรงกับรายการ = ไม่อ่าน
function mwaReceipt(t: string): Partial<Parsed> | null {
  const id = uniq(t, /\(Account No\.\)\s*(\d{10})\b/g), paid = uniq(t, /วันที่ \(Date\)\s*(\d\d\/\d\d\/\d{4})/g), total = uniq(t, /\(Grand Total\)\s+([\d,]+\.\d\d)/g);
  const lines = [...t.matchAll(/^(\d\d\/\d\d\/\d{4})\s+[\d,]+\s+(\d+)\s+[\d,]+\.\d\d\s+[\d,]+\.\d\d\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s*$/gm)]
    .map((m) => ({ readDate: slash(m[1]), invoice: m[2], amount: num(m[5]), lateFee: 0, ok: Math.abs(num(m[3]) + num(m[4]) - num(m[5])) < 0.02 }));
  if (id.length !== 1 || paid.length !== 1 || !slash(paid[0]) || total.length !== 1 || !lines.length || lines.some((l) => !l.ok || !l.readDate)) return null;
  if (Math.abs(lines.reduce((s, l) => s + l.amount, 0) - num(total[0])) > 0.02) return null;
  return { account: id[0], paidDate: slash(paid[0]), lines: lines.map(({ ok: _, ...l }) => l) };
}

export function parseMail(utility: 'electric' | 'water', subject: string, text: string | null): Parsed {
  const kind = kindOf(subject);
  if (kind === 'other') return { utility, kind, outcome: 'ignored' };
  const account = accountInSubject(subject);
  const got = text == null ? null : utility === 'electric' ? (kind === 'bill' ? meaBill(text) : meaReceipt(text)) : kind === 'bill' ? mwaBill(text) : mwaReceipt(text);
  if (!got) return { utility, kind, outcome: 'unclear', account, note: text == null ? 'ไม่มีไฟล์ PDF' : 'รูปแบบบิลไม่ตรงกับที่รู้จัก' };
  // เลขบัญชีในหัวเมลกับในไฟล์ต้องตรงกัน ไม่งั้นไม่ใช้ทั้งคู่ (ไม่เขียน ไม่ส่งต่อ)
  if (account && account.replace(/^0+/, '') !== got.account!.replace(/^0+/, '')) return { utility, kind, outcome: 'unclear', note: 'เลขบัญชีในเมลกับในไฟล์ไม่ตรงกัน' };
  if (kind === 'bill') {
    const first = `${got.year}-${String(got.month).padStart(2, '0')}-01`;
    if (!got.due || days(got.due, first) < 0 || days(got.due, first) > 75) return { utility, kind, outcome: 'unclear', account: got.account, note: 'วันครบกำหนดไม่สมเหตุผล' };
  }
  return { utility, kind, outcome: 'ok', ...got };
}
