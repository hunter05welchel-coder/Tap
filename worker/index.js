// Etchwell card server for etchwelltap.com.
// Static pages (shop, card page, sample) are served straight from the repo files.
// This code only answers /api/* and /p/* (photos). Everything is stored in one
// Durable Object with its own SQLite database, so saves are instant and numbers never collide.
import { DurableObject } from 'cloudflare:workers';
import '../c/flair.js';   // profile styles: the same lists and rules the card page uses
import { accountMixin } from './accounts.js';   // customer accounts, tap stats and lost alerts
import { stockMixin } from './stock.js';
import { siteMixin } from './site.js';
import { mcpMixin, INTERNAL } from './mcp.js';   // the Etchwell connector for Claude: sign-in, and tools over this same API
import { cartMixin } from './cart.js';   // card builds saved to an account's cart, to order later
import { storeMixin, lineTotal } from './store.js';   // the online store: card checkout, Florida tax, stock from Tagsmith, local orders   // the website's extras run from the dev side: ordering switch, announcement, Q&A, codes, Stripe...   // stock tags set up by the customer, and customers changing their own pages
const FLAIR = globalThis.EtchwellFlair;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
  'access-control-max-age': '86400',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS },
});
const fail = (status, error) => json({ error }, status);

// Card kinds and the first digit of their card number. A new kind only needs a line here.
const TYPE_DIGIT = { b: 1, s: 2, r: 3, m: 4, p: 5, f: 6, t: 7, g: 8, u: 0 }; // u = fun tag (numbers 0-0001 on); 9 is for orders with no card
const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L, so a code read aloud can't be misheard
const MAX_PAYLOAD = 16000, MAX_NAME = 120, MAX_PHOTO = 1500000;
const PHOTO_TYPES = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1 };
// What a photo really is, from its first bytes (whatever the upload claimed): JPEG, PNG or WebP, or nothing.
function photoKind(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return '';
}
// Products and their usual prices in cents. The owner can change these on the dev side.
const DEFAULT_PRODUCTS = [
  { id: 'card', name: 'The Card', price: 2500 }, { id: 'counterset', name: 'The Counter Set (5 cards)', price: 7500 }, { id: 'lifeline', name: 'The Lifeline', price: 1500 },
  { id: 'pettag', name: 'Pet tag', price: 1500 }, { id: 'tipband', name: 'Tip band', price: 2000 }, { id: 'iffound', name: 'If-found fob', price: 1200 },
  { id: 'bracelet', name: 'Emergency bracelet', price: 1500 }, { id: 'bizfob', name: 'Business fob', price: 2000 }, { id: 'socialband', name: 'Social band', price: 1500 },
  { id: 'gift', name: 'Gift keychain', price: 2000 }, { id: 'sticker', name: 'Tap sticker', price: 1000 }, { id: 'stand', name: 'Counter stand', price: 2000 },
  { id: 'change', name: 'Card change', price: 500 }, { id: 'fun', name: 'Fun tag', price: 1500 }, { id: 'plus', name: 'Page styles', price: 500, hidden: true },
  { id: 'plusyear', name: 'Etchwell Unlimited, a year', price: 2400 }, { id: 'plusmonth', name: 'Etchwell Unlimited, a month', price: 200 },
  { id: 'shopyear', name: 'Shop plan, a year', price: 6000 }, { id: 'shopmonth', name: 'Shop plan, a month', price: 500 },
  { id: 'careyear', name: 'Tag care, a year', price: 1200 }, { id: 'caremonth', name: 'Tag care, a month', price: 100 },
];
// A product is on sale while it has a sale price below its price and the end date (if any) hasn't passed.
function onSale(p, now) { return Number.isInteger(p.sale) && p.sale < p.price && (!p.until || p.until > (now || Date.now())); }
function livePrice(p, now) { return onSale(p, now) ? p.sale : p.price; }
const dollars = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
// Printed covers for card-shaped products (c/covers.js has the same ids, names and defaults).
const COVER_GROUPS = { card: ['onyx', 'ivory', 'slate', 'sunset'], shop: ['counter', 'cafe', 'neonsign'], emergency: ['alert', 'hivis', 'discreet'], fun: ['holo', 'donttap', 'synth'] };
// A counter stand says Review?, Menu? or Wi-Fi? above "Tap here": one face per stand, and each stand's tag opens with that
// thing first. A set starts as one of each.
const FACES = ['review', 'menu', 'wifi'], FACE_NAMES = { review: 'Review?', menu: 'Menu?', wifi: 'Wi-Fi?' };
function facesFor(item, qty, wanted) {
  if (item !== 'stand') return '';
  const w = Array.isArray(wanted) ? wanted : [];
  return Array.from({ length: Math.max(1, Math.min(qty || 1, 200)) }, (_, i) => FACES.includes(w[i]) ? w[i] : FACES[i % 3]).join(',');
}
const COVER_NAMES = { founder: 'Founder', onyx: 'Onyx', ivory: 'Ivory', slate: 'Slate', sunset: 'Sunset', counter: 'Counter', cafe: 'Café', neonsign: 'Neon sign', alert: 'Alert red', hivis: 'High-vis', discreet: 'Discreet', holo: 'Holographic', donttap: 'Do not tap', synth: 'Synthwave' };
const COVER_DEFAULT = { b: 'onyx', s: 'sunset', r: 'counter', m: 'alert', u: 'holo' }, COVER_TYPE = { b: 'card', s: 'card', r: 'shop', m: 'emergency', u: 'fun' }, CARDS_PER = { card: 1, counterset: 5, lifeline: 1 };
const COVER_STATUS = ['', 'ordered', 'arrived', 'on'];
function coverFor(type, item, on, wanted, founder) {
  if (wanted === 'aurora') wanted = 'sunset';   // the old name for Sunset, in links and saved orders from before
  const g = !(type in COVER_TYPE) ? null : item === 'fun' ? (on === 'card' ? 'fun' : null) : CARDS_PER[item] ? COVER_TYPE[type] : null;
  if (!g) return null;
  if (founder && g === 'card' && (wanted === 'founder' || !wanted)) return 'founder';   // the owner's own design, offered to nobody else
  return COVER_GROUPS[g].includes(wanted) ? wanted : COVER_GROUPS[g].includes(COVER_DEFAULT[type]) ? COVER_DEFAULT[type] : COVER_GROUPS[g][0];
}
// The next 8am in Daytona Beach (New York time, daylight saving included), for the morning job.
function nextMorning(now) {
  const hourNY = t => Number(new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false })) % 24;
  let t = Math.ceil((now + 60000) / 3600000) * 3600000;
  for (let i = 0; i < 30 && hourNY(t) !== 8; i++) t += 3600000;
  return t + 2 * 60000;   // a couple of minutes past, so it never runs twice in one hour
}
// Things a free card can't be: changes, styles for a page (from before every style was included) and plans
// Team deal: money off each Card when a team orders everyone their own card. Five or more copies of the same card
// in one order are cheaper still (the Counter Set's price per card), since it's one design made several times.
const BULK = [[10, 500], [5, 300]];
function bulkOffFor(item, count) { if (item !== 'card') return 0; const t = BULK.find(x => count >= x[0]); return t ? t[1] : 0; }
const NOT_FREE = new Set(['change', 'plus', 'plusyear', 'plusmonth', 'shopyear', 'shopmonth', 'careyear', 'caremonth']);
const DEFAULT_COVER_SITE = 'https://vinyldisorder.com/products/custom-credit-card-covers';
// What the ready-made fun picks open. The owner changes these on the dev side; every tag follows on its next tap.
const DEFAULT_FUN = { rick: 'https://youtube.com/shorts/_6HzLIJPH2A', random: [] };
// A link a fun tag may send someone to: web addresses only, nothing that could run code.
function safeUrl(v) {
  let s = String(v || '').trim();
  if (!s || s.length > 800 || /\s/.test(s)) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return (u.protocol === 'https:' || u.protocol === 'http:') && /\.[a-z]{2,}$/i.test(u.hostname) ? u.href : ''; } catch (e) { return ''; }
}
// The fields of a fun tag, packed the same way Tagsmith and the website pack them: ~u~name~on~mode~link~msg~from...
function funFields(payload) {
  const dec = v => { try { return decodeURIComponent(String(v || '').replace(/_/g, '%20')); } catch (e) { return String(v || ''); } };
  const parts = String(payload || '').replace(/^~u~/, '').split('~');
  return { name: dec(parts[0]), on: dec(parts[1]), mode: dec(parts[2]), link: dec(parts[3]) };
}
// The profile style is the last field of every card's details except emergency cards ("fx", see /c/flair.js).
function styleOf(type, payload) {
  if (type === 'm') return '';
  const parts = String(payload || '').split('~'), at = { b: 15, s: 9, r: 19, p: 12, f: 11, t: 9, g: 11, u: 12 }[type];
  if (at == null || parts.length <= at) return '';
  try { return decodeURIComponent(parts[at].replace(/_/g, '%20')); } catch (e) { return ''; }
}
const isPlus = (type, payload) => FLAIR.isPlus(styleOf(type, payload));
// Save contact on an iPhone: Safari opens a contact file from a web address straight into Add to Contacts, but not one
// made on the page. The card page sends the contact it built; this hands it back as a contact file and nothing else.
function vcfFile(request) {
  const u = new URL(request.url), v = u.searchParams.get('v') || '';
  if (v.length > 6000 || !/^BEGIN:VCARD\r?\n[\s\S]*END:VCARD\r?\n?$/.test(v)) return fail(400, 'That contact didn\'t come through. Go back and try again.');
  const name = (u.searchParams.get('n') || 'contact').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().slice(0, 60) || 'contact';
  return new Response(v, { headers: { 'content-type': 'text/vcard; charset=utf-8', 'content-disposition': 'inline; filename="' + name.replace(/\.vcf$/i, '') + '.vcf"', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
// Song search and song clips come from Apple Music's public search, cached for a day so Apple is asked as little as possible.
async function songApi(request, env, ctx, path) {
  const base = env.SONG_API || 'https://itunes.apple.com', url = new URL(request.url);
  let api, one = false;
  if (path === '/api/songs') {
    const q = (url.searchParams.get('q') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (q.length < 2) return json({ songs: [] });
    api = base + '/search?media=music&entity=song&limit=15&country=US&term=' + encodeURIComponent(q);
  } else {
    const id = path.slice('/api/song/'.length);
    if (!/^\d{1,12}$/.test(id)) return fail(404, 'No such song');
    api = base + '/lookup?entity=song&country=US&id=' + id; one = true;
  }
  const cache = caches.default, key = new Request('https://song-cache.etchwelltap.com/' + encodeURIComponent(api));
  const hit = await cache.match(key);
  if (hit) return hit;
  let r;
  try { r = await fetch(api, { headers: { accept: 'application/json' } }); } catch (e) { return fail(502, 'Song search isn\'t answering right now. Try again in a minute.'); }
  if (!r.ok) return fail(502, 'Song search is busy right now. Try again in a minute.');
  const j = await r.json().catch(() => ({}));
  const songs = (j.results || []).filter(x => x && x.kind === 'song' && /^https?:\/\//.test(x.previewUrl || '')).map(x => ({
    id: String(x.trackId), title: String(x.trackName || ''), artist: String(x.artistName || ''), art: String(x.artworkUrl100 || '').replace('100x100bb', '200x200bb'),
    preview: x.previewUrl, link: /^https:\/\//.test(x.trackViewUrl || '') ? x.trackViewUrl : '', explicit: x.trackExplicitness === 'explicit',
  }));
  if (one && !songs[0]) return fail(404, 'That song is no longer available');
  const res = new Response(JSON.stringify(one ? { song: songs[0] } : { songs }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
  ctx.waitUntil(cache.put(key, res.clone()).catch(() => {}));
  return res;
}
const DEFAULT_SHARE = 20;   // the owner's share of an employee's sale, in percent (they keep the rest)
const METHODS = ['cash', 'cashapp', 'other', 'online', 'gift', 'inperson', ''];
const SALE_STATUS = ['todo', 'made', 'done'];

function randomCode(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const b of bytes) s += CODE_CHARS[b % CODE_CHARS.length];
  return s;
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const newKey = () => 'ew_' + randomCode(32); // about 158 bits: can't be guessed

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && (path === '/api/songs' || path.startsWith('/api/song/'))) return songApi(request, env, ctx, path);
    if (request.method === 'GET' && path === '/api/vcf') return vcfFile(request);
    if (path.startsWith('/api/') || path.startsWith('/p/') || path.startsWith('/go/') || path === '/mcp' || path.startsWith('/.well-known/oauth-') || path.startsWith('/oauth/') || ['/authorize', '/token', '/register'].includes(path)) {
      const store = env.STORE.get(env.STORE.idFromName('main'));
      return store.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, created_by INTEGER, off_at INTEGER, seen_at INTEGER);
      CREATE TABLE IF NOT EXISTS cards (code TEXT PRIMARY KEY, num TEXT NOT NULL UNIQUE, type TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, created_by INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by INTEGER NOT NULL, off_at INTEGER);
      CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, at INTEGER NOT NULL, by INTEGER NOT NULL, kind TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS changes_code ON changes(code);
      CREATE TABLE IF NOT EXISTS counters (digit INTEGER PRIMARY KEY, n INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL, created_by INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL, contact_name TEXT NOT NULL, contact_phone TEXT NOT NULL, contact_email TEXT NOT NULL, note TEXT NOT NULL, wants_photo INTEGER NOT NULL, created_at INTEGER NOT NULL, sender TEXT NOT NULL, status TEXT NOT NULL, status_at INTEGER, status_by INTEGER, card_code TEXT);
      CREATE INDEX IF NOT EXISTS requests_sender ON requests(sender, created_at);
      CREATE TABLE IF NOT EXISTS sales (id INTEGER PRIMARY KEY AUTOINCREMENT, num TEXT NOT NULL, card_code TEXT, product TEXT NOT NULL, qty INTEGER NOT NULL, price INTEGER NOT NULL, customer TEXT NOT NULL, paid INTEGER NOT NULL, paid_at INTEGER, method TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL, seller INTEGER NOT NULL, share INTEGER NOT NULL, request_id INTEGER, replacements TEXT NOT NULL, created_at INTEGER NOT NULL, made_at INTEGER, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sales_seller ON sales(seller);
      CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, person INTEGER NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, created_by INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, by INTEGER, kind TEXT NOT NULL, text TEXT NOT NULL, ref TEXT);
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS gone (code TEXT PRIMARY KEY, num TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, by INTEGER NOT NULL);
    `);
    try { this.sql.exec('ALTER TABLE sales ADD COLUMN receipt_at INTEGER'); } catch (e) { /* already there */ }
    try { this.sql.exec('ALTER TABLE sales ADD COLUMN client_id TEXT'); } catch (e) { /* already there: Tagsmith's own id for a sale, so a retry on bad signal can't record it twice */ }
    try { this.sql.exec('ALTER TABLE requests ADD COLUMN bulk_off INTEGER'); } catch (e) { /* already there: the team deal, per card */ }
    for (const col of ['code TEXT', 'code_off INTEGER']) try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there: a discount code on the order */ }
    try { this.sql.exec('ALTER TABLE requests ADD COLUMN team INTEGER'); } catch (e) { /* already there: one card of a team order */ }
    this.sql.exec("UPDATE activity SET text = REPLACE(text, 'Aurora', 'Sunset') WHERE kind = 'cover' AND text LIKE '%Aurora%'");
    for (const col of ['paid_claim_at INTEGER', 'paid_claim_method TEXT']) try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there: the customer says they paid */ }
    try { this.sql.exec('ALTER TABLE sales ADD COLUMN pay_id TEXT'); } catch (e) { /* already there: the payment this sale came from, so it's never counted twice */ }
    for (const col of ['ship_to TEXT', 'ship_cents INTEGER', 'shipped_at INTEGER', 'carrier TEXT', 'tracking TEXT']) try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there: shipping */ }
    for (const col of ['delivered_at INTEGER', 'delivered_how TEXT']) try { this.sql.exec('ALTER TABLE sales ADD COLUMN ' + col); } catch (e) { /* already there: when (and how) it reached the customer */ }
    // every morning: the owner's summary, and review asks a few days after delivery
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(nextMorning(Date.now())); });
    for (const col of ["item TEXT NOT NULL DEFAULT ''", 'qty INTEGER NOT NULL DEFAULT 1', 'price INTEGER', 'free INTEGER NOT NULL DEFAULT 0', 'credit INTEGER', 'credit_off INTEGER', 'credit_plus INTEGER NOT NULL DEFAULT 0', 'cover TEXT', "cover_status TEXT NOT NULL DEFAULT ''", 'cover_cost INTEGER', 'cover_at INTEGER', "faces TEXT NOT NULL DEFAULT ''"]) { try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there */ } }
    this.sql.exec("UPDATE requests SET cover = 'sunset' WHERE cover = 'aurora'");   // the Aurora sticker is called Sunset now
    this.initAccounts();
    this.initStock();
    this.initSite();
    this.initStore();
    this.initCart();
    this.initMcp();
    try { this.sql.exec('ALTER TABLE customers ADD COLUMN review_asked_at INTEGER'); } catch (e) { /* already there: asked once for a review */ }
    try { this.sql.exec('ALTER TABLE credits ADD COLUMN with_plus INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* already there */ }
    try { this.sql.exec('ALTER TABLE credits ADD COLUMN used_code TEXT'); } catch (e) { /* already there: a free card with Profile Plus used for Plus on a tag they have */ }
    // cards already made from a free card with Profile Plus get their Plus (it used to need Plus extras in the order)
    try { this.sql.exec("UPDATE cards SET plus_at = COALESCE(plus_at, ?) WHERE plus_at IS NULL AND code IN (SELECT r.card_code FROM requests r JOIN credits x ON x.id = r.credit WHERE x.with_plus = 1 AND r.card_code IS NOT NULL AND r.item <> 'change')", Date.now()); } catch (e) { }
  }

  rows(query, ...args) { return this.sql.exec(query, ...args).toArray(); }
  log(by, kind, text, ref) { this.sql.exec('INSERT INTO activity (at, by, kind, text, ref) VALUES (?, ?, ?, ?, ?)', Date.now(), by || null, kind, String(text).slice(0, 300), ref || null); }
  productName(id) { return id === 'giftcard' ? 'Gift card' : (this.settings().products.find(x => x.id === id) || { name: id }).name; }
  personName(id) { return id ? (this.row('SELECT name FROM people WHERE id = ?', id) || {}).name || '' : ''; }
  settings() {
    const get = k => { const r = this.row('SELECT v FROM settings WHERE k = ?', k); return r ? JSON.parse(r.v) : null; };
    const saved = get('products'), products = saved ? saved.concat(DEFAULT_PRODUCTS.filter(p => !saved.some(x => x.id === p.id))) : DEFAULT_PRODUCTS;
    const now = Date.now();
    return { share: get('share') ?? DEFAULT_SHARE, coverSite: get('coverSite') || DEFAULT_COVER_SITE, lowStock: get('lowStock') ?? 3, ordering: get('ordering') !== false, announce: get('announce') || null, shipping: get('shipping') || { on: false, price: null, freeOver: null }, products: products.map(p => Object.assign({}, p, { now: livePrice(p, now), onSale: onSale(p, now) })), fun: Object.assign({}, DEFAULT_FUN, get('fun') || {}) };
  }
  // Money for one sale: the owner keeps all of their own sales; an employee keeps the rest after the owner's share.
  saleOut(x) {
    const card = x.card_code ? this.row('SELECT name, type, num, off_at FROM cards WHERE code = ?', x.card_code) : null;
    const ownerPart = x.paid ? Math.round(x.price * x.share / 100) : 0, sellerPart = x.paid ? x.price - ownerPart : 0;
    const edits = x.card_code && x.made_at ? this.rows("SELECT at FROM changes WHERE code = ? AND kind IN ('edit', 'customer') AND at > ? ORDER BY id", x.card_code, x.made_at).map(r => r.at) : [];
    return { id: x.id, num: x.num, cardCode: x.card_code || '', card: card ? { name: card.name, type: card.type, off: !!card.off_at } : null, product: x.product, qty: x.qty, price: x.price, customer: x.customer,
      paid: !!x.paid, paidAt: x.paid_at, method: x.method, tax: x.tax || 0, status: x.status, note: x.note, seller: x.seller, sellerName: this.personName(x.seller), share: x.share, ownerPart, sellerPart,
      requestId: x.request_id, replacements: JSON.parse(x.replacements || '[]'), createdAt: x.created_at, madeAt: x.made_at, updatedAt: x.updated_at, editsSinceMade: edits };
  }
  // What one person has sold, what they keep, what the owner is due, and what is still owed.
  ledger(p) {
    const sales = this.rows('SELECT * FROM sales WHERE seller = ? AND paid = 1', p.id).map(x => this.saleOut(x));
    const sum = (list, k) => list.reduce((n, x) => n + x[k], 0);
    const received = (this.row('SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE person = ?', p.id) || {}).n;
    const yours = sum(sales, 'ownerPart');
    return { id: p.id, name: p.name, role: p.role, off: !!p.off_at, sold: sales.reduce((n, x) => n + x.qty, 0), sales: sales.length, collected: sum(sales, 'price'), theirs: sum(sales, 'sellerPart'), yours, received, owes: p.role === 'owner' ? 0 : yours - received,
      unpaidSales: (this.row('SELECT COUNT(*) AS n FROM sales WHERE seller = ? AND paid = 0', p.id) || {}).n };
  }
  row(query, ...args) { return this.rows(query, ...args)[0] || null; }

  async whoIs(request) {
    const inner = INTERNAL.get(request); if (inner) return inner;   // the connector, working for the owner
    const m = /^Bearer (ew_[A-Z0-9]{32})$/.exec(request.headers.get('authorization') || '');
    if (!m) return null;
    const person = this.row('SELECT id, name, role FROM people WHERE key_hash = ? AND off_at IS NULL', await sha256(m[1]));
    if (person) this.sql.exec('UPDATE people SET seen_at = ? WHERE id = ?', Date.now(), person.id);
    return person;
  }

  // What an order costs them: any number of anything, with three-for deals, the team deal, a free card, a code,
  // shipping and Florida tax.
  orderDue(r) {
    const qty = r ? r.qty || 1 : 1;
    if (!r || r.free || r.price == null || r.status === 'dismissed') return null;
    const due = lineTotal(r.item, qty, r.price) - (r.bulk_off || 0) * qty - (r.credit_off || 0) - (r.code_off || 0) + (r.ship_cents || 0) + (r.tax_cents || 0);
    return due > 0 ? due : null;
  }
  // Five or more copies of the same Card in one order: each at the Counter Set's price per card ($75 for five, so $15)
  sameCardEach() { const cs = this.settings().products.find(p => p.id === 'counterset'); return cs ? Math.round(cs.now / 5) : 1500; }
  sameCardOff(item, qty, unit) { return item === 'card' && qty >= 5 ? Math.max(0, unit - this.sameCardEach()) : 0; }
  // The owner's glance, for the dev buttons on the public site: what needs him, and today's takings
  dockGlance(since) {
    return {
      newRequests: (this.row("SELECT COUNT(*) AS n FROM requests WHERE status = 'new'") || {}).n,
      coversToOrder: (this.row("SELECT COUNT(*) AS n FROM requests WHERE cover IS NOT NULL AND cover_status = '' AND status <> 'dismissed'") || {}).n,
      takenToday: (this.row('SELECT COALESCE(SUM(price), 0) AS n FROM sales WHERE paid = 1 AND paid_at >= ?', since) || {}).n,
      onSale: this.settings().products.filter(p => p.onSale && !p.hidden).length
    };
  }
  // A new order, from what's been checked: saved, with its code, free card, team deal and shipping. Used for orders sent
  // the usual way and for store orders once their checkout is paid (d.paid).
  placeOrder(d) {
    const now = Date.now();
    this.sql.exec('INSERT INTO requests (type, name, payload, contact_name, contact_phone, contact_email, note, wants_photo, created_at, sender, status, item, qty, customer, for_whom, claim, price, cover, free) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', d.type, d.name, d.payload, d.cname, d.phone, d.email, d.note, d.wantsPhoto ? 1 : 0, now, d.sender, 'new', d.item, d.qty, d.customer, d.forWhom, d.claimHash, d.quoted, d.cover, d.founder ? 1 : 0);
    const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
    if (d.cartId && d.customer) this.sql.exec('DELETE FROM carts WHERE id = ? AND customer = ?', d.cartId, d.customer);   // ordered from their cart: it leaves the cart
    if (d.shipTo) this.sql.exec('UPDATE requests SET ship_to = ?, ship_cents = ? WHERE id = ?', d.shipTo, d.shipCents, id);
    if (d.chk) this.useCode(d.chk, id, { customer: d.customer, email: d.email, phone: d.phone });
    if (d.bulk) this.sql.exec('UPDATE requests SET bulk_off = ? WHERE id = ?', d.bulk, id);
    if (d.tax) this.sql.exec('UPDATE requests SET tax_cents = ? WHERE id = ?', d.tax, id);
    if (d.local) this.sql.exec('UPDATE requests SET local = ? WHERE id = ?', d.local, id);
    if (d.store) this.sql.exec('UPDATE requests SET store = 1 WHERE id = ?', id);
    if (d.faces) this.sql.exec('UPDATE requests SET faces = ? WHERE id = ?', d.faces, id);
    const paidByGift = !d.paid && !!(d.chk && d.chk.kind === 'gift' && !d.founder && d.quoted && (d.qty === 1 || d.item === 'card') && !this.orderDue(this.row('SELECT * FROM requests WHERE id = ?', id)));
    if (paidByGift) this.paidSale(this.row('SELECT * FROM requests WHERE id = ?', id), 0, 'gift-' + id, 'Paid with a gift card (' + d.chk.code + ')', 'gift');
    if (d.credit) {
      this.sql.exec('UPDATE credits SET used_at = ?, request_id = ? WHERE id = ?', now, id, d.credit.id);
      this.sql.exec('UPDATE requests SET credit = ?, credit_off = ?, credit_plus = ? WHERE id = ?', d.credit.id, d.quoted, d.credit.with_plus && d.styled ? 1 : 0, id);
    }
    if (d.cover === 'founder' && !this.row("SELECT id FROM requests WHERE cover = 'founder' AND id <> ?", id)) this.sql.exec("UPDATE requests SET cover_status = 'ordered', cover_at = ? WHERE id = ?", Date.now(), id);
    this.log(null, 'request', 'New request R-' + String(id).padStart(4, '0') + ' from ' + d.cname + ' on the website' + (d.item ? ': ' + (d.qty > 1 ? d.qty + ' × ' : '') + this.productName(d.item) : '') + (d.forWhom === 'gift' ? ' (a gift)' : '') + (d.credit ? ', one free with a free card' + (d.credit.with_plus && d.styled ? ', Profile Plus included' : '') : '') + (d.bulk ? ', $' + (d.bulk / 100).toFixed(0) + ' off each (five or more of the same card)' : '') + (d.local ? ', a local order' : '') + (d.paid ? ', paid by card at checkout' : ''), 'R' + id);
    const due = this.orderDue(this.row('SELECT * FROM requests WHERE id = ?', id));
    if (!d.founder) this.notifyOwner((d.paid ? 'New paid order ' : 'New order ') + 'R-' + String(id).padStart(4, '0'), d.cname + ': ' + (d.item ? (d.qty > 1 ? d.qty + ' × ' : '') + this.productName(d.item) : d.name) + (d.credit ? ', with a free card' : '') + (d.paid ? ', paid' : ''), '/dev/#open=req:' + id);
    return { id, due, paidByGift };
  }
  async alarm() {
    try { await this.daily(Date.now()); } finally { await this.ctx.storage.setAlarm(nextMorning(Date.now())); }
  }
  // The morning job: review asks a few days after delivery, then the owner's summary (only if there's something in it).
  async daily(now) {
    const DAYMS = 86400000, asked = [];
    for (const x of this.rows("SELECT s.id, s.card_code, s.delivered_at FROM sales s WHERE s.status = 'done' AND s.delivered_at IS NOT NULL AND s.delivered_at < ? AND s.delivered_at > ? AND s.card_code IS NOT NULL", now - 3 * DAYMS, now - 21 * DAYMS)) {
      const c = this.row("SELECT c.* FROM owners o JOIN customers c ON c.id = o.customer WHERE o.code = ? AND o.role IN ('owner', 'gift') ORDER BY o.role = 'owner' DESC LIMIT 1", x.card_code);
      if (!c || c.review_asked_at || c.id === this.ownerAccount() || this.row('SELECT 1 AS y FROM reviews WHERE customer = ?', c.id) || asked.includes(c.id)) continue;
      this.sql.exec('UPDATE customers SET review_asked_at = ? WHERE id = ?', now, c.id); asked.push(c.id);
      await this.tell(c, 'How\'s your Etchwell tag?', 'If you have a minute, tell other people what it\'s like. A sentence or two is plenty, and it helps a small shop a lot.', '/account/#review');
    }
    const s = this.morningSummary();
    if (s) this.notifyOwner(s.title, s.body, '/dev/');
    return { asked: asked.length, summary: s };
  }
  morningSummary() {
    const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)), parts = [];
    const make = (this.row("SELECT COUNT(*) AS n FROM requests WHERE status IN ('new', 'doing') AND item NOT IN ('change', 'plus')") || {}).n;
    const changes = (this.row("SELECT COUNT(*) AS n FROM requests WHERE status IN ('new', 'doing') AND item IN ('change', 'plus')") || {}).n;
    const unpaid = this.row('SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS c FROM sales WHERE paid = 0') || {};
    const claims = this.pendingClaims().length, msgs = (this.row('SELECT COUNT(*) AS n FROM messages WHERE done_at IS NULL') || {}).n;
    const reviews = (this.row("SELECT COUNT(*) AS n FROM reviews WHERE status = 'new'") || {}).n, ship = (this.row("SELECT COUNT(*) AS n FROM requests WHERE ship_to IS NOT NULL AND status = 'done' AND shipped_at IS NULL") || {}).n || 0;
    if (claims) parts.push(claims + (claims === 1 ? ' payment' : ' payments') + ' to check');
    if (make) parts.push(make + (make === 1 ? ' order' : ' orders') + ' to make');
    if (ship) parts.push(ship + ' to ship');
    if (changes) parts.push(changes + (changes === 1 ? ' change' : ' changes') + ' waiting');
    if (unpaid.n) parts.push(unpaid.n + ' unpaid (' + money(unpaid.c) + ')');
    if (msgs) parts.push(msgs + (msgs === 1 ? ' message' : ' messages') + ' to answer');
    if (reviews) parts.push(reviews + (reviews === 1 ? ' review' : ' reviews') + ' to read');
    if (!parts.length) return null;
    return { title: 'Good morning: ' + parts[0], body: parts.join(' · ') + '.' };
  }
  // The first tap of a made tag, by anyone but you and not right after you wrote it: it's with the customer now.
  deliveredByTap(code, viewer) {
    const x = this.row("SELECT * FROM sales WHERE card_code = ? AND status = 'made' ORDER BY id DESC", code);
    if (!x || (viewer && viewer.id === this.ownerAccount()) || Date.now() - (x.made_at || 0) < 30 * 60000) return;
    const now = Date.now();
    this.sql.exec("UPDATE sales SET status = 'done', delivered_at = ?, delivered_how = 'tap', updated_at = ? WHERE id = ?", now, now, x.id);
    this.log(null, 'sale', 'Order ' + x.num + ' (' + x.customer + ') delivered: its first tap', 'S' + x.id);
  }
  // A sale recorded before its tag was made gets the tag once it's written: its number, and made.
  saleGetsCard(requestId, code) {
    const x = this.row('SELECT * FROM sales WHERE request_id = ? ORDER BY id DESC', requestId), card = this.row('SELECT code, num FROM cards WHERE code = ?', code);
    if (!x || !card || (x.card_code && x.card_code !== code)) return;
    const now = Date.now();
    this.sql.exec("UPDATE sales SET card_code = ?, num = ?, status = CASE WHEN status = 'todo' THEN 'made' ELSE status END, made_at = COALESCE(made_at, ?), updated_at = ? WHERE id = ?", code, card.num, now, now, x.id);
  }
  requestOut(r) {
    const by = r.status_by ? (this.row('SELECT name FROM people WHERE id = ?', r.status_by) || {}).name || '' : '';
    return { id: r.id, ref: 'R-' + String(r.id).padStart(4, '0'), type: r.type, name: r.name, payload: r.payload, contact: { name: r.contact_name, phone: r.contact_phone, email: r.contact_email }, note: r.note, wantsPhoto: !!r.wants_photo, createdAt: r.created_at, status: r.status, statusAt: r.status_at, statusBy: by, cardCode: r.card_code || '', item: r.item || '', itemName: r.item ? this.productName(r.item) : '', qty: r.qty || 1, plus: isPlus(r.type, r.payload),
      account: this.requestCustomer(r), forWhom: r.for_whom || 'me', price: r.price == null ? null : r.price, free: !!r.free, creditOff: r.credit_off || 0, code: r.code || '', codeOff: r.code_off || 0, bulkOff: r.bulk_off || 0, freePlus: !!r.credit_plus, toApply: ['change', 'plus'].includes(r.item) && !!r.card_code && r.price != null && r.status !== 'done' && !!this.row('SELECT code FROM cards WHERE code = ?', r.card_code),
      faces: r.faces ? r.faces.split(',') : [], facesText: r.faces ? r.faces.split(',').map(x => FACE_NAMES[x] || x).join(', ') : '',
      cover: r.cover || '', coverName: r.cover ? COVER_NAMES[r.cover] || r.cover : '', covers: r.cover ? (r.qty || 1) * (CARDS_PER[r.item] || 1) : 0, coverStatus: r.cover_status || '', coverCost: r.cover_cost == null ? null : r.cover_cost, coverAt: r.cover_at || null,
      ship: r.ship_to ? (a => ({ to: a, cents: r.ship_cents || 0, shippedAt: r.shipped_at || null, carrier: r.carrier || '', tracking: r.tracking || '', trackUrl: r.tracking ? this.trackUrl(r.carrier, r.tracking) : '' }))(JSON.parse(r.ship_to)) : null,
      paidClaim: r.paid_claim_at ? { at: r.paid_claim_at, method: r.paid_claim_method || 'cashapp' } : null,
      due: this.orderDue(r), tax: r.tax_cents || 0, store: !!r.store,
      local: r.local ? (a => a ? { spot: a.spot, when: a.when_text } : null)(this.row('SELECT spot, when_text FROM local_asks WHERE id = ?', r.local)) : null,
      paid: this.orderPaid(r), paidSale: (x => x ? { price: x.price, method: x.method || '' } : null)(this.row('SELECT price, method FROM sales WHERE request_id = ? AND paid = 1 ORDER BY id DESC', r.id)),
      team: r.team ? (t => t ? { id: t.id, ref: this.teamRef(t.id), name: t.name, size: (this.row("SELECT COUNT(*) AS n FROM requests WHERE team = ? AND status != 'dismissed'", t.id) || {}).n } : null)(this.row('SELECT id, name FROM teams WHERE id = ?', r.team)) : null };
  }

  cardOut(c) {
    const changes = this.rows('SELECT at, kind, by FROM changes WHERE code = ? ORDER BY id', c.code);
    const name = id => (this.row('SELECT name FROM people WHERE id = ?', id) || {}).name || '';
    return { code: c.code, num: c.num, type: c.type, name: c.name, payload: c.payload, createdAt: c.created_at, createdBy: name(c.created_by), updatedAt: c.updated_at, updatedBy: name(c.updated_by), off: !!c.off_at, soundOff: !!c.sound_off, saves: (this.row('SELECT COUNT(*) AS n FROM saves WHERE code = ?', c.code) || {}).n, alsoOn: this.rows('SELECT code, num FROM cards WHERE alias_of = ?', c.code), edits: changes.filter(x => x.kind === 'edit' || x.kind === 'customer').map(x => x.at), history: changes.map(x => ({ at: x.at, kind: x.kind, by: name(x.by) })), plus: isPlus(c.type, c.payload), owners: this.ownersOf(c.code) };
  }

  async fetch(request) {
    const url = new URL(request.url), path = url.pathname, method = request.method;
    let body = null;
    const readJson = async () => { try { return await request.json(); } catch { return null; } };
    try {
      // ---- public: anyone who taps a card
      if (method === 'GET' && path === '/api/health') return json({ ok: true, ready: !!this.row('SELECT id FROM people LIMIT 1') });
      if (this.env.TEST_CLOCK === '1' && method === 'POST' && path === '/api/test/daily') {   // local tests only: run the morning job as if it were N days from now
        body = await readJson() || {}; return json(await this.daily(Date.now() + Math.round(Number(body.days || 0) * 86400000)));
      }
      if (this.env.TEST_CLOCK === '1' && method === 'POST' && path === '/api/test/age') {   // local tests only: make a card older
        body = await readJson(); const d = Math.round(Number(body.days) * 86400000);
        if (body.sale) this.sql.exec('UPDATE sales SET made_at = made_at - ?, delivered_at = delivered_at - ? WHERE id = ?', d, d, Number(body.sale));
        else this.sql.exec('UPDATE cards SET created_at = created_at - ?, setup_at = setup_at - ? WHERE code = ?', d, d, String(body.code));
        return json({ ok: true });
      }
      let m = /^\/api\/card\/(.*)$/.exec(path);
      if (method === 'GET' && m) {
        let c = /^[A-Z0-9]{10}$/.test(m[1]) ? this.row('SELECT code, type, name, payload, off_at, state, item, claimed_by, sound_off, lost_at, lost_note, alias_of FROM cards WHERE code = ?', m[1]) : null;
        if (!c) return this.row('SELECT code FROM gone WHERE code = ?', m[1]) ? json({ gone: true }, 410) : fail(404, 'not found');
        if (c.alias_of) c = this.checkAlias(this.row('SELECT * FROM cards WHERE code = ?', c.code));
        if (c.alias_of && !c.off_at) {   // one of several tags that open the same page
          c = this.row('SELECT code, type, name, payload, off_at, state, item, claimed_by, sound_off, lost_at, lost_note FROM cards WHERE code = ?', c.alias_of);
          if (!c) return json({ gone: true }, 410);
          m[1] = c.code;
        }
        if (c.off_at) return json({ off: true }, 410);
        if (c.state) {   // a stock tag: asleep until it's sold, then its first tap sets it up
          const viewer = c.state === 'claimed' ? await this.customer(request) : null;
          const g = this.giftOnTag(c.code);   // a gift card: what's on it, said to whoever holds it
          return json(Object.assign({ blank: c.state, type: c.type, item: c.item || '', itemName: c.item ? this.productName(c.item) : '', mine: !!viewer && viewer.id === c.claimed_by }, g ? { gift: { amount: g.off_cents, left: g.balance } } : {}));
        }
        // counted for the owner, and a lost alert for pet and if-found tags; Tagsmith opening a card (with your key) isn't a tap
        const tap = (await this.whoIs(request)) ? { found: false } : await this.tapped(request, m[1], c);
        const save = await this.saveState(request, m[1], c.type);
        return json(Object.assign({ type: c.type, payload: c.payload }, tap.found ? { found: true } : {}, c.sound_off ? { noSound: true } : {}, save ? { save } : {}, c.lost_at ? { lost: { note: c.lost_note } } : {}));
      }
      if (path === '/mcp' || path.startsWith('/.well-known/') || path.startsWith('/oauth/') || ['/authorize', '/token', '/register'].includes(path)) return (await this.connectorApi(request, url, path, method)) || fail(404, 'not found');
      const shop = await this.storeApi(request, url, path, method);
      if (shop) return shop;
      const site = await this.siteApi(request, url, path, method);
      if (site) return site;
      const acc = await this.accountApi(request, url, path, method);
      if (acc) return acc;
      m = /^\/p\/(.*)$/.exec(path);
      if (method === 'GET' && m) {
        const ph = /^[A-Z0-9]{12}$/.test(m[1]) ? this.row('SELECT mime, data FROM photos WHERE id = ?', m[1]) : null;
        if (!ph) return new Response('Not found', { status: 404 });
        return new Response(ph.data, { headers: { 'content-type': ph.mime, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'public, max-age=31536000, immutable', ...CORS } });
      }

      // ---- the website's card builder: anyone can send a request; only the shop can read them
      // a photo, cover photo or logo for an order, uploaded from Build your card (a few a day from one connection)
      if (method === 'POST' && path === '/api/order-photo') {
        const mime = (request.headers.get('content-type') || '').split(';')[0].trim();
        if (!PHOTO_TYPES[mime]) return fail(415, 'Photos must be JPEG, PNG or WebP.');
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        if (this.limited('ophoto:' + ip, 40, 86400000) || this.limited('ophoto:all', 600, 86400000)) return fail(429, 'That\'s a lot of photos today. Try again tomorrow, or add it after you order.');
        const data = await request.arrayBuffer();
        if (!data.byteLength || data.byteLength > MAX_PHOTO) return fail(413, 'That photo is too large. Try a smaller one.');
        if (!photoKind(data)) return fail(415, 'That file isn\'t a photo we can use. Try a JPEG or PNG.');
        let id;
        do { id = randomCode(12); } while (this.row('SELECT id FROM photos WHERE id = ?', id));
        this.sql.exec('INSERT INTO photos (id, mime, data, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, 0)', id, photoKind(data), data, data.byteLength, Date.now());
        return json({ id }, 201);
      }
      if (method === 'POST' && path === '/api/requests') {
        body = await readJson();
        if (!body || typeof body !== 'object') return fail(400, 'Something went wrong. Please try again.');
        const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
        if (str(body.website, 200)) return json({ ref: 'R-0000' }, 201);   // filled in by spam robots only; quietly dropped
        const type = str(body.type, 2), name = str(body.name, MAX_NAME), payload = String(body.payload || '');
        const c = body.contact || {}, cname = str(c.name, 80), phone = str(c.phone, 40), email = str(c.email, 120), note = str(body.note, 1000);
        if (!(type in TYPE_DIGIT)) return fail(400, 'Choose what you would like made.');
        if (!name) return fail(400, 'Fill in the name for the card.');
        if (!payload || payload.length > MAX_PAYLOAD) return fail(400, 'Your answers are too long. Please shorten them.');
        if (!cname) return fail(400, 'Add your name so we know who to ask for.');
        const item = str(body.item, 30), qty = body.qty === undefined ? 1 : Number(body.qty);
        if (item && !this.settings().products.some(x => x.id === item && !x.hidden)) return fail(400, 'Choose what you would like to order.');
        if (item === 'stand' && type !== 'r') return fail(400, 'Counter stands open a shop page (reviews, menu, Wi-Fi). Pick Shop as the kind of page to order one.');   // every face asks about one of those
        if (!(Number.isInteger(qty) && qty >= 1 && qty <= 99)) return fail(400, 'Choose how many, from 1 to 99.');
        if (phone.replace(/[^0-9]/g, '').length < 7 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Add a phone number or email so we can reach you.');
        // A few requests an hour from one connection, and a cap a day, so nobody can flood the inbox.
        const now = Date.now(), day = Math.floor(now / 86400000);
        const sender = (await sha256('etchwell:' + day + ':' + (request.headers.get('cf-connecting-ip') || 'unknown'))).slice(0, 24);
        if ((this.row('SELECT COUNT(*) AS n FROM requests WHERE sender = ? AND created_at > ?', sender, now - 3600000) || {}).n >= 25) return fail(429, 'A lot of orders came from this connection in the last hour. Wait a little, or switch off Wi-Fi and use your phone\'s data.');   // roomy: customers at a market or event often share one Wi-Fi
        if ((this.row('SELECT COUNT(*) AS n FROM requests WHERE created_at > ?', now - 86400000) || {}).n >= 300) return fail(429, 'Lots of requests today. Please try again tomorrow.');
        // Whose order: their account if they're signed in, an account whose checked email matches, or a one-time claim
        // kept in this browser so it joins the account they make next.
        const who = await this.orderOwner(request, body), match = who.customer ? null : this.matchVerified(email);
        // The same order sent again within a few minutes (Send tapped twice, or a retry after the answer got lost on a bad
        // connection) is the same order, not a second one.
        const dupe = this.row("SELECT * FROM requests WHERE sender = ? AND type = ? AND name = ? AND payload = ? AND item = ? AND qty = ? AND contact_name = ? AND contact_phone = ? AND contact_email = ? AND note = ? AND status = 'new' AND created_at > ? ORDER BY id DESC LIMIT 1", sender, type, name, payload, item, qty, cname, phone, email, note, now - 10 * 60000);
        if (dupe) {
          if (!dupe.customer && !who.customer && who.claimHash) this.sql.exec('UPDATE requests SET claim = ? WHERE id = ?', who.claimHash, dupe.id);   // this browser's claim works for it
          const due = this.orderDue(dupe);
          return json(Object.assign({ ref: 'R-' + String(dupe.id).padStart(4, '0'), account: !!dupe.customer, again: true }, dupe.credit ? { freeCard: true } : {}, due ? { due } : {}, dupe.customer || who.customer ? {} : { claim: who.claim }), 200);
        }
        const founder = !!who.customer && who.customer === this.ownerAccount();   // the owner, signed in to his own account: his cards are free
        if (!founder && !this.ordering()) return json({ error: 'We\'re not taking orders right now. Save your card to your cart and we\'ll tell you the moment we open.', paused: true }, 503);
        const prod = item ? this.settings().products.find(x => x.id === item) : null, quoted = prod ? (founder ? 0 : prod.now) : null;
        if (prod && prod.out && !founder) return json({ error: prod.name + ' is sold out right now. Leave your email and we\'ll tell you when it\'s back, or pick something else.', soldOut: true }, 409);
        // a local order: sent from the private link we give after approving their ask; they pay cash or Cash App when we bring it
        const localAsk = body.local ? this.localAsk(str(body.local, 20)) : null;
        if (body.local && !localAsk) return fail(400, 'This local order link has been used already, or it isn\'t right. Ask us for a new one.');
        if (localAsk && (item !== localAsk.item || qty !== localAsk.qty)) return fail(400, 'This link is for ' + (localAsk.qty > 1 ? localAsk.qty + ' × ' : '') + this.productName(localAsk.item) + '. Pick that, or ask us for a new link.');
        // with the store on, stock is what's written in Tagsmith: sold out at none left (an approved local order already holds its own)
        if (prod && !founder && !localAsk && this.storeNow() && this.stockable(item)) {
          const left = this.leftFor(item);
          if (left < qty) return json({ error: left ? 'Only ' + left + ' left right now. Choose ' + left + ' or fewer.' : prod.name + ' is sold out right now. Leave your email and we\'ll tell you when it\'s back, or pick something else.', soldOut: !left, left }, 409);
        }
        const cover = coverFor(type, item, type === 'u' ? funFields(payload).on : '', str(body.cover, 20), founder);
        const faces = facesFor(item, qty, body.faces);
        const styled = isPlus(type, payload);
        // shipped to them (only when shipping is switched on): the address, and the shipping price
        let shipTo = null, shipCents = null;
        if (body.ship && item && !localAsk && !['change', 'plus'].includes(item)) {
          if (!this.shippingNow()) return json({ error: 'We\'re not shipping orders yet. Pick it up or have us hand it to you, and we\'ll arrange it.' }, 400);
          const a = this.cleanAddress(body.ship); if (a.error) return fail(400, a.error);
          shipTo = JSON.stringify(a); shipCents = founder ? 0 : this.shipFor(lineTotal(item, qty, quoted || 0));
        }
        const credit = who.customer && !founder && prod && body.useCredit === true && !NOT_FREE.has(prod.id) ? this.row('SELECT id, with_plus FROM credits WHERE customer = ? AND used_at IS NULL ORDER BY with_plus ' + (styled ? 'DESC' : 'ASC') + ', id', who.customer) : null;
        // a discount code: checked before the order is saved, so a code that won't work is said plainly instead
        let chk = null, codeSkipped = false;
        let bulk = founder || !quoted ? 0 : this.sameCardOff(item, qty, quoted);   // five or more of the same card: the Counter Set's price per card
        if (str(body.code, 30) && item) {
          const o = { customer: who.customer || null, email, phone, founder, credit: !!credit };
          const total = lineTotal(item, qty, quoted || 0);
          chk = this.checkCode(body.code, Object.assign({ total }, o));
          if (!chk.ok) return json({ error: chk.why, badCode: true }, 400);
          // a gift code is money, so it goes on top of the team deal; any other code: whichever saves them more, never both
          if (chk.kind === 'gift' && bulk) chk = this.checkCode(body.code, Object.assign({ total: total - bulk * qty }, o));
          else if (bulk && chk.off <= bulk * qty) { chk = null; codeSkipped = true; }
          else if (bulk) bulk = 0;
        }
        const d = { type, name, payload, cname, phone, email, note, wantsPhoto: !!body.wantsPhoto, sender, item, qty, cartId: Number(body.cartId) || 0, customer: who.customer || (match && match.id) || null, forWhom: who.forWhom, claimHash: who.customer || match ? null : who.claimHash,
          quoted, cover, faces, founder, styled, shipTo, shipCents, chk, bulk, credit: credit ? { id: credit.id, with_plus: credit.with_plus } : null, local: localAsk ? localAsk.id : null };
        // Florida tax on a tag, when we're registered: worked out the same way whichever way they pay
        if (this.taxOn() && !founder && item && !NOT_FREE.has(item)) d.tax = this.storeTotal(d).tax;
        // the online store, switched on: card orders are paid at checkout, and only reach us once they're paid
        if (this.storeNow() && !founder && !localAsk) {
          const t = this.storeTotal(d);
          d.tax = t.tax; d.store = true;
          if (t.total > 0) {
            const ck = await this.startCheckout('order', d, t, email, (qty > 1 ? qty + ' × ' : '') + this.productName(item) + (name ? ' (' + name + ')' : ''));
            if (ck.error) return fail(502, ck.error);
            return json(Object.assign({ checkout: ck.url, ck: ck.id, total: t.total }, who.customer || match ? {} : { claim: who.claim }), 200);
          }
        }
        const { id, due, paidByGift } = this.placeOrder(d);
        if (localAsk) this.sql.exec("UPDATE local_asks SET status = 'used', request_id = ? WHERE id = ?", id, localAsk.id);
        return json(Object.assign({ ref: 'R-' + String(id).padStart(4, '0'), account: !!(who.customer || match) }, credit ? { freeCard: true } : {}, due ? { due } : {}, chk ? { codeOff: chk.off } : {}, bulk ? { bulkOff: bulk } : {}, codeSkipped ? { codeSkipped: true } : {}, paidByGift ? { paidByGift: true } : {}, localAsk ? { local: { spot: localAsk.spot, when: localAsk.when_text } } : {}, who.customer || match ? {} : { claim: who.claim }), 201);
      }

      // ---- fun tags: which ready-made picks the website can offer, and the tap that sends people on
      if (method === 'GET' && path === '/api/products') return json({ products: this.settings().products.filter(x => !x.hidden).map(x => Object.assign({ id: x.id, name: x.name, price: x.now }, this.storeOut(x) ? { out: true } : {}, this.storeNow() && this.stockable(x.id) ? { left: this.leftFor(x.id) } : {}, x.onSale ? { was: x.price, until: x.until || null, note: x.note || '' } : {})) });
      if (method === 'GET' && path === '/api/fun') { const f = this.settings().fun; return json({ rick: !!f.rick, random: f.random.length > 0 }); }
      m = /^\/go\/([^/]*)$/.exec(path);
      if (m && method === 'GET') {
        const code = m[1], to = loc => new Response(null, { status: 302, headers: { location: loc, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
        let c = /^[A-Z0-9]{10}$/.test(code) ? this.row('SELECT type, name, payload, off_at, state, alias_of FROM cards WHERE code = ?', code) : null;
        if (!c) return to('/c/?k=' + encodeURIComponent(code));
        if (c.alias_of && this.checkAlias(this.row('SELECT * FROM cards WHERE code = ?', code)).alias_of) return to('/go/' + c.alias_of);   // another tag for the same fun page
        if (c.alias_of) return to('/c/?k=' + code);   // its page is no longer theirs: back to setting it up
        if (c.off_at || c.state || c.type !== 'u') return to('/c/?k=' + code);                     // switched off, or a normal card: its page says what to do
        const f = funFields(c.payload), fun = this.settings().fun, away = async loc => { await this.tapped(request, code, c); return to(loc); };   // a tap that leaves the site is counted here
        if (f.mode === 'link' && safeUrl(f.link)) return away(safeUrl(f.link));
        if (f.mode === 'rick' && fun.rick) return away(fun.rick);
        if (f.mode === 'random' && fun.random.length) return away(fun.random[Math.floor(Math.random() * fun.random.length)]);
        return to('/c/?k=' + code + (f.mode === 'msg' ? '' : '&wait=1'));               // a surprise message, or a pick that isn't set up yet
      }

      // ---- first run: the very first person to set up becomes the owner, and setup closes for good
      if (method === 'POST' && path === '/api/setup') {
        body = await readJson();
        const name = String((body && body.name) || '').trim().slice(0, 60);
        if (!name) return fail(400, 'Enter your name');
        if (this.row('SELECT id FROM people LIMIT 1')) return fail(409, 'This shop is already set up. Ask the owner for a sign-in key.');
        const key = newKey();
        this.sql.exec('INSERT INTO people (name, role, key_hash, created_at) VALUES (?, ?, ?, ?)', name, 'owner', await sha256(key), Date.now());
        const me = this.row('SELECT id, name, role FROM people WHERE role = ?', 'owner');
        this.log(me.id, 'setup', name + ' set up the shop');
        return json({ key, me });
      }

      // ---- everything below needs a sign-in key
      const me = await this.whoIs(request);
      if (!me) return fail(401, 'Sign in again: this key is not recognised or was switched off.');
      const owner = me.role === 'owner';
      if (method === 'GET' && path === '/api/me') return json({ me });
      // the Claude connector: is it connected, and disconnect it (the owner, from the dev side; never through the connector itself)
      if (path === '/api/connector' || path.startsWith('/api/connector/')) {
        if (!owner || INTERNAL.get(request)) return fail(403, 'Only the owner can see or end Claude\'s connection');
        if (method === 'GET') return json({ connections: this.connections() });
        const g = /^\/api\/connector\/(g_[A-Za-z0-9_-]{16})$/.exec(path);
        if (method === 'DELETE') { if (g) this.sql.exec('DELETE FROM oauth_tokens WHERE grant_id = ?', g[1]); else this.sql.exec('DELETE FROM oauth_tokens'); this.log(me.id, 'settings', 'Disconnected Claude'); return json({ connections: this.connections() }); }
        return fail(405, 'Not that');
      }
      const staffAcc = await this.staffAccountApi(me, owner, request, url, path, method);
      if (staffAcc) return staffAcc;
      const stock = await this.stockApi(me, owner, request, url, path, method);
      if (stock) return stock;
      const storeStaff = await this.storeStaffApi(me, owner, request, url, path, method);
      if (storeStaff) return storeStaff;
      const siteStaff = await this.siteStaffApi(me, owner, request, url, path, method);
      if (siteStaff) return siteStaff;

      if (method === 'GET' && path === '/api/cards') {
        return json({ cards: this.rows("SELECT * FROM cards WHERE state = '' AND alias_of IS NULL ORDER BY created_at DESC").map(c => this.cardOut(c)) });   // stock tags are under /api/stock; extra tags for a page are listed on that page
      }
      if (method === 'POST' && path === '/api/cards') {
        body = await readJson();
        const type = String((body && body.type) || ''), name = String((body && body.name) || '').trim(), payload = String((body && body.payload) || '');
        if (!(type in TYPE_DIGIT)) return fail(400, 'Unknown card type');
        if (!name || name.length > MAX_NAME) return fail(400, 'Enter a name (up to 120 letters)');
        if (!payload || payload.length > MAX_PAYLOAD) return fail(400, 'Card details are empty or too long');
        const digit = TYPE_DIGIT[type], now = Date.now();
        // Atomic: the whole object runs one request at a time, so two phones never get the same number.
        const n = ((this.row('SELECT n FROM counters WHERE digit = ?', digit) || {}).n || 0) + 1;
        this.sql.exec('INSERT INTO counters (digit, n) VALUES (?, ?) ON CONFLICT(digit) DO UPDATE SET n = excluded.n', digit, n);
        let code;
        do { code = randomCode(10); } while (this.row('SELECT code FROM cards WHERE code = ? UNION SELECT code FROM gone WHERE code = ?', code, code));
        const num = digit + '-' + String(n).padStart(4, '0');
        this.sql.exec('INSERT INTO cards (code, num, type, name, payload, created_at, created_by, updated_at, updated_by, plus_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', code, num, type, name, payload, now, me.id, now, me.id, now);   // a new tag: Profile Plus included
        this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', code, now, me.id, 'create');
        this.log(me.id, 'card', 'Saved card ' + num + ' for ' + name, code);
        return json({ card: this.cardOut(this.row('SELECT * FROM cards WHERE code = ?', code)) }, 201);
      }
      m = /^\/api\/cards\/([A-Z0-9]{10})\/sound$/.exec(path);
      if (m && method === 'POST') {
        if (!owner) return fail(403, 'Only the owner can turn a tag\'s sound off or on');
        const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
        if (!c) return fail(404, 'No card with that code');
        body = await readJson(); const on = !!(body && body.on), now = Date.now();
        this.sql.exec('UPDATE cards SET sound_off = ? WHERE code = ?', on ? null : now, c.code);
        this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', c.code, now, me.id, on ? 'soundon' : 'soundoff');
        this.log(me.id, 'card', (on ? 'Turned the sound back on for ' : 'Turned off the sound on ') + c.num + ' (' + c.name + ')', c.code);
        return json({ card: this.cardOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      m = /^\/api\/cards\/([A-Z0-9]{10})(\/(off|on))?$/.exec(path);
      if (m) {
        const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
        if (!c) return fail(404, 'No card with that code');
        if (method === 'PUT' && !m[2]) {
          body = await readJson();
          const name = String((body && body.name) || '').trim(), payload = String((body && body.payload) || '');
          if (!name || name.length > MAX_NAME) return fail(400, 'Enter a name (up to 120 letters)');
          if (!payload || payload.length > MAX_PAYLOAD) return fail(400, 'Card details are empty or too long');
          if (name === c.name && payload === c.payload) return json({ card: this.cardOut(c), same: true });
          const now = Date.now();
          this.sql.exec('UPDATE cards SET name = ?, payload = ?, updated_at = ?, updated_by = ? WHERE code = ?', name, payload, now, me.id, c.code);
          this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', c.code, now, me.id, 'edit');
          this.log(me.id, 'card', 'Changed card ' + c.num + ' (' + name + ')', c.code);
          return json({ card: this.cardOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
        }
        // deleted for good: out of every account, its taps gone, and its page says it no longer works
        if (method === 'DELETE' && !m[2]) {
          if (!owner) return fail(403, 'Only the owner can delete cards');
          const now = Date.now();
          this.sql.exec('INSERT INTO gone (code, num, name, at, by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING', c.code, c.num, c.name, now, me.id);
          for (const t of ['owners', 'taps', 'taplog', 'changes', 'tokens', 'saves']) this.sql.exec('DELETE FROM ' + t + ' WHERE code = ?', c.code);
          this.sql.exec('UPDATE requests SET card_code = NULL WHERE card_code = ?', c.code);
          this.sql.exec('UPDATE sales SET card_code = NULL WHERE card_code = ?', c.code);
          this.sql.exec("UPDATE cards SET alias_of = NULL, state = 'claimed', payload = '', setup_at = NULL WHERE alias_of = ?", c.code);   // other tags that opened this page go back to blank for their owner to set up
          this.sql.exec('DELETE FROM cards WHERE code = ?', c.code);
          this.log(me.id, 'card', 'Deleted card ' + c.num + ' (' + c.name + ') for good');
          return json({ deleted: c.code });
        }
        if (method === 'POST' && m[3]) {
          if (!owner) return fail(403, 'Only the owner can switch cards off or on');
          const now = Date.now();
          this.sql.exec('UPDATE cards SET off_at = ? WHERE code = ?', m[3] === 'off' ? now : null, c.code);
          this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', c.code, now, me.id, m[3]);
          this.log(me.id, 'card', (m[3] === 'off' ? 'Switched off card ' : 'Switched on card ') + c.num + ' (' + c.name + ')', c.code);
          return json({ card: this.cardOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
        }
      }

      if (method === 'GET' && path === '/api/requests') {
        return json({ requests: this.rows('SELECT * FROM requests ORDER BY id DESC LIMIT 500').map(r => this.requestOut(r)) });
      }
      if (method === 'POST' && path === '/api/covers/ordered') {
        body = await readJson();
        const ids = Array.isArray(body && body.ids) ? [...new Set(body.ids.map(Number).filter(Number.isInteger))] : [];
        const total = Number(body && body.total);
        if (!ids.length || ids.length > 100) return fail(400, 'Pick the stickers you ordered');
        if (!(Number.isInteger(total) && total >= 0 && total <= 10000000)) return fail(400, 'Enter what the order cost in total, like 8.50');
        const rows = ids.map(id => this.row('SELECT * FROM requests WHERE id = ? AND cover IS NOT NULL', id));
        if (rows.some(x => !x)) return fail(404, 'One of those orders has no sticker');
        const covers = rows.reduce((n, r) => n + (r.qty || 1) * (CARDS_PER[r.item] || 1), 0), now = Date.now();
        let left = total, n = 0;
        for (const r of rows) {   // the total is shared by how many covers each order needed
          const c = (r.qty || 1) * (CARDS_PER[r.item] || 1), part = ++n === rows.length ? left : Math.round(total * c / covers);
          left -= part;
          this.sql.exec("UPDATE requests SET cover_status = 'ordered', cover_cost = ?, cover_at = ? WHERE id = ?", part, now, r.id);
        }
        this.log(me.id, 'cover', 'Ordered ' + covers + (covers === 1 ? ' sticker' : ' stickers') + ' for ' + dollars(total) + ': ' + rows.map(r => 'R-' + String(r.id).padStart(4, '0')).join(', '));
        return json({ requests: rows.map(r => this.requestOut(this.row('SELECT * FROM requests WHERE id = ?', r.id))) });
      }
      m = /^\/api\/requests\/(\d+)\/cover$/.exec(path);
      if (method === 'POST' && m) {
        body = await readJson();
        const r = this.row('SELECT * FROM requests WHERE id = ?', +m[1]);
        if (!r || !r.cover) return fail(404, 'That order has no sticker');
        const status = String((body && body.status) || ''), cost = body && body.cost != null ? Number(body.cost) : null;
        if (!COVER_STATUS.includes(status)) return fail(400, 'Unknown sticker status');
        if (cost != null && !(Number.isInteger(cost) && cost >= 0 && cost <= 10000000)) return fail(400, 'Enter what the sticker cost, like 3');
        const wanted = body && body.cover ? String(body.cover) : r.cover;
        const swap = coverFor(r.type, r.item, r.type === 'u' ? funFields(r.payload).on : '', wanted, !!r.free && wanted === 'founder');
        if (wanted !== r.cover && swap !== wanted) return fail(400, 'That sticker isn\'t one of this card\'s stickers');
        this.sql.exec('UPDATE requests SET cover = ?, cover_status = ?, cover_cost = ?, cover_at = ? WHERE id = ?', swap, status, cost != null ? cost : status ? r.cover_cost : null, status ? Date.now() : null, r.id);
        const ref = 'R-' + String(r.id).padStart(4, '0');
        if (wanted !== r.cover) this.log(me.id, 'cover', 'Changed the sticker for ' + ref + ' to ' + COVER_NAMES[swap]);
        if (status !== (r.cover_status || '')) this.log(me.id, 'cover', ({ '': 'Sticker for ' + ref + ' back to not ordered', ordered: 'Ordered the sticker for ' + ref + (cost != null ? ' (' + dollars(cost) + ')' : ''), arrived: 'Sticker for ' + ref + ' arrived', on: 'Put the sticker on for ' + ref })[status], 'R' + r.id);
        return json({ request: this.requestOut(this.row('SELECT * FROM requests WHERE id = ?', r.id)) });
      }
      m = /^\/api\/requests\/(\d+)$/.exec(path);
      if (method === 'POST' && m) {
        body = await readJson();
        const r = this.row('SELECT * FROM requests WHERE id = ?', +m[1]);
        if (!r) return fail(404, 'No such request');
        const status = String((body && body.status) || '');
        if (!['new', 'doing', 'done', 'dismissed'].includes(status)) return fail(400, 'Unknown status');
        const code = /^[A-Z0-9]{10}$/.test(String((body && body.cardCode) || '')) ? body.cardCode : r.card_code;
        this.sql.exec('UPDATE requests SET status = ?, status_at = ?, status_by = ?, card_code = ? WHERE id = ?', status, Date.now(), me.id, code || null, r.id);
        if (status === 'dismissed' && r.status !== 'dismissed') this.releaseCode(r);   // a discount code on it goes back
        if (r.credit && status === 'dismissed' && r.status !== 'dismissed') {
          this.sql.exec('UPDATE credits SET used_at = NULL, request_id = NULL WHERE id = ? AND request_id = ?', r.credit, r.id);
          this.sql.exec('UPDATE requests SET credit_off = NULL, credit_plus = 0 WHERE id = ?', r.id);
        } else if (r.credit && r.status === 'dismissed' && status !== 'dismissed') {
          const back = this.row('SELECT id, with_plus FROM credits WHERE id = ? AND used_at IS NULL', r.credit);
          if (back) { this.sql.exec('UPDATE credits SET used_at = ?, request_id = ? WHERE id = ?', Date.now(), r.id, back.id); this.sql.exec('UPDATE requests SET credit_off = price, credit_plus = ? WHERE id = ?', back.with_plus && isPlus(r.type, r.payload) ? 1 : 0, r.id); }
          else this.sql.exec('UPDATE requests SET credit = NULL WHERE id = ?', r.id);
        }
        if (code && r.customer && r.item !== 'change' && this.row('SELECT code FROM cards WHERE code = ?', code)) this.linkCard(code, r.customer, r.for_whom === 'gift' ? 'gift' : 'owner');
        if (code && r.item !== 'change' && r.item !== 'plus') this.saleGetsCard(r.id, code);   // paid before it was made (online, or confirmed): that sale now has its tag
        if (code && !['change', 'plus'].includes(r.item)) this.sql.exec('UPDATE cards SET plus_at = COALESCE(plus_at, ?) WHERE code = ?', Date.now(), code);   // every style is included
        if (status === 'done' && r.status !== 'done' && !['change', 'plus'].includes(r.item)) this.notifyCustomer(r.customer, 'Your ' + (r.item ? this.productName(r.item).replace(/^The /, '') : 'tag') + ' is made', (r.ship_to ? 'It\'s made and tested. We\'ll let you know when it ships.' : 'It\'s made and tested. We\'ll be in touch to get it to you.'), '/account/');
        if (status !== r.status) this.log(me.id, 'request', { new: 'Reopened', doing: 'Started', done: 'Finished', dismissed: 'Dismissed' }[status] + ' request R-' + String(r.id).padStart(4, '0') + ' (' + r.name + ')', 'R' + r.id);
        return json({ request: this.requestOut(this.row('SELECT * FROM requests WHERE id = ?', r.id)) });
      }

      // ---- products, prices and the split (everyone signed in can read them; only the owner changes them)
      if (path === '/api/settings') {
        if (method === 'GET') return json(this.settings());
        if (method === 'PUT') {
          if (!owner) return fail(403, 'Only the owner can change prices and the split');
          body = await readJson();
          const share = Number(body && body.share);
          if (!(share >= 0 && share <= 100 && Number.isInteger(share))) return fail(400, 'The split must be a whole number from 0 to 100');
          const products = Array.isArray(body.products) ? body.products : [];
          if (!products.length || products.length > 60 || !products.every(x => x && /^[a-z0-9-]{1,30}$/.test(x.id) && String(x.name || '').trim() && Number.isInteger(x.price) && x.price >= 0 && x.price <= 10000000)) return fail(400, 'Each product needs a name and a price');
          if (new Set(products.map(x => x.id)).size !== products.length) return fail(400, 'Two products have the same id');
          if (!products.some(x => !x.hidden)) return fail(400, 'Keep at least one product for sale');
          const before = this.settings().products;
          const clean = products.map(x => {
            const keep = before.find(b => b.id === x.id) || {}, o = Object.assign({ id: x.id, name: String(x.name).trim().slice(0, 60), price: x.price }, x.hidden ? { hidden: true } : {});
            if (Number.isInteger(keep.sale) && keep.sale < x.price) Object.assign(o, { sale: keep.sale }, keep.until ? { until: keep.until } : {}, keep.note ? { note: keep.note } : {});
            if (keep.out) o.out = true;   // sold out stays as it was; it's switched on the product's own page
            return o;
          });
          this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'share', JSON.stringify(share));
          this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'products', JSON.stringify(clean));
          if (body.fun && typeof body.fun === 'object') {
            const rick = String(body.fun.rick || '').trim(), list = Array.isArray(body.fun.random) ? body.fun.random.map(x => String(x || '').trim()).filter(Boolean) : [];
            if (rick && !safeUrl(rick)) return fail(400, 'The Rickroll link doesn\'t look like a web link');
            if (list.length > 50) return fail(400, 'Keep the random prank list to 50 links or fewer');
            const bad = list.find(x => !safeUrl(x)); if (bad) return fail(400, 'This prank link doesn\'t look like a web link: ' + bad.slice(0, 80));
            this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'fun', JSON.stringify({ rick: rick ? safeUrl(rick) : '', random: list.map(safeUrl) }));
          }
          if (body.lowStock !== undefined) {   // warn on Today when a kind of stock tag is down to this many
            const low = Number(body.lowStock);
            if (!(Number.isInteger(low) && low >= 0 && low <= 100)) return fail(400, 'The low stock number must be a whole number from 0 to 100');
            this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'lowStock', JSON.stringify(low));
          }
          if (body.coverSite !== undefined) {
            const site = String(body.coverSite || '').trim();
            if (site && !safeUrl(site)) return fail(400, 'The sticker shop link doesn\'t look like a web link');
            this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'coverSite', JSON.stringify(site ? safeUrl(site) : DEFAULT_COVER_SITE));
          }
          this.log(me.id, 'settings', 'Changed prices and the split (you get ' + share + '% of team sales)');
          return json(this.settings());
        }
      }

      // ---- one product's full price, changed from the page it's shown on (owner only)
      if (method === 'PUT' && (m = /^\/api\/products\/([a-z0-9-]{1,30})$/.exec(path))) {
        if (!owner) return fail(403, 'Only the owner can change prices');
        body = await readJson();
        const price = Number(body && body.price);
        if (!(Number.isInteger(price) && price >= 0 && price <= 10000000)) return fail(400, 'Enter the price, like 25 or 24.50');
        const saved = this.settings().products.map(({ now, onSale: _, ...p }) => p), p = saved.find(x => x.id === m[1]);
        if (!p) return fail(404, 'No product with that id');
        const was = p.price; p.price = price;
        if (Number.isInteger(p.sale) && p.sale >= price) { delete p.sale; delete p.until; delete p.note; }   // a sale above the new price would be no sale
        this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'products', JSON.stringify(saved));
        this.log(me.id, 'settings', p.name + ': ' + dollars(was) + ' → ' + dollars(price));
        return json(this.settings());
      }

      // ---- deals: put a product or plan on sale for a while (owner only), or end the sale
      if (method === 'PUT' && (m = /^\/api\/deals\/([a-z0-9-]{1,30})$/.exec(path))) {
        if (!owner) return fail(403, 'Only the owner can put things on sale');
        body = await readJson();
        if (!body) return fail(400, 'Something went wrong');
        const saved = this.settings().products.map(({ now, onSale: _, ...p }) => p), p = saved.find(x => x.id === m[1]);
        if (!p) return fail(404, 'No product with that id');
        const was = onSale(p) ? p.sale : null;
        delete p.sale; delete p.until; delete p.note;
        if (body.sale != null) {
          const sale = Number(body.sale), until = body.until == null ? null : Number(body.until), note = String(body.note || '').trim().replace(/\s+/g, ' ').slice(0, 40);
          if (!(Number.isInteger(sale) && sale >= 0 && sale < p.price)) return fail(400, 'The sale price has to be lower than ' + dollars(p.price));
          if (until != null && !(Number.isInteger(until) && until > Date.now() && until < Date.now() + 366 * 86400000)) return fail(400, 'Pick an end date in the next year, or no end date');
          Object.assign(p, { sale }, until ? { until } : {}, note ? { note } : {});
          this.log(me.id, 'deal', p.name + ' on sale: ' + dollars(sale) + ' (was ' + dollars(p.price) + ')' + (until ? ' until ' + new Date(until).toISOString().slice(0, 10) : ''));
        } else if (was != null) this.log(me.id, 'deal', 'Ended the sale on ' + p.name);
        this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'products', JSON.stringify(saved));
        return json(this.settings());
      }

      // ---- sales: every card or item sold, who sold it, what it cost and whether it is paid
      if (method === 'GET' && path === '/api/sales') {
        const list = owner ? this.rows('SELECT * FROM sales ORDER BY id DESC LIMIT 2000') : this.rows('SELECT * FROM sales WHERE seller = ? ORDER BY id DESC LIMIT 2000', me.id);
        return json({ sales: list.map(x => this.saleOut(x)) });
      }
      const saleFields = (b, old) => {
        const st = this.settings(), str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
        const product = b.product !== undefined ? str(b.product, 30) : old.product;
        if (!st.products.some(x => x.id === product && !x.hidden) && !(old && old.product === product)) return 'Choose a product';
        const qty = b.qty !== undefined ? Number(b.qty) : old.qty, price = b.price !== undefined ? Number(b.price) : old.price;
        if (!(Number.isInteger(qty) && qty >= 1 && qty <= 999)) return 'Enter how many, from 1 to 999';
        if (!(Number.isInteger(price) && price >= 0 && price <= 10000000)) return 'Enter the price';
        const methodIn = b.method !== undefined ? str(b.method, 10) : old.method;
        if (!METHODS.includes(methodIn)) return 'Unknown payment method';
        const status = b.status !== undefined ? str(b.status, 10) : old.status;
        if (!SALE_STATUS.includes(status)) return 'Unknown status';
        const customer = b.customer !== undefined ? str(b.customer, 120) : old.customer;
        if (!customer) return 'Enter the customer\'s name';
        return { product, qty, price, method: methodIn, status, customer, paid: b.paid !== undefined ? !!b.paid : !!old.paid, note: b.note !== undefined ? str(b.note, 1000) : old.note };
      };
      if (method === 'POST' && path === '/api/sales') {
        body = await readJson();
        if (!body) return fail(400, 'Something went wrong');
        const clientId = /^[A-Za-z0-9-]{8,40}$/.test(String(body.clientId || '')) ? String(body.clientId) : null;
        const again = clientId && this.row('SELECT * FROM sales WHERE client_id = ?', clientId);
        if (again) return json({ sale: this.saleOut(again), again: true });   // the same sale sent again (the first answer was lost on the way back)
        const card = body.cardCode ? this.row('SELECT code, num FROM cards WHERE code = ?', String(body.cardCode)) : null;
        if (body.cardCode && !card) return fail(404, 'No card with that code');
        const f = saleFields(body, { product: '', qty: 1, price: 0, method: '', status: card ? 'made' : 'todo', customer: '', paid: false, note: '' });
        if (typeof f === 'string') return fail(400, f);
        const now = Date.now();
        let num = card && card.num;
        if (!num) { const n = ((this.row('SELECT n FROM counters WHERE digit = 9') || {}).n || 0) + 1; this.sql.exec('INSERT INTO counters (digit, n) VALUES (9, ?) ON CONFLICT(digit) DO UPDATE SET n = excluded.n', n); num = '9-' + String(n).padStart(4, '0'); }
        const share = owner ? 100 : this.settings().share;
        const reqId = Number.isInteger(body.requestId) && this.row('SELECT id FROM requests WHERE id = ?', body.requestId) ? body.requestId : null;
        // The order already has a sale (paid online, or a payment confirmed before it was made): this is the same sale, not a second one.
        const had = reqId && this.row('SELECT * FROM sales WHERE request_id = ? ORDER BY id DESC', reqId);
        if (had && (!had.card_code || (card && had.card_code === card.code))) {
          if (card) this.saleGetsCard(reqId, card.code);
          if (f.paid && !had.paid) this.sql.exec('UPDATE sales SET paid = 1, paid_at = ?, method = ?, price = CASE WHEN price > 0 THEN price ELSE ? END, updated_at = ? WHERE id = ?', now, f.method, f.price, now, had.id);
          const y = this.row('SELECT * FROM sales WHERE id = ?', had.id);
          if (y.paid && !had.paid) { this.later(this.sendReceipt(y.id)); this.rewardReferral(reqId); }
          return json({ sale: this.saleOut(y), linked: true });
        }
        this.sql.exec('INSERT INTO sales (num, card_code, product, qty, price, customer, paid, paid_at, method, status, note, seller, share, request_id, replacements, created_at, made_at, updated_at, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          num, card ? card.code : null, f.product, f.qty, f.price, f.customer, f.paid ? 1 : 0, f.paid ? now : null, f.method, f.status, f.note, me.id, share, reqId, '[]', now, f.status === 'todo' ? null : now, now, clientId);
        const x = this.row('SELECT * FROM sales WHERE id = last_insert_rowid()');
        if (x.paid) { this.later(this.sendReceipt(x.id)); if (x.request_id) this.rewardReferral(x.request_id); }
        this.log(me.id, 'sale', 'Sold ' + (f.qty > 1 ? f.qty + ' × ' : '') + this.productName(f.product) + ' to ' + f.customer + ' for $' + (f.price / 100).toFixed(2) + (f.paid ? ' (paid' + (f.method ? ', ' + { cash: 'cash', cashapp: 'Cash App', other: 'other' }[f.method] : '') + ')' : ' (not paid yet)'), 'S' + x.id);
        return json({ sale: this.saleOut(x) }, 201);
      }
      m = /^\/api\/sales\/(\d+)(\/replacement)?$/.exec(path);
      if (m) {
        const x = this.row('SELECT * FROM sales WHERE id = ?', +m[1]);
        if (!x || (!owner && x.seller !== me.id)) return fail(404, 'No such order');
        const now = Date.now();
        if (method === 'PUT' && !m[2]) {
          body = await readJson();
          const f = saleFields(body || {}, x);
          if (typeof f === 'string') return fail(400, f);
          const paidAt = f.paid ? (x.paid ? x.paid_at : now) : null, madeAt = f.status === 'todo' ? null : (x.made_at || now);
          this.sql.exec('UPDATE sales SET product = ?, qty = ?, price = ?, customer = ?, paid = ?, paid_at = ?, method = ?, status = ?, note = ?, made_at = ?, updated_at = ? WHERE id = ?', f.product, f.qty, f.price, f.customer, f.paid ? 1 : 0, paidAt, f.method, f.status, f.note, madeAt, now, x.id);
          this.sql.exec('UPDATE sales SET tax = CASE WHEN price = 0 THEN 0 ELSE MIN(COALESCE(tax, 0), price) END WHERE id = ?', +m[1]);   // given away, or the price changed: the tax part never more than the price
          if (f.status === 'done' && x.status !== 'done') this.sql.exec("UPDATE sales SET delivered_at = COALESCE(delivered_at, ?), delivered_how = COALESCE(delivered_how, 'marked') WHERE id = ?", now, x.id);
          if (f.status !== 'done' && x.status === 'done') this.sql.exec('UPDATE sales SET delivered_at = NULL, delivered_how = NULL WHERE id = ?', x.id);
          if (f.paid && !x.paid) { this.log(me.id, 'sale', 'Order ' + x.num + ' (' + f.customer + ') marked paid', 'S' + x.id); this.later(this.sendReceipt(x.id)); if (x.request_id) this.rewardReferral(x.request_id); }
          else if (f.status !== x.status) this.log(me.id, 'sale', 'Order ' + x.num + ' (' + f.customer + ') is now ' + { todo: 'to make', made: 'made', done: 'delivered' }[f.status], 'S' + x.id);
          else this.log(me.id, 'sale', 'Updated order ' + x.num + ' (' + f.customer + ')', 'S' + x.id);
          return json({ sale: this.saleOut(this.row('SELECT * FROM sales WHERE id = ?', x.id)) });
        }
        if (method === 'POST' && m[2]) {
          const free = !!x.made_at && now - x.made_at <= 365 * 86400000;
          const reps = JSON.parse(x.replacements || '[]').concat({ at: now, by: me.name, free });
          this.sql.exec('UPDATE sales SET replacements = ?, updated_at = ? WHERE id = ?', JSON.stringify(reps), now, x.id);
          this.log(me.id, 'sale', 'Replacement for order ' + x.num + ' (' + x.customer + ')' + (free ? ', free' : ', past the year'), 'S' + x.id);
          return json({ sale: this.saleOut(this.row('SELECT * FROM sales WHERE id = ?', x.id)) });
        }
      }

      // ---- money: each person's sales, the split, and what has been paid over
      if (method === 'GET' && path === '/api/money') {
        const mine = this.ledger(this.row('SELECT * FROM people WHERE id = ?', me.id));
        const pay = list => list.map(x => ({ id: x.id, amount: x.amount, note: x.note, at: x.created_at, person: this.personName(x.person), by: this.personName(x.created_by) }));
        const ownerName = (this.row("SELECT name FROM people WHERE role = 'owner'") || {}).name || '';
        if (!owner) return json({ me: mine, ownerName, share: this.settings().share, payments: pay(this.rows('SELECT * FROM payments WHERE person = ? ORDER BY id DESC', me.id)) });
        const team = this.rows("SELECT * FROM people WHERE role = 'staff' ORDER BY id").map(p => this.ledger(p));
        return json({ me: mine, ownerName, team, share: this.settings().share, payments: pay(this.rows('SELECT * FROM payments ORDER BY id DESC LIMIT 500')),
          totals: { yours: mine.collected + team.reduce((n, p) => n + p.yours, 0), owed: team.reduce((n, p) => n + Math.max(0, p.owes), 0), teamKept: team.reduce((n, p) => n + p.theirs, 0) } });
      }
      if (method === 'POST' && path === '/api/payments') {
        if (!owner) return fail(403, 'Only the owner records payments');
        body = await readJson();
        const p = this.row('SELECT * FROM people WHERE id = ?', Number(body && body.person));
        const amount = Number(body && body.amount);
        if (!p || p.role === 'owner') return fail(400, 'Choose who paid you');
        if (!(Number.isInteger(amount) && amount > 0 && amount <= 10000000)) return fail(400, 'Enter how much they paid');
        this.sql.exec('INSERT INTO payments (person, amount, note, created_at, created_by) VALUES (?, ?, ?, ?, ?)', p.id, amount, String(body.note || '').trim().slice(0, 200), Date.now(), me.id);
        this.log(me.id, 'money', p.name + ' paid you $' + (amount / 100).toFixed(2));
        return json({ ledger: this.ledger(p) }, 201);
      }
      if (method === 'GET' && path === '/api/activity') {
        const list = owner ? this.rows('SELECT * FROM activity ORDER BY id DESC LIMIT 300') : this.rows('SELECT * FROM activity WHERE by = ? ORDER BY id DESC LIMIT 300', me.id);
        return json({ activity: list.map(a => ({ id: a.id, at: a.at, by: this.personName(a.by), kind: a.kind, text: a.text, ref: a.ref || '' })) });
      }

      if (method === 'POST' && path === '/api/photos') {
        const mime = (request.headers.get('content-type') || '').split(';')[0].trim();
        if (!PHOTO_TYPES[mime]) return fail(415, 'Photos must be JPEG, PNG or WebP');
        const data = await request.arrayBuffer();
        if (!data.byteLength || data.byteLength > MAX_PHOTO) return fail(413, 'That photo is too large');
        if (!photoKind(data)) return fail(415, 'That file isn\'t a JPEG, PNG or WebP photo');
        let id;
        do { id = randomCode(12); } while (this.row('SELECT id FROM photos WHERE id = ?', id));
        this.sql.exec('INSERT INTO photos (id, mime, data, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)', id, photoKind(data), data, data.byteLength, Date.now(), me.id);
        return json({ id, url: url.origin + '/p/' + id }, 201);
      }

      // ---- the owner's team: everyone signs in with their own key, which the owner can switch off
      if (path === '/api/people' || path.startsWith('/api/people/')) {
        if (!owner) return fail(403, 'Only the owner can manage the team');
        const list = () => this.rows('SELECT id, name, role, created_at AS createdAt, off_at AS offAt, seen_at AS seenAt FROM people ORDER BY id');
        if (method === 'GET' && path === '/api/people') return json({ people: list() });
        if (method === 'POST' && path === '/api/people') {
          body = await readJson();
          const name = String((body && body.name) || '').trim().slice(0, 60);
          if (!name) return fail(400, 'Enter their name');
          const key = newKey();
          this.sql.exec('INSERT INTO people (name, role, key_hash, created_at, created_by) VALUES (?, ?, ?, ?, ?)', name, 'staff', await sha256(key), Date.now(), me.id);
          const person = this.row('SELECT id, name, role FROM people WHERE id = last_insert_rowid()');
          this.log(me.id, 'team', 'Added ' + name + ' to the team');
          return json({ key, person, people: list() }, 201);
        }
        m = /^\/api\/people\/(\d+)\/(off|on|newkey)$/.exec(path);
        if (method === 'POST' && m) {
          const p = this.row('SELECT id, name, role FROM people WHERE id = ?', +m[1]);
          if (!p) return fail(404, 'No such person');
          if (p.role === 'owner' && m[2] === 'off') return fail(400, 'The owner key cannot be switched off');
          if (m[2] === 'newkey') {
            const key = newKey();
            this.sql.exec('UPDATE people SET key_hash = ?, off_at = NULL WHERE id = ?', await sha256(key), p.id);
            this.log(me.id, 'team', 'Gave ' + p.name + ' a new sign-in key');
            return json({ key, person: p, people: list() });
          }
          this.sql.exec('UPDATE people SET off_at = ? WHERE id = ?', m[2] === 'off' ? Date.now() : null, p.id);
          this.log(me.id, 'team', (m[2] === 'off' ? 'Switched off ' : 'Switched on ') + p.name);
          return json({ people: list() });
        }
      }

      // ---- the owner can download everything, as a backup that doesn't depend on Cloudflare
      if (method === 'GET' && path === '/api/export') {
        if (!owner) return fail(403, 'Only the owner can export');
        return json({
          exportedAt: Date.now(),
          cards: this.rows('SELECT * FROM cards ORDER BY created_at'),
          changes: this.rows('SELECT * FROM changes ORDER BY id'),
          people: this.rows('SELECT id, name, role, created_at, off_at FROM people ORDER BY id'),
          photos: this.rows('SELECT id, mime, size, created_at FROM photos ORDER BY created_at'),
          requests: this.rows('SELECT * FROM requests ORDER BY id').map(({ claim, sender, ...r }) => r),   // without the one-time claim codes
          sales: this.rows('SELECT * FROM sales ORDER BY id'), payments: this.rows('SELECT * FROM payments ORDER BY id'), activity: this.rows('SELECT * FROM activity ORDER BY id'), settings: this.settings(),
          customers: this.rows('SELECT id, email, name, phone, email_alerts, verified_at, created_at FROM customers ORDER BY id'), owners: this.rows('SELECT * FROM owners'), plans: this.rows('SELECT * FROM plans ORDER BY id'),
          freeCards: this.rows('SELECT * FROM credits ORDER BY id'), deletedCards: this.rows('SELECT * FROM gone ORDER BY at'), taps: this.rows('SELECT * FROM taps ORDER BY code, day'),
        });
      }
      return fail(404, 'Unknown request');
    } catch (err) {
      return fail(500, 'Server error: ' + (err && err.message || err));
    }
  }
}
Object.assign(Store.prototype, accountMixin);
Object.assign(Store.prototype, mcpMixin);
Object.assign(Store.prototype, siteMixin({ safeUrl, randomCode, isPlus, coverFor, bulkOffFor, TYPE_DIGIT, MAX_PAYLOAD, MAX_NAME }));
Object.assign(Store.prototype, storeMixin({ randomCode, NOT_FREE, bulkOffFor }));
Object.assign(Store.prototype, cartMixin({ TYPE_DIGIT, MAX_PAYLOAD, MAX_NAME }));
Object.assign(Store.prototype, stockMixin({ isPlus, TYPE_DIGIT, randomCode, livePrice, MAX_PAYLOAD, MAX_NAME, MAX_PHOTO, PHOTO_TYPES, NOT_FREE, dollars, photoKind }));
