import { describe, it, expect } from 'vitest';
import { MAIN_DOC_TYPES, newDoc, toFormDoc, docsOf, docsError, diffDocs, daysLeft, expiryStatus, latestDocs, docAlerts, docOfAlert } from './employeeDocs.js';

const today = new Date(2026, 11, 25, 15, 30);
const doc = (id, docType, extra = {}) => ({ ...newDoc(docType, id), ...extra });

describe('docsError', () => {
  it('อื่นๆ ต้องมีชื่อ · วันหมดห้ามก่อนวันเริ่ม', () => {
    expect(docsError([], [doc('1', 'other', { endDate: '2027-01-01' })])).toMatch('พิมพ์ชื่อ');
    expect(docsError([], [doc('1', 'passport', { startDate: '2027-01-02', endDate: '2027-01-01' })])).toMatch('ก่อนวันเริ่ม');
    expect(docsError([], [doc('1', 'other', { title: 'ใบรับรองแพทย์' })])).toBe(null);
  });
  it('แถวใหม่ที่ยังไม่ได้กรอกอะไร ไม่ขวางการบันทึก', () => {
    expect(docsError([], [doc('1', 'other'), doc('2', 'home_card')])).toBe(null);
  });
});

describe('diffDocs', () => {
  const a = doc('a', 'passport', { files: ['p1', 'p2'], endDate: '2030-01-01' });
  const b = doc('b', 'work_permit', { files: ['w1'] });
  it('ไม่แก้อะไร = ไม่เขียนอะไร', () => {
    expect(diffDocs([a, b], [{ ...a }, { ...b }])).toEqual({ upserts: [], deletes: [], removedFiles: [], changed: false });
  });
  it('เขียนเฉพาะแถวที่เปลี่ยน และข้ามแถวใหม่ที่ว่าง', () => {
    const b2 = { ...b, startDate: '2026-01-01' };
    const r = diffDocs([a, b], [a, b2, doc('c', 'home_card')]);
    expect(r.upserts).toEqual([b2]);
    expect(r.deletes).toEqual([]);
  });
  it('แถวเดิมที่ไม่มีข้อมูล (เคยกด "ทำบัตรแล้ว" เฉยๆ) ไม่ถูกลบ', () => {
    const empty = doc('e', 'work_permit');
    expect(diffDocs([empty], [{ ...empty }]).changed).toBe(false);
  });
  it('เอาแถว/ไฟล์ออก → คืนรายชื่อไฟล์ที่ไม่เหลือที่ใช้', () => {
    const r = diffDocs([a, b], [{ ...a, files: ['p2'] }]);
    expect(r.deletes).toEqual(['b']);
    expect(r.removedFiles).toEqual(['p1', 'w1']);
  });
  it('เปลี่ยนชนิดเอกสาร ไฟล์ยังอยู่', () => {
    const r = diffDocs([b], [{ ...b, docType: 'home_card' }]);
    expect(r.upserts).toHaveLength(1);
    expect(r.removedFiles).toEqual([]);
  });
});

describe('วันหมดอายุ', () => {
  it('นับวันตามปฏิทิน ไม่ขึ้นกับเวลา', () => {
    expect(daysLeft('2026-12-25', today)).toBe(0);
    expect(daysLeft('2026-12-26', today)).toBe(1);
    expect(daysLeft('2026-12-11', today)).toBe(-14);
    expect(daysLeft('', today)).toBe(null);
  });
  it('สีตามช่วงเตือน', () => {
    expect(expiryStatus('', 2, today).tone).toBe('none');
    expect(expiryStatus('2026-12-11', 2, today).tone).toBe('bad');
    expect(expiryStatus('2027-02-25', 2, today).tone).toBe('warn');
    expect(expiryStatus('2027-02-26', 2, today).tone).toBe('ok');
  });
});

describe('แจ้งเตือน', () => {
  const emp = { id: 'e1', nationality: 'myanmar', nickname: 'ทดสอบ', businessId: 'b', zoneId: null };
  const row = (id, docType, endDate, title) => ({ id, employeeId: 'e1', docType, endDate, title, files: [] });
  it('มีเล่มใหม่แล้วไม่เตือนเล่มเก่า', () => {
    const rows = [row('1', 'passport', '2026-01-01'), row('2', 'passport', '2031-01-01')];
    expect(latestDocs(rows).map((d) => d.id)).toEqual(['2']);
    expect(docAlerts([emp], rows, 2, today)).toEqual([]);
  });
  it('dedupeKey ของพาสปอร์ต/ใบอนุญาตเหมือนเดิม · อื่นๆ แยกตามเอกสาร', () => {
    const rows = [row('1', 'work_permit', '2026-12-11'), row('2', 'home_card', '2027-01-10'), row('3', 'other', '2027-01-11', 'นัดรายงานตัว')];
    const out = docAlerts([emp], rows, 2, today);
    expect(out.map((n) => n.dedupeKey)).toEqual(['permit_expiry:e1', 'homecard_expiry:e1', 'otherdoc_expiry:e1:3']);
    expect(out[0].severity).toBe('urgent');
    expect(out[2].body).toBe('ทดสอบ — นัดรายงานตัว · เหลือ 17 วัน');
    expect(out.map((n) => docOfAlert(n, rows)?.id)).toEqual(['1', '2', '3']);
  });
  it('บัตรสีชมพู: ไม่มีก็ไม่นับว่าขาด แต่ถ้าใส่วันหมดไว้ก็เตือน', () => {
    expect(MAIN_DOC_TYPES.map((t) => t.value)).toEqual(['passport', 'home_card', 'work_permit']);
    expect(docAlerts([emp], [row('1', 'pink_card', null)], 2, today)).toEqual([]);
    expect(docAlerts([emp], [row('1', 'pink_card', '2027-01-10')], 2, today)[0].dedupeKey).toBe('pinkcard_expiry:e1');
  });
  it('คนไทยไม่ถูกเตือนจากตารางนี้', () => {
    expect(docAlerts([{ ...emp, nationality: 'thai' }], [row('1', 'passport', '2026-01-01')], 2, today)).toEqual([]);
  });
});

describe('docsOf / toFormDoc', () => {
  it('เรียงตามชนิด และแปลง null เป็นช่องว่าง', () => {
    const rows = [{ id: '2', employeeId: 'x', docType: 'work_permit' }, { id: '1', employeeId: 'x', docType: 'passport', files: ['f'], startDate: null, endDate: '2030-01-01', title: null }, { id: '3', employeeId: 'y', docType: 'passport' }];
    expect(docsOf(rows, 'x').map((d) => d.id)).toEqual(['1', '2']);
    expect(toFormDoc(rows[1])).toEqual({ id: '1', docType: 'passport', title: '', files: ['f'], startDate: '', endDate: '2030-01-01' });
  });
});
