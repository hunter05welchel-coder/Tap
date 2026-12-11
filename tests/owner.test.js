// The private owner page (/owner/), run against `wrangler dev` with an empty database.
const { chromium } = require('playwright'); const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const post = (path, body, key) => fetch(BASE + path, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, key ? { authorization: 'Bearer ' + key } : {}), body: JSON.stringify(body) }).then(r => r.json());
(async () => {
  const owner = (await post('/api/setup', { name: 'Hunter' })).key;
  const dana = (await post('/api/people', { name: 'Dana' }, owner)).key;
  await post('/api/requests', { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~Beagle~Zoe~386_555_0100~~Shy_<b>dog</b>~b3', contact: { name: 'Zoe <script>alert(1)</script>', phone: '386 555 0100', email: 'zoe@petals.com' }, note: 'Needs it by Friday', wantsPhoto: true });
  await post('/api/requests', { type: 'g', name: 'Mum', payload: '~g~Mum~Kay~Love_you', contact: { name: 'Kay', phone: '', email: 'kay@mail.com' }, note: '' });
  const card = (await post('/api/cards', { type: 'b', name: 'Ann Lee', payload: 'Ann_Lee~Owner' }, owner)).card;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const p = await (await b.newContext({ viewport: { width: 390, height: 820 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { errs.push('dialog ' + d.message()); d.dismiss(); });
  const app = () => p.locator('#app').innerText();
  await p.goto(BASE + '/owner/'); await p.evaluate(() => localStorage.clear()); await p.reload();
  assert.strictEqual(await p.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow');
  // signing in: bad and switched-off keys are refused clearly
  await p.fill('#k', 'ew_nope'); await p.click('#signin'); assert.match(await app(), /doesn't look like a key/);
  await p.fill('#k', 'ew_' + 'A'.repeat(32)); await p.click('#signin'); await p.waitForFunction(() => /isn't recognised/.test(document.getElementById('app').innerText));
  await p.fill('#k', owner.slice(0, 7) + ' ' + owner.slice(7)); await p.click('#signin');
  await p.waitForFunction(() => /Requests \(2\)/.test(document.getElementById('app').innerText));
  assert.match(await p.locator('#who').innerText(), /Hunter, owner/);
  // each request is laid out with its answers; customer text is shown as text, never run
  let t = await app();
  for (const s of ['R-0001', 'Biscuit', 'Pet tag · Bold, mint', 'Wants a photo or logo', 'Needs it by Friday', "Pet's name", 'Beagle', 'Good to know', 'Shy <b>dog</b>', 'Zoe <script>alert(1)</script>']) assert.ok(t.includes(s), 'shows ' + s);
  assert.strictEqual(await p.locator('#app script, #app b:text("dog")').count(), 0);
  assert.strictEqual(await p.locator('a[href="tel:3865550100"]').count(), 1); assert.strictEqual(await p.locator('a[href="sms:3865550100"]').count(), 1); assert.strictEqual(await p.locator('a[href="mailto:zoe@petals.com"]').count(), 1);
  // the gift request has only an email: no call or text buttons for it
  const gift = p.locator('article.req', { hasText: 'Mum' }); assert.strictEqual(await gift.locator('a[href^="tel:"]').count(), 0); assert.strictEqual(await gift.locator('a[href^="mailto:kay@mail.com"]').count(), 1);
  // their card, live, as customers will see it
  await p.locator('article.req', { hasText: 'Biscuit' }).locator('[data-show]').click();
  await p.waitForFunction(() => { const f = document.querySelector('.phone iframe'); return f && f.contentDocument && f.contentDocument.body && /Biscuit/.test(f.contentDocument.body.innerText); });
  // moving a request along, with who did it
  await p.locator('article.req', { hasText: 'Biscuit' }).locator('[data-set="doing"]').click();
  await p.waitForFunction(() => /In progress[\s\S]*by Hunter/.test(document.getElementById('app').innerText));
  await p.locator('article.req', { hasText: 'Biscuit' }).locator('[data-set="done"]').click();
  await p.waitForFunction(() => /Requests \(1\)/.test(document.getElementById('app').innerText));
  await p.click('[data-filter="done"]'); assert.match(await app(), /Biscuit/); assert.doesNotMatch(await app(), /Mum/);
  await p.locator('article.req', { hasText: 'Biscuit' }).locator('[data-set="new"]').click(); await p.click('[data-filter="open"]'); await p.waitForFunction(() => /Requests \(2\)/.test(document.getElementById('app').innerText));
  await p.locator('article.req', { hasText: 'Mum' }).locator('[data-set="dismissed"]').click(); await p.click('[data-filter="dismissed"]'); assert.match(await app(), /Mum/);
  // the cards tab lists every online card with a link to it
  await p.click('[data-view="cards"]'); t = await app(); assert.match(t, /1-0001/); assert.match(t, /Ann Lee/); assert.match(t, /Online/);
  assert.strictEqual(await p.locator('a[href="/c/?k=' + card.code + '"]').count(), 1);
  // staying signed in on this browser, then signing out
  await p.reload(); await p.waitForFunction(() => /Requests/.test(document.getElementById('app').innerText));
  await p.click('#out'); assert.match(await app(), /Owner sign in/); assert.strictEqual(await p.evaluate(() => localStorage.getItem('ew.key')), null);
  // a team member can sign in and see requests too
  await p.fill('#k', dana); await p.click('#signin'); await p.waitForFunction(() => /Dana/.test(document.getElementById('who').innerText));
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits a phone screen');
  assert.deepStrictEqual(errs, []);
  console.log('owner ok'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
