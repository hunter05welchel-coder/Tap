// The Etchwell connector: Claude, in any chat, working in etchwelltap.com for the owner.
//
// Sign-in is OAuth the way Claude's custom connectors expect it: discovery documents (RFC 9728 and RFC 8414), dynamic
// client registration (RFC 7591), PKCE with S256, short access tokens and rotating refresh tokens. Only the owner's
// own Etchwell account can approve a connection, on a page he sees while logged in.
//
// The tools are a thin layer over the same API the dev side uses, so every rule, log line and email is the same
// whether Hunter taps a button or Claude does it. Read-only tools say so, and anything that touches money, prices,
// what customers can order or someone's page is marked destructive, so Claude's app asks him first. Keys, staff,
// Stripe and deleting accounts aren't reachable from here at all.
import './winshim.js';
import '../build/kinds.js';
const K = globalThis.EtchwellKinds;

export const INTERNAL = new WeakMap();   // a request the connector makes for the owner, and who it's from

const CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const loopback = u => { try { const x = new URL(u); return x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname) && x.pathname === '/callback' && !x.search && !x.hash; } catch (e) { return false; } };
const redirectOk = u => CALLBACKS.includes(u) || loopback(u);
// Claude Code's loopback redirect changes port every session, so the port doesn't count (RFC 8252 7.3)
const sameRedirect = (a, b) => a === b || (loopback(a) && loopback(b) && new URL(a).hostname === new URL(b).hostname);
const ACCESS_MS = 3600000, REFRESH_MS = 60 * 86400000, CODE_MS = 5 * 60000, PENDING_MS = 15 * 60000;
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'];

function b64url(bytes) { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
const token = prefix => prefix + b64url(crypto.getRandomValues(new Uint8Array(32)));
const hash = async s => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const J = (data, status = 200, extra) => new Response(JSON.stringify(data), { status, headers: Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, extra || {}) });
const oauthErr = (error, description, status = 400) => J(Object.assign({ error }, description ? { error_description: description } : {}), status);
const money = c => c == null ? null : '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
const cents = d => d == null || d === '' ? null : Math.round(Number(String(d).replace(/^\$/, '')) * 100);
const iso = t => t ? new Date(t).toISOString() : null;
const kindName = t => (K.KINDS[t] || {}).label || t;
const refId = r => { const m = /^R?-?0*(\d{1,7})$/i.exec(String(r == null ? '' : r).trim()); return m ? Number(m[1]) : NaN; };
const endOfDay = d => { if (!d) return null; const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d)); if (!m) throw new ToolError('Dates look like 2026-12-31.'); return Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59) + 5 * 3600000; };   // the end of that day in Florida
class ToolError extends Error {}

