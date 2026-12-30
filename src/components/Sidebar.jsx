import React, { useState, useEffect } from 'react';
import { Users, LogOut, X, Eye, User, Crown, ChevronDown } from 'lucide-react';
import { supabase } from '../supabase.js';
import { ThemePicker } from './ThemePicker.jsx';
import { PushToggle } from './PushToggle.jsx';

// ตัวเลขแจ้งเตือนท้ายเมนู (เช่น ฟอร์มที่ยังไม่ส่งเดือนนี้)
const Badge = ({ n, active }) => (n > 0 ? <span className={`min-w-[22px] h-[22px] px-1.5 text-2xs font-bold rounded-full flex items-center justify-center ${active ? 'bg-emerald-950 text-amber-400' : 'bg-rose-600 text-white'}`}>{n}</span> : null);

// ============ SIDEBAR ============
// จอคอม = เมนูข้างค้างไว้ · มือถือ = เลื่อนออกมาเมื่อกดปุ่ม "เมนู" ที่แถบล่าง (รวมทุกเมนู + เลือกธุรกิจ + ธีม + ออกจากระบบ · เลื่อนทั้งแผ่น)
function Sidebar({ view, setView, profile, groups, businesses, accessibleBiz, activeBusinessId, setActiveBusinessId, onThemeChange, myFormCount = 0, open, onClose }) {
  const { isOwner, isBM, isZM, isViewer } = profile;
  const roleLabel = isOwner ? 'เจ้าของระบบ' : isBM ? 'หัวหน้าธุรกิจ' : isZM ? 'หัวหน้าโซน' : isViewer ? 'ผู้ดู' : 'รออนุมัติ';
  const RoleIcon = isOwner ? Crown : isViewer ? Eye : User;
  // กลุ่ม "เงินเดือน" พับ/กางได้ · จอคอมเริ่มแบบพับ · มือถือเริ่มแบบกาง (เลื่อนดูได้ ไม่ต้องกดหา)
  const inPayGroup = groups.some((g) => g.collapsible && g.items.some((i) => i.id === view));
  const [payOpen, setPayOpen] = useState(() => inPayGroup || (typeof window !== 'undefined' && window.innerWidth < 1024));
  // เปิดหน้าในกลุ่ม (เช่น กดจากแจ้งเตือน/ภาพรวม) → กางให้เห็นว่าอยู่ตรงไหน
  useEffect(() => { if (inPayGroup) setPayOpen(true); }, [inPayGroup]);

  const navClick = (id) => {
    setView(id);
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) onClose?.();
  };

  const row = (active) => `w-full min-h-[48px] lg:min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-lg text-base lg:text-sm text-left transition-colors ${active ? 'bg-amber-500 text-emerald-950 font-semibold' : 'text-emerald-50 hover:bg-emerald-900 hover:text-white'}`;
  const activeBiz = activeBusinessId ? businesses.find((b) => b.id === activeBusinessId) : null;

  return (
    <aside className={`w-[86vw] max-w-[340px] lg:w-64 bg-emerald-950 text-emerald-50 flex flex-col h-app overflow-y-auto lg:overflow-visible z-50 transition-transform duration-200 ease-out
      fixed inset-y-0 left-0 ${open ? 'translate-x-0' : '-translate-x-full invisible lg:visible'}
      lg:static lg:z-auto lg:translate-x-0 ${open ? 'lg:flex' : 'lg:hidden'}`}>
      <div className="px-4 py-3.5 border-b border-emerald-900 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-white flex items-center justify-center flex-shrink-0 overflow-hidden">
          {activeBiz?.logo ? <img src={activeBiz.logo} alt="" className="w-full h-full object-contain" /> : <Users className="w-5 h-5 text-emerald-900" strokeWidth={2.5} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-white">ระบบพนักงาน</div>
          <div className="text-xs text-emerald-200 truncate">{activeBiz ? activeBiz.name : isOwner ? 'ทุกธุรกิจ' : ''}</div>
        </div>
        <button onClick={onClose} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-lg hover:bg-emerald-900 text-emerald-50 lg:hidden" aria-label="ปิดเมนู"><X className="w-6 h-6" /></button>
      </div>
      {accessibleBiz.length > 1 && (
        <div className="p-3 border-b border-emerald-900">
          <label htmlFor="sidebar-biz" className="block text-xs text-emerald-200 mb-1.5 px-1">ดูของธุรกิจ</label>
          <select id="sidebar-biz" value={activeBusinessId || ''} onChange={(e) => setActiveBusinessId(e.target.value)} className="w-full min-h-[44px] px-3 py-2 bg-emerald-900 border border-emerald-700 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500">
            {isOwner && <option value="">ทุกธุรกิจ</option>}
            {accessibleBiz.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      )}
      <nav aria-label="เมนูทั้งหมด" className="flex-none lg:flex-1 lg:min-h-0 lg:overflow-y-auto px-3 pb-3 pt-1">
        {groups.map((g) => {
          const GIcon = g.icon;
          const shut = g.collapsible && !payOpen;
          const activeChild = g.items.find((c) => c.id === view);
          const badge = shut ? g.items.reduce((n, c) => n + (c.badge || 0), 0) : 0;
          return (
            <div key={g.id} className="pt-2">
              {g.collapsible ? (
                // หัวข้อกลุ่ม: กดเพื่อพับ/กาง · พับอยู่แต่หน้าปัจจุบันอยู่ในกลุ่ม → หัวข้อเป็นสีเหลืองพร้อมชื่อหน้าย่อย ให้รู้ว่าอยู่ตรงไหน
                <button onClick={() => setPayOpen((o) => !o)} aria-expanded={payOpen} className={row(shut && activeChild)}>
                  <GIcon className="w-5 h-5 shrink-0" />
                  <span className="flex-1">{g.title}{shut && activeChild && <span className="text-xs font-normal"> · {activeChild.label}</span>}</span>
                  <Badge n={badge} active={shut && activeChild} />
                  <ChevronDown className={`w-5 h-5 transition-transform ${payOpen ? 'rotate-180' : ''}`} />
                </button>
              ) : g.title && <div className="px-3 pt-1.5 pb-1 text-xs text-emerald-200">{g.title}</div>}
              {!shut && (
                <div className={g.collapsible ? 'ml-5 pl-2 border-l border-emerald-700' : ''}>
                  {g.items.map((c) => {
                    const CIcon = c.icon;
                    const active = view === c.id;
                    return (
                      <button key={c.id} onClick={() => navClick(c.id)} aria-current={active ? 'page' : undefined} className={row(active)}>
                        <CIcon className="w-5 h-5 shrink-0" />
                        <span className="flex-1">{c.label}</span>
                        <Badge n={c.badge} active={active} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className="px-3 py-2 border-t border-emerald-900">
        <div className="flex items-center gap-3 px-3 py-1.5">
          <div className="w-9 h-9 rounded-full bg-emerald-800 flex items-center justify-center">
            <RoleIcon className={`w-4 h-4 ${isOwner ? 'text-amber-400' : 'text-emerald-200'}`} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm text-white truncate">{profile.name || 'ผู้ใช้'}</div>
            <div className="text-xs text-emerald-200">{roleLabel}</div>
          </div>
        </div>
        <ThemePicker current={profile.theme} onSelect={onThemeChange} />
        {(isOwner || isBM || myFormCount > 0) && <PushToggle userId={profile.id} />}
        <button onClick={() => supabase.auth.signOut()} className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-emerald-50 hover:bg-emerald-900 hover:text-white transition-colors">
          <LogOut className="w-4 h-4" />
          <span>ออกจากระบบ</span>
        </button>
      </div>
    </aside>
  );
}

export {
  Sidebar,
};
