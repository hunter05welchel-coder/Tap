// Changing an account's email: asked for in Settings with the password, confirmed from a link sent to the new address
// (nothing changes before that), the old address is told, and logging in works with the new one only.
const assert = require('assert');
const { chromium } = require('playwright');
const { call } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 30; i++) { const m = (await mails()).reverse().find(x => x.to[0] === to && re.test(x.subject + '\n' + x.text)); if (m) return m; await wait(150); } return null; };
(async () => {
  await call('POST', '/api/setup', { name: 'Hunter' });
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.99.0.1');
  await call('POST', '/api/account/signup', { name: 'Bo Lee', email: 'bo@example.com', password: 'bo-lee-2026-x' }, null, null, '10.99.0.2');
  // the API: password needed, taken emails refused
  assert.strictEqual((await call('POST', '/api/account/email', { email: 'new@example.com', password: 'nope-nope-1' }, null, kim.cookie)).status, 401);
  assert.strictEqual((await call('POST', '/api/account/email', { email: 'bo@example.com', password: 'kim-park-2026' }, null, kim.cookie)).status, 409);
  assert.strictEqual((await call('POST', '/api/account/email', { email: 'kim@example.com', password: 'kim-park-2026' }, null, kim.cookie)).status, 400);
  assert.strictEqual((await call('POST', '/api/account/email', { email: 'x@example.com', password: 'x' })).status, 401, 'signed in only');

  // Settings: Change, the form, the link goes to the new address
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.99.0.1' } });
  await c.addCookies([{ name: 'ew_s', value: kim.cookie.split('=').slice(1).join('='), url: BASE }]);
  const p = await c.newPage(); p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.goto(BASE + '/account/#settings'); await p.waitForSelector('[data-act="emailform"]');
  await p.click('[data-act="emailform"]'); await p.fill('#em-new', 'Kim.Park@Example.org'); await p.fill('#em-pass', 'wrong-password');
  await p.click('#f-email [type=submit]'); await p.waitForSelector('#f-email .err');
  assert.match(await p.innerText('#f-email .err'), /password isn.t right/);
  await p.fill('#em-pass', 'kim-park-2026'); await p.click('#f-email [type=submit]');
  await p.waitForFunction(() => /Check kim\.park@example\.org for a link/.test(document.getElementById('app').innerText));
  const link = await mailTo('kim.park@example.org', /Confirm your new Etchwell email/); assert.ok(link);
  assert.strictEqual((await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.email, 'kim@example.com', 'nothing changes before the link');
  // the link
  const url = /https?:\/\/\S+#email=[A-Z0-9]+/.exec(link.text)[0].replace(/^https?:\/\/[^/]+/, BASE).replace('/account/#', '/account/?from=mail#');   // a fresh page, as when tapped in an email
  await p.goto(url); await p.waitForFunction(() => /Your email is now kim\.park@example\.org/.test(document.getElementById('app').innerText));
  assert.strictEqual((await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.email, 'kim.park@example.org');
  assert.strictEqual((await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.verified, true);
  const told = await mailTo('kim@example.com', /Your Etchwell email was changed/); assert.ok(told, 'the old address is told'); assert.match(told.text, /kim\.park@example\.org/);
  // used once; logging in works with the new email only
  const tok = /#email=([A-Z0-9]+)/.exec(link.text)[1];
  assert.strictEqual((await call('POST', '/api/account/email/confirm', { token: tok })).status, 400);
  assert.strictEqual((await call('POST', '/api/account/login', { email: 'kim.park@example.org', password: 'kim-park-2026' }, null, null, '10.99.0.3')).status, 200);
  assert.strictEqual((await call('POST', '/api/account/login', { email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.99.0.3')).status, 401);
  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('email change ok');
})().catch(e => { console.error(e); process.exit(1); });
