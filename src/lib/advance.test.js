import { it, expect } from 'vitest';
import { advanceDiff, fillAdvance } from './pools.js';

const adv = (amount, label = 'เบิกล่วงหน้า') => ({ kind: 'advance', label, amount });
const task = { kind: 'bonus_task', label: 'งาน', amount: 466.67 };

it('เทียบยอดเบิกรวมกับหน้าเบิกเงิน', () => {
  expect(advanceDiff(2000, [task])).toEqual({ from: 0, to: 2000 });
  expect(advanceDiff(2000, [adv(500), adv(1500, 'เบิกกลางเดือน')])).toBeNull();
  expect(advanceDiff(2000, [adv(3000)])).toEqual({ from: 3000, to: 2000 });
  expect(advanceDiff(undefined, [adv(3000)])).toBeNull(); // ไม่มีในหน้าเบิกเงิน = ใส่เองในเงินเดือน ไม่เตือน
});
it('เติมเฉพาะส่วนที่ขาด ไม่หักซ้ำ ไม่แตะรายการอื่น', () => {
  expect(fillAdvance([task], 2000)).toEqual([task, adv(2000)]);
  expect(fillAdvance([adv(500), task], 2000)).toEqual([task, adv(2000)]);
  const named = adv(1500, 'เบิกกลางเดือน');
  expect(fillAdvance([named], 2000)).toEqual([named, adv(500)]);
  expect(fillAdvance([adv(2500, 'เบิกกลางเดือน')], 2000)).toEqual([adv(2500, 'เบิกกลางเดือน')]);
});
