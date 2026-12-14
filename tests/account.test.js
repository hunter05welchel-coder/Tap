// Customer accounts on etchwelltap.com, run against `wrangler dev` started with the mock push and mail server on
// 8798 (/tmp/wr/fresh-acc.sh, then node /tmp/wr/mockpush.js). Server rules first, then the pages in Chrome.
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', MOCK = 'http://127.0.0.1:8798';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(method, path, { key, body, cookie, ip, origin } = {}) {
  const headers = {};
  if (key) headers.authorization = 'Bearer ' + key;
  if (cookie) headers.cookie = cookie;
  if (ip) headers['cf-connecting-ip'] = ip;
  if (origin) headers.origin = origin;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const set = r.headers.get('set-cookie') || '';
  const m = /ew_s=(es_[A-Z0-9]{32})/.exec(set);
  let data = null; try { data = await r.json(); } catch (e) { }
  return { status: r.status, data, cookie: m ? 'ew_s=' + m[1] : '', set };
}
const mockLog = async () => (await fetch(MOCK + '/log')).json();
const mockClear = () => fetch(MOCK + '/clear', { method: 'POST' });
const newPhone = async name => (await fetch(MOCK + '/sub/' + name)).json();
async function waitLog(pred, what) {
  for (let i = 0; i < 40; i++) { const l = (await mockLog()).filter(pred); if (l.length) return l; await sleep(150); }
  throw new Error('never arrived: ' + what + '\n' + JSON.stringify(await mockLog(), null, 1));
}
const linkToken = (link, kind) => (new RegExp('#' + kind + '=([A-Z0-9]+)$').exec(link) || [])[1];

