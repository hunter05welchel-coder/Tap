// Sticker looks: each card type's printed stickers shown as real cards on the products page, the homepage and the
// start of Build your card. Tapping one shows it up close, and from there it carries into the order. Run against
// `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await (await fetch(BASE + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Hunter' }) })).json()).key;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.7.0.1' } });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const names = () => p.$$eval('.stk .stk-c b', b => b.map(x => x.textContent.replace(/ · ours$/, '')));
  const viewerOn = () => p.waitForFunction(() => document.querySelector('.stk-v.on'));
  const viewerOff = () => p.waitForFunction(() => !document.querySelector('.stk-v.on'));

  // ---- products page: the sheet for each card-shaped product shows its set; nothing for a pet tag
  await p.goto(BASE + '/shop/');
  const sets = { card: ['Onyx', 'Ivory', 'Slate', 'Sunset'], counterset: ['Counter', 'Café', 'Neon sign'], lifeline: ['Alert red', 'High-vis', 'Discreet'], fun: ['Holographic', 'Do not tap', 'Synthwave'] };
  for (const [id, want] of Object.entries(sets)) {
    await p.click('[data-open="' + id + '"]'); await p.waitForSelector('#sheet.on .stk .stk-c');
    assert.deepStrictEqual(await names(), want, id);
    assert.ok(!(await names()).includes('Founder'), 'the Founder sticker is ours alone');
    assert.match(await p.innerText('#sheet .stkbox'), /Sticker looks/);
    await p.click('#sheet [data-close]'); await p.waitForFunction(() => !document.querySelector('#sheet.on'));
  }
  await p.click('[data-open="pettag"]'); await p.waitForSelector('#sheet.on'); assert.strictEqual(await p.locator('#sheet .stk').count(), 0, 'no sticker on a pet tag');
  await p.click('#sheet [data-close]');
  // up close: next, Escape closes only the sticker, then build with it
  await p.click('[data-open="lifeline"]'); await p.waitForSelector('#sheet.on .stk-c');
  await p.click('#sheet [data-stk="alert"]'); await viewerOn();
  assert.match(await p.innerText('.stk-v'), /1 of 3[\s\S]*Alert red[\s\S]*Build a Lifeline with Alert red/);
  await p.click('.stk-v [data-stk-step="1"]'); assert.match(await p.innerText('.stk-v .stk-name'), /High-vis/);
  await p.keyboard.press('Escape'); await viewerOff(); assert.ok(await p.$('#sheet.on'), 'the product sheet stays open');
  await p.click('#sheet [data-stk="discreet"]'); await viewerOn();
  await Promise.all([p.waitForURL(/\/build\/\?type=m&item=lifeline&cover=discreet/), p.click('.stk-v .stk-go')]);
  await p.waitForFunction(() => /Lifeline|Emergency/.test(document.querySelector('#panel h2').textContent));
  assert.strictEqual(await p.getAttribute('#panel .stk [data-stk="discreet"]', 'aria-pressed'), 'true', 'already picked at the start');
  console.log('products page ok');

  // ---- Build your card: the row is at the start; picking there carries to the order step and into the request
  await p.click('#panel [data-stk="hivis"]'); await viewerOn();
  await p.click('.stk-v [data-stk-choose="hivis"]'); await viewerOff();
  assert.strictEqual(await p.getAttribute('#panel .stk [data-stk="hivis"]', 'aria-pressed'), 'true');
  await p.click('#panel [data-stk="hivis"]'); await viewerOn(); assert.match(await p.innerText('.stk-v .stk-acts'), /This is your sticker/); await p.keyboard.press('Escape'); await viewerOff();
  await p.fill('#f-name', 'Ann Lee'); await p.fill('#f-allergies', 'Penicillin');
  while (!(await p.locator('[data-cover]').count())) { await p.click('#next'); await p.waitForTimeout(150); if (await p.locator('.err').count()) throw new Error(await p.innerText('.err')); }
  assert.strictEqual(await p.getAttribute('[data-cover="hivis"]', 'aria-pressed'), 'true', 'the order step has their pick');
  await p.fill('#f-cname', 'Ann Lee'); await p.fill('#f-cphone', '555 010 7000'); await p.click('#next');
  await p.waitForFunction(() => /Request sent/.test(document.getElementById('panel').innerText));
  const reqs = (await (await fetch(BASE + '/api/requests', { headers: { authorization: 'Bearer ' + owner } })).json()).requests;
  assert.strictEqual(reqs.find(r => r.name === 'Ann Lee').cover, 'hivis', 'the request has the sticker they picked');
  // a business fob has no sticker, so the row isn't there
  await p.goto(BASE + '/build/?type=b&item=bizfob'); await p.waitForSelector('#f-name');
  assert.strictEqual(await p.locator('#panel .stk').count(), 0, 'no sticker row for a fob');
  // a fun tag shows the row only when it goes on a card
  await p.goto(BASE + '/build/?type=u&item=fun&cover=donttap&on=card'); await p.waitForSelector('#panel .stk');
  assert.strictEqual(await p.getAttribute('#panel [data-stk="donttap"]', 'aria-pressed'), 'true');
  console.log('build your card ok');

  // ---- homepage: one tab per card type
  await p.goto(BASE + '/'); await p.locator('.stkhome').scrollIntoViewIfNeeded(); await p.waitForSelector('.stkhome .stk-c');
  assert.deepStrictEqual(await p.$$eval('.stkhome .stk-tab', t => t.map(x => x.textContent)), ['The Card', 'Counter Set', 'Lifeline', 'Fun card']);
  assert.deepStrictEqual(await names(), sets.card);
  await p.click('.stkhome [data-stk-tab="shop"]'); assert.deepStrictEqual(await names(), sets.counterset);
  assert.match(await p.innerText('.stkhome [data-stk-note]'), /Counter Set/);
  await p.click('.stkhome [data-stk-tab="card"]'); await p.click('.stkhome [data-stk="ivory"]'); await viewerOn();
  assert.match(await p.innerText('.stk-v .stk-acts'), /Build a business card with Ivory[\s\S]*Build a social card with Ivory/);
  await p.click('.stk-v [data-stk-close].stk-x'); await viewerOff();
  await p.click('.stkhome [data-stk="sunset"]'); await viewerOn();
  await Promise.all([p.waitForURL(/type=s&item=card&cover=sunset/), p.click('.stk-v .stk-go:nth-child(2)')]);
  await p.waitForSelector('#panel .stk'); assert.strictEqual(await p.getAttribute('#panel [data-stk="sunset"]', 'aria-pressed'), 'true');
  assert.match(await p.innerText('#panel h2'), /Social card/);
  console.log('homepage ok');
  assert.deepStrictEqual(errors, []);
  console.log('stickers ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
