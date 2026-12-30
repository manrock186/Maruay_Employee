// @vitest-environment jsdom
// หน้าบิลน้ำไฟ: เปิดมาที่เดือนปัจจุบันตามเวลาไทย + การ์ด "ค้างเดือนก่อน" ไว้บนสุด · "ล้างตัวกรอง" = ทุกเดือน
import { it, describe, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { setupWindow } from './walkApp.js';

const store = vi.hoisted(() => ({ bills: [], paid: [] }));
vi.mock('../supabase.js', () => ({ supabase: {}, fromDB: (x) => x, toDB: (x) => x }));
vi.mock('../lib/utilityBillsDb.js', () => ({
  utilityBills: {
    listAll: async () => ({ meters: [{ id: 'm1', site: 'ที่ 1', kind: 'electric', label: 'ก', sortOrder: 1 }, { id: 'm2', site: 'ที่ 2', kind: 'water', label: 'ข', sortOrder: 2 }], bills: store.bills.map((b) => ({ ...b })), files: [] }),
    setPaid: async (meterId, y, m, paid, date) => {
      store.paid.push([meterId, y, m, paid]);
      const b = store.bills.find((x) => x.meterId === meterId && x.periodYear === y && x.periodMonth === m);
      Object.assign(b, paid ? { status: 'paid', paidDate: date, undo: {} } : { status: 'unpaid', undo: null });
      return true;
    },
  },
}));
const bill = (meterId, periodYear, periodMonth, amount, status, dueDate = '2027-01-10') => ({ id: `${meterId}${periodYear}-${periodMonth}`, meterId, periodYear, periodMonth, amount, status, dueDate, checkedSource: 'manual', checkedAt: '2026-12-31T03:00:00Z' });

let root;
const wait = () => new Promise((r) => { setTimeout(r, 40); });
const open = async (now, width, bills) => {
  store.bills = bills; store.paid = [];
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  setupWindow(width);
  document.body.innerHTML = '<div id="root"></div>';
  const { UtilityBillsPage } = await import('../pages/UtilityBillsPage.jsx');
  root = createRoot(document.getElementById('root'));
  root.render(React.createElement(UtilityBillsPage)); await wait();
};
const buttons = () => [...document.querySelectorAll('button')];
const press = async (text) => { buttons().find((b) => b.textContent.trim().startsWith(text)).click(); await wait(); };
const choose = async (label, value) => {
  const s = document.querySelector(`select[aria-label="${label}"]`);
  Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(s, value);
  s.dispatchEvent(new window.Event('change', { bubbles: true })); await wait();
};
const picked = () => ['เดือน', 'ปี'].map((l) => document.querySelector(`select[aria-label="${l}"]`).selectedOptions[0].textContent);
const months = () => [...document.querySelectorAll('section > button[aria-expanded] span.text-lg.leading-snug')].map((x) => x.textContent);
const older = () => buttons().find((b) => b.textContent.startsWith('ค้างเดือนก่อน'));
const tiles = () => [...document.querySelectorAll('[aria-label="เลือกสถานะ"] button')].map((b) => Number(/^\d+/.exec(b.textContent)[0]));
const JAN = '2027-01-01T00:30:00+07:00'; // เที่ยงคืนครึ่งวันปีใหม่ตามเวลาไทย (UTC ยังเป็นธันวาคม)
const decBills = () => [bill('m1', 2026, 12, 100, 'unpaid'), bill('m2', 2026, 12, 50, 'unpaid', '2026-12-30'), bill('m1', 2026, 11, 70, 'paid')];
afterEach(() => { root.unmount(); vi.useRealTimers(); });

for (const width of [390, 1280]) describe(`หน้าบิลน้ำไฟ จอ ${width}`, () => {
  it('ธันวาคม เดือนก่อนจ่ายครบ → ไม่มีการ์ดค้าง · ล้างตัวกรอง = ทุกเดือน', async () => {
    await open('2026-12-31T05:00:00+07:00', width, decBills());
    expect([picked(), months(), tiles(), older()]).toEqual([['ธันวาคม', '2569'], ['ธันวาคม 2569'], [2, 2, 0], undefined]);
    expect(document.body.textContent).not.toContain('เฉพาะ ธันวาคม');
    await press('ล้างตัวกรอง');
    expect([picked(), months(), tiles()]).toEqual([['ทุกเดือน', 'ทุกปี'], ['ธันวาคม 2569', 'พฤศจิกายน 2569'], [3, 2, 1]]);
  });

  it('วันปีใหม่ → เปิดที่มกราคม บิลค้างธันวาคมอยู่บนสุด บอกจำนวนและยอดโดยไม่ต้องกาง', async () => {
    await open(JAN, width, decBills());
    expect([picked(), months(), tiles()]).toEqual([['มกราคม', '2570'], ['มกราคม 2570'], [0, 0, 0]]);
    expect(older().textContent).toMatch(/1.*เลยกำหนด.*1.*ยังไม่จ่าย.*150\.00/);
    expect(older().compareDocumentPosition(document.querySelector('[aria-label="เลือกสถานะ"]')) & 4).toBeTruthy();
    expect(document.body.textContent).toContain('เฉพาะ มกราคม 2570');
    await press('0ค้างจ่าย');
    expect(document.body.textContent).toContain('ไม่มีบิลค้างของ มกราคม 2570');
    expect(older()).toBeTruthy();
  });

  it('เลือกสถานที่ เลือกเดือนที่ค้าง หรือล้างตัวกรอง → ตามที่เลือก และไม่ขึ้นซ้ำ', async () => {
    await open(JAN, width, decBills());
    await choose('สถานที่', 'ที่ 1'); expect(older().textContent).toContain('100.00');
    await choose('สถานที่', ''); await choose('ปี', '2026'); await choose('เดือน', '12');
    expect([older(), tiles()]).toEqual([undefined, [2, 2, 0]]);
    await press('ล้างตัวกรอง');
    expect([older(), tiles()]).toEqual([undefined, [3, 2, 1]]);
  });

  it('บันทึกการจ่ายจากการ์ดค้าง แล้วยกเลิกได้', async () => {
    await open(JAN, width, [bill('m1', 2026, 12, 100, 'unpaid', '2026-12-30')]);
    older().click(); await wait();
    expect(document.body.textContent).toContain('ที่ 1 · ธ.ค. 69');
    await press('บันทึกการจ่าย'); await press('ยืนยัน');
    expect(store.paid).toEqual([['m1', 2026, 12, true]]);
    expect(older().textContent).toContain('จ่ายครบ');
    await press('แก้เป็นยังไม่จ่าย');
    expect(store.paid[1]).toEqual(['m1', 2026, 12, false]);
    expect(older().textContent).toContain('100.00');
  });
});
