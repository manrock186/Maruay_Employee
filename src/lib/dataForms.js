// ============ แบบฟอร์มข้อมูลประจำเดือน (data_forms / data_form_submissions) ============
// เจ้าของสร้างฟอร์ม + มอบหมายผู้ใช้ให้กรอกทุกเดือน (เช่น ผู้จัดการส่งค่าน้ำไฟ / ผู้เช่าเข้าออก)
// ค่าที่กรอกเก็บเป็น answers: { [field.key]: value }
//   number/text/date/textarea → ค่าเดี่ยว (string/number)
//   table แบบแถวคงที่ (rows มี)   → { [row.key]: { [col.key]: value } }
//   table แบบเพิ่มแถวเอง (rows ว่าง) → [ { [col.key]: value }, ... ]
// phase 1 คีย์มือ (source = manual) · phase 2 ดึงจากแอพ maruay-property (source = maruay-property) — โครง answers เหมือนกัน

const FIELD_TYPES = [
  { value: 'number', label: 'ตัวเลข' },
  { value: 'text', label: 'ข้อความสั้น' },
  { value: 'textarea', label: 'ข้อความยาว' },
  { value: 'date', label: 'วันที่' },
  { value: 'table', label: 'ตาราง' },
];
const COLUMN_TYPES = [
  { value: 'number', label: 'ตัวเลข' },
  { value: 'text', label: 'ข้อความ' },
];
const SOURCES = [
  { value: 'manual', label: 'กรอกเอง (phase 1)' },
  { value: 'maruay-property', label: 'ดึงจากแอพ maruay-property (phase 2 — ยังไม่เปิดใช้)' },
];

