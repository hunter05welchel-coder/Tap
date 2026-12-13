// Tests for the etchwelltap.com card server, run against `wrangler dev` (a local copy of Cloudflare).
const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const call = async (method, path, { key, body, raw, type, ip } = {}) => {
  const headers = {}; if (key) headers.authorization = 'Bearer ' + key; if (ip) headers['cf-connecting-ip'] = ip;
  if (body !== undefined) headers['content-type'] = 'application/json'; if (raw) headers['content-type'] = type;
  const r = await fetch(BASE + path, { method, headers, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || ''; const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, data, headers: r.headers };
};
(async () => {
  let r = await call('GET', '/api/health'); assert.deepStrictEqual(r.data, { ok: true, ready: false });
  // nobody can do anything without a key
  assert.strictEqual((await call('GET', '/api/cards')).status, 401);
  assert.strictEqual((await call('GET', '/api/cards', { key: 'ew_' + 'A'.repeat(32) })).status, 401);
  assert.strictEqual((await call('POST', '/api/cards', { body: { type: 'b', name: 'x', payload: 'x' } })).status, 401);
  // setup: needs a name, then makes the owner, then closes for good
  assert.strictEqual((await call('POST', '/api/setup', { body: { name: ' ' } })).status, 400);
  r = await call('POST', '/api/setup', { body: { name: 'Hunter' } }); assert.strictEqual(r.status, 200);
  const owner = r.data.key; assert.match(owner, /^ew_[A-Z2-9]{32}$/); assert.strictEqual(r.data.me.role, 'owner');
  r = await call('POST', '/api/setup', { body: { name: 'Mallory' } }); assert.strictEqual(r.status, 409);
  assert.deepStrictEqual((await call('GET', '/api/health')).data, { ok: true, ready: true });
  assert.strictEqual((await call('GET', '/api/me', { key: owner })).data.me.name, 'Hunter');
  // cards: each type numbers on its own, starting at 0001
  const make = (key, type, name, payload) => call('POST', '/api/cards', { key, body: { type, name, payload } });
  r = await make(owner, 'b', 'Ann Lee', 'Ann_Lee~Owner~Ann_Cafe~386_555_0100~~~~~~~~~~~'); assert.strictEqual(r.status, 201);
  const ann = r.data.card; assert.strictEqual(ann.num, '1-0001'); assert.match(ann.code, /^[A-Z2-9]{10}$/); assert.deepStrictEqual(ann.edits, []);
  assert.strictEqual((await make(owner, 'b', 'Ben', 'Ben~~~~~~~~~~~~~~')).data.card.num, '1-0002');
  assert.strictEqual((await make(owner, 'm', 'Cal', '~m~Cal~1990~Peanuts~~~~~~~')).data.card.num, '4-0001');
  for (const [t, d] of [['s', 2], ['r', 3], ['p', 5], ['f', 6], ['t', 7], ['g', 8]]) assert.strictEqual((await make(owner, t, 'K' + t, '~' + t + '~K~')).data.card.num, d + '-0001');
  // bad input is refused
  assert.strictEqual((await make(owner, 'z', 'X', 'x')).status, 400);
  assert.strictEqual((await make(owner, 'b', '', 'x')).status, 400);
  assert.strictEqual((await make(owner, 'b', 'X', '')).status, 400);
  assert.strictEqual((await make(owner, 'b', 'X', 'a'.repeat(16001))).status, 400);
  assert.strictEqual((await make(owner, 'b', 'X'.repeat(121), 'x')).status, 400);
  // twenty saves at the same moment still get twenty different numbers
  const burst = await Promise.all(Array.from({ length: 20 }, (_, i) => make(owner, 'g', 'Gift ' + i, '~g~Gift~')));
  const nums = burst.map(x => x.data.card.num); assert.strictEqual(new Set(nums).size, 20); assert.ok(nums.every(n => /^8-00(0[2-9]|1\d|2[01])$/.test(n)), nums.join());
  // anyone with the card's code can read it; nothing else is shown
  r = await call('GET', '/api/card/' + ann.code); assert.deepStrictEqual(r.data, { type: 'b', payload: 'Ann_Lee~Owner~Ann_Cafe~386_555_0100~~~~~~~~~~~', save: 'login' });   // and that it can be saved to an account
  assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
  assert.strictEqual((await call('GET', '/api/card/ZZZZZZZZZZ')).status, 404);
  assert.strictEqual((await call('GET', '/api/card/bad')).status, 404);
  // edits show up straight away and are counted for the 30-day free-change rule
  r = await call('PUT', '/api/cards/' + ann.code, { key: owner, body: { name: 'Ann Lee', payload: 'Ann_Lee~Owner~Ann_Cafe~386_555_0199~~~~~~~~~~~' } });
  assert.strictEqual(r.data.card.edits.length, 1); assert.strictEqual(r.data.card.updatedBy, 'Hunter');
  assert.match((await call('GET', '/api/card/' + ann.code)).data.payload, /0199/);
  r = await call('PUT', '/api/cards/' + ann.code, { key: owner, body: { name: 'Ann Lee', payload: 'Ann_Lee~Owner~Ann_Cafe~386_555_0199~~~~~~~~~~~' } });
  assert.strictEqual(r.data.same, true); assert.strictEqual(r.data.card.edits.length, 1, 'saving with no change does not count as a change');
  assert.strictEqual((await call('PUT', '/api/cards/ZZZZZZZZZZ', { key: owner, body: { name: 'a', payload: 'b' } })).status, 404);
  // team: the owner adds a person, who gets their own key
  r = await call('POST', '/api/people', { key: owner, body: { name: 'Dana' } }); assert.strictEqual(r.status, 201);
  let dana = r.data.key; const danaId = r.data.person.id; assert.strictEqual(r.data.person.role, 'staff'); assert.notStrictEqual(dana, owner);
  assert.strictEqual((await call('GET', '/api/me', { key: dana })).data.me.name, 'Dana');
  r = await make(dana, 'b', 'Eve', 'Eve~~~~~~~~~~~~~~'); assert.strictEqual(r.data.card.num, '1-0003');
  r = await call('PUT', '/api/cards/' + r.data.card.code, { key: dana, body: { name: 'Eve', payload: 'Eve~Chef~~~~~~~~~~~~~' } }); assert.strictEqual(r.data.card.updatedBy, 'Dana');
  // staff can't manage the team, switch cards off, or export
  assert.strictEqual((await call('GET', '/api/people', { key: dana })).status, 403);
  assert.strictEqual((await call('POST', '/api/people', { key: dana, body: { name: 'X' } })).status, 403);
  assert.strictEqual((await call('POST', '/api/cards/' + ann.code + '/off', { key: dana })).status, 403);
  assert.strictEqual((await call('GET', '/api/export', { key: dana })).status, 403);
  // the owner switches a card off: the public sees it's not active; on again restores it
  r = await call('POST', '/api/cards/' + ann.code + '/off', { key: owner }); assert.strictEqual(r.data.card.off, true);
  r = await call('GET', '/api/card/' + ann.code); assert.strictEqual(r.status, 410); assert.deepStrictEqual(r.data, { off: true });
  await call('POST', '/api/cards/' + ann.code + '/on', { key: owner }); assert.strictEqual((await call('GET', '/api/card/' + ann.code)).status, 200);
  // switching a person off stops their key at once; a new key brings them back, and the old key stays dead
  await call('POST', '/api/people/' + danaId + '/off', { key: owner });
  assert.strictEqual((await call('GET', '/api/me', { key: dana })).status, 401);
  r = await call('POST', '/api/people/' + danaId + '/newkey', { key: owner }); const dana2 = r.data.key;
  assert.strictEqual((await call('GET', '/api/me', { key: dana2 })).status, 200); assert.strictEqual((await call('GET', '/api/me', { key: dana })).status, 401);
  const ownerId = (await call('GET', '/api/me', { key: owner })).data.me.id;
  assert.strictEqual((await call('POST', '/api/people/' + ownerId + '/off', { key: owner })).status, 400, 'the owner key can never be switched off');
  r = await call('GET', '/api/people', { key: owner }); assert.deepStrictEqual(r.data.people.map(p => [p.name, p.role, !!p.offAt]), [['Hunter', 'owner', false], ['Dana', 'staff', false]]);
  assert.ok(!JSON.stringify(r.data).includes('key_hash'));
  // photos: upload, then anyone can load it; wrong types and huge files are refused
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf00000301010018dd8db40000000049454e44ae426082', 'hex');
  r = await call('POST', '/api/photos', { key: dana2, raw: png, type: 'image/png' }); assert.strictEqual(r.status, 201);
  assert.match(r.data.url, /\/p\/[A-Z2-9]{12}$/);
  const pic = await fetch(r.data.url.replace(/^https?:\/\/[^/]+/, BASE)); assert.strictEqual(pic.status, 200); assert.strictEqual(pic.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await pic.arrayBuffer()).equals(png)); assert.match(pic.headers.get('cache-control'), /immutable/);
  assert.strictEqual((await call('POST', '/api/photos', { key: dana2, raw: Buffer.from('hi'), type: 'text/plain' })).status, 415);
  assert.strictEqual((await call('POST', '/api/photos', { key: dana2, raw: Buffer.from('<html><script>alert(1)</script>'), type: 'image/png' })).status, 415, 'not a photo, whatever it says');
  assert.strictEqual((await call('POST', '/api/photos', { key: dana2, raw: Buffer.alloc(1500001), type: 'image/jpeg' })).status, 413);
  assert.strictEqual((await call('POST', '/api/photos', { raw: png, type: 'image/png' })).status, 401);
  assert.strictEqual((await fetch(BASE + '/p/ZZZZZZZZZZZZ')).status, 404);
  // the list for syncing phones, and the owner's export
  r = await call('GET', '/api/cards', { key: dana2 }); assert.strictEqual(r.data.cards.length, 30); assert.ok(r.data.cards.every(c => c.code && c.num && c.payload));
  r = await call('GET', '/api/export', { key: owner }); assert.strictEqual(r.data.cards.length, 30); assert.strictEqual(r.data.changes.length, 34); assert.ok(!JSON.stringify(r.data).includes('key_hash'));

  // ---- requests from the website's Build your card page
  const send = body => call('POST', '/api/requests', { body });
  const good = { type: 'b', name: 'Zoe Park', payload: 'Zoe_Park~Florist~~~~~~~~~~c2', contact: { name: 'Zoe', phone: '386 555 0123', email: '' }, note: 'Two cards please', wantsPhoto: true };
  r = await send(good); assert.strictEqual(r.status, 201); assert.match(r.data.ref, /^R-\d{4}$/); const zoeRef = r.data.ref;
  // what's missing is explained; nothing is saved
  assert.match((await send({ ...good, type: 'zz' })).data.error, /Choose what/);
  assert.match((await send({ ...good, name: ' ' })).data.error, /name for the card/);
  assert.match((await send({ ...good, payload: '' })).data.error, /too long/);
  assert.match((await send({ ...good, contact: { name: '', phone: '3865550123' } })).data.error, /Add your name/);
  assert.match((await send({ ...good, contact: { name: 'Zoe', phone: '12', email: 'nope' } })).data.error, /phone number or email/);
  assert.strictEqual((await send({ ...good, contact: { name: 'Zoe', phone: '', email: 'zoe@flowers.com' } })).status, 201, 'an email alone is enough');
  assert.strictEqual((await send('not json')).status, 400);
  // a spam robot fills the hidden field: told it worked, but nothing is saved
  r = await send({ ...good, website: 'http://spam.example' }); assert.strictEqual(r.status, 201); assert.strictEqual(r.data.ref, 'R-0000');
  // only the shop can read requests
  assert.strictEqual((await call('GET', '/api/requests')).status, 401);
  r = await call('GET', '/api/requests', { key: owner }); assert.strictEqual(r.data.requests.length, 2);
  const zoe = r.data.requests.find(x => x.ref === zoeRef);
  assert.deepStrictEqual([zoe.status, zoe.name, zoe.contact.phone, zoe.note, zoe.wantsPhoto, zoe.type], ['new', 'Zoe Park', '386 555 0123', 'Two cards please', true, 'b']);
  assert.ok(!('sender' in zoe), 'the hashed connection id is never shown');
  // a team member can move it along; the card's code is recorded
  r = await call('POST', '/api/requests/' + zoe.id, { key: dana2, body: { status: 'doing', cardCode: ann.code } }); assert.deepStrictEqual([r.data.request.status, r.data.request.statusBy, r.data.request.cardCode], ['doing', 'Dana', ann.code]);
  r = await call('POST', '/api/requests/' + zoe.id, { key: owner, body: { status: 'done' } }); assert.deepStrictEqual([r.data.request.status, r.data.request.cardCode], ['done', ann.code]);
  assert.strictEqual((await call('POST', '/api/requests/' + zoe.id, { key: owner, body: { status: 'eaten' } })).status, 400);
  assert.strictEqual((await call('POST', '/api/requests/99999', { key: owner, body: { status: 'done' } })).status, 404);
  assert.strictEqual((await call('POST', '/api/requests/' + zoe.id, { body: { status: 'done' } })).status, 401);
  // the same order sent again is the same order (a double tap, or a retry on a bad connection)
  assert.strictEqual((await send({ ...good, name: 'Twice' })).status, 201);
  r = await send({ ...good, name: 'Twice' }); assert.deepStrictEqual([r.status, r.data.again], [200, true]);
  // plenty an hour from one connection (customers at an event share Wi-Fi), then a polite stop
  for (let i = 0; i < 22; i++) assert.strictEqual((await send({ ...good, name: 'Card ' + i })).status, 201, 'order ' + i);
  r = await send({ ...good, name: 'One too many' }); assert.strictEqual(r.status, 429); assert.match(r.data.error, /Wait a little/);
  assert.strictEqual((await call('GET', '/api/export', { key: owner })).data.requests.length, 25);

  // ---- sales, the 80/20 split, payments, settings and the activity log
  r = await call('GET', '/api/settings', { key: dana2 }); assert.strictEqual(r.data.share, 20); assert.strictEqual(r.data.products.length, 21);
  const sale = (key, body) => call('POST', '/api/sales', { key, body });
  const eveCode = (await call('GET', '/api/cards', { key: owner })).data.cards.find(c => c.name === 'Eve').code;
  // Dana sells Eve's card for $25 cash: she keeps $20, Hunter is due $5
  r = await sale(dana2, { cardCode: eveCode, product: 'card', qty: 1, price: 2500, customer: 'Eve', paid: true, method: 'cash' }); assert.strictEqual(r.status, 201);
  const eveSale = r.data.sale; assert.deepStrictEqual([eveSale.num, eveSale.status, eveSale.share, eveSale.ownerPart, eveSale.sellerPart, eveSale.sellerName], ['1-0003', 'made', 20, 500, 2000, 'Dana']);
  // three stickers, not paid yet: an order of its own, numbered in the 9 series
  r = await sale(dana2, { product: 'sticker', qty: 3, price: 2500, customer: 'Rosa Cafe', paid: false, method: '' }); const stickers = r.data.sale;
  assert.deepStrictEqual([stickers.num, stickers.status, stickers.ownerPart, stickers.cardCode], ['9-0001', 'todo', 0, '']);
  // Hunter's own sale is all his
  r = await sale(owner, { cardCode: ann.code, product: 'card', qty: 1, price: 2500, customer: 'Ann Lee', paid: true, method: 'cashapp' }); assert.deepStrictEqual([r.data.sale.share, r.data.sale.ownerPart, r.data.sale.sellerPart], [100, 2500, 0]);
  // bad entries are refused with a reason
  for (const [b, msg] of [[{ product: 'nope', qty: 1, price: 1, customer: 'X' }, /Choose a product/], [{ product: 'card', qty: 0, price: 1, customer: 'X' }, /how many/], [{ product: 'card', qty: 1, price: -5, customer: 'X' }, /price/], [{ product: 'card', qty: 1, price: 1.5, customer: 'X' }, /price/], [{ product: 'card', qty: 1, price: 100, customer: 'X', method: 'gold' }, /payment method/], [{ product: 'card', qty: 1, price: 100, customer: ' ' }, /customer/]])
    assert.match((await sale(dana2, b)).data.error, msg);
  assert.strictEqual((await sale(dana2, { cardCode: 'ZZZZZZZZZZ', product: 'card', qty: 1, price: 1, customer: 'X' })).status, 404);
  assert.strictEqual((await sale(undefined, { product: 'card', qty: 1, price: 1, customer: 'X' })).status, 401);
  // everyone sees their own orders; the owner sees all of them
  assert.strictEqual((await call('GET', '/api/sales', { key: dana2 })).data.sales.length, 2);
  assert.strictEqual((await call('GET', '/api/sales', { key: owner })).data.sales.length, 3);
  const annSaleId = (await call('GET', '/api/sales', { key: owner })).data.sales.find(x => x.customer === 'Ann Lee').id;
  assert.strictEqual((await call('PUT', '/api/sales/' + annSaleId, { key: dana2, body: { paid: false } })).status, 404, 'staff cannot touch other people\'s orders');
  // Rosa pays by Cash App: now $5 of that is Hunter's
  r = await call('PUT', '/api/sales/' + stickers.id, { key: dana2, body: { paid: true, method: 'cashapp', status: 'done' } });
  assert.deepStrictEqual([r.data.sale.paid, r.data.sale.method, r.data.sale.status, r.data.sale.ownerPart, !!r.data.sale.paidAt, !!r.data.sale.madeAt], [true, 'cashapp', 'done', 500, true, true]);
  // a replacement within the year is free; changes to the card after it was made are counted
  r = await call('POST', '/api/sales/' + eveSale.id + '/replacement', { key: dana2 }); assert.deepStrictEqual(r.data.sale.replacements.map(x => [x.free, x.by]), [[true, 'Dana']]);
  await call('PUT', '/api/cards/' + eveCode, { key: dana2, body: { name: 'Eve', payload: 'Eve~Head_Chef~~~~~~~~~~~~~' } });
  assert.strictEqual((await call('GET', '/api/sales', { key: dana2 })).data.sales.find(x => x.id === eveSale.id).editsSinceMade.length, 1);
  // money: Dana sold 4 items for $50, keeps $40, owes Hunter $10
  r = await call('GET', '/api/money', { key: dana2 }); assert.deepStrictEqual([r.data.me.sold, r.data.me.collected, r.data.me.theirs, r.data.me.yours, r.data.me.received, r.data.me.owes], [4, 5000, 4000, 1000, 0, 1000]);
  assert.ok(!('team' in r.data), 'staff see only their own money');
  r = await call('GET', '/api/money', { key: owner }); const danaLine = r.data.team.find(x => x.name === 'Dana');
  assert.deepStrictEqual([danaLine.owes, r.data.totals.yours, r.data.totals.owed, r.data.totals.teamKept], [1000, 3500, 1000, 4000]);
  // Dana pays Hunter $6: $4 still owed
  assert.strictEqual((await call('POST', '/api/payments', { key: dana2, body: { person: danaId, amount: 600 } })).status, 403);
  assert.match((await call('POST', '/api/payments', { key: owner, body: { person: danaId, amount: 0 } })).data.error, /how much/);
  assert.match((await call('POST', '/api/payments', { key: owner, body: { person: ownerId, amount: 100 } })).data.error, /who paid/);
  r = await call('POST', '/api/payments', { key: owner, body: { person: danaId, amount: 600, note: 'cash at lunch' } }); assert.strictEqual(r.data.ledger.owes, 400);
  assert.strictEqual((await call('GET', '/api/money', { key: dana2 })).data.payments[0].amount, 600);
  // the owner changes the split: new sales use it, old ones keep theirs
  assert.strictEqual((await call('PUT', '/api/settings', { key: dana2, body: { share: 50, products: [] } })).status, 403);
  assert.match((await call('PUT', '/api/settings', { key: owner, body: { share: 101, products: [{ id: 'card', name: 'Card', price: 1 }] } })).data.error, /whole number/);
  r = await call('PUT', '/api/settings', { key: owner, body: { share: 25, products: [{ id: 'card', name: 'The Card', price: 3000 }, { id: 'sticker', name: 'Tap sticker', price: 1000 }] } }); assert.strictEqual(r.data.share, 25);
  r = await sale(dana2, { product: 'card', qty: 1, price: 3000, customer: 'Gus', paid: true, method: 'cash' }); assert.deepStrictEqual([r.data.sale.share, r.data.sale.ownerPart], [25, 750]);
  assert.strictEqual((await call('GET', '/api/money', { key: dana2 })).data.ownerName, 'Hunter');
  // a product taken off sale keeps its name on old orders but can't be picked for new ones
  r = await call('PUT', '/api/settings', { key: owner, body: { share: 25, products: [{ id: 'card', name: 'The Card', price: 3000 }, { id: 'sticker', name: 'Tap sticker', price: 1000, hidden: true }] } }); assert.strictEqual(r.data.products[1].hidden, true);
  assert.match((await sale(dana2, { product: 'sticker', qty: 1, price: 1000, customer: 'Z' })).data.error, /Choose a product/);
  assert.strictEqual((await call('PUT', '/api/sales/' + stickers.id, { key: dana2, body: { note: 'left at the till' } })).data.sale.note, 'left at the till');
  assert.match((await call('PUT', '/api/settings', { key: owner, body: { share: 25, products: [{ id: 'card', name: 'A', price: 1, hidden: true }] } })).data.error, /at least one/);
  assert.match((await call('PUT', '/api/settings', { key: owner, body: { share: 25, products: [{ id: 'card', name: 'A', price: 1 }, { id: 'card', name: 'B', price: 1 }] } })).data.error, /same id/);
  assert.strictEqual((await call('GET', '/api/sales', { key: dana2 })).data.sales.find(x => x.id === eveSale.id).share, 20);
  // the activity log: the owner sees everything, staff see what they did
  const act = (await call('GET', '/api/activity', { key: owner })).data.activity.map(a => a.by + ': ' + a.text);
  for (const re of [/Hunter: Hunter set up the shop/, /Hunter: Added Dana to the team/, /Dana: Sold Tap sticker|Dana: Sold 3 × Tap sticker/, /Dana: Order 9-0001 \(Rosa Cafe\) marked paid/, /Hunter: Dana paid you \$6\.00/, /Hunter: Changed prices/, /Dana: Changed card 1-0003/, /Hunter: Switched off card 1-0001/, /Dana: Started request/]) assert.ok(act.some(a => re.test(a)), 'activity has ' + re);
  const danaAct = (await call('GET', '/api/activity', { key: dana2 })).data.activity; assert.ok(danaAct.length > 0 && danaAct.every(a => a.by === 'Dana'));
  r = await call('GET', '/api/export', { key: owner }); assert.ok(r.data.sales.length === 4 && r.data.payments.length === 1 && r.data.activity.length > 10 && r.data.settings.share === 25);

  let st0;
  // ---- fun tags: each tap goes through /go/CODE and is sent straight on
  const go = async code => { const res = await fetch(BASE + '/go/' + code, { redirect: 'manual' }); return [res.status, res.headers.get('location'), res.headers.get('cache-control')]; };
  const fun = async (mode, extra = '') => (await call('POST', '/api/cards', { key: owner, body: { type: 'u', name: 'Jake fob', payload: '~u~Jake_fob~fob~' + mode + extra } })).data.card;
  r = await call('GET', '/api/fun'); assert.deepStrictEqual(r.data, { rick: true, random: false }, 'the Rickroll comes set; random pranks wait for links');
  const own = await fun('link', '~https://open.spotify.com/playlist/abc%3Fsi%3D1'); assert.match(own.num, /^0-0001$/, 'fun tags are numbered 0-');
  assert.deepStrictEqual(await go(own.code), [302, 'https://open.spotify.com/playlist/abc?si=1', 'no-store']);
  const bare = await fun('link', '~youtu.be/dQw4w9WgXcQ'); assert.strictEqual((await go(bare.code))[1], 'https://youtu.be/dQw4w9WgXcQ', 'a link with no https gets it');
  const rick = await fun('rick'); assert.strictEqual((await go(rick.code))[1], 'https://youtube.com/shorts/_6HzLIJPH2A');
  const rnd = await fun('random'); assert.strictEqual((await go(rnd.code))[1], '/c/?k=' + rnd.code + '&wait=1', 'a pick with no links yet says it is almost ready');
  const msg = await fun('msg', '~~You_have_been_tapped!~Sam'); assert.strictEqual((await go(msg.code))[1], '/c/?k=' + msg.code);
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'not a link', 'ftp://x.com/file']) {
    const t = await fun('link', '~' + encodeURIComponent(bad)); assert.strictEqual((await go(t.code))[1], '/c/?k=' + t.code + '&wait=1', 'never sends a tap to ' + bad);
  }
  assert.strictEqual((await go(ann.code))[1], '/c/?k=' + ann.code, 'a normal card through /go/ opens its page');
  assert.strictEqual((await go('nope'))[1], '/c/?k=nope');
  await call('POST', '/api/cards/' + own.code + '/off', { key: owner }); assert.strictEqual((await go(own.code))[1], '/c/?k=' + own.code, 'switched off: its page says so');
  await call('POST', '/api/cards/' + own.code + '/on', { key: owner });
  // the owner sets the picks; every tag follows on its next tap
  st0 = (await call('GET', '/api/settings', { key: owner })).data;
  assert.match((await call('PUT', '/api/settings', { key: owner, body: Object.assign({}, st0, { fun: { rick: 'javascript:alert(1)', random: [] } }) })).data.error, /Rickroll link/);
  assert.match((await call('PUT', '/api/settings', { key: owner, body: Object.assign({}, st0, { fun: { rick: '', random: ['https://youtu.be/a', 'nope'] } }) })).data.error, /prank link.*nope/);
  assert.strictEqual((await call('PUT', '/api/settings', { key: dana2, body: Object.assign({}, st0, { fun: { rick: '', random: [] } }) })).status, 403);
  r = await call('PUT', '/api/settings', { key: owner, body: Object.assign({}, st0, { fun: { rick: 'youtube.com/shorts/NEW', random: ['https://youtu.be/one', 'youtu.be/two'] } }) });
  assert.deepStrictEqual(r.data.fun, { rick: 'https://youtube.com/shorts/NEW', random: ['https://youtu.be/one', 'https://youtu.be/two'] });
  assert.strictEqual((await go(rick.code))[1], 'https://youtube.com/shorts/NEW');
  const seen = new Set(); for (let i = 0; i < 30; i++) seen.add((await go(rnd.code))[1]);
  assert.deepStrictEqual([...seen].sort(), ['https://youtu.be/one', 'https://youtu.be/two'], 'random picks from the list');
  assert.deepStrictEqual((await call('GET', '/api/fun')).data, { rick: true, random: true });
  await call('PUT', '/api/settings', { key: owner, body: Object.assign({}, st0, { fun: { rick: '', random: [] } }) });
  assert.deepStrictEqual((await call('GET', '/api/fun')).data, { rick: false, random: false }, 'an empty pick stops being offered');
  assert.strictEqual((await go(rick.code))[1], '/c/?k=' + rick.code + '&wait=1');
  // a fun tag sells as a Fun tag, and the website can send fun tag requests
  assert.strictEqual((await call('GET', '/api/settings', { key: owner })).data.products.find(x => x.id === 'fun').price, 1500, 'new products appear even after prices were saved');
  r = await call('POST', '/api/sales', { key: dana2, body: { cardCode: rick.code, product: 'fun', qty: 1, price: 1500, customer: 'Jake', paid: true, method: 'cash' } }); assert.deepStrictEqual([r.status, r.data.sale.num], [201, '0-0003']);
  r = await call('POST', '/api/requests', { body: { type: 'u', name: 'Gym playlist', payload: '~u~Gym_playlist~band~link~https://open.spotify.com/x', contact: { name: 'Lee', phone: '386 555 0123' } }, ip: '10.9.9.9' });
  assert.strictEqual(r.status, 201);
  // ---- what they are ordering: the website shows the products and each request says which one and how many
  r = await call('GET', '/api/products'); assert.ok(r.data.products.some(x => x.id === 'fun' && x.price === 1500) && r.data.products.every(x => Object.keys(x).join() === 'id,name,price'), 'public product list');
  const order = (extra, ip) => call('POST', '/api/requests', { body: Object.assign({ type: 'r', name: 'Rosa Cafe', payload: '~r~Rosa_Cafe~~g.page/rosa', contact: { name: 'Rosa', phone: '386 555 0144' } }, extra), ip });
  r = await order({ item: 'stand', qty: 3 }, '10.7.0.1'); assert.strictEqual(r.status, 201);
  assert.match((await order({ item: 'yacht' }, '10.7.0.2')).data.error, /Choose what you would like to order/);
  assert.match((await order({ item: 'stand', qty: 0 }, '10.7.0.3')).data.error, /how many/);
  assert.match((await order({ item: 'stand', qty: 2.5 }, '10.7.0.4')).data.error, /how many/);
  const stand = (await call('GET', '/api/requests', { key: owner })).data.requests.find(x => x.ref === r.data.ref);
  assert.deepStrictEqual([stand.item, stand.itemName, stand.qty], ['stand', 'Counter stand', 3]);
  assert.ok((await call('GET', '/api/activity', { key: owner })).data.activity.some(a => /from Rosa on the website: 3 × Counter stand/.test(a.text)));
  r = await order({}, '10.7.0.5'); const plain = (await call('GET', '/api/requests', { key: owner })).data.requests.find(x => x.ref === r.data.ref); assert.deepStrictEqual([plain.item, plain.qty], ['', 1], 'a request with no item still works');
  // the phone app's preflight check is answered
  const pre = await fetch(BASE + '/api/cards', { method: 'OPTIONS' }); assert.strictEqual(pre.status, 204); assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
  // the website itself still works
  assert.strictEqual((await fetch(BASE + '/shop/')).status, 200); assert.strictEqual((await fetch(BASE + '/worker/index.js')).status, 404);
  console.log('api ok');
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
