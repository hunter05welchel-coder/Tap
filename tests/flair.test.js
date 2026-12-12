// Profile styles: the rules, every option on the card page, the Tap to open screen and sound player, the song search,
// and the Style your page step of the builder through to a request marked Profile Plus.
// Run against `wrangler dev --var SONG_API:http://127.0.0.1:8799` with an empty database; this test answers on 8799 as Apple's song search.
const { chromium } = require('playwright'); const assert = require('assert'); const http = require('http');
require('../c/flair.js'); const F = globalThis.EtchwellFlair;
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const enc = v => encodeURIComponent(String(v == null ? '' : v).trim()).replace(/_/g, '%5F').replace(/~/g, '%7E').replace(/%20/g, '_').replace(/%(40|3A|2F|2C|2B)/g, m => decodeURIComponent(m));

// a stand-in for Apple's public song search, with a real (tiny) sound file
const SONGS = [[101, 'Golden Hour', 'Test Artist', 0], [102, 'Night Drive', 'Synth Band', 1], [103, 'Rainy Days', 'Lofi Kid', 0]];
const wav = (() => { const n = 48000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8000 * 2 * Math.PI * 440) * 8000), 44 + i * 2); return b; })();
const song = s => ({ wrapperType: 'track', kind: 'song', trackId: s[0], trackName: s[1], artistName: s[2], artworkUrl100: 'http://127.0.0.1:8799/art.svg?100x100bb', previewUrl: 'http://127.0.0.1:8799/clip.wav', trackViewUrl: 'https://music.apple.com/us/song/' + s[0], trackExplicitness: s[3] ? 'explicit' : 'notExplicit' });
const apple = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/search') { const t = (u.searchParams.get('term') || '').toLowerCase(); res.end(JSON.stringify({ results: SONGS.filter(s => (s[1] + ' ' + s[2]).toLowerCase().includes(t)).map(song) })); }
  else if (u.pathname === '/lookup') { const s = SONGS.find(x => String(x[0]) === u.searchParams.get('id')); res.end(JSON.stringify({ results: s ? [song(s)] : [] })); }
  else if (u.pathname === '/clip.wav') { res.setHeader('content-type', 'audio/wav'); res.end(wav); }
  else if (u.pathname === '/art.svg') { res.setHeader('content-type', 'image/svg+xml'); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#f4a"/></svg>'); }
  else { res.statusCode = 404; res.end(); }
});

