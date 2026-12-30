// ฐานข้อมูลจำลองสำหรับทดสอบสิทธิ์ดูเงินเดือน · ชื่อและตัวเลขทั้งหมดแต่งขึ้น ไม่ใช่ข้อมูลจริง
// "open" = จำลองว่า RLS ปล่อยทุกแถวให้ทุกบัญชี → พิสูจน์ว่าหน้าจออย่างเดียวก็ซ่อนได้ · "rls" = กรองแบบกฎของจริง
const camel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
export const fromDB = (r) => (!r ? r : Array.isArray(r) ? r.map(fromDB) : Object.fromEntries(Object.entries(r).map(([k, v]) => [camel(k), v])));
export const toDB = (o) => {
  if (!o) return o;
  return Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'id' && k !== 'createdAt').map(([k, v]) => [k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()), v]));
};

let db = {};
let me = null;
let mode = 'open';
let seq = 0;
let queried = [];
let realtime = {};
export const tablesQueried = () => [...new Set(queried)].sort();
export const pushRealtime = (table, payload) => (realtime[table] || []).forEach((fn) => fn(payload));
export const rowsOf = (table) => db[table] || [];

const PAY_TABLES = ['payrolls', 'payroll_items', 'salary_changes', 'advance_pools', 'commission_pools', 'commission_settings', 'commission_pool2', 'commission_pool2_config', 'employee_sso', 'employee_sso_documents', 'employee_sso_hospital_changes', 'recurring_task_pay'];
const visible = (table) => (r) => {
  if (mode === 'open' || me.role === 'owner') return true;
  if (table === 'audit_log' || PAY_TABLES.includes(table)) return me.role === 'business_manager' && me.can_manage_payroll && table !== 'audit_log' && (!r.business_id || me.business_ids.includes(r.business_id));
  if (table === 'user_profiles') return r.id === me.id;
  if (table === 'data_forms') return r.assignee_user_id === me.id;
  if (table === 'data_form_submissions') return (db.data_forms || []).some((f) => f.id === r.form_id && f.assignee_user_id === me.id);
  if (table === 'notifications') return r.type !== 'pending_raise' && (!r.business_id || me.business_ids.includes(r.business_id));
  if (table === 'businesses') return me.business_ids.includes(r.id);
  if (table === 'employees') return [r.business_id, ...(r.additional_business_ids || [])].some((b) => me.business_ids.includes(b));
  return !r.business_id || me.business_ids.includes(r.business_id);
};

class Query {
  constructor(table) { this.table = table; this.filters = []; this.op = 'select'; queried.push(table); }
  select() { return this; } order() { return this; } or() { return this; } not() { return this; }
  limit(n) { this.max = n; return this; }
  range(a, b) { this.span = [a, b]; return this; }
  where(f) { this.filters.push(f); return this; }
  eq(k, v) { return this.where((r) => r[k] === v); }
  neq(k, v) { return this.where((r) => r[k] !== v); }
  in(k, v) { return this.where((r) => v.includes(r[k])); }
  lt(k, v) { return this.where((r) => r[k] < v); }
  lte(k, v) { return this.where((r) => r[k] <= v); }
  gt(k, v) { return this.where((r) => r[k] > v); }
  gte(k, v) { return this.where((r) => r[k] >= v); }
  is(k, v) { return this.where((r) => (r[k] ?? null) === v); }
  insert(d) { this.op = 'insert'; this.data = [].concat(d); return this; }
  upsert(d) { this.op = 'upsert'; this.data = [].concat(d); return this; }
  update(d) { this.op = 'update'; this.data = d; return this; }
  delete() { this.op = 'delete'; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  run() {
    const rows = (db[this.table] ||= []);
    const hit = (r) => visible(this.table)(r) && this.filters.every((f) => f(r));
    let out;
    if (this.op === 'insert' || this.op === 'upsert') {
      out = this.data.map((d) => { const old = d.id && rows.find((r) => r.id === d.id); if (old) return Object.assign(old, d); const n = { id: `new${++seq}`, created_at: '2026-01-01T00:00:00Z', ...d }; rows.push(n); return n; });
    } else if (this.op === 'update') { out = rows.filter(hit); out.forEach((r) => Object.assign(r, this.data)); }
    else if (this.op === 'delete') { out = rows.filter(hit); db[this.table] = rows.filter((r) => !hit(r)); }
    else out = rows.filter(hit);
    if (this.span) out = out.slice(this.span[0], this.span[1] + 1);
    if (this.max) out = out.slice(0, this.max);
    out = JSON.parse(JSON.stringify(out));
    return { data: this.one ? out[0] || null : out, error: null, count: out.length };
  }
  then(ok, bad) { return Promise.resolve().then(() => this.run()).then(ok, bad); }
}

const channel = { on(_e, f, fn) { if (f?.table) (realtime[f.table] ||= []).push(fn); return channel; }, subscribe() { return channel; } };
export const supabase = {
  from: (t) => new Query(t),
  rpc: async () => ({ data: null, error: null }),
  channel: () => channel,
  removeChannel() {},
  functions: { invoke: async () => ({ data: null, error: null }) },
  auth: {
    signOut: async () => ({}),
    getSession: async () => ({ data: { session: { user: { id: me.id, email: 'demo@example.com', user_metadata: {} } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: '#' }, error: null }) }) },
};

