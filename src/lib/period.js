import { useState } from 'react';
import { bkkDate } from './utilityBills.js';

// ============ งวดเดือนที่กำลังทำ — ใช้ร่วมกันทุกหน้าในกลุ่มเงินเดือน ============
// วันที่ 1–5 ยังปิดงานของเดือนก่อนอยู่ → เปิดหน้ามาที่เดือนก่อน · วันที่ 6 เป็นต้นไป = เดือนปัจจุบัน (วันที่ตามเวลาไทย)
// เลือกเดือนเองแล้วเปลี่ยนหน้า/รีเฟรช = อยู่ที่เดือนเดิม · ขึ้นวันใหม่กลับไปใช้ค่าตั้งต้น (กันลืมแล้วทำผิดเดือน)
const CARRY_DAYS = 5;
const KEY = 'payPeriod';

const monthIndex = (p) => p.year * 12 + p.month - 1;
const fromIndex = (i) => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });
const shiftPeriod = (p, n) => fromIndex(monthIndex(p) + n);
const samePeriod = (a, b) => a.year === b.year && a.month === b.month;

const currentPeriod = (now = new Date()) => { const [year, month] = bkkDate(now).split('-').map(Number); return { year, month }; };
const isCarryOver = (now = new Date()) => Number(bkkDate(now).slice(8)) <= CARRY_DAYS;
const defaultPeriod = (now = new Date()) => (isCarryOver(now) ? shiftPeriod(currentPeriod(now), -1) : currentPeriod(now));

// งวดที่ผู้ใช้เลือกเองวันนี้ (null = ยังไม่เลือก)
const pickedPeriod = (now = new Date()) => {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY));
    return p && p.day === bkkDate(now) && Number.isInteger(p.year) && p.month >= 1 && p.month <= 12 ? { year: p.year, month: p.month } : null;
  } catch { return null; }
};
const rememberPeriod = (p, now = new Date()) => {
  try { sessionStorage.setItem(KEY, JSON.stringify({ year: p.year, month: p.month, day: bkkDate(now) })); } catch { /* private mode */ }
};
// fallback = ค่าตั้งต้นเฉพาะหน้า หลังพ้นช่วงต้นเดือน (เช่น ประกันสังคมดูเดือนก่อนเสมอ)
const openingPeriod = (fallback, now = new Date()) => pickedPeriod(now) || (isCarryOver(now) || !fallback ? defaultPeriod(now) : fallback);

// เดือนในรายการให้เลือก ใหม่สุดอยู่บน: เดือนหน้า ๆ อีก ahead เดือน ย้อนถึง ม.ค. ของ 2 ปีก่อน (ขยายให้ครอบเดือนที่เปิดอยู่)
const periodOptions = (value, ahead = 3, now = new Date()) => {
  const cur = currentPeriod(now);
  const max = Math.max(monthIndex(cur) + ahead, monthIndex(value));
  const min = Math.min((cur.year - 2) * 12, monthIndex(value));
  return Array.from({ length: max - min + 1 }, (_, i) => fromIndex(max - i));
};

function usePayPeriod(fallback) {
  const [period, set] = useState(() => openingPeriod(fallback));
  const setPeriod = (p) => { rememberPeriod(p); set({ year: p.year, month: p.month }); };
  return { year: period.year, month: period.month, setPeriod };
}

export { shiftPeriod, samePeriod, currentPeriod, defaultPeriod, openingPeriod, rememberPeriod, periodOptions, usePayPeriod };
