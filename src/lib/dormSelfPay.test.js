import { it, expect } from 'vitest';
import { withoutSelfPayDorm, isEmptyPayroll, DORM_SELF_PAY_BUSINESS_IDS } from './pools.js';

const [FOREST] = DORM_SELF_PAY_BUSINESS_IDS;

it('ค่าห้องของคนสังกัดฟอเรสไม่เข้าตลาดมารวย ธุรกิจอื่นเหมือนเดิม', () => {
  const emps = [{ id: 'f', businessId: FOREST }, { id: 'b', businessId: 'ใบไม้' }, { id: 'm', businessId: 'ตลาด' }];
  expect(withoutSelfPayDorm({ f: 504, b: 456, m: 416 }, emps)).toEqual({ b: 456, m: 416 });
});
it('แถวเปล่า = ไม่มีตัวเลขเลย', () => {
  expect(isEmptyPayroll({ baseSalary: 0, roomFee: 0 }, [])).toBe(true);
  expect(isEmptyPayroll({ baseSalary: 0, roomFee: 504 }, [])).toBe(false);
  expect(isEmptyPayroll({ baseSalary: 0 }, [{ kind: 'bonus_task', amount: 2000 }])).toBe(false);
});
