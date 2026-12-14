// The cart: card builds saved to someone's account, to order later. Saving is always there at the end of the builder,
// and while ordering is paused it's the only way to finish. When ordering opens, everyone with a build in their cart
// hears about it once per build (email, and their phone if they turned alerts on), and their account shows a note
// they can clear. Sending the order from the cart takes it out of the cart.
const J = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const F = (status, error) => J({ error }, status);
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const MAX_CART = 10, MAX_STATE = 24000;

export const cartMixin = ({ TYPE_DIGIT, MAX_PAYLOAD, MAX_NAME }) => ({
  initCart() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS carts (id INTEGER PRIMARY KEY AUTOINCREMENT, customer INTEGER NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL, item TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
    this.sql.exec('CREATE INDEX IF NOT EXISTS carts_customer ON carts (customer, updated_at)');
    // cart_told_at: when we last told them ordering opened; cart_note_off: when they cleared the "we're open" note
    for (const col of ['cart_told_at INTEGER', 'cart_note_off INTEGER']) try { this.sql.exec('ALTER TABLE customers ADD COLUMN ' + col); } catch (e) { /* already there */ }
  },
  cartOut(x) {
    const p = x.item ? this.settings().products.find(y => y.id === x.item) : null;
    return { id: x.id, type: x.type, name: x.name, payload: x.payload, item: x.item, itemName: x.item ? this.productName(x.item) : '', qty: x.qty, each: p ? p.now : null, out: !!(p && p.out), savedAt: x.updated_at };
  },
  cartFor(customerId) { return this.rows('SELECT * FROM carts WHERE customer = ? ORDER BY updated_at DESC', customerId).map(x => this.cartOut(x)); },
  // the note in their account: ordering opened after they saved something, and they haven't cleared it since
  cartNote(me) {
    const opened = this.setting('orderingOpenedAt', 0);
    return !!opened && this.ordering() && opened > (me.cart_note_off || 0) && !!this.row('SELECT 1 AS y FROM carts WHERE customer = ? AND updated_at < ?', me.id, opened);
  },
  // Ordering just opened: one alert per person, only for builds saved since we last told them. They saved it at the end
  // of the builder after being told we'd email them, so it goes even before they've confirmed their email.
  async tellCarts() {
    const now = Date.now(), list = this.rows('SELECT c.*, MAX(k.updated_at) AS last, COUNT(k.id) AS n FROM carts k JOIN customers c ON c.id = k.customer GROUP BY c.id');
    const told = [];
    for (const c of list) {
      if (c.last <= (c.cart_told_at || 0)) continue;
      this.sql.exec('UPDATE customers SET cart_told_at = ? WHERE id = ?', now, c.id);
      told.push(c.email);
      await this.tell(Object.assign({}, c, { verified_at: c.verified_at || now }), 'Etchwell is taking orders', (c.n === 1 ? 'The card you saved is' : 'The ' + c.n + ' cards you saved are') + ' in your cart. Order ' + (c.n === 1 ? 'it' : 'them') + ' whenever you\'re ready.', '/account/#cart');
    }
    return told;
  },
  async cartApi(me, request, path, method) {
    if (!path.startsWith('/api/account/cart')) return null;
    const readJson = async () => { try { return await request.json(); } catch { return null; } };
    if (method === 'GET' && path === '/api/account/cart') return J({ cart: this.cartFor(me.id), open: this.ordering() });
    if (method === 'POST' && path === '/api/account/cart/note-off') { this.sql.exec('UPDATE customers SET cart_note_off = ? WHERE id = ?', Date.now(), me.id); return J({ ok: true }); }
    if (method === 'POST' && path === '/api/account/cart') {
      const b = await readJson() || {};
      if (this.limited('cart:' + me.id, 60, 3600000)) return F(429, 'That\'s a lot of saving. Try again in a little while.');
      const type = str(b.type, 2), name = str(b.name, MAX_NAME), payload = String(b.payload || ''), item = str(b.item, 30), qty = b.qty === undefined ? 1 : Number(b.qty);
      if (!(type in TYPE_DIGIT)) return F(400, 'Choose what you would like made.');
      if (!name) return F(400, 'Fill in the name for the card.');
      if (!payload || payload.length > MAX_PAYLOAD) return F(400, 'Your answers are too long. Please shorten them.');
      if (item && !this.settings().products.some(x => x.id === item && !x.hidden)) return F(400, 'Choose what you would like to order.');
      if (item === 'stand' && type !== 'r') return F(400, 'Counter stands open a shop page. Pick Shop as the kind of page to save one.');
      if (!(Number.isInteger(qty) && qty >= 1 && qty <= 99)) return F(400, 'Choose how many, from 1 to 99.');
      const state = b.state && typeof b.state === 'object' && !Array.isArray(b.state) ? JSON.stringify(b.state) : '';
      if (!state || state.length > MAX_STATE) return F(400, 'This card is too big to save. Shorten some answers and try again.');
      const now = Date.now(), old = Number(b.id) ? this.row('SELECT id FROM carts WHERE id = ? AND customer = ?', Number(b.id), me.id) : null;
      if (old) this.sql.exec('UPDATE carts SET type = ?, name = ?, payload = ?, item = ?, qty = ?, state = ?, updated_at = ? WHERE id = ?', type, name, payload, item, qty, state, now, old.id);
      else {
        if ((this.row('SELECT COUNT(*) AS n FROM carts WHERE customer = ?', me.id) || {}).n >= MAX_CART) return F(400, 'Your cart is full (' + MAX_CART + ' cards). Order or remove one first.');
        this.sql.exec('INSERT INTO carts (customer, type, name, payload, item, qty, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', me.id, type, name, payload, item, qty, state, now, now);
        b.newId = (this.row('SELECT last_insert_rowid() AS id') || {}).id;   // before the log line below adds a row of its own
        this.log(null, 'account', me.name + ' saved ' + (item ? (qty > 1 ? qty + ' × ' : 'a ') + this.productName(item) : 'a card') + ' to their cart', 'C' + me.id);
      }
      const id = old ? old.id : b.newId;
      return J({ item: this.cartOut(this.row('SELECT * FROM carts WHERE id = ?', id)), open: this.ordering() }, old ? 200 : 201);
    }
    const m = /^\/api\/account\/cart\/(\d+)$/.exec(path);
    if (m) {
      const x = this.row('SELECT * FROM carts WHERE id = ? AND customer = ?', Number(m[1]), me.id);
      if (!x) return F(404, 'That card isn\'t in your cart anymore.');
      if (method === 'GET') return J({ item: Object.assign(this.cartOut(x), { state: JSON.parse(x.state) }), open: this.ordering() });
      if (method === 'DELETE') { this.sql.exec('DELETE FROM carts WHERE id = ?', x.id); return J({ cart: this.cartFor(me.id) }); }
    }
    return F(404, 'Not found');
  }
});
