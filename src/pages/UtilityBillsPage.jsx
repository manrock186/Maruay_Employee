import React, { useEffect, useMemo, useState } from 'react';
import { Receipt, Zap, Droplets, ChevronDown, CheckCircle2, X } from 'lucide-react';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { bkkDate, billKey, billTotal, meterName, shortDate } from '../lib/utilityBills.js';
import { billOverview } from '../lib/utilityOverview.js';
import { utilityBills } from '../lib/utilityBillsDb.js';
import { PaidButton, pillCls } from '../components/UtilityBills.jsx';
import { FileButton } from '../components/UtilityBillFiles.jsx';
import { EmptyState, PageHeader, PageLoading } from '../ui/index.jsx';

// ============ หน้า "บิลน้ำไฟ": ทุกที่รวมกัน ทั้งจ่ายแล้วและยังไม่จ่าย ============
// เห็นมิเตอร์ไหนได้ ฐานข้อมูลบังคับ (RLS เดียวกับการ์ดหน้าภาพรวม) — หน้านี้ไม่กรองสิทธิ์เอง

const OPEN_ALL_UNDER = 40; // รายการไม่เกินนี้ = กางทุกเดือน · มากกว่านี้กางแค่ 2 เดือนล่าสุด
const COLS = [17, 15.5, 11.5, 16, 8, 7.5, 16, 8.5]; // กว้างคงที่ทุกเดือน ให้คอลัมน์ตรงกัน · 4 ช่องแรกรวม 60 = ที่ที่แถบเลือกวันจ่ายเริ่มทับ (PaidButton inRow)
const NO_FILTER = { year: 0, month: 0, site: '', status: 'all' };
const TILES = [['all', 'ทั้งหมด', 'text-stone-900'], ['unpaid', 'ยังไม่จ่าย', 'text-rose-700'], ['paid', 'จ่ายแล้ว', 'text-green-800']];
const pillText = (row) => (!row.bill ? 'มีแต่ไฟล์ ไม่มียอด' : row.bill.status === 'paid' ? 'จ่ายแล้ว' : row.state.text);
const pillCode = (row) => (row.bill ? row.state.code : 'none');

function MeterLabel({ meter }) {
  const Icon = meter.kind === 'water' ? Droplets : Zap;
  return <span className="text-stone-800"><Icon className={`w-4 h-4 inline -mt-0.5 mr-1.5 ${meter.kind === 'water' ? 'text-sky-600' : 'text-yellow-600'}`} />{meterName(meter)}</span>;
}
const Amount = ({ bill }) => <span className="font-semibold tabular-nums whitespace-nowrap text-stone-900">{!bill ? '' : bill.amount == null ? 'ไม่ทราบยอด' : fmtMoney(billTotal(bill))}</span>;
const LateFee = ({ bill }) => (Number(bill?.lateFee) > 0 ? <div className="text-xs text-stone-500 tabular-nums whitespace-nowrap">รวมค่าปรับ {fmtMoney(bill.lateFee)}</div> : null);
const FileButtons = ({ row, short }) => [['โหลดบิล', row.files.bill], ['โหลดใบเสร็จ', row.files.receipt]]
  .flatMap(([label, fs]) => fs.map((f, i) => <FileButton key={f.id} meter={row.meter} file={f} short={short} label={i ? `${label} ${i + 1}` : label} />));

