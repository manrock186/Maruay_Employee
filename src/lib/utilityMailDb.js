import { supabase, fromDB, toDB } from '../supabase.js';

// ============ เช็กบิลจากเมล + ส่งต่อบิล — อ่าน/เขียน DB (เจ้าของเท่านั้น ตาม RLS) ============
// อ่านไม่ได้ (เช่น ยังไม่ได้สร้างตาราง) = คืน null แล้วหน้าจอซ่อนส่วนนี้
const RUN_COLS = 'id, source, started_at, finished_at, status, error, items';
const one = async (q, label) => { const { data, error } = await q; if (error) { console.error(`${label}:`, error); return null; } return data; };
const write = async (q) => { const { error } = await q; if (error) { alert(`บันทึกไม่สำเร็จ: ${error.message}`); return false; } return true; };

const utilityMail = {
  // { linked, last } สำหรับปุ่มบนการ์ด
  buttonState: async () => {
    const [c, r] = await Promise.all([
      one(supabase.from('utility_mail_config').select('script_url').eq('id', 1).maybeSingle(), 'utility mail config'),
      one(supabase.from('utility_mail_runs').select(RUN_COLS).order('started_at', { ascending: false }).limit(5), 'utility mail runs'),
    ]);
    if (!c || !r) return null;
    const runs = fromDB(r);
    return { linked: !!c.script_url, last: runs.find((x) => x.status === 'done') || null, running: runs.find((x) => x.status === 'running') || null };
  },
  start: async () => {
    const { data, error } = await supabase.functions.invoke('check-utility-mail', { body: { action: 'start' } });
    if (error) { console.error('check-utility-mail:', error); return { ok: false }; }
    return data;
  },
  run: async (id) => fromDB(await one(supabase.from('utility_mail_runs').select(RUN_COLS).eq('id', id).maybeSingle(), 'utility mail run')),
  // หน้าตั้งค่า
  settings: async () => {
    const [config, recipients, meters, forwards] = await Promise.all([
      one(supabase.from('utility_mail_config').select('script_url, forward_on').eq('id', 1).maybeSingle(), 'utility mail config'),
      one(supabase.from('utility_bill_recipients').select('id, site, name, email, active, receipts').order('created_at'), 'utility recipients'),
      one(supabase.from('utility_meters').select('site, sort_order').eq('active', true).order('sort_order'), 'utility meters'),
      one(supabase.from('utility_bill_forwards').select('id, site, name, email, status, error, created_at, sent_at, utility_meters(kind, label), utility_mails(kind)').order('created_at', { ascending: false }).limit(20), 'utility forwards'),
    ]);
    if (!config || !recipients || !meters) return null;
    return { config: fromDB(config), recipients: fromDB(recipients), forwards: fromDB(forwards || []), sites: [...new Set([...meters.map((m) => m.site), ...recipients.map((r) => r.site)])] };
  },
  setConfig: (patch) => write(supabase.from('utility_mail_config').update(toDB(patch)).eq('id', 1)),
  addRecipient: (r) => write(supabase.from('utility_bill_recipients').insert(toDB(r))),
  setRecipient: (id, patch) => write(supabase.from('utility_bill_recipients').update(toDB(patch)).eq('id', id)),
  removeRecipient: (id) => write(supabase.from('utility_bill_recipients').delete().eq('id', id)),
  resend: (id) => write(supabase.rpc('utility_forward_resend', { p_id: id })),
};

export { utilityMail };
