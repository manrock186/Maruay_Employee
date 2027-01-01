// supabase/functions/loyverse-profit/index.ts
//
// กำไร POS รายเดือนจาก Loyverse → คอมก้อนที่ 1 ของตลาดมารวย (แทนการ Export CSV เอง)
//   preview  ปุ่มในหน้าคอม (เจ้าของ / คนมีสิทธิ์เงินเดือนของธุรกิจนี้) → คืนยอด ไม่บันทึก หน้าเว็บบันทึกเองตามสิทธิ์เดิม
//   save     pg_cron วันสุดท้ายของเดือน (กุญแจภายในใน integration_secrets) → บันทึกเฉพาะช่อง POS · งวดที่บันทึกคอมแล้วหรือมีคนแก้ยอดเอง = ไม่แตะ
// Loyverse: GET อย่างเดียว · รหัสอยู่ใน Secrets ชื่อ LOYVERSE_COMMISSION_TOKEN ไม่อยู่ใน repo และไม่ลง log
// verify_jwt = false เพราะ pg_cron ไม่มี JWT — ตรวจเองทุก action ด้านล่าง

import { createClient } from 'npm:@supabase/supabase-js@2';
import { monthRange, summarize } from './profit.js';

const BUSINESS_ID = 'fa96ec25-ec1c-4901-b887-19c3d02de75d'; // ตลาดมารวยปิ่นเกล้า = LOYVERSE_BUSINESS_ID ใน src/lib/commission.js
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });
const API = 'https://api.loyverse.com/v1.0';
const TEST_HASH = ''; // ใช้เฉพาะตอนเทียบยอดก่อนเปิดใช้ (preview เท่านั้น)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

class Fail extends Error {}

// deno-lint-ignore no-explicit-any
async function readAll(path: string, field: string, params: Record<string, string>): Promise<any[]> {
  const token = (Deno.env.get('LOYVERSE_COMMISSION_TOKEN') ?? '').trim();
  if (!token) throw new Fail('ยังไม่ได้ใส่รหัส LOYVERSE_COMMISSION_TOKEN ใน Supabase');
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  let cursor = '';
  for (let page = 0; page < 200; page += 1) {
    const q = new URLSearchParams({ ...params, limit: '250', ...(cursor ? { cursor } : {}) });
    let res: Response | null = null;
    for (let tries = 0; tries < 4; tries += 1) {
      res = await fetch(`${API}/${path}?${q}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
      if (res.status !== 429 && res.status < 500) break;
      await new Promise((r) => setTimeout(r, 2000 * (tries + 1)));
    }
    if (!res!.ok) {
      const t = (await res!.text()).slice(0, 200);
      console.error('loyverse', path, res!.status, t);
      if (res!.status === 401) throw new Fail('Loyverse ไม่รับรหัสเชื่อมต่อ (รหัสผิดหรือหมดอายุ)');
      if (res!.status === 402) throw new Fail('แพ็กเกจ Loyverse ไม่ให้ดูบิลย้อนหลังช่วงนี้');
      throw new Fail(`Loyverse ตอบกลับ ${res!.status}`);
    }
    const body = await res!.json();
    out.push(...(body[field] ?? []));
    cursor = body.cursor ?? '';
    if (!cursor) return out;
  }
  throw new Fail('บิลเยอะเกินไป อ่านไม่ครบ'); // ไม่คืนยอดที่ขาด
}

async function load(year: number, month: number, asOf?: string) {
  const { from, to } = monthRange(year, month);
  // บิลที่เครื่องออฟไลน์ส่งขึ้นช้าจะมี created_at หลังวันที่ในบิล → อ่านเผื่อ 7 วัน แล้วกรองด้วยวันที่ในบิล
  const until = new Date(Math.min(Date.parse(to) + 7 * 864e5, Date.now() + 6e4)).toISOString();
  const [receipts, items, categories] = await Promise.all([
    readAll('receipts', 'receipts', { created_at_min: from, created_at_max: until }),
    readAll('items', 'items', { show_deleted: 'true' }),
    readAll('categories', 'categories', { show_deleted: 'true' }),
  ]);
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const catOf = new Map(items.map((i) => [i.id, cat.get(i.category_id) ?? '']));
  return summarize(receipts, (id: string) => catOf.get(id), year, month, asOf);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  const year = Number(b?.year), month = Number(b?.month);
  if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) return json({ ok: false, error: 'งวดไม่ถูกต้อง' }, 400);

  try {
    if (b.action === 'preview') {
      const key = req.headers.get('x-test-key');
      if (!(TEST_HASH && key && await sha(key) === TEST_HASH)) {
        const { data, error } = await admin.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer /, ''));
        if (error || !data?.user) return json({ ok: false, error: 'ต้องล็อกอินก่อน' }, 401);
        const { data: p } = await admin.from('user_profiles').select('role, can_manage_payroll, business_ids').eq('id', data.user.id).maybeSingle();
        if (!(p?.role === 'owner' || (p?.can_manage_payroll && (p.business_ids ?? []).includes(BUSINESS_ID)))) return json({ ok: false, error: 'ไม่มีสิทธิ์ดึงข้อมูลนี้' }, 403);
      }
      return json({ ok: true, ...(await load(year, month, typeof b.asOf === 'string' ? b.asOf : undefined)) });
    }

    if (b.action === 'save') {
      const { data: s } = await admin.from('integration_secrets').select('value').eq('name', 'loyverse_profit').maybeSingle();
      const key = req.headers.get('x-cron-key');
      if (!s?.value?.key || !key || await sha(key) !== await sha(s.value.key)) return json({ ok: false }, 401);
      const pool = () => admin.from('commission_pools').select('id, pos_profit, pos_import, entries, updated_at').eq('business_id', BUSINESS_ID).eq('period_year', year).eq('period_month', month).maybeSingle();
      // deno-lint-ignore no-explicit-any
      const blocked = (p: any) => p && ((p.entries ?? []).length > 0 || Number(p.pos_profit || 0) !== Number(p.pos_import?.profit || 0));
      const r = await load(year, month);
      if (!r.items.length) throw new Fail('ไม่พบยอดขายของงวดนี้');
      const { data: old, error: e1 } = await pool(); // อ่านหลังดึงเสร็จ ใกล้ตอนเขียนที่สุด
      if (e1) throw new Error(e1.message);
      if (blocked(old)) return json({ ok: true, skipped: true });
      const now = new Date().toISOString();
      const row = { pos_profit: r.totals.profit, pos_items: r.items, updated_at: now, pos_import: {
        source: 'loyverse-api', auto: true, fileName: 'ดึงจาก Loyverse อัตโนมัติ', importedAt: now, rows: r.items.length, ...r.totals,
        excluded: r.excluded.map((x: { name: string; profit: number }) => ({ name: x.name, profit: x.profit })), excludedProfit: r.excludedTotals.profit } };
      const w = old
        ? await admin.from('commission_pools').update(row).eq('id', old.id).eq('updated_at', old.updated_at).select('id')
        : await admin.from('commission_pools').insert({ business_id: BUSINESS_ID, period_year: year, period_month: month, ...row }).select('id');
      if (w.error) throw new Error(w.error.message);
      return json({ ok: true, saved: (w.data ?? []).length === 1 });
    }
    return json({ ok: false }, 400);
  } catch (e) {
    console.error('loyverse-profit:', String(e).slice(0, 300));
    return json({ ok: false, error: e instanceof Fail ? e.message : 'ดึงจาก Loyverse ไม่สำเร็จ ลองใหม่อีกครั้ง' }, 502);
  }
});
