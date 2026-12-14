// The online store. It stays switched off until the owner turns it on in the dev side's Settings (and only works with
// card payments connected). While it's off, ordering works exactly as before. While it's on:
//   - an order on the website is paid by card at checkout, and only reaches us once it's paid (shipped or picked up);
//   - Florida sales tax (6.5% in Volusia County) is added when its own switch is on: on pickups and on orders shipped to FL;
//   - stock comes from Tagsmith by itself: every spare written there is one in stock, an order waiting to be made
//     holds one, and a spare written over for an order (or sold in person) is gone. At none left, it shows sold out;
//   - paying cash or Cash App means a local order: the customer asks, we approve, they get a private link to build their
//     card, and we bring it to the spot they gave and they pay when they get it;
//   - team orders pay up front too.
const J = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const F = (status, error, extra) => J(Object.assign({ error }, extra || {}), status);
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-max-age': '86400' };
const JC = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });   // Tagsmith calls these too
const FC = (status, error) => JC({ error }, status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
const ref = id => 'R-' + String(id).padStart(4, '0');

import { PAY_CARD, PAY_CASH } from './site.js';
// "How do I pay?" while the store is on (it goes back to the usual answer when it's off, unless it was edited)
const PAY_STORE = 'By card when you order: Apple Pay, Google Pay and Cash App Pay work there too. To pay cash or Cash App instead, ask for a local order on the shop page: once we say yes, you build your card, we bring it to you, and you pay when you get it.';
export const TAX_BP = 650;                     // Florida sales tax in Volusia County: 6% state, 0.5% county
const HOLD_MS = 35 * 60000;                    // a checkout holds its stock this long (Stripe's checkout page lasts 31 minutes)
const PER = { counterset: 5 };                 // a Counter Set is five Cards
const POOL = { counterset: 'card' };           // ...made from Card spares
const BARE_POOLS = ['card', 'lifeline'];       // card-shaped: the buyer picks the sticker, so only spares with no sticker yet count
// Three for a set price. Any number gets a real total: every full three at the deal, the rest at the usual price.
export const THREE = { iffound: 3000, sticker: 2500, stand: 5000 };
export function lineTotal(item, qty, unit) {
  qty = qty || 1;
  const three = THREE[item];
  if (!three || qty < 3) return unit * qty;
  return Math.floor(qty / 3) * Math.min(three, unit * 3) + (qty % 3) * unit;
}

export function storeMixin(h) {
  const { randomCode, NOT_FREE } = h;
  return {
    initStore() {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS checkouts (id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, total INTEGER NOT NULL, tax INTEGER NOT NULL DEFAULT 0,
        units TEXT NOT NULL DEFAULT '{}', credit INTEGER, team INTEGER, session TEXT, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, done_at INTEGER, request_id INTEGER)`);
      this.sql.exec(`CREATE TABLE IF NOT EXISTS local_asks (id INTEGER PRIMARY KEY, token TEXT, status TEXT NOT NULL DEFAULT 'new', name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        item TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, spot TEXT NOT NULL, when_text TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', customer INTEGER, sender TEXT,
        created_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER, request_id INTEGER)`);
      for (const col of ['tax_cents INTEGER', 'local INTEGER', 'store INTEGER']) { try { this.sql.exec('ALTER TABLE requests ADD COLUMN ' + col); } catch (e) { /* already there */ } }
      for (const col of ['refunded_at INTEGER', 'tax INTEGER']) { try { this.sql.exec('ALTER TABLE sales ADD COLUMN ' + col); } catch (e) { /* already there */ } }
      // Every style is included on every tag now (there was a paid "Profile Plus" for some): older tags get them too, and
      // styles someone asked for that way go on their page now, paid for or not. Runs until none are left.
      this.sql.exec('UPDATE cards SET plus_at = COALESCE(plus_at, created_at) WHERE plus_at IS NULL');
      for (const r of this.rows("SELECT * FROM requests WHERE item = 'plus' AND status IN ('new', 'doing') AND card_code IS NOT NULL AND payload <> ''")) {
        const c = this.row('SELECT * FROM cards WHERE code = ?', r.card_code);
        if (c) this.applyChange(r, c, 0); else this.sql.exec("UPDATE requests SET status = 'dismissed' WHERE id = ?", r.id);
      }
      { const saved = this.setting('products', null); if (saved && saved.some(x => x.id === 'plus' && !x.hidden)) this.putSetting('products', saved.map(x => x.id === 'plus' ? Object.assign({}, x, { hidden: true }) : x)); }
    },
    storeSet() { const x = this.setting('store', null) || {}; return { on: !!x.on, tax: !!x.tax }; },
    storeNow() { return this.storeSet().on && this.payOnline(); },
    // Registered with Florida: 6.5% added on top of every sale of a tag here, online, local or in person, and shown
    // separately on the receipt (Florida law has the dealer add the tax to the price, not hide it inside)
    taxOn() { return this.storeSet().tax; },
    taxNow() { return this.taxOn(); },
    taxFor(cents) { return this.taxOn() && cents > 0 ? Math.round(cents * TAX_BP / 10000) : 0; },
    taxable(shipTo) { if (!shipTo) return true; try { return JSON.parse(shipTo).state === 'FL'; } catch (e) { return true; } },   // picked up here, or shipped within Florida

    // ---- stock, as Tagsmith knows it
    stockable(item) { return !!item && !NOT_FREE.has(item) && item !== 'giftcard' && this.settings().products.some(p => p.id === item); },
    poolOf(item) { return POOL[item] || item; },
    perOf(item) { return PER[item] || 1; },
    poolItems(pool) { return this.settings().products.map(p => p.id).filter(id => this.poolOf(id) === pool); },
    spares(pool, any) {
      const items = this.poolItems(pool); if (!items.length) return 0;
      return (this.row("SELECT COUNT(*) AS n FROM cards WHERE state = 'stock' AND written_at IS NOT NULL" + (BARE_POOLS.includes(pool) && !any ? ' AND bare = 1' : '') + ' AND item IN (' + items.map(() => '?').join(',') + ')', ...items) || {}).n || 0;
    },
    // what's spoken for: paid orders and local orders not made yet, approved local asks, and checkouts still open
    held(pool, skipCheckout) {
      const items = this.poolItems(pool); if (!items.length) return 0;
      const q = items.map(() => '?').join(','), units = rows => rows.reduce((n, r) => n + (r.qty || 1) * this.perOf(r.item), 0);
      let n = units(this.rows("SELECT item, qty FROM requests WHERE (store = 1 OR local IS NOT NULL) AND status IN ('new', 'doing') AND item IN (" + q + ')', ...items));
      n += units(this.rows("SELECT item, qty FROM local_asks WHERE status = 'ok' AND decided_at > ? AND item IN (" + q + ')', Date.now() - 3 * 86400000, ...items));   // an approved ask holds for three days
      for (const c of this.rows("SELECT id, units FROM checkouts WHERE status = 'open' AND created_at > ?", Date.now() - HOLD_MS)) {
        if (c.id === skipCheckout) continue;
        try { n += JSON.parse(c.units)[pool] || 0; } catch (e) { }
      }
      return n;
    },
    leftFor(item) { if (!this.stockable(item)) return null; const pool = this.poolOf(item); return Math.max(0, Math.floor((this.spares(pool) - this.held(pool)) / this.perOf(item))); },
    // every product that's stocked from spares: how many spares, how many are spoken for, and how many can still be bought
    stockLevels() {
      return this.settings().products.filter(p => this.stockable(p.id) && !p.hidden).map(p => {
        const pool = this.poolOf(p.id), spares = this.spares(pool), held = this.held(pool);
        return { id: p.id, name: p.name, spares, held, left: Math.max(0, Math.floor((spares - held) / this.perOf(p.id))), from: pool !== p.id ? this.productName(pool) : '', stickered: BARE_POOLS.includes(pool) ? this.spares(pool, true) - spares : 0 };
      });
    },
    // Products as the website shows them: with the store on, sold out whenever no spares are left.
    storeOut(p) { return !!p.out || (this.storeNow() && this.stockable(p.id) && this.leftFor(p.id) < 1); },
    // A spare that was just written made something available again: the people who asked to hear about it are told.
    restocked(item) {
      if (!this.storeNow()) return;
      for (const p of this.settings().products.filter(x => this.poolOf(x.id) === this.poolOf(item) && !x.out && !x.hidden)) {
        if (this.leftFor(p.id) !== 1) continue;   // only the moment it comes back, not every spare after
        const site = this.env.SITE || 'https://etchwelltap.com';
        this.later(this.tellWaiting('stock:' + p.id, p.name + ' is back at Etchwell', 'Hi,\n\nYou asked us to tell you when the ' + p.name + ' was back. It is, and you can order it now:\n' + site + '/shop/#' + p.id + '\n\nEtchwell'));
      }
    },
    // A spare written over in Tagsmith (it became someone's order, or was reused): out of stock for good.
    spareUsed(c, byId, requestId) {
      const now = Date.now();
      this.sql.exec('INSERT INTO gone (code, num, name, at, by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING', c.code, c.num, c.name || '', now, byId || null);
      for (const t of ['owners', 'taps', 'taplog', 'changes', 'tokens', 'saves']) this.sql.exec('DELETE FROM ' + t + ' WHERE code = ?', c.code);
      this.sql.exec('DELETE FROM cards WHERE code = ?', c.code);
      this.log(byId, 'card', 'Used spare ' + c.num + ' (' + this.productName(c.item) + ')' + (requestId ? ' for ' + ref(requestId) : '') + ': written over in Tagsmith', c.code);
    },

    // ---- what an order costs at checkout: the same sum as orderDue, plus Florida tax when it's on
    // A gift card is money, not a discount: tax is worked out on the price before it, and it pays for tax and shipping too.
    storeTotal(d) {
      const gift = d.chk && d.chk.kind === 'gift' ? d.chk : null;
      const r = { price: d.quoted, qty: d.qty, item: d.item, type: d.type, payload: d.payload, bulk_off: d.bulk || 0, credit_off: d.credit ? d.quoted : 0,
        code_off: d.chk && !gift ? d.chk.off : 0, ship_cents: d.shipCents || 0, status: 'new', free: d.founder ? 1 : 0 };
      const due = this.orderDue(r) || 0, ship = due ? Math.min(d.shipCents || 0, due) : 0, goods = due - ship;
      const tax = due && this.taxNow() && this.taxable(d.shipTo) ? Math.round(goods * TAX_BP / 10000) : 0;
      let total = due + tax, giftOff = 0;
      if (gift) { giftOff = Math.min((this.row('SELECT balance FROM codes WHERE code = ?', gift.code) || {}).balance || 0, total); gift.off = giftOff; total -= giftOff; }
      return { goods, ship, tax, gift: giftOff, total };
    },
    async startCheckout(kind, d, t, email, what, extra) {
      const token = randomCode(20), now = Date.now(), site = this.env.SITE || 'https://etchwelltap.com';
      const units = extra && extra.units || (d.item && this.stockable(d.item) ? { [this.poolOf(d.item)]: (d.qty || 1) * this.perOf(d.item) } : {});
      this.sql.exec('INSERT INTO checkouts (token, kind, data, total, tax, units, credit, team, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', token, kind, JSON.stringify(d), t.total, t.tax, JSON.stringify(units), d.credit ? d.credit.id : null, extra && extra.team || null, now);
      const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
      const lines = t.gift ? [['Etchwell: ' + what + ', after your ' + money(t.gift) + ' gift card' + (t.tax ? ' (Florida tax included)' : ''), t.total]]   // paid partly by gift card: what's left, in one line
        : [['Etchwell: ' + what, t.goods], ['Shipping', t.ship], ['Florida sales tax (6.5%)', t.tax]].filter(x => x[1] > 0);
      const p = { mode: 'payment', success_url: site + '/pay/?ck=' + token + '&session={CHECKOUT_SESSION_ID}', cancel_url: site + (kind === 'team' ? '/account/?checkout=cancelled#teams' : '/build/?checkout=cancelled'),
        client_reference_id: 'CK-' + id, 'metadata[checkout]': token, 'payment_intent_data[metadata][checkout]': token, 'payment_intent_data[description]': 'Etchwell: ' + what, expires_at: String(Math.floor(now / 1000) + 31 * 60) };
      lines.forEach((x, i) => Object.assign(p, { ['line_items[' + i + '][quantity]']: '1', ['line_items[' + i + '][price_data][currency]']: 'usd', ['line_items[' + i + '][price_data][unit_amount]']: String(x[1]), ['line_items[' + i + '][price_data][product_data][name]']: x[0] }));
      if (EMAIL.test(email || '')) p.customer_email = email;
      try {
        const s = await this.stripe('POST', '/v1/checkout/sessions', p);
        this.sql.exec('UPDATE checkouts SET session = ? WHERE id = ?', s.id, id);
        return { id: token, url: s.url };
      } catch (e) {
        this.sql.exec('DELETE FROM checkouts WHERE id = ?', id);
        return { error: 'Card payments aren\'t answering right now. Try again in a minute.' };
      }
    },
    // Paid: the order is made for real (or the team's orders sent), with its paid sale and receipt. Safe to run twice.
    completeCheckout(s) {
      const token = (s && s.metadata || {}).checkout, ck = token && this.row('SELECT * FROM checkouts WHERE token = ?', token);
      if (!ck) return null;
      if (ck.status === 'paid' || s.payment_status !== 'paid') return ck;
      const d = JSON.parse(ck.data), amount = s.amount_total || ck.total, cid = 'stripe-' + s.id, now = Date.now();
      if (ck.kind === 'team') {
        const t = this.row('SELECT * FROM teams WHERE id = ?', ck.team);
        if (!t) return null;
        if (t.status !== 'sent') this.sendTeamOrders(t, d.note, { store: true, tax: ck.tax > 0 });
        this.recordTeamPaid(this.row('SELECT * FROM teams WHERE id = ?', t.id), amount, cid, 'online');
        this.sql.exec("UPDATE checkouts SET status = 'paid', done_at = ? WHERE id = ?", now, ck.id);
        return this.row('SELECT * FROM checkouts WHERE id = ?', ck.id);
      }
      if (d.credit && !this.row('SELECT id FROM credits WHERE id = ? AND used_at IS NULL', d.credit.id)) d.credit = null;   // used on another order meanwhile
      d.paid = true; d.tax = ck.tax || 0; d.store = true;
      const { id } = this.placeOrder(d);
      const r = this.row('SELECT * FROM requests WHERE id = ?', id), got = this.paidSale(r, amount, cid, 'Paid by card at checkout', 'online');
      this.sql.exec("UPDATE checkouts SET status = 'paid', done_at = ?, request_id = ? WHERE id = ?", now, id, ck.id);
      this.log(null, 'sale', (r.contact_name || 'A customer') + ' paid ' + ref(id) + ' at checkout: ' + money(amount) + (ck.tax ? ' (' + money(ck.tax) + ' Florida tax)' : ''), 'S' + got.x.id);
      if (got.fresh) { this.later(this.sendReceipt(got.x.id)); this.rewardReferral(id); }
      return this.row('SELECT * FROM checkouts WHERE id = ?', ck.id);
    },
    checkoutOut(ck) {
      const out = { status: ck.status === 'open' && ck.created_at < Date.now() - 24 * 3600000 ? 'expired' : ck.status, kind: ck.kind, total: ck.total, tax: ck.tax };
      if (ck.request_id) Object.assign(out, { ref: ref(ck.request_id), account: !!(this.row('SELECT customer FROM requests WHERE id = ?', ck.request_id) || {}).customer });
      if (ck.team) out.team = this.teamRef(ck.team);
      return out;
    },
    // Team orders, once sent (or once paid when the store is on): each filled-in card is its own order.
    teamTotal(t, slots) {
      const prod = this.settings().products.find(x => x.id === t.item), bulk = Math.min(h.bulkOffFor(t.item, slots.length), prod ? prod.now : 0);
      let goods = 0, tax = 0;
      for (const x of slots) {
        const due = this.orderDue({ price: prod ? prod.now : 0, qty: 1, item: t.item, type: t.type, payload: x.payload, bulk_off: bulk, status: 'new' }) || 0;
        goods += due; if (this.taxNow()) tax += Math.round(due * TAX_BP / 10000);
      }
      return { goods, ship: 0, tax, total: goods + tax };
    },

    // An order called off: dismissed, its code, gift money and free card given back, and its stock freed.
    dismissOrder(r, byId, why) {
      const now = Date.now();
      this.sql.exec("UPDATE requests SET status = 'dismissed', status_at = ?, status_by = ? WHERE id = ?", now, byId || null, r.id);
      if (r.status !== 'dismissed') this.releaseCode(r);
      if (r.credit) { this.sql.exec('UPDATE credits SET used_at = NULL, request_id = NULL WHERE id = ? AND request_id = ?', r.credit, r.id); this.sql.exec('UPDATE requests SET credit_off = NULL, credit_plus = 0 WHERE id = ?', r.id); }
      this.log(byId, 'request', 'Called off ' + ref(r.id) + (why ? ': ' + why : ''), 'R' + r.id);
    },
    // Money paid by card goes back to that card, in full (Stripe sends it; it shows on their statement in 5 to 10 days).
    async refundCard(r) {
      const x = this.row("SELECT * FROM sales WHERE request_id = ? AND paid = 1 AND pay_id LIKE 'stripe-cs_%' ORDER BY id DESC", r.id);
      if (!x) return { none: true };
      if (x.refunded_at) return { amount: 0, already: true };
      if (!x.price) return { amount: 0 };
      try {
        const sid = (/^stripe-(cs_[A-Za-z0-9_]+)/.exec(x.pay_id) || [])[1];   // a team order's share is labelled with the order number after the session
        const s = await this.stripe('GET', '/v1/checkout/sessions/' + sid), pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent && s.payment_intent.id;
        if (!pi) return { error: 'Stripe has no payment for this order to refund.' };
        await this.stripe('POST', '/v1/refunds', { payment_intent: pi, amount: String(x.price), 'metadata[request]': String(r.id) });
      } catch (e) { return { error: 'Stripe didn\'t take the refund: ' + e.message }; }
      const now = Date.now();
      this.sql.exec('UPDATE sales SET refunded_at = ?, price = 0, note = ?, updated_at = ? WHERE id = ?', now, (x.note ? x.note + ' ' : '') + 'Refunded ' + money(x.price) + ' to their card.', now, x.id);   // it no longer counts as money in
      return { amount: x.price };
    },

    localOut(a) {
      return { id: a.id, status: a.status, name: a.name, phone: a.phone, email: a.email, item: a.item, itemName: this.productName(a.item), qty: a.qty, spot: a.spot, when: a.when_text, note: a.note,
        createdAt: a.created_at, decidedAt: a.decided_at || null, ref: a.request_id ? ref(a.request_id) : '', link: a.token && a.status === 'ok' ? (this.env.SITE || 'https://etchwelltap.com') + '/build/?local=' + a.token : '' };
    },
    localAsk(token) { return /^[A-Z0-9]{20}$/.test(String(token || '')) ? this.row("SELECT * FROM local_asks WHERE token = ? AND status = 'ok'", token) : null; },

    // ---- public: checkout status, the store's switches, local order asks
    async storeApi(request, url, path, method) {
      if (!path.startsWith('/api/checkout/') && !path.startsWith('/api/local') && path !== '/api/cancel') return null;
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      let m = /^\/api\/checkout\/([A-Z0-9]{20})$/.exec(path);
      if (m && method === 'GET') {
        let ck = this.row('SELECT * FROM checkouts WHERE token = ?', m[1]);
        if (!ck) return F(404, 'We couldn\'t find that checkout.');
        const sid = url.searchParams.get('session') || ck.session || '';
        if (ck.status === 'open' && /^cs_[A-Za-z0-9_]{6,190}$/.test(sid) && sid === ck.session && this.payOnline()) {   // back from paying before Stripe's message arrived: ask Stripe
          try { const s = await this.stripe('GET', '/v1/checkout/sessions/' + sid); if ((s.metadata || {}).checkout === ck.token) ck = this.completeCheckout(s) || ck; } catch (e) { }
        }
        return J(this.checkoutOut(ck));
      }
      if (method === 'POST' && path === '/api/local') {   // someone wants to pay cash or Cash App: they ask, we approve
        if (!this.storeNow()) return F(400, 'Order on the build page and pay cash or Cash App when you get it.');
        const b = await readJson() || {};
        if (str(b.website, 200)) return J({ ok: true });   // spam robots fill this in
        const name = str(b.name, 80), phone = str(b.phone, 40), email = str(b.email, 120).toLowerCase(), item = str(b.item, 30), qty = Number(b.qty || 1), spot = str(b.spot, 200), when = str(b.when, 120), note = str(b.note, 500);
        if (!name) return F(400, 'Add your name.');
        if (phone.replace(/\D/g, '').length < 7 && !EMAIL.test(email)) return F(400, 'Add a phone number or email so we can send you the link.');
        const prod = this.settings().products.find(p => p.id === item && !p.hidden && !NOT_FREE.has(p.id));
        if (!prod) return F(400, 'Choose what you\'d like.');
        if (!(Number.isInteger(qty) && qty >= 1 && qty <= 20)) return F(400, 'Choose how many, from 1 to 20.');
        if (!spot) return F(400, 'Tell us where to meet you.');
        if (this.stockable(item)) { const left = this.leftFor(item); if (left < qty) return F(409, left ? 'Only ' + left + ' left right now. Ask for ' + left + ' or fewer.' : prod.name + ' is sold out right now.', { soldOut: !left, left }); }
        const ip = await this.ipKey(request);
        if (this.limited('local:' + ip, 5, 3600000)) return F(429, 'You\'ve asked a few times already. We\'ll be in touch.');
        const who = await this.customer(request), now = Date.now();
        this.sql.exec('INSERT INTO local_asks (name, phone, email, item, qty, spot, when_text, note, customer, sender, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', name, phone, email, item, qty, spot, when, note, who ? who.id : null, ip, now);
        const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        this.log(null, 'request', 'Local order ask from ' + name + ': ' + (qty > 1 ? qty + ' × ' : '') + prod.name + ', meet at ' + spot, 'L' + id);
        this.notifyOwner('Local order ask: ' + name, (qty > 1 ? qty + ' × ' : '') + prod.name + ', meet at ' + spot + (when ? ', ' + when : '') + '. Approve it to send them the link.', '/dev/#local');
        return J({ ok: true }, 201);
      }
      if (method === 'POST' && path === '/api/cancel') {   // a customer calling off their own order before we've started it
        const b = await readJson() || {}, x = await this.claimTarget(request, str(b.ref, 12), Array.isArray(b.claims) ? b.claims : []);
        if (!x || x.kind !== 'order') return F(404, 'We couldn\'t find that order in your account or on this phone.');
        const r = x.r;
        if (r.status === 'dismissed') return J({ ok: true, already: true });
        if (r.status !== 'new' || r.card_code || ['change', 'plus'].includes(r.item)) return F(400, 'We\'ve started on this one already. Message us and we\'ll sort it out.');
        const paid = this.orderPaid(r), back = paid ? await this.refundCard(r) : { none: true };
        if (back.error) return F(502, 'We couldn\'t send your refund just now. Try again in a minute, or message us.');
        if (paid && back.none) return F(400, 'You paid for this one in person, so message us and we\'ll pay you back.');
        this.dismissOrder(r, null, 'the customer cancelled' + (back.amount ? ', ' + money(back.amount) + ' refunded to their card' : ''));
        this.notifyOwner('Cancelled: ' + ref(r.id), (r.contact_name || 'A customer') + ' cancelled' + (back.amount ? ' and got ' + money(back.amount) + ' back on their card' : '') + '. Nothing to make.', '/dev/#open=req:' + r.id);
        return J({ ok: true, refunded: back.amount || 0 });
      }
      m = /^\/api\/local\/([A-Z0-9]{20})$/.exec(path);
      if (m && method === 'GET') {
        const a = this.localAsk(m[1]);
        if (!a) return F(404, 'This link has been used already, or it isn\'t right. Ask us for a new one.');
        return J({ name: a.name, item: a.item, itemName: this.productName(a.item), qty: a.qty, spot: a.spot, when: a.when_text, phone: a.phone, email: a.email });
      }
      return null;
    },

    // ---- the team: switch the store on, see stock, approve local orders, and Tagsmith's spare-used message
    async storeStaffApi(me, owner, request, url, path, method) {
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      if (method === 'GET' && path === '/api/store') return JC(Object.assign(this.storeSet(), { ready: this.payOnline(), live: this.storeNow(), taxRate: TAX_BP / 100, stock: this.stockLevels(), local: this.rows("SELECT * FROM local_asks WHERE status IN ('new', 'ok') OR created_at > ? ORDER BY id DESC LIMIT 100", Date.now() - 14 * 86400000).map(a => this.localOut(a)) }));
      if (method === 'PUT' && path === '/api/store') {
        if (!owner) return F(403, 'Only the owner can switch the store on or off');
        const b = await readJson() || {}, was = this.storeSet(), on = b.on === undefined ? was.on : !!b.on, tax = b.tax === undefined ? was.tax : !!b.tax;
        if (on && !was.on && !this.payOnline()) return F(400, 'Connect card payments first: the store takes payment by card at checkout.');
        if (on && !was.on && !this.stockLevels().some(x => x.left > 0)) return F(400, 'Write some spares in Tagsmith first: with nothing in stock, everything would show sold out.');
        this.putSetting('store', { on, tax });
        if (on !== was.on) {
          this.log(me.id, 'settings', on ? 'Switched the online store on' : 'Switched the online store off');
          // only the starting answers: one he wrote himself stays as it is
          if (on) this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a IN (?, ?)', PAY_STORE, Date.now(), 'How do I pay?', PAY_CARD, PAY_CASH);
          else this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', this.payOnline() ? PAY_CARD : PAY_CASH, Date.now(), 'How do I pay?', PAY_STORE);
        }
        if (tax !== was.tax) this.log(me.id, 'settings', tax ? 'Florida sales tax on (6.5%, added to every sale)' : 'Florida sales tax off');
        return J(Object.assign(this.storeSet(), { ready: this.payOnline(), live: this.storeNow() }));
      }
      let m = /^\/api\/local\/(\d+)\/(approve|decline)$/.exec(path);
      if (m && method === 'POST') {
        if (!owner) return F(403, 'Only the owner can approve local orders');
        const a = this.row('SELECT * FROM local_asks WHERE id = ?', +m[1]);
        if (!a) return F(404, 'That ask is gone');
        if (a.status === 'used') return F(400, 'They\'ve already sent that order: ' + ref(a.request_id));
        const now = Date.now(), site = this.env.SITE || 'https://etchwelltap.com', what = (a.qty > 1 ? a.qty + ' × ' : '') + this.productName(a.item);
        let emailed = false;
        if (m[2] === 'approve') {
          if (this.stockable(a.item) && a.status !== 'ok') { const left = this.leftFor(a.item); if (left < a.qty) return F(409, left ? 'Only ' + left + ' in stock. Write more spares in Tagsmith first.' : 'None in stock. Write a spare in Tagsmith first.'); }
          const token = a.token || randomCode(20);
          this.sql.exec("UPDATE local_asks SET status = 'ok', token = ?, decided_at = ?, decided_by = ? WHERE id = ?", token, now, me.id, a.id);
          const link = site + '/build/?local=' + token;
          if (EMAIL.test(a.email)) emailed = await this.mail(a.email, 'Your Etchwell order: build your card', 'Hi ' + a.name + ',\n\nWe can bring your ' + what + ' to ' + a.spot + (a.when_text ? ' (' + a.when_text + ')' : '') + '.\n\nBuild it here, and send it when it looks right:\n' + link + '\n\nYou pay cash, or Cash App to $sadrider07, when you get it.\n\nEtchwell');
          this.log(me.id, 'request', 'Approved the local order ask from ' + a.name + ' (' + what + ')' + (emailed ? ', link emailed' : ''), 'L' + a.id);
          return J({ ask: this.localOut(this.row('SELECT * FROM local_asks WHERE id = ?', a.id)), link, emailed });
        }
        this.sql.exec("UPDATE local_asks SET status = 'no', decided_at = ?, decided_by = ? WHERE id = ?", now, me.id, a.id);
        if (EMAIL.test(a.email)) emailed = await this.mail(a.email, 'Your Etchwell order', 'Hi ' + a.name + ',\n\nSorry, we can\'t bring your ' + what + ' this time. You can still order it on ' + site + '/build/ and pay by card.\n\nEtchwell');
        this.log(me.id, 'request', 'Declined the local order ask from ' + a.name, 'L' + a.id);
        return J({ ask: this.localOut(this.row('SELECT * FROM local_asks WHERE id = ?', a.id)), emailed });
      }
      m = /^\/api\/requests\/(\d+)\/refund$/.exec(path);
      if (m && method === 'POST') {   // the owner gives a card payment back (before it's made, or a faulty one): it goes back to their card
        if (!owner) return F(403, 'Only the owner can refund');
        const r = this.row('SELECT * FROM requests WHERE id = ?', +m[1]), b = await readJson() || {};
        if (!r) return F(404, 'No such order');
        const back = await this.refundCard(r);
        if (back.error) return F(502, back.error);
        if (back.none) return F(400, 'This order wasn\'t paid by card here, so there\'s nothing to send back to a card. Pay them back the way they paid.');
        if (b.keep !== true && r.status !== 'dismissed') this.dismissOrder(r, me.id, back.amount ? money(back.amount) + ' refunded to their card' : 'refunded');
        else if (back.amount) this.log(me.id, 'sale', 'Refunded ' + money(back.amount) + ' to the card that paid ' + ref(r.id), 'R' + r.id);
        if (back.amount) this.notifyCustomer(r.customer, 'Your refund is on its way', money(back.amount) + ' is going back to your card for ' + ref(r.id) + '. It shows on your statement in 5 to 10 days.', '/account/');
        return J({ ok: true, refunded: back.amount || 0, request: this.requestOut(this.row('SELECT * FROM requests WHERE id = ?', r.id)) });
      }
      m = /^\/api\/stock\/([A-Z0-9]{10})\/used$/.exec(path);
      if (m && method === 'POST') {   // Tagsmith wrote something over a tag that held a spare
        const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]), b = await readJson() || {};
        if (!c || c.state !== 'stock') return JC({ ok: false, why: c ? 'Not a spare: left as it is' : 'Already gone' });
        this.spareUsed(c, me.id, Number.isInteger(b.request) ? b.request : null);
        return JC({ ok: true, used: c.code });
      }
      return null;
    },
  };
}
