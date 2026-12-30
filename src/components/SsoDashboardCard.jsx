import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { dispName } from '../lib/format.js';
import { ssoTodos, remitDeadline, registrationFor } from '../lib/socialSecurity.js';
import { StackCard, StackLink, StackRow, StatusChip } from '../ui/index.jsx';
import { sso, useSso, todayBkk } from '../lib/sso.js';

// ============ กล่อง "ประกันสังคม" ในหน้าภาพรวม (เจ้าของเท่านั้น — render เฉพาะ owner ให้ hook ไม่โหลดให้คนอื่น) ============
// 1) ยอดที่ต้องนำส่ง สปส. ของงวดที่ใกล้ครบกำหนด (ต่อธุรกิจ — บัญชีนายจ้างแยกตามธุรกิจ)
// 2) เรื่องที่ต้องทำ (ยังไม่ขึ้นทะเบียน / ลาออกยังไม่ปิด / ยังไม่แจ้ง สปส.6-09 / ข้อมูลไม่ครบ) + ธุรกิจที่ยังไม่มีเลขบัญชีนายจ้าง

// งวดที่ต้องนำส่ง: จ่ายเงินเดือนวันสุดท้ายของเดือน → งวดเดือนก่อนส่งภายใน 15 ของเดือนนี้
// ช่วงวันที่ 1–15 = งวดเดือนก่อน · หลังวันที่ 15 = งวดเดือนนี้ (ส่งภายใน 15 เดือนหน้า)
const remitPeriod = (today) => {
  const [y, m, d] = today.split('-').map(Number);
  if (d <= 15) return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
  return { year: y, month: m };
};

