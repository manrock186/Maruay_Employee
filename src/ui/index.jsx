import React from 'react';
import { X, Save, ChevronDown } from 'lucide-react';
import { useIsMobile } from '../lib/hooks.js';

// ============ LOADING ============
function LoadingScreen({ msg = 'กำลังโหลด...' }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50">
      <div className="text-stone-500">{msg}</div>
    </div>
  );
}

// ============ PAGE HEADER ============
function PageHeader({ title, subtitle, children }) {
  return (
    <div className="bg-white border-b border-stone-200 px-4 sm:px-8 py-3 sm:py-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-[55%] sm:basis-auto">
        <h1 className="text-2xl sm:text-3xl font-bold text-stone-800 leading-snug">{title}</h1>
        {subtitle && <p className="text-sm text-stone-500 mt-0.5">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 page-actions">{children}</div>}
    </div>
  );
}

// ============ PAGE TOOLBAR ============
// แถบเลือกงวด + ปุ่มหลัก (บันทึก/ตั้งค่า) ใต้หัวหน้า — ติดด้านบนตอนเลื่อน และกว้างเท่าเนื้อหา (ปุ่มไม่ไปลอยไกลสุดจอกว้าง)
function PageToolbar({ children, actions, max = 'max-w-6xl' }) {
  return (
    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-stone-200">
      <div className={`${max} px-4 md:px-8 py-2.5 flex flex-wrap items-center gap-2`}>
        {children}
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

// ============ FOLD CARD ============
// การ์ดในหน้าภาพรวม: จอคอมกางเสมอ · มือถือย่อเหลือหัวข้อ + บรรทัดสรุป กดแล้วกางดูรายละเอียด (หน้าแรกจึงไม่ยาวหลายจอ)
function FoldCard({ title, icon: Icon, right, summary, open, onToggle, children }) {
  const isMobile = useIsMobile();
  const head = <>{Icon && <Icon className="w-5 h-5 shrink-0" />}<span>{title}</span></>;
  return (
    <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      {isMobile ? (
        <h2>
          <button type="button" onClick={onToggle} aria-expanded={!!open} className="w-full min-h-[64px] px-4 py-2.5 flex items-center gap-3 text-left">
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-2 text-base font-semibold text-stone-800">{head}</span>
              {summary && <span className="block text-sm font-normal text-stone-600 mt-0.5">{summary}</span>}
            </span>
            <ChevronDown className={`w-5 h-5 shrink-0 text-stone-600 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h2>
      ) : (
        <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between gap-2">
          <h2 className="font-semibold flex items-center gap-2 text-stone-800">{head}</h2>
          {right}
        </div>
      )}
      {(!isMobile || open) && (
        <div className={isMobile ? 'border-t border-stone-100' : ''}>
          {children}
          {isMobile && right && <div className="px-4 py-2 border-t border-stone-100 flex justify-end min-h-[52px] items-center">{right}</div>}
        </div>
      )}
    </section>
  );
}

// ============ AVATAR ============
function Avatar({ photo, name, size = 40 }) {
  const initials = (name || '?').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  if (photo) return <img src={photo} alt={name} style={{ width: size, height: size }} className="rounded-full object-cover border-2 border-white shadow-sm flex-shrink-0" />;
  return <div style={{ width: size, height: size, fontSize: size * 0.35 }} className="rounded-full bg-gradient-to-br from-emerald-700 to-emerald-900 text-white font-medium flex items-center justify-center flex-shrink-0">{initials}</div>;
}


function InfoItem({ icon: Icon, label, value, hint }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="w-4 h-4 text-stone-400 mt-0.5 flex-shrink-0" />
      <div className="min-w-0"><div className="text-xs text-stone-500">{label}</div><div className="text-sm text-stone-800 break-words">{value || <span className="text-stone-400">—</span>}{hint && <span className="text-stone-500 text-xs ml-1.5">({hint})</span>}</div></div>
    </div>
  );
}

function DetailBlock({ icon: Icon, label, value, mono }) {
  return (
    <div className="bg-stone-50 rounded-lg p-4">
      <div className="flex items-center gap-2 mb-1.5"><Icon className="w-4 h-4 text-stone-500" /><div className="text-xs font-medium text-stone-600">{label}</div></div>
      <div className={`text-sm text-stone-800 whitespace-pre-wrap ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  );
}

function PillRadio({ selected, onClick, icon: Icon, children }) {
  return (
    <button type="button" onClick={onClick} className={`flex items-center justify-center gap-2 px-3 py-2.5 text-sm rounded-lg border-2 transition-all ${selected ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-medium' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'}`}>
      {Icon && <Icon className={`w-4 h-4 ${selected ? 'text-emerald-700' : 'text-stone-400'}`} />}
      {children}
    </button>
  );
}

function EditorRow({ label, children, hint }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="text-sm text-stone-600">{label}{hint && <span className="block text-2xs text-stone-400">{hint}</span>}</div>
      <div className="w-36">{children}</div>
    </div>
  );
}

// ============ REUSABLE UI ============
function Modal({ title, children, onClose, wide }) {
  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className={`bg-white shadow-2xl w-full ${wide ? 'sm:max-w-3xl' : 'sm:max-w-md'} max-h-[92vh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl`}>
        <div className="px-4 sm:px-6 py-2.5 sm:py-3 border-b border-stone-200 flex items-center justify-between flex-shrink-0">
          <h2 className="font-semibold text-stone-800 pr-2">{title}</h2>
          <button onClick={onClose} aria-label="ปิด" className="w-11 h-11 -mr-2 flex items-center justify-center hover:bg-stone-100 rounded-lg text-stone-700 flex-shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4 sm:p-6 overflow-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}

function FormField({ label, required, children }) {
  return <div><label className="block text-sm font-medium text-stone-700 mb-1.5">{label}{required && <span className="text-red-500"> *</span>}</label>{children}</div>;
}

// ปุ่มท้ายฟอร์ม: ปุ่มบันทึก (ปุ่มหลัก) อยู่ขวาเสมอ · sticky = ติดขอบล่างของกล่อง ไม่ต้องเลื่อนฟอร์มยาวๆ ลงไปหา
function FormActions({ onCancel, onSubmit, submitLabel, sticky }) {
  return (
    <div className={`flex sm:justify-end gap-2 ${sticky ? 'sticky bottom-0 -mb-4 sm:-mb-6 z-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-white border-t border-stone-200' : 'pt-2'}`}>
      <button onClick={onCancel} className="min-h-[48px] sm:min-h-[44px] flex-1 sm:flex-none px-4 text-stone-700 hover:bg-stone-100 rounded-lg text-sm font-medium border border-stone-300">ยกเลิก</button>
      <button onClick={onSubmit} className="min-h-[48px] sm:min-h-[44px] flex-[2] sm:flex-none flex items-center justify-center gap-2 px-5 bg-emerald-900 hover:bg-emerald-800 text-white rounded-lg text-sm font-medium"><Save className="w-4 h-4" /> {submitLabel || 'บันทึก'}</button>
    </div>
  );
}

function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="text-center py-16">
      <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-stone-100 mb-4"><Icon className="w-8 h-8 text-stone-400" /></div>
      <h3 className="text-lg font-semibold text-stone-700">{title}</h3>
      {description && <p className="text-sm text-stone-500 mt-1 mb-5 max-w-md mx-auto">{description}</p>}
      {action}
    </div>
  );
}

// สปินเนอร์สำหรับ "ในพื้นที่เนื้อหา" — LoadingScreen เป็น min-h-screen ซึ่งล้นกรอบ <main> ที่สูงเท่าจอ
function PageLoading({ msg = 'กำลังโหลด...' }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 text-stone-400">
      <div className="w-8 h-8 border-2 border-stone-200 border-t-emerald-700 rounded-full animate-spin" />
      <span className="text-sm">{msg}</span>
    </div>
  );
}

export {
  Modal,
  FormField,
  FormActions,
  EmptyState,
  PageHeader,
  PageToolbar,
  FoldCard,
  LoadingScreen,
  PageLoading,
  Avatar,
  PillRadio,
  InfoItem,
  DetailBlock,
  EditorRow,
};