function MonthSection({ group, open, onToggle, today, onChanged, waiting }) {
  const paidBtn = (row, inRow) => row.bill && <PaidButton inRow={inRow} meterId={row.meter.id} year={group.year} month={group.month} bill={row.bill} onChanged={onChanged} />;
  const rowKey = (row) => row.meter.id;
  return (
    <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full px-4 md:px-5 py-3.5 flex items-center gap-3 text-left hover:bg-stone-50">
        <ChevronDown className={`w-5 h-5 shrink-0 text-stone-500 transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-stone-800">{MONTH_NAMES[group.month - 1]} {group.year + 543}</span>
          <span className="block text-xs text-stone-500">{group.sum.n ? `${group.sum.n} ใบ` : 'มีแต่ไฟล์ ไม่มียอดในแอป'}{group.unpaid.n > 0 && <span className="text-rose-700 font-medium"> · ยังไม่จ่าย {group.unpaid.n} ใบ {fmtMoney(group.unpaid.total)}</span>}</span>
        </span>
        <span className="font-bold tabular-nums whitespace-nowrap text-stone-900">{group.sum.n > 0 && fmtMoney(group.sum.total)}</span>
      </button>
      {open && (
        <>
          {/* จอกว้าง: ตาราง */}
          <table className="hidden xl:table table-fixed w-full text-sm border-t border-stone-200">
            <colgroup>{COLS.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
            <thead>
              <tr className="text-left text-xs text-stone-500 bg-stone-50">
                {['สถานที่', 'มิเตอร์'].map((h) => <th key={h} className="font-medium px-2 first:pl-5 py-2">{h}</th>)}
                <th className="font-medium px-2 pr-4 py-2 text-right">ยอด (บาท)</th>
                {['สถานะ', 'ครบกำหนด', 'จ่ายเมื่อ', 'โหลดไฟล์'].map((h) => <th key={h} className="font-medium px-2 py-2">{h}</th>)}
                <th className="pl-2 pr-5 py-2"><span className="sr-only">เปลี่ยนสถานะ</span></th>
              </tr>
            </thead>
            {group.sites.map((s) => (
              <tbody key={s.site} className="border-t border-stone-200">
                {s.rows.map((row, i) => (
                  <tr key={rowKey(row)} className={`relative ${i ? 'border-t border-stone-100' : ''}`}>
                    {i === 0 && (
                      <th scope="rowgroup" rowSpan={s.rows.length} className="align-top text-left font-semibold text-stone-800 pl-5 pr-2 py-3">
                        {s.site}{s.rows.length > 1 && <div className="font-normal text-xs text-stone-500 tabular-nums mt-0.5">รวม {fmtMoney(s.sum.total)}</div>}
                      </th>
                    )}
                    <td className="px-2 py-2"><MeterLabel meter={row.meter} /></td>
                    <td className="px-2 pr-4 py-2 text-right"><Amount bill={row.bill} /><LateFee bill={row.bill} /></td>
                    <td className="px-2 py-2"><span className={pillCls(pillCode(row))} title={row.state?.age}>{pillText(row)}</span></td>
                    <td className="px-2 py-2 whitespace-nowrap text-stone-700">{row.bill?.dueDate ? shortDate(row.bill.dueDate, today) : <span className="text-stone-400">ไม่ทราบ</span>}</td>
                    <td className="px-2 py-2 whitespace-nowrap text-stone-700">{row.bill?.status === 'paid' ? (row.bill.paidDate ? shortDate(row.bill.paidDate, today) : <span className="text-stone-400">ไม่ทราบ</span>) : ''}</td>
                    <td className="px-2 py-2"><div className="flex flex-wrap gap-1.5"><FileButtons row={row} short /></div></td>
                    <td className="pl-2 pr-5 py-2"><div className="flex items-center justify-end min-h-[40px]">{paidBtn(row, true)}</div></td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {/* มือถือและจอแคบ: เรียงเป็นรายการ */}
          <div className="xl:hidden">
            {group.sites.map((s) => (
              <div key={s.site} className="border-t border-stone-200">
                <div className="px-4 py-2 bg-stone-50 flex items-baseline justify-between gap-3 text-sm">
                  <h3 className="font-semibold text-stone-800">{s.site}</h3>
                  {s.rows.length > 1 && <span className="text-xs text-stone-500 tabular-nums whitespace-nowrap">รวม {fmtMoney(s.sum.total)}</span>}
                </div>
                {s.rows.map((row) => {
                  const { bill } = row;
                  const dates = bill && [bill.dueDate && `กำหนด ${shortDate(bill.dueDate, today)}`, bill.status === 'paid' && bill.paidDate && `จ่าย ${shortDate(bill.paidDate, today)}`].filter(Boolean).join(' · ');
                  const hasFiles = row.files.bill.length + row.files.receipt.length > 0;
                  return (
                    <div key={rowKey(row)} className="px-4 py-3 border-t border-stone-100 text-sm">
                      <div className="flex items-baseline justify-between gap-3"><MeterLabel meter={row.meter} /><div className="text-right"><Amount bill={bill} /><LateFee bill={bill} /></div></div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                        <div className="grow basis-40 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500"><span className={pillCls(pillCode(row))}>{pillText(row)}</span>{dates}</div>
                        {paidBtn(row)}
                      </div>
                      {hasFiles && <div className="mt-2 flex flex-wrap items-center gap-2"><FileButtons row={row} /></div>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {waiting.length > 0 && (
            <p className="px-4 md:px-5 py-3 border-t border-stone-200 text-xs text-stone-600 leading-relaxed">
              <span className="font-medium">ยังไม่มีบิลเดือนนี้ {waiting.length} มิเตอร์:</span> {waiting.map((m) => `${m.site} ${meterName(m)}`).join(', ')}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function UtilityBillsPage() {
  const [data, setData] = useState(undefined); // undefined = กำลังโหลด · null = อ่านไม่ได้
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState(NO_FILTER);
  const [keep, setKeep] = useState(() => new Set());
  const [toggled, setToggled] = useState({}); // 'ปี-เดือน' → กาง/พับที่ผู้ใช้กดเอง
  const today = bkkDate();
  useEffect(() => {
    let off = false;
    const load = async () => { const r = await utilityBills.listAll(); if (!off) setData((old) => r || old || null); };
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { off = true; document.removeEventListener('visibilitychange', onVis); };
  }, [reload]);
  const view = useMemo(() => (data ? billOverview(data.meters, data.bills, data.files, { ...filter, keep, today }) : null), [data, filter, keep, today]);

  const change = (patch) => { setFilter((f) => ({ ...f, ...patch })); setKeep(new Set()); setToggled({}); };
  const onChanged = (key, paid) => {
    setKeep((s) => { const n = new Set(s); if (paid) n.add(key); else n.delete(key); return n; });
    setReload((n) => n + 1);
  };
  const header = <PageHeader title="บิลน้ำไฟ" subtitle="ทุกที่ ทั้งจ่ายแล้วและยังไม่จ่าย" />;
  if (data === undefined) return <PageLoading />;
  if (!data) return <div className="h-full overflow-auto">{header}<EmptyState icon={Receipt} title="อ่านข้อมูลบิลไม่ได้" action={<button type="button" onClick={() => { setData(undefined); setReload((n) => n + 1); }} className="min-h-[44px] px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium">ลองใหม่</button>} /></div>;
  if (!data.meters.length) return <div className="h-full overflow-auto">{header}<EmptyState icon={Receipt} title="ยังไม่มีบิลที่คุณดูแล" /></div>;

  const shown = view.months.reduce((n, g) => n + g.sum.n, 0);
  const isOpen = (g, i) => toggled[g.key] ?? (shown <= OPEN_ALL_UNDER || i < 2);
  const filtered = !!(filter.year || filter.month || filter.site);
  const thisMonth = today.slice(0, 7).split('-').map(Number).join('-');
  const sel = 'min-h-[44px] w-full px-3 border border-stone-300 rounded-lg bg-white text-sm text-stone-800';
  return (
    <div className="h-full overflow-auto bg-stone-50/60">
      {header}
      <div className="p-4 md:p-6 max-w-6xl space-y-4">
        <div className="grid grid-cols-2 md:flex md:flex-wrap md:items-center gap-2">
          <select aria-label="สถานที่" value={filter.site} onChange={(e) => change({ site: e.target.value })} className={`${sel} col-span-2 md:w-64`}>
            <option value="">ทุกสถานที่</option>{view.sites.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="เดือน" value={filter.month} onChange={(e) => change({ month: Number(e.target.value) })} className={`${sel} md:w-40`}>
            <option value={0}>ทุกเดือน</option>{MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
          <select aria-label="ปี" value={filter.year} onChange={(e) => change({ year: Number(e.target.value) })} className={`${sel} md:w-32`}>
            <option value={0}>ทุกปี</option>{view.years.map((y) => <option key={y} value={y}>{y + 543}</option>)}
          </select>
          {filtered && <button type="button" onClick={() => change(NO_FILTER)} className="min-h-[44px] col-span-2 px-3 rounded-lg text-sm font-medium text-stone-700 hover:bg-stone-100 inline-flex items-center justify-center gap-1.5"><X className="w-4 h-4" />ล้างตัวกรอง</button>}
        </div>

        {/* ยอดรวมตามตัวกรอง · กดเพื่อเลือกสถานะ */}
        <div role="group" aria-label="เลือกสถานะ" className="grid grid-cols-3 gap-2 md:gap-3">
          {TILES.map(([id, label, cls]) => {
            const t = view.totals[id];
            const on = filter.status === id;
            return (
              <button key={id} type="button" aria-pressed={on} onClick={() => change({ status: id })}
                className={`rounded-xl border-2 px-2 md:px-5 py-3 text-left min-w-0 flex flex-col items-start ${on ? 'border-emerald-800 bg-white' : 'border-stone-200 bg-white hover:border-stone-300'}`}>
                <span className={`text-xs md:text-sm whitespace-nowrap ${on ? 'font-semibold text-emerald-900' : 'text-stone-600'}`}>{label} {t.n} ใบ</span>
                <span className={`${t.total >= 1e7 ? 'text-xs' : 'text-[clamp(12px,3.7vw,15px)]'} md:text-2xl font-bold tabular-nums tracking-tight whitespace-nowrap ${t.n ? cls : 'text-stone-400'}`}>{fmtMoney(t.total)}</span>
                <span className="hidden md:flex flex-wrap gap-x-3 text-xs text-stone-500 tabular-nums"><span>ค่าไฟ {fmtMoney(t.electric)}</span><span>ค่าน้ำ {fmtMoney(t.water)}</span></span>
              </button>
            );
          })}
        </div>

        {view.months.map((g, i) => (
          <MonthSection key={g.key} group={g} open={isOpen(g, i)} onToggle={() => setToggled((t) => ({ ...t, [g.key]: !isOpen(g, i) }))} today={today} onChanged={onChanged} waiting={g.key === thisMonth ? view.waiting : []} />
        ))}
        {!view.months.length && (
          <div className="bg-white rounded-2xl border border-stone-200 px-5 py-10 text-center text-sm text-stone-600">
            {filter.status === 'unpaid' && <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-green-600" />}
            {filter.status === 'unpaid' ? 'ไม่มีบิลค้างตามที่เช็กไว้ล่าสุด' : 'ไม่มีบิลตามตัวกรองนี้'}
          </div>
        )}
        {view.loose.length > 0 && (
          <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
            <h2 className="px-4 md:px-5 py-3.5 font-semibold text-stone-800">ไฟล์ที่ยังไม่รู้เดือน</h2>
            {view.loose.map(({ meter, file }) => (
              <div key={file.id} className="px-4 md:px-5 py-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div><div className="font-medium text-stone-800">{meter.site}</div><MeterLabel meter={meter} /><div className="text-xs text-stone-500">เข้าเมล {shortDate(bkkDate(file.receivedAt), today)}</div></div>
                <FileButton meter={meter} file={file} label={file.kind === 'receipt' ? 'โหลดใบเสร็จ' : 'โหลดบิล'} />
              </div>
            ))}
          </section>
        )}
        <p className="text-xs text-stone-500">ยอดเป็นบาทและรวมค่าปรับแล้ว · ปุ่มโหลดมีเฉพาะบิลและใบเสร็จที่การไฟฟ้าหรือการประปาส่งเข้าเมล</p>
      </div>
    </div>
  );
}

export { UtilityBillsPage };
