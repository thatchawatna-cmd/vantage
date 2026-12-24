/**
 * VANTAGE Survey API (โปรเจกต์ Apps Script แยก · r173)
 * ---------------------------------------------------------------------------------
 * รับหมุดร้านคู่แข่งจากหน้าสำรวจ (หน้าเว็บ static บน GitHub Pages) ของทีมหน้างาน — ใช้ได้ทุกอีเมล Google (ไม่ต้องรหัสผ่าน)
 * ยืนยันตัวตน: หน้าเว็บส่ง Google ID token มา → ตรวจกับ Google (tokeninfo) ว่าออกให้แอปนี้จริง + อีเมลยืนยันแล้ว
 * เว็บแอปนี้ตั้ง: Execute as = Me (อาร์ต) · Who has access = Anyone → รับเฉพาะ "ส่งหมุด" (ไม่มีทางอ่านข้อมูลออก)
 * ที่เก็บ: ไฟล์ comp_survey.json + โฟลเดอร์ Survey_Photos ใน VANTAGE_System (รูปแบบเดียวกับ engine/96_Survey.gs → หน้า Back อ่านต่อได้ทันที)
 * ค่าลับ/ID อยู่ใน Script Properties เท่านั้น: FOLDER_ID · GOOGLE_CLIENT_ID · (ไม่บังคับ) BLOCKED = อีเมลที่บล็อก คั่น ,

 * เข้าด้วยอีเมลอื่น (Hotmail ฯลฯ): ส่งรหัส 6 หลักทาง MailApp (ต้องกด Allow สิทธิ์ส่งอีเมลตอน Deploy ใหม่)
 * กันใช้ผิด: ต่อคน ≤ 30 หมุด/วัน · รวมทั้งระบบ ≤ 300 หมุด/วัน · รูปละ ≤ ~450 KB · พิกัดต้องจาก GPS แม่นยำ ≤ ±60 ม.
 */
var TZ = 'Asia/Bangkok';
var TH = { s: 5.5, n: 20.6, w: 97.3, e: 105.7 };
var BRANDS = { lg: 'Lemon Green Mart', mx: 'Max Mart', td: 'Tops Daily', bc: 'Big C Mini', lt: "Lotus's Go Fresh", cj: 'CJ MORE', lw: 'LAWSON 108' };
// [r236] ตัดชื่อแบรนด์ (อังกฤษ/ไทย) ออกจากชื่อสาขาอัตโนมัติ เช่น "Lawson 108 สุขุมวิท 21" → "สุขุมวิท 21" · ตัดเฉพาะชื่อแบรนด์ที่ทีมเลือกไว้ · ถ้าตัดแล้วว่าง ใช้ชื่อเดิม
var BRAND_ALIAS = {
  lg: ['Lemon Green Mart', 'Lemon Green', 'เลมอน กรีน มาร์ท', 'เลมอนกรีนมาร์ท', 'เลมอนกรีน', 'เลมอน กรีน'],
  mx: ['Max Mart', 'MaxMart', 'แม็กซ์ มาร์ท', 'แม็กซ์มาร์ท', 'แมกซ์ มาร์ท', 'แมกซ์มาร์ท', 'แม็กมาร์ท'],
  td: ['Tops Daily', 'Tops', 'ท็อปส์ เดลี่', 'ท็อปส์เดลี่', 'ท๊อปส์ เดลี่', 'ท็อปส์', 'ท็อป เดลี่', 'ท๊อป เดลี่'],
  bc: ['Big C Mini', 'Big-C', 'Mini Big C', 'Big C', 'BigC', 'บิ๊กซี มินิ', 'บิ๊กซีมินิ', 'มินิ บิ๊กซี', 'บิ๊กซี', 'บิ๊ก ซี'],
  lt: ["Lotus's Go Fresh", 'Lotuss Go Fresh', 'Lotus Go Fresh', "Lotus's", 'Lotuss', 'Lotus', 'โลตัส โก เฟรช', 'โลตัสโกเฟรช', 'โลตัส โกเฟรช', 'โลตัส'],
  cj: ['CJ MORE', 'CJMORE', 'CJ', 'ซีเจ มอร์', 'ซีเจมอร์', 'ซีเจ มอ', 'ซีเจ'],
  lw: ['LAWSON 108', 'LAWSON108', 'LAWSON', 'ลอว์สัน 108', 'ลอว์สัน108', 'ลอว์สัน', 'ลอสัน 108', 'ลอสัน']
};
// [r237] จับชื่อไทยแบบยืดหยุ่น: ข้ามสระ/วรรณยุกต์ (พิมพ์สระไม่ครบ/ผิดก็จับได้) · เว้นวรรค/ขีดคั่นกลางคำได้ · อังกฤษไม่สนตัวพิมพ์
function aliasRe_(al) {
  var SK = '[\\u0E30-\\u0E3A\\u0E47-\\u0E4E\\s]*', out = '', i, ch;
  for (i = 0; i < al.length; i++) {
    ch = al.charAt(i);
    if (/[\u0E01-\u0E2E]/.test(ch)) out += ch + SK;
    else if (/[\u0E40-\u0E44]/.test(ch)) out += '[\\u0E40-\u0E44]*';   // สระหน้า (เ แ โ ใ ไ) ที่ผู้ใช้พิมพ์/ไม่พิมพ์ก็ได้
    else if (/[\u0E30-\u0E3A\u0E45-\u0E4E]/.test(ch)) continue;
    else if (ch === ' ') out += '[\\s\\-_.]*';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(/^[A-Za-z]/.test(al) ? '(?<![A-Za-z])' + out + '(?![A-Za-z])' : out, 'gi');
}
function cleanName_(name, k) {
  var orig = String(name || '').replace(/\s+/g, ' ').trim(), al = (BRAND_ALIAS[k] || []).slice().sort(function (x, y) { return y.length - x.length; });
  if (!al.length) return orig; var out = orig;
  al.forEach(function (x) { out = out.replace(aliasRe_(x), ' '); });
  out = out.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:|\/,.]+|[\s\-–—:|\/,.]+$/g, '').trim();
  return out || orig;
}
var PER_USER = 30, PER_DAY = 300, MAX_PHOTO = 10, MIN_PHOTO = 1, MAX_B64 = 600000;
var FILE = 'comp_survey.json';

function prop_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

var TEAMS = ['MA GBKK', 'MA UPC 1', 'MA UPC 2', 'QC Onsite', 'Photo Report', 'Store Management'];
function doGet() { return out_({ ok: true, svc: 'vantage-survey' }); }

