// The public site around the products: homepage, the E menu, back buttons, deals and plans, run against
// `wrangler dev` with an empty database (/tmp/wr/fresh-acc.sh). Sales are set the way the owner sets them: the dev side.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
async function call(method, path, body, key) {
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, key ? { authorization: 'Bearer ' + key } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const products = async () => Object.fromEntries((await call('GET', '/api/products')).data.products.map(p => [p.id, p]));

(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;

  // ---- the server: plans are priced products, and a sale changes the price people pay
  let P = await products();
  assert.deepStrictEqual(['plusyear', 'plusmonth', 'shopyear', 'shopmonth', 'careyear', 'caremonth'].map(id => P[id].price), [2400, 200, 6000, 500, 1200, 100]);
  assert.strictEqual(P.plusmonth.price * 12, P.plusyear.price, 'monthly and yearly come out the same');
  assert.ok(!('was' in P.pettag));
  assert.strictEqual((await call('PUT', '/api/deals/pettag', { sale: 1200 }, dana)).status, 403, 'only the owner sets deals');
  assert.strictEqual((await call('PUT', '/api/deals/pettag', { sale: 1500 }, owner)).status, 400, 'a sale has to be cheaper');
  assert.strictEqual((await call('PUT', '/api/deals/pettag', { sale: 1200, until: Date.now() - 1000 }, owner)).status, 400, 'no end dates in the past');
  assert.strictEqual((await call('PUT', '/api/deals/nothing', { sale: 1 }, owner)).status, 404);
  let r = await call('PUT', '/api/deals/pettag', { sale: 1200, until: Date.now() + 3 * 86400000, note: '  Holiday   deal ' }, owner);
  assert.strictEqual(r.status, 200);
  P = await products();
  assert.strictEqual(P.pettag.price, 1200); assert.strictEqual(P.pettag.was, 1500); assert.strictEqual(P.pettag.note, 'Holiday deal');
  // the settings Tagsmith reads keep the full price and say what it costs now
  let st = (await call('GET', '/api/settings', null, dana)).data.products.find(p => p.id === 'pettag');
  assert.deepStrictEqual([st.price, st.now, st.onSale], [1500, 1200, true]);
  // saving prices on the dev side keeps the sale
  const all = (await call('GET', '/api/settings', null, owner)).data;
  all.products = all.products.map(p => ({ id: p.id, name: p.name, price: p.id === 'card' ? 2600 : p.price }));
  assert.strictEqual((await call('PUT', '/api/settings', all, owner)).status, 200);
  P = await products(); assert.strictEqual(P.pettag.price, 1200); assert.strictEqual(P.card.price, 2600);
  // an order keeps the price they saw, even after the sale ends
  r = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: '~p~Rex~', item: 'pettag', contact: { name: 'Ann', phone: '386 555 0100' } });
  assert.strictEqual(r.status, 201);
  assert.strictEqual((await call('PUT', '/api/deals/pettag', { sale: null }, owner)).status, 200);
  assert.ok(!('was' in (await products()).pettag));
  const req = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.strictEqual(req.price, 1200, 'quoted at the sale price');
  // a sale whose end date has passed is full price again by itself
  await call('PUT', '/api/deals/stand', { sale: 1500, until: Date.now() + 1500 }, owner);
  assert.strictEqual((await products()).stand.price, 1500);
  await new Promise(ok => setTimeout(ok, 1700));
  assert.strictEqual((await products()).stand.price, 2000, 'back to full price after the end date');
  const acts = (await call('GET', '/api/activity', null, owner)).data.activity.map(a => a.text).join('\n');
  assert.match(acts, /Pet tag on sale: \$12 \(was \$15\)/); assert.match(acts, /Ended the sale on Pet tag/);
  console.log('deals api ok');

  // ---- the pages
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const watch = p => { p.on('pageerror', e => errors.push(p.url() + ' ' + e)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(p.url() + ' ' + m.text()); }); };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); watch(p);

  // the owner puts the If-found fob on sale from the dev side: Deals, a quick 25% off, ends this week
  const dev = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const dp = await dev.newPage(); watch(dp);
  await dp.goto(BASE + '/dev/'); await dp.evaluate(k => localStorage.setItem('ew.key', k), owner); await dp.goto(BASE + '/dev/');
  await dp.click('[data-view="deals"]');
  await dp.waitForSelector('text=Nothing is on sale');
  await dp.click('[data-open="deal:iffound"]');
  await dp.click('[data-pct="25"]');
  assert.strictEqual(await dp.inputValue('#d-sale'), '9');
  await dp.selectOption('#d-ends', 'week'); await dp.fill('#d-note', 'Back to school');
  assert.match(await dp.textContent('#d-prev'), /Customers see \$9 \(was \$12, 25% off\) · Back to school · ends/);
  await dp.click('[data-form="deal"] [type=submit]');
  await dp.waitForSelector('#list .rows, h3:has-text("ON SALE NOW") + .rows');
  await dp.waitForFunction(() => /ON SALE NOW[\s\S]*If-found fob[\s\S]*FULL PRICE/.test(document.body.innerText));
  P = await products(); assert.strictEqual(P.iffound.price, 900); assert.ok(P.iffound.until > Date.now() && P.iffound.until <= Date.now() + 8 * 86400000);
  // a typo in the price is caught on the phone, before anything is sent
  await dp.click('[data-open="deal:sticker"]'); await dp.fill('#d-sale', '12'); await dp.click('[data-form="deal"] [type=submit]');
  await dp.waitForSelector('#d-err:not([hidden])'); assert.match(await dp.textContent('#d-err'), /lower than \$10/);
  // staff see what's on sale but can't change it
  const sp = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); watch(sp);
  await sp.goto(BASE + '/dev/'); await sp.evaluate(k => localStorage.setItem('ew.key', k), dana); await sp.goto(BASE + '/dev/');
  await sp.click('[data-view="deals"]'); await sp.click('[data-open="deal:iffound"]');
  await sp.waitForSelector('text=Only the owner can change prices.'); assert.ok(!(await sp.$('[data-form="deal"]')));

  // homepage: what Etchwell is, the four parts asked for, and no redirect away
  await p.goto(BASE + '/');
  assert.strictEqual(new URL(p.url()).pathname, '/');
  const home = await p.innerText('main');
  for (const h of ['What an NFC tag is', 'From practical to just for fun', 'How ordering works', 'An account for everything you own']) assert.ok(home.includes(h), 'homepage has ' + h);
  await p.waitForFunction(() => /If-found fob is on sale/.test(document.getElementById('dealtxt').textContent));
  // the E opens the menu; every page is in it; Escape and tapping outside close it
  await p.click('#sn-brand');
  await p.waitForSelector('.sn-menu.on');
  assert.deepStrictEqual(await p.$$eval('.sn-menu a b', b => b.map(x => x.textContent)), ['Home', 'Products', 'Deals', 'Plans', 'Build your card', 'Try a sample card', 'Log in', 'Questions', 'Contact us', 'Call or text: 386 631 4592']);
  assert.match(await p.textContent('.sn-menu a[data-p="/deals/"]'), /1 on sale/);
  assert.strictEqual(await p.getAttribute('#sn-brand', 'aria-expanded'), 'true');
  await p.keyboard.press('Escape'); await p.waitForSelector('.sn-menu:not(.on)', { state: 'attached' });
  await p.click('#sn-brand'); await p.waitForSelector('.sn-menu.on'); await p.mouse.click(200, 800); await p.waitForSelector('.sn-menu:not(.on)', { state: 'attached' });
  assert.ok(!(await p.$('.sn-back')), 'no back button on the homepage');
  // through the menu to Products; the sale shows on its tile; Back returns home
  await p.click('#sn-brand'); await p.click('.sn-menu a[data-p="/shop/"]'); await p.waitForURL(BASE + '/shop/');
  await p.waitForSelector('.item[data-id="iffound"] .sale');
  assert.match(await p.textContent('.item[data-id="iffound"] .price'), /\$9\$12Back to school, until/);
  assert.ok(!(await p.$('.item[data-id="pettag"] .sale')), 'the ended sale is gone');
  await p.click('.item[data-id="iffound"] .hit'); await p.waitForSelector('.sheet.on'); assert.match(await p.textContent('.sheet .price'), /\$9/); await p.click('.sheet [data-close]');
  await p.click('.sn-back'); await p.waitForURL(BASE + '/');
  // arriving straight on a page (no history), Back goes up to the homepage
  const fresh = await ctx.newPage(); watch(fresh);
  await fresh.goto(BASE + '/deals/'); await fresh.waitForSelector('.deal');
  const deals = await fresh.innerText('#list');
  assert.match(deals, /If-found fob/); assert.match(deals, /25% off/); assert.match(deals, /\$9/); assert.match(deals, /Back to school · Ends/);
  assert.strictEqual(await fresh.getAttribute('.deal a.btn.gold', 'href'), '/build/?type=f&item=iffound');
  await fresh.click('.sn-back'); await fresh.waitForURL(BASE + '/');
  await fresh.close();
  // the order form shows the sale price
  await p.goto(BASE + '/deals/'); await p.click('.deal a.btn.gold'); await p.waitForURL(/\/build\//);
  for (let i = 0; i < 3 && !(await p.$('#f-cname')); i++) { await p.fill('#f-name', 'Keys', { timeout: 500 }).catch(() => { }); await p.fill('#f-phone', '386 555 0122', { timeout: 500 }).catch(() => { }); await p.click('#next'); }
  await p.waitForSelector('text=If-found fob · $9 each');
  assert.match(await p.innerText('#panel'), /\$9 each \$12 Sale: Back to school/);

  // plans: yearly and monthly from the dev side's prices, a sale shown on the plan it's on
  await call('PUT', '/api/deals/careyear', { sale: 900 }, owner);
  await p.goto(BASE + '/plans/');
  await p.waitForFunction(() => /\$9/.test(document.querySelector('[data-plan="care"] .price').textContent));
  assert.match(await p.textContent('[data-plan="care"] .price'), /\$9\$12a year, per tag25% off/);
  assert.match(await p.textContent('[data-plan="plus"] .price'), /^\$24a year$/);
  await p.click('.seg [data-per="month"]');
  assert.match(await p.textContent('[data-plan="plus"] .price'), /^\$2a month$/);
  assert.match(await p.textContent('[data-plan="shop"] .price'), /^\$5a month$/);
  assert.strictEqual(await p.getAttribute('#acctbtn', 'href'), '/account/#new');

  // no dead ends: the builder's first step has Back, the sample card has a way to Etchwell, 404 has the menu
  const b2 = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); watch(b2);
  await b2.goto(BASE + '/shop/'); await b2.goto(BASE + '/build/');
  assert.ok(await b2.isVisible('#back'), 'Back shows on the first step');
  await b2.click('#back'); await b2.waitForURL(BASE + '/shop/');
  await b2.goto(BASE + '/s/'); await b2.waitForSelector('#demoback');
  assert.strictEqual(await b2.getAttribute('#demoback', 'href'), '/');
  await b2.goto(BASE + '/not-a-page'); await b2.waitForSelector('#sn-brand'); await b2.click('#sn-brand'); await b2.waitForSelector('.sn-menu.on');
  // the account's new-password screen has a way back to log in
  await b2.goto(BASE + '/account/#reset=ABCDEFGHJKMNPQRSTUVWXYZ2'); await b2.waitForSelector('#f-reset');
  await b2.click('[data-act="cancelreset"]'); await b2.waitForSelector('#f-login');
  assert.strictEqual(new URL(b2.url()).hash, '');
  // every page's header fits a small phone on one line
  for (const path of ['/', '/shop/', '/plans/', '/deals/', '/account/']) {
    const q = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage(); watch(q);
    await q.goto(BASE + path); await q.waitForSelector('#sn-brand');
    const fit = await q.evaluate(() => { const bar = document.querySelector('.bar .wrap'), btn = bar.querySelector('.btn'); return { wide: document.documentElement.scrollWidth > innerWidth, right: btn.getBoundingClientRect().right <= innerWidth, oneLine: btn.getBoundingClientRect().height < 50 }; });
    assert.deepStrictEqual(fit, { wide: false, right: true, oneLine: true }, path);
  }

  await browser.close();
  assert.deepStrictEqual(errors, [], 'no page errors');
  console.log('site pages ok');
})().catch(e => { console.error(e); process.exit(1); });
