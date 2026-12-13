// Sending the same thing twice (Send tapped twice, or a retry after the answer was lost on a bad connection) never makes
// two of it: the same order, the same change request. And customers sharing one Wi-Fi can all order.
// Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { call, K } = require('./stock.test.js');
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const order = (name, extra) => call('POST', '/api/requests', Object.assign({ type: 'p', name, payload: K.encode('p', { name, phone: '5550101000' }), item: 'pettag', contact: { name: 'Ann', phone: '555 010 1000' } }, extra || {}), null, null, '10.11.0.1');
  const a = await order('Rex'), b = await order('Rex');
  assert.deepStrictEqual([a.status, b.status, b.data.ref === a.data.ref, b.data.again], [201, 200, true, true]);
  assert.ok(b.data.claim, 'the repeat still lets this browser claim it');
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.filter(r => r.name === 'Rex').length, 1, 'one order');
  // a different order is a new one, and a dozen people on one Wi-Fi can all order
  for (let i = 0; i < 12; i++) assert.strictEqual((await order('Pet ' + i)).status, 201, 'order ' + i);
  // the same change request twice is one request
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.11.0.2');
  const kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
  const card = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104000' }) }, owner)).data.card;
  await call('POST', '/api/cards/' + card.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  await call('POST', '/api/test/age', { code: card.code, days: 40 }, owner);   // past the free changes
  const pay = { kind: 'change', name: 'Biscuit', payload: K.encode('p', { name: 'Biscuit', phone: '5550104001' }) };
  const c1 = await call('POST', '/api/account/cards/' + card.code + '/request', pay, null, kim.cookie);
  const c2 = await call('POST', '/api/account/cards/' + card.code + '/request', pay, null, kim.cookie);
  assert.deepStrictEqual([c1.status, c2.status, c2.data.ref === c1.data.ref, c2.data.price], [201, 200, true, c1.data.price]);
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.filter(r => r.item === 'change').length, 1);
  console.log('repeats ok');
})().catch(e => { console.error(e); process.exit(1); });
