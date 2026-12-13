// The owner's dev buttons on the public site. They appear only when this browser is signed in to the owner's own
// customer account AND holds the owner's dev key (saved when he signs in to /dev on this device), so nobody else
// ever sees them and they reveal nothing on their own: everything they open still goes through the dev key.
// What they give him: a dock with live numbers, a slide-out panel with the dev side in it, "open in dev" buttons on
// pages that show a record (pages add them through window.EtchwellDev), and Edit buttons on prices.
(function () {
  'use strict';
  if (window.EtchwellDev || window.parent !== window || !/^https?:/.test(location.protocol)) return;
  var key = null; try { key = localStorage.getItem('ew.key'); } catch (e) { }
  if (!key) return;
  var DEV = window.EtchwellDev = { on: false, open: open, chip: chip };
  var panel, frame, scrim, dock, dirty = false, timer;
  var get = function (path, auth) { return fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: auth ? { authorization: 'Bearer ' + key } : {} }).then(function (r) { return r.ok ? r.json() : null; }); };
  Promise.all([get('/api/account/me'), get('/api/me', true)]).then(function (r) {
    if (!(r[0] && r[0].me && r[0].me.founder && r[1] && r[1].me && r[1].me.role === 'owner')) return;
    enable();
  }).catch(function () { });

  // a small "open in dev" button a page can drop next to a record
  function chip(target, label) { return DEV.on ? '<button class="ewdev-chip" type="button" data-ewdev="' + target + '">' + (label || 'Dev') + '</button>' : ''; }

  function enable() {
    DEV.on = true;
    var css = ''
      + '.ewdev-chip{display:inline-flex;align-items:center;gap:4px;min-height:30px;padding:0 10px;border:1px solid rgba(240,220,160,.55);border-radius:999px;background:rgba(14,14,15,.88);color:#f0dca0;font:600 12.5px/1 "Jost",system-ui,sans-serif;letter-spacing:.04em;cursor:pointer;-webkit-tap-highlight-color:transparent}'
      + '.ewdev-chip::before{content:"";width:6px;height:6px;border-radius:50%;background:#6fcf8e}'
      + '.ewdev-dock{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom) + var(--lift,0px));z-index:80;transition:bottom .25s,opacity .2s;display:flex;align-items:center;gap:4px;max-width:calc(100vw - 24px);padding:5px;border:1px solid rgba(207,169,83,.45);border-radius:999px;background:rgba(12,12,13,.92);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 14px 30px -14px #000;font-family:"Jost",system-ui,sans-serif;overflow-x:auto;scrollbar-width:none}'
      + '.ewdev-dock::-webkit-scrollbar{display:none}'
      + '.ewdev-dock button{flex:none;display:inline-flex;align-items:center;gap:5px;min-height:36px;padding:0 10px;border:0;border-radius:999px;background:rgba(255,255,255,.06);color:#f3ebda;font:500 13.5px/1 inherit;white-space:nowrap;cursor:pointer}'
      + '.ewdev-dock button b{color:#f0dca0;font-weight:600}'
      + '.ewdev-dock .ewdev-main{background:linear-gradient(135deg,#f0dca0,#cfa953 55%,#a57f2b);color:#17130a;font-weight:700;letter-spacing:.12em}'
      + '.ewdev-dock .hot b{color:#ffb4a8}'
      + '.ewdev-dock .ewdev-fold{min-width:36px;padding:0;justify-content:center;color:#b9ad95;font-size:18px}'
      + '.ewdev-dock.small button:not(.ewdev-main):not(.ewdev-fold){display:none}'
      + '.ewdev-dock.away{opacity:0;pointer-events:none}'
      + '.ewdev-scrim{position:fixed;top: 0; right: 0; bottom: 0; left: 0;z-index:95;background:rgba(5,5,6,.5);opacity:0;pointer-events:none;transition:opacity .25s}'
      + '.ewdev-scrim.on{opacity:1;pointer-events:auto}'
      + '.ewdev-panel{position:fixed;top:0;right:0;bottom:0;z-index:96;width:min(460px,100vw);display:flex;flex-direction:column;background:#0b0b0c;border-left:1px solid rgba(207,169,83,.35);box-shadow:-30px 0 60px -30px #000;transform:translateX(105%);transition:transform .35s cubic-bezier(.2,.8,.2,1)}'
      + '.ewdev-panel.on{transform:none}'
      + '.ewdev-head{display:flex;align-items:center;gap:8px;min-height:52px;padding:6px 8px 6px 14px;border-bottom:1px solid rgba(255,255,255,.08);font:600 13px/1 "Jost",system-ui,sans-serif;letter-spacing:.14em;color:#f0dca0}'
      + '.ewdev-head span{margin-right:auto}'
      + '.ewdev-head a,.ewdev-head button{display:inline-flex;align-items:center;min-height:40px;padding:0 12px;border:1px solid rgba(207,169,83,.3);border-radius:12px;background:none;color:#f0dca0;font:500 14px/1 "Jost",system-ui,sans-serif;letter-spacing:0;text-decoration:none;cursor:pointer}'
      + '.ewdev-panel iframe{flex:1;width:100%;border:0;background:#0b0b0c}'
      + '@media (prefers-reduced-motion:reduce){.ewdev-panel,.ewdev-scrim{transition:none}}';
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

    dock = document.createElement('div'); dock.className = 'ewdev-dock'; dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', 'Dev');
    dock.innerHTML = '<button class="ewdev-main" type="button" data-ewdev="go=today" aria-label="Open the dev side">DEV</button>'
      + '<button type="button" data-ewdev="go=requests" data-n="req"><b>–</b> new</button>'
      + '<button type="button" data-ewdev="go=covers" data-n="cov"><b>–</b> <span>stickers</span></button>'
      + '<button type="button" data-ewdev="go=money" data-n="took"><b>–</b> today</button>'
      + (context() ? '<button type="button" data-ewdev="' + context()[0] + '">' + context()[1] + '</button>' : '')
      + '<button class="ewdev-fold" type="button" aria-label="Fold the dev buttons away" aria-expanded="true">&#8249;</button>';
    document.body.appendChild(dock);
    var fold = dock.querySelector('.ewdev-fold'), small = false;
    try { small = localStorage.getItem('ew.dockSmall') === '1'; } catch (e) { }
    var setSmall = function (on) { small = on; dock.classList.toggle('small', on); fold.innerHTML = on ? '&#8250;' : '&#8249;'; fold.setAttribute('aria-expanded', String(!on)); fold.setAttribute('aria-label', on ? 'Show the dev buttons' : 'Fold the dev buttons away'); try { localStorage.setItem('ew.dockSmall', on ? '1' : '0'); } catch (e) { } };
    setSmall(small);
    fold.addEventListener('click', function () { setSmall(!small); });
    // room at the end of the page so the dock never sits on the last thing there
    var pb = parseFloat(getComputedStyle(document.body).paddingBottom) || 0; document.body.style.paddingBottom = (pb + 64) + 'px';
    place(); setInterval(place, 350); addEventListener('resize', place); addEventListener('scroll', place, { passive: true });

    scrim = document.createElement('div'); scrim.className = 'ewdev-scrim';
    panel = document.createElement('aside'); panel.className = 'ewdev-panel'; panel.setAttribute('aria-label', 'Dev side'); panel.setAttribute('aria-hidden', 'true');
    panel.innerHTML = '<div class="ewdev-head"><span>DEV SIDE</span><a href="/dev/" target="_blank" rel="noopener">Open full</a><button type="button" data-ewclose aria-label="Close the dev side">Close</button></div>';
    document.body.appendChild(scrim); document.body.appendChild(panel);
    scrim.addEventListener('click', close);
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ewdev]'); if (b) { e.preventDefault(); e.stopPropagation(); if (window.EtchwellNav) EtchwellNav.close(false); return open(b.getAttribute('data-ewdev')); }
      if (e.target.closest('[data-ewclose]')) close();
    }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panel.classList.contains('on')) close(); });
    addEventListener('message', function (e) { if (e.origin === location.origin && e.data && e.data.ew === 'changed') dirty = true; });

    // the site menu gets a way in too
    var menu = document.querySelector('.sn-menu');
    if (menu) menu.insertAdjacentHTML('afterbegin', '<a href="/dev/" data-ewdev="go=today"><span><b>Dev side</b><small>Only you see this</small></span><i>DEV</i></a>');

    glance(); timer = setInterval(function () { if (!document.hidden) glance(); }, 60000);
    document.dispatchEvent(new Event('etchwell-dev'));   // pages add their own "open in dev" and Edit buttons
  }

  // Keep clear of the page's own bottom bars: a short bar (the order form's Next) lifts the dock above it, and a
  // tall sheet or overlay that covers its corner hides it until it closes.
  function place() {
    if (!dock || document.hidden) return;
    var H = innerHeight, lift = 0, away = false, els = document.querySelectorAll('body > *, body > * > *, body > * > * > *');
    for (var i = 0; i < els.length; i++) {
      var el = els[i]; if (el === dock || el === panel || el === scrim || dock.contains(el)) continue;
      var cs = getComputedStyle(el); if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05 || cs.pointerEvents === 'none') continue;
      var r = el.getBoundingClientRect(); if (r.height < 4 || r.bottom < H - 70 || r.top >= H - 2 || r.left > 300 || r.right < 12) continue;
      if (r.height > H * .3) { away = true; break; }
      lift = Math.max(lift, H - r.top);
    }
    dock.style.setProperty('--lift', lift + 'px'); dock.classList.toggle('away', away);
  }
  // what this page is about, for a "This card" button on a customer's card page
  function context() {
    var k = /^\/c\/?$/.test(location.pathname) && /[?&]k=([A-Z0-9]{10})\b/.exec(location.search);
    return k ? ['open=card:' + k[1], 'This card'] : null;
  }
  function glance() {
    var day = new Date(); day.setHours(0, 0, 0, 0);
    get('/api/glance?since=' + day.getTime(), true).then(function (g) {
      if (!g) return;
      var put = function (n, v, hot) { var b = dock.querySelector('[data-n="' + n + '"]'); b.querySelector('b').textContent = v; b.classList.toggle('hot', !!hot); };
      put('req', g.newRequests, g.newRequests > 0); put('cov', g.coversToOrder, g.coversToOrder > 0); dock.querySelector('[data-n="cov"] span').textContent = g.coversToOrder === 1 ? 'sticker' : 'stickers';
      put('took', '$' + (g.takenToday % 100 ? (g.takenToday / 100).toFixed(2) : g.takenToday / 100));
    }).catch(function () { });
  }
  function open(target) {
    if (!panel) return;
    if (!frame) { frame = document.createElement('iframe'); frame.title = 'Etchwell dev side'; frame.src = '/dev/#' + target; panel.appendChild(frame); }
    else try { frame.contentWindow.location.hash = target; } catch (e) { frame.src = '/dev/#' + target; }
    panel.classList.add('on'); scrim.classList.add('on'); panel.setAttribute('aria-hidden', 'false'); document.documentElement.style.overflow = 'hidden';
  }
  function close() {
    panel.classList.remove('on'); scrim.classList.remove('on'); panel.setAttribute('aria-hidden', 'true'); document.documentElement.style.overflow = '';
    if (dirty) { dirty = false; setTimeout(function () { location.reload(); }, 250); }   // prices or orders changed: show the page as it is now
    else glance();
  }
})();