(async () => {
  await new Promise(ok => apple.listen(8799, '127.0.0.1', ok));
  // ---- the rules: only known values survive, Plus is worked out the same way everywhere
  const all = F.pack({ bn: 'aurora', fr: 'neon', nf: 'script', ne: 'glow', bd: ['fire', 'star'], st: 'Back Monday', ef: 'hearts', au: 'a.102' });
  assert.deepStrictEqual(F.plusItems(all), ['Northern lights banner', 'Neon pulse frame', 'Song clip']);
  assert.strictEqual(F.free(all), 'nf:script|ne:glow|bd:fire,star|st:Back Monday|ef:hearts');
  assert.ok(!F.isPlus(F.free(all)) && !F.isPlus('bn:sunset|fr:ring|ef:confetti|au:s.s-tada|au:l.youtu.be/x'));
  const bad = F.parse('bn:"><script>|fr:x|nf:Comic Sans|ne:blink|bd:fire,fire,nope,star,heart,crown,gem|st:<b>' + 'x'.repeat(60) + '|ef:boom|au:l.javascript:alert(1)');
  assert.deepStrictEqual([bad.bn, bad.fr, bad.nf, bad.ne, bad.ef, bad.au], ['', '', '', '', '', '']);
  assert.deepStrictEqual(bad.bd, ['fire', 'star', 'heart', 'crown']); assert.strictEqual(bad.st.length, F.MAX_STATUS);
  assert.strictEqual(F.parse('bn:C-FF0000-00ff00').bn, 'c-ff0000-00ff00'); assert.deepStrictEqual(F.colours(F.parse('bn:c-ff0000-00ff00')), ['#ff0000', '#00ff00']);
  F.PACKS.forEach(pk => assert.ok(F.packStyle(pk).length > 10 && (F.SOUNDS_READY || !/au:s\./.test(F.packStyle(pk))), 'pack ' + pk[0] + ' offers a sound that is not on the site'));
  assert.ok(F.SOUNDS_READY, 'the Etchwell sounds are on');
  for (const x of F.SOUNDS) assert.ok(require('fs').statSync(__dirname + '/../c/snd/' + x[0] + '.mp3').size > 10000, x[0]);
  for (const id of Object.keys(F.DECOS)) assert.ok(require('fs').statSync(__dirname + '/../c/deco/' + id + '.webp').size > 4000, id);

  // ---- the song search through the server
  const get = async u => { const r = await fetch(BASE + u); return { status: r.status, j: await r.json() }; };
  assert.deepStrictEqual((await get('/api/songs?q=a')).j, { songs: [] });
  let r = await get('/api/songs?q=night'); assert.strictEqual(r.j.songs.length, 1); assert.strictEqual(r.j.songs[0].title, 'Night Drive'); assert.strictEqual(r.j.songs[0].explicit, true); assert.match(r.j.songs[0].art, /200x200bb/);
  assert.strictEqual((await get('/api/song/abc')).status, 404); assert.strictEqual((await get('/api/song/999')).status, 404);
  assert.strictEqual((await get('/api/song/101')).j.song.link, 'https://music.apple.com/us/song/101');
  assert.ok((await get('/api/products')).j.products.some(x => x.id === 'plus' && x.price === 500));

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 360, height: 760 } }); const errs = [];
  await ctx.addInitScript(() => { window.__plays = []; const real = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays.push(this.src); return real.call(this); }; });
  // Apple's search answers the phone directly (JSONP); when it can't, the page falls back to etchwelltap.com's own copy
  let appleDirect = 0, appleDown = false;
  await ctx.route('https://itunes.apple.com/**', route => {
    if (appleDown) return route.abort();
    appleDirect++; const u = new URL(route.request().url()), cb = u.searchParams.get('callback');
    const t = (u.searchParams.get('term') || '').toLowerCase(), id = u.searchParams.get('id');
    const results = (u.pathname === '/search' ? SONGS.filter(s => (s[1] + ' ' + s[2]).toLowerCase().includes(t)) : SONGS.filter(s => String(s[0]) === id)).map(song);
    route.fulfill({ contentType: 'text/javascript', body: '\n\n\n' + cb + '(' + JSON.stringify({ resultCount: results.length, results }) + ');' });
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  const card = async (payload, pv) => { await p.goto(BASE + '/c/' + (pv === false ? '' : '?pv=1') + '#' + payload); await p.waitForTimeout(250); };
  const look = () => p.evaluate(() => { const c = document.querySelector('.card'), h = c && c.querySelector('h1'), cr = c && c.querySelector('.crest'); return { bn: c && c.querySelector('.bn') ? c.querySelector('.bn').className : '', fr: cr ? [...cr.classList].filter(x => /^fr-/.test(x)).join() : '', deco: !!(cr && cr.querySelector('.deco')), h: h ? h.className : '', badges: c ? c.querySelectorAll('.bdg img').length : 0, status: c && c.querySelector('.status') ? c.querySelector('.status').textContent : '', wide: document.documentElement.scrollWidth > innerWidth + 1, f: document.documentElement.dataset.f }; });

  // ---- every kind of card except emergency carries a style
  const fx = enc('bn:aurora|fr:crown|nf:spooky|ne:shimmer|bd:skull,bat,spider|st:Open late tonight|ef:bats');
  const kinds = {
    b: ['Jade Rivers', 'Tattoo artist', '', '555 201 3344', '', '', '', '', '', '', 'h0', '', '', 'ig:jade', ''].map(enc).join('~') + '~' + fx,
    s: '~s~' + ['Mia Chen', 'DJ', 'ig:mia', 'n1', '', '', ''].map(enc).join('~') + '~' + fx,
    r: '~r~' + ['Rosa Coffee', '', '', '', 'rosa.example', '', '', '', '', '', '', '', 'k2', '', '', '', ''].map(enc).join('~') + '~' + fx,
    p: '~p~' + ['Biscuit', '', 'Rosa', '555 0100', '', '', 'a0', '', '', ''].map(enc).join('~') + '~' + fx,
    f: '~f~' + ['Keys', '', 'Hunter', '555', '', 'g3', '', '', ''].map(enc).join('~') + '~' + fx,
    t: '~t~' + ['Marco', '', 'ca:marco', 'y4', '', '', ''].map(enc).join('~') + '~' + fx,
    g: '~g~' + ['Mum', 'Hunter', 'Happy birthday', '', '', 'c1', '', '', ''].map(enc).join('~') + '~' + fx,
    u: '~u~' + ['Gym', 'fob', 'msg', '', 'You got tapped', 'Jake', 'k0', '', '', ''].map(enc).join('~') + '~' + fx
  };
  for (const [k, pl] of Object.entries(kinds)) {
    await card(pl); const l = await look();
    assert.match(l.bn, /bn pic bn-aurora/, k + ' banner'); assert.strictEqual(l.fr, 'fr-crown', k + ' frame'); assert.ok(l.deco, k + ' crown drawn');
    assert.match(l.h, /nm/); assert.match(l.h, /nf-spooky/); assert.match(l.h, /ne-shimmer/, k + ' name');
    assert.strictEqual(l.badges, 3, k + ' badges'); assert.strictEqual(l.status, 'Open late tonight', k + ' status'); assert.ok(!l.wide, k + ' wider than the screen');
  }
  // emergency cards never take a style, whatever is on the end
  await card('~m~Sam_Lee~~O%2B~~Peanuts~~~~~~~~~bn:aurora'); assert.strictEqual(await p.evaluate(() => document.documentElement.dataset.f), 'med'); assert.strictEqual(await p.locator('.bn').count(), 0);

  // ---- every banner, frame, name font, name effect and theme draws without errors
  const base = ['Jade Rivers', 'Tattoo artist', 'Ink and Iron', '555', 'j@x.co', '', '', '', '', '', '', '', '', '', ''].map(enc);
  const with_ = (theme, style) => { const a = base.slice(); a[10] = theme; return a.join('~') + '~' + enc(style); };
  for (const x of F.BANNERS) { await card(with_('', 'bn:' + x[0])); assert.match((await look()).bn, x[2] ? new RegExp('bn-' + x[0]) : /^bn$/, x[0]); }
  for (const x of F.FRAMES) { await card(with_('d0', 'fr:' + x[0])); assert.strictEqual((await look()).fr, 'fr-' + x[0]); }
  for (const x of F.NAME_FONTS) { await card(with_('m0', 'nf:' + x[0])); assert.match((await look()).h, new RegExp('nf-' + x[0])); }
  for (const x of F.NAME_FX) { await card(with_('b0', 'ne:' + x[0])); assert.match((await look()).h, new RegExp('ne-' + x[0])); }
  await card(with_('', 'ne:wave')); assert.strictEqual(await p.locator('h1 span').count(), 10); assert.strictEqual(await p.getAttribute('h1', 'aria-label'), 'Jade Rivers');
  for (const t of ['k0', 'k4', 'h0', 'h4', 'n0', 'n4', 'a0', 'a4', 'g0', 'g4', 'y0', 'y4']) { await card(with_(t, 'bn:sunset|fr:ring|bd:fire|st:Hi')); const l = await look(); assert.ok(!l.wide, t); assert.strictEqual(l.f, { k: 'cute', h: 'creepy', n: 'neon', a: 'arcade', g: 'galaxy', y: 'y2k' }[t[0]]); }
  // hostile text stays text
  await card(with_('', 'st:<img src=x onerror="window.__pwned=1">|bn:x" onload="window.__pwned=1'));
  assert.strictEqual(await p.locator('.status img').count(), 0); assert.match(await p.locator('.status').innerText(), /<img src=x/); assert.strictEqual(await p.evaluate(() => window.__pwned), undefined); assert.strictEqual(await p.locator('.bn').count(), 0);

  // ---- the opening effect: straight away with no sound, never with reduced motion, on request in the builder preview
  await card(with_('', 'ef:confetti'), false); await p.waitForTimeout(1200); assert.strictEqual(await p.locator('canvas').count(), 1, 'confetti canvas');
  assert.strictEqual(await p.locator('.gate').count(), 0);
  // an Etchwell sound: Tap to open plays the file from the site
  await card(with_('', 'ef:confetti|au:s.j-royal|fr:crown'), false); await p.waitForTimeout(700);
  assert.strictEqual(await p.locator('.gate').count(), 1); assert.strictEqual(await p.locator('.gate .deco-crown img').count(), 1, 'the crown shows on Tap to open too');
  await p.evaluate(() => { window.__plays = []; }); await p.click('.gate'); await p.waitForTimeout(900);
  assert.deepStrictEqual(await p.evaluate(() => window.__plays), [BASE + '/c/snd/j-royal.mp3']);
  assert.strictEqual(await p.locator('.ewp.on .ewp-t b').innerText(), 'Royal fanfare'); assert.strictEqual(await p.locator('.ewp-am').count(), 0);
  assert.ok(await p.evaluate(() => { const a = [...document.querySelectorAll('img')].find(i => /deco\/crown/.test(i.src)); return a && a.complete && a.naturalWidth > 0; }), 'crown artwork loads');
  await card(with_('', 'ef:stars'), true); await p.waitForTimeout(900); assert.strictEqual(await p.locator('canvas').count(), 0, 'preview waits'); assert.ok(await p.evaluate(() => typeof window.__ewEffect === 'function'));
  await p.evaluate(() => window.__ewEffect('stars')); await p.waitForTimeout(500); assert.strictEqual(await p.locator('canvas').count(), 1);
  const still = await b.newContext({ viewport: { width: 360, height: 760 }, reducedMotion: 'reduce' }); const q = await still.newPage(); q.on('pageerror', e => errs.push(e.message));
  await q.goto(BASE + '/c/#' + with_('', 'ef:fireworks|bn:aurora')); await q.waitForTimeout(1300); assert.strictEqual(await q.locator('canvas').count(), 0, 'no effect with reduced motion');
  assert.strictEqual(await q.evaluate(() => getComputedStyle(document.querySelector('.bn')).animationName), 'none');
  await still.close();

  // ---- a real song: Tap to open, then the clip plays and the player shows the Apple Music link
  await card(with_('n1', 'ef:hearts|au:a.101'), false); await p.waitForTimeout(700);
  assert.strictEqual(await p.locator('.gate').count(), 1); assert.ok(await p.evaluate(() => document.documentElement.classList.contains('gated')));
  assert.match(await p.locator('.gate').innerText(), /Jade Rivers[\s\S]*Tap to open/);
  await p.click('.gate'); await p.waitForTimeout(1200);
  assert.deepStrictEqual(await p.evaluate(() => window.__plays), ['http://127.0.0.1:8799/clip.wav']); assert.ok(appleDirect >= 1, 'asked Apple from the phone');
  assert.strictEqual(await p.locator('.gate').count(), 0); assert.ok(!(await p.evaluate(() => document.documentElement.classList.contains('gated'))));
  assert.strictEqual(await p.locator('.ewp.on .ewp-t b').innerText(), 'Golden Hour'); assert.strictEqual(await p.getAttribute('.ewp-am', 'href'), 'https://music.apple.com/us/song/101');
  assert.strictEqual(await p.locator('canvas').count(), 1, 'effect plays with the tap');
  await p.click('.ewp-b'); await p.waitForTimeout(150); assert.strictEqual(await p.getAttribute('.ewp-b', 'aria-label'), 'Play');
  // the keyboard opens it too
  await card(with_('', 'au:a.103'), false); await p.waitForTimeout(600); assert.ok(await p.evaluate(() => document.querySelector('.ewp') === null), 'the last player went with the last card'); await p.evaluate(() => { window.__plays = []; }); appleDown = true; await p.keyboard.press('Enter'); await p.waitForTimeout(800); assert.strictEqual(await p.locator('.gate').count(), 0); assert.strictEqual(await p.evaluate(() => window.__plays.length), 1);
  appleDown = false;
  // their own song link: a Play button first on the page, no Tap to open
  await card(with_('k0', 'au:l.youtu.be/dQw4w9WgXcQ'), false); await p.waitForTimeout(600);
  assert.strictEqual(await p.locator('.gate').count(), 0);
  assert.deepStrictEqual(await p.evaluate(() => { const a = document.querySelector('.rest').firstElementChild; return [a.className, a.getAttribute('href'), a.textContent]; }), ['ghost songlink', 'https://youtu.be/dQw4w9WgXcQ', '▶ Play Jade’s songyoutu.be']);

  // ---- the builder: packs, Plus, badges, status, a real song, and a request marked Profile Plus
  const owner = (await (await fetch(BASE + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Hunter"}' })).json()).key;
  await p.goto(BASE + '/build/?type=s'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=s');
  await p.fill('#f-name', 'Mia Chen'); await p.fill('[data-lv="0"]', 'miachen'); await p.click('#next');
  assert.match(await p.locator('#panel').innerText(), /Style your page/);
  const pvHash = () => p.evaluate(() => decodeURIComponent(document.getElementById('pv').getAttribute('src').split('#')[1] || ''));
  await p.click('[data-pack="neon"]'); await p.waitForTimeout(300);
  assert.match(await pvHash(), /~n0~.*bn:synth\|fr:neon\|nf:neon\|ne:glow\|bd:bolt,headphones,game\|ef:fireworks\|au:s\.j-synthwave$/);
  assert.match(await p.locator('.plusbar').innerText(), /Profile Plus, \$5 once[\s\S]*Synthwave banner, Neon pulse frame, Fireworks effect, Synthwave jingle/);
  await p.click('[data-act="free"]'); await p.waitForTimeout(200); assert.strictEqual(await p.locator('.plusbar').count(), 0); assert.doesNotMatch(await pvHash(), /synth|fr:neon|fireworks|au:/);
  await p.click('[data-tab="banner"]'); await p.click('[data-fx="bn"][data-v="aurora"]'); assert.strictEqual(await p.locator('.plusbar').count(), 1);
  await p.click('[data-tab="avatar"]'); assert.ok(await p.locator('.fsw .mav.fr-crown .deco').count() === 1, 'frame swatches drawn with the card code');
  await p.click('[data-tab="badges"]');
  assert.strictEqual(await p.locator('.bdb[aria-pressed="true"]').count(), 3, 'the pack\'s badges are free, so they stay');
  for (const id of ['bolt', 'headphones', 'game', 'fire', 'star', 'heart', 'crown']) await p.click('[data-badge="' + id + '"]');
  await p.click('[data-badge="gem"]'); assert.match(await p.locator('.err').innerText(), /That's 4 already/);
  await p.click('[data-badge="fire"]'); assert.strictEqual(await p.locator('.err').count(), 0);
  await p.fill('#f-st', 'New mix out Friday');
  for (let i = 0; i < 30; i++) { if (/New mix out Friday/.test(await p.frameLocator('#pv').locator('.status').innerText().catch(() => ''))) break; await p.waitForTimeout(100); }
  assert.strictEqual(await p.frameLocator('#pv').locator('.status').innerText(), 'New mix out Friday');
  await p.click('[data-tab="effect"]'); await p.click('[data-fx="ef"][data-v="confetti"]'); await p.waitForTimeout(900);
  assert.strictEqual(await p.frameLocator('#pv').locator('canvas').count(), 1, 'the effect plays in the preview');
  await p.click('[data-tab="sound"]'); const before = appleDirect; await p.fill('#songq', 'night'); await p.waitForSelector('#songres [data-song="102"]'); assert.strictEqual(appleDirect, before + 1, 'search went straight to Apple');
  appleDown = true; await p.fill('#songq', 'rainy'); await p.waitForSelector('#songres [data-song="103"]'); appleDown = false; await p.fill('#songq', 'night'); await p.waitForSelector('#songres [data-song="102"]');
  assert.match(await p.locator('#songres').innerText(), /Night Drive[\s\S]*Synth Band/); assert.strictEqual(await p.locator('#songres .ex').count(), 1);
  await p.click('#songres [data-play]'); await p.waitForTimeout(300); assert.ok((await p.evaluate(() => window.__plays)).includes('http://127.0.0.1:8799/clip.wav'), 'clip plays in the builder');
  await p.click('[data-song="102"]'); await p.waitForSelector('#songpick .song.chosen');
  assert.match(await p.locator('#songpick').innerText(), /Night Drive[\s\S]*Listen on Apple Music/);
  assert.match(await p.locator('.plusbar').innerText(), /Northern lights banner, Song clip/);
  await p.fill('#f-songlink', 'not a link'); await p.click('[data-act="songlink"]'); assert.match(await p.locator('.err').innerText(), /doesn't look right/);
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await p.click('#next');
  assert.match(await p.locator('#panel').innerText(), /Profile Plus · \$5, once for this page: Northern lights banner, Song clip/);
  await p.fill('#f-cname', 'Mia'); await p.fill('#f-cphone', '386 555 0123'); await p.click('#next'); await p.waitForSelector('.done');
  const reqs = (await (await fetch(BASE + '/api/requests', { headers: { authorization: 'Bearer ' + owner } })).json()).requests;
  assert.strictEqual(reqs.length, 1); assert.strictEqual(reqs[0].plus, true);
  assert.match(reqs[0].payload, /^~s~Mia_Chen~~ig:miachen~n0~~~~bn:aurora%7Cnf:neon%7Cne:glow%7Cbd:star,heart,crown%7Cst:New_mix_out_Friday%7Cef:confetti%7Cau:a\.102$/);
  // the dev side lists the style with the answers and says what Profile Plus covers
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/');
  await p.click('[data-view="requests"]:visible'); await p.waitForSelector('[data-open^="req:"]');
  assert.match(await p.locator('[data-open^="req:"]').first().innerText(), /\+ Plus/);
  await p.click('[data-open^="req:"]'); await p.waitForTimeout(400);
  const det = await p.locator('#detail').innerText();
  assert.match(det, /Profile Plus covers: Northern lights banner, Song clip/); assert.match(det, /Banner\s+Northern lights \(Plus\)/); assert.match(det, /Badges\s+Star, Heart, Crown/); assert.match(det, /Intro sound\s+Apple Music song 102 \(Plus\)/);

  assert.strictEqual(errs.length, 0, errs.join('\n'));
  console.log('flair ok: rules, 8 kinds, ' + F.BANNERS.length + ' banners, ' + F.FRAMES.length + ' frames, ' + (F.NAME_FONTS.length + F.NAME_FX.length) + ' name styles, 12 new looks, effects, Tap to open, song search, builder to a Plus request');
  await b.close(); apple.close();
})().catch(e => { console.error('FAIL', e.message, (e.stack.split('\n').find(l => l.includes('flair.test.js')) || '')); apple.close(); process.exit(1); });
