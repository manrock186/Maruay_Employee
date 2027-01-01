import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { EXCLUDE, monthRange, summarize } from '../../supabase/functions/loyverse-profit/profit.js';
import { EXCLUDE_KEYWORDS, LOYVERSE_BUSINESS_ID, parseLoyverseText } from './commission.js';

const line = (item_name, quantity, total_money, cost_total, o = {}) => ({ item_id: item_name, variant_id: item_name, item_name, quantity, total_money, cost_total, ...o });
const sale = (n, receipt_date, line_items, o = {}) => ({ receipt_number: n, receipt_type: 'SALE', receipt_date, created_at: receipt_date, line_items, ...o });
const run = (rs, asOf) => summarize(rs, (id) => (id === 'แผงพิเศษ' ? 'ค่าเช่ารายวัน' : ''), 2026, 12, asOf);

describe('กำไร POS จากบิล Loyverse', () => {
  it('ขายบวก คืนเงินลบ ยกเลิกไม่นับ บิลซ้ำนับครั้งเดียว ตัดรายวันทั้งชื่อและหมวด', () => {
    const a = sale('1', '2026-12-05T03:00:00Z', [line('จาน', 10, 1800, 400), line('รายวัน', 1, 150, 0), line('แผงพิเศษ', 1, 99, 0), line('ถ้วยฟรี', 2, 0, 40)]);
    const r = run([a, a, sale('2', '2026-12-06T03:00:00Z', [line('จาน', 1, 180, 40)], { receipt_type: 'REFUND' }), sale('3', '2026-12-06T03:00:00Z', [line('จาน', 5, 900, 200)], { cancelled_at: '2026-12-06T04:00:00Z' })]);
    expect(r.items).toEqual([{ name: 'จาน', qty: 10, net: 1620, cost: 360, profit: 1260 }, { name: 'ถ้วยฟรี', qty: 2, net: 0, cost: 40, profit: -40 }]);
    expect([r.totals.profit, r.excludedTotals.profit, r.receipts]).toEqual([1220, 249, 2]);
  });
  it('เดือนตามเวลาไทย', () => {
    const at = (d) => run([sale('1', d, [line('จาน', 1, 180, 40)])]).items.length;
    expect([at('2026-11-30T16:59:59Z'), at('2026-11-30T17:00:00Z'), at('2026-12-31T16:59:59Z'), at('2026-12-31T17:00:00Z')]).toEqual([0, 1, 1, 0]);
    expect(monthRange(2026, 12)).toEqual({ from: '2026-11-30T17:00:00.000Z', to: '2026-12-31T17:00:00.000Z' });
  });
  it('ผลรูปเดียวกับไฟล์ CSV', () => {
    const csv = parseLoyverseText('Item name,Category,Items sold,Net sales,Cost of goods,Gross profit\nจาน,ภาชนะ,10,1800,400,1400\nรายวัน,ค่าเช่า,1,150,0,150');
    const api = run([sale('1', '2026-12-05T03:00:00Z', [line('จาน', 10, 1800, 400), line('รายวัน', 1, 150, 0)])]);
    for (const k of ['items', 'totals', 'excluded', 'excludedTotals']) expect(api[k]).toEqual(csv[k]);
  });
  it('ค่าที่ต้องตรงกันระหว่างแอป ฟังก์ชัน และฐานข้อมูล', () => {
    expect(EXCLUDE).toEqual(EXCLUDE_KEYWORDS);
    const src = fs.readFileSync('supabase/functions/loyverse-profit/index.ts', 'utf8');
    expect(src).toContain(`BUSINESS_ID = '${LOYVERSE_BUSINESS_ID}'`);
    expect(src).toContain("TEST_HASH = ''");
    expect(fs.readFileSync('docs/loyverse_profit.sql', 'utf8')).toContain(LOYVERSE_BUSINESS_ID);
  });
});
