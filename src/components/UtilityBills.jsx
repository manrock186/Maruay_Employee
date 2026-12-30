import React, { useEffect, useMemo, useState } from 'react';
import { Receipt, CheckCircle2, Zap, Droplets, Check, PencilLine, Undo2, ChevronDown, AlertTriangle, Clock, HelpCircle, Hourglass, MapPin, FileText } from 'lucide-react';
import { fmtMoney } from '../lib/payroll.js';
import { bkkDate, billKey, billPeriodText, billTotal, daysBetween, filesFor, groupBills, meterName, shortDate } from '../lib/utilityBills.js';
import { utilityBills } from '../lib/utilityBillsDb.js';
import { StackCard, StatusChip, StackLink } from '../ui/index.jsx';
import { BillFiles } from './UtilityBillFiles.jsx';
import { useUtilityMailCheck, CheckButton, CheckResult, lastCheckText } from './UtilityMailCheck.jsx';

// ============ สถานะจ่ายบิลน้ำ-ไฟ: การ์ดในหน้าภาพรวม + ป้าย/ปุ่มที่ใช้ร่วมกับตาราง "ส่งข้อมูล" ============
// สีเดียวกับการ์ดอื่นทั้งแอป (ดู TONES ใน src/ui/stack.jsx)
const PILL = {
  over:    { cls: 'text-white bg-rose-700 border-rose-700', icon: AlertTriangle, tone: 'now' },
  check:   { cls: 'text-white bg-violet-700 border-violet-700', icon: HelpCircle, tone: 'check' },
  soon:    { cls: 'text-yellow-950 bg-yellow-400 border-yellow-400', icon: Clock, tone: 'soon' },
  later:   { cls: 'text-stone-700 bg-stone-100 border-stone-200', icon: Hourglass, tone: 'wait' },
  paid:    { cls: 'text-white bg-green-700 border-green-700', icon: Check, tone: 'done' },
  none:    { cls: 'text-stone-600 bg-white border-stone-300 border-dashed', icon: Hourglass, tone: 'wait' },
  unknown: { cls: 'text-white bg-violet-700 border-violet-700', icon: HelpCircle, tone: 'check' },
};
const pillOf = (code) => PILL[code] || PILL.none;
const pillCls = (code) => `inline-flex items-center gap-1 text-xs font-semibold leading-tight px-2 py-1 rounded-full border whitespace-nowrap ${pillOf(code).cls}`;
// ทุกสถานะมีไอคอน (ดูออกโดยไม่ต้องพึ่งสี) · text = คำสั้นแทนคำเต็ม
const PillBody = ({ state, text }) => { const Icon = pillOf(state.code).icon; return <><Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />{text || state.text}</>; };
function BillPill({ state, title, text }) { return <span className={pillCls(state.code)} title={title}><PillBody state={state} text={text} /></span>; }
// คำสั้นบนป้าย: สี+ไอคอนบอกความหมายแล้ว เหลือแค่จำนวนวัน
const shortState = (state, bill, today = bkkDate()) => {
  if (!bill) return state.text;
  if (state.code === 'paid') return 'จ่ายแล้ว';
  if (state.code === 'check') return 'รอเช็ก';
  if (!bill.dueDate) return 'ไม่รู้กำหนด';
  const late = daysBetween(today, bill.dueDate);
  return late > 0 ? `เลย ${late} วัน` : late === 0 ? 'วันนี้' : `อีก ${-late} วัน`;
};

