import React, { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { bkkDate, billArchive, billFileName, billState, billTotal, meterName, shortDate } from '../lib/utilityBills.js';
import { utilityBills } from '../lib/utilityBillsDb.js';
import { Modal } from '../ui/index.jsx';

// ============ โหลดบิล/ใบเสร็จ (PDF) ค่าน้ำ-ไฟ: ปุ่มใต้บิลแต่ละใบ + หน้าต่างย้อนหลัง ============
// มีไฟล์เฉพาะบิลที่เข้าเมลเจ้าของ · สิทธิ์โหลด = สิทธิ์เห็นสถานะบิล (ฐานข้อมูลบังคับ)
function FileButton({ meter, file, label }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); await utilityBills.download(file.path, billFileName(meter, file)); setBusy(false); };
  const Icon = busy ? Loader2 : Download;
  return (
    <button type="button" disabled={busy} onClick={run} aria-label={`${label} ${meter.site} ${meterName(meter)}`}
      className="min-h-[40px] px-3 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-sm font-medium text-emerald-900 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50">
      <Icon className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />{label}
    </button>
  );
}

// files = { bill: [], receipt: [] } · paid = จ่ายแล้ว (ถึงจะบอกว่าไม่มีใบเสร็จ)
function BillFiles({ meter, files, paid = false }) {
  const list = [['โหลดบิล', files.bill], ['โหลดใบเสร็จ', files.receipt]];
  const none = [!files.bill.length && 'บิล', paid && !files.receipt.length && 'ใบเสร็จ'].filter(Boolean);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {list.flatMap(([label, fs]) => fs.map((f, i) => <FileButton key={f.id} meter={meter} file={f} label={i ? `${label} ${i + 1}` : label} />))}
      {none.length > 0 && <span className="text-xs text-stone-500">ไม่มีไฟล์{none.join('และ')}</span>}
    </div>
  );
}

function BillArchive({ onClose }) {
  const today = bkkDate();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [site, setSite] = useState('');
  const [data, setData] = useState(undefined);
  useEffect(() => {
    let off = false;
    setData(undefined);
    utilityBills.listYear(year).then((r) => { if (!off) setData(r); });
    return () => { off = true; };
  }, [year]);
  const sites = useMemo(() => [...new Set((data?.meters || []).filter((m) => m.active !== false).map((m) => m.site))], [data]);
  const cur = sites.includes(site) ? site : sites[0];
  const view = useMemo(() => (data ? billArchive(data.meters, data.bills, data.files, { site: cur, year }) : null), [data, cur, year]);
  const sel = 'min-h-[44px] px-3 border border-stone-300 rounded-lg bg-white text-sm';
  return (
    <Modal wide title="บิลและใบเสร็จย้อนหลัง" onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        <select aria-label="สถานที่" value={cur || ''} onChange={(e) => setSite(e.target.value)} className={`${sel} flex-1 min-w-0`}>{sites.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select aria-label="ปี" value={year} onChange={(e) => setYear(Number(e.target.value))} className={sel}>{[thisYear, thisYear - 1].map((y) => <option key={y} value={y}>{y + 543}</option>)}</select>
      </div>
      <p className="mt-3 text-xs text-stone-500">มีไฟล์เฉพาะบิลและใบเสร็จที่การไฟฟ้าหรือการประปาส่งเข้าเมล</p>
      {data === undefined && <p className="py-8 text-center text-sm text-stone-500">กำลังโหลด…</p>}
      {data === null && <p className="py-8 text-center text-sm text-rose-700">อ่านข้อมูลไม่ได้ ลองปิดแล้วเปิดใหม่</p>}
      {view && !view.months.length && !view.loose.length && <p className="py-8 text-center text-sm text-stone-500">ไม่มีบิลของปี {year + 543}</p>}
      {view && view.loose.length > 0 && (
        <section className="mt-4">
          <h3 className="font-semibold text-stone-800">ไฟล์ที่ยังไม่รู้เดือน</h3>
          {view.loose.map(({ meter, file }) => (
            <div key={file.id} className="py-3 border-b border-stone-100 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm"><span className="font-medium text-stone-800">{meterName(meter)}</span><div className="text-xs text-stone-500">เข้าเมล {shortDate(bkkDate(file.receivedAt), today)}</div></div>
              <FileButton meter={meter} file={file} label={file.kind === 'receipt' ? 'โหลดใบเสร็จ' : 'โหลดบิล'} />
            </div>
          ))}
        </section>
      )}
      {view && view.months.map(({ month, rows }) => (
        <section key={month} className="mt-4">
          <h3 className="font-semibold text-stone-800">{MONTH_NAMES[month - 1]} {year + 543}</h3>
          {rows.map(({ meter, bill, files }) => (
            <div key={meter.id} className="py-3 border-b border-stone-100 sm:flex sm:items-center sm:justify-between sm:gap-4">
              <div className="text-sm min-w-0">
                <div className="flex justify-between sm:justify-start gap-3"><span className="font-medium text-stone-800">{meterName(meter)}</span>{bill?.amount != null && <span className="tabular-nums whitespace-nowrap">{fmtMoney(billTotal(bill))} บาท</span>}</div>
                {bill && <div className="text-xs text-stone-500">{billState(bill, today).text}</div>}
              </div>
              <BillFiles meter={meter} files={files} paid={bill?.status === 'paid'} />
            </div>
          ))}
        </section>
      ))}
    </Modal>
  );
}

export { BillFiles, BillArchive };
