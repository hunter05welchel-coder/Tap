// Taking a card out of an account or deleting it for good, and free cards: the owner gives an account a credit
// for any one item, used on their next order that asks for it. Run against `wrangler dev` with an empty database
// and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
async function call(method, path, body, key, ip, cookie) {
  const h = { 'content-type': 'application/json' }; if (key) h.authorization = 'Bearer ' + key; if (ip) h['cf-connecting-ip'] = ip; if (cookie) h.cookie = cookie;
  const r = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null), cookie: (/ew_s=[^;]+/.exec(r.headers.get('set-cookie') || '') || [''])[0] };
}
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', phone: '555 010 4000', password: 'kim-park-2026' }, null, '10.7.0.1');
  const kimId = kim.data.me.id;
  const tok = (/#verify=([A-Z0-9]+)/.exec((await mails()).find(m => /kim@/.test(JSON.stringify(m.to))).text) || [])[1];
  await call('POST', '/api/account/verify', { token: tok });
  const me = c => call('GET', '/api/account/me', null, null, null, c).then(r => r.data.me);
  let n = 0; const order = (o, cookie) => call('POST', '/api/requests', Object.assign({ name: 'X', contact: { name: 'Kim', phone: '555 010 4000' } }, o), null, '10.7.1.' + (++n), cookie);
  const last = async () => (await call('GET', '/api/requests', null, owner)).data.requests[0];

  // ---- giving: the owner only, with an optional note; Kim is told by email
  assert.strictEqual((await call('POST', '/api/customers/' + kimId + '/credits', {}, dana)).status, 403);
  assert.strictEqual((await call('POST', '/api/customers/99999/credits', {}, owner)).status, 404);
  let r = await call('POST', '/api/customers/' + kimId + '/credits', { note: 'Thanks for the referral' }, owner);
  assert.strictEqual(r.data.customer.freeCards, 1);
  assert.deepStrictEqual([r.data.customer.credits[0].note, r.data.customer.credits[0].by, r.data.customer.credits[0].usedAt], ['Thanks for the referral', 'Hunter', null]);
  assert.strictEqual((await me(kim.cookie)).freeCards, 1);
  const acc = (await call('GET', '/api/account', null, null, null, kim.cookie)).data;
  assert.deepStrictEqual(acc.credits.map(x => x.note), ['Thanks for the referral']);
  await wait(300);
  const gift = (await mails()).find(m => /free card/i.test(m.subject));
  assert.ok(gift && /Order any one item/.test(gift.text) && /Thanks for the referral/.test(gift.text) && /\/build\//.test(gift.text), JSON.stringify(gift));

  // ---- using it: only when the order asks, only for an item it can be, only from the account it's in
  await order({ type: 'p', payload: '~p~Rex~', item: 'pettag' }, kim.cookie);
  assert.strictEqual((await last()).creditOff, 0, 'not used unless they ask');
  await order({ type: 'p', payload: '~p~Rex~', item: 'pettag', useCredit: true });
  assert.strictEqual((await last()).creditOff, 0, 'a guest order can\'t use it');
  await order({ type: 'b', payload: '~b~Kim~', item: 'plusyear', useCredit: true }, kim.cookie);
  assert.strictEqual((await last()).creditOff, 0, 'plans aren\'t free cards');
  r = await order({ type: 'p', payload: '~p~Rex~', item: 'pettag', qty: 2, useCredit: true }, kim.cookie);
  assert.strictEqual(r.data.freeCard, true);
  let q = await last(); assert.deepStrictEqual([q.creditOff, q.price, q.qty], [1500, 1500, 2]);
  assert.strictEqual((await me(kim.cookie)).freeCards, 0);
  r = await order({ type: 'p', payload: '~p~Rex~', item: 'pettag', useCredit: true }, kim.cookie);
  assert.ok(!r.data.freeCard, 'none left'); assert.strictEqual((await last()).creditOff, 0);
  // her account shows the order used it
  assert.strictEqual((await call('GET', '/api/account', null, null, null, kim.cookie)).data.orders.find(o => o.ref === q.ref).freeCard, true);
  // dismissing the order hands it back; reopening takes it again
  await call('POST', '/api/requests/' + q.id, { status: 'dismissed' }, owner);
  assert.strictEqual((await me(kim.cookie)).freeCards, 1);
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.id === q.id).creditOff, 0);
  await call('POST', '/api/requests/' + q.id, { status: 'new' }, owner);
  assert.strictEqual((await me(kim.cookie)).freeCards, 0);
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.id === q.id).creditOff, 1500);
  // a used one can't be taken back; an unused one can
  let cust = (await call('GET', '/api/customers', null, owner)).data.customers.find(c => c.id === kimId);
  assert.strictEqual(cust.credits[0].request.ref, q.ref);
  assert.strictEqual((await call('POST', '/api/customers/' + kimId + '/credits', { remove: cust.credits[0].id }, owner)).status, 400);
  r = await call('POST', '/api/customers/' + kimId + '/credits', {}, owner);
  const spare = r.data.customer.credits.find(x => !x.usedAt).id;
  assert.strictEqual((await call('POST', '/api/customers/' + kimId + '/credits', { remove: spare }, dana)).status, 403);
  r = await call('POST', '/api/customers/' + kimId + '/credits', { remove: spare }, owner);
  assert.strictEqual(r.data.customer.freeCards, 0);
  // ---- a free card with Profile Plus: picked for a look with Plus styles (a plain one is kept for plain looks), and the tag keeps Profile Plus
  await call('POST', '/api/customers/' + kimId + '/credits', { plus: true, note: 'For the launch' }, owner);
  await call('POST', '/api/customers/' + kimId + '/credits', {}, owner);
  let m2 = await me(kim.cookie); assert.deepStrictEqual([m2.freeCards, m2.freePlusCards], [2, 1]);
  await order({ type: 'p', payload: '~p~Rex~~~~~~~~~~ef:fireflies', item: 'pettag', useCredit: true }, kim.cookie);
  q = await last(); assert.deepStrictEqual([q.plus, q.creditOff, q.freePlus], [true, 1500, true], 'the Plus one went on the Plus look');
  m2 = await me(kim.cookie); assert.deepStrictEqual([m2.freeCards, m2.freePlusCards], [1, 0]);
  const tagP = (await call('POST', '/api/cards', { type: 'p', name: 'Rex', payload: q.payload }, owner)).data.card;
  await call('POST', '/api/requests/' + q.id, { status: 'done', cardCode: tagP.code }, owner);
  const kimTag = (await call('GET', '/api/account/cards/' + tagP.code, null, null, null, kim.cookie)).data.card;
  assert.strictEqual(kimTag.rules.plusOk, true, 'Profile Plus stays with that tag');
  // a plain look uses a plain free card first
  await call('POST', '/api/customers/' + kimId + '/credits', { plus: true }, owner);
  await order({ type: 'p', payload: '~p~Pip~', item: 'pettag', useCredit: true }, kim.cookie);
  q = await last(); assert.deepStrictEqual([q.creditOff, q.freePlus], [1500, false]);
  m2 = await me(kim.cookie); assert.deepStrictEqual([m2.freeCards, m2.freePlusCards], [1, 1], 'the Plus one is kept');
  // Etchwell Unlimited is a plan for changes, never for Profile Plus
  await call('POST', '/api/customers/' + kimId + '/plans', { kind: 'plus', months: 1 }, owner);
  const plain = (await call('POST', '/api/cards', { type: 'p', name: 'Pip', payload: '~p~Pip~' }, owner)).data.card;
  assert.strictEqual((await call('GET', '/api/cards', null, owner)).data.cards.some(c => c.code === plain.code), true);
  await call('POST', '/api/test/age', { code: plain.code, days: 0, noPlus: true });   // a tag from before every new tag came with Profile Plus
  await call('POST', '/api/cards/' + plain.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  assert.strictEqual((await call('GET', '/api/account/cards/' + plain.code, null, null, null, kim.cookie)).data.card.rules.plusOk, false);
  r = await call('PUT', '/api/account/cards/' + plain.code, { name: 'Pip', payload: '~p~Pip~~~~~~~~~~ef:fireflies' }, null, null, kim.cookie);
  assert.deepStrictEqual([r.status, r.data.need], [402, 'plus']);
  // tidy up for the pages below: take back the spare one
  const spareP = (await call('GET', '/api/customers', null, owner)).data.customers.find(c => c.id === kimId).credits.find(x => !x.usedAt);
  await call('POST', '/api/customers/' + kimId + '/credits', { remove: spareP.id }, owner);
  console.log('free cards api ok');

  // ---- deleting a card for good: the owner only; out of every account, and its page says it no longer works
  const biscuit = (await call('POST', '/api/cards', { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~' }, owner)).data.card;
  const keys = (await call('POST', '/api/cards', { type: 'f', name: 'Keys', payload: '~f~Keys~' }, owner)).data.card;
  await call('POST', '/api/cards/' + biscuit.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  await call('POST', '/api/cards/' + keys.code + '/owner', { customer: kimId, role: 'owner' }, owner);
  await call('POST', '/api/requests/' + q.id, { status: 'done', cardCode: biscuit.code }, owner);
  await fetch(BASE + '/api/card/' + biscuit.code);   // a tap
  assert.strictEqual((await call('DELETE', '/api/cards/' + biscuit.code, null, dana)).status, 403);
  assert.strictEqual((await call('DELETE', '/api/cards/' + biscuit.code, null, owner)).data.deleted, biscuit.code);
  assert.strictEqual((await call('DELETE', '/api/cards/' + biscuit.code, null, owner)).status, 404);
  r = await call('GET', '/api/card/' + biscuit.code); assert.deepStrictEqual([r.status, r.data.gone], [410, true]);
  assert.ok(!(await call('GET', '/api/cards', null, owner)).data.cards.some(c => c.code === biscuit.code));
  const kimTags = (await call('GET', '/api/account', null, null, null, kim.cookie)).data.tags.map(t => t.code);
  assert.ok(kimTags.includes(keys.code) && !kimTags.includes(biscuit.code), 'gone from her account');
  assert.strictEqual((await call('GET', '/api/requests', null, owner)).data.requests.find(x => x.id === q.id).cardCode || '', '');
  assert.ok((await call('GET', '/api/activity', null, owner)).data.activity.some(a => /Deleted card .* \(Biscuit\) for good/.test(a.text)));
  console.log('delete card api ok');

  // ---- the dev side: delete with a confirm step, give a free card with a note
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const dctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let p = await dctx.newPage(); watch(p);
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/');
  await p.evaluate(id => { location.hash = 'open=cust:' + id; }, kimId);
  await p.waitForSelector('[data-form="givecredit"]');
  const detail = () => p.innerText('#detail');
  assert.match(await detail(), /FREE CARDS[\s\S]*Used on R-\d+ · Pet tag/);
  // Delete asks first; Keep it backs out
  await p.click('[data-delask="' + keys.code + '"]'); await p.waitForSelector('.confirm');
  assert.match(await p.innerText('.confirm'), /Delete Keys for good\?[\s\S]*can't be undone/);
  await p.click('[data-delkeep]'); await p.waitForSelector('.confirm', { state: 'detached' });
  await p.click('[data-delask="' + keys.code + '"]'); await p.click('[data-delcard="' + keys.code + '"]');
  await p.waitForFunction(code => !document.querySelector('[data-delask="' + code + '"]'), keys.code);
  assert.strictEqual((await call('GET', '/api/card/' + keys.code)).status, 410);
  // a free card with a note
  await p.fill('#gc-note', 'Happy birthday'); await p.click('[data-form="givecredit"] [type=submit]');
  await p.waitForFunction(() => /Free card, not used yet[\s\S]*Happy birthday/.test(document.getElementById('detail').innerText));
  await p.locator('[data-form="givecredit"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: '/tmp/wr/free-dev.png' });
  // one kind of free card: every new tag comes with Profile Plus, so there's no separate "with Plus" one
  assert.strictEqual(await p.locator('[data-form="givecredit"] [name=plus][value="1"]').count(), 0);
  assert.match(await p.locator('[data-form="givecredit"]').innerText(), /with Profile Plus like every new tag/);
  // a teammate sees the list but can't give or delete
  const tp = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); watch(tp);
  await tp.goto(BASE + '/dev/'); await tp.evaluate(k => localStorage.setItem('ew.key', k), dana); await tp.goto(BASE + '/dev/#open=cust:' + kimId); await tp.reload();
  await tp.waitForFunction(() => /FREE CARDS/.test((document.getElementById('detail') || {}).innerText || ''));
  assert.strictEqual(await tp.locator('[data-form="givecredit"], [data-takecredit], [data-delask]').count(), 0);
  console.log('dev side ok');

  // ---- Kim's account page, the builder and the deleted card's page
  const kctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.7.2.1' } });
  await kctx.addCookies([{ name: 'ew_s', value: kim.cookie.split('=')[1], url: BASE }]);
  p = await kctx.newPage(); watch(p);
  await p.goto(BASE + '/account/'); await p.waitForSelector('.free');
  assert.match(await p.innerText('.free'), /You have a free card[\s\S]*Happy birthday/);
  assert.match(await p.innerText('#app'), /Free card/);   // the order it was used on
  await p.screenshot({ path: '/tmp/wr/free-account.png' });
  await Promise.all([p.waitForNavigation(), p.click('.free a')]);
  assert.ok(/\/build\/$/.test(p.url()));
  await p.click('[data-type="p"]');
  await p.fill('#f-name', 'Mochi'); await p.click('#next');
  await p.fill('#f-phone', '555 010 4000'); await p.click('#next');
  for (let i = 0; i < 3 && !(await p.$('#f-usefree')); i++) await p.click('#next');
  assert.strictEqual(await p.isChecked('#f-usefree'), true);
  assert.match(await p.innerText('.freecard'), /Use my free card[\s\S]*This Pet tag is free/);
  await p.locator('.freecard').scrollIntoViewIfNeeded(); await p.screenshot({ path: '/tmp/wr/free-build.png' });
  await p.click('#next'); await p.waitForSelector('.done .ref');
  assert.match(await p.innerText('#panel'), /Your free card is on it/);
  q = await last(); assert.deepStrictEqual([q.creditOff, q.item], [1500, 'pettag']);
  assert.strictEqual((await me(kim.cookie)).freeCards, 0);
  // the account box is gone once it's used
  await p.goto(BASE + '/account/'); await p.waitForSelector('#alerts');
  assert.strictEqual(await p.locator('.free').count(), 0);
  // the dev side tells whoever makes it
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/#open=req:' + q.id); await p.reload();
  await p.waitForFunction(() => /They used a free card, so one is free \(\$15 off\)/.test((document.getElementById('detail') || {}).innerText || ''));
  // unticking it keeps it for later
  await call('POST', '/api/customers/' + kimId + '/credits', {}, owner);
  p = await kctx.newPage(); watch(p);
  await p.goto(BASE + '/build/'); await p.evaluate(() => localStorage.removeItem('ew.build')); await p.goto(BASE + '/build/');
  await p.click('[data-type="p"]'); await p.fill('#f-name', 'Pip'); await p.click('#next'); await p.fill('#f-phone', '555 010 4000'); await p.click('#next');
  for (let i = 0; i < 3 && !(await p.$('#f-usefree')); i++) await p.click('#next');
  await p.uncheck('#f-usefree'); await p.click('#next'); await p.waitForSelector('.done .ref');
  assert.ok(!/free card/i.test(await p.innerText('#panel')));
  assert.strictEqual((await last()).creditOff, 0); assert.strictEqual((await me(kim.cookie)).freeCards, 1);
  // a deleted card's page
  p = await kctx.newPage(); watch(p);
  await p.goto(BASE + '/c/?k=' + biscuit.code);
  await p.waitForFunction(() => /This card no longer works/.test(document.body.innerText));
  console.log('customer pages ok');

  assert.deepStrictEqual(errors, []);
  console.log('freecards ok');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
