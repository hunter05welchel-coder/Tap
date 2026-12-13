// The website's own extras, run from the dev side: the ordering switch (and emails when ordering opens again), the
// announcement bar, who's on the site right now, the Q&A, the contact inbox, reviews, discount codes, back-in-stock
// alerts, team orders and paying online with Stripe. Added to the Store (index.js) as methods.
const J = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const F = (status, error, extra) => J(Object.assign({ error }, extra || {}), status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function siteMixin(h) {
  return {
    initSite() {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS notify (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, email TEXT NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER);
        CREATE INDEX IF NOT EXISTS notify_kind ON notify (kind, sent_at);
      `);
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