// onTone → บอกหน้าภาพรวมว่าด่วนแค่ไหน เอาไปเรียงการ์ด
function SsoDashboardCard({ businesses, employees, setView, onTone }) {
  const data = useSso();
  const [open, setOpen] = useState(false); // กาง/พับ
  const today = todayBkk();
  const period = remitPeriod(today);
  const dl = remitDeadline(period.year, period.month);
  const dlDate = new Date(dl.year, dl.month - 1, dl.day);
  const daysLeft = Math.round((dlDate - new Date(`${today}T00:00:00`)) / 86400000);

  const [rows, setRows] = useState(null);
  useEffect(() => {
    let c = false;
    (async () => { const r = await sso.payrollsAllForPeriod(period.year, period.month); if (!c) setRows(r); })();
    return () => { c = true; };
  }, [period.year, period.month]);

  const [docs, setDocs] = useState([]);
  const regKey = data.regs.map((r) => r.id).sort().join(',');
  useEffect(() => {
    let c = false;
    (async () => { const d = await sso.listDocuments(regKey ? regKey.split(',') : []); if (!c) setDocs(d); })();
    return () => { c = true; };
  }, [regKey]);

  const empBy = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e])), [employees]);
  const bizName = (id) => businesses.find((b) => b.id === id)?.name || '—';

  // ยอดต่อธุรกิจ: จากแถวเงินเดือนของงวด + คนที่มีทะเบียนแต่ยังไม่มีแถว
  const perBiz = useMemo(() => {
    if (!rows || data.loading) return [];
    const out = {};
    const get = (id) => (out[id] ||= { bizId: id, emp: 0, er: 0, people: 0, draft: 0, noPayroll: 0 });
    rows.forEach((p) => {
      const emp = Number(p.socialSecurity) || 0, er = Number(p.socialSecurityEmployer) || 0;
      if (!emp && !er) return;
      const x = get(p.businessId);
      x.emp += emp; x.er += er; x.people += 1;
      if (p.status !== 'finalized') x.draft += 1;
    });
    const has = new Set(rows.map((p) => `${p.employeeId}@${p.businessId}`));
    data.regs.forEach((r) => {
      if (!registrationFor([r], r.employeeId, r.businessId, period.year, period.month)) return;
      if (!has.has(`${r.employeeId}@${r.businessId}`)) get(r.businessId).noPayroll += 1;
    });
    return Object.values(out).sort((a, b) => bizName(a.bizId).localeCompare(bizName(b.bizId), 'th'));
  }, [rows, data.regs, data.loading, period.year, period.month, businesses]);
  const total = perBiz.reduce((s, x) => s + x.emp + x.er, 0);

  const todos = useMemo(() => {
    if (data.loading) return [];
    const list = ssoTodos({ regs: data.regs, employees, docs, today }).map((t) => ({ ...t, who: empBy[t.employeeId] ? dispName(empBy[t.employeeId]) : '—' }));
    // ธุรกิจที่มีคนในทะเบียนแต่ยังไม่ใส่เลขบัญชีนายจ้าง
    const bizWithRegs = new Set(data.regs.filter((r) => r.status !== 'ended').map((r) => r.businessId));
    businesses.filter((b) => bizWithRegs.has(b.id) && !b.ssoEmployerNo).forEach((b) => list.push({ kind: 'no_employer_no', businessId: b.id, who: b.name, text: 'ยังไม่ใส่เลขที่บัญชีนายจ้าง' }));
    return list;
  }, [data.loading, data.regs, employees, docs, today, businesses, empBy]);

  const enrolled = data.regs.filter((r) => r.status !== 'ended').length;
  const ready = !data.loading && !!rows;
  const dueTone = !ready || !total ? 'wait' : daysLeft <= 3 ? 'now' : daysLeft <= 7 ? 'soon' : 'wait';
  const tone = !ready ? 'wait' : dueTone === 'now' ? 'now' : todos.length || dueTone === 'soon' ? 'soon' : 'wait';
  useEffect(() => { onTone?.(tone); }, [tone]);
  const dueText = daysLeft > 0 ? `อีก ${daysLeft} วัน` : daysLeft === 0 ? 'วันนี้' : `เลย ${-daysLeft} วัน`;

  return (
    <StackCard icon={ShieldCheck} tone={tone} title="ประกันสังคม" open={open} onToggle={() => setOpen((v) => !v)}
      chips={ready && data.ok ? <>
        {todos.length > 0 && <StatusChip tone="soon" icon={AlertTriangle} label="เรื่องที่ต้องทำ">{todos.length}</StatusChip>}
        <StatusChip tone={dueTone} label="ถึงวันนำส่ง">{dueText}</StatusChip>
      </> : null}>
      {!ready ? <div className="px-5 py-6 text-sm text-stone-500">กำลังโหลด…</div> : !data.ok ? <div className="px-5 py-6 text-sm text-rose-700">โหลดไม่สำเร็จ</div> : (
        <>
          <div className="px-4 py-3.5">
            <div className="text-sm text-stone-600">นำส่งภายใน {dl.day} {MONTH_NAMES[dl.month - 1]}</div>
            <div className="text-3xl font-bold tabular-nums text-stone-800">{fmtMoney(total)} <span className="text-base font-normal text-stone-600">บาท</span></div>
            <div className="text-xs text-stone-500">งวด {MONTH_NAMES[period.month - 1]} · {enrolled} คน</div>
          </div>
          <div className="divide-y divide-stone-200 border-t border-stone-200">
            {perBiz.map((x) => (
              <StackRow key={x.bizId} title={bizName(x.bizId)} value={fmtMoney(x.emp + x.er)}
                sub={<>{x.people} คน · ลูกจ้าง {fmtMoney(x.emp)} · บริษัท {fmtMoney(x.er)}{x.draft > 0 && <span className="text-amber-800"> · ร่าง {x.draft}</span>}{x.noPayroll > 0 && <span className="text-rose-700"> · ยังไม่ทำเงินเดือน {x.noPayroll}</span>}</>} />
            ))}
            {todos.map((t, i) => (
              <StackRow key={`${t.kind}-${t.regId || t.businessId}-${i}`} icon={AlertTriangle} iconClass={t.kind === 'incomplete' ? 'text-yellow-700' : 'text-rose-700'} onClick={() => setView('sso')}
                title={<>{t.who}{t.businessId && t.kind !== 'no_employer_no' && <span className="font-normal text-stone-500"> · {bizName(t.businessId)}</span>}</>} sub={t.text} />
            ))}
            {!todos.length && <StackRow icon={CheckCircle2} iconClass="text-green-700" title="ไม่มีเรื่องค้าง" />}
          </div>
          <StackLink onClick={() => setView('sso')}>เปิดหน้าประกันสังคม</StackLink>
        </>
      )}
    </StackCard>
  );
}

export { SsoDashboardCard };
