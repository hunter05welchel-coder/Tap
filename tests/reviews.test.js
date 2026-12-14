// Customer reviews: written from the account once a tag is set up (one per account), shown on the homepage, the
// product cards and the product's sheet only after the owner approves it on the dev side; a change goes back to be
// read; the team can read but not approve; nothing shows when there's nothing approved.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = async (ip, cookie) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };

  // the owner's own account, so his alerts reach his inbox
  const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter W', email: 'hunter@example.com', password: 'hunter-w-2026' }, null, null, '10.40.0.5');
  const vm = (await mails()).filter(x => x.to[0] === 'hunter@example.com').pop();
  await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] });
  await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id + '/me', { on: true }, owner);
  // ---- no tag yet: nothing to review
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.40.0.1');
  assert.strictEqual((await call('GET', '/api/account', null, null, kim.cookie)).data.review, null);
  assert.match((await call('POST', '/api/account/review', { stars: 5, text: 'Works great so far.', name: 'Kim P.' }, null, kim.cookie)).data.error, /once your tag is made/);
  const kp = await phone('10.40.0.1', kim.cookie);
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('.tabbar:not([hidden])');
  assert.strictEqual(await kp.locator('#review').count(), 0);

  // ---- her pet tag is made: she writes one
  const kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
  const card = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104000' }) }, owner)).data.card;
  await call('POST', '/api/cards/' + card.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  await kp.reload(); await kp.waitForSelector('#f-review');
  assert.match(await kp.innerText('#app'), /How is your tag?[\s\S]*goes on our site once we've read it/);
  assert.strictEqual(await kp.inputValue('#rv-name'), 'Kim P.');
  await kp.fill('#rv-text', 'Biscuit got out last week and a neighbour tapped his tag. I had a map in a minute.');
  await kp.click('#f-review [type=submit]'); await kp.waitForSelector('#f-review .err');
  assert.match(await kp.innerText('#f-review .err'), /Pick how many stars/);
  await kp.click('label[for="rv-s5"]'); await kp.click('#f-review [type=submit]');
  await kp.waitForFunction(() => /Waiting for us to read it/.test(document.getElementById('app').innerText));
  assert.match(await kp.innerText('#app'), /Kim P\. · Pet tag/);
  for (let i = 0; i < 20 && !(await mails()).some(m => /New review: 5 stars/.test(m.subject)); i++) await new Promise(r => setTimeout(r, 150));
  assert.ok((await mails()).some(m => m.to[0] === 'hunter@example.com' && /New review: 5 stars/.test(m.subject) && /\/dev\/#open=rev:1/.test(m.text)), 'the owner is told');
  // not on the site yet: the homepage section and the product's stars stay hidden
  assert.deepStrictEqual((await call('GET', '/api/reviews')).data, { reviews: [], count: 0, avg: 0 });
  const pub = await phone('10.40.0.9');
  await pub.goto(BASE + '/'); await pub.waitForLoadState('networkidle');
  assert.ok(!(await pub.isVisible('#reviews')), 'no empty review section');
  console.log('write a review ok');

  // ---- the team can read it but not approve it; links aren't allowed
  assert.strictEqual((await call('GET', '/api/reviews/all', null, dana)).data.reviews.length, 1);
  assert.strictEqual((await call('POST', '/api/reviews/1', { status: 'approved' }, dana)).status, 403);
  assert.match((await call('POST', '/api/account/review', { stars: 5, text: 'Great, see www.spam.com for more', name: 'Kim' }, null, kim.cookie)).data.error, /links out/);

  // ---- the owner approves it and replies, from the alert link
  const d = await phone('10.40.0.2');
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x'); await d.waitForSelector('.msgbox');
  assert.match(await d.innerText('#view'), /1 review to read[\s\S]*Kim P\. \(5 stars\)/);
  await d.goto(BASE + '/dev/?y#open=rev:1'); await d.waitForSelector('[data-revset="approved"]');
  assert.match(await d.innerText('#detail'), /Kim P\.[\s\S]*Pet tag[\s\S]*Biscuit got out/);
  await d.click('[data-revset="approved"]'); await d.waitForFunction(() => /On the site now/.test(document.getElementById('toast').textContent));
  await d.waitForSelector('[data-revset="hidden"]'); await d.fill('#rr-text', 'So glad he made it home!'); await d.click('[data-form="revreply"] [type=submit]');
  await d.waitForFunction(() => /Reply saved/.test(document.getElementById('toast').textContent));
  const all = (await call('GET', '/api/reviews/all', null, owner)).data.reviews;
  assert.deepStrictEqual([all[0].status, all[0].reply, all[0].product], ['approved', 'So glad he made it home!', 'pettag']);
  console.log('approve ok');

  // ---- on the site: homepage, the product card and its sheet
  await pub.goto(BASE + '/'); await pub.waitForSelector('#reviews:not([hidden]) .rvw-i');
  assert.match(await pub.innerText('#reviews'), /What customers say[\s\S]*5\.0[\s\S]*from 1 review[\s\S]*Biscuit got out[\s\S]*Kim P\. · Pet tag · [A-Z][a-z]+ 20\d\d[\s\S]*Our reply: So glad he made it home!/);
  await pub.goto(BASE + '/shop/'); await pub.waitForSelector('[data-rating="pettag"]:not([hidden])');
  assert.match(await pub.innerText('[data-rating="pettag"]'), /5\.0 · 1 review/);
  assert.ok(!(await pub.isVisible('[data-rating="iffound"]')));
  await pub.click('.item[data-id="pettag"] .hit'); await pub.waitForSelector('#sheet .prv:not([hidden]) .rvw-i');
  assert.match(await pub.innerText('#sheet .prv'), /Reviews[\s\S]*Biscuit got out/);
  await pub.click('#sheet .close');
  await pub.click('.item[data-id="iffound"] .hit'); await pub.waitForTimeout(400);
  assert.ok(!(await pub.isVisible('#sheet .prv')), 'no reviews for the if-found fob');
  // fits a phone
  assert.ok(await pub.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  console.log('shows on the site ok');

  // ---- she changes it: back to be read, off the site meanwhile
  await kp.reload(); await kp.waitForSelector('[data-act="revedit"]');
  assert.match(await kp.innerText('#app'), /Your review[\s\S]*On the site[\s\S]*Our reply: So glad he made it home!/);
  await kp.click('[data-act="revedit"]'); await kp.waitForSelector('#f-review');
  assert.ok(await kp.isChecked('#rv-s5'));
  await kp.click('label[for="rv-s4"]'); await kp.fill('#rv-text', 'Still great. The ring wore a bit after a month.'); await kp.click('#f-review [type=submit]');
  await kp.waitForFunction(() => /Waiting for us to read it/.test(document.getElementById('app').innerText));
  assert.strictEqual((await call('GET', '/api/reviews')).data.count, 0);
  assert.strictEqual((await call('GET', '/api/reviews/all', null, owner)).data.reviews.length, 1, 'still one per account');
  // removing it takes it away for good
  await kp.click('[data-act="revdel"]'); await kp.click('[data-act="revdel"]');
  await kp.waitForSelector('#f-review');
  assert.strictEqual((await call('GET', '/api/reviews/all', null, owner)).data.reviews.length, 0);
  console.log('change and remove ok');
  assert.deepStrictEqual(errors, []);
  console.log('reviews ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
