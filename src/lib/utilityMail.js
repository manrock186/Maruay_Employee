// ============ เช็กบิลน้ำ-ไฟจากเมล + ส่งต่อบิล — logic ล้วน ============
// 1 รอบเช็ก = 1 แถวของ utility_mail_runs · items = สิ่งที่เจอ (edge function check-utility-mail เป็นคนเขียน)
//   bill เจอบิลใหม่ · paid มีใบเสร็จ · same รู้อยู่แล้ว · differs ยอดไม่ตรงกับในแอป (ไม่แก้ให้) · unclear อ่านไม่ออก · untrusted ยืนยันผู้ส่งไม่ได้
import { MONTH_ABBR } from './dataForms.js';
import { bkkDate, meterName, shortDate } from './utilityBills.js';

const COOLDOWN_SEC = 60;
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const cleanEmail = (s) => String(s || '').trim().toLowerCase();
const SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;

// ตรวจฟอร์มผู้รับ → ข้อความผิดพลาด หรือ '' ถ้าผ่าน · เปลี่ยนอีเมลต้องพิมพ์ซ้ำให้ตรงกัน
function recipientError({ name, email, again }, old, others = []) {
  const a = cleanEmail(email);
  if (!String(name || '').trim()) return 'ใส่ชื่อผู้รับก่อน';
  if (!EMAIL.test(a)) return 'อีเมลนี้ไม่ถูกรูปแบบ';
  if ((!old || old.email !== a) && a !== cleanEmail(again)) return 'อีเมล 2 ช่องไม่ตรงกัน';
  if (others.some((r) => r.id !== old?.id && r.email === a)) return 'ที่นี่มีอีเมลนี้อยู่แล้ว';
  return '';
}

const itemText = (i, today) => {
  const what = [i.site, meterName(i)].filter(Boolean).join(' ') || (i.mail === 'receipt' ? 'ใบเสร็จ' : 'บิล');
  const when = i.month ? ` เดือน ${MONTH_ABBR[i.month - 1]} ${String(i.year + 543).slice(2)}` : '';
  if (i.type === 'paid') return `${what}${when} จ่ายแล้ว ${shortDate(i.paid, today)}`;
  if (i.type === 'bill') return `${what}${when} บิลใหม่ ครบกำหนด ${shortDate(i.due, today)}`;
  if (i.type === 'differs') return `${what}${when} ยอดหรือวันครบกำหนดในเมลไม่ตรงกับในแอป แอปยังเก็บค่าเดิม`;
  if (i.type === 'untrusted') return `${what} ยืนยันไม่ได้ว่ามาจากผู้ส่งจริง จึงไม่ได้บันทึก`;
  return `${what}${when} อ่านไม่ชัด จึงไม่ได้บันทึก`;
};

const RUN_ERROR = {
  script_access: 'เปิดสคริปต์ใน Google ไม่ได้ ตรวจว่าตอนเผยแพร่เลือก "ทุกคน" แล้ว',
  script_unreachable: 'ติดต่อ Google ไม่ได้',
  mail_failed: 'อ่านเมลบางฉบับไม่ได้ รอบหน้าจะลองใหม่',
  too_long: 'เมลเยอะจนอ่านไม่ทันในรอบเดียว กดเช็กอีกครั้งเพื่อทำต่อ',
};
// ผลของรอบที่จบแล้ว → { tone: ok|none|warn|bad, title, lines }
function runResult(run, today = bkkDate()) {
  const items = run.items || [];
  const news = items.filter((i) => i.type === 'bill' || i.type === 'paid');
  const odd = items.filter((i) => ['differs', 'unclear', 'untrusted'].includes(i.type));
  const lines = [...news, ...odd].map((i) => itemText(i, today));
  if (run.status === 'failed') return { tone: 'bad', title: 'เช็กไม่สำเร็จ', lines: [RUN_ERROR[run.error] || 'ข้อมูลเดิมยังอยู่ครบ ลองกดใหม่ได้', ...lines] };
  if (odd.length) return { tone: 'warn', title: news.length ? `เจอของใหม่ ${news.length} รายการ และมีที่ต้องดู ${odd.length} ฉบับ` : `มีเมลที่ต้องดู ${odd.length} ฉบับ`, lines };
  if (news.length) return { tone: 'ok', title: `เจอของใหม่ ${news.length} รายการ บันทึกในแอปแล้ว`, lines };
  return { tone: 'none', title: 'ไม่มีบิลหรือใบเสร็จใหม่ในเมล', lines: [] };
}
const START_ERROR = {
  not_owner: 'ปุ่มนี้ใช้ได้เฉพาะเจ้าของ',
  no_script: 'ยังไม่ได้เชื่อมกับเมล ไปใส่ลิงก์สคริปต์ในหน้าตั้งค่าก่อน',
  busy: 'กำลังมีรอบเช็กอยู่แล้ว รอสักครู่',
};
const startError = (r) => (r?.code === 'wait' ? '' : START_ERROR[r?.code] || 'เริ่มเช็กไม่ได้ ลองใหม่อีกครั้ง');

// '2026-12-30T03:21:00Z' → '30 ธ.ค. 10:21 น.'
const timeText = (v, today = bkkDate()) => (v ? `${shortDate(bkkDate(v), today)} ${new Date(v).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })} น.` : '');

const FORWARD_STATE = { sending: 'กำลังส่ง', sent: 'ส่งแล้ว', failed: 'ส่งไม่สำเร็จ', unsure: 'ไม่แน่ใจ', queued: 'รอส่งรอบหน้า' };

export { COOLDOWN_SEC, EMAIL, SCRIPT_URL, cleanEmail, recipientError, itemText, runResult, startError, timeText, FORWARD_STATE };
