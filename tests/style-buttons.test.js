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
      .map(s => ({ kind: 'song', trackId: s[0], trackName: s[1], artistName: s[2], artworkUrl100: BASE + '/c/img/etchwell.svg', previewUrl: BASE + '/c/snd/s-tada.mp3', trackViewUrl: 'https://music.apple.com/us/song/' + s[0] }));
    route.fulfill({ contentType: 'text/javascript', body: cb + '(' + JSON.stringify({ results }) + ');' });
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE + '/build/?type=b'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=b');
  await p.fill('#f-name', 'Jade Rivers'); await p.fill('#f-phone', '555 201 3344'); await p.click('#next');
  const pv = p.frameLocator('#pv');
  const fx = () => p.evaluate(() => { const h = (document.getElementById('pv').getAttribute('src').split('#')[1] || '').split('~')[15] || ''; return decodeURIComponent(h.replace(/_/g, '%20')); });
  const theme = () => p.evaluate(() => decodeURIComponent(document.getElementById('pv').getAttribute('src').split('#')[1] || '').split('~')[10] || '');
  const settle = () => p.waitForTimeout(350);
  const pvLook = () => pv.locator('html').evaluate(() => {
    const c = document.querySelector('.card'), H = document.documentElement, h = c.querySelector('h1'), cr = c.querySelector('.crest');
    return { f: H.dataset.f, s: H.dataset.s, ly: H.dataset.ly || '', ph: H.dataset.ph || '', bt: H.dataset.bt || '', bn: (c.querySelector('.bn') || {}).className || '', fr: cr ? [...cr.classList].filter(x => /^fr-/.test(x)).join() : '',
      cf: [...c.querySelectorAll('.cfr')].map(x => x.className).join(), ring: c.querySelector('.ring textPath') ? c.querySelector('.ring textPath').textContent : '', h: h ? h.className + ' ' + [...h.querySelectorAll('.nm')].map(x => x.className).join(' ') : '',
      status: c.querySelector('.status') ? c.querySelector('.status').textContent : '', poster: c.querySelectorAll('.poster img').length };
  });

  // ---- tabs switch the panel, and only one is selected
  for (const [tab, mark] of [['packs', '.pack'], ['theme', '.fams'], ['layout', '.lay'], ['banner', '.sw'], ['avatar', '.fsw'], ['name', '.fnt'], ['effect', '[data-fx="ef"]'], ['sound', '#songq']]) {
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
    const l = await pvLook(), st = F.parse(F.packStyle(pk));
    if (st.bn) assert.ok(l.bn.includes('bn-' + st.bn.replace(/^m-/, '')), pk[0] + ' cover in preview: ' + l.bn);
    if (st.fr && st.ly !== 'poster') assert.ok(l.fr.includes('fr-' + st.fr), pk[0] + ' frame');
    if (st.nf) assert.match(l.h, new RegExp('nf-' + st.nf)); if (st.np) assert.match(l.h, new RegExp('np-' + st.np)); if (st.cf) assert.strictEqual(l.cf, 'cfr cfr-' + st.cf);
    assert.strictEqual(l.ly, st.ly); assert.strictEqual(l.bt, st.bt);
  }
  // ---- Remove all styling takes off everything in the style and keeps the theme
  await p.click('[data-tab="name"]'); await p.fill('#f-st', 'Booking for spring'); await p.click('[data-tab="packs"]');
  const themeBefore = await theme();
  await p.click('[data-act="plain"]'); await settle();
  assert.strictEqual(await fx(), '', 'nothing left in the style'); assert.strictEqual(await theme(), themeBefore, 'theme kept');
  let l = await pvLook(); assert.deepStrictEqual([l.bn, l.fr, l.cf, l.ring, l.status, l.ly, l.bt], ['', '', '', '', '', '', '']);
  assert.strictEqual(await p.locator('.plusbar').count(), 0); assert.strictEqual(await p.locator('.pack[aria-pressed=true]').count(), 0);

  // ---- theme: family and colour reach the preview
  await p.click('[data-tab="theme"]'); await p.click('[data-fam="6"]'); await settle(); assert.strictEqual(await theme(), 'k0'); assert.strictEqual((await pvLook()).f, 'cute');
  await p.click('[data-col="2"]'); await settle(); assert.strictEqual(await theme(), 'k2'); assert.strictEqual((await pvLook()).s, '2');
  assert.match(await p.locator('.lookname').innerText(), /Cutesy, mint/);

  // ---- layout: each layout, photo look and button style, and the logo
  await p.click('[data-tab="layout"]');
  for (const x of F.LAYOUTS) { await p.click('[data-fx="ly"][data-v="' + x[0] + '"]'); await settle(); assert.strictEqual((await pvLook()).ly, x[0]); assert.strictEqual(await p.getAttribute('[data-fx="ly"][data-v="' + x[0] + '"]', 'aria-pressed'), 'true'); }
  assert.strictEqual((await pvLook()).poster, 1, 'the poster shows a sample photo');
  for (const x of F.LOOKS) { await p.click('[data-fx="ph"][data-v="' + x[0] + '"]'); await settle(); assert.strictEqual((await pvLook()).ph, x[0]); }
  await p.click('[data-fx="ph"][data-v=""]'); await p.click('[data-fx="ly"][data-v=""]'); await settle(); assert.strictEqual((await pvLook()).poster, 0, 'no sample photo once nothing needs it');
  for (const x of F.BUTTONS) { await p.click('[data-fx="bt"][data-v="' + x[0] + '"]'); await settle(); assert.strictEqual((await pvLook()).bt, x[0]); }
  await p.click('[data-fx="bt"][data-v=""]'); await settle(); assert.strictEqual((await pvLook()).bt, '');
  await p.check('#f-lg'); await settle(); assert.match(await fx(), /lg:ask/); assert.strictEqual(await p.isChecked('#f-lg'), true);
  await p.uncheck('#f-lg'); await settle(); assert.doesNotMatch(await fx(), /lg:/);

  // ---- cover: colours, artwork, moving footage, none, their own colours and their own photo
  await p.click('[data-tab="banner"]');
  await p.click('[data-fx="bn"][data-v="sunset"]'); await settle(); assert.strictEqual(await fx(), 'bn:sunset'); assert.strictEqual((await pvLook()).bn, 'bn bn-sunset');
  await p.click('[data-fx="bn"][data-v="aurora"]'); await settle(); assert.match((await pvLook()).bn, /bn pic bn-aurora/); assert.ok(await pv.locator('.bn-img').evaluate(i => i.complete && i.naturalWidth > 1000), 'artwork loads');
  await p.click('[data-fx="bn"][data-v="m-rain"]'); await settle(); assert.match((await pvLook()).bn, /bn-rain bn-moving/); assert.strictEqual(await pv.locator('.bn video').getAttribute('src'), '/c/vid/rain.mp4');
  await p.click('[data-fx="bn"][data-v=""]'); await settle(); assert.strictEqual(await fx(), ''); assert.strictEqual((await pvLook()).bn, '');
  await p.$eval('#oc1', e => { e.value = '#112233'; }); await p.$eval('#oc2', e => { e.value = '#ff8800'; });
  await p.click('[data-act="owncol"]'); await settle(); assert.strictEqual(await fx(), 'bn:c-112233-ff8800');
  assert.strictEqual(await pv.locator('.bn').evaluate(e => e.style.getPropertyValue('--b2')), '#ff8800');
  for (const x of F.BANNERS) assert.strictEqual(await p.locator('.sw[data-v="' + x[0] + '"]').count(), 1);
  for (const id of F.MOVING) assert.strictEqual(await p.locator('.sw[data-v="m-' + id + '"]').count(), 1);
  await p.check('#f-cv'); await settle(); assert.match(await fx(), /cv:ask/); assert.match(await p.locator('.plusbar').innerText(), /Own banner photo/);
  await p.uncheck('#f-cv'); await settle(); assert.doesNotMatch(await fx(), /cv:/);

  // ---- frames: around the photo, the status ring (typed and from an idea), around the card
  await p.click('[data-tab="avatar"]');
  for (const x of F.FRAMES) { await p.click('[data-fx="fr"][data-v="' + x[0] + '"]'); await settle(); assert.strictEqual((await pvLook()).fr, 'fr-' + x[0]); }
  await p.click('[data-fx="fr"][data-v=""]'); await settle(); assert.strictEqual((await pvLook()).fr, '');
  assert.strictEqual(await p.locator('.fsw .mav[class*="fr-"]').count(), F.FRAMES.length, 'every frame drawn on its swatch');
  await p.fill('#f-sr', 'Back in March'); await p.waitForTimeout(500); assert.strictEqual((await pvLook()).ring, 'BACK IN MARCH'); assert.match(await p.locator('.plusbar').innerText(), /Status ring/, 'the Plus note updates as they type');
  await p.click('[data-ring="Hiring"]'); await settle(); assert.strictEqual((await pvLook()).ring, 'HIRING'); assert.strictEqual(await p.inputValue('#f-sr'), 'Hiring');
  await p.click('[data-ring=""]'); await settle(); assert.strictEqual((await pvLook()).ring, ''); assert.doesNotMatch(await fx(), /sr:/);
  for (const x of F.CARD_FRAMES) { await p.click('[data-fx="cf"][data-v="' + x[0] + '"]'); await settle(); assert.strictEqual((await pvLook()).cf, 'cfr cfr-' + x[0]); }
  await p.click('[data-fx="cf"][data-v=""]'); await settle(); assert.strictEqual((await pvLook()).cf, '');

  // ---- name: type, weight, nameplate, effect, status line
  await p.click('[data-tab="name"]');
  await p.click('[data-fx="nf"][data-v="signature"]'); await settle(); assert.match((await pvLook()).h, /nf-signature/); assert.strictEqual(await p.locator('[data-fx="nw"]').count(), 0);
  await p.click('[data-fx="nf"][data-v="statement"]'); await p.click('[data-fx="nw"][data-v="l"]'); await settle(); assert.match((await pvLook()).h, /nf-statement nw-l/);
  await p.click('[data-fx="nf"][data-v=""]'); await settle(); assert.doesNotMatch((await pvLook()).h, /nf-/);
  for (const x of F.NAMEPLATES) { await p.click('[data-fx="np"][data-v="' + x[0] + '"]'); await settle(); assert.match((await pvLook()).h, new RegExp('np np-' + x[0])); }
  await p.click('[data-fx="np"][data-v=""]'); await settle(); assert.doesNotMatch((await pvLook()).h, /np-/);
  await p.click('[data-fx="ne"][data-v="gradient"]'); await settle(); assert.match((await pvLook()).h, /ne-gradient/);
  await p.click('[data-fx="ne"][data-v=""]'); await settle(); assert.doesNotMatch((await pvLook()).h, /ne-/);
  await p.fill('#f-st', 'Open late tonight'); await p.waitForTimeout(500); assert.strictEqual((await pvLook()).status, 'Open late tonight');
  await p.fill('#f-st', ''); await p.waitForTimeout(500); assert.strictEqual((await pvLook()).status, '');

  // ---- effect: each one plays in the preview, Play again plays it again, None takes it off
  await p.click('[data-tab="effect"]');
  await p.click('[data-fx="ef"][data-v="fireflies"]'); await p.waitForTimeout(900); assert.strictEqual(await pv.locator('canvas').count(), 1, 'fireflies in the preview');
  await pv.locator('html').evaluate(() => { const f = window.__ewEffect; window.__again = 0; window.__ewEffect = id => { window.__again++; f(id); }; });
  await p.click('[data-act="fxplay"]'); await p.waitForTimeout(500); assert.strictEqual(await pv.locator('html').evaluate(() => window.__again), 1, 'Play again');
  await p.click('[data-fx="ef"][data-v="sheen"]'); await p.waitForTimeout(700); assert.strictEqual(await pv.locator('.sweep').count(), 1, 'light sweep in the preview');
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

  // ---- Plus extras on a new card: included free, and one tap still takes them off (leaving the free parts)
  await p.click('[data-tab="packs"]'); await p.click('[data-pack="royal"]'); await settle();
  assert.match(await p.locator('.plusbar').innerText(), /Black and gold moving banner, Gold leaf frame, Gilded card frame, Gold leaf nameplate, Golden dust effect|Black and gold moving banner, Gold leaf frame, Gilded card frame, Gold leaf nameplate, Royal fanfare jingle/);
  assert.match(await p.locator('.plusbar').innerText(), /Profile Plus, free with every new tag/);
  await p.click('[data-act="free"]'); await settle();
  assert.strictEqual(await fx(), 'nf:elegant|ef:dust'); assert.strictEqual(await p.locator('.plusbar').count(), 0);
  const kept = await fx();

  // ---- back and next keep everything
  await p.click('#next'); assert.match(await p.locator('#panel').innerText(), /Your order/); await p.click('#back');
  assert.match(await p.locator('#panel').innerText(), /Style your page/); assert.strictEqual(await fx(), kept);

  assert.strictEqual(errs.length, 0, errs.join('\n'));
  console.log('style buttons ok: 8 tabs, ' + F.PACKS.length + ' packs, Remove all styling, theme, layouts, photo looks, buttons, logo, covers (moving, own colours, own photo), frames, status ring, card frames, type, weight, nameplates, name effects, status, effects and Play again, sounds, song clip, song link, Remove the Plus extras');
  await b.close();
})().catch(e => { console.error('FAIL', e.message, (e.stack.split('\n').find(l => l.includes('style-buttons')) || '')); process.exit(1); });
