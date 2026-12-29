import { describe, it, expect } from 'vitest';
import { billArchive, billFileName, filesFor, billState, groupBills, cellBillState, billKey, bkkDate, shortDate } from './utilityBills.js';
import { computeUtility } from './utility.js';
import { answerProgress, missingItems, normalizeFields } from './dataForms.js';

const T = '2026-12-29';
const bill = (o) => ({ meterId: 'm1', periodYear: 2026, periodMonth: 12, amount: 100, lateFee: null, dueDate: '2026-12-28', status: 'unpaid', paidDate: null, checkedAt: '2026-12-29T06:58:00Z', checkedSource: 'mwa_web', ...o });

describe('billState', () => {
  it('เลยกำหนด เฉพาะเมื่อเช็กหลังวันครบกำหนดแล้วยังไม่จ่าย', () => {
    expect(billState(bill(), T)).toMatchObject({ code: 'over', text: 'เลยกำหนด 1 วัน', age: 'เช็กล่าสุด 29 ธ.ค.' });
  });
  it('เลยวันแล้วแต่เช็กก่อน/ในวันครบกำหนด = รอเช็ก ไม่ใช่เลยกำหนด', () => {
    expect(billState(bill({ dueDate: '2026-12-31' }), '2027-01-03')).toMatchObject({ code: 'check', age: 'เช็กล่าสุด 29 ธ.ค. 69 (5 วันก่อน)' });
    expect(billState(bill({ dueDate: '2026-12-29' }), '2026-12-30').code).toBe('check');
  });
  it('ใช้วันตามเวลาไทย', () => {
    expect(bkkDate('2026-12-28T17:30:00Z')).toBe('2026-12-29');
    expect(billState(bill({ checkedAt: '2026-12-28T17:30:00Z' }), T).code).toBe('over');
    expect(billState(bill({ checkedAt: '2026-12-28T16:30:00Z' }), T).code).toBe('check');
  });
  it('ยังไม่ถึงกำหนด / ครบวันนี้ / ข้ามปี / ไม่รู้กำหนด / จ่ายแล้ว', () => {
    expect(billState(bill({ dueDate: T }), T)).toMatchObject({ code: 'soon', text: 'ครบกำหนดวันนี้' });
    expect(billState(bill({ dueDate: '2027-01-05' }), T).code).toBe('soon');
    expect(billState(bill({ dueDate: '2027-01-08' }), T)).toMatchObject({ code: 'later', text: 'ครบกำหนดใน 10 วัน' });
    expect(billState(bill({ dueDate: null }), T).code).toBe('soon');
    expect(billState(bill({ status: 'paid', paidDate: '2026-12-28' }), T).text).toBe('จ่ายแล้ว 28 ธ.ค.');
    expect(billState(bill({ status: 'paid' }), T).text).toBe('จ่ายแล้ว');
    expect(shortDate('2027-01-08', T)).toBe('8 ม.ค. 70');
  });
});

describe('groupBills', () => {
  const meters = [{ id: 'm1', site: 'ก', sortOrder: 1 }, { id: 'm2', site: 'ก', sortOrder: 2 }, { id: 'm3', site: 'ข', sortOrder: 3 }, { id: 'm4', site: 'ค', sortOrder: 4 }, { id: 'm5', site: 'ง', active: false }];
  const bills = [bill({ meterId: 'm1', dueDate: '2026-12-31' }), bill({ meterId: 'm2', lateFee: 3.52 }), bill({ meterId: 'm3', dueDate: '2027-01-08' }), bill({ meterId: 'm4', periodMonth: 11, status: 'paid' }), bill({ meterId: 'm5' }), bill({ meterId: 'ไม่เห็น' })];
  it('แยกตามที่ เรียงด่วนก่อน รวมค่าปรับ และไม่นับมิเตอร์ที่ปิด/ไม่มีสิทธิ์', () => {
    const g = groupBills(meters, bills, { today: T });
    expect(g.sites.map((s) => [s.site, s.unpaid, s.total])).toEqual([['ก', 2, 203.52], ['ข', 1, 100]]);
    expect(g.sites[0].rows[0].meter.id).toBe('m2');
    expect(g.clear).toEqual(['ค']);
    expect(g.waiting).toBe(1);
    expect(g.counts.over).toEqual({ n: 1, total: 103.52 });
  });
  it('บิลที่เพิ่งกดจ่ายยังโชว์ให้ยกเลิกได้ แต่ไม่นับเป็นยอดค้าง', () => {
    const p = bill({ meterId: 'm3', status: 'paid', paidDate: T });
    const g = groupBills(meters, [p], { today: T, justPaid: new Set([billKey(p)]) });
    expect(g.sites).toHaveLength(1);
    expect(g.sites[0]).toMatchObject({ unpaid: 0, total: 0 });
  });
});

