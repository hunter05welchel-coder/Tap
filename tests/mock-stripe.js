// A stand-in for Stripe's Checkout, for the payment tests: the API the site calls (create and read a session), a
// checkout page with Pay and Back buttons, and Stripe's signed "paid" message to the site. Listens on 127.0.0.1:8797.
// node tests/mock-stripe.js [site] [webhook secret]
const http = require('http'), crypto = require('crypto'), qs = require('querystring');
const SITE = process.argv[2] || 'http://127.0.0.1:8787', SECRET = process.argv[3] || 'whsec_local', PORT = 8797;
const sessions = {}, calls = [], hooks = {}, refunds = []; let n = 0, charges = true;
const pmc = { id: 'pmc_default', is_default: true, application: null, apple_pay: { display_preference: { preference: 'on', value: 'on' } }, google_pay: { display_preference: { preference: 'on', value: 'on' } }, cashapp: { display_preference: { preference: 'off', value: 'off' } } };
const send = (res, code, body, type) => { res.writeHead(code, { 'content-type': type || 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
async function webhook(s, opts) {
  const body = JSON.stringify({ id: 'evt_' + (s.id || Date.now()), type: (opts && opts.type) || 'checkout.session.completed', data: { object: s } }), t = Math.floor(Date.now() / 1000);
  const sig = opts && opts.badSig ? 'v1=' + '0'.repeat(64) : 'v1=' + crypto.createHmac('sha256', SECRET).update(t + '.' + body).digest('hex');
  const r = await fetch(SITE + '/api/stripe', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=' + t + ',' + sig }, body });
  return r.status;
}
http.createServer((req, res) => {
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', async () => {
    const u = new URL(req.url, 'http://x'), auth = req.headers.authorization || '';
    if (u.pathname.startsWith('/v1/')) {
      if (!/^Bearer sk_test_/.test(auth)) return send(res, 401, { error: { message: 'Invalid API Key provided' } });
      calls.push({ method: req.method, path: u.pathname, form: qs.parse(raw) });
    }
    if (req.method === 'GET' && u.pathname === '/v1/account') {
      if (!/^Bearer sk_test_[A-Za-z0-9]{16,}$/.test(auth) || /bad/.test(auth)) return send(res, 401, { error: { message: 'Invalid API Key provided' } });
      return send(res, 200, { id: 'acct_1', object: 'account', email: 'hunter@example.com', charges_enabled: charges, settings: { dashboard: { display_name: 'Etchwell' } } });
    }
    if (req.method === 'POST' && u.pathname === '/v1/webhook_endpoints') {
      const f = qs.parse(raw), id = 'we_' + (++n);
      hooks[id] = { id, url: f.url, enabled_events: [f['enabled_events[0]'], f['enabled_events[1]'], f['enabled_events[2]']].filter(Boolean), secret: SECRET };
      return send(res, 200, hooks[id]);
    }
    let w = /^\/v1\/webhook_endpoints\/(\w+)$/.exec(u.pathname);
    if (req.method === 'DELETE' && w) { const had = !!hooks[w[1]]; delete hooks[w[1]]; return had ? send(res, 200, { id: w[1], deleted: true }) : send(res, 404, { error: { message: 'No such webhook endpoint' } }); }
    if (req.method === 'GET' && u.pathname === '/v1/payment_method_configurations') return send(res, 200, { object: 'list', data: [pmc] });
    if (req.method === 'POST' && u.pathname === '/v1/payment_method_configurations/' + pmc.id) {
      const f = qs.parse(raw);
      for (const k of ['apple_pay', 'google_pay', 'cashapp']) { const v = f[k + '[display_preference][preference]']; if (v) pmc[k].display_preference = { preference: v, value: v }; }
      return send(res, 200, pmc);
    }
    if (u.pathname === '/test/hooks') return send(res, 200, Object.values(hooks));
    if (u.pathname === '/test/pmc') return send(res, 200, pmc);
    if (u.pathname === '/test/account') { charges = u.searchParams.get('charges') === '1'; return send(res, 200, { hook: await webhook({ id: 'acct_1', object: 'account', charges_enabled: charges }, { type: 'account.updated' }) }); }
    if (u.pathname === '/test/charges') { charges = u.searchParams.get('on') === '1'; return send(res, 200, { charges }); }
    if (req.method === 'POST' && u.pathname === '/v1/checkout/sessions') {
      const f = qs.parse(raw), id = 'cs_test_' + (++n) + 'abcdef', lines = [];
      for (let i = 0; f['line_items[' + i + '][quantity]'] !== undefined; i++) {   // every line must be in dollars and above zero, as Stripe insists
        if (f['line_items[' + i + '][price_data][currency]'] !== 'usd' || !(+f['line_items[' + i + '][price_data][unit_amount]'] > 0)) return send(res, 400, { error: { message: 'bad line item ' + i } });
        lines.push({ name: f['line_items[' + i + '][price_data][product_data][name]'], amount: +f['line_items[' + i + '][price_data][unit_amount]'] * (+f['line_items[' + i + '][quantity]'] || 1) });
      }
      if (!lines.length) return send(res, 400, { error: { message: 'bad line item' } });
      const meta = {}; for (const k in f) { const m = /^metadata\[(\w+)\]$/.exec(k); if (m) meta[m[1]] = f[k]; }
      sessions[id] = { id, object: 'checkout.session', url: 'http://127.0.0.1:' + PORT + '/checkout/' + id, amount_total: lines.reduce((a, l) => a + l.amount, 0), lines, payment_intent: 'pi_' + id.slice(3), expires_at: f.expires_at ? +f.expires_at : null, currency: 'usd',
        payment_status: 'unpaid', status: 'open', metadata: meta, client_reference_id: f.client_reference_id, customer_email: f.customer_email || null, success_url: f.success_url, cancel_url: f.cancel_url, name: f['line_items[0][price_data][product_data][name]'] };
      return send(res, 200, sessions[id]);
    }
    let m = /^\/v1\/checkout\/sessions\/([\w]+)$/.exec(u.pathname);
    if (req.method === 'GET' && m) return sessions[m[1]] ? send(res, 200, sessions[m[1]]) : send(res, 404, { error: { message: 'No such checkout.session' } });
    m = /^\/checkout\/([\w]+)(\/pay)?$/.exec(u.pathname);
    if (m && sessions[m[1]]) {
      const s = sessions[m[1]];
      if (req.method === 'GET') return send(res, 200, '<!doctype html><title>Stripe checkout</title><h1>' + s.name + '</h1><p id="amt">$' + (s.amount_total / 100).toFixed(2) + '</p><form method="post" action="/checkout/' + s.id + '/pay' + (u.searchParams.get('hook') === '0' ? '?hook=0' : '') + '"><button id="pay">Pay</button></form><a id="back" href="' + s.cancel_url + '">Back</a>', 'text/html; charset=utf-8');
      if (req.method === 'POST') {   // paid: Stripe tells the site (unless asked not to), then sends the customer back
        Object.assign(s, { payment_status: 'paid', status: 'complete' });
        if (u.searchParams.get('hook') !== '0') await webhook(s);
        res.writeHead(303, { location: s.success_url.replace('{CHECKOUT_SESSION_ID}', s.id) }); return res.end();
      }
    }
    if (u.pathname === '/test/sessions') return send(res, 200, Object.values(sessions));
    if (req.method === 'POST' && u.pathname === '/v1/refunds') { const f = qs.parse(raw), r = { id: 're_' + (++n), payment_intent: f.payment_intent, amount: +f.amount, status: 'succeeded' }; refunds.push(r); return send(res, 200, r); }
    if (u.pathname === '/test/refunds') return send(res, 200, refunds);
    if (u.pathname === '/test/calls') return send(res, 200, calls);
    m = /^\/test\/paid\/([\w]+)$/.exec(u.pathname);   // mark paid without the customer coming back, and send (or not) the signed message
    if (m && sessions[m[1]]) { Object.assign(sessions[m[1]], { payment_status: 'paid', status: 'complete' }); return send(res, 200, { hook: u.searchParams.get('hook') === '0' ? null : await webhook(sessions[m[1]], { badSig: u.searchParams.get('bad') === '1' }) }); }
    send(res, 404, { error: { message: 'not found' } });
  });
}).listen(PORT, '127.0.0.1', () => console.log('mock stripe on ' + PORT));
