// The dev side's conveniences: one search box for everything, a low stock warning on Today (set in Settings), and
// Undo after taking something out, dismissing or switching off. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', phone: '555 010 4000', password: 'kim-park-2026' }, null, null, '10.2.0.1');
  const kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
  const biz = (await call('POST', '/api/cards', { type: 'b', name: 'Zoe Park', payload: K.encode('b', { name: 'Zoe Park', links: [] }) }, owner)).data.card;
  await call('POST', '/api/cards/' + biz.code + '/owner', { customer: kimId, role: 'shared' }, owner);
  await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550103000' }), item: 'pettag', contact: { name: 'Al Lopez', phone: '555 010 3000', email: 'al@example.com' } }, null, null, '10.2.1.1');
  for (const [t, i] of [['p', 'pettag'], ['p', 'pettag'], ['t', 'tipband']]) { const x = (await call('POST', '/api/stock', { type: t, item: i }, owner)).data.stock; await call('POST', '/api/stock/' + x.code + '/written', {}, owner); }
  // the setting is kept
  assert.strictEqual((await call('GET', '/api/settings', null, owner)).data.lowStock, 3);

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = []; const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/?x');
  // ---- low stock on Today
  await p.waitForSelector('.lowbox'); assert.match(await p.innerText('.lowbox'), /Running low on stock[\s\S]*Tip band: 1 left · Pet tag: 2 left/);
  await p.click('.lowbox'); await p.waitForFunction(() => /SOLD|IN STOCK/.test(document.body.innerText));
  // ---- search: by phone digits, name, number and email
  await p.click('.top [data-act="search"]'); await p.waitForSelector('#gs-q');
  await p.fill('#gs-q', '0103'); await p.waitForFunction(() => /REQUESTS[\s\S]*Rex/.test(document.getElementById('gs-res').innerText));
  await p.fill('#gs-q', 'kim@'); await p.waitForFunction(() => /ACCOUNTS[\s\S]*Kim Park/.test(document.getElementById('gs-res').innerText));
  await p.fill('#gs-q', 'tip band'); await p.waitForFunction(() => /STOCK[\s\S]*Tip band/.test(document.getElementById('gs-res').innerText));
  await p.fill('#gs-q', 'zoe'); await p.waitForFunction(() => /CARDS[\s\S]*Zoe Park/.test(document.getElementById('gs-res').innerText));
  await p.fill('#gs-q', 'qqqqq'); await p.waitForFunction(() => /Nothing matches/.test(document.getElementById('gs-res').innerText));
  await p.fill('#gs-q', 'kim'); await p.click('#gs-res [data-open^="cust:"]'); await p.waitForSelector('[data-form="givecredit"]');
  console.log('search and low stock ok');
  // ---- Undo: take a shared tag out of her account, then put it back as it was
  await p.click('[data-unown="' + kimId + '"][data-code="' + biz.code + '"]');
  await p.waitForSelector('#toast .undo');
  assert.strictEqual((await call('GET', '/api/account', null, null, kim.cookie)).data.tags.length, 0);
  await p.click('#toast .undo'); await p.waitForFunction(() => /Put back in their account/.test(document.getElementById('toast').textContent));
  const back = (await call('GET', '/api/account', null, null, kim.cookie)).data.tags;
  assert.deepStrictEqual(back.map(t => [t.code, t.role]), [[biz.code, 'shared']], 'back the same way');
  // dismiss a request, then undo
  const req = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  await p.evaluate(id => { location.hash = 'open=req:' + id; }, req.id);
  let inFlight = 0, lastDone = 0; p.on('request', r => { if (r.url().includes('/api/')) inFlight++; }); const fin = r => { if (r.url().includes('/api/')) { inFlight--; lastDone = Date.now(); } }; p.on('requestfinished', fin); p.on('requestfailed', fin);
  await p.waitForSelector('[data-req="dismissed"]'); await p.click('[data-req="dismissed"]'); await p.waitForSelector('#toast .undo');
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests[0].status, 'dismissed');
  await p.click('#toast .undo'); await p.waitForFunction(() => /Back as it was/.test(document.getElementById('toast').textContent));
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests[0].status, 'new');
  console.log('undo ok');
  // ---- the low stock number in Settings (after the undo's refresh has landed, so it doesn't redraw the form mid-typing)
  for (let i = 0; i < 60 && (inFlight > 0 || Date.now() - lastDone < 300); i++) await p.waitForTimeout(100);
  await p.evaluate(() => { location.hash = 'go=settings'; }); await p.waitForSelector('[data-acc="lowstock"]');
  await p.click('[data-acc="lowstock"]'); await p.fill('#s-low', '1'); await p.click('[data-form="settings"] [type=submit]');
  await p.waitForFunction(() => /Settings saved/.test(document.getElementById('toast').textContent));
  assert.strictEqual((await call('GET', '/api/settings', null, owner)).data.lowStock, 1);
  await p.evaluate(() => { location.hash = 'go=today'; }); await p.waitForSelector('.lowbox');
  // the toast shows as the save lands; Today redraws with the new number once the refresh is in
  await p.waitForFunction(() => { const t = document.querySelector('.lowbox') && document.querySelector('.lowbox').innerText; return /Tip band: 1 left/.test(t) && !/Pet tag/.test(t); }, null, { timeout: 8000 });
  console.log('low stock setting ok');
  // ---- Delete for good from the card's own page, for a card that isn't in any account
  const loose = (await call('POST', '/api/cards', { type: 's', name: 'Old Test Card', payload: K.encode('s', { name: 'Old Test Card', links: [] }) }, owner)).data.card;
  await p.evaluate(c => { location.hash = 'open=card:' + c; }, loose.code);
  await p.waitForSelector('[data-delask="' + loose.code + '"]'); await p.click('[data-delask="' + loose.code + '"]');
  await p.waitForSelector('.confirm'); assert.match(await p.innerText('.confirm'), /Delete Old Test Card for good\?[\s\S]*can't be undone[\s\S]*Switch off/);
  await p.click('.confirm [data-delkeep]'); await p.waitForSelector('[data-delask="' + loose.code + '"]');
  assert.ok((await call('GET', '/api/cards', null, owner)).data.cards.some(c => c.code === loose.code), 'Keep it keeps it');
  await p.click('[data-delask="' + loose.code + '"]'); await p.click('.confirm [data-delcard]');
  await p.waitForFunction(() => /Card deleted/.test(document.getElementById('toast').textContent));
  await p.waitForFunction(() => !document.getElementById('detail').classList.contains('open'));
  assert.ok(!(await call('GET', '/api/cards', null, owner)).data.cards.some(c => c.code === loose.code));
  assert.strictEqual((await call('GET', '/api/card/' + loose.code)).status, 410);
  console.log('delete from the card page ok');
  assert.deepStrictEqual(errors, []);
  console.log('devqol ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
