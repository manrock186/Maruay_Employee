import React, { useState } from 'react';
import { AlertTriangle, Droplets, Phone, Plus, Tag, Trash2, Wifi, Zap } from 'lucide-react';
import { fmtMoney } from '../lib/payroll.js';
import { useIsMobile } from '../lib/hooks.js';
import { StackCard, StatusChip } from '../ui/index.jsx';
import { isDynamicTable, isLedgerTable, rowGroups, resolvePlaceholder, MONTH_TH, tableShapeMismatch, tableRows, tableColumnTotals, isBlank, changeVsPrev, CHANGE_WARN_PCT } from '../lib/dataForms.js';

// ============ ช่องกรอกของแบบฟอร์มข้อมูล (ใช้ร่วมกันหน้า "ส่งข้อมูล" และหน้าคอม) ============
const inputCls = 'w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-100 disabled:text-stone-500';
const cellCls = 'w-full md:min-w-[7rem] px-2 py-1.5 border border-stone-300 rounded-md text-sm text-right focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-50';
// ค่าของเดือนก่อนไว้ดูเทียบ — จัดรูปเงินเฉพาะช่องตัวเลข (ข้อความอย่างเลขมิเตอร์/เบอร์โทรไม่ใช่เงิน)
const prevHint = (v, type) => (isBlank(v) ? '' : `เดือนก่อน ${type === 'number' ? fmtMoney(v) : String(v)}`);

// ข้อความเตือนใต้ช่องเมื่อยอดต่างจากเดือนก่อนเกิน CHANGE_WARN_PCT% (ไม่บล็อก — ตอนกด "ส่ง" จะถามยืนยันอีกที)
const warnCls = '!border-orange-500 !bg-orange-50 ring-1 ring-orange-400';
function ChangeWarn({ w, compact }) {
  if (!w) return null;
  return (
    <p className={`flex items-center gap-1 text-orange-800 ${compact ? 'text-2xs mt-0.5 justify-end leading-tight' : 'text-xs mt-1'}`}>
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />{w.pct > 0 ? 'มากกว่า' : 'น้อยกว่า'}เดือนก่อน {Math.abs(w.pct)}%{compact ? '' : ` (${fmtMoney(w.prev)})`}
    </p>
  );
}

// ---- สีประจำกลุ่ม (ค่าไฟ / ค่าน้ำ / อินเทอร์เน็ต / โทรศัพท์ …) ให้ดูแยกกันชัด ----
// ใช้สีที่ไม่ผูกกับธีม (emerald/amber ถูก map เป็นสีธีม) · class ต้องเขียนเต็มให้ Tailwind เห็น
const TONES = {
  yellow: { head: 'bg-yellow-200 text-yellow-900', sub: 'bg-yellow-50 text-yellow-900', cell: 'bg-yellow-50/60', cellActive: 'bg-yellow-100', foot: 'bg-yellow-100 text-yellow-900', edge: 'border-l-2 border-l-yellow-400', chip: 'text-yellow-800 bg-yellow-100', dot: 'bg-yellow-400' },
  sky:    { head: 'bg-sky-200 text-sky-900',       sub: 'bg-sky-50 text-sky-900',       cell: 'bg-sky-50/60',    cellActive: 'bg-sky-100',    foot: 'bg-sky-100 text-sky-900',       edge: 'border-l-2 border-l-sky-400',    chip: 'text-sky-800 bg-sky-100',       dot: 'bg-sky-400' },
  violet: { head: 'bg-violet-200 text-violet-900', sub: 'bg-violet-50 text-violet-900', cell: 'bg-violet-50/60', cellActive: 'bg-violet-100', foot: 'bg-violet-100 text-violet-900', edge: 'border-l-2 border-l-violet-400', chip: 'text-violet-800 bg-violet-100', dot: 'bg-violet-400' },
  rose:   { head: 'bg-rose-200 text-rose-900',     sub: 'bg-rose-50 text-rose-900',     cell: 'bg-rose-50/60',   cellActive: 'bg-rose-100',   foot: 'bg-rose-100 text-rose-900',     edge: 'border-l-2 border-l-rose-400',   chip: 'text-rose-800 bg-rose-100',     dot: 'bg-rose-400' },
  lime:   { head: 'bg-lime-200 text-lime-900',     sub: 'bg-lime-50 text-lime-900',     cell: 'bg-lime-50/60',   cellActive: 'bg-lime-100',   foot: 'bg-lime-100 text-lime-900',     edge: 'border-l-2 border-l-lime-400',   chip: 'text-lime-800 bg-lime-100',     dot: 'bg-lime-400' },
  orange: { head: 'bg-orange-200 text-orange-900', sub: 'bg-orange-50 text-orange-900', cell: 'bg-orange-50/60', cellActive: 'bg-orange-100', foot: 'bg-orange-100 text-orange-900', edge: 'border-l-2 border-l-orange-400', chip: 'text-orange-800 bg-orange-100', dot: 'bg-orange-400' },
  teal:   { head: 'bg-teal-200 text-teal-900',     sub: 'bg-teal-50 text-teal-900',     cell: 'bg-teal-50/60',   cellActive: 'bg-teal-100',   foot: 'bg-teal-100 text-teal-900',     edge: 'border-l-2 border-l-teal-400',   chip: 'text-teal-800 bg-teal-100',     dot: 'bg-teal-400' },
};
const TONE_ORDER = ['yellow', 'sky', 'violet', 'rose', 'lime', 'orange', 'teal'];
const NEUTRAL_TONE = { head: 'bg-stone-100 text-stone-700', sub: 'bg-stone-50 text-stone-700', cell: '', cellActive: 'bg-amber-50', foot: 'bg-stone-50 text-stone-700', edge: 'border-l border-l-stone-200', chip: 'text-stone-700 bg-stone-100', dot: 'bg-stone-300' };
// ชื่อกลุ่มที่รู้จักได้สีตายตัว (ไฟ = เหลือง, น้ำ = ฟ้า, เน็ต = ม่วง, โทร = ชมพู) · ชื่ออื่นไล่สีตามลำดับที่พบ
function groupTone(name, index = 0) {
  const n = String(name || '');
  if (!n) return NEUTRAL_TONE;
  if (/ไฟ|elec/i.test(n)) return TONES.yellow;
  if (/น้ำ|water/i.test(n)) return TONES.sky;
  if (/เน็ต|เน็ท|internet|wifi/i.test(n)) return TONES.violet;
  if (/โทร|phone/i.test(n)) return TONES.rose;
  return TONES[TONE_ORDER[(index + 4) % TONE_ORDER.length]];
}

