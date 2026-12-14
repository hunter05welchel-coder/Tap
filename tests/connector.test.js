// The Etchwell connector for Claude: discovery, sign-in (only the owner's own account can approve it), tokens,
// refresh, and the MCP tools working the shop through the same API as the dev side. Run against `wrangler dev`.
const assert = require('assert');
const { chromium } = require('playwright');
const crypto = require('crypto');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const CB = 'https://claude.ai/api/mcp/auth_callback';
const b64url = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const call = async (method, path, body, key, cookie, ip) => {
  const headers = { 'cf-connecting-ip': ip || '10.90.0.1' }; if (key) headers.authorization = 'Bearer ' + key; if (cookie) headers.cookie = cookie; if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const m = /ew_s=(es_[A-Z0-9]{32})/.exec(r.headers.get('set-cookie') || ''); let data = null; const text = await r.text(); try { data = JSON.parse(text); } catch (e) { }
  return { status: r.status, data, text, headers: r.headers, cookie: m ? 'ew_s=' + m[1] : '' };
};
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const me = await call('POST', '/api/account/signup', { name: 'Hunter Welchel', email: 'hunter@example.com', password: 'founder-2026' }, undefined, undefined, '10.90.0.2');
  const kim = await call('POST', '/api/account/signup', { name: 'Kim Park', email: 'kim@example.com', password: 'kim-park-2026' }, undefined, undefined, '10.90.0.3');
  const meId = (await call('GET', '/api/account/me', undefined, undefined, me.cookie)).data.me.id;
  await call('POST', '/api/customers/' + meId + '/me', { on: true }, owner);   // this account is the owner's

  // ---- discovery: no token gets a 401 pointing at the metadata, which points at the sign-in
  let r = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.headers.get('www-authenticate'), 'Bearer resource_metadata="' + BASE + '/.well-known/oauth-protected-resource"');
  const prm = (await call('GET', '/.well-known/oauth-protected-resource')).data;
  assert.deepStrictEqual([prm.resource, prm.authorization_servers], [BASE + '/mcp', [BASE]]);
  const as = (await call('GET', '/.well-known/oauth-authorization-server')).data;
  assert.deepStrictEqual([as.issuer, as.authorization_endpoint, as.token_endpoint, as.registration_endpoint, as.code_challenge_methods_supported, as.token_endpoint_auth_methods_supported],
    [BASE, BASE + '/oauth/authorize', BASE + '/oauth/token', BASE + '/oauth/register', ['S256'], ['none']]);
  console.log('discovery ok');

  // ---- registration: Claude's callbacks only
  r = await call('POST', '/oauth/register', { client_name: 'Evil', redirect_uris: ['https://evil.example/cb'] }); assert.strictEqual(r.status, 400);
  r = await call('POST', '/oauth/register', { client_name: 'Claude', redirect_uris: [CB], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] });
  assert.strictEqual(r.status, 201); const client = r.data.client_id; assert.match(client, /^ewc_/);
  r = await call('POST', '/register', { redirect_uris: ['http://localhost:51234/callback'] }); assert.strictEqual(r.status, 201, 'Claude Code\'s loopback works, at the root path too');

  // ---- the approve page, in a browser: log in first, come back, Allow
  const verifier = b64url(crypto.randomBytes(40)), challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const authUrl = '/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: CB, code_challenge: challenge, code_challenge_method: 'S256', state: 'st8', scope: 'etchwell', resource: BASE + '/mcp' });
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, extraHTTPHeaders: { 'cf-connecting-ip': '10.90.0.9' } });
  const errs = [], p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + authUrl); assert.match(await p.innerText('main'), /Connect Claude to Etchwell[\s\S]*log in to the Etchwell account that owns the shop/i);
  await p.click('#login'); await p.waitForSelector('#f-login');
  await p.fill('#l-email', 'hunter@example.com'); await p.fill('#l-pass', 'founder-2026'); await p.click('#f-login [type=submit]');
  await p.waitForURL(u => u.pathname === '/oauth/authorize'); await p.waitForSelector('button[value=allow]');
  const consent = await p.innerText('main');
  assert.match(consent, /Connect Claude to Etchwell\?[\s\S]*Look things up[\s\S]*Handle orders[\s\S]*Run the shop[\s\S]*Make tags[\s\S]*hunter@example\.com[\s\S]*claude\.ai/);
  // Cancel goes back with access_denied
  let seen = null; await p.route(u => u.pathname === '/oauth/authorize', async route => { if (route.request().method() !== 'POST') return route.continue(); const res = await route.fetch({ maxRedirects: 0 }); seen = res.headers()['location']; await route.fulfill({ status: 200, contentType: 'text/plain', body: res.status() === 302 && seen.startsWith(CB) ? 'ok' : 'no ' + res.status() }); });
  await p.click('button[value=deny]'); await p.waitForFunction(() => document.body && document.body.innerText === 'ok');
  assert.deepStrictEqual([new URL(seen).searchParams.get('error'), new URL(seen).searchParams.get('state')], ['access_denied', 'st8']);
  await p.goto(BASE + authUrl); await p.click('button[value=allow]'); await p.waitForFunction(() => document.body && document.body.innerText === 'ok');
  const back = new URL(seen); assert.strictEqual(back.searchParams.get('state'), 'st8'); assert.strictEqual(back.searchParams.get('iss'), BASE);
  const code = back.searchParams.get('code'); assert.match(code, /^ewo_/);
  console.log('approve ok');

  // someone else's account can't approve
  const kctx = await b.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': '10.90.0.10' } });
  await kctx.addCookies([{ name: 'ew_s', value: kim.cookie.split('=')[1], url: BASE }]);
  const kp = await kctx.newPage(); await kp.goto(BASE + authUrl); assert.match(await kp.innerText('main'), /Only the owner can connect/); assert.strictEqual(await kp.locator('button[value=allow]').count(), 0);
  // an address Etchwell doesn't know is never followed
  await kp.goto(BASE + authUrl.replace(encodeURIComponent(CB), encodeURIComponent('https://evil.example/cb'))); assert.match(await kp.innerText('main'), /doesn't work/);

  // ---- tokens: form-encoded, PKCE checked, the code works once
  const tok = body => fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }).then(async x => ({ status: x.status, data: await x.json() }));
  r = await tok({ grant_type: 'authorization_code', code, client_id: client, redirect_uri: CB, code_verifier: b64url(crypto.randomBytes(40)) });
  assert.deepStrictEqual([r.status, r.data.error], [400, 'invalid_grant'], 'wrong verifier');
  await p.goto(BASE + authUrl); await p.click('button[value=allow]'); await p.waitForFunction(() => document.body && document.body.innerText === 'ok');
  const code2 = new URL(seen).searchParams.get('code');
  r = await tok({ grant_type: 'authorization_code', code: code2, client_id: client, redirect_uri: CB, code_verifier: verifier });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.deepStrictEqual([r.data.token_type, r.data.expires_in], ['Bearer', 3600]);
  let access = r.data.access_token, refresh = r.data.refresh_token;
  assert.strictEqual((await tok({ grant_type: 'authorization_code', code: code2, client_id: client, redirect_uri: CB, code_verifier: verifier })).data.error, 'invalid_grant', 'a code works once');
  // refresh rotates; the old refresh token used again ends the connection
  r = await tok({ grant_type: 'refresh_token', refresh_token: refresh, client_id: client }); assert.strictEqual(r.status, 200);
  const access2 = r.data.access_token, refresh2 = r.data.refresh_token; assert.notStrictEqual(refresh2, refresh);
  const rpc = async (method, params, tokenUsed) => { const x = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + (tokenUsed || access) }, body: JSON.stringify({ jsonrpc: '2.0', id: Math.floor(Math.random() * 1e6), method, params }) }); return { status: x.status, data: x.status === 202 ? null : await x.json() }; };
  assert.strictEqual((await rpc('ping', {}, access)).status, 401, 'the old access token stops working after a refresh');
  access = access2;
  assert.strictEqual((await rpc('ping', {})).status, 200);
  console.log('tokens ok');

  // ---- MCP: initialize, the tool list, and the tools doing real work
  r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.deepStrictEqual([r.data.result.protocolVersion, r.data.result.serverInfo.name, !!r.data.result.capabilities.tools], ['2025-06-18', 'etchwell', true]);
  assert.strictEqual((await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + access }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202);
  const list = (await rpc('tools/list', {})).data.result.tools, byName = Object.fromEntries(list.map(t => [t.name, t]));
  assert.ok(list.length >= 30, list.length + ' tools');
  for (const t of ['whats_waiting', 'find_orders', 'money_glance', 'get_tag']) assert.strictEqual(byName[t].annotations.readOnlyHint, true, t + ' only looks');
  for (const t of ['set_price', 'set_sale', 'refund_order', 'confirm_payment', 'cancel_order', 'change_tag_page', 'set_ordering']) assert.strictEqual(byName[t].annotations.destructiveHint, true, t + ' asks first');
  for (const t of ['draft_replies', 'set_order_status', 'make_tag', 'set_announcement']) assert.strictEqual(byName[t].annotations.destructiveHint, false, t + ' goes ahead');
  assert.ok(!list.some(t => /key|people|staff|stripe|delete_account|export/i.test(t.name)), 'no keys, staff, Stripe or account deletion');
  const call2 = async (name, args) => { const x = (await rpc('tools/call', { name, arguments: args })).data.result; return { err: x.isError, out: x.isError ? x.content[0].text : JSON.parse(x.content[0].text) }; };

  // an order comes in; Claude sees it, makes its tag, moves it along, and the customer hears
  const kinds = require('/home/claude/tap/tests/stock.test.js').K;
  const sent = await call('POST', '/api/requests', { type: 'r', name: 'Rosa Cafe', payload: kinds.encode('r', { name: 'Rosa Cafe', review: 'g.page/rosa', links: [] }), item: 'stand', qty: 2, faces: ['wifi', 'menu'], contact: { name: 'Rosa', phone: '386 555 0144', email: 'kim@example.com' } }, undefined, kim.cookie, '10.90.1.1');
  let w = await call2('whats_waiting', {}); assert.ok(!w.err, w.out);
  assert.strictEqual(w.out.newOrders[0].ref, sent.data.ref); assert.strictEqual(w.out.newOrders[0].faces, 'Wi-Fi?, Menu?');
  assert.strictEqual((await call2('find_orders', { search: 'rosa' })).out.length, 1);
  const o = (await call2('get_order', { ref: sent.data.ref })).out; assert.strictEqual(o.pageDetails.review, 'g.page/rosa');
  const made = await call2('make_tag', { kind: 'r', fields: { name: 'Rosa Cafe', review: 'g.page/rosa', wifi: 'Rosa Guest', wifipass: 'cortado' }, order: sent.data.ref });
  assert.ok(!made.err, made.out); assert.match(made.out.link, /\/c\/\?k=[A-Z0-9]{10}$/);
  assert.strictEqual((await call2('get_order', { ref: sent.data.ref })).out.status, 'doing');
  const done = await call2('set_order_status', { ref: sent.data.ref, status: 'done', tag_code: made.out.code }); assert.strictEqual(done.out.status, 'done');
  assert.ok((await call('GET', '/api/account', undefined, undefined, kim.cookie)).data.tags.some(t => t.code === made.out.code), 'the tag is in her account');
  const tag = (await call2('get_tag', { code: made.out.num })).out; assert.deepStrictEqual([tag.page.wifi, tag.page.wifipass], ['Rosa Guest', 'cortado']);
  assert.strictEqual((await call('GET', '/api/account', undefined, undefined, kim.cookie)).data.tags.find(t => t.code === made.out.code).taps.total, 0, 'looking isn\'t a tap');
  const fix = await call2('change_tag_page', { code: made.out.code, fields: { wifipass: 'flatwhite' } }); assert.ok(!fix.err, fix.out);
  assert.strictEqual((await call2('get_tag', { code: made.out.code })).out.page.wifipass, 'flatwhite');
  assert.match((await call2('make_tag', { kind: 'p', fields: { name: 'Rex' } })).out, /phone/i, 'the same checks as Build your card');
  console.log('orders and tags ok');

  // messages and the shop
  await call('POST', '/api/contact', { name: 'Kim Park', email: 'kim@example.com', topic: 'An order', message: 'When will my stands be ready?' }, undefined, kim.cookie, '10.90.1.2');
  const msg = (await call2('find_messages', {})).out[0]; assert.match(msg.body || msg.text || JSON.stringify(msg), /stands be ready/);
  assert.strictEqual(msg.needsDraft, true, 'waiting on us, no draft yet');
  assert.ok(!list.some(t => t.name === 'reply_to_message'), 'Claude can\'t send to customers, only draft');
  const rep = await call2('draft_replies', { drafts: [{ id: msg.id, text: 'They\'re made. We can meet [[pickup time]].' }], email_hunter: false }); assert.ok(!rep.err, rep.out);
  assert.deepStrictEqual([rep.out.saved.length, rep.out.emailedHunter], [1, false]);
  const msg2 = (await call2('find_messages', {})).out.find(x => x.id === msg.id);
  assert.deepStrictEqual([msg2.needsDraft, /\[\[pickup time\]\]/.test(msg2.draft)], [false, true]);
  assert.ok((await call2('recent_activity', { limit: 5 })).out.some(a => /^Claude: Draft replies to messages/.test(a.text)));
  assert.ok(!(await call2('set_sale', { product: 'stand', sale_price: 15, until: '2027-01-31', note: 'Holiday' })).err);
  const shop = (await call2('shop_settings', {})).out; const st = shop.products.find(x => x.id === 'stand'); assert.deepStrictEqual([st.price, st.was, st.note], ['$15', '$20', 'Holiday']);
  assert.ok(!(await call2('set_sale', { product: 'stand', sale_price: null })).err);
  assert.ok(!(await call2('set_announcement', { on: true, text: 'Holiday orders close Dec 20' })).err);
  assert.strictEqual((await call('GET', '/api/site')).data.announce.text, 'Holiday orders close Dec 20');
  const q = await call2('save_question', { topic: 'Ordering and paying', question: 'Do you ship?', answer: 'Not yet. We hand it to you in Daytona Beach.' }); assert.ok(!q.err, q.out);
  assert.match((await call2('set_price', { product: 'nope', price: 5 })).out, /No product/);
  // every change Claude makes is in the activity log, as Claude
  assert.ok((await call2('recent_activity', { limit: 30 })).out.some(a => /^Claude: Put something on sale/.test(a.text)));
  console.log('shop ok');

  // ---- the dev side sees the connection and can end it
  assert.strictEqual((await call('GET', '/api/connector', undefined, owner)).data.connections.length, 1);
  await call('DELETE', '/api/connector', undefined, owner);
  assert.strictEqual((await rpc('ping', {})).status, 401, 'disconnected');
  assert.strictEqual((await tok({ grant_type: 'refresh_token', refresh_token: refresh2, client_id: client })).data.error, 'invalid_grant');
  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('connector ok');
})().catch(e => { console.error(e); process.exit(1); });
