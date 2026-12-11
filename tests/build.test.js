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
  await p.check('#wantsPhoto'); await noOverflow('details');
  await frameSees('Zoe Park'); await frameSees('Florist');
  // step 3: the look picker restyles the live preview
  await p.click('#next'); assert.match(await panel(), /Pick your look/);
  await p.click('[data-fam="4"]'); await p.click('[data-col="2"]');
  assert.match(await panel(), /Cozy, honey/);
  await p.waitForFunction(() => document.getElementById('pv').contentDocument.documentElement.getAttribute('data-f') === 'cozy');
  for (const h of await p.locator('.col, .fam').evaluateAll(xs => xs.map(x => x.getBoundingClientRect().height))) assert.ok(h >= 44, 'tap target ' + h);
  await noOverflow('look');
  // step 4: who to reach; the hidden robot trap is not shown
  await p.click('#next'); assert.match(await panel(), /Where should Hunter reach you/); assert.match(await panel(), /page is public/); assert.match(await panel(), /pay when you order/);
  assert.ok((await p.locator('#f-website').boundingBox()).x < -1000, 'the robot trap sits off-screen');
  await p.click('#next'); assert.match(await panel(), /Add your name/);
  await p.fill('#f-cname', 'Zoe'); await p.click('#next'); assert.match(await panel(), /phone number or email/);
  await p.fill('#f-cphone', '386 555 0123'); await p.fill('#f-cnote', 'Two please');
  // losing signal while sending keeps every answer
  await p.route('**/api/requests', r => r.abort());
  await p.click('#next'); await p.waitForFunction(() => /check your signal/.test(document.getElementById('panel').innerText));
  await p.unrouteAll({ behavior: 'wait' }); await p.reload();
  assert.strictEqual(await p.inputValue('#f-cname'), 'Zoe'); assert.strictEqual(await p.inputValue('#f-cphone'), '386 555 0123');
  await p.click('#next'); await p.waitForFunction(() => /Sent to Hunter/.test(document.getElementById('panel').innerText));
  const ref = (await p.locator('.ref').innerText()).trim(); assert.match(ref, /^R-\d{4}$/);
  let r = (await reqs()).find(x => x.ref === ref);
  assert.deepStrictEqual([r.type, r.name, r.contact.name, r.contact.phone, r.note, r.wantsPhoto], ['b', 'Zoe Park', 'Zoe', '386 555 0123', 'Two please', true]);
  assert.strictEqual(r.payload, 'Zoe_Park~Florist~~~zoe@petals.com~~~~~~c2~~~ig:zoe.petals%7Cw:petals.com');
  // after sending, the form is clear for the next person
  await p.click('#again'); assert.strictEqual(await p.locator('.tile').count(), 9);
  // emergency cards skip the look step
  await p.click('.tile[data-type="m"]'); assert.strictEqual(await p.locator('#steps li:visible').count(), 3);
  await p.fill('#f-name', 'Sam Lee'); await p.click('#next'); assert.match(await panel(), /at least one detail/);
  await p.fill('#f-allergies', 'Peanuts'); await p.click('#next'); assert.match(await panel(), /Where should Hunter reach you/);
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
  assert.match(await panel(), /Linking your own video or song\?[\s\S]*taken down or made private[\s\S]*one change is free in the first 30 days, then \$5/);
  assert.strictEqual(await p.locator('#f-msg').count(), 0, 'message box only for a surprise message');
  await p.fill('#f-name', 'Gym playlist'); await p.click('#next'); assert.match(await panel(), /Paste the link you want it to open/);
  await p.fill('#f-link', 'my playlist'); await p.click('#next'); assert.match(await panel(), /doesn't look right/);
  await p.fill('#f-link', 'https://open.spotify.com/playlist/37i9dQ?si=abc'); await frameSees('A tap opens this link straight away');
  assert.match(await p.frameLocator('#pv').locator('a.save').getAttribute('href'), /^https:\/\/open\.spotify\.com\/playlist\/37i9dQ\?si=abc$/);
  await p.click('#next'); assert.match(await panel(), /Where should Hunter reach you/, 'no look step for a link');
  await p.click('#back'); await p.click('[data-pick="mode"][data-v="rick"]'); assert.match(await panel(), /nothing gives it away until it plays/); assert.strictEqual(await p.locator('#f-link').count(), 0);
  await frameSees('A tap opens a Rickroll');
  // a surprise message gets a look, and the preview shows the real page
  await p.click('[data-pick="mode"][data-v="msg"]'); await p.click('#next'); assert.match(await panel(), /Write your message/);
  await p.fill('#f-msg', "You've been tapped!"); await p.fill('#f-from', 'Sam'); await frameSees("You've been tapped!"); await frameSees('From Sam');
  await p.click('#next'); assert.match(await panel(), /Pick your look/); await p.click('[data-fam="5"]'); await p.click('#next');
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
  // the sample card leads into the builder with the look it is showing
  await p.goto(BASE + '/s/'); await p.waitForSelector('.pick-cta');
  assert.strictEqual((await p.locator('.pick-cta').innerText()).trim(), 'Build your card with this look');
  await p.click('.pick-fam >> nth=5'); await p.click('.pick-col >> nth=2');
  assert.match(await p.locator('.pick-cta').getAttribute('href'), /\.\.\/build\/\?look=b2$/);
  await p.click('.pick-cta'); await p.waitForURL(/\/build\/\?look=b2$/); await p.evaluate(() => localStorage.removeItem('ew.build')); await p.reload();
  await p.click('.tile[data-type="s"]'); await p.fill('#f-name', 'Kay'); await p.fill('[data-lv="0"]', 'kay'); await p.click('#next'); assert.match(await panel(), /Bold, sunflower/);
  // the products page has Build buttons that open the right form
  await p.goto(BASE + '/shop/'); assert.strictEqual(await p.locator('.cta a[href="../build/"]').innerText(), 'Build your card');
  assert.ok(await p.locator('#cards a.btn[href="../build/"]').count() === 1);
  const builds = await p.locator('a.order[href^="../build/"]').count(); assert.strictEqual(builds, 11);
  assert.strictEqual(await p.locator('#fun a.order[href="../build/?type=u"]').count(), 1); assert.match(await p.locator('#fun').innerText(), /Fun tag[\s\S]*\$15[\s\S]*Rickroll/);
  assert.strictEqual(await p.locator('a.order[href^="sms:"]').count(), 2, 'stickers and stands stay order-by-text');
  assert.deepStrictEqual(errs, []);
  console.log('build ok'); await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