// act ที่ไม่ต้องผ่านด่านตำแหน่ง (ล็อกอิน/สถานะ/หน้า Admin) · ที่เหลือทั้งหมด (map, mine, ส่งหมุด, รูป, undo) ต้องผ่าน
var ACTS_ = { login: 1, photo: 1, review: 1, edit: 1, qok: 1, loc: 1, del: 1, track: 1, ping: 1, online: 1, isadmin: 1, admin: 1, geo: 1, otp_send: 1, otp_check: 1 };
function lcKey_(email) { return 'lc_' + Utilities.base64EncodeWebSafe(email).slice(0, 60); }
function lcMark_(email) {
  var C = CacheService.getScriptCache(), now = Date.now(); C.put(lcKey_(email), String(now), 21600);
  var reg = regGet_(), o = reg[email];
  if (o && o.lc && now - o.lc < 36e5) return;   // บันทึกลงไฟล์ไม่เกินชั่วโมงละครั้ง
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { var r = jreadW_(REGF, {}), x = r[email] || { f: now }; x.lc = now; x.l = x.l || now; r[email] = x; jwrite_(REGF, r); C.put('REG', JSON.stringify(r), 21600); } finally { lock.releaseLock(); }
}
function lcOk_(email) {
  var v = CacheService.getScriptCache().get(lcKey_(email)); if (v) return true;
  var o = regGet_()[email]; return !!(o && o.lc && Date.now() - o.lc < 864e5);
}
// [r225] ต้องกดยืนยันตำแหน่ง "ทุกครั้งที่เปิดหน้า": หน้าเว็บสร้างรหัสรอบเปิด (vn) ใหม่ทุกครั้ง · ส่งตำแหน่งครั้งแรกหลังกดยืนยัน (first:1) = เซิร์ฟเวอร์จำรหัสนั้นไว้ 6 ชม. · รหัสไม่ตรง = บล็อก
function lcn_(email) { return 'lcn_' + Utilities.base64EncodeWebSafe(email).slice(0, 60); }
function lcnOk_(email, vn) { if (!vn) return false; try { return JSON.parse(CacheService.getScriptCache().get(lcn_(email)) || '[]').indexOf(String(vn).slice(0, 40)) >= 0; } catch (e) { return false; } }
function lcnMark_(email, vn) {
  if (!vn) return; var C = CacheService.getScriptCache(), a = []; try { a = JSON.parse(C.get(lcn_(email)) || '[]'); } catch (e) {}
  vn = String(vn).slice(0, 40); if (a.indexOf(vn) < 0) a.push(vn); C.put(lcn_(email), JSON.stringify(a.slice(-6)), 21600);
}
function locGuard_(p) {
  var me = chkSess_(p.sess).email;
  if (admins_().indexOf(me) >= 0 || p.dk === 1) return;   // [r209] Super Admin และเครื่องคอม (ไม่ใช่มือถือ) ไม่ต้องยืนยันตำแหน่ง
  if (lcOk_(me) || lcnOk_(me, p.vn)) return;   // [r230] ผ่านถ้าเคยยืนยันตำแหน่ง (6 ชม.) หรือกดการ์ด 2 ในรอบเปิดหน้านี้ · หน้าเก่าไม่โดนบล็อก
  throw new Error('LOC: ต้องกดเชื่อมต่อตำแหน่งก่อนใช้งาน — รีเฟรชหน้านี้แล้วกด “อนุญาตและเชื่อมต่อตำแหน่ง” (ทุกบัญชี รวม Super Admin)');
}
// [r270] รับหมุดจากหน้าเวอร์ชันล่าสุดเท่านั้น · เทียบ bv ของหน้ากับ v.json บนเว็บ (แคช 60 วิ) · อ่าน v.json ไม่ได้ = ไม่บล็อกงานหน้างาน
// หน้าเก่าที่ยังไม่ส่ง bv: ผ่อนผันถึง 23 ธ.ค. 69 00:00 (กันข้อมูลที่กรอกค้างวันติดตั้งกติกาหาย)
function verGate_(bv) {
  var C = CacheService.getScriptCache(), cur = C.get('sv_b');
  if (!cur) {
    cur = '';
    try { var r = UrlFetchApp.fetch('https://thatchawatna-cmd.github.io/vantage/survey/v.json?t=' + Date.now(), { muteHttpExceptions: true }); if (r.getResponseCode() === 200) cur = String(JSON.parse(r.getContentText()).b || ''); } catch (e) {}
    if (cur) C.put('sv_b', cur, 60);
  }
  if (!cur || (!bv && Date.now() < Date.parse('2026-12-23T00:00:00+07:00'))) return;
  if (String(bv || '') < cur) throw new Error('VER: หน้านี้เป็นเวอร์ชันเก่า — ปิดหน้าแล้วเปิดใหม่ จากนั้นส่งอีกครั้ง');
}
function doPost(e) {
  try {
    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (p.act === 'login') { var u = verify_(p.token); return out_({ ok: true, email: u.email, pic: u.pic, sess: mkSess_(u.email) }); }
    if (p.act === 'photo') return out_(photo_(p));
    if (['map', 'mine', 'tp', 'upphoto', 'delphoto', 'undo'].indexOf(p.act) >= 0 || !ACTS_[p.act]) locGuard_(p);   // [r208] ทุกคน (รวม Super Admin) ต้องเคยกดยืนยันตำแหน่งก่อนใช้งานหน้า Survey
    if (p.act === 'map') return out_(map_(p));
    if (p.act === 'near') return out_(near_(p));
    if (p.act === 'tp') return out_(tp_(p));
    if (p.act === 'mine') return out_(mine_(p));
    if (p.act === 'review') return out_(review_(p));
    if (p.act === 'edit') return out_(edit_(p));
    if (p.act === 'loc') return out_(loc_(p));
    if (p.act === 'del') return out_(del_(p));
    if (p.act === 'qok') return out_(qok_(p));
    if (p.act === 'track') return out_(track_(p));
    if (p.act === 'ping') return out_(ping_(p));
    if (p.act === 'online') { var oa = chkSess_(p.sess).email; if (admins_().indexOf(oa) < 0) throw new Error('บัญชีนี้ไม่มีสิทธิ์ Super Admin'); return out_({ ok: true, on: presence_() }); }
    if (p.act === 'isadmin') { var ie = chkSess_(p.sess).email; return out_({ ok: true, admin: admins_().indexOf(ie) >= 0 }); }
    if (p.act === 'admin') return out_(admin_(p));
    if (p.act === 'geo') return out_(geo_(p));
    if (p.act === 'otp_send') return out_(otpSend_(p.email));
    if (p.act === 'otp_check') { var oe = otpCheck_(p.email, p.code); return out_({ ok: true, email: oe, sess: mkSess_(oe) }); }
    if (p.act === 'upphoto') return out_(upPhoto_(p));
    if (p.act === 'delphoto') return out_(delPhoto_(p));
    if (p.act === 'undo') return out_(undo_(p));
    verGate_(p.bv);
    return out_(submit_(p));
  } catch (err) {
    var em = String(err && err.message || err).replace(/^Error: /, ''), o = { ok: false, error: em };
    if (!/[\u0E00-\u0E7F]/.test(em) || (err && err.name && err.name !== 'Error')) o.sys = 1;   // [r272] ระบบสะดุดชั่วคราว (คิวเต็ม/Drive) ไม่ใช่ข้อมูลผิด → หน้าเว็บเก็บไว้ส่งใหม่เอง
    return out_(o);
  }
}

// ตรวจ Google ID token → { email, name } (ไม่ผ่าน = throw)
function verify_(token) {
  var cid = prop_('GOOGLE_CLIENT_ID'); if (!cid) throw new Error('ระบบยังตั้งค่าไม่เสร็จ (GOOGLE_CLIENT_ID)');
  if (!token || String(token).length > 4000) throw new Error('AUTH: ยังไม่ได้เข้าสู่ระบบ');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('AUTH: เข้าสู่ระบบหมดอายุ — กรุณาเข้าสู่ระบบใหม่');
  var t = JSON.parse(r.getContentText());
  if (t.aud !== cid || !/^(https:\/\/)?accounts\.google\.com$/.test(t.iss || '') || String(t.email_verified) !== 'true' || !t.email) throw new Error('AUTH: บัญชีไม่ถูกต้อง');
  if (Number(t.exp) * 1000 < Date.now()) throw new Error('AUTH: เข้าสู่ระบบหมดอายุ — กรุณาเข้าสู่ระบบใหม่');
  return { email: String(t.email).toLowerCase(), name: String(t.name || ''), pic: String(t.picture || '') };
}

// ===== เซสชันจำการเข้าสู่ระบบ (ล็อกอินครั้งแรกครั้งเดียว · อายุ 90 วัน ต่ออายุทุกครั้งที่ส่ง) =====
// กุญแจเซ็นสร้างเองครั้งแรกแล้วเก็บใน Script Properties (SESS_KEY) — ไม่ต้องกรอกเอง
var SESS_DAYS = 3650; // เซสชันไม่หมดอายุ จนกว่าผู้ใช้กด 'ออกจากระบบ' เอง
function sessKey_() {
  var P = PropertiesService.getScriptProperties(), k = P.getProperty('SESS_KEY');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); P.setProperty('SESS_KEY', k); }
  return k;
}
function sig_(body) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, sessKey_())).replace(/=+$/, ''); }
function mkSess_(email) {
  var body = Utilities.base64EncodeWebSafe(email + '|' + (Date.now() + SESS_DAYS * 86400000)).replace(/=+$/, '');
  return body + '.' + sig_(body);
}
function blocked_(email) { return prop_('BLOCKED').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(email) >= 0; }
function chkSess_(s) {
  var a = String(s || '').split('.');
  if (a.length !== 2 || a[0].length > 300 || sig_(a[0]) !== a[1]) throw new Error('AUTH: เข้าสู่ระบบหมดอายุ — กรุณาเข้าสู่ระบบใหม่');
  var pad = a[0] + '===='.slice(a[0].length % 4 || 4);
  var d = Utilities.newBlob(Utilities.base64DecodeWebSafe(pad)).getDataAsString().split('|');
  if (d.length !== 2 || Number(d[1]) < Date.now()) throw new Error('AUTH: เข้าสู่ระบบหมดอายุ — กรุณาเข้าสู่ระบบใหม่');
  if (blocked_(d[0].toLowerCase())) throw new Error('บัญชีนี้ถูกระงับการใช้งาน');   // [r272] เดิมกันแค่ตอนส่ง แผนที่/รายการยังเปิดได้
  return { email: d[0].toLowerCase(), name: '' };
}

// ===== เข้าสู่ระบบด้วยอีเมลอื่น (Hotmail/Outlook/Yahoo ฯลฯ): ส่งรหัส 6 หลักทางอีเมล (ยืนยันว่าเป็นเจ้าของกล่องจดหมายจริง) =====
// กันใช้ผิด: ต่ออีเมล ≤ 5 ครั้ง/ชม. · ทั้งระบบ ≤ 80 ฉบับ/วัน · รหัสอายุ 10 นาที · ลองผิดได้ ≤ 5 ครั้ง · เก็บเฉพาะค่าแฮช
function normEmail_(e) {
  e = String(e || '').trim().toLowerCase();
  if (e.length > 120 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e)) throw new Error('อีเมลไม่ถูกต้อง');
  return e;
}
function hashOtp_(code, email) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, code + '|' + email + '|' + sessKey_())); }
function otpSend_(email) {
  email = normEmail_(email);
  if (prop_('BLOCKED').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(email) >= 0) throw new Error('บัญชีนี้ถูกระงับการส่ง');
  var C = CacheService.getScriptCache(), P = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var dk = 'otpday_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd'), nd = Number(P.getProperty(dk) || 0);
    if (nd >= 80) throw new Error('วันนี้ส่งรหัสครบจำนวนแล้ว — ลองใหม่พรุ่งนี้ หรือใช้บัญชี Google');
    var nk = 'otpn_' + email, n = Number(C.get(nk) || 0);
    if (n >= 5) throw new Error('ขอรหัสบ่อยเกินไป — รอ 1 ชั่วโมงแล้วลองใหม่');
    var code = ('000000' + (parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 1000000)).slice(-6);
    C.put('otp_' + email, hashOtp_(code, email), 600); C.put('otpa_' + email, '0', 600); C.put(nk, String(n + 1), 3600);
    P.setProperty(dk, String(nd + 1));
    MailApp.sendEmail({ to: email, name: 'VANTAGE Survey', subject: 'รหัสเข้าสู่ระบบ Competitor In-Store Media Survey: ' + code,
      body: 'รหัสเข้าสู่ระบบของคุณคือ ' + code + '\n\nใช้ได้ 10 นาที ห้ามบอกรหัสนี้กับผู้อื่น\nถ้าคุณไม่ได้ขอรหัสนี้ ให้เพิกเฉยอีเมลฉบับนี้ได้เลย' });
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function otpCheck_(email, code) {
  email = normEmail_(email); code = String(code || '').replace(/\D/g, '');
  var C = CacheService.getScriptCache(), h = C.get('otp_' + email), a = Number(C.get('otpa_' + email) || 0);
  if (!h) throw new Error('รหัสหมดอายุ — กดส่งรหัสใหม่');
  if (a >= 5) { C.remove('otp_' + email); throw new Error('ใส่รหัสผิดเกินกำหนด — กดส่งรหัสใหม่'); }
  if (code.length !== 6 || hashOtp_(code, email) !== h) { C.put('otpa_' + email, String(a + 1), 600); throw new Error('รหัสไม่ถูกต้อง'); }
  C.remove('otp_' + email); C.remove('otpa_' + email);
  return email;
}

