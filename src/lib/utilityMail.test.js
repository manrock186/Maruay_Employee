import { describe, it, expect } from 'vitest';
import { recipientError, runResult, startError, timeText, SCRIPT_URL } from './utilityMail.js';

const T = '2026-12-29';
const it1 = (o) => ({ site: 'ก', kind: 'electric', label: '1', year: 2026, month: 12, amount: 10, due: '2027-01-08', ...o });

describe('recipientError', () => {
  const ok = { name: 'ทดสอบ', email: 'a@example.com', again: 'A@example.com ' };
  it('อีเมลใหม่ต้องพิมพ์ซ้ำให้ตรง', () => {
    expect(recipientError(ok, null)).toBe('');
    expect(recipientError({ ...ok, again: 'b@example.com' }, null)).toBe('อีเมล 2 ช่องไม่ตรงกัน');
    expect(recipientError({ ...ok, again: '' }, { id: 1, email: 'old@example.com' })).toBe('อีเมล 2 ช่องไม่ตรงกัน');
  });
  it('แก้แค่ชื่อ ไม่ต้องพิมพ์อีเมลซ้ำ', () => expect(recipientError({ ...ok, again: '' }, { id: 1, email: 'a@example.com' })).toBe(''));
  it('ชื่อว่าง อีเมลผิดรูปแบบ อีเมลซ้ำในที่เดียวกัน', () => {
    expect(recipientError({ ...ok, name: ' ' }, null)).toBe('ใส่ชื่อผู้รับก่อน');
    for (const e of ['a@b', 'a@b.com,c@d.com', 'a b@c.com', '<a@b.com>']) expect(recipientError({ ...ok, email: e, again: e }, null)).toBe('อีเมลนี้ไม่ถูกรูปแบบ');
    expect(recipientError(ok, null, [{ id: 2, email: 'a@example.com' }])).toBe('ที่นี่มีอีเมลนี้อยู่แล้ว');
  });
});

describe('runResult', () => {
  it('ไม่มีอะไรใหม่ (รวมเมลที่รู้อยู่แล้ว)', () => expect(runResult({ status: 'done', items: [it1({ type: 'same' })] }, T)).toMatchObject({ tone: 'none', lines: [] }));
  it('บิลใหม่และใบเสร็จ', () => {
    const r = runResult({ status: 'done', items: [it1({ type: 'bill' }), it1({ type: 'paid', kind: 'water', paid: '2026-12-29' })] }, T);
    expect(r).toMatchObject({ tone: 'ok', title: 'เจอของใหม่ 2 รายการ บันทึกในแอปแล้ว' });
    expect(r.lines).toEqual(['ก ค่าไฟ 1 เดือน ธ.ค. 69 บิลใหม่ ครบกำหนด 8 ม.ค. 70', 'ก ค่าน้ำ 1 เดือน ธ.ค. 69 จ่ายแล้ว 29 ธ.ค.']);
  });
  it('อ่านไม่ชัด/ยืนยันผู้ส่งไม่ได้ ต้องบอกว่าไม่ได้บันทึก', () => {
    const r = runResult({ status: 'done', items: [{ type: 'untrusted', mail: 'bill', site: null, kind: null, label: null }, it1({ type: 'unclear', year: undefined, month: undefined })] }, T);
    expect(r.tone).toBe('warn');
    expect(r.lines.every((l) => l.includes('ไม่ได้บันทึก'))).toBe(true);
    expect(r.lines.join()).not.toMatch(/null|undefined|NaN/);
  });
  it('รอบล้ม บอกเหตุผลที่รู้', () => {
    expect(runResult({ status: 'failed', error: 'script_access', items: [] }, T)).toMatchObject({ tone: 'bad', title: 'เช็กไม่สำเร็จ' });
    expect(runResult({ status: 'failed', error: 'script: xyz' }, T).lines[0]).not.toContain('xyz');
  });
});

it('startError / เวลาไทย / ลิงก์สคริปต์', () => {
  expect(startError({ code: 'no_script' })).toContain('หน้าตั้งค่า');
  expect(startError(null)).toBeTruthy();
  expect(timeText('2026-12-30T03:21:00Z', T)).toBe('30 ธ.ค. 10:21 น.');
  expect(SCRIPT_URL.test('https://script.google.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAAAA/exec')).toBe(true);
  for (const u of ['http://script.google.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAAAA/exec', 'https://script.google.com.evil.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAAAA/exec', 'https://script.google.com/macros/s/AKfycbxAAAAAAAAAAAAAAAAAAAA/dev']) expect(SCRIPT_URL.test(u)).toBe(false);
});
