import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Users, ChevronRight, AlertTriangle, CheckCircle2, CalendarClock, ClipboardCheck, ClipboardX, Wallet, UserPlus, UserMinus, Hourglass, CreditCard, BookOpen, Shield, Bell, Clock, Send, Receipt } from 'lucide-react';
import { dispName, isActive } from '../lib/format.js';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { docOfAlert, docName } from '../lib/employeeDocs.js';
import { isProbationPeriod } from '../lib/probation.js';
import { formDuePeriod, formDueDate, isSubmitted, clampDueDay, LAST_DAY } from '../lib/dataForms.js';
import { isVisibleNoti, NOTI_META } from '../components/NotificationBell.jsx';
import { PageHeader, FoldCard } from '../ui/index.jsx';
import { UtilityBillsCard } from '../components/UtilityBills.jsx';
import { SsoDashboardCard } from '../components/SsoDashboardCard.jsx';

// ============ หน้าภาพรวม ============
// กล่องแรก = "เรื่องที่ต้องทำ" รวมจากทุกส่วน เรียงด่วนก่อน กดแล้วไปทำได้เลย (เปิดแอปมาไม่ต้องเลื่อนหา)
// ถัดลงไปเป็นรายละเอียดของแต่ละเรื่อง: บิลน้ำไฟ → ข้อมูลจากผู้จัดการ / เงินเดือนแต่ละธุรกิจ → ประกันสังคม → แจ้งเตือน → ตัวเลขพนักงาน

const DOC_TYPES = {
  permit_expiry:   { label: 'ใบอนุญาตทำงาน', icon: CreditCard, field: 'workPermitExpiry' },
  passport_expiry: { label: 'พาสปอร์ต', icon: BookOpen, field: 'passportExpiry' },
  idcard_expiry:   { label: 'บัตรประจำตัว', icon: Shield, field: 'idCardExpiry' },
  homecard_expiry: { label: 'บัตรแรงงานประเทศต้นทาง', icon: CreditCard },
  pinkcard_expiry: { label: 'บัตรสีชมพู', icon: CreditCard },
  otherdoc_expiry: { label: 'เอกสารอื่น', icon: BookOpen },
};
const FORM_NOTI = ['form_reminder', 'form_overdue', 'form_missing'];
const STAFF_NOTI = ['vacancy', 'understaffed', 'overstaffed'];
const PAY_NOTI = ['payroll_incomplete', 'pending_raise'];

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
const thDate = (d, opts = { day: 'numeric', month: 'short' }) => d.toLocaleDateString('th-TH', opts);
// "ต้องส่งภายใน X วัน" — late = วันนี้ − วันครบกำหนด
const dueInText = (late) => (late > 0 ? `เลยกำหนดมา ${late} วัน` : late === 0 ? 'ต้องส่งภายในวันนี้' : late === -1 ? 'ต้องส่งภายในพรุ่งนี้' : `ต้องส่งภายใน ${-late} วัน`);
const inThisMonth = (iso, y, m) => { if (!iso) return false; const d = new Date(iso); return d.getFullYear() === y && d.getMonth() + 1 === m; };

