// The website's own extras, run from the dev side: the ordering switch (and emails when ordering opens again), the
// announcement bar, who's on the site right now, the Q&A, the contact inbox, reviews, discount codes, back-in-stock
// alerts, team orders and paying online with Stripe. Added to the Store (index.js) as methods.
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const F = (status, error, extra) => J(Object.assign({ error }, extra || {}), status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BLANK_RE = /\[\[[^\]\n]*\]\]/;   // a blank Claude left in a draft, like [[pickup time]]: it can't go to a customer until it's filled in
const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

// What the Q&A starts with: what the site already says, as questions. [topic, question, answer, product]
// what each kind can be ordered as (the same list as build/kinds.js)
const KIND_ITEMS = { b: ['card', 'bizfob', 'sticker'], s: ['card', 'socialband', 'sticker'], r: ['counterset', 'card', 'sticker', 'stand'], m: ['lifeline', 'bracelet'], p: ['pettag'], f: ['iffound'], t: ['tipband'], g: ['gift'], u: ['fun'] };
const REVIEW_CARD = { b: 'Business card', s: 'Social card', r: 'Shop card' };
export const PAY_CASH = 'Cash, or Cash App to $sadrider07. You pay once we\'ve confirmed your order, and we start making it when it\'s paid.';
export const PAY_CARD = 'By card online (Apple Pay, Google Pay and Cash App Pay work there too), in cash, or with Cash App to $sadrider07. You pay once we\'ve confirmed your order, and we start making it when it\'s paid.';
// earlier wordings of answers we've since made clearer: a row still saying one of these was never edited by hand
const PAY_WAS = ['Cash, or Cash App to $sadrider07. You pay when you order, and we make it once payment is in.', 'By card online (Apple Pay, Google Pay and Cash App Pay work there too), in cash, or by Cash App to $sadrider07. You pay when you order, and we make it once payment is in.'];
const CHANGE_WAS = 'Yes, from your account, any time. One change is free in the first 30 days. After that each change is $5, or free with Etchwell Unlimited. Changes on the day you first set it up don\'t count.';
const FAQ_START = [
  ['Ordering and paying', 'How do I pay?', PAY_CASH],
  ['Ordering and paying', 'Can I get a refund?', 'Changed your mind before we\'ve made it? You get all of your money back. Once it\'s made it\'s yours alone, so it can\'t be refunded, unless it\'s faulty.'],
  ['Ordering and paying', 'I bought one in person. How do I set it up?', 'Tap it with your phone. It walks you through making your account, adding your details and picking a look, and it goes live as soon as you save.'],
  ['Your tag', 'What if it stops working?', 'If it stops working within a year, we replace it free.'],
  ['Your tag', 'Can I change my details later?', 'Yes, from your account, any time. Changes are free for a day after you set it up, and one more is free in its first 30 days. After that each change is $5, or free with Etchwell Unlimited (or, for shop tags, the Shop plan).'],
  ['Your tag', 'Who can see my page?', 'Anyone you tap or share the link with can see what\'s on your page, so only include what you\'re happy to hand out.'],
  ['Your tag', 'Which phones does it work with?', 'iPhones and Android phones made in the last several years. iPhones read at the top edge, most Android phones at the middle of the back.'],
  ['Looks', 'What can I pick for the look?', 'Everything you see when you build it: themes, layouts, photo looks, button styles, banners (moving ones and your own photo too), frames, type for your name, a status line or ring, nameplates, a logo, opening effects and a song that plays when your page opens. Every style is included on every tag.'],
  ['Looks', 'What\'s the sticker on my card?', 'Every card comes with a matte vinyl sticker in a look made for what it does. You pick it when you order, or keep ours. See them all on the products page.', 'card'],
  ['Plans', 'What happens when a plan ends?', 'Nothing stops working. Your tags keep opening their pages, and changes go back to the normal price.'],
  ['Plans', 'Can I stop paying monthly?', 'Yes. Just don\'t pay the next month. There\'s nothing to cancel.'],
  ['Plans', 'Does Tag care cover every tag I own?', 'No, it\'s per tag, so you only pay for the ones you want covered.']
];

