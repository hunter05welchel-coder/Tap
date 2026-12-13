// Discount codes: your own (money or percent off, once per person), gift codes with a balance that carries over,
// and friend links (the friend gets money off their first order; once it's paid, whoever shared it gets a code).
// A dismissed order gives its code back. Run against `wrangler dev` with an empty database and the mock on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = ip => b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } });
  // ---- the dev side makes a $5 code and a $25 gift code
  const d = await (await phone('10.20.0.1')).newPage(); watch(d);
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner); await d.goto(BASE + '/dev/?x#go=codes');
  await d.waitForSelector('[data-open="code:new"]'); await d.click('[data-open="code:new"]'); await d.waitForSelector('[data-form="code"]');
  await d.fill('#cd-code', 'save5'); await d.fill('#cd-amt', '5'); await d.click('[data-form="code"] [type=submit]');
  await d.waitForFunction(() => /Code SAVE5 made/.test(document.getElementById('toast').textContent));
  await d.waitForFunction(() => /SAVE5/.test((document.querySelector('#detail h2') || {}).textContent || '')); await d.click('#detail [data-act="close"]'); await d.waitForTimeout(400); await d.click('[data-open="code:new"]'); await d.click('[data-codekind="gift"]'); await d.click('[data-codegen]');
  assert.match(await d.inputValue('#cd-code'), /^GIFT-[A-Z0-9]{5}$/);
  await d.fill('#cd-code', 'GIFT-25'); await d.fill('#cd-amt', '25'); await d.fill('#cd-note', 'Sold to Ann'); await d.click('[data-form="code"] [type=submit]');
  await d.waitForFunction(() => /Code GIFT-25 made/.test(document.getElementById('toast').textContent));
  assert.strictEqual((await call('POST', '/api/codes', { kind: 'promo', code: 'SAVE5', offCents: 500 }, owner)).status, 400, 'no two codes alike');
  console.log('making codes ok');

  // ---- Build your card: a code takes money off, and the amount to pay is right
  const pet = (name, extra) => Object.assign({ type: 'p', name, payload: K.encode('p', { name, phone: '5550101000' }), item: 'pettag' }, extra);
  const p = await (await phone('10.20.0.2')).newPage(); watch(p);
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
  while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); }
  await p.fill('#f-code', 'nope'); await p.click('[data-act="codeon"]'); await p.waitForFunction(() => /We don't have a code called NOPE/.test(document.querySelector('.codebox').innerText));
  await p.fill('#f-code', 'save5'); await p.click('[data-act="codeon"]'); await p.waitForFunction(() => /SAVE5 · \$5 off, \$5 off this order/.test(document.querySelector('.codebox').innerText));
  await p.fill('#f-cname', 'Ann'); await p.fill('#f-cphone', '555 010 1000'); await p.fill('#f-cemail', 'ann@example.com'); await p.click('#next');
  await p.waitForFunction(() => /Request sent/.test(document.getElementById('panel').innerText));
  assert.match(await p.innerText('#panel'), /Your code took \$5 off[\s\S]*Pay \$10 with Cash App/);
  let r = (await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.name === 'Rex');
  assert.deepStrictEqual([r.code, r.codeOff], ['SAVE5', 500]);
  // once per person
  let o = await call('POST', '/api/requests', pet('Max', { code: 'SAVE5', contact: { name: 'Ann', email: 'ann@example.com' } }), null, null, '10.20.0.3');
  assert.deepStrictEqual([o.status, o.data.badCode], [400, true]); assert.match(o.data.error, /used that code already/);
  // the gift code: $15 off a $15 pet tag, and the $10 left stays on it
  o = await call('POST', '/api/requests', pet('Bo', { code: 'gift-25', contact: { name: 'Cy', email: 'cy@example.com' } }), null, null, '10.20.0.4');
  assert.strictEqual(o.status, 201); assert.strictEqual(o.data.due, undefined, 'nothing to pay'); assert.strictEqual(o.data.codeOff, 1500);
  let g = (await call('GET', '/api/codes', null, owner)).data.codes.find(x => x.code === 'GIFT-25'); assert.strictEqual(g.balance, 1000);
  const second = await call('POST', '/api/requests', pet('Bo 2', { code: 'GIFT-25', contact: { name: 'Cy', email: 'cy@example.com' } }), null, null, '10.20.0.4');
  assert.deepStrictEqual([second.status, second.data.codeOff, second.data.due], [201, 1000, 500]);
  // dismissing an order gives the gift code its money back
  const rid = (await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.name === 'Bo 2').id;
  await call('POST', '/api/requests/' + rid, { status: 'dismissed' }, owner);
  g = (await call('GET', '/api/codes', null, owner)).data.codes.find(x => x.code === 'GIFT-25'); assert.deepStrictEqual([g.balance, g.uses], [1000, 1]);
  console.log('codes on orders ok');

  // ---- friend links: Kim shares hers; Lee gets $5 off his first order; once it's paid, Kim gets a $5 code
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.20.0.5');
  const kp = await (await phone('10.20.0.5')).newPage(); watch(kp);
  await b.contexts()[b.contexts().length - 1].addCookies([{ name: 'ew_s', value: kim.cookie.split('=').slice(1).join('='), url: BASE }]);
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('#codes');
  const link = await kp.getAttribute('[data-refshare]', 'data-refshare'); assert.match(link, /\/\?ref=KIM[A-Z0-9]{4}$/);
  const refCode = /ref=([A-Z0-9]+)/.exec(link)[1];
  assert.match(await kp.innerText('#codes + .box'), /They get \$5 off their first order, and once it's paid you get \$5 off your next one/);
  assert.match((await call('GET', '/api/codes/' + refCode + '?item=pettag', null, null, kim.cookie)).data.error, /your own link/);
  const lee = await (await phone('10.20.0.6')).newPage(); watch(lee);
  await lee.goto(link); await lee.goto(BASE + '/build/?type=p&item=pettag'); await lee.fill('#f-name', 'Duke'); await lee.fill('#f-phone', '555 010 6000');
  while (!(await lee.locator('#f-cname').count())) { await lee.click('#next'); await lee.waitForTimeout(150); }
  await lee.waitForFunction(r2 => new RegExp(r2 + ' · \\$5 off').test((document.querySelector('.codebox') || {}).innerText || ''), refCode);
  await lee.fill('#f-cname', 'Lee'); await lee.fill('#f-cemail', 'lee@example.com'); await lee.click('#next');
  await lee.waitForFunction(() => /Pay \$10 with Cash App/.test(document.getElementById('panel').innerText));
  assert.strictEqual(await lee.evaluate(() => localStorage.getItem('ew.ref')), null, 'used up on this phone');
  // a second order isn't a first order
  o = await call('POST', '/api/requests', pet('Duke 2', { code: refCode, contact: { name: 'Lee', email: 'lee@example.com' } }), null, null, '10.20.0.7');
  assert.match(o.data.error, /first order, and you've ordered before/);
  // paid: Kim gets her code, sees it, and it comes off her own order
  const lr = (await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.name === 'Duke');
  await call('POST', '/api/sales', { product: 'pettag', qty: 1, price: 1000, customer: 'Lee', paid: true, method: 'cash', requestId: lr.id }, owner);
  const acct = (await call('GET', '/api/account', null, null, kim.cookie)).data;
  assert.strictEqual(acct.codes.rewards.length, 1); const reward = acct.codes.rewards[0].code; assert.match(reward, /^THANKS/);
  await kp.reload(); await kp.waitForSelector('.reward'); assert.match(await kp.innerText('.reward'), /\$5 off[\s\S]*For referring Lee/);
  assert.match((await call('GET', '/api/codes/' + reward + '?item=pettag')).data.error, /belongs to someone's account/, 'only Kim can use it');
  o = await call('POST', '/api/requests', pet('Biscuit', { code: reward, contact: { name: 'Kim Park', email: 'kim@example.com' } }), null, kim.cookie, '10.20.0.5');
  assert.deepStrictEqual([o.status, o.data.codeOff, o.data.due], [201, 500, 1000]);
  // paying again doesn't send a second reward
  await call('POST', '/api/sales', { product: 'pettag', qty: 1, price: 1000, customer: 'Lee', paid: true, method: 'cash', requestId: lr.id }, owner);
  assert.strictEqual((await call('GET', '/api/account', null, null, kim.cookie)).data.codes.rewards.length, 1);
  // the dev side lists the friend link and the reward with where they went
  await d.evaluate(() => { location.hash = 'go=codes'; }); await d.click('.top [data-act="refresh"]');
  await d.waitForFunction(() => /FRIEND LINKS USED[\s\S]*REWARDS EARNED/.test(document.getElementById('main').innerText));
  console.log('friend links ok');
  assert.deepStrictEqual(errors, []);
  console.log('codes ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
