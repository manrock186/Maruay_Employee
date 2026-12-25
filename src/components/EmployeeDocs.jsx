import React, { useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { DOC_TYPES, MAIN_DOC_TYPES, docName, newDoc, expiryStatus, parseDay } from '../lib/employeeDocs.js';
import { DocList, MultiDocUpload } from './DocFiles.jsx';

// ============ เอกสารแรงงานต่างชาติ: ฟอร์มกรอก + หน้ารายละเอียด ============
const inputCls = 'w-full min-w-0 min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600 bg-white';
const TONE = {
  ok: 'px-2 py-0.5 bg-emerald-50 text-emerald-700', warn: 'px-2 py-0.5 bg-orange-100 text-orange-800',
  bad: 'px-2 py-0.5 bg-red-100 text-red-700', none: 'text-stone-500',
};
const thDay = (s) => parseDay(s)?.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });

function ExpiryPill({ endDate, warnMonths }) {
  const { tone, text } = expiryStatus(endDate, warnMonths);
  return <span className={`inline-flex text-xs font-medium rounded ${TONE[tone]}`}>{text}</span>;
}

function Box({ children }) {
  return (
    <div className="bg-sky-50/50 border border-sky-200 rounded-xl p-3 sm:p-4 space-y-3">
      <div className="flex items-center gap-2"><Globe className="w-4 h-4 text-sky-700" /><h3 className="text-sm font-medium text-sky-900">เอกสาร</h3></div>
      {children}
    </div>
  );
}

