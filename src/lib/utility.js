// ============ สาธารณูปโภค (น้ำ-ไฟ-เน็ต-โทร) สำหรับคอมก้อนที่ 1 ============
// รายจ่าย = บิลที่เลือก (จากฟอร์มค่าน้ำไฟของผู้จัดการตลาด) · รายรับ = เงินที่เก็บจากผู้เช่า (จากฟอร์มผู้เช่าของผู้จัดการอพาร์ตเมนต์)
// กำไร/ขาดทุนสาธารณูปโภค = รายรับ − รายจ่าย  → เอาไปหักกองกลางตาม mode:
//   'excel'   (ค่าตั้งต้น, ตาม Excel เดิม): หัก "รายจ่ายรวม" + หัก "ขาดทุน (รายจ่าย − รายรับ)"  (ถ้ากำไร ส่วนที่ 2 ติดลบ = บวกกลับ เหมือนสูตร Excel)
//   'net'     : หักเฉพาะ (รายจ่าย − รายรับ)
//   'expense' : หักเฉพาะรายจ่ายรวม (ไม่สนรายรับ)
// ค่าที่ใช้ = ยอดของเดือนงวดนั้น · ไม่มี → ยอดเดือนก่อน (ต้องยืนยัน) · งวดที่บันทึกแล้วล็อกตามที่บันทึก (ดู computeUtility)
// config เก็บในตาราง commission_settings.utility (ต่อธุรกิจ ไม่ผูกงวด) — เปลี่ยนรายการที่เลือกได้จากหน้าคอม
import { normalizeFields, isLedgerTable, tableRows, latestCell, periodNum } from './dataForms.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const UTILITY_MODES = [
  { value: 'excel', label: 'แบบ Excel เดิม: หักรายจ่ายรวม + หักส่วนที่ขาดทุน' },
  { value: 'net', label: 'หักเฉพาะส่วนที่ขาดทุน (รายจ่าย − รายรับ)' },
  { value: 'expense', label: 'หักเฉพาะรายจ่ายรวม (ไม่นับรายรับ)' },
];
const refOf = (x) => `${x.formId}.${x.fieldKey}.${x.rowKey || ''}.${x.colKey || ''}`;
// srcKey แบบเดียวกับชิปในหน้าคอม (formId.field.row.col / formId.field) → ใช้เช็ก "เคยใช้คิดคอมแล้ว" ร่วมกัน
const srcKeyOf = (x) => (x.rowKey ? `${x.formId}.${x.fieldKey}.${x.rowKey}.${x.colKey}` : `${x.formId}.${x.fieldKey}`);

// ทุกช่องตัวเลขที่เลือกมาคิดได้ จากฟอร์มที่ส่งมา → [{ ref, formId, formName, fieldKey, rowKey, colKey, label, sub, group, ledger }]
function utilityCandidates(forms) {
  const out = [];
  (forms || []).forEach((form) => {
    normalizeFields(form.fields).forEach((f) => {
      if (f.type === 'number') {
        const x = { formId: form.id, formName: form.name, fieldKey: f.key, rowKey: '', colKey: '', label: f.label || f.key, sub: '', group: f.label || f.key, ledger: false };
        out.push({ ...x, ref: refOf(x) });
        return;
      }
      if (f.type !== 'table' || !(f.rows || []).length) return;
      const numCols = (f.columns || []).filter((c) => c.type === 'number');
      const ledger = isLedgerTable(f);
      (f.rows || []).forEach((r) => numCols.forEach((c) => {
        const label = numCols.length > 1 ? `${r.label} · ${c.label}` : r.label;
        const x = { formId: form.id, formName: form.name, fieldKey: f.key, rowKey: r.key, colKey: c.key, label, sub: r.sub || '', group: r.group || f.label || f.key, ledger };
        out.push({ ...x, ref: refOf(x) });
      }));
    });
  });
  return out;
}