describe('cellBillState', () => {
  const meters = [{ id: 'm1', rowKey: 'e_1' }];
  const at = (o) => cellBillState(meters, [bill()], { rowKey: 'e_1', year: 2026, month: 12, amount: '100', today: T, ...o });
  it('ช่องที่ไม่ใช่มิเตอร์ / เดือนหน้า / ยอด 0 ไม่โชว์', () => {
    expect(at({ rowKey: 'i_1' })).toBeNull();
    expect(at({ year: 2027, month: 1, amount: '' })).toBeNull();
    expect(at({ month: 10, amount: '00' })).toBeNull();
  });
  it('ไม่มีแถวสถานะ: ช่องว่าง = ยังไม่มีบิล · มียอด = ไม่ทราบ (ไม่เดาว่าค้างหรือจ่ายแล้ว)', () => {
    expect(at({ month: 11, amount: '' }).code).toBe('none');
    expect(at({ month: 11, amount: '88.5' }).code).toBe('unknown');
    expect(at({}).code).toBe('over');
  });
});

describe('ไม่กระทบคอมและความครบของฟอร์ม', () => {
  it('ผลคิดสาธารณูปโภค ช่องที่ขาด และความคืบหน้า มาจากยอดในฟอร์มเท่านั้น', () => {
    const fields = normalizeFields([{ key: 'ledger', type: 'table', layout: 'ledger', rows: [{ key: 'e_1', label: 'x', group: 'ค่าไฟ' }], columns: [{ key: 'amount', type: 'number', label: 'ยอดสุทธิ' }] }]);
    const answers = { ledger: { e_1: { amount: '100' } } };
    expect(answerProgress(fields, answers)).toMatchObject({ filled: 1, total: 1 });
    expect(missingItems(fields, answers, [answers])).toEqual([]);
    const cfg = { mode: 'expense', expense: [{ formId: 'f', fieldKey: 'ledger', rowKey: 'e_1', colKey: 'amount' }], income: [] };
    const r = computeUtility(cfg, [{ id: 'f', name: 'f', fields }], { f: [{ year: 2026, month: 12, answers, status: 'submitted' }] }, { year: 2026, month: 12 });
    expect(JSON.stringify(r)).toContain('100');
  });
});

describe('ไฟล์บิลและใบเสร็จ', () => {
  const m = { id: 'a', kind: 'electric', site: 'บ้านใบไม้', label: '3/46', sortOrder: 1 };
  const f = (id, kind, y, mo, at = '2026-12-02T03:00:00Z') => ({ id, meterId: 'a', kind, periodYear: y, periodMonth: mo, receivedAt: at, path: `a/${kind}/${id}.pdf` });
  it('จับคู่ตามมิเตอร์และเดือน ใบใหม่ก่อน', () => {
    const r = filesFor([f('1', 'bill', 2026, 11), f('2', 'receipt', 2026, 11, '2026-12-01T00:00:00Z'), f('3', 'receipt', 2026, 11), f('4', 'bill', 2026, 10)], 'a', 2026, 11);
    expect([r.bill.map((x) => x.id), r.receipt.map((x) => x.id)]).toEqual([['1'], ['3', '2']]);
    expect(filesFor(null, 'a', 2026, 11)).toEqual({ bill: [], receipt: [] });
  });
  it('ชื่อไฟล์ไม่มีตัวอักษรต้องห้าม และบอกเดือนเป็น พ.ศ.', () => {
    expect(billFileName(m, f('1', 'receipt', 2026, 11))).toBe('ใบเสร็จค่าไฟ บ้านใบไม้ 3-46 พ.ย. 2569.pdf');
    expect(billFileName(m, f('1', 'bill', null, null))).toBe('บิลค่าไฟ บ้านใบไม้ 3-46 เข้าเมล 2 ธ.ค. 69.pdf');
  });
  it('ย้อนหลัง: เดือนใหม่ก่อน มีไฟล์แต่ไม่มีแถวสถานะก็โชว์ ไฟล์ที่ไม่รู้เดือนแยกไว้', () => {
    const v = billArchive([m, { ...m, id: 'b', site: 'อื่น' }], [{ meterId: 'a', periodYear: 2026, periodMonth: 10 }], [f('1', 'bill', 2026, 11), f('2', 'receipt', null, null)], { site: 'บ้านใบไม้', year: 2026 });
    expect(v.months.map((x) => x.month)).toEqual([11, 10]);
    expect(v.loose.map((x) => x.file.id)).toEqual(['2']);
  });
});
