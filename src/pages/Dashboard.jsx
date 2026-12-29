import React, { useEffect, useMemo, useState } from 'react';
import { Users, ChevronRight, AlertTriangle, CheckCircle2, CalendarClock, ClipboardCheck, ClipboardX, Wallet, UserPlus, UserMinus, Hourglass, CreditCard, BookOpen, Shield, Bell, Clock, Send } from 'lucide-react';
import { dispName, isActive } from '../lib/format.js';
import { MONTH_NAMES } from '../lib/payroll.js';
import { docOfAlert, docName } from '../lib/employeeDocs.js';
import { isProbationPeriod } from '../lib/probation.js';
import { formDuePeriod, formDueDate, isSubmitted, clampDueDay, LAST_DAY } from '../lib/dataForms.js';
import { isVisibleNoti, NOTI_META } from '../components/NotificationBell.jsx';
import { PageHeader } from '../ui/index.jsx';
import { UtilityBillsCard } from '../components/UtilityBills.jsx';
import { SsoDashboardCard } from '../components/SsoDashboardCard.jsx';

// ============ หน้าภาพรวม ============
// เรียงตามสิ่งที่ต้องทำ: วันทำเงินเดือน → ข้อมูลจากผู้จัดการ → สถานะเงินเดือนแต่ละธุรกิจ → เรื่องที่ต้องดู (แจ้งเตือน) → ตัวเลขพนักงาน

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

