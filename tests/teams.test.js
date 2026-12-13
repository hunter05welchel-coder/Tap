// Team orders: a buyer (logged in) makes a link for each person; each fills in their own card from it (no login, no
// payment, no Profile Plus); the buyer sees who's done and sends one order, which becomes an order for each card;
// they pay once for all of them (by card with Stripe, recorded as a paid sale for each card) or by Cash App.
const assert = require('assert');
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798', STRIPE = 'http://127.0.0.1:8797';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
(async () => {
  const stripe = spawn('node', [__dirname + '/mock-stripe.js', BASE, 'whsec_local'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { await fetch(STRIPE + '/test/sessions'); break; } catch (e) { await wait(100); } }
  try {
    const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
    const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
    const phone = async (ip, cookie) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };
    const noSideways = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll on ' + p.url());

    // ---- Kim starts a team order from her account
    const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026', phone: '555 010 2000' }, null, null, '10.70.0.1');
    const vm = (await mails()).filter(x => x.to[0] === 'kim@example.com').pop();
    await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] });
    assert.strictEqual((await call('POST', '/api/teams', { type: 'b', item: 'pettag', name: 'X', size: 3 }, null, kim.cookie)).status, 400, 'a pet tag isn\'t a business card');
    assert.strictEqual((await call('POST', '/api/teams', { type: 'b', item: 'card', name: 'X', size: 3 })).status, 401, 'needs a login');
    const kp = await phone('10.70.0.1', kim.cookie);
    await kp.goto(BASE + '/build/'); await kp.waitForSelector('.teamlink');
    await Promise.all([kp.waitForURL(/\/account\/#teams/), kp.click('.teamlink a')]);
    await kp.waitForSelector('[data-act="teamform"]'); await kp.click('[data-act="teamform"]'); await kp.waitForSelector('#f-team');
    assert.deepStrictEqual(await kp.$$eval('#tm-item option', o => o.map(x => x.value)), ['card', 'bizfob', 'sticker', 'stand']);
    await kp.fill('#tm-name', 'Acme Realty'); await kp.selectOption('#tm-type', 's');   // changing the kind keeps what's typed
    await kp.waitForFunction(() => document.querySelectorAll('#tm-item option').length === 3);
    assert.strictEqual(await kp.inputValue('#tm-name'), 'Acme Realty');
    await kp.selectOption('#tm-type', 'b'); await kp.waitForFunction(() => document.querySelectorAll('#tm-item option').length === 4);
    await kp.fill('#tm-size', '3'); await kp.fill('#tm-labels', 'Sam\nLee');
    await kp.click('#f-team [type=submit]'); await kp.waitForSelector('.team .slot');
    let box = await kp.innerText('.team');
    assert.match(box, /Acme Realty[\s\S]*T-0001 · Business card · \$25 each · 0 of 3 filled in[\s\S]*Sam[\s\S]*Waiting for them[\s\S]*Lee[\s\S]*Person 3/);
    assert.ok(await kp.isDisabled('[data-teamsend]'), 'nothing to send yet');
    await noSideways(kp);
    const links = await kp.$$eval('.team .slot a', a => a.map(x => x.getAttribute('href')));
    assert.strictEqual(links.length, 3); assert.ok(links.every(l => /^\/build\/\?team=[A-Za-z0-9]{12}$/.test(l)));
    console.log('start a team order ok');

    // ---- Sam opens his link on his own phone: no login, fills in his card, saves (Profile Plus isn't allowed)
    const sp = await phone('10.70.0.2');
    await sp.goto(BASE + links[0]); await sp.waitForSelector('#f-name');
    assert.match(await sp.innerText('h1'), /Acme Realty: your business card/);
    assert.match(await sp.innerText('.lede'), /Kim is ordering these for Acme Realty[\s\S]*nothing for you to pay/);
    await sp.fill('#f-name', 'Sam Lane'); await sp.fill('#f-title', 'Agent');
    while (!(await sp.locator('.tsum').count())) { await sp.click('#next'); await sp.waitForTimeout(150); }
    assert.match(await sp.innerText('#panel'), /Save your card[\s\S]*Kim's team order for Acme Realty[\s\S]*Sam Lane[\s\S]*Business card · for Sam/);
    assert.strictEqual(await sp.innerText('#next'), 'Save my card');
    assert.strictEqual(await sp.locator('#f-cname').count(), 0, 'no contact or payment step');
    await sp.click('#next'); await sp.waitForFunction(() => /Saved/.test(document.querySelector('.done h2') && document.querySelector('.done h2').textContent));
    assert.match(await sp.innerText('#panel .done'), /Kim sends it and pays/);
    await noSideways(sp);
    // Kim is told
    for (let i = 0; i < 20 && !(await mails()).some(m => /Sam Lane filled in their card/.test(m.subject)); i++) await wait(150);
    assert.ok((await mails()).some(m => m.to[0] === 'kim@example.com' && /1 of 3 are done/.test(m.text)), 'the buyer is told');
    // Plus looks are fine: every new tag comes with Profile Plus, team cards too
    const plusTry = await call('POST', '/api/team/slot/' + links[1].slice(-12), { name: 'Lee', payload: K.encode('b', { name: 'Lee', links: [], fx: 'ef:dust|np:marble' }) });
    assert.strictEqual(plusTry.status, 200);
    // Lee fills in through the API (like another phone)
    assert.strictEqual((await call('POST', '/api/team/slot/' + links[1].slice(-12), { name: 'Lee Ross', payload: K.encode('b', { name: 'Lee Ross', title: 'Broker', links: [] }) })).status, 200);
    // Sam changes his card: it opens with what he saved
    await sp.goto(BASE + links[0]); await sp.waitForSelector('#f-name');
    assert.strictEqual(await sp.inputValue('#f-name'), 'Sam Lane');
    console.log('fill in from a link ok');

    // ---- Kim sees who's done, takes Person 3 off, sends one order
    await kp.reload(); await kp.waitForSelector('.team .slot');
    box = await kp.innerText('.team');
    assert.match(box, /2 of 3 filled in[\s\S]*Sam[\s\S]*Filled in: Sam Lane[\s\S]*Lee[\s\S]*Filled in: Lee Ross[\s\S]*Person 3[\s\S]*Waiting/);
    assert.match(box, /2 × \$25 = \$50/);
    const p3 = (await kp.$$eval('[data-teamdel]', x => x.map(y => y.dataset.teamdel)))[2];
    await kp.click('[data-teamdel="' + p3 + '"]'); await kp.click('[data-teamdel="' + p3 + '"]');
    await kp.waitForFunction(() => document.querySelectorAll('.team .slot').length === 2);
    await kp.click('[data-teamsend]');
    await kp.waitForFunction(() => /Sent\. We'll be in touch/.test(document.getElementById('toast').textContent));
    box = await kp.innerText('.team');
    assert.match(box, /T-0001 · 2 × Business card · sent[\s\S]*Sam Lane[\s\S]*R-0001[\s\S]*Lee Ross[\s\S]*R-0002[\s\S]*Pay \$50 by card[\s\S]*put T-0001 in the note/);
    // each card is its own order for the owner, and in Kim's orders without a separate pay button
    const reqs = (await call('GET', '/api/requests', null, owner)).data.requests.sort((a, z) => a.id - z.id);
    assert.deepStrictEqual(reqs.map(r => [r.name, r.itemName, r.price, r.forWhom, r.team.ref, r.contact.name]), [['Sam Lane', 'The Card', 2500, 'gift', 'T-0001', 'Kim Park'], ['Lee Ross', 'The Card', 2500, 'gift', 'T-0001', 'Kim Park']]);
    assert.match(reqs[0].note, /Team order T-0001 \(Acme Realty\), card 1 of 2, for Sam/);
    assert.ok(reqs.every(r => r.cover), 'each card gets a sticker');
    assert.match(await kp.innerText('.order'), /Part of team order T-0001, paid together below/);
    assert.strictEqual(await kp.locator('.order [data-paycard]').count(), 0);
    // a sent order can't be changed from the links
    const late = await call('POST', '/api/team/slot/' + links[0].slice(-12), { name: 'Sam L', payload: K.encode('b', { name: 'Sam L', links: [] }) });
    assert.strictEqual(late.status, 409); assert.match(late.data.error, /sent this order already/);
    await sp.reload(); await sp.waitForSelector('#f-name');
    while (!(await sp.locator('.note.paused').count())) { await sp.click('#next'); await sp.waitForTimeout(150); }
    assert.deepStrictEqual([await sp.innerText('#next'), await sp.isDisabled('#next')], ['Already sent', true]);
    console.log('send one order ok');

    // ---- the dev side: the order says it's part of the team, and lists them all
    const d = await phone('10.70.0.3');
    await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
    await d.goto(BASE + '/dev/?x#open=req:1'); await d.waitForSelector('[data-teamreqs]');
    assert.match(await d.innerText('#detail'), /Part of team order T-0001 for Acme Realty: 2 cards, paid together/);
    await d.click('[data-teamreqs]'); await d.waitForFunction(() => document.querySelectorAll('[data-open^="req:"]').length === 2);

    // ---- Kim pays once by card: a paid sale for each card, one receipt
    await fetch(MOCK + '/clear', { method: 'POST' });
    await Promise.all([kp.waitForURL(/8797\/checkout\//), kp.click('.team [data-paycard="T-0001"]')]);
    assert.match(await kp.innerText('h1'), /Etchwell T-0001: 2 × Business card \(Acme Realty\)/); assert.strictEqual(await kp.innerText('#amt'), '$50.00');
    await Promise.all([kp.waitForURL(/\/pay\/\?ref=T-0001&session=/), kp.click('#pay')]);
    await kp.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.match(await kp.innerText('#app'), /T-0001 is paid \(\$50\)\. We'll make your team's cards/);
    const sales = (await call('GET', '/api/sales', null, owner)).data.sales;
    assert.deepStrictEqual(sales.map(x => [x.price, x.paid, x.method]).sort(), [[2500, true, 'online'], [2500, true, 'online']]);
    await kp.reload(); await kp.waitForFunction(() => /Paid\. Thank you/.test(document.body.innerText));
    assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.length, 2, 'recorded once');
    for (let i = 0; i < 20 && !(await mails()).some(m => /receipt/i.test(m.subject)); i++) await wait(150);
    const rc = (await mails()).filter(m => /receipt/i.test(m.subject));
    assert.strictEqual(rc.length, 1, 'one receipt'); assert.match(rc[0].text, /Business card for Sam Lane[\s\S]*Lee Ross[\s\S]*Paid \$50 by card online/);
    await kp.goto(BASE + '/account/#teams'); await kp.waitForSelector('.team');
    assert.match(await kp.innerText('.team'), /Paid\. Thank you/); assert.strictEqual(await kp.locator('[data-paycard]').count(), 0);
    console.log('pay once ok');

    // ---- cancelling an unsent team order; a cancelled link says so
    const t2 = (await call('POST', '/api/teams', { type: 'p', item: 'pettag', name: 'The Parks', size: 2 }, null, kim.cookie)).data.team;
    assert.strictEqual((await call('POST', '/api/teams/' + t2.id + '/cancel', {}, null, kim.cookie)).status, 200);
    assert.strictEqual((await call('GET', '/api/team/slot/' + t2.slots[0].token)).status, 404);
    // another account can't touch Kim's order
    const bo = await call('POST', '/api/account/signup', { name: 'Bo Lee', email: 'bo@example.com', password: 'bo-lee-2026-x' }, null, null, '10.70.0.4');
    assert.strictEqual((await call('POST', '/api/teams/1/send', {}, null, bo.cookie)).status, 404);
    assert.strictEqual((await call('POST', '/api/pay', { ref: 'T-0001' }, null, bo.cookie)).status, 404);
    assert.deepStrictEqual(errors, []);
    console.log('teams ok');
    await b.close();
  } finally { stripe.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
