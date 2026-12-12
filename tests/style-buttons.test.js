// Every button on the builder's Style your page step does what it says, checked against the live preview.
// Run against `wrangler dev` (any database). Apple's song search is answered here (JSONP), so no network is needed.
const { chromium } = require('playwright'); const assert = require('assert');
require('../c/flair.js'); const F = globalThis.EtchwellFlair;
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const SONGS = [[201, 'Golden Hour', 'Test Artist'], [202, 'Night Drive', 'Synth Band']];

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const errs = [];
  await ctx.addInitScript(() => { window.__plays = []; const real = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays.push(this.src); return real.call(this).catch(() => {}); }; });
  await ctx.route('https://itunes.apple.com/**', route => {
    const u = new URL(route.request().url()), cb = u.searchParams.get('callback'), t = (u.searchParams.get('term') || '').toLowerCase(), id = u.searchParams.get('id');
    const results = SONGS.filter(s => u.pathname === '/search' ? (s[1] + ' ' + s[2]).toLowerCase().includes(t) : String(s[0]) === id)
      .map(s => ({ kind: 'song', trackId: s[0], trackName: s[1], artistName: s[2], artworkUrl100: BASE + '/c/bd/note.svg', previewUrl: BASE + '/c/snd/s-tada.mp3', trackViewUrl: 'https://music.apple.com/us/song/' + s[0] }));
    route.fulfill({ contentType: 'text/javascript', body: cb + '(' + JSON.stringify({ results }) + ');' });
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE + '/build/?type=b'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=b');
  await p.fill('#f-name', 'Jade Rivers'); await p.fill('#f-phone', '555 201 3344'); await p.click('#next');
  const pv = p.frameLocator('#pv');
  const fx = () => p.evaluate(() => { const h = decodeURIComponent(document.getElementById('pv').getAttribute('src').split('#')[1] || ''); return h.split('~')[15] || ''; });
  const theme = () => p.evaluate(() => decodeURIComponent(document.getElementById('pv').getAttribute('src').split('#')[1] || '').split('~')[10] || '');
  const settle = () => p.waitForTimeout(350);
  const pvLook = () => pv.locator('html').evaluate(() => { const c = document.querySelector('.card'); return { f: document.documentElement.dataset.f, s: document.documentElement.dataset.s, bn: (c.querySelector('.bn') || {}).className || '', fr: [...c.querySelector('.crest').classList].filter(x => /^fr-/.test(x)).join(), deco: c.querySelectorAll('.deco img').length, h: c.querySelector('h1').className, badges: c.querySelectorAll('.bdg').length, status: (c.querySelector('.status') || {}).textContent || '' }; });

  // ---- tabs switch the panel, and only one is selected
  for (const [tab, mark] of [['packs', '.pack'], ['theme', '.fams'], ['banner', '.sw'], ['avatar', '.fsw'], ['name', '[data-fx="nf"]'], ['badges', '.bdb'], ['effect', '[data-fx="ef"]'], ['sound', '#songq']]) {
    await p.click('[data-tab="' + tab + '"]');
    assert.strictEqual(await p.locator('[role=tab][aria-selected=true]').count(), 1); assert.strictEqual(await p.getAttribute('[data-tab="' + tab + '"]', 'aria-selected'), 'true');
    assert.ok(await p.locator('.pane ' + mark).count() > 0, tab + ' shows its options');
  }

  // ---- every pack sets its theme and its whole style, and shows as picked
  await p.click('[data-tab="packs"]');
  for (const pk of F.PACKS) {
    await p.click('[data-pack="' + pk[0] + '"]'); await settle();
    assert.strictEqual(await theme(), pk[2] === '0' ? '' : pk[2], pk[0] + ' theme');
    assert.strictEqual(await fx(), F.packStyle(pk), pk[0] + ' style');
    assert.strictEqual(await p.getAttribute('[data-pack="' + pk[0] + '"]', 'aria-pressed'), 'true');
    const l = await pvLook(); assert.ok(l.bn.includes('bn-' + F.parse(F.packStyle(pk)).bn) || /^bn$/.test(l.bn), pk[0] + ' banner in preview: ' + l.bn); assert.ok(l.fr.includes('fr-' + pk[3].fr));
  }
  // ---- Remove all styling takes off everything in the style and keeps the theme
  await p.fill('#f-name', 'x').catch(() => {});
  await p.click('[data-tab="badges"]'); await p.fill('#f-st', 'Booking for spring'); await p.click('[data-tab="packs"]');
  const themeBefore = await theme();
  await p.click('[data-act="plain"]'); await settle();
  assert.strictEqual(await fx(), '', 'nothing left in the style'); assert.strictEqual(await theme(), themeBefore, 'theme kept');
  let l = await pvLook(); assert.deepStrictEqual([l.bn, l.fr, l.deco, l.badges, l.status], ['', '', 0, 0, '']);
  assert.strictEqual(await p.locator('.plusbar').count(), 0); assert.strictEqual(await p.locator('.pack[aria-pressed=true]').count(), 0);

  // ---- theme: family and colour reach the preview
  await p.click('[data-tab="theme"]'); await p.click('[data-fam="6"]'); await settle(); assert.strictEqual(await theme(), 'k0'); assert.strictEqual((await pvLook()).f, 'cute');
  await p.click('[data-col="2"]'); await settle(); assert.strictEqual(await theme(), 'k2'); assert.strictEqual((await pvLook()).s, '2');
  assert.match(await p.locator('.lookname').innerText(), /Cutesy, mint/);

  // ---- banner: pick, none, and their own colours
  await p.click('[data-tab="banner"]');
  await p.click('[data-fx="bn"][data-v="sunset"]'); await settle(); assert.strictEqual(await fx(), 'bn:sunset'); assert.strictEqual((await pvLook()).bn, 'bn');
  await p.click('[data-fx="bn"][data-v="aurora"]'); await settle(); assert.match((await pvLook()).bn, /bn pic bn-aurora/); assert.ok(await pv.locator('.bn-img').evaluate(i => i.complete && i.naturalWidth > 1000), 'artwork loads');
  await p.click('[data-fx="bn"][data-v=""]'); await settle(); assert.strictEqual(await fx(), ''); assert.strictEqual((await pvLook()).bn, '');
  await p.$eval('#oc1', e => { e.value = '#112233'; }); await p.$eval('#oc2', e => { e.value = '#ff8800'; });
  await p.click('[data-act="owncol"]'); await settle(); assert.strictEqual(await fx(), 'bn:c-112233-ff8800');
  assert.strictEqual(await pv.locator('.bn').evaluate(e => e.style.getPropertyValue('--b2')), '#ff8800');
  for (const x of F.BANNERS) assert.strictEqual(await p.locator('.sw[data-v="' + x[0] + '"]').count(), 1);
  assert.ok(await p.locator('.sw .bn-img').count() >= 15, 'artwork swatches');

  // ---- frame: none, a plain ring, and an artwork piece
  await p.click('[data-tab="avatar"]');
  await p.click('[data-fx="fr"][data-v="ring"]'); await settle(); assert.strictEqual((await pvLook()).fr, 'fr-ring');
  await p.click('[data-fx="fr"][data-v="wings"]'); await settle(); l = await pvLook(); assert.strictEqual(l.fr, 'fr-wings'); assert.strictEqual(l.deco, 1);
  await p.click('[data-fx="fr"][data-v=""]'); await settle(); assert.strictEqual((await pvLook()).fr, '');
  assert.strictEqual(await p.locator('.fsw .deco img').count(), Object.keys(F.DECOS).length, 'every piece drawn on its swatch');

  // ---- name: font, Same as theme, effect, None
  await p.click('[data-tab="name"]');
  await p.click('[data-fx="nf"][data-v="script"]'); await settle(); assert.match((await pvLook()).h, /nf-script/);
  await p.click('[data-fx="nf"][data-v=""]'); await settle(); assert.doesNotMatch((await pvLook()).h, /nf-/);
  await p.click('[data-fx="ne"][data-v="gradient"]'); await settle(); assert.match((await pvLook()).h, /ne-gradient/);
  await p.click('[data-fx="ne"][data-v=""]'); await settle(); assert.doesNotMatch((await pvLook()).h, /ne-/);

  // ---- badges: on, off, the limit, and the status line
  await p.click('[data-tab="badges"]');
  for (const id of ['fire', 'star', 'heart', 'crown']) await p.click('[data-badge="' + id + '"]');
  await settle(); assert.strictEqual((await pvLook()).badges, 4); assert.match(await p.locator('.count').innerText(), /4 of 4/);
  await p.click('[data-badge="gem"]'); assert.match(await p.locator('.err').innerText(), /That's 4 already/);
  await p.click('[data-badge="star"]'); await settle(); assert.strictEqual((await pvLook()).badges, 3); assert.strictEqual(await p.locator('.err').count(), 0);
  await p.fill('#f-st', 'Open late tonight'); await p.waitForTimeout(500); assert.strictEqual((await pvLook()).status, 'Open late tonight');
  await p.fill('#f-st', ''); await p.waitForTimeout(500); assert.strictEqual((await pvLook()).status, '');

  // ---- effect: pick plays it in the preview, Play again plays it again, None takes it off
  await p.click('[data-tab="effect"]');
  await p.click('[data-fx="ef"][data-v="bats"]'); await p.waitForTimeout(900); assert.strictEqual(await pv.locator('canvas').count(), 1, 'bats in the preview');
  await pv.locator('html').evaluate(() => { const f = window.__ewEffect; window.__again = 0; window.__ewEffect = id => { window.__again++; f(id); }; });
  await p.click('[data-act="fxplay"]'); await p.waitForTimeout(500); assert.strictEqual(await pv.locator('html').evaluate(() => window.__again), 1, 'Play again');
  await p.click('[data-fx="ef"][data-v=""]'); await settle(); assert.doesNotMatch(await fx(), /ef:/); assert.strictEqual(await p.locator('[data-act="fxplay"]').count(), 0);

  // ---- sound: try one, use it, remove it; song clip; own link; No sound
  await p.click('[data-tab="sound"]');
  assert.strictEqual(await p.locator('.song [data-fx="au"]').count(), F.SOUNDS.length, 'every Etchwell sound listed');
  await p.evaluate(() => { window.__plays = []; });
  await p.click('[data-play="/c/snd/j-royal.mp3"]'); await p.waitForTimeout(300);
  assert.deepStrictEqual(await p.evaluate(() => window.__plays), [BASE + '/c/snd/j-royal.mp3']); assert.strictEqual(await p.locator('[data-play="/c/snd/j-royal.mp3"]').innerText(), '❚❚');
  await p.click('[data-play="/c/snd/j-royal.mp3"]'); assert.strictEqual(await p.locator('[data-play="/c/snd/j-royal.mp3"]').innerText(), '▶', 'tapping again stops it');
  await p.click('[data-fx="au"][data-v="s.j-royal"]'); await settle(); assert.match(await fx(), /au:s\.j-royal/);
  assert.match(await p.locator('.song.chosen').innerText(), /Royal fanfare[\s\S]*Remove/); assert.match(await p.locator('.plusbar').innerText(), /Royal fanfare jingle/);
  await p.click('.song.chosen [data-fx="au"]'); await settle(); assert.doesNotMatch(await fx(), /au:/); assert.strictEqual(await p.locator('.song.chosen').count(), 0);
  await p.click('[data-fx="au"][data-v="s.s-tada"]'); await settle(); assert.strictEqual(await p.locator('.plusbar').count(), 0, 'sound effects are free');
  await p.fill('#songq', 'night'); await p.waitForSelector('#songres [data-song="202"]'); await p.click('[data-song="202"]'); await p.waitForSelector('#songpick .song.chosen');
  assert.match(await fx(), /au:a\.202/); assert.match(await p.locator('#songpick').innerText(), /Night Drive[\s\S]*Listen on Apple Music/);
  await p.click('#songpick [data-fx="au"]'); await settle(); assert.strictEqual(await p.locator('#songpick').count(), 0); assert.doesNotMatch(await fx(), /au:/);
  await p.fill('#f-songlink', 'https://youtu.be/dQw4w9WgXcQ'); await p.click('[data-act="songlink"]'); await settle();
  assert.match(await fx(), /au:l\.youtu\.be\/dQw4w9WgXcQ/); assert.strictEqual(await pv.locator('.songlink').getAttribute('href'), 'https://youtu.be/dQw4w9WgXcQ');
  await p.click('.chips [data-fx="au"][data-v=""]'); await settle(); assert.doesNotMatch(await fx(), /au:/); assert.strictEqual(await pv.locator('.songlink').count(), 0);

  // ---- Remove the Plus extras leaves the free parts
  await p.click('[data-tab="packs"]'); await p.click('[data-pack="royal"]'); await settle();
  assert.match(await p.locator('.plusbar').innerText(), /Black and gold banner, Crown frame, Shimmer name, Gold shower effect, Royal fanfare jingle/);
  await p.click('[data-act="free"]'); await settle();
  assert.strictEqual(await fx(), 'nf:elegant|bd:crown,gem'); assert.strictEqual(await p.locator('.plusbar').count(), 0);

  // ---- back and next keep everything
  await p.click('#next'); assert.match(await p.locator('#panel').innerText(), /Your order/); await p.click('#back');
  assert.match(await p.locator('#panel').innerText(), /Style your page/); assert.strictEqual(await fx(), 'nf:elegant|bd:crown,gem');

  assert.strictEqual(errs.length, 0, errs.join('\n'));
  console.log('style buttons ok: 8 tabs, ' + F.PACKS.length + ' packs, Remove all styling, theme, banners and own colours, frames, name, badges and status, effects and Play again, sounds, song clip, song link, Remove the Plus extras');
  await b.close();
})().catch(e => { console.error('FAIL', e.message, (e.stack.split('\n').find(l => l.includes('style-buttons')) || '')); process.exit(1); });
