// The sticker looks for each kind of card: the printed covers from covers.js, drawn as real cards so people can see
// what they'd be holding before they build anything. Used on the products page, the homepage and Build your card.
//   <div data-stickers="card"></div>   a row of one set (card, shop, emergency, fun)
//   <div data-stickers="all"></div>    all four sets, with a tab for each
// EtchwellStickers.strip(group, { picked, pick: true }) gives the row as HTML for pages that draw their own (Build
// your card). Tapping a sticker opens it up close. There, a pick-mode row fires an 'etchwell-sticker' event with the
// sticker's id; any other row links to Build your card with that sticker already chosen.
(function () {
  var CV = window.EtchwellCovers; if (!CV) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // what to build from each set, and how the tab is named
  var SETS = {
    card: { tab: 'The Card', note: 'For business and social cards.', builds: [['b', 'card', 'Build a business card'], ['s', 'card', 'Build a social card']] },
    shop: { tab: 'Counter Set', note: 'For the five cards in a Counter Set.', builds: [['r', 'counterset', 'Build a Counter Set']] },
    emergency: { tab: 'Lifeline', note: 'For the Lifeline emergency card.', builds: [['m', 'lifeline', 'Build a Lifeline']] },
    fun: { tab: 'Fun card', note: 'For a fun tag when it\'s on a card.', builds: [['u', 'fun', 'Build a fun card']] }
  };
  var ORDER = ['card', 'shop', 'emergency', 'fun'];
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var css = ''
    + '.stk { display: flex; gap: 14px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 8px 4px 16px; margin: 0 -4px; scrollbar-width: none; -webkit-overflow-scrolling: touch; }'
    + '.stk::-webkit-scrollbar { display: none; }'
    + '.stk-c { flex: 0 0 auto; width: 150px; scroll-snap-align: start; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }'
    + '.stk-c:focus-visible { outline: none; } .stk-c:focus-visible .stk-card { outline: 2px solid var(--gold-2, #f0dca0); outline-offset: 3px; }'
    + '.stk-card { position: relative; display: block; aspect-ratio: 85.6 / 54; border-radius: 3.7% / 5.9%; overflow: hidden; background: #101011; transform: translateZ(0);'
    + '  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .07), 0 1px 1px rgba(0, 0, 0, .5), 0 12px 24px -12px rgba(0, 0, 0, .95); transition: transform .35s cubic-bezier(.2, 1.15, .32, 1); }'
    + '.stk-card img { display: block; width: 100%; height: 100%; object-fit: cover; }'
    + '.stk-card::after { content: ""; position: absolute; top: 0; right: 0; bottom: 0; left: 0; pointer-events: none; background: linear-gradient(115deg, rgba(255, 255, 255, .13), rgba(255, 255, 255, 0) 34%, rgba(255, 255, 255, 0) 66%, rgba(255, 255, 255, .05)); }'
    + '.stk-c:active .stk-card { transform: scale(.96); }'
    + '@media (hover: hover) { .stk-c:hover .stk-card { transform: translateY(-3px) rotate(-1deg); } }'
    + '.stk-c[aria-pressed="true"] .stk-card { outline: 2px solid var(--gold, #cfa953); outline-offset: 3px; }'
    + '.stk-c b { display: block; margin-top: 10px; font-weight: 500; font-size: 15px; line-height: 1.25; }'
    + '.stk-c small { display: block; margin-top: 2px; color: var(--mute, #aba28f); font-size: 12.5px; line-height: 1.35; }'
    + '.stk-c i { font-style: normal; color: var(--gold, #cfa953); }'
    + '.stk-tabs { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 4px 0 6px; }'
    + '.stk-tabs::-webkit-scrollbar { display: none; }'
    + '.stk-tab { flex: 0 0 auto; min-height: 40px; padding: 0 15px; border: 1px solid rgba(255, 255, 255, .1); border-radius: 999px; background: none; color: var(--mute, #aba28f); font-family: inherit; font-weight: 500; font-size: 14.5px; line-height: 1; cursor: pointer; }'
    + '.stk-tab[aria-selected="true"] { border-color: var(--gold, #cfa953); color: var(--gold-2, #f0dca0); background: rgba(207, 169, 83, .08); }'
    + '.stk-note { margin: 0; color: var(--mute, #aba28f); font-size: 14px; }'
    // up close
    + '.stk-v { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 95; display: flex; align-items: center; justify-content: center; padding: 18px; opacity: 0; pointer-events: none; transition: opacity .3s; }'
    + '.stk-v.on { opacity: 1; pointer-events: auto; }'
    + '.stk-vb { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: rgba(5, 5, 6, .86); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }'
    + '.stk-vin { position: relative; width: min(440px, 100%); max-height: 100%; overflow-y: auto; padding: 22px 20px 20px; border: 1px solid rgba(207, 169, 83, .22); border-radius: 22px; background: #121213; color: var(--ink, #f1e9d8);'
    + '  transform: translateY(14px) scale(.98); transition: transform .45s cubic-bezier(.2, 1.15, .32, 1); }'
    + '.stk-v.on .stk-vin { transform: none; }'
    + '.stk-x { position: absolute; z-index: 2; top: 10px; right: 10px; width: 44px; height: 44px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, .06); color: inherit; font: 26px/1 sans-serif; cursor: pointer; }'
    + '.stk-stage { perspective: 900px; padding: 22px 6px 26px; touch-action: none; }'
    + '.stk-big { width: 100%; transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .5s cubic-bezier(.2, .8, .2, 1);'
    + '  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .08), 0 2px 3px rgba(0, 0, 0, .6), 0 30px 50px -22px rgba(0, 0, 0, 1); }'
    + '.stk-stage.drag .stk-big { transition: transform .08s linear; }'
    + '.stk-big::after { background: linear-gradient(115deg, rgba(255, 255, 255, 0) calc(var(--sx, 40%) - 30%), rgba(255, 255, 255, .17) var(--sx, 40%), rgba(255, 255, 255, 0) calc(var(--sx, 40%) + 30%)); }'
    + '.stk-nav { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: -6px; color: var(--mute, #aba28f); font-size: 14px; }'
    + '.stk-nav button { width: 44px; height: 44px; border: 1px solid rgba(255, 255, 255, .1); border-radius: 50%; background: none; color: var(--ink, #f1e9d8); font: 22px/1 sans-serif; cursor: pointer; }'
    + '.stk-vin h2 { margin: 14px 0 2px; font: 500 30px/1.1 var(--serif, Georgia, serif); color: var(--gold-2, #f0dca0); }'
    + '.stk-vin p { margin: 0; color: var(--mute, #aba28f); font-size: 15px; }'
    + '.stk-vin p.stk-about { color: var(--ink, #f1e9d8); font-size: 16.5px; margin-bottom: 8px; }'
    + '.stk-acts { display: grid; gap: 10px; margin-top: 18px; }'
    + '.stk-go { display: flex; align-items: center; justify-content: center; min-height: 50px; padding: 0 20px; border-radius: 14px; border: 1px solid rgba(207, 169, 83, .4); background: none; color: var(--gold-2, #f0dca0); font-family: inherit; font-weight: 500; font-size: 16.5px; line-height: 1.2; text-align: center; text-decoration: none; cursor: pointer; }'
    + '.stk-go.gold { border: 0; background: linear-gradient(135deg, #f0dca0, #cfa953 55%, #a57f2b); color: #17130a; }'
    + '.stk-go[disabled] { opacity: .6; cursor: default; }'
    + '@media (prefers-reduced-motion: reduce) { .stk-card, .stk-big, .stk-vin { transition: none; } }';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function card(id) { return '<span class="stk-card"><img src="' + CV.preview(id) + '" alt="" width="480" height="303" loading="lazy" decoding="async"></span>'; }
  function strip(group, o) {
    o = o || {}; if (!CV.GROUPS[group]) return '';
    var ids = CV.idsFor(group, !!o.founder), def = CV.GROUPS[group].ids.indexOf(CV.DEFAULT[o.type]) >= 0 ? CV.DEFAULT[o.type] : null;
    return '<div class="stk" role="group" aria-label="' + esc((o.label || SETS[group].tab) + ' sticker looks') + '" data-stk-set="' + group + '"' + (o.pick ? ' data-stk-pick="1"' : '') + (o.type ? ' data-stk-type="' + esc(o.type) + '"' : '') + '>'
      + ids.map(function (id) {
        return '<button class="stk-c" type="button" data-stk="' + id + '"' + (o.pick ? ' aria-pressed="' + (id === o.picked) + '"' : '') + ' aria-label="' + esc(CV.NAMES[id] + ': ' + CV.ABOUT[id] + '. See it up close') + '">'
          + card(id) + '<b>' + esc(CV.NAMES[id]) + (id === def && o.pick ? ' <i>· ours</i>' : '') + '</b><small>' + esc(CV.ABOUT[id]) + '</small></button>';
      }).join('') + '</div>';
  }
  function tabs(sel) {
    return '<div class="stk-tabs" role="tablist" aria-label="Card types">' + ORDER.map(function (g) { return '<button class="stk-tab" type="button" role="tab" data-stk-tab="' + g + '" aria-selected="' + (g === sel) + '">' + esc(SETS[g].tab) + '</button>'; }).join('') + '</div>'
      + '<p class="stk-note" data-stk-note>' + esc(SETS[sel].note) + '</p>' + strip(sel);
  }
  function mount(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('[data-stickers]'), function (el) {
      if (el.dataset.stkDone) return; el.dataset.stkDone = '1';
      var g = el.dataset.stickers;
      el.innerHTML = g === 'all' ? tabs('card') : strip(g);
    });
  }

  // ---- up close
  var v = null, cur = null, back = null;
  function viewer() {
    if (v) return v;
    v = document.createElement('div'); v.className = 'stk-v'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', 'Sticker look');
    v.innerHTML = '<div class="stk-vb" data-stk-close></div><div class="stk-vin"><button class="stk-x" type="button" data-stk-close aria-label="Close">×</button>'
      + '<div class="stk-stage"><span class="stk-card stk-big"><img alt="" width="480" height="303"></span></div>'
      + '<div class="stk-nav"><button type="button" data-stk-step="-1" aria-label="Previous sticker">‹</button><span class="stk-count"></span><button type="button" data-stk-step="1" aria-label="Next sticker">›</button></div>'
      + '<h2 class="stk-name"></h2><p class="stk-about"></p><p>A matte vinyl sticker that covers the whole card. Taps work right through it, and your page looks the same whichever you pick.</p><div class="stk-acts"></div></div>';
    document.body.appendChild(v);
    var stage = v.querySelector('.stk-stage'), big = v.querySelector('.stk-big'), sx = null, dragged = false;
    var tilt = function (x, y) { big.style.setProperty('--ry', (x * 16).toFixed(1) + 'deg'); big.style.setProperty('--rx', (-y * 12).toFixed(1) + 'deg'); big.style.setProperty('--sx', (40 + x * 45).toFixed(0) + '%'); };
    var at = function (e) { var r = stage.getBoundingClientRect(); return [Math.max(-1, Math.min(1, (e.clientX - r.left) / r.width * 2 - 1)), Math.max(-1, Math.min(1, (e.clientY - r.top) / r.height * 2 - 1))]; };
    stage.addEventListener('pointerdown', function (e) { sx = e.clientX; dragged = false; stage.classList.add('drag'); var p = at(e); tilt(p[0], p[1]); });
    stage.addEventListener('pointermove', function (e) { if (sx === null && e.pointerType !== 'mouse') return; if (sx !== null && Math.abs(e.clientX - sx) > 6) dragged = true; var p = at(e); tilt(p[0], p[1]); });
    var end = function (e) {
      stage.classList.remove('drag'); tilt(0, 0);
      if (sx !== null && dragged && e && e.type === 'pointerup' && Math.abs(e.clientX - sx) > 70) step(e.clientX < sx ? 1 : -1);   // a swipe goes to the next one
      sx = null;
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end); stage.addEventListener('pointerleave', function () { if (sx === null) tilt(0, 0); });
    return v;
  }
  function show(set, id, opts) {
    viewer(); cur = { set: set, id: id, ids: CV.idsFor(set, !!opts.founder), pick: opts.pick, picked: opts.picked };
    paint();
    if (!v.classList.contains('on')) { back = document.activeElement; v.classList.add('on'); setTimeout(function () { var x = v.querySelector('.stk-acts .stk-go') || v.querySelector('.stk-x'); x.focus(); }, 60); }
  }
  function paint() {
    var id = cur.id, i = cur.ids.indexOf(id), big = v.querySelector('.stk-big');
    big.querySelector('img').src = CV.preview(id);
    if (!calm) { big.style.setProperty('--ry', '-9deg'); setTimeout(function () { big.style.setProperty('--ry', '0deg'); }, 30); }
    v.querySelector('.stk-count').textContent = (i + 1) + ' of ' + cur.ids.length;
    v.querySelector('.stk-name').textContent = CV.NAMES[id];
    v.querySelector('.stk-about').textContent = CV.ABOUT[id];
    v.querySelector('.stk-acts').innerHTML = cur.pick
      ? (id === cur.picked ? '<button class="stk-go" type="button" disabled>This is your sticker</button>' : '<button class="stk-go gold" type="button" data-stk-choose="' + id + '">Pick this sticker</button>')
      : SETS[cur.set].builds.map(function (b, n) { return '<a class="stk-go' + (n ? '' : ' gold') + '" href="/build/?type=' + b[0] + '&item=' + b[1] + '&cover=' + id + (b[1] === 'fun' ? '&on=card' : '') + '">' + esc(b[2]) + ' with ' + esc(CV.NAMES[id]) + '</a>'; }).join('');
  }
  function step(d) { if (!cur) return; var i = cur.ids.indexOf(cur.id); cur.id = cur.ids[(i + d + cur.ids.length) % cur.ids.length]; paint(); }
  function close() { if (!v || !v.classList.contains('on')) return; v.classList.remove('on'); cur = null; if (back && back.focus) back.focus(); }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : e.target.parentNode;
    var b = t.closest('[data-stk]');
    if (b) {
      var row = b.closest('[data-stk-set]'), founder = !!row.querySelector('[data-stk="founder"]');
      var picked = row.querySelector('[aria-pressed="true"]');
      return show(row.dataset.stkSet, b.dataset.stk, { pick: !!row.dataset.stkPick, picked: picked ? picked.dataset.stk : '', founder: founder });
    }
    var tb = t.closest('[data-stk-tab]');
    if (tb) {
      var box = tb.closest('[data-stickers]'), g = tb.dataset.stkTab; if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('[data-stk-tab]'), function (x) { x.setAttribute('aria-selected', String(x === tb)); });
      box.querySelector('[data-stk-note]').textContent = SETS[g].note;
      box.querySelector('.stk').outerHTML = strip(g);
      return;
    }
    if (!v || !v.contains(t)) return;
    if (t.closest('[data-stk-close]')) return close();
    var s = t.closest('[data-stk-step]'); if (s) return step(+s.dataset.stkStep);
    var ch = t.closest('[data-stk-choose]');
    if (ch) { var id = ch.dataset.stkChoose; close(); document.dispatchEvent(new CustomEvent('etchwell-sticker', { detail: { id: id } })); }
  });
  document.addEventListener('keydown', function (e) {
    if (!v || !v.classList.contains('on')) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'Tab') {   // keep focus inside while it's open
      var f = v.querySelectorAll('button:not([disabled]), a[href]'), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }, true);

  window.EtchwellStickers = { strip: strip, mount: mount, close: close, SETS: SETS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mount(); }); else mount();
})();
