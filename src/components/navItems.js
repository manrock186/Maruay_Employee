import { Users, Building2, Settings, Home, Shield, Network, KeyRound, Award, Clock, Wallet, Banknote, Percent, Sparkles, ClipboardList, FileText, Calculator, Layers, Receipt } from 'lucide-react';

// ============ รายการเมนูทั้งแอป (ใช้ร่วมกัน: เมนูข้าง Sidebar + แถบเมนูล่างบนมือถือ BottomNav) ============
// กติกาว่าใครเห็นเมนูไหนอยู่ที่นี่ที่เดียว — แก้ที่นี่แล้วทั้งสองที่ตรงกันเสมอ

// คืนกลุ่มเมนูเรียงตามที่แสดง: [{ id, title?, collapsible?, icon?, items: [{ id, label, short?, icon, badge? }] }] (กลุ่มที่ไม่มีรายการถูกตัดออก) · short = คำสั้นใต้ไอคอนบนมือถือ
function navGroups(profile, { myFormCount = 0, myFormsPending = 0 } = {}) {
  const { isOwner, isBM, canManagePayroll: canPay } = profile;
  const canManageBiz = isOwner || isBM;
  // สิทธิ์เข้าถึงเมนูรายคน (ทับ role เดิม — จำกัดได้ ไม่เกินสิทธิ์ role) — เจ้าของไม่ถูกจำกัด, "ภาพรวม" เข้าได้เสมอ
  const allowedViewSet = (!isOwner && Array.isArray(profile.allowedViews)) ? new Set([...profile.allowedViews, 'dashboard']) : null;
  const allowed = (id) => (allowedViewSet ? allowedViewSet.has(id) : true);

  const payItems = [
    { id: 'payroll', label: 'ทำเงินเดือน', icon: Calculator, show: canPay && allowed('payroll') },
    { id: 'sso', label: 'ประกันสังคม', icon: Shield, show: canPay && allowed('payroll') },
    { id: 'commission', label: 'คอมมิชชั่น', icon: Percent, show: canPay && allowed('commission') },
    { id: 'pool2', label: 'คอมก้อนที่ 2 (ค่าเช่า)', short: 'คอมก้อน 2', icon: Layers, show: canPay && allowed('commission') },
    { id: 'advances', label: 'เบิกเงิน', icon: Banknote, show: canPay && (isOwner || (isBM && allowed('advances'))) },
    // "ไม่เห็นเงินเดือน" = ซ่อน เงินเดือน/คอมมิชชั่น/เบิกเงิน · ค่าห้องพนักงาน + งานเสริมประจำ (ไม่โชว์ยอดเงิน) ยังเห็น
    { id: 'roomrent', label: 'ค่าห้องพนักงาน', short: 'ค่าห้อง', icon: KeyRound, show: isOwner || (isBM && allowed('roomrent')) },
    { id: 'recurringtasks', label: 'งานเสริมประจำ', short: 'งานเสริม', icon: Sparkles, show: isOwner || (isBM && allowed('recurringtasks')) },
    // "ส่งข้อมูล" โชว์ตามการมอบหมายรายบัญชี (ไม่ขึ้นกับ role/เมนูที่เปิด) — เจ้าของเห็นเสมอเพื่อกรอกแทน/ตรวจ
    { id: 'myforms', label: 'ส่งข้อมูล', icon: ClipboardList, show: isOwner || myFormCount > 0, badge: myFormsPending },
    { id: 'dataforms', label: 'แบบฟอร์มข้อมูล', short: 'แบบฟอร์ม', icon: FileText, show: isOwner },
  ];

  const groups = [
    { id: 'main', items: [
      { id: 'dashboard', label: 'ภาพรวม', icon: Home },
      // โชว์ให้คนที่เห็นการ์ดบิลในหน้าภาพรวมอยู่แล้ว (ไม่ขึ้นกับเมนูที่เปิดรายคน) · เห็นมิเตอร์ไหน = RLS
      { id: 'bills', label: 'บิลน้ำไฟ', icon: Receipt, show: canManageBiz || myFormCount > 0 },
    ] },
    { id: 'people', title: 'คนและองค์กร', items: [
      { id: 'employees', label: 'พนักงาน', icon: Users, show: allowed('employees') },
      { id: 'positions', label: 'ตำแหน่ง', icon: Award, show: allowed('positions') },
      { id: 'businesses', label: 'ธุรกิจและโซน', short: 'ธุรกิจ', icon: Building2, show: canManageBiz && allowed('businesses') },
      { id: 'orgchart', label: 'แผนผังองค์กร', short: 'ผังองค์กร', icon: Network, show: allowed('orgchart') },
    ] },
    // คนที่ไม่มีสิทธิ์เงินเดือนไม่เห็นหัวข้อ "เงินเดือน" (เขาไม่ควรรู้ด้วยซ้ำว่าหน้าพวกนี้ไปคิดเงินเดือน)
    canPay
      ? { id: 'pay', title: 'เงินเดือน', icon: Wallet, collapsible: true, items: payItems }
      : { id: 'pay', title: 'งานประจำเดือน', items: payItems },
    { id: 'system', title: 'ดูแลระบบ', items: [
      { id: 'users', label: 'ผู้ใช้ระบบ', short: 'ผู้ใช้', icon: Shield, show: isOwner },
      { id: 'auditlog', label: 'ประวัติการแก้ไข', short: 'ประวัติ', icon: Clock, show: isOwner },
      { id: 'settings', label: 'ตั้งค่า', icon: Settings, show: isOwner },
    ] },
  ];
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.show === undefined || i.show) }))
    .filter((g) => g.items.length > 0);
}

// เมนูที่ใช้บ่อย 4 อันสำหรับแถบล่างบนมือถือ (อันที่ไม่มีสิทธิ์ถูกข้าม) · ช่องสุดท้ายของแถบเป็นปุ่ม "เมนู" เปิดรายการทั้งหมด
const TAB_ORDER = ['dashboard', 'employees', 'bills', 'payroll', 'myforms'];
const TAB_LABEL = { bills: 'บิล', payroll: 'เงินเดือน' };
function bottomTabs(groups) {
  const all = groups.flatMap((g) => g.items);
  return TAB_ORDER.map((id) => all.find((i) => i.id === id)).filter(Boolean).slice(0, 4)
    .map((i) => ({ ...i, label: TAB_LABEL[i.id] || i.label, icon: i.id === 'payroll' ? Wallet : i.icon }));
}

// ธุรกิจที่ผู้ใช้เลือกดูได้ (ตามสิทธิ์)
function accessibleBusinesses(profile, businesses, zones) {
  const { isOwner, isBM, isZM, isViewer } = profile;
  const bizIds = profile.businessIds || [];
  const zoneBiz = () => (zones || []).filter((z) => (profile.zoneIds || []).includes(z.id)).map((z) => z.businessId);
  if (isOwner) return businesses;
  if (isBM) return businesses.filter((b) => bizIds.includes(b.id));
  if (isZM) { const ids = new Set(zoneBiz()); return businesses.filter((b) => ids.has(b.id)); }
  if (isViewer && (bizIds.length || (profile.zoneIds || []).length)) { const ids = new Set([...bizIds, ...zoneBiz()]); return businesses.filter((b) => ids.has(b.id)); }
  return businesses;
}

export { navGroups, bottomTabs, accessibleBusinesses };
