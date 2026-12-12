// Printed card covers: every card-shaped order gets one (a default per type, or the customer's pick), and the dev
// side's Covers page takes it from print file to ordered to put on. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
async function call(method, path, body, key, ip) {
  const h = { 'content-type': 'application/json' }; if (key) h.authorization = 'Bearer ' + key; if (ip) h['cf-connecting-ip'] = ip;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
let n = 0;
const order = (o) => call('POST', '/api/requests', Object.assign({ name: 'Test', contact: { name: 'Ann Lee', phone: '386 555 0100' } }, o), null, '10.5.0.' + (++n));

(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;

  // ---- which orders get a cover, and which one
  const cases = [
    [{ type: 'b', payload: '~b~Ann~', item: 'card' }, 'onyx', 1],
    [{ type: 's', payload: '~s~Ann~', item: 'card', cover: 'slate' }, 'slate', 1],
    [{ type: 'r', payload: '~r~Cafe~', item: 'counterset', qty: 2 }, 'counter', 10],
    [{ type: 'r', payload: '~r~Cafe~', item: 'card', cover: 'onyx' }, 'counter', 1],     // a business cover isn't a shop cover: the default instead
    [{ type: 'm', payload: '~m~Ann~', item: 'lifeline', cover: 'hivis' }, 'hivis', 1],
    [{ type: 'u', payload: '~u~Jake~card~rick~', item: 'fun' }, 'holo', 1],
    [{ type: 'u', payload: '~u~Jake~fob~rick~', item: 'fun', cover: 'holo' }, '', 0],    // a fun fob isn't a card
    [{ type: 'b', payload: '~b~Ann~', item: 'bizfob', cover: 'onyx' }, '', 0],
    [{ type: 'm', payload: '~m~Ann~', item: 'bracelet' }, '', 0]
  ];
  for (const [o] of cases) assert.strictEqual((await order(o)).status, 201);
  let reqs = (await call('GET', '/api/requests', null, owner)).data.requests.slice().reverse();
  cases.forEach(([o, cover, covers], i) => {
    assert.strictEqual(reqs[i].cover, cover, o.type + ' ' + o.item + ' cover'); assert.strictEqual(reqs[i].covers, covers, o.type + ' ' + o.item + ' count');
    if (cover) { assert.ok(reqs[i].coverName.length > 1); assert.strictEqual(reqs[i].coverStatus, ''); }
  });
  const [biz, social, shop] = reqs;

  // ---- ordering a batch shares the cost by how many covers each needed; then arrived, put on
  assert.strictEqual((await call('POST', '/api/covers/ordered', { ids: [biz.id, shop.id], total: 'x' }, owner)).status, 400);
  assert.strictEqual((await call('POST', '/api/covers/ordered', { ids: [reqs[6].id], total: 800 }, owner)).status, 404, 'no cover on a fob');
  let r = await call('POST', '/api/covers/ordered', { ids: [biz.id, shop.id], total: 2200 }, dana);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.data.requests.map(x => [x.coverStatus, x.coverCost]), [['ordered', 200], ['ordered', 2000]], '1 cover and 10 covers share $22');
  r = await call('POST', '/api/requests/' + biz.id + '/cover', { status: 'arrived' }, owner); assert.deepStrictEqual([r.data.request.coverStatus, r.data.request.coverCost], ['arrived', 200]);
  r = await call('POST', '/api/requests/' + biz.id + '/cover', { status: 'on' }, owner); assert.strictEqual(r.data.request.coverStatus, 'on');
  assert.strictEqual((await call('POST', '/api/requests/' + biz.id + '/cover', { status: 'lost' }, owner)).status, 400);
  // a cover can be swapped within its set before it's ordered, never for another type's cover
  assert.strictEqual((await call('POST', '/api/requests/' + social.id + '/cover', { status: '', cover: 'alert' }, owner)).status, 400);
  r = await call('POST', '/api/requests/' + social.id + '/cover', { status: '', cover: 'aurora' }, owner); assert.strictEqual(r.data.request.cover, 'aurora');
  const log = (await call('GET', '/api/activity', null, owner)).data.activity.map(a => a.text).join('\n');
  assert.match(log, /Ordered 11 stickers for \$22/); assert.match(log, /Put the sticker on for R-0001/); assert.match(log, /Changed the sticker for R-0002 to Aurora/);
  // the sticker shop link: Vinyl Disorder until the owner sets another; only web links
  let st = (await call('GET', '/api/settings', null, owner)).data;
  assert.strictEqual(st.coverSite, 'https://vinyldisorder.com/products/custom-credit-card-covers');
  const save = Object.assign({}, st, { products: st.products.map(p => ({ id: p.id, name: p.name, price: p.price })) });
  assert.strictEqual((await call('PUT', '/api/settings', Object.assign({}, save, { coverSite: 'javascript:alert(1)' }), owner)).status, 400);
  assert.strictEqual((await call('PUT', '/api/settings', Object.assign({}, save, { coverSite: 'vinyldisorder.com/pages/card-covers' }), owner)).status, 200);
  assert.strictEqual((await call('GET', '/api/settings', null, dana)).data.coverSite, 'https://vinyldisorder.com/pages/card-covers');
  // every print file is there, at card size and 600 dpi
  for (const id of ['onyx', 'ivory', 'slate', 'aurora', 'counter', 'cafe', 'neonsign', 'alert', 'hivis', 'discreet', 'holo', 'donttap', 'synth']) {
    const png = Buffer.from(await (await fetch(BASE + '/c/covers/print/' + id + '.png')).arrayBuffer());
    assert.strictEqual(png.toString('ascii', 1, 4), 'PNG', id); assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2022, 1276], id + ' size');
    assert.strictEqual((await fetch(BASE + '/c/covers/' + id + '.webp')).status, 200, id + ' preview');
  }
  console.log('covers api ok');

  // ---- the order form: a cover picker for cards, none for fobs
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.6.0.1' } });
  const p = await ctx.newPage(); watch(p);
  await p.goto(BASE + '/build/?type=m&item=lifeline');
  for (let i = 0; i < 3 && !(await p.$('#f-cname')); i++) { await p.fill('#f-name', 'Ann Lee', { timeout: 500 }).catch(() => { }); await p.fill('#f-c1n', 'Sam', { timeout: 300 }).catch(() => { }); await p.fill('#f-c1p', '386 555 0101', { timeout: 300 }).catch(() => { }); await p.click('#next'); }
  await p.waitForSelector('.covers');
  assert.deepStrictEqual(await p.$$eval('.cov b', b => b.map(x => x.textContent)), ['Alert red Ours', 'High-vis', 'Discreet']);
  assert.strictEqual(await p.getAttribute('[data-cover="alert"]', 'aria-pressed'), 'true', 'the default is picked');
  await p.click('[data-cover="discreet"]'); assert.strictEqual(await p.getAttribute('[data-cover="discreet"]', 'aria-pressed'), 'true');
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('.cov img')].every(i => i.complete && i.naturalWidth === 480)), 'previews load');
  // switching to the bracelet takes the covers away
  await p.click('[data-item="bracelet"]'); assert.ok(!(await p.$('.covers')));
  await p.click('[data-item="lifeline"]'); await p.waitForSelector('.covers');
  await p.fill('#f-cname', 'Ann Lee'); await p.fill('#f-cphone', '386 555 0100'); await p.click('#next');
  await p.waitForSelector('.done .ref');
  const sent = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  assert.deepStrictEqual([sent.item, sent.cover], ['lifeline', 'discreet']);

  // ---- the dev side: Covers, the checklist, download, a batch ordered, then one put on from its request
  const dev = await (await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true })).newPage(); watch(dev);
  await dev.goto(BASE + '/dev/'); await dev.evaluate(k => localStorage.setItem('ew.key', k), owner); await dev.goto(BASE + '/dev/');
  await dev.click('[data-view="covers"]');
  await dev.waitForSelector('text=On the sticker shop, pick:');
  assert.strictEqual(await dev.getAttribute('a:has-text("Open the sticker shop")', 'href'), 'https://vinyldisorder.com/pages/card-covers');
  const todo = await dev.$$eval('.cpick', x => x.length);
  assert.strictEqual(todo, 5, 'social, shop card, lifeline, fun card and the one just sent; the counter set is already ordered and the business one is on');
  const [dl] = await Promise.all([dev.waitForEvent('download'), dev.click('.crow a[download] >> nth=0')]);
  assert.match(dl.suggestedFilename(), /^Etchwell sticker .+ R-\d{4}\.png$/);
  await dev.click('.cpick >> nth=3'); await dev.click('.cpick >> nth=4');
  await dev.click('[data-form="coverbatch"] [type=submit]'); await dev.waitForSelector('#cb-err:not([hidden])');
  await dev.fill('#cb-total', '8.50'); await dev.click('[data-form="coverbatch"] [type=submit]');
  await dev.waitForFunction(() => document.querySelectorAll('.cpick').length === 3);
  assert.match(await dev.innerText('#main'), /ORDERED, ON THE WAY/);
  await dev.click('[data-open="req:' + sent.id + '"]');
  await dev.waitForSelector('text=Download print file');
  await dev.click('[data-coverstep="ordered"]'); await dev.fill('#cc-cost', '3'); await dev.click('[data-form="covercost"] [type=submit]');
  await dev.waitForSelector('[data-coverstep="arrived"]'); await dev.click('[data-coverstep="arrived"]');
  await dev.waitForSelector('[data-coverstep="on"]'); await dev.click('[data-coverstep="on"]');
  await dev.waitForFunction(() => /Put on · cost \$3/.test(document.body.innerText));
  // swapping a cover before it's ordered
  const fun = (await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.cover === 'holo');
  await dev.click('[data-view="covers"]'); await dev.click('[data-open="req:' + fun.id + '"]');
  await dev.selectOption('#cv-swap', 'donttap');
  await dev.waitForFunction(() => /Do not tap/.test(document.body.innerText));
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.id === fun.id).cover, 'donttap');

  await browser.close();
  assert.deepStrictEqual(errors, [], 'no page errors');
  console.log('covers pages ok');
})().catch(e => { console.error(e); process.exit(1); });
