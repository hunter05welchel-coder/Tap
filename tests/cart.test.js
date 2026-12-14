// The cart: while ordering is paused, a visitor builds a card to the end, makes an account right there and saves it to
// their cart; their account shows it (Order waits for opening; Edit updates the same one); opening tells each cart
// holder once (no double email for someone also on the waiting list); the account note can be cleared; ordering from
// the cart takes it out of the cart. Also: links inside the builder's little preview don't go anywhere.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 30; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject + '\n' + x.text)); if (m) return m; await wait(150); } return null; };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  assert.strictEqual((await call('PUT', '/api/site/ordering', { on: false }, owner)).status, 200);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], phone = async ip => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); const p = await c.newPage(); p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); return p; };
  const toOrderStep = async p => { while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); } };
  const cartOf = p => p.evaluate(() => fetch('/api/account/cart').then(r => r.json()));

  // ---- a new visitor builds a pet tag while ordering is paused, and saves it with a new account
  const p = await phone('10.98.0.1');
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
  await toOrderStep(p);
  assert.match(await p.innerText('.note.paused'), /not taking orders yet[\s\S]*save it to your cart/);
  assert.strictEqual(await p.textContent('#next'), 'Save to my cart');
  assert.strictEqual(await p.locator('.savelater').count(), 0, 'while paused the main button is the save');
  await p.click('#next'); await p.waitForSelector('#cartask');
  assert.match(await p.innerText('#cartask'), /Make your free account to save it[\s\S]*We'll email you when we open/);
  await p.fill('#ca-name', 'Kim Park'); await p.fill('#ca-email', 'kim@example.com');
  await p.click('[data-act="cartacct"]'); await p.waitForFunction(() => /Make a password/.test(document.querySelector('.err') ? document.querySelector('.err').textContent : ''));
  await p.fill('#ca-pass', 'kim-park-2026');
  assert.ok(!(await p.evaluate(() => localStorage.getItem('ew.build') || '')).includes('kim-park-2026'), 'the password is never kept on the phone');
  await p.click('[data-act="cartacct"]'); await p.waitForSelector('#panel .done');
  assert.match(await p.innerText('#panel .done'), /Saved to your cart[\s\S]*not taking orders yet[\s\S]*email you the moment we open/);
  let cart = await cartOf(p);
  assert.deepStrictEqual([cart.cart.length, cart.cart[0].name, cart.cart[0].item, cart.cart[0].qty, cart.open], [1, 'Rex', 'pettag', 1, false]);
  assert.ok(await mailTo('kim@example.com', /confirm/i), 'the usual sign-up email');
  const kimId = cart.cart[0].id;
  console.log('save while paused ok');

  // ---- her account: the Cart tab, waiting for opening; Edit updates the same one
  await p.goto(BASE + '/account/#cart'); await p.waitForSelector('#cart');
  assert.strictEqual(await p.innerText('.tabbar [data-view="cart"] .dot'), '1');
  assert.match(await p.innerText('#app'), /not taking orders yet[\s\S]*Rex[\s\S]*Pet tag · \$15[\s\S]*Order when we open/);
  assert.strictEqual(await p.locator('.cartitem a.btn.gold').count(), 0, 'no Order link until we open');
  await p.click('.cartitem a:has-text("Edit")'); await p.waitForSelector('#f-name');
  assert.strictEqual(await p.inputValue('#f-name'), 'Rex');
  await p.fill('#f-name', 'Rex II'); await toOrderStep(p);
  assert.strictEqual(await p.textContent('#next'), 'Update my cart');
  await p.click('#next'); await p.waitForSelector('#panel .done');
  cart = await cartOf(p); assert.deepStrictEqual([cart.cart.length, cart.cart[0].id, cart.cart[0].name], [1, kimId, 'Rex II'], 'the same one, updated');
  // someone else can't open it
  const bo = await call('POST', '/api/account/signup', { name: 'Bo Lee', email: 'bo@example.com', password: 'bo-lee-2026-x' }, null, null, '10.98.0.2');
  assert.strictEqual((await call('GET', '/api/account/cart/' + kimId, null, null, bo.cookie)).status, 404);
  assert.strictEqual((await call('GET', '/api/account/cart', null, null, null)).status, 401);
  console.log('account cart ok');

  // ---- someone with an account already: signing up with that email switches to Log in
  const q = await phone('10.98.0.3');
  await q.goto(BASE + '/build/?type=p&item=pettag'); await q.fill('#f-name', 'Milo'); await q.fill('#f-phone', '555 010 2000');
  await toOrderStep(q); await q.click('#next'); await q.waitForSelector('#cartask');
  await q.fill('#ca-name', 'Bo Lee'); await q.fill('#ca-email', 'bo@example.com'); await q.fill('#ca-pass', 'whatever-123');
  await q.click('[data-act="cartacct"]'); await q.waitForFunction(() => /Log in to save it/.test((document.getElementById('cartask') || {}).textContent || ''));
  assert.match(await q.innerText('.err'), /already an account/);
  await q.fill('#ca-pass', 'bo-lee-2026-x'); await q.press('#ca-pass', 'Enter'); await q.waitForSelector('#panel .done');
  assert.strictEqual((await call('GET', '/api/account/cart', null, null, bo.cookie)).data.cart[0].name, 'Milo');
  // Bo is also on the email-me list: he should hear once, about his cart
  await call('POST', '/api/notify', { kind: 'ordering', email: 'bo@example.com' }, null, null, '10.98.0.3');
  await call('POST', '/api/notify', { kind: 'ordering', email: 'ann@example.com' }, null, null, '10.98.0.4');
  // the cart has a limit, and checks what goes in it
  const many = []; for (let i = 0; i < 9; i++) many.push(await call('POST', '/api/account/cart', { type: 'p', name: 'Pet ' + i, payload: K.encode('p', { name: 'Pet ' + i, phone: '5550101000' }), item: 'pettag', qty: 1, state: { type: 'p' } }, null, bo.cookie));
  assert.ok(many.every(r => r.status === 201));
  const full = await call('POST', '/api/account/cart', { type: 'p', name: 'One more', payload: 'x', item: 'pettag', qty: 1, state: { type: 'p' } }, null, bo.cookie);
  assert.deepStrictEqual([full.status, /full/.test(full.data.error)], [400, true]);
  assert.strictEqual((await call('POST', '/api/account/cart', { type: 'b', name: 'X', payload: 'x', item: 'stand', qty: 1, state: {} }, null, bo.cookie)).status, 400, 'stands are for shop pages');
  for (const r of many) await call('DELETE', '/api/account/cart/' + r.data.item.id, null, null, bo.cookie);
  console.log('log in and limits ok');

  // ---- the owner sees who's waiting, then opens ordering: one email each, Kim even before confirming her email
  await fetch(MOCK + '/clear', { method: 'POST' });
  const live = (await call('GET', '/api/live', null, owner)).data; assert.deepStrictEqual([live.carts, live.waiting], [2, 2]);
  assert.strictEqual((await call('PUT', '/api/site/ordering', { on: true }, owner)).status, 200);
  const km = await mailTo('kim@example.com', /taking orders/); assert.ok(km, 'Kim is told'); assert.match(km.text, /card you saved is in your cart[\s\S]*\/account\/#cart/);
  assert.ok(await mailTo('bo@example.com', /taking orders/)); assert.ok(await mailTo('ann@example.com', /taking orders again/));
  await wait(600);
  assert.deepStrictEqual((await mails()).filter(x => /taking orders/.test(x.subject)).map(x => x.to[0]).sort(), ['ann@example.com', 'bo@example.com', 'kim@example.com'], 'one email each');
  // pausing and opening again with nothing new saved: no second email
  await call('PUT', '/api/site/ordering', { on: false }, owner); await fetch(MOCK + '/clear', { method: 'POST' }); await call('PUT', '/api/site/ordering', { on: true }, owner);
  await wait(800); assert.strictEqual((await mails()).filter(x => /taking orders/.test(x.subject)).length, 0);
  console.log('opening ok');

  // ---- Kim's account: the note (cleared for good), then Order from the cart
  await p.goto(BASE + '/account/'); await p.waitForSelector('.cartnote');
  assert.match(await p.innerText('.cartnote'), /We're taking orders/); assert.strictEqual(await p.getAttribute('.tabbar [data-view="cart"]', 'aria-current'), 'page', 'with only a cart, the account opens on it');
  await p.click('.cartnote [data-act="cartnoteoff"]'); await p.waitForFunction(() => !document.querySelector('.cartnote'));
  await wait(300); await p.reload(); await p.waitForSelector('.tabbar:not([hidden])'); assert.strictEqual(await p.locator('.cartnote').count(), 0, 'cleared stays cleared');
  await p.click('.tabbar [data-view="cart"]'); await p.waitForSelector('.cartitem a.btn.gold');
  await p.click('.cartitem a.btn.gold'); await p.waitForSelector('#f-cname');
  assert.strictEqual(await p.inputValue('#f-cname'), 'Kim Park', 'her details from her account');
  assert.match(await p.textContent('#next'), /Send|Pay/);
  assert.strictEqual(await p.locator('.savelater').count(), 1, 'Save for later is there while open too');
  await p.click('#next'); await p.waitForSelector('#panel .done .ref');
  assert.strictEqual((await cartOf(p)).cart.length, 0, 'ordered, so it left the cart');
  const reqs = (await call('GET', '/api/requests', null, owner)).data.requests; assert.ok(reqs.some(r => r.name === 'Rex II'));
  // while open, a signed-in person's Save for later goes straight in
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Biscuit'); await p.fill('#f-phone', '555 010 3000');
  await toOrderStep(p); await p.click('[data-act="cartsave"]'); await p.waitForSelector('#panel .done');
  assert.match(await p.innerText('#panel .done'), /Saved to your cart[\s\S]*whenever you're ready/);
  assert.strictEqual((await cartOf(p)).cart[0].name, 'Biscuit');
  console.log('order from cart ok');

  // ---- the builder's preview: Made by Etchwell doesn't open the site inside the little phone
  const v = await phone('10.98.0.5');
  await v.goto(BASE + '/c/?pv=1#' + K.encode('b', { name: 'Ana Ruiz', phone: '5550104000' })); await v.waitForSelector('a.credit');
  const before = v.url(); await v.click('a.credit'); await wait(500);
  assert.strictEqual(v.url(), before, 'the preview stays put');
  await v.goto(BASE + '/c/#' + K.encode('b', { name: 'Ana Ruiz', phone: '5550104000' })); await v.waitForSelector('a.credit');
  await Promise.all([v.waitForURL(/\/s\//), v.click('a.credit')]);   // the real card still links
  console.log('preview ok');

  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('cart ok');
})().catch(e => { console.error(e); process.exit(1); });
