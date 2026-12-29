// supabase/functions/check-utility-mail/index.ts
//
// เช็กบิลน้ำ-ไฟจากเมลของเจ้าของ ผ่าน Google Apps Script (docs/utility_mail_script) แล้วส่งต่อบิล/ใบเสร็จตามรายชื่อผู้รับ และเก็บ PDF ไว้ให้โหลดในแอป
//   start  แอป (เจ้าของล็อกอิน)      → เปิดรอบ ได้เลขรอบ แล้วเรียกสคริปต์
//   kick   pg_cron (มีเลขรอบ)       → เรียกสคริปต์
//   plan / want / mail / sent / done  สคริปต์เรียกกลับ ต้องมีเลขรอบที่ยังไม่หมดอายุ (6 นาที)
// ไม่มีค่าลับใน repo และในสคริปต์: ลิงก์สคริปต์อย่างเดียวสั่งอะไรไม่ได้ เพราะสคริปต์เชื่อคำสั่งจากฟังก์ชันนี้เท่านั้น
// verify_jwt = false เพราะ Google/pg_cron ไม่มี JWT ของแอป — ตรวจเองทุก action ด้านล่าง

import { createClient } from 'npm:@supabase/supabase-js@2';
import { getDocumentProxy } from 'npm:unpdf@1';
import { SENDERS, authOk, kindOf, parseMail, pdfLines, type Parsed } from './parse.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const baht = (n: number) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thaiDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y + 543}`; };

// deno-lint-ignore no-explicit-any
async function rpc(name: string, args: Record<string, unknown>): Promise<any> {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

// เรียกสคริปต์แล้วรอจนจบ (อยู่เบื้องหลัง ไม่ให้หน้าเว็บรอ) · สคริปต์พังหรือเปิดไม่ได้ = ปิดรอบพร้อมเหตุผล
async function callScript(nonce: string) {
  const url = await rpc('utility_mail_kick', { p_nonce: nonce });
  if (!url) return;
  let err: string | null = null;
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: nonce }), signal: AbortSignal.timeout(130000) });
    const text = await res.text();
    if (!/^\s*\{"ok":true\}\s*$/.test(text)) err = /accounts\.google\.com|ServiceLogin/.test(res.url + text) ? 'script_access' : 'script_error';
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') return; // สคริปต์ยังทำงานต่อและจะปิดรอบเอง
    err = 'script_unreachable';
  }
  if (err) await rpc('utility_mail_finish', { p_nonce: nonce, p_error: err });
}
const background = (p: Promise<unknown>) => {
  const q = p.catch((e) => console.error('check-utility-mail:', String(e).slice(0, 300)));
  // @ts-ignore EdgeRuntime มีเฉพาะบน Supabase
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(q);
};

// เก็บ PDF ในถังส่วนตัวให้โหลดในแอป · พลาด = ไม่กระทบการอ่านบิลและการส่งต่อ รอบหน้าลองใหม่
async function saveFile(nonce: string, id: string, path: string, pdf: string) {
  try {
    const { error } = await admin.storage.from('utility-bills').upload(path, Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0)), { contentType: 'application/pdf', upsert: true });
    if (error) throw new Error(error.message);
    await rpc('utility_file_saved', { p_nonce: nonce, p_mail: id });
  } catch (e) { console.error('check-utility-mail file:', String(e).slice(0, 300)); }
}

