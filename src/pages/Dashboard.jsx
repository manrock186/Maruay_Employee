import React, { useEffect, useMemo, useState } from 'react';
import { Users, AlertTriangle, CheckCircle2, CalendarClock, ClipboardCheck, Wallet, UserPlus, UserMinus, Hourglass, CreditCard, BookOpen, Shield, Bell, Send, PencilLine } from 'lucide-react';
import { dispName, isActive } from '../lib/format.js';
import { MONTH_NAMES } from '../lib/payroll.js';
import { docOfAlert, docName } from '../lib/employeeDocs.js';
import { isProbationPeriod } from '../lib/probation.js';
import { formDuePeriod, formDueDate, isSubmitted } from '../lib/dataForms.js';
import { isVisibleNoti, NOTI_META } from '../components/NotificationBell.jsx';
import { Avatar, Ring, StackCard, StackLink, StackRow, StatusChip, TONE_RANK } from '../ui/index.jsx';
import { UtilityBillsCard } from '../components/UtilityBills.jsx';
import { SsoDashboardCard } from '../components/SsoDashboardCard.jsx';

// ============ หน้าภาพรวม ============
// บนสุด = วันทำเงินเดือน + วงแหวนความคืบหน้า · ถัดลงมา = การ์ดซ้อน เรื่องละ 1 ใบ เรียงด่วนก่อน
// พับอยู่เห็นแค่ไอคอน ชื่อเรื่อง และป้ายจำนวน · กดแล้วกางรายละเอียด (เรื่องเดียวกันไม่โชว์ซ้ำสองที่)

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
// late = วันนี้ − วันครบกำหนด · คำสั้นบนป้าย
const dueShort = (late) => (late > 0 ? `เลย ${late} วัน` : late === 0 ? 'วันนี้' : late === -1 ? 'พรุ่งนี้' : `อีก ${-late} วัน`);
const dueTone = (late) => (late >= -1 ? 'now' : late >= -7 ? 'soon' : 'wait');
const inThisMonth = (iso, y, m) => { if (!iso) return false; const d = new Date(iso); return d.getFullYear() === y && d.getMonth() + 1 === m; };

