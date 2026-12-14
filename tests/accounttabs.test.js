// The account page as an app: four tabs at the bottom (My tags, Saved, Orders, Settings), each tag with a still
// preview of its real page (never counted as a tap), its taps this week, Edit page, Share and Order another.
// Checked on a phone screen.
const assert = require('assert');
const { chromium } = require('playwright');
const { K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
async function call(method, path, { key, body, cookie, ip } = {}) {
  const headers = {}; if (key) headers.authorization = 'Bearer ' + key; if (cookie) headers.cookie = cookie; if (ip) headers['cf-connecting-ip'] = ip; if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const m = /ew_s=(es_[A-Z0-9]{32})/.exec(r.headers.get('set-cookie') || ''); let data = null; try { data = await r.json(); } catch (e) { }
  return { status: r.status, data, cookie: m ? 'ew_s=' + m[1] : '' };
}
(async () => {
  const owner = (await call('POST', '/api/setup', { body: { name: 'Hunter' } })).data.key;
  const lee = (await call('POST', '/api/account/signup', { body: { name: 'Lee Ray', email: 'lee@example.com', password: 'lee-ray-2026' }, ip: '10.50.0.1' })).cookie;
  const contact = { name: 'Lee Ray', phone: '386 555 0101', email: 'lee@example.com' };
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.50.0.9' } });
  await ctx.addCookies([{ name: 'ew_s', value: lee.split('=')[1], url: BASE }]);
  const errs = [], p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));

  // ---- nothing made yet: the account opens on Orders, with a dot for the one to pay
  const r1 = await call('POST', '/api/requests', { cookie: lee, ip: '10.50.0.2', body: { type: 'p', name: 'Biscuit', item: 'pettag', payload: K.encode('p', { name: 'Biscuit', owner: 'Lee Ray', phone: '386 555 0101', theme: 'h3' }), contact } });
  await p.goto(BASE + '/account/'); await p.waitForSelector('h1#orders');
  assert.match(await p.innerText('#app'), new RegExp(r1.data.ref));
  assert.strictEqual(await p.textContent('.tabbar [data-view="orders"] .dot'), '1');
  assert.strictEqual(await p.getAttribute('.tabbar [data-view="orders"]', 'aria-current'), 'page');
  assert.strictEqual(await p.evaluate(() => location.hash), '#orders');
  console.log('first look: orders ok');

  // ---- the tag is made: it opens on My tags
  const reqs = (await call('GET', '/api/requests', { key: owner })).data.requests;
  const pay = reqs.find(x => x.ref === r1.data.ref);
  const pet = (await call('POST', '/api/cards', { key: owner, body: { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', owner: 'Lee Ray', phone: '386 555 0101', theme: 'h3' }) } })).data.card;
  await call('POST', '/api/requests/' + pay.id, { key: owner, body: { status: 'done', cardCode: pet.code } });
  for (let i = 0; i < 3; i++) await fetch(BASE + '/api/card/' + pet.code, { headers: { 'cf-connecting-ip': '10.51.0.' + i } });
  await p.goto(BASE + '/account/'); await p.waitForSelector('#tag-' + pet.code);
  assert.match(await p.textContent('h1'), /Hi, Lee/);
  const tag = '#tag-' + pet.code;
  assert.match(await p.innerText(tag), /Pet tag[\s\S]*Biscuit[\s\S]*3\s+taps this week[\s\S]*3 in all/);
  // the preview: their real page, still and shrunk, opening the page when tapped
  assert.strictEqual(await p.getAttribute(tag + ' .pv', 'href'), '/c/?k=' + pet.code);
  const src = await p.getAttribute(tag + ' .pv iframe', 'src');
  assert.ok(src.startsWith('/c/?pv=1&still=1#~p~Biscuit'), src);
  const frame = p.frames().find(f => f.url().includes('still=1'));
  await frame.waitForSelector('.callbig'); assert.match(await frame.innerText('.callbig'), /Call Lee/);
  await p.waitForTimeout(600);
  const taps = (await call('GET', '/api/account', { cookie: lee })).data.tags[0].taps.total;
  assert.strictEqual(taps, 3, 'looking at your own account never counts as a tap');
  // buttons: Edit page, Share, Order another (the same tag again), and the pet tag asks for alerts itself
  assert.strictEqual(await p.getAttribute(tag + ' a.btn.gold', 'href'), '/build/?own=' + pet.code);
  assert.strictEqual(await p.getAttribute(tag + ' a:text("Order another")', 'href'), '/build/?again=' + r1.data.ref);
  assert.strictEqual(await p.locator(tag + ' [data-share]').count(), 1);
  assert.strictEqual(await p.locator(tag + ' .alertask [data-act="pushon"]').count(), 1);
  assert.strictEqual(await p.locator('#alerts').count(), 0, 'the full alerts box lives in Settings');
  console.log('my tags ok');
  // Order another opens the builder filled in with the same tag
  await p.click(tag + ' a:text("Order another")'); await p.waitForFunction(() => /The same as your order R-/.test(document.body.innerText));
  await p.goto(BASE + '/account/'); await p.waitForSelector(tag);

  // ---- a tag added by hand with no order behind it: Order another starts a new one of the same kind
  const tip = (await call('POST', '/api/cards', { key: owner, body: { type: 't', name: 'Lee', payload: K.encode('t', { name: 'Lee', links: [['ca', '$leeray']] }) } })).data.card;
  const custId = (await call('GET', '/api/account/me', { cookie: lee })).data.me.id;
  assert.strictEqual((await call('POST', '/api/cards/' + tip.code + '/owner', { key: owner, body: { customer: custId } })).status, 200);
  await p.reload(); await p.waitForSelector('#tag-' + tip.code);
  assert.strictEqual(await p.getAttribute('#tag-' + tip.code + ' a:text("Order another")', 'href'), '/build/?type=t');

  // ---- the other tabs, and the address remembers which one
  await p.click('.tabbar [data-view="saved"]'); await p.waitForSelector('h1#saved');
  assert.match(await p.innerText('#app'), /Tap Save on someone's Etchwell card/);
  await p.click('.tabbar [data-view="settings"]'); await p.waitForSelector('h1#settings');
  const set = await p.innerText('#app');
  assert.match(set, /lee@example\.com[\s\S]*Check your email[\s\S]*Lost alerts[\s\S]*Plans and care[\s\S]*Your details/);
  assert.strictEqual(await p.textContent('.tabbar [data-view="settings"] .dot'), '1', 'an email still to confirm');
  await p.reload(); await p.waitForSelector('h1#settings');
  await p.goto(BASE + '/account/#messages'); await p.waitForSelector('h1#orders');
  await p.goto(BASE + '/account/#tag=' + pet.code); await p.waitForSelector(tag);
  assert.strictEqual(await p.evaluate(() => location.hash), '');
  // nothing hides behind the tab bar at the bottom
  await p.click('.tabbar [data-view="settings"]'); await p.waitForSelector('h1#settings');
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(200);
  const gap = await p.evaluate(() => document.querySelector('.tabbar').getBoundingClientRect().top - document.querySelector('[data-act="delete"]').getBoundingClientRect().bottom);
  assert.ok(gap > 10, 'Delete my account sits above the tab bar: ' + gap);
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'nothing wider than the phone');
  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('account tabs ok');
})().catch(e => { console.error(e); process.exit(1); });