function DocRow({ doc, businessId, canView, canRemove, warnMonths, onPatch, onRemove }) {
  return (
    <div className="bg-white border border-stone-200 rounded-xl p-3 space-y-3">
      <div className="flex items-end gap-2">
        <label className="flex-1 min-w-0">
          <span className="block text-xs text-stone-500 mb-1">ชนิดเอกสาร</span>
          <select value={doc.docType} onChange={(e) => onPatch({ docType: e.target.value })} className={`${inputCls} font-medium`}>
            {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        {canRemove && (
          <button type="button" onClick={onRemove} aria-label={`เอา ${docName(doc)} ออก`} className="w-11 h-11 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg flex-shrink-0"><Trash2 className="w-4 h-4" /></button>
        )}
      </div>
      {doc.docType === 'other' && (
        <label className="block">
          <span className="block text-xs text-stone-500 mb-1">ชื่อเอกสาร</span>
          <input value={doc.title} onChange={(e) => onPatch({ title: e.target.value })} maxLength={80} placeholder="พิมพ์เอง เช่น ใบรับรองแพทย์" className={inputCls} />
        </label>
      )}
      <div className="grid grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr] gap-3 items-start">
        <div className="col-span-2 md:col-span-1 min-w-0">
          <MultiDocUpload label="ไฟล์" paths={doc.files} businessId={businessId} docType={doc.docType} canView={canView} deferDelete onChange={(files) => onPatch({ files })} />
        </div>
        <label className="min-w-0"><span className="block text-sm font-medium text-stone-700 mb-1.5">วันเริ่ม</span><input type="date" value={doc.startDate} onChange={(e) => onPatch({ startDate: e.target.value })} className={inputCls} /></label>
        <label className="min-w-0"><span className="block text-sm font-medium text-stone-700 mb-1.5">วันหมด</span><input type="date" value={doc.endDate} onChange={(e) => onPatch({ endDate: e.target.value })} className={inputCls} /></label>
      </div>
      <ExpiryPill endDate={doc.endDate} warnMonths={warnMonths} />
    </div>
  );
}

// docs = null → โหลดเอกสารไม่สำเร็จ: ไม่ให้แก้ (กันบันทึกทับของเดิมด้วยรายการว่าง)
function EmployeeDocsEditor({ docs, onChange, businessId, canView = false, savedIds = [], warnMonths }) {
  const [picked, setPicked] = useState('');
  if (!docs) return <Box><p className="text-sm text-red-700">โหลดเอกสารไม่สำเร็จ ส่วนอื่นบันทึกได้ตามปกติ และเอกสารเดิมไม่ถูกแก้ ลองปิดแล้วเปิดแอปใหม่</p></Box>;
  const add = (type) => onChange((prev) => [...prev, newDoc(type, window.crypto.randomUUID())]);
  const patch = (id, p) => onChange((prev) => prev.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const remove = (d) => {
    if (!confirm(`เอา "${docName(d)}" ออก? (มีผลเมื่อกดบันทึก)`)) return;
    onChange((prev) => prev.filter((x) => x.id !== d.id));
  };
  return (
    <Box>
      {/* flatMap = รายการเดียว → เปลี่ยนชนิดแล้วแถวเดิมย้ายที่ ไม่ถูกสร้างใหม่ */}
      {DOC_TYPES.flatMap((t) => {
        const rows = docs.filter((d) => d.docType === t.value);
        if (rows.length) return rows.map((d) => (
          <DocRow key={d.id} doc={d} businessId={businessId} canView={canView} canRemove={canView || !savedIds.includes(d.id)} warnMonths={warnMonths} onPatch={(p) => patch(d.id, p)} onRemove={() => remove(d)} />
        ));
        if (t.value === 'other') return [];
        return (
          <button key={t.value} type="button" onClick={() => add(t.value)} className="w-full min-h-[56px] flex items-center gap-3 px-3 py-2 text-left border-2 border-dashed border-stone-300 hover:border-emerald-400 rounded-xl">
            <span className="flex-1 min-w-0"><span className="block text-sm font-medium text-stone-700">{t.label}</span>{t.hint && <span className="block text-xs text-stone-500">{t.hint}</span>}</span>
            <Plus className="w-5 h-5 text-emerald-700 flex-shrink-0" />
          </button>
        );
      })}
      <label className="flex items-center gap-3 pt-1">
        <span className="text-sm font-medium text-stone-700 flex-shrink-0">เพิ่มเติม</span>
        <select value={picked} onChange={(e) => { if (e.target.value) add(e.target.value); setPicked(''); }} className={`${inputCls} sm:max-w-xs`}>
          <option value="">เลือกชนิดเอกสาร</option>
          {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </label>
    </Box>
  );
}

function EmployeeDocsView({ docs, employee, canView = false, warnMonths }) {
  if (!docs) return <Box><p className="text-sm text-red-700">โหลดเอกสารไม่สำเร็จ ลองปิดแล้วเปิดแอปใหม่</p></Box>;
  const missing = MAIN_DOC_TYPES.filter((t) => !docs.some((d) => d.docType === t.value));
  const missingText = (t) => ((t.value === 'work_permit' && employee.hasWorkPermit === false) ? 'ยังไม่ทำ' : (t.value === 'passport' && employee.hasPassport === false) ? 'ไม่มี' : 'ยังไม่ได้ใส่');
  return (
    <Box>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        {docs.map((d) => (
          <div key={d.id} className="min-w-0">
            <div className="text-sm font-medium text-stone-800 break-words">{docName(d)}</div>
            <div className="text-xs text-stone-500 mt-0.5 mb-1">{d.startDate ? `เริ่ม ${thDay(d.startDate)}` : 'ยังไม่ใส่วันเริ่ม'}</div>
            <ExpiryPill endDate={d.endDate} warnMonths={warnMonths} />
            <DocList paths={d.files} canView={canView} />
          </div>
        ))}
        {missing.map((t) => (
          <div key={t.value}><div className="text-sm text-stone-600">{t.label}</div><div className="text-xs text-stone-500 mt-0.5">{missingText(t)}</div></div>
        ))}
      </div>
    </Box>
  );
}

export {
  EmployeeDocsEditor,
  EmployeeDocsView,
};
