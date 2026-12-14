// Claude's drafts in the Inbox: drafts are saved on messages (one email to the owner per batch), shown with Send, Edit
// and Delete, blanks like [[pickup time]] lock Send until they're filled in, a deleted draft isn't redrafted until the
// customer writes back, and nothing about a draft ever reaches the customer.
const assert = require('assert');
const { chromium } = require('playwright');
const { call } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const mailTo = async (to, re) => { for (let i = 0; i < 25; i++) { const m = (await mails()).find(x => x.to[0] === to && re.test(x.subject + '\n' + x.text)); if (m) return m; await wait(150); } return null; };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const verify = async email => { let vm; for (let i = 0; i < 30 && !vm; i++) { vm = (await mails()).filter(x => x.to[0] === email && /#verify=/.test(x.text)).pop(); if (!vm) await wait(150); } await call('POST', '/api/account/verify', { token: /#verify=([A-Z0-9]+)/.exec(vm.text)[1] }); };
  const hunter = await call('POST', '/api/account/signup', { name: 'Hunter W', email: 'hunter@example.com', password: 'hunter-w-2026' }, null, null, '10.97.0.5');
  await verify('hunter@example.com');
  await call('POST', '/api/customers/' + (await call('GET', '/api/account/me', null, null, hunter.cookie)).data.me.id + '/me', { on: true }, owner);
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, null, null, '10.97.0.1');
  await verify('kim@example.com');

  // ---- two messages: Dana from the Contact page (email only), Kim from her account
  assert.ok((await call('POST', '/api/contact', { name: 'Dana Ruiz', email: 'dana@example.com', topic: 'An order', message: 'When can I pick up my card?' }, null, null, '10.97.0.2')).data.ok);
  assert.ok((await call('POST', '/api/contact', { name: 'Kim Park', email: 'kim@example.com', topic: 'A question', message: 'Do you make pet tags?' }, null, kim.cookie, '10.97.0.1')).data.ok);
  let list = (await call('GET', '/api/messages', null, owner)).data.messages;
  const dana = list.find(x => x.name === 'Dana Ruiz'), km = list.find(x => x.name === 'Kim Park');
  assert.ok(dana && km && km.account, 'both in the Inbox, Kim\'s tied to her account');
  assert.deepStrictEqual([dana.draft, dana.draftOld, dana.draftDeleted], ['', false, false]);

  // ---- drafts saved in one go: one email to the owner, none to the customers
  const before = (await mails()).length;
  let r = await call('POST', '/api/messages/drafts', { drafts: [{ id: dana.id, text: 'Hi Dana, it\'s ready. We can meet [[pickup time]].' }, { id: km.id, text: 'Hi Kim, we do. Build one on the Pet tag page.' }, { id: 9999, text: 'x' }] }, owner);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.deepStrictEqual([r.data.saved.length, r.data.skipped.length, r.data.mailed], [2, 1, true]);
  const note = await mailTo('hunter@example.com', /2 replies are ready/);
  assert.ok(note, 'the owner is emailed'); assert.match(note.text, /Dana Ruiz[\s\S]*Kim Park[\s\S]*Nothing has been sent[\s\S]*highlighted blanks[\s\S]*\/dev\/#go=inbox/);
  await wait(300);
  const after = (await mails()).slice(before);
  assert.deepStrictEqual(after.map(x => x.to[0]), ['hunter@example.com'], 'only the owner hears about drafts');
  // a blank can't go out, by the API either
  r = await call('POST', '/api/messages/' + dana.id + '/reply', { text: 'We can meet [[pickup time]].' }, owner);
  assert.strictEqual(r.status, 400); assert.match(r.data.error, /double brackets/);
  // Kim's own view never shows a draft
  assert.ok(!JSON.stringify((await call('GET', '/api/account', null, null, kim.cookie)).data).includes('Pet tag page'), 'drafts stay on our side');
  // a draft saved with mail off sends nothing
  const b2 = (await mails()).length;
  assert.strictEqual((await call('POST', '/api/messages/drafts', { drafts: [{ id: km.id, text: 'Hi Kim, we do. Build one on the Pet tag page.' }], mail: false }, owner)).data.mailed, false);
  await wait(300); assert.strictEqual((await mails()).length, b2);
  console.log('api ok');

  // ---- the dev Inbox: tags, the Today box, Send / Edit / Delete
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.97.0.9' } });
  const d = await c.newPage(); d.on('pageerror', e => errors.push(String(e))); d.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await d.goto(BASE + '/dev/?x#go=today'); await d.waitForSelector('.msgbox');
  assert.match(await d.innerText('.msgbox'), /2 messages to answer[\s\S]*2 replies are drafted, ready to send/);
  await d.goto(BASE + '/dev/?y#go=inbox'); await d.waitForSelector('.dtag');
  assert.deepStrictEqual(await d.locator('.dtag').allInnerTexts(), ['Draft ready', 'Draft ready']);

  // Dana's has a blank: highlighted, Send off, Edit selects it so typing replaces it
  await d.goto(BASE + '/dev/?z#open=msg:' + dana.id); await d.waitForSelector('#draftbox');
  assert.strictEqual(await d.innerText('#draftbox mark.blank'), 'pickup time');
  assert.ok(await d.isDisabled('[data-draftsend]'), 'Send waits for the blank');
  assert.ok(await d.locator('form[data-form="reply"]').isHidden(), 'the reply box stays tucked away');
  await d.click('[data-draftedit]');
  assert.ok(await d.locator('#draftbox').isHidden());
  assert.strictEqual(await d.evaluate(() => { const t = document.getElementById('rp-text'); return t.value.slice(t.selectionStart, t.selectionEnd); }), '[[pickup time]]');
  await d.keyboard.type('Friday at 3 at the library');
  await d.click('form[data-form="reply"] [type=submit]');
  const sentDana = await mailTo('dana@example.com', /Friday at 3 at the library/);
  assert.ok(sentDana, 'Dana gets the edited reply'); assert.ok(!/\[\[/.test(sentDana.text));
  assert.strictEqual(sentDana.reply_to, 'hunter@example.com', 'if Dana replies, it reaches the owner instead of bouncing');
  list = (await call('GET', '/api/messages', null, owner)).data.messages;
  assert.deepStrictEqual([list.find(x => x.id === dana.id).draft, !!list.find(x => x.id === dana.id).doneAt], ['', true], 'sent: the draft is gone and it\'s answered');

  // Kim's: Send as it is
  await d.goto(BASE + '/dev/?a#open=msg:' + km.id); await d.waitForSelector('#draftbox');
  assert.match(await d.innerText('#draftbox'), /Send puts it in their account/);
  await d.click('[data-draftsend]');
  for (let i = 0; i < 30 && (await call('GET', '/api/messages', null, owner)).data.messages.find(x => x.id === km.id).draft; i++) await wait(150);
  assert.ok(JSON.stringify((await call('GET', '/api/account', null, null, kim.cookie)).data).includes('Pet tag page'), 'Kim sees the reply in her account');

  // Kim writes back: drafted again, then she writes once more, so the draft is old
  assert.ok((await call('POST', '/api/account/messages/' + km.id + '/reply', { text: 'Great, what sizes?' }, null, kim.cookie)).status < 300);
  await call('POST', '/api/messages/drafts', { drafts: [{ id: km.id, text: 'One size, about a quarter.' }], mail: false }, owner);
  assert.ok((await call('POST', '/api/account/messages/' + km.id + '/reply', { text: 'Also, any colors?' }, null, kim.cookie)).status < 300);
  let k2 = (await call('GET', '/api/messages', null, owner)).data.messages.find(x => x.id === km.id);
  assert.deepStrictEqual([k2.draftOld, k2.draftDeleted], [true, false]);
  await d.goto(BASE + '/dev/?b#go=inbox'); await d.waitForSelector('.dtag');
  assert.strictEqual(await d.innerText('.dtag'), 'Draft is old');
  await d.goto(BASE + '/dev/?c#open=msg:' + km.id); await d.waitForSelector('#draftbox');
  assert.match(await d.innerText('#draftbox'), /They wrote again after this was drafted/);
  // Delete: gone, and remembered so it isn't drafted again until she writes back
  await d.click('[data-draftdel]');
  for (let i = 0; i < 30 && (await call('GET', '/api/messages', null, owner)).data.messages.find(x => x.id === km.id).draft; i++) await wait(150);
  k2 = (await call('GET', '/api/messages', null, owner)).data.messages.find(x => x.id === km.id);
  assert.deepStrictEqual([k2.draft, k2.draftDeleted, !!k2.doneAt], ['', true, false], 'deleted, still waiting on an answer');
  await d.waitForSelector('form[data-form="reply"]:not([hidden])');
  assert.ok((await call('POST', '/api/account/messages/' + km.id + '/reply', { text: 'Never mind, found it.' }, null, kim.cookie)).status < 300);
  assert.strictEqual((await call('GET', '/api/messages', null, owner)).data.messages.find(x => x.id === km.id).draftDeleted, false, 'she wrote back, so it can be drafted again');
  // the API only lets drafts be deleted, not written, from the page
  assert.strictEqual((await call('POST', '/api/messages/' + km.id + '/draft', { text: 'x' }, owner)).status, 405);

  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('drafts ok');
})().catch(e => { console.error(e); process.exit(1); });
