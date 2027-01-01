import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Users, Plus, Edit2, X, Layers, Calendar, Save, CheckCircle2, Clock, FileText, Wallet, Calculator, TrendingUp, TrendingDown, Sparkles, GripVertical, AlertTriangle, ChevronDown, Printer, PencilLine, KeyRound, ShieldCheck, UserPlus, List } from 'lucide-react';
import { businessPositionId, businessBaseSalary, payrollBaseSalaryForBiz, salaryRateForBiz } from '../lib/business.js';
import { dispName, isActive } from '../lib/format.js';
import { monthlyHolidayQuota, holidayQuotaHint, isCalendarScheme } from '../lib/holidays.js';
import { useIsMobile, useDragReorder, dragClass, rowDragClass, cellDropClass } from '../lib/hooks.js';
import { NO_DEPT, employeeDepartment } from '../lib/order.js';
import { MONTH_NAMES, payMonthLabel, fmtMoney, fmt, computePayroll, buildPayrollDraft } from '../lib/payroll.js';
import { usePayPeriod } from '../lib/period.js';
import { PeriodPicker } from '../components/PeriodPicker.jsx';
import { ssoForPayroll, ssoHint, ssoManaged } from '../lib/socialSecurity.js';
import { useSso, sso } from '../lib/sso.js';
import { roomRentMapFromPool, roomFeeDiffers, recurringTaskMapFromPool, missingRecurringTasks, advanceMapFromPool, advanceDiff, fillAdvance, withoutSelfPayDorm, isEmptyPayroll } from '../lib/pools.js';
import { commissionEntryTotal } from '../lib/commission.js';
import { printPayslip, printPayslips, printPayrollRegister } from '../lib/print.js';
import { isProbationPeriod, probationCycle, effectiveBaseSalary, daysInMonth, prorationFactor, payrollBaseSalary } from '../lib/probation.js';
import { FormField, EmptyState, PageHeader, Avatar, EditorRow, Ring, StackSection, StatusChip } from '../ui/index.jsx';

// ข้อความสรุปหยุดเกิน/ขาดของงวด (ใช้ทั้งโหมดกรอกเร็วและรายคน)
//   excess > 0 → "เกิน 1.5 วัน → หัก 550.00"  ·  excess < 0 → "ขาด 1 วัน → เพิ่ม 366.67"  ·  0 → "ตรงโควต้า"
function holidayBalanceText(h, short = false) {
  const days = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
  const whole = (n) => Math.round(n).toLocaleString('th-TH'); // แบบย่อตัดทศนิยม ให้พอดีคอลัมน์แคบ
  if (h.excess > 0) return short ? `เกิน ${days(h.excess)} −${whole(h.deduction)}` : `เกิน ${days(h.excess)} วัน → หัก ${fmtMoney(h.deduction)} ฿`;
  if (h.excess < 0) return short ? `ขาด ${days(-h.excess)} +${whole(h.credit)}` : `ขาด ${days(-h.excess)} วัน → เพิ่ม ${fmtMoney(h.credit)} ฿`;
  return short ? 'ครบ' : 'ตรงโควต้า — ไม่มีผลกับเงิน';
}
const holidayTone = (h) => (h.excess > 0 ? 'text-red-600' : h.excess < 0 ? 'text-emerald-700' : 'text-stone-400');
// จำนวนวันสำหรับแสดงผล: 1 → "1", 1.5 → "1.5" (ตัดเศษทศนิยมลอยๆ เช่น 0.0999…)
const fmtDaysUI = (n) => String(Math.round((Number(n) || 0) * 100) / 100);
// ค่าที่จะบันทึกลงช่อง "หยุดจริง": ช่องว่าง = ยังไม่ได้กรอก → ใช้โควต้า (ถือว่าหยุดครบ ไม่มีผลกับเงิน)
// ถ้าปล่อยให้ว่าง = 0 จะกลายเป็น "หยุดน้อยกว่าสิทธิ" แล้วได้เงินเพิ่มเท่าโควต้าโดยไม่ตั้งใจ
// กลุ่มพิเศษท้ายตาราง: คนสังกัดธุรกิจอื่นที่ต้องรับ/จ่ายกับธุรกิจนี้ (งานเสริมที่นี่ · พักหอของธุรกิจนี้)
const GUEST_GROUP = '__guest__';
const GUEST_GROUP_NAME = 'ต่างธุรกิจ — รับเงินกับธุรกิจนี้';
const takenOrQuota = (taken, quota) => ((taken === '' || taken == null) ? Math.max(0, Number(quota) || 0) : Math.max(0, Number(taken) || 0));

