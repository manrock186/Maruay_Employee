import { describe, it, expect } from 'vitest';
import { EMPLOYEE_LITE_COLUMNS, fillMissing, photoPatch } from './employeeColumns.js';
import { stripEmployeePay } from './order.js';

describe('EMPLOYEE_LITE_COLUMNS', () => {
  it('ไม่มี photo และไม่มีชื่อซ้ำ', () => {
    const cols = EMPLOYEE_LITE_COLUMNS.split(',');
    expect(cols).not.toContain('photo');
    expect(new Set(cols).size).toBe(cols.length);
    expect(cols).toContain('id');
  });
});

describe('fillMissing', () => {
  it('เติมรูปให้แถวที่ยังไม่มี', () => {
    const rows = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    const out = fillMissing(rows, [{ id: 'a', name: 'A', photo: 'data:x' }]);
    expect(out[0]).toEqual({ id: 'a', name: 'A', photo: 'data:x' });
    expect(out[1]).toBe(rows[1]);
  });
  it('ค่าที่มีอยู่แล้วชนะ (ไม่เอาข้อมูลเก่ามาทับที่เพิ่งบันทึก)', () => {
    const out = fillMissing([{ id: 'a', name: 'ใหม่', photo: 'new' }], [{ id: 'a', name: 'เก่า', photo: 'old' }]);
    expect(out[0]).toEqual({ id: 'a', name: 'ใหม่', photo: 'new' });
  });
  it('photo = null ที่มีในแถว (ลบรูปแล้ว) ไม่ถูกเติมรูปเก่ากลับ', () => {
    const out = fillMissing([{ id: 'a', photo: null }], [{ id: 'a', photo: 'old' }]);
    expect(out[0].photo).toBeNull();
  });
  it('ไม่มีอะไรเปลี่ยน → คืน array เดิม', () => {
    const rows = [{ id: 'a', photo: 'p' }];
    expect(fillMissing(rows, [{ id: 'a', photo: 'p' }])).toBe(rows);
    expect(fillMissing(rows, [])).toBe(rows);
  });
  it('strip: คนไม่มีสิทธิ์เงินเดือนไม่ได้ field เงินกลับมาจากแถวเต็ม', () => {
    const out = fillMissing([{ id: 'a', name: 'A' }], [{ id: 'a', name: 'A', photo: 'p', baseSalary: 15000, roomFee: 500 }], stripEmployeePay);
    expect(out[0]).toEqual({ id: 'a', name: 'A', photo: 'p' });
  });
  it('เติมคอลัมน์ใหม่ที่ลืมใส่ใน EMPLOYEE_LITE_COLUMNS ได้ด้วย', () => {
    const out = fillMissing([{ id: 'a' }], [{ id: 'a', newCol: 1 }]);
    expect(out[0].newCol).toBe(1);
  });
});

describe('photoPatch', () => {
  it('คนใหม่ ส่งรูปเสมอ', () => {
    expect(photoPatch(null, 'p')).toEqual({ photo: 'p' });
    expect(photoPatch(undefined, '')).toEqual({ photo: '' });
  });
  it('แก้ไข รูปเดิม ไม่ส่ง photo', () => {
    expect(photoPatch({ id: 'a', photo: 'p' }, 'p')).toEqual({});
  });
  it('แก้ไขตอนรูปยังโหลดไม่เสร็จ (photo undefined) แล้วไม่ได้แตะรูป → ไม่ส่ง (ไม่ลบรูปเดิม)', () => {
    expect(photoPatch({ id: 'a' }, '')).toEqual({});
  });
  it('เปลี่ยนรูป / ลบรูป → ส่ง', () => {
    expect(photoPatch({ id: 'a', photo: 'p' }, 'q')).toEqual({ photo: 'q' });
    expect(photoPatch({ id: 'a', photo: 'p' }, '')).toEqual({ photo: '' });
  });
});