export function siteMixin(h) {
  return {
    initSite() {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS notify (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER);
        CREATE INDEX IF NOT EXISTS notify_kind ON notify (kind, sent_at);
        CREATE TABLE IF NOT EXISTS faqs (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, q TEXT NOT NULL, a TEXT NOT NULL, product TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, kind TEXT NOT NULL, off_cents INTEGER NOT NULL DEFAULT 0, off_pct INTEGER NOT NULL DEFAULT 0, balance INTEGER, uses_max INTEGER, uses INTEGER NOT NULL DEFAULT 0, once INTEGER NOT NULL DEFAULT 1, ends_at INTEGER, customer INTEGER, note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, created_by INTEGER);
        CREATE TABLE IF NOT EXISTS code_uses (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, request_id INTEGER NOT NULL, customer INTEGER, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', off INTEGER NOT NULL, at INTEGER NOT NULL, rewarded_at INTEGER);
        CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, customer INTEGER, created_at INTEGER NOT NULL, read_at INTEGER, done_at INTEGER, replied_at INTEGER, reply TEXT NOT NULL DEFAULT '');
      `);
      // message threads: every reply from us or them, under the message it answers (and the order it's about, if any)
      this.sql.exec('CREATE TABLE IF NOT EXISTS message_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, message INTEGER NOT NULL, who TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL, by INTEGER)');
      this.sql.exec('CREATE INDEX IF NOT EXISTS message_notes_msg ON message_notes (message, id)');
      for (const col of ['request_id INTEGER', 'last_at INTEGER']) try { this.sql.exec('ALTER TABLE messages ADD COLUMN ' + col); } catch (e) { /* already there */ }
      for (const col of ["draft TEXT NOT NULL DEFAULT ''", 'draft_at INTEGER', 'draft_for INTEGER']) try { this.sql.exec('ALTER TABLE messages ADD COLUMN ' + col); } catch (e) { /* already there: a reply Claude drafted, waiting for the owner to send, edit or delete it */ }
      try { this.sql.exec('ALTER TABLE codes ADD COLUMN tag TEXT'); } catch (e) { /* already there: a gift card's tag */ }
      // team orders: one buyer, a link for each person to fill in their own card, then one order and one payment
      this.sql.exec('CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY AUTOINCREMENT, buyer INTEGER NOT NULL, type TEXT NOT NULL, item TEXT NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', status TEXT NOT NULL DEFAULT \'open\', created_at INTEGER NOT NULL, sent_at INTEGER, cancelled_at INTEGER)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS team_slots (token TEXT PRIMARY KEY, team INTEGER NOT NULL, sort INTEGER NOT NULL, label TEXT NOT NULL DEFAULT \'\', name TEXT NOT NULL DEFAULT \'\', payload TEXT NOT NULL DEFAULT \'\', cover TEXT NOT NULL DEFAULT \'\', filled_at INTEGER, updated_at INTEGER, request_id INTEGER)');
      this.sql.exec('CREATE INDEX IF NOT EXISTS team_slots_team ON team_slots (team, sort)');
      this.sql.exec("UPDATE team_slots SET cover = 'sunset' WHERE cover = 'aurora'");   // the Aurora sticker is called Sunset now
      try { this.sql.exec('ALTER TABLE teams ADD COLUMN paid_claim_at INTEGER'); } catch (e) { /* already there: the buyer says they paid */ }
      // reviews: one per account, written once they have a tag; shown on the site only after the owner approves it
      this.sql.exec('CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, customer INTEGER NOT NULL UNIQUE, code TEXT, product TEXT NOT NULL DEFAULT \'\', stars INTEGER NOT NULL, text TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'new\', reply TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, approved_at INTEGER)');
      // the Q&A starts with what the site already says; edit it all on the dev side
      if (!this.setting('faqSeeded', false)) {
        const now = Date.now();
        FAQ_START.forEach((x, i) => this.sql.exec('INSERT INTO faqs (topic, q, a, product, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', x[0], x[1], x[2], x[3] || '', i, now, now));
        this.putSetting('faqSeeded', true);
      }
      // questions added with later features, once each (edit or hide them on the dev side like any other)
      for (const [key, q, a] of [['faqTeam', 'Can I order for a team or a group?', 'Yes. Start a team order from your account. Each person gets their own link to fill in their card (no account needed), you see who\'s done, then you send one order and pay once.'],
        ['faqReview', 'Can I leave a review?', 'Yes, once your tag is made and set up. You\'ll find a spot for it in your account. Reviews show on the site after we\'ve read them.']]) {
        if (this.setting(key, false)) continue;
        const now = Date.now(), sort = ((this.row("SELECT MAX(sort) AS s FROM faqs WHERE topic = 'Ordering and paying'") || {}).s || 0) + 1;
        if (!this.row('SELECT 1 AS x FROM faqs WHERE q = ?', q)) this.sql.exec('INSERT INTO faqs (topic, q, a, product, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 'Ordering and paying', q, a, '', sort, now, now);
        this.putSetting(key, true);
      }
      // the plan for unlimited changes is Etchwell Unlimited now (it was Etchwell Plus, too close to Profile Plus):
      // the starting answer and the saved product names follow, unless they were changed by hand
      this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', FAQ_START.find(x => x[1] === 'Can I change my details later?')[2], Date.now(), 'Can I change my details later?', 'Yes, from your account, any time. One change is free in the first 30 days. After that each change is $5, or unlimited with Etchwell Plus. Changes on the day you first set it up don\'t count.');
      { const saved = this.setting('products', null); if (saved && saved.some(x => /^Etchwell Plus, a (year|month)$/.test(x.name))) this.putSetting('products', saved.map(x => /^Etchwell Plus, a (year|month)$/.test(x.name) ? Object.assign({}, x, { name: x.name.replace('Etchwell Plus', 'Etchwell Unlimited') }) : x)); }
      // Every style is included on every tag now (there was a paid "Profile Plus" for some): the starting answers about
      // looks say so, and the one about plans and Profile Plus goes (only if they haven't been edited)
      for (const was of ['Themes, layouts, photo looks, button styles, colour banners, frames, type for your name, a status line, a logo and a few opening effects are free. Profile Plus is $5 once per tag, stays on that tag for good, and adds moving banners, your own banner photo, the poster layout, metal and stone frames, a status ring, nameplates, the bigger effects, and a song that plays when your page opens.', 'Themes, layouts, photo looks, button styles, colour banners, frames, type for your name, a status line, a logo and a few opening effects are free. Profile Plus comes free with every new tag (for a tag you already have, it\'s $5 once and stays for good) and adds moving banners, your own banner photo, the poster layout, metal and stone frames, a status ring, nameplates, the bigger effects, and a song that plays when your page opens.'])
        this.sql.exec('UPDATE faqs SET q = ?, a = ?, updated_at = ? WHERE q = ? AND a = ?', 'What can I pick for the look?', 'Everything you see when you build it: themes, layouts, photo looks, button styles, banners (moving ones and your own photo too), frames, type for your name, a status line or ring, nameplates, a logo, opening effects and a song that plays when your page opens. Every style is included on every tag.', Date.now(), 'What\'s free, and what\'s Profile Plus?', was);
      for (const was of ['No. Profile Plus is $5 once per tag and stays on that tag for good, with or without a plan.', 'It doesn\'t need to: every new tag comes with Profile Plus. For an older tag without it, it\'s $5 once and stays on that tag for good, with or without a plan.']) this.sql.exec('DELETE FROM faqs WHERE q = ? AND a = ?', 'Does a plan include Profile Plus?', was);
      // clearer wording for two starting answers, only where they haven't been edited
      this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', PAY_CASH, Date.now(), 'How do I pay?', PAY_WAS[0]);
      this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', PAY_CARD, Date.now(), 'How do I pay?', PAY_WAS[1]);
      this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', FAQ_START.find(x => x[1] === 'Can I change my details later?')[2], Date.now(), 'Can I change my details later?', CHANGE_WAS);
      // once card payments are switched on, the starting "How do I pay?" answer says so (only if it hasn't been edited)
      if (this.payOnline() && !this.setting('faqPayCard', false)) {
        this.sql.exec('UPDATE faqs SET a = ?, updated_at = ? WHERE q = ? AND a = ?', PAY_CARD, Date.now(), 'How do I pay?', FAQ_START[0][2]);
        this.putSetting('faqPayCard', true);
      }
    },
    // ---- discount codes: your own (promo), gift codes with a balance, each account's referral code, and the $5
    // rewards referrals earn. A code is held by an order when it's sent, and given back if the order is dismissed.
    referralOff() { return this.setting('referralOff', 500); },
    referralCode(customerId) {
      const have = this.row("SELECT code FROM codes WHERE kind = 'referral' AND customer = ?", customerId);
      if (have) return have.code;
      const c = this.row('SELECT name FROM customers WHERE id = ?', customerId) || { name: 'friend' };
      const stem = (c.name.split(/\s+/)[0] || 'FRIEND').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'FRIEND';
      let code; do { code = stem + h.randomCode(4); } while (this.row('SELECT code FROM codes WHERE code = ?', code));
      this.sql.exec("INSERT INTO codes (code, kind, off_cents, customer, created_at, once) VALUES (?, 'referral', 0, ?, ?, 1)", code, customerId, Date.now());
      return code;
    },
    codeLabel(x, off) { return x.kind === 'gift' && x.tag ? 'Gift card: $' + (off / 100).toFixed(off % 100 ? 2 : 0) + ' left' : x.kind === 'gift' ? 'Gift code: $' + (off / 100).toFixed(off % 100 ? 2 : 0) + ' off' : x.off_pct ? x.off_pct + '% off' : '$' + ((x.kind === 'referral' ? this.referralOff() : x.off_cents) / 100).toFixed(0) + ' off'; },
    // Can this code go on this order? { ok, off, label } or { why }
    checkCode(raw, o) {
      const code = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
      const x = /^[A-Z0-9-]{3,24}$/.test(code) ? this.row('SELECT * FROM codes WHERE code = ?', code) : null;
      if (!x || !x.active) return { why: 'We don\'t have a code called ' + (code || 'that') + '. Check the spelling.' };
      if (x.ends_at && x.ends_at < Date.now()) return { why: 'That code has ended.' };
      if (x.uses_max != null && x.uses >= x.uses_max) return { why: 'That code has been used up.' };
      if (x.kind === 'gift' && !(x.balance > 0)) return { why: x.tag ? 'That gift card has been spent.' : 'That gift code has been spent.' };
      if (x.kind === 'gift' && x.tag && !x.customer) return { why: 'Tap the gift card first to put it in your account.' };
      if (x.kind === 'gift' && x.tag && o.customer !== x.customer) return { why: 'That gift card is in someone\'s account. Log in to the account it\'s in to use it.' };
      if (o.founder) return { why: 'Your own orders are free already.' };
      if (o.credit) return { why: 'Your free card covers this one, so the code isn\'t needed. Keep it for another order.' };
      const em = String(o.email || '').toLowerCase(), digits = String(o.phone || '').replace(/[^0-9]/g, '');
      const usedBy = (sql, ...a) => this.row('SELECT 1 AS x FROM code_uses u WHERE u.code = ? AND (' + sql + ')', x.code, ...a);
      if (x.kind === 'reward' && (!o.customer || o.customer !== x.customer)) return { why: 'That code belongs to someone\'s account. Log in to the account it\'s in to use it.' };
      if (x.kind === 'referral') {
        if (o.customer && o.customer === x.customer) return { why: 'That\'s your own link. Share it: your friend gets ' + this.codeLabel(x) + ', and you get the same once they\'ve paid.' };
        const before = o.customer && this.row("SELECT 1 AS x FROM requests WHERE customer = ? AND status <> 'dismissed'", o.customer)
          || em && this.row("SELECT 1 AS x FROM requests WHERE lower(contact_email) = ? AND status <> 'dismissed'", em)
          || digits.length >= 7 && this.rows("SELECT contact_phone FROM requests WHERE status <> 'dismissed' AND contact_phone <> ''").some(r => r.contact_phone.replace(/[^0-9]/g, '').endsWith(digits.slice(-10)));
        if (before) return { why: 'A friend\'s link is for a first order, and you\'ve ordered before.' };
      }
      if (x.once && (o.customer && usedBy('u.customer = ?', o.customer) || em && usedBy('lower(u.email) = ?', em))) return { why: 'You\'ve used that code already.' };
      const total = Math.max(0, o.total || 0);
      const off = x.kind === 'gift' ? Math.min(x.balance, total) : x.off_pct ? Math.round(total * x.off_pct / 100) : Math.min(x.kind === 'referral' ? this.referralOff() : x.off_cents, total);
      return { ok: true, code: x.code, kind: x.kind, off, label: this.codeLabel(x, x.kind === 'gift' ? x.balance : off) };
    },
    useCode(chk, requestId, o) {
      this.sql.exec('INSERT INTO code_uses (code, request_id, customer, email, phone, off, at) VALUES (?, ?, ?, ?, ?, ?, ?)', chk.code, requestId, o.customer || null, String(o.email || '').toLowerCase(), String(o.phone || ''), chk.off, Date.now());
      this.sql.exec('UPDATE codes SET uses = uses + 1, balance = CASE WHEN kind = \'gift\' THEN balance - ? ELSE balance END WHERE code = ?', chk.off, chk.code);
      this.sql.exec('UPDATE requests SET code = ?, code_off = ? WHERE id = ?', chk.code, chk.off, requestId);
    },
    releaseCode(r) {   // the order was dismissed: the code (and a gift code's money) goes back
      if (!r || !r.code) return;
      const u = this.row('SELECT * FROM code_uses WHERE request_id = ? AND code = ?', r.id, r.code);
      if (u) { this.sql.exec('DELETE FROM code_uses WHERE id = ?', u.id); this.sql.exec('UPDATE codes SET uses = MAX(0, uses - 1), balance = CASE WHEN kind = \'gift\' THEN balance + ? ELSE balance END WHERE code = ?', u.off, r.code); }
      this.sql.exec('UPDATE requests SET code = NULL, code_off = NULL WHERE id = ?', r.id);
    },
    // A friend's first order is paid: the person who shared the link gets their reward code, once.
    rewardReferral(requestId) {
      const r = requestId && this.row('SELECT * FROM requests WHERE id = ?', requestId);
      const x = r && r.code && this.row("SELECT * FROM codes WHERE code = ? AND kind = 'referral'", r.code);
      const u = x && this.row('SELECT * FROM code_uses WHERE request_id = ? AND code = ? AND rewarded_at IS NULL', r.id, x.code);
      if (!u || !x.customer) return null;
      let code; do { code = 'THANKS' + h.randomCode(5); } while (this.row('SELECT code FROM codes WHERE code = ?', code));
      const off = this.referralOff(), now = Date.now();
      this.sql.exec("INSERT INTO codes (code, kind, off_cents, uses_max, once, customer, note, created_at) VALUES (?, 'reward', ?, 1, 1, ?, ?, ?)", code, off, x.customer, 'For referring ' + (r.contact_name || 'a friend'), now);
      this.sql.exec('UPDATE code_uses SET rewarded_at = ? WHERE id = ?', now, u.id);
      const who = this.row('SELECT * FROM customers WHERE id = ?', x.customer);
      if (who) this.later(this.tell(who, 'You earned $' + (off / 100).toFixed(0) + ' off', (r.contact_name || 'Your friend') + '\'s order is paid, so your next card is $' + (off / 100).toFixed(0) + ' off. Your code ' + code + ' is in your account.', '/account/#codes'));
      this.log(null, 'account', (who ? who.name : 'Someone') + ' earned a $' + (off / 100).toFixed(0) + ' code for referring ' + (r.contact_name || 'a friend'), 'R' + r.id);
      return code;
    },
    // ---- gift cards: a tag holding money to spend in the shop. Its first tap puts the money in that person's account,
    // and the tag becomes their own card whenever they're ready. Sold in person, so nothing on it is about paying.
    giftOnTag(code) { return this.row("SELECT * FROM codes WHERE kind = 'gift' AND tag = ?", code); },
    giftsFor(customerId) { return this.rows("SELECT c.*, t.num FROM codes c LEFT JOIN cards t ON t.code = c.tag WHERE c.kind = 'gift' AND c.customer = ? AND c.tag IS NOT NULL AND c.active = 1 ORDER BY c.created_at", customerId).map(x => ({ code: x.code, amount: x.off_cents, left: x.balance, tag: x.tag, num: x.num || '' })); },
    newGiftCode() { let c; do { c = 'GIFT-' + h.randomCode(6).toUpperCase().replace(/[^A-Z0-9]/g, '7'); } while (this.row('SELECT 1 AS x FROM codes WHERE code = ?', c)); return c; },
    // midnight in Daytona (New York time) for today, Monday this week and the 1st of this month
    nyStarts(now) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
      const today = now - ((+parts.hour * 60 + +parts.minute) * 60 + +parts.second) * 1000 - (now % 1000);
      const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
      const back = d => { let t = today - d * 86400000; const h = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)); if (h === 23) t += 3600000; else if (h === 1) t -= 3600000; return t; };   // daylight saving
      return { today, week: back(dow), month: back(+parts.day - 1) };
    },
    glance(sellerId, now) {
      const st = this.nyStarts(now), mine = sellerId ? ' AND seller = ' + Number(sellerId) : '';
      const paid = this.rows('SELECT price, qty, product, paid_at, tax FROM sales WHERE paid = 1 AND paid_at >= ?' + mine, Math.min(st.week, st.month));
      const sum = from => { const xs = paid.filter(x => x.paid_at >= from); return { money: xs.reduce((a, x) => a + x.price, 0), items: xs.reduce((a, x) => a + (x.qty || 1), 0), tax: xs.reduce((a, x) => a + (x.tax || 0), 0) }; };   // tax: Florida's, to set aside
      // still owed: sales logged as not paid yet, and website orders with a total that haven't been paid
      const unpaidSales = this.rows('SELECT id, price, request_id FROM sales WHERE paid = 0' + mine);
      const owedOrders = sellerId ? [] : this.rows("SELECT * FROM requests WHERE status <> 'dismissed' ORDER BY id DESC LIMIT 400").filter(r => !this.orderPaid(r) && !unpaidSales.some(x => x.request_id === r.id)).map(r => this.orderDue(r) || 0);
      const owed = unpaidSales.reduce((a, x) => a + x.price, 0) + owedOrders.reduce((a, x) => a + x, 0), owedCount = unpaidSales.length + owedOrders.filter(x => x > 0).length;
      const best = {}; for (const x of paid) if (x.paid_at >= st.month && !['change', 'plus'].includes(x.product)) best[x.product] = (best[x.product] || 0) + (x.qty || 1);
      const free = this.rows('SELECT COUNT(*) AS n, COALESCE(SUM(qty), 0) AS q FROM sales WHERE price = 0 AND created_at >= ?' + mine, st.month)[0] || { q: 0 };
      const freeAll = this.rows('SELECT COALESCE(SUM(qty), 0) AS q FROM sales WHERE price = 0' + mine)[0] || { q: 0 };
      return { today: sum(st.today), week: sum(st.week), month: sum(st.month), owed, owedCount,
        best: Object.entries(best).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ name: this.productName(id), n })),
        free: { month: free.q, all: freeAll.q } };
    },
    codeOut(x) {
      const uses = this.rows('SELECT u.request_id, u.off, u.at, u.rewarded_at, r.contact_name FROM code_uses u LEFT JOIN requests r ON r.id = u.request_id WHERE u.code = ? ORDER BY u.id DESC LIMIT 50', x.code);
      const c = x.customer ? this.row('SELECT id, name FROM customers WHERE id = ?', x.customer) : null;
      return { code: x.code, kind: x.kind, offCents: x.kind === 'referral' ? this.referralOff() : x.off_cents, offPct: x.off_pct, balance: x.balance, usesMax: x.uses_max, uses: x.uses, once: !!x.once, endsAt: x.ends_at, note: x.note, active: !!x.active, createdAt: x.created_at,
        account: c ? { id: c.id, name: c.name } : null, tag: x.tag ? (t => t ? { code: t.code, num: t.num } : null)(this.row('SELECT code, num FROM cards WHERE code = ?', x.tag)) : null, used: uses.map(u => ({ ref: 'R-' + String(u.request_id).padStart(4, '0'), requestId: u.request_id, off: u.off, at: u.at, name: u.contact_name || '', rewarded: !!u.rewarded_at })) };
    },
    // ---- paying online with Stripe Checkout: Stripe's own page takes the card (or Apple Pay, Google Pay, Cash App Pay);
    // we never see card details. Paid orders are recorded as paid sales, with the receipt; a paid change goes on the tag.
    // Stripe's key: a GitHub secret, or pasted once on the dev side (kept on the server, never sent back out)
    stripeKey() { return this.env.STRIPE_KEY || this.setting('stripeKey', ''); },
    stripeHook() { return this.env.STRIPE_WEBHOOK || this.setting('stripeWhsec', ''); },
    payOnline() { return !!this.env.STRIPE_KEY || (!!this.setting('stripeKey', '') && this.setting('stripeReady', false)); },
    async stripe(method, path, params, key) {
      const r = await fetch((this.env.STRIPE_API || 'https://api.stripe.com') + path, { method, headers: { authorization: 'Bearer ' + (key || this.stripeKey()), 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': '2024-06-20' }, body: params ? new URLSearchParams(params).toString() : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j.error && j.error.message) || 'Stripe didn\'t answer');
      return j;
    },
    orderPaid(r) { return !!this.row('SELECT 1 AS x FROM sales WHERE request_id = ? AND paid = 1', r.id); },
    // ---- shipping: off until the owner sets a price and switches it on
    shippingNow() { const x = this.setting('shipping', null); return x && x.on && x.price != null ? { price: x.price, freeOver: x.freeOver || null } : null; },
    shipFor(quoted) { const x = this.shippingNow(); if (!x) return null; return x.freeOver && quoted != null && quoted >= x.freeOver ? 0 : x.price; },
    cleanAddress(a) {
      a = a && typeof a === 'object' ? a : {};
      const o = { line1: str(a.line1, 120), line2: str(a.line2, 120), city: str(a.city, 60), state: str(a.state, 30).toUpperCase(), zip: str(a.zip, 12) };
      if (!o.line1 || !o.city || !o.state || !o.zip) return { error: 'Add the street, city, state and ZIP to ship to.' };
      if (!/^\d{5}(-\d{4})?$/.test(o.zip)) return { error: 'That ZIP code doesn\'t look right.' };
      if (!/^[A-Z]{2}$/.test(o.state)) return { error: 'Use the 2-letter state, like FL.' };
      return o;
    },
    trackUrl(carrier, n) {
      const t = encodeURIComponent(n || '');
      return { usps: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + t, ups: 'https://www.ups.com/track?tracknum=' + t, fedex: 'https://www.fedex.com/fedextrack/?trknbr=' + t }[carrier] || '';
    },
    // ---- connecting Stripe from the dev side: check the key, add the webhook, switch on Cash App Pay
    stripeAccountName(a) { return (a.settings && a.settings.dashboard && a.settings.dashboard.display_name) || (a.business_profile && a.business_profile.name) || a.email || 'your Stripe account'; },
    async stripeStatus(refresh) {
      if (this.env.STRIPE_KEY) return { connected: true, fromGithub: true, ready: true, live: /^(sk|rk)_live_/.test(this.env.STRIPE_KEY) };
      const key = this.setting('stripeKey', '');
      if (!key) return { connected: false };
      if (refresh) { try { const a = await this.stripe('GET', '/v1/account'); this.putSetting('stripeReady', !!a.charges_enabled); this.putSetting('stripeName', this.stripeAccountName(a)); } catch (e) { } }
      return { connected: true, ready: this.setting('stripeReady', false), live: /^(sk|rk)_live_/.test(key), name: this.setting('stripeName', ''), keyEnd: key.slice(-4), wallets: this.setting('stripeWallets', null), hook: !!this.setting('stripeWhsec', '') };
    },
    async stripeConnect(key) {
      // a paste can carry spaces, line breaks or invisible characters, or a word or two around the key: keep just the key.
      // Stripe itself says whether it's good.
      const clean = String(key || '').replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]/g, ''), found = /(?:sk|rk)_[A-Za-z0-9_]{16,}/.exec(clean);
      if (!found) return { error: /(sk|rk)_(live|test)_[^A-Za-z0-9]*(\.\.\.|…|•|\*)/.test(clean) || /(sk|rk)_(live|test)_.{0,12}$/.test(clean) ? 'That\'s the hidden version of the key (Stripe shows the middle as dots). Stripe only shows the whole secret key once: on API keys, tap Create secret key, then copy it straight away.' : /pk_(live|test)_/.test(clean) ? 'That\'s the Publishable key. Copy the Secret key instead: it starts with sk_live_.' : /whsec_/.test(clean) ? 'That\'s a webhook signing secret. Copy the Secret key from API keys instead: it starts with sk_live_.' : 'That doesn\'t look like a Stripe secret key. It starts with sk_live_ and is quite long. Copy the whole thing.' };
      key = found[0];
      let a; try { a = await this.stripe('GET', '/v1/account', null, key); } catch (e) { return { error: 'Stripe didn\'t accept that key: ' + e.message }; }
      const site = (this.env.SITE || 'https://etchwelltap.com').replace(/\/$/, ''), old = this.setting('stripeHookId', '');
      if (old) { try { await this.stripe('DELETE', '/v1/webhook_endpoints/' + old, null, this.setting('stripeKey', '') || key); } catch (e) { } }
      let hook;
      try {
        hook = await this.stripe('POST', '/v1/webhook_endpoints', { url: site + '/api/stripe', 'enabled_events[0]': 'checkout.session.completed', 'enabled_events[1]': 'checkout.session.async_payment_succeeded', 'enabled_events[2]': 'account.updated', description: 'etchwelltap.com: payments and account status' }, key);
      } catch (e) { return { error: 'The key works, but Stripe wouldn\'t let it add the payment messages: ' + e.message + ' Use the Secret key (not a restricted one), or ask us.' }; }
      // Apple Pay and Google Pay are on by default; Cash App Pay is switched on here (it's fine if this account can't have it)
      let wallets = null;
      try {
        const list = await this.stripe('GET', '/v1/payment_method_configurations?limit=20', null, key), def = (list.data || []).find(x => x.is_default && !x.application) || (list.data || [])[0];
        if (def) {
          const up = await this.stripe('POST', '/v1/payment_method_configurations/' + def.id, { 'cashapp[display_preference][preference]': 'on', 'apple_pay[display_preference][preference]': 'on', 'google_pay[display_preference][preference]': 'on' }, key);
          const on = k => !!(up[k] && up[k].display_preference && up[k].display_preference.value === 'on');
          wallets = { apple: on('apple_pay'), google: on('google_pay'), cashapp: on('cashapp') };
        }
      } catch (e) { }
      this.putSetting('stripeKey', key); this.putSetting('stripeWhsec', hook.secret || ''); this.putSetting('stripeHookId', hook.id || '');
      this.putSetting('stripeReady', !!a.charges_enabled); this.putSetting('stripeName', this.stripeAccountName(a)); this.putSetting('stripeWallets', wallets);
      return { ok: true };
    },
    async stripeDisconnect() {
      const id = this.setting('stripeHookId', '');
      if (id) { try { await this.stripe('DELETE', '/v1/webhook_endpoints/' + id); } catch (e) { } }
      for (const k of ['stripeKey', 'stripeWhsec', 'stripeHookId', 'stripeReady', 'stripeName', 'stripeWallets']) this.sql.exec('DELETE FROM settings WHERE k = ?', k);
    },
    async teamCheckout(t) {
      const due = this.teamDue(t), ref = this.teamRef(t.id), site = this.env.SITE || 'https://etchwelltap.com', n = (this.row("SELECT COUNT(*) AS n FROM requests WHERE team = ? AND status != 'dismissed'", t.id) || {}).n;
      if (!due) return { why: 'This team order is paid already. Thank you.' };
      const p = { mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(due), 'line_items[0][price_data][product_data][name]': 'Etchwell ' + ref + ': ' + n + ' × ' + this.teamItemName(t) + ' (' + t.name + ')',
        success_url: site + '/pay/?ref=' + ref + '&session={CHECKOUT_SESSION_ID}', cancel_url: site + '/pay/?ref=' + ref + '&cancelled=1', client_reference_id: ref, 'metadata[team]': String(t.id), 'payment_intent_data[metadata][team]': String(t.id), 'payment_intent_data[description]': 'Etchwell ' + ref };
      const email = (this.row('SELECT email FROM customers WHERE id = ?', t.buyer) || {}).email;
      if (EMAIL.test(email || '')) p.customer_email = email;
      const s = await this.stripe('POST', '/v1/checkout/sessions', p);
      return { url: s.url };
    },
    async checkout(r) {
      const due = this.orderDue(r), ref = 'R-' + String(r.id).padStart(4, '0'), site = this.env.SITE || 'https://etchwelltap.com';
      if (!due) return { why: r.qty > 1 ? 'We\'ll confirm the total for this order with you first.' : 'There\'s nothing to pay on this order.' };
      if (this.orderPaid(r)) return { why: 'This order is paid already. Thank you.' };
      const what = r.item === 'change' ? 'A change to your tag' : r.item === 'plus' ? 'Page styles' : (r.qty > 1 ? r.qty + ' × ' : '') + (r.item ? this.productName(r.item) : 'Your order');
      const p = { mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(due), 'line_items[0][price_data][product_data][name]': 'Etchwell ' + ref + ': ' + what,
        success_url: site + '/pay/?ref=' + ref + '&session={CHECKOUT_SESSION_ID}', cancel_url: site + '/pay/?ref=' + ref + '&cancelled=1', client_reference_id: String(r.id), 'metadata[request]': String(r.id), 'payment_intent_data[metadata][request]': String(r.id), 'payment_intent_data[description]': 'Etchwell ' + ref };
      const email = r.contact_email || (r.customer ? (this.row('SELECT email FROM customers WHERE id = ?', r.customer) || {}).email : '');
      if (EMAIL.test(email || '')) p.customer_email = email;
      const s = await this.stripe('POST', '/v1/checkout/sessions', p);
      return { url: s.url };
    },
    // ---- team orders
    teamRef(id) { return 'T-' + String(id).padStart(4, '0'); },
    teamItemName(t) { return t.item === 'card' && REVIEW_CARD[t.type] ? REVIEW_CARD[t.type] : this.productName(t.item); },
    teamDue(t) { return this.rows('SELECT * FROM requests WHERE team = ? AND status != \'dismissed\'', t.id).reduce((a, r) => a + (this.orderPaid(r) ? 0 : this.orderDue(r) || 0), 0); },
    teamOut(t, forBuyer) {
      const slots = this.rows('SELECT * FROM team_slots WHERE team = ? ORDER BY sort', t.id), reqs = this.rows('SELECT * FROM requests WHERE team = ?', t.id);
      const paid = reqs.length > 0 && reqs.every(r => r.status === 'dismissed' || this.orderPaid(r)), prod = this.settings().products.find(p => p.id === t.item);
      const o = { id: t.id, ref: this.teamRef(t.id), type: t.type, item: t.item, itemName: this.teamItemName(t), price: prod ? prod.now : null, out: !!(prod && prod.out), name: t.name, status: t.status, createdAt: t.created_at, sentAt: t.sent_at,
        filled: slots.filter(x => x.filled_at).length, size: slots.length, bulkEach: h.bulkOffFor(t.item, t.status === 'sent' ? reqs.filter(r => r.status !== 'dismissed').length : slots.filter(x => x.filled_at).length), due: t.status === 'sent' ? this.teamDue(t) : null, paid: t.status === 'sent' && paid, claimed: !!t.paid_claim_at };
      if (forBuyer) o.slots = slots.map(x => ({ token: x.token, label: x.label, name: x.name, filled: !!x.filled_at, updatedAt: x.updated_at, ref: x.request_id ? 'R-' + String(x.request_id).padStart(4, '0') : '' }));
      return o;
    },
    newSlotToken() { let t; do { t = h.randomCode(12).replace(/[^A-Za-z0-9]/g, 'x'); } while (this.row('SELECT 1 AS x FROM team_slots WHERE token = ?', t)); return t; },
    // ---- a paid sale for one order, recorded once (Stripe's id plus the order: the same payment never counts twice)
    paidSale(r, amount, cid, note, method) {
      const how = method || 'online', had = this.row('SELECT * FROM sales WHERE client_id = ? OR pay_id = ?', cid, cid);
      if (had) return { x: had, fresh: false };
      // already logged as not paid yet (made in Tagsmith before they paid): that sale is now paid, not a second one
      const owed = this.row('SELECT * FROM sales WHERE request_id = ? AND paid = 0 ORDER BY id DESC', r.id);
      if (owed) {
        this.sql.exec('UPDATE sales SET paid = 1, paid_at = ?, method = ?, price = ?, pay_id = ?, note = ?, updated_at = ? WHERE id = ?', Date.now(), how, amount, cid, note, Date.now(), owed.id);
        if (r.tax_cents && amount) this.sql.exec('UPDATE sales SET tax = ? WHERE id = ?', Math.min(r.tax_cents, amount), owed.id);   // the Florida tax part, shown on the receipt
        return { x: this.row('SELECT * FROM sales WHERE id = ?', owed.id), fresh: true };
      }
      const now = Date.now(), card = r.card_code ? this.row('SELECT code, num FROM cards WHERE code = ?', r.card_code) : null, ownerId = (this.row("SELECT id FROM people WHERE role = 'owner' ORDER BY id LIMIT 1") || {}).id || 0;
      let num = card && card.num;
      if (!num) { const n = ((this.row('SELECT n FROM counters WHERE digit = 9') || {}).n || 0) + 1; this.sql.exec('INSERT INTO counters (digit, n) VALUES (9, ?) ON CONFLICT(digit) DO UPDATE SET n = excluded.n', n); num = '9-' + String(n).padStart(4, '0'); }
      const change = ['change', 'plus'].includes(r.item);
      this.sql.exec("INSERT INTO sales (num, card_code, product, qty, price, customer, paid, paid_at, method, status, note, seller, share, request_id, replacements, created_at, made_at, updated_at, client_id) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 100, ?, '[]', ?, ?, ?, ?)",
        num, card ? card.code : null, r.item || 'card', change ? 1 : r.qty || 1, amount, r.contact_name || 'Customer', now, how, change || card ? 'done' : 'todo', note, ownerId, r.id, now, change || card ? now : null, now, cid);
      this.sql.exec('UPDATE sales SET pay_id = ? WHERE client_id = ?', cid, cid);
      if (r.tax_cents && amount) this.sql.exec('UPDATE sales SET tax = ? WHERE client_id = ?', Math.min(r.tax_cents, amount), cid);   // the Florida tax part, shown on the receipt
      return { x: this.row('SELECT * FROM sales WHERE client_id = ?', cid), fresh: true };
    },
    // A whole team order paid in one go: a paid sale for each card, one alert and one receipt.
    // A team order going out: each filled-in card becomes its own order (with the team deal, and Florida tax when
    // it was paid at checkout with the tax on). Cards nobody filled in aren't on it.
    sendTeamOrders(t, note, opts) {
      const prod = this.settings().products.find(x => x.id === t.item) || { now: 0 }, slots = this.rows('SELECT * FROM team_slots WHERE team = ? AND filled_at IS NOT NULL ORDER BY sort', t.id);
      const c = this.row('SELECT * FROM customers WHERE id = ?', t.buyer), now = Date.now(), ref = this.teamRef(t.id), ids = [], bulk = Math.min(h.bulkOffFor(t.item, slots.length), prod.now || 0);
      slots.forEach((x, i) => {
        const on = t.type === 'u' ? ((/^~u~[^~]*~([^~]*)/.exec(x.payload) || [])[1] || '') : '';
        this.sql.exec('INSERT INTO requests (type, name, payload, contact_name, contact_phone, contact_email, note, wants_photo, created_at, sender, status, item, qty, customer, for_whom, claim, price, cover, free, team) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, \'new\', ?, 1, ?, \'gift\', NULL, ?, ?, 0, ?)',
          t.type, x.name, x.payload, c.name, c.phone || '', c.email || '', 'Team order ' + ref + ' (' + t.name + '), card ' + (i + 1) + ' of ' + slots.length + (x.label && x.label !== x.name ? ', for ' + x.label : '') + (note ? '\n' + note : ''), now + i, 'team-' + t.id, t.item, t.buyer, prod.now, h.coverFor(t.type, t.item, on, x.cover, false), t.id);
        const rid = (this.row('SELECT last_insert_rowid() AS id') || {}).id; ids.push(rid);
        this.sql.exec('UPDATE team_slots SET request_id = ? WHERE token = ?', rid, x.token);
        if (bulk) this.sql.exec('UPDATE requests SET bulk_off = ? WHERE id = ?', bulk, rid);   // the team deal on each card
      });
      this.sql.exec("UPDATE teams SET status = 'sent', sent_at = ?, note = ? WHERE id = ?", now, note, t.id);
      this.sql.exec('DELETE FROM team_slots WHERE team = ? AND filled_at IS NULL', t.id);   // people who never filled theirs in aren't on the order
      this.log(null, 'request', 'New team order ' + ref + ' from ' + c.name + ': ' + slots.length + ' × ' + this.teamItemName(t) + ' for ' + t.name, 'R' + ids[0]);
      this.notifyOwner('New team order ' + ref, c.name + ': ' + slots.length + ' × ' + this.teamItemName(t) + ' for ' + t.name + '. Each card is its own order, ' + ids.map(i => 'R-' + String(i).padStart(4, '0')).slice(0, 3).join(', ') + (ids.length > 3 ? ' and more' : '') + '.', '/dev/#open=req:' + ids[0]);
      if (opts && opts.store) for (const rid of ids) {
        const r = this.row('SELECT * FROM requests WHERE id = ?', rid), due = this.orderDue(r) || 0;
        this.sql.exec('UPDATE requests SET store = 1, tax_cents = ? WHERE id = ?', opts.tax ? Math.round(due * 650 / 10000) : null, rid);
      }
      return ids;
    },
    recordTeamPayment(s, t) { return this.recordTeamPaid(t, s.amount_total || 0, 'stripe-' + s.id, 'online'); },
    recordTeamPaid(t, total, cidBase, method) {
      const reqs = this.rows("SELECT * FROM requests WHERE team = ? AND status != 'dismissed' ORDER BY id", t.id), ref = this.teamRef(t.id), how = { online: 'by card online', cashapp: 'by Cash App', cash: 'in cash' }[method] || '';
      let left = total, n = 0;
      reqs.forEach((r, i) => {
        if (this.orderPaid(r)) return;
        const due = this.orderDue(r) || 0, amt = i === reqs.length - 1 ? Math.max(0, left) : Math.min(due, left);
        left -= amt;
        const got = this.paidSale(r, amt, cidBase + '-' + r.id, (method === 'online' ? 'Paid online with Stripe' : 'Paid ' + how) + ', team order ' + ref, method);
        if (got.fresh) { n++; this.sql.exec('UPDATE sales SET receipt_at = ? WHERE id = ?', Date.now(), got.x.id); }
      });
      if (!n) return null;
      const buyer = this.row('SELECT * FROM customers WHERE id = ?', t.buyer), money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
      this.log(null, 'sale', (buyer ? buyer.name : 'A customer') + ' paid team order ' + ref + ' ' + how + ': ' + money(total) + ' for ' + reqs.length + ' cards', ref);
      if (method === 'online') this.notifyOwner('Paid online: ' + ref, (buyer ? buyer.name : 'A customer') + ' paid ' + money(total) + ' for ' + reqs.length + ' × ' + this.teamItemName(t) + ' (' + t.name + '). Make them when you\'re ready.', '/dev/#open=req:' + (reqs[0] || {}).id);
      if (buyer && buyer.email && this.mailOn()) this.later(this.mail(buyer.email, 'Your Etchwell receipt: ' + ref, 'Thanks for your order.\n\n' + reqs.map(r => this.teamItemName(t) + ' for ' + r.name).join('\n') + '\n\nPaid ' + money(total) + ' ' + how + ' on ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) + '\nTeam order ' + ref + ' (' + t.name + ')\n\nIf a tag stops working within a year, we replace it free.\n\nEtchwell'));
      return true;
    },
    // ---- "I paid": a customer says they sent it by Cash App; nothing counts as paid until the owner confirms
    async claimTarget(request, ref, claims) {
      const who = await this.customer(request), tm = /^T-(\d{1,8})$/.exec(ref), rm = /^R-(\d{1,8})$/.exec(ref);
      if (tm) { const t = this.row("SELECT * FROM teams WHERE id = ? AND status = 'sent'", Number(tm[1])); return t && who && t.buyer === who.id ? { kind: 'team', t } : null; }
      const r = rm && this.row('SELECT * FROM requests WHERE id = ?', Number(rm[1]));
      if (!r || r.team) return null;
      if (who && r.customer === who.id) return { kind: 'order', r };
      if (r.claim) for (const c of (claims || []).slice(0, 20)) if (await sha256(String(c)) === r.claim) return { kind: 'order', r };
      return null;
    },
    pendingClaims() {
      const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
      const orders = this.rows("SELECT * FROM requests WHERE paid_claim_at IS NOT NULL AND status != 'dismissed' ORDER BY paid_claim_at").filter(r => !this.orderPaid(r)).map(r => ({ kind: 'order', id: r.id, ref: 'R-' + String(r.id).padStart(4, '0'), who: r.contact_name, what: r.item === 'change' ? 'A change to ' + r.name : r.item === 'plus' ? 'Page styles' : (r.qty > 1 ? r.qty + ' × ' : '') + (r.item ? this.productName(r.item) : 'Their order'), amount: this.orderDue(r) || 0, method: r.paid_claim_method || 'cashapp', at: r.paid_claim_at }));
      const teams = this.rows("SELECT * FROM teams WHERE paid_claim_at IS NOT NULL AND status = 'sent' ORDER BY paid_claim_at").filter(t => this.teamDue(t) > 0).map(t => ({ kind: 'team', id: t.id, ref: this.teamRef(t.id), who: (this.row('SELECT name FROM customers WHERE id = ?', t.buyer) || {}).name || 'The buyer', what: 'Team order for ' + t.name, amount: this.teamDue(t), method: 'cashapp', at: t.paid_claim_at }));
      return orders.concat(teams).map(x => Object.assign(x, { text: x.who + ' says they paid ' + money(x.amount) + ' for ' + x.ref + ' by ' + (x.method === 'cash' ? 'cash' : 'Cash App') }));
    },
    claimDecide(kind, id, yes, me) {
      const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)), now = Date.now();
      if (kind === 'team') {
        const t = this.row('SELECT * FROM teams WHERE id = ?', id); if (!t || !t.paid_claim_at) return 'There\'s no payment waiting to be checked on that order.';
        const due = this.teamDue(t), buyer = this.row('SELECT * FROM customers WHERE id = ?', t.buyer);
        this.sql.exec('UPDATE teams SET paid_claim_at = NULL WHERE id = ?', t.id);
        if (yes) { this.recordTeamPaid(t, due, 'claim-' + t.paid_claim_at, 'cashapp'); this.log(me.id, 'sale', 'Confirmed ' + money(due) + ' by Cash App for team order ' + this.teamRef(t.id), this.teamRef(t.id)); if (buyer) this.notifyCustomer(buyer.id, 'Payment received', 'Thanks, we got your ' + money(due) + ' for ' + this.teamRef(t.id) + ' (' + t.name + ').', '/account/#teams'); }
        else { this.log(me.id, 'sale', 'Hadn\'t received the payment for team order ' + this.teamRef(t.id) + ' yet', this.teamRef(t.id)); if (buyer) this.notifyCustomer(buyer.id, 'We haven\'t seen your payment yet', 'We couldn\'t find your ' + money(due) + ' for ' + this.teamRef(t.id) + ' yet. If you sent it, check it went to $sadrider07 with ' + this.teamRef(t.id) + ' in the note, then tap I\'ve paid again.', '/account/#teams'); }
        return null;
      }
      const r = this.row('SELECT * FROM requests WHERE id = ?', id); if (!r || !r.paid_claim_at) return 'There\'s no payment waiting to be checked on that order.';
      const ref = 'R-' + String(r.id).padStart(4, '0'), due = this.orderDue(r) || 0, method = r.paid_claim_method || 'cashapp';
      this.sql.exec('UPDATE requests SET paid_claim_at = NULL, paid_claim_method = NULL WHERE id = ?', r.id);
      const tell = (title, body) => { if (r.customer) this.notifyCustomer(r.customer, title, body, '/account/'); else if (r.contact_email && this.mailOn()) this.later(this.mail(r.contact_email, title, body + '\n\nEtchwell')); };
      if (!yes) {
        this.log(me.id, 'sale', 'Hadn\'t received the payment for ' + ref + ' yet', 'R' + r.id);
        tell('We haven\'t seen your payment yet', 'We couldn\'t find your ' + money(due) + ' for ' + ref + ' yet. If you sent it, check it went to $sadrider07 with ' + ref + ' in the note, then tap I\'ve paid again.');
        return null;
      }
      const got = this.paidSale(r, due, 'claim-' + r.id + '-' + r.paid_claim_at, method === 'cash' ? 'Paid in cash' : 'Paid by Cash App', method);
      if (got.fresh) {
        this.log(me.id, 'sale', 'Confirmed ' + money(due) + (method === 'cash' ? ' in cash' : ' by Cash App') + ' for ' + ref + ' (' + (r.contact_name || 'customer') + ')', 'S' + got.x.id);
        if (['change', 'plus'].includes(r.item) && r.card_code && r.status !== 'done') { const c = this.row('SELECT * FROM cards WHERE code = ?', r.card_code); if (c) this.applyChange(r, c, me.id); }   // paid: their change goes on now
        this.later(this.sendReceipt(got.x.id));
        this.rewardReferral(r.id);
      }
      tell('Payment received', 'Thanks, we got your ' + money(due) + ' for ' + ref + '.' + (['change', 'plus'].includes(r.item) ? ' It\'s on your tag now.' : ''));
      return null;
    },
    // A paid Checkout session: recorded once, however many times Stripe or the customer's browser tells us.
    recordPayment(s) {
      if (!s || s.payment_status !== 'paid') return null;
      if ((s.metadata || {}).checkout) return this.completeCheckout(s);   // a store checkout: the order is made now that it's paid
      if ((s.metadata || {}).team) { const t = this.row('SELECT * FROM teams WHERE id = ?', Number(s.metadata.team)); return t ? this.recordTeamPayment(s, t) : null; }
      const r = this.row('SELECT * FROM requests WHERE id = ?', Number((s.metadata || {}).request || s.client_reference_id));
      if (!r) return null;
      const cid = 'stripe-' + s.id, got = this.paidSale(r, s.amount_total || 0, cid, 'Paid online with Stripe');
      if (!got.fresh) return got.x;
      const change = ['change', 'plus'].includes(r.item);
      const x = got.x, ref = 'R-' + String(r.id).padStart(4, '0');
      this.log(null, 'sale', (r.contact_name || 'A customer') + ' paid ' + ref + ' online: $' + ((s.amount_total || 0) / 100).toFixed(2), 'S' + x.id);
      this.notifyOwner('Paid online: ' + ref, (r.contact_name || 'A customer') + ' paid $' + ((s.amount_total || 0) / 100).toFixed(2) + (change ? '. Their change is on their tag.' : '. Make it when you\'re ready.'), '/dev/#open=req:' + r.id);
      if (change && r.card_code && r.status !== 'done') { const c = this.row('SELECT * FROM cards WHERE code = ?', r.card_code); if (c) this.applyChange(r, c, 0); }   // paid: their change goes on now
      this.later(this.sendReceipt(x.id));
      this.rewardReferral(r.id);
      return x;
    },
    async stripeSigned(request, raw) {
      const head = request.headers.get('stripe-signature') || '', t = (/(?:^|,)t=(\d+)/.exec(head) || [])[1], sigs = [...head.matchAll(/(?:^|,)v1=([0-9a-f]{64})/g)].map(m => m[1]);
      if (!t || !sigs.length || !this.stripeHook() || Math.abs(Date.now() / 1000 - Number(t)) > 600) return false;
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(this.stripeHook()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
      return sigs.some(s => s.length === mac.length && [...s].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ mac.charCodeAt(i)), 0) === 0);
    },
    faqOut(x) { return { id: x.id, topic: x.topic, q: x.q, a: x.a, product: x.product, hidden: !!x.hidden, sort: x.sort }; },
    // ---- reviews
    reviewTags(customerId) {   // their own tags that are set up: what a review can be about
      return this.rows("SELECT c.code, c.num, c.name, c.type, c.item FROM owners o JOIN cards c ON c.code = o.code WHERE o.customer = ? AND o.role IN ('owner', 'gift') AND c.state = '' AND c.alias_of IS NULL ORDER BY c.created_at DESC", customerId)
        .map(c => ({ code: c.code, num: c.num, name: c.name, product: this.reviewProduct(c), productName: this.reviewProductName(c) }));
    },
    reviewProduct(c) {   // what it is: set on the tag, else from its sale or order, else what its kind usually comes as
      const p = c.item || (this.row('SELECT product FROM sales WHERE card_code = ? ORDER BY id DESC', c.code) || {}).product || (this.row("SELECT item FROM requests WHERE card_code = ? AND item != '' AND item != 'change' ORDER BY id DESC", c.code) || {}).item;
      return p && p !== 'change' && p !== 'plus' ? p : ({ p: 'pettag', t: 'tipband', f: 'iffound', m: 'lifeline', g: 'gift', u: 'fun' })[c.type] || 'card';
    },
    reviewProductName(c) { const p = this.reviewProduct(c); return p === 'card' && REVIEW_CARD[c.type] ? REVIEW_CARD[c.type] : this.productName(p); },
    reviewOut(x, staff) {
      const o = { id: x.id, stars: x.stars, text: x.text, name: x.name, product: x.product, productName: x.code ? (c => c ? this.reviewProductName(c) : this.productName(x.product))(this.row('SELECT type, item, code FROM cards WHERE code = ?', x.code)) : this.productName(x.product), reply: x.reply, at: x.approved_at || x.created_at };
      if (staff) Object.assign(o, { status: x.status, createdAt: x.created_at, updatedAt: x.updated_at, code: x.code, num: x.code ? (this.row('SELECT num FROM cards WHERE code = ?', x.code) || {}).num || '' : '', account: (c => c ? { id: c.id, name: c.name } : null)(this.row('SELECT id, name FROM customers WHERE id = ?', x.customer)) });
      return o;
    },
    reviewMine(customerId) {
      const x = this.row('SELECT * FROM reviews WHERE customer = ?', customerId), tags = this.reviewTags(customerId);
      if (!x && !tags.length) return null;
      return { tags, mine: x ? Object.assign(this.reviewOut(x), { status: x.status, code: x.code }) : null };
    },
    accountMessages(c) {   // their conversations with us, newest first (what they sent from the contact form while logged in, too)
      return this.rows('SELECT * FROM messages WHERE customer = ? ORDER BY COALESCE(last_at, created_at) DESC LIMIT 30', c.id).map(x => ({ id: x.id, ref: x.request_id ? 'R-' + String(x.request_id).padStart(4, '0') : '', topic: x.topic, thread: this.messageThread(x) }));
    },
    messageThread(x) {
      const notes = this.rows('SELECT who, body, at FROM message_notes WHERE message = ? ORDER BY id', x.id);
      if (!notes.length && x.reply) notes.push({ who: 'us', body: x.reply, at: x.replied_at });   // answered before threads existed
      return [{ who: 'them', body: x.body, at: x.created_at }].concat(notes);
    },
    messageOut(x) {
      const c = x.customer ? this.row('SELECT id, name, email FROM customers WHERE id = ?', x.customer) : null, thread = this.messageThread(x);
      return { id: x.id, name: x.name, email: x.email, phone: x.phone, topic: x.topic, body: x.body, account: c ? { id: c.id, name: c.name } : null, createdAt: x.created_at, readAt: x.read_at, doneAt: x.done_at, repliedAt: x.replied_at, reply: x.reply,
        ref: x.request_id ? 'R-' + String(x.request_id).padStart(4, '0') : '', requestId: x.request_id || null, thread, lastAt: thread[thread.length - 1].at, lastWho: thread[thread.length - 1].who,
        draft: x.draft || '', draftAt: x.draft ? x.draft_at : null, draftOld: !!x.draft && thread[thread.length - 1].at > (x.draft_for || 0),
        draftDeleted: !x.draft && !!x.draft_for && thread[thread.length - 1].at <= x.draft_for };
    },
    setting(k, fallback) { const r = this.row('SELECT v FROM settings WHERE k = ?', k); return r ? JSON.parse(r.v) : fallback; },
    putSetting(k, v) { this.sql.exec('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); },
    ordering() { return this.setting('ordering', true) !== false; },
    announceNow() {
      const a = this.setting('announce', null);
      return a && a.on && a.text && !(a.until && a.until < Date.now()) ? { text: a.text, link: a.link || '' } : null;
    },
    // ---- who's on the site: each open page says hello every 30 seconds; kept in memory only, nothing stored
    liveNow() {
      const live = this.live || (this.live = new Map()), now = Date.now(), pages = {};
      for (const [id, x] of live) { if (now - x.at > 75000) live.delete(id); else pages[x.page] = (pages[x.page] || 0) + 1; }
      return { count: live.size, pages: Object.entries(pages).map(([page, n]) => ({ page, n })).sort((a, b) => b.n - a.n) };
    },
    // Emails to everyone who asked to hear about something (ordering opening, a product back in stock), once each.
    async tellWaiting(kind, subject, text, skip) {   // skip: emails already told another way (their cart)
      const list = this.rows('SELECT id, email FROM notify WHERE kind = ? AND sent_at IS NULL ORDER BY id LIMIT 500', kind);
      if (!list.length || !this.mailOn()) return 0;
      let n = 0;
      for (const x of list) {
        if (skip && skip.includes(String(x.email).toLowerCase())) { this.sql.exec('UPDATE notify SET sent_at = ? WHERE id = ?', Date.now(), x.id); continue; }
        if (await this.mail(x.email, subject, text)) { this.sql.exec('UPDATE notify SET sent_at = ? WHERE id = ?', Date.now(), x.id); n++; }
      }
      return n;
    },

    // ---- public: no sign-in
    async siteApi(request, url, path, method) {
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      if (method === 'GET' && path === '/api/site') {
        const live = this.liveNow().count;
        return J({ ordering: this.ordering(), announce: this.announceNow(), live: live >= 5 ? live : 0, payOnline: this.payOnline(), shipping: this.shippingNow(), store: this.storeNow() ? { tax: this.taxNow(), taxRate: 6.5 } : null, taxRate: this.taxOn() ? 6.5 : 0 });
      }
      // ---- paying online: start a Stripe Checkout for an order (theirs: by account, or the claim this browser holds)
      if (method === 'POST' && path === '/api/pay') {
        if (!this.payOnline()) return F(400, 'Paying online isn\'t switched on yet. Pay by cash or Cash App.');
        const b = await readJson() || {}, id = Number((/^R-(\d{1,8})$/.exec(str(b.ref, 12)) || [])[1]), r = id && this.row('SELECT * FROM requests WHERE id = ?', id);
        const tid = Number((/^T-(\d{1,8})$/.exec(str(b.ref, 12)) || [])[1]);
        if (tid) {
          const who = await this.customer(request), t = this.row("SELECT * FROM teams WHERE id = ? AND status = 'sent'", tid);
          if (!t || !who || t.buyer !== who.id) return F(404, 'We couldn\'t find that team order in your account.');
          try { const c = await this.teamCheckout(t); return c.url ? J({ url: c.url }) : F(400, c.why); } catch (e) { return F(502, 'Card payments aren\'t answering right now. Try again in a minute, or pay by cash or Cash App.'); }
        }
        const who = await this.customer(request), claims = Array.isArray(b.claims) ? b.claims.slice(0, 20).map(c => String(c)) : [];
        let mine = !!r && !!who && r.customer === who.id;
        if (r && !mine && r.claim) for (const c of claims) if (await sha256(c) === r.claim) { mine = true; break; }
        if (!r || !mine) return F(404, 'We couldn\'t find that order in your account or on this phone.');
        try { const c = await this.checkout(r); return c.url ? J({ url: c.url }) : F(400, c.why); } catch (e) { return F(502, 'Card payments aren\'t answering right now. Try again in a minute, or pay by cash or Cash App.'); }
      }
      // "I paid": the customer says they sent it; the owner is asked to confirm before anything counts as paid
      if (method === 'POST' && path === '/api/paid-claim') {
        const b = await readJson() || {}, ref = str(b.ref, 12), how = b.method === 'cash' ? 'cash' : 'cashapp';
        if (this.limited('paidclaim:' + await this.ipKey(request), 10, 3600000)) return F(429, 'You\'ve told us a few times already. We\'ll check and let you know.');
        const x = await this.claimTarget(request, ref, Array.isArray(b.claims) ? b.claims : []);
        if (!x) return F(404, 'We couldn\'t find that order in your account or on this phone.');
        const money = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
        if (x.kind === 'team') {
          const due = this.teamDue(x.t); if (!due) return F(400, 'This order is paid already. Thank you.');
          if (!x.t.paid_claim_at) { this.sql.exec('UPDATE teams SET paid_claim_at = ? WHERE id = ?', Date.now(), x.t.id); this.notifyOwner('Check Cash App: ' + this.teamRef(x.t.id), ((this.row('SELECT name FROM customers WHERE id = ?', x.t.buyer) || {}).name || 'A customer') + ' says they paid ' + money(due) + ' for ' + this.teamRef(x.t.id) + '. Confirm it or say it hasn\'t come through.', '/dev/#go=today'); }
          return J({ ok: true, waiting: true });
        }
        const r = x.r, due = this.orderDue(r);
        if (r.status === 'dismissed') return F(400, 'This order was cancelled.');
        if (this.orderPaid(r)) return F(400, 'This order is paid already. Thank you.');
        if (!due) return F(400, r.qty > 1 ? 'We\'ll confirm the total with you first.' : 'There\'s nothing to pay on this order.');
        if (!r.paid_claim_at) {
          this.sql.exec('UPDATE requests SET paid_claim_at = ?, paid_claim_method = ? WHERE id = ?', Date.now(), how, r.id);
          this.notifyOwner('Check ' + (how === 'cash' ? 'your cash' : 'Cash App') + ': R-' + String(r.id).padStart(4, '0'), (r.contact_name || 'A customer') + ' says they paid ' + money(due) + ' for R-' + String(r.id).padStart(4, '0') + (how === 'cash' ? ' in cash' : ' by Cash App') + '. Confirm it or say it hasn\'t come through.', '/dev/#open=req:' + r.id);
          this.log(null, 'sale', (r.contact_name || 'A customer') + ' says they paid ' + money(due) + ' for R-' + String(r.id).padStart(4, '0') + '. Waiting for you to confirm.', 'R' + r.id);
        }
        return J({ ok: true, waiting: true });
      }
      // back from Stripe's page: paid? (asks Stripe too, so it shows even before Stripe's own message arrives)
      if (method === 'GET' && path === '/api/pay/status' && /^T-\d{1,8}$/.test(str(url.searchParams.get('ref'), 12))) {
        const t = this.row("SELECT * FROM teams WHERE id = ? AND status = 'sent'", Number(url.searchParams.get('ref').slice(2))), sid = str(url.searchParams.get('session'), 200);
        if (!t) return F(404, 'We couldn\'t find that order.');
        if (this.teamDue(t) && /^cs_[A-Za-z0-9_]{6,190}$/.test(sid) && this.payOnline()) { try { const s = await this.stripe('GET', '/v1/checkout/sessions/' + sid); if (Number((s.metadata || {}).team) === t.id) this.recordPayment(s); } catch (e) { } }
        const o = this.teamOut(t), paidSum = (this.row("SELECT COALESCE(SUM(s.price), 0) AS n FROM sales s JOIN requests r ON r.id = s.request_id WHERE r.team = ? AND s.paid = 1", t.id) || {}).n;
        return J({ ref: o.ref, paid: o.paid, amount: o.paid ? paidSum : o.due, change: false, account: true, team: true });
      }
      if (method === 'GET' && path === '/api/pay/status') {
        const id = Number((/^R-(\d{1,8})$/.exec(str(url.searchParams.get('ref'), 12)) || [])[1]), r = id && this.row('SELECT * FROM requests WHERE id = ?', id), sid = str(url.searchParams.get('session'), 200);
        if (!r) return F(404, 'We couldn\'t find that order.');
        if (!this.orderPaid(r) && /^cs_[A-Za-z0-9_]{6,190}$/.test(sid) && this.payOnline()) { try { const s = await this.stripe('GET', '/v1/checkout/sessions/' + sid); if (Number((s.metadata || {}).request || s.client_reference_id) === r.id) this.recordPayment(s); } catch (e) { } }
        const sale = this.row('SELECT price, paid_at FROM sales WHERE request_id = ? AND paid = 1 ORDER BY id DESC', r.id);
        return J({ ref: 'R-' + String(r.id).padStart(4, '0'), paid: !!sale, amount: sale ? sale.price : this.orderDue(r), change: ['change', 'plus'].includes(r.item), account: !!r.customer });
      }
      // Stripe's own message that a payment went through (signed with the webhook secret)
      if (method === 'POST' && path === '/api/stripe') {
        const raw = await request.text();
        if (!(await this.stripeSigned(request, raw))) return F(400, 'Not signed');
        let ev; try { ev = JSON.parse(raw); } catch { return F(400, 'Bad body'); }
        if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') this.recordPayment(ev.data && ev.data.object);
        if (ev.type === 'account.updated' && ev.data && ev.data.object && this.setting('stripeKey', '')) {   // Stripe finished (or paused) checking the account
          const ready = !!ev.data.object.charges_enabled, was = this.setting('stripeReady', false);
          this.putSetting('stripeReady', ready);
          if (ready && !was) this.notifyOwner('Card payments are on', 'Stripe finished checking your account. The site now offers paying by card.', '/dev/#go=settings');
        }
        return J({ received: true });
      }
      if (method === 'POST' && path === '/api/presence') {
        const b = await readJson() || {}, id = str(b.id, 40), page = str(b.page, 80);
        if (!/^[a-z0-9]{8,40}$/.test(id) || !/^\/[a-z0-9/_.-]*$/i.test(page)) return J({ ok: false });
        const viewer = await this.customer(request);
        if (viewer && viewer.id === this.ownerAccount()) return J({ ok: true });   // the owner, signed in to his own account: not a visitor
        const live = this.live || (this.live = new Map());
        if (live.size < 5000 || live.has(id)) live.set(id, { page, at: Date.now() });
        return J({ ok: true });
      }
      // a code typed in Build your card: is it good, and how much off?
      let cm = /^\/api\/codes\/([A-Za-z0-9-]{1,24})$/.exec(path);
      if (method === 'GET' && cm) {
        const who = await this.customer(request), item = str(url.searchParams.get('item'), 30), qty = Math.max(1, Math.min(99, Number(url.searchParams.get('qty')) || 1));
        const prod = this.settings().products.find(p => p.id === item), plusProd = this.settings().products.find(p => p.id === 'plus');
        const total = prod ? prod.now * qty + (url.searchParams.get('plus') === '1' ? (plusProd ? plusProd.now : 500) : 0) : 0;
        const chk = this.checkCode(cm[1], { customer: who ? who.id : null, email: url.searchParams.get('email') || (who ? who.email : ''), total, founder: !!who && who.id === this.ownerAccount(), credit: url.searchParams.get('credit') === '1' });
        const bulk = prod && !(who && who.id === this.ownerAccount()) ? this.sameCardOff(item, qty, prod.now) * qty : 0;   // five or more of the same card, if this order is
        if (chk.ok && chk.kind !== 'gift' && bulk && chk.off <= bulk) return J({ code: chk.code, kind: chk.kind, off: 0, label: chk.label, skipped: true, bulk });
        if (chk.ok && chk.kind === 'gift' && bulk) { const g = this.checkCode(cm[1], { customer: who ? who.id : null, email: url.searchParams.get('email') || (who ? who.email : ''), total: total - bulk, credit: url.searchParams.get('credit') === '1' }); return J({ code: g.code, kind: g.kind, off: g.off, label: g.label }); }
        return chk.ok ? J(Object.assign({ code: chk.code, kind: chk.kind, off: chk.off, label: chk.label }, bulk ? { beatsBulk: bulk } : {})) : F(400, chk.why);
      }
      if (method === 'GET' && path === '/api/faq') return J({ faqs: this.rows('SELECT * FROM faqs WHERE hidden = 0 ORDER BY sort, id').map(x => this.faqOut(x)) });
      // the contact form: lands in the dev side's inbox, with an alert
      // ---- team orders: a link for each person to fill in their own card (no login needed), then one order and one payment
      let tm = /^\/api\/team\/slot\/([A-Za-z0-9]{12})$/.exec(path);
      if (tm && (method === 'GET' || method === 'POST')) {
        const slot = this.row('SELECT * FROM team_slots WHERE token = ?', tm[1]), t = slot && this.row('SELECT * FROM teams WHERE id = ?', slot.team);
        if (!slot || !t || t.status === 'cancelled') return F(404, 'This link isn\'t part of a team order any more. Ask whoever sent it for a new one.');
        const buyer = this.row('SELECT name FROM customers WHERE id = ?', t.buyer) || { name: '' }, first = String(buyer.name).trim().split(/\s+/)[0];
        const out = () => { const x = this.row('SELECT * FROM team_slots WHERE token = ?', slot.token); return { type: t.type, item: t.item, itemName: this.teamItemName(t), team: t.name, buyer: first, label: x.label, name: x.name, payload: x.payload, cover: x.cover, filled: !!x.filled_at, status: t.status }; };
        if (method === 'GET') return J({ slot: out() });
        if (t.status !== 'open') return F(409, first + ' has sent this order already, so cards can\'t be changed here. Ask them if something needs fixing.');
        if (this.limited('teamfill:' + await this.ipKey(request), 40, 3600000)) return F(429, 'Lots of saves from this connection. Try again in a bit.');
        const b = await readJson() || {}, name = str(b.name, h.MAX_NAME), payload = String(b.payload || ''), cover = str(b.cover, 20).replace(/[^a-z]/g, '');
        if (!name) return F(400, 'Fill in the name for the card.');
        if (!payload || payload.length > h.MAX_PAYLOAD) return F(400, 'Your answers are too long. Please shorten them.');
        const now = Date.now(), first_fill = !slot.filled_at;
        this.sql.exec('UPDATE team_slots SET name = ?, payload = ?, cover = ?, filled_at = COALESCE(filled_at, ?), updated_at = ? WHERE token = ?', name, payload, cover, now, now, slot.token);
        if (first_fill) {
          const c = this.row('SELECT * FROM customers WHERE id = ?', t.buyer), done = (this.row('SELECT COUNT(*) AS n FROM team_slots WHERE team = ? AND filled_at IS NOT NULL', t.id) || {}).n, size = (this.row('SELECT COUNT(*) AS n FROM team_slots WHERE team = ?', t.id) || {}).n;
          if (c) this.later(this.tell(c, name + ' filled in their card', name + ' filled in their ' + this.teamItemName(t).toLowerCase() + ' for ' + t.name + '. ' + done + ' of ' + size + ' are done.' + (done === size ? ' Everyone\'s in, so you can send the order.' : ''), '/account/#teams'));
        }
        return J({ ok: true, slot: out() });
      }
      if (path === '/api/teams' || path.startsWith('/api/teams/')) {
        const who = await this.customer(request);
        if (!who) return F(401, 'Log in to make a team order.');
        const TEAM_OFF = /^(change|plus|plusyear|plusmonth|shopyear|shopmonth|careyear|caremonth)$/;
        if (method === 'POST' && path === '/api/teams') {
          const b = await readJson() || {}, type = str(b.type, 2), item = str(b.item, 30), name = str(b.name, 60), size = Number(b.size), labels = Array.isArray(b.labels) ? b.labels.slice(0, 50).map(x => str(x, 40)) : [];
          const prod = this.settings().products.find(x => x.id === item && !x.hidden);
          if (!(type in h.TYPE_DIGIT)) return F(400, 'Choose what everyone is getting.');
          if (!prod || TEAM_OFF.test(item) || !(KIND_ITEMS[type] || []).includes(item)) return F(400, 'Choose what everyone is getting.');
          if (!name) return F(400, 'Give the order a name, like your team or company.');
          if (!(Number.isInteger(size) && size >= 2 && size <= 50)) return F(400, 'A team order is for 2 to 50 people.');
          if (this.limited('teams:' + who.id, 10, 3600000)) return F(429, 'You\'ve started a few team orders already. Try again in a bit.');
          const now = Date.now();
          this.sql.exec('INSERT INTO teams (buyer, type, item, name, created_at) VALUES (?, ?, ?, ?, ?)', who.id, type, item, name, now);
          const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
          for (let i = 0; i < size; i++) this.sql.exec('INSERT INTO team_slots (token, team, sort, label) VALUES (?, ?, ?, ?)', this.newSlotToken(), id, i, labels[i] || '');
          this.log(null, 'request', who.name + ' started team order ' + this.teamRef(id) + ' (' + name + '): ' + size + ' × ' + this.productName(item), this.teamRef(id));
          return J({ team: this.teamOut(this.row('SELECT * FROM teams WHERE id = ?', id), true) }, 201);
        }
        const mm = /^\/api\/teams\/(\d+)(?:\/(slots|send|cancel))?(?:\/([A-Za-z0-9]{12}))?$/.exec(path), t = mm && this.row('SELECT * FROM teams WHERE id = ? AND buyer = ?', Number(mm[1]), who.id);
        if (!t || t.status === 'cancelled') return F(404, 'That team order isn\'t in your account.');
        const back = () => J({ team: this.teamOut(this.row('SELECT * FROM teams WHERE id = ?', t.id), true) });
        if (method === 'GET' && !mm[2]) return back();
        if (t.status !== 'open') return F(409, 'This team order has been sent, so it can\'t be changed here. Use Contact us if something needs fixing.');
        if (mm[2] === 'slots' && method === 'POST' && !mm[3]) {
          const n = (this.row('SELECT COUNT(*) AS n, MAX(sort) AS s FROM team_slots WHERE team = ?', t.id) || {});
          if (n.n >= 50) return F(400, 'A team order is for up to 50 people.');
          const b = await readJson() || {};
          this.sql.exec('INSERT INTO team_slots (token, team, sort, label) VALUES (?, ?, ?, ?)', this.newSlotToken(), t.id, (n.s == null ? -1 : n.s) + 1, str(b.label, 40));
          return back();
        }
        if (mm[2] === 'slots' && mm[3] && (method === 'PUT' || method === 'DELETE')) {
          const slot = this.row('SELECT * FROM team_slots WHERE token = ? AND team = ?', mm[3], t.id);
          if (!slot) return F(404, 'That person isn\'t on this order any more.');
          if (method === 'PUT') { const b = await readJson() || {}; this.sql.exec('UPDATE team_slots SET label = ? WHERE token = ?', str(b.label, 40), slot.token); return back(); }
          if ((this.row('SELECT COUNT(*) AS n FROM team_slots WHERE team = ?', t.id) || {}).n <= 1) return F(400, 'Keep at least one person, or cancel the order.');
          this.sql.exec('DELETE FROM team_slots WHERE token = ?', slot.token);
          return back();
        }
        if (mm[2] === 'cancel' && method === 'POST') { this.sql.exec("UPDATE teams SET status = 'cancelled', cancelled_at = ? WHERE id = ?", Date.now(), t.id); return J({ ok: true }); }
        if (mm[2] === 'send' && method === 'POST') {
          const b = await readJson() || {}, note = str(b.note, 500), prod = this.settings().products.find(x => x.id === t.item && !x.hidden);
          const slots = this.rows('SELECT * FROM team_slots WHERE team = ? AND filled_at IS NOT NULL ORDER BY sort', t.id);
          if (!this.ordering()) return J({ error: 'We\'ve paused new orders for a little while. Your team\'s cards are saved; send it when ordering opens.', paused: true }, 503);
          if (!prod) return F(400, 'That product isn\'t on offer any more. Contact us and we\'ll sort it out.');
          if (prod.out) return J({ error: prod.name + ' is sold out right now. Everyone\'s cards are saved; send it when it\'s back.', soldOut: true }, 409);
          if (!slots.length) return F(400, 'Nobody has filled in their card yet. Share the links first.');
          // with the store on, the team pays first: the orders go out once it's paid
          if (this.storeNow()) {
            const units = slots.length * this.perOf(t.item), left = this.stockable(t.item) ? this.leftFor(t.item) : null;
            if (left != null && left * this.perOf(t.item) < units) return J({ error: left ? 'We only have ' + left + ' in stock right now, and your team has ' + slots.length + '. Everyone\'s cards are saved; send it when we\'ve made more.' : prod.name + ' is sold out right now. Everyone\'s cards are saved; send it when it\'s back.', soldOut: !left }, 409);
            const tt = this.teamTotal(t, slots), buyer = this.row('SELECT * FROM customers WHERE id = ?', who.id) || {};
            if (tt.total > 0) {
              const ck = await this.startCheckout('team', { note, buyer: who.id }, tt, buyer.email, this.teamRef(t.id) + ': ' + slots.length + ' × ' + this.teamItemName(t) + ' (' + t.name + ')', { team: t.id, units: this.stockable(t.item) ? { [this.poolOf(t.item)]: units } : {} });
              if (ck.error) return F(502, ck.error);
              return J({ checkout: ck.url });
            }
          }
          this.sendTeamOrders(t, note, { tax: this.taxOn() });
          return back();
        }
        return F(404, 'Not found');
      }
      // ---- reviews: the approved ones for the site; an account writes, changes or removes its own
      if (method === 'GET' && path === '/api/reviews') {
        const list = this.rows("SELECT * FROM reviews WHERE status = 'approved' ORDER BY approved_at DESC, id DESC LIMIT 200").map(x => this.reviewOut(x));
        return J({ reviews: list, count: list.length, avg: list.length ? Math.round(list.reduce((a, x) => a + x.stars, 0) / list.length * 10) / 10 : 0 });
      }
      if (path === '/api/account/review' && (method === 'POST' || method === 'DELETE')) {
        const who = await this.customer(request);
        if (!who) return F(401, 'Log in to write a review.');
        if (method === 'DELETE') { this.sql.exec('DELETE FROM reviews WHERE customer = ?', who.id); return J({ ok: true, review: this.reviewMine(who.id) }); }
        const b = await readJson() || {}, tags = this.reviewTags(who.id), stars = Math.round(Number(b.stars)), text = str(b.text, 600), name = str(b.name, 40);
        if (!tags.length) return F(400, 'You can write a review once your tag is made and set up.');
        if (!(stars >= 1 && stars <= 5)) return F(400, 'Pick how many stars.');
        if (text.length < 10) return F(400, 'Write a little about it (a sentence or two).');
        if (!name) return F(400, 'Add the name to show with it.');
        if (/https?:\/\/|www\./i.test(text)) return F(400, 'Leave links out of the review.');
        if (this.limited('review:' + who.id, 10, 3600000)) return F(429, 'You\'ve changed it a few times already. Try again in a bit.');
        const tag = tags.find(t => t.code === b.code) || tags[0], now = Date.now(), had = this.row('SELECT * FROM reviews WHERE customer = ?', who.id);
        if (had && had.stars === stars && had.text === text && had.name === name && had.code === tag.code) return J({ ok: true, review: this.reviewMine(who.id) });
        if (had) this.sql.exec("UPDATE reviews SET code = ?, product = ?, stars = ?, text = ?, name = ?, status = 'new', updated_at = ?, approved_at = NULL WHERE id = ?", tag.code, tag.product, stars, text, name, now, had.id);
        else this.sql.exec('INSERT INTO reviews (customer, code, product, stars, text, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', who.id, tag.code, tag.product, stars, text, name, now, now);
        const id = had ? had.id : (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        this.notifyOwner(had ? 'Review changed: ' + stars + ' stars' : 'New review: ' + stars + ' stars', name + ': ' + text.slice(0, 110), '/dev/#open=rev:' + id);
        this.log(null, 'review', (had ? 'Review changed by ' : 'Review from ') + who.name + ' (' + stars + ' stars). It shows once you approve it.', 'V' + id);
        return J({ ok: true, review: this.reviewMine(who.id) });
      }
      // ---- an account's own messages: ask about an order, or answer our reply (it shows in their account)
      let am = /^\/api\/account\/messages(?:\/(\d+)\/reply)?$/.exec(path);
      if (am && method === 'POST') {
        const who = await this.customer(request);
        if (!who) return F(401, 'Log in to send this.');
        const b = await readJson() || {}, text = str(b.text, 2000), now = Date.now();
        if (text.length < 2) return F(400, 'Write your message.');
        if (this.limited('acctmsg:' + who.id, 20, 3600000)) return F(429, 'You\'ve sent a lot of messages in the last hour. We\'ll answer those first.');
        if (am[1]) {
          const x = this.row('SELECT * FROM messages WHERE id = ? AND customer = ?', Number(am[1]), who.id);
          if (!x) return F(404, 'That conversation isn\'t in your account.');
          if (!this.row('SELECT 1 AS y FROM message_notes WHERE message = ?', x.id) && x.reply) this.sql.exec("INSERT INTO message_notes (message, who, body, at) VALUES (?, 'us', ?, ?)", x.id, x.reply, x.replied_at || now);
          this.sql.exec("INSERT INTO message_notes (message, who, body, at) VALUES (?, 'them', ?, ?)", x.id, text, now);
          this.sql.exec('UPDATE messages SET last_at = ?, read_at = NULL, done_at = NULL WHERE id = ?', now, x.id);
          this.notifyOwner(who.name + ' replied', text.slice(0, 120), '/dev/#open=msg:' + x.id);
          this.log(null, 'message', who.name + ' replied' + (x.request_id ? ' about R-' + String(x.request_id).padStart(4, '0') : ''), 'M' + x.id);
          return J({ ok: true, messages: this.accountMessages(who) });
        }
        const rid = Number((/^R-(\d{1,8})$/.exec(str(b.ref, 12)) || [])[1]) || null, r = rid && this.row('SELECT id, customer, name, item FROM requests WHERE id = ?', rid);
        if (rid && (!r || r.customer !== who.id)) return F(404, 'That order isn\'t in your account.');
        this.sql.exec('INSERT INTO messages (name, email, phone, topic, body, customer, created_at, request_id, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', who.name, who.email || '', who.phone || '', r ? 'About R-' + String(r.id).padStart(4, '0') : 'Other', text, who.id, now, r ? r.id : null, now);
        const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        this.notifyOwner((r ? 'Question about R-' + String(r.id).padStart(4, '0') + ' from ' : 'New message from ') + who.name, text.slice(0, 120), '/dev/#open=msg:' + id);
        this.log(null, 'message', 'Message from ' + who.name + (r ? ' about R-' + String(r.id).padStart(4, '0') : ''), 'M' + id);
        return J({ ok: true, messages: this.accountMessages(who) }, 201);
      }
      if (method === 'POST' && path === '/api/contact') {
        const b = await readJson() || {};
        if (str(b.website, 200)) return J({ ok: true });   // filled in by spam robots only
        const name = str(b.name, 80), email = str(b.email, 120).toLowerCase(), phone = str(b.phone, 40), topic = str(b.topic, 40), body = str(b.message, 2000);
        if (!name) return F(400, 'Add your name.');
        if (email && !EMAIL.test(email)) return F(400, 'That email doesn\'t look right.');
        if (!email && phone.replace(/[^0-9]/g, '').length < 7) return F(400, 'Add an email or phone number so we can answer you.');
        if (body.length < 5) return F(400, 'Write your message.');
        if (this.limited('contact:' + await this.ipKey(request), 8, 3600000)) return F(429, 'You\'ve sent a few messages already. We\'ll answer those first.');
        const who = await this.customer(request), now = Date.now();
        this.sql.exec('INSERT INTO messages (name, email, phone, topic, body, customer, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', name, email, phone, topic, body, who ? who.id : null, now, now);
        const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        this.notifyOwner('New message from ' + name, body.slice(0, 120), '/dev/#open=msg:' + id);
        this.log(null, 'message', 'Message from ' + name + (topic ? ' about ' + topic.toLowerCase() : ''), 'M' + id);
        return J({ ok: true }, 201);
      }
      // "Email me when...": ordering opens again, or a sold-out product is back
      if (method === 'POST' && path === '/api/notify') {
        const b = await readJson() || {}, email = str(b.email, 120).toLowerCase(), kind = str(b.kind, 40);
        if (!EMAIL.test(email)) return F(400, 'Enter your email, like you@example.com');
        const ok = kind === 'ordering' || (/^stock:[a-z0-9]{1,30}$/.test(kind) && this.settings().products.some(p => 'stock:' + p.id === kind));
        if (!ok) return F(400, 'That isn\'t something we can email you about.');
        if (this.limited('notify:' + await this.ipKey(request), 20, 3600000)) return F(429, 'That\'s a lot of emails from here. Try again later.');
        if (!this.row('SELECT 1 AS x FROM notify WHERE kind = ? AND email = ? AND sent_at IS NULL', kind, email)) this.sql.exec('INSERT INTO notify (kind, email, created_at) VALUES (?, ?, ?)', kind, email, Date.now());
        return J({ ok: true });
      }
      return null;
    },

    // ---- the dev side
    // the team's routes: Tagsmith calls them too, from its own app, so they answer across origins (the key is the check)
    async siteStaffApi(me, owner, request, url, path, method) {
      const r = await this.siteStaffRoutes(me, owner, request, url, path, method);
      if (r) for (const [k, v] of Object.entries({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' })) r.headers.set(k, v);
      return r;
    },
    async siteStaffRoutes(me, owner, request, url, path, method) {
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      // ---- the Q&A: the owner writes it; the team can read it
      if (method === 'GET' && path === '/api/faqs') return J({ faqs: this.rows('SELECT * FROM faqs ORDER BY sort, id').map(x => this.faqOut(x)) });
      let m = /^\/api\/faqs(?:\/(\d+|order))?$/.exec(path);
      if (m && method !== 'GET') {
        if (!owner) return F(403, 'Only the owner can change the Q&A');
        const b = await readJson() || {}, now = Date.now();
        if (m[1] === 'order' && method === 'POST') {   // a new order for all of them
          const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger) : [];
          ids.forEach((id, i) => this.sql.exec('UPDATE faqs SET sort = ? WHERE id = ?', i, id));
          return J({ faqs: this.rows('SELECT * FROM faqs ORDER BY sort, id').map(x => this.faqOut(x)) });
        }
        const x = m[1] ? this.row('SELECT * FROM faqs WHERE id = ?', Number(m[1])) : null;
        if (m[1] && !x) return F(404, 'That question is gone');
        if (method === 'DELETE') { this.sql.exec('DELETE FROM faqs WHERE id = ?', x.id); this.log(me.id, 'settings', 'Deleted the question "' + x.q + '"'); return J({ ok: true }); }
        const topic = str(b.topic, 60) || 'Other', q = str(b.q, 200), a = str(b.a, 3000), product = str(b.product, 30);
        if (!q) return F(400, 'Write the question.');
        if (!a) return F(400, 'Write the answer.');
        if (product && !this.settings().products.some(p => p.id === product)) return F(400, 'Pick a product from the list, or none.');
        if (method === 'POST' && !m[1]) {
          const sort = ((this.row('SELECT MAX(sort) AS n FROM faqs') || {}).n || 0) + 1;
          this.sql.exec('INSERT INTO faqs (topic, q, a, product, sort, hidden, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', topic, q, a, product, sort, b.hidden ? 1 : 0, now, now);
          const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;   // before the log line, which inserts too
          this.log(me.id, 'settings', 'Added the question "' + q + '"');
          return J({ faq: this.faqOut(this.row('SELECT * FROM faqs WHERE id = ?', id)) }, 201);
        }
        if (method === 'PUT' && x) {
          this.sql.exec('UPDATE faqs SET topic = ?, q = ?, a = ?, product = ?, hidden = ?, updated_at = ? WHERE id = ?', topic, q, a, product, b.hidden ? 1 : 0, now, x.id);
          return J({ faq: this.faqOut(this.row('SELECT * FROM faqs WHERE id = ?', x.id)) });
        }
        return F(405, 'That can\'t be done to a question');
      }
      // ---- discount codes
      if (method === 'GET' && path === '/api/codes') return J({ codes: this.rows("SELECT * FROM codes WHERE kind <> 'referral' OR uses > 0 ORDER BY created_at DESC LIMIT 500").map(x => this.codeOut(x)), referralOff: this.referralOff() });
      m = /^\/api\/codes(?:\/([A-Z0-9-]{3,24}))?$/.exec(path);
      if (m && method !== 'GET') {
        if (!owner) return F(403, 'Only the owner can make or change codes');
        const b = await readJson() || {};
        if (method === 'POST' && !m[1]) {
          const kind = b.kind === 'gift' ? 'gift' : 'promo', code = str(b.code, 24).toUpperCase().replace(/\s+/g, '');
          if (!/^[A-Z0-9-]{3,24}$/.test(code)) return F(400, 'A code is 3 to 24 letters or numbers, like SUMMER or GIFT-25.');
          if (this.row('SELECT code FROM codes WHERE code = ?', code)) return F(400, 'There\'s a code called ' + code + ' already.');
          const cents = Math.round(Number(b.offCents) || 0), pct = Math.round(Number(b.offPct) || 0);
          if (kind === 'gift' && !(cents >= 100 && cents <= 100000)) return F(400, 'Enter what the gift code is worth, like 25.');
          if (kind === 'promo' && !(pct >= 1 && pct <= 100) && !(cents >= 50 && cents <= 100000)) return F(400, 'Enter how much off: dollars, like 5, or a percent, like 10%.');
          const usesMax = b.usesMax ? Math.round(Number(b.usesMax)) : null, ends = b.endsAt ? Number(b.endsAt) : null;
          if (usesMax !== null && !(usesMax >= 1 && usesMax <= 100000)) return F(400, 'How many times it can be used: a number, or leave it empty for no limit.');
          this.sql.exec('INSERT INTO codes (code, kind, off_cents, off_pct, balance, uses_max, once, ends_at, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            code, kind, kind === 'gift' ? cents : pct ? 0 : cents, kind === 'gift' ? 0 : pct, kind === 'gift' ? cents : null, kind === 'gift' ? null : usesMax, kind === 'gift' ? 0 : b.once === false ? 0 : 1, ends, str(b.note, 200), Date.now(), me.id);
          this.log(me.id, 'settings', 'Made the ' + (kind === 'gift' ? 'gift code ' + code + ' worth $' + (cents / 100).toFixed(2) : 'code ' + code), code);
          return J({ code: this.codeOut(this.row('SELECT * FROM codes WHERE code = ?', code)) }, 201);
        }
        const x = m[1] && this.row('SELECT * FROM codes WHERE code = ?', m[1]);
        if (!x) return F(404, 'There\'s no code called that');
        if (method === 'PUT') { this.sql.exec('UPDATE codes SET active = ? WHERE code = ?', b.active ? 1 : 0, x.code); return J({ code: this.codeOut(this.row('SELECT * FROM codes WHERE code = ?', x.code)) }); }
        if (method === 'DELETE') {
          if (x.uses) return F(400, 'It\'s been used on an order, so switch it off instead.');
          this.sql.exec('DELETE FROM codes WHERE code = ?', x.code); this.log(me.id, 'settings', 'Deleted the code ' + x.code); return J({ ok: true });
        }
      }
      if (method === 'PUT' && path === '/api/codes-referral') {
        if (!owner) return F(403, 'Only the owner can change this');
        const b = await readJson() || {}, off = Math.round(Number(b.offCents));
        if (!(off >= 100 && off <= 5000)) return F(400, 'Enter an amount from $1 to $50.');
        this.putSetting('referralOff', off); return J({ referralOff: off });
      }
      // ---- the inbox: messages from the contact form
      // ---- money at a glance: what sold today, this week and this month, what customers still owe, best sellers and
      // cards given away. The owner sees everyone's sales; someone on the team sees their own.
      // money at a glance (everyone sees their own; the owner sees the shop's), and for the owner the dev buttons' counts
      if (method === 'GET' && path === '/api/glance') return J(Object.assign(owner ? this.dockGlance(Number(url.searchParams.get('since')) || (Date.now() - 86400000)) : {}, { glance: this.glance(owner ? null : me.id, Date.now()) }));
      // ---- everything waiting on you, in one list (Tagsmith's Today; the dev side builds the same from its own data)
      if (method === 'GET' && path === '/api/today') {
        const ship = this.rows("SELECT * FROM requests WHERE ship_to IS NOT NULL AND status = 'done' AND shipped_at IS NULL ORDER BY id").map(r => ({ id: r.id, ref: 'R-' + String(r.id).padStart(4, '0'), name: r.name, who: r.contact_name, to: JSON.parse(r.ship_to), cents: r.ship_cents || 0 }));
        const handover = this.rows("SELECT s.*, r.ship_to FROM sales s LEFT JOIN requests r ON r.id = s.request_id WHERE s.status = 'made' ORDER BY s.made_at DESC LIMIT 40").filter(x => !x.ship_to).map(x => ({ id: x.id, num: x.num, who: x.customer, what: this.productName(x.product), madeAt: x.made_at, paid: !!x.paid }));
        const unpaid = this.rows('SELECT * FROM sales WHERE paid = 0 ORDER BY id DESC LIMIT 40').map(x => ({ id: x.id, num: x.num, who: x.customer, what: (x.qty > 1 ? x.qty + ' × ' : '') + this.productName(x.product), price: x.price, claimed: !!(x.request_id && (this.row('SELECT paid_claim_at FROM requests WHERE id = ?', x.request_id) || {}).paid_claim_at) }));
        return J({ claims: this.pendingClaims(), messages: this.rows('SELECT * FROM messages WHERE done_at IS NULL ORDER BY COALESCE(last_at, created_at) DESC LIMIT 50').map(x => this.messageOut(x)),
          reviews: this.rows("SELECT * FROM reviews WHERE status = 'new' ORDER BY updated_at").map(x => this.reviewOut(x, true)), ship, handover, unpaid });
      }
      // ---- shipping: the setting (owner), and marking an order shipped (anyone on the team)
      if (method === 'PUT' && path === '/api/site/shipping') {
        if (!owner) return F(403, 'Only the owner can change shipping');
        const b = await readJson() || {}, cents = v => v === '' || v == null ? null : Math.round(Number(v));
        const price = cents(b.price), freeOver = cents(b.freeOver);
        if (price != null && !(Number.isInteger(price) && price >= 0 && price <= 10000)) return F(400, 'Enter the shipping price, like 4 or 4.50.');
        if (freeOver != null && !(Number.isInteger(freeOver) && freeOver > 0 && freeOver <= 100000)) return F(400, 'Enter the free-shipping amount, like 40.');
        if (b.on && price == null) return F(400, 'Set the shipping price first.');
        this.putSetting('shipping', { on: !!b.on, price, freeOver });
        this.log(me.id, 'settings', b.on ? 'Shipping on: $' + (price / 100).toFixed(2) + (freeOver ? ', free over $' + (freeOver / 100).toFixed(2) : '') : 'Shipping off');
        return J({ shipping: this.setting('shipping', null) });
      }
      m = /^\/api\/requests\/(\d+)\/shipped$/.exec(path);
      if (m && method === 'POST') {
        const r = this.row('SELECT * FROM requests WHERE id = ?', Number(m[1]));
        if (!r || !r.ship_to) return F(404, 'That order isn\'t being shipped.');
        const b = await readJson() || {}, carrier = ['usps', 'ups', 'fedex', 'other'].includes(b.carrier) ? b.carrier : 'usps', tracking = str(b.tracking, 40).replace(/\s+/g, '');
        if (b.undo) { this.sql.exec('UPDATE requests SET shipped_at = NULL, carrier = NULL, tracking = NULL WHERE id = ?', r.id); return J({ ok: true }); }
        if (tracking && !/^[A-Za-z0-9]{6,40}$/.test(tracking)) return F(400, 'That tracking number doesn\'t look right.');
        const now = Date.now(), ref = 'R-' + String(r.id).padStart(4, '0'), link = this.trackUrl(carrier, tracking);
        this.sql.exec('UPDATE requests SET shipped_at = ?, carrier = ?, tracking = ? WHERE id = ?', now, carrier, tracking || null, r.id);
        this.log(me.id, 'request', 'Shipped ' + ref + ' (' + r.name + ')' + (tracking ? ': ' + carrier.toUpperCase() + ' ' + tracking : ''), 'R' + r.id);
        const body = 'Your ' + (r.item ? this.productName(r.item).replace(/^The /, '') : 'order') + ' (' + ref + ') is in the mail.' + (link ? ' Track it: ' + link : '');
        if (r.customer) this.notifyCustomer(r.customer, 'Your order is on its way', body, '/account/');
        else if (r.contact_email && this.mailOn()) this.later(this.mail(r.contact_email, 'Your Etchwell order is on its way', body + '\n\nEtchwell'));
        return J({ ok: true });
      }
      // ---- payments customers say they've sent: the owner confirms or denies each one
      if (method === 'GET' && path === '/api/paid-claims') return J({ claims: this.pendingClaims() });
      m = /^\/api\/paid-claims\/(order|team)\/(\d+)\/(confirm|deny)$/.exec(path);
      if (m && method === 'POST') {
        if (!owner) return F(403, 'Only the owner can confirm payments');
        const why = this.claimDecide(m[1], Number(m[2]), m[3] === 'confirm', me);
        return why ? F(409, why) : J({ ok: true, claims: this.pendingClaims() });
      }
      // ---- card payments: the owner connects Stripe by pasting its secret key once
      if (path === '/api/stripe/status' && method === 'GET') { if (!owner) return F(403, 'Only the owner can see this'); return J(await this.stripeStatus(url.searchParams.get('refresh') === '1')); }
      if (path === '/api/stripe/connect' && method === 'POST') {
        if (!owner) return F(403, 'Only the owner can connect Stripe');
        if (this.env.STRIPE_KEY) return F(400, 'Stripe is already set up through GitHub.');
        if (this.limited('stripeconnect', 10, 3600000)) return F(429, 'A few tries already. Wait a bit and try again.');
        const b = await readJson() || {}, r = await this.stripeConnect(String(b.key || '').trim());
        if (r.error) return F(400, r.error);
        this.log(me.id, 'settings', 'Connected Stripe for card payments');
        return J(await this.stripeStatus());
      }
      if (path === '/api/stripe/disconnect' && method === 'POST') {
        if (!owner) return F(403, 'Only the owner can disconnect Stripe');
        await this.stripeDisconnect(); this.log(me.id, 'settings', 'Disconnected Stripe: card payments are off');
        return J(await this.stripeStatus());
      }
      // ---- reviews: the team can read them; the owner approves, hides, replies or deletes
      if (method === 'GET' && path === '/api/reviews/all') return J({ reviews: this.rows('SELECT * FROM reviews ORDER BY updated_at DESC LIMIT 500').map(x => this.reviewOut(x, true)) });
      m = /^\/api\/reviews\/(\d+)$/.exec(path);
      if (m && (method === 'POST' || method === 'DELETE')) {
        if (!owner) return F(403, 'Only the owner can approve or change reviews');
        const x = this.row('SELECT * FROM reviews WHERE id = ?', Number(m[1]));
        if (!x) return F(404, 'That review is gone');
        if (method === 'DELETE') { this.sql.exec('DELETE FROM reviews WHERE id = ?', x.id); this.log(me.id, 'review', 'Deleted ' + x.name + '\'s review', 'V' + x.id); return J({ ok: true }); }
        const b = await readJson() || {}, now = Date.now();
        if (b.status !== undefined) {
          if (!['approved', 'hidden', 'new'].includes(b.status)) return F(400, 'Approve or hide it');
          this.sql.exec('UPDATE reviews SET status = ?, approved_at = ? WHERE id = ?', b.status, b.status === 'approved' ? (x.approved_at || now) : null, x.id);
          this.log(me.id, 'review', (b.status === 'approved' ? 'Approved ' : b.status === 'hidden' ? 'Hid ' : 'Moved back ') + x.name + '\'s review', 'V' + x.id);
        }
        if (b.reply !== undefined) this.sql.exec('UPDATE reviews SET reply = ? WHERE id = ?', str(b.reply, 400), x.id);
        return J({ review: this.reviewOut(this.row('SELECT * FROM reviews WHERE id = ?', x.id), true) });
      }
      if (method === 'GET' && path === '/api/messages') return J({ messages: this.rows('SELECT * FROM messages ORDER BY COALESCE(last_at, created_at) DESC LIMIT 300').map(x => this.messageOut(x)) });
      // Claude's drafts: saved on open messages for the owner to send, edit or delete. Nothing here reaches a customer.
      if (method === 'POST' && path === '/api/messages/drafts') {
        if (!owner) return F(403, 'Only the owner can save drafts');
        const b = await readJson() || {}, list = Array.isArray(b.drafts) ? b.drafts.slice(0, 30) : [], saved = [], skipped = [], now = Date.now();
        if (!list.length) return F(400, 'No drafts to save.');
        for (const d of list) {
          const x = this.row('SELECT * FROM messages WHERE id = ?', Number(d && d.id) || 0), text = str(d && d.text, 4000);
          if (!x) { skipped.push({ id: d && d.id, why: 'No message with that id' }); continue; }
          if (!text) { skipped.push({ id: x.id, why: 'The draft was empty' }); continue; }
          if (!x.email && !x.customer) { skipped.push({ id: x.id, why: 'They left no email and have no account, so it can only be a call or text' }); continue; }
          const t = this.messageThread(x);
          this.sql.exec('UPDATE messages SET draft = ?, draft_at = ?, draft_for = ?, done_at = NULL WHERE id = ?', text, now, t[t.length - 1].at, x.id);
          saved.push(this.messageOut(this.row('SELECT * FROM messages WHERE id = ?', x.id)));
        }
        let mailed = false;
        if (saved.length) {
          this.log(me.id, 'message', 'Drafted ' + (saved.length === 1 ? 'a reply to ' : saved.length + ' replies: ') + saved.map(x => x.name).join(', '), saved.length === 1 ? 'M' + saved[0].id : '');
          const c = b.mail === false ? null : this.row('SELECT * FROM customers WHERE id = ?', this.ownerAccount() || 0);
          if (c && c.verified_at && this.mailOn()) {
            const n = saved.length, blanks = saved.some(x => BLANK_RE.test(x.draft)), origin = this.env.SITE || 'https://etchwelltap.com';
            this.later(this.mail(c.email, n === 1 ? 'A reply to ' + saved[0].name + ' is ready' : n + ' replies are ready', 'Hi ' + c.name.split(/\s+/)[0] + ',\n\nClaude drafted ' + (n === 1 ? 'a reply' : n + ' replies') + ' to:\n' + saved.map(x => '- ' + x.name + ': ' + x.thread[x.thread.length - 1].body.replace(/\s+/g, ' ').slice(0, 80)).join('\n') + '\n\nNothing has been sent. Send, edit or delete ' + (n === 1 ? 'it' : 'them') + ' in your Inbox' + (blanks ? ' (fill in the highlighted blanks first)' : '') + ':\n' + origin + '/dev/#go=inbox'));
            mailed = true;
          }
        }
        return J({ saved, skipped, mailed });
      }
      m = /^\/api\/messages\/(\d+)(?:\/(reply|draft))?$/.exec(path);
      if (m) {
        const x = this.row('SELECT * FROM messages WHERE id = ?', Number(m[1]));
        if (!x) return F(404, 'That message is gone');
        const b = await readJson() || {}, now = Date.now();
        if (m[2] === 'draft') {
          if (method !== 'DELETE') return F(405, 'Drafts are saved by Claude and deleted here');
          const t = this.messageThread(x);   // remembered, so Claude doesn't draft it again until they write back
          this.sql.exec("UPDATE messages SET draft = '', draft_at = NULL, draft_for = ? WHERE id = ?", t[t.length - 1].at, x.id);
          this.log(me.id, 'message', 'Deleted the draft to ' + x.name, 'M' + x.id);
          return J({ message: this.messageOut(this.row('SELECT * FROM messages WHERE id = ?', x.id)) });
        }
        if (method === 'POST' && m[2] === 'reply') {
          const text = str(b.text, 4000);
          if (!text) return F(400, 'Write your reply.');
          if (BLANK_RE.test(text)) return F(400, 'Fill in the blanks in [[double brackets]] first.');
          const acct = x.customer ? this.row('SELECT * FROM customers WHERE id = ?', x.customer) : null;
          if (acct) {   // it shows in their account, and they're told on their phone and by email
            this.notifyCustomer(acct.id, 'Etchwell replied to your message', text.slice(0, 140), '/account/#messages');
          } else {
            if (!x.email) return F(400, 'They didn\'t leave an email. Call or text them instead.');
            if (!this.mailOn()) return F(400, 'Email isn\'t set up yet. Call or text them instead.');
            const ok = await this.mail(x.email, 'Re: your message to Etchwell', text + '\n\n---\nYou wrote:\n' + x.body.split('\n').map(l => '> ' + l).join('\n'));
            if (!ok) return F(502, 'That email didn\'t send. Try again in a minute.');
          }
          if (!this.row('SELECT 1 AS y FROM message_notes WHERE message = ?', x.id) && x.reply) this.sql.exec("INSERT INTO message_notes (message, who, body, at) VALUES (?, 'us', ?, ?)", x.id, x.reply, x.replied_at || now);
          this.sql.exec("INSERT INTO message_notes (message, who, body, at, by) VALUES (?, 'us', ?, ?, ?)", x.id, text, now, me.id);
          this.sql.exec("UPDATE messages SET replied_at = ?, reply = ?, last_at = ?, read_at = COALESCE(read_at, ?), done_at = ?, draft = '', draft_at = NULL, draft_for = NULL WHERE id = ?", now, text, now, now, now, x.id);
          this.log(me.id, 'message', 'Replied to ' + x.name, 'M' + x.id);
          return J({ message: this.messageOut(this.row('SELECT * FROM messages WHERE id = ?', x.id)) });
        }
        if (method === 'POST' && !m[2]) {
          if (b.read !== undefined) this.sql.exec('UPDATE messages SET read_at = ? WHERE id = ?', b.read ? x.read_at || now : null, x.id);
          if (b.done !== undefined) this.sql.exec('UPDATE messages SET done_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?', b.done ? now : null, now, x.id);
          return J({ message: this.messageOut(this.row('SELECT * FROM messages WHERE id = ?', x.id)) });
        }
        if (method === 'DELETE') { if (!owner) return F(403, 'Only the owner can delete messages'); this.sql.exec('DELETE FROM messages WHERE id = ?', x.id); return J({ ok: true }); }
      }
      if (method === 'GET' && path === '/api/live') {
        const back = {}; for (const r of this.rows("SELECT kind, COUNT(*) AS n FROM notify WHERE kind LIKE 'stock:%' AND sent_at IS NULL GROUP BY kind")) back[r.kind.slice(6)] = r.n;
        return J(Object.assign(this.liveNow(), { waiting: (this.row("SELECT COUNT(*) AS n FROM notify WHERE kind = 'ordering' AND sent_at IS NULL") || {}).n, carts: (this.row('SELECT COUNT(DISTINCT customer) AS n FROM carts') || {}).n, back }));
      }
      // ---- sold out: a product shows but can't be ordered; switching it back emails everyone who asked
      m = /^\/api\/products\/([a-z0-9-]{1,30})\/out$/.exec(path);
      if (m && method === 'PUT') {
        if (!owner) return F(403, 'Only the owner can mark things sold out');
        const b = await readJson() || {}, list = this.settings().products.map(p => { const o = Object.assign({}, p); delete o.now; delete o.onSale; return o; }), p = list.find(x => x.id === m[1]);
        if (!p) return F(404, 'That product is gone');
        const was = !!p.out; if (b.out) p.out = true; else delete p.out;
        this.putSetting('products', list);
        let told = 0;
        if (was && !b.out) {
          const site = this.env.SITE || 'https://etchwelltap.com';
          told = (this.row("SELECT COUNT(*) AS n FROM notify WHERE kind = ? AND sent_at IS NULL", 'stock:' + p.id) || {}).n;
          this.later(this.tellWaiting('stock:' + p.id, p.name + ' is back at Etchwell', 'Hi,\n\nYou asked us to tell you when the ' + p.name + ' was back. It is, and you can order it now:\n' + site + '/shop/#' + p.id + '\n\nEtchwell'));
        }
        if (was !== !!b.out) this.log(me.id, 'deal', p.name + (b.out ? ' marked sold out' : ' back in stock' + (told ? '; emailing ' + told + (told === 1 ? ' person' : ' people') + ' who asked' : '')), p.id);
        return J({ ok: true, out: !!b.out, told });
      }
      if (method === 'PUT' && path === '/api/site/ordering') {
        if (!owner) return F(403, 'Only the owner can pause or open ordering');
        const b = await readJson() || {}, on = b.on !== false, was = this.ordering();
        this.putSetting('ordering', on);
        let told = 0;
        if (on && !was) {
          const site = this.env.SITE || 'https://etchwelltap.com';
          this.putSetting('orderingOpenedAt', Date.now());   // the "we're open" note in accounts with something in their cart
          const carts = this.rows('SELECT k.customer FROM carts k JOIN customers c ON c.id = k.customer GROUP BY k.customer HAVING MAX(k.updated_at) > COALESCE(MAX(c.cart_told_at), 0)').length;
          told = (this.row("SELECT COUNT(*) AS n FROM notify WHERE kind = 'ordering' AND sent_at IS NULL") || {}).n + carts;
          this.later(this.tellCarts().then(skip => this.tellWaiting('ordering', 'Etchwell is taking orders again', 'Hi,\n\nYou asked us to tell you when ordering opened again. It has.\n\nYour design is saved on the phone you made it on. Open ' + site + '/build/ there to send it.\n\nEtchwell', skip)));
        }
        if (on !== was) this.log(me.id, 'settings', on ? 'Opened ordering again' + (told ? ' and emailed ' + told + (told === 1 ? ' person' : ' people') + ' waiting' : '') : 'Paused ordering');
        return J({ ordering: on, told });
      }
      if (method === 'PUT' && path === '/api/site/announce') {
        if (!owner) return F(403, 'Only the owner can change the announcement');
        const b = await readJson() || {}, text = str(b.text, 140), link = str(b.link, 300), until = b.until ? Number(b.until) : null;
        if (b.on && !text) return F(400, 'Write the announcement first.');
        if (link && !/^\/[^\s]*$/.test(link) && !h.safeUrl(link)) return F(400, 'The link doesn\'t look right. Use a page like /deals/ or a full web address.');
        if (until !== null && !(Number.isFinite(until) && until > 0)) return F(400, 'Pick a date for it to end, or leave it empty.');
        this.putSetting('announce', { on: !!b.on, text, link: link && !link.startsWith('/') ? h.safeUrl(link) : link, until });
        this.log(me.id, 'settings', b.on ? 'Announcement on: ' + text : 'Announcement off');
        return J({ announce: this.setting('announce', null) });
      }
      return null;
    }
  };
}
