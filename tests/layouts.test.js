// Each kind of tag opens a page made for what it's for: lost and found (the call first), a shop's counter page
// (review first, then tiles), a tip jar (pick an amount, the app opens with it filled in) and a gift (wrapped until
// it's opened). Business and social cards keep the contact profile. Checked on a phone screen, from a link and from
// a real tag.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errs = [], p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
  const open = async payload => { await p.goto('about:blank'); await p.goto(BASE + '/c/#' + payload); await p.waitForSelector('#app > *', { state: 'attached' }); await p.waitForTimeout(300); };
  const order = () => p.evaluate(() => [...document.getElementById('app').children].map(x => x.className.split(' ')[0]));

  // ---- pet tag: one big call button first, above the pet
  await open(K.encode('p', { name: 'Rex', bio: 'Golden retriever', owner: 'Hunter Welchel', phone: '386 555 0100', phone2: '386 555 0101', notes: 'Microchipped' }));
  assert.deepStrictEqual((await order()).slice(0, 2), ['found', 'card'], 'the call comes before the pet');
  assert.strictEqual(await p.getAttribute('.callbig', 'href'), 'tel:3865550100');
  assert.match(await p.innerText('.callbig'), /Found me\? Please[\s\S]*Call Hunter[\s\S]*386 555 0100/i);
  assert.deepStrictEqual(await p.$$eval('.found-row a', a => a.map(x => x.textContent)), ['Text Hunter', 'Call the other number']);
  assert.match(await p.innerText('.rest'), /please call my family[\s\S]*Good to know[\s\S]*Microchipped/i);
  assert.strictEqual(await p.locator('text=Save contact').count(), 0, 'not a contact profile');
  // ---- if-found tag with only an email: the email is the big button
  await open(K.encode('f', { name: 'Gym bag', owner: 'Hunter', email: 'hunter@example.com', bio: 'Reward if returned' }));
  assert.match(await p.getAttribute('.callbig', 'href'), /^mailto:hunter@example\.com\?subject=Found/);
  assert.match(await p.innerText('.callbig'), /Email Hunter/);
  console.log('lost and found ok');

  // ---- shop card: review first, then tiles; Wi-Fi copies the password
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await open(K.encode('r', { name: 'Sunrise Coffee', bio: 'Small batch', review: 'https://g.page/r/x/review', menu: 'https://example.com/menu', web: 'sunrise.com', wifi: 'Sunrise Guest', wifipass: 'latte2026', phone: '386 555 0123', place: '100 Beach St, Daytona Beach', hours: 'Mon to Sat, 7am to 3pm', ig: 'sunrise', links: [] }));
  assert.deepStrictEqual(await p.evaluate(() => [...document.querySelector('.rest').children].slice(0, 2).map(x => x.className)), ['save foil reviewbig', 'ctiles'], 'the review is the first thing under the name');
  assert.strictEqual(await p.getAttribute('.reviewbig', 'href'), 'https://g.page/r/x/review');
  assert.deepStrictEqual(await p.$$eval('.ctile b', a => a.map(x => x.textContent)), ['Wi-Fi', 'Menu', 'Directions', 'Call', 'Website', 'Instagram']);
  await p.click('.ctile >> text=Wi-Fi');
  await p.waitForFunction(() => /Password copied: latte2026/.test(document.querySelector('.ctiles').innerText));
  assert.match(await p.innerText('.card'), /Mon to Sat, 7am to 3pm/);
  assert.strictEqual(await p.locator('.tiles').count(), 0, 'no second row of buttons');
  console.log('counter page ok');

  // ---- tip band: pick an amount, each app opens with it
  await open(K.encode('t', { name: 'Jess', bio: 'Bartender at The Anchor', links: [['ca', '$jessbar'], ['vm', 'jess-bar'], ['pp', 'jessbar'], ['w', 'https://ko-fi.com/jess']] }));
  const tips = () => p.$$eval('.tipapps a', a => a.map(x => [x.textContent, x.href]));
  assert.deepStrictEqual((await tips()).map(x => x[0]), ['Tip $5 with Cash App', 'Tip $5 with Venmo', 'Tip $5 with PayPal', 'Tip online'], 'starts at $5');
  await p.click('.amt >> text=$10');
  assert.deepStrictEqual((await tips()).map(x => x[1]), ['https://cash.app/$jessbar/10', 'https://venmo.com/u/jess-bar?txn=pay&note=Tip&amount=10', 'https://paypal.me/jessbar/10USD', 'https://ko-fi.com/jess']);
  await p.fill('input.amt', '7.50');
  assert.deepStrictEqual((await tips())[0], ['Tip $7.50 with Cash App', 'https://cash.app/$jessbar/7.50']);
  assert.strictEqual(await p.locator('.links a').count(), 0, 'the apps aren\'t listed twice');
  console.log('tip jar ok');

  // ---- gift keychain: wrapped until it's opened
  await open(K.encode('g', { name: 'Mum', from: 'Hunter', msg: 'Happy birthday, Mum.', link: 'https://youtu.be/dQw4w9WgXcQ', linklabel: 'Play our song' }));
  assert.match(await p.innerText('.giftwrap'), /A gift for[\s\S]*Mum[\s\S]*From Hunter[\s\S]*Open it/i);
  assert.strictEqual(await p.evaluate(() => getComputedStyle(document.getElementById('app')).visibility), 'hidden', 'nothing shows until it\'s opened');
  await p.click('.giftwrap'); await p.waitForTimeout(800);
  assert.strictEqual(await p.locator('.giftwrap').count(), 0);
  assert.strictEqual(await p.evaluate(() => getComputedStyle(document.getElementById('app')).visibility), 'visible');
  assert.match(await p.innerText('.rest'), /Happy birthday, Mum\.[\s\S]*Play our song/i);
  console.log('gift ok');

  // ---- a business card keeps its profile, with Save contact
  await open(K.encode('b', { name: 'Kim Park', title: 'Florist', phone: '386 555 0199', links: [] }));
  assert.strictEqual(await p.locator('text=Save contact').count(), 1);
  assert.strictEqual(await p.locator('.found, .ctiles, .tipapps, .giftwrap').count(), 0);

  // ---- from a real tag (the page loads it from the site), the pet tag looks the same
  const rex = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', owner: 'Hunter', phone: '386 555 0100' }) }, owner)).data.card;
  await p.goto(BASE + '/c/?k=' + rex.code); await p.waitForSelector('.callbig');
  assert.deepStrictEqual((await order()).slice(0, 2), ['found', 'card']);
  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('layouts ok');
})().catch(e => { console.error(e); process.exit(1); });