(async () => {
  // ---------------------------------------------------------------- the server
  let r = await call('POST', '/api/setup', { body: { name: 'Hunter' } });
  const owner = r.data.key;
  const make = (type, name, payload) => call('POST', '/api/cards', { key: owner, body: { type, name, payload } });
  const order = (body, opts = {}) => call('POST', '/api/requests', Object.assign({ body: Object.assign({ type: 'p', name: 'Biscuit', payload: '~p~Biscuit~~386_555_0100~Ann~~~', contact: { name: 'Ann Lee', phone: '386 555 0100', email: 'ann@example.com' } }, body) }, opts));

  // signed out: the page's quiet check, and everything else needs a login
  assert.deepStrictEqual((await call('GET', '/api/account/me')).data, { me: null });
  assert.deepStrictEqual((await call('GET', '/api/account')).data, { me: null });
  assert.strictEqual((await call('POST', '/api/account/logout', { body: {} })).status, 401);
  assert.strictEqual((await call('GET', '/api/customers')).status, 401, 'the customer list is for Etchwell only');

  // a guest order gets a one-time claim; ordering never needs an account
  r = await order({ forWhom: 'me' }, { ip: '10.0.0.1' });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.data.account, false); assert.match(r.data.claim, /^[A-Z0-9]{24}$/);
  const annClaim = r.data.claim, annRef = r.data.ref;

  // sign up: checks, then a session cookie that is HttpOnly, Secure and SameSite=Lax
  for (const [b, code] of [[{ name: '', email: 'a@b.co', password: 'longenough' }, 400], [{ name: 'A', email: 'nope', password: 'longenough' }, 400], [{ name: 'A', email: 'a@b.co', password: 'short' }, 400]])
    assert.strictEqual((await call('POST', '/api/account/signup', { body: b, ip: '10.0.0.2' })).status, code);
  r = await call('POST', '/api/account/signup', { body: { name: 'Ann Lee', email: 'Ann@Example.com', phone: '386 555 0100', password: 'biscuit-2026', claims: [annClaim, 'NOTAREALCLAIM'] }, ip: '10.0.0.2' });
  assert.strictEqual(r.status, 201); assert.strictEqual(r.data.adopted, 1, 'the order from this phone joins the account');
  assert.match(r.set, /HttpOnly/); assert.match(r.set, /Secure/); assert.match(r.set, /SameSite=Lax/);
  assert.strictEqual(r.data.me.email, 'ann@example.com'); assert.ok(!('pass' in r.data.me));
  const ann = r.cookie, annId = r.data.me.id;
  assert.strictEqual((await call('POST', '/api/account/signup', { body: { name: 'X', email: 'ann@example.com', password: 'whatever12' }, ip: '10.0.0.3' })).status, 409);
  // a claim works once: a second account can't take the same order
  r = await call('POST', '/api/account/signup', { body: { name: 'Mal', email: 'mal@example.com', password: 'mallory-99', claims: [annClaim] }, ip: '10.0.0.4' });
  assert.strictEqual(r.data.adopted, 0); const mal = r.cookie;
  // a welcome email with a link to confirm it
  let mails = await waitLog(x => x.kind === 'mail' && x.to[0] === 'ann@example.com', 'verify mail');
  const verifyTok = (/#verify=([A-Z0-9]+)/.exec(mails[0].text) || [])[1]; assert.ok(verifyTok, mails[0].text);
  assert.match(mails[0].from, /etchwelltap\.com/);

  // the account shows the order; Mallory sees nothing of Ann's
  r = await call('GET', '/api/account', { cookie: ann });
  assert.strictEqual(r.data.orders.length, 1); assert.strictEqual(r.data.orders[0].ref, annRef); assert.strictEqual(r.data.tags.length, 0);
  assert.strictEqual((await call('GET', '/api/account', { cookie: mal })).data.orders.length, 0);

  // a phone number alone never claims anything: an order with Ann's number but no claim stays a guest order
  r = await order({ name: 'Rex', contact: { name: 'Someone', phone: '386 555 0100', email: '' } }, { ip: '10.0.0.5' });
  assert.strictEqual(r.data.account, false);
  // an email match only counts once the email is checked
  r = await order({ name: 'Pip', contact: { name: 'Ann', phone: '', email: 'ann@example.com' } }, { ip: '10.0.0.5' });
  assert.strictEqual(r.data.account, false, 'unchecked email: not joined');
  r = await call('POST', '/api/account/verify', { body: { token: verifyTok } });
  assert.strictEqual(r.data.verified, true); assert.strictEqual(r.data.adopted, 1, 'checking the email brings in the Pip order');
  assert.strictEqual((await call('POST', '/api/account/verify', { body: { token: verifyTok } })).status, 400, 'a link works once');
  r = await order({ name: 'Moss', contact: { name: 'Ann', phone: '', email: 'ANN@example.com' } }, { ip: '10.0.0.6' });
  assert.strictEqual(r.data.account, true); assert.ok(!r.data.claim);

  // signed in: the order goes straight in, and a gift is marked as one
  r = await order({ name: 'Juniper', forWhom: 'gift', contact: { name: 'Ann', phone: '386 555 0100', email: '' } }, { cookie: ann, ip: '10.0.0.7' });
  assert.strictEqual(r.data.account, true); const giftRef = r.data.ref;
  r = await call('GET', '/api/account', { cookie: ann });
  assert.strictEqual(r.data.orders.length, 4); assert.strictEqual(r.data.orders.find(o => o.ref === giftRef).forWhom, 'gift');

  // Etchwell makes the cards: the tag joins the account it was ordered from (a gift waits to be handed over)
  const reqs = (await call('GET', '/api/requests', { key: owner })).data.requests;
  const reqOf = ref => reqs.find(x => x.ref === ref);
  assert.strictEqual(reqOf(annRef).account.email, 'ann@example.com'); assert.strictEqual(reqOf(giftRef).forWhom, 'gift');
  const petCard = (await make('p', 'Biscuit', '~p~Biscuit~~386_555_0100~Ann~~~')).data.card;
  const giftCard = (await make('f', 'Juniper', '~f~Juniper~~386_555_0100~~~~')).data.card;
  await call('POST', '/api/requests/' + reqOf(annRef).id, { key: owner, body: { status: 'done', cardCode: petCard.code } });
  await call('POST', '/api/requests/' + reqOf(giftRef).id, { key: owner, body: { status: 'done', cardCode: giftCard.code } });
  r = await call('GET', '/api/account', { cookie: ann });
  const roles = Object.fromEntries(r.data.tags.map(t => [t.code, t.role]));
  assert.deepStrictEqual(roles, { [petCard.code]: 'owner', [giftCard.code]: 'gift' });
  assert.strictEqual((await call('GET', '/api/cards', { key: owner })).data.cards.find(c => c.code === petCard.code).owners[0].email, 'ann@example.com');

  // taps: the owner's own taps don't count or alert; anyone else's do
  const phone1 = await newPhone('ann-phone');
  assert.strictEqual((await call('POST', '/api/account/push', { cookie: ann, body: { endpoint: 'https://evil.example.com/x', keys: phone1.keys } })).status, 400, 'only real push services');
  r = await call('POST', '/api/account/push', { cookie: ann, body: phone1 }); assert.strictEqual(r.data.phones, 1);
  await mockClear();
  r = await call('POST', '/api/account/push/test', { cookie: ann, body: {} }); assert.strictEqual(r.data.sent, 1);
  let pushes = await waitLog(x => x.kind === 'push', 'test push');
  assert.strictEqual(pushes[0].data.title, 'Alerts are on'); assert.strictEqual(pushes[0].urgency, 'high');
  assert.ok(!(await mockLog()).some(x => x.kind === 'push-error'));
  await mockClear();
  r = await call('GET', '/api/card/' + petCard.code, { cookie: ann });
  assert.ok(!r.data.found, 'no finder button for the owner');
  await sleep(500); assert.strictEqual((await mockLog()).length, 0, 'no alert for your own tap');
  r = await call('GET', '/api/card/' + petCard.code);
  assert.strictEqual(r.data.found, true);
  pushes = await waitLog(x => x.kind === 'push', 'lost alert');
  assert.match(pushes[0].data.title, /Biscuit/); assert.strictEqual(pushes[0].data.url, '/account/#tag=' + petCard.code);
  mails = await waitLog(x => x.kind === 'mail' && /Biscuit/.test(x.subject), 'alert email');
  assert.match(mails[0].text, /\/account\/#tag=/);
  // a second tap a moment later doesn't buzz again, but still counts
  await mockClear(); await call('GET', '/api/card/' + petCard.code); await sleep(500);
  assert.strictEqual((await mockLog()).filter(x => x.kind === 'push').length, 0, 'at most one alert every few minutes');
  // a business card isn't watched, and a tag in nobody's account never shows the finder button
  assert.ok(!(await call('GET', '/api/card/' + (await make('p', 'Stray', '~p~Stray~')).data.card.code)).data.found);
  // the finder shares where they are: a map link goes out
  await mockClear();
  assert.strictEqual((await call('POST', '/api/found/' + petCard.code, { body: { lat: 0, lng: 0 } })).status, 400);
  assert.strictEqual((await call('POST', '/api/found/' + petCard.code, { body: { lat: 29.21, lng: -81.02 }, origin: 'https://evil.example.com' })).status, 403);
  r = await call('POST', '/api/found/' + petCard.code, { body: { lat: 29.2108123, lng: -81.0228345 } }); assert.strictEqual(r.status, 200);
  pushes = await waitLog(x => x.kind === 'push', 'location push');
  assert.strictEqual(pushes[0].data.url, 'https://www.google.com/maps?q=29.21081,-81.02283', 'rounded to about a metre');
  r = await call('GET', '/api/account', { cookie: ann });
  const pet = r.data.tags.find(t => t.code === petCard.code);
  assert.strictEqual(pet.taps.total, 2); assert.strictEqual(pet.taps.days[13], 2); assert.strictEqual(pet.location.lat, 29.21081);

  // a phone that unsubscribed is forgotten the next time
  await fetch(MOCK + '/gone/ann-phone', { method: 'POST' });
  await call('POST', '/api/account/push/test', { cookie: ann, body: {} });
  assert.strictEqual((await call('GET', '/api/account', { cookie: ann })).data.phones, 0);

  // email alerts can be turned off
  r = await call('PUT', '/api/account/me', { cookie: ann, body: { emailAlerts: false } }); assert.strictEqual(r.data.me.emailAlerts, false);
  await call('PUT', '/api/account/me', { cookie: ann, body: { emailAlerts: true } });

  // sharing: owner only, the link works once, the person sees it and gets alerts, the owner can take it back
  assert.strictEqual((await call('POST', '/api/account/tags/' + petCard.code + '/share', { cookie: mal, body: {} })).status, 404, 'not your tag');
  assert.strictEqual((await call('POST', '/api/account/tags/' + giftCard.code + '/share', { cookie: ann, body: {} })).status, 403, 'hand a gift over before sharing it');
  r = await call('POST', '/api/account/tags/' + petCard.code + '/share', { cookie: ann, body: {} }); assert.strictEqual(r.data.days, 7);
  const shareTok = linkToken(r.data.link, 'share'); assert.ok(shareTok, r.data.link);
  assert.strictEqual((await call('POST', '/api/account/claim', { cookie: ann, body: { kind: 'share', token: shareTok } })).status, 400, 'not for yourself');
  r = await call('POST', '/api/account/signup', { body: { name: 'Sam Lee', email: 'sam@example.com', password: 'sam-lee-2026' }, ip: '10.0.0.8' }); const sam = r.cookie;
  r = await call('POST', '/api/account/claim', { cookie: sam, body: { kind: 'share', token: shareTok } }); assert.strictEqual(r.data.from, 'Ann Lee');
  assert.strictEqual((await call('POST', '/api/account/claim', { cookie: mal, body: { kind: 'share', token: shareTok } })).status, 400, 'a share link works once');
  r = await call('GET', '/api/account', { cookie: sam });
  assert.strictEqual(r.data.tags[0].role, 'shared'); assert.strictEqual(r.data.tags[0].owner, 'Ann Lee');
  assert.strictEqual((await call('POST', '/api/account/tags/' + petCard.code + '/give', { cookie: sam, body: {} })).status, 403, 'a shared person can\'t give it away');
  assert.strictEqual((await call('GET', '/api/card/' + petCard.code, { cookie: sam })).data.found, undefined, 'Sam\'s own taps don\'t alert');
  r = await call('GET', '/api/account', { cookie: ann }); const samId = r.data.tags.find(t => t.code === petCard.code).people[0].id;
  r = await call('POST', '/api/account/tags/' + petCard.code + '/remove', { cookie: ann, body: { customer: samId } });
  assert.strictEqual(r.data.tags.find(t => t.code === petCard.code).people.length, 0);
  assert.strictEqual((await call('GET', '/api/account', { cookie: sam })).data.tags.length, 0);

  // a gift: Ann sends a link, Sam opens it, it leaves Ann's account and is Sam's alone
  r = await call('POST', '/api/account/tags/' + giftCard.code + '/give', { cookie: ann, body: {} }); assert.strictEqual(r.data.days, 30);
  const giftTok = linkToken(r.data.link, 'claim');
  r = await call('POST', '/api/account/claim', { cookie: sam, body: { kind: 'gift', token: giftTok } }); assert.strictEqual(r.data.kind, 'gift');
  assert.ok(!(await call('GET', '/api/account', { cookie: ann })).data.tags.some(t => t.code === giftCard.code));
  assert.strictEqual((await call('GET', '/api/account', { cookie: sam })).data.tags[0].role, 'owner');
  assert.strictEqual((await call('POST', '/api/account/claim', { cookie: mal, body: { kind: 'gift', token: giftTok } })).status, 400);
  assert.strictEqual((await call('POST', '/api/account/claim', { cookie: mal, body: { kind: 'share', token: giftTok } })).status, 400, 'a gift link isn\'t a share link');
  assert.strictEqual((await call('POST', '/api/account/tags/' + giftCard.code + '/remove', { cookie: sam, body: {} })).status, 400, 'an owner hands over instead of leaving');

  // asking for a change makes a request for Etchwell, tied to the card
  assert.strictEqual((await call('POST', '/api/account/tags/' + petCard.code + '/change', { cookie: ann, body: { note: ' ' } })).status, 400);
  r = await call('POST', '/api/account/tags/' + petCard.code + '/change', { cookie: ann, body: { note: 'New number: 386 555 0111' } }); assert.strictEqual(r.status, 201);
  const ch = (await call('GET', '/api/requests', { key: owner })).data.requests.find(x => x.ref === r.data.ref);
  assert.strictEqual(ch.item, 'change'); assert.strictEqual(ch.cardCode, petCard.code); assert.strictEqual(ch.account.email, 'ann@example.com');

  // logging in: wrong password, then right; the cookie only works until logout
  assert.strictEqual((await call('POST', '/api/account/login', { body: { email: 'ann@example.com', password: 'wrong-pass' }, ip: '10.0.1.1' })).status, 401);
  r = await call('POST', '/api/account/login', { body: { email: 'ANN@example.com', password: 'biscuit-2026' }, ip: '10.0.1.1' }); const ann2 = r.cookie; assert.ok(ann2);
  assert.strictEqual((await call('POST', '/api/account/logout', { cookie: ann2, body: {} })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/account', { cookie: ann2 })).data, { me: null });
  // eight wrong passwords lock that email for a while, even with the right one
  for (let i = 0; i < 8; i++) await call('POST', '/api/account/login', { body: { email: 'mal@example.com', password: 'guess' + i }, ip: '10.0.2.' + i });
  assert.strictEqual((await call('POST', '/api/account/login', { body: { email: 'mal@example.com', password: 'mallory-99' }, ip: '10.0.3.1' })).status, 429);
  // requests from another site are refused
  assert.strictEqual((await call('POST', '/api/account/login', { body: { email: 'ann@example.com', password: 'biscuit-2026' }, origin: 'https://evil.example.com' })).status, 403);

  // forgot password: the same answer either way; the link works once and signs out other phones
  await mockClear();
  assert.deepStrictEqual((await call('POST', '/api/account/forgot', { body: { email: 'nobody@example.com' }, ip: '10.0.4.1' })).data, { mail: true });
  assert.deepStrictEqual((await call('POST', '/api/account/forgot', { body: { email: 'ann@example.com' }, ip: '10.0.4.1' })).data, { mail: true });
  mails = await waitLog(x => x.kind === 'mail' && /Reset/.test(x.subject), 'reset mail');
  assert.strictEqual(mails.length, 1, 'only a real account gets an email');
  const resetTok = (/#reset=([A-Z0-9]+)/.exec(mails[0].text) || [])[1];
  assert.strictEqual((await call('POST', '/api/account/reset', { body: { token: resetTok, password: 'short' } })).status, 400);
  r = await call('POST', '/api/account/reset', { body: { token: resetTok, password: 'new-biscuit-1' } }); assert.strictEqual(r.status, 200); const ann3 = r.cookie;
  assert.deepStrictEqual((await call('GET', '/api/account', { cookie: ann })).data, { me: null }, 'old sessions end after a reset');
  assert.strictEqual((await call('POST', '/api/account/reset', { body: { token: resetTok, password: 'another-one-2' } })).status, 400);

  // Etchwell's side: the customer list, plans, a reset link for someone without email, putting a tag in an account
  r = await call('GET', '/api/customers', { key: owner });
  const annRow = r.data.customers.find(c => c.email === 'ann@example.com');
  assert.ok(annRow && !('pass' in annRow) && annRow.verified && annRow.tags.length === 1);
  assert.strictEqual((await call('POST', '/api/customers/' + annId + '/plans', { key: owner, body: { kind: 'gold', months: 1 } })).status, 400);
  r = await call('POST', '/api/customers/' + annId + '/plans', { key: owner, body: { kind: 'plus', months: 3 } });
  const plan = r.data.customer.plans[0]; assert.strictEqual(plan.name, 'Etchwell Unlimited'); assert.ok(plan.active);
  r = await call('POST', '/api/customers/' + annId + '/plans', { key: owner, body: { kind: 'plus', months: 1 } });
  assert.strictEqual(r.data.customer.plans.length, 1, 'more months extend the plan'); assert.ok(r.data.customer.plans[0].ends - plan.ends > 29 * 86400000);
  assert.strictEqual((await call('GET', '/api/account', { cookie: ann3 })).data.plans[0].active, true);
  assert.strictEqual((await call('GET', '/api/requests', { key: owner })).data.requests.find(x => x.ref === annRef).account.plus, true);
  r = await call('POST', '/api/customers/' + annId + '/reset', { key: owner, body: {} }); assert.strictEqual(r.data.hours, 24); assert.ok(linkToken(r.data.link, 'reset'));
  const loose = (await make('f', 'Keys', '~f~Keys~')).data.card;
  assert.strictEqual((await call('POST', '/api/cards/' + loose.code + '/owner', { key: owner, body: { email: 'nobody@example.com' } })).status, 404);
  r = await call('POST', '/api/cards/' + loose.code + '/owner', { key: owner, body: { email: 'sam@example.com' } }); assert.strictEqual(r.data.card.owners[0].name, 'Sam Lee');
  r = await call('POST', '/api/cards/' + loose.code + '/owner', { key: owner, body: { remove: r.data.card.owners[0].id } }); assert.strictEqual(r.data.card.owners.length, 0);
  // staff can make reset links but not end plans
  const dana = (await call('POST', '/api/people', { key: owner, body: { name: 'Dana' } })).data.key;
  assert.strictEqual((await call('POST', '/api/customers/' + annId + '/plans/' + plan.id + '/end', { key: dana, body: {} })).status, 403);
  r = await call('POST', '/api/customers/' + annId + '/plans/' + plan.id + '/end', { key: owner, body: {} }); assert.strictEqual(r.data.customer.plans[0].active, false);
  // the export holds accounts but never passwords
  r = await call('GET', '/api/export', { key: owner });
  const dump = JSON.stringify(r.data); assert.ok(/sam@example\.com/.test(dump)); assert.ok(!/pbkdf2|"pass"/i.test(dump), 'no password hashes in the export');

  // deleting an account: needs the password; tags keep working, orders stay with Etchwell
  assert.strictEqual((await call('POST', '/api/account/delete', { cookie: mal, body: { password: 'nope-nope' } })).status, 401);
  assert.strictEqual((await call('POST', '/api/account/delete', { cookie: sam, body: { password: 'sam-lee-2026' } })).status, 200);
  assert.deepStrictEqual((await call('GET', '/api/account', { cookie: sam })).data, { me: null });
  assert.strictEqual((await call('GET', '/api/card/' + giftCard.code)).status, 200);
  console.log('account api ok');

  // ---------------------------------------------------------------- the pages
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const watch = p => { p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };

  // a guest orders in the builder, then makes an account on the same phone: the order is in it
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.1.0.1' } });
  let page = await guest.newPage(); watch(page);
  await page.goto(BASE + '/build/?type=f');
  await page.fill('#f-name', 'House keys');
  await page.fill('#f-phone', '386 555 0122', { timeout: 500 }).catch(() => { });
  for (let i = 0; i < 3 && !(await page.$('#f-cname')); i++) await page.click('#next');
  await page.waitForSelector('[data-for="gift"]');
  assert.strictEqual(await page.getAttribute('[data-for="me"]', 'aria-pressed'), 'true');
  await page.click('[data-for="gift"]');
  assert.match(await page.textContent('#panel, main, body'), /send them a link from your account/);
  assert.match(await page.innerText('body'), /Log in/);
  await page.fill('#f-cname', 'Kim Park'); await page.fill('#f-cphone', '386 555 0122'); await page.fill('#f-cemail', 'kim@example.com');
  await page.click('#next');
  await page.waitForSelector('.done .ref');
  const kimRef = (await page.textContent('.done .ref')).trim();
  assert.strictEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('ew.claims'))).length, 1);
  await page.click('a[href="/account/#new"]');
  await page.waitForSelector('#f-signup');
  assert.match(await page.innerText('main'), /Your order is waiting/);
  await page.fill('#s-name', 'Kim Park'); await page.fill('#s-email', 'kim@example.com'); await page.fill('#s-pass', 'kim-park-2026');
  await page.click('#f-signup [type=submit]');
  await page.waitForSelector('h1#orders');   // nothing made yet: her account opens on the order
  let text = await page.innerText('main');
  assert.match(text, /Your order is in your account now/); assert.match(text, new RegExp(kimRef)); assert.match(text, /a gift/);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('ew.claims')), null, 'the claim is used up');
  // the builder now knows who they are
  await page.goto(BASE + '/build/?type=f');
  for (let i = 0; i < 3 && !(await page.$('#f-cname')); i++) { await page.fill('#f-name', 'Wallet', { timeout: 500 }).catch(() => { }); await page.fill('#f-phone', '386 555 0122', { timeout: 500 }).catch(() => { }); await page.click('#next'); }
  await page.waitForSelector('text=You\'re logged in as');
  assert.strictEqual(await page.inputValue('#f-cname'), 'Kim Park'); assert.strictEqual(await page.inputValue('#f-cemail'), 'kim@example.com');
  // the shop says so too
  await page.goto(BASE + '/shop/'); await page.waitForFunction(() => document.querySelector('.sn-menu a[data-p="/account/"] b').textContent === 'Your account');

  // Ann's account page: her pet tag with taps, location, change request, share link
  const annCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.1.0.2' } });
  page = await annCtx.newPage(); watch(page);
  await page.goto(BASE + '/account/');
  await page.waitForSelector('#f-login');
  await page.fill('#l-email', 'ann@example.com'); await page.fill('#l-pass', 'wrong-one');
  await page.click('#f-login [type=submit]'); await page.waitForSelector('.err');
  assert.match(await page.textContent('.err'), /don’t match/);
  await page.fill('#l-pass', 'new-biscuit-1'); await page.click('#f-login [type=submit]');
  await page.waitForSelector('#tag-' + petCard.code);
  text = await page.innerText('#tag-' + petCard.code);
  assert.match(text, /Biscuit/); assert.match(text, /2\s*taps/); assert.match(text, /shared where they were/);
  assert.strictEqual(await page.getAttribute('#tag-' + petCard.code + ' .where a', 'href'), 'https://www.google.com/maps?q=29.21081,-81.02283');
  // the pet tag itself offers to turn on alerts for this phone (headless Chrome has push, but no push service to reach)
  assert.ok(await page.$('#tag-' + petCard.code + ' [data-act="pushon"]'));
  // Settings: the plan, and the full alerts box with email alerts on
  await page.click('.tabbar [data-view="settings"]'); await page.waitForSelector('h1#settings');
  assert.match(await page.innerText('main'), /Etchwell Unlimited/);
  assert.ok(await page.$('#alerts [data-act="pushon"], #alerts .hint'));
  assert.ok(await page.isChecked('#emailAlerts'));
  assert.strictEqual(await page.evaluate(() => location.hash), '#settings', 'the tab is in the address, so a refresh stays on it');
  await page.click('.tabbar [data-view="tags"]'); await page.waitForSelector('#tag-' + petCard.code);
  // changes: one button, Edit page, which opens their tag in the editor
  assert.strictEqual(await page.locator('[data-change]').count(), 0);
  assert.strictEqual(await page.getAttribute('#tag-' + petCard.code + ' a.btn.gold', 'href'), '/build/?own=' + petCard.code);
  // share link
  await page.click('[data-share="' + petCard.code + '"]');
  await page.waitForSelector('.linkbox');
  const shareLink = (await page.textContent('.linkbox')).trim();
  assert.match(shareLink, /\/account\/#share=[A-Z0-9]{20,}$/);
  // a friend opens it without an account: sign up, and the tag is there, shared
  const friend = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'cf-connecting-ip': '10.1.0.3' } });
  const fp = await friend.newPage(); watch(fp);
  await fp.goto(shareLink);
  await fp.waitForSelector('#f-signup');
  assert.match(await fp.innerText('main'), /sharing a tag with you/);
  await fp.fill('#s-name', 'Lou Lee'); await fp.fill('#s-email', 'lou@example.com'); await fp.fill('#s-pass', 'lou-lee-2026');
  await fp.click('#f-signup [type=submit]');
  await fp.waitForSelector('#tag-' + petCard.code);
  assert.match(await fp.innerText('main'), /Biscuit is shared with you now, from Ann Lee/);
  assert.match(await fp.innerText('#tag-' + petCard.code), /Shared by Ann Lee/);
  assert.ok(!(await fp.$('[data-share="' + petCard.code + '"]')), 'no share button for someone it was shared with');
  // Ann sees Lou and removes them
  await page.reload(); await page.waitForSelector('[data-unshare]');
  await page.click('[data-unshare]'); await page.waitForSelector('#toast.on:has-text("Removed")');
  // log out from the page
  await page.click('.tabbar [data-view="settings"]'); await page.click('[data-act="logout"]'); await page.waitForSelector('#f-login');
  assert.ok(await page.$eval('#tabbar', n => n.hidden), 'no tabs once logged out');
  assert.match(await page.innerText('main'), /logged out/);

  // a stranger finds Biscuit: the page offers to share where they are, and the owner gets the map
  await mockClear();
  const finder = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: { latitude: 29.1902, longitude: -81.0481 }, permissions: ['geolocation'], extraHTTPHeaders: { 'cf-connecting-ip': '10.1.0.4' } });
  const fd = await finder.newPage(); watch(fd);
  await fd.goto(BASE + '/c/?k=' + petCard.code);
  await fd.waitForSelector('.spot button');
  assert.match(await fd.textContent('.spot'), /Share where you are with the owner/);
  await fd.click('.spot button');
  await fd.waitForSelector('.spot-said:has-text("has your location now")');
  assert.ok(!(await fd.$('.spot button')));
  const loc = await waitLog(x => x.kind === 'mail' && /shared where they are/.test(x.subject), 'finder email');
  assert.match(loc[0].text, /maps\?q=29\.1902,-81\.0481/);
  // a business card has no such button
  const biz = (await make('b', 'Ann Lee', 'Ann_Lee~Owner~~386_555_0100~~~~~~~~~~~')).data.card;
  await fd.goto(BASE + '/c/?k=' + biz.code); await fd.waitForSelector('.card h1');
  assert.ok(!(await fd.$('.spot')));

  // a reset link from Etchwell opens the new-password form
  const kimId = (await call('GET', '/api/customers', { key: owner })).data.customers.find(c => c.email === 'kim@example.com').id;
  const resetLink = (await call('POST', '/api/customers/' + kimId + '/reset', { key: owner, body: {} })).data.link;
  const kimCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'cf-connecting-ip': '10.1.0.5' } });
  const kp = await kimCtx.newPage(); watch(kp);
  await kp.goto(resetLink); await kp.waitForSelector('#f-reset');
  await kp.fill('#r-pass', 'kim-new-pass-1'); await kp.click('#f-reset [type=submit]');
  await kp.waitForSelector('.msg:has-text("new password is saved")');
  assert.ok(!/reset=/.test(new URL(kp.url()).hash), 'the token leaves the address bar (only the tab name is left)');

  // the dev side: the Accounts view and a customer's page
  const dev = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const dp = await dev.newPage(); watch(dp);
  await dp.goto(BASE + '/dev/');
  await dp.evaluate(k => localStorage.setItem('ew.key', k), owner);
  await dp.goto(BASE + '/dev/');
  await dp.waitForSelector('[data-view="customers"]');
  await dp.click('[data-view="customers"]');
  await dp.waitForSelector('[data-open^="cust:"]');
  assert.match(await dp.innerText('#list'), /Kim Park/);
  await dp.click('[data-open="cust:' + annId + '"]');
  await dp.waitForSelector('[data-form="plan"]');
  await dp.selectOption('[data-form="plan"] select[name="kind"]', 'care'); await dp.selectOption('[data-form="plan"] select[name="months"]', '12');
  await dp.click('[data-form="plan"] [type=submit]');
  await dp.waitForSelector('.xrow:has-text("Tag care")');
  await dp.click('[data-resetlink="' + annId + '"]');
  await dp.waitForFunction(() => /#reset=/.test(document.body.innerText));
  // a card's page: whose account it's in, and putting it in one
  await dp.click('[data-open="card:' + petCard.code + '"]');
  await dp.waitForSelector('[data-form="own"]');
  assert.match(await dp.innerText('body'), /ann@example\.com/);
  await dp.fill('#own-email', 'lou@example.com'); await dp.click('[data-form="own"] [type=submit]');
  await dp.waitForFunction(() => /lou@example\.com/.test(document.body.innerText));
  // a request shows the account it came from
  await dp.click('[data-view="requests"]');
  const kimReq = (await call('GET', '/api/requests', { key: owner })).data.requests.find(x => x.ref === kimRef);
  await dp.click('[data-open="req:' + kimReq.id + '"]');
  await dp.waitForFunction(() => /A gift: it waits in their account/.test(document.body.innerText));
  assert.match(await dp.innerText('body'), /Account: Kim Park \(kim@example\.com\)/);

  await browser.close();
  assert.deepStrictEqual(errors, [], 'no page errors');
  console.log('account pages ok');
})().catch(e => { console.error(e); process.exit(1); });