// ไอคอนชนิดบิล: ไฟ = เหลือง · น้ำ = ฟ้า (เหมือนกันทุกหน้า)
function KindIcon({ kind }) {
  const water = kind === 'water';
  const Icon = water ? Droplets : Zap;
  return <span aria-hidden="true" className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${water ? 'bg-sky-100 text-sky-700' : 'bg-yellow-100 text-yellow-700'}`}><Icon className="w-5 h-5" /></span>;
}

// บิล 1 ใบ: ไอคอน ชื่อมิเตอร์ ป้าย ยอด · กดแล้วกางวันที่ ปุ่มบันทึกการจ่าย และไฟล์ · บิลเลยกำหนดกางไว้ให้เลย
function BillLine({ meter, state, bill, text, today, period = '', files, note, onChanged, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen ?? state.code === 'over');
  const info = [period, bill?.dueDate && `กำหนด ${shortDate(bill.dueDate, today)}`, Number(bill?.lateFee) > 0 && `รวมค่าปรับ ${fmtMoney(bill.lateFee)}`, state.code === 'paid' && bill?.paidDate && `จ่าย ${shortDate(bill.paidDate, today)}`].filter(Boolean).join(' · ');
  const hasFiles = files && files.bill.length + files.receipt.length > 0;
  return (
    <div className="border-t border-stone-200">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full min-h-[64px] px-4 py-2 flex items-center gap-3 text-left active:bg-stone-50">
        <KindIcon kind={meter.kind} />
        <span className="flex-1 min-w-0">
          <span className="block font-medium leading-snug text-stone-800">{meterName(meter)}</span>
          <span className="flex mt-0.5"><BillPill state={state} text={text || shortState(state, bill, today)} /></span>
        </span>
        <span className="font-bold tabular-nums whitespace-nowrap text-stone-900">{!bill ? '' : bill.amount == null ? 'ไม่รู้ยอด' : fmtMoney(billTotal(bill))}</span>
        <ChevronDown aria-hidden="true" className={`w-5 h-5 shrink-0 text-stone-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-4 pb-3.5 pl-[68px] space-y-2.5">
          {info && <div className="text-sm text-stone-700">{info}</div>}
          {bill && state.age && <div className="text-xs text-stone-500">{state.age}</div>}
          {note}
          {(bill || hasFiles) && (
            <div className="flex flex-wrap items-center gap-2">
              {bill && <PaidButton meterId={meter.id} year={bill.periodYear} month={bill.periodMonth} bill={bill} onChanged={onChanged} />}
              {files && <BillFiles meter={meter} files={files} paid={bill?.status === 'paid'} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ปุ่ม "บันทึกการจ่าย" → เลือกวันที่จ่าย → ยืนยัน · รายการที่คนกดเองยกเลิกได้ · รายการที่ใบเสร็จ/เว็บยืนยันแล้วไม่มีปุ่ม
// inRow = อยู่ในแถวตาราง: ตอนเลือกวันที่ให้ทับแถวเดิมบรรทัดเดียว (ช่องแคบ ใส่ไม่พอ) · ช่องตารางต้องเป็น relative
function PaidButton({ meterId, year, month, bill, onChanged, inRow = false }) {
  const today = bkkDate();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const run = async (paid) => {
    setBusy(true);
    const ok = await utilityBills.setPaid(meterId, year, month, paid, paid ? date : null);
    setBusy(false);
    if (ok) { setOpen(false); onChanged?.(`${meterId}@${year}-${month}`, paid, date); }
  };
  const btn = 'min-h-[44px] px-3 rounded-lg border text-sm font-medium whitespace-nowrap disabled:opacity-50';
  const action = `${btn} inline-flex items-center gap-1.5 bg-white border-stone-400 text-stone-800 hover:bg-stone-50`;
  if (bill?.status === 'paid') return bill.checkedSource === 'manual' && bill.undo
    ? <button type="button" disabled={busy} onClick={() => run(false)} className={action}><Undo2 className="w-4 h-4" />แก้เป็นยังไม่จ่าย</button> : null;
  if (!open) return <button type="button" onClick={() => { setDate(today); setOpen(true); }} className={action}><PencilLine className="w-4 h-4" />บันทึกการจ่าย</button>;
  return (
    <div className={`flex items-center gap-2 ${inRow ? 'absolute inset-y-px left-[59%] right-0 z-10 pr-5 justify-end bg-white whitespace-nowrap' : 'flex-wrap'}`}>
      <label className="text-xs text-stone-500 flex items-center gap-2">จ่ายวันที่
        <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="min-h-[44px] px-2 rounded-lg border border-stone-300 bg-white text-sm text-stone-800" />
      </label>
      <button type="button" disabled={busy || !date || date > today} onClick={() => run(true)} className={`${btn} bg-emerald-900 border-emerald-900 text-white`}>{busy ? 'กำลังบันทึก…' : 'ยืนยัน'}</button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)} className={`${btn} bg-white border-stone-300 text-stone-700`}>ไม่ใช่</button>
    </div>
  );
}

// isOwner → มีปุ่มเช็กบิลจากเมลทันที (อ่านกล่องเมลของเจ้าของ ผู้จัดการจึงไม่เห็นปุ่ม)
// onSummary → ส่งจำนวน เลยกำหนด·รอเช็ก·ใกล้ครบ ให้หน้าภาพรวมเอาไปเรียงการ์ดด่วนขึ้นก่อน
function UtilityBillsCard({ isOwner = false, onOpenAll, onSummary }) {
  const [open, setOpen] = useState(false);
  const [siteOpen, setSiteOpen] = useState({}); // พับ/กางทีละที่ · ยังไม่ได้กด = กางเฉพาะที่มีบิลเลยกำหนด
  const [data, setData] = useState(undefined); // undefined = กำลังโหลด · null = อ่านไม่ได้
  const [justPaid, setJustPaid] = useState(() => new Set());
  const [paidCache, setPaidCache] = useState({}); // บิลเดือนเก่าที่เพิ่งกดจ่าย จะไม่อยู่ในผลโหลดรอบใหม่ → เก็บไว้ให้ยกเลิกได้
  const [reload, setReload] = useState(0);
  const check = useUtilityMailCheck(isOwner, () => setReload((n) => n + 1));
  const today = bkkDate();
  const [year, month] = today.split('-').map(Number);
  useEffect(() => {
    let cancelled = false;
    const load = async () => { const r = await utilityBills.listOpen(year, month); if (!cancelled) setData((old) => r || old || null); };
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVis); };
  }, [year, month, reload]);

  const view = useMemo(() => {
    if (!data) return null;
    const seen = new Set(data.bills.map(billKey));
    const extra = Object.entries(paidCache).filter(([k]) => justPaid.has(k) && !seen.has(k)).map(([, b]) => b);
    return groupBills(data.meters, [...data.bills, ...extra], { today, justPaid });
  }, [data, paidCache, justPaid, today]);

  const summary = view && data.meters.length ? view.counts : null;
  const summaryKey = summary ? JSON.stringify(summary) : '';
  useEffect(() => { onSummary?.(summary); }, [summaryKey]);

  if (!view || !data.meters.length) return null; // ไม่มีมิเตอร์ที่ดูแล หรือยังไม่เปิดใช้ → ไม่โชว์การ์ด
  const changed = (bill) => (key, paid, date) => {
    setJustPaid((s) => { const n = new Set(s); if (paid) n.add(key); else n.delete(key); return n; });
    if (paid) setPaidCache((c) => ({ ...c, [key]: { ...bill, status: 'paid', paidDate: date, checkedSource: 'manual', checkedAt: new Date().toISOString(), undo: {} } }));
    setReload((n) => n + 1);
  };
  const { counts } = view;
  const isOpen = (s) => siteOpen[s.site] ?? s.rank === 0;
  const chipList = [['over', 'ใบ เลยกำหนด'], ['soon', 'ใบ ใกล้ครบกำหนด'], ['check', 'ใบ รอเช็กว่าจ่ายหรือยัง']].filter(([k]) => counts[k].n);
  const chips = chipList.length ? chipList.map(([k, label]) => <StatusChip key={k} tone={PILL[k].tone} label={label}>{counts[k].n}{k === 'over' && ' เลยกำหนด'}</StatusChip>) : <StatusChip tone="done">ไม่ค้าง</StatusChip>;
  const siteChips = (s) => ['over', 'soon', 'check'].map((k) => [k, s.rows.filter((r) => r.state.code === k).length]).filter(([, n]) => n)
    .map(([k, n]) => <StatusChip key={k} tone={PILL[k].tone}>{n}</StatusChip>);
  return (
    <StackCard icon={Receipt} tone={counts.over.n ? 'now' : counts.soon.n ? 'soon' : counts.check.n ? 'check' : 'done'} title="บิลน้ำไฟ" chips={chips} open={open} onToggle={() => setOpen((o) => !o)}>
      {isOwner && check.state && (
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <CheckButton check={check} />
          {lastCheckText(check) && <span className="text-xs text-stone-500">{lastCheckText(check)}</span>}
        </div>
      )}
      {isOwner && <CheckResult result={check.result} />}
      {view.sites.map((s) => (
        <div key={s.site} className="border-t border-stone-300">
          <button type="button" aria-expanded={isOpen(s)} onClick={() => setSiteOpen((o) => ({ ...o, [s.site]: !isOpen(s) }))} className="w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left bg-stone-50">
            <MapPin className="w-5 h-5 shrink-0 text-stone-600" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block font-semibold leading-snug text-stone-800">{s.site}</span>
              <span className="flex flex-wrap gap-1.5 mt-0.5 empty:hidden">{siteChips(s)}</span>
            </span>
            <span className="font-bold tabular-nums whitespace-nowrap text-stone-800">{s.unpaid ? fmtMoney(s.total) : 'จ่ายครบ'}</span>
            <ChevronDown aria-hidden="true" className={`w-5 h-5 shrink-0 text-stone-500 transition-transform ${isOpen(s) ? 'rotate-180' : ''}`} />
          </button>
          {isOpen(s) && s.rows.map(({ bill, meter, state }) => (
            <BillLine key={billKey(bill)} meter={meter} state={state} bill={bill} today={today} period={billPeriodText(bill)} onChanged={(...a) => { setSiteOpen((o) => ({ ...o, [s.site]: true })); changed(bill)(...a); }}
              files={data.files ? filesFor(data.files, meter.id, bill.periodYear, bill.periodMonth) : null} />
          ))}
        </div>
      ))}
      {!view.sites.length && <div className="px-5 py-6 text-center text-sm text-stone-600"><CheckCircle2 className="w-8 h-8 mx-auto mb-1.5 text-green-700" />ไม่มีบิลค้าง</div>}
      {view.waiting > 0 && <div className="px-4 py-3 border-t border-stone-200 flex items-center gap-3 text-sm text-stone-600"><Hourglass className="w-5 h-5 shrink-0" aria-hidden="true" />บิลเดือนนี้ยังไม่มา {view.waiting}</div>}
      {onOpenAll && <StackLink icon={FileText} onClick={onOpenAll}>ดูบิลทั้งหมด</StackLink>}
    </StackCard>
  );
}

export { UtilityBillsCard, PaidButton, BillPill, PillBody, pillCls, BillLine, KindIcon, shortState };
