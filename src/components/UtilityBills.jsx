import React, { useEffect, useMemo, useState } from 'react';
import { Receipt, CheckCircle2, Zap, Droplets, ListChecks, Check, PencilLine, Undo2, ChevronDown } from 'lucide-react';
import { fmtMoney } from '../lib/payroll.js';
import { bkkDate, billKey, billPeriodText, billTotal, filesFor, groupBills, meterName, shortDate } from '../lib/utilityBills.js';
import { useIsMobile } from '../lib/hooks.js';
import { utilityBills } from '../lib/utilityBillsDb.js';
import { BillFiles } from './UtilityBillFiles.jsx';
import { useUtilityMailCheck, CheckButton, CheckResult, lastCheckText } from './UtilityMailCheck.jsx';

// ============ สถานะจ่ายบิลน้ำ-ไฟ: การ์ดในหน้าภาพรวม + ป้าย/ปุ่มที่ใช้ร่วมกับตาราง "ส่งข้อมูล" ============
const PILL = {
  over:    'text-white bg-rose-700 border-rose-700',
  check:   'text-violet-800 bg-violet-50 border-violet-200',
  soon:    'text-orange-800 bg-orange-50 border-orange-200',
  later:   'text-stone-600 bg-stone-100 border-stone-200',
  paid:    'text-white bg-green-700 border-green-700',
  none:    'text-stone-500 bg-white border-stone-300 border-dashed',
  unknown: 'text-violet-800 bg-violet-50 border-violet-200',
};
const HEAD = ['bg-rose-50', 'bg-violet-50', 'bg-orange-50', 'bg-stone-50', 'bg-green-50'];
const pillCls = (code) => `inline-block text-xs font-semibold leading-tight px-2 py-0.5 rounded-full border whitespace-nowrap ${PILL[code] || PILL.none}`;
// จ่ายแล้ว = พื้นเขียวทึบ + เครื่องหมายถูก (ดูออกโดยไม่ต้องพึ่งสี)
const PillBody = ({ state }) => <>{state.code === 'paid' && <Check className="w-3.5 h-3.5 inline -mt-0.5 mr-0.5" strokeWidth={3} aria-hidden="true" />}{state.text}</>;
function BillPill({ state, title }) { return <span className={pillCls(state.code)} title={title}><PillBody state={state} /></span>; }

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
// onSummary → ส่งจำนวน/ยอด เลยกำหนด·รอเช็ก·ใกล้ครบ ให้หน้าภาพรวมเอาไปขึ้น "เรื่องที่ต้องทำ"
function UtilityBillsCard({ isOwner = false, onOpenAll, onSummary }) {
  const isMobile = useIsMobile();
  const [siteOpen, setSiteOpen] = useState({}); // มือถือ: พับ/กางทีละที่ · ยังไม่ได้กด = กางเฉพาะที่มีบิลเลยกำหนด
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
  const isOpen = (s) => !isMobile || (siteOpen[s.site] ?? s.rank === 0);
  // บรรทัดสรุปใต้ชื่อที่ (มือถือ): บอกจำนวนบิล + เรื่องด่วนสุด ให้รู้โดยไม่ต้องกาง
  const siteLine = (s) => { const over = s.rows.filter((r) => r.state.code === 'over').length; return over ? `เลยกำหนด ${over} จาก ${s.rows.length} ใบ` : `${s.rows.length} ใบ · ${s.rows[0]?.state.text || ''}`; };
  const tiles = [['เลยกำหนด', counts.over, 'text-rose-700'], ['รอเช็กสถานะ', counts.check, 'text-violet-700'], ['ครบใน 7 วัน', counts.soon, 'text-orange-700']];
  return (
    <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      <div className="px-4 md:px-5 py-3 border-b border-stone-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 className="font-semibold flex items-center gap-2 text-stone-800"><Receipt className="w-5 h-5" />บิลน้ำไฟที่ยังไม่จ่าย</h2>
          {isOwner && lastCheckText(check) && <p className="text-xs text-stone-500 mt-0.5">{lastCheckText(check)}</p>}
        </div>
        {isOwner && check.state ? <CheckButton check={check} /> : <span className="text-sm text-stone-500 whitespace-nowrap">{view.sites.length + view.clear.length} แห่ง</span>}
      </div>
      {isOwner && <CheckResult result={check.result} />}
      {/* มือถือไม่โชว์: ตัวเลขชุดเดียวกันอยู่ในกล่อง "เรื่องที่ต้องทำ" ด้านบนแล้ว */}
      <div className="hidden md:grid grid-cols-3 divide-x divide-stone-100">
        {tiles.map(([label, c, cls]) => (
          <div key={label} className="px-3 md:px-5 py-3">
            <div className="text-xs text-stone-500">{label}</div>
            <div className={`text-xl md:text-2xl font-bold whitespace-nowrap ${c.n ? cls : 'text-stone-400'}`}>{c.n} ใบ</div>
            <div className="text-xs text-stone-500 tabular-nums">{fmtMoney(c.total)} บาท</div>
          </div>
        ))}
      </div>
      {view.sites.length > 0 ? (
        <div className="px-3 md:px-4 pt-3 md:pt-4 border-t border-stone-100 md:columns-2 gap-4">
          {view.sites.map((s) => (
            <div key={s.site} className="break-inside-avoid mb-3 md:mb-4 rounded-xl border border-stone-200 overflow-hidden">
              {isMobile ? (
                <button type="button" aria-expanded={isOpen(s)} onClick={() => setSiteOpen((o) => ({ ...o, [s.site]: !isOpen(s) }))} className={`w-full min-h-[56px] px-4 py-2 flex items-center gap-3 text-left ${HEAD[s.rank] || HEAD[3]}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-stone-800">{s.site}</span>
                    <span className="block text-sm text-stone-600">{siteLine(s)}</span>
                  </span>
                  <span className="font-bold tabular-nums whitespace-nowrap text-stone-800">{s.unpaid ? fmtMoney(s.total) : 'จ่ายครบ'}</span>
                  <ChevronDown className={`w-5 h-5 shrink-0 text-stone-600 transition-transform ${isOpen(s) ? 'rotate-180' : ''}`} />
                </button>
              ) : (
                <div className={`px-4 py-2.5 flex items-center justify-between gap-2 ${HEAD[s.rank] || HEAD[3]}`}>
                  <h3 className="font-semibold text-stone-800 min-w-0">{s.site}</h3>
                  <span className="font-bold tabular-nums whitespace-nowrap">{s.unpaid ? fmtMoney(s.total) : 'จ่ายครบ'}</span>
                </div>
              )}
              {isOpen(s) && s.rows.map(({ bill, meter, state }) => {
                const Icon = meter.kind === 'water' ? Droplets : Zap;
                return (
                  <div key={billKey(bill)} className="px-4 py-3 border-t border-stone-100">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-stone-800"><Icon className={`w-4 h-4 inline -mt-0.5 mr-1 ${meter.kind === 'water' ? 'text-sky-600' : 'text-yellow-600'}`} />{meterName(meter)}</span>
                      <span className="font-bold tabular-nums whitespace-nowrap">{bill.amount == null ? 'ไม่ทราบยอด' : fmtMoney(billTotal(bill))}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0 text-xs text-stone-500 leading-relaxed">
                        <BillPill state={state} />
                        <div className="mt-1">{billPeriodText(bill)}{bill.dueDate ? ` · กำหนด ${shortDate(bill.dueDate, today)}` : ''}{Number(bill.lateFee) > 0 ? ` · รวมค่าปรับ ${fmtMoney(bill.lateFee)}` : ''}</div>
                        <div>{state.age}</div>
                      </div>
                      <PaidButton meterId={meter.id} year={bill.periodYear} month={bill.periodMonth} bill={bill} onChanged={changed(bill)} />
                    </div>
                    {data.files && <BillFiles meter={meter} files={filesFor(data.files, meter.id, bill.periodYear, bill.periodMonth)} paid={bill.status === 'paid'} />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <div className="px-5 py-7 border-t border-stone-100 text-center text-sm text-stone-600"><CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-green-600" />ไม่มีบิลค้างตามที่เช็กไว้ล่าสุด</div>
      )}
      {onOpenAll && (
        <div className="px-5 pt-4 pb-4 border-t border-stone-100">
          <button type="button" onClick={onOpenAll} className="min-h-[44px] w-full md:w-auto px-4 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-sm font-medium text-stone-800 inline-flex items-center justify-center gap-2"><ListChecks className="w-4 h-4" />ดูบิลทุกที่ ทั้งจ่ายแล้วและยังไม่จ่าย</button>
        </div>
      )}
      <div className="px-5 py-3 border-t border-stone-100 text-xs text-stone-500 space-y-0.5">
        {view.sites.length > 0 && view.clear.length > 0 && <div>ไม่มีบิลค้างตามที่เช็กไว้: {view.clear.join(', ')}</div>}
        {view.waiting > 0 && <div>บิลเดือนนี้ยังไม่มา {view.waiting} มิเตอร์</div>}
        {counts.check.n > 0 && <div>รอเช็ก = เลยวันครบกำหนดแล้ว แต่ยังไม่มีใครเช็กซ้ำว่าจ่ายหรือยัง</div>}
      </div>
    </section>
  );
}

export { UtilityBillsCard, PaidButton, BillPill, PillBody, pillCls };
