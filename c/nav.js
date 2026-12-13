// The Etchwell site menu. The E logo in the header (the element marked data-brand) opens a menu of every page,
// and inner pages get a back button (body data-back="/where-to-go-if-there's-no-history"). One file, its own styles.
(function () {
  'use strict';
  var brand = document.querySelector('[data-brand]');
  if (!brand) return;
  var PHONE = '386 631 4592', SMS = '3866314592';
  var here = location.pathname.replace(/index\.html$/, '');
  var PAGES = [
    ['/', 'Home', 'What we do'],
    ['/shop/', 'Products', 'Cards, tags, bands and stands'],
    ['/deals/', 'Deals', 'What’s on sale'],
    ['/plans/', 'Plans', 'Etchwell Unlimited, Shop plan, Tag care'],
    ['/build/', 'Build your card', 'Make yours in a few minutes'],
    ['/s/', 'Try a sample card', 'See a real page and its looks'],
    ['/account/', 'Your account', 'Tags, orders, plans and alerts'],
    ['/help/', 'Questions', 'Answers to what people ask'],
    ['/contact/', 'Contact us', 'Ask us anything']
  ];
  var css = ''
    + '.sn-brand{display:inline-flex;align-items:center;gap:10px;min-height:46px;margin:0 auto 0 0;padding:4px 10px 4px 4px;border:0;border-radius:14px;background:none;color:inherit;font:inherit;cursor:pointer;text-decoration:none;-webkit-tap-highlight-color:transparent;transition:background .2s}'
    + '.sn-brand:hover{background:rgba(207,169,83,.08)}'
    + '.sn-brand:focus-visible,.sn-back:focus-visible,.sn-menu a:focus-visible,.sn-menu button:focus-visible{outline:2px solid #f0dca0;outline-offset:2px}'
    + '.sn-brand img{width:34px;height:34px;display:block;flex:none}'
    + '.sn-brand b{font:600 16px/1 "Cormorant Garamond",Georgia,serif;letter-spacing:.3em;color:#f0dca0;white-space:nowrap}'
    + '.sn-chev{width:14px;height:14px;flex:none;fill:none;stroke:#cfa953;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;transition:transform .3s cubic-bezier(.2,.8,.2,1)}'
    + '.sn-brand[aria-expanded="true"] .sn-chev{transform:rotate(180deg)}'
    + '.sn-back{flex:none;display:inline-grid;place-items:center;width:42px;height:42px;margin-right:2px;border:1px solid rgba(207,169,83,.26);border-radius:50%;background:rgba(255,255,255,.02);color:#f0dca0;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .15s,border-color .2s}'
    + '.sn-back:active{transform:scale(.92)}.sn-back svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
    + '.sn-scrim{position:fixed;top: 0; right: 0; bottom: 0; left: 0;z-index:90;background:rgba(5,5,6,.55);opacity:0;pointer-events:none;transition:opacity .25s}'
    + '.sn-scrim.on{opacity:1;pointer-events:auto}'
    + '.sn-menu{position:fixed;z-index:91;left:12px;right:12px;max-width:380px;max-height:calc(100vh - 90px);overflow:auto;padding:8px;border:1px solid rgba(207,169,83,.28);border-radius:20px;background:linear-gradient(170deg,#19181b,#101012);box-shadow:0 30px 60px -20px rgba(0,0,0,.9),0 0 0 1px rgba(0,0,0,.4);font-family:"Jost","Avenir Next",system-ui,sans-serif;opacity:0;transform:translateY(-8px) scale(.98);transform-origin:20px 0;pointer-events:none;visibility:hidden;transition:opacity .22s,transform .28s cubic-bezier(.2,.8,.2,1),visibility 0s .28s}'
    + '.sn-menu.on{opacity:1;transform:none;pointer-events:auto;visibility:visible;transition:opacity .22s,transform .28s cubic-bezier(.2,.8,.2,1),visibility 0s}'
    + '.sn-menu a{display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 12px;border-radius:13px;color:#f3ebda;text-decoration:none;transition:background .15s}'
    + '.sn-menu a:hover,.sn-menu a:active{background:rgba(207,169,83,.09)}'
    + '.sn-menu a[aria-current="page"]{background:rgba(207,169,83,.13)}'
    + '.sn-menu a span{flex:1;min-width:0}.sn-menu b{display:block;font-weight:500;font-size:16.5px}.sn-menu small{display:block;color:#aba28f;font-size:13.5px;line-height:1.35}'
    + '.sn-menu i{flex:none;padding:3px 9px;border-radius:999px;background:rgba(207,169,83,.18);color:#f0dca0;font-size:12.5px;font-style:normal;white-space:nowrap}'
    + '.sn-menu hr{margin:6px 10px;border:0;border-top:1px solid rgba(255,255,255,.07)}'
    + '.sn-menu .sn-call{min-height:48px}.sn-menu .sn-call b{font-size:15.5px;color:#f0dca0}'
    + '@media (min-width:700px){.sn-menu{right:auto;width:360px}}'
    + '@media (max-width:420px){.sn-brand{gap:8px;padding-right:6px}.sn-brand b{font-size:14.5px;letter-spacing:.2em}.sn-back+.sn-brand img{width:30px;height:30px}}'
    + '@media (max-width:350px){.sn-back+.sn-brand b{display:none}}'
    + '@media (prefers-reduced-motion:reduce){.sn-menu,.sn-menu.on,.sn-scrim,.sn-chev{transition:none}}'
    // the announcement bar and the live count, across the top of every page
    + '.sn-ann{position:relative;z-index:31;display:flex;align-items:center;justify-content:center;gap:10px;padding:9px 46px 9px 16px;background:linear-gradient(90deg,#2a2210,#3a2e12,#2a2210);border-bottom:1px solid rgba(207,169,83,.3);color:#f3ebda;font:500 14.5px/1.35 Jost,"Avenir Next",system-ui,sans-serif;text-align:center}'
    + '.sn-ann a{color:#f0dca0;text-decoration:underline;text-underline-offset:3px}'
    + '.sn-ann .sn-x{position:absolute;right:6px;top:50%;width:36px;height:36px;margin-top:-18px;border:0;border-radius:50%;background:none;color:#cfa953;font:20px/1 sans-serif;cursor:pointer}'
    + '.sn-live{display:inline-flex;align-items:center;gap:7px;color:#aba28f;font-size:13.5px;white-space:nowrap}'
    + '.sn-live i{width:7px;height:7px;border-radius:50%;background:#6fcf8e;box-shadow:0 0 0 3px rgba(111,207,142,.2);animation:sn-pulse 2s infinite}'
    + '@keyframes sn-pulse{50%{box-shadow:0 0 0 6px rgba(111,207,142,0)}}'
    + '@media (prefers-reduced-motion:reduce){.sn-live i{animation:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // the brand becomes a button that opens the menu
  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'sn-brand'; btn.id = 'sn-brand';
  btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'sn-menu');
  btn.setAttribute('aria-label', 'Etchwell menu');
  var logo = (brand.querySelector('img') || {}).getAttribute ? brand.querySelector('img').getAttribute('src') : '/c/img/etchwell.svg';
  btn.innerHTML = '<img src="' + logo + '" alt=""><b>ETCHWELL</b><svg class="sn-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  brand.parentNode.replaceChild(btn, brand);

  // inner pages: a back button that goes where they came from, or up to the page above
  var up = document.body.getAttribute('data-back');
  if (up) {
    var back = document.createElement('button');
    back.type = 'button'; back.className = 'sn-back'; back.setAttribute('aria-label', 'Back');
    back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
    back.addEventListener('click', function () { goBack(up); });
    btn.parentNode.insertBefore(back, btn);
  }

  var scrim = document.createElement('div'); scrim.className = 'sn-scrim';
  var menu = document.createElement('nav'); menu.className = 'sn-menu'; menu.id = 'sn-menu'; menu.setAttribute('aria-label', 'Etchwell pages');
  menu.innerHTML = PAGES.map(function (p) {
    return '<a href="' + p[0] + '"' + (here === p[0] ? ' aria-current="page"' : '') + ' data-p="' + p[0] + '"><span><b>' + p[1] + '</b><small>' + p[2] + '</small></span></a>';
  }).join('') + '<hr><a class="sn-call" href="tel:' + SMS + '"><span><b>Call or text: ' + PHONE + '</b><small>Questions, changes and plans. To order, use Build your card</small></span></a>';
  document.body.appendChild(scrim); document.body.appendChild(menu);

  function place() { var r = btn.getBoundingClientRect(); menu.style.top = Math.round(r.bottom + 8) + 'px'; if (innerWidth >= 700) menu.style.left = Math.max(12, Math.round(r.left)) + 'px'; }
  function open() {
    place(); menu.classList.add('on'); scrim.classList.add('on'); btn.setAttribute('aria-expanded', 'true');
    var first = menu.querySelector('a'); if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 60);
  }
  function close(focusBack) { menu.classList.remove('on'); scrim.classList.remove('on'); btn.setAttribute('aria-expanded', 'false'); if (focusBack) btn.focus({ preventScroll: true }); }
  btn.addEventListener('click', function () { menu.classList.contains('on') ? close(false) : open(); });
  scrim.addEventListener('click', function () { close(false); });
  document.addEventListener('keydown', function (e) {
    if (!menu.classList.contains('on')) return;
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      var links = Array.prototype.slice.call(menu.querySelectorAll('a')), i = links.indexOf(document.activeElement);
      e.preventDefault(); links[(i + (e.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length].focus();
    }
  });
  menu.addEventListener('click', function (e) { var a = e.target.closest('a'); if (a && a.getAttribute('aria-current') === 'page') { e.preventDefault(); close(false); scrollTo({ top: 0, behavior: 'smooth' }); } });
  addEventListener('resize', function () { if (menu.classList.contains('on')) place(); });
  addEventListener('pageshow', function () { close(false); });

  // what's live: how many things are on sale, and whether they're logged in
  if (/^https?:/.test(location.protocol)) {
    fetch('/api/products', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var n = j && j.products ? j.products.filter(function (p) { return p.was != null; }).length : 0;
      if (n) { var a = menu.querySelector('[data-p="/deals/"]'); a.insertAdjacentHTML('beforeend', '<i>' + n + ' on sale</i>'); }
    }).catch(function () { });
    fetch('/api/account/me', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var a = menu.querySelector('[data-p="/account/"]');
      if (!(j && j.me)) { a.querySelector('b').textContent = 'Log in'; a.querySelector('small').textContent = 'Or make an account to track your tags'; }
    }).catch(function () { });
  }

  // Back: to the page they came from on this site, or to the page above when they arrived straight here.
  function goBack(fallback) {
    var fromHere = document.referrer && document.referrer.indexOf(location.origin + '/') === 0 && document.referrer !== location.href;
    if (fromHere && history.length > 1) history.back(); else location.href = fallback;
  }
  window.EtchwellNav = { back: goBack, open: open, close: close };

  // A friend's link (?ref=CODE): kept on this phone, so their discount is waiting in Build your card.
  var ref = /[?&]ref=([A-Za-z0-9-]{3,24})/.exec(location.search);
  if (ref) try { localStorage.setItem('ew.ref', ref[1].toUpperCase()); } catch (e) { }
  // What the site is saying today: the announcement, whether ordering is open, and how many are here (shown at 5 or
  // more). Other scripts on the page (Build your card) share the same answer through window.EtchwellSite.
  var site = window.EtchwellSite = fetch('/api/site', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
  site.then(function (s) {
    // wording that changes once paying by card is switched on
    if (s.payOnline) Array.prototype.forEach.call(document.querySelectorAll('[data-online]'), function (el) { el.textContent = el.getAttribute('data-online'); });
    if (s.store) Array.prototype.forEach.call(document.querySelectorAll('[data-store]'), function (el) { el.innerHTML = el.getAttribute('data-store'); });   // the online store is on: card at checkout, cash through local orders
    var a = s.announce, live = s.live >= 5 ? s.live : 0, key = a ? 'ew.ann.' + a.text.length + '.' + a.text.slice(0, 24) : '';
    try { if (a && localStorage.getItem(key) === '1') a = null; } catch (e) { }
    if (!a && !live) return;
    var bar = document.createElement('div'); bar.className = 'sn-ann'; bar.setAttribute('role', 'status');
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var safe = a && a.link && (/^\/[^\s]*$/.test(a.link) || /^https:\/\//.test(a.link)) ? a.link : '';
    bar.innerHTML = (a ? '<span>' + (safe ? '<a href="' + esc(safe) + '">' + esc(a.text) + '</a>' : esc(a.text)) + '</span>' : '')
      + (live ? '<span class="sn-live"><i aria-hidden="true"></i>' + live + ' people looking around now</span>' : '')
      + (a ? '<button class="sn-x" type="button" aria-label="Hide this message">×</button>' : '');
    if (!a) bar.style.paddingRight = '16px';
    document.body.insertBefore(bar, document.body.firstChild);
    var x = bar.querySelector('.sn-x');
    if (x) x.addEventListener('click', function () { try { localStorage.setItem(key, '1'); } catch (e) { } if (live) { bar.innerHTML = '<span class="sn-live"><i aria-hidden="true"></i>' + live + ' people looking around now</span>'; bar.style.paddingRight = '16px'; } else bar.remove(); });
  });
  // Saying hello every 30 seconds while the page is open, so the dev side can see who's on the site. Nothing about
  // the person is sent: a random id for this tab and the page's address. The team's own devices stay out of the count.
  var pid = ''; try { pid = sessionStorage.getItem('ew.pid') || ''; if (!pid) { pid = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('ew.pid', pid); } } catch (e) { pid = Math.random().toString(36).slice(2) + Date.now().toString(36); }
  var team = false; try { team = !!localStorage.getItem('ew.key'); } catch (e) { }   // our own phones and computers (signed in to the dev side) don't count as visitors
  var hello = function () { if (team || document.visibilityState === 'hidden') return; fetch('/api/presence', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: pid, page: location.pathname }) }).then(function (r) { return r.text(); }).catch(function () { }); };
  hello(); setInterval(hello, 30000); document.addEventListener('visibilitychange', hello);
  // the owner's dev buttons, only fetched on a device that has signed in to the dev side
  try { if (localStorage.getItem('ew.key')) { var dd = document.createElement('script'); dd.src = '/c/devdock.js'; document.head.appendChild(dd); } } catch (e) { }
})();
