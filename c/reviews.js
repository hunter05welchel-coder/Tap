// Real reviews from people with an Etchwell tag, shown only once the owner has approved them on the dev side.
//   <section data-reviews="" data-title="What customers say" hidden></section>   all of them
//   <div data-reviews="pettag" data-title="Reviews" data-max="3" hidden></div>    one product's
//   <p data-rating="pettag" hidden></p>                                           its stars and count, for a product card
// EtchwellReviews.mount(el) draws any of these added to the page later (a product's sheet).
// A box stays hidden when there's nothing to show, so no page ever shows an empty or made-up review section.
(function () {
  if (!document.querySelector('[data-reviews], [data-rating], #sheet')) return;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var STAR = '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.3L12 17.1l-5.7 3.1 1.2-6.3-4.7-4.4 6.4-.8z"/>';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var css = ''
    + '.rvw-sum { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 0 0 18px; color: var(--mute, #a8a296); }'
    + '.rvw-sum b { font: 500 30px/1 var(--serif, Georgia, serif); color: var(--ink, #f3efe6); }'
    + '.rvw-st { display: inline-flex; gap: 2px; vertical-align: middle; }'
    + '.rvw-st svg { width: 17px; height: 17px; fill: none; stroke: #e7c66d; stroke-width: 1.6; stroke-linejoin: round; }'
    + '.rvw-st svg.on { fill: #e7c66d; }'
    + '.rvw { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); }'
    + '.rvw-i { margin: 0; padding: 18px 18px 16px; border: 1px solid rgba(255, 255, 255, .08); border-radius: 18px; background: rgba(255, 255, 255, .025); }'
    + '.rvw-i blockquote { margin: 10px 0 12px; font-size: 16px; line-height: 1.55; overflow-wrap: anywhere; white-space: pre-wrap; }'
    + '.rvw-i figcaption { font-size: 14px; color: var(--mute, #a8a296); }'
    + '.rvw-i figcaption b { color: var(--ink, #f3efe6); font-weight: 600; }'
    + '.rvw-re { margin: 12px 0 0; padding-left: 12px; border-left: 2px solid rgba(207, 169, 83, .45); font-size: 14px; color: var(--mute, #a8a296); }'
    + '.rvw-more { margin-top: 14px; }'
    + '[data-rating] { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; font-size: 13px; color: var(--mute, #a8a296); }'
    + '[data-rating][hidden] { display: none; }'
    + '[data-rating] .rvw-st svg { width: 14px; height: 14px; }';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function stars(n) { var h = ''; for (var i = 1; i <= 5; i++) h += '<svg viewBox="0 0 24 24" class="' + (i <= n ? 'on' : '') + '">' + STAR + '</svg>'; return '<span class="rvw-st" role="img" aria-label="' + n + ' out of 5 stars">' + h + '</span>'; }
  function one(r, showProduct) {
    var d = new Date(r.at);
    return '<figure class="rvw-i">' + stars(r.stars) + '<blockquote>' + esc(r.text) + '</blockquote><figcaption><b>' + esc(r.name) + '</b>' + (showProduct && r.productName ? ' · ' + esc(r.productName) : '') + ' · ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + '</figcaption>'
      + (r.reply ? '<p class="rvw-re">Our reply: ' + esc(r.reply) + '</p>' : '') + '</figure>';
  }
  function draw(el, all) {
    var product = el.getAttribute('data-reviews'), list = product ? all.filter(function (r) { return r.product === product; }) : all, max = +el.getAttribute('data-max') || 6;
    if (!list.length) { el.hidden = true; return; }
    var avg = Math.round(list.reduce(function (a, r) { return a + r.stars; }, 0) / list.length * 10) / 10, title = el.getAttribute('data-title') || 'What customers say';
    var inner = '<h2' + (product ? ' class="rvw-h"' : '') + '>' + esc(title) + '</h2><p class="rvw-sum"><b>' + avg.toFixed(1) + '</b>' + stars(Math.round(avg)) + '<span>from ' + list.length + (list.length === 1 ? ' review' : ' reviews') + '</span></p>'
      + '<div class="rvw">' + list.slice(0, max).map(function (r) { return one(r, !product); }).join('') + '</div>'
      + (list.length > max ? '<button class="btn line sm rvw-more" type="button">Show all ' + list.length + '</button>' : '');
    var wrap = el.querySelector('.wrap') || el; wrap.innerHTML = inner; el.hidden = false;
    var more = wrap.querySelector('.rvw-more');
    if (more) more.addEventListener('click', function () { wrap.querySelector('.rvw').innerHTML = list.map(function (r) { return one(r, !product); }).join(''); more.remove(); });
  }
  function rating(el, all) {
    var list = all.filter(function (r) { return r.product === el.getAttribute('data-rating'); });
    if (!list.length) { el.hidden = true; return; }
    var avg = list.reduce(function (a, r) { return a + r.stars; }, 0) / list.length;
    el.innerHTML = stars(Math.round(avg)) + '<span>' + (Math.round(avg * 10) / 10).toFixed(1) + ' · ' + list.length + (list.length === 1 ? ' review' : ' reviews') + '</span>'; el.hidden = false;
  }
  var got = fetch('/api/reviews', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { reviews: [] }; }).catch(function () { return { reviews: [] }; }).then(function (j) { return j.reviews || []; });
  function mount(root) {
    return got.then(function (all) {
      Array.prototype.forEach.call(root.querySelectorAll('[data-reviews]'), function (el) { draw(el, all); });
      Array.prototype.forEach.call(root.querySelectorAll('[data-rating]'), function (el) { rating(el, all); });
    });
  }
  window.EtchwellReviews = { mount: mount };
  mount(document);
})();