// ไอคอนและสีของการ์ดกลุ่ม (ไฟ = เหลือง น้ำ = ฟ้า เหมือนหน้าบิล)
function GroupIcon({ name }) {
  const n = String(name || '');
  const [Icon, cls] = /ไฟ|elec/i.test(n) ? [Zap, 'bg-yellow-100 text-yellow-700'] : /น้ำ|water/i.test(n) ? [Droplets, 'bg-sky-100 text-sky-700'] : /เน็ต|เน็ท|internet|wifi/i.test(n) ? [Wifi, 'bg-stone-100 text-stone-700'] : /โทร|phone/i.test(n) ? [Phone, 'bg-stone-100 text-stone-700'] : [Tag, 'bg-stone-100 text-stone-700'];
  return <span aria-hidden="true" className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${cls}`}><Icon className="w-6 h-6" /></span>;
}

// period = { year, month } ของงวดที่กำลังกรอก · ledgerView: 'year' (ตารางทั้งปีแบบ Excel) | 'month' (รายการเป็นแถว)
// cellExtra(rowKey, month, value) = ของที่โชว์ใต้ช่องยอดเงิน (เช่น ป้ายสถานะจ่ายบิล) ไม่เกี่ยวกับค่าที่กรอก
// yearAnswers/yearStatus = ค่าของเดือนอื่นในปีเดียวกัน (สำหรับ ledger) { [month]: tableValue } / { [month]: 'submitted'|'draft' }
function FieldInput({ field, value, onChange, prevValue, disabled, period, ledgerView = 'month', yearAnswers, yearStatus, onPickMonth, onChangeMonth, cellExtra }) {
  const id = `df_${field.key}`;
  const label = (
    <label htmlFor={id} className="block text-sm font-medium text-stone-700 mb-1">
      {field.label || field.key}{field.required && <span className="text-red-500"> *</span>}
      {field.unit && <span className="text-xs font-normal text-stone-400"> ({field.unit})</span>}
    </label>
  );
  const ph = field.type !== 'table' ? prevHint(prevValue, field.type) : '';
  const hint = (field.hint || ph) ? (
    <p className="text-xs text-stone-400 mt-1">{field.hint}{field.hint && ph ? ' · ' : ''}{ph}</p>
  ) : null;

  if (field.type === 'table') {
    const ledger = isLedgerTable(field) && ledgerView === 'year' && period;
    return (
      <div>
        {label}
        {ledger
          ? <LedgerYearTable field={field} year={period.year} month={period.month} value={value} onChange={onChange} onChangeMonth={onChangeMonth} yearAnswers={yearAnswers} yearStatus={yearStatus} disabled={disabled} onPickMonth={onPickMonth} cellExtra={cellExtra} />
          : <TableInput field={field} value={value} onChange={onChange} prevValue={prevValue} disabled={disabled} period={period} cellExtra={cellExtra} />}
        {field.hint && <p className="text-xs text-stone-400 mt-1">{field.hint}</p>}
      </div>
    );
  }
  if (field.type === 'textarea') {
    return <div>{label}<textarea id={id} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${inputCls} resize-y`} />{hint}</div>;
  }
  if (field.type === 'number') {
    const w = changeVsPrev(value, prevValue);
    return <div>{label}<MoneyInput id={id} value={value} onChange={onChange} disabled={disabled} placeholder={isBlank(prevValue) ? '0' : fmtComma(prevValue)} className={`${inputCls} text-right tabular-nums ${w ? warnCls : ''}`} /><ChangeWarn w={w} />{hint}</div>;
  }
  if (field.type === 'date') {
    return <div>{label}<input id={id} type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={inputCls} />{hint}</div>;
  }
  return <div>{label}<input id={id} type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={isBlank(prevValue) ? '' : String(prevValue)} className={inputCls} />{hint}</div>;
}

