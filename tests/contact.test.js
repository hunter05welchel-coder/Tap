// Save contact: on an iPhone the button opens a contact file from etchwelltap.com (which Safari takes straight into
// Add to Contacts); elsewhere it downloads one. Either way the contact is right, with commas and semicolons escaped.
// Run against `wrangler dev` (any database).
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  // the route only hands back a contact
  let r = await fetch(BASE + '/api/vcf?n=Jo&v=' + encodeURIComponent('<script>alert(1)</script>'));
  assert.strictEqual(r.status, 400);
  r = await fetch(BASE + '/api/vcf?n=' + encodeURIComponent('Jo <b>.vcf') + '&v=' + encodeURIComponent('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jo\r\nEND:VCARD\r\n'));
  assert.strictEqual(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/vcard/);
  assert.strictEqual(r.headers.get('content-disposition'), 'inline; filename="Jo b.vcf"'); assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const biz = (await call('POST', '/api/cards', { type: 'b', name: 'Jade Rivers', payload: K.encode('b', { name: 'Jade Rivers', company: 'Rivers; Sons, Co', phone: '555 201 3344', email: 'jade@example.com', links: [] }) }, owner)).data.card;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  // an iPhone
  const ip = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); const errs = []; ip.on('pageerror', e => errs.push(String(e)));
  await ip.goto(BASE + '/c/?k=' + biz.code); await ip.waitForSelector('a.save');
  const href = await ip.getAttribute('a.save', 'href');
  assert.ok(href.startsWith('/api/vcf?n=Jade_Rivers.vcf&v='), href.slice(0, 60)); assert.strictEqual(await ip.getAttribute('a.save', 'download'), null);
  const v = await (await fetch(BASE + href)).text();
  assert.ok(v.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Rivers;Jade;;;\r\nFN:Jade Rivers\r\n'), v);
  assert.ok(v.includes('ORG:Rivers' + String.fromCharCode(92) + '; Sons' + String.fromCharCode(92) + ', Co\r\n'), 'commas and semicolons escaped');
  assert.ok(/TEL;TYPE=CELL:\+?\d+\r\nEMAIL:jade@example\.com\r\n/.test(v));
  // an Android phone downloads it
  const an = await (await b.newContext({ ...devices['Pixel 7'] })).newPage(); an.on('pageerror', e => errs.push(String(e)));
  await an.goto(BASE + '/c/?k=' + biz.code); await an.waitForSelector('a.save');
  assert.match(await an.getAttribute('a.save', 'href'), /^blob:/); assert.strictEqual(await an.getAttribute('a.save', 'download'), 'Jade_Rivers.vcf');
  const [dl] = await Promise.all([an.waitForEvent('download'), an.click('a.save')]);
  assert.ok(require('fs').readFileSync(await dl.path(), 'utf8').includes('ORG:Rivers' + String.fromCharCode(92) + '; Sons'), 'download has the same contact');
  assert.deepStrictEqual(errs, []);
  console.log('contact ok');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
