import React, { useEffect, useRef, useState } from 'react';
import { MailSearch, Loader2 } from 'lucide-react';
import { COOLDOWN_SEC, runResult, startError, timeText } from '../lib/utilityMail.js';
import { utilityMail } from '../lib/utilityMailDb.js';

// ============ ปุ่ม "เช็กบิลตอนนี้" บนการ์ดบิลน้ำไฟ (เจ้าของเท่านั้น) ============
// กด → เปิดรอบเช็ก → ถามผลทุก 2 วินาทีจนจบ · เปิดหน้านี้ค้างไว้ระหว่างมีรอบทำงาน (เช่น รอบ 10:20 น.) ก็เห็นว่ากำลังเช็ก
const TONE = { ok: 'bg-green-50 text-green-900', none: 'bg-stone-100 text-stone-700', warn: 'bg-violet-50 text-violet-900', bad: 'bg-rose-50 text-rose-900' };
const POLL_MS = 2000, GIVE_UP_MS = 6.5 * 60000;

function useUtilityMailCheck(enabled, onDone) {
  const [state, setState] = useState(null);     // { linked, last } · null = ยังไม่รู้หรือยังไม่เปิดใช้
  const [runId, setRunId] = useState(null);
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState(null);
  const [wait, setWait] = useState(0);
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    if (!enabled) return undefined;
    let off = false;
    utilityMail.buttonState().then((s) => { if (off || !s) return; setState(s); if (s.running) setRunId(s.running.id); });
    return () => { off = true; };
  }, [enabled]);

  useEffect(() => {
    if (!runId) return undefined;
    let off = false, timer; const t0 = Date.now();
    const tick = async () => {
      const run = await utilityMail.run(runId);
      if (off) return;
      if (run && run.status !== 'running') {
        setRunId(null); setResult(runResult(run));
        if (run.status === 'done') { setState((s) => ({ ...s, last: run })); setWait(Math.max(0, COOLDOWN_SEC - Math.floor((Date.now() - new Date(run.startedAt)) / 1000))); }
        done.current?.();
      } else if (Date.now() - t0 > GIVE_UP_MS) { setRunId(null); setResult(runResult({ status: 'failed' })); }
      else timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => { off = true; clearTimeout(timer); };
  }, [runId]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const start = async () => {
    setStarting(true); setResult(null);
    const r = await utilityMail.start();
    setStarting(false);
    if (r?.ok) setRunId(r.runId);
    else if (r?.code === 'wait') setWait(Math.max(1, Number(r.seconds) || COOLDOWN_SEC));
    else setResult({ tone: 'bad', title: startError(r), lines: [] });
  };
  return { state, busy: starting || !!runId, result, wait, start };
}

function CheckButton({ check }) {
  const { state, busy, wait, start } = check;
  if (!state) return null;
  if (!state.linked) return <span className="text-xs text-stone-500">ยังไม่ได้เชื่อมกับเมล ตั้งค่าได้ที่หน้าตั้งค่า</span>;
  return (
    <button type="button" onClick={start} disabled={busy || wait > 0} className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap disabled:bg-stone-200 disabled:text-stone-600">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MailSearch className="w-4 h-4" />}
      {busy ? 'กำลังเช็กเมล…' : wait > 0 ? `เช็กได้อีกใน ${wait} วินาที` : 'เช็กบิลตอนนี้'}
    </button>
  );
}
const lastCheckText = (check) => (check.state?.linked ? (check.state.last ? `เช็กเมลล่าสุด ${timeText(check.state.last.finishedAt)}` : 'ยังไม่เคยเช็กเมลจากแอป') : '');

function CheckResult({ result }) {
  if (!result) return null;
  return (
    <div role="status" className={`px-5 py-3 border-t border-stone-100 text-sm ${TONE[result.tone]}`}>
      <div className="font-semibold">{result.title}</div>
      {result.lines.length > 0 && <ul className="mt-1 space-y-1 list-disc pl-5">{result.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

export { useUtilityMailCheck, CheckButton, CheckResult, lastCheckText };