const at = (days) => new Date(Date.now() + days * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
const BIZ = ['b1', 'b2', 'b3', 'b4'];

// set = 'A' | 'B' : คนและงานเหมือนกันทุกอย่าง ต่างกันเฉพาะ "เรื่องเงินเดือน" (ยอด จำนวนแถว สถานะปิดงวด)
// ถ้าบัญชีที่ไม่มีสิทธิ์เห็นหน้าจอ A กับ B ต่างกันแม้ตัวอักษรเดียว = มีเรื่องเงินเดือนหลุดออกมา
export function seed({ account, set = 'A', access = 'open' }) {
  mode = access; seq = 0; queried = []; realtime = {};
  const B = set === 'B';
  let n = B ? 53117 : 71013;
  const amt = () => { n += B ? 211 : 137; return n; };
  const now = new Date();
  const periods = [0, 1, 2].map((i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { y: d.getFullYear(), m: d.getMonth() + 1 }; });

  const businesses = BIZ.map((id, i) => ({ id, name: `ธุรกิจทดสอบ ${i + 1}`, created_at: `2026-01-0${i + 1}` }));
  const zones = BIZ.map((b, i) => ({ id: `z${i + 1}`, business_id: b, name: `โซนทดสอบ ${i + 1}` }));
  const positions = BIZ.map((b, i) => ({ id: `p${i + 1}`, business_id: b, name: `ตำแหน่งทดสอบ ${i + 1}`, department: 'ปฏิบัติการ', target_headcount: 4, standard_salary: String(amt()) }));
  const employees = BIZ.flatMap((b, i) => [0, 1, 2].map((k) => ({
    id: `e${i + 1}${k}`, business_id: b, zone_id: `z${i + 1}`, position_id: `p${i + 1}`, manager_id: k ? `e${i + 1}0` : null,
    additional_business_ids: k === 1 ? [BIZ[(i + 1) % 4]] : [], name: `พนักงาน ${i + 1}-${k}`, nickname: `ชื่อเล่น${i + 1}${k}`, employee_number: `T${i + 1}${k}`,
    nationality: k === 2 ? 'myanmar' : 'thai', start_date: '2025-01-05', birth_date: '1990-06-15', photo: null, phone: null, status: k === 2 && i === 0 ? 'resigned' : 'active',
    resigned_date: k === 2 && i === 0 ? at(-20) : null, on_probation: k === 1, probation_months: 3, probation_salary: amt(), base_salary: amt(), room_fee: amt(), commission_pct: B ? 7.31 : 3.77,
    holiday_quota: B ? 9 : 6, has_social_security: !B, salary_split: k === 1 ? { [b]: amt(), [BIZ[(i + 1) % 4]]: amt() } : null,
    has_passport: k === 2, has_work_permit: k === 2, passport_expiry: k === 2 ? at(20) : null, created_at: `2026-02-0${k + 1}`,
  })));
  const payrolls = employees.filter((e, i) => e.status === 'active' && !(B && i % 3 === 0)).flatMap((e) => periods.map((p, pi) => ({
    id: `pr-${e.id}-${pi}`, employee_id: e.id, business_id: e.business_id, period_year: p.y, period_month: p.m, base_salary: amt(), salary_rate: amt(), daily_rate: amt(), commission: amt(),
    holiday_quota: 4, holiday_work_days: B ? 1 : 2, holiday_days_taken: 1, late_deduction: amt(), social_security: amt(), social_security_employer: amt(), social_security_wage_base: amt(), room_fee: amt(), paid_via_company: amt(),
    status: pi === 0 ? (B ? 'finalized' : 'draft') : 'finalized', updated_at: at(-1),
  })));
  const notifications = [
    { id: 'n1', type: 'pending_raise', title: `ปรับเงินเดือน ${amt()}`, business_id: 'b1' },
    { id: 'n2', type: 'payroll_incomplete', title: `ยังไม่ปิดงวดเงินเดือน ${B ? 3 : 8} คน`, business_id: 'b1' },
    { id: 'n3', type: 'payroll_incomplete', title: `ยังไม่ปิดงวดเงินเดือน ${B ? 2 : 5} คน`, business_id: 'b2' },
    ...(B ? [{ id: 'n4', type: 'pending_raise', title: `ปรับเงินเดือน ${amt()}`, business_id: 'b2' }] : []),
    { id: 'n5', type: 'passport_expiry', title: 'พาสปอร์ตใกล้หมดอายุ', business_id: 'b1' },
    { id: 'n6', type: 'vacant_position', title: 'ตำแหน่งยังว่าง', business_id: 'b4' },
  ].map((r) => ({ severity: 'warning', body: '', dedupe_key: r.id, created_at: '2026-03-01T00:00:00Z', user_id: null, resolved_at: null, zone_id: null, ...r }));
  const pool = (extra) => BIZ.flatMap((b, i) => periods.map((p, pi) => ({ id: `${b}-${pi}`, business_id: b, period_year: p.y, period_month: p.m, note: null, ...extra(b, i, pi) })));
  db = {
    businesses, zones, positions, employees, payrolls, notifications,
    notification_reads: [], display_order: [], public_holidays: [], employee_documents: [], user_profiles: [account],
    app_settings: [{ id: 1, expiry_warn_months: 2, birthday_notify_enabled: true, birthday_warn_days: 7 }],
    payroll_items: payrolls.flatMap((p, i) => (B && i % 2 ? [] : [{ id: `it-${p.id}`, payroll_id: p.id, kind: 'bonus', label: 'โบนัส', amount: amt() }, { id: `id-${p.id}`, payroll_id: p.id, kind: 'deduct', label: 'หักอื่น', amount: amt() }])),
    salary_changes: employees.slice(0, B ? 6 : 9).map((e, i) => ({ id: `sc${i}`, employee_id: e.id, business_id: e.business_id, effective_date: at(i % 2 ? 30 : -40), old_salary: amt(), new_salary: amt(), reason: 'annual', status: i % 2 ? 'pending' : 'applied', created_at: at(-60) })),
    advance_pools: pool((b, i) => ({ entries: [{ id: `ad${i}`, empId: `e${i + 1}0`, amount: amt(), date: at(-3) }] })),
    commission_pools: pool((b, i) => ({ pos_profit: amt() * 10, deductions: [{ label: 'รายการหัก', amount: amt() }], entries: [{ employeeId: `e${i + 1}0`, pct: B ? 5 : 8, amount: amt(), amount2: amt() }], pos_items: null })),
    commission_settings: BIZ.map((b) => ({ business_id: b, utility: null, fixed_deductions: [] })),
    commission_pool2: [], commission_pool2_config: [],
    recurring_task_pools: pool((b, i) => ({ tasks: [{ id: `t${i}`, name: 'งานเสริมทดสอบ', headcount: 1, assignments: [{ empId: `e${i + 1}0` }] }] })),
    recurring_task_pay: pool((b, i) => ({ pool_id: null, i })).map((r) => ({ pool_id: r.id, task_id: `t${r.i}`, emp_id: '', amount: amt() })),
    room_rent_pools: pool((b, i) => ({ rooms: [{ id: `r${i}`, roomNo: `10${i}`, rent: 1500, waterFlat: 100, elecRate: 7, meterPrev: 10, meterCurr: 20, occupantIds: [`e${i + 1}0`] }] })),
    employee_sso: employees.slice(0, B ? 4 : 8).map((e) => ({ id: `s${e.id}`, employee_id: e.id, business_id: e.business_id, status: 'active', registered_date: '2025-02-01', hospital_id: 'h1' })),
    sso_hospitals: [{ id: 'h1', name: 'โรงพยาบาลทดสอบ', is_active: true }],
    sso_rates: [{ id: 'sr1', effective_from: '2026-01-01', rate_employee: 5, rate_employer: 5, wage_min: 1650, wage_max: 17500 }],
    audit_log: [{ id: 'a1', table_name: 'payrolls', action: 'UPDATE', actor_name: 'ผู้ใช้ทดสอบ', label: `เงินเดือน ${amt()}`, data: {}, created_at: at(-1) }],
    data_forms: [{ id: 'f1', name: 'แบบฟอร์มทดสอบ', active: true, assignee_user_id: account.id, period_offset: 0, due_day: 5, sort_order: 1, fields: [{ id: 'q1', label: 'ช่องทดสอบ', type: 'number' }] }],
    data_form_submissions: [],
    contractors: [{ id: 'c1', business_id: 'b1', name: 'ช่างทดสอบ' }],
  };
  me = account;
}