function PayrollPage({ businesses, positions, employees, activeBusinessId, canReorder, deptOrder, publicHolidays = [], dormBusinessId = null, ops }) {
  const { year, month, setPeriod } = usePayPeriod();
  const [payrolls, setPayrolls] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);
  const [reload, setReload] = useState(0);
  // มีค่าที่พิมพ์ค้างยังไม่บันทึกไหม — ถ้ามี ห้ามดึงข้อมูลใหม่ทับ (ไม่งั้นที่พิมพ์ไว้หาย)
  const dirtyRef = useRef(false);
  const lastVisibleFetchRef = useRef(Date.now());
  const [mode, setMode] = useState('quick'); // 'quick' | 'list'
  const [showPrintSlips, setShowPrintSlips] = useState(false);
  const [commissionPool, setCommissionPool] = useState(null);
  const [roomRentPool, setRoomRentPool] = useState(null);
  const [recurringTaskPool, setRecurringTaskPool] = useState(null);
  const [advancePool, setAdvancePool] = useState(null);
  // ประกันสังคม: เรท + ทะเบียน (ต่อพนักงาน×ธุรกิจ) — คำนวณจากตรงนี้ที่เดียว
  const ssoData = useSso();
  const [ssoBusy, setSsoBusy] = useState(false);
  const ssoCalc = useCallback((employeeId, payrollLike) => ssoForPayroll({
    rates: ssoData.rates, regs: ssoData.regs,
    business: businesses.find((b) => b.id === activeBusinessId),
    employeeId, businessId: activeBusinessId, year, month, payroll: payrollLike,
  }), [ssoData.rates, ssoData.regs, businesses, activeBusinessId, year, month]);

  // พนักงานในธุรกิจนี้ — คนทำงานอยู่ + คนลาออกที่ยังมีงวดค้างจ่ายในเดือนนี้
  const payrollEmpIds = useMemo(() => new Set(payrolls.map((p) => p.employeeId)), [payrolls]);
  const bizEmployees = useMemo(() => {
    if (!activeBusinessId) return [];
    return employees.filter((e) => {
      // รวมพนักงานที่สังกัดธุรกิจนี้ (หลัก หรือ ธุรกิจเพิ่มเติม) — จ่ายเงินเดือนแยกต่อธุรกิจ
      const inBiz = e.businessId === activeBusinessId || (e.additionalBusinessIds || []).includes(activeBusinessId);
      if (!inBiz) return false;
      // ทำงานอยู่ → แสดงเสมอ / ลาออกแล้ว → แสดงเฉพาะถ้ามีงวด payroll ในเดือนนี้
      return isActive(e) || payrollEmpIds.has(e.id);
    });
  }, [employees, activeBusinessId, payrollEmpIds]);

  // โหลด payroll ของงวดนี้
  useEffect(() => {
    if (!activeBusinessId) { setPayrolls([]); setItems([]); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      // ยิงพร้อมกัน (เดิมรอทีละอัน 6 รอบ) — รายการ (items) ต้องรู้ id ของเงินเดือนก่อน จึงต่อท้ายเงินเดือนตัวเดียว
      const [[ps, its], pool, rrPool, rtPool, advPool] = await Promise.all([
        ops.payroll.listByPeriod(activeBusinessId, year, month)
          .then(async (rows) => [rows, await ops.payrollItem.listByPayrolls(rows.map((p) => p.id))]),
        ops.commission.getByPeriod(activeBusinessId, year, month),
        ops.roomRent.getByPeriod(year, month),
        ops.recurringTask.getByPeriod(activeBusinessId, year, month),
        ops.advance.getByPeriod(activeBusinessId, year, month),
      ]);
      if (cancelled) return;
      setPayrolls(ps); setItems(its); setCommissionPool(pool); setRoomRentPool(rrPool); setRecurringTaskPool(rtPool); setAdvancePool(advPool); setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [activeBusinessId, year, month, reload]);

  const payrollByEmp = useMemo(() => {
    const m = {}; payrolls.forEach((p) => { m[p.employeeId] = p; }); return m;
  }, [payrolls]);
  const itemsByPayroll = useMemo(() => {
    const m = {}; items.forEach((i) => { (m[i.payrollId] ||= []).push(i); }); return m;
  }, [items]);
  const commissionMap = useMemo(() => {
    // entry ใหม่มี final (หลังหักวันหยุด+แบ่งในแผนก) · entry เก่าใช้ คอม1+คอม2
    const m = {}; (commissionPool?.entries || []).forEach((e) => { m[e.employeeId] = commissionEntryTotal(e); }); return m;
  }, [commissionPool]);
  // หอพักพนักงานเป็นของธุรกิจเดียว (app_settings) → ค่าห้องหักเฉพาะในเงินเดือนธุรกิจนั้น
  // ธุรกิจอื่นไม่หัก (คนของเขาที่พักหอ ไปขึ้นในกลุ่ม "ต่างธุรกิจ" ของธุรกิจเจ้าของหอแทน) · ยังไม่ตั้งเจ้าของ = หักทุกธุรกิจแบบเดิม
  const isDormBiz = !dormBusinessId || dormBusinessId === activeBusinessId;
  const roomRentMap = useMemo(() => (isDormBiz ? withoutSelfPayDorm(roomRentMapFromPool(roomRentPool), employees) : {}), [roomRentPool, isDormBiz, employees]);
  const recurringTaskMap = useMemo(() => recurringTaskMapFromPool(recurringTaskPool), [recurringTaskPool]);
  const advanceMap = useMemo(() => advanceMapFromPool(advancePool), [advancePool]);

  // ---- กลุ่ม "ต่างธุรกิจ" ----
  // คนสังกัดธุรกิจอื่นที่ต้องรับ/จ่ายกับธุรกิจนี้: มีงานเสริมประจำที่นี่ · พักหอของธุรกิจนี้ · มีแถวเงินเดือนที่นี่อยู่แล้ว · หรือถูกเพิ่มเอง (งานเสริมไม่ประจำ)
  // แถวเงินเดือนของเขาที่ธุรกิจนี้ = ฐาน 0 · มีแค่งานเสริม − ค่าห้อง (สุทธิติดลบได้ = ต้องเก็บเงินจากเขา)
  const bizEmpIdSet = useMemo(() => new Set(bizEmployees.map((e) => e.id)), [bizEmployees]);
  const [manualGuestIds, setManualGuestIds] = useState([]);
  useEffect(() => { setManualGuestIds([]); }, [activeBusinessId, year, month]);
  const guestEmployees = useMemo(() => {
    if (!activeBusinessId) return [];
    const ids = new Set([
      ...Object.entries(recurringTaskMap || {}).filter(([, its]) => (its || []).some((it) => Number(it.amount))).map(([id]) => id),
      ...Object.entries(roomRentMap || {}).filter(([, amt]) => Number(amt) > 0).map(([id]) => id),
      ...payrolls.filter((p) => !isEmptyPayroll(p, itemsByPayroll[p.id])).map((p) => p.employeeId),
      ...manualGuestIds,
    ]);
    return [...ids]
      .filter((id) => !bizEmpIdSet.has(id))
      .map((id) => employees.find((e) => e.id === id))
      .filter((e) => e && (isActive(e) || payrollEmpIds.has(e.id)))
      .sort((a, b) => String(a.employeeNumber || '').localeCompare(String(b.employeeNumber || '')));
  }, [activeBusinessId, recurringTaskMap, roomRentMap, payrolls, itemsByPayroll, manualGuestIds, bizEmpIdSet, employees, payrollEmpIds]);
  const guestIds = useMemo(() => new Set(guestEmployees.map((e) => e.id)), [guestEmployees]);
  const allEmployees = useMemo(() => [...bizEmployees, ...guestEmployees], [bizEmployees, guestEmployees]);
  const homeOf = useCallback((emp) => businesses.find((b) => b.id === emp?.businessId)?.name || '', [businesses]);
  // คนที่เพิ่มเข้ากลุ่มต่างธุรกิจได้ (ทำงานอยู่ · ยังไม่อยู่ในตาราง)
  const guestCandidates = useMemo(() => employees
    .filter((e) => isActive(e) && !bizEmpIdSet.has(e.id) && !guestIds.has(e.id))
    .sort((a, b) => homeOf(a).localeCompare(homeOf(b), 'th') || String(a.employeeNumber || '').localeCompare(String(b.employeeNumber || ''))),
  [employees, bizEmpIdSet, guestIds, homeOf]);
  const addGuest = (id) => {
    if (!id) return;
    if (dirtyRef.current) { alert('มีตัวเลขที่กรอกค้างไว้ยังไม่ได้บันทึก — กด "บันทึกทั้งหมด" ก่อน แล้วค่อยเพิ่มพนักงานต่างธุรกิจ'); return; }
    setManualGuestIds((prev) => [...new Set([...prev, id])]);
  };

  const totalNet = useMemo(() => {
    return allEmployees.reduce((sum, emp) => {
      const p = payrollByEmp[emp.id];
      if (!p) return sum;
      return sum + computePayroll(p, itemsByPayroll[p.id] || []).net;
    }, 0);
  }, [allEmployees, payrollByEmp, itemsByPayroll]);

  const finalizedCount = payrolls.filter((p) => p.status === 'finalized').length;
  // จัดกลุ่มตามโซนสำหรับโหมด "รายคน" (โหมดกรอกเร็วจัดกลุ่มเองข้างใน)
  // ต้องอยู่เหนือ early return ทุกอัน ไม่งั้นจำนวน hook เปลี่ยนตาม activeBusinessId → React พัง
  const listRows = useMemo(() => {
    if (!activeBusinessId) return [];
    const map = new Map();
    bizEmployees.forEach((e) => {
      const dept = employeeDepartment(e, positions, activeBusinessId);
      if (!map.has(dept)) map.set(dept, { id: dept, name: dept, rows: [] });
      map.get(dept).rows.push(e);
    });
    const dp = deptOrder || {};
    const gs = [...map.values()].sort((a, b) => {
      if (a.id === NO_DEPT) return 1;
      if (b.id === NO_DEPT) return -1;
      const ap = dp[a.id] == null ? Infinity : dp[a.id];
      const bp = dp[b.id] == null ? Infinity : dp[b.id];
      return ap === bp ? a.name.localeCompare(b.name, 'th') : ap - bp;
    });
    if (guestEmployees.length) gs.push({ id: GUEST_GROUP, name: GUEST_GROUP_NAME, rows: guestEmployees });
    const out = [];
    gs.forEach((g) => { out.push({ type: 'group', g }); g.rows.forEach((emp) => out.push({ type: 'emp', emp })); });
    return out;
  }, [bizEmployees, guestEmployees, positions, activeBusinessId, deptOrder]);
  // แถว draft ที่ยอดประกันสังคม/ส่วนบริษัท ไม่ตรงสูตร (เช่น สร้างก่อนแก้เรท หรือเพิ่มทะเบียนทีหลัง)
  // ssoReady: โหลดทะเบียน/เรทสำเร็จ (ไม่สำเร็จ = ห้ามบันทึก กันยอดเป็น 0) · ssoLive: งวดนี้ระบบดูแลยอด (ต.ค. 2569 เป็นต้นไป)
  const ssoReady = !ssoData.loading && ssoData.ok;
  const ssoLive = ssoManaged(year, month);
  const ssoMismatches = useMemo(() => {
    if (!ssoReady || !ssoLive) return [];
    return payrolls.filter((p) => p.status === 'draft').map((p) => {
      const c = ssoCalc(p.employeeId, p) || { employee: 0, employer: 0, wageBase: null };
      const same = Number(p.socialSecurity || 0) === c.employee && Number(p.socialSecurityEmployer || 0) === c.employer;
      return same ? null : { p, c };
    }).filter(Boolean);
  }, [payrolls, ssoCalc, ssoReady, ssoLive]);
  const finalizedSsoMismatch = useMemo(() => {
    if (!ssoReady || !ssoLive) return 0;
    return payrolls.filter((p) => p.status === 'finalized' && Number(p.socialSecurity || 0) !== (ssoCalc(p.employeeId, p)?.employee ?? 0)).length;
  }, [payrolls, ssoCalc, ssoReady, ssoLive]);
  const recalcSso = async () => {
    if (!ssoMismatches.length || !ssoLive) return;
    if (dirtyRef.current) { alert('มีตัวเลขที่กรอกค้างไว้ยังไม่ได้บันทึก — กด "บันทึกทั้งหมด" ก่อน แล้วค่อยคำนวณประกันสังคมใหม่'); return; }
    const lines = ssoMismatches.map(({ p, c }) => {
      const e = employees.find((x) => x.id === p.employeeId);
      return `• ${e ? dispName(e) : p.employeeId}: ${fmtMoney(p.socialSecurity || 0)} → ${fmtMoney(c.employee)}`;
    }).join('\n');
    if (!confirm(`คำนวณประกันสังคมใหม่ตามสูตร (เฉพาะงวดที่ยังไม่ปิด)\n\n${lines}\n\nยืนยัน?`)) return;
    setSsoBusy(true);
    let ok = 0;
    for (const { p, c } of ssoMismatches) { if (await sso.updatePayrollSso(p.id, c)) ok += 1; }
    setSsoBusy(false);
    if (ok < ssoMismatches.length) alert(`อัปเดตได้ ${ok}/${ssoMismatches.length} คน — ที่เหลืออาจถูกปิดงวดหรือแก้จากที่อื่น ลองรีเฟรช`);
    setReload((r) => r + 1);
  };

  // โหมด "รายคน": นับคนที่มีงานเสริมประจำยังไม่อยู่ในเงินเดือน (ใส่ทีเดียวทั้งหมดได้ที่โหมดกรอกเร็ว)
  const listMissingRecurring = useMemo(() => allEmployees.filter((e) => {
    const p = payrollByEmp[e.id];
    return p && missingRecurringTasks(recurringTaskMap?.[e.id], itemsByPayroll[p.id]).length > 0;
  }).length, [allEmployees, payrollByEmp, itemsByPayroll, recurringTaskMap]);
  // โหมด "รายคน": นับคนที่ค่าห้องในเงินเดือนไม่ตรงกับหน้าค่าห้องงวดนี้ (เฉพาะแถวที่ยังไม่ปิดงวด)
  const listRoomMismatch = useMemo(() => allEmployees.filter((e) => {
    const p = payrollByEmp[e.id];
    return p && p.status !== 'finalized' && roomFeeDiffers(roomRentMap[e.id], p.roomFee);
  }).length, [allEmployees, payrollByEmp, roomRentMap]);
  // โหมด "รายคน": นับคนที่ยอดเบิกในเงินเดือนไม่ตรงกับหน้าเบิกเงินงวดนี้
  const listAdvanceMismatch = useMemo(() => allEmployees.filter((e) => {
    const p = payrollByEmp[e.id];
    return p && advanceDiff(advanceMap[e.id], itemsByPayroll[p.id]);
  }).length, [allEmployees, payrollByEmp, itemsByPayroll, advanceMap]);

  const bizName = businesses.find((b) => b.id === activeBusinessId)?.name;
  const business = businesses.find((b) => b.id === activeBusinessId);

  // พิมพ์รายงานรวม: ทุกคนในธุรกิจ (คนยังไม่ทำขึ้นว่าง)
  // แถวสำหรับพิมพ์ — ใช้ลำดับ/การจัดกลุ่มเดียวกับที่เห็นบนหน้าจอ (listRows) ไม่ใช่ลำดับพนักงานรวม
  const rowFor = (emp) => {
    const p = payrollByEmp[emp.id];
    return {
      emp,
      // คนต่างธุรกิจ: ช่องตำแหน่งในรายงานบอกธุรกิจต้นสังกัดแทน
      position: guestIds.has(emp.id) ? { name: `ต่างธุรกิจ · ${homeOf(emp)}` } : positions.find((x) => x.id === businessPositionId(emp, activeBusinessId)),
      payroll: p || null,
      calc: p ? computePayroll(p, itemsByPayroll[p.id] || []) : null,
      // ไม่มีเงินเดือนที่ธุรกิจนี้ (สังกัดเพิ่มเติม ไม่ได้แยกเงินเดือน) → รายงานไม่ต้องขึ้นว่า "ยังไม่ได้ทำ"
      noSalary: !p && !guestIds.has(emp.id) && businessBaseSalary(emp, activeBusinessId) <= 0,
    };
  };
  const printGroups = useMemo(() => {
    const out = [];
    listRows.forEach((fr) => {
      if (fr.type === 'group') out.push({ name: fr.g.name, rows: [] });
      else if (out.length) out[out.length - 1].rows.push(fr.emp);
    });
    return out;
  }, [listRows]);

  // ---- กันเขียนทับงานคนอื่น ----
  // หน้านี้ดึง payrolls ครั้งเดียวตอนเปิด ถ้าเปิดค้างไว้นานแล้วมีคนอื่น (หรือเราเองจากอีกเครื่อง) แก้ไป
  // การกด "บันทึกทั้งหมด" จะเขียนค่าที่ค้างบนจอทับทุกช่อง รวมช่องที่เราไม่ได้แตะ
  // → ก่อนบันทึกให้เทียบ updated_at กับ DB ก่อน ถ้าไม่ตรงให้หยุดแล้วบอกว่าใครถูกแก้
  const findConflicts = async (empIds) => {
    if (!activeBusinessId || !empIds?.length) return { ok: true, names: [] };
    const res = await ops.payroll.listByPeriodStrict(activeBusinessId, year, month);
    // ดึงไม่สำเร็จ = ไม่รู้ว่าชนหรือไม่ → ต้องหยุด ไม่ใช่ปล่อยผ่าน
    if (!res.ok || !res.rows) return { ok: false, names: [] };
    const freshBy = {};
    res.rows.forEach((p) => { freshBy[p.employeeId] = p; });
    const changed = empIds.filter((id) => {
      const before = payrollByEmp[id];
      const now = freshBy[id];
      if (!before && !now) return false;          // ยังไม่มีใครทำ — ไม่ชน
      if (!before || !now) return true;           // เพิ่งถูกสร้าง หรือถูกลบไป
      return String(before.updatedAt || '') !== String(now.updatedAt || '');
    });
    return { ok: true, names: changed.map((id) => dispName(allEmployees.find((e) => e.id === id) || {}) || id) };
  };

  // กลับมาที่แท็บ = ดึงข้อมูลงวดนี้ใหม่ (ยกเว้นกำลังพิมพ์ค้าง หรือเปิด modal อยู่ จะได้ไม่ทับของที่ยังไม่บันทึก)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (dirtyRef.current || editingEmp || showPrintSlips) return;
      // การดึงใหม่ทำให้ทั้งตารางถูก unmount + ยิงหลาย query (รวม recentPrices ที่ดึง 3,000 แถว)
      // สลับแอปไปมาบนมือถือจึงต้องมีเพดาน เหมือนที่ทำกับข้อมูลหลักใน App.jsx
      if (Date.now() - lastVisibleFetchRef.current < 30000) return;
      lastVisibleFetchRef.current = Date.now();
      setReload((r) => r + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [editingEmp, showPrintSlips]);

  // ต้องอยู่หลัง hook ทุกตัว — เคยอยู่ข้างบน ทำให้หน้าพังตอนสลับไป "ทุกธุรกิจ" ระหว่างเปิดหน้านี้
  if (!activeBusinessId) return (
    <div className="h-full overflow-auto"><PageHeader title="เงินเดือน" /><div className="p-4 md:p-8"><EmptyState icon={Wallet} title="เลือกธุรกิจที่จะดูก่อน" description="เงินเดือนคำนวณแยกตามธุรกิจ — เลือกธุรกิจก่อน" /></div></div>
  );

  const printReport = () => {
    printPayrollRegister({
      business,
      groups: printGroups.map((g) => ({ name: g.name, rows: g.rows.map(rowFor) })),
      year,
      month,
    });
  };

  return (
    <div className="h-full overflow-auto bg-stone-100">
      <PageHeader title="เงินเดือน" subtitle={bizName} hint={`งวด ${MONTH_NAMES[month - 1]} ${year + 543} (จ่าย ${payMonthLabel(year, month)})`}>
        <button onClick={() => setShowPrintSlips(true)} disabled={payrolls.length === 0} title="พิมพ์สลิป" className="flex items-center gap-2 px-3 py-2 bg-white border border-stone-300 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed text-stone-700 rounded-lg text-sm font-medium">
          <Printer className="w-5 h-5" /> สลิป
        </button>
        <button onClick={printReport} disabled={allEmployees.length === 0} title="พิมพ์รายงานรวม" className="flex items-center gap-2 px-3 py-2 bg-white border border-stone-300 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed text-stone-700 rounded-lg text-sm font-medium">
          <Printer className="w-5 h-5" /> รายงาน
        </button>
      </PageHeader>
      <div className="p-4 md:p-8">
        {/* สรุป: วงแหวนปิดงวด + ยอดจ่ายรวม · แถวล่าง = เดือน + โหมด */}
        <section className="mb-4 bg-white rounded-2xl border border-stone-300 overflow-hidden">
          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <Ring icon={Wallet} value={finalizedCount} total={allEmployees.length} label="ปิดงวด" />
            {payrolls.length < allEmployees.length && <StatusChip tone="soon" icon={PencilLine}>ยังไม่ทำ {allEmployees.length - payrolls.length}</StatusChip>}
            <div className="text-right ml-auto"><div className="text-xs text-stone-600">จ่ายรวม</div><div className="text-2xl font-bold tabular-nums whitespace-nowrap text-stone-900">{fmtMoney(totalNet)}</div></div>
          </div>
          <div className="p-2.5 border-t border-stone-200 flex flex-wrap items-center gap-2">
            <PeriodPicker year={year} month={month} onChange={setPeriod} confirmLeave={() => !dirtyRef.current || window.confirm('มีข้อมูลที่ยังไม่ได้บันทึก — เปลี่ยนเดือนโดยไม่บันทึก?')} />
            {/* สลับโหมด */}
            <div role="group" aria-label="โหมดทำเงินเดือน" className="basis-full md:basis-auto inline-flex rounded-lg border border-stone-300 overflow-hidden">
              {[['quick', 'กรอกเร็ว', Calculator], ['list', 'รายคน', List]].map(([id, label, Icon]) => (
                <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={mode === id} className={`flex-1 md:flex-none min-h-[44px] px-4 flex items-center justify-center gap-2 text-sm font-medium whitespace-nowrap ${mode === id ? 'bg-emerald-900 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'}`}><Icon className="w-5 h-5" aria-hidden="true" />{label}</button>
              ))}
            </div>
          </div>
        </section>

        {!ssoData.loading && !ssoData.ok && (
          <div className="mb-4 bg-rose-700 text-white rounded-2xl px-4 py-3 flex items-center gap-3 font-medium">
            <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />โหลดประกันสังคมไม่ได้ บันทึกไม่ได้จนกว่าจะรีเฟรช
          </div>
        )}
        <div className="mb-4 space-y-3 empty:hidden">
          {ssoMismatches.length > 0 && (
            <StackSection icon={ShieldCheck} tone="soon" title="ประกันสังคมไม่ตรง" chips={<StatusChip tone="soon">{ssoMismatches.length} คน</StatusChip>}>
              <p className="text-sm text-stone-700">เฉพาะงวดที่ยังไม่ปิด เช่น สร้างก่อนปรับเพดาน 17,500 หรือเพิ่มทะเบียนทีหลัง</p>
              <button onClick={recalcSso} disabled={ssoBusy} className="mt-3 w-full md:w-auto min-h-[48px] px-4 bg-emerald-900 disabled:opacity-50 text-white rounded-lg text-sm font-semibold">{ssoBusy ? 'กำลังคำนวณ...' : 'คำนวณใหม่'}</button>
            </StackSection>
          )}
        </div>
        {loading || ssoData.loading ? (
          <div className="text-center py-16 text-stone-400">กำลังโหลด...</div>
        ) : allEmployees.length === 0 ? (
          <EmptyState icon={Users} title="ยังไม่มีพนักงาน" description="เพิ่มพนักงานก่อนที่หน้า 'พนักงาน'" />
        ) : mode === 'quick' ? (
          <PayrollQuickEntry
            bizEmployees={allEmployees} guestIds={guestIds} homeOf={homeOf} positions={positions} deptOrder={deptOrder} canReorder={canReorder}
            payrollByEmp={payrollByEmp} itemsByPayroll={itemsByPayroll} commissionMap={commissionMap} roomRentMap={roomRentMap} recurringTaskMap={recurringTaskMap} advanceMap={advanceMap}
            year={year} month={month} businessId={activeBusinessId} publicHolidays={publicHolidays} ops={ops} ssoCalc={ssoCalc} ssoReady={ssoReady} ssoLive={ssoLive}
            onDirtyChange={(d) => { dirtyRef.current = d; }}
            findConflicts={findConflicts}
            onSaved={() => { dirtyRef.current = false; setReload((r) => r + 1); }}
            onOpenDetail={(emp) => setEditingEmp(emp)}
          />
        ) : (
          <div className="space-y-2">
            {listRoomMismatch > 0 && (
              <div className="flex items-center justify-between gap-3 flex-wrap bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-sm text-amber-900">
                <span className="flex items-center gap-1.5"><Sparkles className="w-4 h-4" />ค่าห้องของ {listRoomMismatch} คนไม่ตรงกับหน้าค่าห้องงวดนี้ — อัปเดตทีเดียวทั้งหมดได้ที่โหมดกรอกเร็ว</span>
                <button onClick={() => setMode('quick')} className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-xs font-medium">ไปโหมดกรอกเร็ว</button>
              </div>
            )}
            {listAdvanceMismatch > 0 && (
              <div className="flex items-center justify-between gap-3 flex-wrap bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-sm text-amber-900">
                <span className="flex items-center gap-1.5"><Wallet className="w-4 h-4" />ยอดเบิกของ {listAdvanceMismatch} คนไม่ตรงกับหน้าเบิกเงินงวดนี้ — ดูและใส่ให้ได้ที่โหมดกรอกเร็ว</span>
                <button onClick={() => setMode('quick')} className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-xs font-medium">ไปโหมดกรอกเร็ว</button>
              </div>
            )}
            {listMissingRecurring > 0 && (
              <div className="flex items-center justify-between gap-3 flex-wrap bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-sm text-amber-900">
                <span className="flex items-center gap-1.5"><Sparkles className="w-4 h-4" />งานเสริมประจำของ {listMissingRecurring} คนยังไม่อยู่ในเงินเดือนงวดนี้ — กด "แก้ไข" รายคนแล้วกด "ใส่ให้" หรือใส่ทีเดียวทั้งหมดที่โหมดกรอกเร็ว</span>
                <button onClick={() => setMode('quick')} className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-xs font-medium">ไปโหมดกรอกเร็ว</button>
              </div>
            )}
            {listRows.map((fr) => {
              if (fr.type === 'group') return (
                <div key={`g-${fr.g.id}`} className="flex items-center gap-2 pt-3 pb-1">
                  <Layers className="w-3.5 h-3.5 text-stone-400" />
                  <span className="text-xs font-semibold text-stone-600 tracking-wide">{fr.g.name}</span>
                  <span className="text-xs text-stone-400">({fr.g.rows.length})</span>
                </div>
              );
              const emp = fr.emp;
              const p = payrollByEmp[emp.id];
              const calc = p ? computePayroll(p, itemsByPayroll[p.id] || []) : null;
              const pos = positions.find((x) => x.id === businessPositionId(emp, activeBusinessId));
              const bizBase = businessBaseSalary(emp, activeBusinessId);
              const isGuest = guestIds.has(emp.id);
              const noSalary = !isGuest && (!bizBase || bizBase <= 0);
              return (
                <div key={emp.id} className={`bg-white rounded-xl border-2 ${p?.status === 'finalized' ? 'border-emerald-300' : 'border-stone-200'} p-4 flex items-center gap-4 hover:shadow-sm transition-all`}>
                  <Avatar photo={emp.photo} name={dispName(emp)} size={44} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-stone-400">#{emp.employeeNumber}</span>
                      <span className="font-medium text-stone-800 truncate">{dispName(emp)}</span>
                      {p?.status === 'finalized' && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-100 text-emerald-700 text-2xs font-medium rounded"><CheckCircle2 className="w-2.5 h-2.5" />ปิดงวดแล้ว</span>}
                    </div>
                    <div className="text-sm text-stone-500 truncate">{isGuest ? <span className="text-orange-700">ต่างธุรกิจ · {homeOf(emp)} — งานเสริม/ค่าห้อง</span> : <>{pos?.name || 'ยังไม่กำหนดตำแหน่ง'} • ฐาน {fmtMoney(bizBase)} ฿</>}</div>
                  </div>
                  <div className="text-right">
                    {noSalary ? (
                      <span className="text-xs text-amber-600">ยังไม่ตั้งเงินเดือน</span>
                    ) : calc ? (
                      <>
                        <div className="text-xs text-stone-400">สุทธิ</div>
                        <div className={`font-semibold ${calc.net < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{fmtMoney(calc.net)} ฿</div>
                      </>
                    ) : (
                      <span className="text-xs text-stone-400">ยังไม่ทำ</span>
                    )}
                  </div>
                  <button onClick={() => setEditingEmp(emp)} disabled={noSalary} className="px-3 py-2 bg-emerald-900 hover:bg-emerald-800 disabled:bg-stone-200 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium flex items-center gap-1.5">
                    <Calculator className="w-4 h-4" />{p ? 'แก้ไข' : 'ทำ'}
                  </button>
                  {p && (
                    <button onClick={() => printPayslip({ employee: emp, payroll: p, items: itemsByPayroll[p.id] || [], business: businesses.find((b) => b.id === activeBusinessId), position: positions.find((x) => x.id === businessPositionId(emp, activeBusinessId)), year, month })} title="พิมพ์สลิปเงินเดือน" className="px-3 py-2 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 rounded-lg text-sm font-medium flex items-center gap-1.5">
                      <FileText className="w-4 h-4" /><span className="hidden sm:inline">สลิป</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {/* เรื่องไม่ด่วน อยู่ท้ายหน้า */}
        <div className="mt-4 space-y-3 empty:hidden">
          {(!ssoLive || finalizedSsoMismatch > 0) && (
            <StackSection icon={ShieldCheck} title="หมายเหตุประกันสังคม">
              <div className="space-y-2 text-sm text-stone-700">
                {!ssoLive && <p>งวดก่อน ต.ค. 2569 ระบบไม่แก้ยอดประกันสังคมย้อนหลัง (ส่วนที่หักขาด บริษัทรับเอง)</p>}
                {finalizedSsoMismatch > 0 && <p>งวดที่ปิดแล้ว {finalizedSsoMismatch} คน ยอดไม่ตรงสูตรปัจจุบัน ระบบไม่แก้ให้เอง (ปลดล็อกในหน้าแก้รายคนถ้าต้องการแก้)</p>}
              </div>
            </StackSection>
          )}
          {mode === 'quick' && guestCandidates.length > 0 && (
            <StackSection icon={UserPlus} title="เพิ่มคนต่างธุรกิจ">
              <select value="" aria-label="เพิ่มพนักงานต่างธุรกิจ" onChange={(e) => addGuest(e.target.value)} className="w-full md:w-auto min-h-[44px] px-3 border border-stone-300 rounded-lg bg-white text-sm">
                <option value="">เลือกคน</option>
                {guestCandidates.map((e) => <option key={e.id} value={e.id}>{homeOf(e)} · #{e.employeeNumber} {dispName(e)}</option>)}
              </select>
              <p className="mt-2 text-sm text-stone-600">ใช้กับงานเสริมไม่ประจำ เพิ่มแล้วใส่งานเสริมในแถวของเขา แล้วกดบันทึก</p>
            </StackSection>
          )}
        </div>
      </div>

      {editingEmp && (
        <PayrollEditor
          employee={editingEmp}
          existing={payrollByEmp[editingEmp.id]}
          existingItems={payrollByEmp[editingEmp.id] ? (itemsByPayroll[payrollByEmp[editingEmp.id].id] || []) : []}
          year={year} month={month} businessId={activeBusinessId} businessName={bizName}
          commissionPrefill={commissionMap[editingEmp.id] || 0}
          roomFeePrefill={roomRentMap[editingEmp.id]}
          bonusPrefill={recurringTaskMap[editingEmp.id] || []}
          advancePrefill={advanceMap[editingEmp.id] || 0}
          publicHolidays={publicHolidays}
          ops={ops}
          ssoCalc={ssoCalc}
          ssoReady={ssoReady}
          ssoLive={ssoLive}
          onClose={() => setEditingEmp(null)}
          findConflicts={findConflicts}
          onSaved={() => { setEditingEmp(null); setReload((r) => r + 1); }}
        />
      )}
      {showPrintSlips && (
        <PrintSlipsModal
          business={business}
          bizEmployees={printGroups.flatMap((g) => g.rows)}
          deptOf={Object.fromEntries(printGroups.flatMap((g) => g.rows.map((e) => [e.id, g.name])))}
          payrollByEmp={payrollByEmp}
          itemsByPayroll={itemsByPayroll}
          positions={positions}
          activeBusinessId={activeBusinessId}
          year={year} month={month}
          onClose={() => setShowPrintSlips(false)}
        />
      )}
    </div>
  );
}

// ============ PRINT SLIPS MODAL (ฟอร์มพิมพ์สลิปรายคน) ============
function PrintSlipsModal({ business, bizEmployees, deptOf = {}, payrollByEmp, itemsByPayroll, positions, activeBusinessId, year, month, onClose }) {
  // เฉพาะคนที่ทำเงินเดือนงวดนี้แล้ว (มีสลิปให้พิมพ์)
  const rows = bizEmployees.filter((e) => payrollByEmp[e.id]).map((e) => ({
    emp: e,
    payroll: payrollByEmp[e.id],
    items: itemsByPayroll[payrollByEmp[e.id].id] || [],
    position: positions.find((x) => x.id === businessPositionId(e, activeBusinessId)),
  }));
  const [selected, setSelected] = useState(() => new Set(rows.map((r) => r.emp.id)));
  const toggle = (id) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOn = selected.size === rows.length && rows.length > 0;
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.emp.id)));

  const argsFor = (r) => ({ employee: r.emp, payroll: r.payroll, items: r.items, business, position: r.position, year, month });
  const printOne = (r) => printPayslip(argsFor(r));
  const printSelected = () => {
    const list = rows.filter((r) => selected.has(r.emp.id)).map(argsFor);
    printPayslips(list, year, month);
  };

  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[88vh] sm:max-h-[88vh] flex flex-col">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <div className="font-semibold text-stone-800">พิมพ์สลิปเงินเดือน</div>
            <div className="text-xs text-stone-500">{business?.name} • {MONTH_NAMES[month - 1]} {year + 543}</div>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-stone-100 rounded text-stone-500"><X className="w-5 h-5" /></button>
        </div>

        {rows.length === 0 ? (
          <div className="p-8 text-center text-stone-400 text-sm">ยังไม่มีพนักงานที่ทำเงินเดือนงวดนี้ — ทำเงินเดือนก่อนถึงจะพิมพ์สลิปได้</div>
        ) : (
          <>
            <div className="px-5 py-2 border-b border-stone-100 flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-stone-600 cursor-pointer">
                <input type="checkbox" checked={allOn} onChange={toggleAll} className="w-4 h-4 rounded text-emerald-700" />
                เลือกทั้งหมด ({selected.size}/{rows.length})
              </label>
            </div>
            <div className="p-3 overflow-auto space-y-1.5 flex-1">
              {rows.map((r, i) => {
                const calc = computePayroll(r.payroll, r.items);
                const on = selected.has(r.emp.id);
                // ขึ้นหัวข้อแผนกเมื่อเปลี่ยนกลุ่ม (ลำดับเดียวกับหน้าจอและกับรายงานที่พิมพ์)
                const dept = deptOf[r.emp.id];
                const newDept = dept && dept !== deptOf[rows[i - 1]?.emp.id];
                return (
                  <React.Fragment key={r.emp.id}>
                  {newDept && (
                    <div className="flex items-center gap-2 pt-2 pb-0.5">
                      <Layers className="w-3.5 h-3.5 text-stone-400" />
                      <span className="text-xs font-semibold text-stone-600">{dept}</span>
                    </div>
                  )}
                  <div className={`flex items-center gap-3 p-2.5 rounded-lg border ${on ? 'border-emerald-300 bg-emerald-50/40' : 'border-stone-200'}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(r.emp.id)} className="w-4 h-4 rounded text-emerald-700 flex-shrink-0" />
                    <Avatar photo={r.emp.photo} name={dispName(r.emp)} size={34} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-stone-800 truncate text-sm"><span className="font-mono text-xs text-stone-400 mr-1">#{r.emp.employeeNumber}</span>{dispName(r.emp)}</div>
                      <div className="text-xs text-stone-500">{r.position?.name || '—'} • สุทธิ {fmtMoney(calc.net)} ฿{r.payroll.status === 'finalized' && <span className="text-emerald-600"> • ปิดงวดแล้ว</span>}</div>
                    </div>
                    <button onClick={() => printOne(r)} title="พิมพ์สลิปคนนี้" className="flex-shrink-0 px-3 py-1.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 rounded-lg text-sm font-medium flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />พิมพ์
                    </button>
                  </div>
                  </React.Fragment>
                );
              })}
            </div>
            <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex justify-between items-center gap-2">
              <button onClick={onClose} className="px-4 py-2 text-stone-700 hover:bg-stone-100 rounded-lg text-sm font-medium">ปิด</button>
              <button onClick={printSelected} disabled={selected.size === 0} className="flex items-center gap-2 px-4 py-2 bg-emerald-900 hover:bg-emerald-800 disabled:bg-stone-300 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium">
                <FileText className="w-4 h-4" />พิมพ์ที่เลือก ({selected.size})
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ============ STABLE INPUT COMPONENTS (ระดับโมดูล — กันช่องกรอกเสียโฟกัสตอนพิมพ์) ============
function EditorItemList({ title, list, setList, color, addLabel, disabled, priceMap = {} }) {
  const dlId = useRef('dl-' + Math.random().toString(36).slice(2, 9)).current;
  const knownLabels = Object.keys(priceMap || {});
  // เปลี่ยนชื่อรายการ: ถ้าเคยกรอกชื่อนี้มาก่อนและช่องเงินยังว่าง ให้เติมราคาที่จำไว้ (แก้ได้)
  const onLabel = (idx, label) => setList(list.map((x, i) => {
    if (i !== idx) return x;
    const next = { ...x, label };
    if ((x.amount === '' || x.amount == null) && priceMap && priceMap[label] != null) next.amount = priceMap[label];
    return next;
  }));
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-medium text-stone-600">{title}</span>
        {!disabled && <button type="button" onClick={() => setList([...list, { label: '', amount: '' }])} className={`text-xs ${color} hover:underline flex items-center gap-0.5`}><Plus className="w-3 h-3" />{addLabel}</button>}
      </div>
      {knownLabels.length > 0 && <datalist id={dlId}>{knownLabels.map((l) => <option key={l} value={l} />)}</datalist>}
      <div className="space-y-1.5">
        {list.length === 0 && <div className="text-xs text-stone-400 italic">ไม่มี</div>}
        {list.map((it, idx) => (
          <div key={idx} className="flex gap-2">
            <input disabled={disabled} list={knownLabels.length ? dlId : undefined} value={it.label} onChange={(e) => onLabel(idx, e.target.value)} placeholder="รายการ" className="flex-1 px-2 py-1.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
            <input disabled={disabled} type="number" min="0" step="0.01" value={it.amount} onChange={(e) => setList(list.map((x, i) => i === idx ? { ...x, amount: e.target.value } : x))} placeholder="0.00" className="w-28 px-2 py-1.5 text-sm border border-stone-300 rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
            {!disabled && <button type="button" onClick={() => setList(list.filter((_, i) => i !== idx))} className="p-1.5 text-red-500 hover:bg-red-50 rounded"><X className="w-4 h-4" /></button>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============ PAYROLL EDITOR MODAL ============
function PayrollEditor({ employee, existing, existingItems, year, month, businessId, businessName, commissionPrefill, roomFeePrefill, bonusPrefill, advancePrefill, publicHolidays = [], findConflicts, ops, ssoCalc, ssoReady = true, ssoLive = true, onClose, onSaved }) {
  const isFinalized = existing?.status === 'finalized';
  const [unlocked, setUnlocked] = useState(false);
  const locked = isFinalized && !unlocked;
  // โควต้าของงวดนี้ตามโปรไฟล์ (คงที่ หรือ นับจากปฏิทิน ส-อา + นักขัตฤกษ์)
  const defaultQuota = monthlyHolidayQuota(employee, year, month, publicHolidays);
  // ค่าตั้งต้น: ถ้ามี payroll แล้วใช้ค่าเดิม ถ้าไม่มีดึงจากข้อมูลพนักงาน
  const [f, setF] = useState(() => ({
    baseSalary: existing?.baseSalary ?? payrollBaseSalaryForBiz(employee, businessId, year, month),
    // เงินเดือนเต็มเดือนที่ใช้คิดค่าแรง/วัน (÷30) — แถวเก่าที่ยังไม่มีใช้ฐานแทน
    salaryRate: (existing ? (Number(existing.salaryRate) || existing.baseSalary) : salaryRateForBiz(employee, businessId, year, month)) ?? 0,
    holidayQuota: existing?.holidayQuota ?? defaultQuota,
    commission: existing?.commission ?? commissionPrefill ?? 0,
    // ตั้งต้น "หยุดจริง = โควต้า" → ลืมกรอก = ไม่มีผลกับเงิน (ถ้าตั้ง 0 จะกลายเป็นได้เงินเพิ่มเท่าโควต้า)
    holidayDaysTaken: existing?.holidayDaysTaken ?? defaultQuota,
    holidayNote: existing?.holidayNote ?? '',
    lateDeduction: existing?.lateDeduction ?? 0,
    socialSecurity: existing?.socialSecurity ?? (ssoCalc?.(employee.id, {
      baseSalary: payrollBaseSalaryForBiz(employee, businessId, year, month),
      commission: commissionPrefill ?? 0,
    })?.employee ?? 0),
    roomFee: existing?.roomFee ?? (roomFeePrefill != null ? roomFeePrefill : (employee.roomFee ?? 0)),
    paidViaCompany: existing?.paidViaCompany ?? 0,
    note: existing?.note ?? '',
  }));
  // ช่อง "หยุดเกิน/ขาด" แก้ได้สองทาง: พิมพ์ที่ช่องนี้ → หยุดจริง = โควต้า + ค่าที่พิมพ์
  // เก็บข้อความที่กำลังพิมพ์แยกไว้ ไม่งั้นพิมพ์ "-" (ยังไม่เป็นตัวเลข) จะถูกคำนวณกลับเป็น 0 แล้วเครื่องหมายลบหาย
  const [excessStr, setExcessStr] = useState(null);
  const [bonusTasks, setBonusTasks] = useState(
    existing
      ? existingItems.filter((i) => i.kind === 'bonus_task').map((i) => ({ label: i.label, amount: i.amount }))
      : (bonusPrefill || []).map((t) => ({ label: t.label, amount: t.amount }))
  );
  const [advances, setAdvances] = useState(
    existing
      ? existingItems.filter((i) => i.kind === 'advance').map((i) => ({ label: i.label, amount: i.amount }))
      : (advancePrefill ? [{ label: 'เบิกล่วงหน้า', amount: advancePrefill }] : [])
  );
  const [otherDeductions, setOtherDeductions] = useState(existingItems.filter((i) => i.kind === 'other_deduction').map((i) => ({ label: i.label, amount: i.amount })));
  const [priceMaps, setPriceMaps] = useState({});
  // งานเสริมประจำที่ยังไม่อยู่ในรายการ (แถวนี้ถูกสร้างก่อนตั้งงานเสริมของเดือน) — เสนอให้กดใส่
  const missingBonus = missingRecurringTasks(bonusPrefill, bonusTasks.map((b) => ({ ...b, kind: 'bonus_task' })));
  const addMissingBonus = () => setBonusTasks((prev) => [...prev, ...missingBonus.map((t) => ({ label: t.label, amount: t.amount }))]);
  useEffect(() => { let c = false; (async () => { const m = ops.payrollItem.recentPrices ? await ops.payrollItem.recentPrices() : {}; if (!c) setPriceMaps(m || {}); })(); return () => { c = true; }; }, []);
  const [saving, setSaving] = useState(false);

  const set = (k, v) => setF((prev) => ({ ...prev, [k]: v }));
  const allItems = [
    ...bonusTasks.map((i) => ({ ...i, kind: 'bonus_task' })),
    ...advances.map((i) => ({ ...i, kind: 'advance' })),
    ...otherDeductions.map((i) => ({ ...i, kind: 'other_deduction' })),
  ];
  // ช่อง "หยุดจริง" ว่าง = ใช้โควต้า — ให้ตัวเลขบนจอตรงกับที่จะบันทึก
  const calc = computePayroll({ ...f, holidayDaysTaken: takenOrQuota(f.holidayDaysTaken, f.holidayQuota) }, allItems);
  // ประกันสังคมตามสูตร (จากเงินเดือน/คอมที่กรอกอยู่ตอนนี้) · null = ไม่มีทะเบียนที่ธุรกิจนี้
  const ssoNow = ssoCalc?.(employee.id, { baseSalary: Number(f.baseSalary) || 0, commission: Number(f.commission) || 0 }) || null;
  const ssoOff = ssoLive && (Number(f.socialSecurity) || 0) !== (ssoNow?.employee ?? 0);

  const save = async (finalize) => {
    if (!ssoReady) { alert('โหลดข้อมูลประกันสังคมไม่สำเร็จ — รีเฟรชหน้าก่อนบันทึก (กันยอดประกันสังคมเป็น 0)'); return; }
    setSaving(true);
    try {
      const chk = findConflicts ? await findConflicts([employee.id]) : { ok: true, names: [] };
      if (!chk.ok) {
        alert('ตรวจสอบข้อมูลล่าสุดไม่สำเร็จ (อินเทอร์เน็ตมีปัญหา?)\n\nยังไม่ได้บันทึกอะไรลงไป — กรุณาลองใหม่อีกครั้ง');
        return;
      }
      if (chk.names.length) {
        alert(`ข้อมูลของ ${chk.names.join(', ')} ถูกแก้จากที่อื่นหลังจากเปิดหน้านี้\n\n`
          + 'ยังไม่ได้บันทึกอะไรลงไป — กรุณาปิดหน้าต่างนี้แล้วรีเฟรชหน้า เพื่อไม่ให้เขียนทับงานของคนอื่น');
        return;
      }
      const salaryRate = Number(f.salaryRate) || Number(f.baseSalary) || 0;
      const payload = {
        employeeId: employee.id, businessId, periodYear: year, periodMonth: month,
        baseSalary: Number(f.baseSalary) || 0, salaryRate, dailyRate: salaryRate / 30,
        holidayQuota: Math.round(Number(f.holidayQuota) || 0),
        commission: Number(f.commission) || 0,
        holidayDaysTaken: takenOrQuota(f.holidayDaysTaken, f.holidayQuota),
        holidayNote: f.holidayNote?.trim() || null,
        lateDeduction: Number(f.lateDeduction) || 0,
        socialSecurity: Number(f.socialSecurity) || 0,
        // ส่วนบริษัท + ฐาน: ตามสูตรเสมอ (ไม่ตามยอดที่แก้มือ)
        // งวดก่อน ต.ค. 2569 ที่มีอยู่แล้ว → คงค่าเดิม (ไม่แก้ย้อน)
        ...(!ssoLive && existing
          ? { socialSecurityEmployer: existing.socialSecurityEmployer ?? 0, socialSecurityWageBase: existing.socialSecurityWageBase ?? null }
          : { socialSecurityEmployer: ssoNow?.employer ?? 0, socialSecurityWageBase: ssoNow?.wageBase ?? null }),
        roomFee: Number(f.roomFee) || 0,
        paidViaCompany: Number(f.paidViaCompany) || 0,
        note: f.note || null,
        status: finalize ? 'finalized' : 'draft',
        finalizedAt: finalize ? new Date().toISOString() : null,
        updatedAt: new Date().toISOString(),
      };
      const saved = await ops.payroll.upsert(payload);
      if (!saved) { setSaving(false); return; }
      // ลบ items เก่าทั้งหมด แล้วใส่ใหม่
      const oldItems = await ops.payrollItem.listByPayrolls([saved.id]);
      for (const it of oldItems) await ops.payrollItem.delete(it.id);
      for (const it of allItems) {
        if (!it.label?.trim() && !Number(it.amount)) continue;
        await ops.payrollItem.add({ payrollId: saved.id, kind: it.kind, label: it.label?.trim() || '-', amount: Number(it.amount) || 0 });
      }
      onSaved();
    } finally { setSaving(false); }
  };

  const numInput = (k, opts = {}) => (
    <input type="number" min="0" step="0.01" disabled={locked || opts.disabled} value={f[k]} onChange={(e) => set(k, e.target.value)} className="w-full px-2 py-1.5 text-sm border border-stone-300 rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
  );

  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl max-h-[92vh] sm:max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Avatar photo={employee.photo} name={dispName(employee)} size={40} />
            <div>
              <div className="font-semibold text-stone-800">{dispName(employee)} <span className="font-mono text-xs text-stone-400">#{employee.employeeNumber}</span></div>
              <div className="text-xs text-stone-500">{businessName ? `${businessName} • ` : ''}{MONTH_NAMES[month - 1]} {year + 543}{isFinalized && ' • ปิดงวดแล้ว'}</div>
            </div>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-stone-100 rounded text-stone-500"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 sm:p-6 overflow-auto overscroll-contain space-y-5">
          {locked && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
              <div className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 mt-0.5" /><div>งวดนี้ปิดแล้ว — กด "แก้ไขงวดนี้" ถ้าคิดผิด/ต้องการแก้</div></div>
              <button onClick={() => setUnlocked(true)} className="flex-shrink-0 flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-xs font-medium"><Edit2 className="w-3.5 h-3.5" />แก้ไขงวดนี้</button>
            </div>
          )}
          {isFinalized && unlocked && (
            <div className="flex items-start gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              <Edit2 className="w-4 h-4 mt-0.5" /><div>กำลังแก้งวดที่ปิดแล้ว — แก้ตัวเลขแล้วเลือก "บันทึก (คงปิดงวด)" หรือ "เปิดเป็นร่าง" ด้านล่าง</div>
            </div>
          )}

          {/* รายรับ */}
          <div className="bg-emerald-50/40 rounded-xl p-4">
            {isProbationPeriod(employee, year, month) && (
              <div className="flex items-start gap-2 mb-3 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                <Clock className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>อยู่ช่วง<b>ทดลองงาน</b> (รอบบิลที่ {probationCycle(employee, year, month)}/{employee.probationMonths}) — ตั้งต้นด้วยเงินเดือนทดลอง <b>{fmtMoney(employee.probationSalary)} ฿</b> (เงินเดือนเต็มหลังผ่าน: {fmtMoney(employee.baseSalary)} ฿) ปรับตัวเลขด้านล่างได้</span>
              </div>
            )}
            {prorationFactor(employee, year, month) < 1 && (
              <div className="flex items-start gap-2 mb-3 p-2.5 bg-sky-50 border border-sky-200 rounded-lg text-xs text-sky-800">
                <Calendar className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>เริ่มงานกลางเดือน ({fmt(employee.startDate)}) — <b>เฉลี่ยเงินเดือน</b>ตามวันที่ทำจริง {daysInMonth(year, month) - new Date(employee.startDate).getDate() + 1}/{daysInMonth(year, month)} วัน = ตั้งต้น <b>{fmtMoney(payrollBaseSalary(employee, year, month))} ฿</b> (เต็มเดือน {fmtMoney(effectiveBaseSalary(employee, year, month))} ฿) ปรับได้</span>
              </div>
            )}
            <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800 mb-2"><TrendingUp className="w-4 h-4" />รายรับ</div>
            <EditorRow label="เงินเดือนฐาน" hint={prorationFactor(employee, year, month) < 1 ? 'เฉลี่ยตามวันเริ่มงานแล้ว' : undefined}>{numInput('baseSalary')}</EditorRow>
            <EditorRow label="เงินเดือนเต็มเดือน (คิดค่าแรง/วัน)" hint={`÷ 30 = ${fmtMoney(calc.daily)} ฿/วัน${isProbationPeriod(employee, year, month) ? ' · ใช้เงินเดือนทดลองงาน' : ''}`}>{numInput('salaryRate')}</EditorRow>
            <EditorRow label="คอมมิชชั่น" hint={!existing && commissionPrefill ? 'จากหน้าคอมมิชชั่นงวดนี้' : undefined}>{numInput('commission')}</EditorRow>
            {calc.holidayCredit > 0 && <EditorRow label={`ค่าวันหยุดที่ไม่ได้ใช้ (${fmtDaysUI(-calc.excessDays)} วัน)`} hint="อัตโนมัติ — หยุดน้อยกว่าสิทธิ"><div className="text-right text-sm text-emerald-700 py-1.5">+{fmtMoney(calc.holidayCredit)}</div></EditorRow>}
            <div className="mt-2 pt-2 border-t border-emerald-100"><EditorItemList title="งานเสริม (ล้างห้องน้ำ, ลอกท่อ ฯลฯ)" list={bonusTasks} setList={setBonusTasks} color="text-emerald-700" addLabel="เพิ่มงานเสริม" disabled={locked} priceMap={priceMaps.bonus_task} /></div>
            {existing && missingBonus.length > 0 && (
              <div className="mt-2 flex items-start justify-between gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                <div className="min-w-0"><b>งานเสริมประจำที่ยังไม่ใส่:</b> {missingBonus.map((t) => `${t.label} ${fmtMoney(t.amount)}`).join(' • ')}</div>
                {!locked && <button type="button" onClick={addMissingBonus} className="flex-shrink-0 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg font-medium">ใส่ให้</button>}
              </div>
            )}
          </div>

          {/* วันหยุด — หยุดเกิน = หยุดจริง − โควต้า (+ หัก / − เพิ่ม) · แก้ได้ทั้งที่ช่อง "หยุดจริง" และช่อง "เกิน/ขาด" */}
          <div className="bg-stone-50 rounded-xl p-4">
            <div className="text-sm font-semibold text-stone-700 mb-2">วันหยุด</div>
            <EditorRow label="โควต้าวันหยุดเดือนนี้" hint={holidayQuotaHint(employee, year, month, publicHolidays)}>
              <input type="number" min="0" step="1" disabled={locked} value={f.holidayQuota} onChange={(e) => { setExcessStr(null); set('holidayQuota', e.target.value); }} className="w-full px-2 py-1.5 text-sm border border-stone-300 rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
            </EditorRow>
            <EditorRow label="วันหยุดที่ใช้จริง" hint={!existing ? 'ตั้งต้น = โควต้า (ถือว่าหยุดครบสิทธิ์)' : undefined}>
              <input type="number" min="0" step="0.5" disabled={locked} value={f.holidayDaysTaken} onChange={(e) => { setExcessStr(null); set('holidayDaysTaken', e.target.value); }} className="w-full px-2 py-1.5 text-sm border border-stone-300 rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
            </EditorRow>
            <EditorRow label="หยุดเกิน / ขาด (วัน)" hint="+ = หยุดเกินสิทธิ ถูกหัก · − = หยุดน้อยกว่าสิทธิ ได้เพิ่ม">
              <input type="number" step="0.5" disabled={locked}
                value={excessStr ?? fmtDaysUI(takenOrQuota(f.holidayDaysTaken, f.holidayQuota) - (Number(f.holidayQuota) || 0))}
                onChange={(e) => {
                  const v = e.target.value;
                  setExcessStr(v);
                  if (v !== '' && v !== '-' && Number.isFinite(Number(v))) set('holidayDaysTaken', Math.max(0, (Number(f.holidayQuota) || 0) + Number(v)));
                }}
                onBlur={() => setExcessStr(null)}
                className={`w-full px-2 py-1.5 text-sm border rounded-lg text-right font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100 ${calc.excessDays > 0 ? 'border-red-300 text-red-600' : calc.excessDays < 0 ? 'border-emerald-300 text-emerald-700' : 'border-stone-300'}`} />
            </EditorRow>
            <div className={`text-sm font-medium py-1 ${holidayTone(calc.holiday)}`}>
              {holidayBalanceText(calc.holiday)}
              <span className="block text-2xs font-normal text-stone-400">ค่าแรง/วัน {fmtMoney(calc.daily)} ฿ = เงินเดือนเต็มเดือน {fmtMoney(f.salaryRate)} ÷ 30</span>
            </div>
            <input disabled={locked} value={f.holidayNote} onChange={(e) => set('holidayNote', e.target.value)} placeholder="หมายเหตุวันหยุด เช่น ลาป่วย 2 วัน (ไม่บังคับ — เก็บไว้ดูตอนพิจารณาขึ้นเงินเดือน)" className="w-full mt-1 px-2 py-1.5 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
          </div>

          {/* รายการหัก */}
          <div className="bg-red-50/40 rounded-xl p-4">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-red-700 mb-2"><TrendingDown className="w-4 h-4" />รายการหัก</div>
            {calc.excessHolidayDeduction > 0 && <EditorRow label={`หักหยุดเกินสิทธิ (${fmtDaysUI(calc.excessDays)} วัน)`} hint="อัตโนมัติ"><div className="text-right text-sm text-red-600 py-1.5">−{fmtMoney(calc.excessHolidayDeduction)}</div></EditorRow>}
            <EditorRow label="หักมาสาย">{numInput('lateDeduction')}</EditorRow>
            <EditorRow label="ประกันสังคม" hint={ssoNow ? ssoHint(ssoNow) : 'ไม่มีทะเบียนประกันสังคมที่ธุรกิจนี้'}>{numInput('socialSecurity')}</EditorRow>
            {ssoOff && (
              <div className="flex items-center justify-between gap-2 -mt-1 mb-2 px-2 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                <span>ไม่ตรงสูตร — ตามสูตรควรเป็น {fmtMoney(ssoNow?.employee ?? 0)}</span>
                {!locked && <button type="button" onClick={() => set('socialSecurity', ssoNow?.employee ?? 0)} className="px-2 py-0.5 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded font-medium">ใช้ตามสูตร</button>}
              </div>
            )}
            <EditorRow label="ค่าห้องพัก" hint={!existing && roomFeePrefill != null ? 'จากหน้าค่าห้อง (มิเตอร์) งวดนี้' : undefined}>{numInput('roomFee')}</EditorRow>
            {roomFeeDiffers(roomFeePrefill, f.roomFee) && (
              <div className="mb-2 flex items-start justify-between gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                <div className="min-w-0"><b>หน้าค่าห้องงวดนี้:</b> {fmtMoney(roomFeePrefill)} (ในเงินเดือน {fmtMoney(f.roomFee)})</div>
                {!locked && <button type="button" onClick={() => set('roomFee', roomFeePrefill)} className="flex-shrink-0 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg font-medium">ใช้ยอดนี้</button>}
              </div>
            )}
            <EditorRow label="รับผ่านบัญชี บ.วีเอสจง แล้ว" hint="เงินที่จ่ายไปแล้ว">{numInput('paidViaCompany')}</EditorRow>
            <div className="mt-2 pt-2 border-t border-red-100 space-y-3">
              <EditorItemList title="เบิกล่วงหน้า" list={advances} setList={setAdvances} color="text-red-600" addLabel="เพิ่มการเบิก" disabled={locked} priceMap={priceMaps.advance} />
              <EditorItemList title="หักอื่นๆ" list={otherDeductions} setList={setOtherDeductions} color="text-red-600" addLabel="เพิ่มรายการหัก" disabled={locked} priceMap={priceMaps.other_deduction} />
            </div>
          </div>

          <FormField label="หมายเหตุ"><textarea disabled={locked} value={f.note} onChange={(e) => set('note', e.target.value)} rows={2} className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" /></FormField>

          {/* สรุป */}
          <div className="bg-emerald-900 text-white rounded-xl p-4">
            <div className="flex justify-between text-sm text-emerald-100"><span>รายรับรวม</span><span>{fmtMoney(calc.totalIncome)} ฿</span></div>
            <div className="flex justify-between text-sm text-emerald-100 mt-1"><span>หักรวม</span><span>−{fmtMoney(calc.totalDeduction)} ฿</span></div>
            {calc.rounding !== 0 && <div className="flex justify-between text-xs text-emerald-200/80 mt-1"><span>ปัดเศษเป็นบาทเต็ม (ก่อนปัด {fmtMoney(calc.netExact)})</span><span>{calc.rounding > 0 ? '+' : '−'}{fmtMoney(Math.abs(calc.rounding))} ฿</span></div>}
            <div className="flex justify-between items-center mt-2 pt-2 border-t border-emerald-700">
              <span className="font-semibold">เงินเดือนสุทธิ</span>
              <span className="text-xl font-bold text-amber-300">{fmtMoney(calc.net)} ฿</span>
            </div>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-stone-200 bg-stone-50 flex justify-end gap-2">
          {locked ? (
            <button onClick={() => setUnlocked(true)} className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-amber-950 rounded-lg text-sm font-medium"><Edit2 className="w-4 h-4" />แก้ไขงวดนี้</button>
          ) : isFinalized && unlocked ? (
            <>
              <button onClick={() => save(false)} disabled={saving} className="px-4 py-2 text-amber-700 hover:bg-amber-50 border border-amber-300 rounded-lg text-sm font-medium">บันทึก + เปิดเป็นร่าง</button>
              <button onClick={() => save(true)} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 bg-emerald-900 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"><CheckCircle2 className="w-4 h-4" />{saving ? 'กำลังบันทึก...' : 'บันทึก (คงปิดงวด)'}</button>
            </>
          ) : (
            <>
              <button onClick={() => save(false)} disabled={saving} className="px-4 py-2 text-stone-700 hover:bg-stone-100 rounded-lg text-sm font-medium">{saving ? 'กำลังบันทึก...' : 'บันทึกร่าง'}</button>
              <button onClick={() => save(true)} disabled={saving} className="flex items-center gap-1.5 px-4 py-2 bg-emerald-900 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"><CheckCircle2 className="w-4 h-4" />บันทึก + ปิดงวด</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ============ PAYROLL QUICK ENTRY (Spreadsheet / Cards) ============
function PayrollQuickEntry({ bizEmployees, guestIds = new Set(), homeOf = () => '', positions, deptOrder, canReorder, onDirtyChange, findConflicts, payrollByEmp, itemsByPayroll, commissionMap, roomRentMap, recurringTaskMap, advanceMap, year, month, businessId, publicHolidays = [], ops, ssoCalc, ssoReady = true, ssoLive = true, onSaved, onOpenDetail }) {
  const isMobile = useIsMobile(1023); // รวมจอพับที่กางและแท็บเล็ต: การ์ดแทนตาราง
  const [openRows, setOpenRows] = useState(() => new Set()); // มือถือ: ทุกคนเป็นแถวเดียว (รูป ชื่อ ป้าย สุทธิ) กดเพื่อกางกรอก
  const [drafts, setDrafts] = useState({});
  const [touched, setTouched] = useState(() => new Set());
  const [itemsEmp, setItemsEmp] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pastBonus, setPastBonus] = useState([]);
  const [priceMaps, setPriceMaps] = useState({});

  // ดึงรายการงานเสริมที่เคยใช้ในอดีต (เช่น ล้างห้องน้ำ) + ราคาล่าสุดที่จำไว้ของแต่ละรายการ
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const labels = ops.payrollItem.distinctLabels ? await ops.payrollItem.distinctLabels('bonus_task') : [];
      const prices = ops.payrollItem.recentPrices ? await ops.payrollItem.recentPrices() : {};
      if (!cancelled) { setPastBonus([...new Set(['ล้างห้องน้ำ', ...labels])]); setPriceMaps(prices || {}); }
    })();
    return () => { cancelled = true; };
  }, []);

  // "เบิกล่วงหน้า" จัดการเป็นรายการ advance ที่มี label คงที่ (โชว์เป็นช่องเดียวในตารางกรอกเร็ว)
  const ADV_LABEL = 'เบิกล่วงหน้า';
  const quickAdvance = (empId) => {
    const it = (drafts[empId]?.items || []).find((i) => i.kind === 'advance' && i.label === ADV_LABEL);
    return it ? it.amount : '';
  };
  const setQuickAdvance = (empId, value) => {
    const items = (drafts[empId]?.items || []).filter((i) => !(i.kind === 'advance' && i.label === ADV_LABEL));
    if (value !== '' && Number(value)) items.push({ kind: 'advance', label: ADV_LABEL, amount: value });
    updItems(empId, items);
  };

  // ลายเซ็นของข้อมูลพนักงาน แบบไม่สนลำดับ (เรียงก่อน join)
  // ใช้เป็น dep แทน bizEmployees เพื่อไม่ให้ "แค่ลากสลับลำดับ" ไปล้างค่าที่ยังพิมพ์ค้างอยู่
  const empSig = useMemo(() => bizEmployees
    .map(({ photo, workPermitDocs, passportDocs, applicationDocs, ...rest }) => JSON.stringify(rest))
    .sort()
    .join('|'), [bizEmployees]);

  // init drafts เมื่อข้อมูลเปลี่ยน
  useEffect(() => {
    const d = {};
    bizEmployees.forEach((emp) => {
      const p = payrollByEmp[emp.id];
      const its = p ? (itemsByPayroll[p.id] || []) : [];
      d[emp.id] = buildPayrollDraft(emp, p, its, year, month, businessId, publicHolidays);
      // คนต่างธุรกิจ (ยังไม่มีแถว): ฐาน 0 ไม่มีวันหยุด/คอม/ประกันสังคม — มีแค่งานเสริมกับค่าห้อง
      if (!p && guestIds.has(emp.id)) Object.assign(d[emp.id], { baseSalary: 0, salaryRate: 0, holidayQuota: 0, holidayDaysTaken: 0, commission: 0 });
      if (!p && !guestIds.has(emp.id) && commissionMap && commissionMap[emp.id]) d[emp.id].commission = commissionMap[emp.id];
      // ประกันสังคมของแถวใหม่ — คิดหลังใส่คอมแล้ว (ธุรกิจที่เปิด "นับค่าคอม" จะได้ยอดถูก)
      if (!p) d[emp.id].socialSecurity = guestIds.has(emp.id) ? 0 : (ssoCalc?.(emp.id, d[emp.id])?.employee ?? 0);
      if (!p && roomRentMap && roomRentMap[emp.id] != null) d[emp.id].roomFee = roomRentMap[emp.id];
      // งานเสริมประจำ → เติมเป็นรายการ bonus_task ให้คนที่ยังไม่ได้ทำเงินเดือนงวดนี้
      if (!p && recurringTaskMap && (recurringTaskMap[emp.id] || []).length) {
        d[emp.id].items = [...(d[emp.id].items || []), ...recurringTaskMap[emp.id].map((t) => ({ kind: 'bonus_task', label: t.label, amount: t.amount, recurring: true }))];
      }
      // เบิกเงินระหว่างเดือน → เติมยอดรวมเข้าช่อง "เบิก" (label 'เบิกล่วงหน้า') ให้คนที่ยังไม่ได้ทำเงินเดือน
      if (!p && advanceMap && advanceMap[emp.id]) {
        d[emp.id].items = [...(d[emp.id].items || []).filter((i) => !(i.kind === 'advance' && i.label === 'เบิกล่วงหน้า')), { kind: 'advance', label: 'เบิกล่วงหน้า', amount: advanceMap[emp.id] }];
      }
    });
    setDrafts(d);
    setTouched(new Set());
    // ตั้งใจใช้ empSig แทน bizEmployees — ดูคอมเมนต์ด้านบน
    // publicHolidays ไม่อยู่ใน dep: เปลี่ยนรายการวันหยุดกลางงวดไม่ควรล้างค่าที่พิมพ์ค้าง (มีผลกับงวดถัดไปที่เปิดใหม่)
  }, [empSig, payrollByEmp, itemsByPayroll, commissionMap, roomRentMap, recurringTaskMap, advanceMap]);

  // บอกหน้าแม่ว่ามีค่าค้างยังไม่บันทึกไหม → หน้าแม่จะได้ไม่ดึงข้อมูลใหม่มาทับตอนสลับแท็บ
  // นับ itemsEmp ด้วย: popup งานเสริม/เบิก เก็บรายการไว้ใน state ของตัวเอง ยังไม่เข้า touched
  // ถ้าไม่นับ พอสลับแอปแล้วกลับมา หน้าจะถูกโหลดใหม่ทั้งตาราง popup หายพร้อมของที่พิมพ์ไว้
  // เงื่อนไขต้องตรงกับตอน render popup เป๊ะ (itemsEmp && drafts[itemsEmp.id])
  // ไม่งั้นถ้าแถวนั้นหายไประหว่างเปิด popup ค้างไว้ (เช่น มีคนกดลาออกให้จากอีกเครื่อง)
  // itemsEmp จะค้างเป็นค่าเก่า แล้ว dirty ติดอยู่ตลอด ทำให้ไม่ดึงข้อมูลใหม่อีกเลย
  useEffect(() => {
    onDirtyChange?.(touched.size > 0 || !!(itemsEmp && drafts[itemsEmp.id]));
    return () => onDirtyChange?.(false);
  }, [touched, itemsEmp, drafts]);

  const upd = (empId, field, value) => {
    setDrafts((prev) => ({ ...prev, [empId]: { ...prev[empId], [field]: value } }));
    setTouched((prev) => new Set(prev).add(empId));
  };
  const updItems = (empId, items) => {
    setDrafts((prev) => ({ ...prev, [empId]: { ...prev[empId], items } }));
    setTouched((prev) => new Set(prev).add(empId));
  };

  // navigation: Enter/ลูกศร เลื่อนแนวตั้ง
  const onKeyNav = (e, col, rowIdx) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      document.querySelector(`[data-cell="${col}-${rowIdx + 1}"]`)?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      document.querySelector(`[data-cell="${col}-${rowIdx - 1}"]`)?.focus();
    }
  };

  const eligible = useMemo(() => bizEmployees.filter((e) => guestIds.has(e.id) || Number(e.baseSalary) > 0), [bizEmployees, guestIds]);
  // คนต่างธุรกิจที่มีอะไรให้บันทึก (งานเสริม/เบิก/ค่าห้อง) — ไม่มีเลยไม่ต้องสร้างแถว
  const guestHasData = (d) => !!d && ((d.items || []).some((i) => Number(i.amount)) || Number(d.roomFee) > 0);
  const noSalaryCount = bizEmployees.length - eligible.length;
  // คนที่ยังไม่มีแถวเงินเดือนงวดนี้ใน DB (หน้าจอโชว์ตัวเลขตั้งต้นให้ แต่ยังไม่ได้บันทึก)
  // เดิม "บันทึกทั้งหมด" บันทึกเฉพาะแถวที่แก้ → คนที่ไม่มีอะไรต้องแก้ไม่เคยถูกบันทึก (พ.ย. 69 ค้าง 8 คน)
  // รายงาน/สลิปขึ้น "ยังไม่ได้ทำเงินเดือน" และบันทึกคอมไม่เข้า (sync เฉพาะแถวที่มีอยู่)
  // ไม่นับคนที่เงินเดือนที่ธุรกิจนี้เป็น 0 (สังกัดเพิ่มเติม ไม่ได้แยกเงินเดือน) — saveAll ข้ามอยู่แล้ว
  const unsaved = useMemo(() => eligible.filter((e) => !payrollByEmp[e.id] && (guestIds.has(e.id) ? guestHasData(drafts[e.id]) : Number(drafts[e.id]?.baseSalary) > 0)), [eligible, payrollByEmp, drafts, guestIds]);
  const pendingIds = useMemo(() => new Set([...touched, ...unsaved.map((e) => e.id)]), [touched, unsaved]);

  // ---- งานเสริมประจำที่ยังไม่อยู่ในเงินเดือน ----
  // ตอนสร้างแถวใหม่ระบบเติมให้เอง (ข้างบน) แต่ถ้าแถวเงินเดือนถูกสร้าง "ก่อน" ตั้งงานเสริมประจำของเดือนนั้น
  // (เคยเกิดจริง: ทำเงินเดือน 08:24 แล้วค่อยตั้งงานเสริม 08:43) รายการจะไม่เข้า → ตรวจแล้วให้กดใส่ทีเดียวทั้งหมด
  // เทียบด้วยชื่อรายการ: ถ้ามีงานชื่อเดียวกันอยู่แล้ว (ไม่ว่ายอดเท่าไหร่) ถือว่าใส่แล้ว
  const missingRecurring = useMemo(() => {
    const open = [], locked = [];
    eligible.forEach((emp) => {
      const d = drafts[emp.id]; if (!d) return;
      const miss = missingRecurringTasks(recurringTaskMap?.[emp.id], d.items);
      if (!miss.length) return;
      (d.status === 'finalized' ? locked : open).push({ emp, tasks: miss });
    });
    return { open, locked };
  }, [eligible, drafts, recurringTaskMap]);
  const applyMissingRecurring = () => {
    if (!missingRecurring.open.length) return;
    setDrafts((prev) => {
      const next = { ...prev };
      missingRecurring.open.forEach(({ emp, tasks }) => {
        const d = next[emp.id]; if (!d) return;
        next[emp.id] = { ...d, items: [...(d.items || []), ...tasks.map((t) => ({ kind: 'bonus_task', label: t.label, amount: t.amount, recurring: true }))] };
      });
      return next;
    });
    setTouched((prev) => { const n = new Set(prev); missingRecurring.open.forEach(({ emp }) => n.add(emp.id)); return n; });
  };

  // ---- ค่าห้องไม่ตรงกับหน้าค่าห้อง ----
  // ค่าห้องเติมให้เฉพาะตอนสร้างแถวเงินเดือนใหม่ (ข้างบน) · ถ้าทำเงินเดือนก่อนตั้งหน้าค่าห้อง/ก่อนจดมิเตอร์เสร็จ
  // (เกิดจริง ต.ค. 69: แถวเงินเดือนสร้าง 14:38 หน้าค่าห้องสร้าง 14:50 และแก้มิเตอร์ต่อถึงสิ้นเดือน) แถวเดิมจะค้างยอดเก่า/0
  // ช่องค่าห้องในกรอกเร็วแก้ไม่ได้ (ให้แก้ที่หน้าค่าห้อง) → ตรวจแล้วให้กดอัปเดตทีเดียว · ไม่อัปเดตเอง ให้ผู้ใช้เห็นก่อนแล้วกดบันทึกเอง
  const roomMismatch = useMemo(() => {
    const open = [], locked = [];
    eligible.forEach((emp) => {
      const d = drafts[emp.id]; if (!d) return;
      const poolAmt = roomRentMap?.[emp.id];
      if (!roomFeeDiffers(poolAmt, d.roomFee)) return;
      (d.status === 'finalized' ? locked : open).push({ emp, from: Number(d.roomFee) || 0, to: poolAmt });
    });
    return { open, locked };
  }, [eligible, drafts, roomRentMap]);
  // กดแล้วบันทึกลง DB ทันที (เดิมแค่เติม draft แล้วต้องกด "บันทึกทั้งหมด" อีกที → ผู้ใช้กดอัปเดตแล้วออกจากหน้า กล่องเลยกลับมาทุกครั้ง)
  // ถ้ามีแถวอื่นแก้ค้างอยู่ ถามก่อน เพราะ saveAll จะบันทึกของที่ค้างไปพร้อมกัน
  const applyRoomMismatch = async () => {
    if (!roomMismatch.open.length || saving) return;
    const roomIds = new Set(roomMismatch.open.map(({ emp }) => emp.id));
    const pendingOther = [...touched].filter((id) => !roomIds.has(id)).length;
    if (pendingOther > 0 && !confirm(`มีข้อมูลที่แก้ค้างไว้ยังไม่บันทึกอีก ${pendingOther} คน\n\nจะบันทึกค่าห้อง ${roomIds.size} คน พร้อมกับที่แก้ค้างไว้เลยไหม?`)) return;
    const nextDrafts = { ...drafts };
    roomMismatch.open.forEach(({ emp, to }) => { if (nextDrafts[emp.id]) nextDrafts[emp.id] = { ...nextDrafts[emp.id], roomFee: to }; });
    const nextTouched = new Set(touched); roomIds.forEach((id) => nextTouched.add(id));
    setDrafts(nextDrafts);
    setTouched(nextTouched);
    await saveAll({ drafts: nextDrafts, touched: nextTouched });
  };

  // ---- ยอดเบิกไม่ตรงกับหน้าเบิกเงิน ----
  // ยอดเบิกเติมให้เฉพาะตอนสร้างแถวใหม่ · เบิกหลังสร้างแถวแล้วไม่ตามมา (เกิดจริง ธ.ค. 69: แถวสร้าง 1 ธ.ค. เบิก 25 ธ.ค. → ไม่ถูกหัก)
  // เทียบกับค่าที่บันทึกแล้ว ไม่ใช่ที่กำลังพิมพ์ — กล่องจะได้ไม่เด้งขึ้นลงระหว่างกรอกช่อง "เบิก"
  // short = หักขาด กดใส่ให้ได้ · other = หักเกิน (อาจตั้งใจเพิ่มเอง) หรือปิดงวดแล้ว → บอกอย่างเดียว ไม่แก้ให้
  const advanceMismatch = useMemo(() => {
    const short = [], other = [];
    eligible.forEach((emp) => {
      const p = payrollByEmp[emp.id]; if (!p) return;
      const diff = advanceDiff(advanceMap?.[emp.id], itemsByPayroll[p.id]); if (!diff) return;
      const locked = p.status === 'finalized';
      (!locked && diff.from < diff.to ? short : other).push({ emp, ...diff, locked });
    });
    return { short, other };
  }, [eligible, payrollByEmp, itemsByPayroll, advanceMap]);
  const applyAdvanceMismatch = async () => {
    if (!advanceMismatch.short.length || saving) return;
    const ids = new Set(advanceMismatch.short.map(({ emp }) => emp.id));
    const pendingOther = [...touched].filter((id) => !ids.has(id)).length;
    if (pendingOther > 0 && !confirm(`มีข้อมูลที่แก้ค้างไว้ยังไม่บันทึกอีก ${pendingOther} คน\n\nจะบันทึกยอดเบิก ${ids.size} คน พร้อมกับที่แก้ค้างไว้เลยไหม?`)) return;
    const nextDrafts = { ...drafts };
    advanceMismatch.short.forEach(({ emp, to }) => { if (nextDrafts[emp.id]) nextDrafts[emp.id] = { ...nextDrafts[emp.id], items: fillAdvance(nextDrafts[emp.id].items, to) }; });
    const nextTouched = new Set(touched); ids.forEach((id) => nextTouched.add(id));
    setDrafts(nextDrafts);
    setTouched(nextTouched);
    await saveAll({ drafts: nextDrafts, touched: nextTouched });
  };

  // ---- จัดกลุ่มตามแผนก (แผนกมาจากตำแหน่ง · ลำดับแผนก + ลำดับคน มาจาก display_order ที่ผู้ใช้ลากจัดเอง) ----
  const groups = useMemo(() => {
    const map = new Map();
    eligible.forEach((e) => {
      const dept = guestIds.has(e.id) ? GUEST_GROUP : employeeDepartment(e, positions, businessId);
      if (!map.has(dept)) map.set(dept, { id: dept, name: dept === GUEST_GROUP ? GUEST_GROUP_NAME : dept, rows: [] });
      map.get(dept).rows.push(e);
    });
    const deptPos = deptOrder || {};
    const out = [...map.values()];
    // แผนกที่ยังไม่เคยจัดลำดับไปต่อท้าย · "ไม่ระบุแผนก" อยู่ล่างสุดเสมอ
    out.sort((a, b) => {
      if (a.id === GUEST_GROUP) return 1; // ต่างธุรกิจ ล่างสุดเสมอ
      if (b.id === GUEST_GROUP) return -1;
      if (a.id === NO_DEPT) return 1;
      if (b.id === NO_DEPT) return -1;
      const ap = deptPos[a.id] == null ? Infinity : deptPos[a.id];
      const bp = deptPos[b.id] == null ? Infinity : deptPos[b.id];
      return ap === bp ? a.name.localeCompare(b.name, 'th') : ap - bp;
    });
    return out;
  }, [eligible, positions, businessId, deptOrder, guestIds]);

  // แถวแบนราบ: หัวข้อโซน + คน — เพื่อให้เลข rowIdx (ใช้กับ Enter/ลูกศร) ไล่ต่อเนื่องข้ามโซน
  const flatRows = useMemo(() => {
    const out = []; let i = 0;
    groups.forEach((g) => { out.push({ type: 'group', g }); g.rows.forEach((emp) => { out.push({ type: 'emp', emp, g, rowIdx: i }); i += 1; }); });
    return out;
  }, [groups]);

  const empGroupOf = useMemo(() => {
    const m = {};
    groups.forEach((g) => g.rows.forEach((e) => { m[e.id] = g.id; }));
    return (id) => m[id];
  }, [groups]);
  const deptIds = useMemo(() => groups.filter((g) => g.id !== NO_DEPT && g.id !== GUEST_GROUP).map((g) => g.id), [groups]);
  const empIds = useMemo(() => eligible.map((e) => e.id), [eligible]);
  const empDrag = useDragReorder(empIds, (next) => ops.displayOrder.reorder('employee', next), empGroupOf);
  // ลำดับแผนกเป็น global (ชื่อแผนกใช้ร่วมกันข้ามธุรกิจ) → ส่งลำดับของแผนกที่เห็นอยู่ให้ merge เข้าลำดับรวม
  const deptDrag = useDragReorder(deptIds, (next) => ops.displayOrder.reorderDepartments(next));
  const canDragDept = canReorder && deptIds.length > 1;

  const groupGrip = (g, mobile) => (
    <div className={`flex items-center gap-2 ${mobile ? 'px-1 pt-3 pb-1' : ''}`}>
      {canDragDept && g.id !== NO_DEPT && g.id !== GUEST_GROUP && (
        <span {...deptDrag.bindHandle(g.id, true)} title="ลากเพื่อสลับลำดับแผนก" className="text-stone-400 hover:text-stone-600 -ml-1">
          <GripVertical className="w-4 h-4" />
        </span>
      )}
      <Layers className={`w-4 h-4 ${g.id === GUEST_GROUP ? 'text-orange-600' : 'text-emerald-700'}`} />
      <span className={`text-sm font-bold ${g.id === GUEST_GROUP ? 'text-orange-800' : 'text-emerald-900'}`}>{g.name}</span>
      <span className="text-sm text-stone-500">({g.rows.length} คน)</span>
      {g.id === GUEST_GROUP && <span className="text-2xs text-stone-400">สังกัดธุรกิจอื่น · งานเสริมที่นี่ − ค่าห้อง (ติดลบ = ต้องเก็บเงินจากเขา)</span>}
    </div>
  );

  const draftsState = drafts, touchedState = touched;
  // override: { drafts, touched } — ใช้ตอนต้องบันทึกทันทีหลังแก้ draft (setState ยังไม่ทัน) เช่น ปุ่มอัปเดตค่าห้อง
  const saveAll = async (override = {}) => {
    if (!ssoReady) { alert('โหลดข้อมูลประกันสังคมไม่สำเร็จ — รีเฟรชหน้าก่อนบันทึก (กันยอดประกันสังคมเป็น 0)'); return; }
    const drafts = override.drafts || draftsState;
    // บันทึกแถวที่แก้ + คนที่ยังไม่มีแถวเงินเดือน (ทั้งตอนกด "บันทึกทั้งหมด" และปุ่มอัปเดตค่าห้อง)
    const touched = new Set([...(override.touched || touchedState), ...unsaved.map((e) => e.id)]);
    setSaving(true);
    try {
      const chk = findConflicts ? await findConflicts([...touched]) : { ok: true, names: [] };
      if (!chk.ok) {
        alert('ตรวจสอบข้อมูลล่าสุดไม่สำเร็จ (อินเทอร์เน็ตมีปัญหา?)\n\nยังไม่ได้บันทึกอะไรลงไป — กรุณาลองใหม่อีกครั้ง');
        return;
      }
      if (chk.names.length) {
        alert(`ข้อมูลของ ${chk.names.join(', ')} ถูกแก้จากที่อื่นหลังจากเปิดหน้านี้\n\n`
          + 'ยังไม่ได้บันทึกอะไรลงไป — กรุณารีเฟรชหน้าก่อน แล้วกรอกใหม่ เพื่อไม่ให้เขียนทับงานของคนอื่น');
        return;
      }
      for (const empId of touched) {
        const emp = bizEmployees.find((e) => e.id === empId);
        const draft = drafts[empId];
        if (!emp || !draft) continue;
        if (guestIds.has(empId) ? (!payrollByEmp[empId] && !guestHasData(draft)) : !Number(draft.baseSalary)) continue;
        const salaryRate = Number(draft.salaryRate) || Number(draft.baseSalary) || 0;
        const ssoC = ssoCalc?.(empId, draft) || null; // ส่วนบริษัท + ฐาน ตามสูตร
        const payload = {
          employeeId: empId, businessId, periodYear: year, periodMonth: month,
          baseSalary: Number(draft.baseSalary) || 0, salaryRate, dailyRate: salaryRate / 30,
          holidayQuota: Math.round(Number(draft.holidayQuota) || 0),
          commission: Number(draft.commission) || 0,
          holidayDaysTaken: takenOrQuota(draft.holidayDaysTaken, draft.holidayQuota),
          holidayNote: draft.holidayNote?.trim() || null,
          lateDeduction: Number(draft.lateDeduction) || 0,
          socialSecurity: Number(draft.socialSecurity) || 0,
          ...(!ssoLive && payrollByEmp[empId]
            ? { socialSecurityEmployer: payrollByEmp[empId].socialSecurityEmployer ?? 0, socialSecurityWageBase: payrollByEmp[empId].socialSecurityWageBase ?? null }
            : { socialSecurityEmployer: ssoC?.employer ?? 0, socialSecurityWageBase: ssoC?.wageBase ?? null }),
          roomFee: Number(draft.roomFee) || 0,
          paidViaCompany: Number(draft.paidViaCompany) || 0,
          note: draft.note || null,
          status: draft.status || 'draft',
          updatedAt: new Date().toISOString(),
        };
        const saved = await ops.payroll.upsert(payload);
        if (!saved) continue;
        const oldItems = await ops.payrollItem.listByPayrolls([saved.id]);
        for (const it of oldItems) await ops.payrollItem.delete(it.id);
        for (const it of (draft.items || [])) {
          if (!it.label?.trim() && !Number(it.amount)) continue;
          await ops.payrollItem.add({ payrollId: saved.id, kind: it.kind, label: it.label?.trim() || '-', amount: Number(it.amount) || 0 });
        }
      }
      onSaved();
    } finally { setSaving(false); }
  };

  // input ในตาราง — ตัวใหญ่ อ่านง่าย ขอบชัด (ผู้ใช้บอกว่าตารางเดิมขาวโล่ง ตัวเล็ก อ่านยาก)
  const qInputCls = 'px-2 py-1 text-sm tabular-nums text-right text-stone-900 bg-white border border-stone-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 disabled:bg-stone-100 disabled:text-stone-400 disabled:shadow-none';
  // สุทธิของแถว (ใช้รวมยอดรายแผนกที่หัวกลุ่ม)
  const netOf = (empId) => {
    const d = drafts[empId]; if (!d) return 0;
    return computePayroll({ ...d, holidayDaysTaken: takenOrQuota(d.holidayDaysTaken, d.holidayQuota) }, d.items).net;
  };
  const Cell = ({ empId, field, col, rowIdx, locked, w = 'w-20', min }) => (
    <input
      type="number" step="0.01" inputMode="decimal" min={min}
      data-cell={`${col}-${rowIdx}`}
      disabled={locked}
      value={drafts[empId]?.[field] ?? ''}
      onChange={(e) => upd(empId, field, e.target.value)}
      onKeyDown={(e) => onKeyNav(e, col, rowIdx)}
      onFocus={(e) => e.target.select()}
      className={`${w} ${qInputCls}`}
    />
  );

  // รายการที่โชว์ในคอลัมน์ "รายการ" — ตัด "เบิกล่วงหน้า" ออก เพราะมีคอลัมน์ "เบิก" ของตัวเองอยู่แล้ว
  // (ไม่งั้นแถวเดียวจะเห็นยอดเบิกซ้ำสองที่)
  const listedItems = (empId) => (drafts[empId]?.items || [])
    .filter((i) => !(i.kind === 'advance' && i.label === ADV_LABEL))
    .filter((i) => i.label?.trim() || Number(i.amount));
  const itemCount = (empId) => listedItems(empId).length;
  // งานเสริม = บวก · เบิก/หักอื่นๆ = ลบ
  const itemSign = (kind) => (kind === 'bonus_task' ? 1 : -1);
  const itemLines = (empId, max) => {
    const list = listedItems(empId);
    return (max ? list.slice(0, max) : list).map((it, i) => {
      const sign = itemSign(it.kind);
      // วางจำนวนเงินไว้ "ซ้าย" ก่อนชื่อ — คอลัมน์ "สุทธิ" ตรึงอยู่ขวาสุด (sticky) และทับเนื้อหา
      // ถ้าดันจำนวนเงินไปชิดขวาแบบ justify-between ตัวเลขจะโดนบังจนอ่านไม่ครบ (เคยเป็น "+2,00")
      // แยกเป็น 2 บรรทัด (ตัวเลขบน / ชื่อล่างแบบตัดคำ) เพื่อให้คอลัมน์แคบลง
      // ตารางจะได้ไม่กว้างเกินจอจนต้องเลื่อนแนวนอน — เพราะพอเลื่อนแล้วคอลัมน์ "ชื่อ" ที่ตรึงซ้าย
      // จะไปบังคอลัมน์ "ฐาน" จนอ่านเป็นตัวเลขผิด (เช่น 22,000.00 เหลือ 00.00)
      return (
        <div key={i} className="leading-tight max-w-[150px]">
          <span className={`tabular-nums font-medium ${sign > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {sign > 0 ? '+' : '−'}{fmtMoney(Math.abs(Number(it.amount) || 0))}
          </span>
          <div className="text-stone-500 break-words">
            {it.label?.trim() || '—'}
            {it.recurring && <span className="ml-1 px-1 rounded bg-amber-100 text-amber-800 text-2xs align-middle" title="จากหน้างานเสริมประจำ">ประจำ</span>}
          </div>
        </div>
      );
    });
  };

  // ช่องประกันสังคม (อ่านอย่างเดียว): ยอดหักพนักงาน + ส่วนบริษัท · งวดที่ระบบดูแล (≥ ต.ค. 69) ถ้าไม่ตรงสูตร → เหลือง + บอกยอดตามสูตร
  const ssoCellView = (empId, d) => {
    const amt = Number(d.socialSecurity) || 0;
    const c = ssoCalc?.(empId, d) || null;
    const off = ssoLive && ssoReady && amt !== (c?.employee ?? 0);
    const tip = [c ? ssoHint(c) : 'ไม่มีทะเบียนประกันสังคมที่ธุรกิจนี้', off ? `ยอดในงวดนี้ไม่ตรงสูตร (สูตร ${fmtMoney(c?.employee ?? 0)}) — แก้ที่หน้าแก้รายคน หรือปุ่ม "คำนวณประกันสังคมใหม่"` : ''].filter(Boolean).join(' · ');
    // ส่วนบริษัท: ตรงกับที่จะบันทึก — ปิดงวดแล้ว / งวดก่อน ต.ค. 69 = ค่าที่บันทึกไว้ · นอกนั้น = ตามสูตร
    const saved = payrollByEmp[empId];
    const er = saved && (d.status === 'finalized' || !ssoLive) ? saved.socialSecurityEmployer : c?.employer;
    return (
      <div className="leading-tight text-right" title={tip}>
        <div className={off ? 'text-amber-700 font-semibold' : amt ? 'text-red-600' : 'text-stone-300'}>{amt ? `−${fmtMoney(amt)}` : '—'}</div>
        {Number(er) > 0 && <div className="text-2xs text-stone-500">บริษัท {fmtMoney(er)}</div>}
        {off && <div className="text-2xs text-amber-700">สูตร {fmtMoney(c?.employee ?? 0)}</div>}
      </div>
    );
  };

  return (
    <div>
      <div className="hidden lg:flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="text-sm text-stone-500">
          {touched.size > 0
            ? <span className="text-amber-700 font-medium">● แก้ไข {touched.size} คน ยังไม่บันทึก</span>
            : unsaved.length > 0
            ? <span className="text-orange-700 font-medium">● ยังไม่ได้บันทึกเงินเดือนงวดนี้ {unsaved.length} คน</span>
            : isMobile ? '' : `พิมพ์ตัวเลขในช่อง → กด Enter ลงคนถัดไป${canReorder ? (isMobile ? ' · แตะค้างที่ชื่อเพื่อสลับลำดับ' : ' · ลากไอคอนจุดหน้าชื่อเพื่อสลับลำดับ') : ''}`}
          {noSalaryCount > 0 && <span className="ml-2 text-amber-600">({noSalaryCount} คนยังไม่ตั้งเงินเดือน)</span>}
        </div>
        <button onClick={() => saveAll()} disabled={saving || pendingIds.size === 0} className="hidden lg:flex items-center gap-2 px-4 py-2 bg-emerald-900 hover:bg-emerald-800 disabled:bg-stone-300 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium">
          <Save className="w-4 h-4" />{saving ? 'กำลังบันทึก...' : `บันทึกทั้งหมด${pendingIds.size > 0 ? ` (${pendingIds.size})` : ''}`}
        </button>
      </div>

      <div className="mb-4 space-y-3 empty:hidden">
        {isMobile && noSalaryCount > 0 && <StackSection icon={Wallet} tone="soon" title="ยังไม่ตั้งเงินเดือน" chips={<StatusChip tone="soon">{noSalaryCount} คน</StatusChip>}><p className="text-sm text-stone-700">ตั้งได้ที่หน้าพนักงาน กดแก้ไขที่คนนั้น</p></StackSection>}
        {unsaved.length > 0 && (
          <StackSection icon={Save} tone="soon" title="ยังไม่ได้บันทึก" chips={<StatusChip tone="soon">{unsaved.length} คน</StatusChip>}>
            <p className="text-sm text-stone-700">ตัวเลขเป็นค่าตั้งต้น ยังไม่เข้ารายงานและสลิป กดบันทึกทั้งหมดเมื่อตรวจแล้ว</p>
            <div className="mt-3 flex flex-wrap gap-1.5">{unsaved.map((emp) => <span key={emp.id} className="px-2.5 py-1 rounded-full bg-stone-100 text-sm text-stone-800">{dispName(emp)}</span>)}</div>
          </StackSection>
        )}
        {(roomMismatch.open.length > 0 || roomMismatch.locked.length > 0) && (
          <StackSection icon={KeyRound} tone="soon" title="ค่าห้องไม่ตรง" chips={<StatusChip tone="soon">{roomMismatch.open.length + roomMismatch.locked.length} คน</StatusChip>}>
            <div className="divide-y divide-stone-200">
              {[...roomMismatch.open, ...roomMismatch.locked.map((x) => ({ ...x, locked: true }))].map(({ emp, from, to, locked: isLocked }) => (
                <div key={emp.id} className="py-2 text-sm"><div className="flex items-center justify-between gap-3"><span className="font-medium text-stone-800">{dispName(emp)}</span><span className="tabular-nums text-stone-600">{fmtMoney(from)} → <b className="text-stone-900">{fmtMoney(to)}</b></span></div>
                  {isLocked && <div className="text-xs text-stone-600">ปิดงวดแล้ว แก้ที่ "รายคน" กด "แก้ไขงวดนี้"</div>}</div>
              ))}
            </div>
            {roomMismatch.open.length > 0 && <button onClick={applyRoomMismatch} disabled={saving} className="mt-3 w-full md:w-auto min-h-[48px] px-4 bg-emerald-900 disabled:opacity-60 text-white rounded-lg text-sm font-semibold">{saving ? 'กำลังบันทึก...' : `อัปเดตค่าห้อง ${roomMismatch.open.length} คน`}</button>}
          </StackSection>
        )}
        {(advanceMismatch.short.length > 0 || advanceMismatch.other.length > 0) && (
          <StackSection icon={Wallet} tone="soon" title="ยอดเบิกไม่ตรง" chips={<StatusChip tone="soon">{advanceMismatch.short.length + advanceMismatch.other.length} คน</StatusChip>}>
            <p className="text-sm text-stone-700">ในเงินเดือน → ในหน้าเบิกเงินงวดนี้</p>
            <div className="divide-y divide-stone-200">
              {[...advanceMismatch.short, ...advanceMismatch.other].map(({ emp, from, to, locked }) => (
                <div key={emp.id} className="py-2 text-sm"><div className="flex items-center justify-between gap-3"><span className="font-medium text-stone-800">{dispName(emp)}</span><span className="tabular-nums text-stone-600">{fmtMoney(from)} → <b className="text-stone-900">{fmtMoney(to)}</b></span></div>
                  {locked ? <div className="text-xs text-stone-600">ปิดงวดแล้ว แก้ที่ "รายคน" กด "แก้ไขงวดนี้"</div> : from > to && <div className="text-xs text-stone-600">หักมากกว่าหน้าเบิกเงิน ตรวจแล้วแก้เองที่ช่องเบิก</div>}</div>
              ))}
            </div>
            {advanceMismatch.short.length > 0 && <button onClick={applyAdvanceMismatch} disabled={saving} className="mt-3 w-full md:w-auto min-h-[48px] px-4 bg-emerald-900 disabled:opacity-60 text-white rounded-lg text-sm font-semibold">{saving ? 'กำลังบันทึก...' : `ใส่ยอดเบิกให้ ${advanceMismatch.short.length} คน`}</button>}
          </StackSection>
        )}
        {(missingRecurring.open.length > 0 || missingRecurring.locked.length > 0) && (
          <StackSection icon={Sparkles} tone="soon" title="งานเสริมยังไม่เข้า" chips={<StatusChip tone="soon">{missingRecurring.open.length + missingRecurring.locked.length} คน</StatusChip>}>
            <div className="divide-y divide-stone-200">
              {[...missingRecurring.open, ...missingRecurring.locked.map((x) => ({ ...x, locked: true }))].map(({ emp, tasks, locked: isLocked }) => (
                <div key={emp.id} className="py-2 text-sm"><div className="font-medium text-stone-800">{dispName(emp)}</div><div className="text-stone-600">{tasks.map((t) => `${t.label} ${fmtMoney(t.amount)}`).join(' · ')}</div>
                  {isLocked && <div className="text-xs text-stone-600">ปิดงวดแล้ว ใส่ที่ "รายคน" กด "แก้ไขงวดนี้"</div>}</div>
              ))}
            </div>
            {missingRecurring.open.length > 0 && <button onClick={applyMissingRecurring} className="mt-3 w-full md:w-auto min-h-[48px] px-4 bg-emerald-900 text-white rounded-lg text-sm font-semibold">ใส่ให้ทั้งหมด {missingRecurring.open.length} คน</button>}
          </StackSection>
        )}
      </div>

      {isMobile ? (
        /* ===== มือถือ: การ์ด ===== */
        <div className="space-y-3">
          {flatRows.map((fr) => {
            if (fr.type === 'group') return (
              <div key={`g-${fr.g.id}`} data-drag-id={fr.g.id !== NO_DEPT && fr.g.id !== GUEST_GROUP ? fr.g.id : undefined} className={`rounded-lg ${dragClass(fr.g.id, deptDrag.dragId, deptDrag.overId)}`}>
                {groupGrip(fr.g, true)}
              </div>
            );
            const emp = fr.emp;
            const d = drafts[emp.id]; if (!d) return null;
            const locked = d.status === 'finalized';
            const calc = computePayroll({ ...d, holidayDaysTaken: takenOrQuota(d.holidayDaysTaken, d.holidayQuota) }, d.items);
            const dirty = touched.has(emp.id);
            const F = ({ label, field, hint }) => (
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="text-sm text-stone-600">{label}{hint && <span className="block text-2xs text-stone-400">{hint}</span>}</span>
                <input type="number" step="0.01" inputMode="decimal" disabled={locked} value={d[field] ?? ''} onChange={(e) => upd(emp.id, field, e.target.value)} onFocus={(e) => e.target.select()} className="w-32 px-3 py-1.5 text-sm text-right tabular-nums border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
              </div>
            );
            const toggleRow = () => setOpenRows((o) => { const n = new Set(o); if (n.has(emp.id)) n.delete(emp.id); else n.add(emp.id); return n; });
            const open = openRows.has(emp.id);
            const isNew = !dirty && pendingIds.has(emp.id);
            return (
              <div key={emp.id} data-drag-id={emp.id} className={`bg-white rounded-2xl border overflow-hidden ${dirty ? 'border-yellow-500' : 'border-stone-300'} ${dragClass(emp.id, empDrag.dragId, empDrag.overId)}`}>
                <button type="button" onClick={toggleRow} aria-expanded={open} className="w-full min-h-[68px] px-3.5 py-2.5 flex items-center gap-3 text-left active:bg-stone-50">
                  <span {...(canReorder ? empDrag.bindHandle(emp.id) : {})} title={canReorder ? 'แตะค้างที่รูปเพื่อลากสลับลำดับ' : undefined}><Avatar photo={emp.photo} name={dispName(emp)} size={44} /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-lg font-semibold leading-snug text-stone-800 truncate">{dispName(emp)}</span>
                    <span className="flex flex-wrap gap-1.5 mt-0.5">
                      {locked ? <StatusChip tone="done">ปิดแล้ว</StatusChip> : dirty || isNew ? <StatusChip tone="soon" icon={Save}>ยังไม่บันทึก</StatusChip> : <StatusChip icon={PencilLine}>ร่าง</StatusChip>}
                      {itemCount(emp.id) > 0 && <StatusChip icon={Sparkles} label="รายการเพิ่มหรือหัก">{itemCount(emp.id)}</StatusChip>}
                    </span>
                  </span>
                  <b className={`text-lg tabular-nums whitespace-nowrap ${calc.net < 0 ? 'text-red-700' : 'text-stone-900'}`}>{fmtMoney(calc.net)}</b>
                  <ChevronDown aria-hidden="true" className={`w-6 h-6 shrink-0 text-stone-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && <div className="px-4 pt-2 pb-4 border-t border-stone-300">
                <div className="pb-1 text-sm text-stone-600">#{emp.employeeNumber} · ฐาน {fmtMoney(d.baseSalary)} · {fmtMoney(calc.daily)}/วัน{guestIds.has(emp.id) && <span className="text-orange-800"> · ต่างธุรกิจ {homeOf(emp)}</span>}</div>
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-sm text-stone-700">หยุดจริง (วัน)<span className="block text-2xs text-stone-400">โควต้า {d.holidayQuota}{isCalendarScheme(emp) ? ' (ตามปฏิทิน)' : ''}</span><span className={`block text-2xs font-medium ${holidayTone(calc.holiday)}`}>{holidayBalanceText(calc.holiday, true)}</span></span>
                  <input type="number" min="0" step="0.5" inputMode="decimal" disabled={locked} value={d.holidayDaysTaken ?? ''} onChange={(e) => upd(emp.id, 'holidayDaysTaken', e.target.value)} onFocus={(e) => e.target.select()} className="w-32 px-3 py-1.5 text-sm text-right tabular-nums border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
                </div>
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-sm text-stone-600">เบิกล่วงหน้า</span>
                  <input type="number" step="0.01" inputMode="decimal" disabled={locked} value={quickAdvance(emp.id)} onChange={(e) => setQuickAdvance(emp.id, e.target.value)} onFocus={(e) => e.target.select()} className="w-32 px-3 py-1.5 text-sm text-right tabular-nums border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100" />
                </div>
                {F({ label: 'รับจากวีเอสจง', field: 'paidViaCompany' })}
                {/* ยอดที่มาจากหน้าอื่น (ดูอย่างเดียว) รวมไว้แถวเดียว */}
                <div className="mt-1.5 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 px-3 py-2 text-sm tabular-nums">
                  {[['ค่าห้อง', d.roomFee], ['คอมมิชชั่น', d.commission]].map(([label, v]) => (
                    <div key={label} className="min-w-0"><div className="text-xs text-stone-500">{label}</div><div className="text-stone-800">{Number(v) ? fmtMoney(v) : '—'}</div></div>
                  ))}
                  <div className="min-w-0 text-right"><div className="text-xs text-stone-500">ประกันสังคม</div>{ssoCellView(emp.id, d)}</div>
                </div>
                <button onClick={() => setItemsEmp(emp)} disabled={locked} className="w-full mt-2 min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50">
                  {itemCount(emp.id) === 0 ? (
                    <span className="flex items-center justify-center gap-1.5"><Plus className="w-3.5 h-3.5" />งานเสริม/เบิก/หักอื่นๆ</span>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 text-xs text-stone-400 mb-1"><Plus className="w-3 h-3" />งานเสริม/เบิก/หักอื่นๆ</div>
                      <div className="text-xs space-y-0.5">{itemLines(emp.id)}</div>
                    </>
                  )}
                </button>
                <button onClick={() => onOpenDetail(emp)} className="mt-3 w-full min-h-[48px] flex items-center justify-center gap-2 rounded-lg border border-emerald-800 text-sm font-semibold text-emerald-900"><Edit2 className="w-5 h-5" aria-hidden="true" />ดูละเอียด / ปิดงวด</button>
                </div>}
              </div>
            );
          })}
          {pendingIds.size > 0 && (
            <div className="sticky bottom-0 z-20 -mx-4 px-4 py-2.5 bg-white border-t border-stone-200">
              <button onClick={() => saveAll()} disabled={saving} className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-emerald-900 disabled:bg-stone-300 text-white rounded-lg font-semibold"><Save className="w-5 h-5" />{saving ? 'กำลังบันทึก...' : `บันทึกทั้งหมด (${pendingIds.size} คน)`}</button>
            </div>
          )}
        </div>
      ) : (
        /* ===== Desktop: ตาราง grid =====
           ปรับ 2 ธ.ค. 69 ให้อ่านง่าย: หัวตารางสีเข้มติดบน · ตัวเลขใหญ่ขึ้น (15px, tabular) สีเข้มขึ้น · แถวสลับสี
           · คอลัมน์ "รายการ" กินที่ว่างที่เหลือ (ตัวเลขไม่กระจายห่างกัน) · หยุด: ช่องกรอก + โควต้า/ผลอยู่ข้างๆ (แถวเตี้ยลง)
           · หัวแผนกมีแถบสี + ยอดสุทธิรวมของแผนก */
        <div className="bg-white rounded-xl border border-stone-300 shadow-sm overflow-auto max-h-[calc(100vh-240px)]">
          <table className="min-w-full text-sm tabular-nums">
            <thead className="text-sm font-semibold text-white">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-20 [&>th]:bg-emerald-900 [&>th]:py-2.5 [&>th]:whitespace-nowrap">
                <th className="text-left px-3 !left-0 !z-30 min-w-[170px]">ชื่อ</th>
                <th className="text-right px-3">ฐาน</th>
                <th className="text-left px-3" title="วันหยุดที่ใช้จริงในงวด — ตั้งต้นเท่าโควต้า · มากกว่าโควต้า = หยุดเกิน ถูกหักรายวัน · น้อยกว่าโควต้า = ทำงานในวันหยุด ได้เพิ่มรายวัน">หยุด / โควต้า</th>
                <th className="text-center px-2">เบิก</th>
                <th className="text-right px-3">ค่าห้อง</th>
                <th className="text-right px-3" title="ส่วนที่หักจากพนักงาน · บรรทัดล่าง = ส่วนที่บริษัทสมทบ · แก้ได้ที่หน้าแก้รายคน">ประกันสังคม</th>
                <th className="text-center px-2" title="รับจากวีเอสจง (ผ่านบริษัท)">รับจากวีเอสจง</th>
                <th className="text-right px-3">คอม</th>
                <th className="text-left px-3 w-full min-w-[180px]">รายการ</th>
                <th className="text-right px-4 !right-0 !z-30">สุทธิ</th>
              </tr>
            </thead>
            <tbody>
              {flatRows.map((fr) => {
                if (fr.type === 'group') {
                  const guest = fr.g.id === GUEST_GROUP;
                  const groupNet = fr.g.rows.reduce((sum, e) => sum + netOf(e.id), 0);
                  return (
                    <tr key={`g-${fr.g.id}`} data-drag-id={fr.g.id !== NO_DEPT && !guest ? fr.g.id : undefined} className={`${guest ? 'bg-orange-50' : 'bg-emerald-50'} border-y ${guest ? 'border-orange-200' : 'border-emerald-200'} ${rowDragClass(fr.g.id, deptDrag.dragId)}`}>
                      <td colSpan={9} className={`px-3 py-2 ${cellDropClass(fr.g.id, deptDrag.dragId, deptDrag.overId)}`}>{groupGrip(fr.g, false)}</td>
                      <td className={`px-4 py-2 text-right text-sm font-bold whitespace-nowrap sticky right-0 ${guest ? 'bg-orange-50' : 'bg-emerald-50'} ${groupNet < 0 ? 'text-red-600' : 'text-stone-700'}`} title="สุทธิรวมของแผนก">{fmtMoney(groupNet)}</td>
                    </tr>
                  );
                }
                const { emp, rowIdx } = fr;
                const d = drafts[emp.id]; if (!d) return null;
                const locked = d.status === 'finalized';
                const calc = computePayroll({ ...d, holidayDaysTaken: takenOrQuota(d.holidayDaysTaken, d.holidayQuota) }, d.items);
                const dirty = touched.has(emp.id);
                const ic = itemCount(emp.id);
                // พื้นแถว (ต้องทึบ เพราะคอลัมน์ชื่อ/สุทธิ ตรึงซ้าย-ขวาแล้วทับเนื้อหาตอนเลื่อน)
                const rowBg = dirty ? 'bg-amber-50' : locked ? 'bg-emerald-50' : (rowIdx % 2 ? 'bg-stone-50' : 'bg-white');
                const num = (v) => (Number(v) ? fmtMoney(v) : <span className="text-stone-300">—</span>);
                return (
                  <tr key={emp.id} data-drag-id={emp.id} className={`${rowBg} border-b border-stone-200 hover:bg-emerald-50/50 ${rowDragClass(emp.id, empDrag.dragId)}`}>
                    <td className={`px-3 py-1.5 sticky left-0 z-10 ${rowBg} ${cellDropClass(emp.id, empDrag.dragId, empDrag.overId)}`}>
                      <div className="flex items-center gap-1.5">
                        {canReorder && (
                          <span {...empDrag.bindHandle(emp.id, true)} title="ลากเพื่อสลับลำดับ (ในแผนกเดียวกัน)" className="text-stone-300 hover:text-stone-500 shrink-0">
                            <GripVertical className="w-4 h-4" />
                          </span>
                        )}
                        <button onClick={() => onOpenDetail(emp)} className="text-left min-w-0">
                          <div className="font-semibold text-stone-900 truncate max-w-[170px] hover:text-emerald-700"><span className="font-mono text-xs font-normal text-stone-400 mr-1">#{emp.employeeNumber}</span>{dispName(emp)}</div>
                          {guestIds.has(emp.id) && <div className="text-2xs text-orange-700 truncate max-w-[170px]">ต่างธุรกิจ · {homeOf(emp)}</div>}
                          {locked && <span className="text-2xs text-emerald-700 font-medium">ปิดงวดแล้ว</span>}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-right text-stone-800 whitespace-nowrap">{fmtMoney(d.baseSalary)}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2 whitespace-nowrap" title={holidayBalanceText(calc.holiday)}>
                        {Cell({ empId: emp.id, field: 'holidayDaysTaken', col: 'holidayDaysTaken', rowIdx, locked, w: 'w-14', min: 0 })}
                        <div className="text-xs leading-tight">
                          <div className="text-stone-500">/ {d.holidayQuota}</div>
                          <div className={`font-semibold ${holidayTone(calc.holiday)}`}>{holidayBalanceText(calc.holiday, true)}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-center"><input type="number" step="0.01" inputMode="decimal" data-cell={`advance-${rowIdx}`} disabled={locked} value={quickAdvance(emp.id)} onChange={(e) => setQuickAdvance(emp.id, e.target.value)} onKeyDown={(e) => onKeyNav(e, 'advance', rowIdx)} onFocus={(e) => e.target.select()} placeholder="—" className={`w-24 ${qInputCls} placeholder:text-stone-300`} /></td>
                    <td className="px-3 py-1.5 text-right text-stone-800 whitespace-nowrap" title="แก้ที่หน้าค่าห้อง">{Number(d.roomFee) ? <span className="text-red-600">−{fmtMoney(d.roomFee)}</span> : num(0)}</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">{ssoCellView(emp.id, d)}</td>
                    <td className="px-2 py-1.5 text-center">{Cell({ empId: emp.id, field: 'paidViaCompany', col: 'paidViaCompany', rowIdx, locked, w: 'w-24' })}</td>
                    <td className="px-3 py-1.5 text-right text-stone-800 whitespace-nowrap" title="แก้ที่หน้าคอมมิชชั่น">{num(d.commission)}</td>
                    <td className="px-3 py-1.5">
                      <button onClick={() => setItemsEmp(emp)} disabled={locked} title="คลิกเพื่อแก้ไขรายการ" className="w-full text-left rounded-md px-2 py-1 hover:bg-white hover:ring-1 hover:ring-stone-300 disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:ring-0">
                        {ic === 0
                          ? <span className="inline-flex items-center gap-1 text-sm text-stone-400"><Plus className="w-4 h-4" />เพิ่มรายการ</span>
                          : <div className="text-sm flex flex-wrap gap-x-4 gap-y-1">{itemLines(emp.id)}</div>}
                      </button>
                    </td>
                    <td className={`px-4 py-1.5 text-right text-base font-bold ${calc.net < 0 ? 'text-red-600' : 'text-emerald-800'} whitespace-nowrap sticky right-0 z-10 border-l border-stone-200 ${dirty ? 'bg-amber-100' : locked ? 'bg-emerald-100' : 'bg-emerald-50'}`}>{fmtMoney(calc.net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {itemsEmp && drafts[itemsEmp.id] && (
        <PayrollItemsModal
          employee={itemsEmp}
          draft={drafts[itemsEmp.id]}
          pastBonusLabels={pastBonus}
          priceMaps={priceMaps}
          onApply={(items) => { updItems(itemsEmp.id, items); setItemsEmp(null); }}
          onClose={() => setItemsEmp(null)}
        />
      )}
    </div>
  );
}

// ============ POPUP: งานเสริม/เบิก/หักอื่นๆ (สำหรับโหมดกรอกเร็ว) ============
function PayrollItemsModal({ employee, draft, pastBonusLabels, priceMaps = {}, onApply, onClose }) {
  const [bonusTasks, setBonusTasks] = useState(draft.items.filter((i) => i.kind === 'bonus_task').map((i) => ({ label: i.label, amount: i.amount })));
  const [advances, setAdvances] = useState(draft.items.filter((i) => i.kind === 'advance').map((i) => ({ label: i.label, amount: i.amount })));
  const [others, setOthers] = useState(draft.items.filter((i) => i.kind === 'other_deduction').map((i) => ({ label: i.label, amount: i.amount })));
  const addBonus = (label) => setBonusTasks((prev) => prev.some((b) => b.label === label) ? prev : [...prev, { label, amount: (priceMaps.bonus_task && priceMaps.bonus_task[label] != null) ? priceMaps.bonus_task[label] : '' }]);

  const apply = () => {
    onApply([
      ...bonusTasks.map((i) => ({ ...i, kind: 'bonus_task' })),
      ...advances.map((i) => ({ ...i, kind: 'advance' })),
      ...others.map((i) => ({ ...i, kind: 'other_deduction' })),
    ]);
  };

  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[85vh] sm:max-h-[85vh] flex flex-col">
        <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
          <div className="font-semibold text-stone-800 text-sm">{dispName(employee)} — งานเสริม/เบิก/หัก</div>
          <button onClick={onClose} className="p-1 hover:bg-stone-100 rounded text-stone-500"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4 sm:p-5 overflow-auto overscroll-contain space-y-4">
          <div className="bg-emerald-50/50 rounded-xl p-3">
            {pastBonusLabels && pastBonusLabels.length > 0 && (
              <div className="mb-2">
                <div className="text-2xs text-stone-500 mb-1">เลือกงานที่เคยทำ:</div>
                <div className="flex flex-wrap gap-1.5">
                  {pastBonusLabels.map((lbl) => {
                    const used = bonusTasks.some((b) => b.label === lbl);
                    return (
                      <button key={lbl} type="button" onClick={() => addBonus(lbl)} disabled={used} className={`px-2 py-1 text-xs rounded-full border ${used ? 'bg-emerald-100 border-emerald-300 text-emerald-700 opacity-60' : 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50'}`}>
                        {used ? '✓ ' : '+ '}{lbl}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <EditorItemList title="งานเสริม (ล้างห้องน้ำ, ลอกท่อ ฯลฯ)" list={bonusTasks} setList={setBonusTasks} color="text-emerald-700" addLabel="เพิ่มเอง" priceMap={priceMaps.bonus_task} />
          </div>
          <div className="bg-red-50/40 rounded-xl p-3 space-y-3">
            <EditorItemList title="เบิกล่วงหน้า" list={advances} setList={setAdvances} color="text-red-600" addLabel="เพิ่ม" priceMap={priceMaps.advance} />
            <EditorItemList title="หักอื่นๆ" list={others} setList={setOthers} color="text-red-600" addLabel="เพิ่ม" priceMap={priceMaps.other_deduction} />
          </div>
        </div>
        <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-stone-700 hover:bg-stone-100 rounded-lg text-sm font-medium">ยกเลิก</button>
          <button onClick={apply} className="px-4 py-2 bg-emerald-900 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium">ใช้รายการนี้</button>
        </div>
      </div>
    </div>
  );
}


export {
  PayrollPage,
};