// [r255] กันส่งซ้ำ: แบรนด์เดียวกัน + ห่างกัน ≤ 50 ม. (หมุดจริง ไม่นับหมุดทดสอบ) = ถือว่ามีทีมเข้าสำรวจสาขานี้แล้ว · ใช้ทั้งตอนเช็กหน้า Survey (act near) และตอนส่งจริง (กันข้ามหน้าเว็บ)
var DUPS_M = 50;   // [r272] แยกชื่อจาก DUP_M (80 ม. · จับคู่กับฐานสาขา) เดิมชื่อซ้ำกันทำให้กันซ้ำที่ 80 ม. แทน 50 ม. · [r256] วัดจากฐานร้านจริง ~5,350 ร้าน: คู่แบรนด์เดียวกันที่ใกล้สุด ≈76 ม. (CJ) · GPS ≤30 ม. ต่อครั้ง → ซ้ำร้านเดียวกันห่างจริงส่วนใหญ่ <30 ม. · 50 ม. = กันซ้ำได้ ไม่บล็อกร้านข้างเคียง
function dupNear_(pins, k, lat, lng) {
  var best = null;
  (pins || []).forEach(function (x) {
    if (x.k !== k || x.test || x.lat == null || x.lng == null) return;
    if (Math.abs(x.lat - lat) > 0.0006 || Math.abs(x.lng - lng) > 0.0006) return;
    var d = distM_(x.lat, x.lng, lat, lng); if (d <= DUPS_M && (!best || d < best.d)) best = { d: Math.round(d), team: x.team || '', at: x.at || '' };
  });
  return best;
}
function near_(p) {
  chkSess_(p.sess); var k = String(p.k || ''), lat = Number(p.lat), lng = Number(p.lng);
  if (!BRANDS[k] || !isFinite(lat) || !isFinite(lng)) return { ok: true, dup: null };
  var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE); if (!it.hasNext()) return { ok: true, dup: null };
  return { ok: true, dup: dupNear_((JSON.parse(it.next().getBlob().getDataAsString('UTF-8')).pins || []), k, lat, lng) };
}
// [r272] ลบตัวนับรายวันเก่า (เดิมสะสมไม่มีวันลบ พื้นที่ Script Properties มีจำกัด ~500 KB) · ครั้งละไม่เกิน 30 รายการ
function propClean_(P, day) {
  try { var y = Utilities.formatDate(new Date(Date.now() - 864e5), TZ, 'yyyyMMdd'), n = 0;
    P.getKeys().forEach(function (k) { var m = /^(?:SVN|SVG|otpday)_(\d{8})/.exec(k); if (m && m[1] < y && n < 30) { P.deleteProperty(k); n++; } }); } catch (e) {}
}
function submit_(p) {
  var me = p.sess ? chkSess_(p.sess) : verify_(p.token);
  if (prop_('BLOCKED').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(me.email) >= 0) throw new Error('บัญชีนี้ถูกระงับการส่ง');
  var team = String(p.team || ''); if (TEAMS.indexOf(team) < 0) throw new Error('กรุณาเลือกทีมก่อนส่ง');
  var k = String(p.k || ''); if (!BRANDS[k]) throw new Error('เลือกแบรนด์ไม่ถูกต้อง');
  var lat = Number(p.lat), lng = Number(p.lng), acc = Number(p.acc);
  if (!isFinite(lat) || !isFinite(lng) || lat < TH.s || lat > TH.n || lng < TH.w || lng > TH.e) throw new Error('พิกัดไม่อยู่ในประเทศไทย');
  if (!(acc > 0 && acc <= 30)) throw new Error('ต้องใช้ตำแหน่งจาก GPS ที่แม่นยำ (±30 ม. หรือดีกว่า)');
  var age = Number(p.posAge); // อายุของตำแหน่ง (วินาที) นับจากที่กดใช้ตำแหน่ง — ห้ามเกิน 10 นาที
  if (!(age >= 0 && age <= 600)) throw new Error('ตำแหน่งหมดอายุ — ต้องยืนอยู่หน้าสาขาแล้วกดใช้ตำแหน่งใหม่ก่อนส่ง');
  // [r272] หมุดที่กดส่งตอนไม่มีเน็ต: หน้าเว็บเก็บไว้แล้วส่งเองภายหลัง · qs = วินาทีที่รอ (posAge นับถึงตอนกดส่ง) → เวลาสำรวจ = ตอนกดส่ง ไม่ใช่ตอนเน็ตกลับมา
  var qs = Math.max(0, Math.round(Number(p.qs) || 0)); if (qs > 259200) throw new Error('หมุดค้างส่งเกิน 3 วัน — ต้องสำรวจใหม่');
  var cid = String(p.cid || '').replace(/[^\w-]/g, '').slice(0, 40); if (!cid) throw new Error('ไม่มีรหัสส่ง');
  var photos = (p.photos || []).slice(0, MAX_PHOTO);
  var phids = (p.phids || []).map(String).filter(function (x) { return /^[\w-]{20,80}$/.test(x); }).slice(0, MAX_PHOTO);
  if (!phids.every(function (x) { return phOk_(cid, x); })) throw new Error('รูปไม่ถูกต้อง — แนบรูปใหม่');
  if (photos.length + phids.length < MIN_PHOTO) throw new Error('ต้องแนบรูปอย่างน้อย ' + MIN_PHOTO + ' รูป');
  if (photos.length + phids.length > MAX_PHOTO) photos = photos.slice(0, Math.max(0, MAX_PHOTO - phids.length));
  if (!String(p.name || '').trim()) throw new Error('กรุณากรอกชื่อสาขา');
  photos.forEach(function (d) { if (typeof d !== 'string' || !/^data:image\/jpeg;base64,/.test(d) || d.length > MAX_B64) throw new Error('รูปไม่ถูกต้องหรือใหญ่เกินไป'); });
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var folder = DriveApp.getFolderById(prop_('FOLDER_ID')), it = folder.getFilesByName(FILE), f = it.hasNext() ? it.next() : null;
    var db = f ? JSON.parse(f.getBlob().getDataAsString('UTF-8')) : { pins: [] }, pins = db.pins || [];
    var dup = pins.filter(function (x) { return x.cid === cid; })[0]; if (dup) return { ok: true, id: dup.id, dup: true };
    if (!p.test) { var nd = dupNear_(pins, k, lat, lng); if (nd) throw new Error('มีทีมเข้าสำรวจสาขานี้แล้ว' + (nd.team ? ' (ทีม ' + nd.team + ')' : '') + ' — ไม่สามารถส่งซ้ำได้'); }
    var P = PropertiesService.getScriptProperties(), day = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd'), uk = 'SVN_' + day + '_' + Utilities.base64EncodeWebSafe(me.email).slice(0, 30), gk = 'SVG_' + day;
    var nu = Number(P.getProperty(uk) || 0), ng = Number(P.getProperty(gk) || 0);
    if (nu >= PER_USER) throw new Error('วันนี้ส่งครบ ' + PER_USER + ' หมุดแล้ว');
    if (ng >= PER_DAY) throw new Error('วันนี้ระบบรับครบจำนวนแล้ว ลองใหม่พรุ่งนี้');
    var id = 'sv' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), fids = [];
    fids = phids.slice();
    if (photos.length) {
      var pf = folder.getFoldersByName('Survey_Photos'), fo = pf.hasNext() ? pf.next() : folder.createFolder('Survey_Photos');
      photos.forEach(function (d, i) { fids.push(fo.createFile(Utilities.newBlob(Utilities.base64Decode(d.split(',')[1]), 'image/jpeg', id + '_' + (phids.length + i + 1) + '.jpg')).getId()); });
    }
    var pin = { id: id, cid: cid, k: k, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc: Math.round(acc),
      media: p.media === false ? false : (p.media === true ? true : null),
      pts: ptsOf_(p),
      ptc: ptcOf_(p),
      mt: mtOf_(p),
      spk: spkOf_(p),
      team: team,
      name: cleanName_(p.name, k).slice(0, 80), note: noteOf_(p),
      test: !!p.test, by: me.email, at: new Date(Date.now() - qs * 1000).toISOString(), ph: fids, src: 'ext' };
    if (qs > 60) pin.rc = new Date().toISOString();   // เวลาที่ระบบได้รับจริง
    pins.push(pin);
    var txt = JSON.stringify({ pins: pins, upd: new Date().toISOString() });
    if (f) f.setContent(txt); else folder.createFile(FILE, txt, 'application/json');
    P.setProperty(uk, String(nu + 1)); P.setProperty(gk, String(ng + 1));
    if (ng < 5) propClean_(P, day);
    return { ok: true, id: id, sess: mkSess_(me.email) };
  } finally { lock.releaseLock(); }
}

