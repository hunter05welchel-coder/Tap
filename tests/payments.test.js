// Paying by card with Stripe Checkout (against tests/mock-stripe.js, started here): pay right after ordering, from
// the account, or by Stripe's own signed message; each payment is recorded once as a paid sale with a receipt; a paid
// change goes straight onto the tag; only the order's owner (account or this browser's claim) can open its checkout.
// Run against `wrangler dev` with STRIPE_KEY sk_test_..., STRIPE_WEBHOOK whsec_local and STRIPE_API on 8797.
const assert = require('assert');
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', STRIPE = 'http://127.0.0.1:8797', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
(async () => {
  const stripe = spawn('node', [__dirname + '/mock-stripe.js', BASE, 'whsec_local'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { await fetch(STRIPE + '/test/sessions'); break; } catch (e) { await wait(100); } }
  try {
    const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
    assert.strictEqual((await call('GET', '/api/site')).data.payOnline, true);
    const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
    const phone = ip => b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } });
    // ---- order a pet tag (no account) and pay by card straight away
    const p = await (await phone('10.30.0.1')).newPage(); watch(p);
    await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
    while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); }
    await p.fill('#f-cname', 'Ann'); await p.fill('#f-cemail', 'ann@example.com'); await p.click('#next');
    await p.waitForSelector('.paybox [data-act="paycard"]');
    assert.match(await p.innerText('.paybox'), /Pay \$15 by card[\s\S]*Apple Pay, Google Pay or Cash App Pay[\s\S]*Pay \$15 with Cash App/);
    await Promise.all([p.waitForURL(/127\.0\.0\.1:8797\/checkout\//), p.click('.paybox [data-act="paycard"]')]);
    assert.match(await p.innerText('h1'), /Etchwell R-0001: Pet tag/); assert.strictEqual(await p.innerText('#amt'), '$15.00');
    const sess = (await (await fetch(STRIPE + '/test/sessions')).json())[0];
    assert.deepStrictEqual([sess.customer_email, sess.metadata.request, /\/pay\/\?ref=R-0001&session=\{CHECKOUT_SESSION_ID\}$/.test(sess.success_url)], ['ann@example.com', '1', true]);
    await Promise.all([p.waitForURL(/\/pay\/\?ref=R-0001&session=/), p.click('#pay')]);
    await p.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.match(await p.innerText('#app'), /R-0001 is paid \(\$15\)\. We'll make it[\s\S]*receipt is on its way/);
    let sales = (await call('GET', '/api/sales', null, owner)).data.sales;
    assert.deepStrictEqual(sales.map(x => [x.price, x.paid, x.method, x.customer]), [[1500, true, 'online', 'Ann']]);
    // Stripe's message and the customer's return were both handled, but it's one sale; and a receipt went out
    await p.reload(); await p.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.length, 1, 'recorded once');
    for (let i = 0; i < 20 && !(await mails()).some(m => /receipt/i.test(m.subject)); i++) await wait(150);
    const rc = (await mails()).find(m => m.to[0] === 'ann@example.com' && /receipt/i.test(m.subject));
    assert.ok(rc, 'a receipt'); assert.match(rc.text, /Pet tag   \$15[\s\S]*Paid by card online on /);
    // the starting "How do I pay?" answer and the shop's Paying line now mention card
    assert.match((await call('GET', '/api/faq')).data.faqs.find(f => f.q === 'How do I pay?').a, /^By card online/);
    const sp = await (await phone('10.30.0.9')).newPage(); watch(sp); await sp.goto(BASE + '/shop/');
    await sp.waitForFunction(() => /By card online, in cash/.test(document.body.innerText));
    // paid already: no second checkout
    const claims = await p.evaluate(() => JSON.parse(localStorage.getItem('ew.claims') || '[]'));
    assert.match((await call('POST', '/api/pay', { ref: 'R-0001', claims })).data.error, /paid already/);
    // someone else can't open it
    assert.strictEqual((await call('POST', '/api/pay', { ref: 'R-0001', claims: ['nope'] })).status, 404);
    console.log('pay after ordering ok');

    // ---- an account's order, paid from the account page; Stripe's message arrives without the customer coming back
    const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.30.0.2');
    const o = await call('POST', '/api/requests', { type: 'b', name: 'Kim Park', payload: K.encode('b', { name: 'Kim Park', links: [] }), item: 'card', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.30.0.2');
    const kp = await (await phone('10.30.0.2')).newPage(); watch(kp);
    await b.contexts()[b.contexts().length - 1].addCookies([{ name: 'ew_s', value: kim.cookie.split('=').slice(1).join('='), url: BASE }]);
    await kp.goto(BASE + '/account/'); await kp.waitForSelector('[data-paycard="' + o.data.ref + '"]');
    await Promise.all([kp.waitForURL(/8797\/checkout\//), kp.click('[data-paycard="' + o.data.ref + '"]')]);
    const ks = (await (await fetch(STRIPE + '/test/sessions')).json()).pop();
    assert.strictEqual(ks.amount_total, 2500);
    // a forged message is refused
    assert.strictEqual((await (await fetch(STRIPE + '/test/paid/' + ks.id + '?bad=1')).json()).hook, 400);
    assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.length, 1);
    assert.strictEqual((await (await fetch(STRIPE + '/test/paid/' + ks.id)).json()).hook, 200);
    sales = (await call('GET', '/api/sales', null, owner)).data.sales;
    assert.deepStrictEqual(sales.find(x => x.customer === 'Kim Park') && [sales.find(x => x.customer === 'Kim Park').price, sales.find(x => x.customer === 'Kim Park').method], [2500, 'online']);
    await kp.goto(BASE + '/account/'); await kp.waitForSelector('.order');
    assert.strictEqual(await kp.locator('[data-paycard]').count(), 0, 'nothing left to pay');
    assert.match(await kp.innerText('.order'), /Paid/);
    console.log('pay from the account ok');

    // ---- a paid change goes straight onto the tag; leaving Stripe's page charges nothing
    const kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
    const card = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104000' }) }, owner)).data.card;
    await call('POST', '/api/cards/' + card.code + '/owner', { customer: kimId, role: 'owner' }, owner);
    await call('POST', '/api/test/age', { code: card.code, days: 40 }, owner);
    const newer = K.encode('p', { name: 'Biscuit', phone: '5550104999' });
    const ch = await call('POST', '/api/account/cards/' + card.code + '/request', { kind: 'change', name: 'Biscuit', payload: newer }, null, kim.cookie);
    const cp = await call('POST', '/api/pay', { ref: ch.data.ref }, null, kim.cookie);
    await kp.goto(cp.data.url); await Promise.all([kp.waitForURL(/\/pay\/\?ref=.*cancelled=1/), kp.click('#back')]);
    await kp.waitForFunction(() => /Nothing was charged/.test(document.body.innerText));
    assert.match(await kp.innerText('#app'), /Pay \$5 by card/);
    await Promise.all([kp.waitForURL(/8797\/checkout\//), kp.click('#again')]);
    await Promise.all([kp.waitForURL(/\/pay\/\?ref=/), kp.click('#pay')]);
    await kp.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.match(await kp.innerText('#app'), /Your change is on your tag now/);
    assert.strictEqual((await call('GET', '/api/card/' + card.code)).data.payload, newer, 'on the tag');
    assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(r => r.ref === ch.data.ref).status, 'done');
    console.log('paid change goes on ok');
    // several of something has a real total now, and can be paid by card like any order
    const free = await call('POST', '/api/requests', { type: 'p', name: 'Two', payload: K.encode('p', { name: 'Two', phone: '5550101111' }), item: 'pettag', qty: 2, contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.30.0.2');
    assert.strictEqual(free.data.due, 3000);
    assert.match((await call('POST', '/api/pay', { ref: free.data.ref }, null, kim.cookie)).data.url, /8797\/checkout\//);
    assert.deepStrictEqual(errors, []);
    console.log('payments ok');
    await b.close();
  } finally { stripe.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
