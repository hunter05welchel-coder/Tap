// Quality of life: the owner's alerts, customers told when an order is made or a change is on, email receipts,
// lost mode, logging in with an emailed link, and paying with the amount filled in.
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const log = async () => (await fetch(MOCK + '/log')).json();
const mails = async () => (await log()).filter(x => x.kind === 'mail');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await wait(150); } throw new Error('timed out: ' + what); };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter Welchel', email: 'hunter@example.com', password: 'founder-2026' }, null, null, '10.3.0.1');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', phone: '555 010 4000', password: 'kim-park-2026' }, null, null, '10.3.0.2');
  const verify = async who => { const m = (await mails()).filter(x => x.to[0] === who).pop(); const t = /#verify=([A-Z0-9]+)/.exec(m.text)[1]; await call('POST', '/api/account/verify', { token: t }); };
  await verify('hunter@example.com'); await verify('kim@example.com');
  const hunterId = (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id, kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
  await fetch(MOCK + '/clear', { method: 'POST' });

  // ---- nothing goes to the owner until he marks his own account; then new orders reach his inbox
  await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550103000' }), item: 'pettag', contact: { name: 'Al', phone: '555 010 3000' } }, null, null, '10.3.1.1');
  await wait(300); assert.strictEqual((await mails()).length, 0);
  await call('POST', '/api/customers/' + hunterId + '/me', { on: true }, owner);
  let r = await call('POST', '/api/requests', { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104000' }), item: 'pettag', contact: { name: 'Kim', phone: '555 010 4000' } }, null, kim.cookie, '10.3.1.2');
  assert.strictEqual(r.data.due, 1500, 'one item: the exact amount');
  const alert = await until(async () => (await mails()).find(m => /New order R-0002/.test(m.subject)), 'order alert');
  assert.deepStrictEqual(alert.to, ['hunter@example.com']); assert.match(alert.text, /Kim: Pet tag[\s\S]*\/dev\/#open=req:2/);
  // several of something: a real total, with its three-for deal
  r = await call('POST', '/api/requests', { type: 'f', name: 'Keys', payload: K.encode('f', { name: 'Keys', phone: '5550104000' }), item: 'iffound', qty: 3, contact: { name: 'Kim', phone: '555 010 4000' } }, null, kim.cookie, '10.3.1.3');
  assert.strictEqual(r.data.due, 3000, 'three if-found fobs for $30');
  // his own order doesn't alert him
  await fetch(MOCK + '/clear', { method: 'POST' });
  await call('POST', '/api/requests', { type: 'b', name: 'Hunter', payload: K.encode('b', { name: 'Hunter', links: [] }), item: 'card', contact: { name: 'Hunter', phone: '386 631 4592' } }, null, hunter.cookie, '10.3.1.4');
  await wait(300); assert.strictEqual((await mails()).filter(m => /New order/.test(m.subject)).length, 0);
  console.log('owner alerts ok');

  // ---- Kim's order is made: she's told; her paid sale gets a receipt with the replacement date
  const biscuit = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104000' }) }, owner)).data.card;
  await call('POST', '/api/requests/2', { status: 'done', cardCode: biscuit.code }, owner);
  const made = await until(async () => (await mails()).find(m => m.to[0] === 'kim@example.com' && /is made/.test(m.subject)), 'made notice');
  assert.match(made.subject, /Your Pet tag is made/); assert.match(made.text, /made and tested/);
  await call('POST', '/api/sales', { cardCode: biscuit.code, product: 'pettag', qty: 1, price: 1500, customer: 'Kim', paid: true, method: 'cashapp', requestId: 2 }, owner);
  const receipt = await until(async () => (await mails()).find(m => /Your Etchwell receipt/.test(m.subject)), 'receipt');
  assert.deepStrictEqual(receipt.to, ['kim@example.com']);
  assert.match(receipt.text, /Pet tag   \$15[\s\S]*Paid by Cash App on [\s\S]*Order number 5-0001[\s\S]*we replace it free[\s\S]*\/c\/\?k=/);
  // only once, even if the sale is edited
  const sale = (await call('GET', '/api/sales', null, owner)).data.sales[0];
  await call('PUT', '/api/sales/' + sale.id, { note: 'edited' }, owner); await wait(300);
  assert.strictEqual((await mails()).filter(m => /receipt/.test(m.subject)).length, 1);
  // her account shows the order paid, so no Pay button; the unpaid one-item order has one
  const acc = (await call('GET', '/api/account', null, null, kim.cookie)).data;
  assert.strictEqual(acc.orders.find(o => o.ref === 'R-0002').due, null);
  console.log('order updates and receipts ok');

  // ---- lost mode
  await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  assert.strictEqual((await call('POST', '/api/account/tags/' + biscuit.code + '/lost', { on: true }, null, hunter.cookie)).status, 404, 'not his');
  r = await call('POST', '/api/account/tags/' + biscuit.code + '/lost', { on: true, note: 'Reward offered' }, null, kim.cookie);
  assert.deepStrictEqual(r.data.tags.find(t => t.code === biscuit.code).lost.note, 'Reward offered');
  assert.deepStrictEqual((await call('GET', '/api/card/' + biscuit.code)).data.lost, { note: 'Reward offered' });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  let p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage(); watch(p);
  await p.goto(BASE + '/c/?k=' + biscuit.code); await p.waitForSelector('.lostbar');
  assert.match(await p.innerText('.lostbar'), /Biscuit is lost[\s\S]*Reward offered/i);
  await p.screenshot({ path: '/tmp/wr/lost.png' });
  // her account: Found it turns it off
  const kctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  await kctx.addCookies([{ name: 'ew_s', value: kim.cookie.split('=')[1], url: BASE }]);
  const kp = await kctx.newPage(); watch(kp);
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('.lostbox');
  assert.match(await kp.innerText('.lostbox'), /Lost mode is on[\s\S]*Reward offered/);
  await kp.click('[data-found="' + biscuit.code + '"]'); await kp.waitForSelector('[data-lostask="' + biscuit.code + '"]');
  assert.ok(!(await call('GET', '/api/card/' + biscuit.code)).data.lost);
  // and back on from the button
  await kp.click('[data-lostask="' + biscuit.code + '"]'); await kp.fill('#lo-' + biscuit.code, 'Shy, please call');
  await kp.click('[data-lostform="' + biscuit.code + '"] [type=submit]'); await kp.waitForSelector('.lostbox');
  assert.strictEqual((await call('GET', '/api/card/' + biscuit.code)).data.lost.note, 'Shy, please call');
  console.log('lost mode ok');

  // ---- pay with one tap: her unpaid one-item order shows Cash App with the amount
  await call('POST', '/api/requests', { type: 'f', name: 'Bag', payload: K.encode('f', { name: 'Bag', phone: '5550104000' }), item: 'iffound', contact: { name: 'Kim', phone: '555 010 4000' } }, null, kim.cookie, '10.3.1.9');
  await kp.reload(); await kp.click('.tabbar [data-view="orders"]'); await kp.waitForSelector('.paynow a');   // the Orders tab shows a dot for it
  assert.ok(Number(await kp.textContent('.tabbar [data-view="orders"] .dot')) >= 1, 'the Orders tab shows how many are waiting to be paid');
  assert.strictEqual(await kp.getAttribute('.paynow a', 'href'), 'https://cash.app/$sadrider07/12');
  const card = (await call('GET', '/api/site')).data.payOnline;   // with card payments on, a card button comes first and Cash App sits beside it
  assert.match(await kp.innerText('.paynow'), card ? /Pay \$12 by card[\s\S]*Cash App[\s\S]*put R-\d{4} in the note/ : /Pay \$12 with Cash App[\s\S]*Put R-\d{4} in the note/);
  const hrefs = await kp.$$eval('.paynow a', a => a.map(x => x.getAttribute('href')));
  assert.ok(hrefs.every(h => /^https:\/\/cash\.app\/\$sadrider07\/\d+(\.\d\d)?$/.test(h)), hrefs.join());
  // the order form's done screen too
  const op = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.3.2.1' } })).newPage(); watch(op);
  await op.goto(BASE + '/build/?type=p'); await op.fill('#f-name', 'Mochi'); await op.fill('#f-phone', '5550109000');
  await op.click('#next'); await op.click('#next'); await op.fill('#f-cname', 'Lee'); await op.fill('#f-cphone', '555 010 9000');
  await op.click('#next'); await op.waitForSelector('.paybox a');
  assert.strictEqual(await op.getAttribute('.paybox a', 'href'), 'https://cash.app/$sadrider07/15');
  assert.match(await op.innerText('.paybox'), card ? /Pay \$15 by card[\s\S]*Pay \$15 with Cash App[\s\S]*put R-\d{4} in the note/ : /Pay \$15 with Cash App[\s\S]*Put R-\d{4} in the note/);
  console.log('pay with one tap ok');

  // ---- log in with an emailed link
  await fetch(MOCK + '/clear', { method: 'POST' });
  const lp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(lp);
  await lp.goto(BASE + '/account/'); await lp.click('[data-act="linkask"]'); await lp.fill('#lk-email', 'kim@example.com'); await lp.click('#f-link [type=submit]');
  await lp.waitForFunction(() => /a login link is on its way/.test(document.body.innerText));
  // an unknown email gets the same answer, and no email
  r = await call('POST', '/api/account/login-link', { email: 'nobody@example.com' }, null, null, '10.3.3.1'); assert.strictEqual(r.data.sent, true);
  const link = await until(async () => (await mails()).find(m => /login link/.test(m.subject)), 'login link');
  assert.strictEqual((await mails()).filter(m => /login link/.test(m.subject)).length, 1);
  const url = /(http\S+#login=[A-Z0-9]+)/.exec(link.text)[1];
  const lp1 = await (await browser.newContext()).newPage(); watch(lp1);   // opened from her email, a fresh page
  await lp1.goto(url); await lp1.waitForFunction(() => /Hi, Kim/.test(document.body.innerText));
  // once only
  const lp2 = await (await browser.newContext()).newPage(); watch(lp2);
  await lp2.goto(url); await lp2.waitForFunction(() => /expired or was already used/.test(document.body.innerText));
  console.log('login link ok');
  // a stock tag tapped while logged out: the emailed link finishes setting it up, even opened in another browser
  const stk = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock;
  await call('POST', '/api/stock/' + stk.code + '/written', {}, owner); await call('POST', '/api/stock/' + stk.code + '/sell', { method: 'cash' }, owner);
  await fetch(MOCK + '/clear', { method: 'POST' });
  const sp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(sp);
  await sp.goto(BASE + '/c/?k=' + stk.code); await sp.waitForSelector('.setup a.go');
  await Promise.all([sp.waitForURL(/#setup=/), sp.click('.setup a.go')]);
  await sp.click('[data-tab="login"]'); await sp.click('[data-act="linkask"]'); await sp.fill('#lk-email', 'kim@example.com'); await sp.click('#f-link [type=submit]');
  await sp.waitForFunction(() => /won't need to tap it again/.test(document.body.innerText));
  const link2 = await until(async () => (await mails()).find(m => /login link/.test(m.subject)), 'setup login link');
  const sp2 = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(sp2);
  await sp2.goto(/(http\S+#login=[A-Z0-9]+)/.exec(link2.text)[1]);
  await sp2.waitForURL(/\/build\/\?own=/); await sp2.waitForFunction(() => document.querySelector('h1').textContent === 'Set up your business card');
  assert.strictEqual(await sp2.inputValue('#f-name').catch(() => ''), 'Kim Park', 'filled in from her account');
  console.log('login link to setup ok');

  // ---- a change she made herself, put on by the team: she's told
  await fetch(MOCK + '/clear', { method: 'POST' });
  await call('POST', '/api/account/cards/' + biscuit.code + '/request', { kind: 'change', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', bio: 'Beagle', phone: '5550104000' }) }, null, kim.cookie);
  const chq = (await call('GET', '/api/requests', null, owner)).data.requests[0];
  await until(async () => (await mails()).find(m => m.to[0] === 'hunter@example.com' && /A change to put on/.test(m.subject)), 'change alert to owner');
  await call('POST', '/api/requests/' + chq.id + '/apply', {}, owner);
  await until(async () => (await mails()).find(m => m.to[0] === 'kim@example.com' && /Your change is on your tag/.test(m.subject)), 'change notice');
  console.log('change notices ok');

  // ---- several tags, one page: Kim's new stock pet tag opens Biscuit's page
  const extra = (await call('POST', '/api/stock', { type: 'p', item: 'pettag' }, owner)).data.stock;
  await call('POST', '/api/stock/' + extra.code + '/written', {}, owner); await call('POST', '/api/stock/' + extra.code + '/sell', { method: 'cash' }, owner);
  await call('POST', '/api/account/setup/' + extra.code, {}, null, kim.cookie);
  await kp.goto(BASE + '/build/?own=' + extra.code); await kp.waitForSelector('[data-samepage="' + biscuit.code + '"]');
  assert.match(await kp.innerText('.samepage'), /Already have a pet tag page\?[\s\S]*Open Biscuit/);
  await kp.click('[data-samepage="' + biscuit.code + '"]'); await kp.waitForFunction(() => /It opens your page for Biscuit/.test(document.getElementById('panel').innerText));
  const both = [(await call('GET', '/api/card/' + extra.code)).data, (await call('GET', '/api/card/' + biscuit.code)).data];
  assert.strictEqual(both[0].payload, both[1].payload, 'the same page');
  assert.strictEqual(both[0].lost.note, 'Shy, please call', 'lost mode shows on both');
  // her account: the extra tag says what it opens; Edit page edits that page
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('#tag-' + extra.code);
  assert.match(await kp.innerText('#tag-' + extra.code), /opens the same page as Biscuit/);
  assert.strictEqual(await kp.getAttribute('#tag-' + extra.code + ' a.btn.gold', 'href'), '/build/?own=' + biscuit.code);
  // its taps count on the page it opens
  const before = (await call('GET', '/api/account', null, null, kim.cookie)).data.tags.find(t => t.code === biscuit.code).taps.total;
  await call('GET', '/api/card/' + extra.code);
  assert.strictEqual((await call('GET', '/api/account', null, null, kim.cookie)).data.tags.find(t => t.code === biscuit.code).taps.total, before + 1);
  // the dev side lists it on that page
  assert.deepStrictEqual((await call('GET', '/api/cards', null, owner)).data.cards.find(c => c.code === biscuit.code).alsoOn.map(a => a.code), [extra.code]);
  // and it can get its own page
  await kp.click('[data-ownpage="' + extra.code + '"]'); await kp.waitForURL(/\/build\/\?own=/);
  await kp.waitForFunction(() => document.querySelector('h1').textContent === 'Set up your pet tag');
  assert.strictEqual((await call('GET', '/api/card/' + extra.code, null, null, kim.cookie)).data.blank, 'claimed');
  console.log('several tags one page ok');
  // link it again, then delete the page for good: the extra tag goes back to blank for Kim to set up
  assert.strictEqual((await call('POST', '/api/account/cards/' + extra.code + '/link', { to: biscuit.code }, null, kim.cookie)).status, 200);
  assert.strictEqual((await call('DELETE', '/api/cards/' + biscuit.code, null, owner)).status, 200);
  assert.strictEqual((await call('GET', '/api/card/' + extra.code, null, null, kim.cookie)).data.blank, 'claimed');
  console.log('deleting a linked page ok');
  // a linked tag: saving it saves the page, lost mode marks the page, and taking the page away frees the tag
  {
    const rexPage = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550104000' }) }, owner)).data.card;
    await call('POST', '/api/cards/' + rexPage.code + '/owner', { customer: kimId, role: 'owner' }, owner);
    assert.strictEqual((await call('POST', '/api/account/cards/' + extra.code + '/link', { to: rexPage.code }, null, kim.cookie)).status, 200);
    const sam = await call('POST', '/api/account/signup', { name: 'Sam Lee', email: 'sam@example.com', password: 'sam-lee-2026' }, null, null, '10.3.9.9');
    // pet tags can't be saved, so check the route resolves to the page with a business card pair instead
    const bizPage = (await call('POST', '/api/cards', { type: 'b', name: 'Kim Park', payload: K.encode('b', { name: 'Kim Park', links: [] }) }, owner)).data.card;
    const bizStock = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock;
    await call('POST', '/api/stock/' + bizStock.code + '/written', {}, owner); await call('POST', '/api/stock/' + bizStock.code + '/sell', { method: 'cash' }, owner);
    await call('POST', '/api/cards/' + bizPage.code + '/owner', { customer: kimId, role: 'owner' }, owner);
    await call('POST', '/api/account/setup/' + bizStock.code, {}, null, kim.cookie);
    assert.strictEqual((await call('POST', '/api/account/cards/' + bizStock.code + '/link', { to: bizPage.code }, null, kim.cookie)).status, 200);
    const sv = await call('POST', '/api/account/saved', { code: bizStock.code }, null, sam.cookie);
    assert.deepStrictEqual(sv.data.saved.map(x => x.code), [bizPage.code], 'saving the extra tag saves the page');
    assert.strictEqual((await call('GET', '/api/card/' + bizStock.code, null, null, sam.cookie)).data.save, 'saved', 'and it shows as saved from either tag');
    // lost mode from the extra tag marks the page
    await call('POST', '/api/account/tags/' + extra.code + '/lost', { on: true, note: 'Near the park' }, null, kim.cookie);
    assert.deepStrictEqual((await call('GET', '/api/card/' + rexPage.code)).data.lost, { note: 'Near the park' });
    assert.deepStrictEqual((await call('GET', '/api/card/' + extra.code)).data.lost, { note: 'Near the park' });
    const acct = (await call('GET', '/api/account', null, null, kim.cookie)).data.tags;
    assert.ok(acct.find(t => t.code === extra.code).lost, 'the extra tag shows lost too');
    // the page leaves her account: the extra tag goes back to blank for her to set up
    await call('POST', '/api/cards/' + rexPage.code + '/owner', { remove: kimId }, owner);
    const freed = (await call('GET', '/api/card/' + extra.code, null, null, kim.cookie)).data;
    assert.deepStrictEqual([freed.blank, freed.mine], ['claimed', true]);
    assert.strictEqual((await call('GET', '/api/account', null, null, kim.cookie)).data.tags.find(t => t.code === extra.code).opens, null);
  }
  console.log('linked tags follow the page ok');

  assert.deepStrictEqual(errors, []);
  console.log('qol ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
