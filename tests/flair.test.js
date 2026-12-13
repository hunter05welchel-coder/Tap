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
  const fs = require('fs'), C = __dirname + '/../c/';
  const all = F.pack({ bn: 'aurora', fr: 'neon', nf: 'elegant', ne: 'glow', st: 'Back Monday', ef: 'confetti', au: 'a.102' });
  assert.deepStrictEqual(F.plusItems(all), ['Northern lights banner', 'Neon pulse frame', 'Song clip']);
  assert.strictEqual(F.free(all), 'nf:elegant|ne:glow|st:Back Monday|ef:confetti');
  assert.ok(!F.isPlus(F.free(all)) && !F.isPlus('bn:sunset|fr:ring|ef:confetti|au:s.s-tada|au:l.youtu.be/x|ly:left|ph:bw|bt:solid|lg:ask|cf:gallery|nf:modern|nw:b'));
  assert.deepStrictEqual(F.plusItems('ly:poster|ph:duo|bt:glass|bn:m-rain|cv:ask|fr:gold|sr:Hiring|cf:holo|ne:foil|np:pearl|ef:snow'), ['Poster layout', 'Duotone photo', 'Glass buttons', 'Rainy night moving banner', 'Own banner photo', 'Gold leaf frame', 'Status ring', 'Holographic card frame', 'Foil name', 'Pearl nameplate', 'Snowfall effect']);
  const bad = F.parse('bn:"><script>|fr:x|nf:Comic Sans|ne:blink|st:<b>' + 'x'.repeat(60) + '|ef:boom|au:l.javascript:alert(1)|ly:grid|ph:sepia|bt:3d|cv:../x|lg:abc|np:wood|cf:x|nw:9|sr:' + 'y'.repeat(40));
  assert.deepStrictEqual(['bn', 'fr', 'nf', 'ne', 'ef', 'au', 'ly', 'ph', 'bt', 'cv', 'lg', 'np', 'cf', 'nw'].map(k => bad[k]), Array(14).fill(''));
  assert.strictEqual(bad.st.length, F.MAX_STATUS); assert.strictEqual(bad.sr.length, F.MAX_RING);
  assert.strictEqual(F.parse('bn:C-FF0000-00ff00').bn, 'c-ff0000-00ff00'); assert.deepStrictEqual(F.colours(F.parse('bn:c-ff0000-00ff00')), ['#ff0000', '#00ff00']);
  // pages made before keep a look: retired values read as the nearest current one, badges just go
  assert.strictEqual(F.pack(F.parse('bn:hearts|fr:crown|nf:spooky|ne:rainbow|bd:fire,star|ef:bats|st:Hi')), 'bn:clouds|fr:gold|nf:oldprint|ne:foil|st:Hi|ef:mist');
  assert.strictEqual(F.banner('m-aurora').video, 'aurora'); assert.strictEqual(F.banner('m-sunset'), null); assert.strictEqual(F.parse('bn:m-sunset').bn, '');
  assert.ok(F.PACKS.length >= 12);
  F.PACKS.forEach(pk => { const st = F.packStyle(pk); assert.ok(st.length > 10 && st === F.pack(F.parse(st)), 'pack ' + pk[0] + ' has a value that is not an option: ' + st); });
  assert.ok(F.SOUNDS_READY, 'the Etchwell sounds are on');
  for (const x of F.SOUNDS) assert.ok(fs.statSync(C + 'snd/' + x[0] + '.mp3').size > 10000, x[0]);
  for (const id of F.MOVING) assert.ok(fs.statSync(C + 'vid/' + id + '.mp4').size > 20000, 'moving cover ' + id);
  for (const id of F.NAMEPLATES.map(n => n[0]).filter(n => !['holo', 'galaxy', 'neon'].includes(n)).concat(['gold', 'chrome', 'pearl', 'obsidian', 'frost'])) assert.ok(fs.statSync(C + 'np/' + id + '.webp').size > 8000, 'texture ' + id);
  for (const f of ['instrument', 'manrope', 'grotesk', 'unbounded', 'greatvibes', 'quicksand', 'fell', 'tiltneon']) assert.ok(fs.statSync(C + f + '.woff2').size > 10000, f);
  assert.ok(fs.statSync(C + 'img/sample-photo.webp').size > 20000);
  for (const gone of ['deco', 'bd', 'pacifico.woff2', 'creepster.woff2', 'pixel.woff2', 'monoton.woff2', 'fredoka.woff2']) assert.ok(!fs.existsSync(C + gone), gone + ' should be gone');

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
  const look = () => p.evaluate(() => {
    const c = document.querySelector('.card'), h = c && c.querySelector('h1'), cr = c && c.querySelector('.crest'), H = document.documentElement;
    return { bn: c && c.querySelector('.bn') ? c.querySelector('.bn').className : '', fr: cr ? [...cr.classList].filter(x => /^fr-/.test(x)).join() : '', h: h ? h.className + ' ' + [...h.querySelectorAll('.nm')].map(x => x.className).join(' ') : '',
      status: c && c.querySelector('.status') ? c.querySelector('.status').textContent : '', ring: c && c.querySelector('.ring textPath') ? c.querySelector('.ring textPath').textContent : '', cf: c ? [...c.querySelectorAll('.cfr')].map(x => x.className).join() : '',
      poster: !!(c && c.querySelector('.poster img')), ly: H.dataset.ly || '', ph: H.dataset.ph || '', bt: H.dataset.bt || '', wide: H.scrollWidth > innerWidth + 1, f: H.dataset.f };
  });
  // an owner, and a photo on the server, for the logo and own cover
  const owner = (await (await fetch(BASE + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Hunter"}' })).json()).key;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const photoId = (await (await fetch(BASE + '/api/photos', { method: 'POST', headers: { authorization: 'Bearer ' + owner, 'content-type': 'image/png' }, body: png })).json()).id;
  assert.match(photoId, /^[A-Z0-9]{12}$/);

  // ---- every kind of card except emergency carries a style
  const fx = enc('bn:aurora|fr:gold|sr:Booking now|cf:gilded|nf:oldprint|ne:shimmer|st:Open late tonight|ef:mist');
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
    assert.match(l.bn, /bn pic bn-aurora/, k + ' cover'); assert.strictEqual(l.fr, 'fr-gold', k + ' frame'); assert.strictEqual(l.ring, 'BOOKING NOW', k + ' ring'); assert.strictEqual(l.cf, 'cfr cfr-gilded', k + ' card frame');
    assert.match(l.h, /nf-oldprint/); assert.match(l.h, /ne-shimmer/, k + ' name');
    assert.strictEqual(l.status, 'Open late tonight', k + ' status'); assert.ok(!l.wide, k + ' wider than the screen');
  }
  // emergency cards never take a style, whatever is on the end
  await card('~m~Sam_Lee~~O%2B~~Peanuts~~~~~~~~~bn:aurora'); assert.strictEqual(await p.evaluate(() => document.documentElement.dataset.f), 'med'); assert.strictEqual(await p.locator('.bn').count(), 0);

  // ---- every option draws without errors
  const base = ['Jade Rivers', 'Tattoo artist', 'Ink and Iron', '555', 'j@x.co', '', '', '', '', '', '', '', '', '', ''].map(enc);
  const with_ = (theme, style, img) => { const a = base.slice(); a[10] = theme; if (img) a[12] = img; return a.join('~') + '~' + enc(style); };
  for (const x of F.BANNERS) { await card(with_('', 'bn:' + x[0])); assert.match((await look()).bn, x[2] ? new RegExp('bn pic bn-' + x[0]) : new RegExp('^bn bn-' + x[0] + '$'), x[0]); }
  for (const id of F.MOVING) {
    await card(with_('', 'bn:m-' + id)); const l = await look(); assert.match(l.bn, /bn-moving/, id);
    assert.strictEqual(await p.getAttribute('.bn video', 'src'), '/c/vid/' + id + '.mp4');
  }
  await p.waitForFunction(() => { const v = document.querySelector('.bn video'); return v && v.readyState >= 2; }, null, { timeout: 8000 });
  for (const x of F.FRAMES) { await card(with_('d0', 'fr:' + x[0])); assert.strictEqual((await look()).fr, 'fr-' + x[0]); }
  for (const x of F.CARD_FRAMES) { await card(with_('', 'cf:' + x[0])); assert.strictEqual((await look()).cf, 'cfr cfr-' + x[0]); }
  for (const x of F.NAME_FONTS) { await card(with_('m0', 'nf:' + x[0])); assert.match((await look()).h, new RegExp('nf-' + x[0])); assert.strictEqual(await p.evaluate(() => document.documentElement.dataset.nf), x[0]); }
  for (const x of F.NAME_FX) { await card(with_('b0', 'ne:' + x[0])); assert.match((await look()).h, new RegExp('ne-' + x[0])); }
  for (const x of F.NAMEPLATES) { await card(with_('', 'np:' + x[0] + '|ne:gradient')); const h = (await look()).h; assert.match(h, new RegExp('np np-' + x[0])); assert.match(h, /npt nm ne-gradient/, 'effects go on the words inside a plate'); }
  for (const x of F.LAYOUTS.slice(1)) { await card(with_('', 'ly:' + x[0])); assert.strictEqual((await look()).ly, x[0]); }
  for (const x of F.LOOKS) { await card(with_('', 'ph:' + x[0], 'sample-photo.webp')); assert.strictEqual((await look()).ph, x[0]); }
  assert.strictEqual(await p.locator('#ew-duo').count(), 0); await card(with_('', 'ph:duo', 'sample-photo.webp')); assert.strictEqual(await p.locator('#ew-duo feComponentTransfer').count(), 1);
  for (const x of F.BUTTONS) { await card(with_('', 'bt:' + x[0])); assert.strictEqual((await look()).bt, x[0]); }
  // the poster: their photo across the top with the name over it, the ring as a tag
  await card(with_('', 'ly:poster|sr:Open to work', 'sample-photo.webp')); await p.waitForTimeout(300);
  let l = await look(); assert.ok(l.poster); assert.strictEqual(await p.locator('.poster h1').count(), 1); assert.strictEqual(await p.locator('.poster .po-tag').innerText(), 'OPEN TO WORK');
  assert.ok(await p.evaluate(() => { const po = document.querySelector('.poster').getBoundingClientRect(), r = document.querySelector('.card .role').getBoundingClientRect(); return r.top > po.bottom && r.top - po.bottom < 60; }), 'text starts just under the poster');
  await card(with_('', 'ly:poster')); assert.strictEqual(await p.locator('.poster').count(), 0, 'no photo, no poster');
  // a logo and their own cover photo come from the server
  await card(with_('', 'lg:' + photoId + '|cv:' + photoId + '|bn:sunset')); await p.waitForTimeout(400);
  assert.strictEqual(await p.getAttribute('.lgo img', 'src'), '/p/' + photoId); assert.match((await look()).bn, /bn-own/); assert.strictEqual(await p.getAttribute('.bn-own img', 'src'), '/p/' + photoId);
  await card(with_('', 'lg:ask|cv:ask|bn:sunset')); assert.strictEqual(await p.locator('.lgo').count(), 0); assert.match((await look()).bn, /^bn bn-sunset$/, 'asked for but not added yet: their chosen cover shows');
  for (const t of ['k0', 'k4', 'h0', 'h4', 'n0', 'n4', 'a0', 'a4', 'g0', 'g4', 'y0', 'y4']) { await card(with_(t, 'bn:sunset|fr:ring|sr:Hiring|st:Hi')); const lk = await look(); assert.ok(!lk.wide, t); assert.strictEqual(lk.f, { k: 'cute', h: 'creepy', n: 'neon', a: 'arcade', g: 'galaxy', y: 'y2k' }[t[0]]); }
  // hostile text stays text
  await card(with_('', 'st:<img src=x onerror="window.__pwned=1">|sr:<b onclick=x>hi|bn:x" onload="window.__pwned=1'));
  assert.strictEqual(await p.locator('.status img').count(), 0); assert.match(await p.locator('.status').innerText(), /<img src=x/); assert.strictEqual(await p.locator('.ring b').count(), 0);
  assert.strictEqual(await p.evaluate(() => window.__pwned), undefined); assert.strictEqual(await p.locator('.bn').count(), 0);

  // ---- the opening effect: straight away with no sound, never with reduced motion, on request in the builder preview
  await card(with_('', 'ef:confetti'), false); await p.waitForTimeout(1200); assert.strictEqual(await p.locator('canvas').count(), 1, 'confetti canvas');
  assert.strictEqual(await p.locator('.gate').count(), 0);
  for (const x of F.EFFECTS.filter(e => !['confetti', 'celebrate', 'sheen'].includes(e[0]))) { await card(with_('', 'ef:' + x[0]), false); await p.waitForTimeout(1100); assert.strictEqual(await p.locator('canvas.fxc').count(), 1, x[0] + ' draws'); }
  await card(with_('', 'ef:sheen'), false); await p.waitForTimeout(900); assert.strictEqual(await p.locator('.card .sweep').count(), 1, 'light sweep');
  // an Etchwell sound: Tap to open plays the file from the site
  await card(with_('', 'ef:confetti|au:s.j-royal|fr:gold'), false); await p.waitForTimeout(700);
  assert.strictEqual(await p.locator('.gate').count(), 1); assert.strictEqual(await p.locator('.gate .gate-av.fr-gold').count(), 1, 'the frame shows on Tap to open too');
  await p.evaluate(() => { window.__plays = []; }); await p.click('.gate'); await p.waitForTimeout(900);
  assert.deepStrictEqual(await p.evaluate(() => window.__plays), [BASE + '/c/snd/j-royal.mp3']);
  assert.strictEqual(await p.locator('.ewp.on .ewp-t b').innerText(), 'Royal fanfare'); assert.strictEqual(await p.locator('.ewp-am').count(), 0);
  await card(with_('', 'ef:stars'), true); await p.waitForTimeout(900); assert.strictEqual(await p.locator('canvas').count(), 0, 'preview waits'); assert.ok(await p.evaluate(() => typeof window.__ewEffect === 'function'));
  await p.evaluate(() => window.__ewEffect('stars')); await p.waitForTimeout(500); assert.strictEqual(await p.locator('canvas').count(), 1);
  const still = await b.newContext({ viewport: { width: 360, height: 760 }, reducedMotion: 'reduce' }); const q = await still.newPage(); q.on('pageerror', e => errs.push(e.message));
  await q.goto(BASE + '/c/#' + with_('', 'ef:fireworks|bn:aurora')); await q.waitForTimeout(1300); assert.strictEqual(await q.locator('canvas').count(), 0, 'no effect with reduced motion');
  assert.strictEqual(await q.evaluate(() => getComputedStyle(document.querySelector('.bn')).animationName), 'none');
  await q.goto(BASE + '/c/#' + with_('', 'bn:m-aurora')); await q.waitForTimeout(500); assert.strictEqual(await q.locator('.bn video').count(), 0, 'no footage with reduced motion');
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

  // ---- the builder: packs, Plus, every tab, a real song, and a request marked Profile Plus
  await p.goto(BASE + '/build/?type=s'); await p.evaluate(() => localStorage.clear()); await p.goto(BASE + '/build/?type=s');
  await p.fill('#f-name', 'Mia Chen'); await p.fill('[data-lv="0"]', 'miachen'); await p.click('#next');
  assert.match(await p.locator('#panel').innerText(), /Style your page/);
  const pvHash = () => p.evaluate(() => decodeURIComponent(document.getElementById('pv').getAttribute('src').split('#')[1] || ''));
  const inPv = async (sel, test, what) => { for (let i = 0; i < 40; i++) { if (test(await p.frameLocator('#pv').locator(sel).count().catch(() => 0))) return; await p.waitForTimeout(100); } assert.fail(what + ' in the preview'); };
  await p.click('[data-pack="afterhours"]'); await p.waitForTimeout(300);
  assert.match(await pvHash(), /~n0~.*bn:m-rain\|fr:neon\|cf:neon\|nf:neon\|ne:flicker\|ef:fireworks\|au:s\.j-synthwave$/);
  assert.match(await p.locator('.plusbar').innerText(), /Profile Plus, free with every new tag[\s\S]*Rainy night moving banner, Neon pulse frame, Neon tube card frame, Neon flicker name, Fireworks effect, Synthwave jingle/);
  await p.click('[data-act="free"]'); await p.waitForTimeout(200); assert.strictEqual(await p.locator('.plusbar').count(), 0); assert.doesNotMatch(await pvHash(), /m-rain|fr:neon|fireworks|flicker|au:/);
  await p.click('[data-tab="banner"]'); assert.strictEqual(await p.locator('.sw .mv').count(), F.MOVING.length); await p.click('[data-fx="bn"][data-v="aurora"]'); assert.strictEqual(await p.locator('.plusbar').count(), 1);
  await p.click('[data-tab="layout"]'); await p.click('[data-fx="ly"][data-v="poster"]'); await inPv('.poster img', n => n === 1, 'a sample photo on the poster');
  await p.click('[data-fx="ph"][data-v="bw"]'); await p.click('[data-fx="bt"][data-v="pill"]'); await p.check('#f-lg'); await p.waitForTimeout(200);
  assert.match(await pvHash(), /ly:poster\|ph:bw\|bt:pill\|bn:aurora\|lg:ask/);
  await p.click('[data-tab="avatar"]'); assert.strictEqual(await p.locator('.fsw .mav.fr-gold').count(), 1, 'frame swatches drawn with the card code');
  await p.click('[data-ring="Taking orders"]'); await p.click('[data-fx="cf"][data-v="gallery"]');
  await p.click('[data-tab="name"]'); await p.click('[data-fx="nf"][data-v="gallery"]'); assert.strictEqual(await p.locator('[data-fx="nw"]').count(), 0, 'no weights for a one-weight face');
  await p.click('[data-fx="nf"][data-v="modern"]'); await p.click('[data-fx="nw"][data-v="b"]'); await p.click('[data-fx="np"][data-v="marble"]');
  await p.fill('#f-st', 'New mix out Friday');
  for (let i = 0; i < 30; i++) { if (/New mix out Friday/.test(await p.frameLocator('#pv').locator('.status').innerText().catch(() => ''))) break; await p.waitForTimeout(100); }
  assert.strictEqual(await p.frameLocator('#pv').locator('.status').innerText(), 'New mix out Friday');
  await inPv('h1.np-marble', n => n === 1, 'the marble nameplate');
  await p.click('[data-tab="layout"]'); await p.click('[data-fx="ly"][data-v=""]'); await inPv('.ring', n => n === 1, 'the status ring'); assert.strictEqual(await p.frameLocator('#pv').locator('.ring textPath').textContent(), 'TAKING ORDERS');
  await p.click('[data-fx="ly"][data-v="poster"]');
  await p.click('[data-tab="effect"]'); await p.click('[data-fx="ef"][data-v="confetti"]'); await p.waitForTimeout(900);
  assert.strictEqual(await p.frameLocator('#pv').locator('canvas').count(), 1, 'the effect plays in the preview');
  await p.click('[data-tab="sound"]'); const before = appleDirect; await p.fill('#songq', 'night'); await p.waitForSelector('#songres [data-song="102"]'); assert.strictEqual(appleDirect, before + 1, 'search went straight to Apple');
  appleDown = true; await p.fill('#songq', 'rainy'); await p.waitForSelector('#songres [data-song="103"]'); appleDown = false; await p.fill('#songq', 'night'); await p.waitForSelector('#songres [data-song="102"]');
  assert.match(await p.locator('#songres').innerText(), /Night Drive[\s\S]*Synth Band/); assert.strictEqual(await p.locator('#songres .ex').count(), 1);
  await p.click('#songres [data-play]'); await p.waitForTimeout(300); assert.ok((await p.evaluate(() => window.__plays)).includes('http://127.0.0.1:8799/clip.wav'), 'clip plays in the builder');
  await p.click('[data-song="102"]'); await p.waitForSelector('#songpick .song.chosen');
  assert.match(await p.locator('#songpick').innerText(), /Night Drive[\s\S]*Listen on Apple Music/);
  const plusNow = 'Poster layout, Northern lights banner, Status ring, Marble nameplate, Song clip';
  assert.match(await p.locator('.plusbar').innerText(), new RegExp(plusNow));
  await p.fill('#f-songlink', 'not a link'); await p.click('[data-act="songlink"]'); assert.match(await p.locator('.err').innerText(), /doesn't look right/);
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await p.click('#next');
  assert.match(await p.locator('#panel').innerText(), new RegExp('Profile Plus is included, free with every new tag: ' + plusNow));
  await p.fill('#f-cname', 'Mia'); await p.fill('#f-cphone', '386 555 0123'); await p.click('#next'); await p.waitForSelector('.done');
  const reqs = (await (await fetch(BASE + '/api/requests', { headers: { authorization: 'Bearer ' + owner } })).json()).requests;
  assert.strictEqual(reqs.length, 1); assert.strictEqual(reqs[0].plus, true);
  assert.strictEqual(reqs[0].payload, '~s~Mia_Chen~~ig:miachen~n0~~~~ly:poster%7Cph:bw%7Cbt:pill%7Cbn:aurora%7Clg:ask%7Csr:Taking_orders%7Ccf:gallery%7Cnf:modern%7Cnw:b%7Cnp:marble%7Cst:New_mix_out_Friday%7Cef:confetti%7Cau:a.102', 'the sample photo stays in the preview');
  // the dev side lists the style with the answers and says what Profile Plus covers
  await p.goto(BASE + '/dev/'); await p.evaluate(k => localStorage.setItem('ew.key', k), owner); await p.goto(BASE + '/dev/');
  await p.click('[data-view="requests"]:visible'); await p.waitForSelector('[data-open^="req:"]');
  assert.match(await p.locator('[data-open^="req:"]').first().innerText(), /\+ Plus/);
  await p.click('[data-open^="req:"]'); await p.waitForTimeout(400);
  const det = await p.locator('#detail').innerText();
  assert.match(det, new RegExp('Profile Plus covers: ' + plusNow)); assert.match(det, /Banner\s+Northern lights \(Plus\)/); assert.match(det, /Logo\s+Yes\. Ask them to send it\./);
  assert.match(det, /Status ring\s+Taking orders \(Plus\)/); assert.match(det, /Type\s+Modern, bold/); assert.match(det, /Intro sound\s+Apple Music song 102 \(Plus\)/);
  // once their card is made, the logo they send goes in from the dev side
  const made = (await (await fetch(BASE + '/api/cards', { method: 'POST', headers: { authorization: 'Bearer ' + owner, 'content-type': 'application/json' }, body: JSON.stringify({ type: 's', name: 'Mia Chen', payload: reqs[0].payload }) })).json()).card;
  await p.setViewportSize({ width: 1100, height: 820 }); await p.goto(BASE + '/dev/'); await p.click('[data-view="cards"]:visible'); await p.click('[data-open="card:' + made.code + '"]'); await p.waitForTimeout(300);
  assert.match(await p.locator('#detail .xbox').innerText(), /Logo\s+They asked for one/);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-extra="lg"]')]);
  await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  for (let i = 0; i < 40; i++) { if (await p.locator('#detail .xrow img').count()) break; await p.waitForTimeout(150); }
  const after = (await (await fetch(BASE + '/api/cards', { headers: { authorization: 'Bearer ' + owner } })).json()).cards.find(c => c.code === made.code);
  assert.match(after.payload, /%7Clg:[A-Z0-9]{12}%7C/, 'the logo went into the card'); assert.strictEqual(await p.locator('#detail .xrow img').count(), 1);

  assert.strictEqual(errs.length, 0, errs.join('\n'));
  console.log('flair ok: rules, 8 kinds, ' + F.BANNERS.length + ' covers + ' + F.MOVING.length + ' moving, ' + F.FRAMES.length + ' frames, ' + F.CARD_FRAMES.length + ' card frames, ' + F.NAME_FONTS.length + ' types, ' + F.NAMEPLATES.length + ' plates, ' + F.EFFECTS.length + ' effects, layouts, looks, buttons, logo, Tap to open, song search, builder to a Plus request, logo upload');
  await b.close(); apple.close();
})().catch(e => { console.error('FAIL', e.message, (e.stack.split('\n').find(l => l.includes('flair.test.js')) || '')); apple.close(); process.exit(1); });