// ===== r181: อัปโหลดรูปล่วงหน้าตอนเลือก (ตอนกดส่งไม่ต้องรอรูป) · ยกเลิกหมุดที่เพิ่งส่งได้ =====
function photoFolder_() {
  var folder = DriveApp.getFolderById(prop_('FOLDER_ID')), pf = folder.getFoldersByName('Survey_Photos');
  return pf.hasNext() ? pf.next() : folder.createFolder('Survey_Photos');
}
function meOf_(p) {
  var me = p.sess ? chkSess_(p.sess) : verify_(p.token);
  if (prop_('BLOCKED').toLowerCase().split(',').map(function (x) { return x.trim(); }).indexOf(me.email) >= 0) throw new Error('บัญชีนี้ถูกระงับการส่ง');
  return me;
}
// [r272] รูปที่แนบต้องอยู่ในโฟลเดอร์ Survey_Photos และเป็นของรหัสส่งนี้เท่านั้น (เดิมแนบรหัสไฟล์ Drive อะไรก็ได้ แล้วกดยกเลิกหมุด = ไฟล์นั้นถูกย้ายลงถังขยะ)
function inPhotos_(f) { var pa = f.getParents(); return pa.hasNext() && pa.next().getName() === 'Survey_Photos'; }
function phOk_(cid, fid) {
  if (CacheService.getScriptCache().get('uf_' + fid) === cid) return true;
  try { var f = DriveApp.getFileById(fid); return f.getName().indexOf(cid + '_') === 0 && inPhotos_(f); } catch (e) { return false; }
}
function upPhoto_(p) {
  var me = meOf_(p), cid = String(p.cid || '').replace(/[^\w-]/g, '').slice(0, 40); if (!cid) throw new Error('ไม่มีรหัสส่ง');
  var d = p.d; if (typeof d !== 'string' || !/^data:image\/jpeg;base64,/.test(d) || d.length > MAX_B64) throw new Error('รูปไม่ถูกต้องหรือใหญ่เกินไป');
  var C = CacheService.getScriptCache(), ck = 'upn_' + cid, n = Number(C.get(ck) || 0);
  if (n >= MAX_PHOTO + 6) throw new Error('อัปโหลดรูปเกินจำนวน');
  C.put(ck, String(n + 1), 3600);
  var f = photoFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(d.split(',')[1]), 'image/jpeg', cid + '_' + Date.now().toString(36) + Math.floor(Math.random() * 1e3) + '.jpg'));
  C.put('uf_' + f.getId(), cid, 21600);
  return { ok: true, fid: f.getId(), sess: p.sess ? '' : mkSess_(me.email) };
}
function delPhoto_(p) {
  var me = meOf_(p), cid = String(p.cid || '').replace(/[^\w-]/g, '').slice(0, 40), fid = String(p.fid || '');
  if (!cid || !/^[\w-]{20,80}$/.test(fid)) throw new Error('ข้อมูลไม่ถูกต้อง');
  var f = DriveApp.getFileById(fid);
  if (f.getName().indexOf(cid + '_') === 0 && inPhotos_(f)) f.setTrashed(true);
  return { ok: true };
}
// ยกเลิกหมุดของตัวเอง: ภายใน 60 นาที และยังไม่ถูกตรวจ → ลบหมุด+รูป · คืนโควตา
function undo_(p) {
  var me = meOf_(p), id = String(p.id || '').replace(/[^\w-]/g, '').slice(0, 40); if (!id) throw new Error('ไม่พบหมุด');
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var folder = DriveApp.getFolderById(prop_('FOLDER_ID')), it = folder.getFilesByName(FILE); if (!it.hasNext()) throw new Error('ไม่พบหมุด');
    var f = it.next(), db = JSON.parse(f.getBlob().getDataAsString('UTF-8')), pins = db.pins || [], i = -1;
    pins.forEach(function (x, j) { if (x.id === id) i = j; });
    if (i < 0) throw new Error('ไม่พบหมุด (อาจถูกยกเลิกไปแล้ว)');
    var pin = pins[i];
    if (String(pin.by || '').toLowerCase() !== me.email) throw new Error('ยกเลิกได้เฉพาะหมุดของตัวเอง');
    if (Date.now() - new Date(pin.at).getTime() > 3600000) throw new Error('เกิน 60 นาทีแล้ว ยกเลิกเองไม่ได้ — แจ้งหัวหน้าทีม');
    var rv = reviewMap_(); if (rv.ok[id] || rv.no[id]) throw new Error('หมุดนี้ถูกตรวจแล้ว ยกเลิกเองไม่ได้ — แจ้งหัวหน้าทีม');
    pins.splice(i, 1);
    f.setContent(JSON.stringify({ pins: pins, upd: new Date().toISOString() }));
    (pin.ph || []).forEach(function (fid) { try { var pf = DriveApp.getFileById(fid); if (inPhotos_(pf)) pf.setTrashed(true); } catch (e) {} });
    var P = PropertiesService.getScriptProperties(), day = Utilities.formatDate(new Date(pin.rc || pin.at), TZ, 'yyyyMMdd'),
      uk = 'SVN_' + day + '_' + Utilities.base64EncodeWebSafe(me.email).slice(0, 30), gk = 'SVG_' + day;
    P.setProperty(uk, String(Math.max(0, Number(P.getProperty(uk) || 0) - 1))); P.setProperty(gk, String(Math.max(0, Number(P.getProperty(gk) || 0) - 1)));
    return { ok: true };
  } finally { lock.releaseLock(); }
}

// [r268/r269] จำนวนลำโพง (Radio และ Multimedia) · 0 = ไม่ได้ลง
function spkOf_(p) {
  return mtOf_(p).length ? Math.max(0, Math.min(99, parseInt(p.spk, 10) || 0)) : 0;
}

