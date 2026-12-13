// Sold out and back in stock: the owner marks a product sold out on the dev side; it still shows on the site, marked
// sold out, with an email box; it can't be sent as an order (Build your card says so and offers the other items);
// switching it back emails everyone who asked, with a link that opens that product. Saving prices keeps it.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  assert.strictEqual((await call('PUT', '/api/products/pettag/out', { out: true }, dana)).status, 403);
  assert.strictEqual((await call('PUT', '/api/products/pettag/out', { out: true }, owner)).data.out, true);
  assert.strictEqual((await call('PUT', '/api/products/lifeline/out', { out: true }, owner)).data.out, true);
  const prods = (await call('GET', '/api/products')).data.products;
  assert.deepStrictEqual([prods.find(p => p.id === 'pettag').out, prods.find(p => p.id === 'iffound').out], [true, undefined]);
  // an order for it is turned away, with the reason
  const r = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Al', phone: '555 010 1000' } }, null, null, '10.50.0.1');
  assert.deepStrictEqual([r.status, r.data.soldOut], [409, true]); assert.match(r.data.error, /Pet tag is sold out right now/);
  // saving prices on the dev side keeps it sold out
  const st = (await call('GET', '/api/settings', null, owner)).data;
  assert.strictEqual((await call('PUT', '/api/settings', { share: st.share, products: st.products.map(p => ({ id: p.id, name: p.name, price: p.price, hidden: p.hidden })) }, owner)).status, 200);
  assert.strictEqual((await call('GET', '/api/products')).data.products.find(p => p.id === 'pettag').out, true, 'still sold out');
  console.log('server ok');

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = async ip => { const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } })).newPage(); watch(p); return p; };

  // ---- Build your card: says it's sold out, Send is off, and they can leave an email
  const p = await phone('10.50.0.2');
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '555 010 1000');
  while (!(await p.locator('#f-cname').count())) { await p.click('#next'); await p.waitForTimeout(150); }
  await p.waitForSelector('.note.soldout');
  assert.match(await p.innerText('.note.soldout'), /The Pet tag is sold out right now\. Your design is saved on this phone\. Leave your email and we'll tell you when it's back\./);
  assert.deepStrictEqual([await p.innerText('#next'), await p.isDisabled('#next')], ['Sold out right now', true]);
  await p.fill('#f-back', 'ann@example.com'); await p.click('[data-act="notifyback"]');
  await p.waitForFunction(() => /We'll email ann@example\.com when it's back/.test(document.body.innerText));
  // a kind with another item: the one that's in stock is picked, and the sold out one is marked
  const m = await phone('10.50.0.3');
  await m.goto(BASE + '/build/?type=m'); await m.fill('#f-name', 'Kim Park'); await m.fill('#f-allergies', 'Penicillin');
  while (!(await m.locator('#f-cname').count())) { await m.click('#next'); await m.waitForTimeout(150); }
  assert.match(await m.innerText('[data-item="bracelet"]'), /Emergency bracelet/); assert.strictEqual(await m.getAttribute('[data-item="bracelet"]', 'aria-pressed'), 'true');
  assert.match(await m.innerText('[data-item="lifeline"]'), /Sold out/);
  assert.strictEqual(await m.locator('.note.soldout').count(), 0); assert.strictEqual(await m.innerText('#next'), 'Send request');
  await m.click('[data-item="lifeline"]'); await m.waitForSelector('.note.soldout');
  assert.match(await m.innerText('.note.soldout'), /or pick something else below/);
  console.log('build your card ok');

  // ---- the products page: marked on its tile; its sheet has an email box
  const s = await phone('10.50.0.4');
  await s.goto(BASE + '/shop/'); await s.waitForSelector('.item[data-id="pettag"] .sale.out');
  assert.strictEqual(await s.locator('.item[data-id="iffound"] .sale.out').count(), 0);
  await s.click('.item[data-id="pettag"] .hit'); await s.waitForSelector('#sheet .pout');
  await s.fill('#sh-back', 'not-an-email'); await s.click('[data-backin="pettag"]'); await s.waitForSelector('.pout .err:not([hidden])');
  assert.match(await s.innerText('.pout .err'), /Enter your email/);
  await s.fill('#sh-back', 'bo@example.com'); await s.click('[data-backin="pettag"]');
  await s.waitForFunction(() => /We'll email you when it's back/.test(document.querySelector('.pout').innerText));
  // asking twice doesn't send twice
  assert.strictEqual((await call('POST', '/api/notify', { kind: 'stock:pettag', email: 'bo@example.com' })).status, 200);
  console.log('products page ok');

  // ---- dev: two people waiting; back in stock emails them both, once
  const d = await phone('10.50.0.5');
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x#go=deals'); await d.waitForSelector('[data-open="deal:pettag"]');
  assert.match(await d.innerText('[data-open="deal:pettag"]'), /Sold out/);
  await d.click('[data-open="deal:pettag"]'); await d.waitForSelector('[data-soldout="pettag"]');
  assert.match(await d.innerText('#detail'), /Sold out[\s\S]*2 people want an email when it's back/);
  await fetch(MOCK + '/clear', { method: 'POST' });
  assert.strictEqual(await d.innerText('[data-soldout="pettag"]'), 'Back in stock: email all 2');
  await d.click('[data-soldout="pettag"]'); await d.waitForFunction(() => /Back in stock/.test(document.getElementById('toast').textContent));
  await d.waitForSelector('[data-soldout="pettag"][data-on="1"]');
  for (let i = 0; i < 20 && (await mails()).length < 2; i++) await new Promise(r => setTimeout(r, 150));
  const sent = await mails();
  assert.deepStrictEqual(sent.map(x => x.to[0]).sort(), ['ann@example.com', 'bo@example.com']);
  assert.ok(sent.every(x => x.subject === 'Pet tag is back at Etchwell' && /\/shop\/#pettag/.test(x.text)));
  assert.strictEqual((await call('GET', '/api/products')).data.products.find(p => p.id === 'pettag').out, undefined);
  // marking it sold out and back again doesn't email them a second time
  await call('PUT', '/api/products/pettag/out', { out: true }, owner); await fetch(MOCK + '/clear', { method: 'POST' });
  assert.strictEqual((await call('PUT', '/api/products/pettag/out', { out: false }, owner)).data.told, 0);
  await new Promise(r => setTimeout(r, 400)); assert.strictEqual((await mails()).length, 0);
  console.log('back in stock ok');

  // ---- the email's link opens the product, and it orders again
  await s.goto(BASE + '/deals/'); await s.goto(BASE + '/shop/#pettag'); await s.waitForSelector('#sheet.on');
  assert.match(await s.innerText('#sh-t'), /Pet tag/); assert.strictEqual(await s.locator('#sheet .pout').count(), 0);
  const again = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Al', phone: '555 010 1000' } }, null, null, '10.50.0.6');
  assert.strictEqual(again.status, 201);
  assert.deepStrictEqual(errors, []);
  console.log('sold out ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
