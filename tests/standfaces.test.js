// Counter stands: each stand says Review?, Menu? or Wi-Fi? above "Tap here". Build your card asks which, one face per
// stand (a set starts as one of each); the order keeps them in order for the dev side and Tagsmith; and a stand's
// link (f=menu, f=wifi) opens its shop page with that thing first. Stands are for shop pages only.
const { chromium } = require('playwright'); const assert = require('assert');
const { K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const call = async (method, path, body, key) => { const r = await fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'cf-connecting-ip': '10.80.' + Math.floor(Math.random() * 200) + '.' + Math.floor(Math.random() * 200) }, key ? { authorization: 'Bearer ' + key } : {}), body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).j.key;
  const reqs = async () => (await call('GET', '/api/requests', null, owner)).j.requests;
  const shop = K.encode('r', { name: 'Rosa Cafe', review: 'g.page/rosa', menu: 'rosacafe.com/menu', wifi: 'Rosa Guest', wifipass: 'cortado26', links: [] });
  const contact = { name: 'Rosa', phone: '386 555 0144' };

  // ---- the server: faces kept in order, filled in as one of each, and only for shop pages
  let r = await call('POST', '/api/requests', { type: 'r', name: 'Rosa A', payload: shop, item: 'stand', qty: 4, faces: ['wifi', 'nope'], contact });
  assert.strictEqual(r.status, 201);
  let q = (await reqs()).find(x => x.name === 'Rosa A');
  assert.deepStrictEqual(q.faces, ['wifi', 'menu', 'wifi', 'review'], 'what they picked, then one of each');
  assert.strictEqual(q.facesText, 'Wi-Fi?, Menu?, Wi-Fi?, Review?');
  r = await call('POST', '/api/requests', { type: 'r', name: 'Rosa B', payload: shop, item: 'sticker', qty: 1, faces: ['wifi'], contact });
  assert.deepStrictEqual((await reqs()).find(x => x.name === 'Rosa B').faces, [], 'only stands have faces');
  r = await call('POST', '/api/requests', { type: 'b', name: 'Kim', payload: K.encode('b', { name: 'Kim' }), item: 'stand', qty: 1, contact });
  assert.strictEqual(r.status, 400); assert.match(r.j.error, /shop page/);
  console.log('server ok');

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const errs = [], p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));

  // ---- Build your card: one stand shows the three faces as pictures; several get a row each
  await p.goto(BASE + '/build/?type=r&item=stand'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=r&item=stand');
  await p.waitForSelector('#f-name'); await p.fill('#f-name', 'Rosa Cafe'); await p.fill('#f-review', 'g.page/rosa'); await p.click('#next'); await p.click('#next');
  await p.waitForSelector('.faces');
  assert.match(await p.innerText('#panel'), /What your stand says[\s\S]*Review\?[\s\S]*Menu\?[\s\S]*Wi-Fi\?/);
  assert.strictEqual(await p.getAttribute('.face[data-face="review"]', 'aria-pressed'), 'true', 'Review? to start');
  await p.click('.face[data-face="menu"]'); assert.strictEqual(await p.getAttribute('.face[data-face="menu"]', 'aria-pressed'), 'true');
  for (const f of ['review', 'menu', 'wifi']) assert.ok(await p.evaluate(src => { const i = document.querySelector('.face[data-face="' + src + '"] img'); return i.complete && i.naturalWidth > 0; }, f), f + ' picture loads');
  await p.fill('#f-qty', '3'); await p.click('[data-qty="1"]'); await p.click('[data-qty="-1"]');
  await p.waitForSelector('.facerow');
  assert.strictEqual(await p.locator('.facerow').count(), 3);
  assert.match(await p.innerText('#panel'), /What each stand says/);
  const picked = () => p.$$eval('.facerow', rows => rows.map(r => r.querySelector('[aria-pressed="true"]').dataset.face));
  assert.deepStrictEqual(await picked(), ['menu', 'menu', 'wifi'], 'the first keeps Menu?, the rest start as one of each');
  await p.click('.facerow:nth-child(2) [data-face="review"]');
  assert.deepStrictEqual(await picked(), ['menu', 'review', 'wifi']);
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits the phone');
  await p.reload(); await p.waitForSelector('.facerow');
  assert.deepStrictEqual(await picked(), ['menu', 'review', 'wifi'], 'kept if they leave and come back');
  await p.fill('#f-cname', 'Rosa'); await p.fill('#f-cphone', '386 555 0144'); await p.click('#next'); await p.waitForSelector('.ref');
  q = (await reqs()).find(x => x.name === 'Rosa Cafe' && x.item === 'stand');
  assert.deepStrictEqual(q.faces, ['menu', 'review', 'wifi']);
  // a stand can't be picked for a business card any more
  await p.goto(BASE + '/build/?type=b'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=b');
  await p.fill('#f-name', 'Kim Park'); await p.click('#next'); await p.click('#next'); await p.waitForSelector('#f-qty');
  assert.strictEqual(await p.locator('[data-item="stand"]').count(), 0);
  console.log('build ok');

  // ---- the dev side says which plate to print for each stand
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/#open=req:' + q.id); await p.reload();
  await p.waitForFunction(() => /Faces, in order: Menu\?, Review\?, Wi-Fi\?/.test((document.getElementById('detail') || {}).innerText || ''));

  // ---- the tap page: each stand's link opens with its face first
  const order = () => p.evaluate(() => [...document.querySelector('.rest').children].slice(0, 2).map(x => x.className));
  await p.goto(BASE + '/c/?f=wifi#' + shop); await p.waitForSelector('.facebig');
  assert.deepStrictEqual(await order(), ['save foil reviewbig facebig', 'ctiles']);
  assert.match(await p.innerText('.facebig'), /Wi-Fi[\s\S]*Rosa Guest[\s\S]*Tap to copy the password/);
  await p.click('.facebig'); await p.waitForFunction(() => /Password copied: cortado26/.test(document.querySelector('.facebig').innerText));
  assert.deepStrictEqual(await p.$$eval('.ctile b', a => a.map(x => x.textContent)), ['Leave a review', 'Menu'], 'the rest still one tap away, Wi-Fi not twice');
  await p.goto('about:blank'); await p.goto(BASE + '/c/?f=menu#' + shop); await p.waitForSelector('.facebig');
  assert.strictEqual(await p.getAttribute('.facebig', 'href'), 'https://rosacafe.com/menu');
  assert.deepStrictEqual(await p.$$eval('.ctile b', a => a.map(x => x.textContent)), ['Leave a review', 'Wi-Fi']);
  // a Review? stand (no face in its link), and a face the page doesn't have: reviews first, as always
  await p.goto('about:blank'); await p.goto(BASE + '/c/#' + shop); await p.waitForSelector('.reviewbig');
  assert.match(await p.innerText('.reviewbig'), /Leave us a review/); assert.strictEqual(await p.locator('.facebig').count(), 0);
  await p.goto('about:blank'); await p.goto(BASE + '/c/?f=menu#' + K.encode('r', { name: 'Bo Bar', review: 'g.page/bo', links: [] })); await p.waitForSelector('.reviewbig');
  assert.match(await p.innerText('.reviewbig'), /Leave us a review/);
  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('stand faces ok');
})().catch(e => { console.error(e); process.exit(1); });
