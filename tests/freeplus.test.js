// A free card with Profile Plus, given on the dev side, also switches Plus on for a tag they already have (a page
// they're changing), so their moving banner, frame and song go live without paying. Stock tags come with Plus already.
// Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const sis = await call('POST', '/api/account/signup', { name: 'Ava Welchel', email: 'ava@example.com', password: 'ava-welchel-2026' }, null, null, '10.9.0.1');
  const sid = (await call('GET', '/api/account/me', null, null, sis.cookie)).data.me.id;
  assert.strictEqual((await call('POST', '/api/customers/' + sid + '/credits', { note: 'Sister', plus: true }, owner)).status, 200);
  // a card we made the usual way, in her account
  // tags made before every new tag came with Profile Plus (the ones a free card with Plus was for)
  const own = async (type, name, payload) => { const c = (await call('POST', '/api/cards', { type, name, payload }, owner)).data.card; await call('POST', '/api/test/age', { code: c.code, days: 0, noPlus: true }); await call('POST', '/api/cards/' + c.code + '/owner', { customer: sid, role: 'owner' }, owner); return c; };
  // a stock tag comes with Profile Plus: her free one stays unused
  const st = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock; await call('POST', '/api/stock/' + st.code + '/written', {}, owner);
  await call('POST', '/api/stock/' + st.code + '/sell', { method: 'cash', price: 0 }, owner);
  assert.strictEqual((await call('POST', '/api/account/setup/' + st.code, {}, null, sis.cookie)).status, 200);
  let stRules = (await call('GET', '/api/account/cards/' + st.code, null, null, sis.cookie)).data.card.rules;
  assert.deepStrictEqual([stRules.plusOk, stRules.freePlus], [true, false], 'Plus is on, so the free one isn\'t offered');
  assert.strictEqual((await call('GET', '/api/account/me', null, null, sis.cookie)).data.me.freePlusCards, 1, 'still hers');
  const x = await own('b', 'Ava Welchel', K.encode('b', { name: 'Ava Welchel', links: [] }));
  // the API: no credit, no Plus; a second use finds nothing
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.9.0.2');
  assert.strictEqual((await call('POST', '/api/account/cards/' + x.code + '/plus', {}, null, kim.cookie)).status, 404, 'not her tag');
  assert.strictEqual((await call('GET', '/api/account/cards/' + x.code, null, null, sis.cookie)).data.card.rules.freePlus, true);

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'ew_s', value: sis.cookie.split('=').slice(1).join('='), url: BASE }]);
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/build/?own=' + x.code); await p.waitForSelector('#f-name'); await p.fill('#f-name', 'Ava Welchel'); await p.click('#next');
  await p.click('[data-tab="banner"]'); await p.click('[data-fx="bn"][data-v="m-aurora"]');
  await p.click('[data-tab="avatar"]'); await p.click('[data-fx="fr"][data-v="gold"]');
  assert.match(await p.innerText('.plusbar'), /Profile Plus, free with the free card we gave you[\s\S]*Saving uses the free card for this tag/);
  await p.click('#next'); await p.waitForFunction(() => /Save your changes/.test(document.getElementById('panel').innerText));
  assert.match(await p.innerText('#panel'), /You have a free card with Profile Plus from us[\s\S]*Use it here[\s\S]*It uses up that free card[\s\S]*Leave the extras off and keep the free card/);
  assert.ok(await p.isChecked('input[name="pluschoice"][value="free"]'), 'using it is the default');
  await p.click('#next'); await p.waitForFunction(() => /Profile Plus is on for this tag/.test(document.getElementById('panel').innerText));
  assert.strictEqual(await p.locator('.paybox').count(), 0, 'nothing to pay');
  const live = K.decode('b', (await call('GET', '/api/card/' + x.code)).data.payload).fx;
  assert.strictEqual(live, 'bn:m-aurora|fr:gold', 'the extras are live');
  const me = (await call('GET', '/api/account/me', null, null, sis.cookie)).data.me;
  assert.deepStrictEqual([me.freeCards, me.freePlusCards], [0, 0], 'the free card is used');
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.length, 0, 'no $5 request');
  assert.strictEqual((await call('POST', '/api/account/cards/' + x.code + '/plus', {}, null, sis.cookie)).data.already, true);
  // the dev side shows where it went
  const d = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); d.on('pageerror', e => errors.push(String(e)));
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner); await d.goto(BASE + '/dev/?x#open=cust:' + sid);
  await d.waitForFunction(() => t => new RegExp('Free card with Profile Plus, used for Profile Plus on ' + t).test(document.body.innerText), x.num, { timeout: 8000 }).catch(async e => { console.log((await d.innerText('body')).slice(0, 1500)); throw e; });
  // back in, Plus is on: the bar says so, with no price
  await p.goto(BASE + '/build/?own=' + x.code); await p.waitForSelector('#f-name'); await p.click('#next'); await p.waitForSelector('.plusbar');
  assert.match(await p.innerText('.plusbar'), /Profile Plus is on for this tag/); assert.ok(!/\$5/.test(await p.innerText('.plusbar')));
  assert.strictEqual(await p.locator('.plusbar [data-act="free"]').count(), 0);
  console.log('setup with free plus ok');

  // ---- someone who already asked for $5 Plus: using a free one later takes that request away
  const y = await own('s', 'Ava', K.encode('s', { name: 'Ava', links: [{ net: 'ig', v: 'ava' }] }));
  const pay = K.encode('s', { name: 'Ava', links: [{ net: 'ig', v: 'ava' }], fx: 'bn:m-rain' });
  const q = await call('POST', '/api/account/cards/' + y.code + '/request', { kind: 'plus', name: 'Ava', payload: pay }, null, sis.cookie);
  assert.strictEqual(q.status, 201, JSON.stringify(q.data));
  assert.strictEqual((await call('POST', '/api/customers/' + sid + '/credits', { note: 'Another', plus: true }, owner)).status, 200);
  assert.strictEqual((await call('POST', '/api/account/cards/' + y.code + '/plus', {}, null, sis.cookie)).status, 200);
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(r => r.ref === q.data.ref).status, 'dismissed');
  console.log('earlier $5 request taken away ok');
  // ---- a free card with Profile Plus used on an order with no extras picked: the card made from it still has Plus
  assert.strictEqual((await call('POST', '/api/customers/' + sid + '/credits', { note: 'Third', plus: true }, owner)).status, 200);
  const plain = K.encode('s', { name: 'riley', links: [{ net: 'ig', v: 'riley' }] });
  const o = await call('POST', '/api/requests', { type: 's', name: 'riley', payload: plain, item: 'card', useCredit: true, contact: { name: 'Ava', email: 'ava@example.com' } }, null, sis.cookie, '10.9.0.1');
  assert.strictEqual(o.status, 201, JSON.stringify(o.data));
  const madeCard = (await call('POST', '/api/cards', { type: 's', name: 'riley', payload: plain }, owner)).data.card;
  const oid = (await call('GET', '/api/requests', null, owner)).data.requests.find(r => r.ref === o.data.ref).id;
  await call('POST', '/api/requests/' + oid, { status: 'done', cardCode: madeCard.code }, owner);
  const rules = (await call('GET', '/api/account/cards/' + madeCard.code, null, null, sis.cookie)).data.card.rules;
  assert.strictEqual(rules.plusOk, true, 'Plus comes with the free card');
  assert.strictEqual((await call('PUT', '/api/account/cards/' + madeCard.code, { name: 'riley', payload: K.encode('s', { name: 'riley', links: [{ net: 'ig', v: 'riley' }], fx: 'bn:m-rain|fr:gold' }) }, null, sis.cookie)).status, 200, 'she can add Plus extras herself');
  console.log('free plus card order ok');
  // no free Plus left and none on the tag: the bar gives the price and says the extras wait for it
  assert.strictEqual((await call('GET', '/api/account/me', null, null, sis.cookie)).data.me.freePlusCards, 0, 'all used');
  const z = await own('b', 'Ava', K.encode('b', { name: 'Ava', links: [] }));
  await p.goto(BASE + '/build/?own=' + z.code); await p.waitForSelector('#f-name'); await p.fill('#f-name', 'Ava'); await p.click('#next');
  await p.click('[data-tab="avatar"]'); await p.click('[data-fx="fr"][data-v="gold"]');
  assert.match(await p.innerText('.plusbar'), /Profile Plus, \$5 once[\s\S]*On your live page they switch on once Profile Plus is paid/);
  console.log('plus bar says how it is ok');
  assert.deepStrictEqual(errors, []);
  console.log('freeplus ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