// จุดติดตั้งที่เลือก (กรองเฉพาะค่าที่อนุญาต)
function ptsOf_(p) {
  if (mtOf_(p)[0] === 'Radio' && spkOf_(p)) return [];   // [r268] Radio ที่ลงจำนวนลำโพง = ไม่มีจุดติดตั้ง/จอ
  var ok = ['Top Shelf', 'Over Vault', 'Open Type', 'หลัง Cashier', 'หลัง Cafe', 'POS', 'อื่นๆ'];
  if (p.media !== true || !Array.isArray(p.pts)) return [];
  return p.pts.filter(function (x) { return ok.indexOf(x) >= 0; }).slice(0, 7);
}
function ptcOf_(p) {
  var a = ptsOf_(p), c = (p && p.cnt) || {}, o = {};
  a.forEach(function (n) {
    var x = c[n] || {}, s = Math.max(0, Math.min(99, parseInt(x.s, 10) || 0));
    o[n] = { p: n === 'POS' ? s : Math.max(0, Math.min(99, parseInt(x.p, 10) || 0)), s: s };
  });
  return o;
}
function ptsTxt_(p) {
  var a = ptsOf_(p); if (!a.length) return '';
  var c = ptcOf_(p);
  var t = a.map(function (n) { return n + ' ' + (n === 'POS' ? c[n].s + ' จอ' : c[n].p + ' จุด/' + c[n].s + ' จอ'); }).join(', ');
  var o = String(p.ptother || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return 'จุดติดตั้ง: ' + t + (o ? ' (อื่นๆ: ' + o + ')' : '') + ' · ';
}

// หมายเหตุรวม: สรุปจุดติดตั้ง/ไม่พบสื่อ + Remark ที่พิมพ์
function noteOf_(p) {
  var rm = String(p.note || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  var mt = mtOf_(p);
  var h = p.media === false ? 'ไม่พบสื่อ' : [mt.length ? 'ประเภท: ' + mt.join(', ') : '', ptsTxt_(p).replace(/ · $/, ''), spkOf_(p) ? 'ลำโพง ' + spkOf_(p) + ' ตัว' : ''].filter(Boolean).join(' · ');
  return h && rm ? h + ' · Remark: ' + rm : (h || rm);
}

// ประเภทสื่อ: Multimedia (ภาพและเสียง) / Radio (เสียงอย่างเดียว)
function mtOf_(p) {
  if (p.media !== true || !Array.isArray(p.mt)) return [];
  var one = p.mt.filter(function (x) { return x === 'Multimedia' || x === 'Radio'; })[0];   // [r195] เลือกได้อย่างเดียว
  return one ? [one] : [];
}

// ===== Super Admin: ดูภาพรวมหมุดทั้งหมด (อ่านอย่างเดียว) =====
// สิทธิ์ = อีเมลใน Script Property SUPER_ADMINS (คั่นด้วย ,) · ไม่ฝังอีเมลในโค้ด
// [r244] เติมจังหวัด/เขต-อำเภอให้หมุดที่มีสื่อ (Super Admin เปิด Popup "มีสื่อ" แล้วหน้าเว็บเรียกซ้ำจนครบ) · แปลงพิกัดด้วย OSM Nominatim (ฟรี ไม่ใช้คีย์ · ≤1 ครั้ง/วินาที ตามเงื่อนไขบริการ) · เก็บลงหมุดครั้งเดียว ไม่ทำให้การส่งหมุดของทีมช้า
// [r257] ถามผู้ให้บริการสำรองก่อน: BigDataCloud ให้ จังหวัด + อำเภอ/เขต ครบกว่า OSM (OSM มักตอบเป็น อบต./ตำบล) · OSM ใช้เมื่อ BigDataCloud ไม่ได้
function geoName_(lat, lng) {
  var g = null, o = null;
  try { g = geoBdc_(lat, lng); } catch (e) {}
  if (g && g.pv && g.dt) return g;
  try { o = geoOsm_(lat, lng); } catch (e2) {}
  if (o && o.pv && o.dt) return o;
  return (g && g.pv) ? { pv: g.pv, dt: '' } : (o || null);
}
function geoOsm_(lat, lng) {
  var r = UrlFetchApp.fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=14&accept-language=th&lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng), { muteHttpExceptions: true, headers: { 'User-Agent': 'VANTAGE-Survey/1.0' } });
  if (r.getResponseCode() !== 200) return null;
  var a = (JSON.parse(r.getContentText()).address) || {}, pv = String(a.province || a.state || '').replace(/^จังหวัด/, '').trim(), bkk = /กรุงเทพ/.test(pv + ' ' + (a.city || ''));
  if (!pv && bkk) pv = 'กรุงเทพมหานคร'; if (!pv) return null;
  var c = [a.suburb, a.city_district, a.district, a.county], re = bkk ? /^เขต/ : /^อำเภอ/, dt = '', i;
  for (i = 0; i < c.length; i++) if (c[i] && re.test(c[i])) { dt = c[i]; break; }
  // [r249] เขต/อำเภอเท่านั้น · ไม่ใช้ตำบล/แขวง/อบต. มาแทน (ไม่เจอ = เว้นว่าง ไม่เดา)
  return { pv: pv.slice(0, 60), dt: dt.slice(0, 60) };
}
// [r248] ตัวสำรอง: BigDataCloud (ฟรี ไม่ใช้คีย์) เมื่อ OSM ตอบไม่ได้ · ได้จังหวัดครบทุกพิกัดในไทย
function geoBdc_(lat, lng) {
  var r = UrlFetchApp.fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=th&latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lng), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  var j = JSON.parse(r.getContentText()), pv = String(j.principalSubdivision || '').replace(/^จังหวัด/, '').trim(), dt = '';
  if (!pv) return null;
  ((j.localityInfo && j.localityInfo.administrative) || []).forEach(function (a) { if (!dt && /^(เขต|อำเภอ)/.test(a.name || '')) dt = a.name; });
  return { pv: pv.slice(0, 60), dt: dt.slice(0, 60) };
}
function geo_(p) {
  adminChk_(p);
  var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE); if (!it.hasNext()) return { ok: true, done: {}, left: 0 };
  var db = JSON.parse(it.next().getBlob().getDataAsString('UTF-8')), pins = db.pins || [], now = Date.now(), known = {}, done = {}, n = 0, left = 0, fail = {};
  var key = function (x) { return Number(x.lat).toFixed(4) + ',' + Number(x.lng).toFixed(4); };
  var okDt = function (d) { return !d || /^(เขต|อำเภอ)/.test(d); };   // [r249] ค่าเดิมที่เป็นตำบล/อบต. ถือว่าผิด → เติมใหม่
  pins.forEach(function (x) { if (x.pv && x.dt && okDt(x.dt)) known[key(x)] = [x.pv, x.dt]; });
  pins.filter(function (x) { return x.media === true && !x.test && (!x.pv || !okDt(x.dt) || (!x.dt && !(x.dz && now - x.dz < 86400000))) && x.lat != null && x.lng != null && !(x.gz && now - x.gz < 300000); }).forEach(function (x) {
    var k = key(x); if (known[k]) { done[x.id] = known[k]; return; }
    if (n >= 4) { left++; return; }
    if (n > 0) Utilities.sleep(1100); n++;
    var g = null; try { g = geoName_(x.lat, x.lng); } catch (e) {}
    if (g) { known[k] = [g.pv, g.dt]; done[x.id] = known[k]; } else fail[x.id] = 1;
  });
  if (Object.keys(done).length || Object.keys(fail).length) {
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      var it2 = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE), f2 = it2.next(), db2 = JSON.parse(f2.getBlob().getDataAsString('UTF-8')), ch = false;
      (db2.pins || []).forEach(function (x) { if (done[x.id]) { x.pv = done[x.id][0]; x.dt = done[x.id][1]; if (x.dt) delete x.dz; else x.dz = now; ch = true; } else if (fail[x.id]) { x.gz = now; ch = true; } });
      if (ch) f2.setContent(JSON.stringify(db2));
    } finally { lock.releaseLock(); }
  }
  return { ok: true, done: done, left: left };
}
function admin_(p) {
  var me = chkSess_(p.sess);
  if (admins_().indexOf(me.email) < 0) throw new Error('บัญชีนี้ไม่มีสิทธิ์ Super Admin');
  var folder = DriveApp.getFolderById(prop_('FOLDER_ID')), it = folder.getFilesByName(FILE);
  var db = it.hasNext() ? JSON.parse(it.next().getBlob().getDataAsString('UTF-8')) : { pins: [] };
  var pins = (db.pins || []).map(function (x) {
    return { id: x.id, k: x.k, lat: x.lat, lng: x.lng, acc: x.acc, media: x.media, pts: x.pts || [], ptc: x.ptc || {}, mt: x.mt || [],
      spk: x.spk || 0, name: x.name || '', note: x.note || '', test: !!x.test, by: x.by, at: x.at, team: x.team || '', nph: (x.ph || []).length, ph: x.ph || [], ed: x.ed || null, qk: x.qk ? x.qk.c : '', rc: x.rc || '', pv: x.pv || '', dt: x.dt || '', dz: x.dz || 0 };
  });
  // [r185] nw (สาขาใหม่?) คำนวณครั้งเดียวต่อหมุดแล้วแคช 1 ชม. → ไม่ต้องอ่าน comp_base.json ก้อนใหญ่ทุกครั้งที่เปิดหน้า
  try {
    var C5 = CacheService.getScriptCache(), nwm = {}; try { nwm = JSON.parse(C5.get('adm_nw') || '{}'); } catch (e6) {}
    var need = pins.filter(function (x) { return !(x.id in nwm); });
    if (need.length) {
      var bs = baseCached_();
      need.forEach(function (x) { var rows = bs.src[x.k] || [], hit = false; for (var i = 0; i < rows.length && !hit; i++) { var la = Number(rows[i][2]), lo = Number(rows[i][3]); if (Math.abs(la - x.lat) > 0.002 || Math.abs(lo - x.lng) > 0.002) continue; if (distM_(la, lo, x.lat, x.lng) <= DUP_M) hit = true; } nwm[x.id] = hit ? 0 : 1; });
      try { var ns = JSON.stringify(nwm); if (ns.length < 90000) C5.put('adm_nw', ns, 3600); } catch (e7) {}
    }
    pins.forEach(function (x) { x.nw = !!nwm[x.id]; });
  } catch (e5) {}
  return { ok: true, me: me.email, can: approvers_().indexOf(me.email) >= 0, lim: viewers_().indexOf(me.email) >= 0, on: presence_(), rv: reviews_(), upd: db.upd || '', brands: Object.keys(BRANDS), teams: TEAMS, pins: pins };
}
// ผู้อนุมัติหมุด (กด ผ่าน/ไม่ผ่าน) = Script Property APPROVERS (คั่น ,) · Super Admin คนอื่นดูได้อย่างเดียว · ไม่ตั้ง = ไม่มีใครอนุมัติได้
function approvers_() { var v = ''; try { v = prop_('APPROVERS'); } catch (e) {} return String(v).toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
// [r254] ผู้ดูแบบจำกัด (Script Property VIEWERS · ต้องอยู่ใน SUPER_ADMINS ด้วย): ดู ภาพรวม/หมุด/มีสื่อ/วิเคราะห์ ได้ · ไม่เห็น Team map · แก้ไข/ลบหมุดไม่ได้ (บังคับที่เซิร์ฟเวอร์)
function viewers_() { var v = ''; try { v = prop_('VIEWERS'); } catch (e) {} return String(v).toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function adminW_(p) { var me = adminChk_(p); if (viewers_().indexOf(me.email) >= 0) throw new Error('บัญชีนี้ดูได้อย่างเดียว ไม่สามารถแก้ไข/ลบได้'); return me; }
function admins_() { return prop_('SUPER_ADMINS').toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean); }

// ===== สถานะออนไลน์ (heartbeat จากหน้าสำรวจ/หน้า Admin ทุก ~45 วิ) · เก็บใน CacheService 6 ชม. =====
var ONLINE_SEC = 120;
function ping_(p) {
  var me = chkSess_(p.sess), team = String(p.team || ''); if (team && TEAMS.indexOf(team) < 0) team = '';
  var pic = String(p.pic || ''); if (pic.length > 400 || pic.indexOf('https://') !== 0 || pic.indexOf('.googleusercontent.com/') < 0 || /[\s"'<>]/.test(pic)) pic = '';
  var lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    var c = CacheService.getScriptCache(), m = {}; try { m = JSON.parse(c.get('PRES') || '{}'); } catch (e) {}
    var now = Date.now(); Object.keys(m).forEach(function (k) { if (now - m[k][0] > 21600000) delete m[k]; });
    var old = m[me.email] || []; m[me.email] = [now, team || old[1] || '', pic || old[2] || ''];
    c.put('PRES', JSON.stringify(m), 21600);
    try { trkFlush_(trkBuf_()); } catch (e9) {}   // [r272] เก็บจุดที่ค้างในแคชลงไฟล์ แม้คนนั้นหยุดเดินแล้ว
  } finally { lock.releaseLock(); }
  try { regTouch_(me.email, team, pic); } catch (e8) {}
  return { ok: true };
}
// ===== แผนที่คู่แข่ง VANTAGE (ให้ทีมสำรวจดูตำแหน่งร้านคู่แข่ง · เฉพาะชื่อร้าน+พิกัด ไม่ส่งที่อยู่/เบอร์) =====
// ข้อมูลจาก comp_base.json ในโฟลเดอร์ VANTAGE_System (ชุดเดียวกับหน้า Back) · ต้องมีเซสชันล็อกอิน
function map_(p) { chkSess_(p.sess); return mapData_(); }
var DUP_M = 80;   // ใกล้สาขาเดิมไม่เกิน 80 ม. = สาขาเดียวกัน (เกณฑ์เดียวกับ Vantage) · เข้าแล้ว = เข้าถาวร ไม่มีวันหมดอายุ
function distM_(la1, lo1, la2, lo2) {
  var R = 6371000, p1 = la1 * Math.PI / 180, p2 = la2 * Math.PI / 180, dp = p2 - p1, dl = (lo2 - lo1) * Math.PI / 180;
  var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}
// ผลตรวจของ Super Admin: รวมไฟล์ผลตรวจ (ผ่าน/ไม่ผ่าน) กับไฟล์อนุมัติฝั่ง Vantage → { ok:{id:1}, no:{id:1} } · ไม่ผ่านชนะเสมอ
function reviewMap_() {
  var f = DriveApp.getFolderById(prop_('FOLDER_ID')), ok = {}, no = {};
  var it = f.getFilesByName(REVIEW); try { var m = it.hasNext() ? JSON.parse(it.next().getBlob().getDataAsString('UTF-8')) : {}; Object.keys(m).forEach(function (id) { if (m[id] && m[id].r === 'ok') ok[id] = 1; else if (m[id] && m[id].r === 'bad') no[id] = 1; }); } catch (e) {}
  var it3 = f.getFilesByName('comp_survey_ok.json'); try { var o = it3.hasNext() ? JSON.parse(it3.next().getBlob().getDataAsString()) : {}; Object.keys(o.ok || {}).forEach(function (id) { ok[id] = 1; }); Object.keys(o.no || {}).forEach(function (id) { no[id] = 1; }); } catch (e3) {}
  Object.keys(no).forEach(function (id) { delete ok[id]; });
  return { ok: ok, no: no };
}
// หมุดที่ทีมส่งมา (ไม่รวมข้อมูลจำลอง/ที่ถูกปฏิเสธ) · ap=true เมื่อ Super Admin อนุมัติแล้ว
// เข้าแล้ว = ทุกหมุดที่ไม่ถูกปฏิเสธ (กันทีมไปซ้ำ) · สาขาใหม่ที่ Vantage ไม่เคยมี จะขึ้นแผนที่ต่อเมื่อ ap=true เท่านั้น
function teamPins_() {
  var f = DriveApp.getFolderById(prop_('FOLDER_ID')), pins = [], rm = reviewMap_();
  var it = f.getFilesByName(FILE); if (it.hasNext()) { try { var j = JSON.parse(it.next().getBlob().getDataAsString()); pins = j.pins || j || []; } catch (e) {} }
  return pins.filter(function (p) { return p && !p.test && !rm.no[p.id] && Number(p.lat) >= TH.s && Number(p.lat) <= TH.n && Number(p.lng) >= TH.w && Number(p.lng) <= TH.e; })
    .map(function (p) { p.ap = !!rm.ok[p.id]; return p; });
}
// ฐานสาขาอ้างอิงต่อแบรนด์ (comp_base.json)
function baseSrc_() {
  var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName('comp_base.json');
  if (!it.hasNext()) throw new Error('ยังไม่มีข้อมูลแผนที่');
  var cb = {}; try { cb = JSON.parse(it.next().getBlob().getDataAsString()); } catch (e) { throw new Error('อ่านข้อมูลแผนที่ไม่ได้'); }
  var src = { cj: cb.cj, lw: cb.lawson }, x = cb.x || {};
  ['lg', 'mx', 'td', 'bc', 'lt'].forEach(function (k) { src[k] = x[k]; });
  return { src: src, asof: String(cb.asof || '') };
}
function mapData_() {
  var bs = baseCached_(), src = bs.src, KS = ['cj', 'lw', 'lg', 'mx', 'td', 'bc', 'lt'];
  var pins = []; try { pins = teamPins_(); } catch (e4) {}
  var b = [];
  KS.forEach(function (k) {
    var r = [];
    (src[k] || []).forEach(function (a) {
      var la = Number(a[2]), lo = Number(a[3]);
      if (!(la >= TH.s && la <= TH.n && lo >= TH.w && lo <= TH.e)) return;
      r.push([Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5, String(a[1] || '').slice(0, 48)]);
    });
    pins.filter(function (p) { return p.k === k; }).forEach(function (p) {
      var la = Number(p.lat), lo = Number(p.lng), best = -1, bd = DUP_M + 1;
      for (var i = 0; i < r.length; i++) {
        if (Math.abs(r[i][0] - la) > 0.002 || Math.abs(r[i][1] - lo) > 0.002) continue;
        var d = distM_(r[i][0], r[i][1], la, lo); if (d < bd) { bd = d; best = i; }
      }
      var t = new Date(p.at).getTime(), day = isFinite(t) ? new Date(t).toISOString().slice(0, 10) : 0;
      if (best < 0 && !p.ap) return;   // สาขาใหม่ที่ Vantage ไม่เคยมี → รอ Super Admin อนุมัติก่อนถึงจะขึ้นแผนที่
      if (best < 0) { r.push([Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5, String(p.name || '').slice(0, 48)]); best = r.length - 1; }   // สาขาใหม่จากทีม = เพิ่มในแผนที่ทันที
      if (day && (r[best].length < 4 || String(day) > String(r[best][3]))) r[best][3] = day;
    });
    if (r.length) b.push({ k: k, n: r.length, r: r });
  });
  return { ok: true, asof: bs.asof, b: b };
}
// [r218] อัปเดตแผนที่คู่แข่งบนมือถือแบบเบา: ส่งเฉพาะ "สาขาที่ทีมเข้าแล้ว" [lat,lng,แบรนด์,วันที่เข้า,อนุมัติ,ชื่อ] (ไม่ส่งฐานสาขาทั้งก้อน) · แคชกลาง 20 วิ → กี่เครื่องถามก็คำนวณ/อ่าน Drive ครั้งเดียว
function tp_(p) {
  chkSess_(p.sess); var C = CacheService.getScriptCache(), s = C.get('tpc');
  if (s) { try { return { ok: true, v: JSON.parse(s) }; } catch (e) {} }
  var v = teamPins_().map(function (x) { var t = new Date(x.at).getTime(); return [Math.round(Number(x.lat) * 1e5) / 1e5, Math.round(Number(x.lng) * 1e5) / 1e5, x.k, isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '', x.ap ? 1 : 0, String(x.name || '').slice(0, 48)]; });
  try { var js = JSON.stringify(v); if (js.length < 95000) C.put('tpc', js, 20); } catch (e2) {}
  return { ok: true, v: v };
}
// หมุดของผู้ใช้คนนั้นเอง (แสดงบนแผนที่คู่แข่ง) — ส่งเฉพาะของอีเมลตัวเอง
function mine_(p) {
  var me = chkSess_(p.sess).email, it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE), r = [], rm = reviewMap_();
  if (it.hasNext()) { var pins = []; try { pins = JSON.parse(it.next().getBlob().getDataAsString()); } catch (e) {}
    (pins.pins || pins || []).forEach(function (x) { if (x && String(x.by || '').toLowerCase() === me && x.lat && x.lng) r.push([x.lat, x.lng, x.k, String(x.name || '').slice(0, 48), String(x.at || '').slice(0, 10), rm.ok[x.id] ? 'ok' : rm.no[x.id] ? 'bad' : '']); }); }
  return { ok: true, r: r };
}
function presence_() {
  var m = {}; try { m = JSON.parse(CacheService.getScriptCache().get('PRES') || '{}'); } catch (e) {}
  var reg = {}; try { reg = regGet_(); } catch (e2) {}
  var now = Date.now(), seen = {}, out = [];
  Object.keys(m).forEach(function (k) { seen[k] = 1; var rg = reg[k] || {}; out.push({ e: k, t: m[k][0], team: m[k][1] || rg.team || '', pic: m[k][2] || rg.pic || '', on: now - m[k][0] <= ONLINE_SEC * 1000, f: rg.f || 0 }); });
  Object.keys(reg).forEach(function (k) { if (seen[k]) return; var rg = reg[k] || {}; out.push({ e: k, t: rg.l || 0, team: rg.team || '', pic: rg.pic || '', on: false, f: rg.f || 0 }); });
  return out.sort(function (x, y) { return (y.on ? 1 : 0) - (x.on ? 1 : 0) || y.t - x.t; });
}

// ===== [r196] ทะเบียนผู้ใช้ทุกคนที่เคยเข้ามา (comp_survey_users.json) + เส้นทางตำแหน่งทีม (comp_survey_track.json) =====
var REGF = 'comp_survey_users.json', TRKF = 'comp_survey_track.json';
function jfile_(name) { var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(name); return it.hasNext() ? it.next() : null; }
function jread_(name, dflt) { var f = jfile_(name); if (!f) return dflt; try { return JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) { return dflt; } }
// [r272] ใช้ก่อน "เขียนทับ" เสมอ: ไฟล์มีอยู่แต่อ่านไม่ได้ (Drive สะดุดชั่วคราว) = หยุด ไม่เขียนข้อมูลว่างทับของเดิม
function jreadW_(name, dflt) {
  var f = jfile_(name); if (!f) return dflt; var s = f.getBlob().getDataAsString('UTF-8'); if (!s) return dflt;
  try { return JSON.parse(s); } catch (e) { throw new Error('อ่านข้อมูลไม่สำเร็จ — ลองใหม่อีกครั้ง'); }
}
function jwrite_(name, obj) { var txt = JSON.stringify(obj), f = jfile_(name); if (f) f.setContent(txt); else DriveApp.getFolderById(prop_('FOLDER_ID')).createFile(name, txt, 'application/json'); }
function regGet_() {
  var c = CacheService.getScriptCache(), s = c.get('REG'); if (s) { try { return JSON.parse(s); } catch (e) {} }
  var r = null, f = jfile_(REGF);
  if (f) { try { r = JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e1) { return {}; } }   // [r272] อ่านพลาด = ไม่แคชค่าว่าง 6 ชม.
  else {   // ครั้งแรก: ตั้งต้นจากอีเมลผู้ส่งหมุดที่มีอยู่แล้ว
    r = {}; try { var db = jread_(FILE, { pins: [] }); (db.pins || []).forEach(function (x) { var e2 = String(x.by || '').toLowerCase(); if (!e2) return; var t = new Date(x.at).getTime() || 0, o = r[e2] || { f: t, l: t }; if (t && (!o.f || t < o.f)) o.f = t; if (t > (o.l || 0)) { o.l = t; if (x.team) o.team = x.team; } r[e2] = o; }); } catch (e3) {}
    try { jwrite_(REGF, r); } catch (e4) {}
  }
  try { c.put('REG', JSON.stringify(r), 21600); } catch (e5) {}
  return r;
}
function regTouch_(email, team, pic) {
  var c = CacheService.getScriptCache(), k = 'regt_' + Utilities.base64EncodeWebSafe(email).slice(0, 60);
  if (c.get(k)) return; c.put(k, '1', 600);
  regGet_();
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var r = jreadW_(REGF, {}), now = Date.now(), o = r[email] || { f: now };
    o.l = now; if (team) o.team = team; if (pic) o.pic = pic; r[email] = o; jwrite_(REGF, r); c.put('REG', JSON.stringify(r), 21600);
  } finally { lock.releaseLock(); }
}
// ตำแหน่งทีม: หน้าสำรวจส่งมาเมื่อเปิดใช้งาน (ผู้ใช้กดอนุญาตตำแหน่งทุกครั้ง) · เก็บเฉพาะเมื่อขยับ ≥25 ม. หรือครบ 5 นาที · เก็บ 14 วัน
// [r225] ตำแหน่งล่าสุดของทุกคน (แคชกลาง 6 ชม.) → หน้า Team map ดึงทุก 3 วิโดยไม่ต้องอ่านไฟล์ประวัติทั้งก้อน · loc_ อัปเดตแคชทันทีที่ได้ตำแหน่ง · แคชหาย = สร้างใหม่จากไฟล์
function lastAll_() {
  var C = CacheService.getScriptCache(), s = C.get('LASTALL'); if (s) { try { return JSON.parse(s); } catch (e) {} }
  var db = jread_(TRKF, {}), o = {}; Object.keys(db).forEach(function (k) { var a = db[k] || []; if (a.length) o[k] = a[a.length - 1]; });
  try { C.put('LASTALL', JSON.stringify(o), 21600); } catch (e2) {} return o;
}
// [r272] จุดใหม่พักในแคชกลาง (TRB) แล้วเขียนลงไฟล์รวมทุกคนนาทีละครั้ง · เดิมทุกจุดของทุกคนเขียนไฟล์ทั้งก้อนและล็อกระบบ → ตอนทีมลงพร้อมกันหลายคน การส่งหมุดต้องรอคิว
function trkBuf_() { try { return JSON.parse(CacheService.getScriptCache().get('TRB') || '{}'); } catch (e) { return {}; } }
function trkFlush_(b) {   // ต้องถือ lock อยู่ก่อนเรียก
  var ks = Object.keys(b), now = Date.now(), t0 = now, n = 0, cut = now - 14 * 864e5; if (!ks.length) return;
  ks.forEach(function (k) { n += b[k].length; if (b[k][0] && b[k][0][0] < t0) t0 = b[k][0][0]; });
  if (now - t0 < 60000 && n < 600) return;
  var db = jreadW_(TRKF, {}), ad = []; try { ad = admins_(); } catch (e) {}
  ks.forEach(function (k) {
    var a = (db[k] || []).concat(b[k]).filter(function (x) { return x[0] >= cut; });
    db[k] = ad.indexOf(k) >= 0 ? a.slice(-1) : a.slice(-2500);   // [r216] Super Admin: เก็บแค่ตำแหน่งล่าสุด
  });
  jwrite_(TRKF, db); CacheService.getScriptCache().remove('TRB');
}
function trkAll_() {   // ไฟล์ + จุดที่ยังพักในแคช (ตัดเวลาซ้ำ)
  var b = trkBuf_(), db = jread_(TRKF, {});
  Object.keys(b).forEach(function (k) { var a = db[k] || [], h = {}; a.forEach(function (x) { h[x[0]] = 1; }); db[k] = a.concat(b[k].filter(function (x) { return !h[x[0]]; })); });
  return db;
}
function loc_(p) {
  var me = chkSess_(p.sess).email, la = Number(p.lat), lo = Number(p.lng), ac = Math.round(Number(p.acc) || 0);
  if (!(la >= TH.s && la <= TH.n && lo >= TH.w && lo <= TH.e)) throw new Error('พิกัดไม่ถูกต้อง');
  try { lcMark_(me); } catch (e9) {}
  if (p.first === 1) { try { lcnMark_(me, p.vn); } catch (e10) {} }
  if (!(ac > 0 && ac <= 500)) return { ok: true, skip: 1 };
  var now = Date.now(), C = CacheService.getScriptCache(), key = 'trl_' + Utilities.base64EncodeWebSafe(me).slice(0, 60), last = null;
  try { last = JSON.parse(C.get(key) || 'null'); } catch (e) {}
  if (last && now - last[0] < 60000 && distM_(last[1], last[2], la, lo) < 10) return { ok: true, skip: 1 };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var pt = [now, Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5, ac];
    try { var la0 = lastAll_(); la0[me] = pt; C.put('LASTALL', JSON.stringify(la0), 21600); } catch (e11) {}
    var b = trkBuf_(); (b[me] = b[me] || []).push(pt); C.put('TRB', JSON.stringify(b), 21600);
    C.put(key, JSON.stringify([now, la, lo]), 21600);
    try { trkFlush_(b); } catch (e12) {}
  } finally { lock.releaseLock(); }
  return { ok: true };
}
// Super Admin: ความเคลื่อนไหวของทีม (days = 1-14)
function track_(p) {
  adminW_(p);   // [r254] ข้อมูลตำแหน่งทีม = เฉพาะ Super Admin เต็มสิทธิ์
  // [r214] เส้นวิ่งรายวัน: u = อีเมล · day = YYYY-MM-DD (เวลาไทย) → จุดทั้งหมดของวันนั้นของคนนั้นเท่านั้น (ย้อนหลังได้ 14 วัน)
  if (p.u && /^\d{4}-\d{2}-\d{2}$/.test(String(p.day || ''))) {
    var s0 = new Date(p.day + 'T00:00:00+07:00').getTime(), e0 = s0 + 864e5, dbr = trkAll_(), ue = String(p.u).toLowerCase(), ar = dbr[ue] || dbr[p.u] || [], oo = {};
    var isAd = false; try { isAd = admins_().indexOf(ue) >= 0; } catch (e8) {}   // [r222] Super Admin ไม่มีเส้นวิ่ง (ประวัติเก่าก็ไม่ส่งออก)
    oo[ue] = isAd ? [] : ar.filter(function (x) { return x[0] >= s0 && x[0] < e0; });
    return { ok: true, tr: oo, day: p.day, now: Date.now() };
  }
  if (p.last) {   // [r225] ตำแหน่งล่าสุด (Team map) อ่านจากแคชกลาง ไม่แตะไฟล์ประวัติ
    var dl = Math.max(1, Math.min(14, Number(p.days) || 2)), cl = Date.now() - dl * 864e5, al = lastAll_(), ol = {};
    Object.keys(al).forEach(function (k) { if (al[k] && al[k][0] >= cl) ol[k] = [al[k]]; });
    return { ok: true, reg: presence_(), tr: ol, now: Date.now() };
  }
  var days = Math.max(1, Math.min(14, Number(p.days) || 2)), cut = Date.now() - days * 864e5, db = trkAll_(), o = {};
  Object.keys(db).forEach(function (k) { var a = (db[k] || []).filter(function (x) { return x[0] >= cut; }); if (a.length) o[k] = p.last ? [a[a.length - 1]] : a; });
  return { ok: true, reg: presence_(), tr: o, now: Date.now() };
}

