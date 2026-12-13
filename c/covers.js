// Printed covers for card-shaped products: a vinyl sticker over the plain black card, in a style made for its type.
// Every card comes with one; customers pick from their type's set, or keep the default. Etchwell orders the print
// files (c/covers/print/<id>.png, 85.6 x 54 mm at 600 dpi) from the sticker shop on the dev side, under Covers.
// The worker keeps the same ids in worker/index.js (COVER_GROUPS); change both together.
(function (root) {
  var GROUPS = {
    card: { label: 'The Card', ids: ['onyx', 'ivory', 'slate', 'sunset'] },
    shop: { label: 'Shop', ids: ['counter', 'cafe', 'neonsign'] },
    emergency: { label: 'Emergency', ids: ['alert', 'hivis', 'discreet'] },
    fun: { label: 'Just for fun', ids: ['holo', 'donttap', 'synth'] }
  };
  var NAMES = { founder: 'Founder', onyx: 'Onyx', ivory: 'Ivory', slate: 'Slate', sunset: 'Sunset', counter: 'Counter', cafe: 'Café', neonsign: 'Neon sign', alert: 'Alert red', hivis: 'High-vis', discreet: 'Discreet', holo: 'Holographic', donttap: 'Do not tap', synth: 'Synthwave' };
  var ABOUT = {
    founder: 'Your own: black and gold, with etchwelltap.com and its QR code',
    onyx: 'Black with fine gold lines', ivory: 'Warm ivory, black ink', slate: 'Brushed slate and silver', sunset: 'Bright and social',
    counter: 'Bold, easy to spot on a counter', cafe: 'Warm and friendly', neonsign: 'A neon sign look',
    alert: 'Red and white, seen in a second', hivis: 'High-visibility yellow', discreet: 'Dark, with a red edge',
    holo: 'Holographic colours', donttap: 'Reverse psychology', synth: 'Retro neon'
  };
  // the cover a card gets when nobody picks one
  var DEFAULT = { b: 'onyx', s: 'sunset', r: 'counter', m: 'alert', u: 'holo' };
  var GROUP_OF_TYPE = { b: 'card', s: 'card', r: 'shop', m: 'emergency', u: 'fun' };
  var CARD_ITEMS = { card: 1, counterset: 5, lifeline: 1 };   // how many cards (so covers) one of each item is
  // Which set of covers an order can have, or null when what they ordered isn't a card.
  function groupFor(type, item, on) {
    if (!(type in GROUP_OF_TYPE)) return null;
    if (item === 'fun') return on === 'card' ? 'fun' : null;
    return CARD_ITEMS[item] ? GROUP_OF_TYPE[type] : null;
  }
  // The Founder cover is the owner's own card design: only his account is offered it, and it's his default.
  function idsFor(g, founder) { return founder && g === 'card' ? ['founder'].concat(GROUPS[g].ids) : GROUPS[g].ids; }
  function pick(type, item, on, wanted, founder) {
    if (wanted === 'aurora') wanted = 'sunset';   // the old name for Sunset
    var g = groupFor(type, item, on); if (!g) return null;
    if (founder && g === 'card' && (wanted === 'founder' || !wanted)) return 'founder';
    return GROUPS[g].ids.indexOf(wanted) >= 0 ? wanted : GROUPS[g].ids.indexOf(DEFAULT[type]) >= 0 ? DEFAULT[type] : GROUPS[g].ids[0];
  }
  function perItem(item) { return CARD_ITEMS[item] || 1; }
  var api = { idsFor: idsFor, GROUPS: GROUPS, NAMES: NAMES, ABOUT: ABOUT, DEFAULT: DEFAULT, groupFor: groupFor, pick: pick, perItem: perItem,
    preview: function (id) { return '/c/covers/' + id + '.webp'; }, print: function (id) { return '/c/covers/print/' + id + '.png'; } };
  root.EtchwellCovers = api;
})(typeof window !== 'undefined' ? window : this);
