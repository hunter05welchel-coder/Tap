// The website's own extras, run from the dev side: the ordering switch (and emails when ordering opens again), the
// announcement bar, who's on the site right now, the Q&A, the contact inbox, reviews, discount codes, back-in-stock
// alerts, team orders and paying online with Stripe. Added to the Store (index.js) as methods.
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const F = (status, error, extra) => J(Object.assign({ error }, extra || {}), status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// What the Q&A starts with: what the site already says, as questions. [topic, question, answer, product]
const FAQ_START = [
  ['Ordering and paying', 'How do I pay?', 'Cash, or Cash App to $sadrider07. You pay when you order, and we make it once payment is in.'],
  ['Ordering and paying', 'Can I get a refund?', 'Changed your mind before we\'ve made it? You get all of your money back. Once it\'s made it\'s yours alone, so it can\'t be refunded, unless it\'s faulty.'],
  ['Ordering and paying', 'I bought one in person. How do I set it up?', 'Tap it with your phone. It walks you through making your account, adding your details and picking a look, and it goes live as soon as you save.'],
  ['Your tag', 'What if it stops working?', 'If it stops working within a year, we replace it free.'],
  ['Your tag', 'Can I change my details later?', 'Yes, from your account, any time. One change is free in the first 30 days. After that each change is $5, or unlimited with Etchwell Plus. Changes on the day you first set it up don\'t count.'],
  ['Your tag', 'Who can see my page?', 'Anyone you tap or share the link with can see what\'s on your page, so only include what you\'re happy to hand out.'],
  ['Your tag', 'Which phones does it work with?', 'iPhones and Android phones made in the last several years. iPhones read at the top edge, most Android phones at the middle of the back.'],
  ['Looks', 'What\'s free, and what\'s Profile Plus?', 'Themes, layouts, photo looks, button styles, colour banners, frames, type for your name, a status line, a logo and a few opening effects are free. Profile Plus is $5 once per tag, stays on that tag for good, and adds moving banners, your own banner photo, the poster layout, metal and stone frames, a status ring, nameplates, the bigger effects, and a song that plays when your page opens.'],
  ['Looks', 'What\'s the sticker on my card?', 'Every card comes with a matte vinyl sticker in a look made for what it does. You pick it when you order, or keep ours. See them all on the products page.', 'card'],
  ['Plans', 'What happens when a plan ends?', 'Nothing stops working. Your tags keep opening their pages, and changes go back to the normal price.'],
  ['Plans', 'Can I stop paying monthly?', 'Yes. Just don\'t pay the next month. There\'s nothing to cancel.'],
  ['Plans', 'Does a plan include Profile Plus?', 'No. Profile Plus is $5 once per tag and stays on that tag for good, with or without a plan.'],
  ['Plans', 'Does Tag care cover every tag I own?', 'No, it\'s per tag, so you only pay for the ones you want covered.']
];

export function siteMixin(h) {
  return {
    initSite() {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS notify (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER);
        CREATE INDEX IF NOT EXISTS notify_kind ON notify (kind, sent_at);
        CREATE TABLE IF NOT EXISTS faqs (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, q TEXT NOT NULL, a TEXT NOT NULL, product TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, customer INTEGER, created_at INTEGER NOT NULL, read_at INTEGER, done_at INTEGER, replied_at INTEGER, reply TEXT NOT NULL DEFAULT '');
      `);
      // the Q&A starts with what the site already says; edit it all on the dev side
      if (!this.setting('faqSeeded', false)) {
        const now = Date.now();
        FAQ_START.forEach((x, i) => this.sql.exec('INSERT INTO faqs (topic, q, a, product, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', x[0], x[1], x[2], x[3] || '', i, now, now));
        this.putSetting('faqSeeded', true);
      }
    },
    faqOut(x) { return { id: x.id, topic: x.topic, q: x.q, a: x.a, product: x.product, hidden: !!x.hidden, sort: x.sort }; },
    messageOut(x) {
      const c = x.customer ? this.row('SELECT id, name, email FROM customers WHERE id = ?', x.customer) : null;
      return { id: x.id, name: x.name, email: x.email, phone: x.phone, topic: x.topic, body: x.body, account: c ? { id: c.id, name: c.name } : null, createdAt: x.created_at, readAt: x.read_at, doneAt: x.done_at, repliedAt: x.replied_at, reply: x.reply };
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
    async tellWaiting(kind, subject, text) {
      const list = this.rows('SELECT id, email FROM notify WHERE kind = ? AND sent_at IS NULL ORDER BY id LIMIT 500', kind);
      if (!list.length || !this.mailOn()) return 0;
      let n = 0;
      for (const x of list) { if (await this.mail(x.email, subject, text)) { this.sql.exec('UPDATE notify SET sent_at = ? WHERE id = ?', Date.now(), x.id); n++; } }
      return n;
    },

    // ---- public: no sign-in
    async siteApi(request, url, path, method) {
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      if (method === 'GET' && path === '/api/site') {
        const live = this.liveNow().count;
        return J({ ordering: this.ordering(), announce: this.announceNow(), live: live >= 5 ? live : 0 });
      }
      if (method === 'POST' && path === '/api/presence') {
        const b = await readJson() || {}, id = str(b.id, 40), page = str(b.page, 80);
        if (!/^[a-z0-9]{8,40}$/.test(id) || !/^\/[a-z0-9/_.-]*$/i.test(page)) return J({ ok: false });
        const live = this.live || (this.live = new Map());
        if (live.size < 5000 || live.has(id)) live.set(id, { page, at: Date.now() });
        return J({ ok: true });
      }
      if (method === 'GET' && path === '/api/faq') return J({ faqs: this.rows('SELECT * FROM faqs WHERE hidden = 0 ORDER BY sort, id').map(x => this.faqOut(x)) });
      // the contact form: lands in the dev side's inbox, with an alert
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
        this.sql.exec('INSERT INTO messages (name, email, phone, topic, body, customer, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', name, email, phone, topic, body, who ? who.id : null, now);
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
    async siteStaffApi(me, owner, request, url, path, method) {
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
      // ---- the inbox: messages from the contact form
      if (method === 'GET' && path === '/api/messages') return J({ messages: this.rows('SELECT * FROM messages ORDER BY id DESC LIMIT 300').map(x => this.messageOut(x)) });
      m = /^\/api\/messages\/(\d+)(?:\/(reply))?$/.exec(path);
      if (m) {
        const x = this.row('SELECT * FROM messages WHERE id = ?', Number(m[1]));
        if (!x) return F(404, 'That message is gone');
        const b = await readJson() || {}, now = Date.now();
        if (method === 'POST' && m[2] === 'reply') {
          const text = str(b.text, 4000);
          if (!text) return F(400, 'Write your reply.');
          if (!x.email) return F(400, 'They didn\'t leave an email. Call or text them instead.');
          if (!this.mailOn()) return F(400, 'Email isn\'t set up yet. Call or text them instead.');
          const ok = await this.mail(x.email, 'Re: your message to Etchwell', text + '\n\n---\nYou wrote:\n' + x.body.split('\n').map(l => '> ' + l).join('\n'));
          if (!ok) return F(502, 'That email didn\'t send. Try again in a minute.');
          this.sql.exec('UPDATE messages SET replied_at = ?, reply = ?, read_at = COALESCE(read_at, ?), done_at = COALESCE(done_at, ?) WHERE id = ?', now, text, now, now, x.id);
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
      if (method === 'GET' && path === '/api/live') return J(Object.assign(this.liveNow(), { waiting: (this.row("SELECT COUNT(*) AS n FROM notify WHERE kind = 'ordering' AND sent_at IS NULL") || {}).n }));
      if (method === 'PUT' && path === '/api/site/ordering') {
        if (!owner) return F(403, 'Only the owner can pause or open ordering');
        const b = await readJson() || {}, on = b.on !== false, was = this.ordering();
        this.putSetting('ordering', on);
        let told = 0;
        if (on && !was) {
          const site = this.env.SITE || 'https://etchwelltap.com';
          told = (this.row("SELECT COUNT(*) AS n FROM notify WHERE kind = 'ordering' AND sent_at IS NULL") || {}).n;
          this.later(this.tellWaiting('ordering', 'Etchwell is taking orders again', 'Hi,\n\nYou asked us to tell you when ordering opened again. It has.\n\nYour design is saved on the phone you made it on. Open ' + site + '/build/ there to send it.\n\nEtchwell'));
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
