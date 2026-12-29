import React, { useCallback, useEffect, useState } from 'react';
import { MailCheck } from 'lucide-react';
import { FORWARD_STATE, SCRIPT_URL, cleanEmail, recipientError, timeText } from '../lib/utilityMail.js';
import { meterName } from '../lib/utilityBills.js';
import { utilityMail } from '../lib/utilityMailDb.js';

// ============ ตั้งค่า: เช็กบิลจากเมล + ส่งต่อบิลให้ผู้จัดการ (หน้าตั้งค่า = เจ้าของเท่านั้น) ============
const input = 'w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600';
const link = 'min-h-[44px] px-2 text-sm font-medium text-emerald-800 hover:underline disabled:opacity-50';
const plain = 'min-h-[44px] px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const main = 'min-h-[44px] px-4 rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white text-sm font-medium disabled:bg-stone-200 disabled:text-stone-500';

function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onChange} className="py-2 flex-shrink-0 disabled:opacity-50">
      <span className={`block relative w-12 h-7 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-stone-300'}`}>
        <span className={`absolute top-1 left-1 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );
}

function RecipientForm({ site, old, others, onSaved, onCancel }) {
  const [f, setF] = useState({ name: old?.name || '', email: old?.email || '', again: '', receipts: old?.receipts || false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const run = async (fn) => { setBusy(true); const ok = await fn(); setBusy(false); if (ok) onSaved(); };
  const submit = (e) => {
    e.preventDefault();
    const bad = recipientError(f, old, others);
    setErr(bad);
    if (bad) return;
    const row = { name: f.name.trim(), email: cleanEmail(f.email), receipts: f.receipts };
    run(() => (old ? utilityMail.setRecipient(old.id, row) : utilityMail.addRecipient({ site, ...row })));
  };
  return (
    <form onSubmit={submit} noValidate className="my-2 p-4 rounded-xl border border-stone-200 bg-stone-50 grid sm:grid-cols-2 gap-3">
      <label className="sm:col-span-2 text-sm text-stone-600">ชื่อ<input value={f.name} onChange={set('name')} autoComplete="off" className={input} /></label>
      <label className="text-sm text-stone-600">อีเมล<input type="email" value={f.email} onChange={set('email')} autoComplete="off" className={input} /></label>
      <label className="text-sm text-stone-600">พิมพ์อีเมลอีกครั้ง<input type="email" value={f.again} onChange={set('again')} onPaste={(e) => e.preventDefault()} autoComplete="off" className={input} /></label>
      <label className="sm:col-span-2 min-h-[44px] flex items-center gap-3 text-sm text-stone-700">
        <input type="checkbox" checked={f.receipts} onChange={(e) => setF((x) => ({ ...x, receipts: e.target.checked }))} className="w-5 h-5 accent-emerald-700" />รับใบเสร็จด้วย (ปกติส่งแต่บิล)
      </label>
      <p role="alert" className={`sm:col-span-2 text-sm ${err ? 'text-rose-800 font-medium' : 'text-stone-500'}`}>{err || 'ตรวจตัวสะกดให้ดี บิลใหม่ของที่นี่จะส่งไปที่อีเมลนี้โดยอัตโนมัติ'}</p>
      <div className="sm:col-span-2 flex flex-wrap gap-2">
        <button disabled={busy} className={main}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={plain}>ยกเลิก</button>
        {old && <button type="button" disabled={busy} onClick={() => run(() => utilityMail.removeRecipient(old.id))} className={`${plain} text-rose-800`}>ลบผู้รับ</button>}
      </div>
    </form>
  );
}

function UtilityMailSettings() {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null); // { site, id } · id = null คือเพิ่มใหม่
  const [url, setUrl] = useState(null);   // null = ไม่ได้แก้
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const d = await utilityMail.settings(); if (d) setData(d); }, []);
  useEffect(() => { load(); }, [load]);
  if (!data) return null; // ยังไม่ได้สร้างตาราง หรือไม่ใช่เจ้าของ

  const { config, recipients, forwards, sites } = data;
  const act = async (p) => { setBusy(true); const ok = await p; await load(); setBusy(false); return ok; };
  const urlText = url ?? config.scriptUrl ?? '';
  const urlOk = SCRIPT_URL.test(urlText.trim());
  return (
    <div className="bg-white rounded-xl border border-stone-200 p-6">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-100 flex items-center justify-center flex-shrink-0"><MailCheck className="w-5 h-5 text-emerald-700" /></div>
          <h3 className="font-semibold text-stone-800">ส่งต่อบิลน้ำไฟ</h3>
        </div>
        <Switch on={config.forwardOn} disabled={busy || (!config.scriptUrl && !config.forwardOn)} label="เปิดหรือปิดการส่งต่อทั้งหมด" onChange={() => act(utilityMail.setConfig({ forwardOn: !config.forwardOn }))} />
      </div>
      <p className="text-sm text-stone-500 mb-4">{!config.scriptUrl ? 'เปิดได้หลังเชื่อมกับเมลด้านล่าง' : config.forwardOn ? 'เปิดอยู่ บิลใหม่จะส่งให้คนที่เปิดไว้' : 'ปิดอยู่ ไม่มีบิลไหนถูกส่งต่อ'} · ส่งเฉพาะที่เข้าเมลหลังเปิดหรือหลังเพิ่มผู้รับ ใบเสร็จส่งเฉพาะคนที่เลือกรับ</p>

      <div className={config.forwardOn ? '' : 'opacity-70'}>
        {sites.map((site) => {
          const list = recipients.filter((r) => r.site === site);
          const form = (old) => <RecipientForm key={old?.id || 'new'} site={site} old={old} others={list} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />;
          return (
            <div key={site} className="border-t border-stone-200 py-3">
              <h4 className="font-semibold text-stone-800">{site}</h4>
              {list.length === 0 && <p className="text-sm text-stone-500">ยังไม่มีผู้รับ บิลของที่นี่ไม่ถูกส่งต่อ</p>}
              {list.map((r) => (edit?.id === r.id ? form(r) : (
                <div key={r.id} className="flex items-center gap-2 py-1">
                  <div className="flex-1 min-w-0 text-sm"><span className="font-medium text-stone-800">{r.name}</span><span className="block text-stone-500 break-all">{r.email}</span>
                    <span className="block text-xs text-stone-500">{r.active ? (r.receipts ? 'รับบิลและใบเสร็จ' : 'รับบิล') : 'ปิดอยู่'}</span></div>
                  <button type="button" onClick={() => setEdit({ site, id: r.id })} className={link}>แก้</button>
                  <Switch on={r.active} disabled={busy} label={`ส่งบิล ${site} ให้ ${r.name}`} onChange={() => act(utilityMail.setRecipient(r.id, { active: !r.active }))} />
                </div>
              )))}
              {edit?.site === site && edit.id === null ? form(null) : <button type="button" onClick={() => setEdit({ site, id: null })} className={`${link} !px-0`}>เพิ่มผู้รับ</button>}
            </div>
          );
        })}
      </div>

      <div className="border-t border-stone-200 pt-4 mt-1">
        <h4 className="font-semibold text-stone-800">ประวัติการส่ง</h4>
        {forwards.length === 0 ? <p className="text-sm text-stone-500 mt-1">ยังไม่เคยส่ง</p> : forwards.map((f) => (
          <div key={f.id} className="py-2 border-t border-stone-100 first:border-0 flex items-center gap-3 text-sm">
            <div className="flex-1 min-w-0"><span className="text-stone-800">{f.utilityMails?.kind === 'receipt' ? 'ใบเสร็จ ' : 'บิล '}{f.site} {f.utilityMeters ? meterName(f.utilityMeters) : ''} ถึง {f.name}</span>
              <span className="block text-xs text-stone-500 break-all">{timeText(f.sentAt || f.createdAt)} · {f.email}{f.error ? ` · ${f.error}` : ''}</span></div>
            <span className={`text-xs font-semibold whitespace-nowrap ${f.status === 'sent' ? 'text-green-800' : ['failed', 'unsure'].includes(f.status) ? 'text-rose-800' : 'text-stone-600'}`}>{FORWARD_STATE[f.status]}</span>
            {['failed', 'unsure'].includes(f.status) && <button type="button" disabled={busy} onClick={() => act(utilityMail.resend(f.id))} className={link}>ส่งใหม่</button>}
          </div>
        ))}
        {forwards.some((f) => f.status === 'unsure') && <p className="text-xs text-stone-500 mt-1">ไม่แน่ใจ = ระบบหยุดกลางคัน ผู้รับอาจได้รับแล้ว ระบบจึงไม่ส่งซ้ำเอง</p>}
      </div>

      <div className="border-t border-stone-200 pt-4 mt-4">
        <label className="text-sm text-stone-600"><span className="font-semibold text-stone-800">ลิงก์สคริปต์ใน Google</span>
          <input value={urlText} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" autoComplete="off" className={`${input} mt-1`} /></label>
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <button type="button" disabled={busy || url === null || !urlOk || urlText.trim() === config.scriptUrl} onClick={async () => { if (await act(utilityMail.setConfig({ scriptUrl: urlText.trim() }))) setUrl(null); }} className={main}>บันทึกลิงก์</button>
          <span className="text-xs text-stone-500">{url !== null && urlText && !urlOk ? 'ลิงก์ต้องขึ้นต้นด้วย script.google.com/macros/s/ และลงท้ายด้วย /exec' : config.scriptUrl ? 'เชื่อมแล้ว' : 'ยังไม่ได้เชื่อม'}</span>
        </div>
      </div>
    </div>
  );
}

export { UtilityMailSettings };
