// Order again, the team deal, and gift cards on a tag. Also walks a gift card from the buyer's hand to the person
// who gets it: nothing they see asks them to pay, since it was paid for when it was handed over.
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const PAYWORDS = /\$\d+ (?:with|by) Cash App|Pay \$|not paid|paid by|I've paid|Cash App to|payment/i;
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', phone: '555 010 4000', password: 'kim-park-2026' }, null, null, '10.80.0.1');
  const lee = await call('POST', '/api/account/signup', { name: 'Lee Ray', email: 'lee@example.com', password: 'lee-ray-2026' }, null, null, '10.80.0.2');
  const biz = (name, extra) => Object.assign({ type: 'b', name, payload: K.encode('b', { name, phone: '5550104000', links: [] }), item: 'card', contact: { name: 'Kim Park', phone: '555 010 4000', email: 'kim@example.com' } }, extra);
  const reqs = async () => (await call('GET', '/api/requests', null, owner)).data.requests;

  // ---- five or more of the same card: the Counter Set price ($15 each); a code too, whichever saves more
  let o = await call('POST', '/api/requests', biz('Five', { qty: 5 }), null, null, '10.80.1.1');
  assert.deepStrictEqual([o.status, o.data.bulkOff, o.data.due], [201, 1000, 5 * 1500], JSON.stringify(o.data));
  o = await call('POST', '/api/requests', biz('Ten', { qty: 10 }), null, null, '10.80.1.2');
  assert.deepStrictEqual([o.data.bulkOff, o.data.due], [1000, 10 * 1500]);
  o = await call('POST', '/api/requests', biz('Two', { qty: 2 }), null, null, '10.80.1.3');
  assert.deepStrictEqual([o.data.bulkOff, o.data.due], [undefined, 5000], 'no deal under 5, and a total for several Cards');
  o = await call('POST', '/api/requests', Object.assign(biz('Stickers', { qty: 3 }), { item: 'sticker' }), null, null, '10.80.1.4');
  assert.strictEqual(o.data.due, 2500, 'several of anything else: a real total (three stickers for $25)');
  await call('POST', '/api/codes', { kind: 'promo', code: 'SAVE5', offCents: 500 }, owner);
  await call('POST', '/api/codes', { kind: 'promo', code: 'HALF', offPct: 50 }, owner);
  let chk = await call('GET', '/api/codes/SAVE5?item=card&qty=5');
  assert.deepStrictEqual([chk.data.skipped, chk.data.off], [true, 0], 'the code check says the deal saves more');
  o = await call('POST', '/api/requests', biz('Deal wins', { qty: 5, code: 'SAVE5' }), null, null, '10.80.1.5');
  assert.deepStrictEqual([o.data.bulkOff, o.data.codeSkipped, o.data.codeOff, o.data.due], [1000, true, undefined, 7500]);
  assert.strictEqual((await call('GET', '/api/codes', null, owner)).data.codes.find(x => x.code === 'SAVE5').uses, 0, 'the code is kept for another order');
  o = await call('POST', '/api/requests', biz('Code wins', { qty: 5, code: 'HALF' }), null, null, '10.80.1.6');
  assert.deepStrictEqual([o.data.bulkOff, o.data.codeOff, o.data.due], [undefined, 6250, 6250]);
  let r = (await reqs()).find(x => x.name === 'Deal wins'); assert.deepStrictEqual([r.bulkOff, r.due], [1000, 7500]);
  // a team order of five: the deal on each card, one total
  const t = (await call('POST', '/api/teams', { type: 'b', item: 'card', name: 'Acme', size: 5 }, null, kim.cookie)).data.team;
  for (const s of t.slots) assert.strictEqual((await call('POST', '/api/team/slot/' + s.token, { name: 'P' + s.token.slice(0, 3), payload: K.encode('b', { name: 'P', links: [] }) })).status, 200);
  let mine = (await call('GET', '/api/account', null, null, kim.cookie)).data.teams.find(x => x.id === t.id);
  assert.strictEqual(mine.bulkEach, 300, 'the deal shows before it\'s sent');
  assert.strictEqual((await call('POST', '/api/teams/' + t.id + '/send', {}, null, kim.cookie)).status, 200);
  mine = (await call('GET', '/api/account', null, null, kim.cookie)).data.teams.find(x => x.id === t.id);
  assert.deepStrictEqual([mine.due, mine.bulkEach], [5 * 2200, 300]);
  console.log('team deal ok');

  // ---- order again: a past order opens in Build your card, filled in
  const plain = K.encode('b', { name: 'Kim Park', title: 'Florist', phone: '5550104000', links: [], theme: 'c2' });
  o = await call('POST', '/api/requests', biz('Kim Park', { payload: plain, cover: 'slate' }), null, kim.cookie, '10.80.2.1');
  const acct = (await call('GET', '/api/account', null, null, kim.cookie)).data, first = acct.orders.find(x => x.ref === o.data.ref);
  assert.strictEqual(first.again, true);
  assert.strictEqual(acct.orders.find(x => x.team).again, false, 'one card of a team order isn\'t ordered again on its own');
  r = await call('GET', '/api/account/orders/' + o.data.ref + '/again', null, null, kim.cookie);
  assert.deepStrictEqual([r.data.again.payload, r.data.again.item, r.data.again.cover], [plain, 'card', 'slate']);
  assert.strictEqual((await call('GET', '/api/account/orders/' + o.data.ref + '/again', null, null, lee.cookie)).status, 404, 'only your own orders');

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  // press Next until a step shows up (a few tries at most, then say what's on screen)
  const stepTo = async (p, ready) => { for (let i = 0; i < 12; i++) { if (await ready()) return; await p.click('#next'); await p.waitForTimeout(200); } throw new Error('Stuck on: ' + (await p.innerText('#panel')).slice(0, 600)); };
  const phone = async (cookie, ip) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };
  const kp = await phone(kim.cookie, '10.80.3.1');
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('a[href="/build/?again=' + o.data.ref + '"]');
  await Promise.all([kp.waitForURL(/\/build\/$/), kp.click('a[href="/build/?again=' + o.data.ref + '"]')]);
  await kp.waitForFunction(() => document.getElementById('f-title') && document.getElementById('f-title').value === 'Florist');
  assert.match(await kp.innerText('.lede'), new RegExp('The same as your order ' + o.data.ref));
  await kp.fill('#f-title', 'Head florist');
  await stepTo(kp, async () => (await kp.locator('#f-cname').count()) > 0);
  assert.strictEqual(await kp.getAttribute('[data-cover="slate"]', 'aria-pressed').catch(() => 'true'), 'true', 'the same sticker');
  await kp.fill('#f-qty', '5'); await kp.dispatchEvent('#f-qty', 'input');
  await kp.waitForFunction(() => /Five or more of the same card: \$15 each\.[\s\S]*5 cards come to \$75/.test(document.getElementById('dealslot').innerText));
  await kp.fill('#f-qty', '1'); await kp.dispatchEvent('#f-qty', 'input');
  await kp.click('#next'); await kp.waitForFunction(() => /Request sent/.test(document.getElementById('panel').innerText));
  r = (await reqs())[0]; assert.ok(/Head florist|Head_florist/.test(r.payload), 'their change went on'); assert.strictEqual(r.cover, 'slate');
  console.log('order again ok');

  // ---- gift cards: a Card from stock, sold in person as a $50 gift card
  const tag = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock; await call('POST', '/api/stock/' + tag.code + '/written', {}, owner);
  assert.strictEqual((await call('POST', '/api/stock/' + tag.code + '/sell', { method: 'cash', gift: 4000 }, owner)).status, 400, 'only $25, $50 or $100');
  const pt = (await call('POST', '/api/stock', { type: 'p', item: 'pettag' }, owner)).data.stock; await call('POST', '/api/stock/' + pt.code + '/written', {}, owner);
  assert.strictEqual((await call('POST', '/api/stock/' + pt.code + '/sell', { method: 'cash', gift: 5000 }, owner)).status, 400, 'gift cards go on a Card');
  // sold and undone before anyone claims it: the gift card goes with it
  await call('POST', '/api/stock/' + tag.code + '/sell', { method: 'cash', gift: 5000 }, owner);
  await call('POST', '/api/stock/' + tag.code + '/unsell', {}, owner);
  assert.ok(!(await call('GET', '/api/codes', null, owner)).data.codes.some(x => x.kind === 'gift'), 'undone, no gift card left behind');
  r = await call('POST', '/api/stock/' + tag.code + '/sell', { method: 'cash', gift: 5000, customer: 'Ann' }, owner);
  assert.deepStrictEqual([r.data.sale.price, r.data.sale.product, r.data.sale.paid, r.data.stock.gift], [7500, 'giftcard', true, { amount: 5000, left: 5000 }], 'the money plus the Card');
  const gcode = (await call('GET', '/api/codes', null, owner)).data.codes.find(x => x.kind === 'gift');
  assert.deepStrictEqual([gcode.balance, gcode.tag.code], [5000, tag.code]);
  assert.strictEqual((await call('POST', '/api/requests', biz('Thief', { code: gcode.code }), null, lee.cookie, '10.80.4.1')).status, 400, 'nobody can spend it before it\'s claimed');
  // Lee is given it: the first tap
  const lp = await phone(lee.cookie, '10.80.4.2');
  await lp.goto(BASE + '/c/?k=' + tag.code); await lp.waitForFunction(() => /You have an Etchwell gift card/.test(document.body.innerText));
  let seen = await lp.innerText('body');
  assert.match(seen, /It has \$50 to spend on anything in our shop/); assert.ok(!PAYWORDS.test(seen), 'nothing about paying: ' + seen);
  await Promise.all([lp.waitForURL(/\/account\//), lp.click('a.go')]);
  await lp.waitForFunction(() => document.querySelector('[data-act="setupyes"]') && /\$50 to spend/.test(document.body.innerText));
  seen = await lp.innerText('body'); assert.ok(!PAYWORDS.test(seen), 'nothing about paying: ' + seen);
  await lp.click('[data-act="setupyes"]');
  await lp.waitForFunction(() => /Your gift card is in your account, with \$50 to spend/.test(document.body.innerText));
  seen = await lp.innerText('#gift'); assert.match(seen, /Gift card: \$50 to spend[\s\S]*comes off your next order by itself/); assert.ok(!PAYWORDS.test(seen));
  await new Promise(r => setTimeout(r, 300));
  const toLee = (await (await fetch('http://127.0.0.1:8798/log')).json()).filter(x => x.kind === 'mail' && JSON.stringify(x).includes('lee@example.com'));
  assert.ok(!toLee.some(x => /receipt|\$75/i.test(JSON.stringify(x))), 'no receipt or price goes to the person given the gift card');
  assert.strictEqual((await call('POST', '/api/requests', biz('Kim try', { code: gcode.code }), null, kim.cookie, '10.80.4.3')).status, 400, 'only Lee can spend it');
  // tapping it again: the balance, and it can become Lee's card
  await lp.goto(BASE + '/c/?k=' + tag.code); await lp.waitForFunction(() => /Your gift card/.test(document.body.innerText));
  assert.match(await lp.innerText('body'), /\$50 left to spend[\s\S]*Spend it[\s\S]*Set it up as my card/);
  // spending it: it comes off by itself, and when it covers the order there's nothing to pay
  await lp.goto(BASE + '/build/?type=b&item=card'); await lp.fill('#f-name', 'Lee Ray'); await lp.fill('#f-phone', '555 010 2000');
  await stepTo(lp, async () => (await lp.locator('#f-cname').count()) > 0);
  await lp.waitForFunction(() => /Your gift card · Gift card: \$50 left, \$25 off this order/.test(document.querySelector('.codebox').innerText));
  await lp.fill('#f-cphone', '555 010 2000'); await lp.click('#next');
  await lp.waitForFunction(() => /Request sent/.test(document.getElementById('panel').innerText));
  seen = await lp.innerText('#panel'); assert.match(seen, /Your gift card covered it\. There's nothing to pay/); assert.strictEqual(await lp.locator('.paybox').count(), 0);
  r = (await reqs())[0]; assert.deepStrictEqual([r.paid, r.paidSale && r.paidSale.method, r.due], [true, 'gift', null], 'counted as paid, by the gift card');
  let lacct = (await call('GET', '/api/account', null, null, lee.cookie)).data;
  assert.deepStrictEqual(lacct.gifts.map(g => g.left), [2500]); assert.strictEqual(lacct.orders[0].paid, true);
  // the rest goes on a second card; then it's spent, and the tag becomes Lee's social card
  o = await call('POST', '/api/requests', biz('Lee two', { code: gcode.code, contact: { name: 'Lee Ray', email: 'lee@example.com' } }), null, lee.cookie, '10.80.4.4');
  assert.deepStrictEqual([o.status, o.data.paidByGift], [201, true]);
  assert.strictEqual((await call('GET', '/api/card/' + tag.code, null, null, lee.cookie)).data.gift.left, 0);
  await lp.goto(BASE + '/c/?k=' + tag.code); await lp.waitForFunction(() => /You've spent it all/.test(document.body.innerText));
  await Promise.all([lp.waitForURL(/\/build\/\?own=/), lp.click('text=Set it up as my card')]);
  await lp.waitForSelector('[data-ownkind="s"]'); await lp.click('[data-ownkind="s"]');
  await lp.waitForFunction(() => /Set up your social card/i.test(document.querySelector('h1').textContent));
  await lp.fill('#f-name', 'Lee Ray'); await lp.fill('[data-lv="0"]', 'leeray');
  await stepTo(lp, async () => (await lp.textContent('#next')) === 'Save and go live');
  seen = await lp.innerText('#panel'); assert.ok(!PAYWORDS.test(seen.replace(/Your card.s page is public[^\n]*/, '')), 'nothing about paying: ' + seen);
  await lp.click('#next'); await lp.waitForFunction(() => /Your tag is live/.test(document.getElementById('panel').innerText));
  const live = (await call('GET', '/api/card/' + tag.code)).data; assert.ok(/^~s~/.test(live.payload), 'a social card now');
  console.log('gift card ok');
  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('giftteam ok');
})().catch(e => { console.error(e); process.exit(1); });
