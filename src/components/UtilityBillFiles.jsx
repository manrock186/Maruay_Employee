import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { billFileName, meterName } from '../lib/utilityBills.js';
import { utilityBills } from '../lib/utilityBillsDb.js';

// ============ โหลดบิล/ใบเสร็จ (PDF) ค่าน้ำ-ไฟ: ปุ่มใต้บิลแต่ละใบ (ย้อนหลังทุกที่ = หน้า "บิลน้ำไฟ") ============
// มีไฟล์เฉพาะบิลที่เข้าเมลเจ้าของ · สิทธิ์โหลด = สิทธิ์เห็นสถานะบิล (ฐานข้อมูลบังคับ)
// short = ป้ายสั้นในตาราง (หัวคอลัมน์บอกแล้วว่าโหลด)
function FileButton({ meter, file, label, short = false }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); await utilityBills.download(file.path, billFileName(meter, file)); setBusy(false); };
  const Icon = busy ? Loader2 : Download;
  return (
    <button type="button" disabled={busy} onClick={run} aria-label={`${label} ${meter.site} ${meterName(meter)}`}
      className={`min-h-[40px] ${short ? 'px-2 gap-1' : 'px-3 gap-1.5'} rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-sm font-medium text-emerald-900 inline-flex items-center whitespace-nowrap disabled:opacity-50`}>
      <Icon className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />{short ? label.replace('โหลด', '') : label}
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

export { FileButton, BillFiles };
