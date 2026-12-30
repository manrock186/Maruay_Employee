// @vitest-environment jsdom
// หน้าบิลน้ำไฟเปิดมาที่เดือนปัจจุบันตามเวลาไทย · "ล้างตัวกรอง" = ทุกเดือน
import { it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { setupWindow } from './walkApp.js';

const meters = [{ id: 'm1', site: 'ที่ทดสอบ', kind: 'electric', label: 'ก', sortOrder: 1 }];
const bill = (periodYear, periodMonth, status) => ({ id: `${periodYear}-${periodMonth}`, meterId: 'm1', periodYear, periodMonth, amount: 100, status, dueDate: '2026-12-31', checkedSource: 'manual' });
vi.mock('../supabase.js', () => ({ supabase: {}, fromDB: (x) => x, toDB: (x) => x }));
vi.mock('../lib/utilityBillsDb.js', () => ({ utilityBills: { listAll: async () => ({ meters, bills: [bill(2026, 12, 'unpaid'), bill(2026, 11, 'paid')], files: [] }) } }));

let root;
const wait = () => new Promise((r) => { setTimeout(r, 40); });
const open = async (now, width) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  setupWindow(width);
  document.body.innerHTML = '<div id="root"></div>';
  const { UtilityBillsPage } = await import('../pages/UtilityBillsPage.jsx');
  root = createRoot(document.getElementById('root'));
  root.render(React.createElement(UtilityBillsPage)); await wait();
};
const picked = () => ['เดือน', 'ปี'].map((l) => document.querySelector(`select[aria-label="${l}"]`)).map((s) => s.selectedOptions[0].textContent);
const months = () => [...document.querySelectorAll('section > button[aria-expanded] span.text-lg.leading-snug')].map((x) => x.textContent);
afterEach(() => { root.unmount(); vi.useRealTimers(); });

for (const width of [390, 1280]) {
  it(`จอ ${width} · ธันวาคม → ล้างตัวกรอง = ทุกเดือน`, async () => {
    await open('2026-12-31T05:00:00+07:00', width);
    expect([picked(), months()]).toEqual([['ธันวาคม', '2569'], ['ธันวาคม 2569']]);
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'ล้างตัวกรอง').click(); await wait();
    expect([picked(), months()]).toEqual([['ทุกเดือน', 'ทุกปี'], ['ธันวาคม 2569', 'พฤศจิกายน 2569']]);
  });
  it(`จอ ${width} · เที่ยงคืนครึ่งวันปีใหม่ตามเวลาไทย = มกราคม 2570`, async () => {
    await open('2027-01-01T00:30:00+07:00', width);
    expect([picked(), months()]).toEqual([['มกราคม', '2570'], ['มกราคม 2570']]);
    expect(document.body.textContent).toContain('ยังไม่มา');
  });
}
