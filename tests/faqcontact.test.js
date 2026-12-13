// The Q&A (written on the dev side, shown on the Questions page and on products) and the Contact page (messages land
// in the dev side's Inbox and are answered by email from there).
// Run against `wrangler dev` with an empty database and the mock push and mail server on 8798.
const assert = require('assert');
const { chromium } = require('playwright');
const { call } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const mails = async () => (await (await fetch(MOCK + '/log')).json()).filter(x => x.kind === 'mail');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await wait(150); } throw new Error('timed out: ' + what); };
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const start = (await call('GET', '/api/faq')).data.faqs;
  assert.ok(start.length >= 10 && start.some(x => /refund/i.test(x.q)), 'the Q&A starts from what the site says');
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
  const phone = () => b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await (await phone()).newPage(); watch(p);
  // ---- the Questions page: topics, search, and a way to ask
  await p.goto(BASE + '/help/'); await p.waitForSelector('.qa');
  assert.deepStrictEqual(await p.$$eval('.topic h2', h => h.map(x => x.textContent)), ['Ordering and paying', 'Your tag', 'Looks', 'Plans']);
  await p.fill('#q', 'refund'); assert.strictEqual(await p.locator('.qa').count(), 1); assert.ok(await p.$eval('.qa', d => d.open), 'a search opens what it finds');
  await p.fill('#q', 'zzzz'); assert.match(await p.innerText('#list'), /Nothing matches “zzzz”/);
  assert.strictEqual(await p.getAttribute('.ask a', 'href'), '/contact/');
  await p.click('#sn-brand'); assert.match(await p.innerText('#sn-menu'), /Questions[\s\S]*Contact us/);
  // a product's own questions show in its sheet
  await p.goto(BASE + '/shop/'); await p.click('[data-open="card"]'); await p.waitForSelector('#sheet.on .pqa');
  assert.match(await p.innerText('#sheet .pqa'), /Questions[\s\S]*What's the sticker on my card\?/);
  console.log('questions page ok');

  // ---- the dev side writes them
  const d = await (await phone()).newPage(); watch(d);
  await d.goto(BASE + '/dev/'); await d.evaluate(k => localStorage.setItem('ew.key', k), owner); await d.goto(BASE + '/dev/?x#go=faq');
  await d.waitForSelector('[data-open="faq:new"]'); await d.click('[data-open="faq:new"]'); await d.waitForSelector('[data-form="faq"]');
  await d.click('[data-form="faq"] [type=submit]'); await d.waitForFunction(() => /Write the question/.test(document.getElementById('fq-err').textContent));
  await d.fill('#fq-topic', 'Your tag'); await d.fill('#fq-q', 'Does it need a battery?'); await d.fill('#fq-a', 'No. The chip is powered by the phone that taps it.'); await d.selectOption('#fq-p', 'pettag');
  await d.click('[data-form="faq"] [type=submit]'); await d.waitForFunction(() => /Question added/.test(document.getElementById('toast').textContent));
  let faqs = (await call('GET', '/api/faq')).data.faqs, mine = faqs.find(x => x.q === 'Does it need a battery?');
  assert.deepStrictEqual([mine.topic, mine.product], ['Your tag', 'pettag']);
  // it's last in its topic; move it up one
  const inTopic = () => faqs.filter(x => x.topic === 'Your tag').map(x => x.q);
  assert.strictEqual(inTopic().pop(), 'Does it need a battery?');
  await d.waitForSelector('[data-faqmove="-1"]'); await d.click('[data-faqmove="-1"]'); await d.waitForFunction(() => /Moved up/.test(document.getElementById('toast').textContent));
  faqs = (await call('GET', '/api/faq')).data.faqs; assert.strictEqual(inTopic().slice(-2)[0], 'Does it need a battery?');
  await p.goto(BASE + '/shop/'); await p.click('[data-open="pettag"]'); await p.waitForSelector('#sheet.on .pqa'); assert.match(await p.innerText('#sheet .pqa'), /Does it need a battery\?/);
  // hidden: off the site
  await d.check('[data-form="faq"] [name="hidden"]'); await d.click('[data-form="faq"] [type=submit]'); await d.waitForFunction(() => /Question saved/.test(document.getElementById('toast').textContent));
  assert.ok(!(await call('GET', '/api/faq')).data.faqs.some(x => x.q === 'Does it need a battery?'));
  // delete, after asking
  await d.click('[data-delask="faq:' + mine.id + '"]'); await d.waitForSelector('[data-faqdel]'); await d.click('[data-faqdel]');
  await d.waitForFunction(() => /Question deleted/.test(document.getElementById('toast').textContent));
  assert.ok(!(await call('GET', '/api/faqs', null, owner)).data.faqs.some(x => x.id === mine.id));
  console.log('q&a editing ok');

  // ---- the Contact page
  await p.goto(BASE + '/contact/'); await p.fill('#c-name', 'Jo Bloggs'); await p.fill('#c-msg', 'Do you ship to Georgia?');
  await p.click('#f [type=submit]'); await p.waitForFunction(() => /email or phone number/.test(document.getElementById('err').textContent));
  await p.fill('#c-email', 'jo@example.com'); await p.selectOption('#c-topic', 'An order'); await p.click('#f [type=submit]');
  await p.waitForFunction(() => /Thanks, it's sent/.test(document.body.innerText)); assert.match(await p.innerText('.done'), /by email at jo@example\.com/);
  assert.strictEqual((await call('POST', '/api/contact', { name: 'Bot', email: 'b@example.com', message: 'Buy pills', website: 'spam.com' })).status, 200, 'spam is dropped quietly');
  // it's on Today and in the Inbox; answering by email marks it answered
  await fetch(MOCK + '/clear', { method: 'POST' });
  await d.evaluate(() => { location.hash = 'go=today'; }); await d.click('.top [data-act="refresh"]'); await d.waitForSelector('.msgbox');
  assert.match(await d.innerText('.msgbox'), /1 message to answer[\s\S]*Jo Bloggs/);
  await d.click('.msgbox'); await d.waitForSelector('.row.unread'); await d.click('.row.unread'); await d.waitForSelector('[data-form="reply"]');
  assert.match(await d.innerText('#detail'), /Jo Bloggs[\s\S]*An order · jo@example\.com[\s\S]*Do you ship to Georgia\?/);
  await d.fill('#rp-text', 'Hi Jo, yes we do. Order on the site and we post it.'); await d.click('[data-form="reply"] [type=submit]');
  await d.waitForFunction(() => /Reply sent/.test(document.getElementById('toast').textContent));
  const m = await until(async () => (await mails()).find(x => x.to[0] === 'jo@example.com'), 'reply email');
  assert.match(m.subject, /your message to Etchwell/); assert.match(m.text, /yes we do[\s\S]*> Do you ship to Georgia\?/);
  const msg = (await call('GET', '/api/messages', null, owner)).data.messages[0];
  assert.ok(msg.repliedAt && msg.doneAt && msg.readAt, 'answered');
  assert.strictEqual((await call('GET', '/api/messages', null, owner)).data.messages.length, 1, 'the spam one was never kept');
  console.log('contact ok');
  assert.deepStrictEqual(errors, []);
  console.log('faq and contact ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
