// The online store (against tests/mock-stripe.js, started here). Off: ordering works as before, with real totals for
// any number (three-for deals) and Profile Plus free on new tags. On: stock is the spares written in Tagsmith (sold out
// at none left, held while a checkout is open), an order is paid by card at checkout and only becomes an order once
// it's paid, Florida tax on pickups and FL shipping when its switch is on, a gift card pays tax too, a customer can
// cancel and get their card refunded, local orders (ask, approve, private link, order with no checkout), a spare
// written over in Tagsmith comes off stock, people waiting are told when a spare comes back, and the owner isn't
// counted as a visitor. Then the build page and /pay/ in a browser.
// Run against `wrangler dev` with STRIPE_KEY sk_test_..., STRIPE_WEBHOOK whsec_local and STRIPE_API on 8797.
const assert = require('assert');
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', STRIPE = 'http://127.0.0.1:8797', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const sessions = async () => (await fetch(STRIPE + '/test/sessions')).json();
(async () => {
  const stripe = spawn('node', [__dirname + '/mock-stripe.js', BASE, 'whsec_local'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { await fetch(STRIPE + '/test/sessions'); break; } catch (e) { await wait(100); } }
  try {
    const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
    const card = (name, extra) => Object.assign({ type: 'b', name, payload: K.encode('b', { name, links: [] }), item: 'card', contact: { name, phone: '555 010 2000', email: name.toLowerCase().replace(/ /g, '') + '@example.com' } }, extra || {});
    const spare = async (item, type, stickered) => { const s = (await call('POST', '/api/stock', { type: type || 'b', item }, owner)).data.stock; await call('POST', '/api/stock/' + s.code + '/written', ['card', 'counterset', 'lifeline'].includes(item) && !stickered ? { bare: true } : {}, owner); return s.code; };
    const prods = async () => Object.fromEntries((await call('GET', '/api/products')).data.products.map(p => [p.id, p]));
    const reqs = async () => (await call('GET', '/api/requests', null, owner)).data.requests;

    // ---- store off: as before, with real totals for any number and Profile Plus included
    assert.strictEqual((await call('GET', '/api/site')).data.store, null);
    assert.strictEqual((await prods()).sticker.left, undefined, 'no stock counts while it\'s off');
    let r = await call('POST', '/api/requests', Object.assign(card('Sam Sticker'), { item: 'sticker', qty: 4 }), null, null, '10.40.0.1');
    assert.strictEqual(r.status, 201); assert.strictEqual(r.data.due, 3500, 'three for $25 plus one at $10');
    r = await call('POST', '/api/requests', Object.assign(card('Pat Plus'), { payload: K.encode('b', { name: 'Pat Plus', links: [], fx: 'b=ember' }) }), null, null, '10.40.0.2');
    assert.strictEqual(r.status, 201); assert.strictEqual(r.data.due, 2500, 'Profile Plus is free on a new tag');
    assert.ok(!r.data.checkout);

    // ---- switching it on: needs spares first
    assert.match((await call('PUT', '/api/store', { on: true }, owner)).data.error, /Write some spares in Tagsmith first/);
    const st1 = await spare('sticker'), st2 = await spare('sticker'), c1 = await spare('card'), c2 = await spare('card'), c3 = await spare('card');
    await spare('card', 'b', true);   // a card with a sticker on already: for selling in person, not online
    let s = (await call('PUT', '/api/store', { on: true }, owner)).data;
    assert.deepStrictEqual([s.on, s.live], [true, true]);
    assert.deepStrictEqual((await call('GET', '/api/site')).data.store, { tax: false, taxRate: 6.5 });
    assert.match((await call('GET', '/api/faq')).data.faqs.find(f => f.q === 'How do I pay?').a, /^By card when you order[\s\S]*ask for a local order/);
    let p = await prods();
    assert.deepStrictEqual([p.sticker.left, p.card.left, p.pettag.out, p.pettag.left, p.change.left], [2, 3, true, 0, undefined]);
    assert.match((await call('POST', '/api/requests', Object.assign(card('Rex'), { type: 'p', item: 'pettag' }), null, null, '10.40.0.3')).data.error, /sold out/);
    r = await call('POST', '/api/requests', Object.assign(card('Three Stickers'), { item: 'sticker', qty: 3 }), null, null, '10.40.0.3');
    assert.deepStrictEqual([r.status, r.data.left], [409, 2]); assert.match(r.data.error, /Only 2 left/);

    // ---- a card, picked up: paid at checkout, and only an order once it's paid
    const before = (await reqs()).length;
    r = await call('POST', '/api/requests', card('Ann Card'), null, null, '10.40.0.4');
    assert.strictEqual(r.status, 200); assert.match(r.data.checkout, /8797\/checkout\/cs_test_/); assert.strictEqual(r.data.total, 2500);
    assert.strictEqual((await reqs()).length, before, 'no order until it\'s paid');
    assert.strictEqual((await prods()).card.left, 2, 'held while the checkout is open');
    let sess = (await sessions()).slice(-1)[0];
    assert.deepStrictEqual(sess.lines, [{ name: 'Etchwell: The Card (Ann Card)', amount: 2500 }]);
    assert.ok(sess.expires_at > Date.now() / 1000 + 25 * 60, 'the checkout page lasts about half an hour');
    const ck = r.data.ck, claim = r.data.claim;
    assert.strictEqual((await call('GET', '/api/checkout/' + ck)).data.status, 'open');
    await fetch(STRIPE + '/test/paid/' + sess.id);   // Stripe's signed message
    let c = (await call('GET', '/api/checkout/' + ck)).data;
    assert.deepStrictEqual([c.status, c.total, /^R-\d{4}$/.test(c.ref)], ['paid', 2500, true]);
    const ann = (await reqs()).find(x => x.ref === c.ref);
    assert.deepStrictEqual([ann.store, ann.paid, ann.paidSale.price, ann.paidSale.method, ann.due, ann.status], [true, true, 2500, 'online', 2500, 'new']);
    await fetch(STRIPE + '/test/paid/' + sess.id);   // sent again: still one order
    assert.strictEqual((await reqs()).filter(x => x.contact.name === 'Ann Card').length, 1);
    assert.strictEqual((await prods()).card.left, 2, 'a paid order holds its spare until it\'s made');
    for (let i = 0; i < 20 && !(await mails()).some(m => /receipt/i.test(m.subject) && m.to[0] === 'anncard@example.com'); i++) await wait(150);
    assert.ok((await mails()).some(m => /receipt/i.test(m.subject) && m.to[0] === 'anncard@example.com'), 'a receipt');
    console.log('checkout ok');

    // ---- Florida tax: on pickups and FL shipping, not on shipping itself or out of state
    await call('PUT', '/api/site/shipping', { on: true, price: 400 }, owner);
    s = (await call('PUT', '/api/store', { tax: true }, owner)).data; assert.deepStrictEqual([s.on, s.tax], [true, true]);
    r = await call('POST', '/api/requests', Object.assign(card('Fay Florida'), { ship: { line1: '1 Beach St', city: 'Daytona Beach', state: 'FL', zip: '32114' } }), null, null, '10.40.0.5');
    assert.strictEqual(r.data.total, 2500 + 400 + 163);
    assert.deepStrictEqual((await sessions()).slice(-1)[0].lines.map(l => l.amount), [2500, 400, 163]);
    r = await call('POST', '/api/requests', Object.assign(card('Gus Georgia'), { ship: { line1: '2 Main St', city: 'Cedartown', state: 'GA', zip: '30125' } }), null, null, '10.40.0.6');
    assert.strictEqual(r.data.total, 2900, 'no Florida tax on an order shipped out of state');
    assert.strictEqual((await prods()).card.left, 0, 'three checkouts open: every card spare is held');
    assert.strictEqual((await call('POST', '/api/requests', card('One Too Many'), null, null, '10.40.0.7')).status, 409);
    console.log('tax ok');

    // ---- cancelling before we start: the card payment goes back, the order is called off and its spare freed
    let x = await call('POST', '/api/cancel', { ref: ann.ref, claims: ['wrong'] });
    assert.strictEqual(x.status, 404, 'only the person who ordered');
    x = await call('POST', '/api/cancel', { ref: ann.ref, claims: [claim] });
    assert.deepStrictEqual([x.status, x.data.refunded], [200, 2500]);
    const refunds = await (await fetch(STRIPE + '/test/refunds')).json();
    assert.deepStrictEqual(refunds.map(f => [f.payment_intent, f.amount]), [['pi_' + sess.id.slice(3), 2500]]);
    const gone = (await reqs()).find(y => y.ref === ann.ref);
    assert.deepStrictEqual([gone.status, gone.paidSale.price], ['dismissed', 0]);
    assert.strictEqual((await call('POST', '/api/cancel', { ref: ann.ref, claims: [claim] })).data.already, true);
    console.log('cancel and refund ok');

    // ---- a local order: they ask, we approve, they build from the link and pay when we bring it
    x = await call('POST', '/api/local', { name: 'Lou Local', phone: '555 010 3000', email: 'lou@example.com', item: 'sticker', qty: 2, spot: 'The library on Main St', when: 'Saturday morning' }, null, null, '10.40.0.8');
    assert.strictEqual(x.status, 201);
    let store = (await call('GET', '/api/store', null, owner)).data;
    const ask = store.local.find(a => a.name === 'Lou Local');
    assert.deepStrictEqual([ask.status, ask.qty, ask.itemName, ask.link], ['new', 2, 'Tap sticker', '']);
    x = await call('POST', '/api/local/' + ask.id + '/approve', {}, owner);
    assert.strictEqual(x.data.emailed, true); const token = /local=([A-Z0-9]{20})/.exec(x.data.link)[1];
    assert.ok((await mails()).some(m => m.to[0] === 'lou@example.com' && m.text.includes(x.data.link) && /\$sadrider07/.test(m.text)));
    assert.strictEqual((await prods()).sticker.left, 0, 'an approved ask holds its stickers');
    assert.strictEqual((await call('GET', '/api/local/' + token)).data.spot, 'The library on Main St');
    assert.match((await call('POST', '/api/requests', Object.assign(card('Lou Local'), { item: 'sticker', qty: 3, local: token }), null, null, '10.40.0.8')).data.error, /This link is for 2 × Tap sticker/);
    x = await call('POST', '/api/requests', Object.assign(card('Lou Local'), { item: 'sticker', qty: 2, local: token }), null, null, '10.40.0.8');
    assert.strictEqual(x.status, 201); assert.ok(!x.data.checkout, 'no checkout: they pay when we bring it');
    assert.deepStrictEqual([x.data.due, x.data.local], [2130, { spot: 'The library on Main St', when: 'Saturday morning' }], 'Florida tax on a local order too');
    assert.strictEqual((await call('GET', '/api/local/' + token)).status, 404, 'the link works once');
    const lou = (await reqs()).find(y => y.ref === x.data.ref);
    assert.deepStrictEqual([lou.local.spot, lou.store, lou.paid], ['The library on Main St', false, false]);
    assert.strictEqual((await prods()).sticker.left, 0, 'held until it\'s made');
    console.log('local order ok');

    // ---- Tagsmith writes the order over a spare: that spare is out of stock for good
    assert.deepStrictEqual((await call('POST', '/api/stock/' + st1 + '/used', { request: lou.id }, owner)).data, { ok: true, used: st1 });
    assert.strictEqual((await call('POST', '/api/stock/' + st1 + '/used', {}, owner)).data.ok, false, 'twice is harmless');
    await call('POST', '/api/requests/' + lou.id, { status: 'done' }, owner);
    store = (await call('GET', '/api/store', null, owner)).data;
    assert.deepStrictEqual(store.stock.find(l => l.id === 'sticker'), { id: 'sticker', name: 'Tap sticker', spares: 1, held: 0, left: 1, from: '', stickered: 0 });
    assert.strictEqual(store.stock.find(l => l.id === 'card').stickered, 1, 'the card with a sticker on is counted apart, for selling in person');
    assert.ok(!(await call('GET', '/api/stock', null, owner)).data.stock.some(y => y.code === st1));
    console.log('spare used ok');

    // ---- back in stock: a spare written for something sold out tells whoever asked
    await call('POST', '/api/notify', { kind: 'stock:pettag', email: 'pet@example.com' });
    await spare('pettag', 'p');
    for (let i = 0; i < 20 && !(await mails()).some(m => m.to[0] === 'pet@example.com'); i++) await wait(150);
    assert.match((await mails()).find(m => m.to[0] === 'pet@example.com').subject, /Pet tag is back/);
    console.log('back in stock ok');

    // ---- a gift card pays for tax too (tax is on the price before it)
    const kim = await call('POST', '/api/account/signup', { name: 'Kim Gift', email: 'kimgift@example.com', password: 'kim-gift-2026' }, null, null, '10.40.0.9');
    await call('POST', '/api/codes', { code: 'GIFTKIM', kind: 'gift', offCents: 1000 }, owner);
    await spare('card');
    x = await call('POST', '/api/requests', Object.assign(card('Kim Gift'), { code: 'GIFTKIM' }), null, kim.cookie, '10.40.0.9');
    assert.strictEqual(x.status, 200, JSON.stringify(x.data));
    assert.strictEqual(x.data.total, 2500 + 163 - 1000);
    assert.deepStrictEqual((await sessions()).slice(-1)[0].lines.map(l => l.amount), [1663]);
    console.log('gift card ok');

    // ---- the owner, signed in to his own account, isn't counted as someone on the site
    const me = await call('POST', '/api/account/signup', { name: 'Hunter', email: 'hunter@example.com', password: 'hunter-own-2026' }, null, null, '10.40.0.10');
    await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, me.cookie)).data.me.id + '/me', { on: true }, owner);
    const was = (await call('GET', '/api/live', null, owner)).data.count;
    await call('POST', '/api/presence', { id: 'ownerdevice01', page: '/shop/' }, null, me.cookie);
    assert.strictEqual((await call('GET', '/api/live', null, owner)).data.count, was, 'the owner isn\'t a visitor');
    await call('POST', '/api/presence', { id: 'visitor000001', page: '/shop/' });
    assert.strictEqual((await call('GET', '/api/live', null, owner)).data.count, was + 1, 'a visitor is');
    console.log('presence ok');

    // ---- in a browser: the build page adds it up and pays, and /pay/ shows the order
    const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const errors = [], watch = pg => { pg.on('pageerror', e => errors.push(String(e))); pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.40.0.20' } });
    const pg = await ctx.newPage(); watch(pg);
    await pg.goto(BASE + '/build/?type=b&item=card'); await pg.fill('#f-name', 'Bea Browser');
    while (!(await pg.locator('#f-cname').count())) { await pg.click('#next'); await pg.waitForTimeout(150); }
    await pg.fill('#f-cname', 'Bea Browser'); await pg.fill('#f-cemail', 'bea@example.com');
    await pg.waitForSelector('.paytotal');
    assert.match(await pg.innerText('.paytotal'), /The Card\s+\$25[\s\S]*Florida sales tax \(6\.5%\)\s+\$1\.63[\s\S]*Total\s+\$26\.63/);
    assert.strictEqual(await pg.innerText('#next'), 'Pay $26.63');
    assert.match(await pg.innerText('#panel'), /Paying cash or Cash App\? Ask for a local order/);
    await Promise.all([pg.waitForURL(/8797\/checkout\//), pg.click('#next')]);
    assert.strictEqual(await pg.innerText('#amt'), '$26.63');
    await Promise.all([pg.waitForURL(/\/pay\/\?ck=/), pg.click('#pay')]);
    await pg.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.match(await pg.innerText('#app'), /Your order R-\d{4} is paid \(\$26\.63, with \$1\.63 Florida sales tax\)/);
    assert.strictEqual(await pg.evaluate(() => localStorage.getItem('ew.build')), null, 'the saved card became the order');
    // a local order link opens with the spot and no checkout
    x = await call('POST', '/api/local', { name: 'Lia Link', phone: '555 010 3100', item: 'pettag', qty: 1, spot: 'Ocean Center' }, null, null, '10.40.0.21');
    const lia = (await call('GET', '/api/store', null, owner)).data.local.find(a => a.name === 'Lia Link');
    const link = (await call('POST', '/api/local/' + lia.id + '/approve', {}, owner)).data.link;
    const lp = await ctx.newPage(); watch(lp);
    await lp.goto(link.replace('http://127.0.0.1:8787', BASE) + '&type=p');
    await lp.fill('#f-name', 'Rex'); await lp.fill('#f-phone', '555 010 1000');
    while (!(await lp.locator('#f-cname').count())) { await lp.click('#next'); await lp.waitForTimeout(150); }
    await lp.waitForFunction(() => /Your local order/.test(document.body.innerText));
    assert.match(await lp.innerText('#panel'), /bring your Pet tag to Ocean Center/);
    assert.strictEqual(await lp.locator('.paytotal').count(), 0);
    assert.strictEqual(await lp.innerText('#next'), 'Send my local order');
    await lp.click('#next'); await lp.waitForFunction(() => /Request sent/.test(document.body.innerText));
    assert.match(await lp.innerText('#panel'), /We'll bring it to Ocean Center\.[\s\S]*Pay \$15\.98 cash, or Cash App to \$sadrider07, when you get it/);
    assert.deepStrictEqual(errors, []);
    await b.close();
    console.log('browser ok');

    // ---- registered for Florida tax: it's on every tag sold here, in person and with the store off too
    const pt = await spare('pettag', 'p');
    const sold = (await call('POST', '/api/stock/' + pt + '/sell', { inPerson: true }, owner)).data.sale;
    assert.deepStrictEqual([sold.price, sold.tax], [1598, 98], 'a $15 pet tag in person: $15.98 with tax');
    s = (await call('PUT', '/api/store', { on: false }, owner)).data; assert.deepStrictEqual([s.on, s.tax], [false, true]);
    assert.strictEqual((await call('GET', '/api/site')).data.taxRate, 6.5);
    x = await call('POST', '/api/requests', Object.assign(card('Sid Sticker'), { item: 'sticker' }), null, null, '10.40.0.30');
    assert.deepStrictEqual([x.status, x.data.due, !!x.data.checkout], [201, 1065, false], 'store off: pay later, tax on top');
    x = await call('POST', '/api/requests', Object.assign(card('Five Same'), { qty: 5 }), null, null, '10.40.0.31');
    assert.strictEqual(x.data.due, 7500 + 488, 'five of the same card at the Counter Set price, plus tax');
    const gl = (await call('GET', '/api/glance', null, owner)).data.glance;
    assert.ok(gl.month.tax >= 98, 'the month shows the tax to set aside');
    console.log('tax ok');
    console.log('store ok');
  } finally { stripe.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
