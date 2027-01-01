// รวมบิล Loyverse ของเดือนหนึ่งเป็นกำไรต่อสินค้า — ให้ผลรูปเดียวกับ parseLoyverseText (ไฟล์ Sales by item)
// บิลขาย = บวก · บิลคืนเงิน = ลบ · บิลที่ยกเลิก = ไม่นับ · เดือนตามวันที่ในบิล เวลาไทย
const EXCLUDE = ['รายวัน']; // ต้องตรงกับ EXCLUDE_KEYWORDS ใน src/lib/commission.js (มีเทสต์คุม)
const r2 = (n) => Math.round((Number(n) + Number.EPSILON * Math.sign(n)) * 100) / 100;
const bkkMonth = (v) => new Date(Date.parse(v) + 7 * 36e5).toISOString().slice(0, 7); // ไทย = UTC+7 ตลอดปี · ไม่ใช้ toLocale เพราะช้ามาก ทำ edge function เกินโควตา CPU

// ช่วงเวลาของเดือนตามเวลาไทย (ISO)
const monthRange = (year, month) => ({ from: new Date(Date.UTC(year, month - 1, 1, -7)).toISOString(), to: new Date(Date.UTC(year, month, 1, -7)).toISOString() });

// asOf (ISO) = นับเฉพาะบิลที่เข้าระบบก่อนเวลานั้น — ใช้ดูว่าถ้าดึงตอนนั้นจะได้เท่าไร
function summarize(receipts, categoryOf, year, month, asOf) {
  const want = `${year}-${String(month).padStart(2, '0')}`;
  const seen = new Set(); const by = new Map(); let count = 0, lastAt = '';
  for (const r of receipts) {
    if (seen.has(r.receipt_number)) continue;
    seen.add(r.receipt_number);
    if (r.cancelled_at || bkkMonth(r.receipt_date || r.created_at) !== want) continue;
    if (asOf && Date.parse(r.created_at) >= Date.parse(asOf)) continue;
    count += 1;
    const at = r.receipt_date || r.created_at; if (at > lastAt) lastAt = at;
    const sign = r.receipt_type === 'REFUND' ? -1 : 1;
    for (const l of r.line_items || []) {
      const name = [l.item_name, l.variant_name ? `(${l.variant_name})` : ''].filter(Boolean).join(' ').trim();
      const key = l.variant_id || name;
      const t = by.get(key) || { name, category: categoryOf(l.item_id) || '', qty: 0, net: 0, cost: 0 };
      const addedTax = (l.line_taxes || []).filter((x) => x.type === 'ADDED').reduce((s, x) => s + Number(x.money_amount || 0), 0);
      if (sign > 0) t.qty += Number(l.quantity || 0); // จำนวนไม่หักบิลคืนเงิน เหมือนคอลัมน์ Items sold ในไฟล์
      t.net += sign * (Number(l.total_money || 0) - addedTax);
      t.cost += sign * Number(l.cost_total || 0);
      by.set(key, t);
    }
  }
  const items = [], excluded = [];
  for (const t of by.values()) {
    const net = r2(t.net), cost = r2(t.cost);
    const it = { name: t.name, qty: r2(t.qty), net, cost, profit: r2(net - cost) };
    if (!it.qty && !net && !cost) continue;
    (EXCLUDE.some((k) => t.name.includes(k) || t.category.includes(k)) ? excluded : items).push(it);
  }
  items.sort((a, b) => a.name.localeCompare(b.name, 'th'));
  const sum = (list) => list.reduce((a, x) => ({ qty: r2(a.qty + x.qty), net: r2(a.net + x.net), cost: r2(a.cost + x.cost), profit: r2(a.profit + x.profit) }), { qty: 0, net: 0, cost: 0, profit: 0 });
  return { items, totals: sum(items), excluded, excludedTotals: sum(excluded), receipts: count, lastAt: lastAt || null };
}

export { EXCLUDE, monthRange, summarize };