function Card({ title, icon: Icon, right, children, tone = 'stone' }) {
  const head = { stone: 'text-stone-800', rose: 'text-rose-800', emerald: 'text-emerald-800' }[tone];
  return (
    <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between gap-2">
        <h2 className={`font-semibold flex items-center gap-2 ${head}`}>{Icon && <Icon className="w-5 h-5" />}{title}</h2>
        {right}
      </div>
      {children}
    </section>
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
  // ยังไกลวันทำเงินเดือน = สีปกติ · เหลือ ≤ 7 วันแต่ยังไม่พร้อม = เหลือง · ≤ 1 วัน = แดง · พร้อมแล้ว = เขียว
  const bannerTone = allReady ? 'emerald' : daysToPayday <= 1 ? 'rose' : daysToPayday <= 7 ? 'amber' : 'slate';
  const bannerCls = { emerald: 'from-emerald-700 to-emerald-900', slate: 'from-emerald-900 to-stone-900', amber: 'from-amber-500 to-amber-600', rose: 'from-rose-600 to-rose-700' }[bannerTone];
  const paydayText = daysToPayday === 0 ? 'วันนี้' : daysToPayday === 1 ? 'พรุ่งนี้' : `อีก ${daysToPayday} วัน`;

  const formStateUi = {
    done:    { cls: 'bg-emerald-50 border-emerald-200', pill: 'bg-emerald-600 text-white', text: 'ส่งแล้ว', icon: CheckCircle2 },
    missing: { cls: 'bg-amber-50 border-amber-200', pill: 'bg-amber-500 text-white', text: 'ส่งแล้ว แต่ยังขาดข้อมูล', icon: AlertTriangle },
    draft:   { cls: 'bg-rose-50 border-rose-200', pill: 'bg-rose-600 text-white', text: 'ยังไม่กดส่ง (มีร่าง)', icon: ClipboardX },
    none:    { cls: 'bg-rose-50 border-rose-200', pill: 'bg-rose-600 text-white', text: 'ยังไม่ส่ง', icon: ClipboardX },
  };

  return (
    <div className="h-full overflow-auto bg-stone-50/60">
      <PageHeader title={`สวัสดี, ${profile.name || 'ผู้ใช้'}`} subtitle={thDate(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />
      <div className="p-4 md:p-6 max-w-6xl space-y-5">

        {/* วันทำเงินเดือน + ความพร้อม */}
        {canPay && (
          <section className={`rounded-2xl bg-gradient-to-br ${bannerCls} text-white p-5 md:p-6 shadow-sm`}>
            <div className="flex flex-wrap items-center gap-5 justify-between">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-white/15 flex items-center justify-center shrink-0"><CalendarClock className="w-7 h-7" /></div>
                <div>
                  <div className="text-sm opacity-90">วันทำเงินเดือน งวด {MONTH_NAMES[curM - 1]} {curY + 543}</div>
                  <div className="text-3xl font-bold leading-tight">{paydayText}</div>
                  <div className="text-sm opacity-90">{thDate(payday, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
                </div>
              </div>
              <div className="flex gap-3 w-full sm:w-auto">
                {formRows.length > 0 && (
                  <button onClick={() => setView('myforms')} className="flex-1 text-left rounded-xl bg-white/15 hover:bg-white/25 px-4 py-3 min-w-[135px]">
                    <div className="text-xs opacity-90 flex items-center gap-1"><ClipboardCheck className="w-3.5 h-3.5" />ข้อมูลจากผู้จัดการ</div>
                    <div className="text-2xl font-bold">{subs ? `${formsDone}/${formRows.length}` : '…'} <span className="text-sm font-normal">ส่งแล้ว</span></div>
                  </button>
                )}
                {canPay && payTotal > 0 && (
                  <button onClick={() => setView('payroll')} className="flex-1 text-left rounded-xl bg-white/15 hover:bg-white/25 px-4 py-3 min-w-[135px]">
                    <div className="text-xs opacity-90 flex items-center gap-1"><Wallet className="w-3.5 h-3.5" />เงินเดือนปิดงวด</div>
                    <div className="text-2xl font-bold">{payDone}/{payTotal} <span className="text-sm font-normal">คน</span></div>
                  </button>
                )}
              </div>
            </div>
            <div className="mt-4 text-sm font-medium flex items-center gap-2">
              {allReady ? <><CheckCircle2 className="w-4 h-4" />{payTotal && payDone === payTotal ? 'ปิดงวดเงินเดือนครบแล้ว' : 'ข้อมูลพร้อมทำเงินเดือนแล้ว'}</> : (!subs && formRows.length) || (canPay && !payRows) ? <>กำลังโหลดสถานะ…</> : <><AlertTriangle className="w-4 h-4" />{!formsReady ? `รอข้อมูลจากผู้จัดการอีก ${formRows.length - formsDone} ฟอร์ม` : `เงินเดือนยังไม่ปิดงวดอีก ${payTotal - payDone} คน`}</>}
            </div>
          </section>
        )}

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
              const tone = r.late >= -1 ? 'bg-rose-600' : r.late >= -7 ? 'bg-amber-500' : 'bg-sky-700';
              return (
                <section key={r.form.id} className={`rounded-2xl text-white p-5 md:p-6 shadow-sm ${tone}`}>
                  <div className="flex items-start gap-4 flex-wrap">
                    <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0"><ClipboardX className="w-6 h-6" /></div>
                    <div className="flex-1 min-w-[200px]">
                      <div className="text-sm opacity-90">{r.state === 'draft' ? 'บันทึกร่างไว้แล้ว แต่ยังไม่กดส่ง' : 'ยังไม่ได้กรอกข้อมูลที่ต้องส่ง'}</div>
                      <div className="text-xl font-bold leading-snug">{r.form.name}</div>
                      <div className="text-sm opacity-90">งวด {MONTH_NAMES[r.period.month - 1]} {r.period.year + 543}</div>
                      <div className="mt-2 text-2xl font-bold">{dueInText(r.late)}</div>
                      <div className="text-sm opacity-90">กำหนดส่ง {thDate(r.due, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
                    </div>
                  </div>
                  <button onClick={() => setView('myforms')} className="mt-5 w-full flex items-center justify-center gap-3 px-6 py-4 md:py-5 rounded-2xl bg-white text-stone-900 text-xl md:text-2xl font-bold shadow-lg ring-4 ring-white/40 hover:bg-amber-50 active:scale-[0.99] transition">
                    <Send className="w-6 h-6 md:w-7 md:h-7" />กรอกข้อมูลตอนนี้<ChevronRight className="w-6 h-6 md:w-7 md:h-7" />
                  </button>
                </section>
              );
            })}
          </div>
        )}

        {/* บิลน้ำไฟที่ยังไม่จ่าย แยกธุรกิจ — เจ้าของเห็นทั้งหมด · คนอื่นเห็นตามธุรกิจ/ฟอร์มที่ดูแล (RLS) ไม่มีมิเตอร์ = ไม่โชว์ */}
        {(isOwner || isBM || forms.length > 0) && <UtilityBillsCard isOwner={isOwner} onOpenAll={() => setView('bills')} />}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* ข้อมูลจากผู้จัดการ (เจ้าของเห็นทุกฟอร์ม) */}
          {isOwner && formRows.length > 0 && (
            <Card title="การส่งข้อมูลประจำเดือน" icon={ClipboardCheck} right={<button onClick={() => setView(isOwner ? 'dataforms' : 'myforms')} className="text-sm text-emerald-700 hover:text-emerald-900 flex items-center gap-0.5">จัดการ <ChevronRight className="w-4 h-4" /></button>}>
              <div className="p-4 space-y-3">
                {!subs && <div className="text-sm text-stone-400 px-1 py-4">กำลังโหลด…</div>}
                {subs && formRows.map((r) => {
                  const ui = formStateUi[r.state];
                  const Icon = ui.icon;
                  const sent = r.state === 'done' || r.state === 'missing';
                  const lastDay = clampDueDay(r.form.dueDay) >= LAST_DAY;
                  return (
                    <button key={r.form.id} onClick={() => setView('myforms')} className={`w-full text-left rounded-xl border p-4 hover:shadow-sm transition-shadow ${ui.cls}`}>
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
            </Card>
          )}

          {/* เงินเดือนงวดนี้ แยกธุรกิจ */}
          {canPay && payBiz.length > 0 && (
            <Card title={`เงินเดือน ${MONTH_NAMES[curM - 1]} แยกธุรกิจ`} icon={Wallet}>
              <div className="divide-y divide-stone-100">
                {payBiz.map((x) => {
                  const pctDone = x.total ? (x.done / x.total) * 100 : 0;
                  const pctDraft = x.total ? (x.draft / x.total) * 100 : 0;
                  const complete = x.done === x.total;
                  return (
                    <button key={x.biz.id} onClick={() => { setActiveBusinessId(x.biz.id); setView('payroll'); }} className={`w-full text-left px-5 py-3.5 hover:bg-stone-50 ${x.biz.id === activeBusinessId ? 'bg-amber-50/50' : ''}`}>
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
            </Card>
          )}
        </div>

        {/* ประกันสังคม — เจ้าของเท่านั้น */}
        {isOwner && <SsoDashboardCard businesses={businesses} employees={employees} setView={setView} />}

        {/* เรื่องที่ต้องดู */}
        <Card title={`เรื่องที่ต้องดู${notis.length ? ` (${notis.length})` : ''}`} icon={Bell}>
          {!notis.length && <div className="px-5 py-8 text-center text-sm text-stone-500"><CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500" />ไม่มีเรื่องค้าง</div>}
          {docs.length > 0 && (
            <div className="px-5 py-4">
              <h3 className="text-sm font-semibold text-stone-700 mb-2">เอกสารพนักงานใกล้หมดอายุ ({docs.length}){urgentDocs > 0 && <span className="ml-2 text-xs font-medium text-rose-700">ภายใน 30 วัน {urgentDocs} รายการ</span>}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {docs.map(({ n, emp, meta, exp, days }) => {
                  const Icon = meta.icon;
                  const tone = days == null ? 'border-stone-200 bg-white' : days <= 30 ? 'border-rose-200 bg-rose-50' : days <= 60 ? 'border-amber-200 bg-amber-50' : 'border-stone-200 bg-white';
                  const dTone = days == null ? 'text-stone-500' : days <= 30 ? 'text-rose-700' : days <= 60 ? 'text-amber-700' : 'text-stone-600';
                  return (
                    <button key={n.id} onClick={() => onJump(n)} className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-left hover:shadow-sm ${tone}`}>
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
            </div>
          )}
          {[['เงินเดือน', payNotis], ['อัตรากำลัง', staffNotis], ['อื่น ๆ', otherNotis]].filter(([, list]) => list.length).map(([label, list]) => (
            <div key={label} className="px-5 py-4 border-t border-stone-100">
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
                        <div className="text-xs text-stone-500 truncate">{n.body}</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-stone-300 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </Card>

        {/* ตัวเลขพนักงาน */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'พนักงานทำงานอยู่', value: stats.active, icon: Users, cls: 'text-sky-700 bg-sky-50', hint: activeBusinessId ? businesses.find((b) => b.id === activeBusinessId)?.name : 'ทุกธุรกิจ' },
            { label: 'อยู่ช่วงทดลองงาน', value: stats.probation.length, icon: Hourglass, cls: 'text-amber-700 bg-amber-50', hint: stats.probation.slice(0, 3).map(dispName).join(', ') },
            { label: `เข้าใหม่ ${MONTH_NAMES[curM - 1]}`, value: stats.joined.length, icon: UserPlus, cls: 'text-emerald-700 bg-emerald-50', hint: stats.joined.slice(0, 3).map(dispName).join(', ') },
            { label: `ลาออก ${MONTH_NAMES[curM - 1]}`, value: stats.resigned.length, icon: UserMinus, cls: 'text-rose-700 bg-rose-50', hint: stats.resigned.slice(0, 3).map(dispName).join(', ') },
          ].map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.label} onClick={() => setView('employees')} className="bg-white rounded-xl border border-stone-200 p-4 text-left hover:shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-stone-500">{s.label}</span>
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${s.cls}`}><Icon className="w-4 h-4" /></span>
                </div>
                <div className="text-2xl font-semibold text-stone-800 mt-1">{s.value}</div>
                <div className="text-[11px] text-stone-400 truncate h-4">{s.hint || ''}</div>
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