// histories: { [formId]: [{ year, month, answers, status }] } · period: งวดคอม { year, month }
// กติกา (เคาะกับ user 2026-12-01):
//   1) งวด M ใช้ยอดของเดือน M เท่านั้น (ไม่ไปหยิบเดือนถัดไป)
//   2) เดือน M ยังไม่มียอด → ใช้ยอดล่าสุดของเดือนก่อนหน้าแทน (fallback) แต่ต้องกดยืนยันตอนบันทึกคอม
//   3) งวดที่บันทึกคอมแล้ว = จ่ายไปแล้ว → ล็อกยอดตามที่บันทึก (opts.frozen = รายการหักอัตโนมัติที่บันทึกไว้) บิลใหม่มาทีหลังก็ไม่เปลี่ยน
function computeUtility(config, forms, histories, period, opts = {}) {
  const cands = utilityCandidates(forms);
  const byRef = new Map(cands.map((c) => [c.ref, c]));
  const cur = periodNum(period);
  const pk = (p) => `${p.year}-${String(p.month).padStart(2, '0')}`;
  const frozen = Array.isArray(opts.frozen) && opts.frozen.length ? opts.frozen : null;
  const snapshot = frozen ? (frozen.find((d) => d.snapshot)?.snapshot || null) : null;
  // ที่มาที่บันทึกไว้ (srcKey -> srcPeriod) สำหรับงวดเก่าที่บันทึกก่อนมี snapshot
  const savedSrc = new Map();
  (frozen || []).forEach((d) => (d.sources || []).forEach((x) => { if (x.srcKey && x.srcPeriod) savedSrc.set(x.srcKey, x.srcPeriod); }));
  const subsOf = (formId) => histories?.[formId] || [];
  const cellAt = (sel, pkey) => {
    const [y, m] = pkey.split('-').map(Number);
    return latestCell(subsOf(sel.formId).filter((s) => s.year === y && s.month === m), sel.fieldKey, sel.rowKey ? sel.rowKey : null, sel.colKey);
  };
  const valueOf = (sel) => {
    if (frozen) {
      const p = savedSrc.get(srcKeyOf(sel));
      return p ? { cell: cellAt(sel, p), fallback: false } : { cell: null, fallback: false };
    }
    const subs = subsOf(sel.formId);
    const exact = latestCell(subs.filter((s) => periodNum(s) === cur), sel.fieldKey, sel.rowKey ? sel.rowKey : null, sel.colKey);
    if (exact) return { cell: exact, fallback: false };
    const prev = latestCell(subs.filter((s) => periodNum(s) < cur), sel.fieldKey, sel.rowKey ? sel.rowKey : null, sel.colKey);
    return { cell: prev, fallback: !!prev };
  };
  const build = (list, withDivisor) => (list || []).map((sel) => {
    const cand = byRef.get(refOf(sel));
    const { cell, fallback } = valueOf(sel);
    const raw = cell ? r2(cell.value) : 0;
    const divisor = withDivisor ? (Number(sel.divisor) > 0 ? Number(sel.divisor) : 1) : 1;
    return {
      ref: refOf(sel), srcKey: srcKeyOf(sel), missingDef: !cand,
      label: cand?.label || '(ช่องนี้ถูกลบจากฟอร์มแล้ว)', sub: cand?.sub || '', group: cand?.group || '', formName: cand?.formName || '',
      raw, divisor, value: r2(raw / divisor), has: !!cell, fallback,
      period: cell ? { year: cell.year, month: cell.month } : null, status: cell?.status || null,
    };
  });
  // งวดที่บันทึกแล้วและมี snapshot → ใช้ตัวเลขรายบัญชีตามที่บันทึกเป๊ะ (แม้ผู้จัดการแก้ยอดเดือนนั้นทีหลัง)
  const fromSnap = (list) => (list || []).map((x) => {
    const cand = byRef.get(x.ref);
    const [y, m] = String(x.srcPeriod || '').split('-').map(Number);
    return {
      ref: x.ref, srcKey: x.srcKey, missingDef: !cand,
      label: cand?.label || x.label || '(ช่องนี้ถูกลบจากฟอร์มแล้ว)', sub: cand?.sub || '', group: cand?.group || '', formName: cand?.formName || '',
      raw: r2(x.raw), divisor: Number(x.divisor) || 1, value: r2(x.value), has: !!x.srcPeriod, fallback: !!x.fallback,
      period: x.srcPeriod ? { year: y, month: m } : null, status: x.status || 'submitted',
    };
  });
  const expense = snapshot ? fromSnap(snapshot.expense) : build(config?.expense, false);
  const income = snapshot ? fromSnap(snapshot.income) : build(config?.income, true);
  let expenseTotal = r2(expense.reduce((s, x) => s + x.value, 0));
  let incomeTotal = r2(income.reduce((s, x) => s + x.value, 0));
  let net = r2(incomeTotal - expenseTotal); // + = กำไร · − = ขาดทุน
  const mode = snapshot?.mode || (UTILITY_MODES.some((m) => m.value === config?.mode) ? config.mode : 'excel');
  const srcOf = (items) => items.filter((x) => x.has).map((x) => ({ srcKey: x.srcKey, srcPeriod: pk(x.period) }));
  let deductions = [];
  let mismatch = false;
  if (frozen) {
    // ยอดที่หักจริง = ตามที่บันทึก (ไม่คำนวณใหม่)
    deductions = frozen.map((d) => ({ ...d }));
    const savedExp = frozen.find((d) => d.auto === 'utility_expense');
    const savedNet = frozen.find((d) => d.auto === 'utility_net');
    if (!snapshot) {
      if (savedExp && Math.abs(savedExp.amount - expenseTotal) >= 0.005) { mismatch = true; expenseTotal = r2(savedExp.amount); }
      if (savedNet) { const n = r2(-savedNet.amount); if (Math.abs(n - net) >= 0.005) mismatch = true; net = n; incomeTotal = r2(expenseTotal + net); }
    }
  } else if (config?.enabled && (expense.length || income.length)) {
    const snap = {
      mode, expenseTotal, incomeTotal, net,
      expense: expense.map((x) => ({ ref: x.ref, srcKey: x.srcKey, label: x.label, srcPeriod: x.has ? pk(x.period) : null, raw: x.raw, divisor: x.divisor, value: x.value, fallback: x.fallback, status: x.status })),
      income: income.map((x) => ({ ref: x.ref, srcKey: x.srcKey, label: x.label, srcPeriod: x.has ? pk(x.period) : null, raw: x.raw, divisor: x.divisor, value: x.value, fallback: x.fallback, status: x.status })),
    };
    if (mode === 'excel' || mode === 'expense') {
      deductions.push({ auto: 'utility_expense', label: 'ค่าสาธารณูปโภครวม (บิลที่จ่าย)', amount: expenseTotal, sources: srcOf(expense) });
    }
    if (mode === 'excel' || mode === 'net') {
      deductions.push({ auto: 'utility_net', label: net < 0 ? 'สาธารณูปโภคขาดทุน (รายจ่าย − รายรับผู้เช่า)' : 'สาธารณูปโภคกำไร (รายรับผู้เช่า − รายจ่าย) บวกกลับ', amount: r2(-net), sources: srcOf(income) });
    }
    if (deductions.length) deductions[0].snapshot = snap;
  }
  const fallbacks = frozen ? [] : [...expense, ...income].filter((x) => x.fallback);
  return {
    expense, income, expenseTotal, incomeTotal, net, mode, deductions, fallbacks,
    locked: !!frozen, legacyLocked: !!frozen && !snapshot, mismatch,
    missingExpense: expense.filter((x) => !x.has).length, missingIncome: income.filter((x) => !x.has).length,
  };
}

// ฟอร์มที่ config อ้างถึง (ไว้โหลดประวัติ + ซ่อนชิปซ้ำในกล่อง "ข้อมูลจากผู้จัดการ")
const utilityFormIds = (config) => [...new Set([...(config?.expense || []), ...(config?.income || [])].map((x) => x.formId))];

export { UTILITY_MODES, refOf, srcKeyOf, utilityCandidates, computeUtility, utilityFormIds };
