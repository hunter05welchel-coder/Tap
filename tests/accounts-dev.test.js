// Fixing accounts by hand on the dev side: see someone's tags and orders, put a tag or an order in their account,
// or take one out. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const S = require('./stock.test.js');   // its call() also takes a cookie
async function call(method, path, body, key, ip) {
  const h = { 'content-type': 'application/json' }; if (key) h.authorization = 'Bearer ' + key; if (ip) h['cf-connecting-ip'] = ip;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (/ew_s=[^;]+/.exec(r.headers.get('set-cookie') || '') || [''])[0] };
}
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const ann = await call('POST', '/api/account/signup', { name: 'Ann Lee', email: 'ann@example.com', password: 'biscuit-2026' }, null, '10.7.0.1');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, '10.7.0.2');
  const annId = ann.data.me.id, kimId = kim.data.me.id;
  const biscuit = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~' }, owner)).data.card;
  const keys = (await call('POST', '/api/cards', { type: 'f', name: 'Keys', payload: '~f~Keys~' }, owner)).data.card;
  // a guest order that never joined an account, already made into a card
  const guest = await call('POST', '/api/requests', { type: 'f', name: 'Keys', payload: '~f~Keys~', item: 'iffound', contact: { name: 'Ann', phone: '386 555 0100' } }, null, '10.7.0.3');
  const reqId = (await call('GET', '/api/requests', null, owner)).data.requests[0].id;
  await call('POST', '/api/requests/' + reqId, { status: 'done', cardCode: keys.code }, owner);
  const acct = c => fetch(BASE + '/api/account', { headers: { cookie: c } }).then(r => r.json());

  // ---- the server
  // put a tag in an account by the account, not just an email; staff can do it; roles can be set outright
  assert.strictEqual((await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: 999 }, owner)).status, 404);
  let r = await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: annId }, dana);
  assert.deepStrictEqual(r.data.card.owners.map(o => [o.name, o.role]), [['Ann Lee', 'owner']]);
  r = await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: kimId, role: 'shared' }, owner);
  assert.deepStrictEqual(r.data.card.owners.map(o => [o.name, o.role]).sort(), [['Ann Lee', 'owner'], ['Kim Park', 'shared']]);
  r = await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: kimId, role: 'owner' }, owner);   // fix a wrong role
  assert.ok(r.data.card.owners.some(o => o.name === 'Kim Park' && o.role === 'owner'));
  assert.strictEqual((await acct(kim.cookie)).tags[0].role, 'owner', 'Kim sees it as hers');
  r = await call('POST', '/api/cards/' + biscuit.code + '/owner', { remove: kimId }, owner);
  assert.deepStrictEqual(r.data.card.owners.map(o => o.name), ['Ann Lee']);
  assert.strictEqual((await acct(kim.cookie)).tags.length, 0);
  // an order by its number: it joins the account, with its tag
  assert.strictEqual((await call('POST', '/api/customers/' + annId + '/orders', { ref: 'R-9999' }, owner)).status, 404);
  r = await call('POST', '/api/customers/' + annId + '/orders', { ref: 'r-' + reqId }, dana);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.data.customer.orderList.map(o => [o.ref, o.itemName, o.status]), [['R-' + String(reqId).padStart(4, '0'), 'If-found fob', 'done']]);
  assert.ok(r.data.customer.tags.some(t => t.code === keys.code), 'its tag came too');
  assert.strictEqual((await call('POST', '/api/customers/' + annId + '/orders', { ref: String(reqId) }, owner)).status, 400, 'already there');
  // moving it to the right account
  r = await call('POST', '/api/customers/' + kimId + '/orders', { ref: 'R-' + reqId }, owner);
  assert.strictEqual(r.data.customer.orderList.length, 1);
  assert.strictEqual((await acct(kim.cookie)).orders.length, 1);
  r = await call('POST', '/api/customers/' + kimId + '/orders', { remove: reqId }, owner);
  assert.strictEqual(r.data.customer.orderList.length, 0);
  assert.strictEqual((await call('POST', '/api/customers/' + kimId + '/orders', { remove: reqId }, owner)).status, 404);
  const log = (await call('GET', '/api/activity', null, owner)).data.activity.map(a => a.text).join('\n');
  assert.match(log, /Put 5-0001 \(Biscuit\) in Kim Park’s account, shared with them/); assert.match(log, /Took 5-0001 \(Biscuit\) out of Kim Park’s account/);
  assert.match(log, /Put R-\d{4} in Kim Park’s account \(it was in Ann Lee’s\), with its tag/);
  // customers can't do any of this
  assert.strictEqual((await fetch(BASE + '/api/customers/' + annId + '/orders', { method: 'POST', headers: { cookie: ann.cookie, 'content-type': 'application/json' }, body: '{"ref":"R-1"}' })).status, 401);
  console.log('account fixing api ok');

  // ---- the dev side
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const p = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/');
  await p.click('[data-view="customers"]'); await p.click('[data-open="cust:' + kimId + '"]');
  await p.waitForSelector('[data-form="ownhere"]');
  // the tag that came with the moved order is still here: take it out first
  assert.match(await p.innerText('#detail'), new RegExp(keys.num));
  await p.click('[data-unown="' + kimId + '"][data-code="' + keys.code + '"]');
  await p.waitForFunction(() => /No tags in this account yet/.test(document.getElementById('detail').innerText));
  // by name, as a gift
  await p.fill('#oh-card', 'biscuit'); await p.selectOption('[data-form="ownhere"] select', 'gift'); await p.click('[data-form="ownhere"] [type=submit]');
  await p.waitForFunction(() => /Biscuit[\s\S]*A gift to hand over/.test(document.getElementById('detail').innerText));
  // a typo says what to do
  await p.fill('#oh-card', '9-9999'); await p.click('[data-form="ownhere"] [type=submit]');
  await p.waitForSelector('#oh-err:not([hidden])'); assert.match(await p.textContent('#oh-err'), /No tag matches/);
  // by number from the suggestions
  await p.fill('#oh-card', keys.num + ' · Keys'); await p.click('[data-form="ownhere"] [type=submit]');
  await p.waitForFunction(n => document.getElementById('detail').innerText.includes(n), keys.num);
  // an order by its number, then out again
  await p.fill('#or-ref', 'R-' + reqId); await p.click('[data-form="orderhere"] [type=submit]');
  await p.waitForSelector('[data-unorder="' + reqId + '"]');
  await p.click('[data-unorder="' + reqId + '"]'); await p.waitForFunction(() => /No orders in this account yet/.test(document.getElementById('detail').innerText));
  // take a tag out
  await p.click('[data-unown="' + kimId + '"][data-code="' + biscuit.code + '"]');
  await p.waitForFunction(() => !/Biscuit/.test(document.getElementById('detail').innerText.split('ORDERS')[0]));
  // from the card's side, the email box suggests accounts
  await p.click('[data-view="cards"]'); await p.click('[data-open="card:' + biscuit.code + '"]');
  assert.deepStrictEqual(await p.$$eval('#own-emails option', o => o.map(x => x.value).sort()), ['ann@example.com', 'kim@example.com']);
  // an order and the tag made from it point at each other, so it's clear they're the same card
  {
    const rv = await S.call('POST', '/api/account/signup', { name: 'Riley Welchel', email: 'riley@example.com', password: 'riley-welchel-26' }, null, null, '10.8.8.8');
    const rq = (await S.call('POST', '/api/requests', { type: 's', name: 'riley', payload: S.K.encode('s', { name: 'riley', links: [{ net: 'ig', v: 'riley' }] }), item: 'card', contact: { name: 'Riley', email: 'riley@example.com' } }, null, rv.cookie, '10.8.8.8')).data;
    const made = (await S.call('POST', '/api/cards', { type: 's', name: 'riley', payload: S.K.encode('s', { name: 'riley', links: [{ net: 'ig', v: 'riley' }] }) }, owner)).data.card;
    const rid = (await S.call('GET', '/api/requests', null, owner)).data.requests.find(r => r.name === 'riley').id;
    await S.call('POST', '/api/requests/' + rid, { status: 'done', cardCode: made.code }, owner);
    const cid = (await S.call('GET', '/api/account/me', null, null, rv.cookie)).data.me.id;
    await p.evaluate(id => { location.hash = 'open=cust:' + id; }, cid);
    await p.waitForFunction(n => document.body.innerText.includes(n + ' · Theirs · made from R-'), made.num);
    await p.waitForFunction(n => new RegExp('Done · its tag is ' + n).test(document.body.innerText), made.num);
    assert.match(await p.innerText('#detail'), /What they asked for and paid for\. Once made, the card itself is under Tags\./);
  }
  await browser.close();
  assert.deepStrictEqual(errors, [], 'no page errors');
  console.log('account fixing pages ok');
})().catch(e => { console.error(e); process.exit(1); });
