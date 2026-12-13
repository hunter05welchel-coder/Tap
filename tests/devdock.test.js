// The owner's dev buttons on the public site: they show only for his own account on a device with his dev key,
// carry live numbers, open the dev side in a slide-out panel right at a record, and let him change a price from
// the page it's on. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
async function call(method, path, body, key, ip, cookie) {
  const h = { 'content-type': 'application/json' }; if (key) h.authorization = 'Bearer ' + key; if (ip) h['cf-connecting-ip'] = ip; if (cookie) h.cookie = cookie;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (/ew_s=[^;]+/.exec(r.headers.get('set-cookie') || '') || [''])[0] };
}
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const me = await call('POST', '/api/account/signup', { name: 'Hunter Welchel', email: 'hunter@example.com', phone: '386 631 4592', password: 'founder-2026' }, null, '10.9.0.1');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, '10.9.0.2');
  await call('POST', '/api/customers/' + me.data.me.id + '/me', { on: true }, owner);
  const card = (await call('POST', '/api/cards', { type: 'b', name: 'Hunter Welchel', payload: '~b~Hunter~' }, owner)).data.card;
  await call('POST', '/api/cards/' + card.code + '/owner', { customer: me.data.me.id, role: 'owner' }, owner);
  // two new requests, one with a cover to order; one paid sale today
  await call('POST', '/api/requests', { type: 'b', name: 'Rosa', payload: '~b~Rosa~', item: 'card', contact: { name: 'Rosa', phone: '555 010 2000' } }, null, '10.9.1.1');
  await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: '~p~Rex~', item: 'pettag', contact: { name: 'Al', phone: '555 010 3000' } }, null, '10.9.1.2');
  await call('POST', '/api/sales', { product: 'card', qty: 1, price: 2500, customer: 'Eve', paid: true, method: 'cash' }, owner);

  // ---- the dev buttons' counts and the price route are the owner's alone (a team member's glance is only their own money)
  assert.strictEqual((await call('GET', '/api/glance')).status, 401);
  const dg = await call('GET', '/api/glance', null, dana); assert.deepStrictEqual([dg.status, dg.data.newRequests, !!dg.data.glance], [200, undefined, true]);
  let g = (await call('GET', '/api/glance', null, owner)).data;
  assert.deepStrictEqual([g.newRequests, g.coversToOrder, g.takenToday, g.onSale], [2, 1, 2500, 0]);
  assert.strictEqual((await call('PUT', '/api/products/card', { price: 2700 }, dana)).status, 403);
  assert.strictEqual((await call('PUT', '/api/products/card', { price: -1 }, owner)).status, 400);
  assert.strictEqual((await call('PUT', '/api/products/nope', { price: 100 }, owner)).status, 404);
  await call('PUT', '/api/deals/card', { sale: 2000 }, owner);
  // a new full price under the sale ends the sale; the other products are untouched
  let s = (await call('PUT', '/api/products/card', { price: 1900 }, owner)).data;
  let c = s.products.find(p => p.id === 'card');
  assert.deepStrictEqual([c.price, c.onSale, c.sale], [1900, false, undefined]);
  assert.strictEqual(s.products.find(p => p.id === 'plusyear').price, 2400);
  await call('PUT', '/api/products/card', { price: 2500 }, owner);
  console.log('glance and price api ok');

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const visit = async (ctx, path) => { const p = await ctx.newPage(); watch(p); await p.goto(BASE + path); await p.waitForLoadState('networkidle'); return p; };
  const context = async (cookie, key, wide) => {
    const ctx = await browser.newContext(wide ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    if (cookie) await ctx.addCookies([{ name: 'ew_s', value: cookie.split('=')[1], url: BASE }]);
    if (key) await ctx.addInitScript(k => { try { if (!localStorage.getItem('ew.key')) localStorage.setItem('ew.key', k); } catch (e) { } }, key);
    return ctx;
  };

  // ---- nobody else sees a thing: a customer, the owner's account without the dev key, a teammate's key with his account
  for (const [cookie, key, who] of [[kim.cookie, null, 'Kim'], [me.cookie, null, 'his account, no key'], [kim.cookie, owner, 'Kim with the owner key'], [me.cookie, dana, 'Dana\'s key']]) {
    const ctx = await context(cookie, key); const p = await visit(ctx, '/shop/'); await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('.ewdev-dock, .ewdev-chip').count(), 0, 'no dev buttons for ' + who);
    await ctx.close();
  }
  console.log('hidden from everyone else ok');

  // ---- his phone: the dock with live numbers on every page
  const ctx = await context(me.cookie, owner);
  let p = await visit(ctx, '/');
  await p.waitForSelector('.ewdev-dock [data-n="req"] b:text("2")');
  assert.deepStrictEqual(await p.$$eval('.ewdev-dock button', b => b.map(x => x.textContent.trim())), ['DEV', '2 new', '1 sticker', '$25 today', '‹']);
  // the menu has a way in too
  await p.click('#sn-brand'); await p.waitForSelector('.sn-menu a[data-ewdev]');
  await p.click('.sn-menu a[data-ewdev]');
  await p.waitForSelector('.ewdev-panel.on');
  let f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('.vt:text("Today")').waitFor({ state: 'attached' });
  assert.ok(!(await p.evaluate(() => document.querySelector('.sn-menu').classList.contains('open'))), 'menu closes');
  // a full-height sheet on a phone
  await p.waitForTimeout(450); const box = await p.locator('.ewdev-panel').boundingBox(); assert.ok(Math.round(box.x) === 0 && Math.round(box.width) === 390 && box.height === 844, JSON.stringify(box));
  await p.click('[data-ewclose]'); await p.waitForFunction(() => !document.querySelector('.ewdev-panel').classList.contains('on'));
  // a number opens its view
  await p.click('.ewdev-dock [data-n="cov"]'); await f.locator('.vt:text("Stickers")').waitFor({ state: 'attached' });
  await p.click('[data-ewclose]');
  await p.click('.ewdev-dock [data-n="req"]'); await f.locator('.vt:text("Requests")').waitFor({ state: 'attached' });
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.ewdev-panel').classList.contains('on'));
  await p.waitForTimeout(400); await p.screenshot({ path: '/tmp/wr/devdock-home.png' });
  assert.ok(await p.$eval('.ewdev-dock', d => d.scrollWidth <= d.clientWidth + 1), 'the dock fits a phone without scrolling');
  // it folds down to just DEV, and stays that way on the next page
  await p.click('.ewdev-fold'); assert.deepStrictEqual(await p.$$eval('.ewdev-dock button', b => b.filter(x => x.offsetParent).map(x => x.textContent.trim())), ['DEV', '›']);
  p = await visit(ctx, '/plans/'); await p.waitForSelector('.ewdev-dock.small');
  await p.click('.ewdev-fold'); await p.waitForSelector('.ewdev-dock:not(.small)');
  // a product's story sheet hides it while open
  p = await visit(ctx, '/shop/'); await p.waitForSelector('.ewdev-dock');
  await p.click('.item[data-id="pettag"] .hit'); await p.waitForSelector('.ewdev-dock.away'); await p.keyboard.press('Escape'); await p.waitForSelector('.ewdev-dock:not(.away)');
  console.log('dock and panel ok');

  // ---- edit from the page: change a price in the panel, close, and the products page shows it
  p = await visit(ctx, '/shop/');
  await p.waitForSelector('.item[data-id="card"] .ewdev-chip');
  await p.click('.item[data-id="card"] .ewdev-chip');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#fp-price').waitFor();
  assert.strictEqual(await f.locator('#fp-price').inputValue(), '25');
  await f.locator('#fp-price').fill('27');
  await f.locator('[data-form="fullprice"] [type=submit]').click();
  await f.locator('text=Price saved').waitFor(); await f.locator('#detail h2:text("$27"), #detail :text("$27")').first().waitFor();
  await p.screenshot({ path: '/tmp/wr/devdock-edit.png' });
  await Promise.all([p.waitForNavigation(), p.click('[data-ewclose]')]);
  await p.waitForLoadState('networkidle');
  assert.ok(/\$27/.test(await p.locator('.item[data-id="card"]').textContent()), 'new price shows after closing');
  // put it on sale from the same place
  await p.click('.item[data-id="card"] .ewdev-chip');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('[data-form="deal"]').waitFor();
  await f.locator('[data-form="deal"] [data-pct="20"]').click();
  await f.locator('[data-form="deal"] [type=submit]').click();
  await f.locator('text=/on sale/i').first().waitFor();
  await Promise.all([p.waitForNavigation(), p.click('[data-ewclose]')]);
  await p.waitForSelector('.item[data-id="card"] .sale');
  // closing without a change doesn't reload
  await p.click('.ewdev-dock .ewdev-main'); await p.waitForSelector('.ewdev-panel.on');
  await p.evaluate(() => { window.__still = 1; }); await p.click('[data-ewclose]'); await p.waitForTimeout(600);
  assert.strictEqual(await p.evaluate(() => window.__still), 1);
  console.log('edit from the page ok');

  // ---- deals and plans pages get Edit buttons that open the right deal
  p = await visit(ctx, '/deals/');
  await p.waitForSelector('.deal[data-id="card"] .ewdev-chip');
  await p.click('.deal[data-id="card"] .ewdev-chip');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#fp-price').waitFor(); assert.strictEqual(await f.locator('#fp-price').inputValue(), '27');
  p = await visit(ctx, '/plans/');
  await p.waitForSelector('.plan .ewdev-chip');
  await p.locator('.ewdev-chip:text("Edit yearly")').first().click();
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#fp-price').waitFor(); assert.strictEqual(await f.locator('#fp-price').inputValue(), '24');
  console.log('deals and plans ok');

  // ---- jump to the record: his card page, his tags and orders on the account page, the order-sent screen
  p = await visit(ctx, '/c/?k=' + card.code);
  await p.waitForSelector('.ewdev-dock button:text("This card")');
  await p.click('.ewdev-dock button:text("This card")');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#detail').getByText(card.code).first().waitFor();
  p = await visit(ctx, '/account/');
  await p.waitForSelector('.ewdev-chip:text("Open in dev")');
  await p.click('.ewdev-chip:text("Open in dev")');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#detail').getByText(card.code).first().waitFor();
  await p.click('[data-ewclose]');
  // a new order, then straight to it
  p = await visit(ctx, '/build/');
  await p.click('[data-type="b"]');
  await p.waitForFunction(() => document.getElementById('f-title') && document.getElementById('f-title').value === 'Founder');
  // the dock moves up out of the way of the Next bar
  await p.waitForFunction(() => { const d = document.querySelector('.ewdev-dock').getBoundingClientRect(), b = document.querySelector('.bar').getBoundingClientRect(); return d.bottom <= b.top; });
  for (let i = 0; i < 3 && !(await p.$('#f-cname')); i++) await p.click('#next');
  await p.click('#next'); await p.waitForSelector('.done .ewdev-chip');
  const ref = (await p.innerText('.done .ref')).match(/R-\d+/)[0];
  await p.click('.done .ewdev-chip');
  f = p.frameLocator('.ewdev-panel iframe');
  await f.locator('#detail').getByText(ref).first().waitFor();
  console.log('jump to the record ok');

  // ---- his laptop: the panel slides out on the right with the page still beside it
  const wide = await context(me.cookie, owner, true);
  p = await visit(wide, '/shop/');
  await p.waitForSelector('.ewdev-dock'); await p.click('.ewdev-dock .ewdev-main'); await p.waitForSelector('.ewdev-panel.on');
  await p.waitForTimeout(450);
  const wb = await p.locator('.ewdev-panel').boundingBox(); assert.ok(wb.x >= 800 && wb.width <= 460, JSON.stringify(wb));
  await p.frameLocator('.ewdev-panel iframe').locator('.vt:text("Today")').waitFor({ state: 'attached' });
  await p.screenshot({ path: '/tmp/wr/devdock-wide.png' });

  assert.deepStrictEqual(errors, []);
  console.log('devdock ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
