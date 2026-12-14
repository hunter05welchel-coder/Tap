// Customer accounts on etchwelltap.com: sign up with an email and password, see the tags you own, your orders,
// your plans and how often each tag is tapped, share a tag with family, hand a gift over, and get a phone
// notification or email when someone taps a lost pet tag or if-found tag.
//
// Added to the Store (index.js) as methods, so it shares the one SQLite database.
// Passwords are stored only as salted PBKDF2 hashes; sign-in sessions only as hashes of a random token in an
// HttpOnly cookie. Tags join an account only in ways that prove the person ordered them or was given them:
// an order placed while signed in, an order placed on the same phone just before signing up (a one-time claim
// in that browser), an order whose email matches an account whose email has been checked, a gift or share link
// from the owner, or Etchwell linking it by hand. A phone number alone never claims anything, because anyone can
// type someone else's number.
import { makeVapid, sendPush, pushEndpointOk } from './push.js';

const CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const rand = n => { const b = crypto.getRandomValues(new Uint8Array(n)); let s = ''; for (const x of b) s += CHARS[x % CHARS.length]; return s; };
async function sha256(text) { const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(String(s).match(/../g).map(h => parseInt(h, 16)));
const ITER = 100000;   // the most PBKDF2 rounds Cloudflare Workers allow
async function hashPass(pass, saltHex) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return 'pbkdf2$' + ITER + '$' + hex(salt) + '$' + hex(bits);
}
async function passOk(pass, stored) {
  const p = String(stored || '').split('$'); if (p.length !== 4) return false;
  const again = (await hashPass(pass, p[2])).split('$')[3];
  let diff = again.length ^ p[3].length; for (let i = 0; i < again.length; i++) diff |= again.charCodeAt(i) ^ (p[3].charCodeAt(i) || 0);
  return diff === 0;
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const DAY = 86400000;
const PLAN_NAMES = { plus: 'Etchwell Unlimited', shop: 'Shop plan', care: 'Tag care' };
const ALERT_TYPES = { p: 1, f: 1 };
const SAVE_TYPES = { b: 1, s: 1, r: 1, t: 1 };   // the cards worth keeping: business, social, shop and tip cards   // pet tags and if-found tags tell their owner when they are tapped
const COOKIE = 'ew_s', STAY = 400 * 86400;   // the login lasts 400 days from the last visit to their account (the most browsers keep a cookie)
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const F = (status, error) => J({ error }, status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const digits = v => String(v || '').replace(/[^0-9]/g, '');

export const accountMixin = {
  initAccounts() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL, pass TEXT NOT NULL, email_alerts INTEGER NOT NULL DEFAULT 1, verified_at INTEGER, created_at INTEGER NOT NULL, seen_at INTEGER);
      CREATE TABLE IF NOT EXISTS csessions (token_hash TEXT PRIMARY KEY, customer INTEGER NOT NULL, created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS owners (code TEXT NOT NULL, customer INTEGER NOT NULL, role TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (code, customer));
      CREATE INDEX IF NOT EXISTS owners_customer ON owners(customer);
      CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, customer INTEGER, code TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
      CREATE TABLE IF NOT EXISTS pushsubs (endpoint TEXT PRIMARY KEY, customer INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS taps (code TEXT NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (code, day));
      CREATE TABLE IF NOT EXISTS taplog (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, at INTEGER NOT NULL, lat REAL, lng REAL);
      CREATE INDEX IF NOT EXISTS taplog_code ON taplog(code, at);
      CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY AUTOINCREMENT, customer INTEGER NOT NULL, kind TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, created_by INTEGER);
      CREATE TABLE IF NOT EXISTS attempts (k TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS credits (id INTEGER PRIMARY KEY AUTOINCREMENT, customer INTEGER NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, created_by INTEGER NOT NULL, request_id INTEGER, used_at INTEGER);
      CREATE INDEX IF NOT EXISTS credits_customer ON credits(customer, used_at);
      CREATE TABLE IF NOT EXISTS saves (customer INTEGER NOT NULL, code TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', saved_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (customer, code));
      CREATE INDEX IF NOT EXISTS saves_code ON saves(code);
      CREATE INDEX IF NOT EXISTS attempts_k ON attempts(k, at);
    `);
    for (const col of ['customer INTEGER', "for_whom TEXT NOT NULL DEFAULT 'me'", 'claim TEXT']) { try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there */ } }
  },

  // ---- small helpers
  mailOn() { return !!this.env.RESEND_KEY; },
  // Replies to the site's emails go to the owner's own inbox: hello@etchwelltap.com only sends until the domain can take
  // mail. Once the owner's account email is on the domain (it can receive by then), replies go to hello@ as they are.
  replyTo() {
    const o = this.ownerAccount(), c = o ? this.row('SELECT email FROM customers WHERE id = ?', o) : null;
    return c && c.email && !/@etchwelltap\.com$/i.test(c.email) ? c.email : '';
  },
  async mail(to, subject, text) {
    if (!this.mailOn()) return false;
    try {
      const r = await fetch((this.env.MAIL_API || 'https://api.resend.com') + '/emails', { method: 'POST', headers: { authorization: 'Bearer ' + this.env.RESEND_KEY, 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign({ from: this.env.MAIL_FROM || 'Etchwell <hello@etchwelltap.com>', to: [to], subject, text }, this.replyTo() ? { reply_to: this.replyTo() } : {})) });
      return r.ok;
    } catch (e) { return false; }
  },
  // Counts tries for a key; true when the limit for the window is reached. Old tries are cleared as we go.
  // an order they can open again in Build your card: a tag of their own, not a change, a gift card or one card of a team order
  canReorder(r) { return !!(r && r.payload && r.type && !r.team && !['change', 'plus', 'giftcard'].includes(r.item || '')); },
  limited(k, max, ms, add = true) {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE at < ?', now - DAY);
    const n = (this.row('SELECT COUNT(*) AS n FROM attempts WHERE k = ? AND at > ?', k, now - ms) || {}).n;
    if (n >= max) return true;
    if (add) this.sql.exec('INSERT INTO attempts (k, at) VALUES (?, ?)', k, now);
    return false;
  },
  tried(k) { this.sql.exec('INSERT INTO attempts (k, at) VALUES (?, ?)', k, Date.now()); },
  async ipKey(request) { return (await sha256('etchwell-ip:' + (request.headers.get('cf-connecting-ip') || 'unknown'))).slice(0, 20); },
  async customer(request) {
    const m = new RegExp('(?:^|;\\s*)' + COOKIE + '=(es_[A-Z0-9]{32})').exec(request.headers.get('cookie') || '');
    if (!m) return null;
    const s = this.row('SELECT customer, seen_at FROM csessions WHERE token_hash = ?', await sha256(m[1]));
    if (!s) return null;
    const c = this.row('SELECT * FROM customers WHERE id = ?', s.customer);
    if (c && Date.now() - s.seen_at > 3600000) { this.sql.exec('UPDATE csessions SET seen_at = ? WHERE token_hash = ?', Date.now(), await sha256(m[1])); this.sql.exec('UPDATE customers SET seen_at = ? WHERE id = ?', Date.now(), c.id); }
    return c;
  },
  async session(customerId) {
    const token = 'es_' + rand(32), now = Date.now();
    this.sql.exec('INSERT INTO csessions (token_hash, customer, created_at, seen_at) VALUES (?, ?, ?, ?)', await sha256(token), customerId, now, now);
    return COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + STAY;
  },
  // Someone who keeps using their account stays logged in: each visit to their account starts the clock again.
  stayCookie(request) {
    const m = new RegExp('(?:^|;\\s*)' + COOKIE + '=(es_[A-Z0-9]{32})').exec(request.headers.get('cookie') || '');
    return m ? { 'set-cookie': COOKIE + '=' + m[1] + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + STAY } : {};
  },
  async token(kind, customer, code, ms) {
    const t = rand(24), now = Date.now();
    this.sql.exec('INSERT INTO tokens (hash, kind, customer, code, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', await sha256(t), kind, customer || null, code || null, now, now + ms);
    return t;
  },
  async useToken(kind, t) {
    if (!/^[A-Z0-9]{24}$/.test(String(t || ''))) return null;
    const row = this.row('SELECT * FROM tokens WHERE hash = ? AND kind = ?', await sha256(t), kind);
    if (!row || row.used_at || row.expires_at < Date.now()) return null;
    return row;
  },
  spend(row) { this.sql.exec('UPDATE tokens SET used_at = ? WHERE hash = ?', Date.now(), row.hash); },
  customerOut(c) { return Object.assign({ id: c.id, name: c.name, email: c.email, phone: c.phone, emailAlerts: !!c.email_alerts, verified: !!c.verified_at, freeCards: this.freeCards(c.id), freePlusCards: this.freePlusCards(c.id) }, c.id === this.ownerAccount() ? { founder: true } : {}); },
  // Free cards Etchwell has given an account and it hasn't used yet: each makes one item free on an order.
  savedOut(customerId) {
    return this.rows("SELECT s.code, s.note, s.saved_at, s.seen_at, c.type, c.name, c.payload FROM saves s JOIN cards c ON c.code = s.code WHERE s.customer = ? AND c.state = '' AND c.off_at IS NULL ORDER BY s.saved_at DESC", customerId)
      .map(x => ({ code: x.code, type: x.type, name: x.name, payload: x.payload, note: x.note, savedAt: x.saved_at, seenAt: x.seen_at }));
  },
  // what the card page says about saving it: saved already, can save, log in to save, or nothing (their own card)
  async saveState(request, code, type) {
    if (!SAVE_TYPES[type]) return null;
    const viewer = await this.customer(request);
    if (!viewer) return 'login';
    if (this.row('SELECT 1 AS x FROM owners WHERE code = ? AND customer = ?', code, viewer.id)) return null;
    const s = this.row('SELECT 1 AS x FROM saves WHERE customer = ? AND code = ?', viewer.id, code);
    if (s) { this.sql.exec('UPDATE saves SET seen_at = ? WHERE customer = ? AND code = ?', Date.now(), viewer.id, code); return 'saved'; }
    return 'can';
  },
  freeCards(customerId) { return (this.row('SELECT COUNT(*) AS n FROM credits WHERE customer = ? AND used_at IS NULL', customerId) || {}).n; },
  freePlusCards(customerId) { return (this.row('SELECT COUNT(*) AS n FROM credits WHERE customer = ? AND used_at IS NULL AND with_plus = 1', customerId) || {}).n; },
  // The owner's own phone and inbox (the account he marked as his on the dev side): new orders, claimed stock,
  // changes waiting. Nothing is sent until that account is marked.
  notifyOwner(title, body, link) {
    const c = this.row('SELECT * FROM customers WHERE id = ?', this.ownerAccount() || 0);
    if (c) this.later(this.tell(c, title, body, link));
  },
  // A customer's order moved on: told on their phone and by email, without waiting on a text from us.
  notifyCustomer(customerId, title, body, link) {
    const c = customerId ? this.row('SELECT * FROM customers WHERE id = ?', customerId) : null;
    if (c && c.id !== this.ownerAccount()) this.later(this.tell(c, title, body, link));
  },
  // A receipt by email once a sale is paid and we know who bought it: what, how much, and the free-replacement date.
  async sendReceipt(saleId) {
    const x = this.row('SELECT * FROM sales WHERE id = ?', saleId);
    if (!x || !x.paid || x.receipt_at || !this.mailOn()) return false;
    const r = x.request_id ? this.row('SELECT customer, contact_email FROM requests WHERE id = ?', x.request_id) : null;
    const card = x.card_code ? this.row('SELECT code, type, claimed_by FROM cards WHERE code = ?', x.card_code) : null;
    const who = r && r.customer ? this.row('SELECT name, email FROM customers WHERE id = ?', r.customer) : card && card.claimed_by ? this.row('SELECT name, email FROM customers WHERE id = ?', card.claimed_by) : null;
    const to = who ? who.email : r && EMAIL.test(r.contact_email || '') ? r.contact_email : '';
    if (!to) return false;
    const day = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
    const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)), how = { cash: 'in cash', cashapp: 'by Cash App', online: 'by card online', gift: 'with a gift card', inperson: 'in person' }[x.method] || '';
    const site = this.env.SITE || 'https://etchwelltap.com';
    const text = (who ? 'Hi ' + who.name.split(/\s+/)[0] + ',\n\n' : '') + 'Thanks for your order from Etchwell. Here is your receipt.\n\n'
      + (x.qty > 1 ? x.qty + ' × ' : '') + this.productName(x.product) + '   ' + (x.price ? money(x.price - (x.tax || 0)) : 'Free') + '\n'
      + (x.tax ? 'Florida sales tax (6.5%)   ' + money(x.tax) + '\nTotal   ' + money(x.price) + '\n' : '')
      + (x.price ? 'Paid ' + (how ? how + ' ' : '') + 'on ' : 'On ') + day(x.paid_at || x.created_at) + '\nOrder number ' + x.num + '\n\n'
      + 'If it stops working before ' + day((x.made_at || x.created_at) + 365 * DAY) + ', we replace it free.\n'
      + (card ? 'Your page: ' + site + (card.type === 'u' ? '/go/' : '/c/?k=') + card.code + '\n' : '')
      + '\nQuestions? Call or text 386 631 4592.';
    const ok = await this.mail(to, 'Your Etchwell receipt (' + x.num + ')', text);
    if (ok) this.sql.exec('UPDATE sales SET receipt_at = ? WHERE id = ?', Date.now(), x.id);
    return ok;
  },
  // A note to one customer: a notification on each phone they turned alerts on for, and an email once it's checked.
  async tell(c, title, body, link) {
    const vapid = await this.vapid(), origin = this.env.SITE || 'https://etchwelltap.com';
    for (const s of this.rows('SELECT * FROM pushsubs WHERE customer = ?', c.id)) {
      try { const st = await sendPush(s, { title, body, url: link, tag: 'etchwell' }, vapid, 'https://etchwelltap.com'); if (st === 404 || st === 410) this.sql.exec('DELETE FROM pushsubs WHERE endpoint = ?', s.endpoint); } catch (e) { }
    }
    if (c.verified_at) await this.mail(c.email, title, 'Hi ' + c.name.split(/\s+/)[0] + ',\n\n' + body + '\n\n' + origin + link);
  },
  // The owner's own customer account (set on the dev side): orders from it are free and can have the Founder cover.
  ownerAccount() { const r = this.row("SELECT v FROM settings WHERE k = 'ownerAccount'"); return r ? JSON.parse(r.v) : 0; },
  activePlan(customerId, kind) { return this.row('SELECT * FROM plans WHERE customer = ? AND kind = ? AND starts <= ? AND ends > ? ORDER BY ends DESC', customerId, kind, Date.now(), Date.now()); },
  // A tag joins an account. Being given or sold a tag outranks having it shared with you.
  linkCard(code, customerId, role) {
    const old = this.row('SELECT role FROM owners WHERE code = ? AND customer = ?', code, customerId);
    if (!old) this.sql.exec('INSERT INTO owners (code, customer, role, since) VALUES (?, ?, ?, ?)', code, customerId, role, Date.now());
    else if (old.role === 'shared' && role !== 'shared') this.sql.exec('UPDATE owners SET role = ? WHERE code = ? AND customer = ?', role, code, customerId);
    if (role === 'owner') this.sql.exec("UPDATE codes SET customer = ? WHERE kind = 'gift' AND tag = ? AND customer IS NULL", customerId, code);   // a gift card's money goes with it
  },
  // An order now belongs to this customer: its card joins their account too if it has been made.
  takeRequest(r, customerId) {
    this.sql.exec('UPDATE requests SET customer = ?, claim = NULL WHERE id = ?', customerId, r.id);
    if (r.card_code && r.item !== 'change') this.linkCard(r.card_code, customerId, r.for_whom === 'gift' ? 'gift' : 'owner');
  },
  // Orders sent from this browser before they had an account, and orders whose email matches their checked email.
  async adoptOrders(c, claims) {
    let n = 0;
    for (const t of (Array.isArray(claims) ? claims : []).slice(0, 20)) {
      if (!/^[A-Z0-9]{24}$/.test(String(t))) continue;
      const r = this.row('SELECT * FROM requests WHERE claim = ? AND customer IS NULL', await sha256(t));
      if (r) { this.takeRequest(r, c.id); n++; }
    }
    if (c.verified_at) for (const r of this.rows('SELECT * FROM requests WHERE customer IS NULL AND lower(contact_email) = ?', c.email)) { this.takeRequest(r, c.id); n++; }
    return n;
  },
  // Called by the order form: who is ordering, and a one-time claim for orders from people without an account yet.
  async orderOwner(request, body) {
    const c = await this.customer(request), forWhom = body && body.forWhom === 'gift' ? 'gift' : 'me';
    if (c) return { customer: c.id, forWhom, claim: null, claimHash: null };
    const claim = rand(24);
    return { customer: null, forWhom, claim, claimHash: await sha256(claim) };
  },
  // The order form puts a guest order with a checked account email straight into that account.
  matchVerified(email) { const e = String(email || '').toLowerCase(); return e ? this.row('SELECT id FROM customers WHERE email = ? AND verified_at IS NOT NULL', e) : null; },

  // ---- taps: counted for the owner's stats, and a lost alert for pet and if-found tags
  async tapped(request, code, card) {
    const viewer = await this.customer(request);
    const own = viewer ? !!this.row('SELECT 1 AS x FROM owners WHERE code = ? AND customer = ?', code, viewer.id) : false;
    const now = Date.now(), day = Math.floor(now / DAY);
    if (!own) {
      this.sql.exec('INSERT INTO taps (code, day, n) VALUES (?, ?, 1) ON CONFLICT(code, day) DO UPDATE SET n = n + 1', code, day);
      this.sql.exec('INSERT INTO taplog (code, at) VALUES (?, ?)', code, now);
      this.sql.exec('DELETE FROM taplog WHERE code = ? AND id NOT IN (SELECT id FROM taplog WHERE code = ? ORDER BY id DESC LIMIT 200)', code, code);
    }
    this.deliveredByTap(code, viewer);
    const watched = !!ALERT_TYPES[card.type] && !!this.row('SELECT 1 AS x FROM owners WHERE code = ?', code);
    if (watched && !own && !this.limited('alert:' + code, 1, 3 * 60000)) {
      const name = card.name || 'your tag';
      this.later(this.alert(code, card.type === 'p' ? 'Someone tapped ' + name + '’s tag' : 'Someone tapped the tag on ' + name,
        card.type === 'p' ? 'They may have found ' + name + '. If they share where they are, you’ll get that too.' : 'Whoever has it may be trying to get it back to you.', '/account/#tag=' + code));
    }
    return { found: watched && !own };
  },
  later(p) { try { this.ctx.waitUntil(p.catch(() => {})); } catch (e) { p.catch(() => {}); } },
  async vapid() {
    const r = this.row("SELECT v FROM settings WHERE k = 'vapid'");
    if (r) return JSON.parse(r.v);
    const v = await makeVapid();
    this.sql.exec("INSERT INTO settings (k, v) VALUES ('vapid', ?)", JSON.stringify(v));
    return v;
  },
  // Tells everyone on a tag: a notification on each phone they turned alerts on for, and an email if they want it.
  async alert(code, title, body, link) {
    const people = this.rows('SELECT c.* FROM owners o JOIN customers c ON c.id = o.customer WHERE o.code = ?', code);
    if (!people.length) return 0;
    const vapid = await this.vapid(), origin = this.env.SITE || 'https://etchwelltap.com';
    let sent = 0;
    for (const c of people) {
      for (const s of this.rows('SELECT * FROM pushsubs WHERE customer = ?', c.id)) {
        try {
          const st = await sendPush(s, { title, body, url: link, tag: 'tag-' + code }, vapid, 'https://etchwelltap.com');
          if (st === 404 || st === 410) this.sql.exec('DELETE FROM pushsubs WHERE endpoint = ?', s.endpoint); else if (st < 300) sent++;
        } catch (e) { /* one phone failing doesn't stop the rest */ }
      }
      if (c.email_alerts && c.verified_at && await this.mail(c.email, title, body + '\n\n' + (/^https?:/.test(link) ? link : origin + link) + '\n\nYou get these because a tag in your Etchwell account was tapped. Turn them off in your account.')) sent++;
    }
    return sent;
  },

  // ---- the account pages' API (and the two public pieces: the push key, and a finder sharing where they are)
  async accountApi(request, url, path, method) {
    if (!(path.startsWith('/api/account') || path.startsWith('/api/found/') || path === '/api/push/key')) return null;
    const readJson = async () => { try { return await request.json(); } catch { return null; } };
    const origin = request.headers.get('origin');
    if (method !== 'GET' && origin && origin !== url.origin) return F(403, 'This request came from another site.');
    if (method === 'GET' && path === '/api/push/key') return J({ key: (await this.vapid()).pub });

    let m = /^\/api\/found\/([A-Z0-9]{10})$/.exec(path);
    if (m && method === 'POST') {
      const card = this.row('SELECT code, type, name, off_at FROM cards WHERE code = ?', m[1]);
      if (!card || card.off_at || !ALERT_TYPES[card.type] || !this.row('SELECT 1 AS x FROM owners WHERE code = ?', card.code)) return F(404, 'This tag isn’t set up for that.');
      const b = await readJson() || {}, lat = Number(b.lat), lng = Number(b.lng);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) return F(400, 'That location didn’t come through. Try again.');
      if (this.limited('found:' + card.code, 6, 10 * 60000) || this.limited('foundip:' + await this.ipKey(request), 10, 3600000)) return F(429, 'Thank you, the owner has your location already.');
      const la = Math.round(lat * 1e5) / 1e5, lo = Math.round(lng * 1e5) / 1e5;
      this.sql.exec('INSERT INTO taplog (code, at, lat, lng) VALUES (?, ?, ?, ?)', card.code, Date.now(), la, lo);
      const name = card.name || 'your tag';
      this.later(this.alert(card.code, card.type === 'p' ? name + '’s finder shared where they are' : 'The finder of ' + name + ' shared where they are', 'Tap to open the map.', 'https://www.google.com/maps?q=' + la + ',' + lo));
      return J({ ok: true });
    }

    if (!path.startsWith('/api/account')) return null;
    const ip = await this.ipKey(request);
    if (method === 'POST' && path === '/api/account/signup') {
      const b = await readJson() || {};
      const name = str(b.name, 80), email = str(b.email, 200).toLowerCase(), phone = str(b.phone, 40), pass = String(b.password || '');
      if (!name) return F(400, 'Add your name.');
      if (!EMAIL.test(email)) return F(400, 'That email doesn’t look right.');
      if (pass.length < 8) return F(400, 'Use at least 8 characters for your password.');
      if (pass.length > 200) return F(400, 'That password is too long.');
      if (this.limited('signup:' + ip, 40, 3600000)) return F(429, 'A lot of accounts were made from here in the last hour. Try again in a little while, or switch off Wi-Fi and use your phone\'s data.');   // roomy: buyers at a market or event often share one Wi-Fi
      if (this.row('SELECT id FROM customers WHERE email = ?', email)) return F(409, 'There’s already an account with that email. Log in instead.');
      this.sql.exec('INSERT INTO customers (email, name, phone, pass, created_at) VALUES (?, ?, ?, ?, ?)', email, name, phone, await hashPass(pass), Date.now());
      const c = this.row('SELECT * FROM customers WHERE email = ?', email);
      const adopted = await this.adoptOrders(c, b.claims);
      if (this.mailOn()) { const t = await this.token('verify', c.id, null, 7 * DAY); this.later(this.mail(email, 'Check your email for Etchwell', 'Hi ' + name + ',\n\nTap this link to confirm this is your email. It also brings in any orders you placed with it.\n\n' + url.origin + '/account/#verify=' + t + '\n\nIf you didn’t make an Etchwell account, you can ignore this.')); }
      this.log(null, 'account', name + ' made an account', 'C' + c.id);
      return J({ me: this.customerOut(c), adopted }, 201, { 'set-cookie': await this.session(c.id) });
    }
    if (method === 'POST' && path === '/api/account/login') {
      const b = await readJson() || {}, email = str(b.email, 200).toLowerCase(), pass = String(b.password || '');
      if (this.limited('login:' + email, 8, 15 * 60000, false) || this.limited('loginip:' + ip, 30, 15 * 60000, false)) return F(429, 'Too many tries. Wait 15 minutes, then try again.');
      const c = this.row('SELECT * FROM customers WHERE email = ?', email);
      if (!c || !(await passOk(pass, c.pass))) { this.tried('login:' + email); this.tried('loginip:' + ip); return F(401, 'That email and password don’t match.'); }
      const adopted = await this.adoptOrders(c, b.claims);
      return J({ me: this.customerOut(c), adopted }, 200, { 'set-cookie': await this.session(c.id) });
    }
    if (method === 'POST' && path === '/api/account/login-link') {
      if (!this.mailOn()) return F(400, 'Email isn\'t set up yet. Log in with your password.');
      const b = await readJson() || {}, email = str(b.email, 200).toLowerCase();
      if (!EMAIL.test(email)) return F(400, 'Enter the email on your account.');
      if (this.limited('linkip:' + ip, 10, 3600000) || this.limited('link:' + email, 3, 3600000)) return F(429, 'We sent a few links already. Check your email, or wait an hour.');
      const c = this.row('SELECT * FROM customers WHERE email = ?', email);
      // what they were doing when they asked (setting up a new tag, saving a card), so the link finishes it on any phone
      const then = b.then && /^(setup|save)$/.test(b.then.kind) && /^[A-Z0-9]{10}$/.test(String(b.then.code || '')) ? b.then.kind + ':' + b.then.code : null;
      if (c) { const t = await this.token('login', c.id, then, 15 * 60000); await this.mail(email, 'Your Etchwell login link', 'Hi ' + c.name.split(/\s+/)[0] + ',\n\nTap this link to log in to your Etchwell account. It works once, for 15 minutes.\n\n' + url.origin + '/account/#login=' + t + '\n\nIf you didn\'t ask for it, you can ignore this email.'); }
      return J({ sent: true });
    }
    if (method === 'POST' && path === '/api/account/login-link/use') {
      const b = await readJson() || {}, t = await this.useToken('login', b.token);
      if (!t) return F(400, 'This login link has expired or was already used. Ask for a new one.');
      this.spend(t);
      const c = this.row('SELECT * FROM customers WHERE id = ?', t.customer);
      if (!c) return F(400, 'That account no longer exists.');
      if (!c.verified_at) this.sql.exec('UPDATE customers SET verified_at = ? WHERE id = ?', Date.now(), c.id);   // the link came to their inbox, so the email is theirs
      const adopted = await this.adoptOrders(c, b.claims), then = /^(setup|save):([A-Z0-9]{10})$/.exec(t.code || '');
      return J(Object.assign({ me: this.customerOut(this.row('SELECT * FROM customers WHERE id = ?', c.id)), adopted }, then ? { then: { kind: then[1], code: then[2] } } : {}), 200, { 'set-cookie': await this.session(c.id) });
    }
    if (method === 'POST' && path === '/api/account/forgot') {
      const b = await readJson() || {}, email = str(b.email, 200).toLowerCase();
      if (!this.mailOn()) return J({ mail: false });
      if (EMAIL.test(email) && !this.limited('forgot:' + email, 3, 3600000) && !this.limited('forgotip:' + ip, 10, 3600000)) {
        const c = this.row('SELECT * FROM customers WHERE email = ?', email);
        if (c) { const t = await this.token('reset', c.id, null, 3600000); await this.mail(email, 'Reset your Etchwell password', 'Hi ' + c.name + ',\n\nTap this link to choose a new password. It works for one hour.\n\n' + url.origin + '/account/#reset=' + t + '\n\nIf you didn’t ask for this, you can ignore it. Your password stays the same.'); }
      }
      return J({ mail: true });   // the same answer whether or not there is an account, so nobody can fish for emails
    }
    if (method === 'POST' && path === '/api/account/reset') {
      const b = await readJson() || {}, pass = String(b.password || '');
      const t = await this.useToken('reset', b.token);
      if (!t) return F(400, 'This reset link has expired or was already used. Ask for a new one.');
      if (pass.length < 8 || pass.length > 200) return F(400, 'Use at least 8 characters for your password.');
      this.spend(t);
      this.sql.exec('UPDATE customers SET pass = ? WHERE id = ?', await hashPass(pass), t.customer);
      this.sql.exec('DELETE FROM csessions WHERE customer = ?', t.customer);   // signs out every other phone
      const c = this.row('SELECT * FROM customers WHERE id = ?', t.customer);
      return J({ me: this.customerOut(c) }, 200, { 'set-cookie': await this.session(c.id) });
    }
    // ---- a new email for the account: confirmed from a link sent to the new address (nothing changes until then); the old
    // address hears about it once it's done
    if (method === 'POST' && path === '/api/account/email/confirm') {
      const b = await readJson() || {}, t = await this.useToken('email', b.token);
      if (!t) return F(400, 'This link has expired or was already used. Ask for a new one in your account settings.');
      const email = String(t.code || '').toLowerCase(), c = this.row('SELECT * FROM customers WHERE id = ?', t.customer);
      if (!c || !EMAIL.test(email)) return F(400, 'This link isn\'t right. Ask for a new one in your account settings.');
      if (this.row('SELECT id FROM customers WHERE email = ? AND id != ?', email, c.id)) return F(409, 'Another account uses that email now, so it can\'t move to yours.');
      this.spend(t);
      this.sql.exec('UPDATE customers SET email = ?, verified_at = ? WHERE id = ?', email, Date.now(), c.id);
      if (this.mailOn() && c.email !== email) this.later(this.mail(c.email, 'Your Etchwell email was changed', 'Hi ' + c.name.split(/\s+/)[0] + ',\n\nThe email on your Etchwell account is now ' + email + '. Log in with that from now on.\n\nIf you didn\u2019t do this, reply to this email and we\u2019ll sort it out.\n\nEtchwell'));
      this.log(null, 'account', c.name + ' changed their email', 'C' + c.id);
      return J({ email, adopted: await this.adoptOrders(this.row('SELECT * FROM customers WHERE id = ?', c.id), []) });
    }
    if (method === 'POST' && path === '/api/account/verify') {
      const b = await readJson() || {}, t = await this.useToken('verify', b.token);
      if (!t) return F(400, 'This link has expired or was already used.');
      this.spend(t);
      this.sql.exec('UPDATE customers SET verified_at = ? WHERE id = ?', Date.now(), t.customer);
      const c = this.row('SELECT * FROM customers WHERE id = ?', t.customer);
      return J({ verified: true, adopted: await this.adoptOrders(c, []) });
    }

    // ---- signed in from here
    const me = await this.customer(request);
    if (!me && method === 'GET' && (path === '/api/account/me' || path === '/api/account')) return J({ me: null });   // pages ask quietly whether someone is logged in
    if (!me) return F(401, 'Log in to see your account.');
    const own = await this.ownCardApi(me, request, url, path, method);   // stock tags and their own pages (stock.js)
    if (own) return own;
    const cart = await this.cartApi(me, request, path, method);   // builds saved to order later (cart.js)
    if (cart) return cart;
    if (method === 'POST' && path === '/api/account/logout') {
      const m2 = new RegExp('(?:^|;\\s*)' + COOKIE + '=(es_[A-Z0-9]{32})').exec(request.headers.get('cookie') || '');
      if (m2) this.sql.exec('DELETE FROM csessions WHERE token_hash = ?', await sha256(m2[1]));
      return J({ ok: true }, 200, { 'set-cookie': COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
    }
    if (method === 'GET' && path === '/api/account') return J(this.accountOut(me), 200, this.stayCookie(request));
    if (method === 'POST' && path === '/api/account/email') {   // asks for the change: the link goes to the new address
      const b = await readJson() || {}, email = str(b.email, 200).toLowerCase(), pass = String(b.password || '');
      if (!EMAIL.test(email)) return F(400, 'That email doesn\u2019t look right.');
      if (email === me.email) return F(400, 'That\u2019s already your email.');
      if (this.limited('emailchange:' + me.id, 5, 3600000)) return F(429, 'You\u2019ve asked a few times already. Wait an hour, then try again.');
      if (!(await passOk(pass, me.pass))) return F(401, 'That password isn\u2019t right.');
      if (this.row('SELECT id FROM customers WHERE email = ?', email)) return F(409, 'There\u2019s already an account with that email.');
      if (!this.mailOn()) return F(400, 'Email isn\'t set up yet, so we can\'t send the link.');
      const t = await this.token('email', me.id, email, DAY);
      const ok = await this.mail(email, 'Confirm your new Etchwell email', 'Hi ' + me.name.split(/\s+/)[0] + ',\n\nTap this link to make ' + email + ' the email on your Etchwell account. Until you do, nothing changes.\n\n' + url.origin + '/account/#email=' + t + '\n\nIt works once, for a day. If you didn\u2019t ask for this, you can ignore it.');
      if (!ok) return F(502, 'That email didn\'t send. Try again in a minute.');
      return J({ sent: email });
    }
    if (method === 'GET' && path === '/api/account/me') return J({ me: Object.assign(this.customerOut(me), { gifts: this.giftsFor(me.id).filter(g => g.left > 0) }), plus: !!this.activePlan(me.id, 'plus') }, 200, this.stayCookie(request));
    if (method === 'PUT' && path === '/api/account/me') {
      const b = await readJson() || {}, name = b.name !== undefined ? str(b.name, 80) : me.name, phone = b.phone !== undefined ? str(b.phone, 40) : me.phone;
      if (!name) return F(400, 'Add your name.');
      this.sql.exec('UPDATE customers SET name = ?, phone = ?, email_alerts = ? WHERE id = ?', name, phone, b.emailAlerts === undefined ? me.email_alerts : (b.emailAlerts ? 1 : 0), me.id);
      return J(this.accountOut(this.row('SELECT * FROM customers WHERE id = ?', me.id)));
    }
    if (method === 'POST' && path === '/api/account/password') {
      const b = await readJson() || {}, next = String(b.next || '');
      if (this.limited('pass:' + me.id, 8, 15 * 60000)) return F(429, 'Too many tries. Wait 15 minutes, then try again.');
      if (!(await passOk(String(b.current || ''), me.pass))) return F(401, 'Your current password isn’t right.');
      if (next.length < 8 || next.length > 200) return F(400, 'Use at least 8 characters for your new password.');
      this.sql.exec('UPDATE customers SET pass = ? WHERE id = ?', await hashPass(next), me.id);
      return J({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/delete') {
      const b = await readJson() || {};
      if (!(await passOk(String(b.password || ''), me.pass))) return F(401, 'Your password isn’t right.');
      const held = this.rows('SELECT code FROM owners WHERE customer = ?', me.id).map(x => x.code);
      for (const t of ['csessions', 'owners', 'pushsubs', 'tokens', 'credits', 'saves']) this.sql.exec('DELETE FROM ' + t + ' WHERE customer = ?', me.id);
      held.forEach(code => this.settleClaim(code));   // a stock tag they hadn't finished goes back to waiting for its first tap
      this.sql.exec('UPDATE requests SET customer = NULL WHERE customer = ?', me.id);
      this.sql.exec('DELETE FROM customers WHERE id = ?', me.id);
      this.log(null, 'account', me.name + ' deleted their account');
      return J({ ok: true }, 200, { 'set-cookie': COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
    }
    // ---- saved cards: other people's Etchwell cards they tapped Save on, with a note of their own
    if (path === '/api/account/saved') {
      if (method === 'GET') return J({ saved: this.savedOut(me.id) });
      if (method === 'POST') {
        const b = await readJson() || {}; let code = str(b.code || b.remove, 10);
        if (b.remove) { this.sql.exec('DELETE FROM saves WHERE customer = ? AND code = ?', me.id, code); return J({ saved: this.savedOut(me.id) }); }
        let card = this.row('SELECT code, type, state, off_at, alias_of FROM cards WHERE code = ?', code);
        if (card && card.alias_of) { card = this.row('SELECT code, type, state, off_at, alias_of FROM cards WHERE code = ?', card.alias_of); code = card ? card.code : code; }   // another tag for the same page: save the page
        if (!card || card.state || card.off_at || !SAVE_TYPES[card.type]) return F(404, 'That card can\'t be saved.');
        if (b.note !== undefined && this.row('SELECT 1 AS x FROM saves WHERE customer = ? AND code = ?', me.id, code)) {
          this.sql.exec('UPDATE saves SET note = ? WHERE customer = ? AND code = ?', str(b.note, 200), me.id, code);
          return J({ saved: this.savedOut(me.id) });
        }
        if (this.row('SELECT 1 AS x FROM owners WHERE code = ? AND customer = ?', code, me.id)) return F(400, 'That one is yours already. It\'s under My tags.');
        if ((this.row('SELECT COUNT(*) AS n FROM saves WHERE customer = ?', me.id) || {}).n >= 500) return F(400, 'You have 500 saved cards. Remove some to save more.');
        const now = Date.now();
        this.sql.exec('INSERT INTO saves (customer, code, note, saved_at, seen_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(customer, code) DO NOTHING', me.id, code, str(b.note, 200), now, now);
        return J({ saved: this.savedOut(me.id) }, 201);
      }
    }
    if (method === 'POST' && path === '/api/account/verify/send') {
      if (!this.mailOn()) return F(400, 'Email isn’t set up yet.');
      if (me.verified_at) return J({ ok: true });
      if (this.limited('verify:' + me.id, 3, 3600000)) return F(429, 'We sent a few already. Check your inbox and spam folder.');
      const t = await this.token('verify', me.id, null, 7 * DAY);
      await this.mail(me.email, 'Check your email for Etchwell', 'Hi ' + me.name + ',\n\nTap this link to confirm this is your email.\n\n' + url.origin + '/account/#verify=' + t);
      return J({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/orders/claim') {
      const b = await readJson() || {};
      return J({ adopted: await this.adoptOrders(me, b.claims) });
    }
    // order it again: what they ordered last time, to open in Build your card and change before sending
    let ag = /^\/api\/account\/orders\/R-(\d+)\/again$/.exec(path);
    if (ag && method === 'GET') {
      const r = this.row('SELECT * FROM requests WHERE id = ? AND customer = ?', parseInt(ag[1], 10), me.id);
      if (!r || !this.canReorder(r)) return F(404, 'We couldn\'t find that order in your account.');
      return J({ again: { ref: 'R-' + String(r.id).padStart(4, '0'), type: r.type, name: r.name, payload: r.payload, item: r.item || '', qty: r.qty || 1, cover: r.cover || '', faces: r.faces ? r.faces.split(',') : [], forWhom: r.for_whom === 'gift' ? 'gift' : 'me' } });
    }
    // phone notifications
    if (method === 'POST' && path === '/api/account/push') {
      const b = await readJson() || {}, endpoint = str(b.endpoint, 800), keys = b.keys || {};
      if (!pushEndpointOk(endpoint, this.env.PUSH_TEST)) return F(400, 'This browser’s notifications aren’t supported.');
      if (!/^[A-Za-z0-9_-]{80,100}$/.test(String(keys.p256dh || '')) || !/^[A-Za-z0-9_-]{20,24}$/.test(String(keys.auth || ''))) return F(400, 'This browser’s notifications aren’t supported.');
      if ((this.row('SELECT COUNT(*) AS n FROM pushsubs WHERE customer = ?', me.id) || {}).n >= 10) this.sql.exec('DELETE FROM pushsubs WHERE endpoint = (SELECT endpoint FROM pushsubs WHERE customer = ? ORDER BY created_at LIMIT 1)', me.id);
      this.sql.exec('INSERT INTO pushsubs (endpoint, customer, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET customer = excluded.customer, p256dh = excluded.p256dh, auth = excluded.auth', endpoint, me.id, keys.p256dh, keys.auth, Date.now());
      return J({ ok: true, phones: (this.row('SELECT COUNT(*) AS n FROM pushsubs WHERE customer = ?', me.id) || {}).n });
    }
    if (method === 'POST' && path === '/api/account/push/off') {
      const b = await readJson() || {};
      this.sql.exec('DELETE FROM pushsubs WHERE endpoint = ? AND customer = ?', str(b.endpoint, 800), me.id);
      return J({ ok: true });
    }
    if (method === 'POST' && path === '/api/account/push/test') {
      if (this.limited('pushtest:' + me.id, 5, 3600000)) return F(429, 'Try again in a little while.');
      const vapid = await this.vapid(); let sent = 0;
      for (const s of this.rows('SELECT * FROM pushsubs WHERE customer = ?', me.id)) { try { const st = await sendPush(s, { title: 'Alerts are on', body: 'This is how Etchwell lets you know when one of your tags is tapped.', url: '/account/', tag: 'test' }, vapid, 'https://etchwelltap.com'); if (st < 300) sent++; if (st === 404 || st === 410) this.sql.exec('DELETE FROM pushsubs WHERE endpoint = ?', s.endpoint); } catch (e) { } }
      return J({ sent });
    }
    // gift and share links
    if (method === 'POST' && path === '/api/account/claim') {
      const b = await readJson() || {}, t = await this.useToken(b.kind === 'share' ? 'share' : 'gift', b.token);
      if (!t) return F(400, 'This link has expired or was already used. Ask for a new one.');
      const card = this.row('SELECT * FROM cards WHERE code = ?', t.code), giver = this.row('SELECT name FROM customers WHERE id = ?', t.customer);
      if (!card) return F(404, 'That tag no longer exists.');
      if (t.customer === me.id) return F(400, 'This link is for someone else to open. Send it to them.');
      if (t.kind === 'gift') {
        if (!this.row("SELECT 1 AS x FROM owners WHERE code = ? AND customer = ? AND role IN ('owner', 'gift')", card.code, t.customer)) return F(400, 'This gift was already handed over.');
        this.spend(t);
        this.sql.exec('DELETE FROM owners WHERE code = ?', card.code);   // a clean handover: the new owner decides who else sees it
        this.linkCard(card.code, me.id, 'owner'); this.settleClaim(card.code);
        this.log(null, 'account', (giver ? giver.name : 'Someone') + ' handed ' + card.num + ' (' + card.name + ') to ' + me.name, card.code);
      } else {
        if (!this.row("SELECT 1 AS x FROM owners WHERE code = ? AND customer = ? AND role = 'owner'", card.code, t.customer)) return F(400, 'This link no longer works. Ask for a new one.');
        this.spend(t);
        this.linkCard(card.code, me.id, 'shared');
      }
      return J({ ok: true, kind: t.kind, name: card.name, from: giver ? giver.name : '' });
    }
    // lost mode: a pet tag or if-found tag's page shows LOST with their note, until they turn it off
    let lm = /^\/api\/account\/tags\/([A-Z0-9]{10})\/lost$/.exec(path);
    if (lm && method === 'POST') {
      let card = this.row('SELECT * FROM cards WHERE code = ?', lm[1]);
      if (!card || !this.row('SELECT 1 AS x FROM owners WHERE code = ? AND customer = ?', card.code, me.id)) return F(404, 'That tag isn\'t in your account.');
      if (card.alias_of) card = this.row('SELECT * FROM cards WHERE code = ?', card.alias_of) || card;   // one of several tags on a page: the page is what shows lost
      if (!ALERT_TYPES[card.type]) return F(400, 'Lost mode is for pet tags and if-found tags.');
      const b = await readJson() || {}, on = b.on !== false, now = Date.now();
      this.sql.exec('UPDATE cards SET lost_at = ?, lost_note = ? WHERE code = ?', on ? card.lost_at || now : null, on ? str(b.note, 200) : '', card.code);
      this.log(null, 'card', me.name + (on ? ' marked ' : ' found ') + card.num + ' (' + card.name + ')' + (on ? ' as lost' : ', lost mode off'), card.code);
      return J(this.accountOut(me));
    }
    m = /^\/api\/account\/tags\/([A-Z0-9]{10})\/(give|share|remove|change)$/.exec(path);
    if (m && method === 'POST') {
      const mine = this.row('SELECT role FROM owners WHERE code = ? AND customer = ?', m[1], me.id), card = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
      if (!mine || !card) return F(404, 'That tag isn’t in your account.');
      const b = await readJson() || {};
      if (m[2] === 'give') {
        if (mine.role === 'shared') return F(403, 'Only its owner can hand this tag over.');
        return J({ link: url.origin + '/account/#claim=' + await this.token('gift', me.id, card.code, 30 * DAY), days: 30 });
      }
      if (m[2] === 'share') {
        if (mine.role !== 'owner') return F(403, mine.role === 'gift' ? 'Hand this gift over first. Its new owner can share it.' : 'Only its owner can share this tag.');
        return J({ link: url.origin + '/account/#share=' + await this.token('share', me.id, card.code, 7 * DAY), days: 7 });
      }
      if (m[2] === 'remove') {
        const who = Number(b.customer) || me.id;
        if (who !== me.id && mine.role !== 'owner') return F(403, 'Only its owner can remove people.');
        if (who === me.id && mine.role !== 'shared') return F(400, 'You own this tag. Hand it over to someone instead.');
        this.sql.exec("DELETE FROM owners WHERE code = ? AND customer = ? AND role = 'shared'", card.code, who);
        return J(this.accountOut(me));
      }
      // asking for a change to what the tag says or opens: it goes to Etchwell like an order
      const note = str(b.note, 1000);
      if (!note) return F(400, 'Tell us what you’d like changed.');
      if (this.limited('change:' + me.id, 10, DAY)) return F(429, 'You’ve sent a lot of changes today. Try again tomorrow.');
      this.sql.exec("INSERT INTO requests (type, name, payload, contact_name, contact_phone, contact_email, note, wants_photo, created_at, sender, status, item, qty, customer, card_code) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'new', 'change', 1, ?, ?)",
        card.type, card.name, card.payload, me.name, me.phone, me.email, note, Date.now(), 'account:' + me.id, me.id, card.code);
      const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
      this.log(null, 'request', me.name + ' asked for a change to ' + card.num + ' (' + card.name + ') from their account', 'R' + id);
      return J({ ref: 'R-' + String(id).padStart(4, '0') }, 201);
    }
    return F(404, 'Unknown request');
  },

  // Everything the account page shows.
  accountOut(me) {
    const now = Date.now(), today = Math.floor(now / DAY);
    const tags = this.rows('SELECT o.role, o.since, c.code, c.num, c.type, c.name, c.payload, c.off_at, c.created_at, c.state, c.lost_at, c.lost_note, c.alias_of FROM owners o JOIN cards c ON c.code = o.code WHERE o.customer = ? ORDER BY c.created_at DESC', me.id).map(t => {
      if (t.alias_of && !this.checkAlias(this.row('SELECT * FROM cards WHERE code = ?', t.code)).alias_of) Object.assign(t, { alias_of: null, state: 'claimed' });
      const byDay = {}; for (const r of this.rows('SELECT day, n FROM taps WHERE code = ? AND day > ?', t.code, today - 14)) byDay[r.day] = r.n;
      const days = []; for (let d = today - 13; d <= today; d++) days.push(byDay[d] || 0);
      const loc = this.row('SELECT at, lat, lng FROM taplog WHERE code = ? AND lat IS NOT NULL AND at > ? ORDER BY id DESC', t.code, now - 7 * DAY);
      return {
        code: t.code, num: t.num, type: t.type, name: t.name, role: t.role, off: !!t.off_at, settingUp: t.state === 'claimed', opens: t.alias_of ? (this.row('SELECT code, num, name FROM cards WHERE code = ?', t.alias_of) || null) : null, lost: (x => x && x.lost_at ? { at: x.lost_at, note: x.lost_note } : null)(t.alias_of ? this.row('SELECT lost_at, lost_note FROM cards WHERE code = ?', t.alias_of) : t), saves: (this.row('SELECT COUNT(*) AS n FROM saves WHERE code = ?', t.code) || {}).n, since: t.since, alerts: !!ALERT_TYPES[t.type],
        taps: { total: (this.row('SELECT COALESCE(SUM(n), 0) AS n FROM taps WHERE code = ?', t.code) || {}).n, week: days.slice(7).reduce((a, b) => a + b, 0), days, last: (this.row('SELECT MAX(at) AS at FROM taplog WHERE code = ?', t.code) || {}).at || null },
        location: loc ? { at: loc.at, lat: loc.lat, lng: loc.lng } : null,
        // what the page looks like (the preview in their account) and the order it came from (Order another)
        page: t.state === 'claimed' ? '' : t.alias_of ? ((this.row('SELECT payload FROM cards WHERE code = ?', t.alias_of) || {}).payload || '') : (t.payload || ''),
        again: (r => this.canReorder(r) ? 'R-' + String(r.id).padStart(4, '0') : '')(this.row('SELECT * FROM requests WHERE card_code = ? AND customer = ? ORDER BY id DESC', t.code, me.id)),
        people: t.role === 'owner' ? this.rows("SELECT c.id, c.name FROM owners o JOIN customers c ON c.id = o.customer WHERE o.code = ? AND o.role = 'shared'", t.code) : [],
        owner: t.role === 'shared' ? ((this.row("SELECT c.name FROM owners o JOIN customers c ON c.id = o.customer WHERE o.code = ? AND o.role IN ('owner', 'gift')", t.code) || {}).name || '') : ''
      };
    });
    const orders = this.rows('SELECT * FROM requests WHERE customer = ? ORDER BY id DESC LIMIT 60', me.id).map(r => {
      const sale = this.row('SELECT paid, status FROM sales WHERE request_id = ? ORDER BY id DESC', r.id);
      const card = r.card_code ? this.row('SELECT num FROM cards WHERE code = ?', r.card_code) : null;
      return { ref: 'R-' + String(r.id).padStart(4, '0'), team: r.team ? this.teamRef(r.team) : '', claimed: !!r.paid_claim_at,
        ship: r.ship_to ? (a => ({ city: a.city, state: a.state, shippedAt: r.shipped_at || null, trackUrl: r.tracking ? this.trackUrl(r.carrier, r.tracking) : '' }))(JSON.parse(r.ship_to)) : null, type: r.type, name: r.name, item: r.item ? this.productName(r.item) : '', faces: r.faces ? r.faces.split(',') : [], change: r.item === 'change', qty: r.qty || 1, forWhom: r.for_whom || 'me', createdAt: r.created_at, status: r.status,
        logged: !!sale, paid: !!(sale && sale.paid), freeCard: !!r.credit_off, canCancel: r.status === 'new' && !r.card_code && !r.team && !['change', 'plus'].includes(r.item) && !(sale && sale.paid && !/^stripe-cs_/.test(sale.pay_id || '')), local: !!r.local, due: sale && sale.paid ? null : this.orderDue(r), made: r.status === 'done' || !!(sale && (sale.status === 'made' || sale.status === 'done')), delivered: !!(sale && sale.status === 'done'), num: card ? card.num : '', note: r.item === 'change' ? r.note : '', again: this.canReorder(r) };
    });
    const plans = this.rows('SELECT * FROM plans WHERE customer = ? ORDER BY ends DESC', me.id).map(p => ({ id: p.id, kind: p.kind, name: PLAN_NAMES[p.kind] || p.kind, starts: p.starts, ends: p.ends, active: p.starts <= now && p.ends > now, note: p.note }));
    const credits = this.rows('SELECT id, note, created_at, with_plus FROM credits WHERE customer = ? AND used_at IS NULL ORDER BY id', me.id).map(x => ({ id: x.id, note: x.note, createdAt: x.created_at, plus: !!x.with_plus }));
    const codes = { referral: { code: this.referralCode(me.id), off: this.referralOff(), friends: (this.row("SELECT COUNT(*) AS n FROM code_uses u JOIN codes c ON c.code = u.code WHERE c.kind = 'referral' AND c.customer = ? AND u.rewarded_at IS NOT NULL", me.id) || {}).n },
      rewards: this.rows("SELECT * FROM codes WHERE kind = 'reward' AND customer = ? ORDER BY created_at DESC", me.id).map(x => ({ code: x.code, off: x.off_cents, used: x.uses >= (x.uses_max || 1), note: x.note, at: x.created_at })) };
    return { me: this.customerOut(me), credits, gifts: this.giftsFor(me.id), saved: this.savedOut(me.id), cart: this.cartFor(me.id), cartNote: this.cartNote(me), open: this.ordering(), mail: this.mailOn(), phones: (this.row('SELECT COUNT(*) AS n FROM pushsubs WHERE customer = ?', me.id) || {}).n, tags, orders, plans, codes, review: this.reviewMine(me.id), messages: this.accountMessages(me), teams: this.rows("SELECT * FROM teams WHERE buyer = ? AND status != 'cancelled' ORDER BY id DESC LIMIT 20", me.id).map(t => this.teamOut(t, true)) };
  },

  // ---- for the shop's dev side (signed in with a staff key)
  async staffAccountApi(me, owner, request, url, path, method) {
    const readJson = async () => { try { return await request.json(); } catch { return null; } };
    const out = c => Object.assign(this.customerOut(c), { createdAt: c.created_at, seenAt: c.seen_at,
      tags: this.rows('SELECT o.role, c.code, c.num, c.name FROM owners o JOIN cards c ON c.code = o.code WHERE o.customer = ?', c.id),
      plans: this.rows('SELECT * FROM plans WHERE customer = ? ORDER BY ends DESC', c.id).map(p => ({ id: p.id, kind: p.kind, name: PLAN_NAMES[p.kind] || p.kind, starts: p.starts, ends: p.ends, active: p.starts <= Date.now() && p.ends > Date.now(), note: p.note })),
      orders: (this.row('SELECT COUNT(*) AS n FROM requests WHERE customer = ?', c.id) || {}).n,
      credits: this.rows('SELECT * FROM credits WHERE customer = ? ORDER BY id DESC LIMIT 50', c.id).map(x => {
        const r = x.request_id ? this.row('SELECT id, item FROM requests WHERE id = ?', x.request_id) : null;
        return { id: x.id, note: x.note, plus: !!x.with_plus, createdAt: x.created_at, by: (this.row('SELECT name FROM people WHERE id = ?', x.created_by) || {}).name || '', usedAt: x.used_at, usedOn: x.used_code ? this.row('SELECT code, num, name FROM cards WHERE code = ?', x.used_code) || { code: x.used_code, num: '', name: '' } : null, request: r ? { id: r.id, ref: 'R-' + String(r.id).padStart(4, '0'), itemName: r.item ? this.productName(r.item) : '' } : null };
      }),
      orderList: this.rows('SELECT id, item, qty, status, created_at, name, card_code FROM requests WHERE customer = ? ORDER BY id DESC LIMIT 100', c.id).map(r => ({ id: r.id, ref: 'R-' + String(r.id).padStart(4, '0'), item: r.item, itemName: r.item ? this.productName(r.item) : '', qty: r.qty, status: r.status, name: r.name, cardCode: r.card_code || '', createdAt: r.created_at })) });
    if (method === 'GET' && path === '/api/customers') return J({ customers: this.rows('SELECT * FROM customers ORDER BY id DESC LIMIT 1000').map(out) });
    let m = /^\/api\/customers\/(\d+)\/me$/.exec(path);
    if (m && method === 'POST') {
      if (!owner) return F(403, 'Only the owner can do this');
      const c = this.row('SELECT * FROM customers WHERE id = ?', +m[1]);
      if (!c) return F(404, 'No such customer');
      const b = await readJson() || {}, on = b.on !== false;
      this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'ownerAccount', JSON.stringify(on ? c.id : 0));
      this.log(me.id, 'account', on ? 'Set ' + c.name + '’s account (' + c.email + ') as the owner’s own: its orders are free' : c.name + '’s account is no longer the owner’s own');
      return J({ customer: out(c) });
    }
    m = /^\/api\/customers\/(\d+)\/(reset|plans|plans\/(\d+)\/end)$/.exec(path);
    if (m && method === 'POST') {
      const c = this.row('SELECT * FROM customers WHERE id = ?', +m[1]);
      if (!c) return F(404, 'No such customer');
      if (m[2] === 'reset') {
        const t = await this.token('reset', c.id, null, DAY);
        this.log(me.id, 'account', 'Made a password reset link for ' + c.name);
        return J({ link: url.origin + '/account/#reset=' + t, hours: 24 });
      }
      if (m[3]) {
        if (!owner) return F(403, 'Only the owner can end plans');
        this.sql.exec('UPDATE plans SET ends = ? WHERE id = ? AND customer = ? AND ends > ?', Date.now(), +m[3], c.id, Date.now());
        this.log(me.id, 'account', 'Ended a plan for ' + c.name);
        return J({ customer: out(c) });
      }
      const b = await readJson() || {}, kind = String(b.kind || ''), months = Number(b.months);
      if (!PLAN_NAMES[kind]) return F(400, 'Choose a plan');
      if (!(Number.isInteger(months) && months >= 1 && months <= 36)) return F(400, 'Choose how many months, from 1 to 36');
      const now = Date.now(), cur = this.activePlan(c.id, kind), add = months * 30 * DAY;
      if (cur) this.sql.exec('UPDATE plans SET ends = ? WHERE id = ?', cur.ends + add, cur.id);
      else this.sql.exec('INSERT INTO plans (customer, kind, starts, ends, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', c.id, kind, now, now + add, str(b.note, 200), now, me.id);
      this.log(me.id, 'account', (cur ? 'Extended ' : 'Started ') + PLAN_NAMES[kind] + ' for ' + c.name + ' by ' + months + (months === 1 ? ' month' : ' months'));
      return J({ customer: out(c) });
    }
    // ---- free cards: the owner gives an account a credit for any one item; it's used on their next order that asks for it
    m = /^\/api\/customers\/(\d+)\/credits$/.exec(path);
    if (m && method === 'POST') {
      if (!owner) return F(403, 'Only the owner can give free cards');
      const c = this.row('SELECT * FROM customers WHERE id = ?', +m[1]);
      if (!c) return F(404, 'No such customer');
      const b = await readJson() || {};
      if (b.remove) {
        const x = this.row('SELECT * FROM credits WHERE id = ? AND customer = ?', Number(b.remove), c.id);
        if (!x) return F(404, 'That free card isn\'t in this account');
        if (x.used_at) return F(400, 'That free card has been used, so it can\'t be taken back');
        this.sql.exec('DELETE FROM credits WHERE id = ?', x.id);
        this.log(me.id, 'account', 'Took back a free card from ' + c.name);
        return J({ customer: out(c) });
      }
      if (this.freeCards(c.id) >= 20) return F(400, 'This account already has 20 free cards waiting');
      const note = str(b.note, 140), now = Date.now(), plus = 0;   // every style is included on every tag, so a free card is just a free card
      this.sql.exec('INSERT INTO credits (customer, note, created_at, created_by, with_plus) VALUES (?, ?, ?, ?, ?)', c.id, note, now, me.id, plus);
      this.log(me.id, 'account', 'Gave ' + c.name + ' a free card' + (note ? ': ' + note : ''));
      this.later(this.tell(c, 'You have a free card from Etchwell', 'Order any one item while you\'re logged in to your account, and it\'s on us' + '.' + (note ? '\n\n' + note : ''), '/build/'));
      return J({ customer: out(c) });
    }
    m = /^\/api\/customers\/(\d+)\/orders$/.exec(path);
    if (m && method === 'POST') {
      const c = this.row('SELECT * FROM customers WHERE id = ?', +m[1]);
      if (!c) return F(404, 'No such customer');
      const b = await readJson() || {};
      if (b.remove) {
        const r = this.row('SELECT * FROM requests WHERE id = ? AND customer = ?', Number(b.remove), c.id);
        if (!r) return F(404, 'That order isn\'t in this account');
        this.sql.exec('UPDATE requests SET customer = NULL WHERE id = ?', r.id);
        this.log(me.id, 'account', 'Took R-' + String(r.id).padStart(4, '0') + ' out of ' + c.name + '’s account (its tag stays in the account until you take it out too)', 'R' + r.id);
        return J({ customer: out(c) });
      }
      const ref = /^R?-?0*(\d{1,7})$/i.exec(str(b.ref, 20).replace(/\s/g, ''));
      const r = ref ? this.row('SELECT * FROM requests WHERE id = ?', +ref[1]) : null;
      if (!r) return F(404, 'No order with that number. It looks like R-0012.');
      if (r.customer === c.id) return F(400, 'That order is already in this account');
      const was = r.customer ? this.row('SELECT name FROM customers WHERE id = ?', r.customer) : null;
      this.takeRequest(r, c.id);
      this.log(me.id, 'account', 'Put R-' + String(r.id).padStart(4, '0') + ' in ' + c.name + '’s account' + (was ? ' (it was in ' + was.name + '’s)' : '') + (r.card_code ? ', with its tag' : ''), 'R' + r.id);
      return J({ customer: out(c) });
    }
    m = /^\/api\/cards\/([A-Z0-9]{10})\/owner$/.exec(path);
    if (m && method === 'POST') {
      const card = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
      if (!card) return F(404, 'No card with that code');
      const b = await readJson() || {};
      if (b.remove) {
        const gone = this.row('SELECT name FROM customers WHERE id = ?', Number(b.remove));
        this.sql.exec('DELETE FROM owners WHERE code = ? AND customer = ?', card.code, Number(b.remove)); this.settleClaim(card.code);
        if (gone) this.log(me.id, 'account', 'Took ' + card.num + ' (' + card.name + ') out of ' + gone.name + '’s account', card.code);
        return J({ card: this.cardOut(card) });
      }
      const role = ['owner', 'shared', 'gift'].includes(b.role) ? b.role : 'owner';
      if (card.state === 'stock') return F(400, 'This is a stock tag that hasn\'t been sold. Sell it first (Stock), then put it in their account, or let them tap it.');

      const c = b.customer ? this.row('SELECT * FROM customers WHERE id = ?', Number(b.customer)) : this.row('SELECT * FROM customers WHERE email = ?', str(b.email, 200).toLowerCase());
      if (!c) return F(404, 'No account with that email. Ask them to sign up at etchwelltap.com/account first.');
      if (card.state === 'sold' && role !== 'shared') this.sql.exec("UPDATE cards SET state = 'claimed', claimed_by = ?, claimed_at = ? WHERE code = ? AND state = 'sold'", c.id, Date.now(), card.code);   // a sold stock tag, now theirs to set up
      const had = this.row('SELECT role FROM owners WHERE code = ? AND customer = ?', card.code, c.id);
      if (had) this.sql.exec('UPDATE owners SET role = ? WHERE code = ? AND customer = ?', role, card.code, c.id);   // staff can set the role outright
      else this.linkCard(card.code, c.id, role);
      this.settleClaim(card.code);
      this.log(me.id, 'account', 'Put ' + card.num + ' (' + card.name + ') in ' + c.name + '’s account' + (role === 'shared' ? ', shared with them' : role === 'gift' ? ', as a gift to hand over' : ''), card.code);
      return J({ card: this.cardOut(card) });
    }
    return null;
  },
  ownersOf(code) { return this.rows('SELECT c.id, c.name, c.email, o.role FROM owners o JOIN customers c ON c.id = o.customer WHERE o.code = ?', code); },
  requestCustomer(r) {
    if (!r.customer) return null;
    const c = this.row('SELECT id, name, email FROM customers WHERE id = ?', r.customer);
    return c ? { id: c.id, name: c.name, email: c.email, plus: !!this.activePlan(c.id, 'plus') } : null;
  },
};
