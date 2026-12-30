import React from 'react';
import { Menu } from 'lucide-react';

// ============ แถบเมนูล่าง (มือถือ/แท็บเล็ตเท่านั้น — จอคอมใช้เมนูข้าง) ============
// เมนูที่ใช้บ่อยกดได้ในครั้งเดียวด้วยนิ้วโป้ง · รายการมาจาก navItems.js (สิทธิ์เดียวกับเมนูข้าง)
function BottomNav({ tabs, view, setView, onMenu, menuBadge = 0 }) {
  const inTabs = tabs.some((t) => t.id === view);
  const cls = (active) => `relative min-h-[60px] flex flex-col items-center justify-center gap-0.5 px-1 text-2xs ${active ? 'text-emerald-800 font-semibold' : 'text-stone-600'}`;
  const Mark = ({ active }) => (active ? <span className="absolute top-0 inset-x-3 h-[3px] rounded-b-full bg-emerald-800" aria-hidden="true" /> : null);
  const Dot = ({ n }) => (n > 0 ? <span className="absolute -top-1 left-1/2 ml-1.5 min-w-[18px] h-[18px] px-1 text-2xs leading-none font-bold rounded-full flex items-center justify-center bg-rose-600 text-white">{n}</span> : null);
  return (
    <nav aria-label="เมนูหลัก" className="lg:hidden shrink-0 bg-white border-t border-stone-200 grid grid-flow-col auto-cols-fr z-30">
      {tabs.map((t) => {
        const Icon = t.icon;
        const active = view === t.id;
        return (
          <button key={t.id} type="button" onClick={() => setView(t.id)} aria-current={active ? 'page' : undefined} className={cls(active)}>
            <Mark active={active} />
            <span className="relative"><Icon className="w-6 h-6" strokeWidth={active ? 2.4 : 2} /><Dot n={t.badge} /></span>
            <span className="whitespace-nowrap">{t.label}</span>
          </button>
        );
      })}
      <button type="button" onClick={onMenu} className={cls(!inTabs)}>
        <Mark active={!inTabs} />
        <span className="relative"><Menu className="w-6 h-6" strokeWidth={inTabs ? 2 : 2.4} /><Dot n={menuBadge} /></span>
        <span>เมนู</span>
      </button>
    </nav>
  );
}

export { BottomNav };
