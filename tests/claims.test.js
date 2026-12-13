// "I've paid by Cash App": the customer says they paid; the owner gets an alert and a pop-up on the dev side to
// confirm (a paid sale, a receipt, the customer told) or deny (the customer told it hasn't come through). Nothing
// counts as paid until confirmed. Also: an order paid before it's made, or made before it's paid, is one sale, never two.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 25; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject)); if (m) return m; await wait(150); } return null; };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const verify = async email => { let vm; for (let i = 0; i < 30 && !vm; i++) { vm = (await mails()).filter(x => x.to[0] === email && /#verify=/.test(x.text)).pop(); if (!vm) await wait(150); } await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] }); };
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter W', email: 'hunter@example.com', password: 'hunter-w-2026' }, null, null, '10.90.0.5');
  await verify('hunter@example.com');
  await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id + '/me', { on: true }, owner);
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.90.0.1');
  await verify('kim@example.com');
  const o = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.90.0.1');
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = async (ip, cookie) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };

  // ---- Kim says she paid
  const kp = await phone('10.90.0.1', kim.cookie);
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('[data-ipaid="R-0001"]');
  await kp.click('[data-ipaid="R-0001"]'); await kp.waitForSelector('.waitpay');
  assert.match(await kp.innerText('.order'), /We're checking your payment/);
  assert.strictEqual(await kp.locator('[data-ipaid]').count(), 0);
  assert.ok(await mailTo('hunter@example.com', /Check Cash App: R-0001/), 'the owner is alerted');
  assert.strictEqual((await call('POST', '/api/paid-claim', { ref: 'R-0001' }, null, kim.cookie)).status, 200, 'asking twice is fine');
  assert.strictEqual((await mails()).filter(m => /Check Cash App/.test(m.subject)).length, 1, 'but alerts once');
  // someone else can't claim it; the team can't confirm it
  const bo = await call('POST', '/api/account/signup', { name: 'Bo Lee', email: 'bo@example.com', password: 'bo-lee-2026-x' }, null, null, '10.90.0.2');
  assert.strictEqual((await call('POST', '/api/paid-claim', { ref: 'R-0001' }, null, bo.cookie)).status, 404);
  assert.strictEqual((await call('POST', '/api/paid-claims/order/1/confirm', {}, dana)).status, 403);
  assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.length, 0, 'not paid until confirmed');
  console.log('say paid ok');

  // ---- the owner's pop-up: later, then back from Today, then No
  const d = await phone('10.90.0.3');
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x'); await d.waitForSelector('#claimpop');
  assert.match(await d.innerText('#claimpop'), /Did this payment come through\?[\s\S]*Kim Park says they paid \$15 for R-0001 by Cash App[\s\S]*Look in Cash App for \$15 with R-0001 in the note/);
  await d.click('[data-claimlater]'); await d.waitForSelector('#claimpop', { state: 'detached' });
  assert.match(await d.innerText('.paycheck'), /1 payment to check/);
  await d.click('.paycheck'); await d.waitForSelector('#claimpop');
  await fetch(MOCK + '/clear', { method: 'POST' });
  await d.click('#claimpop [data-claimno]'); await d.waitForFunction(() => /hasn't come through yet/.test(document.getElementById('toast').textContent));
  await d.waitForSelector('#claimpop', { state: 'detached' });
  assert.ok(await mailTo('kim@example.com', /haven't seen your payment yet/), 'Kim is told');
  await kp.reload(); await kp.waitForSelector('[data-ipaid="R-0001"]');
  console.log('deny ok');

  // ---- she says it again; confirmed from the order itself: one paid sale, a receipt, Kim told
  await kp.click('[data-ipaid="R-0001"]'); await kp.waitForSelector('.waitpay');
  await d.goto(BASE + '/dev/?y#open=req:1'); await d.waitForSelector('#detail [data-claimyes="order:1"]');
  assert.match(await d.innerText('#detail'), /Kim Park says they paid \$15 by Cash App/);
  await fetch(MOCK + '/clear', { method: 'POST' });
  await d.waitForSelector('#claimpop');   // the pop-up covers the order too: either one confirms
  await d.click('#claimpop [data-claimyes="order:1"]'); await d.waitForFunction(() => /Marked paid/.test(document.getElementById('toast').textContent));
  await d.waitForSelector('#claimpop', { state: 'detached' }); assert.strictEqual(await d.locator('#detail [data-claimyes]').count(), 0);
  let sales = (await call('GET', '/api/sales', null, owner)).data.sales;
  assert.deepStrictEqual(sales.map(x => [x.price, x.paid, x.method]), [[1500, true, 'cashapp']]);
  assert.ok(await mailTo('kim@example.com', /receipt/i), 'receipt');
  assert.ok(await mailTo('kim@example.com', /Payment received/), 'Kim told it came through');
  await kp.reload(); await kp.waitForSelector('.order');
  assert.strictEqual(await kp.locator('[data-ipaid], .waitpay').count(), 0);
  console.log('confirm ok');

  // ---- made after it was paid: the same sale gets the tag (Tagsmith marks it done, then offers to record a sale)
  const card = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }) }, owner)).data.card;
  const done = await call('POST', '/api/requests/1', { status: 'done', cardCode: card.code }, owner);
  assert.deepStrictEqual([done.data.request.paid, done.data.request.paidSale], [true, { price: 1500, method: 'cashapp' }]);
  const again = await call('POST', '/api/sales', { clientId: 'tagsmith-sale-0001', cardCode: card.code, product: 'pettag', qty: 1, price: 1500, customer: 'Kim Park', paid: true, method: 'cash', requestId: 1 }, owner);
  assert.strictEqual(again.data.linked, true);
  sales = (await call('GET', '/api/sales', null, owner)).data.sales;
  assert.deepStrictEqual(sales.map(x => [x.num, x.status, x.method]), [[card.num, 'made', 'cashapp']], 'one sale, with the tag');
  // ---- made before it was paid: logged "not paid yet" in Tagsmith, then confirmed: still one sale
  const o2 = await call('POST', '/api/requests', { type: 'p', name: 'Mo', payload: K.encode('p', { name: 'Mo', phone: '5550102000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.90.0.1');
  const card2 = (await call('POST', '/api/cards', { type: 'p', name: 'Mo', payload: K.encode('p', { name: 'Mo', phone: '5550102000' }) }, owner)).data.card;
  await call('POST', '/api/requests/' + Number(o2.data.ref.slice(2)), { status: 'done', cardCode: card2.code }, owner);
  await call('POST', '/api/sales', { clientId: 'tagsmith-sale-0002', cardCode: card2.code, product: 'pettag', qty: 1, price: 1500, customer: 'Kim Park', paid: false, method: '', requestId: Number(o2.data.ref.slice(2)) }, owner);
  assert.strictEqual((await call('POST', '/api/paid-claim', { ref: o2.data.ref }, null, kim.cookie)).status, 200);
  assert.strictEqual((await call('POST', '/api/paid-claims/order/' + Number(o2.data.ref.slice(2)) + '/confirm', {}, owner)).status, 200);
  sales = (await call('GET', '/api/sales', null, owner)).data.sales;
  assert.deepStrictEqual(sales.length, 2, 'one sale per order');
  assert.deepStrictEqual(sales.find(x => x.num === card2.num) && [sales.find(x => x.num === card2.num).paid, sales.find(x => x.num === card2.num).method], [true, 'cashapp']);
  console.log('one sale per order ok');

  // ---- an order with no account: "I've paid" from the order's done screen
  const p = await phone('10.90.0.4');
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
  while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); }
  await p.fill('#f-cname', 'Al'); await p.fill('#f-cphone', '555 010 3000'); await p.click('#next');
  await p.waitForSelector('[data-act="ipaid"]'); await p.click('[data-act="ipaid"]');
  await p.waitForFunction(() => /We're checking your payment for R-\d{4}/.test(document.body.innerText));
  assert.strictEqual((await call('GET', '/api/paid-claims', null, owner)).data.claims.length, 1);

  // ---- a team order: the buyer says they paid; confirming pays every card, with one receipt
  const team = (await call('POST', '/api/teams', { type: 'b', item: 'card', name: 'Acme', size: 2 }, null, kim.cookie)).data.team;
  for (const s of team.slots) await call('POST', '/api/team/slot/' + s.token, { name: 'P ' + s.token.slice(0, 3), payload: K.encode('b', { name: 'P ' + s.token.slice(0, 3), links: [] }) });
  await call('POST', '/api/teams/' + team.id + '/send', {}, null, kim.cookie);
  assert.strictEqual((await call('POST', '/api/paid-claim', { ref: 'T-0001' }, null, kim.cookie)).status, 200);
  assert.ok((await call('GET', '/api/paid-claims', null, owner)).data.claims.some(c => c.kind === 'team' && /Kim Park says they paid \$50 for T-0001/.test(c.text)));
  await fetch(MOCK + '/clear', { method: 'POST' });
  assert.strictEqual((await call('POST', '/api/paid-claims/team/' + team.id + '/confirm', {}, owner)).status, 200);
  sales = (await call('GET', '/api/sales', null, owner)).data.sales;
  assert.strictEqual(sales.filter(x => x.price === 2500 && x.paid && x.method === 'cashapp').length, 2);
  await wait(500); assert.strictEqual((await mails()).filter(m => m.to[0] === 'kim@example.com' && /receipt/i.test(m.subject)).length, 1, 'one receipt');
  assert.deepStrictEqual(errors, []);
  console.log('claims ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
