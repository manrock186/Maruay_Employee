// @vitest-environment jsdom
// สิทธิ์ดูเงินเดือน — กันไม่ให้การแก้หน้าตาหรือเมนูครั้งไหนทำเรื่องเงินเดือนหลุด หรือทำให้คนที่มีสิทธิ์หายไป
// วิธีจับ: เปิดแอปทั้งตัว 2 รอบด้วยข้อมูลที่เหมือนกันทุกอย่าง ต่างเฉพาะเรื่องเงินเดือน (ชุด A กับ B)
//  · คนไม่มีสิทธิ์ → ทุกหน้า ทุกปุ่ม ทุกการ์ดที่กาง ต้องเหมือนกันทุกตัวอักษร (ยอด ผลรวม และจำนวนนับจึงหลุดไม่ได้)
//  · คนมีสิทธิ์ → ต้องต่างกัน
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { seed, tablesQueried, pushRealtime, rowsOf } from './fakeDb.js';
import { setupWindow, mountApp, walk, pageText, ALL_VIEWS } from './walkApp.js';

vi.mock('../supabase.js', async () => { const f = await import('./fakeDb.js'); return { supabase: f.supabase, fromDB: f.fromDB, toDB: f.toDB }; });
const errors = [];
vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ').slice(0, 300)); });
const crashes = () => errors.filter((e) => !/Not implemented/.test(e)); // jsdom ทำบางอย่างไม่ได้ (เช่น เปิดลิงก์ดาวน์โหลด) ไม่นับ

const VIEWS_LIMITED = ['businesses', 'positions', 'employees', 'orgchart', 'recurringtasks', 'advances', 'contractors', 'roomrent'];
const VIEWS_WITH_PAY = [...VIEWS_LIMITED, 'payroll', 'commission'];
const who = (id, role, business_ids, extra = {}) => ({ id, name: 'ผู้ใช้ทดสอบ', role, business_ids, zone_ids: [], can_manage_payroll: false, allowed_views: null, theme: 'default', ...extra });
const NO_PAY = {
  'ผู้จัดการ 2 ธุรกิจ จำกัดเมนู': who('m1', 'business_manager', ['b1', 'b4'], { allowed_views: VIEWS_LIMITED }),
  'ผู้จัดการทุกธุรกิจ เปิดทุกเมนู': who('m2', 'business_manager', ['b1', 'b2', 'b3', 'b4']),
  'ผู้จัดการที่เปิดเมนูเงินเดือนไว้ แต่ไม่ได้ให้สิทธิ์เงินเดือน': who('m3', 'business_manager', ['b1', 'b2'], { allowed_views: VIEWS_WITH_PAY }),
  'หัวหน้าโซน': who('m4', 'zone_manager', [], { zone_ids: ['z1'] }),
  'ผู้ดูอย่างเดียว': who('m5', 'viewer', []),
};
const PAY = {
  'เจ้าของ': who('o1', 'owner', []),
  'ผู้จัดการที่ได้สิทธิ์เงินเดือน': who('m6', 'business_manager', ['b1', 'b2'], { can_manage_payroll: true }),
};
const PAY_ONLY_VIEWS = ['payroll', 'sso', 'commission', 'pool2', 'advances'];
const PAY_TABLES = ['payrolls', 'payroll_items', 'salary_changes', 'advance_pools', 'commission_pools', 'commission_settings', 'commission_pool2', 'commission_pool2_config', 'employee_sso', 'audit_log'];
const PAY_KEYS = /"(baseSalary|probationSalary|salarySplit|commissionPct|roomFee|holidayQuota|hasSocialSecurity|standardSalary)":/;

let App;
beforeAll(async () => { App = (await import('../App.jsx')).default; await Promise.all(Object.values(import.meta.glob('../pages/*.jsx')).map((load) => load())); }, 60000);

// รันปกติ = กดทุกปุ่มชั้นแรก · FULL=1 npm test = กดปุ่มในหน้าต่างที่เปิดขึ้นมาต่ออีกชั้น (ช้า ใช้ก่อนส่งงานที่แก้หน้าตาเยอะ)
const deep = globalThis.process?.env?.FULL ? 60 : 0;

const run = async (account, set, opts) => {
  setupWindow(opts.width || 390); seed({ account, set, access: opts.access || 'open' });
  const app = await mountApp(App); await app.settle();
  const shots = await walk(app, { deep, ...opts });
  const result = { shots, memory: app.memory(), tables: tablesQueried() };
  await app.close();
  return result;
};
// ทุกชิ้นที่เคยขึ้นจอ (ข้อความ แท็ก ความยาวแถบ ค่าในช่อง) → ชิ้นที่มีในชุดหนึ่งแต่ไม่มีในอีกชุด
const pieces = (r) => { const m = new Map(); r.shots.forEach((s) => s.screen.split(/(?=<)|[>\n|]/).forEach((t) => { if (!m.has(t)) m.set(t, s.where); })); return m; };
const onlyIn = (a, b) => [...a].filter(([t]) => !b.has(t)).map(([t, where]) => `${where} : ${t}`).slice(0, 5);

