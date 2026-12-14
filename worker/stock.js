// Stock tags: written ahead of time in Tagsmith, already the right kind (a business card, a pet tag...) and
// already stickered, but with nothing on them yet. A stock tag sleeps until someone on the team marks it sold;
// then the first tap asks the buyer to make an Etchwell account, the tag joins it, and they fill in their own
// details and pick a look on the website. Nobody types a customer's details into Tagsmith.
//
// Also here: customers changing their own pages, within the same rules for everyone:
//   - setting up a new stock tag is free, and so is every change on the day it was set up (to get it right);
//   - after that, one free change in the first 30 days, then $5 a change (sent to us as an order);
//   - Etchwell Unlimited: change any page, any time;
//   - every style is included on every tag (there used to be a paid "Profile Plus" for some of them).
//
// Added to the Store (index.js) as methods. A card's state: '' (a normal card), 'stock' (written, asleep),
// 'sold' (waiting for its first tap), 'claimed' (in someone's account, not set up yet).
const DAY = 86400000, GIFT_AMOUNTS = [2500, 5000, 10000];
const J = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const F = (status, error, extra) => J(Object.assign({ error }, extra || {}), status);
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-max-age': '86400' };
const JC = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });   // the team's routes: Tagsmith calls them too
const FC = (status, error) => JC({ error }, status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const ref = id => 'R-' + String(id).padStart(4, '0');

// a single card in stock says which kind it is (they're all The Card in the shop)
const CARD_NAME = { b: 'Business card', s: 'Social card', r: 'Shop card' }, CARD_KINDS = ['b', 's'];
// card-shaped things get the sticker the buyer picks: a spare of one with no sticker yet is kept for online orders
const BARE_ITEMS = ['card', 'counterset', 'lifeline'];
export function stockMixin(h) {
  const { isPlus, TYPE_DIGIT, randomCode, livePrice, MAX_PAYLOAD, MAX_NAME, MAX_PHOTO, PHOTO_TYPES, NOT_FREE, dollars, photoKind } = h;
  return {
    initStock() {
      for (const col of ["state TEXT NOT NULL DEFAULT ''", 'item TEXT', 'sold_at INTEGER', 'sold_by INTEGER', 'sale_id INTEGER', 'claimed_by INTEGER', 'claimed_at INTEGER', 'written_at INTEGER', 'sound_off INTEGER', 'lost_at INTEGER', "lost_note TEXT NOT NULL DEFAULT ''", 'alias_of TEXT', 'setup_at INTEGER', 'free_change_at INTEGER', 'plus_at INTEGER', 'bare INTEGER']) {
        try { this.sql.exec('ALTER TABLE cards ADD COLUMN ' + col); } catch (e) { /* already there */ }
      }
      // stock tags come with Profile Plus: switch it on for ones already in someone's account, and drop any unpaid
      // Profile Plus they were asked to pay for (a paid one stays as it is, for us to sort out by hand)
      const had = this.rows("SELECT code FROM cards WHERE plus_at IS NULL AND claimed_at IS NOT NULL");
      if (had.length) {
        this.sql.exec("UPDATE cards SET plus_at = claimed_at WHERE plus_at IS NULL AND claimed_at IS NOT NULL");
        for (const x of had) this.sql.exec("UPDATE requests SET status = 'dismissed' WHERE card_code = ? AND item = 'plus' AND status IN ('new', 'doing') AND id NOT IN (SELECT request_id FROM sales WHERE paid = 1 AND request_id IS NOT NULL)", x.code);
      }
    },
    stockOut(c) {
      const who = id => (this.row('SELECT name FROM people WHERE id = ?', id) || {}).name || '';
      const cust = c.claimed_by ? this.row('SELECT id, name, email FROM customers WHERE id = ?', c.claimed_by) : null;
      return { code: c.code, num: c.num, type: c.type, item: c.item || '', itemName: c.item === 'card' && CARD_NAME[c.type] ? CARD_NAME[c.type] : c.item ? this.productName(c.item) : '', state: c.state, name: c.name, bare: !!c.bare,
        createdAt: c.created_at, createdBy: who(c.created_by), soldAt: c.sold_at || null, soldBy: c.sold_by ? who(c.sold_by) : '', saleId: c.sale_id || null,
        claimedAt: c.claimed_at || null, claimedBy: cust ? { id: cust.id, name: cust.name, email: cust.email } : null, setupAt: c.setup_at || null, aliasOf: c.alias_of || '',
        gift: (g => g ? { amount: g.off_cents, left: g.balance } : null)(this.giftOnTag(c.code)) };
    },

    // ---- the team: write stock in Tagsmith, sell it, and see where every stock tag is
    async stockApi(me, owner, request, url, path, method) {
      if (!path.startsWith('/api/stock') && !/^\/api\/requests\/\d+\/apply$/.test(path)) return null;
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      if (method === 'GET' && path === '/api/stock') {
        return JC({
          stock: this.rows("SELECT * FROM cards WHERE state <> '' AND (state <> 'stock' OR written_at IS NOT NULL) ORDER BY created_at DESC LIMIT 1000").map(c => this.stockOut(c)),   // a number Tagsmith is holding for the next tag isn't stock yet
          setUp: this.rows("SELECT * FROM cards WHERE state = '' AND setup_at > ? ORDER BY setup_at DESC LIMIT 200", Date.now() - 30 * DAY).map(c => this.stockOut(c)),
          levels: this.stockLevels(), store: this.storeNow()
        });
      }
      // a new stock tag, made the moment Tagsmith is about to write it
      if (method === 'POST' && path === '/api/stock') {
        const b = await readJson() || {}, type = String(b.type || ''), item = str(b.item, 30);
        if (!(type in TYPE_DIGIT)) return FC(400, 'Choose what kind of tag this is');
        if (!item || NOT_FREE.has(item) || !this.settings().products.some(p => p.id === item)) return FC(400, 'Choose which product this is');
        const digit = TYPE_DIGIT[type], now = Date.now();
        const n = ((this.row('SELECT n FROM counters WHERE digit = ?', digit) || {}).n || 0) + 1;
        this.sql.exec('INSERT INTO counters (digit, n) VALUES (?, ?) ON CONFLICT(digit) DO UPDATE SET n = excluded.n', digit, n);
        let code;
        do { code = randomCode(10); } while (this.row('SELECT code FROM cards WHERE code = ? UNION SELECT code FROM gone WHERE code = ?', code, code));
        const num = digit + '-' + String(n).padStart(4, '0');
        this.sql.exec("INSERT INTO cards (code, num, type, name, payload, created_at, created_by, updated_at, updated_by, state, item) VALUES (?, ?, ?, '', '', ?, ?, ?, ?, 'stock', ?)", code, num, type, now, me.id, now, me.id, item);
        this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', code, now, me.id, 'stock');
        return JC({ stock: this.stockOut(this.row('SELECT * FROM cards WHERE code = ?', code)) }, 201);
      }
      // a change or Profile Plus a customer sent from their own page, once it's paid: straight onto their tag
      let m = /^\/api\/requests\/(\d+)\/apply$/.exec(path);
      if (m && method === 'POST') {
        const r = this.row('SELECT * FROM requests WHERE id = ?', +m[1]);
        if (!r || !['change', 'plus'].includes(r.item) || !r.card_code || !r.payload) return FC(404, 'That order has nothing to put on a tag');
        const c = this.row('SELECT * FROM cards WHERE code = ?', r.card_code);
        if (!c) return FC(404, 'That tag was deleted');
        if (r.status === 'done') return FC(400, 'That one is already on their tag');
        this.applyChange(r, c, me.id);
        return JC({ request: this.requestOut(this.row('SELECT * FROM requests WHERE id = ?', r.id)) });
      }
      m = /^\/api\/stock\/([A-Z0-9]{10})(\/(sell|unsell|written))?$/.exec(path);
      if (!m) return null;
      const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
      if (!c) return FC(404, 'No tag with that code');
      if (method === 'GET' && !m[2]) return JC(c.state ? { stock: this.stockOut(c) } : { card: { code: c.code, num: c.num, type: c.type, name: c.name, state: '' } });
      if (method === 'POST' && m[3] === 'written') {   // Tagsmith wrote it onto a tag (a card-shaped one may be bare: no sticker yet, kept for online orders)
        const wb = await readJson() || {};
        if (wb.bare === true && c.state === 'stock' && BARE_ITEMS.includes(c.item)) this.sql.exec('UPDATE cards SET bare = 1 WHERE code = ?', c.code);
        if (c.state === 'stock' && !c.written_at) { this.sql.exec('UPDATE cards SET written_at = ? WHERE code = ?', Date.now(), c.code); this.log(me.id, 'card', 'Wrote stock tag ' + c.num + ' (' + this.productName(c.item) + ')', c.code); this.restocked(c.item); }
        return JC({ stock: this.stockOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      if (method === 'POST' && m[3] === 'sell') {
        const b = await readJson() || {}, clientId = /^[A-Za-z0-9-]{8,40}$/.test(String(b.clientId || '')) ? String(b.clientId) : null;
        const again = clientId && c.sale_id && this.row('SELECT * FROM sales WHERE id = ? AND client_id = ?', c.sale_id, clientId);
        if (again) return JC({ stock: this.stockOut(c), sale: this.saleOut(again), again: true });   // the same sale sent again on bad signal
        if (c.state !== 'stock') return FC(400, c.state ? 'This tag has already been sold' : 'This tag is already set up for someone');
        // sold in person: you were paid when you handed it over (Tagsmith doesn't ask how)
        const methodPaid = b.inPerson === true ? 'inperson' : ['cash', 'cashapp', 'other', ''].includes(b.method) ? b.method : '';
        const prod = this.settings().products.find(p => p.id === c.item);
        // a gift card: money to spend in the shop, on a Card that becomes theirs after. It sells for the money plus the Card.
        const gift = b.gift === undefined || b.gift === null || b.gift === 0 ? 0 : Number(b.gift);
        if (gift && !GIFT_AMOUNTS.includes(gift)) return FC(400, 'A gift card is $25, $50 or $100.');
        if (gift && c.item !== 'card') return FC(400, 'Gift cards go on a Card. Pick a Card from your stock.');
        let price = b.price === undefined ? (prod ? livePrice(prod) : 0) + gift : Number(b.price);
        if (!(Number.isInteger(price) && price >= 0 && price <= 1000000)) return FC(400, 'Enter the price, like 25');
        const tax = this.taxFor(Math.max(0, price - gift));   // registered with Florida: 6.5% on top of the tag (a gift card's money isn't taxed)
        price += tax;
        const customer = str(b.customer, 80) || 'Walk-in', now = Date.now(), share = owner ? 100 : this.settings().share;
        this.sql.exec("INSERT INTO sales (num, card_code, product, qty, price, customer, paid, paid_at, method, status, note, seller, share, request_id, replacements, created_at, made_at, updated_at, client_id) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'done', ?, ?, ?, NULL, '[]', ?, ?, ?, ?)",
          c.num, c.code, gift ? 'giftcard' : c.item || 'card', price, customer, methodPaid ? 1 : 0, methodPaid ? now : null, methodPaid, gift ? 'Gift card: ' + dollars(gift) + ' to spend, then it becomes their card' : 'Stock tag, set up by the customer', me.id, share, now, now, now, clientId);
        const saleId = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        if (tax) this.sql.exec('UPDATE sales SET tax = ? WHERE id = ?', tax, saleId);
        if (gift) this.sql.exec("INSERT INTO codes (code, kind, off_cents, off_pct, balance, uses_max, once, note, created_at, created_by, tag) VALUES (?, 'gift', ?, 0, ?, NULL, 0, ?, ?, ?, ?)",
          this.newGiftCode(), gift, gift, 'Gift card on ' + c.num, now, me.id, c.code);
        this.sql.exec("UPDATE cards SET state = 'sold', sold_at = ?, sold_by = ?, sale_id = ?, written_at = COALESCE(written_at, ?) WHERE code = ?", now, me.id, saleId, now, c.code);
        this.log(me.id, 'sale', 'Sold ' + (gift ? 'a ' + dollars(gift) + ' gift card on ' + c.num : 'stock tag ' + c.num + ' (' + this.productName(c.item) + ')') + ' to ' + customer + ' for ' + dollars(price) + (methodPaid ? ', paid' : ', not paid yet') + '. Their first tap sets it up.', c.code);
        return JC({ stock: this.stockOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)), sale: this.saleOut(this.row('SELECT * FROM sales WHERE id = ?', saleId)) });
      }
      if (method === 'POST' && m[3] === 'unsell') {
        if (c.state !== 'sold') return FC(400, c.state === 'claimed' ? 'Someone has already claimed this tag' : 'This tag isn\'t sold');
        if (!owner && c.sold_by !== me.id) return FC(403, 'Only whoever sold it, or the owner, can undo the sale');
        if (c.sale_id) this.sql.exec('DELETE FROM sales WHERE id = ?', c.sale_id);
        this.sql.exec("DELETE FROM codes WHERE kind = 'gift' AND tag = ? AND customer IS NULL AND uses = 0", c.code);   // a gift card on it, never claimed
        this.sql.exec("UPDATE cards SET state = 'stock', sold_at = NULL, sold_by = NULL, sale_id = NULL WHERE code = ?", c.code);
        this.log(me.id, 'sale', 'Put ' + c.num + ' back in stock (the sale is undone)', c.code);
        return JC({ stock: this.stockOut(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      return null;
    },

    // A stock tag someone is part-way through setting up follows its owner: handed over or moved, it's the new
    // owner's to finish; left in no account at all (deleted, taken out), it goes back to waiting for its first tap.
    // A customer's change or Profile Plus goes onto their tag: by the team once it's paid, or straight away when they pay online.
    applyChange(r, c, byId) {
      const me = { id: byId || 0 };
      const now = Date.now();
      this.sql.exec('UPDATE cards SET name = ?, payload = ?, updated_at = ?, updated_by = ?' + (r.item === 'plus' ? ', plus_at = ' + now : '') + ' WHERE code = ?', r.name || c.name, r.payload, now, me.id, c.code);
      this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, ?, ?)', c.code, now, me.id, 'edit');
      this.sql.exec("UPDATE requests SET status = 'done', status_at = ?, status_by = ? WHERE id = ?", now, me.id, r.id);
      this.log(me.id, 'card', (r.item === 'plus' ? 'Put the styles from ' + ref(r.id) + ' on ' : 'Put the change from ' + ref(r.id) + ' on ') + c.num + ' (' + (r.name || c.name) + ')', c.code);
      this.notifyCustomer(r.customer, r.item === 'plus' ? 'Your new look is on' : 'Your change is on your tag', r.item === 'plus' ? 'Your styles are on ' + (r.name || c.name) + ' now.' : (r.name || c.name) + ' shows your change now.', (c.type === 'u' ? '/go/' : '/c/?k=') + c.code);
    },
    // A tag that opens another of their pages stays linked only while that page is still theirs (it may have been given
    // away, taken out of the account or the account closed): otherwise it goes back to blank for its owner to set up.
    checkAlias(c) {
      if (!c || !c.alias_of) return c;
      if (this.row("SELECT 1 AS x FROM owners a JOIN owners b ON b.customer = a.customer WHERE a.code = ? AND b.code = ? AND b.role IN ('owner', 'gift')", c.code, c.alias_of)) return c;
      this.sql.exec("UPDATE cards SET alias_of = NULL, state = 'claimed', payload = '', setup_at = NULL WHERE code = ?", c.code);
      return this.row('SELECT * FROM cards WHERE code = ?', c.code);
    },
    settleClaim(code) {
      const c = this.row("SELECT code, claimed_by FROM cards WHERE code = ? AND state = 'claimed'", code);
      if (!c) return;
      const o = this.row("SELECT customer FROM owners WHERE code = ? AND role IN ('owner', 'gift') ORDER BY since", code);
      if (o) { if (o.customer !== c.claimed_by) this.sql.exec('UPDATE cards SET claimed_by = ? WHERE code = ?', o.customer, code); }
      else this.sql.exec("UPDATE cards SET state = 'sold', claimed_by = NULL, claimed_at = NULL WHERE code = ?", code);
    },

    // What changing this page costs right now, for this customer.
    editRules(c, customerId) {
      const now = Date.now(), plusPlan = !!this.activePlan(customerId, 'plus'), plusOk = true;   // every style is included on every tag
      const change = (this.settings().products.find(p => p.id === 'change') || {}), price = change.price != null ? livePrice(change) : 500;
      const plusProd = this.settings().products.find(p => p.id === 'plus'), plusPrice = plusProd ? livePrice(plusProd) : 500;
      const start = c.setup_at || c.created_at, base = { plusOk, plusPlan, changePrice: price, plusPrice, freePlus: false };
      if (!c.payload) return Object.assign(base, { free: true, why: 'setup' });
      if (now - start < DAY) return Object.assign(base, { free: true, why: 'firstday', until: start + DAY });
      if (plusPlan) return Object.assign(base, { free: true, why: 'plus' });
      if (c.type === 'r' && this.activePlan(customerId, 'shop')) return Object.assign(base, { free: true, why: 'shop' });   // the Shop plan: every shop tag, changed whenever they like
      if (!c.free_change_at && now - start < 30 * DAY) return Object.assign(base, { free: true, why: 'freechange', until: start + 30 * DAY });
      return Object.assign(base, { free: false, why: c.free_change_at ? 'used' : 'late' });
    },

    // ---- a customer, signed in: claim a stock tag on its first tap, then set up or change their own pages
    async ownCardApi(me, request, url, path, method) {
      let m = /^\/api\/account\/setup\/([A-Z0-9]{10})$/.exec(path);
      if (m && method === 'POST') {
        const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
        if (!c) return F(404, 'We couldn\'t find that tag.');
        const giftOut = () => { const g = this.giftOnTag(c.code); return g ? { gift: { amount: g.off_cents, left: g.balance } } : {}; };
        if (c.state === 'claimed' && c.claimed_by === me.id) return J(Object.assign({ code: c.code, type: c.type, item: c.item || '' }, giftOut()));
        if (c.state === 'stock') return F(409, 'This tag hasn\'t been sold yet. Ask whoever sold it to you to finish the sale, then tap it again.');
        if (c.state !== 'sold') return F(409, 'This tag is already set up for someone else.');
        const now = Date.now();
        this.sql.exec("UPDATE cards SET state = 'claimed', claimed_by = ?, claimed_at = ?, plus_at = COALESCE(plus_at, ?) WHERE code = ? AND state = 'sold'", me.id, now, now, c.code);   // Profile Plus comes with it
        this.linkCard(c.code, me.id, 'owner');
        // a gift card: the money is theirs to spend now. The sale was the giver's, so no receipt (or price) goes to them.
        const isGift = !!this.giftOnTag(c.code);
        if (isGift) this.sql.exec("UPDATE codes SET customer = ? WHERE kind = 'gift' AND tag = ? AND customer IS NULL", me.id, c.code);
        if (c.sale_id && !isGift) this.sql.exec("UPDATE sales SET customer = ?, updated_at = ? WHERE id = ? AND customer = 'Walk-in'", me.name, now, c.sale_id);
        this.log(null, 'account', me.name + (isGift ? ' put the gift card on ' + c.num + ' in their account' : ' claimed stock tag ' + c.num + ' (' + this.productName(c.item) + ') and is setting it up'), c.code);
        this.notifyOwner(isGift ? 'Gift card claimed' : 'Stock tag claimed', me.name + (isGift ? ' put the gift card on ' + c.num + ' in their account' : ' is setting up ' + c.num + ' (' + this.productName(c.item) + ')'), '/dev/#open=stock:' + c.code);
        if (c.sale_id && !isGift) this.later(this.sendReceipt(c.sale_id));
        return J(Object.assign({ code: c.code, type: c.type, item: c.item || '' }, giftOut()));
      }
      m = /^\/api\/account\/cards\/([A-Z0-9]{10})(\/(photo|request|link|unlink|plus))?$/.exec(path);
      if (!m) return null;
      const c = this.row('SELECT * FROM cards WHERE code = ?', m[1]);
      const mine = c && this.row("SELECT 1 AS x FROM owners WHERE code = ? AND customer = ? AND role IN ('owner', 'gift')", c.code, me.id);   // a gift they're holding to hand over, too
      if (!c || !mine) return F(404, 'That tag isn\'t in your account.');
      if (c.off_at) return F(403, 'This tag is switched off. Call or text us at 386 631 4592 and we\'ll switch it back on.');
      const readJson = async () => { try { return await request.json(); } catch { return null; } };
      const out = x => Object.assign({ code: x.code, num: x.num, type: x.type, item: x.item || '', name: x.name, payload: x.payload, state: x.state, soundOff: !!x.sound_off, rules: this.editRules(x, me.id),
        kinds: x.state === 'claimed' && !x.payload && x.item === 'card' && CARD_KINDS.includes(x.type) ? CARD_KINDS : null },
        x.state === 'claimed' ? { pages: this.rows("SELECT c.code, c.num, c.name FROM owners o JOIN cards c ON c.code = o.code WHERE o.customer = ? AND o.role IN ('owner', 'gift') AND c.type = ? AND c.state = '' AND c.alias_of IS NULL AND c.off_at IS NULL ORDER BY c.created_at DESC", me.id, x.type) } : {},   // pages of theirs this new tag could open instead
        x.alias_of ? { opens: this.row('SELECT code, num, name FROM cards WHERE code = ?', x.alias_of) } : {});
      if (method === 'GET' && !m[2]) return J({ card: out(c) });
      // a free card with Profile Plus that Etchwell gave them, used to switch Profile Plus on for a tag they already have
      if (method === 'POST' && m[3] === 'plus') {
        if (c.plus_at) return J({ card: out(c), already: true });
        const credit = this.row('SELECT * FROM credits WHERE customer = ? AND used_at IS NULL AND with_plus = 1 ORDER BY id LIMIT 1', me.id);
        if (!credit) return F(409, 'There\'s no free Profile Plus in your account.');
        const now = Date.now();
        this.sql.exec('UPDATE credits SET used_at = ?, used_code = ? WHERE id = ?', now, c.code, credit.id);
        this.sql.exec('UPDATE cards SET plus_at = ? WHERE code = ?', now, c.code);
        this.sql.exec("UPDATE requests SET status = 'dismissed' WHERE card_code = ? AND item = 'plus' AND status IN ('new', 'doing')", c.code);   // a $5 Profile Plus they asked for earlier isn't needed now
        this.log(null, 'account', me.name + ' used their free card with Profile Plus on ' + c.num + ' (' + (c.name || this.productName(c.item)) + ')', c.code);
        this.notifyOwner('Free Profile Plus used', me.name + ' switched on Profile Plus for ' + c.num + ' with their free card', '/dev/#open=card:' + c.code);
        return J({ card: out(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      // several tags, one page: a new stock tag opens a page they already have, instead of a page of its own
      if (method === 'POST' && m[3] === 'link') {
        const b = await readJson() || {}, to = this.row('SELECT * FROM cards WHERE code = ?', str(b.to, 10));
        if (c.state !== 'claimed') return F(400, 'Only a new tag that isn\'t set up yet can open another page.');
        if (!to || to.code === c.code || to.state || to.alias_of || to.type !== c.type || !this.row("SELECT 1 AS x FROM owners WHERE code = ? AND customer = ? AND role IN ('owner', 'gift')", to.code, me.id)) return F(400, 'Pick one of your own pages of the same kind.');
        const now = Date.now();
        this.sql.exec("UPDATE cards SET alias_of = ?, name = ?, state = '', setup_at = ?, updated_at = ?, updated_by = 0 WHERE code = ?", to.code, to.name, now, now, c.code);
        if (c.plus_at && !to.plus_at) {   // the Profile Plus that came with this tag goes to the page it opens
          this.sql.exec('UPDATE cards SET plus_at = ? WHERE code = ?', now, to.code);
          this.sql.exec('UPDATE cards SET plus_at = NULL WHERE code = ?', c.code);
          this.sql.exec("UPDATE requests SET status = 'dismissed' WHERE card_code = ? AND item = 'plus' AND status IN ('new', 'doing') AND id NOT IN (SELECT request_id FROM sales WHERE paid = 1 AND request_id IS NOT NULL)", to.code);
        }
        this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, 0, ?)', c.code, now, 'setup');
        this.log(null, 'card', me.name + ' set up ' + c.num + ' to open the same page as ' + to.num + ' (' + to.name + ')', c.code);
        this.notifyOwner('Stock tag set up', me.name + ' set up ' + c.num + ' to open ' + to.num + ' (' + to.name + ')', '/dev/#open=card:' + to.code);
        return J({ card: out(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      if (method === 'POST' && m[3] === 'unlink') {   // give it a page of its own after all
        if (!c.alias_of) return F(400, 'This tag already has its own page.');
        this.sql.exec("UPDATE cards SET alias_of = NULL, state = 'claimed', claimed_by = ?, payload = '', setup_at = NULL WHERE code = ?", me.id, c.code);
        this.log(null, 'card', me.name + ' gave ' + c.num + ' a page of its own', c.code);
        return J({ card: out(this.row('SELECT * FROM cards WHERE code = ?', c.code)) });
      }
      // their own photo, cover photo or logo, for this page
      if (method === 'POST' && m[3] === 'photo') {
        const mime = (request.headers.get('content-type') || '').split(';')[0].trim();
        if (!PHOTO_TYPES[mime]) return F(415, 'Photos must be JPEG, PNG or WebP.');
        if (this.limited('photo:' + me.id, 30, DAY)) return F(429, 'That\'s a lot of photos today. Try again tomorrow.');
        const data = await request.arrayBuffer();
        if (!data.byteLength || data.byteLength > MAX_PHOTO) return F(413, 'That photo is too large. Try a smaller one.');
        if (!photoKind(data)) return F(415, 'That file isn\'t a photo we can use. Try a JPEG or PNG.');
        let id;
        do { id = randomCode(12); } while (this.row('SELECT id FROM photos WHERE id = ?', id));
        this.sql.exec('INSERT INTO photos (id, mime, data, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, 0)', id, photoKind(data), data, data.byteLength, Date.now());
        return J({ id }, 201);
      }
      const b = method === 'GET' ? null : await readJson() || {};
      const name = str(b && b.name, MAX_NAME), payload = String((b && b.payload) || '');
      // a Card nobody has set up yet can still be a business card or a social card: whichever they fill in
      const ptype = (/^~([a-z])~/.exec(payload) || [0, 'b'])[1], switchable = c.state === 'claimed' && !c.payload && c.item === 'card' && CARD_KINDS.includes(c.type);
      const check = () => {
        if (!name) return 'Fill in the name for it.';
        if (!payload || payload.length > MAX_PAYLOAD || /[<>]/.test(payload)) return 'Something in your answers didn\'t come through. Try again.';
        if (switchable && CARD_KINDS.includes(ptype)) return '';
        if (c.type === 'b' ? /^~[a-z]~/.test(payload) : !payload.startsWith('~' + c.type + '~')) return 'This tag is a different kind. Start again from your account.';   // the kind stays what the tag is
        return '';
      };
      // a change they pay $5 for: an order for us, with what they want attached
      if (method === 'POST' && m[3] === 'request') {
        const kind = b.kind === 'plus' ? 'plus' : 'change', bad = check();
        if (kind === 'plus') return F(400, 'Every style is included now. Save your page and it goes live with them.');
        if (bad) return F(400, bad);
        // the same change sent again (Save tapped twice, or a retry on a bad connection) is the one already waiting
        const same = this.row("SELECT id, price FROM requests WHERE card_code = ? AND customer = ? AND item = ? AND payload = ? AND status IN ('new', 'doing') ORDER BY id DESC LIMIT 1", c.code, me.id, kind, payload);
        if (same) return J({ ref: ref(same.id), price: same.price, again: true });
        if ((this.row("SELECT COUNT(*) AS n FROM requests WHERE card_code = ? AND item IN ('change', 'plus') AND status IN ('new', 'doing')", c.code) || {}).n >= 3) return F(429, 'You already have a few changes waiting for this tag. We\'ll get to them soon.');
        const rules = this.editRules(c, me.id), price = kind === 'plus' ? rules.plusPrice : rules.changePrice, now = Date.now();
        this.sql.exec("INSERT INTO requests (type, name, payload, contact_name, contact_phone, contact_email, note, wants_photo, created_at, sender, status, item, qty, customer, card_code, price) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'new', ?, 1, ?, ?, ?)",
          c.type, name, payload, me.name, me.phone || '', me.email, kind === 'plus' ? 'Profile Plus for ' + c.num + ', with the styles they picked. Put it on once it\'s paid.' : 'A change to ' + c.num + ' they made themselves. Put it on once it\'s paid.', now, 'account:' + me.id, kind, me.id, c.code, price);
        const id = (this.row('SELECT last_insert_rowid() AS id') || {}).id;
        this.log(null, 'request', 'New request ' + ref(id) + ' from ' + me.name + ': ' + (kind === 'plus' ? 'Profile Plus' : 'a change') + ' for ' + c.num + ' (' + dollars(price) + ')', 'R' + id);
        this.notifyOwner(kind === 'plus' ? 'Profile Plus to switch on' : 'A change to put on', me.name + ': ' + c.num + ', ' + dollars(price) + '. Put it on once it\'s paid.', '/dev/#open=req:' + id);
        return J({ ref: ref(id), price }, 201);
      }
      if (method === 'PUT' && !m[2]) {
        const bad = check();
        if (bad) return F(400, bad);
        if (c.state === 'stock' || c.state === 'sold') return F(409, 'This tag isn\'t yours to set up yet.');
        if (c.alias_of) return F(409, 'This tag opens another of your pages. Change that page, or give this tag its own page first.');
        const rules = this.editRules(c, me.id);
        if (isPlus(switchable ? ptype : c.type, payload) && !rules.plusOk) return F(402, 'Profile Plus styles need Profile Plus for this page.', { need: 'plus', price: rules.plusPrice });
        if (!rules.free) return F(402, rules.why === 'used' ? 'You\'ve used your free change for this tag.' : 'The free change for this tag was in its first 30 days.', { need: 'change', price: rules.changePrice });
        if (name === c.name && payload === c.payload) return J({ card: out(c), same: true });
        const now = Date.now(), first = rules.why === 'setup';
        if (switchable && ptype !== c.type) this.sql.exec('UPDATE cards SET type = ? WHERE code = ?', ptype, c.code);
        this.sql.exec('UPDATE cards SET name = ?, payload = ?, updated_at = ?, updated_by = 0' + (first ? ", state = '', setup_at = " + now : '') + (rules.why === 'freechange' ? ', free_change_at = ' + now : '') + ' WHERE code = ?', name, payload, now, c.code);
        this.sql.exec('INSERT INTO changes (code, at, by, kind) VALUES (?, ?, 0, ?)', c.code, now, first ? 'setup' : 'customer');
        this.log(null, 'card', me.name + (first ? ' set up ' : ' changed ') + c.num + ' (' + name + ')' + (rules.why === 'freechange' ? ', their free change' : ''), c.code);
        if (first) this.notifyOwner('Stock tag set up', me.name + ' set up ' + c.num + ' (' + name + ')', '/dev/#open=card:' + c.code);
        return J({ card: out(this.row('SELECT * FROM cards WHERE code = ?', c.code)), was: rules.why });
      }
      return null;
    }
  };
}
