/* Etchwell profile styles: banners, avatar frames, name styles, badges, a status line, an effect when the
   card opens and an intro sound, plus one-tap packs that set them all. Shared by the card page (/c/), the
   card builder (/build/), the dev side (/dev/) and the server, so a style means the same thing everywhere.

   A card keeps its style in one short field, for example:
     bn:aurora|fr:neon|nf:script|ne:glow|bd:fire,star|st:Back Monday|ef:hearts|au:s.j-royal
   Unknown values are dropped when read, so nothing typed into this field can reach the page as code.
   Options marked plus belong to Profile Plus: one price for the whole page.
   Badge art: Twemoji by Twitter and contributors (CC-BY 4.0), github.com/jdecked/twemoji. Effects: canvas-confetti (ISC). */
(function (root) {
  'use strict';
  // The Etchwell sounds live in /c/snd/. Until those files are in, none of them is offered or played.
  var SOUNDS_READY = false;
  var MAX_BADGES = 4, MAX_STATUS = 40;
  var CUSTOM = /^c-([0-9a-f]{6})-([0-9a-f]{6})$/;

  // [id, name, plus, colour 1, colour 2]. The two colours also tint the frame and the name effects.
  var BANNERS = [
    ['sunset', 'Sunset', 0, '#ff5f6d', '#ffc371'], ['candy', 'Cotton candy', 0, '#f9a8d4', '#a5b4fc'], ['ocean', 'Ocean', 0, '#0ea5e9', '#1e3a8a'],
    ['forest', 'Forest', 0, '#134e4a', '#65a30d'], ['citrus', 'Citrus', 0, '#facc15', '#f97316'], ['mint', 'Mint', 0, '#a7f3d0', '#22d3ee'],
    ['dusk', 'Dusk', 0, '#312e81', '#db2777'], ['crimson', 'Crimson moon', 0, '#450a0a', '#dc2626'], ['blossom', 'Blossom', 0, '#fbcfe8', '#fde68a'],
    ['midnight', 'Midnight', 0, '#0f172a', '#6366f1'], ['lofi', 'Lofi', 0, '#c4b5fd', '#fda4af'], ['desert', 'Desert', 0, '#d6b38a', '#8c5a3c'],
    ['gold', 'Gold leaf', 0, '#7d5a1e', '#f3e2a2'], ['mono', 'Graphite', 0, '#18181b', '#71717a'],
    ['aurora', 'Aurora', 1, '#2dd4bf', '#a855f7'], ['stars', 'Starfield', 1, '#93c5fd', '#c4b5fd'], ['fog', 'Graveyard fog', 1, '#94a3b8', '#475569'],
    ['hearts', 'Floating hearts', 1, '#f472b6', '#fb7185'], ['synth', 'Synthwave', 1, '#ff4fa3', '#8b5cf6'], ['holo', 'Holographic', 1, '#a5f3fc', '#f0abfc'],
    ['lava', 'Lava lamp', 1, '#f97316', '#db2777'], ['rain', 'Midnight rain', 1, '#94a3b8', '#1e293b'], ['pixels', 'Pixel hills', 1, '#22c55e', '#0ea5e9'],
    ['embers', 'Embers', 1, '#f59e0b', '#b91c1c']
  ];
  // [id, name, plus]. Frames go around the photo or initials.
  var FRAMES = [
    ['ring', 'Ring', 0], ['double', 'Double ring', 0], ['dashed', 'Stitched', 0], ['glow', 'Soft glow', 0], ['square', 'Rounded square', 0],
    ['neon', 'Neon pulse', 1], ['rainbow', 'Rainbow spin', 1], ['orbit', 'Orbiting sparkles', 1], ['ears', 'Cat ears', 1], ['horns', 'Devil horns', 1],
    ['halo', 'Halo', 1], ['crown', 'Crown', 1], ['flowers', 'Flower crown', 1]
  ];
  // [id, name]. Fonts for the name, all free.
  var NAME_FONTS = [['script', 'Script'], ['bubbly', 'Bubbly'], ['spooky', 'Spooky'], ['pixel', 'Pixel'], ['neon', 'Neon sign'], ['elegant', 'Elegant'], ['tall', 'Tall'], ['heavy', 'Heavy'], ['mono', 'Typewriter']];
  // [id, name, plus]
  var NAME_FX = [['glow', 'Glow', 0], ['gradient', 'Gradient', 0], ['pop', 'Pop', 0], ['shimmer', 'Shimmer', 1], ['rainbow', 'Rainbow', 1], ['glitch', 'Glitch', 1], ['flicker', 'Neon flicker', 1], ['wave', 'Wave', 1]];
  // [id, name]. Each is /c/bd/<id>.svg.
  var BADGES = [
    ['fire', 'Fire'], ['star', 'Star'], ['heart', 'Heart'], ['crown', 'Crown'], ['gem', 'Gem'], ['sparkles', 'Sparkles'], ['hundred', '100'], ['cool', 'Cool'],
    ['game', 'Gamer'], ['note', 'Music'], ['headphones', 'Headphones'], ['guitar', 'Guitar'], ['art', 'Artist'], ['camera', 'Photographer'], ['laptop', 'Coder'], ['rocket', 'Rocket'],
    ['trophy', 'Trophy'], ['medal', 'Gold medal'], ['muscle', 'Strong'], ['basketball', 'Basketball'], ['soccer', 'Soccer'], ['football', 'Football'], ['skate', 'Skater'], ['bolt', 'Lightning'],
    ['skull', 'Skull'], ['ghost', 'Ghost'], ['bat', 'Bat'], ['pumpkin', 'Pumpkin'], ['spider', 'Spider'], ['snake', 'Snake'], ['crystal', 'Crystal ball'], ['blackheart', 'Black heart'],
    ['blossom', 'Blossom'], ['strawberry', 'Strawberry'], ['teddy', 'Teddy bear'], ['butterfly', 'Butterfly'], ['rainbow', 'Rainbow'], ['unicorn', 'Unicorn'], ['purpleheart', 'Purple heart'], ['rose', 'Rose'],
    ['cat', 'Cat'], ['dog', 'Dog'], ['dragon', 'Dragon'], ['alien', 'Alien'], ['robot', 'Robot'], ['planet', 'Planet'], ['moon', 'Moon'], ['earth', 'Earth'],
    ['pizza', 'Pizza'], ['coffee', 'Coffee'], ['cake', 'Cake'], ['gift', 'Gift'], ['money', 'Money'], ['dice', 'Dice'], ['mushroom', 'Mushroom'], ['cactus', 'Cactus'],
    ['wave', 'Wave'], ['clover', 'Lucky'], ['pride', 'Pride'], ['usa', 'USA']
  ];
  // [id, name, plus, emoji shown on the button]
  var EFFECTS = [
    ['confetti', 'Confetti', 0, '🎉'], ['hearts', 'Hearts', 0, '💕'], ['stars', 'Stars', 0, '⭐'],
    ['fireworks', 'Fireworks', 1, '🎆'], ['cannons', 'Confetti cannons', 1, '🎊'], ['gold', 'Gold shower', 1, '✨'], ['snow', 'Snowfall', 1, '❄️'],
    ['bats', 'Bats', 1, '🦇'], ['ghosts', 'Ghosts', 1, '👻'], ['petals', 'Petals', 1, '🌸'], ['balloons', 'Balloons', 1, '🎈'],
    ['money', 'Money rain', 1, '💸'], ['fire', 'Fire', 1, '🔥']
  ];
  // Etchwell's own sounds, made for Etchwell: [file id, name, group, plus]. Sound effects are free; jingles and songs are Plus.
  var SOUNDS = [
    ['j-royal', 'Royal fanfare', 'Jingles', 1], ['j-kawaii', 'Kawaii chime', 'Jingles', 1], ['j-creepy', 'Creepy music box', 'Jingles', 1], ['j-synthwave', 'Synthwave', 'Jingles', 1],
    ['j-chiptune', '8-bit level up', 'Jingles', 1], ['j-hiphop', 'Boom bap', 'Jingles', 1], ['j-lofi', 'Lofi keys', 'Jingles', 1], ['j-acoustic', 'Sunny strum', 'Jingles', 1],
    ['j-space', 'Cosmic glow', 'Jingles', 1], ['j-edm', 'Festival drop', 'Jingles', 1], ['j-country', 'Banjo twang', 'Jingles', 1], ['j-jazz', 'Smooth sax', 'Jingles', 1],
    ['s-tada', 'Ta-da', 'Sound effects', 0], ['s-drumroll', 'Drumroll', 'Sound effects', 0], ['s-sparkle', 'Fairy sparkle', 'Sound effects', 0],
    ['s-trumpets', 'Trumpet call', 'Sound effects', 0], ['s-levelup', 'Coin power-up', 'Sound effects', 0], ['s-spooky', 'Spooky sting', 'Sound effects', 0],
    ['m-pop', 'Feel-good pop', 'Songs', 1], ['m-lofi', 'Lofi chill', 'Songs', 1], ['m-trap', 'Hype trap', 'Songs', 1],
    ['m-acoustic', 'Acoustic sunshine', 'Songs', 1], ['m-epic', 'Epic cinematic', 'Songs', 1], ['m-dreamy', 'Dreamy indie', 'Songs', 1]
  ];
  // One tap sets a whole look. [id, name, theme, style]
  var PACKS = [
    ['cute', 'Cutesy', 'k0', { bn: 'hearts', fr: 'ears', nf: 'bubbly', ne: 'gradient', bd: ['strawberry', 'teddy', 'sparkles'], ef: 'hearts', au: 's.j-kawaii' }],
    ['creepy', 'Creepy', 'h0', { bn: 'fog', fr: 'horns', nf: 'spooky', ne: 'flicker', bd: ['skull', 'bat', 'spider'], ef: 'bats', au: 's.j-creepy' }],
    ['neon', 'Neon nights', 'n0', { bn: 'synth', fr: 'neon', nf: 'neon', ne: 'glow', bd: ['bolt', 'headphones', 'game'], ef: 'fireworks', au: 's.j-synthwave' }],
    ['arcade', 'Arcade', 'a0', { bn: 'pixels', fr: 'square', nf: 'pixel', ne: 'pop', bd: ['game', 'trophy', 'star'], ef: 'stars', au: 's.j-chiptune' }],
    ['galaxy', 'Galaxy', 'g0', { bn: 'stars', fr: 'orbit', nf: '', ne: 'shimmer', bd: ['planet', 'rocket', 'alien'], ef: 'stars', au: 's.j-space' }],
    ['y2k', 'Y2K', 'y0', { bn: 'holo', fr: 'rainbow', nf: 'heavy', ne: 'rainbow', bd: ['butterfly', 'sparkles', 'gem'], ef: 'confetti', au: 's.j-edm' }],
    ['cozy', 'Cozy', 'c0', { bn: 'lofi', fr: 'flowers', nf: 'elegant', ne: '', bd: ['coffee', 'blossom', 'cat'], ef: 'petals', au: 's.j-lofi' }],
    ['royal', 'Royal', '0', { bn: 'gold', fr: 'crown', nf: 'elegant', ne: 'shimmer', bd: ['crown', 'gem'], ef: 'gold', au: 's.j-royal' }],
    ['hype', 'Hype', 'd3', { bn: 'embers', fr: 'glow', nf: 'heavy', ne: 'glitch', bd: ['fire', 'hundred', 'money'], ef: 'cannons', au: 's.j-hiphop' }],
    ['winter', 'Winter', 'g4', { bn: 'midnight', fr: 'halo', nf: 'elegant', ne: 'glow', bd: ['sparkles', 'moon'], ef: 'snow', au: '' }]
  ];
  var KEYS = ['bn', 'fr', 'nf', 'ne', 'bd', 'st', 'ef', 'au'];

  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i]; return null; }
  function webLink(v) { var s = String(v || '').trim(); if (!s || /\s/.test(s) || s.length > 400) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s; return /^https?:\/\/[^\/?#]+\.[a-z]{2,}([\/?#:]|$)/i.test(s) ? s : ''; }
  // "s.j-royal" an Etchwell sound, "a.1440818839" a song preview from Apple Music, "l.youtu.be/..." their own song link
  function cleanAudio(v) {
    var m = /^([sal])\.(.+)$/.exec(String(v || ''));
    if (!m) return '';
    if (m[1] === 's') return find(SOUNDS, m[2]) ? v : '';
    if (m[1] === 'a') return /^\d{1,12}$/.test(m[2]) ? v : '';
    return webLink(m[2]) ? v : '';
  }
  function blank() { return { bn: '', fr: '', nf: '', ne: '', bd: [], st: '', ef: '', au: '' }; }
  function parse(fx) {
    var o = blank();
    String(fx || '').split('|').forEach(function (part) {
      var i = part.indexOf(':'); if (i < 1) return;
      var k = part.slice(0, i), v = part.slice(i + 1).trim();
      if (k === 'bn') { v = v.toLowerCase(); if (find(BANNERS, v) || CUSTOM.test(v)) o.bn = v; }
      else if (k === 'fr') { if (find(FRAMES, v)) o.fr = v; }
      else if (k === 'nf') { if (find(NAME_FONTS, v)) o.nf = v; }
      else if (k === 'ne') { if (find(NAME_FX, v)) o.ne = v; }
      else if (k === 'bd') o.bd = v.split(',').filter(function (b, j, a) { return find(BADGES, b) && a.indexOf(b) === j; }).slice(0, MAX_BADGES);
      else if (k === 'st') o.st = v.replace(/[|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_STATUS);
      else if (k === 'ef') { if (find(EFFECTS, v)) o.ef = v; }
      else if (k === 'au') o.au = cleanAudio(v);
    });
    return o;
  }
  function pack(o) {
    o = o || {};
    var out = [];
    KEYS.forEach(function (k) {
      var v = k === 'bd' ? (o.bd || []).join(',') : o[k];
      v = String(v == null ? '' : v).replace(/\|/g, ' ').trim();
      if (v) out.push(k + ':' + v);
    });
    return out.join('|');
  }
  function set(fx, key, value) { var o = parse(fx); o[key] = value; return pack(parse(pack(o))); }
  // What a sound choice is: { kind, id, name, plus }
  function audioInfo(au) {
    var m = /^([sal])\.(.+)$/.exec(cleanAudio(au)); if (!m) return null;
    if (m[1] === 's') { var s = find(SOUNDS, m[2]); return { kind: 's', id: m[2], name: s[1], group: s[2], plus: !!s[3] }; }
    if (m[1] === 'a') return { kind: 'a', id: m[2], name: 'Song clip from Apple Music', plus: true };
    return { kind: 'l', id: m[2], url: webLink(m[2]), name: 'Their song link', plus: false };
  }
  // The two colours the frame, name effects and Tap to open screen use, from the banner.
  function colours(o) {
    var c = CUSTOM.exec(o.bn || '');
    if (c) return ['#' + c[1], '#' + c[2]];
    var b = find(BANNERS, o.bn);
    return b ? [b[3], b[4]] : null;
  }
  function plusItems(fx) {
    var o = typeof fx === 'string' || !fx ? parse(fx) : fx, out = [], x;
    if ((x = find(BANNERS, o.bn)) && x[2]) out.push(x[1] + ' banner');
    if ((x = find(FRAMES, o.fr)) && x[2]) out.push(x[1] + ' frame');
    if ((x = find(NAME_FX, o.ne)) && x[2]) out.push(x[1] + ' name');
    if ((x = find(EFFECTS, o.ef)) && x[2]) out.push(x[1] + ' effect');
    if ((x = audioInfo(o.au)) && x.plus) out.push(x.kind === 'a' ? 'Song clip' : x.name + (x.group === 'Songs' ? ' song' : ' jingle'));
    return out;
  }
  function isPlus(fx) { return plusItems(fx).length > 0; }
  // Everything chosen, as [label, value] pairs, for the dev side and Tagsmith.
  function describe(fx) {
    var o = parse(fx), out = [], x, tag = function (name, plus) { return name + (plus ? ' (Plus)' : ''); };
    if (o.bn) { var c = CUSTOM.exec(o.bn); x = find(BANNERS, o.bn); out.push(['Banner', c ? 'Own colours #' + c[1] + ' and #' + c[2] : tag(x[1], x[2])]); }
    if ((x = find(FRAMES, o.fr))) out.push(['Frame', tag(x[1], x[2])]);
    if ((x = find(NAME_FONTS, o.nf))) out.push(['Name font', x[1]]);
    if ((x = find(NAME_FX, o.ne))) out.push(['Name effect', tag(x[1], x[2])]);
    if (o.bd.length) out.push(['Badges', o.bd.map(function (b) { return find(BADGES, b)[1]; }).join(', ')]);
    if (o.st) out.push(['Status', o.st]);
    if ((x = find(EFFECTS, o.ef))) out.push(['Opening effect', tag(x[1], x[2])]);
    if ((x = audioInfo(o.au))) out.push(['Intro sound', x.kind === 'a' ? tag('Apple Music song ' + x.id, true) : x.kind === 'l' ? 'Song link: ' + x.id : tag(x.name, x.plus)]);
    return out;
  }
  // A pack's style, leaving out sounds that are not on the site yet.
  function packStyle(p) {
    var s = JSON.parse(JSON.stringify(p[3]));
    if (s.au && !playable(s.au)) s.au = '';
    return pack(s);
  }
  function playable(au) { var a = audioInfo(au); return !!a && (a.kind === 'a' || (a.kind === 's' && SOUNDS_READY)); }
  // The same style with every Plus option taken out.
  function free(fx) {
    var o = parse(fx), x;
    if ((x = find(BANNERS, o.bn)) && x[2]) o.bn = '';
    if ((x = find(FRAMES, o.fr)) && x[2]) o.fr = '';
    if ((x = find(NAME_FX, o.ne)) && x[2]) o.ne = '';
    if ((x = find(EFFECTS, o.ef)) && x[2]) o.ef = '';
    if ((x = audioInfo(o.au)) && x.plus) o.au = '';
    return pack(o);
  }
  var F = {
    SOUNDS_READY: SOUNDS_READY, MAX_BADGES: MAX_BADGES, MAX_STATUS: MAX_STATUS,
    BANNERS: BANNERS, FRAMES: FRAMES, NAME_FONTS: NAME_FONTS, NAME_FX: NAME_FX, BADGES: BADGES, EFFECTS: EFFECTS, SOUNDS: SOUNDS, PACKS: PACKS,
    find: find, parse: parse, pack: pack, set: set, colours: colours, audioInfo: audioInfo, playable: playable,
    plusItems: plusItems, isPlus: isPlus, describe: describe, packStyle: packStyle, free: free, webLink: webLink
  };
  root.EtchwellFlair = F;
  if (typeof document === 'undefined') return;   // the server only needs the lists and the rules above

  // ---------------------------------------------------------------- on a page
  var BASE = '/c/';
  var DECO = {   // drawn in a 100 x 100 box over the photo; the circle is the whole box
    ears: '<path d="M10 34 21 -14 46 7z" fill="var(--fx1)" stroke="rgba(0,0,0,.28)" stroke-width="2.5" stroke-linejoin="round"/><path d="M19 24 23 1 37 10z" fill="#ffc2d8"/><path d="M90 34 79 -14 54 7z" fill="var(--fx1)" stroke="rgba(0,0,0,.28)" stroke-width="2.5" stroke-linejoin="round"/><path d="M81 24 77 1 63 10z" fill="#ffc2d8"/>',
    horns: '<path d="M27 12C14 4 9-9 15-24c3 12 10 20 23 26z" fill="#c1121f" stroke="#3b0306" stroke-width="2.5" stroke-linejoin="round"/><path d="M19-13c1 8 5 13 11 17" stroke="rgba(255,255,255,.45)" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M73 12c13-8 18-21 12-36-3 12-10 20-23 26z" fill="#c1121f" stroke="#3b0306" stroke-width="2.5" stroke-linejoin="round"/><path d="M81-13c-1 8-5 13-11 17" stroke="rgba(255,255,255,.45)" stroke-width="2" fill="none" stroke-linecap="round"/>',
    halo: '<ellipse class="halo" cx="50" cy="-12" rx="31" ry="8" fill="none" stroke="#ffe08a" stroke-width="5"/>',
    crown: '<path d="M20 9 25-21 39-6 50-29 61-6 75-21 80 9z" fill="url(#ewgold)" stroke="#7a5310" stroke-width="2.5" stroke-linejoin="round"/><circle cx="25" cy="-21" r="4" fill="#ff4d6d" stroke="#7a5310" stroke-width="1.5"/><circle cx="50" cy="-29" r="4.5" fill="#4dd2ff" stroke="#7a5310" stroke-width="1.5"/><circle cx="75" cy="-21" r="4" fill="#ff4d6d" stroke="#7a5310" stroke-width="1.5"/><path d="M24 2h52" stroke="#7a5310" stroke-width="2"/><defs><linearGradient id="ewgold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".5" stop-color="#f2c14e"/><stop offset="1" stop-color="#b9821c"/></linearGradient></defs>',
    flowers: (function () {
      var spots = [[14, 22, '#ff8fb8'], [29, 8, '#fff4f8'], [50, 2, '#ffd166'], [71, 8, '#fff4f8'], [86, 22, '#ff8fb8']], s = '';
      spots.forEach(function (p, i) {
        s += '<ellipse cx="' + (p[0] + (i % 2 ? -8 : 8)) + '" cy="' + (p[1] + 5) + '" rx="6" ry="3" fill="#5fae57" transform="rotate(' + (i % 2 ? 30 : -30) + ' ' + p[0] + ' ' + p[1] + ')"/>';
        for (var k = 0; k < 5; k++) { var a = k * 72 * Math.PI / 180; s += '<circle cx="' + (p[0] + Math.cos(a) * 5.5).toFixed(1) + '" cy="' + (p[1] + Math.sin(a) * 5.5).toFixed(1) + '" r="4.6" fill="' + p[2] + '" stroke="rgba(0,0,0,.15)" stroke-width="1"/>'; }
        s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.2" fill="' + (p[2] === '#ffd166' ? '#ff8a3d' : '#ffd166') + '"/>';
      });
      return s;
    })()
  };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function frameEl(o, target) {
    target.classList.add('av', 'fr-' + o.fr);
    if (DECO[o.fr]) {
      var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('class', 'deco deco-' + o.fr); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('overflow', 'visible');
      s.innerHTML = DECO[o.fr];
      target.appendChild(s);
    }
  }
  function nameEl(o, h) {
    if (o.nf) h.classList.add('nm', 'nf-' + o.nf);
    if (!o.ne) return;
    h.classList.add('nm', 'ne-' + o.ne);
    h.setAttribute('data-text', h.textContent);
    if (o.ne === 'wave') {
      var t = h.textContent, i = 0; h.textContent = '';
      Array.from(t).forEach(function (ch) { if (/\s/.test(ch)) h.appendChild(document.createTextNode(ch)); else { var sp = el('span', null, ch); sp.style.setProperty('--i', i++); sp.setAttribute('aria-hidden', 'true'); h.appendChild(sp); } });
      h.setAttribute('aria-label', t);
    }
  }
  function badgeImg(id) { var b = find(BADGES, id), im = document.createElement('img'); im.src = BASE + 'bd/' + id + '.svg'; im.alt = b ? b[1] : ''; im.title = b ? b[1] : ''; im.width = 22; im.height = 22; im.decoding = 'async'; return im; }
  // Puts the style on a card the page has drawn: the .card box, with its .crest and h1 already in place.
  function decorate(card, fx) {
    var o = parse(fx), c = colours(o);
    if (c) { card.style.setProperty('--fx1', c[0]); card.style.setProperty('--fx2', c[1]); }
    if (o.bn) {
      var b = find(BANNERS, o.bn), bn = el('div', 'bn' + (b && b[2] ? ' bn-' + o.bn : ''));
      bn.style.setProperty('--b1', c[0]); bn.style.setProperty('--b2', c[1]); bn.setAttribute('aria-hidden', 'true');
      card.insertBefore(bn, card.firstChild); card.classList.add('has-bn');
    }
    var crest = card.querySelector('.crest');
    if (o.fr && crest) { frameEl(o, crest); card.classList.add('has-fr'); }
    var h = card.querySelector('h1');
    if (h) nameEl(o, h);
    var after = h;
    if (h && o.bd.length) { var row = el('div', 'badges'); o.bd.forEach(function (id) { var s = el('span', 'bdg'); s.appendChild(badgeImg(id)); row.appendChild(s); }); h.parentNode.insertBefore(row, h.nextSibling); after = row; }
    if (h && o.st) { var st = el('div', 'status'); st.appendChild(el('span', null, o.st)); after.parentNode.insertBefore(st, after.nextSibling); }
    return o;
  }

  // ---------------------------------------------------------------- effects, with canvas-confetti
  var cfLoad = null;
  function withConfetti(fn) {
    if (root.confetti) return fn(root.confetti);
    if (!cfLoad) cfLoad = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = BASE + 'confetti.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    cfLoad.then(function () { if (root.confetti) fn(root.confetti); }, function () { });
  }
  function rnd(a, b) { return Math.random() * (b - a) + a; }
  function stream(ms, every, fn) { var end = Date.now() + ms; (function tick() { fn(); if (Date.now() < end) setTimeout(tick, every); })(); }
  var HEART = 'M5 9C5 9 0 6 0 3 0 1 1.5 0 3 0 4 0 5 1 5 2 5 1 6 0 7 0 8.5 0 10 1 10 3 10 6 5 9 5 9z';
  var RUN = {
    confetti: function (cf, B) {
      var n = 220, fire = function (r, o) { cf(Object.assign({}, B, { origin: { y: 0.72 } }, o, { particleCount: Math.floor(n * r) })); };
      fire(0.25, { spread: 26, startVelocity: 55 }); fire(0.2, { spread: 60 }); fire(0.35, { spread: 100, decay: 0.91, scalar: 0.8 }); fire(0.1, { spread: 120, startVelocity: 25, decay: 0.92, scalar: 1.2 }); fire(0.1, { spread: 120, startVelocity: 45 });
    },
    hearts: function (cf, B) {
      var o = Object.assign({}, B, { shapes: [cf.shapeFromPath({ path: HEART, matrix: [1, 0, 0, 1, -5, -5] })], colors: ['#ff4d8d', '#ff8fb8', '#ffc2d6', '#e11d48'], scalar: 2.2, spread: 65, startVelocity: 42, ticks: 160, flat: true });
      cf(Object.assign({}, o, { particleCount: 22, angle: 60, origin: { x: 0, y: 0.85 } })); cf(Object.assign({}, o, { particleCount: 22, angle: 120, origin: { x: 1, y: 0.85 } }));
      setTimeout(function () { cf(Object.assign({}, o, { particleCount: 28, spread: 110, origin: { y: 0.72 } })); }, 260);
    },
    stars: function (cf, B) {
      var o = Object.assign({}, B, { spread: 360, ticks: 70, gravity: 0, decay: 0.94, startVelocity: 30, colors: ['#ffe400', '#ffbd00', '#e89400', '#ffca6c', '#fdffb8'], origin: { y: 0.45 } });
      [0, 120, 240].forEach(function (t) { setTimeout(function () { cf(Object.assign({}, o, { particleCount: 40, scalar: 1.25, shapes: ['star'] })); cf(Object.assign({}, o, { particleCount: 12, scalar: 0.75, shapes: ['circle'] })); }, t); });
    },
    fireworks: function (cf, B) {
      var o = Object.assign({}, B, { startVelocity: 30, spread: 360, ticks: 70 }), ms = 3200, end = Date.now() + ms;
      stream(ms, 260, function () { var n = 55 * (end - Date.now()) / ms + 10; cf(Object.assign({}, o, { particleCount: n, origin: { x: rnd(0.1, 0.35), y: rnd(0.05, 0.45) } })); cf(Object.assign({}, o, { particleCount: n, origin: { x: rnd(0.65, 0.9), y: rnd(0.05, 0.45) } })); });
    },
    cannons: function (cf, B, c) {
      var colors = (c || ['#c9a24a', '#f3e2a2']).concat(['#ffffff']), end = Date.now() + 2200;
      (function frame() { cf(Object.assign({}, B, { particleCount: 3, angle: 60, spread: 55, origin: { x: 0, y: 0.85 }, colors: colors })); cf(Object.assign({}, B, { particleCount: 3, angle: 120, spread: 55, origin: { x: 1, y: 0.85 }, colors: colors })); if (Date.now() < end) requestAnimationFrame(frame); })();
    },
    gold: function (cf, B) {
      var colors = ['#7d5a1e', '#c9a24a', '#f3e2a2', '#fff6d0', '#e6b84a'];
      cf(Object.assign({}, B, { particleCount: 90, spread: 100, startVelocity: 45, origin: { y: 0.7 }, colors: colors, shapes: ['circle', 'square', 'star'], scalar: 1.1 }));
      stream(1800, 40, function () { cf(Object.assign({}, B, { particleCount: 2, startVelocity: 0, ticks: 260, gravity: 0.7, origin: { x: Math.random(), y: -0.05 }, colors: colors, shapes: ['circle', 'star'], scalar: rnd(0.7, 1.2) })); });
    },
    snow: function (cf, B) {
      var flake = cf.shapeFromText({ text: '❄️', scalar: 1.6 });
      stream(5500, 30, function () { var big = Math.random() < 0.15; cf(Object.assign({}, B, { particleCount: 1, startVelocity: 0, ticks: 420, origin: { x: Math.random(), y: rnd(-0.15, 0.1) }, colors: ['#ffffff'], shapes: big ? [flake] : ['circle'], gravity: rnd(0.35, 0.55), scalar: big ? 1.6 : rnd(0.4, 1), drift: rnd(-0.4, 0.4), flat: big })); });
    },
    bats: function (cf, B) {
      var bat = cf.shapeFromText({ text: '🦇', scalar: 2.6 }), o = Object.assign({}, B, { shapes: [bat], scalar: 2.6, flat: true, ticks: 200, gravity: 0.55 });
      cf(Object.assign({}, o, { particleCount: 14, angle: 90, spread: 80, startVelocity: 48, origin: { x: 0.5, y: 1 } }));
      setTimeout(function () { cf(Object.assign({}, o, { particleCount: 9, angle: 70, spread: 50, startVelocity: 52, origin: { x: 0.1, y: 1 } })); cf(Object.assign({}, o, { particleCount: 9, angle: 110, spread: 50, startVelocity: 52, origin: { x: 0.9, y: 1 } })); }, 300);
    },
    ghosts: function (cf, B) { floatUp(cf, B, '👻', 3200, 220, 2.6); },
    balloons: function (cf, B) { floatUp(cf, B, '🎈', 3000, 160, 2.8); },
    petals: function (cf, B) { fallDown(cf, B, '🌸', 4200, 90, 1.8); },
    money: function (cf, B) { fallDown(cf, B, '💸', 3200, 80, 2.2); },
    fire: function (cf, B) {
      var f = cf.shapeFromText({ text: '🔥', scalar: 2.4 });
      stream(1600, 60, function () { cf(Object.assign({}, B, { particleCount: 2, angle: 90, spread: 70, startVelocity: rnd(35, 55), shapes: [f], scalar: 2.4, flat: true, ticks: 120, gravity: 0.9, origin: { x: rnd(0.2, 0.8), y: 1.05 } })); });
    }
  };
  function floatUp(cf, B, ch, ms, every, sc) {
    var s = cf.shapeFromText({ text: ch, scalar: sc });
    stream(ms, every, function () { cf(Object.assign({}, B, { particleCount: 1, startVelocity: rnd(2, 6), angle: 90, spread: 30, ticks: 380, gravity: -0.35, decay: 0.99, drift: rnd(-0.5, 0.5), shapes: [s], scalar: sc, flat: true, origin: { x: rnd(0.05, 0.95), y: 1.08 } })); });
  }
  function fallDown(cf, B, ch, ms, every, sc) {
    var s = cf.shapeFromText({ text: ch, scalar: sc });
    stream(ms, every, function () { cf(Object.assign({}, B, { particleCount: 1, startVelocity: 0, ticks: 380, gravity: rnd(0.4, 0.7), drift: rnd(-0.6, 0.6), shapes: [s], scalar: sc * rnd(0.8, 1.15), flat: true, origin: { x: Math.random(), y: -0.1 } })); });
  }
  var still = function () { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); };
  function effect(id, c) {
    if (!RUN[id] || still()) return;
    withConfetti(function (cf) { try { RUN[id](cf, { zIndex: 60, disableForReducedMotion: true }, c); } catch (e) { } });
  }

  // ---------------------------------------------------------------- songs from Apple Music
  // Asked straight from the visitor's phone, the way Apple's search is meant to be used on a web page (each phone
  // has its own allowance), with etchwelltap.com's own copy of the search as the fallback.
  var APPLE = 'https://itunes.apple.com', jsonpN = 0;
  function jsonp(url, ms) {
    return new Promise(function (ok, no) {
      var name = '__ewSongs' + (++jsonpN), s = document.createElement('script'), done = false;
      var t = setTimeout(function () { finish(); no(new Error('timeout')); }, ms || 5000);
      function finish() { done = true; clearTimeout(t); root[name] = function () { }; s.remove(); }
      root[name] = function (j) { if (done) return; finish(); ok(j); };
      s.onerror = function () { if (!done) { finish(); no(new Error('failed')); } };
      s.src = url + '&callback=' + name;
      document.head.appendChild(s);
    });
  }
  function songsFrom(j) {
    return ((j && j.results) || []).filter(function (x) { return x && x.kind === 'song' && /^https?:\/\//.test(x.previewUrl || ''); }).map(function (x) {
      return { id: String(x.trackId), title: String(x.trackName || ''), artist: String(x.artistName || ''), art: String(x.artworkUrl100 || '').replace('100x100bb', '200x200bb'), preview: x.previewUrl, link: /^https:\/\//.test(x.trackViewUrl || '') ? x.trackViewUrl : '', explicit: x.trackExplicitness === 'explicit' };
    });
  }
  function searchSongs(q) {
    q = String(q || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (q.length < 2) return Promise.resolve([]);
    return jsonp(APPLE + '/search?media=music&entity=song&limit=15&country=US&term=' + encodeURIComponent(q)).then(songsFrom).catch(function () {
      return fetch('/api/songs?q=' + encodeURIComponent(q)).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Song search is busy right now. Try again in a minute.'); return j.songs || []; }); });
    });
  }
  function songInfo(id) {
    if (!/^\d{1,12}$/.test(String(id))) return Promise.resolve(null);
    var server = function () { return fetch('/api/song/' + id).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return j && j.song && /^https?:\/\//.test(j.song.preview) ? j.song : null; }).catch(function () { return null; }); };
    return jsonp(APPLE + '/lookup?entity=song&country=US&id=' + id).then(function (j) { return songsFrom(j)[0] || server(); }, server);
  }

  // ---------------------------------------------------------------- the intro sound and the Tap to open screen
  function player(a, audio, song) {
    var p = el('div', 'ewp'); p.setAttribute('role', 'region'); p.setAttribute('aria-label', 'Intro sound');
    if (song && song.art) { var im = document.createElement('img'); im.className = 'ewp-art'; im.alt = ''; im.src = song.art; p.appendChild(im); }
    else p.appendChild(el('span', 'ewp-ic', '♪'));
    var t = el('span', 'ewp-t'); t.appendChild(el('b', null, song ? song.title : a.name)); t.appendChild(el('small', null, song ? song.artist : 'Etchwell sound'));
    if (song && /^https:\/\//.test(song.link || '')) { var am = el('a', 'ewp-am', 'Listen on Apple Music'); am.href = song.link; am.target = '_blank'; am.rel = 'noopener'; t.appendChild(am); }
    p.appendChild(t);
    var btn = el('button', 'ewp-b'); btn.type = 'button';
    var paint = function () { var on = !audio.paused && !audio.ended; btn.textContent = on ? '❚❚' : '▶'; btn.setAttribute('aria-label', on ? 'Pause' : 'Play'); };
    btn.onclick = function () { if (audio.paused || audio.ended) { if (audio.ended) audio.currentTime = 0; audio.play().catch(function () { }); } else audio.pause(); };
    ['play', 'pause', 'ended'].forEach(function (ev) { audio.addEventListener(ev, paint); });
    p.appendChild(btn); paint();
    document.body.appendChild(p);
    requestAnimationFrame(function () { p.classList.add('on'); });
    return p;
  }
  // Starts the card's moment: the effect straight away, or, when it has a sound, a Tap to open screen first,
  // because phones only play sound after a tap. opts: { card, rest, o, name, img, pv }
  var playing = null;
  function start(opts) {
    var o = opts.o || blank(), c = colours(o), a = audioInfo(o.au);
    var old = document.querySelectorAll('.gate, .ewp'); for (var i = 0; i < old.length; i++) old[i].remove();
    document.documentElement.classList.remove('gated');
    if (playing) { playing.pause(); playing = null; }   // a card drawn again stops the sound of the one before
    if (a && a.kind === 'l' && opts.rest) {   // their own song link can't play by itself, so it is the first button on the page
      var sl = el('a', 'ghost songlink'); sl.href = a.url; sl.rel = 'noopener'; sl.target = '_blank';
      sl.appendChild(el('i', null, '▶')); sl.appendChild(document.createTextNode(' Play ' + (opts.first ? opts.first + '’s' : 'my') + ' song'));
      try { sl.appendChild(el('span', null, new URL(a.url).hostname.replace(/^www\./, ''))); } catch (e) { }
      opts.rest.insertBefore(sl, opts.rest.firstChild);
    }
    if (opts.pv) { root.__ewEffect = function (id) { effect(id || o.ef, c); }; return; }
    var sound = a && playable(o.au);
    if (!sound) { if (o.ef) setTimeout(function () { effect(o.ef, c); }, 650); return; }
    var audio = playing = new Audio(); audio.preload = 'auto';
    var song = null, ready = a.kind === 's';
    if (a.kind === 's') audio.src = BASE + 'snd/' + a.id + '.mp3';
    else songInfo(a.id).then(function (s) { song = s; if (s) { audio.src = s.preview; ready = true; if (want) go(); } });
    var want = false, opened = false;
    function go() { want = false; audio.play().catch(function () { }); player(a, audio, song); }
    var g = el('div', 'gate'); g.setAttribute('role', 'button'); g.tabIndex = 0; g.setAttribute('aria-label', 'Tap to open ' + (opts.name || 'this card'));
    if (c) { g.style.setProperty('--fx1', c[0]); g.style.setProperty('--fx2', c[1]); }
    var inner = el('div', 'gate-in'), av = el('div', 'gate-av');
    if (opts.img) { var im = document.createElement('img'); im.alt = ''; im.src = opts.img; im.onerror = function () { im.remove(); }; av.appendChild(im); }
    av.appendChild(el('b', null, opts.initials || ''));
    inner.appendChild(av);
    var h = el('h2', null, opts.name || ''); if (o.nf) h.className = 'nm nf-' + o.nf; inner.appendChild(h);
    inner.appendChild(el('span', 'gate-tap', 'Tap to open'));
    inner.appendChild(el('small', null, '🔊 Sound on'));
    g.appendChild(inner);
    function open() {
      if (opened) return; opened = true;
      if (ready) go(); else want = true;
      g.classList.add('out'); setTimeout(function () { g.remove(); }, 650);
      document.documentElement.classList.remove('gated');   // the card's entrance plays as the screen lifts
      if (o.ef) setTimeout(function () { effect(o.ef, c); }, 120);
    }
    g.addEventListener('click', open);
    g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    document.documentElement.classList.add('gated');
    document.body.appendChild(g); g.focus({ preventScroll: true });
  }
  F.decorate = decorate; F.start = start; F.effect = effect; F.frameEl = frameEl; F.nameEl = nameEl; F.badgeImg = badgeImg; F.songInfo = songInfo; F.searchSongs = searchSongs; F.BASE = BASE;
})(typeof window !== 'undefined' ? window : globalThis);
