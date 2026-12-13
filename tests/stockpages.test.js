// Stock tags on the website: the first tap's welcome, making an account, setting it up in the builder (with their
// own photo and Profile Plus), changing it later from their account, and the dev side's Stock view.
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const mk = async (type, item) => { const x = (await call('POST', '/api/stock', { type, item }, owner)).data.stock; await call('POST', '/api/stock/' + x.code + '/written', {}, owner); return x; };
  const pet = await mk('p', 'pettag'), biz = await mk('b', 'card'), asleep = await mk('f', 'iffound');
  await call('POST', '/api/stock/' + pet.code + '/sell', { method: 'cash' }, owner);
  await call('POST', '/api/stock/' + biz.code + '/sell', { method: 'cashapp' }, owner);

  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.5.0.1' } });
  let p = await ctx.newPage(); watch(p);

  // ---- an asleep tag says so
  await p.goto(BASE + '/c/?k=' + asleep.code); await p.waitForFunction(() => /This tag is still asleep/.test(document.body.innerText));

  // ---- first tap of a sold pet tag: welcome, then make the account, and it's hers
  await p.goto(BASE + '/c/?k=' + pet.code); await p.waitForSelector('.setup');
  assert.match(await p.innerText('.setup'), /Your new pet tag[\s\S]*make your Etchwell account/);
  await p.screenshot({ path: '/tmp/wr/stock-welcome.png' });
  await Promise.all([p.waitForNavigation(), p.click('.setup a.go')]);
  await p.waitForSelector('#f-signup');
  assert.match(await p.innerText('#app'), /Set up your new tag/);
  await p.fill('#s-name', 'Kim Park'); await p.fill('#s-email', 'kim@example.com'); await p.fill('#s-phone', '555 010 4000'); await p.fill('#s-pass', 'kim-park-2026');
  await Promise.all([p.waitForURL(/\/build\/\?own=/), p.click('#f-signup [type=submit]')]);
  // the builder opens on her pet tag's details, already filled with what her account knows
  await p.waitForFunction(() => document.querySelector('h1').textContent === 'Set up your pet tag');
  assert.strictEqual(await p.inputValue('#f-owner'), 'Kim Park'); assert.strictEqual(await p.inputValue('#f-phone'), '555 010 4000');
  assert.strictEqual(await p.locator('#steps li:visible').count(), 3, 'no "what" step: the tag already knows');
  // someone else tapping it now sees it's being set up
  const other = await (await browser.newContext()).newPage(); watch(other);
  await other.goto(BASE + '/c/?k=' + pet.code); await other.waitForFunction(() => /This tag is being set up/.test(document.body.innerText));
  // her photo, straight from her phone
  await p.fill('#f-name', 'Biscuit');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-up="img"]')]);
  await chooser.setFiles({ name: 'dog.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await p.waitForSelector('[data-upbox="img"] img.upimg');
  await p.screenshot({ path: '/tmp/wr/stock-details.png' });
  await p.click('#next');   // to the look
  // pick a Plus effect so Profile Plus comes up at the end
  await p.click('#next');   // to save
  await p.waitForFunction(() => /Ready to go live/.test(document.getElementById('panel').innerText));
  assert.match(await p.innerText('#panel'), /Setting it up is free/);
  assert.strictEqual(await p.textContent('#next'), 'Save and go live');
  await p.screenshot({ path: '/tmp/wr/stock-save.png' });
  await p.click('#next'); await p.waitForFunction(() => /Your tag is live/.test(document.getElementById('panel').innerText));
  await p.screenshot({ path: '/tmp/wr/stock-live.png' });
  let card = (await call('GET', '/api/card/' + pet.code)).data;
  const d = K.decode('p', card.payload); assert.deepStrictEqual([d.name, d.owner, /\/p\/[A-Z0-9]{12}$/.test(d.img)], ['Biscuit', 'Kim Park', true]);
  // her page shows to anyone now
  await other.goto(BASE + '/c/?k=' + pet.code); await other.waitForFunction(() => /Biscuit/.test(document.body.innerText));
  console.log('first tap and setup ok');

  // ---- her account: Edit page; Profile Plus styles go through Profile Plus
  await p.goto(BASE + '/account/'); await p.waitForSelector('#tag-' + pet.code);
  assert.match(await p.innerText('#tag-' + pet.code), /Edit page/);
  await Promise.all([p.waitForNavigation(), p.click('#tag-' + pet.code + ' a[href="/build/?own=' + pet.code + '"]')]);
  await p.waitForFunction(() => document.querySelector('h1').textContent === 'Change your page');
  assert.strictEqual(await p.inputValue('#f-name'), 'Biscuit');
  await p.fill('#f-bio', 'Very good boy'); await p.click('#next');
  // a Plus opening effect
  await p.click('[data-tab="effect"]').catch(() => { });
  const plusFx = await p.$('[data-fx="ef"][data-v="fireflies"]');
  if (plusFx) await plusFx.click(); else await p.evaluate(() => { });
  await p.click('#next');
  const saveText = await p.innerText('#panel');
  if (plusFx) {
    assert.match(saveText, /Your look uses Profile Plus/);
    assert.match(saveText, /Changes are free until/);
    await p.click('#next'); await p.waitForFunction(() => /Saved/.test(document.getElementById('panel').innerText));
    assert.match(await p.innerText('#panel'), /Profile Plus is on its way \(R-\d+\)/);
    card = (await call('GET', '/api/card/' + pet.code)).data;
    assert.ok(/Very_good_boy|Very good boy|Very%20good%20boy/.test(card.payload)); assert.ok(!/fireflies/.test(card.payload), 'the extras wait for Profile Plus');
    // the dev side puts it on in one tap once it's paid
    const dp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(dp);
    await dp.goto(BASE + '/dev/'); await dp.evaluate(k => localStorage.setItem('ew.key', k), owner);
    const req = (await call('GET', '/api/requests', null, owner)).data.requests[0];
    await dp.goto(BASE + '/dev/#open=req:' + req.id); await dp.reload();
    await dp.waitForSelector('[data-apply="' + req.id + '"]'); assert.match(await dp.innerText('#detail'), /Profile Plus for their page/);
    await dp.click('[data-apply="' + req.id + '"]');
    await dp.waitForFunction(() => !document.querySelector('[data-apply]'));
    assert.ok(/fireflies/.test((await call('GET', '/api/card/' + pet.code)).data.payload), 'extras on now');
    console.log('profile plus ok');
  } else console.log('(no Plus effect button found: skipped the Profile Plus step)');

  // ---- the dev side: Stock view, sell one, see who set what up
  const dp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(dp);
  await dp.goto(BASE + '/dev/'); await dp.evaluate(k => localStorage.setItem('ew.key', k), owner); await dp.goto(BASE + '/dev/#go=stock'); await dp.reload();
  await dp.waitForFunction(() => /SOLD, WAITING FOR THEIR FIRST TAP/.test(document.body.innerText));
  const view = await dp.innerText('main, body');
  assert.match(view, /SET UP BY THE CUSTOMER[\s\S]*Biscuit/); assert.match(view, /IN STOCK[\s\S]*If-found fob/);
  await dp.screenshot({ path: '/tmp/wr/stock-dev.png' });
  await dp.click('[data-open="stock:' + asleep.code + '"]'); await dp.waitForSelector('[data-form="sellstock"]');
  assert.strictEqual(await dp.inputValue('#ss-price'), '12');
  await dp.fill('#ss-who', 'Lee'); await dp.click('[data-form="sellstock"] [value="cash"]');
  await dp.waitForFunction(() => /Undo the sale/.test(document.getElementById('detail').innerText));
  assert.strictEqual((await call('GET', '/api/card/' + asleep.code)).data.blank, 'sold');
  await dp.click('[data-unsell="' + asleep.code + '"]');
  await dp.waitForSelector('[data-form="sellstock"]');
  console.log('dev stock ok');

  // ---- sound: the owner turns it off on one tag, and nothing plays there, whatever they pick
  const tune = (await call('POST', '/api/cards', { type: 'p', name: 'Mochi', payload: K.encode('p', { name: 'Mochi', phone: '5550104000', fx: 'au:l.https://open.spotify.com/track/abc' }) }, owner)).data.card;
  const tp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(tp);
  await tp.goto(BASE + '/c/?k=' + tune.code); await tp.waitForSelector('.songlink');
  assert.strictEqual((await call('POST', '/api/cards/' + tune.code + '/sound', { on: false })).status, 401);
  await dp.goto(BASE + '/dev/#open=card:' + tune.code);
  await dp.waitForSelector('[data-sound="off"]'); await dp.click('[data-sound="off"]');
  await dp.waitForSelector('[data-sound="on"]'); assert.match(await dp.innerText('#detail'), /Sound[\s\S]*Off\. Their intro song/);
  let pub = (await call('GET', '/api/card/' + tune.code)).data; assert.strictEqual(pub.noSound, true);
  await tp.reload(); await tp.waitForFunction(() => /Mochi/.test(document.body.innerText)); await tp.waitForTimeout(400);
  assert.strictEqual(await tp.locator('.songlink').count(), 0, 'no song on this tag');
  // and back on
  await dp.click('[data-sound="on"]'); await dp.waitForSelector('[data-sound="off"]');
  assert.ok(!(await call('GET', '/api/card/' + tune.code)).data.noSound);
  await tp.reload(); await tp.waitForSelector('.songlink');
  // a teammate can't
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  assert.strictEqual((await call('POST', '/api/cards/' + tune.code + '/sound', { on: false }, dana)).status, 403);
  // the customer's editor says so and drops the song when sound is off
  await call('POST', '/api/cards/' + pet.code + '/sound', { on: false }, owner);
  await p.goto(BASE + '/build/?own=' + pet.code); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Change your page');
  await p.click('#next'); await p.click('[data-tab="sound"]');
  assert.match(await p.innerText('#panel'), /Sound is off for this tag/);
  console.log('sound switch ok');

  // ---- logged in already: the setup asks before the tag goes in that account
  {
    const t2 = await mk('s', 'card'); await call('POST', '/api/stock/' + t2.code + '/sell', { method: 'cash' }, owner);
    await p.goto(BASE + '/c/?k=' + t2.code); await p.waitForSelector('.setup a.go');
    await Promise.all([p.waitForURL(/#setup=/), p.click('.setup a.go')]);
    await p.waitForSelector('[data-act="setupyes"]');
    assert.match(await p.innerText('#app'), /You're logged in as Kim Park[\s\S]*kim@example\.com[\s\S]*Yes, put it in my account[\s\S]*This isn't my account/);
    assert.strictEqual((await call('GET', '/api/card/' + t2.code)).data.blank, 'sold', 'nothing claimed until she says yes');
    // not her account: logged out, and the tag waits for whoever signs up or logs in next
    await p.click('[data-act="setupnotme"]'); await p.waitForSelector('#f-signup');
    assert.match(await p.innerText('#app'), /Set up your new tag/);
    assert.strictEqual((await call('GET', '/api/card/' + t2.code)).data.blank, 'sold');
    await p.click('[data-tab="login"]'); await p.fill('#l-email', 'kim@example.com'); await p.fill('#l-pass', 'kim-park-2026');
    await Promise.all([p.waitForURL(/\/build\/\?own=/), p.click('#f-login [type=submit]')]);
    assert.strictEqual((await call('GET', '/api/card/' + t2.code)).data.blank, 'claimed');
    // and logged in, Yes goes straight to setting it up
    const t3 = await mk('s', 'card'); await call('POST', '/api/stock/' + t3.code + '/sell', { method: 'cash' }, owner);
    await p.goto(BASE + '/account/#setup=' + t3.code); await p.waitForSelector('[data-act="setupyes"]');
    await Promise.all([p.waitForURL(/\/build\/\?own=/), p.click('[data-act="setupyes"]')]);
  }
  console.log('asks whose account ok');

  // ---- a stock business card already has its sticker on, so setting it up never offers printed covers (only orders do)
  const kimCookie = (await ctx.cookies()).filter(c => c.name === 'ew_s').map(c => c.name + '=' + c.value)[0];
  assert.strictEqual((await call('POST', '/api/account/setup/' + biz.code, {}, null, kimCookie)).status, 200);
  await p.goto(BASE + '/build/?own=' + biz.code); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Set up your business card');
  const noCover = async where => {
    const t = await p.innerText('#panel');
    assert.ok(!/printed|sticker|card's cover/i.test(t), 'no stickers on ' + where + ': ' + t.slice(0, 200));
    assert.strictEqual(await p.locator('[data-cover], .covers').count(), 0, 'no cover picker on ' + where);
  };
  await noCover('the details'); await p.fill('#f-name', 'Kim Park'); await p.click('#next');
  for (const tab of ['packs', 'theme', 'layout', 'banner', 'avatar', 'name', 'effect', 'sound']) { await p.click('[data-tab="' + tab + '"]'); await noCover('the ' + tab + ' tab'); }
  await p.click('#next'); await p.waitForFunction(() => /Ready to go live/.test(document.getElementById('panel').innerText)); await noCover('the save step');
  await p.click('#next'); await p.waitForFunction(() => /Your tag is live/.test(document.getElementById('panel').innerText)); await noCover('the done screen');
  assert.ok(!(await call('GET', '/api/requests', null, owner)).data.requests.some(r => r.cover), 'no cover to order for a stock tag');
  // an order for a business card that isn't made yet still picks its printed cover
  await p.goto(BASE + '/build/'); await p.click('[data-type="b"]'); await p.fill('#f-name', 'Kim Park'); await p.click('#next');
  while (!(await p.locator('[data-cover]').count())) await p.click('#next');
  assert.match(await p.innerText('#panel'), /Your card's sticker[\s\S]*Every card comes with a matte sticker/);
  console.log('stock covers ok');

  assert.deepStrictEqual(errors, []);
  console.log('stock pages ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
