/**
 * สคริปต์เช็กบิลน้ำ-ไฟ ของแอปพนักงานมารวย (Google Apps Script ในบัญชีของเจ้าของ)
 * ทำแค่ 2 อย่าง: อ่านเมลบิลจากการไฟฟ้า/การประปา ส่งให้แอป · ส่งไฟล์บิลต่อให้คนที่แอปบอก
 * ใครเรียกลิงก์นี้ก็ได้ แต่สคริปต์จะไม่ทำอะไรถ้าแอปไม่ยืนยันเลขรอบ และไม่คืนข้อมูลเมลให้คนเรียก
 * ไม่มีรหัสลับในไฟล์นี้ · ลบหรือแก้เมลไม่ได้ (สิทธิ์ gmail.readonly)
 */
var APP = 'https://okvkwvfrfyujngjqtcqw.supabase.co/functions/v1/check-utility-mail';
var SENDERS = ['ebill@mea.or.th', 'no-reply@mwa.co.th'];
var MAX_SEND = 40; // ส่งต่อสูงสุดต่อรอบ กันพลาด

function doPost(e) {
  var n = '';
  try { n = String(JSON.parse(e.postData.contents).n || ''); } catch (x) { n = ''; }
  if (!/^[0-9a-f]{64}$/.test(n)) return reply_(false);
  var plan = ask_(n, 'plan', {});
  if (!plan || !plan.ok) return reply_(false);
  var error = null;
  try { error = run_(n, plan.since); } catch (x) { error = 'script: ' + String(x && x.message || x).slice(0, 150); }
  ask_(n, 'done', { error: error });
  return reply_(true);
}
function doGet() { return ContentService.createTextOutput('ok'); }

function run_(n, since) {
  var start = Date.now(), tried = {}, sent = 0, ids = list_(since), bad = 0;
  for (;;) {
    var want = ask_(n, 'want', { ids: ids });
    if (!want || !want.ok) return 'app_unreachable';
    var todo = want.ids.filter(function (id) { return !tried[id]; });
    if (!todo.length) return bad ? 'mail_failed' : null;
    for (var i = 0; i < todo.length; i++) {
      if (Date.now() - start > 240000) return 'too_long'; // รอบหน้าทำต่อ
      tried[todo[i]] = true;
      var m;
      try { m = read_(todo[i]); } catch (x) { bad++; continue; }
      var res = ask_(n, 'mail', { id: m.id, at: m.at, from: m.from, subject: m.subject, auth: m.auth, pdf: m.pdf ? Utilities.base64Encode(m.pdf) : '' });
      if (!res || !res.ok) { bad++; continue; }
      (res.send || []).forEach(function (f) {
        var err = null;
        try {
          if (!m.pdf) throw new Error('ไม่มีไฟล์บิล');
          if (++sent > MAX_SEND) throw new Error('เกินจำนวนต่อรอบ');
          MailApp.sendEmail({ to: f.to, subject: f.subject, body: f.body, attachments: [Utilities.newBlob(m.pdf, 'application/pdf', m.name)] });
        } catch (x) { err = String(x && x.message || x).slice(0, 150); }
        ask_(n, 'sent', { fid: f.fid, sent: !err, error: err });
      });
    }
  }
}

// id ของเมลจากผู้ส่ง 2 รายนี้เท่านั้น เก่าไปใหม่
function list_(since) {
  var q = 'from:(' + SENDERS.join(' OR ') + ') has:attachment after:' + Number(since), ids = [], page;
  do {
    var r = Gmail.Users.Messages.list('me', { q: q, maxResults: 100, pageToken: page });
    (r.messages || []).forEach(function (m) { ids.push(m.id); });
    page = r.nextPageToken;
  } while (page && ids.length < 300);
  return ids.reverse();
}

function read_(id) {
  var m = Gmail.Users.Messages.get('me', id, { format: 'full' }), h = {}, auth = [];
  (m.payload.headers || []).forEach(function (x) {
    var k = x.name.toLowerCase();
    if (k === 'authentication-results') auth.push(x.value.replace(/\s+/g, ' '));
    else if (!(k in h)) h[k] = x.value;
  });
  var from = String(h.from || '').toLowerCase(), addr = (from.match(/<([^<>]+)>\s*$/) || [0, from.trim()])[1];
  var file = null;
  if (SENDERS.indexOf(addr) >= 0) (function walk(p) { // ผู้ส่งอื่นที่ค้นติดมา: ไม่เปิดไฟล์ แค่ให้แอปจดว่าข้าม
    if (!file && p.body && p.body.attachmentId && /\.pdf$/i.test(p.filename || '')) file = p;
    (p.parts || []).forEach(walk);
  })(m.payload);
  var pdf = file ? Gmail.Users.Messages.Attachments.get('me', id, file.body.attachmentId).data : null;
  if (typeof pdf === 'string') pdf = Utilities.base64DecodeWebSafe(pdf);
  return { id: m.id, at: Number(m.internalDate), from: addr, subject: h.subject || '', auth: auth.join('\n'), pdf: pdf, name: file ? file.filename : '' };
}

function ask_(n, action, data) {
  data.n = n; data.action = action;
  var r = UrlFetchApp.fetch(APP, { method: 'post', contentType: 'application/json', payload: JSON.stringify(data), muteHttpExceptions: true });
  try { return JSON.parse(r.getContentText()); } catch (x) { return null; }
}
function reply_(ok) { return ContentService.createTextOutput(JSON.stringify({ ok: ok })).setMimeType(ContentService.MimeType.JSON); }

// กดรันฟังก์ชันนี้ 1 ครั้งตอนติดตั้ง เพื่อให้ Google ขอสิทธิ์ — นับจำนวนเมลบิล 45 วันล่าสุดเท่านั้น ไม่ส่งอะไรออก
function setup() {
  var n = list_(Math.floor(Date.now() / 1000) - 45 * 86400).length;
  Logger.log('พบเมลบิล ' + n + ' ฉบับใน 45 วัน · โควต้าส่งเมลวันนี้เหลือ ' + MailApp.getRemainingDailyQuota());
}
