// Shipping: off until the owner sets a price and switches it on. Then an order can be shipped: the address is asked
// for, the price (or free over an amount) is added to what they pay, the owner marks it shipped with tracking, and
// the customer gets an alert with a link to track it and sees it on their order.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 25; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject)); if (m) return m; await wait(150); } return null; };
const ADDR = { line1: '245 N Main St', line2: 'Apt 2', city: 'Daytona Beach', state: 'FL', zip: '32118' };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const verify = async email => { let vm; for (let i = 0; i < 30 && !vm; i++) { vm = (await mails()).filter(x => x.to[0] === email && /#verify=/.test(x.text)).pop(); if (!vm) await wait(150); } await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] }); };
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.97.0.1');
  await verify('kim@example.com');
  // off: not offered, and turned away if asked for anyway
  assert.strictEqual((await call('GET', '/api/site')).data.shipping, null);
  const early = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' }, ship: ADDR }, null, kim.cookie, '10.97.0.1');
  assert.match(early.data.error, /not shipping orders yet/);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = async (ip, cookie) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };
  const kp = await phone('10.97.0.1', kim.cookie);
  const toOrderStep = async () => {
    await kp.goto(BASE + '/build/'); await kp.evaluate(() => localStorage.removeItem('ew.build'));
    await kp.goto(BASE + '/build/?type=p&item=pettag'); await kp.fill('#f-name', 'Rex'); await kp.fill('#f-phone', '555 010 1000');
    while (!(await kp.locator('#f-cname').count())) { await kp.click('#next'); await kp.waitForTimeout(150); }
  };
  await toOrderStep(); assert.strictEqual(await kp.locator('[data-getit]').count(), 0);

  // ---- the owner sets it up on the dev side
  const d = await phone('10.97.0.3');
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x#go=settings'); await d.waitForSelector('[data-acc="shipping"]');
  assert.match(await d.innerText('[data-acc="shipping"]'), /Shipping[\s\S]*Off/);
  await d.click('[data-acc="shipping"]'); await d.waitForSelector('#sh-price', { state: 'visible' });
  await d.check('#sh-on'); await d.click('[data-shipsave]'); await d.waitForSelector('#sh-err:not([hidden])');
  assert.match(await d.innerText('#sh-err'), /Set the shipping price first/);
  await d.fill('#sh-price', '4.50'); await d.fill('#sh-free', '20'); await d.click('[data-shipsave]');
  await d.waitForFunction(() => /Shipping saved/.test(document.getElementById('toast').textContent));
  assert.deepStrictEqual((await call('GET', '/api/site')).data.shipping, { price: 450, freeOver: 2000 });
  console.log('switch on ok');

  // ---- Kim orders a pet tag, shipped: address asked for, $4.50 added
  await toOrderStep(); await kp.waitForSelector('[data-getit="ship"]');
  assert.match(await kp.innerText('[data-getit="ship"]'), /Ship it to me \(\$4\.50, free over \$20\)/);
  await kp.click('[data-getit="ship"]'); await kp.waitForSelector('#f-sline1');
  assert.match(await kp.innerText('#panel'), /Shipping is \$4\.50, added to what you pay/);
  await kp.click('#next'); await kp.waitForFunction(() => /Add the street, city, state and ZIP/.test(document.body.innerText));
  await kp.fill('#f-sline1', ADDR.line1); await kp.fill('#f-sline2', ADDR.line2); await kp.fill('#f-scity', ADDR.city); await kp.fill('#f-sstate', 'fl'); await kp.fill('#f-szip', ADDR.zip);
  await kp.click('#next'); await kp.waitForSelector('.paybox');
  assert.match(await kp.innerText('.paybox'), /Pay \$19\.50 with Cash App/);
  assert.ok(await kp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  let r = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.deepStrictEqual([r.ship.to, r.ship.cents, r.due], [ADDR, 450, 1950]);
  // over the free amount: shipping is free
  const big = await call('POST', '/api/requests', { type: 'b', name: 'Kim Park', payload: K.encode('b', { name: 'Kim Park', links: [] }), item: 'card', contact: { name: 'Kim Park', email: 'kim@example.com' }, ship: ADDR }, null, kim.cookie, '10.97.0.1');
  assert.strictEqual(big.data.due, 2500, 'free shipping over $20');
  console.log('order shipped ok');

  // ---- made, then shipped with tracking: Kim is told, with a tracking link
  await call('POST', '/api/requests/' + r.id, { status: 'done' }, owner);
  assert.match((await call('POST', '/api/test/daily', {})).data.summary.body, /1 to ship/);
  await d.goto(BASE + '/dev/?y'); await d.waitForFunction(() => /1 to ship/.test(document.getElementById('view').innerText));
  await d.goto(BASE + '/dev/?z#open=req:' + r.id); await d.waitForSelector('[data-form="shipped"]');
  assert.match(await d.innerText('#detail'), /Ship to Kim Park[\s\S]*245 N Main St\s+Apt 2\s+Daytona Beach, FL 32118[\s\S]*Shipping \$4\.50/);
  await d.fill('#sp-track', '9400 1118 9922 3344 5566 77'); await fetch(MOCK + '/clear', { method: 'POST' });
  await d.click('[data-form="shipped"] [type=submit]'); await d.waitForFunction(() => /Marked shipped/.test(document.getElementById('toast').textContent));
  const m = await mailTo('kim@example.com', /Your order is on its way/);
  assert.ok(m && /tools\.usps\.com\/go\/TrackConfirmAction\?tLabels=9400111899223344556677/.test(m.text));
  await d.waitForSelector('[data-shipundo]'); assert.match(await d.innerText('#detail'), /Shipped[\s\S]*USPS 9400111899223344556677[\s\S]*Track/);
  // Kim's order shows it
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('.order');
  assert.match(await kp.innerText('.order >> nth=1'), /Shipped[\s\S]*In the mail to Daytona Beach, FL · Track it/);
  assert.deepStrictEqual(errors, []);
  console.log('shipping ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