// ช่องตัวเลขแบบมีลูกน้ำ: ตอนไม่ได้แก้โชว์ "83,877.67" · คลิกเข้าไปพิมพ์เป็นเลขล้วน "83877.67" · ค่าที่ส่งออกไม่มีลูกน้ำเสมอ
// (input type=number ใส่ลูกน้ำไม่ได้ จึงใช้ type=text + inputMode=decimal ให้มือถือขึ้นแป้นตัวเลข) · วางเลขที่มีลูกน้ำ/ช่องว่างมาก็รับได้
const cleanNum = (v) => String(v ?? '').replace(/[^0-9.-]/g, '');
const fmtComma = (v) => {
  if (isBlank(v)) return '';
  const n = Number(cleanNum(v));
  if (!Number.isFinite(n)) return String(v);
  const dec = (cleanNum(v).split('.')[1] || '').length;
  return n.toLocaleString('en-US', { minimumFractionDigits: Math.min(dec, 2), maximumFractionDigits: 2 });
};
function MoneyInput({ value, onChange, className, ...rest }) {
  const [focused, setFocused] = useState(false);
  return (
    <input type="text" inputMode="decimal" autoComplete="off" {...rest}
      value={focused ? (value ?? '') : fmtComma(value)}
      onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
      onChange={(e) => onChange(cleanNum(e.target.value))}
      className={className} />
  );
}

// เซลล์กรอกของตาราง (ใช้ทั้งแบบรายการเป็นแถว และแบบทั้งปี)
function CellInput({ col, label, value, onChange, placeholder, title, disabled, compact, warn }) {
  const base = `${compact ? 'w-full min-w-[6.5rem] px-2 py-1 bg-white border border-stone-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:bg-stone-50' : cellCls}${warn ? ` ${warnCls}` : ''}`;
  if (col.type === 'number') return <MoneyInput value={value} onChange={onChange} disabled={disabled} placeholder={placeholder && placeholder !== '0' ? fmtComma(placeholder) : '0'} title={title} aria-label={label} className={`${base} text-right tabular-nums`} />;
  return <input type="text" value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={placeholder || ''} title={title} aria-label={label} className={`${base} text-left`} />;
}

