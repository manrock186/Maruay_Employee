import { describe, it, expect } from 'vitest';
import { billOverview } from './utilityOverview.js';

const today = '2026-12-29';
const M = [
  { id: 'a', site: 'ที่ 1', kind: 'electric', label: 'ก', sortOrder: 1 },
  { id: 'b', site: 'ที่ 2', kind: 'electric', label: 'ข', sortOrder: 2 },
  { id: 'c', site: 'ที่ 1', kind: 'water', label: 'ค', sortOrder: 3 },
  { id: 'x', site: 'ที่ปิด', kind: 'water', label: 'ง', sortOrder: 4, active: false },
];
const B = (meterId, y, m, amount, status = 'paid', o = {}) => ({ meterId, periodYear: y, periodMonth: m, amount, status, dueDate: '2026-12-31', checkedAt: '2026-12-29T03:00:00Z', checkedSource: 'mea_web', ...o });
const bills = [B('a', 2026, 12, 100.1, 'unpaid'), B('c', 2026, 12, 20.2), B('b', 2026, 11, 300, 'unpaid', { lateFee: 0.05 }), B('a', 2026, 11, 50), B('a', 2025, 12, 7), B('x', 2026, 12, 999, 'unpaid')];
const F = (id, meterId, kind, y, m, at = '2026-12-02T03:00:00Z') => ({ id, meterId, kind, periodYear: y, periodMonth: m, receivedAt: at });
const view = (o = {}, files = null) => billOverview(M, bills, files, { today, ...o });

describe('หน้ารวมบิลน้ำไฟ', () => {
  it('รวมทุกที่ทุกเดือน เดือนใหม่ก่อน ที่เดียวกันอยู่ติดกัน ไม่นับมิเตอร์ที่ปิด', () => {
    const v = view();
    expect(v.months.map((m) => m.key)).toEqual(['2026-12', '2026-11', '2025-12']);
    expect(v.months[1].sites.map((s) => s.site)).toEqual(['ที่ 1', 'ที่ 2']);
    expect([v.sites, v.years]).toEqual([['ที่ 1', 'ที่ 2'], [2026, 2025]]);
    expect(v.totals.all).toEqual({ n: 5, total: 477.35, electric: 457.15, water: 20.2 });
    expect([v.totals.unpaid.n, v.totals.unpaid.total, v.totals.paid.n]).toEqual([2, 400.15, 3]);
  });
  it('กรองปี เดือน สถานที่ แล้วยอดรวมเปลี่ยนตาม', () => {
    expect(view({ year: 2025 }).totals.all).toMatchObject({ n: 1, total: 7 });
    expect(view({ month: 12 }).months.map((m) => m.key)).toEqual(['2026-12', '2025-12']);
    expect(view({ site: 'ที่ 2' }).totals.all).toMatchObject({ n: 1, total: 300.05 });
    expect(view({ year: 2024 })).toMatchObject({ months: [], totals: { all: { n: 0, total: 0 } } });
  });
  it('กรองสถานะเปลี่ยนรายการ แต่ยอด 3 ช่องไม่เปลี่ยน', () => {
    const v = view({ status: 'unpaid' });
    expect(v.months.map((m) => [m.key, m.sum.n])).toEqual([['2026-12', 1], ['2026-11', 1]]);
    expect(v.totals).toEqual(view().totals);
    expect(view({ status: 'paid' }).months.flatMap((m) => m.sites.flatMap((s) => s.rows)).every((r) => r.bill.status === 'paid')).toBe(true);
  });
  it('บิลที่เพิ่งกดจ่ายยังอยู่ในตัวกรองยังไม่จ่าย ให้ยกเลิกได้', () => {
    const v = view({ status: 'unpaid', keep: new Set(['c@2026-12']) });
    expect(v.months[0].sites[0].rows.map((r) => r.meter.id)).toEqual(['a', 'c']);
    expect(v.months[0].unpaid).toMatchObject({ n: 1, total: 100.1 });
  });
  const waits = (v) => v.months.map((m) => [m.key, m.waiting, m.sites.flatMap((s) => s.rows.filter((r) => r.waiting).map((r) => r.meter.id)).join()]);
  it('บิลยังไม่มา: ขึ้นเป็นแถวของเดือนนี้ ไม่เปลี่ยนจำนวนใบและยอดรวม', () => {
    const v = view();
    expect(waits(v)).toEqual([['2026-12', 1, 'b'], ['2026-11', 0, ''], ['2025-12', 0, '']]);
    expect(v.months[0].sites.map((s) => [s.site, s.sum.n])).toEqual([['ที่ 1', 2], ['ที่ 2', 0]]);
    expect(v.months[0].sum).toMatchObject({ n: 2, total: 120.3 });
    expect(v.totals.all.n).toBe(5);
    expect(waits(view({ site: 'ที่ 1' }))[0]).toEqual(['2026-12', 0, '']);
    for (const status of ['unpaid', 'paid']) expect(waits(view({ status })).every((w) => w[1] === 0)).toBe(true);
    expect(view({ site: 'ที่ 2', status: 'unpaid', month: 12 }).months).toEqual([]);
  });
  it('บิลยังไม่มา: เดือนก่อนนับเฉพาะมิเตอร์ที่ติดตามอยู่แล้ว · เดือนใหม่ที่ยังไม่มีบิลเลยก็ขึ้น · มีไฟล์แล้วไม่นับ', () => {
    const jan = view({ today: '2027-01-02' });
    expect(waits(jan).slice(0, 2)).toEqual([['2027-1', 3, 'a,c,b'], ['2026-12', 1, 'b']]);
    expect(jan.years[0]).toBe(2027);
    const more = [...M, { id: 'n', site: 'ที่ 2', kind: 'electric', label: 'ใหม่', sortOrder: 5, createdAt: '2026-12-29T03:00:00Z' }];
    expect(waits(billOverview(more, bills, null, { today })).slice(0, 2)).toEqual([['2026-12', 2, 'b,n'], ['2026-11', 0, '']]);
    expect(waits(billOverview(more, bills, null, { today: '2027-01-02' }))[1]).toEqual(['2026-12', 2, 'b,n']);
    expect(waits(view({}, [F('1', 'b', 'bill', 2026, 12)]))[0]).toEqual(['2026-12', 0, '']);
  });
  it('มีแต่ไฟล์ก็โชว์แต่ไม่นับเป็นบิล · ไฟล์ที่ไม่รู้เดือนแยกไว้', () => {
    const v = view({}, [F('1', 'b', 'receipt', 2025, 12), F('2', 'a', 'bill', 2026, 12), F('3', 'a', 'receipt', null, null), F('4', 'x', 'bill', null, null)]);
    const dec25 = v.months[2];
    expect(dec25.sites.map((s) => [s.site, s.rows[0].bill && 1, s.sum.n])).toEqual([['ที่ 1', 1, 1], ['ที่ 2', null, 0]]);
    expect(v.months[0].sites[0].rows[0].files.bill.map((f) => f.id)).toEqual(['2']);
    expect(v.loose.map((x) => x.file.id)).toEqual(['3']);
    expect(v.totals.all.n).toBe(5);
    expect(view({ status: 'paid' }, [F('1', 'b', 'receipt', 2025, 12)]).months.flatMap((m) => m.sites).every((s) => s.rows.every((r) => r.bill))).toBe(true);
  });
  it('ไม่มีข้อมูลก็ไม่พัง', () => {
    expect(billOverview([], [], null, { today })).toMatchObject({ sites: [], years: [], months: [], loose: [] });
  });
});