// deno-lint-ignore no-explicit-any
async function readMail(b: any): Promise<Parsed> {
  const from = String(b.from ?? '').toLowerCase().match(/<([^<>]+)>\s*$/)?.[1] ?? String(b.from ?? '').toLowerCase().trim();
  const s = SENDERS[from];
  if (!s) return { utility: 'electric', kind: 'other', outcome: 'ignored' };
  const subject = String(b.subject ?? '');
  if (!authOk(String(b.auth ?? ''), s.domain)) return { utility: s.utility, kind: kindOf(subject), outcome: 'untrusted', note: 'Gmail ไม่ยืนยันว่ามาจากผู้ส่งจริง' };
  let text: string | null = null;
  if (typeof b.pdf === 'string' && b.pdf) {
    try { text = await pdfLines(await getDocumentProxy(Uint8Array.from(atob(b.pdf), (c) => c.charCodeAt(0)))); } catch { text = ''; }
  }
  return parseMail(s.utility, subject, text);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }

  try {
    if (b?.action === 'start') {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data?.user) return json({ ok: false, code: 'not_owner' }, 401);
      const r = await rpc('utility_mail_begin', { p_source: 'button', p_user: data.user.id });
      if (!r.ok) return json(r);
      background(callScript(r.nonce));
      return json({ ok: true, runId: r.run_id }); // ไม่ส่งเลขรอบให้หน้าเว็บ
    }

    const n = String(b?.n ?? '');
    if (!/^[0-9a-f]{64}$/.test(n)) return json({ ok: false }, 401);
    if (b.action === 'kick') { background(callScript(n)); return json({ ok: true }); }
    if (b.action === 'plan') {
      const r = await rpc('utility_mail_plan', { p_nonce: n });
      return r ? json({ ok: true, since: r.since, from: Object.keys(SENDERS) }) : json({ ok: false }, 401);
    }
    if (b.action === 'want') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x: unknown) => typeof x === 'string').slice(0, 300);
      const r = await rpc('utility_mail_want', { p_nonce: n, p_ids: ids });
      return r ? json({ ok: true, ids: r }) : json({ ok: false }, 401);
    }
    if (b.action === 'mail') {
      if (typeof b.id !== 'string' || !Number.isFinite(b.at)) return json({ ok: false }, 400);
      const p = await readMail(b);
      const r = await rpc('utility_mail_apply', { p_nonce: n, p: { ...p, id: b.id, receivedAt: new Date(b.at).toISOString(), hasFile: typeof b.pdf === 'string' && b.pdf.startsWith('JVBER') } }); // JVBER = %PDF
      if (!r) return json({ ok: false }, 401);
      if (r.file) await saveFile(n, b.id, r.file, b.pdf);
      // deno-lint-ignore no-explicit-any
      return json({ ok: true, send: r.send.map((f: any) => {
        const receipt = f.mail === 'receipt';
        const what = `${receipt ? 'ใบเสร็จ' : 'บิล'}${f.kind === 'water' ? 'ค่าน้ำ' : 'ค่าไฟ'} ${f.site}${f.label ? ` ${f.label}` : ''}`;
        const when = f.month ? ` เดือน ${MONTHS[f.month - 1]} ${f.year + 543}` : '';
        const money = f.amount == null ? '' : receipt ? (f.paid ? `\nจ่ายแล้ว ${baht(f.amount)} บาท เมื่อ ${thaiDate(f.paid)}` : '') : f.due ? `\nยอด ${baht(f.amount)} บาท ครบกำหนด ${thaiDate(f.due)}` : '';
        return { fid: f.fid, to: f.to, subject: `${what}${when}`, body: `ส่ง${what}${when} ตามไฟล์แนบ${money}\n\nอีเมลนี้ส่งอัตโนมัติจากแอปพนักงานมารวย` };
      }) });
    }
    if (b.action === 'sent') return json({ ok: await rpc('utility_mail_sent', { p_nonce: n, p_fid: b.fid, p_ok: b.sent === true, p_error: b.error ? String(b.error) : null }) });
    if (b.action === 'done') return json({ ok: await rpc('utility_mail_finish', { p_nonce: n, p_error: b.error ? String(b.error) : null }) });
    return json({ ok: false }, 400);
  } catch (e) {
    console.error('check-utility-mail:', String(e).slice(0, 300));
    return json({ ok: false, error: 'server' }, 500);
  }
});
