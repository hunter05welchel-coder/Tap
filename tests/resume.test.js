// Leaving the page to check something in another app (a username, an email) and coming back: if the phone reloads the
// page, everything typed is still there, on the same step, at the same spot. Building a card, a new stock tag's
// setup, and making the account a stock tag asks for first.
// Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const { call } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.90.0.1' } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
  // switching apps: the page is hidden, then the phone throws it away and loads it again on the way back
  const away = async () => { await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await p.reload(); };
  const stepTo = async ready => { for (let i = 0; i < 12; i++) { if (await ready()) return; await p.click('#next'); await p.waitForTimeout(200); } throw new Error('Stuck on: ' + (await p.innerText('#panel')).slice(0, 400)); };

  // ---- building a card: the details step
  await p.goto(BASE + '/build/?type=s&item=card');
  await p.fill('#f-name', 'Mia Chen'); await p.fill('[data-lv="0"]', 'mia');
  await away();
  await p.waitForSelector('#f-name');
  assert.deepStrictEqual([await p.inputValue('#f-name'), await p.inputValue('[data-lv="0"]')], ['Mia Chen', 'mia'], 'what they typed is back');
  // the look step: what they picked, and where they were on the page
  await p.click('#next'); await p.waitForFunction(() => /Style your page/.test(document.getElementById('panel').innerText));
  await p.click('[data-tab="theme"]').catch(() => { });
  const pick = p.locator('[data-tab="packs"]'); await pick.click().catch(() => { });
  const pack = p.locator('#panel .grid2 button').first(); if (await pack.count()) await pack.click();
  const fx = await p.evaluate(() => JSON.parse(localStorage.getItem('ew.build')).data.s.fx || '');
  await p.evaluate(() => window.scrollTo(0, 700)); await p.waitForTimeout(100);
  const y = await p.evaluate(() => window.scrollY); assert.ok(y > 200, 'scrolled down to test the spot');
  await away();
  await p.waitForFunction(() => /Style your page/.test(document.getElementById('panel').innerText));
  await p.waitForTimeout(300);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('ew.build')).data.s.fx || ''), fx, 'the look they picked');
  assert.ok(Math.abs((await p.evaluate(() => window.scrollY)) - y) < 60, 'back at the same spot: ' + (await p.evaluate(() => window.scrollY)) + ' vs ' + y);
  // the last step: their contact details
  await stepTo(async () => (await p.locator('#f-cname').count()) > 0);
  await p.fill('#f-cname', 'Mia Chen'); await p.fill('#f-cemail', 'mia@example.com');
  await away();
  await p.waitForSelector('#f-cname');
  assert.deepStrictEqual([await p.inputValue('#f-cname'), await p.inputValue('#f-cemail')], ['Mia Chen', 'mia@example.com']);
  console.log('building a card ok');

  // ---- a stock tag's first tap: making the account
  const tag = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock; await call('POST', '/api/stock/' + tag.code + '/written', {}, owner);
  await call('POST', '/api/stock/' + tag.code + '/sell', { method: 'cash' }, owner);
  await p.goto(BASE + '/account/#setup=' + tag.code); await p.waitForSelector('#s-name');
  await p.fill('#s-name', 'Sam Lee'); await p.fill('#s-email', 'sam@example.com'); await p.fill('#s-pass', 'sam-lee-2026');
  await away();
  await p.waitForSelector('#s-name');
  assert.deepStrictEqual([await p.inputValue('#s-name'), await p.inputValue('#s-email'), await p.inputValue('#s-pass')], ['Sam Lee', 'sam@example.com', ''], 'name and email back, never the password');
  assert.match(await p.innerText('h1'), /Set up your new tag/);
  await p.fill('#s-pass', 'sam-lee-2026'); await Promise.all([p.waitForURL(/\/build\/\?own=/), p.click('#f-signup [type=submit]')]);
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('ew.form')), null, 'forgotten once they\'re in');
  // setting the tag up
  await p.waitForSelector('#f-title'); await p.fill('#f-title', 'Barber'); await p.fill('#f-phone', '555 010 7000');
  await away();
  await p.waitForSelector('#f-title');
  assert.deepStrictEqual([await p.inputValue('#f-name'), await p.inputValue('#f-title'), await p.inputValue('#f-phone')], ['Sam Lee', 'Barber', '555 010 7000']);
  await stepTo(async () => (await p.textContent('#next')) === 'Save and go live');
  await away();
  await p.waitForFunction(() => /Ready to go live/.test(document.getElementById('panel').innerText));
  await p.click('#next'); await p.waitForFunction(() => /Your tag is live/.test(document.getElementById('panel').innerText));
  assert.ok(/Barber/.test((await call('GET', '/api/card/' + tag.code)).data.payload));
  console.log('stock tag setup ok');
  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('resume ok');
})().catch(e => { console.error(e); process.exit(1); });