// แคชฐานสาขา (comp_base.json ก้อนใหญ่) แบบบีบอัด 1 ชม. → แผนที่/แอดมินไม่ต้องอ่านไฟล์ใหญ่ทุกครั้ง
function baseCached_() {
  var C = CacheService.getScriptCache(), n = Number(C.get('cbN') || 0);
  if (n > 0) {
    var parts = [];
    for (var i = 0; i < n; i++) { var x = C.get('cb' + i); if (!x) { parts = null; break; } parts.push(x); }
    if (parts) { try { return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(parts.join('')), 'application/x-gzip')).getDataAsString()); } catch (e) {} }
  }
  var bs = baseSrc_();
  try {
    var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(bs), 'application/json')).getBytes()), cnt = Math.ceil(b64.length / 90000);
    if (cnt <= 40) { for (var j = 0; j < cnt; j++) C.put('cb' + j, b64.substr(j * 90000, 90000), 3600); C.put('cbN', String(cnt), 3600); }
  } catch (e2) {}
  return bs;
}

// ===== สุ่มตรวจงาน (Super Admin): ดูรูปหมุด + บันทึกผลตรวจ ผ่าน/ไม่ผ่าน =====
var REVIEW = 'comp_survey_review.json';
function adminChk_(p) { var me = chkSess_(p.sess); if (admins_().indexOf(me.email) < 0) throw new Error('บัญชีนี้ไม่มีสิทธิ์ Super Admin'); return me; }
function reviews_() {
  var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(REVIEW);
  try { return it.hasNext() ? JSON.parse(it.next().getBlob().getDataAsString('UTF-8')) : {}; } catch (e) { return {}; }
}
function photo_(p) {
  adminChk_(p);
  // [r185] รับรหัสไฟล์ตรง ๆ (ไม่ต้องอ่านไฟล์หมุดทั้งก้อนทุกรูป) · ต้องอยู่ในโฟลเดอร์ Survey_Photos เท่านั้น
  var fid = String(p.fid || '');
  if (/^[\w-]{20,80}$/.test(fid)) {
    var ff = DriveApp.getFileById(fid), pa = ff.getParents();
    if (!pa.hasNext() || pa.next().getName() !== 'Survey_Photos') throw new Error('ไม่พบรูป');
    return { ok: true, img: 'data:image/jpeg;base64,' + Utilities.base64Encode(ff.getBlob().getBytes()) };
  }
  var id = String(p.id || ''), i = Number(p.i) || 0, it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE);
  var db = it.hasNext() ? JSON.parse(it.next().getBlob().getDataAsString('UTF-8')) : { pins: [] };
  var pin = (db.pins || []).filter(function (x) { return x.id === id; })[0];
  if (!pin || !pin.ph || !pin.ph[i]) throw new Error('ไม่พบรูป');
  var pf = DriveApp.getFileById(pin.ph[i]); if (!inPhotos_(pf)) throw new Error('ไม่พบรูป');
  return { ok: true, img: 'data:image/jpeg;base64,' + Utilities.base64Encode(pf.getBlob().getBytes()) };
}
// [r195] Super Admin (ทั้ง 2 คน) แก้ข้อมูลหมุดที่ทีมส่งมาได้ · ตำแหน่ง/รูป/ผู้ส่ง/เวลาส่ง ไม่เปลี่ยน · บันทึก ed = ผู้แก้+เวลา
function edit_(p) {
  var me = adminW_(p), id = String(p.id || '').replace(/[^\w-]/g, '');
  if (!id) throw new Error('ข้อมูลไม่ถูกต้อง');
  var name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!name) throw new Error('กรุณากรอกชื่อสาขา');
  var k = String(p.k || ''), team = String(p.team || '');
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var folder = DriveApp.getFolderById(prop_('FOLDER_ID')), it = folder.getFilesByName(FILE); if (!it.hasNext()) throw new Error('ไม่พบข้อมูล');
    var f = it.next(), db = JSON.parse(f.getBlob().getDataAsString('UTF-8')), pins = db.pins || [], pin = pins.filter(function (x) { return x.id === id; })[0];
    if (!pin) throw new Error('ไม่พบหมุดนี้');
    if (BRANDS[k]) pin.k = k;
    if (TEAMS.indexOf(team) >= 0) pin.team = team;
    var q = { media: p.media === false ? false : (p.media === true ? true : pin.media), mt: p.mt, pts: p.pts, cnt: p.cnt, spk: p.spk === undefined ? pin.spk : p.spk, ptother: p.ptother, note: p.note };
    if (q.media === true && !mtOf_(q).length) throw new Error('เลือกประเภทสื่อ (Multimedia หรือ Radio) ก่อน');
    pin.media = q.media; pin.pts = ptsOf_(q); pin.ptc = ptcOf_(q); pin.mt = mtOf_(q); pin.spk = spkOf_(q); pin.name = cleanName_(name, k); pin.note = noteOf_(q);
    pin.ed = { by: me.email, at: new Date().toISOString() }; delete pin.qk;   // แก้ข้อมูลแล้ว = ให้ระบบตรวจใหม่
    var txt = JSON.stringify({ pins: pins, upd: new Date().toISOString() }); f.setContent(txt);
    try { var C = CacheService.getScriptCache(); C.remove('adm_nw'); } catch (e2) {}
    return { ok: true, pin: { id: pin.id, k: pin.k, team: pin.team || '', media: pin.media, pts: pin.pts || [], ptc: pin.ptc || {}, mt: pin.mt || [], spk: pin.spk || 0, name: pin.name, note: pin.note || '', ed: pin.ed } };
  } finally { lock.releaseLock(); }
}

