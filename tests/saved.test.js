// Saved cards: someone logged in taps Save on another person's Etchwell card; it waits in their account, grouped by
// kind and searchable, with the day they tapped it, a note of their own and quick call, text and email. The card's
// owner sees only how many people saved it. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const zoe = await call('POST', '/api/account/signup', { name: 'Zoe Park', email: 'zoe@example.com', password: 'zoe-park-2026' }, null, null, '10.4.0.1');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.4.0.2');
  const mk = async (type, d) => (await call('POST', '/api/cards', { type, name: d.name, payload: K.encode(type, d) }, owner)).data.card;
  const biz = await mk('b', { name: 'Zoe Park', title: 'Florist', company: 'Petals and Co', phone: '386 555 0123', email: 'zoe@petals.com', links: [] });
  const shop = await mk('r', { name: 'Rosa Cafe', bio: 'Coffee and cake', review: 'https://g.page/rosa', links: [] });
  const dj = await mk('s', { name: 'DJ Kay', bio: 'House and disco', links: [['ig', 'djkay']] });
  const tips = await mk('t', { name: 'Marco', bio: 'Bartender at The Anchor', links: [['ca', '$marco']] });
  const pet = await mk('p', { name: 'Rex', phone: '5550103000' });
  const zoeId = (await call('GET', '/api/account/me', null, null, zoe.cookie)).data.me.id;
  await call('POST', '/api/cards/' + biz.code + '/owner', { customer: zoeId, role: 'owner' }, owner);

  // ---- the server: who can save what
  let r = await call('GET', '/api/card/' + biz.code); assert.strictEqual(r.data.save, 'login', 'logged out: log in to save');
  r = await call('GET', '/api/card/' + biz.code, null, null, kim.cookie); assert.strictEqual(r.data.save, 'can');
  r = await call('GET', '/api/card/' + biz.code, null, null, zoe.cookie); assert.strictEqual(r.data.save, undefined, 'not your own card');
  r = await call('GET', '/api/card/' + pet.code, null, null, kim.cookie); assert.strictEqual(r.data.save, undefined, 'not lost-and-found tags');
  assert.strictEqual((await call('POST', '/api/account/saved', { code: pet.code }, null, kim.cookie)).status, 404);
  assert.strictEqual((await call('POST', '/api/account/saved', { code: biz.code }, null, zoe.cookie)).status, 400, 'yours already');
  assert.strictEqual((await call('POST', '/api/account/saved', { code: biz.code })).status, 401);
  r = await call('POST', '/api/account/saved', { code: biz.code }, null, kim.cookie); assert.deepStrictEqual([r.status, r.data.saved.length, r.data.saved[0].name], [201, 1, 'Zoe Park']);
  assert.strictEqual((await call('POST', '/api/account/saved', { code: biz.code }, null, kim.cookie)).data.saved.length, 1, 'once');
  r = await call('GET', '/api/card/' + biz.code, null, null, kim.cookie); assert.strictEqual(r.data.save, 'saved');
  r = await call('POST', '/api/account/saved', { code: biz.code, note: 'Met at the car show' }, null, kim.cookie); assert.strictEqual(r.data.saved[0].note, 'Met at the car show');
  for (const c of [shop, dj, tips]) await call('POST', '/api/account/saved', { code: c.code }, null, kim.cookie);
  // the owner sees a count, never who
  const zoeAcc = (await call('GET', '/api/account', null, null, zoe.cookie)).data;
  assert.strictEqual(zoeAcc.tags.find(t => t.code === biz.code).saves, 1); assert.ok(!/Kim/.test(JSON.stringify(zoeAcc)));
  assert.strictEqual((await call('GET', '/api/cards', null, owner)).data.cards.find(c => c.code === biz.code).saves, 1);
  // a switched-off card drops out of the list while it's off
  await call('POST', '/api/cards/' + dj.code + '/off', {}, owner);
  assert.strictEqual((await call('GET', '/api/account/saved', null, null, kim.cookie)).data.saved.length, 3);
  await call('POST', '/api/cards/' + dj.code + '/on', {}, owner);
  console.log('saved api ok');

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  // ---- logged out on a card: Save goes to log in, then it's saved and shown
  const lee = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.4.1.1' } });
  let p = await lee.newPage(); watch(p);
  await p.goto(BASE + '/c/?k=' + shop.code); await p.waitForSelector('a.share[href^="/account/#save="]');
  await Promise.all([p.waitForNavigation(), p.click('a.share[href^="/account/#save="]')]);
  await p.waitForSelector('#f-signup'); assert.match(await p.innerText('#app'), /Save that card/);
  await p.fill('#s-name', 'Lee Ray'); await p.fill('#s-email', 'lee@example.com'); await p.fill('#s-pass', 'lee-ray-2026');
  await p.click('#f-signup [type=submit]');
  await p.waitForFunction(() => /Saved\. It's under Saved cards/.test(document.body.innerText));
  assert.match(await p.innerText('#savedlist'), /Rosa Cafe[\s\S]*Coffee and cake/);
  console.log('save while logged out ok');

  // ---- logged in on a card: Save right there
  const kctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await kctx.addCookies([{ name: 'ew_s', value: kim.cookie.split('=')[1], url: BASE }]);
  p = await kctx.newPage(); watch(p);
  const marco2 = await mk('t', { name: 'Ana Silva', bio: 'Barista', links: [['vm', 'ana-s']] });
  await p.goto(BASE + '/c/?k=' + marco2.code); await p.waitForSelector('button.share:text("Save this card")');
  await p.click('button.share:text("Save this card")'); await p.waitForSelector('button.share:text("Saved in your account")');
  await p.goto(BASE + '/c/?k=' + biz.code); await p.waitForSelector('button.share:text("Saved in your account")');
  // her list: grouped by kind, searchable, with notes and quick buttons
  await p.goto(BASE + '/account/#saved'); await p.waitForSelector('#savedlist');
  const list = await p.innerText('#saved ~ .sfilter, .sfilter');
  assert.match(list, /All 5[\s\S]*Business 1[\s\S]*Social 1[\s\S]*Shops 1[\s\S]*Tips 2/);
  const zoeItem = p.locator('[data-scode="' + biz.code + '"]');
  assert.match(await zoeItem.innerText(), /Business card · tapped [\s\S]*Zoe Park[\s\S]*Florist · Petals and Co[\s\S]*Met at the car show/);
  assert.strictEqual(await zoeItem.locator('a:text("Call")').getAttribute('href'), 'tel:3865550123');
  assert.strictEqual(await zoeItem.locator('a:text("Email")').getAttribute('href'), 'mailto:zoe@petals.com');
  await p.screenshot({ path: '/tmp/wr/saved-list.png', fullPage: true });
  await p.click('.sfilter [data-skind="t"]'); assert.deepStrictEqual(await p.$$eval('#savedlist h3', h => h.map(x => x.textContent)), ['Ana Silva', 'Marco']);
  await p.click('.sfilter [data-skind=""]');
  await p.fill('#s-q', 'car show'); assert.deepStrictEqual(await p.$$eval('#savedlist h3', h => h.map(x => x.textContent)), ['Zoe Park']);
  await p.fill('#s-q', 'zzz'); assert.match(await p.innerText('#savedlist'), /Nothing matches/);
  await p.fill('#s-q', '');
  // a note on another card
  await p.click('[data-noteedit="' + shop.code + '"]'); await p.fill('#nt-' + shop.code, 'Best flat white'); await p.click('[data-noteform="' + shop.code + '"] [type=submit]');
  await p.waitForFunction(c => /Best flat white/.test(document.querySelector('[data-scode="' + c + '"]').innerText), shop.code);
  // remove one
  await p.click('[data-unsave="' + dj.code + '"]'); await p.waitForFunction(c => !document.querySelector('[data-scode="' + c + '"]'), dj.code);
  console.log('saved list ok');

  // ---- Zoe sees her card was saved, as a number
  const zctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await zctx.addCookies([{ name: 'ew_s', value: zoe.cookie.split('=')[1], url: BASE }]);
  p = await zctx.newPage(); watch(p);
  await p.goto(BASE + '/account/'); await p.waitForSelector('#tag-' + biz.code);
  assert.match(await p.innerText('#tag-' + biz.code), /saved by 1 person/i);
  await p.click('.tabbar [data-view="saved"]'); await p.waitForSelector('h1#saved');
  assert.match(await p.innerText('#app'), /Tap Save on someone's Etchwell card/);
  // and her own card page has no Save button
  await p.goto(BASE + '/c/?k=' + biz.code); await p.waitForSelector('button.share'); assert.strictEqual(await p.locator('.share:text-matches("Save")').count(), 0);
  // a deleted card leaves everyone's saved list
  await call('DELETE', '/api/cards/' + shop.code, null, owner);
  assert.ok(!(await call('GET', '/api/account/saved', null, null, kim.cookie)).data.saved.some(x => x.code === shop.code));
  console.log('owner count ok');

  assert.deepStrictEqual(errors, []);
  console.log('saved ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
