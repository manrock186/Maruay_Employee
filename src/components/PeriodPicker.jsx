import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MONTH_NAMES } from '../lib/payroll.js';
import { shiftPeriod, samePeriod, currentPeriod, periodOptions } from '../lib/period.js';

// เลือกงวด: ‹ ธันวาคม 2569 › — เดือนกับปีอยู่ในช่องเดียว เลื่อนข้ามปีได้ในปุ่มเดียว
// ปุ่ม "เดือนนี้" ขึ้นเฉพาะตอนที่เปิดเดือนอื่นอยู่ · confirmLeave = ถามก่อนเปลี่ยน (คืน false = ไม่เปลี่ยน)
function PeriodPicker({ year, month, onChange, disabled = false, ahead, confirmLeave }) {
  const value = { year, month };
  const cur = currentPeriod();
  const options = periodOptions(value, ahead);
  const years = [...new Set(options.map((o) => o.year))];
  const go = (p) => { if (samePeriod(p, value) || (confirmLeave && !confirmLeave())) return; onChange(p); };
  const arrow = 'w-11 h-11 shrink-0 flex items-center justify-center bg-white hover:bg-stone-50 disabled:opacity-40 disabled:hover:bg-white text-stone-700';
  const prev = shiftPeriod(value, -1), next = shiftPeriod(value, 1);
  const has = (p) => options.some((o) => samePeriod(o, p));
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div role="group" aria-label="เลือกงวด" className="flex items-stretch min-w-0 rounded-lg border border-stone-300 overflow-hidden bg-white">
        <button type="button" aria-label="เดือนก่อน" title="เดือนก่อน" disabled={disabled || !has(prev)} onClick={() => go(prev)} className={`${arrow} border-r border-stone-300`}><ChevronLeft className="w-5 h-5" /></button>
        <select aria-label="งวดเดือน" value={`${year}-${month}`} disabled={disabled} onChange={(e) => { const [y, m] = e.target.value.split('-').map(Number); go({ year: y, month: m }); }} className="min-w-0 h-11 px-3 bg-white font-semibold text-stone-900 disabled:bg-stone-100">
          {years.map((y) => (
            <optgroup key={y} label={`ปี ${y + 543}`}>
              {options.filter((o) => o.year === y).map((o) => <option key={o.month} value={`${o.year}-${o.month}`}>{MONTH_NAMES[o.month - 1]} {o.year + 543}</option>)}
            </optgroup>
          ))}
        </select>
        <button type="button" aria-label="เดือนถัดไป" title="เดือนถัดไป" disabled={disabled || !has(next)} onClick={() => go(next)} className={`${arrow} border-l border-stone-300`}><ChevronRight className="w-5 h-5" /></button>
      </div>
      {!samePeriod(value, cur) && <button type="button" disabled={disabled} onClick={() => go(cur)} className="h-11 px-3 shrink-0 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-40 text-sm text-stone-700 whitespace-nowrap">เดือนนี้</button>}
    </div>
  );
}

export { PeriodPicker };
