import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, ChevronRight, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { MONTH_NAMES, fmtMoney } from '../lib/payroll.js';
import { dispName } from '../lib/format.js';
import { ssoTodos, remitDeadline, registrationFor } from '../lib/socialSecurity.js';
import { FoldCard } from '../ui/index.jsx';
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

function SsoDashboardCard({ businesses, employees, setView }) {
  const data = useSso();
  const [open, setOpen] = useState(false); // มือถือ: กาง/พับ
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
  const urgent = daysLeft <= 3;

  return (
    <FoldCard open={open} onToggle={() => setOpen((v) => !v)} title="ประกันสังคม" icon={ShieldCheck}
      summary={data.loading || !rows ? 'กำลังโหลด…' : `ต้องส่ง ${fmtMoney(total)} บาท ภายใน ${dl.day} ${MONTH_NAMES[dl.month - 1]}${todos.length ? ` · ต้องทำ ${todos.length} เรื่อง` : ''}`}
      right={<button onClick={() => setView('sso')} className="text-sm font-medium text-emerald-700 hover:text-emerald-900 flex items-center gap-0.5 whitespace-nowrap">เปิดหน้าประกันสังคม <ChevronRight className="w-4 h-4" /></button>}>
      {data.loading || !rows ? <div className="px-5 py-6 text-sm text-stone-400">กำลังโหลด…</div> : !data.ok ? <div className="px-5 py-6 text-sm text-rose-700">โหลดข้อมูลประกันสังคมไม่สำเร็จ</div> : (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-stone-100">
          {/* ยอดนำส่ง */}
          <div className="p-5">
            <div className="text-sm text-stone-500">ยอดนำส่ง สปส. งวด {MONTH_NAMES[period.month - 1]} {period.year + 543}</div>
            <div className="text-3xl font-bold text-stone-800 mt-1">{fmtMoney(total)} <span className="text-base font-normal text-stone-500">บาท</span></div>
            <div className={`mt-1 text-sm font-medium flex items-center gap-1 ${urgent ? 'text-rose-700' : 'text-stone-600'}`}>
              <Clock className="w-4 h-4" />ส่งภายใน {dl.day} {MONTH_NAMES[dl.month - 1]}{daysLeft > 0 ? ` · อีก ${daysLeft} วัน` : daysLeft === 0 ? ' · วันนี้' : ` · เลยมา ${-daysLeft} วัน`}
            </div>
            {perBiz.length > 0 ? (
              <div className="mt-3 space-y-1.5">
                {perBiz.map((x) => (
                  <div key={x.bizId} className="text-sm flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-stone-700 truncate">{bizName(x.bizId)}</div>
                      <div className="text-xs text-stone-400">{x.people} คน · ลูกจ้าง {fmtMoney(x.emp)} + บริษัท {fmtMoney(x.er)}
                        {x.draft > 0 && <span className="text-amber-700"> · ร่าง {x.draft}</span>}
                        {x.noPayroll > 0 && <span className="text-rose-700"> · ยังไม่ทำเงินเดือน {x.noPayroll} คน</span>}
                      </div>
                    </div>
                    <div className="font-semibold text-stone-800 whitespace-nowrap">{fmtMoney(x.emp + x.er)}</div>
                  </div>
                ))}
              </div>
            ) : <div className="mt-3 text-sm text-stone-400">ยังไม่มียอดประกันสังคมในงวดนี้</div>}
            <div className="mt-3 text-xs text-stone-400">มีประกันสังคมอยู่ {enrolled} คน</div>
          </div>
          {/* ต้องทำ */}
          <div className="p-5">
            <div className="text-sm text-stone-500 mb-2">เรื่องที่ต้องทำ</div>
            {todos.length === 0 ? (
              <div className="flex items-center gap-2 text-emerald-700 text-sm"><CheckCircle2 className="w-5 h-5" />ไม่มีเรื่องค้าง</div>
            ) : (
              <div className="space-y-1.5">
                {todos.map((t, i) => (
                  <button key={`${t.kind}-${t.regId || t.businessId}-${i}`} onClick={() => setView('sso')} className="w-full flex items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50">
                    <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${t.kind === 'incomplete' ? 'text-amber-500' : 'text-rose-600'}`} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-800">{t.who}{t.businessId && t.kind !== 'no_employer_no' ? <span className="font-normal text-stone-400"> · {bizName(t.businessId)}</span> : ''}</div>
                      <div className="text-xs text-stone-500">{t.text}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </FoldCard>
  );
}

export { SsoDashboardCard };
