// The owner's own account: set on the dev side, its orders are free, and his business card can have his Founder
// cover (offered to nobody else). Run against `wrangler dev` with an empty database.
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
  const me = await call('POST', '/api/account/signup', { name: 'Hunter Welchel', email: 'hunter@example.com', phone: '386 631 4592', password: 'founder-2026' }, null, '10.8.0.1');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, '10.8.0.2');
  const meId = me.data.me.id;
  let n = 0; const order = (o, cookie) => call('POST', '/api/requests', Object.assign({ name: 'X', contact: { name: 'Hunter', phone: '386 631 4592' } }, o), null, '10.8.1.' + (++n), cookie);

  // before it's set, his orders cost the usual
  let r = await order({ type: 'b', payload: '~b~Hunter~', item: 'card', cover: 'founder' }, me.cookie);
  let q = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.deepStrictEqual([q.price, q.free, q.cover], [2500, false, 'onyx'], 'nobody gets the Founder cover until it is set');
  // only the owner can say which account is his
  assert.strictEqual((await call('POST', '/api/customers/' + meId + '/me', { on: true }, dana)).status, 403);
  r = await call('POST', '/api/customers/' + meId + '/me', { on: true }, owner); assert.strictEqual(r.data.customer.founder, true);
  assert.strictEqual((await call('GET', '/api/account/me', null, null, null, me.cookie)).data.me.founder, true);
  assert.ok(!(await call('GET', '/api/account/me', null, null, null, kim.cookie)).data.me.founder);
  // now his business card is free, with his Founder cover, already ordered (he bought that sticker himself)
  await order({ type: 'b', payload: '~b~Hunter~', item: 'card' }, me.cookie);
  q = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.deepStrictEqual([q.price, q.free, q.cover, q.coverName, q.coverStatus, q.account.id], [0, true, 'founder', 'Founder', 'ordered', meId]);
  // he can still pick another cover; a second Founder cover isn't marked ordered
  await order({ type: 'b', payload: '~b~Hunter~', item: 'card', cover: 'slate' }, me.cookie);
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests[0].cover, 'slate');
  await order({ type: 'b', payload: '~b~Hunter~', item: 'card', cover: 'founder' }, me.cookie);
  q = (await call('GET', '/api/requests', null, owner)).data.requests[0]; assert.deepStrictEqual([q.cover, q.coverStatus], ['founder', '']);
  // everything he orders from his account is free; covers only where there's a card
  await order({ type: 'p', payload: '~p~Rex~', item: 'pettag' }, me.cookie);
  q = (await call('GET', '/api/requests', null, owner)).data.requests[0]; assert.deepStrictEqual([q.price, q.free, q.cover], [0, true, '']);
  // anyone else: full price, and asking for Founder gets the normal default
  await order({ type: 'b', payload: '~b~Kim~', item: 'card', cover: 'founder' }, kim.cookie);
  q = (await call('GET', '/api/requests', null, owner)).data.requests[0]; assert.deepStrictEqual([q.price, q.free, q.cover], [2500, false, 'onyx']);
  await order({ type: 'b', payload: '~b~Guest~', item: 'card', cover: 'founder' });
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests[0].cover, 'onyx');
  // and the swap route won't hand Founder to someone else's order
  assert.strictEqual((await call('POST', '/api/requests/' + q.id + '/cover', { status: '', cover: 'founder' }, owner)).status, 400);
  // the print file is his chosen design
  const png = Buffer.from(await (await fetch(BASE + '/c/covers/print/founder.png')).arrayBuffer());
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2022, 1276]);
  console.log('founder api ok');

  // ---- his order form, signed in: filled in as Etchwell's founder, free, Founder cover picked
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.8.2.1' } });
  await ctx.addCookies([{ name: 'ew_s', value: me.cookie.split('=')[1], url: BASE }]);
  const p = await ctx.newPage(); watch(p);
  await p.goto(BASE + '/build/'); await p.click('[data-type="b"]');
  await p.waitForFunction(() => document.getElementById('f-title') && document.getElementById('f-title').value === 'Founder');
  assert.deepStrictEqual(await p.evaluate(() => ['name', 'title', 'company', 'phone', 'email', 'web'].map(k => document.getElementById('f-' + k).value)), ['Hunter Welchel', 'Founder', 'Etchwell', '386 631 4592', 'hunter@example.com', 'etchwelltap.com']);
  for (let i = 0; i < 3 && !(await p.$('#f-cname')); i++) await p.click('#next');
  await p.waitForSelector('.covers');
  assert.match(await p.innerText('#panel'), /The Card · free/); assert.match(await p.innerText('#panel'), /This one's yours, so it's free/);
  assert.deepStrictEqual(await p.$$eval('.cov b', b => b.map(x => x.textContent)), ['Founder Yours', 'Onyx', 'Ivory', 'Slate', 'Sunset']);
  assert.strictEqual(await p.getAttribute('[data-cover="founder"]', 'aria-pressed'), 'true');
  await p.click('#next'); await p.waitForSelector('.done .ref');
  q = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.deepStrictEqual([q.cover, q.free, q.price], ['founder', true, 0]);
  // Kim's form has no Founder cover
  const kctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.8.2.2' } });
  await kctx.addCookies([{ name: 'ew_s', value: kim.cookie.split('=')[1], url: BASE }]);
  const k = await kctx.newPage(); watch(k);
  await k.goto(BASE + '/build/?type=b&item=card');
  for (let i = 0; i < 3 && !(await k.$('#f-cname')); i++) { await k.fill('#f-name', 'Kim Park', { timeout: 500 }).catch(() => { }); await k.click('#next'); }
  await k.waitForSelector('.covers'); assert.ok(!(await k.$('[data-cover="founder"]'))); assert.match(await k.innerText("#panel"), /The Card · \$25/);

  // ---- the dev side shows it's him
  const d = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); watch(d);
  await d.goto(BASE + '/dev/'); await d.evaluate(x => localStorage.setItem('ew.key', x), owner); await d.goto(BASE + '/dev/');
  await d.click('[data-view="customers"]'); await d.waitForSelector('[data-open="cust:' + meId + '"] .chip:has-text("You")');
  await d.click('[data-open="cust:' + meId + '"]'); await d.waitForSelector('text=This is your own account.');
  await d.click('[data-open="req:' + q.id + '"]'); await d.waitForSelector('text=Your own card.');
  await browser.close();
  assert.deepStrictEqual(errors, [], 'no page errors');
  console.log('founder pages ok');
})().catch(e => { console.error(e); process.exit(1); });