describe('คนไม่มีสิทธิ์เงินเดือน', () => {
  for (const [name, account] of Object.entries(NO_PAY)) {
    for (const width of account.id === 'm2' ? [390, 900, 1280] : [390]) {
      it(`${name} · จอ ${width} — ไม่มีเรื่องเงินเดือนบนจอเลย แม้ฐานข้อมูลส่งมาให้`, async () => {
        errors.length = 0;
        const businesses = account.business_ids.length ? account.business_ids.slice(0, 1) : ['b1'];
        const a = await run(account, 'A', { width, businesses }); const b = await run(account, 'B', { width, businesses });
        expect(a.shots.length).toBeGreaterThan(20);
        const [pa, pb] = [pieces(a), pieces(b)];
        expect(onlyIn(pa, pb)).toEqual([]); expect(onlyIn(pb, pa)).toEqual([]);
        expect(a.memory).not.toMatch(PAY_KEYS);
        expect(crashes()).toEqual([]);
        expect(a.tables.filter((t) => PAY_TABLES.includes(t))).toEqual([]);
      }, 600000);
    }
  }

  it('หน้าเงินเดือน ประกันสังคม คอมมิชชั่น เบิกเงิน เปิดไม่ได้แม้ถูกสั่งให้ไปตรงๆ', async () => {
    for (const account of Object.values(NO_PAY)) {
      setupWindow(390); seed({ account });
      const app = await mountApp(App); await app.settle();
      for (const v of [...PAY_ONLY_VIEWS, 'auditlog', 'users', 'settings', 'dataforms']) {
        app.setView(v); await app.settle();
        const shown = app.currentView();
        if (shown === v) expect(pageText(), `${account.id} ${v}`).toBe('');
      }
      await app.close();
    }
  }, 60000);

  it('ข้อมูลที่วิ่งเข้ามาสดๆ ก็ถูกตัดเรื่องเงินก่อนเก็บ', async () => {
    const account = NO_PAY['ผู้จัดการทุกธุรกิจ เปิดทุกเมนู'];
    setupWindow(390); seed({ account });
    const app = await mountApp(App); await app.settle();
    pushRealtime('employees', { eventType: 'UPDATE', new: { ...rowsOf('employees')[0], base_salary: 987654 }, old: {} });
    pushRealtime('positions', { eventType: 'UPDATE', new: { ...rowsOf('positions')[0], standard_salary: '987654' }, old: {} });
    await app.settle();
    expect(app.memory()).not.toContain('987654');
    await app.close();
  });
});

describe('คนมีสิทธิ์เงินเดือน', () => {
  for (const [name, account] of Object.entries(PAY)) {
    it(`${name} — ยังเปิดได้และเห็นยอดในทุกหน้าที่ควรเห็น`, async () => {
      setupWindow(390); seed({ account, access: 'rls' });
      const app = await mountApp(App); await app.settle();
      const salary = rowsOf('employees')[0].base_salary.toLocaleString('en-US');
      const text = {};
      for (const v of ALL_VIEWS) { app.setView(v); await app.settle(); await new Promise((r) => { setTimeout(r, 40); }); text[v] = pageText(); }
      PAY_ONLY_VIEWS.filter((v) => v !== 'pool2' || account.role === 'owner').forEach((v) => expect(text[v].trim().length, v).toBeGreaterThan(40));
      expect(text.employees.replace(/[^\d,]/g, ' ').includes(salary) || app.memory().includes(`"baseSalary":${rowsOf('employees')[0].base_salary}`)).toBe(true);
      await app.close();
    }, 60000);
  }

  it('สลับธุรกิจไปมา รวม "ทุกธุรกิจ" ระหว่างเปิดหน้าไหนก็ไม่พัง', async () => {
    errors.length = 0;
    for (const width of [390, 900, 1280]) {
      setupWindow(width); seed({ account: PAY['เจ้าของ'] });
      const app = await mountApp(App); await app.settle();
      for (const v of ALL_VIEWS) for (const b of ['b1', null, 'b4']) { app.setBiz(b); app.setView(v); await app.settle(); expect(crashes(), `${width} ${v} ${b}`).toEqual([]); }
      await app.close();
    }
  }, 120000);
});
