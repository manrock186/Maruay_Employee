// @vitest-environment jsdom
// งวดเดือนร่วมของหน้าเงินเดือน: วันที่ 1–5 เปิดที่เดือนก่อน · เลือกเองแล้วเปลี่ยนหน้าไม่เด้งกลับ · ขึ้นวันใหม่กลับค่าตั้งต้น
import { it, describe, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { setupWindow, mountApp } from './walkApp.js';

vi.mock('../supabase.js', async () => { const f = await import('./fakeDb.js'); return { supabase: f.supabase, fromDB: f.fromDB, toDB: f.toDB }; });
import { defaultPeriod, openingPeriod, rememberPeriod, periodOptions, shiftPeriod } from '../lib/period.js';
import { seed, rowsOf } from './fakeDb.js';

const OWNER = { id: 'o1', name: 'ผู้ใช้ทดสอบ', role: 'owner', business_ids: [], zone_ids: [], can_manage_payroll: false, allowed_views: null, theme: 'default' };
const at = (s) => new Date(`${s}+07:00`);
const P = (year, month) => ({ year, month });
beforeEach(() => sessionStorage.clear());
afterEach(() => vi.useRealTimers());

describe('ค่าตั้งต้น', () => {
  it('1–5 ม.ค. = ธ.ค. ปีก่อน · 6 ม.ค. = ม.ค. ตามเวลาไทย', () => {
    expect(defaultPeriod(at('2026-12-31T23:59:00'))).toEqual(P(2026, 12));
    expect(defaultPeriod(at('2027-01-01T00:10:00'))).toEqual(P(2026, 12));
    expect(defaultPeriod(at('2027-01-05T23:59:00'))).toEqual(P(2026, 12));
    expect(defaultPeriod(at('2027-01-06T00:00:00'))).toEqual(P(2027, 1));
  });
  it('ค่าเฉพาะหน้าใช้หลังวันที่ 5 · ที่เลือกเองมาก่อนเสมอ และหมดเมื่อขึ้นวันใหม่', () => {
    expect(openingPeriod(P(2027, 1), at('2027-01-03T12:00:00'))).toEqual(P(2026, 12));
    expect(openingPeriod(P(2026, 12), at('2027-01-10T12:00:00'))).toEqual(P(2026, 12));
    rememberPeriod(P(2026, 10), at('2027-01-10T12:00:00'));
    expect(openingPeriod(P(2026, 12), at('2027-01-10T18:00:00'))).toEqual(P(2026, 10));
    expect(openingPeriod(undefined, at('2027-01-11T09:00:00'))).toEqual(P(2027, 1));
  });
  it('เลื่อนข้ามปีได้ และรายการครอบเดือนเก่าที่เปิดอยู่', () => {
    expect([shiftPeriod(P(2027, 1), -1), shiftPeriod(P(2026, 12), 1)]).toEqual([P(2026, 12), P(2027, 1)]);
    const o = periodOptions(P(2024, 10), 3, at('2027-01-01T12:00:00'));
    expect([o[0], o.at(-1)]).toEqual([P(2027, 4), P(2024, 10)]);
  });
});

describe('ในแอปจริง', () => {
  beforeAll(async () => { await Promise.all(Object.values(import.meta.glob('../pages/*.jsx')).map((load) => load())); }, 60000); // หน้าโหลดแบบ lazy
  const shown = () => document.querySelector('select[aria-label="งวดเดือน"]')?.value;
  const click = (label) => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent.trim() === label).click();
  const start = async (now) => {
    vi.useFakeTimers({ toFake: ['Date'], now: at(now) });
    setupWindow(1280);
    seed({ account: OWNER, access: 'open' });
    rowsOf('commission_pool2_config').push({ id: 1, sections: [], form_id: null });
    const app = await mountApp((await import('../App.jsx')).default); await app.settle();
    const open = async (v) => { app.setView(v); await app.settle(); await new Promise((r) => { setTimeout(r, 60); }); await app.settle(); return shown(); };
    return { app, open };
  };
  const PAGES = ['payroll', 'commission', 'pool2', 'advances', 'roomrent', 'recurringtasks', 'sso', 'myforms'];
  it('1 ม.ค. ทุกหน้าเปิดที่ ธ.ค. 2569 · กดลูกศรแล้วเดือนตามไปทุกหน้า', async () => {
    const { app, open } = await start('2027-01-01T12:00:00');
    for (const v of PAGES) expect([v, await open(v)]).toEqual([v, '2026-12']);
    await open('commission'); click('เดือนก่อน'); await app.settle();
    for (const v of PAGES) expect([v, await open(v)]).toEqual([v, '2026-11']);
    click('เดือนนี้'); await app.settle();
    expect(await open('payroll')).toBe('2027-1');
    await app.close();
  }, 60000);
  it('6 ม.ค. หน้าเงินเดือนและคอมเปิดที่ ม.ค. 2570', async () => {
    const { app, open } = await start('2027-01-06T09:00:00');
    for (const v of ['payroll', 'commission', 'pool2', 'advances']) expect([v, await open(v)]).toEqual([v, '2027-1']);
    expect(await open('sso')).toBe('2026-12');
    await app.close();
  }, 60000);
});
