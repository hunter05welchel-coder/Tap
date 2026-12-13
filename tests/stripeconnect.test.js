// Connecting Stripe from the dev side: the owner pastes the secret key once; the server checks it, adds the payment
// webhook itself, switches on Cash App Pay, and turns card payments on once Stripe has finished checking the account.
// The key is never sent back out (not in status, not in the export). Disconnect removes the webhook and turns it off.
// Run against `wrangler dev` with no STRIPE_KEY (NOSTRIPE=1) and STRIPE_API on 8797.
const assert = require('assert');
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', STRIPE = 'http://127.0.0.1:8797';
const wait = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'sk_test_' + 'Ab3dE6gH9jK2mN5pQ8sT1vW4';
(async () => {
  const stripe = spawn('node', [__dirname + '/mock-stripe.js', BASE, 'whsec_local'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { await fetch(STRIPE + '/test/sessions'); break; } catch (e) { await wait(100); } }
  try {
    const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
    const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
    assert.strictEqual((await call('GET', '/api/site')).data.payOnline, false);
    assert.strictEqual((await call('GET', '/api/stripe/status', null, dana)).status, 403);
    assert.strictEqual((await call('POST', '/api/stripe/connect', { key: KEY }, dana)).status, 403);
    const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const errors = [], p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner);
    await p.goto(BASE + '/dev/?x#go=settings'); await p.waitForSelector('[data-acc="stripe"]');
    assert.match(await p.innerText('[data-acc="stripe"]'), /Card payments[\s\S]*Not set up/);
    await p.click('[data-acc="stripe"]'); await p.waitForSelector('#st-key', { state: 'visible' });
    assert.match(await p.innerText('.acc:has([data-acc="stripe"])'), /Activate payments[\s\S]*Secret key[\s\S]*Paste it here and tap Connect/);
    // wrong keys say why
    await p.fill('#st-key', 'pk_live_123'); await p.click('[data-stripeconnect]'); await p.waitForSelector('#st-err:not([hidden])');
    assert.match(await p.innerText('#st-err'), /That's the Publishable key/);
    await p.fill('#st-key', 'sk_live_...wXyZ'); await p.click('[data-stripeconnect]'); await p.waitForFunction(() => /hidden version of the key/.test(document.getElementById('st-err').textContent));
    assert.strictEqual(await p.getAttribute('#st-key', 'type'), 'text', 'what you paste stays readable');
    await p.fill('#st-key', 'hello'); await p.click('[data-stripeconnect]'); await p.waitForFunction(() => /doesn't look like a Stripe secret key/.test(document.getElementById('st-err').textContent));
    await p.fill('#st-key', 'sk_test_bad4567890123456789012'); await p.click('[data-stripeconnect]');
    await p.waitForFunction(() => /didn't accept that key/.test(document.getElementById('st-err').textContent));
    // a good key on an account Stripe is still checking: connected, but no card buttons yet
    await fetch(STRIPE + '/test/charges?on=0');
    await p.fill('#st-key', ' Secret key \u200B' + KEY.slice(0, 12) + '\n' + KEY.slice(12) + ' \u00A0'); await p.click('[data-stripeconnect]');   // pasted with spaces, a line break and hidden characters
    await p.waitForFunction(() => /Waiting on Stripe/.test(document.getElementById('toast').textContent + (document.querySelector('.acc:has([data-acc="stripe"])') || {}).innerText));
    await p.waitForSelector('[data-stripecheck]');
    assert.match(await p.innerText('.acc:has([data-acc="stripe"])'), /Etchwell · test mode, no real money · key ending 1vW4[\s\S]*Waiting on Stripe/);
    assert.strictEqual((await call('GET', '/api/site')).data.payOnline, false);
    const hooks = await (await fetch(STRIPE + '/test/hooks')).json();
    assert.deepStrictEqual(hooks.map(h => [h.url, h.enabled_events]), [[BASE + '/api/stripe', ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'account.updated']]]);
    assert.strictEqual((await (await fetch(STRIPE + '/test/pmc')).json()).cashapp.display_preference.value, 'on', 'Cash App Pay switched on');
    // Stripe finishes checking: its signed message turns card payments on
    assert.strictEqual((await (await fetch(STRIPE + '/test/account?charges=1')).json()).hook, 200);
    assert.strictEqual((await call('GET', '/api/site')).data.payOnline, true);
    await p.click('[data-stripecheck]'); await p.waitForFunction(() => /Card payments are on/.test(document.getElementById('toast').textContent));
    assert.match(await p.innerText('.acc:has([data-acc="stripe"])'), /Card payments are on[\s\S]*Apple Pay, Google Pay, Cash App Pay/);
    console.log('connect ok');

    // the key never comes back out
    const status = await call('GET', '/api/stripe/status', null, owner), exp = await call('GET', '/api/export', null, owner);
    assert.ok(!JSON.stringify(status.data).includes(KEY) && !JSON.stringify(exp.data).includes(KEY) && !JSON.stringify(exp.data).includes('whsec_'), 'key and webhook secret stay on the server');
    // a payment with the connected account is recorded from Stripe's signed message
    const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.80.0.1');
    const o = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.80.0.1');
    const pay = await call('POST', '/api/pay', { ref: o.data.ref }, null, kim.cookie);
    assert.match(pay.data.url, /8797\/checkout\//);
    const sid = /checkout\/(\w+)/.exec(pay.data.url)[1];
    assert.strictEqual((await (await fetch(STRIPE + '/test/paid/' + sid)).json()).hook, 200);
    assert.deepStrictEqual((await call('GET', '/api/sales', null, owner)).data.sales.map(x => [x.price, x.paid, x.method]), [[1500, true, 'online']]);
    console.log('pay with the connected account ok');

    // disconnect: two taps, the webhook goes, card payments are off
    await p.click('[data-stripeoff]'); await p.waitForFunction(() => /Tap again/.test(document.querySelector('[data-stripeoff]').textContent));
    await p.click('[data-stripeoff]'); await p.waitForFunction(() => /Card payments are off/.test(document.getElementById('toast').textContent));
    await p.waitForSelector('#st-key');
    assert.deepStrictEqual(await (await fetch(STRIPE + '/test/hooks')).json(), []);
    assert.strictEqual((await call('GET', '/api/site')).data.payOnline, false);
    assert.strictEqual((await call('POST', '/api/pay', { ref: o.data.ref }, null, kim.cookie)).status, 400);
    assert.deepStrictEqual(errors, []);
    console.log('stripe connect ok');
    await b.close();
  } finally { stripe.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