// [r272] รายการ "ควรตรวจ": Super Admin กดยืนยันว่าปกติ → จำรหัสข้อสังเกตที่ตรวจแล้วไว้ที่หมุด (มีข้อสังเกตใหม่จะขึ้นอีก)
function qok_(p) {
  var me = adminW_(p), id = String(p.id || '').replace(/[^\w-]/g, ''), c = String(p.c || '').replace(/[^a-z,]/g, '').slice(0, 80); if (!id || !c) throw new Error('ข้อมูลไม่ถูกต้อง');
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var f = jfile_(FILE), db = jreadW_(FILE, { pins: [] }), pin = (db.pins || []).filter(function (x) { return x.id === id; })[0]; if (!f || !pin) throw new Error('ไม่พบหมุดนี้');
    pin.qk = { c: c, by: me.email, at: new Date().toISOString() }; db.upd = new Date().toISOString(); f.setContent(JSON.stringify(db));
    return { ok: true, qk: c };
  } finally { lock.releaseLock(); }
}

// [r202] Super Admin ลบหมุดที่ทีมส่งซ้ำ/มั่ว · ไม่ลบทิ้งถาวร: ย้ายไปเก็บที่ comp_survey_deleted.json (กู้คืนได้) · หมุดจะหายจากทุกหน้า (Survey/Admin/Vantage ภายใน ~2 นาที)
function del_(p) {
  var me = adminW_(p), id = String(p.id || '').replace(/[^\w-]/g, ''); if (!id) throw new Error('ข้อมูลไม่ถูกต้อง');
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var it = DriveApp.getFolderById(prop_('FOLDER_ID')).getFilesByName(FILE); if (!it.hasNext()) throw new Error('ไม่พบข้อมูล');
    var f = it.next(), db = JSON.parse(f.getBlob().getDataAsString('UTF-8')), pins = db.pins || [], pin = pins.filter(function (x) { return x.id === id; })[0];
    if (!pin) throw new Error('ไม่พบหมุดนี้ (อาจถูกลบไปแล้ว)');
    var arc = jreadW_('comp_survey_deleted.json', []); arc.push({ pin: pin, by: me.email, at: new Date().toISOString() }); if (arc.length > 2000) arc = arc.slice(-2000); jwrite_('comp_survey_deleted.json', arc);
    f.setContent(JSON.stringify({ pins: pins.filter(function (x) { return x.id !== id; }), upd: new Date().toISOString() }));
    try { CacheService.getScriptCache().remove('adm_nw'); } catch (e2) {}
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}

function review_(p) {
  var me = adminChk_(p); if (approvers_().indexOf(me.email) < 0) throw new Error('บัญชีนี้ดูได้อย่างเดียว — เฉพาะผู้อนุมัติที่กำหนดเท่านั้นที่กด ผ่าน/ไม่ผ่านได้');
  var  id = String(p.id || '').replace(/[^\w-]/g, ''), r = String(p.r || '');
  if (!id || ['ok', 'bad', ''].indexOf(r) < 0) throw new Error('ข้อมูลไม่ถูกต้อง');
  var note = String(p.note || '').replace(/\s+/g, ' ').trim().slice(0, 200), lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var f = DriveApp.getFolderById(prop_('FOLDER_ID')), it = f.getFilesByName(REVIEW), file = it.hasNext() ? it.next() : null, m = jreadW_(REVIEW, {});
    if (!r) delete m[id]; else m[id] = { r: r, by: me.email, at: new Date().toISOString(), note: note };
    var txt = JSON.stringify(m); if (file) file.setContent(txt); else f.createFile(REVIEW, txt, 'application/json');
    return { ok: true, rv: m[id] || null };
  } finally { lock.releaseLock(); }
}