// แถวแจ้งเตือนในการ์ด
function NotiRow({ n, onJump }) {
  const meta = NOTI_META[n.type] || { icon: Bell };
  return <StackRow icon={meta.icon} title={n.title} sub={n.body} onClick={() => onJump(n)} />;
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

  // ---- แถบวันทำเงินเดือน ----
  const paydayText = daysToPayday === 0 ? 'วันนี้' : daysToPayday === 1 ? 'พรุ่งนี้' : `อีก ${daysToPayday} วัน`;

  // ---- การ์ดซ้อน: เรื่องละใบ [คีย์, สี, การ์ด] เรียงแดง → เหลือง → เทา → เขียว ----
  const [billSum, setBillSum] = useState(null); // จำนวนบิลจากการ์ดบิล { over, check, soon } (null = ไม่มีมิเตอร์/ยังโหลดไม่เสร็จ)
  const [ssoTone, setSsoTone] = useState('wait');
  const [fold, setFold] = useState({}); // การ์ดไหนกางอยู่
  const foldProps = (k) => ({ open: !!fold[k], onToggle: () => setFold((f) => ({ ...f, [k]: !f[k] })) });
  const [allDocs, setAllDocs] = useState(false);
  const chip = (tone, n, label, icon) => (n ? <StatusChip key={label} tone={tone} icon={icon} label={label}>{n}</StatusChip> : null);
  const cards = [];

  if (isOwner || isBM || forms.length > 0) cards.push(['bills', billSum ? (billSum.over.n ? 'now' : billSum.soon.n || billSum.check.n ? 'soon' : 'done') : 'done',
    // เจ้าของเห็นทั้งหมด · คนอื่นเห็นตามธุรกิจ/ฟอร์มที่ดูแล (RLS) ไม่มีมิเตอร์ = ไม่โชว์
    <UtilityBillsCard key="bills" isOwner={isOwner} onSummary={setBillSum} onOpenAll={() => setView('bills')} />]);

  if (isOwner && formRows.length > 0) {
    // ป้ายของฟอร์ม 1 ใบ: ส่งแล้ว / ขาดกี่ช่อง / เหลือกี่วัน
    const formChip = (r) => (r.state === 'done' ? ['done', 'ส่งแล้ว'] : r.state === 'missing' ? ['soon', `ขาด ${r.missing}`, AlertTriangle] : [dueTone(r.late), dueShort(r.late)]);
    const waitRows = formRows.filter((r) => r.state === 'draft' || r.state === 'none');
    const worst = waitRows.map((r) => dueTone(r.late)).sort((a, b) => TONE_RANK[a] - TONE_RANK[b])[0];
    const missing = formRows.filter((r) => r.state === 'missing').length;
    const tone = !subs ? 'wait' : worst === 'now' ? 'now' : worst === 'soon' || missing ? 'soon' : worst || 'done';
    cards.push(['forms', tone,
      <StackCard key="forms" {...foldProps('forms')} icon={ClipboardCheck} tone={tone} title="ส่งข้อมูล"
        chips={subs && <>{waitRows.length > 0 && <StatusChip tone={worst}>{waitRows.length} ยังไม่ส่ง</StatusChip>}{chip('soon', missing, 'ส่งแล้วแต่ข้อมูลขาด', AlertTriangle)}{chip('done', formRows.filter((r) => r.state === 'done').length, 'ส่งครบ')}</>}>
        {!subs ? <div className="px-4 py-5 text-sm text-stone-500">กำลังโหลด…</div> : (
          <div className="divide-y divide-stone-200">
            {formRows.map((r) => {
              const [t, text, icon] = formChip(r);
              return <StackRow key={r.form.id} title={r.form.name} sub={`${r.assignee}${r.state === 'draft' ? ' · มีร่าง ยังไม่กดส่ง' : ''} · ${MONTH_NAMES[r.period.month - 1]}`} chip={<StatusChip tone={t} icon={icon}>{text}</StatusChip>} onClick={() => setView('myforms')} />;
            })}
          </div>
        )}
        <StackLink icon={PencilLine} onClick={() => setView('dataforms')}>แก้แบบฟอร์ม</StackLink>
      </StackCard>]);
  }

  if (canPay && (payBiz.length > 0 || payNotis.length > 0)) {
    const left = payTotal - payDone;
    const tone = !left ? 'done' : daysToPayday <= 1 ? 'now' : daysToPayday <= 7 ? 'soon' : 'wait';
    cards.push(['pay', tone,
      <StackCard key="pay" {...foldProps('pay')} icon={Wallet} tone={tone} title="เงินเดือน"
        chips={left ? <StatusChip tone={tone}>เหลือ {left} คน</StatusChip> : <StatusChip tone="done">ปิดงวดครบ</StatusChip>}>
        <div className="divide-y divide-stone-200">
          {payBiz.map((x) => (
            <button key={x.biz.id} type="button" onClick={() => { setActiveBusinessId(x.biz.id); setView('payroll'); }} className="w-full min-h-[64px] px-4 py-2.5 text-left hover:bg-stone-50">
              <span className="flex items-center justify-between gap-3">
                <span className="font-medium text-stone-800 truncate">{x.biz.name}</span>
                {x.done === x.total ? <StatusChip tone="done">{x.done}/{x.total}</StatusChip> : <b className="font-semibold tabular-nums text-stone-800">{x.done}/{x.total}</b>}
              </span>
              <span className="mt-2 h-3 rounded-full bg-stone-200 overflow-hidden flex" role="img" aria-label={`ปิดงวด ${x.done} ร่าง ${x.draft} ยังไม่ทำ ${x.todo}`}>
                <span className="bg-green-700" style={{ width: `${(x.done / x.total) * 100}%` }} />
                <span className="bg-yellow-400" style={{ width: `${(x.draft / x.total) * 100}%` }} />
              </span>
            </button>
          ))}
          {payBiz.length > 0 && (
            <div className="px-4 py-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
              {[['bg-green-700', 'ปิดแล้ว'], ['bg-yellow-400', 'ร่าง'], ['bg-stone-200 border border-stone-400', 'ยังไม่ทำ']].map(([c, t]) => <span key={t} className="inline-flex items-center gap-1.5"><span className={`w-3 h-3 rounded-full ${c}`} />{t}</span>)}
            </div>
          )}
          {payNotis.map((n) => <NotiRow key={n.id} n={n} onJump={onJump} />)}
        </div>
      </StackCard>]);
  }

  if (docs.length > 0) {
    const toneOf = (d) => (d.days == null ? 'wait' : d.days <= 7 ? 'now' : d.days <= 60 ? 'soon' : 'wait');
    const count = (t) => docs.filter((d) => toneOf(d) === t).length;
    const tone = toneOf(docs[0]);
    cards.push(['docs', tone,
      <StackCard key="docs" {...foldProps('docs')} icon={CreditCard} tone={tone} title="เอกสาร"
        chips={<>{chip('now', count('now'), 'หมดแล้วหรือเหลือไม่เกิน 7 วัน')}{chip('soon', count('soon'), 'เหลือไม่เกิน 60 วัน')}{chip('wait', count('wait'), 'ยังไม่ด่วน')}</>}>
        <div className="divide-y divide-stone-200">
          {(allDocs ? docs : docs.slice(0, 5)).map((d) => (
            <StackRow key={d.n.id} onClick={() => onJump(d.n)} title={d.emp ? dispName(d.emp) : d.n.body} sub={d.meta.label} chevron={false}
              lead={d.emp ? <Avatar photo={d.emp.photo} name={dispName(d.emp)} size={44} /> : undefined} icon={d.meta.icon}
              chip={d.days == null ? null : <StatusChip tone={toneOf(d)}>{d.days < 0 ? 'หมดแล้ว' : d.days === 0 ? 'วันนี้' : `${d.days} วัน`}</StatusChip>} />
          ))}
        </div>
        {docs.length > 5 && <button type="button" onClick={() => setAllDocs((v) => !v)} className="w-full min-h-[52px] border-t border-stone-200 text-sm font-semibold text-emerald-800 hover:bg-stone-50">{allDocs ? 'ย่อ' : `ดูทั้งหมด ${docs.length}`}</button>}
      </StackCard>]);
  }

  if (isOwner) cards.push(['sso', ssoTone, <SsoDashboardCard key="sso" businesses={businesses} employees={employees} setView={setView} onTone={setSsoTone} />]);

  const restNotis = [...staffNotis, ...otherNotis];
  if (restNotis.length > 0) cards.push(['noti', 'wait',
    <StackCard key="noti" {...foldProps('noti')} icon={Bell} title="แจ้งเตือน" chips={<StatusChip icon={Bell} label="เรื่อง">{restNotis.length}</StatusChip>}>
      <div className="divide-y divide-stone-200">{restNotis.map((n) => <NotiRow key={n.id} n={n} onJump={onJump} />)}</div>
    </StackCard>]);

  cards.push(['staff', 'done',
    <StackCard key="staff" {...foldProps('staff')} icon={Users} title="พนักงาน" value={stats.active}
      chips={stats.probation.length + stats.joined.length + stats.resigned.length > 0 ? <>{chip('wait', stats.probation.length, 'คน ทดลองงาน', Hourglass)}{chip('wait', stats.joined.length, 'คน เข้าใหม่เดือนนี้', UserPlus)}{chip('wait', stats.resigned.length, 'คน ลาออกเดือนนี้', UserMinus)}</> : null}>
      <div className="divide-y divide-stone-200">
        {[
          ['ทำงานอยู่', stats.active, Users, []],
          ['ทดลองงาน', stats.probation.length, Hourglass, stats.probation],
          ['เข้าใหม่เดือนนี้', stats.joined.length, UserPlus, stats.joined],
          ['ลาออกเดือนนี้', stats.resigned.length, UserMinus, stats.resigned],
        ].map(([label, n, icon, list]) => <StackRow key={label} icon={icon} title={label} sub={list.slice(0, 3).map(dispName).join(', ')} value={n} onClick={() => setView('employees')} />)}
      </div>
    </StackCard>]);
  cards.sort((a, b) => TONE_RANK[a[1]] - TONE_RANK[b[1]]);

  return (
    <div className="h-full overflow-auto bg-stone-100">
      <div className="p-3 md:p-6 max-w-6xl space-y-3 md:space-y-4">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h1 className="text-2xl lg:text-3xl font-bold text-stone-800">ภาพรวม</h1>
          <span className="text-sm text-stone-600 whitespace-nowrap">{thDate(now, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
        </div>

        {/* วันทำเงินเดือน + ความคืบหน้า 2 วง (เจ้าของ) */}
        {canPay && (
          <section aria-label={`ทำเงินเดือน ${MONTH_NAMES[curM - 1]}`} className="rounded-2xl bg-emerald-950 text-white px-4 md:px-6 py-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <div className="flex items-center gap-3.5">
              <CalendarClock className="w-10 h-10 text-yellow-400 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-sm whitespace-nowrap text-emerald-100">เงินเดือน {MONTH_NAMES[curM - 1]}</div>
                <div className="mt-1 text-3xl font-bold leading-normal">{paydayText}</div>
              </div>
            </div>
            <div className="flex gap-3 w-full sm:w-auto">
              {formRows.length > 0 && <button type="button" onClick={() => setView('myforms')} className="flex-1 min-h-[72px] rounded-xl bg-emerald-900 hover:bg-emerald-800 px-3 py-2 text-left"><Ring dark icon={ClipboardCheck} value={subs ? formsDone : null} total={formRows.length} label="ส่งข้อมูล" /></button>}
              {payTotal > 0 && <button type="button" onClick={() => setView('payroll')} className="flex-1 min-h-[72px] rounded-xl bg-emerald-900 hover:bg-emerald-800 px-3 py-2 text-left"><Ring dark icon={Wallet} value={payDone} total={payTotal} label="ปิดงวด" /></button>}
            </div>
          </section>
        )}

        {/* ผู้กรอกฟอร์ม (ไม่ใช่เจ้าของ): ฟอร์มของตัวเอง ยังไม่ส่ง = กล่องใหญ่พร้อมปุ่มกรอก */}
        {!isOwner && subs && formRows.map((r) => {
          if (r.state === 'done' || r.state === 'missing') return (
            <section key={r.form.id} className="bg-white rounded-2xl border border-stone-300 overflow-hidden">
              <StackRow icon={r.state === 'done' ? CheckCircle2 : AlertTriangle} iconClass={r.state === 'done' ? 'text-green-700' : 'text-yellow-700'} title={r.form.name} sub={MONTH_NAMES[r.period.month - 1]}
                chip={r.state === 'done' ? <StatusChip tone="done">ส่งแล้ว</StatusChip> : <StatusChip tone="soon" icon={AlertTriangle}>ขาด {r.missing} ช่อง</StatusChip>} onClick={() => setView('myforms')} />
            </section>
          );
          const cls = { now: 'bg-rose-700 text-white', soon: 'bg-yellow-400 text-yellow-950', wait: 'bg-emerald-900 text-white' }[dueTone(r.late)];
          return (
            <section key={r.form.id} className={`rounded-2xl p-4 md:p-6 ${cls}`}>
              <div className="flex items-center gap-3.5">
                <CalendarClock className="w-10 h-10 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-base font-semibold leading-snug">{r.form.name}</h2>
                  <div className="text-3xl font-bold leading-normal">{dueShort(r.late)}</div>
                </div>
              </div>
              <button type="button" onClick={() => setView('myforms')} className="mt-4 w-full min-h-[60px] flex items-center justify-center gap-3 px-6 rounded-xl bg-white text-stone-900 text-xl font-bold hover:bg-stone-50">
                <Send className="w-6 h-6" aria-hidden="true" />{r.state === 'draft' ? 'มีร่างแล้ว กรอกต่อ' : 'กรอกข้อมูลตอนนี้'}
              </button>
            </section>
          );
        })}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 items-start">{cards.map((c) => c[2])}</div>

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