// แถวเรื่องที่ต้องทำ: ทั้งแถวกดได้ · ความด่วนบอกด้วยไอคอนสี + คำ (ไม่พึ่งสีอย่างเดียว)
const TODO_TONE = {
  now:  { icon: 'bg-rose-700 text-white', tag: 'text-rose-700', word: 'ด่วน' },
  soon: { icon: 'bg-amber-100 text-amber-900', tag: 'text-amber-800', word: 'เร็วๆ นี้' },
};
function TodoRow({ tone, icon: Icon, title, detail, onClick }) {
  const t = TODO_TONE[tone];
  return (
    <button onClick={onClick} className="w-full min-h-[64px] flex items-center gap-3 px-4 md:px-5 py-3 text-left hover:bg-stone-50">
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${t.icon}`}><Icon className="w-5 h-5" /></span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-stone-800 leading-snug">{title}</span>
        <span className="block text-sm text-stone-600"><b className={`font-semibold ${t.tag}`}>{t.word}</b> · {detail}</span>
      </span>
      <ChevronRight className="w-5 h-5 text-stone-400 shrink-0" />
    </button>
  );
}

function Dashboard({ profile, userId, businesses, zones, employees, employeeDocs = null, positions, profiles, dataForms, notifications, activeBusinessId, setActiveBusinessId, setView, onJump, ops }) {
  const { isOwner, isBM, isZM, isViewer } = profile;
  // เรื่องเงินเดือนในหน้าภาพรวม (วันทำเงินเดือน / ปิดงวด / แจ้งเตือนเงินเดือน) = เจ้าของเท่านั้น
  // ผู้จัดการ (แม้มีสิทธิ์เงินเดือน) และพนักงานอื่นไม่เห็น — ผู้กรอกฟอร์มเห็นแค่คำเตือนฟอร์มของตัวเอง
  const canPay = isOwner;
  const now = new Date();
  const curY = now.getFullYear(), curM = now.getMonth() + 1;
  const payday = new Date(curY, curM, 0);            // ทำเงินเดือนวันสุดท้ายของเดือน
  const daysToPayday = dayDiff(payday, now);

  // ---- พนักงานในขอบเขตที่เห็น (ตามสิทธิ์ + ธุรกิจที่เลือก) ----
  const inActiveBiz = (e) => !activeBusinessId || e.businessId === activeBusinessId || (e.additionalBusinessIds || []).includes(activeBusinessId);
  const scopeEmployees = useMemo(() => {
    let list = employees;
    if (isBM) { const ids = profile.businessIds || []; list = list.filter((e) => ids.includes(e.businessId) || (e.additionalBusinessIds || []).some((id) => ids.includes(id))); }
    else if (isZM) { const z = profile.zoneIds || []; list = list.filter((e) => z.includes(e.zoneId)); }
    else if (isViewer && ((profile.businessIds || []).length || (profile.zoneIds || []).length)) list = list.filter((e) => profile.businessIds.includes(e.businessId) || profile.zoneIds.includes(e.zoneId));
    else if (!isOwner && !isViewer) list = [];
    return list.filter(inActiveBiz);
  }, [employees, profile, activeBusinessId]);
  const activeEmps = useMemo(() => scopeEmployees.filter(isActive), [scopeEmployees]);
  const stats = useMemo(() => ({
    active: activeEmps.length,
    probation: activeEmps.filter((e) => isProbationPeriod(e, curY, curM)),
    joined: scopeEmployees.filter((e) => inThisMonth(e.startDate, curY, curM)),
    resigned: scopeEmployees.filter((e) => !isActive(e) && inThisMonth(e.resignedDate, curY, curM)),
  }), [activeEmps, scopeEmployees, curY, curM]);

  // ---- ข้อมูลจากผู้จัดการ (ฟอร์มประจำเดือน) ----
  const forms = useMemo(() => (dataForms || [])
    .filter((f) => f.active !== false && f.assigneeUserId && (isOwner || f.assigneeUserId === userId))
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)), [dataForms, isOwner, userId]);
  const [subs, setSubs] = useState(null); // { 'formId@y-m': submission } · null = กำลังโหลด
  const formKey = forms.map((f) => `${f.id}:${f.periodOffset}:${f.dueDay}`).join('|');
  useEffect(() => {
    if (!forms.length) { setSubs({}); return; }
    let cancelled = false;
    const load = async () => {
      const prev = curM === 1 ? { y: curY - 1, m: 12 } : { y: curY, m: curM - 1 };
      const [a, b] = await Promise.all([ops.dataSubmission.listByPeriod(curY, curM), ops.dataSubmission.listByPeriod(prev.y, prev.m)]);
      if (cancelled) return;
      const map = {}; [...(a || []), ...(b || [])].forEach((r) => { map[`${r.formId}@${r.periodYear}-${r.periodMonth}`] = r; });
      setSubs(map);
    };
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVis); };
  }, [formKey]);
  const formRows = useMemo(() => forms.map((f) => {
    const p = formDuePeriod(f, now);
    const sub = subs?.[`${f.id}@${p.year}-${p.month}`] || null;
    const due = formDueDate(f, p.year, p.month);
    const late = dayDiff(now, due);
    const missing = Array.isArray(sub?.missing) ? sub.missing.length : 0;
    const state = isSubmitted(sub) ? (missing ? 'missing' : 'done') : sub ? 'draft' : 'none';
    const assignee = (profiles || []).find((x) => x.id === f.assigneeUserId)?.name || (f.assigneeUserId === userId ? 'คุณ' : 'ผู้รับผิดชอบ');
    return { form: f, period: p, sub, due, late, missing, state, assignee };
  }), [forms, subs, profiles, userId]);
  const formsDone = formRows.filter((r) => r.state === 'done' || r.state === 'missing').length;

  // ---- เงินเดือนงวดนี้ แยกธุรกิจ ----
  const [payRows, setPayRows] = useState(null);
  useEffect(() => {
    if (!canPay) return;
    let cancelled = false;
    (async () => { const r = await ops.payroll.statusByPeriod(curY, curM); if (!cancelled) setPayRows(r); })();
    return () => { cancelled = true; };
  }, [canPay, curY, curM]);
  const payBiz = useMemo(() => {
    if (!canPay || !payRows) return [];
    const bizList = isOwner ? businesses : businesses.filter((b) => (profile.businessIds || []).includes(b.id));
    return bizList.map((b) => {
      // เกณฑ์เดียวกับแจ้งเตือน "เงินเดือนยังไม่ปิดงวด": พนักงานที่ธุรกิจหลักคือที่นี่ และมีเงินเดือน
      const need = employees.filter((e) => isActive(e) && e.businessId === b.id && Number(e.baseSalary) > 0);
      const rows = payRows.filter((r) => r.businessId === b.id);
      const finalized = new Set(rows.filter((r) => r.status === 'finalized').map((r) => r.employeeId));
      const drafted = new Set(rows.filter((r) => r.status !== 'finalized').map((r) => r.employeeId));
      const done = need.filter((e) => finalized.has(e.id)).length;
      const draft = need.filter((e) => drafted.has(e.id)).length;
      return { biz: b, total: need.length, done, draft, todo: Math.max(need.length - done - draft, 0) };
    }).filter((x) => x.total > 0);
  }, [canPay, payRows, businesses, employees, isOwner, profile]);
  const payTotal = payBiz.reduce((s, x) => s + x.total, 0);
  const payDone = payBiz.reduce((s, x) => s + x.done, 0);

  // ---- แจ้งเตือนที่ต้องดู (ไม่รวมเรื่องส่งข้อมูล ที่มีการ์ดของตัวเองแล้ว) ----
  const notis = useMemo(() => (notifications || [])
    .filter((n) => isVisibleNoti(n, userId, canPay) && !FORM_NOTI.includes(n.type) && (canPay || !PAY_NOTI.includes(n.type)))
    .filter((n) => !activeBusinessId || !n.businessId || n.businessId === activeBusinessId), [notifications, userId, canPay, activeBusinessId]);
  // เอกสารใกล้หมดอายุ: คิดวันที่เหลือจากข้อมูลพนักงานตอนนี้ (ข้อความในแจ้งเตือนเป็นตัวเลขวันที่สร้าง)
  const docs = useMemo(() => notis.filter((n) => DOC_TYPES[n.type]).map((n) => {
    const empId = String(n.dedupeKey || '').split(':')[1];
    const emp = employees.find((e) => e.id === empId);
    const doc = docOfAlert(n, employeeDocs);
    const raw = doc?.endDate || emp?.[DOC_TYPES[n.type].field];
    const exp = raw ? new Date(raw) : null;
    const meta = n.type === 'otherdoc_expiry' && doc ? { ...DOC_TYPES[n.type], label: docName(doc) } : DOC_TYPES[n.type];
    return { n, emp, meta, exp, days: exp && !isNaN(exp) ? dayDiff(exp, now) : null };
  }).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999)), [notis, employees, employeeDocs]);
  const payNotis = notis.filter((n) => n.type === 'payroll_incomplete' || n.type === 'pending_raise');
  const staffNotis = notis.filter((n) => STAFF_NOTI.includes(n.type));
  const otherNotis = notis.filter((n) => !DOC_TYPES[n.type] && !payNotis.includes(n) && !staffNotis.includes(n));
  const urgentDocs = docs.filter((d) => d.days != null && d.days <= 30).length;

  // ---- แถบวันทำเงินเดือน ----
  const formsReady = !formRows.length || (!!subs && formsDone === formRows.length);
  const payReady = !canPay || (!!payRows && (!payTotal || payDone === payTotal));
  const allReady = formsReady && payReady;
  const paydayText = daysToPayday === 0 ? 'วันนี้' : daysToPayday === 1 ? 'พรุ่งนี้' : `อีก ${daysToPayday} วัน`;

  // ---- เรื่องที่ต้องทำ: รวมจากทุกส่วน เรียงด่วนก่อน ----
  const [billSum, setBillSum] = useState(null); // สรุปจากการ์ดบิลน้ำไฟ { over, check, soon } (null = ไม่มีมิเตอร์/ยังโหลดไม่เสร็จ)
  const [fold, setFold] = useState({}); // มือถือ: การ์ดไหนกางอยู่
  const foldProps = (k) => ({ open: !!fold[k], onToggle: () => setFold((f) => ({ ...f, [k]: !f[k] })) });
  const [allDocs, setAllDocs] = useState(false);
  const docsRef = useRef(null);
  const todos = [];
  // ฟอร์มของตัวเอง (ไม่ใช่เจ้าของ) มีกล่องใหญ่ของมันอยู่ด้านบนแล้ว ไม่ต้องซ้ำ
  if (isOwner && subs) formRows.forEach((r) => {
    if (r.state === 'done') return;
    const period = `งวด ${MONTH_NAMES[r.period.month - 1]}`;
    if (r.state === 'missing') todos.push({ key: r.form.id, tone: 'soon', icon: ClipboardCheck, title: `ข้อมูลยังขาด ${r.missing} ช่อง: ${r.form.name}`, detail: `${r.assignee} · ${period}`, onClick: () => setView('myforms') });
    else todos.push({ key: r.form.id, tone: r.late >= -1 ? 'now' : 'soon', icon: ClipboardX, title: `ยังไม่ส่ง: ${r.form.name}`, detail: `${r.assignee} · ${dueInText(r.late)}`, onClick: () => setView('myforms') });
  });
  if (billSum) [['over', 'now', 'บิลเลยกำหนดจ่าย'], ['soon', 'soon', 'บิลครบกำหนดใน 7 วัน'], ['check', 'soon', 'บิลรอเช็กว่าจ่ายหรือยัง']].forEach(([k, tone, label]) => {
    if (billSum[k].n) todos.push({ key: `bill-${k}`, tone, icon: Receipt, title: `${label} ${billSum[k].n} ใบ`, detail: `รวม ${fmtMoney(billSum[k].total)} บาท`, onClick: () => setView('bills') });
  });
  if (canPay && payTotal > payDone && daysToPayday <= 7) todos.push({ key: 'pay', tone: daysToPayday <= 1 ? 'now' : 'soon', icon: Wallet, title: `เงินเดือนยังไม่ปิดงวด ${payTotal - payDone} คน`, detail: `ทำเงินเดือน${paydayText}`, onClick: () => setView('payroll') });
  const nearDocs = docs.filter((d) => d.days != null && d.days <= 30);
  if (nearDocs.length) {
    const [d] = nearDocs;
    const one = nearDocs.length === 1;
    todos.push({ key: 'docs', tone: d.days <= 7 ? 'now' : 'soon', icon: CreditCard, title: one ? `${d.meta.label}ของ${d.emp ? dispName(d.emp) : 'พนักงาน'}ใกล้หมดอายุ` : `เอกสารใกล้หมดอายุ ${nearDocs.length} รายการ`,
      detail: `${one ? '' : `${d.emp ? dispName(d.emp) : d.meta.label} `}${d.days < 0 ? 'หมดอายุแล้ว' : `เหลือ ${d.days} วัน`}`, onClick: () => {
        if (one) { onJump(d.n); return; }
        setFold((f) => ({ ...f, noti: true }));
        setTimeout(() => docsRef.current?.scrollIntoView({ block: 'start' }), 60); // รอการ์ดกางก่อน (มือถือ)
      } });
  }
  todos.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'now' ? -1 : 1));
  const todoLoading = (isOwner && formRows.length > 0 && !subs) || (canPay && !payRows);

  const formStateUi = {
    done:    { cls: 'bg-emerald-50 border-emerald-200', pill: 'bg-emerald-700 text-white', text: 'ส่งแล้ว', icon: CheckCircle2 },
    missing: { cls: 'bg-amber-50 border-amber-200', pill: 'bg-amber-500 text-amber-950', text: 'ส่งแล้ว แต่ยังขาดข้อมูล', icon: AlertTriangle },
    draft:   { cls: 'bg-rose-50 border-rose-200', pill: 'bg-rose-700 text-white', text: 'ยังไม่กดส่ง (มีร่าง)', icon: ClipboardX },
    none:    { cls: 'bg-rose-50 border-rose-200', pill: 'bg-rose-700 text-white', text: 'ยังไม่ส่ง', icon: ClipboardX },
  };

  return (
    <div className="h-full overflow-auto bg-stone-50/60">
      <PageHeader title={`สวัสดี, ${profile.name || 'ผู้ใช้'}`} subtitle={thDate(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />
      <div className="p-3 md:p-6 max-w-6xl space-y-4 md:space-y-5">

        {/* ผู้กรอกฟอร์ม (ไม่ใช่เจ้าของ): คำเตือนฟอร์มของตัวเอง */}
        {!isOwner && formRows.length > 0 && subs && (
          <div className="space-y-3">
            {formRows.map((r) => {
              const sent = r.state === 'done' || r.state === 'missing';
              if (sent) return (
                <button key={r.form.id} onClick={() => setView('myforms')} className={`w-full text-left rounded-2xl border px-5 py-4 flex items-center gap-3 ${r.state === 'done' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                  {r.state === 'done' ? <CheckCircle2 className="w-6 h-6 shrink-0" /> : <AlertTriangle className="w-6 h-6 shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold">{r.state === 'done' ? 'ส่งข้อมูลแล้ว' : `ส่งแล้ว แต่ยังขาดข้อมูล ${r.missing} ช่อง`}</div>
                    <div className="text-sm opacity-90">{r.form.name} · งวด {MONTH_NAMES[r.period.month - 1]} {r.period.year + 543}</div>
                  </div>
                  <ChevronRight className="w-5 h-5 shrink-0 opacity-60" />
                </button>
              );
              const tone = r.late >= -1 ? 'bg-rose-700 text-white' : r.late >= -7 ? 'bg-amber-500 text-amber-950' : 'bg-sky-800 text-white';
              return (
                <section key={r.form.id} className={`rounded-2xl p-4 md:p-6 ${tone}`}>
                  <div className="text-sm">{r.state === 'draft' ? 'บันทึกร่างไว้แล้ว แต่ยังไม่กดส่ง' : 'ยังไม่ได้กรอกข้อมูลที่ต้องส่ง'}</div>
                  <h2 className="text-xl font-bold leading-snug">{r.form.name}</h2>
                  <div className="mt-1 text-2xl font-bold leading-snug">{dueInText(r.late)}</div>
                  <div className="text-sm">งวด {MONTH_NAMES[r.period.month - 1]} {r.period.year + 543} · กำหนดส่ง {thDate(r.due, { weekday: 'short', day: 'numeric', month: 'short' })}</div>
                  <button onClick={() => setView('myforms')} className="mt-4 w-full min-h-[60px] flex items-center justify-center gap-3 px-6 rounded-xl bg-white text-stone-900 text-xl font-bold hover:bg-amber-50">
                    <Send className="w-6 h-6" />กรอกข้อมูลตอนนี้
                  </button>
                </section>
              );
            })}
          </div>
        )}

        {/* เรื่องที่ต้องทำ (เจ้าของมีแถบวันทำเงินเดือนด้านบน) */}
        {(isOwner || todos.length > 0) && (
          <section aria-label="เรื่องที่ต้องทำ" className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
            {canPay && (
              <div className="bg-emerald-950 text-white px-4 md:px-5 py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="flex items-center gap-3">
                  <CalendarClock className="w-7 h-7 text-amber-400 shrink-0" />
                  <div>
                    <div className="text-sm text-emerald-100">ทำเงินเดือน {MONTH_NAMES[curM - 1]}</div>
                    <div className="text-2xl font-bold leading-tight">{paydayText} <span className="text-sm font-normal text-emerald-100 whitespace-nowrap">{thDate(payday, { weekday: 'short', day: 'numeric', month: 'short' })}</span></div>
                  </div>
                </div>
                <div className="flex gap-2 w-full sm:w-auto">
                  {formRows.length > 0 && (
                    <button onClick={() => setView('myforms')} className="flex-1 min-h-[48px] rounded-xl bg-emerald-900 hover:bg-emerald-800 px-3 py-1.5 text-left text-sm whitespace-nowrap">
                      ข้อมูลส่งแล้ว <b className="text-lg">{subs ? `${formsDone}/${formRows.length}` : '…'}</b>
                    </button>
                  )}
                  {payTotal > 0 && (
                    <button onClick={() => setView('payroll')} className="flex-1 min-h-[48px] rounded-xl bg-emerald-900 hover:bg-emerald-800 px-3 py-1.5 text-left text-sm whitespace-nowrap">
                      ปิดงวดแล้ว <b className="text-lg">{payDone}/{payTotal}</b> คน
                    </button>
                  )}
                </div>
                {allReady && <div className="w-full text-sm font-medium flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-300" />{payTotal && payDone === payTotal ? 'ปิดงวดเงินเดือนครบแล้ว' : 'ข้อมูลพร้อมทำเงินเดือนแล้ว'}</div>}
              </div>
            )}
            <h2 className="px-4 md:px-5 pt-3.5 pb-1.5 text-lg font-bold text-stone-800">เรื่องที่ต้องทำ{todos.length > 0 && ` ${todos.length} เรื่อง`}</h2>
            {todos.length > 0
              ? <div className="divide-y divide-stone-100 pb-1">{todos.map(({ key, ...t }) => <TodoRow key={key} {...t} />)}</div>
              : <div className="px-4 md:px-5 pb-4 text-sm text-stone-600 flex items-center gap-2">{todoLoading ? 'กำลังโหลด…' : <><CheckCircle2 className="w-5 h-5 text-emerald-700" />ไม่มีเรื่องค้าง</>}</div>}
          </section>
        )}

        {/* บิลน้ำไฟที่ยังไม่จ่าย แยกธุรกิจ — เจ้าของเห็นทั้งหมด · คนอื่นเห็นตามธุรกิจ/ฟอร์มที่ดูแล (RLS) ไม่มีมิเตอร์ = ไม่โชว์ */}
        {(isOwner || isBM || forms.length > 0) && <UtilityBillsCard isOwner={isOwner} onSummary={setBillSum} onOpenAll={() => setView('bills')} />}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* ข้อมูลจากผู้จัดการ (เจ้าของเห็นทุกฟอร์ม) */}
          {isOwner && formRows.length > 0 && (
            <FoldCard {...foldProps('forms')} title="การส่งข้อมูลประจำเดือน" icon={ClipboardCheck} summary={subs ? (formsReady ? 'ส่งครบแล้ว' : `ส่งแล้ว ${formsDone} จาก ${formRows.length} ฟอร์ม`) : 'กำลังโหลด…'} right={<button onClick={() => setView(isOwner ? 'dataforms' : 'myforms')} className="text-sm text-emerald-700 hover:text-emerald-900 flex items-center gap-0.5">จัดการ <ChevronRight className="w-4 h-4" /></button>}>
              <div className="p-3 md:p-4 space-y-3">
                {!subs && <div className="text-sm text-stone-400 px-1 py-4">กำลังโหลด…</div>}
                {subs && formRows.map((r) => {
                  const ui = formStateUi[r.state];
                  const Icon = ui.icon;
                  const sent = r.state === 'done' || r.state === 'missing';
                  const lastDay = clampDueDay(r.form.dueDay) >= LAST_DAY;
                  return (
                    <button key={r.form.id} onClick={() => setView('myforms')} className={`w-full text-left rounded-xl border p-3 md:p-4 ${ui.cls}`}>
                      <div className="flex items-start gap-3">
                        <Icon className={`w-6 h-6 shrink-0 mt-0.5 ${sent && r.state === 'done' ? 'text-emerald-600' : r.state === 'missing' ? 'text-amber-600' : 'text-rose-600'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-stone-800 leading-snug">{r.form.name}</div>
                          <div className="text-xs text-stone-500 mt-0.5">ผู้กรอก: {r.assignee} · งวด {MONTH_NAMES[r.period.month - 1]} {r.period.year + 543}</div>
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            <span className={`text-sm font-semibold px-2.5 py-0.5 rounded-full ${ui.pill}`}>{ui.text}{r.state === 'missing' ? ` ${r.missing} ช่อง` : ''}</span>
                            {sent
                              ? <span className="text-xs text-stone-500">ส่งเมื่อ {thDate(new Date(r.sub.submittedAt), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                              : <span className={`text-xs font-medium ${r.late >= -1 ? 'text-rose-700' : 'text-stone-600'}`}><Clock className="w-3.5 h-3.5 inline -mt-0.5 mr-0.5" />{dueInText(r.late)} (กำหนด {lastDay ? 'สิ้นเดือน ' : ''}{thDate(r.due)})</span>}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </FoldCard>
          )}

          {/* เงินเดือนงวดนี้ แยกธุรกิจ */}
          {canPay && payBiz.length > 0 && (
            <FoldCard {...foldProps('pay')} title={`เงินเดือน ${MONTH_NAMES[curM - 1]} แยกธุรกิจ`} icon={Wallet} summary={payDone === payTotal ? 'ปิดงวดครบแล้ว' : `ปิดงวดแล้ว ${payDone} จาก ${payTotal} คน`}>
              <div className="divide-y divide-stone-100">
                {payBiz.map((x) => {
                  const pctDone = x.total ? (x.done / x.total) * 100 : 0;
                  const pctDraft = x.total ? (x.draft / x.total) * 100 : 0;
                  const complete = x.done === x.total;
                  return (
                    <button key={x.biz.id} onClick={() => { setActiveBusinessId(x.biz.id); setView('payroll'); }} className={`w-full text-left px-4 md:px-5 py-3.5 hover:bg-stone-50 ${x.biz.id === activeBusinessId ? 'bg-amber-50/50' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-stone-800 truncate">{x.biz.name}</span>
                        <span className={`text-sm font-semibold ${complete ? 'text-emerald-700' : 'text-stone-700'}`}>{complete ? 'ปิดงวดครบ ✓' : `ปิดงวด ${x.done}/${x.total}`}</span>
                      </div>
                      <div className="mt-2 h-2.5 rounded-full bg-stone-100 overflow-hidden flex">
                        <div className="bg-emerald-500" style={{ width: `${pctDone}%` }} />
                        <div className="bg-amber-400" style={{ width: `${pctDraft}%` }} />
                      </div>
                      {!complete && <div className="mt-1.5 text-xs text-stone-500 flex gap-3">
                        {x.draft > 0 && <span><span className="inline-block w-2 h-2 rounded-full bg-amber-400 mr-1" />ร่าง {x.draft}</span>}
                        {x.todo > 0 && <span><span className="inline-block w-2 h-2 rounded-full bg-stone-300 mr-1" />ยังไม่ทำ {x.todo}</span>}
                      </div>}
                    </button>
                  );
                })}
              </div>
            </FoldCard>
          )}
        </div>

        {/* ประกันสังคม — เจ้าของเท่านั้น */}
        {isOwner && <SsoDashboardCard businesses={businesses} employees={employees} setView={setView} />}

        {/* เรื่องที่ต้องดู */}
        <FoldCard {...foldProps('noti')} title={`แจ้งเตือน${notis.length ? ` ${notis.length} เรื่อง` : ''}`} icon={Bell} summary={notis.length ? [docs.length && `เอกสาร ${docs.length}`, payNotis.length && `เงินเดือน ${payNotis.length}`, staffNotis.length && `อัตรากำลัง ${staffNotis.length}`, otherNotis.length && `อื่นๆ ${otherNotis.length}`].filter(Boolean).join(' · ') : 'ไม่มีเรื่องค้าง'}>
          {!notis.length && <div className="px-5 py-8 text-center text-sm text-stone-500"><CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500" />ไม่มีเรื่องค้าง</div>}
          {docs.length > 0 && (
            <div ref={docsRef} className="px-4 md:px-5 py-4 scroll-mt-4">
              <h3 className="text-sm font-semibold text-stone-700 mb-2">เอกสารพนักงานใกล้หมดอายุ ({docs.length}){urgentDocs > 0 && <span className="ml-2 text-xs font-medium text-rose-700">ภายใน 30 วัน {urgentDocs} รายการ</span>}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(allDocs ? docs : docs.slice(0, 4)).map(({ n, emp, meta, exp, days }) => {
                  const Icon = meta.icon;
                  const tone = days == null ? 'border-stone-200 bg-white' : days <= 30 ? 'border-rose-200 bg-rose-50' : days <= 60 ? 'border-amber-200 bg-amber-50' : 'border-stone-200 bg-white';
                  const dTone = days == null ? 'text-stone-500' : days <= 30 ? 'text-rose-700' : days <= 60 ? 'text-amber-700' : 'text-stone-600';
                  return (
                    <button key={n.id} onClick={() => onJump(n)} className={`flex items-center gap-3 min-h-[56px] rounded-lg border px-3 py-2 text-left ${tone}`}>
                      <Icon className={`w-4 h-4 shrink-0 ${dTone}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-stone-800 truncate">{emp ? dispName(emp) : n.body}</div>
                        <div className="text-xs text-stone-500">{meta.label}{exp && !isNaN(exp) ? ` · หมด ${thDate(exp, { day: 'numeric', month: 'short', year: '2-digit' })}` : ''}</div>
                      </div>
                      <div className={`text-sm font-semibold whitespace-nowrap ${dTone}`}>{days == null ? '' : days < 0 ? 'หมดแล้ว' : `${days} วัน`}</div>
                    </button>
                  );
                })}
              </div>
              {docs.length > 4 && <button onClick={() => setAllDocs((v) => !v)} className="mt-2 min-h-[44px] w-full sm:w-auto px-4 rounded-lg border border-stone-300 text-sm font-medium text-stone-800">{allDocs ? 'ย่อรายการ' : `ดูเอกสารทั้งหมด ${docs.length} รายการ`}</button>}
            </div>
          )}
          {[['เงินเดือน', payNotis], ['อัตรากำลัง', staffNotis], ['อื่น ๆ', otherNotis]].filter(([, list]) => list.length).map(([label, list]) => (
            <div key={label} className="px-4 md:px-5 py-3 border-t border-stone-100">
              <h3 className="text-sm font-semibold text-stone-700 mb-2">{label} ({list.length})</h3>
              <div className="space-y-1.5">
                {list.map((n) => {
                  const meta = NOTI_META[n.type] || { icon: Bell, color: 'text-stone-600 bg-stone-100' };
                  const Icon = meta.icon;
                  return (
                    <button key={n.id} onClick={() => onJump(n)} className="w-full flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-stone-50">
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.color}`}><Icon className="w-4 h-4" /></span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-stone-800">{n.title}</div>
                        <div className="text-xs text-stone-500">{n.body}</div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-stone-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </FoldCard>

        {/* ตัวเลขพนักงาน */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'พนักงานทำงานอยู่', value: stats.active, icon: Users, cls: 'text-sky-700', hint: activeBusinessId ? businesses.find((b) => b.id === activeBusinessId)?.name : 'ทุกธุรกิจ' },
            { label: 'อยู่ช่วงทดลองงาน', value: stats.probation.length, icon: Hourglass, cls: 'text-amber-700', hint: stats.probation.slice(0, 3).map(dispName).join(', ') },
            { label: `เข้าใหม่ ${MONTH_NAMES[curM - 1]}`, value: stats.joined.length, icon: UserPlus, cls: 'text-emerald-700', hint: stats.joined.slice(0, 3).map(dispName).join(', ') },
            { label: `ลาออก ${MONTH_NAMES[curM - 1]}`, value: stats.resigned.length, icon: UserMinus, cls: 'text-rose-700', hint: stats.resigned.slice(0, 3).map(dispName).join(', ') },
          ].map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.label} onClick={() => setView('employees')} className="bg-white rounded-xl border border-stone-200 p-3 md:p-4 text-left hover:border-stone-400">
                <div className="flex items-center gap-2">
                  <Icon className={`w-5 h-5 shrink-0 ${s.cls}`} />
                  <span className="text-2xl font-bold text-stone-800">{s.value} <span className="text-sm font-normal text-stone-600">คน</span></span>
                </div>
                <div className="text-sm text-stone-700 mt-0.5">{s.label}</div>
                {s.hint && <div className="text-xs text-stone-500 truncate">{s.hint}</div>}
              </button>
            );
          })}
        </div>

        {businesses.length === 0 && isOwner && (
          <div className="bg-gradient-to-br from-emerald-900 to-emerald-950 rounded-2xl p-8 text-white">
            <h2 className="text-xl font-semibold mb-2">เริ่มต้นใช้งาน</h2>
            <p className="text-emerald-100/80 text-sm mb-5">เริ่มจากสร้างธุรกิจ → เพิ่มโซน → ตำแหน่ง → พนักงาน</p>
            <button onClick={() => setView('businesses')} className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-emerald-950 font-medium rounded-lg">เริ่มสร้างธุรกิจ</button>
          </div>
        )}
      </div>
    </div>
  );
}

export {
  Dashboard,
};
