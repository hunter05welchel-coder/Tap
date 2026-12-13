// The dev side (/dev/): first-time setup, Today, requests, orders, cards, money, team, activity and settings,
// on a phone (rows open a sheet, More holds the rest) and on a laptop (details open beside the list).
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
  const page = () => p.locator('#root').innerText();
  const view = () => p.locator('#view').innerText();
  const det = () => p.locator('#detail').innerText();
  const until = (re, sel = '#root') => p.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(s).innerText), [sel, re.source]);
  const sheetOpen = () => p.waitForFunction(() => document.getElementById('detail').classList.contains('open'));
  const tab = async name => {
    if (await p.locator('#tabbar [data-view="' + name + '"]').count()) await p.click('#tabbar [data-view="' + name + '"]');
    else { await p.click('#tabbar [data-act=more]'); await sheetOpen(); await p.click('#detail [data-view="' + name + '"]'); }
    await p.waitForFunction(n => document.querySelector('#toptitle').textContent.toLowerCase() === n, name);
  };
  const open = async text => { await p.locator('#view .row', { hasText: text }).first().click(); await sheetOpen(); await until(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '#detail'); };
  const close = async () => { await p.click('#detail [data-act=close]'); await p.waitForFunction(() => !document.getElementById('detail').classList.contains('open')); await p.waitForTimeout(420); };
  const more = async act => { await p.click('#tabbar [data-act=more]'); await sheetOpen(); await p.click('#detail [data-act="' + act + '"]'); };

  // ---- first visit: nobody owns the shop yet, so it offers setup
  await p.goto(BASE + '/dev/'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await until(/Set up your shop/);
  assert.strictEqual(await p.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow');
  await p.fill('#nm', 'Hunter'); await p.click('[data-form=setup] [type=submit]');
  await until(/You're the owner/);
  const owner = await p.locator('.keybox code').innerText(); assert.match(owner, /^ew_[A-Z2-9]{32}$/);
  await p.click('[data-act=continue]'); await until(/Good (morning|afternoon|evening), Hunter/);
  assert.deepStrictEqual((await p.locator('#tabbar button').allInnerTexts()).map(t => t.trim()), ['Today', 'Requests', 'Orders', 'Money', 'More'], 'phone tab bar');
  await p.click('#tabbar [data-act=more]'); await sheetOpen();
  assert.deepStrictEqual((await p.locator('#detail .menu button').allInnerTexts()).map(t => t.split('\n')[0].trim()), ['Cards', 'Stock', 'Accounts', 'Deals', 'Stickers', 'Inbox', 'Reviews', 'Q&A', 'Codes', 'Team', 'Activity', 'Settings', 'Refresh', 'Copy my key', 'Sign out']);
  await close();
  assert.ok((await call('POST', '/api/setup', { name: 'Mallory' })).error.length > 0, 'setup closes for good');

  // ---- team: add Dana from the page and get her key once
  await tab('team'); await p.click('[data-act=addPerson]'); await sheetOpen();
  await p.click('[data-form=person] [type=submit]'); await until(/Enter their name/, '#detail');
  await p.fill('#t-name', 'Dana'); await p.click('[data-form=person] [type=submit]');
  await p.waitForSelector('#detail .keybox code'); const dana = await p.locator('#detail .keybox code').innerText(); assert.match(dana, /^ew_[A-Z2-9]{32}$/);
  assert.match(await det(), /Dana is on the team/);
  assert.match(await p.locator('#detail .keybox a[href^="sms:"]').getAttribute('href'), new RegExp(dana));
  await p.click('#detail [data-act=hideKey]'); await p.waitForFunction(() => !document.getElementById('detail').classList.contains('open'));
  assert.match(await p.locator('#view .row', { hasText: 'Dana' }).innerText(), /Can sign in/);
  await open('Hunter'); assert.strictEqual(await p.locator('#detail [data-person]').count(), 0, 'the owner can never be switched off'); assert.match(await det(), /never be switched off/); await close();

  // ---- seed what Tagsmith and the website would send
  await call('POST', '/api/requests', { type: 'p', name: 'Biscuit', payload: '~p~Biscuit~Beagle~Zoe~386_555_0100~~Shy_<b>dog</b>~b3', contact: { name: 'Zoe <script>alert(1)</script>', phone: '386 555 0100', email: 'zoe@petals.com' }, note: 'Needs it by Friday', wantsPhoto: true });
  await call('POST', '/api/requests', { type: 'g', name: 'Mum', payload: '~g~Mum~Kay~Love_you', contact: { name: 'Kay', phone: '', email: 'kay@mail.com' }, note: '' });
  await fetch(BASE + '/api/requests', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.1.1.1' }, body: JSON.stringify({ type: 'u', name: 'Jake fob', payload: '~u~Jake_fob~fob~rick', contact: { name: 'Jake', phone: '386 555 0199' }, item: 'fun', qty: 2 }) });
  const ann = (await call('POST', '/api/cards', { type: 'b', name: 'Ann Lee', payload: 'Ann_Lee~Owner' }, owner)).card;
  const eve = (await call('POST', '/api/cards', { type: 'b', name: 'Eve', payload: 'Eve~Chef' }, dana)).card;
  await call('POST', '/api/sales', { cardCode: eve.code, product: 'card', qty: 1, price: 2500, customer: 'Eve', paid: true, method: 'cash' }, dana);
  await call('POST', '/api/sales', { cardCode: ann.code, product: 'card', qty: 1, price: 2500, customer: 'Ann Lee', paid: false, method: '' }, owner);
  await call('POST', '/api/sales', { product: 'pettag', qty: 1, price: 1500, customer: 'Rex owner', paid: false, method: '' }, dana);
  await call('PUT', '/api/cards/' + eve.code, { name: 'Eve', payload: 'Eve~Head_Chef' }, dana);
  await call('PUT', '/api/cards/' + eve.code, { name: 'Eve', payload: 'Eve~Head_Chef~eve@x.com' }, owner);
  await more('refresh'); await until(/Up to date/, '#toast');

  // ---- Today: the numbers at a glance, and what is waiting
  await tab('today'); await p.waitForTimeout(800);
  let t = await view();
  for (const re of [/\$5\s*Your money so far/, /3\s*Requests waiting/, /1\s*Order to make/, /\$40\s*Not paid yet/, /\$5\s*Owed by your team/, /WAITING ON YOU/, /Biscuit/, /Rex owner/, /LATELY/]) assert.ok(re.test(t), 'today shows ' + re + '\n' + t);
  assert.match(await p.locator('#tabbar [data-view=requests] .badge').innerText(), /3/);
  await p.click('.tile[data-goto="orders:unpaid"]'); await p.waitForFunction(() => document.querySelector('#toptitle').textContent === 'Orders');
  assert.strictEqual(await p.locator('[data-filter="orders:unpaid"]').getAttribute('aria-pressed'), 'true', 'a tile jumps to the filtered list');

  // ---- requests: short rows, details in the sheet; customer text shown as text, never run
  await tab('requests'); await until(/Biscuit/, '#view');
  assert.match(await p.locator('#view .row', { hasText: 'Jake fob' }).innerText(), /2 × Fun tag/);
  await open('Biscuit'); t = await det();
  for (const s of ['R-0001', 'Biscuit', 'Pet tag · Bold, mint', 'Wants a photo or logo', 'Needs it by Friday', "Pet's name", 'Beagle', 'Shy <b>dog</b>', 'Zoe <script>alert(1)</script>']) assert.ok(t.includes(s), 'shows ' + s);
  assert.strictEqual(await p.locator('#detail script').count(), 0);
  assert.strictEqual(await p.locator('#detail a[href="tel:3865550100"]').count(), 1); assert.strictEqual(await p.locator('#detail a[href="sms:3865550100"]').count(), 1); assert.strictEqual(await p.locator('#detail a[href="mailto:zoe@petals.com"]').count(), 1);
  await p.click('#detail [data-act=preview]');
  await p.waitForFunction(() => { const f = document.querySelector('#detail .phone iframe'); return f && f.contentDocument && f.contentDocument.body && /Biscuit/.test(f.contentDocument.body.innerText); });
  await p.click('#detail [data-req=doing]'); await until(/In progress[\s\S]*by Hunter/, '#detail');
  assert.ok(await p.evaluate(() => document.getElementById('detail').classList.contains('open')), 'stays open after an action');
  await close();
  await open('Jake fob'); t = await det(); assert.ok(/Fun tag/.test(t) && /What it goes on\s+Fob/.test(t) && /What a tap does\s+Rickroll/.test(t) && !/Luxury/.test(t) && /Ordering 2 × Fun tag/.test(t), 'fun tag request\n' + t); await close();
  await open('Mum'); assert.strictEqual(await p.locator('#detail a[href^="tel:"]').count(), 0); await p.click('#detail [data-req=dismissed]'); await until(/Dismissed/, '#detail'); await close();
  assert.ok(!/Mum/.test(await view()), 'dismissed leaves the to-do list');
  await p.click('[data-filter="requests:dismissed"]'); assert.match(await view(), /Mum/);

  // ---- orders: totals, the split, warranty and change fees
  await tab('orders'); await p.click('[data-filter="orders:all"]'); await until(/Rex owner/, '#view');
  t = await view(); assert.match(t, /\$25\s*Paid/); assert.match(t, /\$40\s*Not paid yet/); assert.match(t, /1\s*To make/);
  await open('Eve'); t = await det();
  for (const s of ['sold by Dana', 'Paid, cash', 'Dana keeps $20, your share $5', 'Free replacement until', 'Changed 2 times since it was made, the first one free. 1 at $5 each, 0 recorded.']) assert.ok(t.includes(s), 'Eve order shows ' + s + '\n' + t);
  await p.click('#detail [data-act=fee]'); await until(/Change fee added/, '#toast'); await until(/1 recorded/, '#detail');
  assert.strictEqual(await p.locator('#detail [data-act=fee]').count(), 0, 'no fee button once it is recorded');
  await p.click('#detail [data-act=replace]'); await until(/Replacements: .* by Hunter \(free\)/, '#detail'); await close();
  assert.match(await view(), /Card change/);
  await open('Ann Lee'); await p.click('#detail [data-pay=cashapp]'); await until(/Paid, Cash App/, '#detail');
  assert.strictEqual(await p.locator('#detail [data-status=made]').count(), 0, 'a written card is already made'); await p.click('#detail [data-status=done]'); await until(/Delivered/, '#detail'); await close();
  // add a sticker order: bad input is refused with a reason, the price fills in from the item
  await p.click('[data-act=addOrder]'); await sheetOpen(); await p.waitForSelector('#detail [data-form=order][data-id=new]');
  assert.strictEqual(await p.inputValue('#o-price'), '10');
  await p.fill('#o-qty', '3'); assert.strictEqual(await p.inputValue('#o-price'), '30');
  await p.fill('#o-price', '25'); await p.selectOption('#o-product', 'stand'); assert.strictEqual(await p.inputValue('#o-price'), '25', 'a typed price is kept');
  await p.selectOption('#o-product', 'sticker');
  await p.click('#detail [data-form=order] [type=submit]'); await until(/Enter the customer/, '#detail');
  await p.fill('#o-customer', 'Rosa Cafe'); await p.fill('#o-qty', '0'); await p.click('#detail [data-form=order] [type=submit]'); await until(/Enter how many/, '#detail');
  await p.fill('#o-qty', '3'); await p.fill('#o-price', '25.999'); await p.click('#detail [data-form=order] [type=submit]'); await until(/Enter the total price/, '#detail');
  await p.fill('#o-price', '25'); await p.selectOption('#o-paid', 'cash'); await p.fill('#o-note', 'Three for $25 deal');
  await p.click('#detail [data-form=order] [type=submit]'); await until(/Order added/, '#toast');
  await until(/Rosa Cafe/, '#detail'); t = await det();
  for (const s of ['9-0002', '3 × Tap sticker · $25', 'Paid, cash', 'To make', 'Three for $25 deal']) assert.ok(t.includes(s), 'the new order opens: ' + s);
  assert.ok(!/Free replacement/.test(t), 'no warranty on an order with no card');
  await p.click('#detail [data-act=editOrder]'); await p.fill('#o-customer', 'Rosa\'s Cafe'); await p.click('#detail [data-form=order] [type=submit]'); await until(/Rosa's Cafe/, '#detail'); await close();
  await p.fill('#q', 'rosa'); await p.waitForFunction(() => document.querySelectorAll('#list .row').length === 1);
  await p.fill('#q', ''); await p.click('[data-filter="orders:unpaid"]'); t = await p.locator('#list').innerText();
  assert.ok(/Rex owner/.test(t) && /Eve/.test(t) && !/Ann Lee/.test(t), 'not-paid filter (the change fee is unpaid)');
  await p.click('[data-filter="orders:all"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=csv]')]);
  assert.match(dl.suggestedFilename(), /^etchwell-orders-\d{4}-\d\d-\d\d\.csv$/);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(csv.split('\r\n')[0], /^"Number","Date","Customer","Item"/); assert.match(csv, /"Rosa's Cafe","Tap sticker","3","25","yes","cash"/); assert.match(csv, /"1-0002",.*"Eve","The Card","1","25","yes","cash","Made","Dana","20","5","https:\/\/etchwelltap.com\/c\/\?k=/);

  // ---- cards: every online card, its history, switching off and on
  await tab('cards'); t = await view(); assert.ok(/Ann Lee/.test(t) && /1-0002/.test(t) && /2 changes/.test(t), 'cards list');
  await open('Eve'); t = await det();
  assert.ok(/Changed by Hunter/.test(t) && /Changed by Dana/.test(t) && /Saved by Dana/.test(t) && /Sold .* by Dana for \$25, paid\./.test(t), 'history and sale\n' + t);
  await p.click('#detail [data-open^="order:"]'); await until(/Dana keeps \$20/, '#detail'); await close();
  await open('Ann Lee'); await p.click('#detail [data-card=off]'); await until(/Switched off/, '#detail');
  assert.strictEqual((await fetch(BASE + '/api/card/' + ann.code)).status, 410);
  await p.click('#detail [data-card=on]'); await until(/Online/, '#detail');
  assert.strictEqual((await fetch(BASE + '/api/card/' + ann.code)).status, 200);
  assert.strictEqual(await p.locator('#detail a[href="/c/?k=' + ann.code + '"]').count(), 1); await close();

  // ---- money: what the team owes, and recording a payment
  await tab('money'); t = await view();
  assert.ok(/\$55\s*Your money/.test(t) && /\$5\s*Owed to you by your team/.test(t) && /\$50\s*From your own sales/.test(t) && /\$20\s*Kept by your team/.test(t), 'owner totals\n' + t);
  assert.match(await p.locator('#view .row', { hasText: 'Dana' }).innerText(), /\$5\s*Owes you/);
  await open('Dana'); t = await det(); assert.ok(/Owes you \$5/.test(t) && /1 not paid yet/.test(t), 'Dana\n' + t);
  await p.click('#detail [data-act=pay]'); assert.strictEqual(await p.inputValue('#p-amt'), '5');
  await p.fill('#p-amt', 'abc'); await p.click('#detail [data-form=pay] [type=submit]'); await until(/Enter how much/, '#detail');
  await p.fill('#p-amt', '5'); await p.fill('#p-note', 'Cash App'); await p.click('#detail [data-form=pay] [type=submit]'); await until(/Payment recorded/, '#toast');
  await until(/All square/, '#detail'); assert.match(await det(), /\$5 · Cash App/); await close();
  assert.match(await view(), /Dana paid you \$5 · Cash App/);

  // ---- settings: open sections, then the split, prices and fun picks
  await tab('settings'); assert.strictEqual(await p.locator('[data-acc=split]').getAttribute('aria-expanded'), 'true');
  await p.fill('#s-share', '150'); await p.click('[data-form=settings] [type=submit]'); await until(/whole number from 0 to 100/);
  await p.fill('#s-share', '25'); assert.match(await p.locator('#s-split').innerText(), /they keep \$18\.75, you get \$6\.25/);
  await p.click('[data-acc=products]'); await p.waitForTimeout(450);
  await p.locator('.prod[data-pid=card] [name=pprice]').fill('30');
  await p.locator('.prod[data-pid=stand] [name=psell]').uncheck();
  await p.click('[data-act=addProduct]'); await p.locator('.prod').last().locator('[name=pname]').fill('Keyring');
  await p.click('[data-form=settings] [type=submit]'); await until(/Check the price for Keyring/);
  await p.locator('.prod').last().locator('[name=pprice]').fill('8');
  await p.click('[data-acc=fun]'); await p.waitForTimeout(450);
  assert.strictEqual(await p.inputValue('#s-rick'), 'https://youtube.com/shorts/_6HzLIJPH2A');
  await p.fill('#s-rick', 'not a link'); await p.click('[data-form=settings] [type=submit]'); await until(/Rickroll link doesn't look like a web link/);
  await p.fill('#s-rick', 'https://youtube.com/shorts/_6HzLIJPH2A'); await p.fill('#s-random', 'https://youtu.be/one\n\nyoutu.be/two\nnope');
  await p.click('[data-form=settings] [type=submit]'); await until(/prank link doesn't look like a web link: nope/);
  await p.fill('#s-random', 'https://youtu.be/one\nyoutu.be/two'); await p.click('[data-form=settings] [type=submit]'); await until(/Settings saved/, '#toast');
  let st = await call('GET', '/api/settings', null, owner);
  assert.strictEqual(st.share, 25); assert.strictEqual(st.products.find(x => x.id === 'card').price, 3000); assert.strictEqual(st.products.find(x => x.id === 'stand').hidden, true);
  assert.deepStrictEqual(st.products.find(x => x.name === 'Keyring').price, 800);
  assert.deepStrictEqual(st.fun, { rick: 'https://youtube.com/shorts/_6HzLIJPH2A', random: ['https://youtu.be/one', 'https://youtu.be/two'] });
  await p.waitForFunction(() => document.getElementById('s-random').value === 'https://youtu.be/one\nhttps://youtu.be/two');
  assert.match(await p.locator('[data-acc=fun]').innerText(), /Rickroll set, 2 random pranks/);
  await tab('orders'); await p.click('[data-act=addOrder]'); await sheetOpen();
  const opts = await p.locator('#o-product option').allInnerTexts(); assert.ok(opts.includes('Keyring ($8)') && !opts.some(o => /Counter stand/.test(o)), 'new and hidden products in the picker');
  await p.click('#detail [data-act=cancelEdit]'); await p.waitForFunction(() => !document.getElementById('detail').classList.contains('open'));
  await tab('settings'); await p.click('[data-acc=backup]'); await p.waitForTimeout(450);
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=export]')]);
  const backup = JSON.parse(fs.readFileSync(await bk.path(), 'utf8')); assert.ok(backup.sales.length === 5 && backup.payments.length === 1 && backup.people.every(x => !('key_hash' in x)), 'backup');

  // ---- activity: everything that happened, by who
  await tab('activity'); t = await view();
  for (const re of [/Today/, /Hunter set up the shop/, /Added Dana to the team/, /Sold The Card to Eve for \$25\.00 \(paid, cash\)/, /Dana paid you \$5\.00/, /Switched off card 1-0001/, /New request R-0002 from Kay on the website[\s\S]*Website/, /Changed prices and the split/]) assert.ok(re.test(t), 'activity ' + re);
  await p.fill('#q', 'switched'); t = await p.locator('#list').innerText(); assert.ok(/Switched off card/.test(t) && !/Added Dana/.test(t));

  // ---- team: a new key stops the old one; switching off stops sign-in
  await tab('team'); await open('Dana'); await p.click('#detail [data-person=newkey]'); await p.waitForSelector('#detail .keybox code');
  const dana2 = await p.locator('#detail .keybox code').innerText(); assert.notStrictEqual(dana2, dana);
  assert.strictEqual((await fetch(BASE + '/api/me', { headers: { authorization: 'Bearer ' + dana } })).status, 401);
  await p.click('#detail [data-act=hideKey]');
  await p.click('#detail [data-person=off]'); await until(/Switched off/, '#detail');
  assert.strictEqual((await fetch(BASE + '/api/me', { headers: { authorization: 'Bearer ' + dana2 } })).status, 401);
  await p.click('#detail [data-person=on]'); await until(/Can sign in/, '#detail'); await close();

  // ---- on a laptop: rail, list and details side by side
  await p.setViewportSize({ width: 1280, height: 860 }); await p.waitForTimeout(300);
  assert.ok(await p.locator('.rail').isVisible() && !(await p.locator('#tabbar').isVisible()), 'rail instead of the tab bar');
  await p.click('.rail [data-view=orders]'); await until(/Rex owner/, '#view');
  assert.match(await det(), /Tap anything on the left/);
  await p.locator('#view .row', { hasText: 'Rex owner' }).click(); await until(/Pet tag · \$15/, '#detail');
  const box = await p.locator('#detail').boundingBox(), list = await p.locator('#main').boundingBox();
  assert.ok(box.x >= list.x + list.width - 2 && box.width > 400, 'details open beside the list');
  assert.strictEqual(await p.locator('#view .row[aria-current="true"]').count(), 1, 'the open row is marked');
  await p.click('.rail [data-view=today]'); await until(/Good (morning|afternoon|evening)/, '#view');
  await p.setViewportSize({ width: 390, height: 820 }); await p.waitForTimeout(300);

  // ---- staying signed in, then signing out
  await p.reload(); await until(/Good (morning|afternoon|evening)/); await more('out'); await until(/Sign in/);
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('ew.key')), null);
  await p.fill('#k', 'ew_nope'); await p.click('[data-form=signin] [type=submit]'); await until(/doesn't look like a key/);
  await p.fill('#k', dana); await p.click('[data-form=signin] [type=submit]'); await until(/isn't recognised/);

  // ---- Dana's view: her own orders and money; no team or settings
  await p.fill('#k', dana2.slice(0, 9) + ' ' + dana2.slice(9)); await p.click('[data-form=signin] [type=submit]'); await until(/Good (morning|afternoon|evening), Dana/);
  t = await view(); assert.ok(/\$20\s*Yours to keep so far/.test(t) && /\$0\s*You owe Hunter/.test(t), 'Dana today\n' + t);
  await p.click('#tabbar [data-act=more]'); await sheetOpen(); assert.deepStrictEqual((await p.locator('#detail .menu button').allInnerTexts()).map(x => x.split('\n')[0].trim()), ['Cards', 'Stock', 'Accounts', 'Deals', 'Stickers', 'Inbox', 'Reviews', 'Q&A', 'Activity', 'Refresh', 'Copy my key', 'Sign out']); await close();
  await tab('orders'); t = await view(); assert.ok(/Eve/.test(t) && /Rex owner/.test(t) && !/Ann Lee/.test(t) && !/Rosa/.test(t), 'only her orders');
  await open('Eve'); assert.match(await det(), /You keep \$20, Hunter's share \$5/); await close();
  await tab('money'); t = await view();
  assert.ok(/keep 75% of each sale/.test(t) && /\$25\s*You collected/.test(t) && /\$20\s*Yours to keep/.test(t) && /\$5\s*Hunter's share/.test(t) && /\$5\s*Paid to Hunter/.test(t) && /\$0\s*You still owe/.test(t), 'Dana money\n' + t);
  assert.match(t, /You paid \$5/);
  await p.click('[data-goto="orders:unpaid"]'); t = await p.locator('#list').innerText(); assert.ok(/Rex owner/.test(t) && !/Eve/.test(t), 'see unpaid');
  await tab('activity'); t = await view(); assert.ok(/Sold The Card to Eve/.test(t) && !/set up the shop/.test(t), 'her own activity only');
  await tab('cards'); await open('Ann Lee'); assert.strictEqual(await p.locator('#detail [data-card]').count(), 0, 'only the owner switches cards off'); await close();
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits a phone screen');

  // ---- the old owner address forwards here
  const r = await fetch(BASE + '/owner/', { redirect: 'manual' }); assert.ok([301, 308].includes(r.status) && /\/dev\/$/.test(r.headers.get('location')), 'owner forwards: ' + r.status);
  assert.deepStrictEqual(errs, []);
  console.log('dev ok'); await b.close();
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
