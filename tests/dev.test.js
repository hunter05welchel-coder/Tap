// The dev side (/dev/): first-time setup, requests, orders, cards, money, team, activity and settings.
// Run against `wrangler dev` with an empty database.
const { chromium } = require('playwright'); const assert = require('assert'); const fs = require('fs');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const call = (method, path, body, key) => fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, key ? { authorization: 'Bearer ' + key } : {}), body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 820 }, acceptDownloads: true });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { errs.push('dialog ' + d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console ' + m.text()); });
  const app = () => p.locator('#app').innerText();
  const until = (re, sel = '#app') => p.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(s).innerText), [sel, re.source]);
  const tab = async name => { await p.click('nav [data-view="' + name + '"]'); await p.waitForTimeout(50); };
  const item = text => p.locator('article.item', { hasText: text });

  // ---- first visit: nobody owns the shop yet, so it offers setup
  await p.goto(BASE + '/dev/'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await until(/Set up your shop/);
  assert.strictEqual(await p.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow');
  await p.fill('#nm', 'Hunter'); await p.click('[data-form=setup] [type=submit]');
  await until(/Your shop is set up/);
  const owner = await p.locator('.keybox code').innerText(); assert.match(owner, /^ew_[A-Z2-9]{32}$/);
  await p.click('[data-act=continue]'); await until(/Requests/);
  assert.match(await p.locator('#who').innerText(), /Hunter, owner/);
  for (const t of ['Requests', 'Orders', 'Cards', 'Money', 'Team', 'Activity', 'Settings']) assert.strictEqual(await p.locator('nav button', { hasText: t }).count(), 1, 'tab ' + t);
  assert.strictEqual((await call('POST', '/api/setup', { name: 'Mallory' })).error.length > 0, true, 'setup closes for good');

  // ---- team: add Dana from the page and get her key once
  await tab('team'); await p.click('[data-form=person] [type=submit]'); await until(/Enter their name/);
  await p.fill('#t-name', 'Dana'); await p.click('[data-form=person] [type=submit]');
  await p.waitForSelector('.keybox code'); const dana = await p.locator('.keybox code').innerText(); assert.match(dana, /^ew_[A-Z2-9]{32}$/);
  assert.match(await p.locator('.keybox a[href^="sms:"]').getAttribute('href'), new RegExp(dana));
  await p.click('[data-act=hideKey]'); assert.strictEqual(await p.locator('.keybox').count(), 0);
  assert.match(await item('Dana').innerText(), /Can sign in/);
  assert.strictEqual(await item('Hunter').locator('[data-person]').count(), 0, 'the owner can never be switched off');

  // ---- seed what Tagsmith and the website would send
  const me = (await call('GET', '/api/me', null, dana)).me;
  await call('POST', '/api/requests', { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~Beagle~Zoe~386_555_0100~~Shy_<b>dog</b>~b3', contact: { name: 'Zoe <script>alert(1)</script>', phone: '386 555 0100', email: 'zoe@petals.com' }, note: 'Needs it by Friday', wantsPhoto: true });
  await call('POST', '/api/requests', { type: 'g', name: 'Mum', payload: '~g~Mum~Kay~Love_you', contact: { name: 'Kay', phone: '', email: 'kay@mail.com' }, note: '' });
  await fetch(BASE + '/api/requests', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.1.1.1' }, body: JSON.stringify({ type: 'u', name: 'Jake fob', payload: '~u~Jake_fob~fob~rick', contact: { name: 'Jake', phone: '386 555 0199' }, item: 'fun', qty: 2 }) });
  const ann = (await call('POST', '/api/cards', { type: 'b', name: 'Ann Lee', payload: 'Ann_Lee~Owner' }, owner)).card;
  const eve = (await call('POST', '/api/cards', { type: 'b', name: 'Eve', payload: 'Eve~Chef' }, dana)).card;
  await call('POST', '/api/sales', { cardCode: eve.code, product: 'card', qty: 1, price: 2500, customer: 'Eve', paid: true, method: 'cash' }, dana);
  await call('POST', '/api/sales', { cardCode: ann.code, product: 'card', qty: 1, price: 2500, customer: 'Ann Lee', paid: false, method: '' }, owner);
  await call('POST', '/api/sales', { product: 'pettag', qty: 1, price: 1500, customer: 'Rex owner', paid: false, method: '' }, dana);
  // Eve changes her card twice: the first change is free, the second is $5
  await call('PUT', '/api/cards/' + eve.code, { name: 'Eve', payload: 'Eve~Head_Chef' }, dana);
  await call('PUT', '/api/cards/' + eve.code, { name: 'Eve', payload: 'Eve~Head_Chef~eve@x.com' }, owner);
  await p.click('[data-act=refresh]'); await p.waitForTimeout(300);

  // ---- requests: laid out with answers; customer text shown as text, never run
  await tab('requests'); await until(/Biscuit/);
  let t = await app();
  for (const s of ['R-0001', 'Biscuit', 'Pet tag · Bold, mint', 'Wants a photo or logo', 'Needs it by Friday', "Pet's name", 'Beagle', 'Shy <b>dog</b>', 'Zoe <script>alert(1)</script>', 'Ready to make in Tagsmith']) assert.ok(t.includes(s), 'shows ' + s);
  assert.strictEqual(await p.locator('#app script').count(), 0);
  assert.strictEqual(await p.locator('a[href="tel:3865550100"]').count(), 1); assert.strictEqual(await item('Mum').locator('a[href^="tel:"]').count(), 0);
  assert.match(await p.locator('nav [data-view=requests]').innerText(), /3/);
  t = await item('Jake fob').innerText(); assert.ok(/Fun tag/.test(t) && /What it goes on\s+Fob/.test(t) && /What a tap does\s+Rickroll/.test(t) && !/Luxury/.test(t) && /Ordering 2 × Fun tag/.test(t), 'fun tag request\n' + t);
  await item('Biscuit').locator('[data-show]').click();
  await p.waitForFunction(() => { const f = document.querySelector('.phone iframe'); return f && f.contentDocument && f.contentDocument.body && /Biscuit/.test(f.contentDocument.body.innerText); });
  await item('Biscuit').locator('[data-req=doing]').click(); await until(/In progress[\s\S]*by Hunter/);
  await item('Mum').locator('[data-req=dismissed]').click(); await p.waitForFunction(() => !/Mum/.test(document.getElementById('app').innerText));
  await p.click('[data-filter="requests:dismissed"]'); assert.match(await app(), /Mum/);

  // ---- orders: totals, the split, warranty and change fees
  await tab('orders'); await until(/Rex owner/);
  t = await app();
  assert.match(t, /\$25\s*Paid/); assert.match(t, /\$40\s*Not paid yet/); assert.match(t, /1\s*To make/);
  const eveItem = item('Head_Chef').or(item('Eve')).first();
  t = await item('1-0002').innerText();
  for (const s of ['sold by Dana', 'Paid, cash', 'Dana keeps $20, your share $5', 'Free replacement until', 'Changed 2 times since it was made, the first one free. 1 at $5 each, 0 recorded.']) assert.ok(t.includes(s), 'Eve order shows ' + s + '\n' + t);
  assert.strictEqual(await item('1-0002').locator('[data-act=fee]').count(), 1);
  await item('1-0002').locator('[data-act=fee]').click(); await until(/Change fee added/, '#toast');
  await until(/1 recorded/); assert.strictEqual(await item('1-0002').locator('[data-act=fee]').count(), 0, 'no fee button once it is recorded');
  assert.match(await app(), /Card change · \$5/);
  await item('1-0002').filter({ hasText: 'The Card' }).locator('[data-act=replace]').click(); await until(/Replacements: .* by Hunter \(free\)/);
  // mark Ann paid by Cash App, then made, then delivered
  await item('Ann Lee').locator('[data-pay=cashapp]').click(); await until(/Paid, Cash App/);
  assert.strictEqual(await item('Ann Lee').locator('[data-status=done]').count(), 1);
  await item('Ann Lee').locator('[data-status=done]').click(); await p.waitForFunction(() => [...document.querySelectorAll('article.item')].some(a => /Ann Lee/.test(a.innerText) && /Delivered/.test(a.innerText)));
  // add a sticker order: bad input is refused with a reason, the price fills in from the item
  await p.click('[data-act=addOrder]'); await p.waitForSelector('[data-form=order][data-id=new]');
  assert.strictEqual(await p.inputValue('#o-price'), '10');
  await p.fill('#o-qty', '3'); assert.strictEqual(await p.inputValue('#o-price'), '30');
  await p.fill('#o-price', '25'); await p.selectOption('#o-product', 'stand'); assert.strictEqual(await p.inputValue('#o-price'), '25', 'a typed price is kept');
  await p.selectOption('#o-product', 'sticker');
  await p.click('[data-form=order] [type=submit]'); await until(/Enter the customer/);
  await p.fill('#o-customer', 'Rosa Cafe'); await p.fill('#o-qty', '0'); await p.click('[data-form=order] [type=submit]'); await until(/Enter how many/);
  await p.fill('#o-qty', '3'); await p.fill('#o-price', '25.999'); await p.click('[data-form=order] [type=submit]'); await until(/Enter the total price/);
  await p.fill('#o-price', '25'); await p.selectOption('#o-paid', 'cash'); await p.fill('#o-note', 'Three for $25 deal');
  await p.click('[data-form=order] [type=submit]'); await until(/Order added/, '#toast');
  t = await item('Rosa Cafe').innerText(); for (const s of ['9-0002', '3 × Tap sticker · $25', 'Paid, cash', 'To make', 'Three for $25 deal']) assert.ok(t.includes(s), 'sticker order shows ' + s);
  assert.ok(!/Free replacement/.test(t), 'no warranty on an order with no card');
  // change details
  await item('Rosa Cafe').locator('[data-act=editOrder]').click(); await p.fill('#o-customer', 'Rosa\'s Cafe'); await p.click('[data-form=order] [type=submit]'); await until(/Rosa's Cafe/);
  // search and filters
  await p.fill('#q', 'rosa'); await p.waitForFunction(() => document.querySelectorAll('#list article').length === 1);
  await p.fill('#q', ''); await p.click('[data-filter="orders:unpaid"]'); t = await p.locator('#list').innerText();
  assert.ok(/Rex owner/.test(t) && /Card change/.test(t) && !/Ann Lee/.test(t), 'not-paid filter');
  await p.click('[data-filter="orders:all"]');
  // spreadsheet
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=csv]')]);
  assert.match(dl.suggestedFilename(), /^etchwell-orders-\d{4}-\d\d-\d\d\.csv$/);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(csv.split('\r\n')[0], /^"Number","Date","Customer","Item"/); assert.match(csv, /"Rosa's Cafe","Tap sticker","3","25","yes","cash"/); assert.match(csv, /"1-0002",.*"Eve","The Card","1","25","yes","cash","Made","Dana","20","5","https:\/\/etchwelltap.com\/c\/\?k=/);

  // ---- cards: every online card, its history, switching off and on
  await tab('cards'); t = await app();
  assert.ok(/Ann Lee/.test(t) && /1-0002/.test(t) && /2 changes/.test(t) && /Sold .* by Dana for \$25, paid\./.test(t), 'cards list');
  await item('1-0002').locator('[data-show]').click(); t = await item('1-0002').innerText();
  assert.ok(/Changed by Hunter/.test(t) && /Changed by Dana/.test(t) && /Saved by Dana/.test(t), 'history');
  await item('Ann Lee').locator('[data-card=off]').click(); await until(/Switched off/);
  assert.strictEqual((await fetch(BASE + '/api/card/' + ann.code)).status, 410);
  await item('Ann Lee').locator('[data-card=on]').click(); await p.waitForFunction(() => /Online/.test([...document.querySelectorAll('article.item')].find(a => /Ann Lee/.test(a.innerText)).innerText));
  assert.strictEqual((await fetch(BASE + '/api/card/' + ann.code)).status, 200);
  assert.strictEqual(await p.locator('a[href="/c/?k=' + ann.code + '"]').count(), 1);

  // ---- money: what the team owes, and recording a payment
  await tab('money'); t = await app();
  // yours: Ann $25 + Rosa $25 (own sales) + $5 share of Eve = $55; Dana owes $5
  assert.ok(/\$55\s*Your money/.test(t) && /\$5\s*Owed to you by your team/.test(t) && /\$50\s*From your own sales/.test(t) && /\$20\s*Kept by your team/.test(t), 'owner totals\n' + t);
  t = await item('Dana').innerText(); assert.ok(/Owes you \$5/.test(t) && /1 not paid yet/.test(t), 'Dana line\n' + t);
  await item('Dana').locator('[data-act=pay]').click(); assert.strictEqual(await p.inputValue('#p-amt'), '5');
  await p.fill('#p-amt', 'abc'); await p.click('[data-form=pay] [type=submit]'); await until(/Enter how much/);
  await p.fill('#p-amt', '5'); await p.fill('#p-note', 'Cash App'); await p.click('[data-form=pay] [type=submit]'); await until(/Payment recorded/, '#toast');
  await until(/All square/); assert.match(await app(), /Dana paid you \$5 · Cash App/);

  // ---- settings: the split and prices
  await tab('settings');
  await p.fill('#s-share', '150'); await p.click('[data-form=settings] [type=submit]'); await until(/whole number from 0 to 100/);
  await p.fill('#s-share', '25'); assert.match(await p.locator('#s-split').innerText(), /they keep \$18\.75, you get \$6\.25/);
  await p.locator('.prod[data-pid=card] [name=pprice]').fill('30');
  await p.locator('.prod[data-pid=stand] [name=psell]').uncheck();
  await p.click('[data-act=addProduct]'); await p.locator('.prod').last().locator('[name=pname]').fill('Keyring');
  await p.click('[data-form=settings] [type=submit]'); await until(/Check the price for Keyring/);
  await p.locator('.prod').last().locator('[name=pprice]').fill('8'); await p.click('[data-form=settings] [type=submit]'); await until(/Settings saved/, '#toast');
  let st = await call('GET', '/api/settings', null, owner);
  assert.strictEqual(st.share, 25); assert.strictEqual(st.products.find(x => x.id === 'card').price, 3000); assert.strictEqual(st.products.find(x => x.id === 'stand').hidden, true); assert.deepStrictEqual(st.products.slice(-1).map(x => [x.name, x.price]), [['Keyring', 800]]);
  // fun picks: what Rickroll and random prank tags open
  assert.strictEqual(await p.inputValue('#s-rick'), 'https://youtube.com/shorts/_6HzLIJPH2A');
  await p.fill('#s-rick', 'not a link'); await p.click('[data-form=settings] [type=submit]'); await until(/Rickroll link doesn't look like a web link/);
  await p.fill('#s-rick', 'https://youtube.com/shorts/_6HzLIJPH2A'); await p.fill('#s-random', 'https://youtu.be/one\n\nyoutu.be/two\nnope');
  await p.click('[data-form=settings] [type=submit]'); await until(/prank link doesn't look like a web link: nope/);
  await p.fill('#s-random', 'https://youtu.be/one\nyoutu.be/two'); await p.click('[data-form=settings] [type=submit]'); await until(/Settings saved/, '#toast');
  st = await call('GET', '/api/settings', null, owner); assert.deepStrictEqual(st.fun, { rick: 'https://youtube.com/shorts/_6HzLIJPH2A', random: ['https://youtu.be/one', 'https://youtu.be/two'] });
  await p.waitForFunction(() => document.getElementById('s-random').value === 'https://youtu.be/one\nhttps://youtu.be/two'); // shown as saved
  await tab('orders'); await p.click('[data-act=addOrder]');
  const opts = await p.locator('#o-product option').allInnerTexts(); assert.ok(opts.includes('Keyring ($8)') && !opts.some(o => /Counter stand/.test(o)), 'new and hidden products in the picker');
  await p.click('[data-act=cancelEdit]');
  await tab('settings'); const [bk] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=export]')]);
  const backup = JSON.parse(fs.readFileSync(await bk.path(), 'utf8')); assert.ok(backup.sales.length === 5 && backup.payments.length === 1 && backup.people.every(x => !('key_hash' in x)), 'backup');

  // ---- activity: everything that happened, by who
  await tab('activity'); t = await app();
  for (const re of [/Today/, /Hunter set up the shop/, /Added Dana to the team/, /Sold The Card to Eve for \$25\.00 \(paid, cash\)/, /Dana paid you \$5\.00/, /Switched off card 1-0001/, /New request R-0002 from Kay on the website[\s\S]*Website/, /Changed prices and the split/]) assert.ok(re.test(t), 'activity ' + re);
  await p.fill('#q', 'switched'); t = await p.locator('#list').innerText(); assert.ok(/Switched off card/.test(t) && !/Added Dana/.test(t));

  // ---- team: a new key stops the old one; switching off stops sign-in
  await tab('team'); await item('Dana').locator('[data-person=newkey]').click(); await p.waitForSelector('.keybox code');
  const dana2 = await p.locator('.keybox code').innerText(); assert.notStrictEqual(dana2, dana);
  assert.strictEqual((await fetch(BASE + '/api/me', { headers: { authorization: 'Bearer ' + dana } })).status, 401);
  await p.click('[data-act=hideKey]');
  await item('Dana').locator('[data-person=off]').click(); await until(/Switched off/);
  assert.strictEqual((await fetch(BASE + '/api/me', { headers: { authorization: 'Bearer ' + dana2 } })).status, 401);
  await item('Dana').locator('[data-person=on]').click(); await p.waitForFunction(() => /Can sign in/.test([...document.querySelectorAll('article.item')].find(a => /Dana/.test(a.innerText)).innerText));

  // ---- staying signed in, then signing out
  await p.reload(); await until(/Requests/); await p.click('[data-act=out]'); await until(/Sign in/);
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('ew.key')), null);
  await p.fill('#k', 'ew_nope'); await p.click('[data-form=signin] [type=submit]'); await until(/doesn't look like a key/);
  await p.fill('#k', dana); await p.click('[data-form=signin] [type=submit]'); await until(/isn't recognised/);

  // ---- Dana's view: her own orders and money; no team or settings
  await p.fill('#k', dana2.slice(0, 9) + ' ' + dana2.slice(9)); await p.click('[data-form=signin] [type=submit]'); await until(/Dana/, '#who');
  assert.strictEqual(await p.locator('nav [data-view=team]').count(), 0); assert.strictEqual(await p.locator('nav [data-view=settings]').count(), 0);
  await tab('orders'); t = await app(); assert.ok(/Eve/.test(t) && /Rex owner/.test(t) && !/Ann Lee/.test(t) && !/Rosa/.test(t), 'only her orders');
  assert.match(await item('Eve').filter({ hasText: 'The Card' }).innerText(), /You keep \$20, Hunter's share \$5/);
  assert.strictEqual(await p.locator('[data-card]').count(), 0);
  await tab('money'); t = await app();
  assert.ok(/keep 75% of each sale/.test(t) && /\$25\s*You collected/.test(t) && /\$20\s*Yours to keep/.test(t) && /\$5\s*Hunter's share/.test(t) && /\$5\s*Paid to Hunter/.test(t) && /\$0\s*You still owe/.test(t), 'Dana money\n' + t);
  assert.match(t, /You paid \$5/);
  await p.click('[data-goto="orders:unpaid"]'); t = await p.locator('#list').innerText(); assert.ok(/Rex owner/.test(t) && !/The Card/.test(t.replace(/Card change/g, '')), 'see unpaid');
  await tab('activity'); t = await app(); assert.ok(/Sold The Card to Eve/.test(t) && !/set up the shop/.test(t), 'her own activity only');
  await tab('cards'); assert.strictEqual(await p.locator('[data-card]').count(), 0, 'only the owner switches cards off');
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits a phone screen');

  // ---- the old owner address forwards here
  const r = await fetch(BASE + '/owner/', { redirect: 'manual' }); assert.ok([301, 308].includes(r.status) && /\/dev\/$/.test(r.headers.get('location')), 'owner forwards: ' + r.status);
  assert.deepStrictEqual(errs, []);
  console.log('dev ok'); await b.close();
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
