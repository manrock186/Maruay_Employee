import { it, expect } from 'vitest';
import { pool2PayBusiness, POOL2_MARKET_ID as M } from './pool2.js';

it('คอมก้อนที่ 2 จ่ายที่เดียว: ตลาดมารวยถ้าอยู่ด้วย (ตั้งแต่ ธ.ค. 69) ไม่งั้นธุรกิจหลัก', () => {
  const at = (emp, year, month) => pool2PayBusiness(emp, { year, month });
  const both = { businessId: 'ใบไม้', additionalBusinessIds: [M] };
  expect([at(both, 2026, 11), at(both, 2026, 12), at(both, 2027, 1)]).toEqual(['ใบไม้', M, M]);
  expect(at({ businessId: 'ฟอเรส', additionalBusinessIds: [] }, 2026, 12)).toBe('ฟอเรส');
  expect(at({ businessId: 'ฟอเรส' }, 2026, 12)).toBe('ฟอเรส');
  expect(at({ businessId: M, additionalBusinessIds: ['ใบไม้'] }, 2026, 12)).toBe(M);
});
