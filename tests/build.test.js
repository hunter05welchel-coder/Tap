// The website's Build your card page (/build/), run against `wrangler dev` with an empty database.
const { chromium } = require('playwright'); const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await (await fetch(BASE + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Hunter"}' })).json()).key;
  const reqs = async () => (await (await fetch(BASE + '/api/requests', { headers: { authorization: 'Bearer ' + owner } })).json()).requests;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 375, height: 780 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const panel = () => p.locator('#panel').innerText();
  const frameSees = async t => { for (let i = 0; i < 40; i++) { const txt = await p.frameLocator('#pv').locator('#app').innerText().catch(() => ''); if (txt.toLowerCase().includes(t.toLowerCase())) return; await p.waitForTimeout(150); } throw new Error('preview never showed ' + t); };
  const noOverflow = async label => assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'wider than the screen: ' + label);
  await p.goto(BASE + '/build/'); await p.evaluate(() => localStorage.clear()); await p.reload();
  // step 1: nine things to choose from, in three groups
  assert.strictEqual(await p.locator('.tile').count(), 9); assert.match(await panel(), /Cards[\s\S]*Fobs, bands and keychains[\s\S]*Just for fun/); await noOverflow('choose');
  await p.click('.tile[data-type="b"]');
  // step 2: optional questions say so; the name is required
  const labels = await p.locator('#panel label').allInnerTexts();
  assert.ok(labels.some(l => /^Full name$/.test(l.trim())), 'name is not marked optional');
  for (const l of ['Job title', 'Company', 'Phone', 'Email', 'Website', 'A short line about you', 'Socials']) assert.ok(labels.some(x => x.startsWith(l) && /\(optional\)/.test(x)), l + ' says optional');
  await p.click('#next'); assert.match(await panel(), /Enter your name\./);
  await p.fill('#f-name', 'Zoe Park'); await p.fill('#f-title', 'Florist'); await p.fill('#f-email', 'zoe@'); await p.click('#next'); assert.match(await panel(), /email doesn't look right/);
  await p.fill('#f-email', 'zoe@petals.com');
  await p.fill('[data-lv="0"]', '@zoe.petals'); await p.click('#addlink'); await p.selectOption('[data-li="1"]', 'w'); await p.fill('[data-lv="1"]', 'https://petals.com');
  // their photo goes up with the order, straight from their phone
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-up="img"]')]);
  await chooser.setFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await p.waitForSelector('[data-upbox="img"] img.upimg'); await noOverflow('details');
  await frameSees('Zoe Park'); await frameSees('Florist');
  // step 3: the look picker restyles the live preview
  await p.click('#next'); assert.match(await panel(), /Style your page/); await p.click('[data-tab="theme"]');
  await p.click('[data-fam="4"]'); await p.click('[data-col="2"]');
  assert.match(await panel(), /Cozy, honey/);
  await p.waitForFunction(() => document.getElementById('pv').contentDocument.documentElement.getAttribute('data-f') === 'cozy');
  for (const h of await p.locator('.col, .fam').evaluateAll(xs => xs.map(x => x.getBoundingClientRect().height))) assert.ok(h >= 44, 'tap target ' + h);
  await noOverflow('look');
  // step 4: who to reach; the hidden robot trap is not shown
  await p.click('#next'); assert.match(await panel(), /Where can we reach you/); assert.match(await panel(), /page is public/); assert.match(await panel(), /pay once we've confirmed it/);
  assert.ok((await p.locator('#f-website').boundingBox()).x < -1000, 'the robot trap sits off-screen');
  await p.click('#next'); assert.match(await panel(), /Add your name/);
  await p.fill('#f-cname', 'Zoe'); await p.click('#next'); assert.match(await panel(), /phone number or email/);
  await p.fill('#f-cphone', '386 555 0123'); await p.fill('#f-cnote', 'Two please');
  // losing signal while sending keeps every answer
  await p.route('**/api/requests', r => r.abort());
  await p.click('#next'); await p.waitForFunction(() => /check your signal/.test(document.getElementById('panel').innerText));
  await p.unrouteAll({ behavior: 'wait' }); await p.reload();
  assert.strictEqual(await p.inputValue('#f-cname'), 'Zoe'); assert.strictEqual(await p.inputValue('#f-cphone'), '386 555 0123');
  await p.click('#next'); await p.waitForFunction(() => /Request sent/.test(document.getElementById('panel').innerText));
  const ref = (await p.locator('.ref').innerText()).trim(); assert.match(ref, /^R-\d{4}$/);
  let r = (await reqs()).find(x => x.ref === ref);
  assert.deepStrictEqual([r.type, r.name, r.contact.name, r.contact.phone, r.note, r.wantsPhoto], ['b', 'Zoe Park', 'Zoe', '386 555 0123', 'Two please', false]);
  const photoUrl = decodeURIComponent(r.payload.split('~')[12].replace(/_/g, '%20'));
  assert.ok(/\/p\/[A-Z0-9]{12}$/.test(photoUrl), 'their photo came with the order: ' + r.payload);
  assert.strictEqual((await fetch(photoUrl)).status, 200);
  assert.strictEqual(r.payload.replace(/~[^~]*\/p\/[A-Z0-9]{12}~/, '~~'), 'Zoe_Park~Florist~~~zoe@petals.com~~~~~~c2~~~ig:zoe.petals%7Cw:petals.com');
  // after sending, the form is clear for the next person
  await p.click('#again'); assert.strictEqual(await p.locator('.tile').count(), 9);
  // emergency cards skip the look step
  await p.click('.tile[data-type="m"]'); assert.strictEqual(await p.locator('#steps li:visible').count(), 3);
  await p.fill('#f-name', 'Sam Lee'); await p.click('#next'); assert.match(await panel(), /at least one detail/);
  await p.fill('#f-allergies', 'Peanuts'); await p.click('#next'); assert.match(await panel(), /Where can we reach you/);
  await frameSees('Peanuts');
  // a product's Build yours button opens its form; the sample card's look comes along
  await p.goto(BASE + '/build/?type=p&look=b3'); assert.match(await panel(), /Pet tag/); assert.match(await panel(), /Pet's name/);
  await p.fill('#f-name', 'Biscuit'); await p.click('#next'); assert.match(await panel(), /phone number for whoever finds/);
  await p.fill('#f-phone', '386 555 0100'); await p.click('#next'); assert.match(await panel(), /Bold, mint/);
  // every kind sends; the server takes them all
  const fill = { s: { name: 'DJ Kay', links: [['ig', 'djkay']] }, r: { name: 'Rosa Cafe', review: 'g.page/rosa' }, f: { name: 'My keys', phone: '3865550111' }, t: { name: 'Marco', links: [['ca', '$marco']] }, g: { name: 'Mum', msg: 'Love you' } };
  for (const [t, d] of Object.entries(fill)) assert.strictEqual(await p.evaluate(([t, d]) => EtchwellKinds.check(t, d), [t, d]), '', t + ' passes');

  // ---- a fun tag: pick what it goes on and what a tap does; presets show only once Hunter has set them
  await p.goto(BASE + '/build/'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('.tile[data-type="u"]'); await p.waitForSelector('[data-pick="mode"]');
  let modes = await p.locator('[data-pick="mode"]').allInnerTexts();
  assert.deepStrictEqual(modes.map(x => x.trim()), ['Opens your link', 'Rickroll', 'Surprise message'], 'random prank hidden until it has links');
  assert.deepStrictEqual((await p.locator('[data-pick="on"]').allInnerTexts()).map(x => x.trim()), ['Fob', 'Bracelet', 'Sticker', 'Card']);
  await p.click('#next'); assert.match(await panel(), /Pick what it goes on/);
  await p.click('[data-pick="on"][data-v="band"]'); await p.click('#next'); assert.match(await panel(), /Pick what a tap does/);
  await p.click('[data-pick="mode"][data-v="link"]'); assert.strictEqual(await p.locator('[data-pick="on"][data-v="band"]').getAttribute('aria-pressed'), 'true');
  assert.match(await panel(), /Linking your own video or song\?[\s\S]*taken down or made private[\s\S]*The first change in 30 days is free, after that it.s \$5/);
  assert.strictEqual(await p.locator('#f-msg').count(), 0, 'message box only for a surprise message');
  await p.fill('#f-name', 'Gym playlist'); await p.click('#next'); assert.match(await panel(), /Paste the link you want it to open/);
  await p.fill('#f-link', 'my playlist'); await p.click('#next'); assert.match(await panel(), /doesn't look right/);
  await p.fill('#f-link', 'https://open.spotify.com/playlist/37i9dQ?si=abc'); await frameSees('A tap opens this link straight away');
  assert.match(await p.frameLocator('#pv').locator('a.save').getAttribute('href'), /^https:\/\/open\.spotify\.com\/playlist\/37i9dQ\?si=abc$/);
  await p.click('#next'); assert.match(await panel(), /Where can we reach you/, 'no look step for a link');
  await p.click('#back'); await p.click('[data-pick="mode"][data-v="rick"]'); assert.match(await panel(), /nothing gives it away until it plays/); assert.strictEqual(await p.locator('#f-link').count(), 0);
  await frameSees('A tap opens a Rickroll');
  // a surprise message gets a look, and the preview shows the real page
  await p.click('[data-pick="mode"][data-v="msg"]'); await p.click('#next'); assert.match(await panel(), /Write your message/);
  await p.fill('#f-msg', "You've been tapped!"); await p.fill('#f-from', 'Sam'); await frameSees("You've been tapped!"); await frameSees('From Sam');
  await p.click('#next'); assert.match(await panel(), /Style your page/); await p.click('[data-tab="theme"]'); await p.click('[data-fam="5"]'); await p.click('#next');
  await p.fill('#f-cname', 'Lee'); await p.fill('#f-cphone', '386 555 0177'); await p.click('#next'); await p.waitForSelector('.ref');
  const funReq = (await reqs()).find(r => r.type === 'u'); assert.ok(funReq && funReq.name === 'Gym playlist');
  assert.deepStrictEqual(await p.evaluate(pl => EtchwellKinds.answers('u', pl), funReq.payload), [['What it goes on', 'Bracelet'], ['What a tap does', 'Surprise message'], ['Name it', 'Gym playlist'], ['Your message', "You've been tapped!"], ['Signed', 'Sam']]);
  // once Hunter adds random prank links, that pick appears
  const st = await (await fetch(BASE + '/api/settings', { headers: { authorization: 'Bearer ' + owner } })).json(); st.fun.random = ['https://youtu.be/one'];
  await fetch(BASE + '/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + owner }, body: JSON.stringify(st) });
  await p.click('#again'); await p.reload(); await p.click('.tile[data-type="u"]'); await p.waitForSelector('[data-pick="mode"][data-v="random"]');
  await p.click('[data-pick="mode"][data-v="random"]'); assert.match(await panel(), /different classic prank video/); await noOverflow('fun tag');
  // the card page: a fun tag opened directly says what it does; the almost-ready notice
  await p.goto(BASE + '/c/?k=ABCDEFGHJK&wait=1'); assert.match(await p.locator('#app').innerText(), /This fun tag is almost ready/);

  // ---- every request says what is being ordered and how many; stickers and stands too
  await p.goto(BASE + '/build/?type=r&item=sticker'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=r&item=sticker');
  await p.waitForSelector('#f-name'); await p.fill('#f-name', 'Rosa Cafe'); await p.fill('#f-review', 'g.page/rosa'); await p.click('#next'); await p.click('#next');
  await p.waitForSelector('[data-item]');
  assert.deepStrictEqual((await p.locator('[data-item]').allInnerTexts()).map(x => x.trim()), ['The Counter Set (5 cards) · $75', 'The Card · $25', 'Tap sticker · $10', 'Counter stand · $20']);
  assert.strictEqual(await p.locator('[data-item="sticker"]').getAttribute('aria-pressed'), 'true', 'the product they tapped is chosen');
  await p.click('[data-qty="1"]'); await p.click('[data-qty="1"]'); assert.strictEqual(await p.inputValue('#f-qty'), '3');
  await p.click('[data-qty="-1"]'); await p.click('[data-qty="-1"]'); await p.click('[data-qty="-1"]'); assert.strictEqual(await p.inputValue('#f-qty'), '1', 'never below one');
  await p.fill('#f-qty', '3'); await p.click('[data-item="stand"]'); assert.strictEqual(await p.inputValue('#f-qty'), '3');
  await p.fill('#f-cname', 'Rosa'); await p.fill('#f-cphone', '386 555 0144'); await p.fill('#f-qty', '0'); await p.click('#next'); assert.match(await panel(), /how many, from 1 to 99/);
  await p.fill('#f-qty', '3'); await p.click('#next'); await p.waitForSelector('.ref');
  const standReq = (await reqs()).find(r => r.name === 'Rosa Cafe'); assert.deepStrictEqual([standReq.type, standReq.item, standReq.qty], ['r', 'stand', 3]);
  // a kind with one product just shows it
  await p.goto(BASE + '/build/?type=p&item=pettag'); await p.fill('#f-name', 'Rex'); await p.fill('#f-phone', '3865550100'); await p.click('#next'); await p.click('#next');
  await p.waitForFunction(() => /Pet tag · \$15 each/.test(document.getElementById('panel').innerText)); assert.strictEqual(await p.locator('[data-item]').count(), 0);
  // the sample card leads into the builder with the look it is showing
  await p.goto(BASE + '/s/'); await p.waitForSelector('.pick-cta');
  assert.strictEqual((await p.locator('.pick-cta').innerText()).trim(), 'Build your card with this look');
  await p.click('.pick-fam >> nth=5'); await p.click('.pick-col >> nth=2');
  assert.match(await p.locator('.pick-cta').getAttribute('href'), /\.\.\/build\/\?look=b2$/);
  await p.click('.pick-cta'); await p.waitForURL(/\/build\/\?look=b2$/); await p.evaluate(() => localStorage.removeItem('ew.build')); await p.reload();
  await p.click('.tile[data-type="s"]'); await p.fill('#f-name', 'Kay'); await p.fill('[data-lv="0"]', 'kay'); await p.click('#next'); assert.match(await panel(), /Bold, sunflower/);
  // the products page has Build buttons that open the right form
  await p.goto(BASE + '/shop/'); assert.strictEqual(await p.locator('.cta a[href="../build/"]').innerText(), 'Build your card');
  assert.strictEqual(await p.locator('.bar a.btn[href="../build/"]').count(), 1, 'Build yours stays at the top');
  const builds = await p.locator('a.order[href^="../build/"]').count(); assert.strictEqual(builds, 13, 'every product is ordered through the builder');
  assert.strictEqual(await p.locator('#fun a.order[href="../build/?type=u&item=fun"]').count(), 1); assert.strictEqual(await p.locator('a.order[href="../build/?type=r&item=sticker"]').count(), 1); assert.match(await p.locator('#fun').innerText(), /Fun tag[\s\S]*Rickroll[\s\S]*\$15/);
  // category chips show one group; tapping a product opens its story with its Build button
  await p.click('.cats a[data-cat="counter"]'); assert.ok(await p.locator('#counter').isVisible() && !(await p.locator('#cards').isVisible()), 'one group at a time');
  await p.click('.cats a[data-cat="all"]'); assert.ok(await p.locator('#cards').isVisible() && await p.locator('#counter').isVisible());
  await p.locator('.item[data-id="pettag"] .hit').click(); await p.waitForFunction(() => document.getElementById('sheet').classList.contains('on'));
  let sh = await p.locator('#sheet').innerText(); assert.ok(/Pet tag/.test(sh) && /\$15/.test(sh) && /calm them/.test(sh), 'product sheet\n' + sh);
  assert.strictEqual(await p.locator('#sheet a.btn[href="../build/?type=p&item=pettag"]').count(), 1);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  await p.locator('.item[data-id="sticker"] .hit').click(); await p.waitForFunction(() => document.getElementById('sheet').classList.contains('on'));
  await p.click('#scrim', { position: { x: 20, y: 20 } }); await p.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  assert.strictEqual(await p.locator('a[href^="sms:"]').count(), 0, 'nothing asks customers to text their details');
  assert.deepStrictEqual(errs, []);
  console.log('build ok'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
