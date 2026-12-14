// The site's switches on the dev side: pausing ordering (people can build but not send, can ask to be emailed, and
// are emailed when it opens), the announcement bar, and who's on the site now (shown to visitors at 5 or more).
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await wait(150); } throw new Error('timed out: ' + what); };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  { const s0 = (await call('GET', '/api/site')).data; delete s0.payOnline; delete s0.shipping; assert.deepStrictEqual(s0, { ordering: true, announce: null, live: 0, store: null, taxRate: 0 });}
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const d = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); watch(d);
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner); await d.goto(BASE + '/dev/?x#go=settings');
  // ---- pause ordering from Settings
  await d.waitForSelector('[data-acc="ordering"]'); await d.click('[data-acc="ordering"]'); await d.click('[data-ordering="off"]');
  await d.waitForFunction(() => /Ordering is paused/.test(document.getElementById('toast').textContent));
  assert.strictEqual((await call('GET', '/api/site')).data.ordering, false);
  // the builder: they can build, the last step says it's paused and ends in Save to my cart (cart.test.js has the rest)
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.12.0.1' } })).newPage(); watch(p);
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
  while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); }
  await p.waitForSelector('.note.paused');
  assert.match(await p.innerText('.note.paused'), /We're not taking orders yet\. Finish your card, then save it to your cart/);
  assert.strictEqual(await p.textContent('#next'), 'Save to my cart'); assert.ok(!(await p.isDisabled('#next')), 'saving to the cart is how it ends while paused');
  assert.strictEqual(await p.locator('#f-notify').count(), 0, 'no email-only sign-up in the builder now');
  assert.strictEqual((await call('POST', '/api/notify', { kind: 'ordering', email: 'ann@example.com' }, null, null, '10.12.0.1')).status, 200);   // the waiting list still works
  // the server refuses orders while paused
  const r = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Ann', phone: '555 010 1000' } }, null, null, '10.12.0.2');
  assert.deepStrictEqual([r.status, r.data.paused], [503, true]);
  // Today says so, and opens it with one tap: the person waiting is emailed
  await fetch(MOCK + '/clear', { method: 'POST' });
  await d.evaluate(() => { location.hash = 'go=today'; }); await d.click('.top [data-act="refresh"]'); await d.waitForFunction(() => /1 person is waiting/.test((document.querySelector('.pausebox') || {}).textContent || ''));
  assert.match(await d.innerText('.pausebox'), /Ordering is paused[\s\S]*1 person is waiting/);
  await d.click('.pausebox [data-ordering="on"]'); await d.waitForFunction(() => !document.querySelector('.pausebox'));
  const m = await until(async () => (await mails()).find(x => x.to[0] === 'ann@example.com'), 'ordering email');
  assert.match(m.subject, /taking orders again/); assert.match(m.text, /\/build\//);
  // and the builder sends again
  await p.reload(); await p.waitForFunction(() => document.getElementById('next').textContent === 'Send request');
  console.log('ordering switch ok');

  // ---- the announcement bar, with a link, hidden once dismissed
  await d.evaluate(() => { location.hash = 'go=settings'; }); await d.waitForSelector('[data-acc="announce"]'); await d.click('[data-acc="announce"]');
  await d.click('[data-annsave]'); await d.waitForFunction(() => /Announcement saved, not showing/.test(document.getElementById('toast').textContent)); await d.waitForSelector('[data-annsave]:not([disabled])'); assert.ok(!(await d.isVisible('#an-err')), 'saving it off with nothing written is fine');
  await d.check('#an-on'); await d.click('[data-annsave]'); await d.waitForFunction(() => /Write the message first/.test(document.getElementById('an-err').textContent));
  await d.fill('#an-text', 'Three for $25 this week'); await d.fill('#an-link', '/deals/'); await d.click('[data-annsave]');
  await d.waitForFunction(() => /Announcement is on/.test(document.getElementById('toast').textContent));
  const v = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); watch(v);
  await v.goto(BASE + '/'); await v.waitForSelector('.sn-ann');
  assert.strictEqual(await v.innerText('.sn-ann a'), 'Three for $25 this week'); assert.strictEqual(await v.getAttribute('.sn-ann a', 'href'), '/deals/');
  await v.click('.sn-ann .sn-x'); await v.waitForFunction(() => !document.querySelector('.sn-ann'));
  await v.goto(BASE + '/shop/'); await v.waitForTimeout(800); assert.strictEqual(await v.locator('.sn-ann').count(), 0, 'stays hidden on other pages');
  // an end date in the past takes it down
  assert.strictEqual((await call('PUT', '/api/site/announce', { on: true, text: 'Old news', until: Date.now() - 1000 }, owner)).status, 200);
  assert.strictEqual((await call('GET', '/api/site')).data.announce, null);
  assert.strictEqual((await call('PUT', '/api/site/announce', { on: true, text: 'x', link: 'javascript:alert(1)' }, owner)).status, 400);
  console.log('announcement ok');

  // ---- who's on the site: the dev side always, visitors once 5 or more are on
  const lc = async () => (await call('GET', '/api/live', null, owner)).data.count;
  let n = await lc(), k = 0;
  assert.ok(n <= 4, 'only this test\'s own pages are open');
  while (n < 4) { await call('POST', '/api/presence', { id: 'testvisitor' + k++, page: '/shop/' }); n = await lc(); }
  assert.strictEqual((await call('GET', '/api/site')).data.live, 0, 'four is quiet');
  await call('POST', '/api/presence', { id: 'testvisitor' + k++, page: '/shop/' });
  assert.strictEqual((await call('GET', '/api/site')).data.live, 5);
  await v.goto(BASE + '/'); await v.waitForSelector('.sn-live');
  assert.match(await v.innerText('.sn-live'), /^\d+ people looking around now$/);
  await d.evaluate(() => { location.hash = 'go=today'; }); await d.click('.top [data-act="refresh"]');
  await d.waitForFunction(() => /\d+ people on the site now/.test((document.getElementById('livebox') || {}).textContent || ''));
  assert.match(await d.innerText('#livebox'), /Products/);
  assert.strictEqual((await call('POST', '/api/presence', { id: 'x', page: '/shop/' })).data.ok, false, 'a bad id is ignored');
  console.log('live count ok');
  assert.deepStrictEqual(errors, []);
  console.log('site extras ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