// คีย์ของช่อง/คอลัมน์/แถว — ต้องคงที่หลังสร้าง ไม่งั้นข้อมูลเดือนเก่าจะหาค่าไม่เจอ
const newKey = (prefix = 'f') => `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isBlank = (v) => v == null || v === '' || (typeof v === 'string' && !v.trim());

// ทำให้นิยามช่องอยู่ในรูปที่ UI ใช้ได้เสมอ (จาก DB อาจเป็น null / ขาด columns)
// ช่องที่ไม่มี key (เช่น seed ด้วย SQL / นำเข้าจาก maruay-property) ใช้ key ตามตำแหน่ง — ต้องคงที่ทุกครั้งที่เรียก ไม่ใช่สุ่มใหม่ ไม่งั้นคำตอบเก่าจะหาไม่เจอ
// ตาราง: layout 'list' (รายการเป็นแถว) หรือ 'ledger' (แบบ Excel ของผู้จัดการ: เดือนเป็นแถว รายการเป็นคอลัมน์ เห็นทั้งปี แก้ได้เฉพาะเดือนที่เลือก)
//   rows[].group = หัวข้อกลุ่ม (ค่าไฟ/ค่าน้ำ…) · rows[].sub = คำอธิบายใต้ชื่อ (สถานที่) · rows[].hint = ที่อยู่/หมายเหตุ
//   columns[].placeholder = ข้อความจางในช่อง text — ใช้ {month}/{year} ได้ (รอบเดือน)
//   summaryRows = หน้าคอมโชว์ตัวเลข "รายแถว + รายกลุ่ม" ด้วย ไม่ใช่แค่ผลรวมคอลัมน์
function normalizeField(f, i = 0) {
  const type = FIELD_TYPES.some((t) => t.value === f?.type) ? f.type : 'text';
  const out = { key: f?.key || `f${i}`, label: f?.label || '', type, unit: f?.unit || '', hint: f?.hint || '', required: !!f?.required };
  if (type === 'table') {
    out.columns = (Array.isArray(f?.columns) ? f.columns : []).map((c, ci) => ({ key: c?.key || `c${ci}`, label: c?.label || '', type: c?.type === 'text' ? 'text' : 'number', placeholder: c?.placeholder || '' }));
    out.rows = (Array.isArray(f?.rows) ? f.rows : []).map((r, ri) => ({ key: r?.key || `r${ri}`, label: r?.label || '', sub: r?.sub || '', group: r?.group || '', hint: r?.hint || '' }));
    out.layout = f?.layout === 'ledger' && out.rows.length ? 'ledger' : 'list';
    out.summaryRows = !!f?.summaryRows;
  }
  return out;
}
const normalizeFields = (fields) => (Array.isArray(fields) ? fields : []).map((f, i) => normalizeField(f, i));
// ค่าของตารางเป็นคนละรูปกับนิยามปัจจุบัน (เช่น เปลี่ยนตารางจากแถวคงที่ ↔ เพิ่มแถวเองหลังมีคนกรอกไปแล้ว)
const tableShapeMismatch = (field, value) => value != null && typeof value === 'object' && (Array.isArray(value) !== isDynamicTable(field)) && (Array.isArray(value) ? value.length > 0 : Object.keys(value).length > 0);
const isDynamicTable = (field) => field.type === 'table' && !(field.rows || []).length;
const isLedgerTable = (field) => field.type === 'table' && field.layout === 'ledger' && (field.rows || []).length > 0;
// กลุ่มของแถว เรียงตามที่พบครั้งแรก ('' = ไม่มีกลุ่ม)
const rowGroups = (field) => [...new Set((field.rows || []).map((r) => r.group || ''))];

// แถวของตาราง (ทั้งแบบคงที่และเพิ่มเอง) → [{ key, label, sub, group, hint, cells: { [col.key]: value } }]
function tableRows(field, value) {
  if (isDynamicTable(field)) return (Array.isArray(value) ? value : []).map((cells, i) => ({ key: String(i), label: '', sub: '', group: '', hint: '', cells: cells || {} }));
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return (field.rows || []).map((r) => ({ key: r.key, label: r.label, sub: r.sub || '', group: r.group || '', hint: r.hint || '', cells: v[r.key] || {} }));
}

// ---- เตือนตัวเลขที่ต่างจากเดือนก่อนมาก (กันพิมพ์ 0 ขาด/เกิน เช่น 198,000 → 19,800) ----
// เทียบเฉพาะช่อง number และเซลล์ตัวเลขของตารางแถวคงที่ (แถวเดียวกัน = รายการเดียวกัน)
// ไม่เทียบ: ตารางเพิ่มแถวเอง (แถวที่ 1 แต่ละเดือนเป็นคนละห้อง) · ตาราง ledger (ดูทั้งปีอยู่แล้ว) · ช่องว่าง · เดือนก่อนว่าง/เป็น 0
const CHANGE_WARN_PCT = 50;
const numOrNull = (v) => { if (isBlank(v)) return null; const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
function changeVsPrev(cur, prev, pct = CHANGE_WARN_PCT) {
  const c = numOrNull(cur); const p = numOrNull(prev);
  if (c == null || p == null || p === 0) return null;
  const diffPct = ((c - p) / Math.abs(p)) * 100;
  return Math.abs(diffPct) > pct ? { cur: c, prev: p, pct: Math.round(diffPct) } : null;
}
// รายการช่องที่ต่างจากเดือนก่อนเกินเกณฑ์ → [{ label, cur, prev, pct }]
function bigChanges(fields, answers, prevAnswers, pct = CHANGE_WARN_PCT) {
  const out = [];
  (fields || []).forEach((f) => {
    if (f.type === 'number') {
      const w = changeVsPrev(answers?.[f.key], prevAnswers?.[f.key], pct);
      if (w) out.push({ label: f.label || f.key, ...w });
      return;
    }
    if (f.type !== 'table' || isDynamicTable(f) || isLedgerTable(f)) return;
    const prevRows = tableRows(f, prevAnswers?.[f.key]);
    const numCols = (f.columns || []).filter((c) => c.type === 'number');
    tableRows(f, answers?.[f.key]).forEach((r) => {
      const pr = prevRows.find((x) => x.key === r.key);
      numCols.forEach((c) => {
        const w = changeVsPrev(r.cells[c.key], pr?.cells?.[c.key], pct);
        if (!w) return;
        const parts = [r.label || r.key, numCols.length > 1 ? (c.label || c.key) : ''].filter(Boolean);
        out.push({ label: `${f.label ? `${f.label} — ` : ''}${parts.join(' · ')}`, ...w });
      });
    });
  });
  return out;
}

// ข้อความจางในช่อง text ของตาราง — แทน {month} {year} ด้วยงวดที่กำลังกรอก
const MONTH_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MONTH_ABBR = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
// ป้ายงวดสั้นๆ เช่น "ก.ย. 69"
const periodLabel = (p) => (p?.month ? `${MONTH_ABBR[p.month - 1]} ${String(p.year + 543).slice(2)}` : '');
const periodKey = (p) => (p?.month ? `${p.year}-${String(p.month).padStart(2, '0')}` : '');
const resolvePlaceholder = (text, period) => String(text || '')
  .replace(/\{month\}/g, period?.month ? MONTH_TH[period.month - 1] : '')
  .replace(/\{year\}/g, period?.year ? String(period.year + 543) : '');

// ผลรวมต่อคอลัมน์ตัวเลข → { [col.key]: total }
function tableColumnTotals(field, value) {
  const totals = {};
  const rows = tableRows(field, value);
  (field.columns || []).forEach((c) => {
    if (c.type !== 'number') return;
    totals[c.key] = r2(rows.reduce((s, r) => s + num(r.cells[c.key]), 0));
  });
  return totals;
}

// ---------- ตัวเลขที่ดึงไปใช้ต่อได้ (ชิปในหน้าคอม → ใส่เป็นรายการหัก) ----------
// ตารางแบบ Excel (ledger) ใช้กติกา "ยอดล่าสุดที่มี" ของแต่ละบัญชี: บิลมาช้า/เร็ว รอบบิลไม่ตรงเดือน ผู้จัดการจึงหยอดลงเดือนไหนก็ได้
//   → หา (ปี,เดือน) ล่าสุดที่ช่องนั้นมีค่า ไม่สนว่าเป็นเดือนของงวดคอมหรือไม่ · ชิปบอกเดือนที่มาด้วย (period) · ยอดรวมกลุ่ม/คอลัมน์รวมจากค่าล่าสุดของแต่ละแถว (mixed = มาจากหลายเดือน)
// ช่องอื่น (ตัวเลขเดี่ยว / ตารางธรรมดา) ใช้ค่าของงวดนั้นเท่านั้น
// subs: [{ year, month, answers, status }] ทุกเดือนที่โหลดมา · period: งวดคอม { year, month }
// → [{ key, label, amount, kind: 'field'|'row'|'group'|'column', group, period: {year,month}|null, mixed, status }]
const periodNum = (p) => (p ? p.year * 100 + p.month : 0);
// ค่าล่าสุดของเซลล์หนึ่งข้ามทุกเดือนที่โหลดมา → { value, year, month, status } | null
function latestCell(subs, fieldKey, rowKey, colKey) {
  let best = null;
  (subs || []).forEach((s) => {
    const t = s?.answers?.[fieldKey];
    const v = rowKey == null ? t : (t && typeof t === 'object' && !Array.isArray(t) ? t[rowKey]?.[colKey] : undefined);
    if (isBlank(v)) return;
    if (!best || periodNum(s) > periodNum(best)) best = { value: v, year: s.year, month: s.month, status: s.status };
  });
  return best;
}
function latestNumericSummary(fields, subs, period) {
  const out = [];
  const fs = normalizeFields(fields);
  const periodSub = (subs || []).find((s) => s.year === period?.year && s.month === period?.month);
  const a = periodSub?.answers && typeof periodSub.answers === 'object' ? periodSub.answers : {};
  const pOf = (s) => (s ? { year: s.year, month: s.month } : null);
  // ชื่อรายการหักใช้ชื่อคอลัมน์สั้นๆ ("คงเหลือใช้ของศูนย์อาหาร") — ถ้าชื่อคอลัมน์ซ้ำกันข้ามตาราง/ซ้ำกับช่องตัวเลข ค่อยนำหน้าด้วยชื่อตาราง
  const labelCount = {};
  fs.forEach((f) => {
    if (f.type === 'number') labelCount[f.label] = (labelCount[f.label] || 0) + 1;
    if (f.type === 'table') (f.columns || []).forEach((c) => { if (c.type === 'number') labelCount[c.label] = (labelCount[c.label] || 0) + 1; });
  });
  fs.forEach((f) => {
    if (f.type === 'number') {
      if (!isBlank(a[f.key])) out.push({ key: f.key, label: f.label || f.key, amount: r2(a[f.key]), kind: 'field', period: pOf(periodSub), mixed: false, status: periodSub?.status });
      return;
    }
    if (f.type !== 'table') return;
    const numCols = (f.columns || []).filter((c) => c.type === 'number');
    // ชื่อคอลัมน์ต่อท้ายเฉพาะเมื่อตารางมีคอลัมน์ตัวเลขหลายอัน (ตารางน้ำไฟมี "ยอดสุทธิ" อันเดียว ไม่ต้องย้ำ)
    const colSuffix = (c) => (numCols.length > 1 ? ` — ${c.label || c.key}` : '');
    const ledger = isLedgerTable(f);
    // ค่าของแต่ละแถว: ledger = ล่าสุดข้ามเดือน · อื่นๆ = งวดนี้
    const cellOf = (r, c) => (ledger ? latestCell(subs, f.key, r.key, c.key) : (periodSub && !isBlank(a[f.key]?.[r.key]?.[c.key]) ? { value: a[f.key][r.key][c.key], year: periodSub.year, month: periodSub.month, status: periodSub.status } : null));
    const rows = tableRows(f, a[f.key]);
    const sumOf = (cells) => {
      const amount = r2(cells.reduce((t, x) => t + num(x.value), 0));
      const periods = [...new Set(cells.map((x) => periodNum(x)))];
      const latest = cells.reduce((b, x) => (!b || periodNum(x) > periodNum(b) ? x : b), null);
      return { amount, period: pOf(latest), mixed: periods.length > 1, status: cells.every((x) => x.status === 'submitted') ? 'submitted' : 'draft' };
    };
    if (f.summaryRows && !isDynamicTable(f)) {
      numCols.forEach((c) => {
        rows.forEach((r) => {
          const cell = cellOf(r, c);
          if (!cell) return;
          out.push({ key: `${f.key}.${r.key}.${c.key}`, label: `${r.label}${r.sub ? ` ${r.sub}` : ''}${colSuffix(c)}`, amount: r2(cell.value), kind: 'row', group: r.group || f.label || f.key, period: pOf(cell), mixed: false, status: cell.status });
        });
        rowGroups(f).forEach((g) => {
          if (!g) return;
          const cells = rows.filter((r) => (r.group || '') === g).map((r) => cellOf(r, c)).filter(Boolean);
          if (cells.length < 2) return; // กลุ่มที่มีแถวเดียว ยอดรวมซ้ำกับแถว ไม่ต้องโชว์
          out.push({ key: `${f.key}.group:${g}.${c.key}`, label: `${g} รวม${colSuffix(c)}`, kind: 'group', group: g, ...sumOf(cells) });
        });
      });
    }
    numCols.forEach((c) => {
      const cells = isDynamicTable(f)
        ? rows.map((r) => (!isBlank(r.cells[c.key]) && periodSub ? { value: r.cells[c.key], year: periodSub.year, month: periodSub.month, status: periodSub.status } : null)).filter(Boolean)
        : rows.map((r) => cellOf(r, c)).filter(Boolean);
      if (!cells.length) return; // คอลัมน์ที่ไม่มีใครกรอกเลย ไม่ต้องโชว์เป็น 0 ให้รก
      const label = c.label && labelCount[c.label] === 1 ? c.label : `${f.label || f.key} — ${c.label || c.key}`;
      out.push({ key: `${f.key}.${c.key}`, label: f.summaryRows ? `${label} (รวมทุกรายการ)` : label, kind: 'column', group: f.summaryRows ? 'รวม' : (f.label || f.key), ...sumOf(cells) });
    });
  });
  return out;
}
// แบบงวดเดียว (ไม่มีข้อมูลเดือนอื่น) — ใช้ตอนมีแค่ answers ของงวดนั้น
const numericSummary = (fields, answers, period = { year: 0, month: 0 }) => latestNumericSummary(fields, [{ year: period.year, month: period.month, answers, status: 'submitted' }], period);

// นับความคืบหน้าการกรอก (ช่องเดี่ยว + เซลล์ตารางแบบแถวคงที่) → { filled, total, missingRequired: [label] }
function answerProgress(fields, answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  let filled = 0, total = 0; const missingRequired = [];
  normalizeFields(fields).forEach((f) => {
    if (f.type === 'table') {
      const rows = tableRows(f, a[f.key]);
      let any = false;
      if (isDynamicTable(f)) { total += 1; any = rows.length > 0; if (any) filled += 1; }
      else rows.forEach((r) => (f.columns || []).forEach((c) => { total += 1; if (!isBlank(r.cells[c.key])) { filled += 1; any = true; } }));
      if (f.required && !any) missingRequired.push(f.label || f.key);
      return;
    }
    total += 1;
    if (!isBlank(a[f.key])) filled += 1;
    else if (f.required) missingRequired.push(f.label || f.key);
  });
  return { filled, total, missingRequired };
}

// ช่องที่ "ควรมีค่า" แต่ยังว่าง → รายชื่อช่อง (ใช้เตือน "ข้อมูลยังไม่ครบ" + เก็บใน submission.missing ให้ระบบเตือนรายวัน)
// ช่องที่ควรมีค่า = ช่องที่เคยกรอกใน 3 งวดก่อน (ช่องที่ว่างประจำ เช่น คอลัมน์ที่ใช้แค่บางแถว ไม่ถูกนับว่าขาด) + ช่องเดี่ยวที่ตั้งเป็น "บังคับ"
//   ยังไม่มีประวัติ (ฟอร์มใหม่/ห่างหลายเดือน) → ไม่เดา นับเฉพาะช่องเดี่ยวบังคับ · ข้ามหมายเหตุ (textarea) และตารางที่เพิ่มแถวเอง (ห้องเข้า-ออก ว่างได้)
//   ตารางบังคับ = ต้องมีอย่างน้อย 1 ช่อง (ตาม answerProgress) ไม่ใช่ทุกเซลล์
function missingItems(fields, answers, history = []) {
  const a = answers && typeof answers === 'object' ? answers : {};
  const hist = (history || []).filter((h) => h && typeof h === 'object');
  const out = [];
  const nf = normalizeFields(fields);
  const manyTables = nf.filter((f) => f.type === 'table' && !isDynamicTable(f)).length > 1; // หลายตาราง → ใส่ชื่อตารางนำหน้าให้รู้ว่าช่องไหน
  nf.forEach((f) => {
    if (f.type === 'textarea') return;
    if (f.type === 'table') {
      if (isDynamicTable(f)) return;
      tableRows(f, a[f.key]).forEach((r) => (f.columns || []).forEach((c) => {
        if (!isBlank(r.cells[c.key])) return;
        const expected = hist.some((h) => !isBlank(h?.[f.key]?.[r.key]?.[c.key]));
        if (!expected) return;
        const rowName = [r.group, r.label, r.sub].filter(Boolean).join(' ');
        out.push(`${manyTables ? `${f.label} › ` : ''}${rowName}${(f.columns || []).length > 1 ? ` · ${c.label}` : ''}`);
      }));
      return;
    }
    if (!isBlank(a[f.key])) return;
    if (f.required || hist.some((h) => !isBlank(h?.[f.key]))) out.push(f.label || f.key);
  });
  return out;
}

const isSubmitted = (s) => s?.status === 'submitted';
// แก้ไขหลังกดส่ง (เกิน 1 นาทีหลังส่ง) — คนคิดคอมที่ดึงตัวเลขไปแล้วต้องรู้
const editedAfterSubmit = (s) => isSubmitted(s) && !!s.updatedAt && !!s.submittedAt && (new Date(s.updatedAt) - new Date(s.submittedAt) > 60000);
const prevPeriod = (year, month) => (month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 });
const nextPeriod = (year, month) => (month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 });

// ---- กำหนดส่งของแต่ละฟอร์ม (ตรงกับ run_form_reminders ฝั่ง DB — docs/form_reminders_v3.sql) ----
// periodOffset: 0 = ข้อมูลเดือนนี้ (ส่งก่อนสิ้นเดือน — ใช้ทำเงินเดือนวันสุดท้ายของเดือน) · -1 = ข้อมูลเดือนก่อน (ส่งต้นเดือนถัดไป)
// dueDay: 1-31 · เกินจำนวนวันของเดือน = วันสุดท้ายของเดือน (31 = "วันสุดท้ายของเดือน" เสมอ)
const LAST_DAY = 31;
const formOffset = (form) => (Number(form?.periodOffset) === 0 ? 0 : -1);
const clampDueDay = (v) => Math.min(Math.max(Math.round(Number(v)) || 5, 1), LAST_DAY);
const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
// งวดที่ต้องส่ง "ตอนนี้" ของฟอร์ม
const formDuePeriod = (form, today = new Date()) => {
  const y = today.getFullYear(), m = today.getMonth() + 1;
  return formOffset(form) === 0 ? { year: y, month: m } : prevPeriod(y, m);
};
// วันครบกำหนดของงวด (year, month) — ข้อมูลเดือนนี้: ครบในเดือนเดียวกัน · ข้อมูลเดือนก่อน: ครบในเดือนถัดไป
const formDueDate = (form, year, month) => {
  const d = formOffset(form) === 0 ? { year, month } : nextPeriod(year, month);
  return new Date(d.year, d.month - 1, Math.min(clampDueDay(form?.dueDay), daysInMonth(d.year, d.month)));
};
// ข้อความกำหนดส่ง เช่น "ข้อมูลเดือนนี้ · ส่งภายในวันสุดท้ายของเดือน"
const dueRuleLabel = (form) => {
  const day = clampDueDay(form?.dueDay);
  const dayTxt = day >= LAST_DAY ? 'วันสุดท้ายของเดือน' : `วันที่ ${day}`;
  return formOffset(form) === 0 ? `ข้อมูลเดือนนี้ ส่งภายใน${dayTxt}` : `ข้อมูลเดือนก่อน ส่งภายใน${dayTxt} ของเดือนถัดไป`;
};

export {
  missingItems,
  CHANGE_WARN_PCT,
  changeVsPrev,
  bigChanges,
  FIELD_TYPES,
  COLUMN_TYPES,
  SOURCES,
  newKey,
  normalizeField,
  normalizeFields,
  isDynamicTable,
  isLedgerTable,
  rowGroups,
  resolvePlaceholder,
  MONTH_TH,
  MONTH_ABBR,
  periodLabel,
  periodKey,
  tableShapeMismatch,
  tableRows,
  tableColumnTotals,
  numericSummary,
  latestNumericSummary,
  latestCell,
  periodNum,
  answerProgress,
  isSubmitted,
  editedAfterSubmit,
  isBlank,
  prevPeriod,
  nextPeriod,
  LAST_DAY,
  formOffset,
  clampDueDay,
  formDuePeriod,
  formDueDate,
  dueRuleLabel,
};