// ตาราง "รายการเป็นแถว": แถวคงที่ (field.rows — มีหัวกลุ่มถ้าตั้ง group) หรือเพิ่มแถวเอง (rows ว่าง → value เป็น array)
function TableInput({ field, value, onChange, prevValue, disabled, period, cellExtra }) {
  const isMobile = useIsMobile(1023);
  const dynamic = isDynamicTable(field);
  const cols = field.columns || [];
  const rows = tableRows(field, value);
  const prevRows = tableRows(field, prevValue);
  const prevCell = (rowKey, colKey) => prevRows.find((r) => r.key === rowKey)?.cells?.[colKey];
  const totals = tableColumnTotals(field, value);
  const hasNumber = cols.some((c) => c.type === 'number');
  const grouped = !dynamic && rowGroups(field).some(Boolean);
  const numCols = cols.filter((c) => c.type === 'number');
  const textCols = cols.filter((c) => c.type !== 'number');
  // แถวนี้กรอกแล้วหรือยัง (มีช่องตัวเลข = ดูที่ตัวเลข)
  const rowFilled = (r) => (numCols.length ? numCols : cols).every((c) => !isBlank(r.cells[c.key]));
  // มือถือ: กลุ่มละการ์ด กางกลุ่มแรกที่ยังกรอกไม่ครบไว้ให้ (คิดครั้งเดียวตอนเปิด ไม่ให้หุบเองตอนกำลังพิมพ์)
  const [openGroups, setOpenGroups] = useState(() => {
    const first = grouped ? rowGroups(field).find((g) => rows.some((r) => (r.group || '') === (g || '') && !rowFilled(r))) : undefined;
    return first === undefined ? {} : { [first || '']: true };
  });
  const [openText, setOpenText] = useState({}); // แถวไหนกางช่องข้อความ (เช่น รอบบิล) อยู่

  const setCell = (rowKey, colKey, v) => {
    if (dynamic) {
      const arr = Array.isArray(value) ? [...value] : [];
      const i = Number(rowKey);
      arr[i] = { ...(arr[i] || {}), [colKey]: v };
      onChange(arr);
    } else {
      const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      onChange({ ...obj, [rowKey]: { ...(obj[rowKey] || {}), [colKey]: v } });
    }
  };
  const addRow = () => onChange([...(Array.isArray(value) ? value : []), {}]);
  const rmRow = (i) => onChange((Array.isArray(value) ? value : []).filter((_, idx) => idx !== i));

  if (!cols.length) return <p className="text-xs text-stone-400">ตารางนี้ยังไม่ได้กำหนดคอลัมน์ — แจ้งเจ้าของระบบ</p>;
  let lastGroup = null;
  // ค่าที่ช่องหนึ่งใช้แสดง (ใช้ทั้งแบบตารางและแบบการ์ดบนมือถือ)
  const cellInfo = (r, c) => {
    const pv = dynamic ? undefined : prevCell(r.key, c.key);
    // ช่องข้อความที่ตั้งค่าจางไว้ (เช่น รอบเดือน = {month}) ใช้ค่าจางนั้น ไม่เอาข้อความเดือนก่อนมาโชว์ให้สับสน
    const ph = c.type === 'number' ? (isBlank(pv) ? '0' : String(pv)) : (c.placeholder ? resolvePlaceholder(c.placeholder, period) : (isBlank(pv) ? '' : String(pv)));
    const w = c.type === 'number' && !dynamic ? changeVsPrev(r.cells[c.key], pv) : null;
    const title = isBlank(pv) ? '' : `เดือนก่อน ${c.type === 'number' ? fmtMoney(pv) : pv}${w ? ` · ต่างกันเกิน ${CHANGE_WARN_PCT}%` : ''}`;
    return { ph, w, title };
  };

  // มือถือ: ชื่อรายการ + ช่องตัวเลขอยู่บรรทัดเดียวกัน · ช่องข้อความพับไว้ (มีค่าแล้ว = กางให้) · ไม่ต้องเลื่อนตารางไปทางขวา
  if (isMobile) {
    const input = (r, i, c, showLabel) => {
      const { ph, w, title } = cellInfo(r, c);
      return (
        <div key={c.key} className="min-w-0">
          {showLabel && <div className="text-xs text-stone-600 mb-0.5">{c.label || c.key}</div>}
          <CellInput col={c} label={`${dynamic ? `แถวที่ ${i + 1}` : r.label} ${c.label || ''}`} value={r.cells[c.key]} onChange={(v) => setCell(r.key, c.key, v)} disabled={disabled} placeholder={ph} warn={!!w} title={title} />
          <ChangeWarn w={w} compact />
          {cellExtra && period && c.type === 'number' && !dynamic && <div className="mt-1 flex justify-end">{cellExtra(r.key, period.month, r.cells[c.key])}</div>}
        </div>
      );
    };
    const row = (r, i) => {
      const oneLine = !dynamic && numCols.length === 1;
      const textOpen = openText[r.key] ?? textCols.some((c) => !isBlank(r.cells[c.key]));
      return (
        <div key={r.key} className="px-4 py-3 border-t border-stone-200 first:border-t-0">
          <div className={oneLine ? 'grid grid-cols-[1fr_9.5rem] items-start gap-3' : 'flex items-center justify-between gap-2 mb-1.5'}>
            <div className={`min-w-0 ${oneLine ? 'pt-1.5' : ''}`}>
              <div className="font-medium leading-snug text-stone-800">{dynamic ? i + 1 : r.label}</div>
              {r.sub && <div className="text-xs text-stone-500">{r.sub}</div>}
              {oneLine && textCols.length > 0 && !textOpen && <button type="button" onClick={() => setOpenText((o) => ({ ...o, [r.key]: true }))} className="min-h-[36px] pr-3 inline-flex items-center gap-1 text-xs font-medium text-emerald-800"><Plus className="w-4 h-4" aria-hidden="true" />{textCols.map((c) => c.label || c.key).join(' ')}</button>}
            </div>
            {oneLine && input(r, i, numCols[0], false)}
            {dynamic && !disabled && <button type="button" onClick={() => rmRow(i)} aria-label={`ลบแถวที่ ${i + 1}`} className="w-11 h-11 -my-2 -mr-2 shrink-0 flex items-center justify-center text-red-700 rounded-lg"><Trash2 className="w-5 h-5" /></button>}
          </div>
          {oneLine ? textOpen && textCols.length > 0 && <div className={`mt-2 grid gap-2 ${textCols.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>{textCols.map((c) => input(r, i, c, true))}</div>
            : <div className={`grid gap-2 ${cols.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>{cols.map((c) => input(r, i, c, true))}</div>}
        </div>
      );
    };
    const sum = hasNumber && (
      <div className="px-4 py-3 border-t border-stone-300 bg-stone-50 space-y-1">
        {numCols.map((c) => <div key={c.key} className="flex items-baseline justify-between gap-3"><span className="text-sm text-stone-600">รวม{numCols.length > 1 ? ` ${c.label}` : ''}</span><b className="text-lg tabular-nums text-stone-900">{fmtMoney(totals[c.key] || 0)}</b></div>)}
      </div>
    );
    const mismatch = tableShapeMismatch(field, value) && <p className="px-4 py-2 text-sm text-yellow-950 bg-yellow-100">ตารางถูกเปลี่ยนหลังกรอก ข้อมูลเดิมแสดงไม่ได้ กรอกใหม่</p>;
    if (grouped) return (
      <div className="space-y-3">
        {mismatch}
        {rowGroups(field).map((g) => {
          const key = g || '';
          const list = rows.filter((r) => (r.group || '') === key);
          const done = list.filter(rowFilled).length;
          const warns = list.reduce((n, r) => n + numCols.filter((c) => cellInfo(r, c).w).length, 0);
          return (
            <StackCard key={key || '_'} lead={<GroupIcon name={g} />} title={g || 'อื่น ๆ'} open={!!openGroups[key]} onToggle={() => setOpenGroups((o) => ({ ...o, [key]: !o[key] }))}
              chips={<><StatusChip tone={done === list.length ? 'done' : 'wait'}>{done}/{list.length}</StatusChip>{warns > 0 && <StatusChip tone="soon" icon={AlertTriangle} label="ช่อง ต่างจากเดือนก่อนมาก">{warns}</StatusChip>}</>}>
              {list.map((r) => row(r, rows.indexOf(r)))}
            </StackCard>
          );
        })}
        {sum && <div className="rounded-2xl border border-stone-300 bg-white overflow-hidden">{sum}</div>}
      </div>
    );
    return (
      <div className="rounded-2xl border border-stone-300 bg-white overflow-hidden">
        {mismatch}
        {rows.length === 0 && dynamic && <p className="px-4 py-4 text-sm text-stone-600 text-center">ยังไม่มีแถว</p>}
        {rows.map(row)}
        {dynamic && !disabled && <button type="button" onClick={addRow} className="w-full min-h-[48px] flex items-center justify-center gap-1.5 border-t border-stone-200 text-sm font-medium text-emerald-800"><Plus className="w-5 h-5" />เพิ่มแถว</button>}
        {sum}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      {tableShapeMismatch(field, value) && <p className="text-xs text-amber-700 bg-amber-50 px-3 py-1.5 border-b border-amber-100">รูปแบบตารางถูกเปลี่ยนหลังจากกรอกไว้ — ข้อมูลเดิมของช่องนี้แสดงไม่ได้ กรอกใหม่ตามตารางปัจจุบัน</p>}
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-stone-500 text-xs">
          <tr>
            {!dynamic && <th className="text-left px-3 py-2 whitespace-nowrap">รายการ</th>}
            {cols.map((c) => <th key={c.key} className={`px-2 py-2 whitespace-nowrap ${c.type === 'number' ? 'text-right' : 'text-left'}`}>{c.label || c.key}</th>)}
            {dynamic && !disabled && <th className="w-8" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.length === 0 && dynamic && (
            <tr><td colSpan={cols.length + 1} className="px-3 py-3 text-xs text-stone-400 text-center">ยังไม่มีแถว — กด "เพิ่มแถว"</td></tr>
          )}
          {rows.map((r, i) => {
            const groupHead = grouped && r.group !== lastGroup ? (lastGroup = r.group) : null;
            return (
              <React.Fragment key={r.key}>
                {groupHead != null && <tr><td colSpan={cols.length + 1} className={`px-3 py-1 text-xs font-bold ${groupTone(groupHead, rowGroups(field).indexOf(groupHead)).head}`}>{groupHead || 'อื่นๆ'}</td></tr>}
                <tr>
                  {!dynamic && <td className="px-3 py-1.5 text-stone-700 whitespace-nowrap" title={r.hint || ''}>{r.label}{r.sub && <span className="block text-2xs text-stone-400 font-normal">{r.sub}</span>}</td>}
                  {cols.map((c) => {
                    const { ph, w, title } = cellInfo(r, c);
                    return (
                      <td key={c.key} className="px-1.5 py-1 align-top">
                        <CellInput col={c} value={r.cells[c.key]} onChange={(v) => setCell(r.key, c.key, v)} disabled={disabled} placeholder={ph} warn={!!w} title={title} />
                        <ChangeWarn w={w} compact />
                        {cellExtra && period && c.type === 'number' && !dynamic && <div className="mt-1 text-right">{cellExtra(r.key, period.month, r.cells[c.key])}</div>}
                      </td>
                    );
                  })}
                  {dynamic && !disabled && <td className="px-1"><button type="button" onClick={() => rmRow(i)} className="p-1 text-stone-400 hover:text-red-500 hover:bg-red-50 rounded" title="ลบแถว"><Trash2 className="w-3.5 h-3.5" /></button></td>}
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
        {(hasNumber || (dynamic && !disabled)) && (
          <tfoot className="bg-stone-50 text-xs">
            {hasNumber && (
              <tr>
                {!dynamic && <td className="px-3 py-1.5 font-medium text-stone-600">รวม</td>}
                {cols.map((c, ci) => (
                  <td key={c.key} className={`px-2 py-1.5 font-semibold ${c.type === 'number' ? 'text-right text-emerald-800' : 'text-left text-stone-500'}`}>
                    {c.type === 'number' ? fmtMoney(totals[c.key] || 0) : (dynamic && ci === 0 ? 'รวม' : '')}
                  </td>
                ))}
                {dynamic && !disabled && <td />}
              </tr>
            )}
            {dynamic && !disabled && (
              <tr><td colSpan={cols.length + 1} className="px-2 py-1.5"><button type="button" onClick={addRow} className="flex items-center gap-1 text-xs text-emerald-700 hover:underline"><Plus className="w-3 h-3" />เพิ่มแถว</button></td></tr>
            )}
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ตาราง "ทั้งปี" แบบ Excel ของผู้จัดการ: เดือนเป็นแถว · รายการ (บัญชี) เป็นคอลัมน์ (มีหัวกลุ่ม ค่าไฟ/ค่าน้ำ/…) · แต่ละรายการมีคอลัมน์ย่อยตาม field.columns
// **ทุกเดือนกรอกได้** (บิลมาช้า/เร็ว รอบบิลไม่ตรงเดือน ผู้จัดการหยอดลงเดือนที่บิลมา) — เดือนที่เลือกไฮไลต์ (สถานะ/ปุ่มส่งเป็นของเดือนนั้น)
// เดือนอื่นแก้ผ่าน onChangeMonth(m, value) → หน้าเก็บเป็นร่างของเดือนนั้นแล้วบันทึกพร้อมกัน · กดชื่อเดือนเพื่อย้ายเดือนที่เลือก
function LedgerYearTable({ field, year, month, value, onChange, onChangeMonth, yearAnswers = {}, yearStatus = {}, disabled, onPickMonth, cellExtra }) {
  const cols = field.columns || [];
  const items = field.rows || [];
  const groups = rowGroups(field);
  const asObj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const valueOf = (m) => asObj(m === month ? value : yearAnswers[m]);
  const setCell = (m, rowKey, colKey, v) => {
    const curV = valueOf(m);
    const next = { ...curV, [rowKey]: { ...(curV[rowKey] || {}), [colKey]: v } };
    if (m === month) onChange(next); else onChangeMonth?.(m, next);
  };
  const numCols = cols.filter((c) => c.type === 'number');
  // ยอดรวมทั้งปีต่อรายการ (ใช้ค่าสดที่กำลังพิมพ์)
  const yearTotal = (rowKey, colKey) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].reduce((s, m) => s + (Number(valueOf(m)?.[rowKey]?.[colKey]) || 0), 0);
  if (!cols.length || !items.length) return <p className="text-xs text-stone-400">ตารางนี้ยังไม่ได้กำหนดคอลัมน์/รายการ — แจ้งเจ้าของระบบ</p>;
  const stickyCls = 'sticky left-0 z-10 bg-white';
  const toneOf = (g) => groupTone(g, groups.indexOf(g || ''));
  // คอลัมน์แรกของแต่ละกลุ่ม → เส้นแบ่งหนาสีกลุ่ม · คอลัมน์แรกของแต่ละบัญชี → เส้นบาง
  const firstInGroup = new Set(groups.map((g) => items.find((r) => (r.group || '') === g)?.key));
  const edgeOf = (r, ci) => (ci !== 0 ? '' : firstInGroup.has(r.key) ? toneOf(r.group).edge : 'border-l border-l-stone-200');
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="text-sm border-collapse">
        <thead className="text-xs">
          {groups.some(Boolean) && (
            <tr>
              <th className={`${stickyCls} bg-stone-100 px-3 py-1.5 text-left font-semibold text-stone-800 border-r border-stone-200`}>พ.ศ. {year + 543}</th>
              {groups.map((g) => <th key={g || '_'} colSpan={items.filter((r) => (r.group || '') === g).length * cols.length} className={`px-2 py-1.5 font-bold text-sm ${toneOf(g).head} ${toneOf(g).edge}`}>{g || ''}</th>)}
            </tr>
          )}
          <tr>
            <th className={`${stickyCls} bg-stone-50 px-3 py-1.5 text-left font-medium text-stone-700 border-r border-stone-200`}>{groups.some(Boolean) ? 'รายการ' : `พ.ศ. ${year + 543}`}</th>
            {items.map((r) => (
              <th key={r.key} colSpan={cols.length} title={r.hint || ''} className={`px-2 py-1.5 font-semibold whitespace-nowrap align-top ${toneOf(r.group).sub} ${edgeOf(r, 0)}`}>
                {r.label}{r.sub && <span className="block text-2xs opacity-70 font-normal max-w-[14rem] whitespace-normal">{r.sub}</span>}
              </th>
            ))}
          </tr>
          <tr>
            <th className={`${stickyCls} bg-stone-50 px-3 py-1 text-left font-normal text-stone-500 border-r border-stone-200`}>เดือน</th>
            {items.map((r) => cols.map((c, ci) => <th key={`${r.key}.${c.key}`} className={`px-2 py-1 font-normal whitespace-nowrap ${toneOf(r.group).sub} ${edgeOf(r, ci)} ${c.type === 'number' ? 'text-right' : 'text-left'}`}>{c.label}</th>))}
          </tr>
        </thead>
        <tbody>
          {MONTH_TH.map((mName, i) => {
            const m = i + 1;
            const active = m === month;
            const st = yearStatus[m];
            const v = valueOf(m);
            return (
              <tr key={m} className={`border-t ${active ? 'border-amber-300' : 'border-stone-100'}`}>
                <td className={`${stickyCls} ${active ? 'bg-amber-100' : ''} px-3 py-1 border-r border-stone-200 whitespace-nowrap`}>
                  <button type="button" onClick={() => !active && onPickMonth?.(m)} disabled={active || !onPickMonth} className={`text-left ${active ? 'font-semibold text-amber-900' : 'text-stone-700 hover:underline'}`} title={active ? '' : 'กดเพื่อเลือกเดือนนี้ (ดูสถานะ/ส่งข้อมูลของเดือนนั้น)'}>
                    {mName}{active && <span className="text-2xs font-normal ml-1">← เดือนที่เลือก</span>}
                  </button>
                  {st && <span className={`ml-1.5 text-2xs ${st === 'submitted' ? 'text-emerald-700' : 'text-stone-400'}`}>{st === 'submitted' ? '✓ ส่งแล้ว' : 'ร่าง'}</span>}
                </td>
                {items.map((r) => cols.map((c, ci) => (
                  <td key={`${r.key}.${c.key}`} className={`px-1 py-0.5 align-top ${active ? toneOf(r.group).cellActive : toneOf(r.group).cell} ${edgeOf(r, ci)}`}>
                    <CellInput compact col={c} value={v?.[r.key]?.[c.key]} onChange={(val) => setCell(m, r.key, c.key, val)} disabled={disabled} placeholder={c.type === 'number' ? '0' : resolvePlaceholder(c.placeholder, { year, month: m })} />
                    {cellExtra && c.type === 'number' && <div className="mt-0.5 mb-0.5 text-right leading-none">{cellExtra(r.key, m, v?.[r.key]?.[c.key])}</div>}
                  </td>
                )))}
              </tr>
            );
          })}
        </tbody>
        {numCols.length > 0 && (
          <tfoot className="text-xs border-t border-stone-300">
            <tr>
              <td className={`${stickyCls} bg-stone-100 px-3 py-1.5 font-medium text-stone-700 border-r border-stone-200`}>รวมทั้งปี</td>
              {items.map((r) => cols.map((c, ci) => <td key={`${r.key}.${c.key}`} className={`px-2 py-1.5 font-semibold whitespace-nowrap ${toneOf(r.group).foot} ${edgeOf(r, ci)} ${c.type === 'number' ? 'text-right' : ''}`}>{c.type === 'number' ? fmtMoney(yearTotal(r.key, c.key)) : ''}</td>))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// แสดงคำตอบแบบอ่านอย่างเดียว (ย่อ) — ใช้ในหน้าคอมดูว่าผู้จัดการส่งอะไรมา
function AnswersView({ fields, answers }) {
  const a = answers && typeof answers === 'object' ? answers : {};
  return (
    <div className="space-y-3">
      {(fields || []).map((f) => {
        const v = a[f.key];
        if (f.type === 'table') {
          const cols = f.columns || [];
          const rows = tableRows(f, v);
          const totals = tableColumnTotals(f, v);
          const dynamic = isDynamicTable(f);
          const grouped = !dynamic && rowGroups(f).some(Boolean);
          let lastGroup = null;
          if (!rows.length) return <div key={f.key}><div className="text-xs font-medium text-stone-600">{f.label}</div><div className="text-xs text-stone-400">— ไม่มีข้อมูล —</div></div>;
          return (
            <div key={f.key}>
              <div className="text-xs font-medium text-stone-600 mb-1">{f.label}</div>
              <div className="overflow-x-auto rounded-md border border-stone-200 bg-white">
                <table className="w-full text-xs">
                  <thead className="bg-stone-50 text-stone-500"><tr>{!dynamic && <th className="text-left px-2 py-1">รายการ</th>}{cols.map((c) => <th key={c.key} className={`px-2 py-1 whitespace-nowrap ${c.type === 'number' ? 'text-right' : 'text-left'}`}>{c.label}</th>)}</tr></thead>
                  <tbody className="divide-y divide-stone-100">
                    {rows.map((r) => {
                      const groupHead = grouped && r.group !== lastGroup ? (lastGroup = r.group) : null;
                      return (
                        <React.Fragment key={r.key}>
                          {groupHead != null && <tr><td colSpan={cols.length + 1} className={`px-2 py-0.5 font-bold ${groupTone(groupHead, rowGroups(f).indexOf(groupHead)).head}`}>{groupHead || 'อื่นๆ'}</td></tr>}
                          <tr>{!dynamic && <td className="px-2 py-1 text-stone-700 whitespace-nowrap">{r.label}{r.sub && <span className="text-stone-400"> · {r.sub}</span>}</td>}{cols.map((c) => <td key={c.key} className={`px-2 py-1 ${c.type === 'number' ? 'text-right' : 'text-left'}`}>{c.type === 'number' ? (isBlank(r.cells[c.key]) ? <span className="text-stone-300">—</span> : fmtMoney(r.cells[c.key])) : (r.cells[c.key] ?? '')}</td>)}</tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  {cols.some((c) => c.type === 'number') && (
                    <tfoot className="bg-stone-50"><tr>{!dynamic && <td className="px-2 py-1 font-medium">รวม</td>}{cols.map((c) => <td key={c.key} className={`px-2 py-1 font-semibold ${c.type === 'number' ? 'text-right text-emerald-800' : ''}`}>{c.type === 'number' ? fmtMoney(totals[c.key] || 0) : ''}</td>)}</tr></tfoot>
                  )}
                </table>
              </div>
            </div>
          );
        }
        return (
          <div key={f.key} className="flex items-start justify-between gap-3 text-sm">
            <span className="text-stone-600 shrink-0">{f.label}{f.unit ? ` (${f.unit})` : ''}</span>
            <span className={`text-right whitespace-pre-wrap ${f.type === 'number' ? 'font-medium text-stone-800' : 'text-stone-700'}`}>{isBlank(v) ? <span className="text-stone-300">—</span> : (f.type === 'number' ? fmtMoney(v) : String(v))}</span>
          </div>
        );
      })}
    </div>
  );
}

export { FieldInput, TableInput, LedgerYearTable, AnswersView, groupTone, MoneyInput };
