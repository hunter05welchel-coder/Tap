/* Etchwell card kinds, shared by the website's card builder (/build/) and the dev side (/dev/).
   Details are packed exactly the way Tagsmith packs them, so a request opens in Tagsmith as typed.
   Field: [key, label, input type, placeholder, optional?, shown only when mode is ...]. A 'pick' field's placeholder is its [value, label] choices. */
(function () {
  var NETS = [
    ['ig', 'Instagram'], ['tt', 'TikTok'], ['yt', 'YouTube'], ['fb', 'Facebook'], ['x', 'X'], ['li', 'LinkedIn'], ['sc', 'Snapchat'],
    ['th', 'Threads'], ['tw', 'Twitch'], ['dc', 'Discord'], ['gh', 'GitHub'], ['sp', 'Spotify'], ['sd', 'SoundCloud'], ['pn', 'Pinterest'],
    ['rd', 'Reddit'], ['tg', 'Telegram'], ['wa', 'WhatsApp'], ['ca', 'Cash App'], ['vm', 'Venmo'], ['pp', 'PayPal'], ['w', 'Website']
  ];
  // Themes and colours, the same list as the card page: [code, name, [[colour name, background, accent], ...]]
  var LOOKS = [
    ['', 'Luxury', [['Onyx and gold', '#0d0d0f', '#c9a24a'], ['Ivory and gold', '#f7f2e8', '#a47a26'], ['Emerald and gold', '#0b3528', '#c9a24a'], ['Burgundy and gold', '#430d1b', '#c9a24a'], ['Midnight and silver', '#0c1730', '#b9c2ce'], ['Blush and rose gold', '#f3e3db', '#b47a66']]],
    ['m', 'Minimal', [['White', '#ffffff', '#111214'], ['Fog and blue', '#f2f3f5', '#3b5bdb'], ['Sand and clay', '#f3eee6', '#b5532a'], ['Sage', '#eef2ec', '#2f6b4f'], ['Black', '#111214', '#f4f4f2']]],
    ['i', 'Industrial', [['Safety orange', '#1f2326', '#ff6a13'], ['Caution yellow', '#222420', '#f5c400'], ['Steel blue', '#1b222b', '#3fa9f5'], ['Rust', '#2a211c', '#d2552b'], ['Signal green', '#1c2420', '#39d98a']]],
    ['d', 'Dark', [['Violet glow', '#07080a', '#8b5cf6'], ['Cyan glow', '#07080a', '#22d3ee'], ['Lime glow', '#07080a', '#a3e635'], ['Ember glow', '#07080a', '#fb923c'], ['Mono', '#07080a', '#f5f6f8']]],
    ['c', 'Cozy', [['Terracotta', '#fbf5ea', '#c8623a'], ['Moss', '#f6f7ec', '#5e7f3b'], ['Honey', '#fdf7e3', '#c9861a'], ['Berry', '#fcf3f3', '#b0405c'], ['Dusk blue', '#f5f8fb', '#4a6fa5']]],
    ['b', 'Bold', [['Cobalt', '#1f3fe0', '#ffffff'], ['Tomato', '#f0462d', '#160604'], ['Sunflower', '#ffc93c', '#171204'], ['Mint', '#7be0b5', '#06231a'], ['Grape', '#6b2fd6', '#ffffff'], ['Hot pink', '#ff4f9a', '#1c0410']]],
    ['k', 'Cutesy', [['Strawberry milk', '#ffe4ef', '#ff6fae'], ['Lilac', '#efe6ff', '#9b7bff'], ['Mint', '#dcfbf0', '#2fbf93'], ['Peach', '#ffe9dc', '#ff8a5c'], ['Sky', '#e0f0ff', '#4da3ff']]],
    ['h', 'Creepy', [['Blood red', '#121014', '#c1121f'], ['Toxic green', '#121014', '#6ee75a'], ['Ghost violet', '#121014', '#a78bfa'], ['Pumpkin', '#121014', '#ff7a1a'], ['Bone', '#121014', '#e8e2d6']]],
    ['n', 'Neon', [['Hot pink', '#05010d', '#ff2bd6'], ['Cyan', '#05010d', '#21e6ff'], ['Lime', '#05010d', '#b6ff2b'], ['Sunset', '#05010d', '#ff7a2b'], ['Violet', '#05010d', '#a855ff']]],
    ['a', 'Arcade', [['Classic', '#1c1c4a', '#ffd400'], ['Handheld green', '#306230', '#9bbc0f'], ['Hot red', '#3a0d22', '#ff3d3d'], ['Cyber teal', '#0b3540', '#00e5c8'], ['Grape', '#2d1660', '#c77dff']]],
    ['g', 'Galaxy', [['Nebula', '#05040f', '#9b6bff'], ['Teal nebula', '#05040f', '#2fd4c4'], ['Rose', '#05040f', '#ff6b9b'], ['Gold dust', '#05040f', '#f5c96b'], ['Ice', '#05040f', '#9fdcff']]],
    ['y', 'Y2K', [['Bubble pink', '#e6ecff', '#ff5fd2'], ['Lime', '#ebffe0', '#8fe000'], ['Butterfly', '#f0e4ff', '#b45fff'], ['Bubblegum', '#ffe6f0', '#ff6a9f'], ['Chrome', '#e9ecf2', '#7c86a0']]]
  ];
  var TIP_NETS = [['ca', 'Cash App'], ['vm', 'Venmo'], ['pp', 'PayPal'], ['w', 'Other tip link']];
  // Fun tags: what it goes on, and what a tap does. Rickroll and random prank links are set by Hunter on the dev side.
  var FORMS = [['fob', 'Fob'], ['band', 'Bracelet'], ['sticker', 'Sticker'], ['card', 'Card']];
  var MODES = [['link', 'Opens your link'], ['rick', 'Rickroll'], ['random', 'Random prank each tap'], ['msg', 'Surprise message']];
  var LINK_HINT = { ig: 'Username', tt: 'Username', yt: 'Channel name', fb: 'Username or page', x: 'Username', li: 'Profile name from the link', sc: 'Username', th: 'Username', tw: 'Username', dc: 'Invite code', gh: 'Username', sp: 'Paste the Spotify link', sd: 'Username', pn: 'Username', rd: 'Username', tg: 'Username', wa: 'Phone number with country code', ca: '$cashtag', vm: 'Username', pp: 'paypal.me name', w: 'example.com' };

  var KINDS = {
    b: { label: 'Business card', group: 'Cards', use: 'Your contact page with a Save contact button.', img: true, themes: true,
      fields: [['name', 'Full name', 'text', ''], ['title', 'Job title', 'text', '', 1], ['company', 'Company', 'text', '', 1], ['phone', 'Phone', 'tel', '', 1], ['email', 'Email', 'email', '', 1], ['web', 'Website', 'url', 'example.com', 1], ['bio', 'A short line about you', 'area', '', 1]],
      links: { label: 'Socials', nets: NETS, required: false } },
    s: { label: 'Social card', group: 'Cards', use: 'All your socials as buttons on one page.', img: true, themes: true,
      fields: [['name', 'Name or brand', 'text', ''], ['bio', 'One line about you', 'text', '', 1]],
      links: { label: 'Your links (at least one)', nets: NETS, required: true } },
    r: { label: 'Shop card', group: 'Cards', use: 'For a counter: reviews, menu, Wi-Fi and directions.', img: true, themes: true,
      fields: [['name', 'Business name', 'text', ''], ['bio', 'One line about the place', 'text', '', 1], ['review', 'Review link', 'url', 'Your Google review link', 1], ['menu', 'Menu or price list link', 'url', '', 1], ['web', 'Website', 'url', 'example.com', 1], ['wifi', 'Guest Wi-Fi name', 'text', '', 1], ['wifipass', 'Guest Wi-Fi password', 'text', '', 1], ['phone', 'Phone', 'tel', '', 1], ['place', 'Address, for directions', 'text', '', 1], ['hours', 'Opening hours', 'text', 'Mon to Sat, 9am to 5pm', 1], ['tip', 'Tip link', 'url', '', 1]],
      links: { label: 'Socials', nets: NETS, required: false } },
    m: { label: 'Emergency card', group: 'Cards', use: 'Allergies, conditions and who to call, readable in seconds.', img: false, themes: false,
      fields: [['name', 'Full name', 'text', ''], ['born', 'Date of birth', 'text', 'March 3, 1990', 1], ['blood', 'Blood type', 'text', 'O+', 1], ['allergies', 'Allergies', 'area', '', 1], ['conditions', 'Medical conditions', 'area', '', 1], ['meds', 'Medications', 'area', '', 1], ['notes', 'Anything else a helper should know', 'area', '', 1],
        ['c1n', 'Emergency contact: name', 'text', '', 1], ['c1r', 'Relationship', 'text', 'Spouse, parent, friend', 1], ['c1p', 'Their phone', 'tel', '', 1], ['c2n', 'Second contact: name', 'text', '', 1], ['c2r', 'Relationship', 'text', '', 1], ['c2p', 'Their phone', 'tel', '', 1]] },
    p: { label: 'Pet tag', group: 'Fobs, bands and keychains', use: 'Whoever finds your pet taps it and can call you.', img: true, themes: true,
      fields: [['name', 'Pet\'s name', 'text', ''], ['bio', 'Breed or description', 'text', 'Golden retriever', 1], ['owner', 'Your first name', 'text', '', 1], ['phone', 'Phone number to call', 'tel', ''], ['phone2', 'Second number', 'tel', '', 1], ['notes', 'Good to know', 'area', 'Medication, shy with strangers, microchipped', 1]] },
    f: { label: 'If-found tag', group: 'Fobs, bands and keychains', use: 'For keys and bags: the finder can reach you.', img: false, themes: true,
      fields: [['name', 'What it is attached to', 'text', 'Hunter\'s keys'], ['owner', 'Your first name', 'text', '', 1], ['phone', 'Phone number', 'tel', ''], ['email', 'Email', 'email', '', 1], ['bio', 'Message to the finder', 'area', 'Reward if returned. Thank you!', 1]] },
    t: { label: 'Tip band', group: 'Fobs, bands and keychains', use: 'Customers tap your wristband to tip you.', img: true, themes: true,
      fields: [['name', 'Your name', 'text', ''], ['bio', 'One line about you', 'text', 'Bartender at The Anchor', 1]],
      links: { label: 'Ways to tip (at least one)', nets: TIP_NETS, required: true } },
    g: { label: 'Gift keychain', group: 'Fobs, bands and keychains', use: 'A tap opens your message, a photo and a song.', img: true, themes: true,
      fields: [['name', 'Who it is for', 'text', 'Mum'], ['from', 'Who it is from', 'text', '', 1], ['msg', 'Your message', 'area', ''], ['link', 'Song, video or album link', 'url', '', 1], ['linklabel', 'Text on that button', 'text', 'Play our song', 1]] },
    u: { label: 'Fun tag', group: 'Just for fun', use: 'Your song, playlist or any link, a Rickroll, a random prank or a surprise message. On a fob, bracelet, sticker or card.', img: false, themes: 'msg',
      fields: [['on', 'What it goes on', 'pick', FORMS], ['mode', 'What a tap does', 'pick', MODES], ['name', 'Name it', 'text', 'Like Jake\'s keys or Gym playlist'],
        ['link', 'Your link', 'url', 'Paste the share link: YouTube, Spotify, TikTok, anything', 0, 'link'], ['msg', 'Your message', 'area', 'You\'ve been tapped!', 0, 'msg'], ['from', 'Signed', 'text', 'Your name', 1, 'msg']] }
  };
  // The order the card page reads the details in, for each kind. "fx" is the profile style (see /c/flair.js); emergency cards have none.
  var ORDER = {
    b: ['name', 'title', 'company', 'phone', 'email', 'web', 'bio', 'ig', 'tt', 'li', 'theme', 'demo', 'img', 'links', 'nc', 'fx'],
    s: ['name', 'bio', 'links', 'theme', 'demo', 'img', 'nc', 'fx'],
    r: ['name', 'bio', 'review', 'menu', 'web', 'wifi', 'wifipass', 'phone', 'place', 'hours', 'tip', 'ig', 'theme', 'demo', 'img', 'links', 'nc', 'fx'],
    m: ['name', 'born', 'blood', 'conditions', 'allergies', 'meds', 'notes', 'c1n', 'c1r', 'c1p', 'c2n', 'c2r', 'c2p'],
    p: ['name', 'bio', 'owner', 'phone', 'phone2', 'notes', 'theme', 'demo', 'img', 'nc', 'fx'],
    f: ['name', 'bio', 'owner', 'phone', 'email', 'theme', 'demo', 'img', 'nc', 'fx'],
    t: ['name', 'bio', 'links', 'theme', 'demo', 'img', 'nc', 'fx'],
    g: ['name', 'from', 'msg', 'link', 'linklabel', 'theme', 'demo', 'img', 'nc', 'fx'],
    u: ['name', 'on', 'mode', 'link', 'msg', 'from', 'theme', 'demo', 'img', 'nc', 'fx']
  };
  // What can be ordered for each kind of page, first one the usual pick. Names and prices come from /api/products.
  var ITEMS = { b: ['card', 'bizfob', 'sticker', 'stand'], s: ['card', 'socialband', 'sticker'], r: ['counterset', 'card', 'sticker', 'stand'], m: ['lifeline', 'bracelet'], p: ['pettag'], f: ['iffound'], t: ['tipband'], g: ['gift'], u: ['fun'] };
  var PREFIX = { b: '', s: '~s~', r: '~r~', m: '~m~', p: '~p~', f: '~f~', t: '~t~', g: '~g~', u: '~u~' };
  var STRIP = { web: 1, review: 1, menu: 1, tip: 1 };

  function enc(v) { return encodeURIComponent(String(v == null ? '' : v).trim()).replace(/_/g, '%5F').replace(/~/g, '%7E').replace(/%20/g, '_').replace(/%(40|3A|2F|2C|2B)/g, function (m) { return decodeURIComponent(m); }); }
  function dec(v) { try { return decodeURIComponent(String(v || '').replace(/_/g, '%20')); } catch (e) { return String(v || '').replace(/_/g, ' '); } }
  // [[code, value], ...] -> "ig:name|w:example.com"
  function packLinks(rows) {
    return (rows || []).map(function (l) {
      var val = String(l[1] || '').trim().replace(/\|/g, ' ').replace(/^https?:\/\//i, '');
      if (!val) return '';
      return l[0] + ':' + (l[0] === 'w' || l[0] === 'sp' || l[0] === 'wa' ? val : val.replace(/^[@$]/, ''));
    }).filter(Boolean).join('|');
  }
  function unpackLinks(s) {
    return String(s || '').split('|').map(function (p) { var i = p.indexOf(':'); return i > 0 ? [p.slice(0, i), p.slice(i + 1)] : null; }).filter(Boolean);
  }
  function encode(type, d) {
    var v = ORDER[type].map(function (k) {
      var x = d[k];
      if (k === 'links') x = packLinks(d.links);
      else if (k === 'theme') x = d.theme && d.theme !== '0' ? d.theme : '';
      else if (k === 'demo' || k === 'nc') x = d[k] ? '1' : '';
      else if (STRIP[k]) x = String(x || '').trim().replace(/^https?:\/\//i, '');
      return enc(x);
    });
    while (v.length && !v[v.length - 1]) v.pop();
    return PREFIX[type] + v.join('~');
  }
  function decode(type, payload) {
    var raw = String(payload || ''), pre = PREFIX[type];
    if (pre && raw.indexOf(pre) === 0) raw = raw.slice(pre.length);
    var parts = raw.split('~'), d = {};
    ORDER[type].forEach(function (k, i) { d[k] = dec(parts[i] || ''); });
    d.links = unpackLinks(d.links);
    ['ig', 'tt', 'li'].forEach(function (k) { if (d[k]) { d.links.push([k, d[k]]); } delete d[k]; });
    return d;
  }
  var has = function (d, k) { return String(d[k] || '').trim(); };
  // A web link a fun tag can open (the same test the server uses).
  function webLink(v) { var s = String(v || '').trim(); if (!s || /\s/.test(s)) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s; return /^https?:\/\/[^\/?#]+\.[a-z]{2,}([\/?#:]|$)/i.test(s) ? s : ''; }
  var shown = function (f, d) { return !f[5] || d.mode === f[5]; };
  // The same rules Tagsmith uses before it will make a card.
  function check(type, d) {
    if (type === 'u') {
      if (!has(d, 'on')) return 'Pick what it goes on.';
      if (!has(d, 'mode')) return 'Pick what a tap does.';
      if (!has(d, 'name')) return 'Give it a name, like Jake\'s keys.';
      if (d.mode === 'link' && !webLink(d.link)) return has(d, 'link') ? 'That link doesn\'t look right. Copy it with the app\'s Share button, then paste it here.' : 'Paste the link you want it to open.';
      if (d.mode === 'msg' && !has(d, 'msg')) return 'Write your message.';
      return '';
    }
    if (!has(d, 'name')) return type === 'p' ? 'Enter your pet\'s name.' : type === 'f' ? 'Say what the tag goes on.' : type === 'g' ? 'Say who the gift is for.' : type === 'r' ? 'Enter the business name.' : 'Enter your name.';
    if (has(d, 'email') && !/^[^\s@]+@[^\s@]+$/.test(has(d, 'email'))) return 'That email doesn\'t look right.';
    if (type === 's' && !packLinks(d.links)) return 'Add at least one link.';
    if (type === 't' && !packLinks(d.links)) return 'Add at least one way to tip, like Cash App.';
    if (type === 'p' && !has(d, 'phone')) return 'Add a phone number for whoever finds your pet.';
    if (type === 'f' && !has(d, 'phone') && !has(d, 'email')) return 'Add a phone number or an email for the finder.';
    if (type === 'g' && !has(d, 'msg') && !has(d, 'link')) return 'Add a message or a link.';
    if (type === 'm' && !ORDER.m.slice(1).some(function (k) { return has(d, k); })) return 'Add at least one detail or an emergency contact.';
    if (type === 'r' && !['review', 'menu', 'web', 'wifi', 'phone', 'place', 'tip'].some(function (k) { return has(d, k); }) && !packLinks(d.links)) return 'Add at least one thing for the card to do, like a review link.';
    return '';
  }
  // Everything that was filled in, as [label, value] pairs, for the owner page.
  function answers(type, payload) {
    var K = KINDS[type]; if (!K) return [];
    var d = decode(type, payload), out = [];
    K.fields.forEach(function (f) {
      if (!has(d, f[0]) || !shown(f, d)) return;
      var v = d[f[0]];
      if (f[2] === 'pick') { var o = f[3].filter(function (x) { return x[0] === v; })[0]; v = o ? o[1] : v; }
      out.push([f[1], v]);
    });
    var netName = {}; NETS.concat(TIP_NETS).forEach(function (n) { netName[n[0]] = n[1]; });
    (d.links || []).forEach(function (l) { if (String(l[1] || '').trim()) out.push([netName[l[0]] || 'Link', l[1]]); });
    if (d.fx && window.EtchwellFlair) window.EtchwellFlair.describe(d.fx).forEach(function (x) { out.push(x); });   // their profile style
    return out;
  }
  window.EtchwellKinds = { KINDS: KINDS, LOOKS: LOOKS, NETS: NETS, LINK_HINT: LINK_HINT, FORMS: FORMS, MODES: MODES, ITEMS: ITEMS, encode: encode, decode: decode, check: check, answers: answers, packLinks: packLinks, webLink: webLink, shown: shown };
})();
