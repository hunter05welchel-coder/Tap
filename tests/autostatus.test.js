// Things that happen by themselves: a made tag is marked delivered on its first real tap (not yours, not right after
// writing it, not Tagsmith opening it); a few days later the customer is asked once for a review; and every morning the
// owner gets one summary of what's waiting, or nothing when nothing is.
const assert = require('assert');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 25; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject)); if (m) return m; await wait(150); } return null; };
const tap = async (code, headers) => (await fetch(BASE + '/api/card/' + code, { headers: Object.assign({ 'cf-connecting-ip': '10.95.0.9' }, headers || {}) })).status;
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const verify = async email => { let vm; for (let i = 0; i < 30 && !vm; i++) { vm = (await mails()).filter(x => x.to[0] === email && /#verify=/.test(x.text)).pop(); if (!vm) await wait(150); } await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] }); };
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter W', email: 'hunter@example.com', password: 'hunter-w-2026' }, null, null, '10.95.0.5');
  await verify('hunter@example.com');
  await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id + '/me', { on: true }, owner);
  // nothing waiting: no morning alert
  assert.strictEqual((await call('POST', '/api/test/daily', {})).data.summary, null);
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.95.0.1');
  await verify('kim@example.com');
  const o = await call('POST', '/api/requests', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.95.0.1');
  const card = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: K.encode('p', { name: 'Rex', phone: '5550101000' }) }, owner)).data.card;
  await call('POST', '/api/requests/1', { status: 'done', cardCode: card.code }, owner);
  const sale = (await call('POST', '/api/sales', { clientId: 'tagsmith-sale-0001', cardCode: card.code, product: 'pettag', qty: 1, price: 1500, customer: 'Kim Park', paid: true, method: 'cash', requestId: 1 }, owner)).data.sale;
  const status = async () => (await call('GET', '/api/sales', null, owner)).data.sales.find(x => x.id === sale.id).status;
  assert.strictEqual(await status(), 'made');
  // tapped right after writing it (you checking it): still made
  assert.strictEqual(await tap(card.code), 200); assert.strictEqual(await status(), 'made');
  await call('POST', '/api/test/age', { sale: sale.id, days: 1 });
  // Tagsmith opening it (your key), or you tapping it while logged in to your own account: still made, and no tap counted
  assert.strictEqual(await tap(card.code, { authorization: 'Bearer ' + owner }), 200);
  assert.strictEqual(await tap(card.code, { cookie: hunter.cookie }), 200);
  assert.strictEqual(await status(), 'made');
  // the customer's first tap: delivered
  assert.strictEqual(await tap(card.code), 200);
  assert.strictEqual(await status(), 'done');
  const log = (await call('GET', '/api/activity', null, owner)).data;
  assert.ok(JSON.stringify(log).includes('delivered: its first tap'), 'logged');
  console.log('delivered by tap ok');

  // ---- a few days on: asked once for a review
  await call('POST', '/api/test/age', { sale: sale.id, days: 4 });
  await fetch(MOCK + '/clear', { method: 'POST' });
  assert.strictEqual((await call('POST', '/api/test/daily', {})).data.asked, 1);
  const ask = await mailTo('kim@example.com', /How's your Etchwell tag/);
  assert.ok(ask && /\/account\/#review/.test(ask.text));
  assert.strictEqual((await call('POST', '/api/test/daily', {})).data.asked, 0, 'only once');
  console.log('review ask ok');

  // ---- the morning summary: what's waiting, in one alert
  await call('POST', '/api/requests', { type: 'p', name: 'Mo', payload: K.encode('p', { name: 'Mo', phone: '5550102000' }), item: 'pettag', contact: { name: 'Kim Park', email: 'kim@example.com' } }, null, kim.cookie, '10.95.0.1');
  await call('POST', '/api/paid-claim', { ref: 'R-0002' }, null, kim.cookie);
  await call('POST', '/api/contact', { name: 'Al', email: 'al@example.com', topic: 'other', message: 'Do you make keychains in blue?' }, null, null, '10.95.0.7');
  await fetch(MOCK + '/clear', { method: 'POST' });
  const sum = (await call('POST', '/api/test/daily', {})).data.summary;
  assert.deepStrictEqual(sum, { title: 'Good morning: 1 payment to check', body: '1 payment to check · 1 order to make · 1 message to answer.' });
  assert.ok(await mailTo('hunter@example.com', /Good morning: 1 payment to check/));
  console.log('autostatus ok');
})().catch(e => { console.error(e); process.exit(1); });
