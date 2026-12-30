import React, { useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Clock, HelpCircle, Hourglass } from 'lucide-react';

// ============ ชุดการ์ดซ้อน: ไอคอนนำ + คำสั้น ๆ + สี ============
// สีเดียวกันแปลว่าเรื่องเดียวกันทุกหน้า และมีไอคอนกำกับเสมอ (คนแยกสีไม่ออกก็อ่านได้)
// ใช้สีคงที่ ไม่ผูกกับธีม (emerald/amber เปลี่ยนตามธีมที่ผู้ใช้เลือก)
//   now  แดง   = เลยกำหนด / ต้องทำวันนี้      soon เหลือง = ใกล้ถึงกำหนด
//   done เขียว = เสร็จ / จ่ายแล้ว              check ม่วง = รอเช็ก          wait เทา = รอ / ยังไม่ถึงเวลา
const TONES = {
  now:   { solid: 'bg-rose-700 text-white', icon: AlertTriangle },
  soon:  { solid: 'bg-yellow-400 text-yellow-950', icon: Clock },
  check: { solid: 'bg-violet-700 text-white', icon: HelpCircle },
  done:  { solid: 'bg-green-700 text-white', icon: Check },
  wait:  { solid: 'bg-stone-200 text-stone-800', icon: Hourglass },
};
const TONE_RANK = { now: 0, soon: 1, check: 1, wait: 2, done: 3 };

// กล่องไอคอนนำหน้า
function IconTile({ icon: Icon, tone = 'wait', size = 'md' }) {
  const box = size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-10 h-10 rounded-xl';
  return <span aria-hidden="true" className={`${box} flex items-center justify-center shrink-0 ${TONES[tone].solid}`}><Icon className={size === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} /></span>;
}

