import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Layers, MapPin, Receipt, SlidersHorizontal, X } from 'lucide-react';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { periodLabel } from '../lib/dataForms.js';
import { bkkDate, billKey, billTotal, meterName, shortDate } from '../lib/utilityBills.js';
import { billOverview, thisMonthFilter } from '../lib/utilityOverview.js';
import { utilityBills } from '../lib/utilityBillsDb.js';
import { BillLine, BillPill, KindIcon, PaidButton, shortState } from '../components/UtilityBills.jsx';
import { FileButton } from '../components/UtilityBillFiles.jsx';
import { EmptyState, PageHeader, PageLoading, StackCard, StatusChip } from '../ui/index.jsx';

// ============ หน้า "บิลน้ำไฟ": ทุกที่รวมกัน ทั้งจ่ายแล้วและยังไม่จ่าย ============
// เห็นมิเตอร์ไหนได้ ฐานข้อมูลบังคับ (RLS เดียวกับการ์ดหน้าภาพรวม) — หน้านี้ไม่กรองสิทธิ์เอง

const COLS = [16.5, 15.5, 11, 16.5, 8, 15, 17.5]; // กว้างคงที่ทุกเดือน ให้คอลัมน์ตรงกัน · 4 ช่องแรกรวมราว 59 = ที่ที่แถบเลือกวันจ่ายเริ่มทับ (PaidButton inRow)
const NO_FILTER = { year: 0, month: 0, site: '', status: 'all' };
const TILES = [['all', 'ทั้งหมด', Layers, 'text-stone-700'], ['unpaid', 'ค้างจ่าย', AlertTriangle, 'text-rose-700'], ['paid', 'จ่ายแล้ว', Check, 'text-green-800']];
const pillState = (row) => row.state || { code: 'none', text: row.waiting ? 'บิลยังไม่มา' : 'มีแต่ไฟล์ ไม่มียอด' };

const Usual = ({ row }) => (row.usual ? <span className="text-xs text-stone-600">{row.usual.text}{row.usual.late > 0 && <span className="text-orange-800 font-medium whitespace-nowrap"> เลยมา {row.usual.late} วัน</span>}</span> : null);

function MeterLabel({ meter }) {
  return <span className="flex items-center gap-2.5 text-stone-800"><KindIcon kind={meter.kind} />{meterName(meter)}</span>;
}
const Amount = ({ bill }) => <span className="font-semibold tabular-nums whitespace-nowrap text-stone-900">{!bill ? '' : bill.amount == null ? 'ไม่ทราบยอด' : fmtMoney(billTotal(bill))}</span>;
const LateFee = ({ bill }) => (Number(bill?.lateFee) > 0 ? <div className="text-xs text-stone-500 tabular-nums whitespace-nowrap">รวมค่าปรับ {fmtMoney(bill.lateFee)}</div> : null);
const FileButtons = ({ row, short }) => [['โหลดบิล', row.files.bill], ['โหลดใบเสร็จ', row.files.receipt]]
  .flatMap(([label, fs]) => fs.map((f, i) => <FileButton key={f.id} meter={row.meter} file={f} short={short} label={i ? `${label} ${i + 1}` : label} />));

const SiteHeading = ({ site, total }) => (
  <h3 className="px-4 py-2 bg-stone-50 flex items-center gap-2 text-sm font-semibold text-stone-800">
    <MapPin className="w-4 h-4 shrink-0 text-stone-600" aria-hidden="true" /><span className="flex-1">{site}</span>
    {total != null && <span className="font-normal text-stone-600 tabular-nums whitespace-nowrap">{fmtMoney(total)}</span>}
  </h3>
);

