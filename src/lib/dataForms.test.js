import { describe, it, expect } from 'vitest';
import { changeVsPrev, bigChanges, normalizeFields } from './dataForms.js';

describe('changeVsPrev', () => {
  it('เตือนเมื่อต่างเกิน 50%', () => {
    expect(changeVsPrev('19800', '193550')).toEqual({ cur: 19800, prev: 193550, pct: -90 });
    expect(changeVsPrev('1980000', '193550').pct).toBe(923);
  });
  it('ไม่เตือนเมื่อต่างไม่เกิน 50% / ว่าง / เดือนก่อนเป็น 0', () => {
    expect(changeVsPrev('198000', '193550')).toBeNull();
    expect(changeVsPrev('290325', '193550')).toBeNull(); // +50% พอดี ไม่เกิน
    expect(changeVsPrev('', '193550')).toBeNull();
    expect(changeVsPrev('5000', '')).toBeNull();
    expect(changeVsPrev('5000', '0')).toBeNull();
  });
  it('ยอดเป็น 0 ทั้งที่เดือนก่อนมี = เตือน', () => {
    expect(changeVsPrev('0', '1000').pct).toBe(-100);
  });
});

describe('bigChanges', () => {
  const fields = normalizeFields([
    { key: 'p2_revenue', type: 'table', label: 'รายได้', columns: [{ key: 'revenue', type: 'number', label: 'รายได้รวม' }], rows: [{ key: 'bmr', label: 'ตึก A' }, { key: 'bbm', label: 'ตึก B' }] },
    { key: 'moves', type: 'table', label: 'เข้า-ออก', columns: [{ key: 'in_price', type: 'number' }], rows: [] },
    { key: 'sign', type: 'number', label: 'ไฟป้าย' },
  ]);
  it('เจอรายได้ที่พิมพ์ศูนย์ขาด — ข้ามตารางเพิ่มแถวเอง', () => {
    const cur = { p2_revenue: { bmr: { revenue: '19800' }, bbm: { revenue: '295100' } }, moves: [{ in_price: '9000' }], sign: '6920' };
    const prev = { p2_revenue: { bmr: { revenue: '193550' }, bbm: { revenue: '307750' } }, moves: [{ in_price: '1000' }], sign: '6712' };
    expect(bigChanges(fields, cur, prev)).toEqual([{ label: 'รายได้ — ตึก A', cur: 19800, prev: 193550, pct: -90 }]);
  });
  it('ไม่มีข้อมูลเดือนก่อน = ไม่เตือน', () => {
    expect(bigChanges(fields, { sign: '100' }, undefined)).toEqual([]);
  });
});