// ป้ายสถานะ: ไอคอน + ตัวเลข/คำสั้น · label = คำเต็มสำหรับโปรแกรมอ่านหน้าจอและตอนชี้
function StatusChip({ tone = 'wait', icon, children, label }) {
  const Icon = icon || TONES[tone].icon;
  return (
    <span title={label} className={`inline-flex items-center gap-1 min-h-[26px] px-2 rounded-full text-xs font-semibold leading-none whitespace-nowrap ${TONES[tone].solid}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />{children}{label && <span className="sr-only"> {label}</span>}
    </span>
  );
}

// การ์ดซ้อน: เห็นแค่ไอคอน ชื่อเรื่อง ป้ายสถานะ · กดแล้วกางรายละเอียดลงมา
// ขอบซ้อนด้านล่าง = บอกว่ามีข้างในอีก (หายไปตอนกางอยู่)
function StackCard({ icon, tone = 'wait', title, chips, value, open, onToggle, children, lead }) {
  return (
    <section className="self-start">
      <div className="relative z-[1] bg-white rounded-2xl border border-stone-300 overflow-hidden">
        <h2>
          <button type="button" onClick={onToggle} aria-expanded={!!open} className="w-full min-h-[76px] px-3.5 py-3 flex items-center gap-3.5 text-left active:bg-stone-50">
            {lead || <IconTile icon={icon} tone={tone} size="lg" />}
            <span className="flex-1 min-w-0">
              <span className="block text-lg font-semibold leading-snug text-stone-800">{title}</span>
              {chips && <span className="flex flex-wrap gap-1.5 mt-1">{chips}</span>}
            </span>
            {value != null && <span className="text-lg font-bold tabular-nums whitespace-nowrap text-stone-800">{value}</span>}
            <ChevronDown aria-hidden="true" className={`w-6 h-6 shrink-0 text-stone-500 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h2>
        {open && <div className="border-t border-stone-300">{children}</div>}
      </div>
      {!open && <div aria-hidden="true" className="mx-3 -mt-2 h-3.5 rounded-b-2xl border border-t-0 border-stone-300 bg-stone-100" />}
    </section>
  );
}

// การ์ดซ้อนที่จำกาง/พับเอง (ใช้ในหน้ารายละเอียดและฟอร์ม)
function StackSection({ defaultOpen = false, children, ...props }) {
  const [open, setOpen] = useState(defaultOpen);
  return <StackCard {...props} open={open} onToggle={() => setOpen((o) => !o)}><div className="p-4">{children}</div></StackCard>;
}

// ปุ่มไอคอนใหญ่ คำสั้นใต้ไอคอน (แถวปุ่มลัด) · href = ลิงก์ เช่น tel:
function IconAction({ icon: Icon, label, href, onClick }) {
  const Tag = href ? 'a' : 'button';
  return (
    <Tag {...(href ? { href } : { type: 'button', onClick })} className="flex-1 min-w-[72px] min-h-[68px] rounded-xl border border-stone-300 bg-white hover:bg-stone-50 active:bg-stone-100 flex flex-col items-center justify-center gap-1 text-emerald-800">
      <Icon className="w-6 h-6" aria-hidden="true" /><span className="text-xs font-semibold whitespace-nowrap">{label}</span>
    </Tag>
  );
}

// แถวในการ์ดที่กางแล้ว: ไอคอนหรือรูป + ชื่อ + ป้าย · กดได้ถ้ามี onClick
function StackRow({ icon: Icon, iconClass = 'text-stone-600', lead, title, sub, chip, value, onClick, chevron = true }) {
  const body = (
    <>
      {lead || (Icon && <Icon className={`w-6 h-6 shrink-0 ${iconClass}`} aria-hidden="true" />)}
      <span className="flex-1 min-w-0">
        <span className="block font-medium leading-snug text-stone-800">{title}</span>
        {sub && <span className="block text-xs text-stone-600">{sub}</span>}
      </span>
      {value != null && <span className="font-semibold tabular-nums whitespace-nowrap text-stone-800">{value}</span>}
      {chip}
      {onClick && chevron && <ChevronRight className="w-5 h-5 shrink-0 text-stone-400" aria-hidden="true" />}
    </>
  );
  const cls = 'w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left';
  return onClick ? <button type="button" onClick={onClick} className={`${cls} hover:bg-stone-50 active:bg-stone-100`}>{body}</button> : <div className={cls}>{body}</div>;
}

// ปุ่มท้ายการ์ดที่กาง (ไปหน้าเต็ม)
function StackLink({ icon: Icon, children, onClick }) {
  return (
    <button type="button" onClick={onClick} className="w-full min-h-[52px] px-4 flex items-center justify-center gap-2 border-t border-stone-200 text-sm font-semibold text-emerald-800 hover:bg-stone-50">
      {Icon && <Icon className="w-5 h-5" aria-hidden="true" />}{children}<ChevronRight className="w-5 h-5" aria-hidden="true" />
    </button>
  );
}

// วงแหวนความคืบหน้า: ไอคอนกลางวง + ตัวเลข x/y + คำเดียว · dark = วางบนพื้นเขียวเข้ม
function Ring({ value, total, icon: Icon, label, dark = false, size = 56 }) {
  const known = value != null && total > 0;
  const pct = known ? Math.min(value / total, 1) : 0;
  const r = 24, c = 2 * Math.PI * r;
  const full = known && value >= total;
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 56 56" width={size} height={size} aria-hidden="true">
          <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className={dark ? 'stroke-emerald-800' : 'stroke-stone-200'} />
          {pct > 0 && <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 28 28)" className={full ? (dark ? 'stroke-green-400' : 'stroke-green-700') : (dark ? 'stroke-yellow-400' : 'stroke-yellow-500')} />}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center">{full ? <Check className="w-6 h-6" strokeWidth={3} aria-hidden="true" /> : <Icon className="w-5 h-5" aria-hidden="true" />}</span>
      </span>
      <span className="text-left leading-tight">
        <b className="block text-xl font-bold tabular-nums whitespace-nowrap">{known ? `${value}/${total}` : '…'}</b>
        <span className={`block text-xs whitespace-nowrap ${dark ? 'text-emerald-100' : 'text-stone-600'}`}>{label}</span>
      </span>
    </span>
  );
}

export { TONES, TONE_RANK, IconTile, StatusChip, StackCard, StackSection, IconAction, StackRow, StackLink, Ring };
