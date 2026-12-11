// The card page on etchwelltap.com, loading cards by code from the local server.
const { chromium } = require('playwright'); const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const api = async (method, path, key, body) => { const r = await fetch(BASE + path, { method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return r.json(); };
(async () => {
  let key = (await (await fetch(BASE + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Hunter"}' })).json()).key;
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf00000301010018dd8db40000000049454e44ae426082', 'hex');
  const photo = await (await fetch(BASE + '/api/photos', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'image/png' }, body: png })).json();
  const card = (await api('POST', '/api/cards', key, { type: 'b', name: 'Ann Lee', payload: 'Ann_Lee~Owner~Ann_Cafe~386_555_0100~ann@cafe.com~~Best_coffee_in_town.~~~~~~' + encodeURIComponent(photo.url) + '~~' })).card;
  const pet = (await api('POST', '/api/cards', key, { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~Friendly_beagle~Ann~386_555_0100~~Allergic_to_chicken~~~~' })).card;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const p = await (await b.newContext({ viewport: { width: 390, height: 820 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const text = () => p.locator('#app').innerText();
  const see = async t => { try { await p.waitForFunction(t => document.getElementById('app').innerText.toLowerCase().includes(t.toLowerCase()), t, { timeout: 8000 }); } catch (e) { throw new Error('never saw "' + t + '" at ' + p.url() + ' | page: ' + (await text()).slice(0, 160).replace(/\n/g, ' / ')); } };
  // a stored card opens, picture included
  await p.goto(BASE + '/c/?k=' + card.code); await see('Ann Lee');
  assert.match(await text(), /Ann Cafe/); assert.match(await text(), /Best coffee in town/);
  await p.waitForFunction(() => [...document.images].some(i => i.src.includes('/p/') && i.complete && i.naturalWidth > 0));
  // an edit shows on the next tap, with no new card needed
  await api('PUT', '/api/cards/' + card.code, key, { name: 'Ann Lee', payload: 'Ann_Lee~Head_Barista~Ann_Cafe~386_555_0100~~~~~~~~~~~' });
  await p.reload(); await see('Head Barista');
  // a pet tag opens too
  await p.goto(BASE + '/c/?k=' + pet.code); await see('Biscuit'); assert.match(await text(), /Allergic to chicken/);
  // switched off: clear message and a way to reach Etchwell
  await api('POST', '/api/cards/' + card.code + '/off', key);
  await p.goto(BASE + '/c/?k=' + card.code); await see('This card is switched off');
  assert.strictEqual(await p.locator('.empty a[href="sms:3866314592"]').count(), 1); assert.strictEqual(await p.locator('.empty a[href="../shop/"]').count(), 1);
  await api('POST', '/api/cards/' + card.code + '/on', key);
  // unknown and broken codes
  await p.goto(BASE + '/c/?k=ZZZZZZZZZZ'); await see('This card has not been set up yet');
  await p.goto(BASE + '/c/?k=oops'); await see('looks incomplete');
  // no signal: a Try again button that works once the connection is back
  await p.route(u => new URL(u).pathname.startsWith('/api/card/'), r => r.abort());
  await p.goto(BASE + '/c/?k=' + pet.code); await see('Check that your phone has signal');
  await p.unrouteAll({ behavior: 'wait' });
  await p.click('.empty .acts button'); await see('Biscuit');
  // buttons on the notice are big enough to tap
  await p.goto(BASE + '/c/?k=ZZZZZZZZZZ'); await p.waitForSelector('.empty .acts a');
  for (const h of await p.locator('.empty .acts a').evaluateAll(xs => xs.map(x => x.getBoundingClientRect().height))) assert.ok(h >= 44, 'tap target ' + h);
  // old-style links with the details after # still open
  await p.goto(BASE + '/c/#Old_Style~Owner~~~~~~~~~~~~~'); await see('Old Style');
  assert.deepStrictEqual(errs, []);
  console.log('page ok'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
