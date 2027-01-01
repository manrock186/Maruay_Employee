// เปิดแอปทั้งตัวใน jsdom แล้วเดินทุกหน้า กดทุกปุ่ม กางทุกการ์ด เก็บทุกอย่างที่ขึ้นจอ (รวม title / aria / ค่าในช่องกรอก)
import React from 'react';
import { createRoot } from 'react-dom/client';

export const ALL_VIEWS = ['dashboard', 'bills', 'employees', 'positions', 'businesses', 'orgchart', 'payroll', 'sso', 'commission', 'pool2', 'advances', 'roomrent', 'recurringtasks', 'myforms', 'dataforms', 'users', 'auditlog', 'settings'];
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

let printed = '';
export function setupWindow(width) {
  window.innerWidth = width; window.innerHeight = 850;
  window.matchMedia = (q) => {
    const max = /max-width:\s*([\d.]+)px/.exec(q); const min = /min-width:\s*([\d.]+)px/.exec(q);
    return { matches: (!max || width <= +max[1]) && (!min || width >= +min[1]) && !/reduced|dark/.test(q), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  };
  window.sessionStorage.clear(); // เปิดใหม่ทุกรอบ ไม่ให้งวดเดือนที่เลือกไว้ติดไปรอบถัดไป
  window.scrollTo = () => {}; window.HTMLElement.prototype.scrollIntoView = () => {};
  window.alert = () => {}; window.confirm = () => false; window.prompt = () => null;
  const Observer = class { observe() {} disconnect() {} unobserve() {} };
  window.ResizeObserver = Observer; window.IntersectionObserver = Observer;
  window.URL.createObjectURL = () => 'blob:x'; window.URL.revokeObjectURL = () => {};
  printed = '';
  window.open = () => ({ document: { write: (h) => { printed += h; }, close() {} }, focus() {}, print() {}, close() {}, addEventListener() {} });
}

export async function mountApp(App) {
  document.body.innerHTML = '<div id="root"></div>';
  const host = document.getElementById('root');
  const root = createRoot(host);
  root.render(React.createElement(App));
  await wait(60);
  const hooks = () => {
    const key = Object.keys(host).find((k) => k.startsWith('__reactContainer$'));
    let f = host[key]?.stateNode?.current?.child;
    while (f && f.type !== App) f = f.child || f.sibling;
    const out = [];
    for (let h = f?.memoizedState; h; h = h.next) if (h.queue?.dispatch) out.push({ value: h.memoizedState, set: h.queue.dispatch });
    return out;
  };
  for (let i = 0; i < 100 && !document.querySelector('main'); i += 1) await wait(20);
  const isBiz = (h) => /^b[1-4]$/.test(h.value);
  for (let i = 0; i < 250 && !hooks().some(isBiz); i += 1) await wait(20); // รอโหลดข้อมูลชุดแรกเสร็จ
  const start = hooks();
  // state ของหน้า = ตัวแรกที่ค่าเป็น 'dashboard' · ธุรกิจที่เลือก = ตัวแรกที่ค่าเป็น b1–b4
  const view = start.findIndex((h) => h.value === 'dashboard');
  const biz = start.findIndex(isBiz);
  return {
    root,
    settle: async () => { let last = ''; let same = 0; for (let i = 0; i < 60 && same < 2; i += 1) { await wait(4); const now = document.body.innerHTML; same = now === last ? same + 1 : 0; last = now; } },
    setView: (v) => hooks()[view].set(v),
    currentView: () => hooks()[view].value,
    setBiz: (b) => { hooks()[biz].set(b); },
    memory: () => JSON.stringify(hooks().map((h) => h.value)),
    close: async () => { root.unmount(); await wait(5); },
  };
}

// ทุกอย่างที่ขึ้นจอ ณ ตอนนี้ · ตัด id ที่ React/สุ่มสร้างเอง
export function screen() {
  const values = [...document.querySelectorAll('input,select,textarea')].map((i) => (i.type === 'checkbox' || i.type === 'radio' ? String(i.checked) : i.value)).join('|');
  return `${document.body.innerHTML}\n${values}\n${printed}`.replace(/:r[0-9a-z]+:/g, ':id:');
}
// ข้อความในตัวหน้า ไม่รวมแถบบนและแถบล่าง
export const pageText = () => { const m = document.querySelector('main').cloneNode(true); m.querySelector(':scope > div')?.remove(); m.querySelectorAll('nav').forEach((n) => n.remove()); return m.textContent.trim(); };
export const plainText = () => {
  const walk = document.createTreeWalker(document.body, 4); const out = [];
  while (walk.nextNode()) { const t = walk.currentNode.nodeValue.trim(); if (t) out.push(t); }
  document.querySelectorAll('input,select,textarea').forEach((i) => out.push(i.value));
  document.querySelectorAll('[title],[aria-label]').forEach((e) => out.push(e.title || '', e.getAttribute('aria-label') || ''));
  return `${out.join('\n')}\n${printed.replace(/<[^>]+>/g, '\n')}`;
};

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
// เมนูข้าง แถบบน แถบล่าง เหมือนกันทุกหน้า → กดเฉพาะตอนอยู่หน้าภาพรวม
const pressable = (withMenus = true) => [...document.querySelectorAll('button,[role="button"],summary,a,tr,label')].filter((b) => !b.disabled && (withMenus || !(b.closest('aside,header,nav') || document.querySelector('main > div')?.contains(b))));

// ตัวเลือกในหน้า (ไม่รวมตัวเลือกธุรกิจบนแถบบน — ธุรกิจสลับผ่าน businesses อยู่แล้ว)
const pageSelects = () => [...document.querySelectorAll('main select')].filter((s) => !document.querySelector('main > div').contains(s));

async function expandAll(app) {
  for (let round = 0; round < 4; round += 1) {
    const shut = [...document.querySelectorAll('[aria-expanded="false"]')].filter((b) => !b.disabled && !b.closest('aside') && !b.closest('header'));
    document.querySelectorAll('details').forEach((d) => { d.open = true; });
    if (!shut.length) return;
    for (const b of shut) if (b.isConnected && b.getAttribute('aria-expanded') === 'false') { click(b); await app.settle(); }
  }
}

// เก็บหน้าจอทุกสถานะ → [{ where, screen, text }]
export async function walk(app, { views = ALL_VIEWS, businesses, maxClicks = 400, deep = 60 }) {
  const seen = [];
  const shot = (where) => { seen.push({ where, screen: screen(), text: plainText() }); };
  const open = async (v, b) => { document.querySelectorAll('[role="dialog"]').forEach(() => window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))); app.setView(v === 'dashboard' ? 'positions' : 'dashboard'); await app.settle(); app.setBiz(b); app.setView(v); await app.settle(); };
  for (const b of businesses) {
    for (const v of views) {
      await open(v, b);
      if (v !== 'dashboard' && app.currentView() !== v) { shot(`${b}/${v} → ${app.currentView()}`); continue; }
      shot(`${b}/${v}`);
      await expandAll(app);
      shot(`${b}/${v} กางหมด`);
      const menus = v === 'dashboard';
      const total = Math.min(pressable(menus).length, maxClicks);
      for (let i = 0; i < total; i += 1) {
        // กดปุ่มที่ i · ถ้ามีปุ่มใหม่โผล่มา (หน้าต่าง การ์ดที่กาง) กดต่ออีกชั้นทีละปุ่ม
        const press = async () => {
          await open(v, b);
          const before = document.body.innerHTML; const old = new Set(pressable());
          const el = pressable(menus)[i];
          if (!el) return null;
          const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40);
          click(el); await app.settle();
          if (document.body.innerHTML === before) return null;
          await expandAll(app);
          return { name, fresh: app.currentView() === v ? pressable().filter((x) => !old.has(x)) : [] };
        };
        const first = await press();
        if (!first) continue;
        shot(`${b}/${v} › ${first.name}`);
        for (let j = 0; j < Math.min(first.fresh.length, deep); j += 1) {
          const again = await press();
          const el = again?.fresh[j];
          if (!el) continue;
          const before = document.body.innerHTML;
          const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40);
          click(el); await app.settle();
          if (document.body.innerHTML === before) continue;
          await expandAll(app);
          shot(`${b}/${v} › ${first.name} › ${name}`);
        }
      }
      for (let s = 0; s < pageSelects().length; s += 1) {
        const n = pageSelects()[s].options.length;
        for (let o = 0; o < Math.min(n, 8); o += 1) {
          await open(v, b);
          const sel = pageSelects()[s];
          if (!sel || !sel.options[o]) continue;
          const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
          setter.call(sel, sel.options[o].value); sel.dispatchEvent(new window.Event('change', { bubbles: true })); await app.settle();
          shot(`${b}/${v} ตัวเลือก ${s + 1}.${o + 1}`);
        }
      }
    }
  }
  return seen;
}
