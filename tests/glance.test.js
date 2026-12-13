// Money at a glance: sold today, this week and this month; what customers still owe; best sellers; cards given away.
// On the dev page's Today and Tagsmith's Today, from one route. Run against `wrangler dev` with an empty database.
const assert = require('assert');
const { chromium } = require('playwright');
const { call, K } = require('./stock.test.js');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
(async () => {
  const owner = (await call('POST', '/api/setup', { name: 'Hunter' })).data.key;
  const dana = (await call('POST', '/api/people', { name: 'Dana' }, owner)).data.key;
  const spare = async (type, item, who) => { const s = (await call('POST', '/api/stock', { type, item }, who)).data.stock; await call('POST', '/api/stock/' + s.code + '/written', {}, who); return s; };
  // two Cards sold in person, one given away, a pet tag Dana sold, and one sold but not paid yet
  for (const x of [await spare('b', 'card', owner), await spare('s', 'card', owner)]) await call('POST', '/api/stock/' + x.code + '/sell', { inPerson: true }, owner);
  const freebie = await spare('b', 'card', owner); const fs = (await call('POST', '/api/stock/' + freebie.code + '/sell', { inPerson: true }, owner)).data.sale;
  assert.strictEqual((await call('PUT', '/api/sales/' + fs.id, { price: 0 }, owner)).status, 200);
  const pet = await spare('p', 'pettag', dana); await call('POST', '/api/stock/' + pet.code + '/sell', { inPerson: true }, dana);
  const later = await spare('p', 'pettag', owner); await call('POST', '/api/stock/' + later.code + '/sell', { method: '' }, owner);
  // a website order with a total, not paid yet
  await call('POST', '/api/requests', { type: 'b', name: 'Ana', payload: K.encode('b', { name: 'Ana', links: [] }), item: 'card', contact: { name: 'Ana', email: 'ana@example.com' } }, null, null, '10.95.0.1');
  let g = (await call('GET', '/api/glance', null, owner)).data.glance;
  assert.deepStrictEqual([g.today.money, g.today.items], [2500 + 2500 + 0 + 1500, 4], JSON.stringify(g));
  assert.deepStrictEqual([g.week.money, g.month.money], [6500, 6500]);
  assert.deepStrictEqual([g.owed, g.owedCount], [1500 + 2500, 2], 'the unpaid sale and the website order');
  assert.deepStrictEqual(g.best[0], { name: 'The Card', n: 3 });
  assert.deepStrictEqual(g.free, { month: 1, all: 1 });
  // Dana sees her own
  g = (await call('GET', '/api/glance', null, dana)).data.glance;
  assert.deepStrictEqual([g.today.money, g.owed, g.free.month], [1500, 0, 0]);
  assert.strictEqual((await call('GET', '/api/glance')).status, 401);
  // the dev page's Today shows it
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.reload();
  await p.waitForSelector('.glance');
  const box = await p.innerText('.glance');
  assert.match(box, /Today\s*\$65\s*4 items[\s\S]*This week\s*\$65[\s\S]*This month\s*\$65/);
  assert.match(box, /\$40 still owed on 2 orders[\s\S]*Best sellers this month: The Card 3, Pet tag 1[\s\S]*Given away free: 1 this month/);
  assert.deepStrictEqual(errors, []);
  await b.close();
  console.log('glance ok');
})().catch(e => { console.error(e); process.exit(1); });
