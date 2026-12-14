// Stock tags: written in Tagsmith ahead of time, asleep until sold, then the buyer's first tap makes their account,
// claims the tag and sets it up on the website. Also customers changing their own pages within the rules.
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
global.window = {}; require('../c/flair.js'); require('../build/kinds.js'); const K = window.EtchwellKinds, FL = window.EtchwellFlair;
async function call(method, path, body, key, cookie, ip) {
  const h = { 'content-type': 'application/json' }; if (key) h.authorization = 'Bearer ' + key; if (cookie) h.cookie = cookie; if (ip) h['cf-connecting-ip'] = ip;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (/ew_s=[^;]+/.exec(r.headers.get('set-cookie') || '') || [''])[0] };
}
module.exports = { call, K, FL };
if (require.main === module) (async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', phone: '555 010 4000', password: 'kim-park-2026' }, null, null, '10.6.0.1');
  const lee = await call('POST', '/api/account/signup', { name: 'Lee Ray', email: 'lee@example.com', password: 'lee-ray-2026' }, null, null, '10.6.0.2');

  // ---- writing stock: a tag of a set kind and product, numbered like any card, asleep
  assert.strictEqual((await call('POST', '/api/stock', { type: 'p', item: 'pettag' })).status, 401);
  assert.strictEqual((await call('POST', '/api/stock', { type: 'x', item: 'pettag' }, dana)).status, 400);
  assert.strictEqual((await call('POST', '/api/stock', { type: 'p', item: 'plusyear' }, dana)).status, 400);
  let r = await call('POST', '/api/stock', { type: 'p', item: 'pettag' }, dana);
  const pet = r.data.stock; assert.deepStrictEqual([r.status, pet.state, pet.num, pet.itemName, pet.createdBy], [201, 'stock', '5-0001', 'Pet tag', 'Dana']);
  const biz = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock;
  const spare = (await call('POST', '/api/stock', { type: 'b', item: 'card' }, owner)).data.stock;
  assert.strictEqual(biz.num, '1-0001');
  // stock isn't a customer card yet: not in the cards list, and its page says it's asleep
  assert.strictEqual((await call('GET', '/api/cards', null, owner)).data.cards.length, 0);
  assert.strictEqual((await call('GET', '/api/stock', null, dana)).data.stock.length, 0, 'not stock until it\'s on a tag');
  for (const x of [pet, biz, spare]) await call('POST', '/api/stock/' + x.code + '/written', {}, dana);
  assert.strictEqual((await call('GET', '/api/stock', null, dana)).data.stock.length, 3);
  r = await call('GET', '/api/card/' + pet.code); assert.deepStrictEqual([r.status, r.data.blank, r.data.type, r.data.itemName], [200, 'stock', 'p', 'Pet tag']);
  assert.strictEqual((await call('POST', '/api/account/setup/' + pet.code, {}, null, kim.cookie)).status, 409, 'can\'t claim before it\'s sold');
  // a single shop card in stock says so (in the shop, every single card is The Card)
  const shopCard = (await call('POST', '/api/stock', { type: 'r', item: 'card' }, owner)).data.stock;
  await call('POST', '/api/stock/' + shopCard.code + '/written', {}, owner);
  assert.deepStrictEqual([shopCard.itemName, /^3-/.test(shopCard.num)], ['Shop card', true]);
  console.log('writing stock ok');
  // a sale sent twice on bad signal (the first answer lost) is recorded once
  {
    const t = (await call('POST', '/api/stock', { type: 't', item: 'tipband' }, owner)).data.stock; await call('POST', '/api/stock/' + t.code + '/written', {}, owner);
    const one = await call('POST', '/api/stock/' + t.code + '/sell', { method: 'cash', clientId: 'ts-abc-12345678' }, owner);
    const two = await call('POST', '/api/stock/' + t.code + '/sell', { method: 'cash', clientId: 'ts-abc-12345678' }, owner);
    assert.deepStrictEqual([one.status, two.status, two.data.again, two.data.sale.id === one.data.sale.id], [200, 200, true, true]);
    assert.strictEqual((await call('POST', '/api/stock/' + t.code + '/sell', { method: 'cash', clientId: 'ts-other-1234567' }, owner)).status, 400, 'a different sale is refused');
    const s1 = await call('POST', '/api/sales', { clientId: 'ts-sale-99887766', product: 'card', qty: 1, price: 2500, customer: 'Bo', paid: true, method: 'cash' }, owner);
    const s2 = await call('POST', '/api/sales', { clientId: 'ts-sale-99887766', product: 'card', qty: 1, price: 2500, customer: 'Bo', paid: true, method: 'cash' }, owner);
    assert.deepStrictEqual([s1.status, s2.status, s2.data.sale.id === s1.data.sale.id], [201, 200, true]);
    assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.filter(x => x.customer === 'Bo').length, 1, 'recorded once');
    await call('POST', '/api/stock/' + t.code + '/unsell', {}, owner);
  }
  console.log('sales sent twice count once ok');

  // ---- selling: records the sale (the seller's split applies) and wakes it up; undo puts it back
  r = await call('POST', '/api/stock/' + pet.code + '/sell', { method: 'cash' }, dana);
  assert.deepStrictEqual([r.data.stock.state, r.data.stock.soldBy, r.data.sale.price, r.data.sale.paid, r.data.sale.product, r.data.sale.customer], ['sold', 'Dana', 1500, true, 'pettag', 'Walk-in']);
  assert.strictEqual((await call('POST', '/api/stock/' + pet.code + '/sell', { method: 'cash' }, dana)).status, 400, 'only once');
  r = await call('POST', '/api/stock/' + biz.code + '/sell', { method: 'cashapp', price: 2000, customer: 'Kim' }, owner);
  assert.strictEqual(r.data.sale.price, 2000);
  await call('POST', '/api/stock/' + spare.code + '/sell', {}, owner);
  assert.strictEqual((await call('POST', '/api/stock/' + spare.code + '/unsell', {}, dana)).status, 403, 'only the seller or the owner');
  r = await call('POST', '/api/stock/' + spare.code + '/unsell', {}, owner); assert.strictEqual(r.data.stock.state, 'stock');
  assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.filter(x => x.customer !== 'Bo').length, 2, 'the undone sale is gone');
  r = await call('GET', '/api/card/' + biz.code); assert.strictEqual(r.data.blank, 'sold');
  console.log('selling ok');

  // ---- first tap: Kim claims it (once), it joins her account and nobody else can take it
  assert.strictEqual((await call('POST', '/api/account/setup/' + biz.code, {})).status, 401);
  r = await call('POST', '/api/account/setup/' + biz.code, {}, null, kim.cookie); assert.deepStrictEqual(r.data, { code: biz.code, type: 'b', item: 'card' });
  assert.strictEqual((await call('POST', '/api/account/setup/' + biz.code, {}, null, kim.cookie)).status, 200, 'again is fine for her');
  assert.strictEqual((await call('POST', '/api/account/setup/' + biz.code, {}, null, lee.cookie)).status, 409, 'not for anyone else');
  assert.ok((await call('GET', '/api/card/' + biz.code, null, null, kim.cookie)).data.mine);
  assert.ok(!(await call('GET', '/api/card/' + biz.code, null, null, lee.cookie)).data.mine);
  assert.strictEqual((await call('GET', '/api/account/cards/' + biz.code, null, null, lee.cookie)).status, 404);
  let mine = (await call('GET', '/api/account/cards/' + biz.code, null, null, kim.cookie)).data.card;
  assert.deepStrictEqual([mine.type, mine.payload, mine.rules.why, mine.rules.free, mine.rules.plusOk], ['b', '', 'setup', true, true], 'a stock tag comes with Profile Plus');
  assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.find(x => x.num === biz.num).customer, 'Kim', 'a name typed at the sale is kept');
  // a half-set-up tag never gets stuck: taken out of the account, it waits for a first tap again; put in another account, it's theirs to finish
  const spare2 = (await call('POST', '/api/stock', { type: 'p', item: 'pettag' }, owner)).data.stock;
  await call('POST', '/api/stock/' + spare2.code + '/sell', { method: 'cash' }, owner);
  await call('POST', '/api/account/setup/' + spare2.code, {}, null, lee.cookie);
  assert.strictEqual((await call('GET', '/api/sales', null, owner)).data.sales.find(x => x.num === spare2.num).customer, 'Lee Ray', 'a walk-in sale gets the buyer\'s name');
  const leeId0 = (await call('GET', '/api/account/me', null, null, lee.cookie)).data.me.id, kimId0 = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
  await call('POST', '/api/cards/' + spare2.code + '/owner', { remove: leeId0 }, owner);
  assert.strictEqual((await call('GET', '/api/card/' + spare2.code)).data.blank, 'sold', 'back to waiting');
  await call('POST', '/api/cards/' + spare2.code + '/owner', { customer: kimId0, role: 'owner' }, owner);
  r = await call('GET', '/api/card/' + spare2.code, null, null, kim.cookie); assert.deepStrictEqual([r.data.blank, r.data.mine], ['claimed', true], 'hers to finish');
  // her account deleted before she finishes: it waits for a first tap again
  const tmp = await call('POST', '/api/account/signup', { name: 'Tia Lane', email: 'tia@example.com', password: 'tia-lane-2026' }, null, null, '10.6.0.3');
  const spare3 = (await call('POST', '/api/stock', { type: 'p', item: 'pettag' }, owner)).data.stock;
  await call('POST', '/api/stock/' + spare3.code + '/sell', { method: 'cash' }, owner);
  await call('POST', '/api/account/setup/' + spare3.code, {}, null, tmp.cookie);
  await call('POST', '/api/account/delete', { password: 'tia-lane-2026' }, null, tmp.cookie);
  assert.strictEqual((await call('GET', '/api/card/' + spare3.code)).data.blank, 'sold');
  console.log('claiming ok');

  // ---- setting it up: her details go live, Plus styles included (it came with Profile Plus); her own photo
  const plain = K.encode('b', { name: 'Kim Park', title: 'Florist', phone: '555 010 4000', links: [], theme: 'c2' });
  const fancy = K.encode('b', { name: 'Kim Park', title: 'Florist', phone: '555 010 4000', links: [], theme: 'c2', fx: 'ef:dust|np:marble' });
  assert.ok(FL.isPlus('ef:dust|np:marble'));
  assert.strictEqual((await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: '' }, null, kim.cookie)).status, 400, 'empty details are refused');
  assert.strictEqual((await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: K.encode('p', { name: 'Rex' }) }, null, kim.cookie)).status, 400, 'the kind is fixed');
  r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: fancy }, null, kim.cookie);
  assert.deepStrictEqual([r.status, r.data.was, r.data.card.state, r.data.card.rules.why], [200, 'setup', '', 'firstday']);
  r = await call('GET', '/api/card/' + biz.code); assert.strictEqual(r.data.payload, fancy, 'Plus styles live straight away, nothing to pay');
  assert.ok(!(await call('GET', '/api/requests', null, owner)).data.requests.some(x => x.item === 'plus'), 'no Profile Plus order for a stock tag');
  assert.ok((await call('GET', '/api/cards', null, owner)).data.cards.some(c => c.code === biz.code), 'a normal card now');
  assert.ok((await call('GET', '/api/stock', null, owner)).data.setUp.some(c => c.code === biz.code), 'listed as set up by the customer');
  // changes on the first day are free
  const plain2 = plain.replace('Florist', 'Head florist');
  r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: plain2 }, null, kim.cookie); assert.strictEqual(r.data.was, 'firstday');
  r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: fancy }, null, kim.cookie); assert.strictEqual(r.data.was, 'firstday');
  let q;
  // her photo
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  let ph = await fetch(BASE + '/api/account/cards/' + biz.code + '/photo', { method: 'POST', headers: { 'content-type': 'image/png', cookie: kim.cookie }, body: png });
  const photo = (await ph.json()).id; assert.ok(/^[A-Z0-9]{12}$/.test(photo));
  assert.strictEqual((await fetch(BASE + '/p/' + photo)).status, 200);
  ph = await fetch(BASE + '/api/account/cards/' + biz.code + '/photo', { method: 'POST', headers: { 'content-type': 'text/html', cookie: kim.cookie }, body: 'x' });
  assert.strictEqual(ph.status, 415);
  ph = await fetch(BASE + '/api/account/cards/' + biz.code + '/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg', cookie: kim.cookie }, body: '<svg onload=alert(1)>' });
  assert.strictEqual(ph.status, 415, 'checked by its bytes');
  const served = await fetch(BASE + '/p/' + photo); assert.deepStrictEqual([served.headers.get('content-type'), served.headers.get('x-content-type-options')], ['image/png', 'nosniff']);
  console.log('setting up ok');

  // ---- after the first day: one free change in the first 30 days, then a $5 change order (Etchwell Unlimited: free)
  const age = days => call('POST', '/api/test/age', { code: biz.code, days });   // test-only: make the card older
  const aged = await age(2);
  if (aged.status === 404) { console.log('(no test clock: skipping the later rules)'); }
  else {
    mine = (await call('GET', '/api/account/cards/' + biz.code, null, null, kim.cookie)).data.card; assert.deepStrictEqual([mine.rules.why, mine.rules.free], ['freechange', true]);
    const v3 = fancy.replace('Florist', 'Owner');
    r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: v3 }, null, kim.cookie); assert.strictEqual(r.data.was, 'freechange');
    r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: v3.replace('Owner', 'Boss') }, null, kim.cookie);
    assert.deepStrictEqual([r.status, r.data.need, r.data.price], [402, 'change', 500]);
    r = await call('POST', '/api/account/cards/' + biz.code + '/request', { kind: 'change', name: 'Kim Park', payload: v3.replace('Owner', 'Boss') }, null, kim.cookie);
    q = (await call('GET', '/api/requests', null, owner)).data.requests[0]; assert.deepStrictEqual([q.item, q.price, q.toApply], ['change', 500, true]);
    // with Etchwell Unlimited, any time
    const kimId = (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id;
    await call('POST', '/api/customers/' + kimId + '/plans', { kind: 'plus', months: 1 }, owner);
    r = await call('PUT', '/api/account/cards/' + biz.code, { name: 'Kim Park', payload: v3.replace('Owner', 'Boss') }, null, kim.cookie); assert.strictEqual(r.data.was, 'plus');
    console.log('later changes ok');
  }

  // ---- a card we made the usual way can be changed by its owner too, by the same rules
  const made = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: '~p~Rex~' }, owner)).data.card;
  const leeId = (await call('GET', '/api/account/me', null, null, lee.cookie)).data.me.id;
  await call('POST', '/api/cards/' + made.code + '/owner', { customer: leeId, role: 'owner' }, owner);
  mine = (await call('GET', '/api/account/cards/' + made.code, null, null, lee.cookie)).data.card; assert.deepStrictEqual([mine.rules.why, mine.rules.plusOk], ['firstday', true]);
  // every style is included: a page with the fancy ones just saves, and nobody can be asked to pay for styles
  const rexFancy = K.encode('p', { name: 'Rex', fx: 'ef:dust|np:marble' });
  r = await call('PUT', '/api/account/cards/' + made.code, { name: 'Rex', payload: rexFancy }, null, lee.cookie); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual((await call('GET', '/api/card/' + made.code)).data.payload, rexFancy);
  r = await call('POST', '/api/account/cards/' + made.code + '/request', { kind: 'plus', name: 'Rex', payload: rexFancy }, null, lee.cookie);
  assert.deepStrictEqual([r.status, /Every style is included/.test(r.data.error)], [400, true]);
  // the Shop plan: changes to shop tags (stands, stickers, shop cards) whenever they like; their other tags keep the usual rules
  const cafe = (await call('POST', '/api/cards', { type: 'r', name: 'Lee Cafe', payload: '~r~Lee_Cafe~~g.page/lee' }, owner)).data.card;
  await call('POST', '/api/cards/' + cafe.code + '/owner', { customer: leeId, role: 'owner' }, owner);
  if ((await call('POST', '/api/test/age', { code: cafe.code, days: 40 })).status !== 404) {
    await call('POST', '/api/test/age', { code: made.code, days: 40 });
    const why = async code => (await call('GET', '/api/account/cards/' + code, null, null, lee.cookie)).data.card.rules.why;
    assert.strictEqual(await why(cafe.code), 'late');
    await call('POST', '/api/customers/' + leeId + '/plans', { kind: 'shop', months: 12 }, owner);
    assert.strictEqual(await why(cafe.code), 'shop');
    r = await call('PUT', '/api/account/cards/' + cafe.code, { name: 'Lee Cafe', payload: '~r~Lee_Cafe~New_menu~g.page/lee' }, null, lee.cookie); assert.deepStrictEqual([r.status, r.data.was], [200, 'shop']);
    assert.strictEqual(await why(made.code), 'late', 'a pet tag isn\'t a shop tag');
    console.log('shop plan ok');
  }
  // a shared tag can't be changed by the person it's shared with
  await call('POST', '/api/cards/' + made.code + '/owner', { customer: (await call('GET', '/api/account/me', null, null, kim.cookie)).data.me.id, role: 'shared' }, owner);
  assert.strictEqual((await call('GET', '/api/account/cards/' + made.code, null, null, kim.cookie)).status, 404);
  // fun stock goes through its page while asleep
  const fun = (await call('POST', '/api/stock', { type: 'u', item: 'fun' }, owner)).data.stock;
  const go = await fetch(BASE + '/go/' + fun.code, { redirect: 'manual' }); assert.strictEqual(go.headers.get('location'), '/c/?k=' + fun.code);
  // a photo for an order, from Build your card: images only, and a few a day from one connection
  const op = async (type, body, ip) => (await fetch(BASE + '/api/order-photo', { method: 'POST', headers: { 'content-type': type, 'cf-connecting-ip': ip }, body })).status;
  assert.strictEqual(await op('text/html', '<b>x</b>', '10.6.9.1'), 415);
  assert.strictEqual(await op('image/png', png, '10.6.9.1'), 201);
  for (let i = 0; i < 40; i++) await op('image/png', png, '10.6.9.2');
  assert.strictEqual(await op('image/png', png, '10.6.9.2'), 429, 'a limit per connection');
  // the backup holds accounts' tags, free cards, stock and deleted numbers, and no secrets
  const dump = (await call('GET', '/api/export', null, owner)).data;
  assert.ok(dump.freeCards && dump.deletedCards && dump.taps && dump.owners.length, 'everything in the backup');
  assert.ok(dump.cards.some(c => c.state === 'stock' && c.item), 'stock tags with their kind');
  assert.ok(!/pbkdf2|"pass"|"claim"|token_hash|key_hash/.test(JSON.stringify(dump)), 'no secrets in the backup');
  console.log('stock api ok');
})().catch(e => { console.error(e); process.exit(1); });
