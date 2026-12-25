import React, { useState, useRef } from 'react';
import { Lock, FileText, Paperclip, Clock, Upload, ExternalLink, Trash2 } from 'lucide-react';
import { uploadDocument, deleteDocument, getDocumentUrl } from '../lib/storage.js';

// ไฟล์แนบ (บัตร ปชช./ทะเบียนบ้าน ฯลฯ) — เปิดดูได้เฉพาะ owner · storage policy บังคับซ้ำอีกชั้น
function DocList({ paths, canView = false }) {
  const list = Array.isArray(paths) ? paths : [];
  if (list.length === 0) return null;
  if (!canView) return (
    <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 text-xs text-stone-500 bg-stone-100 rounded-md border border-stone-200">
      <Lock className="w-3 h-3" /> มี {list.length} ไฟล์ · เฉพาะเจ้าของดูได้
    </div>
  );
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {list.map((p, i) => <DocViewChip key={p} path={p} index={i} total={list.length} />)}
    </div>
  );
}

function DocViewChip({ path, index, total }) {
  const [opening, setOpening] = useState(false);
  const filename = path.split('/').pop() || '';
  const isPdf = filename.toLowerCase().endsWith('.pdf');
  const open = async () => {
    setOpening(true);
    const url = await getDocumentUrl(path);
    setOpening(false);
    if (url) window.open(url, '_blank');
  };
  const label = total > 1 ? `ไฟล์ ${index + 1}` : 'ดูไฟล์';
  return (
    <button type="button" onClick={open} disabled={opening} className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 rounded-md font-medium border border-emerald-200 disabled:opacity-50" title={filename}>
      {isPdf ? <FileText className="w-3 h-3" /> : <Paperclip className="w-3 h-3" />}
      {opening ? '...' : label}
    </button>
  );
}

// deferDelete: ไม่ลบไฟล์จาก storage ตรงนี้ — หน้าที่เรียกลบเองหลังบันทึกสำเร็จ (กดยกเลิกแล้วไฟล์ไม่หาย)
function MultiDocUpload({ label, paths, businessId, docType, canView = false, deferDelete = false, onChange }) {
  const [uploading, setUploading] = useState(false);
  // ไฟล์ที่อัปโหลดในรอบนี้ — คนที่ไม่ใช่ owner เอาออกจากรายการได้เฉพาะไฟล์พวกนี้ (กันแนบผิด)
  const [fresh, setFresh] = useState([]);
  const fileRef = useRef(null);
  const list = Array.isArray(paths) ? paths : [];

  const handlePick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const oversized = files.find((f) => f.size > 10 * 1024 * 1024);
    if (oversized) return alert(`ไฟล์ ${oversized.name} ใหญ่เกิน 10MB`);
    setUploading(true);
    try {
      const uploaded = [];
      for (const f of files) {
        const p = await uploadDocument(f, businessId, docType);
        if (p) uploaded.push(p);
      }
      if (uploaded.length) { setFresh((x) => [...x, ...uploaded]); onChange([...list, ...uploaded]); }
    } finally {
      setUploading(false);
    }
  };

  const removeOne = async (path) => {
    if (!confirm(deferDelete ? 'เอาไฟล์นี้ออก? (มีผลเมื่อกดบันทึก)' : 'ลบไฟล์นี้?')) return;
    if (canView && !deferDelete) await deleteDocument(path); // non-owner ไม่มีสิทธิ์ลบใน storage — แค่ถอดออกจากรายการ
    onChange(list.filter((p) => p !== path));
  };

  return (
    <div>
      <label className="block text-sm font-medium text-stone-700 mb-1.5">{label}{list.length > 0 && <span className="ml-2 text-xs text-stone-500">({list.length} ไฟล์)</span>}</label>
      <div className="space-y-2">
        {list.map((path) => (
          <DocItem key={path} path={path} canView={canView} canRemove={canView || fresh.includes(path)} onRemove={() => removeOne(path)} />
        ))}
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="w-full flex items-center justify-center gap-2 px-3 py-2.5 border-2 border-dashed border-stone-300 hover:border-emerald-400 hover:bg-emerald-50/30 rounded-lg text-sm text-stone-600 hover:text-emerald-700 disabled:opacity-50">
          {uploading ? <><Clock className="w-4 h-4 animate-pulse" /> กำลังอัปโหลด...</> : <><Upload className="w-4 h-4" /> เพิ่มไฟล์{list.length > 0 ? ' (เลือกหลายไฟล์ได้)' : ' (รูปหรือ PDF, ไม่เกิน 10MB ต่อไฟล์)'}</>}
        </button>
      </div>
      <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={handlePick} className="hidden" />
    </div>
  );
}

function DocItem({ path, canView = false, canRemove = false, onRemove }) {
  const [opening, setOpening] = useState(false);
  const filename = path.split('/').pop() || 'ไฟล์';
  const isPdf = filename.toLowerCase().endsWith('.pdf');
  const open = async () => {
    setOpening(true);
    const url = await getDocumentUrl(path);
    setOpening(false);
    if (url) window.open(url, '_blank');
  };
  return (
    <div className="flex items-center gap-2 p-2.5 bg-white border border-stone-200 rounded-lg">
      <div className="w-9 h-9 rounded bg-emerald-50 flex items-center justify-center flex-shrink-0">
        {isPdf ? <FileText className="w-4 h-4 text-emerald-700" /> : <Paperclip className="w-4 h-4 text-emerald-700" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs text-stone-500 truncate" title={filename}>{filename}</div>
      </div>
      {canView ? (
        <button type="button" onClick={open} disabled={opening} className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-emerald-700 hover:bg-emerald-50 rounded-md font-medium disabled:opacity-50">
          <ExternalLink className="w-3.5 h-3.5" />{opening ? '...' : 'ดู'}
        </button>
      ) : (
        <span className="flex items-center gap-1 px-2 text-xs text-stone-400" title="เฉพาะเจ้าของดูได้"><Lock className="w-3.5 h-3.5" /></span>
      )}
      {canRemove && (
        <button type="button" onClick={onRemove} className="p-1.5 text-red-600 hover:bg-red-50 rounded-md">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export {
  DocList,
  MultiDocUpload,
};
