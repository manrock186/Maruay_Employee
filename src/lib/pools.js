// ============ COMMISSION (คอมมิชชั่น) ============
// กองกลางคอม = กำไร POS − ผลรวมรายการหัก
function commissionPoolValue(pool) {
  if (!pool) return 0;
  const ded = (pool.deductions || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
  return (Number(pool.posProfit) || 0) - ded;
}
// ยอดคอมของพนักงานคนหนึ่งในงวด (จาก entries ที่บันทึกไว้)
function commissionForEmployee(pool, employeeId) {
  if (!pool) return 0;
  const e = (pool.entries || []).find((x) => x.employeeId === employeeId);
  return e ? ((Number(e.amount) || 0) + (Number(e.amount2) || 0)) : 0;
}

// ============ ROOM RENT (ค่าห้องพนักงานจากมิเตอร์) ============
// ยอดรวมต่อห้อง = ค่าเช่า + เหมาน้ำ + (มิเตอร์ใหม่ − เก่า) × เรต
function roomTotal(room) {
  const units = Math.max(0, (Number(room.meterCurr) || 0) - (Number(room.meterPrev) || 0));
  const elec = units * (Number(room.elecRate) || 0);
  const rent = Number(room.rent != null ? room.rent : room.fixedExtra) || 0;
  return rent + (Number(room.waterFlat) || 0) + elec;
}
function roomUnits(room) { return Math.max(0, (Number(room.meterCurr) || 0) - (Number(room.meterPrev) || 0)); }
// map employeeId -> ค่าห้องที่ต้องหัก (หารเท่าตามจำนวนคนในห้อง)
function roomRentMapFromPool(pool) {
  const m = {};
  (pool?.rooms || []).forEach((r) => {
    const occ = (r.occupantIds || []).filter(Boolean);
    if (!occ.length) return;
    const share = roomTotal(r) / occ.length;
    occ.forEach((id) => { m[id] = (m[id] || 0) + share; });
  });
  Object.keys(m).forEach((k) => { m[k] = Math.round(m[k] * 100) / 100; });
  return m;
}
// ธุรกิจที่พนักงานจ่ายค่าห้องหอพักกับผู้รับผิดชอบของเขาเอง ไม่หักในเงินเดือนตลาดมารวย
const DORM_SELF_PAY_BUSINESS_IDS = ['7223f5a3-f7c1-4fe6-8187-5de815e29f4d']; // ฟอเรสอพาร์ทเมนท์ + มารวยมอลล์ (ในแอปอยู่ใต้ฟอเรส)
function withoutSelfPayDorm(map, employees) {
  const skip = new Set((employees || []).filter((e) => DORM_SELF_PAY_BUSINESS_IDS.includes(e.businessId)).map((e) => e.id));
  return Object.fromEntries(Object.entries(map || {}).filter(([id]) => !skip.has(id)));
}
// แถวเงินเดือนที่ไม่มีตัวเลขอะไรเลย — คนต่างธุรกิจที่เหลือแต่แถวเปล่าไม่ต้องขึ้นในตาราง/รายงาน
const isEmptyPayroll = (p, items) => !['baseSalary', 'commission', 'roomFee', 'socialSecurity', 'paidViaCompany', 'lateDeduction'].some((k) => Number(p?.[k])) && !(items || []).some((i) => Number(i.amount));
// ค่าห้องในแถวเงินเดือนไม่ตรงกับหน้าค่าห้องงวดนั้น (เทียบระดับสตางค์) · poolAmt null/undefined = คนนี้ไม่อยู่ในหน้าค่าห้อง → ไม่เทียบ
// เกิดเมื่อแถวเงินเดือนถูกสร้างก่อนตั้ง/แก้มิเตอร์ในหน้าค่าห้อง (ค่าห้องเติมให้เฉพาะตอนสร้างแถวใหม่)
function roomFeeDiffers(poolAmt, current) {
  if (poolAmt == null) return false;
  return Math.round((Number(current) || 0) * 100) !== Math.round((Number(poolAmt) || 0) * 100);
}

// ---- ค่าจ้างงานเสริมประจำเก็บแยกตาราง recurring_task_pay (RLS: เฉพาะคนมีสิทธิ์เงินเดือน) ----
// tasks ใน DB ไม่มีเงิน (id/name/headcount/assignments[].empId) · แถว pay: { taskId, empId ('' = ค่าตั้งต้นของงาน), amount }
// แยกเงินออกจาก tasks ก่อนบันทึก → { tasks (ไม่มีเงิน), pay (แถวที่จะเขียนลงตาราง pay) }
function splitRecurringPay(tasks) {
  const clean = [], pay = [];
  (tasks || []).forEach((t) => {
    const { defaultPay, ...rest } = t;
    const def = Number(defaultPay) || 0;
    if (def) pay.push({ taskId: t.id, empId: '', amount: def });
    const assignments = (t.assignments || []).map((a) => {
      const { amount, ...ar } = a || {};
      if (ar.empId && amount != null && amount !== '' && Number.isFinite(Number(amount))) pay.push({ taskId: t.id, empId: ar.empId, amount: Number(amount) });
      return ar;
    });
    clean.push({ ...rest, assignments });
  });
  return { tasks: clean, pay };
}
// รวมแถว pay กลับเข้า tasks ให้โค้ดส่วนอื่น (หน้างานเสริม, เงินเดือน) ใช้รูปเดิม: defaultPay + assignments[].amount
function mergeRecurringPay(tasks, payRows) {
  const byTask = {};
  (payRows || []).forEach((r) => {
    const b = (byTask[r.taskId] ||= { def: null, emp: {} });
    if (!r.empId) b.def = Number(r.amount) || 0; else b.emp[r.empId] = Number(r.amount) || 0;
  });
  return (tasks || []).map((t) => {
    const b = byTask[t.id] || { def: null, emp: {} };
    return { ...t, defaultPay: b.def ?? 0, assignments: (t.assignments || []).map((a) => ({ ...a, amount: a?.empId && b.emp[a.empId] != null ? b.emp[a.empId] : null })) };
  });
}

// แปลงพูล "งานเสริมประจำ" → map: empId -> [{ label, amount }] (ค่าจ้างต่อคน ที่จะบวกเข้าเงินเดือน)
function recurringTaskMapFromPool(pool) {
  const m = {};
  (pool?.tasks || []).forEach((t) => {
    const name = (t.name || '').trim() || 'งานเสริมประจำ';
    (t.assignments || []).forEach((a) => {
      if (!a || !a.empId) return;
      const amt = a.amount != null && a.amount !== '' ? Number(a.amount) : (Number(t.defaultPay) || 0);
      if (!amt) return;
      (m[a.empId] ||= []).push({ label: name, amount: Math.round(amt * 100) / 100 });
    });
  });
  return m;
}

// งานเสริมประจำของพนักงานคนหนึ่งที่ "ยังไม่อยู่" ในรายการ bonus_task ของงวด (เทียบด้วยชื่อรายการ)
// ใช้กับแถวเงินเดือนที่สร้างไว้ก่อนตั้งงานเสริมประจำของเดือนนั้น — ตอนสร้างแถวจึงไม่ได้ถูกเติมให้
function missingRecurringTasks(tasks, items) {
  const have = new Set((items || []).filter((i) => i.kind === 'bonus_task').map((i) => (i.label || '').trim()));
  return (tasks || []).filter((t) => !have.has((t.label || '').trim()));
}

// แปลงพูล "เบิกเงิน" → map: empId -> ยอดเบิกรวม (ที่จะไปหักในเงินเดือน)
function advanceMapFromPool(pool) {
  const m = {};
  (pool?.entries || []).forEach((e) => {
    if (!e || !e.empId) return;
    const amt = Number(e.amount) || 0;
    if (!amt) return;
    m[e.empId] = (m[e.empId] || 0) + amt;
  });
  Object.keys(m).forEach((k) => { m[k] = Math.round(m[k] * 100) / 100; });
  return m;
}

// ยอดเบิกในเงินเดือนเทียบกับหน้าเบิกเงินงวดนั้น → null = ตรง/คนนี้ไม่มีในหน้าเบิกเงิน · { from, to } = ไม่ตรง
// รวมทุกรายการชนิด advance (บางคนตั้งชื่อรายการเองในโหมดรายคน)
const advanceTotal = (items) => Math.round((items || []).filter((i) => i.kind === 'advance').reduce((t, i) => t + (Number(i.amount) || 0), 0) * 100) / 100;
function advanceDiff(poolAmt, items) {
  if (!poolAmt) return null;
  const from = advanceTotal(items);
  return Math.round(from * 100) === Math.round(Number(poolAmt) * 100) ? null : { from, to: Number(poolAmt) };
}
// เติมรายการ 'เบิกล่วงหน้า' ให้ยอดรวมเท่าหน้าเบิกเงิน — ใช้เฉพาะตอนหักขาด · รายการเบิกชื่ออื่นคงไว้
function fillAdvance(items, poolAmt, label = 'เบิกล่วงหน้า') {
  const rest = (items || []).filter((i) => !(i.kind === 'advance' && i.label === label));
  const amount = Math.round((Number(poolAmt) - advanceTotal(rest)) * 100) / 100;
  return amount > 0 ? [...rest, { kind: 'advance', label, amount }] : items;
}

export {
  DORM_SELF_PAY_BUSINESS_IDS,
  withoutSelfPayDorm,
  isEmptyPayroll,
  advanceDiff,
  fillAdvance,
  commissionPoolValue,
  commissionForEmployee,
  roomTotal,
  roomUnits,
  roomRentMapFromPool,
  roomFeeDiffers,
  splitRecurringPay,
  mergeRecurringPay,
  recurringTaskMapFromPool,
  missingRecurringTasks,
  advanceMapFromPool,
};