// ---------------------------------------------------------------------------------------------- the consent page
function page(title, inner) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Etchwell</title><link rel="icon" href="/c/img/etchwell.svg">
<style>
@font-face { font-family: "Cormorant Garamond"; src: url(/c/cormorant.woff2) format("woff2"); font-weight: 300 700; font-display: swap; }
@font-face { font-family: "Jost"; src: url(/c/jost.woff2) format("woff2"); font-weight: 100 900; font-display: swap; }
:root { color-scheme: dark; --gold: #cfa953; --gold-2: #f0dca0; --ink: #f3ebda; --mute: #aba28f; --line: rgba(207, 169, 83, .26); }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 28px 20px; background: #0b0b0c; color: var(--ink); font: 17px/1.55 Jost, system-ui, sans-serif; }
main { width: min(440px, 100%); }
.logo { display: block; width: 44px; height: 44px; margin-bottom: 22px; }
h1 { margin: 0 0 10px; font: 500 34px/1.1 "Cormorant Garamond", Georgia, serif; }
p { margin: 0 0 14px; color: var(--mute); }
ul { margin: 18px 0 20px; padding: 0; list-style: none; border-top: 1px solid var(--line); }
li { padding: 11px 0; border-bottom: 1px solid var(--line); }
li b { display: block; color: var(--ink); font-weight: 500; }
li span { color: var(--mute); font-size: 15px; }
.who { padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; font-size: 15px; color: var(--mute); }
.who b { color: var(--ink); font-weight: 500; }
.acts { display: grid; gap: 10px; margin-top: 22px; }
.btn { display: block; width: 100%; padding: 15px 18px; border-radius: 999px; border: 1px solid var(--line); background: none; color: var(--ink); font: 500 17px Jost, system-ui, sans-serif; text-align: center; text-decoration: none; cursor: pointer; }
.btn.gold { background: linear-gradient(180deg, #e2c072, #c29a45); border-color: transparent; color: #17130a; }
.btn:focus-visible { outline: 2px solid var(--gold-2); outline-offset: 3px; }
</style></head><body><main><img class="logo" src="/c/img/etchwell.svg" alt="Etchwell">${inner}</main></body></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" } });
}

// ------------------------------------------------------------------------------------------------------- the tools
// annotations: read = looks only; risky = Claude's app asks Hunter first (money, prices, ordering, someone's page);
// world = it reaches a customer (an email or a phone alert)
const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const SAFE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const TELLS = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const RISKY = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };
const S = (props, required) => ({ type: 'object', properties: props, required: required || [], additionalProperties: false });
const str = d => ({ type: 'string', description: d });
const REF = str('The order number, like R-0012');
const KIND_FIELDS = Object.keys(K.KINDS).map(k => k + ' (' + kindName(k) + '): ' + (K.KINDS[k].fields || []).map(f => f[0] + (f[4] ? '' : '*')).join(', ') + (K.KINDS[k].links ? ', plus links' : '')).join('; ');

function slimOrder(r) {
  return { ref: r.ref, id: r.id, status: r.status === 'dismissed' ? 'cancelled' : r.status, sent: iso(r.createdAt), page: r.name, kind: kindName(r.type),
    item: r.item ? r.itemName : null, qty: r.qty || 1, faces: r.facesText || undefined, customer: r.contact, account: r.account || null, forWhom: r.forWhom,
    price: money(r.price), due: money(r.due), paid: !!r.paid, saysTheyPaid: r.paidClaim && !r.paid ? r.paidClaim.method : undefined,
    code: r.code || undefined, freeCard: r.free || !!r.creditOff || undefined, note: r.note || undefined, tag: r.cardCode || undefined,
    ship: r.ship ? { to: r.ship.to, shipped: !!r.ship.shippedAt, tracking: r.ship.tracking || undefined } : undefined, local: r.local || undefined, change: r.item === 'change' || undefined };
}
const slimTag = c => ({ code: c.code, num: c.num, kind: kindName(c.type), name: c.name, state: c.state || 'live', off: !!c.off || !!c.offAt || undefined, item: c.itemName || c.item || undefined, account: c.owners || c.account || undefined, made: iso(c.createdAt) });

function tools() {
  return [
    // ---- look things up
    { name: 'whats_waiting', title: 'What needs Hunter now', annotations: READ, inputSchema: S({}),
      description: 'Everything waiting on Etchwell right now, in one list: new and in-progress orders, customers who say they paid, unread messages, reviews to approve, orders to ship or hand over, unpaid sales, local orders to answer, and money at a glance. Start here when Hunter asks what\'s going on or what to do next.',
      run: async (a, x) => {
        const [today, reqs, glance] = await Promise.all([x.api('GET', '/api/today'), x.api('GET', '/api/requests'), x.api('GET', '/api/glance')]);
        const open = reqs.requests.filter(r => r.status === 'new' || r.status === 'doing');
        let local = []; try { local = ((await x.api('GET', '/api/store')).local || []).filter(q => q.status === 'new'); } catch (e) { }
        return { newOrders: open.filter(r => r.status === 'new').map(slimOrder), inProgress: open.filter(r => r.status === 'doing').map(slimOrder),
          saysTheyPaid: today.claims, messages: today.messages.filter(m => !m.read).map(m => ({ id: m.id, from: m.name, topic: m.topic, text: m.body, sent: iso(m.createdAt) })),
          reviewsToApprove: today.reviews.map(v => ({ id: v.id, stars: v.stars, by: v.name, text: v.text })), toShip: today.ship, toHandOver: today.handover, unpaidSales: today.unpaid,
          localOrdersToAnswer: local, money: glance.glance };
      } },
    { name: 'find_orders', title: 'Find orders', annotations: READ,
      inputSchema: S({ status: { type: 'string', enum: ['open', 'new', 'doing', 'done', 'cancelled', 'all'], description: 'open (new or being made, the default), or one status, or all' }, search: str('Words to look for: a name, phone, email, page name or order number'), limit: { type: 'integer', minimum: 1, maximum: 100 } }),
      description: 'Orders from the website, newest first, with who sent them, what they ordered (and each counter stand\'s face), the price, what\'s still owed and whether it\'s paid.',
      run: async (a, x) => {
        const st = a.status || 'open', q = String(a.search || '').toLowerCase();
        return (await x.api('GET', '/api/requests')).requests.filter(r => st === 'all' || (st === 'open' ? ['new', 'doing'].includes(r.status) : st === 'cancelled' ? r.status === 'dismissed' : r.status === st))
          .filter(r => !q || JSON.stringify([r.ref, r.name, r.contact, r.account, r.itemName, r.note]).toLowerCase().includes(q)).slice(0, a.limit || 25).map(slimOrder);
      } },
    { name: 'get_order', title: 'Open an order', annotations: READ, inputSchema: S({ ref: REF }, ['ref']),
      description: 'One order in full, including every detail the customer typed for their page.',
      run: async (a, x) => {
        const r = (await x.api('GET', '/api/requests')).requests.find(y => y.id === refId(a.ref)); if (!r) throw new ToolError('No order ' + a.ref + '.');
        let page = null; try { page = K.decode(r.type, r.payload); } catch (e) { }
        return Object.assign(slimOrder(r), { pageDetails: page, sticker: r.coverName || undefined, wantsPhoto: r.wantsPhoto || undefined });
      } },
    { name: 'find_customers', title: 'Find customers', annotations: READ,
      inputSchema: S({ search: str('A name, email or phone'), limit: { type: 'integer', minimum: 1, maximum: 100 } }),
      description: 'Customer accounts: name, email, phone, when they joined, how many tags and orders, plans and free cards.',
      run: async (a, x) => { const q = String(a.search || '').toLowerCase(); return (await x.api('GET', '/api/customers')).customers.filter(c => !q || JSON.stringify([c.name, c.email, c.phone]).toLowerCase().includes(q)).slice(0, a.limit || 25); } },
    { name: 'find_messages', title: 'Messages', annotations: READ, inputSchema: S({ include_done: { type: 'boolean', description: 'Also show answered or finished ones' } }),
      description: 'Messages customers sent from the contact form or their account, with every reply so far and any draft waiting. needsDraft means they\'re waiting on us and there\'s no current draft (draftOld: they wrote again after it; draftDeleted: Hunter deleted the last one, so leave it until they write back).',
      run: async (a, x) => (await x.api('GET', '/api/messages')).messages.filter(m => a.include_done || !m.doneAt).slice(0, 60)
        .map(m => Object.assign(m, { needsDraft: !m.doneAt && m.lastWho === 'them' && (!m.draft || m.draftOld) && !m.draftDeleted && !!(m.email || m.account) })) },
    { name: 'money_glance', title: 'Money at a glance', annotations: READ, inputSchema: S({}),
      description: 'What sold today, this week and this month, what customers still owe, best sellers, free cards given, and the Florida tax to set aside.',
      run: async (a, x) => (await x.api('GET', '/api/glance')).glance },
    { name: 'find_sales', title: 'Sales', annotations: READ, inputSchema: S({ unpaid_only: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }),
      description: 'Every item sold (online, in person or through an order), with price, who bought it, whether it\'s paid and who sold it.',
      run: async (a, x) => (await x.api('GET', '/api/sales')).sales.filter(s => !a.unpaid_only || !s.paid).slice(0, a.limit || 40) },
    { name: 'stock_levels', title: 'Stock', annotations: READ, inputSchema: S({}),
      description: 'Spare tags written in Tagsmith and waiting to be sold, by kind, and what\'s held for orders.',
      run: async (a, x) => x.api('GET', '/api/stock') },
    { name: 'find_tags', title: 'Find tags', annotations: READ, inputSchema: S({ search: str('A name, number like 1-0004, or tag code'), limit: { type: 'integer', minimum: 1, maximum: 100 } }),
      description: 'Tags Etchwell has made: number, kind, name, whether it\'s live, switched off or still a spare.',
      run: async (a, x) => { const q = String(a.search || '').toLowerCase(); return (await x.api('GET', '/api/cards')).cards.filter(c => !q || JSON.stringify([c.name, c.num, c.code]).toLowerCase().includes(q)).slice(0, a.limit || 25).map(slimTag); } },
    { name: 'get_tag', title: 'Open a tag', annotations: READ, inputSchema: S({ code: str('The tag\'s 10-character code, or its number like 1-0004') }, ['code']),
      description: 'One tag: what its page shows, field by field, and its link. Looking doesn\'t count as a tap.',
      run: async (a, x) => {
        const c = await x.findTag(a.code), p = await x.api('GET', '/api/card/' + c.code);
        let fields = null; try { fields = K.decode(p.type, p.payload); } catch (e) { }
        return Object.assign(slimTag(c), { link: x.origin + (c.type === 'u' ? '/go/' : '/c/?k=') + c.code, page: fields });
      } },
    { name: 'shop_settings', title: 'Shop settings', annotations: READ, inputSchema: S({}),
      description: 'Prices and sales for every product and plan, what\'s sold out, whether ordering is open, the announcement bar, and whether card payments, shipping and the online store are on.',
      run: async (a, x) => { const [site, products] = await Promise.all([x.api('GET', '/api/site'), x.api('GET', '/api/products')]);
        return { site, products: products.products.map(p => ({ id: p.id, name: p.name, price: money(p.price), was: money(p.was), saleEnds: iso(p.until), note: p.note || undefined, soldOut: p.out || undefined })) }; } },
    { name: 'find_reviews', title: 'Reviews', annotations: READ, inputSchema: S({}), description: 'Every customer review, approved, hidden or waiting.',
      run: async (a, x) => (await x.api('GET', '/api/reviews/all')).reviews },
    { name: 'find_codes', title: 'Discount and gift codes', annotations: READ, inputSchema: S({}), description: 'Discount codes, gift codes with their balance, and referral codes that have been used.',
      run: async (a, x) => x.api('GET', '/api/codes') },
    { name: 'questions_page', title: 'Questions page', annotations: READ, inputSchema: S({}), description: 'Every question and answer on etchwelltap.com/help, hidden ones too.',
      run: async (a, x) => (await x.api('GET', '/api/faqs')).faqs },
    { name: 'recent_activity', title: 'Recent activity', annotations: READ, inputSchema: S({ limit: { type: 'integer', minimum: 1, maximum: 200 } }),
      description: 'The activity log: orders, sales, changes, settings, who did what and when.',
      run: async (a, x) => ((await x.api('GET', '/api/activity')).activity || []).slice(0, a.limit || 40) },

    // ---- handle orders
    { name: 'set_order_status', title: 'Move an order along', annotations: TELLS,
      inputSchema: S({ ref: REF, status: { type: 'string', enum: ['new', 'doing', 'done'], description: 'doing = being made, done = made (the customer gets a "your tag is made" alert)' }, tag_code: str('The tag it was made into, if there is one') }, ['ref', 'status']),
      description: 'Mark an order as being made or made. Done tells the customer it\'s made and puts the tag in their account.',
      run: async (a, x) => slimOrder((await x.api('POST', '/api/requests/' + refId(a.ref), Object.assign({ status: a.status }, a.tag_code ? { cardCode: a.tag_code } : {}))).request) },
    { name: 'cancel_order', title: 'Cancel an order', annotations: RISKY, inputSchema: S({ ref: REF }, ['ref']),
      description: 'Cancel an order that won\'t be made. A discount code or free card on it goes back to them. Doesn\'t refund a card payment (use refund_order).',
      run: async (a, x) => slimOrder((await x.api('POST', '/api/requests/' + refId(a.ref), { status: 'dismissed' })).request) },
    { name: 'draft_replies', title: 'Draft replies to messages', annotations: SAFE,
      inputSchema: S({ drafts: { type: 'array', minItems: 1, maxItems: 30, items: S({ id: { type: 'integer', description: 'The message id' }, text: str('The reply, in Etchwell\'s voice: relaxed and plain, says "we", never names Hunter. Put anything you don\'t know in double brackets, like [[pickup time]] or [[price]]') }, ['id', 'text']) },
        email_hunter: { type: 'boolean', description: 'Email Hunter one note listing them (the default). Use false when he\'s in the chat with you.' } }, ['drafts']),
      description: 'Write a reply draft for each customer message. Nothing reaches the customer: every draft waits in Hunter\'s Inbox, where he sends, edits or deletes it, and he can\'t send one until every [[blank]] is filled in. A new draft replaces the old one.',
      run: async (a, x) => { const r = await x.api('POST', '/api/messages/drafts', { drafts: a.drafts, mail: a.email_hunter !== false }); return { saved: r.saved.map(m => ({ id: m.id, name: m.name, draft: m.draft })), skipped: r.skipped, emailedHunter: r.mailed }; } },
    { name: 'mark_message', title: 'Mark a message', annotations: SAFE, inputSchema: S({ id: { type: 'integer' }, read: { type: 'boolean' }, done: { type: 'boolean' } }, ['id']),
      description: 'Mark a message read or unread, finished or not.',
      run: async (a, x) => (await x.api('POST', '/api/messages/' + a.id, Object.assign({}, a.read === undefined ? {} : { read: a.read }, a.done === undefined ? {} : { done: a.done }))).message },
    { name: 'mark_shipped', title: 'Mark an order shipped', annotations: TELLS,
      inputSchema: S({ ref: REF, carrier: { type: 'string', enum: ['usps', 'ups', 'fedex', 'other'] }, tracking: str('The tracking number, if there is one') }, ['ref']),
      description: 'Mark a shipped order as in the mail. The customer gets the tracking link.',
      run: async (a, x) => x.api('POST', '/api/requests/' + refId(a.ref) + '/shipped', { carrier: a.carrier || 'usps', tracking: a.tracking || '' }) },
    { name: 'confirm_payment', title: 'Confirm or deny a payment they say they sent', annotations: RISKY,
      inputSchema: S({ ref: str('The order number like R-0012, or a team order like T-0003'), received: { type: 'boolean', description: 'true only once Hunter has seen the money arrive' } }, ['ref', 'received']),
      description: 'A customer tapped "I\'ve paid by Cash App". Confirm it (it counts as paid and they\'re told) or say it hasn\'t arrived. Only confirm after Hunter says he\'s seen the money.',
      run: async (a, x) => { const team = /^T/i.test(String(a.ref)); return x.api('POST', '/api/paid-claims/' + (team ? 'team' : 'order') + '/' + refId(String(a.ref).replace(/^T/i, '')) + '/' + (a.received ? 'confirm' : 'deny')); } },
    { name: 'refund_order', title: 'Refund a card payment', annotations: RISKY, inputSchema: S({ ref: REF }, ['ref']),
      description: 'Refund an order paid by card online and cancel it. Only for orders not made yet, or faulty ones (the refund rules).',
      run: async (a, x) => x.api('POST', '/api/requests/' + refId(a.ref) + '/refund', {}) },
    { name: 'answer_local_order', title: 'Answer a local order', annotations: RISKY, inputSchema: S({ id: { type: 'integer', description: 'The local order ask id' }, approve: { type: 'boolean' } }, ['id', 'approve']),
      description: 'Say yes to a cash or Cash App local order (they get a link to build it, and you\'re meeting them where they asked) or decline it.',
      run: async (a, x) => x.api('POST', '/api/local/' + a.id + '/' + (a.approve ? 'approve' : 'decline'), {}) },
    { name: 'put_change_on', title: 'Put a paid change on a tag', annotations: TELLS, inputSchema: S({ ref: REF }, ['ref']),
      description: 'A customer paid for a change to their page: put it on their tag now. They\'re told it\'s on.',
      run: async (a, x) => x.api('POST', '/api/requests/' + refId(a.ref) + '/apply', {}) },
    { name: 'review_decision', title: 'Approve or hide a review', annotations: SAFE, inputSchema: S({ id: { type: 'integer' }, status: { type: 'string', enum: ['approved', 'hidden', 'new'] } }, ['id', 'status']),
      description: 'Approve a review so it shows on the site, or hide it. Only real reviews from customers exist; never write one.',
      run: async (a, x) => x.api('POST', '/api/reviews/' + a.id, { status: a.status }) },

    // ---- run the shop
    { name: 'set_announcement', title: 'Announcement bar', annotations: SAFE,
      inputSchema: S({ on: { type: 'boolean' }, text: str('Up to 140 characters'), link: str('A page like /deals/ or a full https link (optional)'), until: str('Last day to show it, like 2026-12-31 (optional)') }, ['on']),
      description: 'Show or hide the bar across the top of every page.',
      run: async (a, x) => x.api('PUT', '/api/site/announce', { on: a.on, text: a.text || '', link: a.link || '', until: endOfDay(a.until) }) },
    { name: 'set_ordering', title: 'Open or pause ordering', annotations: RISKY, inputSchema: S({ open: { type: 'boolean' } }, ['open']),
      description: 'Pause new orders (people can still build and save), or open them again (everyone waiting gets an email).',
      run: async (a, x) => x.api('PUT', '/api/site/ordering', { on: a.open }) },
    { name: 'set_price', title: 'Change a price', annotations: RISKY, inputSchema: S({ product: str('Product id, like card, pettag, stand (see shop_settings)'), price: { type: 'number', description: 'Dollars, like 25 or 24.50' } }, ['product', 'price']),
      description: 'Change the full price of a product or plan.',
      run: async (a, x) => { await x.api('PUT', '/api/products/' + a.product, { price: cents(a.price) }); return { ok: true, product: a.product, price: money(cents(a.price)) }; } },
    { name: 'set_sale', title: 'Put something on sale, or end a sale', annotations: RISKY,
      inputSchema: S({ product: str('Product id, like card or pettag'), sale_price: { type: ['number', 'null'], description: 'Sale price in dollars, or null to end the sale' }, until: str('Last day of the sale, like 2026-12-31 (optional)'), note: str('A short label, like Holiday sale (optional)') }, ['product', 'sale_price']),
      description: 'Run a sale on a product or plan, shown on the Deals page and the shop. Orders sent during the sale keep the sale price.',
      run: async (a, x) => { await x.api('PUT', '/api/deals/' + a.product, a.sale_price == null ? { sale: null } : { sale: cents(a.sale_price), until: endOfDay(a.until), note: a.note || '' }); return { ok: true }; } },
    { name: 'set_sold_out', title: 'Mark sold out or back in stock', annotations: RISKY, inputSchema: S({ product: str('Product id'), sold_out: { type: 'boolean' } }, ['product', 'sold_out']),
      description: 'Mark a product sold out (it stays on the site, marked) or back in stock (people who asked get an email).',
      run: async (a, x) => x.api('PUT', '/api/products/' + a.product + '/out', { out: a.sold_out }) },
    { name: 'save_question', title: 'Add or edit a question', annotations: SAFE,
      inputSchema: S({ id: { type: 'integer', description: 'Leave out to add a new one' }, topic: str('Ordering and paying, Your tag, Looks, Plans, or another'), question: str('The question'), answer: str('The answer, accurate to how the site works, in Etchwell\'s voice'), hidden: { type: 'boolean' } }, ['question', 'answer']),
      description: 'Add a question to etchwelltap.com/help or change one.',
      run: async (a, x) => { const b = { topic: a.topic || 'Other', q: a.question, a: a.answer, hidden: !!a.hidden }; return a.id ? x.api('PUT', '/api/faqs/' + a.id, b) : x.api('POST', '/api/faqs', b); } },
    { name: 'delete_question', title: 'Delete a question', annotations: RISKY, inputSchema: S({ id: { type: 'integer' } }, ['id']),
      description: 'Remove a question from the help page for good (hiding it is usually better).', run: async (a, x) => x.api('DELETE', '/api/faqs/' + a.id) },
    { name: 'create_code', title: 'Make a discount or gift code', annotations: RISKY,
      inputSchema: S({ code: str('3 to 24 letters or numbers, like SUMMER'), kind: { type: 'string', enum: ['promo', 'gift'] }, dollars_off: { type: 'number' }, percent_off: { type: 'integer', minimum: 1, maximum: 100 }, uses: { type: 'integer', description: 'How many times it can be used (optional)' }, ends: str('Last day, like 2026-12-31 (optional)'), note: str('What it\'s for (optional)') }, ['code', 'kind']),
      description: 'Make a discount code (dollars or percent off) or a gift code worth an amount.',
      run: async (a, x) => x.api('POST', '/api/codes', { code: a.code, kind: a.kind, offCents: a.dollars_off != null ? cents(a.dollars_off) : 0, offPct: a.percent_off || 0, usesMax: a.uses || null, endsAt: endOfDay(a.ends), note: a.note || '' }) },
    { name: 'give_free_card', title: 'Give a customer a free card', annotations: RISKY, inputSchema: S({ customer_id: { type: 'integer' }, note: str('A note they see, like "Thanks for the referral" (optional)') }, ['customer_id']),
      description: 'Give a customer one free item on their next order. They get an alert.', run: async (a, x) => x.api('POST', '/api/customers/' + a.customer_id + '/credits', { note: a.note || '' }) },
    { name: 'add_plan', title: 'Add a plan to an account', annotations: RISKY,
      inputSchema: S({ customer_id: { type: 'integer' }, kind: { type: 'string', enum: ['plus', 'shop', 'care'], description: 'plus = Etchwell Unlimited, shop = Shop plan, care = Tag care' }, months: { type: 'integer', minimum: 1, maximum: 24 }, note: str('Optional') }, ['customer_id', 'kind', 'months']),
      description: 'Add a paid plan to a customer\'s account once they\'ve paid for it.', run: async (a, x) => x.api('POST', '/api/customers/' + a.customer_id + '/plans', { kind: a.kind, months: a.months, note: a.note || '' }) },

    // ---- make tags
    { name: 'make_tag', title: 'Make a tag page', annotations: SAFE,
      inputSchema: S({ kind: { type: 'string', enum: Object.keys(K.KINDS), description: 'b business, s social, r shop, m emergency, p pet tag, f if-found, t tip band, g gift, u fun tag' },
        fields: { type: 'object', description: 'What goes on the page. Fields by kind (* = needed): ' + KIND_FIELDS + '. Fun tags: on is fob, band, sticker or card; mode is link, rick, random or msg.', additionalProperties: { type: 'string' } },
        links: { type: 'array', description: 'Socials and links for kinds that have them: network ids ' + K.NETS.map(n => n[0] + ' ' + n[1]).join(', '), items: { type: 'object', properties: { network: { type: 'string' }, value: { type: 'string' } }, required: ['network', 'value'] } },
        order: str('An order this page is for, like R-0012: the order is marked being made and gets the tag (optional)'),
        account_email: str('Put the tag in this customer\'s account (optional)') }, ['kind', 'fields']),
      description: 'Make a new tag\'s page, the same as Tagsmith does. It gets a number and a link; write it onto a tag in Tagsmith afterwards.',
      run: async (a, x) => {
        const d = Object.assign({}, a.fields, a.links ? { links: a.links.map(l => [l.network, l.value]) } : {});
        const bad = K.check(a.kind, d); if (bad) throw new ToolError(bad);
        const card = (await x.api('POST', '/api/cards', { type: a.kind, name: String(d.name || '').trim(), payload: K.encode(a.kind, d) })).card;
        if (a.order) await x.api('POST', '/api/requests/' + refId(a.order), { status: 'doing', cardCode: card.code });
        if (a.account_email) await x.api('POST', '/api/cards/' + card.code + '/owner', { email: a.account_email, role: 'owner' });
        return { code: card.code, num: card.num, link: x.origin + (a.kind === 'u' ? '/go/' : '/c/?k=') + card.code, order: a.order || undefined, account: a.account_email || undefined };
      } },
    { name: 'change_tag_page', title: 'Change what a tag\'s page shows', annotations: RISKY,
      inputSchema: S({ code: str('Tag code or number'), fields: { type: 'object', description: 'Only the fields to change (see make_tag); an empty string clears one', additionalProperties: { type: 'string' } },
        links: { type: 'array', description: 'Replaces all its links (optional)', items: { type: 'object', properties: { network: { type: 'string' }, value: { type: 'string' } }, required: ['network', 'value'] } } }, ['code', 'fields']),
      description: 'Change a tag\'s page directly, the way the dev side does. It shows the moment it\'s saved. A customer\'s own change usually goes through their account (and the $5 rule); use this for fixes Hunter asks for.',
      run: async (a, x) => {
        const c = await x.findTag(a.code), p = await x.api('GET', '/api/card/' + c.code), d = K.decode(p.type, p.payload) || {};
        Object.assign(d, a.fields); if (a.links) d.links = a.links.map(l => [l.network, l.value]);
        const bad = K.check(p.type, d); if (bad) throw new ToolError(bad);
        await x.api('PUT', '/api/cards/' + c.code, { name: String(d.name || c.name).trim(), payload: K.encode(p.type, d) });
        return { ok: true, code: c.code, page: d };
      } },
    { name: 'switch_tag', title: 'Switch a tag off or on', annotations: RISKY, inputSchema: S({ code: str('Tag code or number'), on: { type: 'boolean' } }, ['code', 'on']),
      description: 'Switch a tag off (it opens a "switched off" page) or back on.',
      run: async (a, x) => { const c = await x.findTag(a.code); return x.api('POST', '/api/cards/' + c.code + '/' + (a.on ? 'on' : 'off'), {}); } },
    { name: 'put_tag_in_account', title: 'Put a tag in an account', annotations: RISKY,
      inputSchema: S({ code: str('Tag code or number'), email: str('The account\'s email'), role: { type: 'string', enum: ['owner', 'shared', 'gift'] } }, ['code', 'email']),
      description: 'Put a tag in a customer\'s account (theirs, shared with them, or a gift for them to hand over).',
      run: async (a, x) => { const c = await x.findTag(a.code); return x.api('POST', '/api/cards/' + c.code + '/owner', { email: a.email, role: a.role || 'owner' }); } }
  ];
}

const INSTRUCTIONS = 'Etchwell (etchwelltap.com) is Hunter\'s NFC tag business: cards, pet tags, bands, keychains, stickers and counter stands that open a page when tapped. '
  + 'These tools work for Hunter, the owner. Start with whats_waiting when he asks what\'s going on. Order numbers look like R-0012; tag numbers like 1-0004 and codes are 10 letters and digits; money is in dollars. '
  + 'Anything a customer sees (replies, answers on the help page) speaks as "we", never names Hunter, and is relaxed and plain. Never invent facts, payments or reviews: confirm a payment only after Hunter says he saw it arrive. '
  + 'Use these tools for anything they can do, and look things up freely without asking. Make the changes Hunter asks for without checking back. '
  + 'Never write to a customer yourself: answer their messages with draft_replies, and Hunter sends each one from his Inbox. '
  + 'Ask him in the chat first only when he didn\'t ask for exactly that step and it could cost him money (refunds, cancelling a paid order, prices, sales, codes, free cards, plans, confirming a payment) or changes a customer\'s page or account. '
  + 'Customers pay cash, Cash App ($sadrider07) or by card online; refunds: all back before it\'s made, none after unless faulty; free replacement within a year; one free change in the first 30 days, then $5.';

// --------------------------------------------------------------------------------------------- the store's side
export const mcpMixin = {
  initMcp() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', redirects TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_pending (hash TEXT PRIMARY KEY, customer INTEGER NOT NULL, params TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_codes (hash TEXT PRIMARY KEY, client TEXT NOT NULL, redirect TEXT NOT NULL, challenge TEXT NOT NULL, customer INTEGER NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS oauth_tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client TEXT NOT NULL, customer INTEGER NOT NULL, grant_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER);
      CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens (grant_id);
    `);
  },

  // the connector's paths: discovery, sign-in, and the MCP endpoint itself. null for anything else.
  async connectorApi(request, url, path, method) {
    const origin = url.origin;
    if (path === '/mcp') return this.mcpEndpoint(request, url, method);
    if (method === 'GET' && (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp'))
      return J({ resource: origin + '/mcp', authorization_servers: [origin], scopes_supported: ['etchwell'], bearer_methods_supported: ['header'], resource_name: 'Etchwell' });
    if (method === 'GET' && (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/oauth-authorization-server/mcp'))
      return J({ issuer: origin, authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token', registration_endpoint: origin + '/oauth/register',
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['etchwell'], service_documentation: origin + '/help/' });
    if (path === '/oauth/register' || path === '/register') return method === 'POST' ? this.oauthRegister(request) : oauthErr('invalid_request', 'Use POST', 405);
    if (path === '/oauth/authorize' || path === '/authorize') return method === 'POST' ? this.oauthDecide(request, url) : this.oauthAsk(request, url);
    if (path === '/oauth/token' || path === '/token') return method === 'POST' ? this.oauthToken(request) : oauthErr('invalid_request', 'Use POST', 405);
    return null;
  },

  // ---- RFC 7591: Claude registers itself. Only Claude's own redirect addresses are accepted.
  async oauthRegister(request) {
    if (this.limited('oauthreg:' + (request.headers.get('cf-connecting-ip') || 'x'), 30, 3600000)) return oauthErr('invalid_client_metadata', 'Too many registrations. Try again later.', 429);
    let b; try { b = await request.json(); } catch (e) { return oauthErr('invalid_client_metadata', 'Send the registration as JSON.'); }
    const uris = Array.isArray(b && b.redirect_uris) ? b.redirect_uris.map(String) : [];
    if (!uris.length || uris.length > 5 || !uris.every(redirectOk)) return oauthErr('invalid_redirect_uri', 'Only Claude can connect to Etchwell.');
    if (b.token_endpoint_auth_method && b.token_endpoint_auth_method !== 'none') return oauthErr('invalid_client_metadata', 'Etchwell only takes public clients (token_endpoint_auth_method none).');
    const id = 'ewc_' + b64url(crypto.getRandomValues(new Uint8Array(18))), now = Date.now(), name = String(b.client_name || 'Claude').slice(0, 80);
    this.sql.exec('DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client FROM oauth_tokens)', now - 30 * 86400000);   // old registrations nothing ever used
    this.sql.exec('INSERT INTO oauth_clients (id, name, redirects, created_at) VALUES (?, ?, ?, ?)', id, name, JSON.stringify(uris), now);
    return J({ client_id: id, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }, 201);
  },

  // ---- the page Hunter sees: log in if needed, then Allow or Cancel
  async oauthAsk(request, url) {
    const q = url.searchParams, client = this.row('SELECT * FROM oauth_clients WHERE id = ?', q.get('client_id') || '');
    if (!client) return page('Can\'t connect', '<h1>This link doesn\'t work</h1><p>Start again from Claude: open the Etchwell connector and tap Connect.</p>');
    const regs = JSON.parse(client.redirects), redirect = q.get('redirect_uri') || (regs.length === 1 ? regs[0] : '');
    if (!regs.some(r => sameRedirect(r, redirect))) return page('Can\'t connect', '<h1>This link doesn\'t work</h1><p>It asks to send you somewhere Etchwell doesn\'t know. Start again from Claude.</p>');
    const back = (err, text) => { const u = new URL(redirect); u.searchParams.set('error', err); if (text) u.searchParams.set('error_description', text); if (q.get('state')) u.searchParams.set('state', q.get('state')); u.searchParams.set('iss', url.origin); return Response.redirect(u.toString(), 302); };
    if (q.get('response_type') !== 'code') return back('unsupported_response_type');
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(q.get('code_challenge') || '') || q.get('code_challenge_method') !== 'S256') return back('invalid_request', 'PKCE with S256 is required.');
    const resource = q.get('resource'); if (resource && resource.replace(/\/$/, '') !== url.origin + '/mcp') return back('invalid_target');
    const me = await this.customer(request), owner = this.ownerAccount();
    const host = new URL(redirect).hostname;
    if (!me) return page('Connect Claude', '<h1>Connect Claude to Etchwell</h1><p>First, log in to the Etchwell account that owns the shop.</p><div class="acts"><a class="btn gold" id="login" href="/account/?back=connect">Log in</a></div>'
      + '<script>document.getElementById("login").addEventListener("click",function(){try{localStorage.setItem("ew.connect",location.pathname+location.search)}catch(e){}});</script>');
    if (!owner || me.id !== owner) return page('Connect Claude', '<h1>Only the owner can connect</h1><p>Claude can only be connected to Etchwell from the shop owner\'s account. You\'re logged in as ' + esc(me.email) + '.</p><div class="acts"><a class="btn" href="/account/">Your account</a></div>');
    const nonce = token(''), now = Date.now();
    this.sql.exec('DELETE FROM oauth_pending WHERE expires_at < ?', now);
    this.sql.exec('INSERT INTO oauth_pending (hash, customer, params, expires_at) VALUES (?, ?, ?, ?)', await hash(nonce), me.id,
      JSON.stringify({ client: client.id, redirect, state: q.get('state') || '', challenge: q.get('code_challenge') }), now + PENDING_MS);
    return page('Connect Claude', '<h1>Connect Claude to Etchwell?</h1><p>Claude will be able to work in your shop from any chat, as you:</p><ul>'
      + '<li><b>Look things up</b><span>Orders, customers, messages, money, stock, reviews</span></li>'
      + '<li><b>Handle orders</b><span>Move orders along, draft replies to messages, mark things shipped</span></li>'
      + '<li><b>Run the shop</b><span>Prices, sales, the announcement bar, the questions page</span></li>'
      + '<li><b>Make tags</b><span>New pages, and fixes to existing ones</span></li></ul>'
      + '<p>Claude checks with you before anything that touches money, prices, ordering or someone\'s page. It can\'t see keys, staff or Stripe settings, and it can\'t delete accounts.</p>'
      + '<div class="who">Logged in as <b>' + esc(me.email) + '</b><br>Sends you back to <b>' + esc(host) + '</b></div>'
      + '<form method="post" action="/oauth/authorize" class="acts"><input type="hidden" name="nonce" value="' + esc(nonce) + '">'
      + '<button class="btn gold" type="submit" name="decision" value="allow">Allow</button><button class="btn" type="submit" name="decision" value="deny">Cancel</button></form>');
  },
  async oauthDecide(request, url) {
    let f; try { f = await request.formData(); } catch (e) { return page('Can\'t connect', '<h1>That didn\'t work</h1><p>Start again from Claude.</p>'); }
    const h = await hash(String(f.get('nonce') || '')), p = this.row('SELECT * FROM oauth_pending WHERE hash = ?', h);
    if (p) this.sql.exec('DELETE FROM oauth_pending WHERE hash = ?', h);   // works once
    const me = await this.customer(request);
    if (!p || p.expires_at < Date.now() || !me || me.id !== p.customer || me.id !== this.ownerAccount()) return page('Can\'t connect', '<h1>That took too long</h1><p>Start again from Claude: open the Etchwell connector and tap Connect.</p>');
    const x = JSON.parse(p.params), u = new URL(x.redirect);
    if (x.state) u.searchParams.set('state', x.state);
    u.searchParams.set('iss', url.origin);
    if (f.get('decision') !== 'allow') { u.searchParams.set('error', 'access_denied'); return Response.redirect(u.toString(), 302); }
    const code = token('ewo_');
    this.sql.exec('INSERT INTO oauth_codes (hash, client, redirect, challenge, customer, expires_at) VALUES (?, ?, ?, ?, ?, ?)', await hash(code), x.client, x.redirect, x.challenge, me.id, Date.now() + CODE_MS);
    this.log(null, 'settings', 'Connected Claude to Etchwell');
    u.searchParams.set('code', code);
    return Response.redirect(u.toString(), 302);
  },

  // ---- the code for tokens, and refresh (the refresh token changes each time; an old one used again ends the connection)
  async oauthToken(request) {
    let f;
    try { const t = await request.text(); f = /json/.test(request.headers.get('content-type') || '') ? new URLSearchParams(Object.entries(JSON.parse(t || '{}'))) : new URLSearchParams(t); }
    catch (e) { return oauthErr('invalid_request'); }
    const now = Date.now(), grant = f.get('grant_type'), client = f.get('client_id') || '';
    const issue = async (customer, grantId) => {
      const access = token('ewa_'), refresh = token('ewr_');
      this.sql.exec('INSERT INTO oauth_tokens (hash, kind, client, customer, grant_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', await hash(access), 'access', client, customer, grantId, now + ACCESS_MS, now);
      this.sql.exec('INSERT INTO oauth_tokens (hash, kind, client, customer, grant_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', await hash(refresh), 'refresh', client, customer, grantId, now + REFRESH_MS, now);
      this.sql.exec('DELETE FROM oauth_tokens WHERE expires_at < ?', now - 86400000);
      return J({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: 'etchwell' }, 200, { pragma: 'no-cache' });
    };
    if (grant === 'authorization_code') {
      const h = await hash(f.get('code') || ''), c = this.row('SELECT * FROM oauth_codes WHERE hash = ?', h);
      if (c) this.sql.exec('DELETE FROM oauth_codes WHERE hash = ?', h);   // works once
      if (!c || c.expires_at < now) return oauthErr('invalid_grant', 'That code has expired. Connect again.');
      if (c.client !== client) return oauthErr('invalid_grant', 'That code was for another client.');
      if (!sameRedirect(c.redirect, f.get('redirect_uri') || c.redirect)) return oauthErr('invalid_grant', 'The redirect doesn\'t match.');
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(f.get('code_verifier') || '') || await hash(f.get('code_verifier')) !== c.challenge) return oauthErr('invalid_grant', 'PKCE check failed.');
      if (c.customer !== this.ownerAccount()) return oauthErr('invalid_grant');
      return issue(c.customer, 'g_' + b64url(crypto.getRandomValues(new Uint8Array(12))));
    }
    if (grant === 'refresh_token') {
      const h = await hash(f.get('refresh_token') || ''), t = this.row("SELECT * FROM oauth_tokens WHERE hash = ? AND kind = 'refresh'", h);
      if (!t) return oauthErr('invalid_grant', 'Connect again.');
      if (t.used_at) { this.sql.exec('DELETE FROM oauth_tokens WHERE grant_id = ?', t.grant_id); return oauthErr('invalid_grant', 'Connect again.'); }   // reused: someone else may have it
      if (t.expires_at < now || (client && t.client !== client) || t.customer !== this.ownerAccount()) return oauthErr('invalid_grant', 'Connect again.');
      this.sql.exec('UPDATE oauth_tokens SET used_at = ? WHERE hash = ?', now, h);
      this.sql.exec("DELETE FROM oauth_tokens WHERE grant_id = ? AND kind = 'access'", t.grant_id);
      return issue(t.customer, t.grant_id);
    }
    return oauthErr('unsupported_grant_type');
  },

  // ---- MCP over HTTP: JSON-RPC in, JSON out (no server-sent events needed)
  async mcpEndpoint(request, url, method) {
    const meta = url.origin + '/.well-known/oauth-protected-resource';
    const unauthorized = why => J({ error: 'invalid_token', error_description: why || 'Sign in to Etchwell.' }, 401, { 'www-authenticate': 'Bearer resource_metadata="' + meta + '"' + (why ? ', error="invalid_token"' : '') });
    const m = /^Bearer (ewa_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') || '');
    if (!m) return unauthorized('');
    const t = this.row("SELECT * FROM oauth_tokens WHERE hash = ? AND kind = 'access'", await hash(m[1]));
    if (!t || t.expires_at < Date.now() || t.customer !== this.ownerAccount()) return unauthorized('The connection has expired.');
    const person = this.row("SELECT id, name, role FROM people WHERE role = 'owner' AND off_at IS NULL ORDER BY id LIMIT 1");
    if (!person) return unauthorized('Etchwell has no owner yet.');
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, DELETE' } });
    let msg; try { msg = await request.json(); } catch (e) { return J({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That isn\'t JSON.' } }, 400); }
    const list = Array.isArray(msg) ? msg : [msg], out = [];
    for (const x of list) { const r = await this.mcpOne(x, person, url.origin); if (r) out.push(r); }
    if (!out.length) return new Response(null, { status: 202 });
    return J(Array.isArray(msg) ? out : out[0]);
  },
  async mcpOne(x, person, origin) {
    if (!x || x.jsonrpc !== '2.0' || typeof x.method !== 'string') return x && x.id !== undefined ? { jsonrpc: '2.0', id: x.id, error: { code: -32600, message: 'Invalid request' } } : null;
    if (x.id === undefined || x.id === null) return null;   // a notification: nothing to answer
    const ok = result => ({ jsonrpc: '2.0', id: x.id, result }), err = (code, message) => ({ jsonrpc: '2.0', id: x.id, error: { code, message } });
    const p = x.params || {};
    if (x.method === 'initialize') return ok({ protocolVersion: PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[1], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'etchwell', title: 'Etchwell', version: '1.0.0' }, instructions: INSTRUCTIONS });
    if (x.method === 'ping') return ok({});
    if (x.method === 'tools/list') return ok({ tools: tools().map(t => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: Object.assign({ title: t.title }, t.annotations) })) });
    if (x.method === 'tools/call') {
      const tool = tools().find(t => t.name === p.name);
      if (!tool) return err(-32602, 'No tool called ' + p.name);
      const ctx = {
        origin,
        api: async (method, path, body) => {
          const req = new Request(origin + path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
          INTERNAL.set(req, person);
          const res = await this.fetch(req); let data = null; try { data = await res.json(); } catch (e) { }
          if (!res.ok) throw new ToolError((data && data.error) || 'That didn\'t work (' + res.status + ').');
          return data;
        },
        findTag: async code => {
          const v = String(code || '').trim().toUpperCase(), cards = (await ctx.api('GET', '/api/cards')).cards;
          const c = cards.find(y => y.code === v || y.num === v); if (!c) throw new ToolError('No tag ' + code + '.'); return c;
        }
      };
      try {
        const result = await tool.run(p.arguments || {}, ctx);
        if (!tool.annotations.readOnlyHint) this.log(person.id, 'connector', 'Claude: ' + tool.title + (p.arguments && (p.arguments.ref || p.arguments.code || p.arguments.product) ? ' (' + (p.arguments.ref || p.arguments.code || p.arguments.product) + ')' : ''));
        const text = JSON.stringify(result === undefined ? { ok: true } : result);
        return ok({ content: [{ type: 'text', text: text.length > 60000 ? text.slice(0, 60000) + ' …(cut; ask for less)' : text }], isError: false });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: e instanceof ToolError ? e.message : 'Something went wrong on Etchwell\'s side: ' + (e && e.message || e) }], isError: true });
      }
    }
    return err(-32601, 'Etchwell doesn\'t do ' + x.method);
  },

  // ---- the dev side: is Claude connected, and disconnect it
  connections() {
    return this.rows("SELECT grant_id, client, MIN(created_at) AS since, MAX(created_at) AS last FROM oauth_tokens WHERE expires_at > ? GROUP BY grant_id ORDER BY last DESC", Date.now())
      .map(g => ({ id: g.grant_id, client: ((this.row('SELECT name FROM oauth_clients WHERE id = ?', g.client) || {}).name) || 'Claude', since: g.since, last: g.last }));
  }
};
