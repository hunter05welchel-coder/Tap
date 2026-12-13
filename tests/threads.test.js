// Message threads: a customer asks about an order from their account; it lands in the dev Inbox and on the order
// itself; the owner's reply shows in their account (with an alert); their answer reopens it for the owner.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 25; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject)); if (m) return m; await wait(150); } return null; };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const verify = async email => { let vm; for (let i = 0; i < 30 && !vm; i++) { vm = (await mails()).filter(x => x.to[0] === email && /#verify=/.test(x.text)).pop(); if (!vm) await wait(150); } await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] }); };
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter W', email: 'hunter@example.com', password: 'hunter-w-2026' }, null, null, '10.96.0.5');
  await verify('hunter@example.com');
  await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id + '/me', { on: true }, owner);
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.96.0.1');
  await verify('kim@example.com');
  await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.96.0.1');
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = async (ip, cookie) => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': ip } }); if (cookie) await c.addCookies([{ name: 'ew_s', value: cookie.split('=').slice(1).join('='), url: BASE }]); const p = await c.newPage(); watch(p); return p; };

  // ---- Kim asks about her order
  const kp = await phone('10.96.0.1', kim.cookie);
  await kp.goto(BASE + '/account/'); await kp.waitForSelector('[data-ask="R-0001"]');
  assert.strictEqual(await kp.locator('#messages').count(), 0, 'no Messages section until there is one');
  await kp.click('[data-ask="R-0001"]'); await kp.fill('#ask-text', 'Can I pick it up Friday?'); await kp.click('#f-ask [type=submit]');
  await kp.waitForSelector('#messages');
  assert.match(await kp.innerText('.convo'), /About R-0001[\s\S]*Can I pick it up Friday\?[\s\S]*You ·/);
  assert.ok(await mailTo('hunter@example.com', /Question about R-0001 from Kim Park/), 'the owner is alerted');
  // someone else can't ask about it or answer in it
  const bo = await call('POST', '/api/account/signup', { name: 'Bo Lee', email: 'bo@example.com', password: 'bo-lee-2026-x' }, null, null, '10.96.0.2');
  assert.strictEqual((await call('POST', '/api/account/messages', { ref: 'R-0001', text: 'hi there' }, null, bo.cookie)).status, 404);
  assert.strictEqual((await call('POST', '/api/account/messages/1/reply', { text: 'hi there' }, null, bo.cookie)).status, 404);
  console.log('ask ok');

  // ---- the owner sees it in the Inbox and on the order, and answers
  const d = await phone('10.96.0.3');
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x#open=req:1'); await d.waitForSelector('#detail .thread');
  assert.match(await d.innerText('#detail'), /QUESTIONS ABOUT THIS ORDER[\s\S]*Can I pick it up Friday\?/);
  await d.click('#detail [data-open="msg:1"]'); await d.waitForSelector('[data-form="reply"]');
  assert.match(await d.innerText('#detail'), /About R-0001[\s\S]*Can I pick it up Friday\?[\s\S]*Reply \(it shows in their account\)/);
  await fetch(MOCK + '/clear', { method: 'POST' });
  await d.fill('#rp-text', 'Yes, Friday after 3 works.'); await d.click('[data-form="reply"] [type=submit]');
  await d.waitForFunction(() => /Reply sent/.test(document.getElementById('toast').textContent));
  assert.ok(await mailTo('kim@example.com', /Etchwell replied to your message/), 'Kim is told');
  console.log('answer ok');

  // ---- Kim reads it in her account and replies: it's back on the owner's list
  await kp.reload(); await kp.waitForSelector('.convo .tn.us');
  assert.match(await kp.innerText('.convo'), /Can I pick it up Friday\?[\s\S]*Yes, Friday after 3 works\.[\s\S]*Etchwell ·/);
  await fetch(MOCK + '/clear', { method: 'POST' });
  await kp.fill('#mr-1', 'Perfect, thanks!'); await kp.click('.replyform [type=submit]');
  await kp.waitForFunction(() => document.querySelectorAll('.convo .tn').length === 3);
  assert.ok(await mailTo('hunter@example.com', /Kim Park replied/));
  await d.goto(BASE + '/dev/?y#go=inbox'); await d.waitForSelector('[data-open="msg:1"]');
  assert.match(await d.innerText('#view'), /TO ANSWER[\s\S]*Kim Park · R-0001[\s\S]*Replied ·/);
  assert.ok(await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepStrictEqual(errors, []);
  console.log('threads ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
