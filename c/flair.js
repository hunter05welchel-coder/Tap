/* Etchwell profile styles: layout, photo look, buttons, cover (colours, artwork, moving footage or their own
   photo), a logo, frames for the photo and the card, a status ring, name type and nameplates, a status line,
   an effect when the page opens and an intro sound, plus one-tap packs that set them all. Shared by the card
   page (/c/), the card builder (/build/), the dev side (/dev/) and the server, so a style means the same thing
   everywhere.

   A card keeps its style in one short field, for example:
     ly:left|bn:m-aurora|fr:gold|sr:Booking now|nf:gallery|np:marble|ef:dust|au:s.j-royal
   Unknown values are dropped when read, so nothing typed into this field can reach the page as code. Older
   values that have been retired are read as the nearest current one, so pages made before keep a look.
   Options marked plus were once a paid extra; every style is included now, so the mark only groups them.
   Effects drawn here; the two confetti ones use canvas-confetti (ISC). */
(function (root) {
  'use strict';
  var SOUNDS_READY = true;
  var MAX_STATUS = 40, MAX_RING = 22;
  var CUSTOM = /^c-([0-9a-f]{6})-([0-9a-f]{6})$/, PHOTO = /^[A-Z0-9]{12}$/;

  // [id, name, plus]
  var LAYOUTS = [['', 'Classic', 0], ['left', 'Left aligned', 0], ['poster', 'Poster', 1]];
  var LOOKS = [['studio', 'Studio', 0], ['bw', 'Black and white', 0], ['duo', 'Duotone', 1], ['wash', 'Colour wash', 1]];
  var BUTTONS = [['solid', 'Solid', 0], ['outline', 'Outline', 0], ['soft', 'Soft', 0], ['pill', 'Pill', 0], ['sharp', 'Sharp', 0], ['glass', 'Glass', 1], ['raised', 'Raised', 1]];

  // Covers. [id, name, plus, colour 1, colour 2, picture focus]. The colours also tint the frame and name effects.
  // Colour covers are free. Artwork covers are pictures in /c/bn/ made for Etchwell; the moving ones (m-<id>) are
  // the same scenes as looping footage in /c/vid/.
  var BANNERS = [
    ['sunset', 'Sunset', 0, '#ff5f6d', '#ffc371'], ['candy', 'Cotton candy', 0, '#f9a8d4', '#a5b4fc'], ['ocean', 'Ocean', 0, '#0ea5e9', '#1e3a8a'],
    ['forest', 'Forest', 0, '#134e4a', '#65a30d'], ['citrus', 'Citrus', 0, '#facc15', '#f97316'], ['mint', 'Mint', 0, '#a7f3d0', '#22d3ee'],
    ['dusk', 'Dusk', 0, '#312e81', '#db2777'], ['crimson', 'Crimson', 0, '#450a0a', '#dc2626'], ['blossom', 'Blossom', 0, '#fbcfe8', '#fde68a'],
    ['midnight', 'Midnight', 0, '#0f172a', '#6366f1'], ['lofi', 'Lilac', 0, '#c4b5fd', '#fda4af'], ['desert', 'Desert', 0, '#d6b38a', '#8c5a3c'],
    ['gold', 'Champagne', 0, '#7d5a1e', '#f3e2a2'], ['mono', 'Graphite', 0, '#18181b', '#71717a'],
    ['aurora', 'Northern lights', 1, '#34e3a0', '#a35cf0', 40], ['stars', 'Deep space', 1, '#9b6bff', '#4f7dff', 50], ['fog', 'Graveyard', 1, '#b8c4d6', '#5b6b82', 62],
    ['sakura', 'Cherry blossom', 1, '#f59ac0', '#8fbfea', 35], ['clouds', 'Pastel clouds', 1, '#f29ad3', '#9fbfff', 50], ['rain', 'Rainy night', 1, '#2fd4c4', '#ff5fa2', 50],
    ['city', 'City lights', 1, '#5b8cff', '#ffc56b', 58], ['seaset', 'Sunset sea', 1, '#ff8a4c', '#ff5f8f', 50], ['holo', 'Holographic', 1, '#cf9bff', '#7fdcf5', 50],
    ['embers', 'Embers', 1, '#ff9a3c', '#c2410c', 72], ['marble', 'Black and gold', 1, '#e6c36a', '#8a6a2a', 50]
  ];
  var BANNER_ART = { aurora: 'aurora', stars: 'stars', fog: 'fog', sakura: 'sakura', clouds: 'clouds', rain: 'rain', city: 'city', seaset: 'ocean', holo: 'holo', embers: 'embers', marble: 'marble' };
  var MOVING = ['aurora', 'rain', 'embers', 'fog', 'sakura', 'stars', 'seaset', 'holo', 'marble', 'clouds', 'city'];
  // [id, name, plus]. Frames go around the photo or initials. The metal and stone ones use real textures in /c/np/.
  var FRAMES = [
    ['ring', 'Ring', 0], ['double', 'Double ring', 0], ['fine', 'Hairline', 0], ['glow', 'Soft glow', 0], ['square', 'Rounded square', 0],
    ['gold', 'Gold leaf', 1], ['chrome', 'Chrome', 1], ['pearl', 'Pearl', 1], ['obsidian', 'Obsidian', 1], ['frost', 'Frost', 1],
    ['holo', 'Holographic', 1], ['neon', 'Neon pulse', 1], ['orbit', 'Orbit', 1]
  ];
  // [id, name, plus]. A frame around the whole card.
  var CARD_FRAMES = [['gallery', 'Gallery', 0], ['gilded', 'Gilded', 1], ['marble', 'Marble', 1], ['carbon', 'Carbon', 1], ['holo', 'Holographic', 1], ['neon', 'Neon tube', 1]];
  // Ideas offered for the status ring; any short text works.
  var RING_IDEAS = ['Booking now', 'Open to work', 'Hiring', 'Taking orders', 'New drop', 'Available', 'Live now', 'Commissions open'];
  // [id, name, has weights]. Type for the name, paired with a body face for the rest of the page. All free.
  var NAME_FONTS = [
    ['gallery', 'Gallery', 0], ['editorial', 'Editorial', 1], ['elegant', 'Elegant', 1], ['modern', 'Modern', 1], ['grotesk', 'Studio', 1],
    ['statement', 'Statement', 1], ['headline', 'Headline', 1], ['expressive', 'Expressive', 1], ['signature', 'Signature', 0],
    ['soft', 'Soft', 1], ['typewriter', 'Typewriter', 1], ['oldprint', 'Old print', 0], ['neon', 'Neon', 0]
  ];
  var NAME_WEIGHTS = [['l', 'Light'], ['b', 'Bold']];
  // [id, name, plus]
  var NAME_FX = [['glow', 'Glow', 0], ['gradient', 'Gradient', 0], ['emboss', 'Letterpress', 0], ['pop', 'Pop', 0], ['shimmer', 'Shimmer', 1], ['foil', 'Foil', 1], ['glitch', 'Glitch', 1], ['flicker', 'Neon flicker', 1], ['wave', 'Wave', 1]];
  // [id, name, plus]. A plate behind the name, cut from a real material (/c/np/), or lit like a neon tube.
  var NAMEPLATES = [
    ['gold', 'Gold leaf', 1], ['marble', 'Marble', 1], ['pearl', 'Pearl', 1], ['rosequartz', 'Rose quartz', 1], ['chrome', 'Chrome', 1], ['carbon', 'Carbon fibre', 1],
    ['velvet', 'Velvet', 1], ['walnut', 'Walnut', 1], ['obsidian', 'Obsidian', 1], ['frost', 'Frost', 1], ['holo', 'Holographic', 1], ['galaxy', 'Galaxy', 1], ['neon', 'Neon tube', 1]
  ];
  // [id, name, plus]
  var EFFECTS = [
    ['sheen', 'Light sweep', 0], ['confetti', 'Confetti', 0], ['dust', 'Golden dust', 0],
    ['fireflies', 'Fireflies', 1], ['snow', 'Snowfall', 1], ['petals', 'Petals', 1], ['embers', 'Embers', 1], ['bubbles', 'Bubbles', 1],
    ['hearts', 'Floating hearts', 1], ['stars', 'Shooting stars', 1], ['mist', 'Mist', 1], ['fireworks', 'Fireworks', 1], ['celebrate', 'Celebration', 1]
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
    ['royal', 'Royal', '0', { bn: 'm-marble', fr: 'gold', nf: 'elegant', np: 'gold', cf: 'gilded', ef: 'dust', au: 's.j-royal' }],
    ['executive', 'Executive', 'm0', { ly: 'left', ph: 'studio', bt: 'solid', bn: 'mono', fr: 'fine', nf: 'modern', nw: 'b' }],
    ['studio', 'Studio', 'd4', { ly: 'poster', ph: 'bw', bt: 'outline', nf: 'grotesk', sr: 'Open to work', ef: 'sheen' }],
    ['winter', 'Winter', 'g4', { bn: 'm-aurora', fr: 'frost', nf: 'gallery', np: 'frost', ef: 'snow', au: 's.j-space' }],
    ['blush', 'Blush', 'k0', { bn: 'm-clouds', fr: 'pearl', nf: 'soft', np: 'rosequartz', bt: 'pill', ef: 'hearts', au: 's.j-kawaii' }],
    ['midnight', 'Midnight', 'h0', { bn: 'm-fog', fr: 'obsidian', nf: 'oldprint', np: 'obsidian', ef: 'mist', au: 's.j-creepy' }],
    ['afterhours', 'After hours', 'n0', { bn: 'm-rain', fr: 'neon', nf: 'neon', ne: 'flicker', cf: 'neon', ef: 'fireworks', au: 's.j-synthwave' }],
    ['galaxy', 'Galaxy', 'g0', { bn: 'm-stars', fr: 'orbit', nf: 'grotesk', np: 'galaxy', ef: 'stars', au: 's.j-space' }],
    ['y2k', 'Y2K', 'y0', { bn: 'm-holo', fr: 'holo', nf: 'expressive', ne: 'foil', bt: 'glass', cf: 'holo', ef: 'bubbles', au: 's.j-edm' }],
    ['cozy', 'Cozy', 'c0', { bn: 'm-sakura', fr: 'fine', nf: 'editorial', np: 'walnut', bt: 'soft', ef: 'petals', au: 's.j-lofi' }],
    ['hype', 'Hype', 'd3', { bn: 'm-embers', fr: 'glow', nf: 'headline', ne: 'glitch', np: 'carbon', ef: 'embers', au: 's.j-hiphop' }],
    ['arcade', 'Player one', 'a0', { bn: 'm-city', fr: 'square', nf: 'statement', ne: 'pop', bt: 'raised', ef: 'celebrate', au: 's.j-chiptune' }],
    ['golden', 'Golden hour', 'c2', { bn: 'm-seaset', ph: 'wash', fr: 'glow', nf: 'gallery', ef: 'dust', au: 's.j-acoustic' }]
  ];
  // Retired values, read as the nearest current one.
  var OLD = {
    bn: { hearts: 'clouds', synth: 'rain', lava: 'seaset', pixels: 'seaset' },
    fr: { dashed: 'fine', rainbow: 'holo', crown: 'gold', halo: 'gold', wings: 'pearl', ears: 'pearl', bunny: 'pearl', horns: 'obsidian', flowers: 'pearl', butterflies: 'holo', headphones: 'ring' },
    nf: { script: 'signature', bubbly: 'soft', spooky: 'oldprint', pixel: 'statement', tall: 'headline', heavy: 'expressive', mono: 'typewriter' },
    ne: { rainbow: 'foil' },
    ef: { cannons: 'celebrate', gold: 'dust', bats: 'mist', ghosts: 'mist', balloons: 'bubbles', money: 'celebrate', fire: 'embers' }
  };
  var KEYS = ['ly', 'ph', 'bt', 'bn', 'cv', 'lg', 'fr', 'sr', 'cf', 'nf', 'nw', 'ne', 'np', 'st', 'ef', 'au'];
  var LISTS = { ly: LAYOUTS, ph: LOOKS, bt: BUTTONS, fr: FRAMES, cf: CARD_FRAMES, nf: NAME_FONTS, nw: NAME_WEIGHTS, ne: NAME_FX, np: NAMEPLATES, ef: EFFECTS };

  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i]; return null; }
  function webLink(v) { var s = String(v || '').trim(); if (!s || /\s/.test(s) || s.length > 400) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s; return /^https?:\/\/[^\/?#]+\.[a-z]{2,}([\/?#:]|$)/i.test(s) ? s : ''; }
  // A cover: { id, name, plus, c: [colour, colour], art, video, focus }
  function banner(id) {
    var m = /^m-(.+)$/.exec(id || ''), b = find(BANNERS, m ? m[1] : id);
    if (!b || (m && MOVING.indexOf(m[1]) < 0)) return null;
    return { id: id, name: b[1], plus: !!(b[2] || m), c: [b[3], b[4]], art: BANNER_ART[b[0]] || '', video: m ? m[1] : '', focus: b[5] };
  }
  // "s.j-royal" an Etchwell sound, "a.1440818839" a song preview from Apple Music, "l.youtu.be/..." their own song link
  function cleanAudio(v) {
    var m = /^([sal])\.(.+)$/.exec(String(v || ''));
    if (!m) return '';
    if (m[1] === 's') return find(SOUNDS, m[2]) ? v : '';
    if (m[1] === 'a') return /^\d{1,12}$/.test(m[2]) ? v : '';
    return webLink(m[2]) ? v : '';
  }
  function text(v, max) { return String(v || '').replace(/[|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
  function blank() { var o = {}; KEYS.forEach(function (k) { o[k] = ''; }); return o; }
  function parse(fx) {
    var o = blank();
    String(fx || '').split('|').forEach(function (part) {
      var i = part.indexOf(':'); if (i < 1) return;
      var k = part.slice(0, i), v = part.slice(i + 1).trim();
      if (OLD[k] && OLD[k][v]) v = OLD[k][v];
      if (k === 'bn') { v = v.toLowerCase(); if (banner(v) || CUSTOM.test(v)) o.bn = v; }
      else if (k === 'cv' || k === 'lg') { if (v === 'ask' || PHOTO.test(v)) o[k] = v; }
      else if (k === 'sr') o.sr = text(v, MAX_RING);
      else if (k === 'st') o.st = text(v, MAX_STATUS);
      else if (k === 'au') o.au = cleanAudio(v);
      else if (LISTS[k]) { if (v && find(LISTS[k], v)) o[k] = v; }
    });
    return o;
  }
  function pack(o) {
    o = o || {};
    var out = [];
    KEYS.forEach(function (k) { var v = String(o[k] == null ? '' : o[k]).replace(/\|/g, ' ').trim(); if (v) out.push(k + ':' + v); });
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
  // The two colours the frames, name effects and Tap to open screen use, from the cover.
  function colours(o) {
    var c = CUSTOM.exec(o.bn || '');
    if (c) return ['#' + c[1], '#' + c[2]];
    var b = banner(o.bn);
    return b ? b.c : null;
  }
  // A cover's markup (small = the builder's swatch size). Moving covers start as their still and play once loaded.
  function bannerHTML(id, small, tag, own) {
    var o = parse('bn:' + id), c = colours(o) || ['#2a2a30', '#55555e'], b = banner(o.bn);
    if (!own && !CUSTOM.test(o.bn) && !b) return '';
    tag = tag || 'div';
    var cls = 'bn' + (own ? ' pic bn-own' : b && b.art ? ' pic bn-' + o.bn.replace(/^m-/, '') : b ? ' bn-' + o.bn : '') + (b && b.video && !own ? ' bn-moving' : '');
    var h = '<' + tag + ' class="' + cls + '" aria-hidden="true" style="--b1:' + c[0] + ';--b2:' + c[1] + (b && b.focus != null && !own ? ';--by:' + b.focus + '%' : '') + '">';
    if (own) h += '<img class="bn-img" src="/p/' + own + '" alt="" decoding="async">';
    else if (b && b.art) {
      h += '<img class="bn-img" src="/c/bn/' + b.art + (small ? '-s' : '') + '.webp" alt="" decoding="async"' + (small ? ' loading="lazy"' : '') + '>';
      if (b.video && !small) h += '<video class="bn-vid" src="/c/vid/' + b.video + '.mp4" muted loop playsinline preload="auto" disablepictureinpicture></video>';
    }
    return h + '</' + tag + '>';
  }
  function plusItems(fx) {
    var o = typeof fx === 'string' || !fx ? parse(fx) : fx, out = [], x;
    var add = function (list, k, what) { var it = find(list, o[k]); if (it && it[2]) out.push(it[1] + ' ' + what); };
    add(LAYOUTS, 'ly', 'layout'); add(LOOKS, 'ph', 'photo');
    add(BUTTONS, 'bt', 'buttons');
    if ((x = banner(o.bn)) && x.plus) out.push(x.name + (x.video ? ' moving banner' : ' banner'));
    if (o.cv) out.push('Own banner photo');
    add(FRAMES, 'fr', 'frame');
    if (o.sr) out.push('Status ring');
    add(CARD_FRAMES, 'cf', 'card frame'); add(NAME_FX, 'ne', 'name');
    if ((x = find(NAMEPLATES, o.np))) out.push(x[1] + ' nameplate');
    add(EFFECTS, 'ef', 'effect');
    if ((x = audioInfo(o.au)) && x.plus) out.push(x.kind === 'a' ? 'Song clip' : x.name + (x.group === 'Songs' ? ' song' : ' jingle'));
    return out;
  }
  function isPlus(fx) { return plusItems(fx).length > 0; }
  // Everything chosen, as [label, value] pairs, for the dev side and Tagsmith.
  function describe(fx) {
    var o = parse(fx), out = [], x, tag = function (name) { return name; };
    var one = function (label, list, k) { var it = o[k] && find(list, o[k]); if (it) out.push([label, tag(it[1], it[2])]); };
    one('Layout', LAYOUTS, 'ly'); one('Photo look', LOOKS, 'ph'); one('Buttons', BUTTONS, 'bt');
    if (o.bn) { var c = CUSTOM.exec(o.bn); x = banner(o.bn); out.push(['Banner', c ? 'Own colours #' + c[1] + ' and #' + c[2] : tag(x.name + (x.video ? ', moving' : ''), x.plus)]); }
    if (o.cv) out.push(['Own banner photo', o.cv === 'ask' ? 'Yes. Ask them to send it.' : 'Added']);
    if (o.lg) out.push(['Logo', o.lg === 'ask' ? 'Yes. Ask them to send it.' : 'Added']);
    one('Photo frame', FRAMES, 'fr');
    if (o.sr) out.push(['Status ring', tag(o.sr, true)]);
    one('Card frame', CARD_FRAMES, 'cf');
    if ((x = find(NAME_FONTS, o.nf))) out.push(['Type', x[1] + ((x = find(NAME_WEIGHTS, o.nw)) ? ', ' + x[1].toLowerCase() : '')]);
    one('Name effect', NAME_FX, 'ne'); one('Nameplate', NAMEPLATES, 'np');
    if (o.st) out.push(['Status', o.st]);
    one('Opening effect', EFFECTS, 'ef');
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
    ['ly', 'ph', 'bt', 'fr', 'cf', 'ne', 'ef'].forEach(function (k) { if ((x = find(LISTS[k], o[k])) && x[2]) o[k] = ''; });
    if ((x = banner(o.bn)) && x.plus) o.bn = '';
    o.cv = ''; o.sr = ''; o.np = '';
    if ((x = audioInfo(o.au)) && x.plus) o.au = '';
    return pack(o);
  }
  var F = {
    SOUNDS_READY: SOUNDS_READY, MAX_STATUS: MAX_STATUS, MAX_RING: MAX_RING,
    LAYOUTS: LAYOUTS, LOOKS: LOOKS, BUTTONS: BUTTONS, BANNERS: BANNERS, MOVING: MOVING, FRAMES: FRAMES, CARD_FRAMES: CARD_FRAMES, RING_IDEAS: RING_IDEAS,
    NAME_FONTS: NAME_FONTS, NAME_WEIGHTS: NAME_WEIGHTS, NAME_FX: NAME_FX, NAMEPLATES: NAMEPLATES, EFFECTS: EFFECTS, SOUNDS: SOUNDS, PACKS: PACKS,
    find: find, banner: banner, parse: parse, pack: pack, set: set, colours: colours, audioInfo: audioInfo, playable: playable,
    plusItems: plusItems, isPlus: isPlus, bannerHTML: bannerHTML, describe: describe, packStyle: packStyle, free: free, webLink: webLink
  };
  root.EtchwellFlair = F;
  if (typeof document === 'undefined') return;   // the server only needs the lists and the rules above

  // ---------------------------------------------------------------- on a page
  var BASE = '/c/', SVGNS = 'http://www.w3.org/2000/svg';
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function still() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function frameEl(o, target) { target.classList.add('av', 'fr-' + o.fr); }
  // A colour as [r, g, b] from #hex or rgb(); null when it can't be read.
  function rgb(s) {
    s = String(s || '').trim(); var m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) return [0, 2, 4].map(function (i) { return parseInt(m[1].substr(i, 2), 16); });
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function light(c) { return !!c && (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.62; }
  function nameEl(o, h) {
    var t = h.getAttribute('aria-label') || h.textContent, target = h;
    if (o.np) {   // the plate goes on the heading; text effects go on the words inside it
      h.classList.add('np', 'np-' + o.np); h.classList.remove('foil', 'foil-text');
      target = el('span', 'npt'); target.textContent = t; h.textContent = ''; h.appendChild(target);
    }
    if (o.nf) h.classList.add('nm', 'nf-' + o.nf);
    if (o.nw) h.classList.add('nw-' + o.nw);
    if (!o.ne) return;
    target.classList.add('nm', 'ne-' + o.ne);
    target.setAttribute('data-text', t);
    if (o.ne === 'wave') {
      var i = 0; target.textContent = '';
      Array.from(t).forEach(function (ch) { if (/\s/.test(ch)) target.appendChild(document.createTextNode(ch)); else { var sp = el('span', null, ch); sp.style.setProperty('--i', i++); sp.setAttribute('aria-hidden', 'true'); target.appendChild(sp); } });
      h.setAttribute('aria-label', t);
    }
  }
  // The status ring: their words on a band around the bottom of the photo.
  var ringN = 0;
  function ringEl(words, ink) {
    var id = 'ewring' + (++ringN), s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'ring'); s.setAttribute('viewBox', '0 0 120 120'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<defs><linearGradient id="' + id + 'g" x1="0" x2="1"><stop offset="0" stop-color="var(--fa)"/><stop offset="1" stop-color="var(--fb)"/></linearGradient><path id="' + id + '" d="M7 60A53 53 0 0 0 113 60"/></defs>'
      + '<circle cx="60" cy="60" r="53" fill="none" stroke="url(#' + id + 'g)" stroke-width="1.6" opacity=".9"/>'
      + '<use href="#' + id + '" fill="none" stroke="url(#' + id + 'g)" stroke-width="13" stroke-linecap="round"/>'
      + '<text fill="' + (ink || '#fff') + '" dominant-baseline="central"><textPath href="#' + id + '" startOffset="50%" text-anchor="middle"></textPath></text>';
    s.querySelector('textPath').textContent = String(words).toUpperCase();
    s.querySelector('text').style.fontSize = Math.min(9.2, 152 / Math.max(1, String(words).length * 0.78)).toFixed(2) + 'px';   // long words get smaller so they stay on the band
    return s;
  }
  // Duotone and colour wash need the two colours; duotone is an SVG filter made for this card.
  function duoFilter(c) {
    var old = document.getElementById('ewduo'); if (old) old.remove();
    var a = rgb(c[0]) || [40, 30, 60], b = rgb(c[1]) || [240, 220, 180], lum = function (x) { return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]; };
    if (lum(a) > lum(b)) { var t = a; a = b; b = t; }   // the darker colour takes the shadows
    var dark = a.map(function (v) { return (v * 0.3) / 255; }), hi = b.map(function (v) { return (v + (255 - v) * 0.5) / 255; });
    var s = document.createElementNS(SVGNS, 'svg'); s.id = 'ewduo'; s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.setAttribute('aria-hidden', 'true'); s.style.position = 'absolute';
    s.innerHTML = '<filter id="ew-duo" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".33 .33 .33 0 0 .33 .33 .33 0 0 .33 .33 .33 0 0 0 0 0 1 0"/><feComponentTransfer>'
      + ['R', 'G', 'B'].map(function (ch, i) { return '<feFunc' + ch + ' type="table" tableValues="' + dark[i].toFixed(3) + ' ' + hi[i].toFixed(3) + '"/>'; }).join('') + '</feComponentTransfer></filter>';
    document.body.appendChild(s);
  }
  function playCover(box) {
    var v = box && box.querySelector('video'); if (!v) return;
    if (still()) { v.remove(); return; }
    v.addEventListener('playing', function () { box.classList.add('playing'); });
    v.muted = true; v.defaultMuted = true;
    var go = function () { var p = v.play(); if (p && p.catch) p.catch(function () { }); };
    go(); document.addEventListener('visibilitychange', function () { if (!document.hidden) go(); });
  }
  // Puts the style on a card the page has drawn: the .card box, with its .crest and h1 already in place.
  function decorate(card, fx) {
    var o = parse(fx), c = colours(o), html = document.documentElement;
    ['ly', 'ph', 'bt', 'nf', 'nw'].forEach(function (k) { if (o[k]) html.setAttribute('data-' + k, o[k]); else html.removeAttribute('data-' + k); });
    if (c) { card.style.setProperty('--fx1', c[0]); card.style.setProperty('--fx2', c[1]); html.style.setProperty('--fx1', c[0]); html.style.setProperty('--fx2', c[1]); }
    else { html.style.removeProperty('--fx1'); html.style.removeProperty('--fx2'); }
    var faNow = rgb(getComputedStyle(html).getPropertyValue('--fa')), fbNow = getComputedStyle(html).getPropertyValue('--fb');
    html.style.setProperty('--fa-ink', light(faNow) ? '#15130f' : '#ffffff');
    var crest = card.querySelector('.crest'), h = card.querySelector('h1'), photo = crest && crest.querySelector('img');
    var own = PHOTO.test(o.cv) ? o.cv : '';
    if (o.bn || own) {
      var box = document.createElement('div'); box.innerHTML = bannerHTML(o.bn || 'mono', false, 'div', own);
      if (box.firstChild) { var bn = box.firstChild; card.insertBefore(bn, card.firstChild); card.classList.add('has-bn'); playCover(bn); }
    }
    // the poster layout: their photo across the top of the card, the name laid over it
    if (o.ly === 'poster' && photo) {
      var po = el('div', 'poster'), pim = new Image(); pim.alt = ''; pim.decoding = 'async'; pim.src = photo.src;
      po.appendChild(pim); po.appendChild(el('i', 'scrim'));
      var gap = el('div', 'po-space');
      pim.onerror = function () { po.remove(); gap.remove(); card.classList.remove('has-poster'); html.removeAttribute('data-ly'); };
      card.insertBefore(po, crest || card.firstChild); card.insertBefore(gap, crest || null); card.classList.add('has-poster');
      if (h) po.appendChild(h);
      if (o.sr) { var tagEl = el('span', 'po-tag'); tagEl.appendChild(el('i')); tagEl.appendChild(document.createTextNode(o.sr)); po.appendChild(tagEl); }
    }
    var oldDuo = document.getElementById('ewduo'); if (oldDuo && o.ph !== 'duo') oldDuo.remove();
    if (o.ph === 'duo') duoFilter(c || [getComputedStyle(html).getPropertyValue('--fa'), fbNow]);
    if (o.fr && crest) { frameEl(o, crest); card.classList.add('has-fr'); }
    if (o.sr && crest && !card.classList.contains('has-poster')) {
      crest.appendChild(ringEl(o.sr, light(faNow) ? '#16130f' : '#ffffff')); card.classList.add('has-sr');
    }
    if (PHOTO.test(o.lg)) {
      var lg = el('span', 'lgo'), li = new Image(); li.alt = ''; li.decoding = 'async'; li.src = '/p/' + o.lg; li.onerror = function () { lg.remove(); };
      lg.appendChild(li); (card.querySelector('.poster') || crest || card).appendChild(lg); card.classList.add('has-lg');
    }
    if (o.cf) { card.appendChild(el('span', 'cfr cfr-' + o.cf)); card.classList.add('has-cf', 'cf-' + o.cf); }
    if (h) nameEl(o, h);
    if (h && o.st) { var st = el('div', 'status'); st.appendChild(el('span', null, o.st)); var after = card.classList.contains('has-poster') ? card.querySelector('.poster') : h; after.parentNode.insertBefore(st, after.nextSibling); }
    return o;
  }

  // ---------------------------------------------------------------- effects
  // Drawn on one canvas over the page. Soft particles are painted once as glowing sprites and reused, so even
  // a few hundred of them stay smooth on a phone. Ambient ones drift for a while and then fade away.
  var cfLoad = null;
  function withConfetti(fn) {
    if (root.confetti) return fn(root.confetti);
    if (!cfLoad) cfLoad = new Promise(function (ok, no) { var s = document.createElement('script'); s.src = BASE + 'confetti.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    cfLoad.then(function () { if (root.confetti) fn(root.confetti); }, function () { });
  }
  function rnd(a, b) { return Math.random() * (b - a) + a; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function hexA(c, a) { var v = rgb(c) || [255, 255, 255]; return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; }
  var sprites = {};
  // A round glow: a bright core fading out to nothing. r = radius in canvas pixels.
  function glow(r, colour, core) {
    var key = r + colour + core;
    if (sprites[key]) return sprites[key];
    var s = document.createElement('canvas'), d = Math.ceil(r * 2); s.width = s.height = d;
    var g = s.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, core ? '#ffffff' : hexA(colour, 1)); gr.addColorStop(core ? 0.12 : 0.0, hexA(colour, 1)); gr.addColorStop(0.35, hexA(colour, 0.35)); gr.addColorStop(1, hexA(colour, 0));
    g.fillStyle = gr; g.fillRect(0, 0, d, d);
    return (sprites[key] = s);
  }
  var E = null;   // the running effect
  function stopFx() {
    if (root.confetti && root.confetti.reset) root.confetti.reset();
    var sw = document.querySelectorAll('.sweep'); for (var i = 0; i < sw.length; i++) sw[i].remove();
    if (!E) return;
    cancelAnimationFrame(E.raf); if (E.cv) E.cv.remove(); E = null;
  }
  function canvasFx(def, c) {
    var cv = el('canvas', 'fxc'), g = cv.getContext('2d'), dpr = Math.min(2, root.devicePixelRatio || 1);
    var W = 0, H = 0, size = function () { W = root.innerWidth; H = root.innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); };
    size(); document.body.appendChild(cv);
    var run = E = { cv: cv, raf: 0, parts: [], t: 0, last: performance.now(), W: function () { return W; }, H: function () { return H; }, dpr: dpr, c: c || ['#f3d27a', '#ffffff'] };
    run.fade = 1;
    var end = def.ms || 9000, fadeMs = def.fade || 1800;
    root.addEventListener('resize', size);
    def.init && def.init(run);
    (function frame(now) {
      if (E !== run) { root.removeEventListener('resize', size); return; }
      var dt = Math.min(50, now - run.last) / 1000; run.last = now;
      if (document.hidden) { run.raf = requestAnimationFrame(frame); return; }
      run.t += dt * 1000;
      if (run.t < end && def.spawn) def.spawn(run, dt);
      run.fade = run.t > end ? Math.max(0, 1 - (run.t - end) / fadeMs) : 1;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = def.blend || 'source-over';
      var keep = [];
      for (var i = 0; i < run.parts.length; i++) { var p = run.parts[i]; if (def.step(p, dt, run) !== false) { def.draw(g, p, run); keep.push(p); } }
      run.parts = keep;
      if (run.fade <= 0 || (run.t > end && !keep.length && !def.linger)) { stopFx(); return; }
      run.raf = requestAnimationFrame(frame);
    })(run.last);
  }
  var HEART = new Path2D('M0 -3.2C-1.2 -6.4 -6 -6.2 -6 -2.2C-6 1.6 -2.2 3.8 0 6C2.2 3.8 6 1.6 6 -2.2C6 -6.2 1.2 -6.4 0 -3.2Z');
  var PETAL = new Path2D('M0 -7C3.6 -5.2 4.6 -1 3.2 2.6C2.2 5.2 0.8 6.6 0 7C-0.8 6.6 -2.2 5.2 -3.2 2.6C-4.6 -1 -3.6 -5.2 0 -7Z');
  var DEFS = {
    dust: {
      ms: 9000, init: function (R) { for (var i = 0; i < 70; i++) R.parts.push(dustMote(R, true)); },
      spawn: function (R) { if (R.parts.length < 80 && Math.random() < 0.3) R.parts.push(dustMote(R)); },
      step: function (p, dt, R) { p.a += dt; p.x += (p.vx + Math.sin(p.a * p.f) * 6) * dt; p.y += p.vy * dt; p.life += dt; return p.y > -20 && p.life < p.max; },
      draw: function (g, p, R) { var tw = 0.55 + 0.45 * Math.sin(p.a * p.tw + p.ph), k = Math.min(1, p.life / 1.2, (p.max - p.life) / 1.2) * R.fade; g.globalAlpha = Math.max(0, tw * k * p.o); g.drawImage(p.s, p.x - p.r, p.y - p.r); },
      blend: 'lighter'
    },
    fireflies: {
      ms: 10000, init: function (R) { for (var i = 0; i < 26; i++) R.parts.push(fly(R)); },
      step: function (p, dt, R) { p.ang += rnd(-1.6, 1.6) * dt; p.x += Math.cos(p.ang) * p.sp * dt; p.y += Math.sin(p.ang) * p.sp * dt - 4 * dt; p.ph += dt * p.f; if (p.x < -20) p.x = R.W() + 20; if (p.x > R.W() + 20) p.x = -20; if (p.y < R.H() * 0.25) p.ang = Math.abs(p.ang); return true; },
      draw: function (g, p, R) { var b = Math.pow(0.5 + 0.5 * Math.sin(p.ph), 2.2); g.globalAlpha = (0.08 + 0.92 * b) * R.fade * Math.min(1, R.t / 900); g.drawImage(p.s, p.x - p.r, p.y - p.r); },
      blend: 'lighter'
    },
    snow: {
      ms: 9000, init: function (R) { for (var i = 0; i < 90; i++) R.parts.push(flake(R, true)); },
      spawn: function (R, dt) { var n = 34 * dt; while (n > 0) { if (Math.random() < n) R.parts.push(flake(R)); n -= 1; } },
      step: function (p, dt, R) { p.a += dt; p.x += (p.vx + Math.sin(p.a * p.f + p.ph) * p.sw) * dt; p.y += p.vy * dt; return p.y < R.H() + 20; },
      draw: function (g, p, R) { g.globalAlpha = p.o * R.fade * Math.min(1, R.t / 700); g.drawImage(p.s, p.x - p.r, p.y - p.r); }
    },
    petals: {
      ms: 8000, init: function (R) { for (var i = 0; i < 14; i++) R.parts.push(petal(R, true)); },
      spawn: function (R, dt) { if (Math.random() < 5 * dt) R.parts.push(petal(R)); },
      step: function (p, dt, R) { p.a += dt; p.x += (p.vx + Math.sin(p.a * 1.3 + p.ph) * 26) * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.flip += p.vf * dt; return p.y < R.H() + 30; },
      draw: function (g, p, R) {
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.scale(p.sc * Math.cos(p.flip), p.sc);
        var gr = g.createLinearGradient(0, -7, 0, 7); gr.addColorStop(0, p.tone[0]); gr.addColorStop(1, p.tone[1]);
        g.globalAlpha = 0.95 * R.fade; g.fillStyle = gr; g.fill(PETAL);
        g.globalAlpha = 0.35 * R.fade; g.strokeStyle = '#fff6f9'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(0, -5.5); g.lineTo(0, 5); g.stroke(); g.restore();
      }
    },
    embers: {
      ms: 8500, spawn: function (R, dt) { if (Math.random() < 26 * dt) R.parts.push(ember(R)); },
      step: function (p, dt, R) { p.a += dt; p.px = p.x; p.py = p.y; p.vx += Math.sin(p.a * p.f) * 30 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy *= 0.995; p.life += dt; return p.life < p.max && p.y > -20; },
      draw: function (g, p, R) {
        var k = 1 - p.life / p.max, fl = 0.7 + 0.3 * Math.sin(p.a * 23 + p.ph);
        g.globalAlpha = Math.max(0, k * fl * R.fade); g.drawImage(p.s, p.x - p.r, p.y - p.r);
        g.strokeStyle = 'rgba(255, 196, 120,' + (k * 0.7 * R.fade).toFixed(3) + ')'; g.lineWidth = p.w; g.lineCap = 'round';
        g.beginPath(); g.moveTo(p.px - (p.x - p.px) * 2, p.py - (p.y - p.py) * 2); g.lineTo(p.x, p.y); g.stroke();
      },
      blend: 'lighter'
    },
    bubbles: {
      ms: 8000, spawn: function (R, dt) { if (R.parts.length < 22 && Math.random() < 3.2 * dt) R.parts.push(bubble(R)); },
      step: function (p, dt, R) { p.a += dt; p.x += Math.sin(p.a * p.f + p.ph) * 18 * dt; p.y -= p.vy * dt; p.life += dt; return p.life < p.max && p.y > -p.r * 2; },
      draw: function (g, p, R) {
        var k = Math.min(1, p.life / 0.6, (p.max - p.life) / 0.4) * R.fade, wob = 1 + Math.sin(p.a * 3 + p.ph) * 0.03;
        g.save(); g.translate(p.x, p.y); g.scale(wob, 2 - wob); g.globalAlpha = Math.max(0, k);
        var body = g.createRadialGradient(-p.r * 0.2, -p.r * 0.2, p.r * 0.3, 0, 0, p.r);
        body.addColorStop(0, 'rgba(255,255,255,0.02)'); body.addColorStop(0.82, 'rgba(255,255,255,0.06)'); body.addColorStop(1, 'rgba(255,255,255,0.32)');
        g.fillStyle = body; g.beginPath(); g.arc(0, 0, p.r, 0, Math.PI * 2); g.fill();
        var rim = g.createLinearGradient(-p.r, -p.r, p.r, p.r), h = (p.a * 40 + p.hue) % 360;
        rim.addColorStop(0, 'hsla(' + h + ',90%,72%,0.65)'); rim.addColorStop(0.5, 'hsla(' + ((h + 120) % 360) + ',90%,75%,0.55)'); rim.addColorStop(1, 'hsla(' + ((h + 240) % 360) + ',90%,72%,0.65)');
        g.strokeStyle = rim; g.lineWidth = Math.max(1, p.r * 0.06); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.ellipse(-p.r * 0.38, -p.r * 0.42, p.r * 0.2, p.r * 0.1, -0.7, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    },
    hearts: {
      ms: 7500, spawn: function (R, dt) { if (Math.random() < 4.2 * dt) R.parts.push(heart(R)); },
      step: function (p, dt, R) { p.a += dt; p.x += Math.sin(p.a * p.f + p.ph) * 22 * dt; p.y -= p.vy * dt; p.life += dt; return p.life < p.max; },
      draw: function (g, p, R) { var k = Math.min(1, p.life / 0.5, (p.max - p.life) / 1.2) * R.fade; g.globalAlpha = Math.max(0, k * 0.95); g.drawImage(p.s, p.x - p.s.width / 2 / R.dpr, p.y - p.s.height / 2 / R.dpr, p.s.width / R.dpr, p.s.height / R.dpr); }
    },
    stars: {
      ms: 8000, init: function (R) { for (var i = 0; i < 60; i++) R.parts.push({ tw: true, x: rnd(0, R.W()), y: rnd(0, R.H() * 0.7), r: rnd(0.5, 1.3), ph: rnd(0, 6), f: rnd(1, 3) }); R.next = 300; },
      spawn: function (R, dt) { R.next -= dt * 1000; if (R.next <= 0) { R.next = rnd(450, 1100); R.parts.push(shooter(R)); } },
      step: function (p, dt, R) { if (p.tw) { p.ph += dt * p.f; return true; } p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; return p.life < p.max; },
      draw: function (g, p, R) {
        if (p.tw) { g.globalAlpha = (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(p.ph))) * R.fade * Math.min(1, R.t / 800); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill(); return; }
        var k = Math.sin(Math.min(1, p.life / p.max) * Math.PI) * R.fade, len = p.len;
        var tx = p.x - p.vx / p.speed * len, ty = p.y - p.vy / p.speed * len, tail = g.createLinearGradient(p.x, p.y, tx, ty);
        tail.addColorStop(0, 'rgba(255,255,255,' + k + ')'); tail.addColorStop(0.3, hexA(R.c[0], 0.5 * k)); tail.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = 1; g.strokeStyle = tail; g.lineWidth = 1.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(tx, ty); g.stroke();
        g.globalAlpha = k; g.drawImage(glow(10, '#ffffff', true), p.x - 10, p.y - 10);
      },
      blend: 'lighter'
    },
    mist: {
      ms: 10000, fade: 2600, init: function (R) { for (var i = 0; i < 9; i++) R.parts.push(cloud(R, i)); },
      step: function (p, dt, R) { p.x += p.vx * dt; if (p.x - p.r > R.W()) p.x = -p.r; if (p.x + p.r < 0) p.x = R.W() + p.r; p.a += dt; return true; },
      draw: function (g, p, R) { g.globalAlpha = p.o * R.fade * Math.min(1, R.t / 2500) * (0.75 + 0.25 * Math.sin(p.a * 0.6 + p.ph)); g.drawImage(p.s, p.x - p.r, p.y - p.r * 0.4, p.r * 2, p.r * 0.8); }
    },
    fireworks: {
      ms: 5200, linger: false, init: function (R) { R.next = 0; R.pal = [R.c[0], R.c[1], '#ffd88a', '#ffffff']; },
      spawn: function (R, dt) { R.next -= dt * 1000; if (R.next <= 0) { R.next = rnd(520, 900); burst(R); } },
      step: function (p, dt, R) { p.px = p.x; p.py = p.y; p.vx *= 0.975; p.vy = p.vy * 0.975 + 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life += dt; return p.life < p.max; },
      draw: function (g, p, R) {
        var k = 1 - p.life / p.max, sp = p.life > p.max * 0.6 ? (Math.random() < 0.5 ? 1 : 0.35) : 1;
        g.globalAlpha = k * sp * R.fade; g.strokeStyle = p.col; g.lineWidth = 1.4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(p.px - (p.x - p.px) * 2.5, p.py - (p.y - p.py) * 2.5); g.lineTo(p.x, p.y); g.stroke();
        g.drawImage(p.s, p.x - p.r, p.y - p.r);
      },
      blend: 'lighter'
    }
  };
  function dustMote(R, anywhere) {
    var r = rnd(5, 11), warm = pick(['#ffd98a', '#ffe9b8', '#f6c35b', '#fff4d6']);
    return { x: rnd(0, R.W()), y: anywhere ? rnd(0, R.H()) : R.H() + 10, vx: rnd(-6, 6), vy: rnd(-22, -8), a: rnd(0, 9), f: rnd(0.4, 1.1), tw: rnd(1.5, 4), ph: rnd(0, 6), r: r, s: glow(r, warm, true), o: rnd(0.45, 0.95), life: anywhere ? rnd(0, 1) : 0, max: rnd(6, 11) };
  }
  function fly(R) { var r = rnd(9, 16); return { x: rnd(0, R.W()), y: rnd(R.H() * 0.3, R.H()), ang: rnd(0, 6.28), sp: rnd(10, 26), ph: rnd(0, 6), f: rnd(1.6, 3.4), r: r, s: glow(r, pick(['#d8ff7a', '#f1ff9e', '#ffe98a']), true) }; }
  function flake(R, anywhere) {
    var z = Math.random(), r = z < 0.55 ? rnd(1.6, 2.6) : z < 0.88 ? rnd(3, 4.6) : rnd(6, 9);
    return { x: rnd(-20, R.W() + 20), y: anywhere ? rnd(-R.H(), R.H()) : rnd(-40, -10), vx: rnd(-8, 8), vy: 18 + r * 7 + rnd(0, 10), a: rnd(0, 9), f: rnd(0.5, 1.2), ph: rnd(0, 6), sw: r * 3, r: r, s: glow(r, '#ffffff', false), o: z < 0.55 ? 0.55 : z < 0.88 ? 0.8 : 0.6 };
  }
  function petal(R, anywhere) {
    var tone = pick([['#ffd6e4', '#f6a3c1'], ['#ffe3ec', '#f9b6cd'], ['#fbc7da', '#ef8fb2']]), sc = rnd(1.1, 2.1);
    return { x: rnd(-30, R.W()), y: anywhere ? rnd(-R.H() * 0.6, R.H() * 0.4) : -20, vx: rnd(6, 26), vy: rnd(34, 62), a: rnd(0, 9), ph: rnd(0, 6), rot: rnd(0, 6.28), vr: rnd(-1.4, 1.4), flip: rnd(0, 6.28), vf: rnd(1.5, 3.5), sc: sc, tone: tone };
  }
  function ember(R) { var r = rnd(6, 11); return { x: rnd(R.W() * 0.05, R.W() * 0.95), y: R.H() + 10, vx: rnd(-10, 10), vy: rnd(-130, -60), a: 0, f: rnd(1, 3), ph: rnd(0, 6), r: r, w: rnd(1, 2), s: glow(r, pick(['#ff9a3c', '#ffb347', '#ff6a1a', '#ffd27a']), true), life: 0, max: rnd(2.2, 4.5) }; }
  function bubble(R) { var r = rnd(10, 30); return { x: rnd(r, R.W() - r), y: R.H() + r, vy: rnd(28, 60), r: r, a: 0, f: rnd(0.8, 1.6), ph: rnd(0, 6), hue: rnd(0, 360), life: 0, max: rnd(5, 9) }; }
  var heartCache = {};
  function heart(R) {
    var col = pick([R.c[0], R.c[1], '#ff7aa8']), sz = Math.round(rnd(9, 20)), key = col + sz;
    if (!heartCache[key]) {
      var d = R.dpr, s = document.createElement('canvas'), pad = sz * 0.9; s.width = s.height = Math.ceil((sz * 2 + pad * 2) * d);
      var g = s.getContext('2d'); g.scale(d, d); g.translate(sz + pad, sz + pad); g.scale(sz / 6.5, sz / 6.5);
      g.shadowColor = hexA(col, 0.9); g.shadowBlur = pad * 0.9 * d;
      var gr = g.createRadialGradient(-2, -2.5, 0.5, 0, 0, 8); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, hexA(col, 1)); gr.addColorStop(1, hexA(col, 0.85));
      g.fillStyle = gr; g.fill(HEART); heartCache[key] = s;
    }
    return { x: rnd(20, R.W() - 20), y: R.H() + 20, vy: rnd(40, 80), a: 0, f: rnd(0.8, 1.8), ph: rnd(0, 6), life: 0, max: rnd(4, 7), s: heartCache[key] };
  }
  function shooter(R) {
    var speed = rnd(520, 820), ang = rnd(0.42, 0.7) * (Math.random() < 0.5 ? 1 : -1), dir = ang > 0 ? 1 : -1;
    return { x: dir > 0 ? rnd(-40, R.W() * 0.5) : rnd(R.W() * 0.5, R.W() + 40), y: rnd(-20, R.H() * 0.35), vx: Math.cos(Math.abs(ang)) * speed * dir, vy: Math.sin(Math.abs(ang)) * speed, speed: speed, len: rnd(90, 170), life: 0, max: rnd(0.7, 1.1) };
  }
  var mistSprite = null;
  function cloud(R, i) {
    if (!mistSprite) {
      var s = document.createElement('canvas'); s.width = 256; s.height = 256; var g = s.getContext('2d');
      for (var k = 0; k < 18; k++) { var x = rnd(92, 164), y = rnd(104, 152), r = rnd(38, 64), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(225,228,240,0.16)'); gr.addColorStop(1, 'rgba(225,228,240,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
      mistSprite = s;
    }
    var r = rnd(R.W() * 0.45, R.W() * 0.9);
    return { x: rnd(-r, R.W() + r), y: R.H() * (0.62 + (i % 3) * 0.16) + rnd(-30, 30), r: r, vx: rnd(8, 20) * (i % 2 ? 1 : -1), a: 0, ph: rnd(0, 6), o: rnd(0.22, 0.42), s: mistSprite };
  }
  function burst(R) {
    var x = rnd(R.W() * 0.15, R.W() * 0.85), y = rnd(R.H() * 0.12, R.H() * 0.45), col = pick(R.pal), n = Math.round(rnd(60, 90)), r = 4;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 6.283 + rnd(-0.05, 0.05), sp = rnd(120, 260) * (Math.random() < 0.2 ? 0.55 : 1), c = Math.random() < 0.15 ? '#ffffff' : col;
      R.parts.push({ x: x, y: y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: c, r: r, s: glow(r, c, true), life: 0, max: rnd(1.1, 1.8) });
    }
  }
  // the light sweep: a band of light passes over the card twice
  function sweep() {
    var card = document.querySelector('.card'); if (!card) return;
    [0, 5200].forEach(function (d, i) {
      setTimeout(function () { if (!card.isConnected) return; var s = el('i', 'sweep'); card.appendChild(s); setTimeout(function () { s.remove(); }, 2200); }, d);
    });
  }
  function confettiFx(cf, B, c, big) {
    var colours = (c || ['#c9a24a', '#f3e2a2']).concat(['#ffffff', '#f6d98a']);
    if (!big) {
      var o = Object.assign({}, B, { colors: colours, ticks: 260, gravity: 0.9, scalar: 1.05, shapes: ['square', 'circle'] });
      cf(Object.assign({}, o, { particleCount: 45, angle: 62, spread: 58, startVelocity: 52, origin: { x: 0, y: 0.9 } }));
      cf(Object.assign({}, o, { particleCount: 45, angle: 118, spread: 58, startVelocity: 52, origin: { x: 1, y: 0.9 } }));
      return;
    }
    var end = Date.now() + 2300, gen = B.gen;
    (function frame() {
      cf(Object.assign({}, B, { particleCount: 3, angle: 60, spread: 55, origin: { x: 0, y: 0.85 }, colors: colours, scalar: 1.1 }));
      cf(Object.assign({}, B, { particleCount: 3, angle: 120, spread: 55, origin: { x: 1, y: 0.85 }, colors: colours, scalar: 1.1 }));
      if (Date.now() < end && gen === fxGen) requestAnimationFrame(frame);
    })();
  }
  var fxGen = 0;
  function effect(id, c) {
    var gen = ++fxGen;
    stopFx();
    if (!find(EFFECTS, id) || still()) return;
    if (id === 'sheen') return sweep();
    if (id === 'confetti' || id === 'celebrate') return withConfetti(function (cf) { if (gen === fxGen) try { confettiFx(cf, { zIndex: 60, disableForReducedMotion: true, gen: gen }, c, id === 'celebrate'); } catch (e) { } });
    try { canvasFx(DEFS[id], c); } catch (e) { }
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
    if (playing) { playing.pause(); playing = null; }   // a card drawn again stops the sound and effect of the one before
    fxGen++; stopFx();
    if (a && a.kind === 'l' && opts.rest) {   // their own song link can't play by itself, so it is the first button on the page
      var sl = el('a', 'ghost songlink'); sl.href = a.url; sl.rel = 'noopener'; sl.target = '_blank';
      sl.appendChild(el('i', null, '▶')); sl.appendChild(document.createTextNode(' Play ' + (opts.first ? opts.first + '’s' : 'my') + ' song'));
      try { sl.appendChild(el('span', null, new URL(a.url).hostname.replace(/^www\./, ''))); } catch (e) { }
      opts.rest.insertBefore(sl, opts.rest.firstChild);
    }
    if (opts.pv) { root.__ewEffect = function (id) { effect(id || o.ef, c); }; return; }
    var sound = a && playable(o.au);
    if (!sound) { if (o.ef) setTimeout(function () { effect(o.ef, c); }, opts.tapped ? 200 : 650); return; }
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
    if (o.fr) frameEl(o, av);
    inner.appendChild(av);
    var h = el('h2', null, opts.name || ''); if (o.nf) h.className = 'nm nf-' + o.nf + (o.nw ? ' nw-' + o.nw : ''); inner.appendChild(h);
    inner.appendChild(el('span', 'gate-tap', 'Tap to open'));
    inner.appendChild(el('small', null, 'Sound on'));
    g.appendChild(inner);
    function open() {
      if (opened) return; opened = true;
      if (ready) go(); else want = true;
      g.classList.add('out'); setTimeout(function () { g.remove(); }, 650);
      document.documentElement.classList.remove('gated');   // the card's entrance plays as the screen lifts
      if (o.ef) setTimeout(function () { effect(o.ef, c); }, 120);
    }
    if (opts.tapped) { opened = true; if (ready) go(); else want = true; if (o.ef) setTimeout(function () { effect(o.ef, c); }, 120); return; }   // already opened with a tap (a gift): play now, no second screen
    g.addEventListener('click', open);
    g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    document.documentElement.classList.add('gated');
    document.body.appendChild(g); g.focus({ preventScroll: true });
  }
  F.decorate = decorate; F.start = start; F.effect = effect; F.frameEl = frameEl; F.nameEl = nameEl; F.ringEl = ringEl; F.songInfo = songInfo; F.searchSongs = searchSongs; F.BASE = BASE;
})(typeof window !== 'undefined' ? window : globalThis);