function MonthSection({ group, open, onToggle, today, onChanged }) {
  const paidBtn = (row, inRow) => row.bill && <PaidButton inRow={inRow} meterId={row.meter.id} year={group.year} month={group.month} bill={row.bill} onChanged={onChanged} />;
  const rowKey = (row) => row.meter.id;
  const over = group.sites.reduce((n, x) => n + x.rows.filter((r) => r.state?.code === 'over').length, 0);
  return (
    <section className="bg-white rounded-2xl border border-stone-300 overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full min-h-[68px] px-4 md:px-5 py-2.5 flex items-center gap-3 text-left hover:bg-stone-50">
        <span className="flex-1 min-w-0">
          <span className="block text-lg font-semibold leading-snug text-stone-800">{MONTH_NAMES[group.month - 1]} {group.year + 543}</span>
          <span className="flex flex-wrap gap-1.5 mt-0.5">
            {over > 0 && <StatusChip tone="now" label="ใบ เลยกำหนด">{over}</StatusChip>}
            {group.unpaid.n - over > 0 && <StatusChip tone="soon" label="ใบ ยังไม่จ่าย">{group.unpaid.n - over}</StatusChip>}
            {group.sum.n - group.unpaid.n > 0 && <StatusChip tone="done" label="ใบ จ่ายแล้ว">{group.sum.n - group.unpaid.n}</StatusChip>}
            {group.waiting > 0 && <StatusChip label="ใบ ยังไม่มา">{group.waiting}</StatusChip>}
          </span>
        </span>
        <span className="text-lg font-bold tabular-nums whitespace-nowrap text-stone-900">{group.sum.n > 0 && fmtMoney(group.sum.total)}</span>
        <ChevronDown aria-hidden="true" className={`w-6 h-6 shrink-0 text-stone-500 transition-transform ${open ? 'rotate-180' : ''}`} />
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
                {['สถานะ', 'กำหนด', 'โหลดไฟล์'].map((h) => <th key={h} className="font-medium px-2 py-2">{h}</th>)}
                <th className="pl-2 pr-5 py-2"><span className="sr-only">เปลี่ยนสถานะ</span></th>
              </tr>
            </thead>
            {group.sites.map((s) => (
              <tbody key={s.site} className="border-t border-stone-200">
                {s.rows.map((row, i) => (
                  <tr key={rowKey(row)} className={`relative ${i ? 'border-t border-stone-100' : ''}`}>
                    {i === 0 && (
                      <th scope="rowgroup" rowSpan={s.rows.length} className="align-top text-left font-semibold text-stone-800 pl-5 pr-2 py-3">
                        {s.site}{s.rows.length > 1 && s.sum.n > 0 && <div className="font-normal text-xs text-stone-500 tabular-nums mt-0.5">รวม {fmtMoney(s.sum.total)}</div>}
                      </th>
                    )}
                    <td className="px-2 py-2"><MeterLabel meter={row.meter} /></td>
                    <td className="px-2 pr-4 py-2 text-right"><Amount bill={row.bill} /><LateFee bill={row.bill} /></td>
                    <td className="px-2 py-2"><BillPill state={pillState(row)} text={row.bill ? shortState(row.state, row.bill, today) : ''} title={[row.state?.text, row.state?.age].filter(Boolean).join(' · ')} /></td>
                    {row.waiting ? <td colSpan={3} className="px-2 pr-5 py-2 h-14"><Usual row={row} /></td> : <>
                    <td className="px-2 py-2 whitespace-nowrap text-stone-700">{row.bill?.dueDate ? shortDate(row.bill.dueDate, today) : row.bill && <span className="text-stone-400">ไม่ทราบ</span>}</td>
                    <td className="px-2 py-2"><div className="flex flex-wrap gap-1.5"><FileButtons row={row} short /></div></td>
                    <td className="pl-2 pr-5 py-2"><div className="flex items-center justify-end min-h-[44px]">{paidBtn(row, true)}</div></td></>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {/* มือถือและจอแคบ: แถวไอคอน กดแล้วกางวันที่ ปุ่มจ่าย และไฟล์ */}
          <div className="xl:hidden">
            {group.sites.map((s) => (
              <div key={s.site} className="border-t border-stone-300">
                <SiteHeading site={s.site} total={s.rows.length > 1 && s.sum.n > 0 ? s.sum.total : null} />
                {s.rows.map((row) => (
                  <BillLine key={rowKey(row)} meter={row.meter} state={pillState(row)} text={row.bill ? '' : row.waiting ? 'ยังไม่มา' : 'มีแต่ไฟล์'} bill={row.bill} today={today} files={row.files} note={<Usual row={row} />} onChanged={onChanged} />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// บิลค้างของเดือนก่อน ๆ ที่ตัวกรองเดือนบังไว้ · พับอยู่ก็เห็นจำนวนและยอด
function OlderUnpaid({ older, today, onChanged }) {
  const [open, setOpen] = useState(false);
  if (!older.groups.length) return null;
  const { n, total, over } = older;
  const chips = n ? <>
    {over > 0 && <StatusChip tone="now" label="ใบ เลยกำหนด">{over}</StatusChip>}
    {n - over > 0 && <StatusChip tone="soon" label="ใบ ยังไม่จ่าย">{n - over}</StatusChip>}
  </> : <StatusChip tone="done">จ่ายครบ</StatusChip>;
  return (
    <StackCard icon={Receipt} tone={over ? 'now' : n ? 'soon' : 'done'} title="ค้างเดือนก่อน" chips={chips} value={n ? fmtMoney(total) : null} open={open} onToggle={() => setOpen((v) => !v)}>
      {older.groups.map((s, i) => (
        <div key={s.key} className={i ? 'border-t border-stone-300' : ''}>
          <SiteHeading site={`${s.site} · ${periodLabel(s)}`} total={s.rows.length > 1 && s.sum.n > 0 ? s.sum.total : null} />
          {s.rows.map((row) => <BillLine key={billKey(row.bill)} meter={row.meter} state={row.state} text={shortState(row.state, row.bill, today)} bill={row.bill} today={today} files={row.files} onChanged={onChanged} />)}
        </div>
      ))}
    </StackCard>
  );
}

function UtilityBillsPage() {
  const [data, setData] = useState(undefined); // undefined = กำลังโหลด · null = อ่านไม่ได้
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState(() => ({ ...NO_FILTER, ...thisMonthFilter() })); // เปิดมาที่เดือนปัจจุบัน · "ล้างตัวกรอง" = ดูทุกเดือน
  const [keep, setKeep] = useState(() => new Set());
  const [toggled, setToggled] = useState({}); // 'ปี-เดือน' → กาง/พับที่ผู้ใช้กดเอง
  const [showFilter, setShowFilter] = useState(false); // มือถือ: กาง/พับตัวกรอง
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
  const header = <PageHeader title="บิลน้ำไฟ" hint="ทุกที่ ทั้งจ่ายแล้วและยังไม่จ่าย" />;
  if (data === undefined) return <PageLoading />;
  if (!data) return <div className="h-full overflow-auto">{header}<EmptyState icon={Receipt} title="อ่านข้อมูลบิลไม่ได้" action={<button type="button" onClick={() => { setData(undefined); setReload((n) => n + 1); }} className="min-h-[44px] px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium">ลองใหม่</button>} /></div>;
  if (!data.meters.length) return <div className="h-full overflow-auto">{header}<EmptyState icon={Receipt} title="ยังไม่มีบิลที่คุณดูแล" /></div>;

  const isOpen = (g, i) => toggled[g.key] ?? (i === 0 || g.unpaid.n > 0); // กางเดือนล่าสุดและเดือนที่ยังมีบิลค้าง
  const filtered = !!(filter.year || filter.month || filter.site);
  const filterText = [filter.site || 'ทุกที่', filter.month ? MONTH_NAMES[filter.month - 1] : 'ทุกเดือน', filter.year ? filter.year + 543 : ''].filter(Boolean).join(' · ');
  const hasOlder = view.older.groups.length > 0;
  const periodText = [filter.month && MONTH_NAMES[filter.month - 1], filter.year && `${filter.month ? '' : 'ปี '}${filter.year + 543}`].filter(Boolean).join(' ');
  const sel = 'min-h-[44px] w-full px-3 border border-stone-300 rounded-lg bg-white text-sm text-stone-800';
  return (
    <div className="h-full overflow-auto bg-stone-100">
      {header}
      <div className="p-3 md:p-6 max-w-6xl space-y-3 md:space-y-4">
        <OlderUnpaid older={view.older} today={today} onChanged={onChanged} />
        {/* ตัวกรอง: พับอยู่เป็นปุ่มเดียวบอกว่าดูอะไรอยู่ · จอคอมโชว์ตลอด */}
        <button type="button" onClick={() => setShowFilter((v) => !v)} aria-expanded={showFilter} className="lg:hidden w-full min-h-[48px] px-4 rounded-xl border border-stone-300 bg-white flex items-center gap-3 text-left text-stone-800">
          <SlidersHorizontal className="w-5 h-5 shrink-0" aria-hidden="true" /><span className="flex-1 min-w-0 truncate font-medium">{filterText}</span>
          <ChevronDown aria-hidden="true" className={`w-5 h-5 shrink-0 text-stone-500 transition-transform ${showFilter ? 'rotate-180' : ''}`} />
        </button>
        <div className={`${showFilter ? 'grid' : 'hidden'} grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2`}>
          <select aria-label="สถานที่" value={filter.site} onChange={(e) => change({ site: e.target.value })} className={`${sel} col-span-2 lg:w-64`}>
            <option value="">ทุกสถานที่</option>{view.sites.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="เดือน" value={filter.month} onChange={(e) => change({ month: Number(e.target.value) })} className={`${sel} lg:w-40`}>
            <option value={0}>ทุกเดือน</option>{MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
          <select aria-label="ปี" value={filter.year} onChange={(e) => change({ year: Number(e.target.value) })} className={`${sel} lg:w-32`}>
            <option value={0}>ทุกปี</option>{view.years.map((y) => <option key={y} value={y}>{y + 543}</option>)}
          </select>
          {filtered && <button type="button" onClick={() => change(NO_FILTER)} className="min-h-[44px] col-span-2 px-3 rounded-lg text-sm font-medium text-stone-700 hover:bg-stone-100 inline-flex items-center justify-center gap-1.5"><X className="w-4 h-4" />ล้างตัวกรอง</button>}
        </div>

        {/* มีการ์ดค้างเดือนก่อนอยู่ข้างบน → บอกว่า 3 ช่องนี้นับเฉพาะช่วงที่เลือก */}
        {hasOlder && <h2 className="px-1 pt-1 text-sm font-semibold text-stone-700">เฉพาะ {periodText}</h2>}
        {/* สถานะ: กดเพื่อเลือก · ไอคอน + จำนวนใบ + ยอด */}
        <div role="group" aria-label="เลือกสถานะ" className="grid grid-cols-3 gap-2 md:gap-3">
          {TILES.map(([id, label, Icon, cls]) => {
            const t = view.totals[id];
            const on = filter.status === id;
            return (
              <button key={id} type="button" aria-pressed={on} onClick={() => change({ status: id })}
                className={`rounded-2xl border-2 min-h-[92px] px-1 md:px-5 py-2 flex flex-col items-center justify-center min-w-0 bg-white ${on ? 'border-emerald-800' : 'border-stone-200 hover:border-stone-300'}`}>
                <span className={`flex items-center gap-1.5 text-2xl font-bold tabular-nums ${t.n ? cls : 'text-stone-400'}`}><Icon className="w-6 h-6" strokeWidth={2.5} aria-hidden="true" />{t.n}</span>
                <span className={`text-sm whitespace-nowrap ${on ? 'font-semibold text-emerald-900' : 'text-stone-700'}`}>{label}</span>
                <span className="text-xs tabular-nums whitespace-nowrap text-stone-600">{fmtMoney(t.total)}</span>
                <span className="hidden lg:flex flex-wrap justify-center gap-x-3 text-xs text-stone-500 tabular-nums"><span>ค่าไฟ {fmtMoney(t.electric)}</span><span>ค่าน้ำ {fmtMoney(t.water)}</span></span>
              </button>
            );
          })}
        </div>

        {view.months.map((g, i) => (
          <MonthSection key={g.key} group={g} open={isOpen(g, i)} onToggle={() => setToggled((t) => ({ ...t, [g.key]: !isOpen(g, i) }))} today={today} onChanged={onChanged} />
        ))}
        {!view.months.length && (
          <div className="bg-white rounded-2xl border border-stone-200 px-5 py-10 text-center text-sm text-stone-600">
            {filter.status === 'unpaid' && <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-green-600" />}
            {filter.status === 'unpaid' ? `ไม่มีบิลค้าง${hasOlder ? `ของ ${periodText}` : ''}` : 'ไม่มีบิลตามตัวกรองนี้'}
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
        <p className="hidden lg:block text-xs text-stone-500">ยอดเป็นบาทและรวมค่าปรับแล้ว · ปุ่มโหลดมีเฉพาะบิลและใบเสร็จที่การไฟฟ้าหรือการประปาส่งเข้าเมล</p>
      </div>
    </div>
  );
}

export { UtilityBillsPage };
