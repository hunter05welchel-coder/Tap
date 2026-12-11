// Tests for the etchwelltap.com card server, run against `wrangler dev` (a local copy of Cloudflare).
const assert = require('assert');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const call = async (method, path, { key, body, raw, type } = {}) => {
  const headers = {}; if (key) headers.authorization = 'Bearer ' + key;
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
  r = await call('GET', '/api/card/' + ann.code); assert.deepStrictEqual(r.data, { type: 'b', payload: 'Ann_Lee~Owner~Ann_Cafe~386_555_0100~~~~~~~~~~~' });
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
  // five an hour from one connection, then a polite stop
  for (let i = 0; i < 3; i++) assert.strictEqual((await send(good)).status, 201);
  r = await send(good); assert.strictEqual(r.status, 429); assert.match(r.data.error, /wait an hour/);
  assert.strictEqual((await call('GET', '/api/export', { key: owner })).data.requests.length, 5);
  // the phone app's preflight check is answered
  const pre = await fetch(BASE + '/api/cards', { method: 'OPTIONS' }); assert.strictEqual(pre.status, 204); assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
  // the website itself still works
  assert.strictEqual((await fetch(BASE + '/shop/')).status, 200); assert.strictEqual((await fetch(BASE + '/worker/index.js')).status, 404);
  console.log('api ok');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
