// Builds shop/index.html, the Etchwell products page. Run: node build.js
const fs = require('fs');
const PHONE = '3866314592';
const groups = [
  { id: 'cards', title: 'Cards', intro: 'A black card for your wallet. One tap on any phone opens your own page.', items: [
    { name: 'The Card', id: 'card', build: '', price: '$25', unit: 'one card', what: 'Your business or social card. Contact details, every social, and a Save contact button, on a page in the look you choose.',
      uses: ['Hand it over in place of a paper card that gets thrown away', 'One tap saves you to their contacts', 'All your socials in one place for whoever you meet', 'Team deal: $3 off each card at 5 or more, $5 off each at 10'] },
    { name: 'The Counter Set', id: 'counterset', build: 'r', price: '$75', unit: 'five cards', what: 'Five cards for a shop, salon or cafe, each opening the same page for your customers.',
      uses: ['Customers tap to leave a Google review while they are still happy', 'Menu, price list, Wi-Fi and directions without printing anything', 'One at the till, one on each table'] },
    { name: 'The Lifeline', id: 'lifeline', build: 'm', price: '$15', unit: 'one card', what: 'An emergency card. Allergies, conditions, medication and the people to call, readable in seconds by anyone who taps it.',
      uses: ['In a wallet for anyone with an allergy or a condition', 'For an older relative who lives alone', 'In a child\'s school bag, with a parent\'s number'] }
  ] },
  { id: 'tags', title: 'Fobs, bands and keychains', intro: 'The same idea in something you already carry or wear.', items: [
    { name: 'Pet tag', id: 'pettag', build: 'p', price: '$15', unit: 'one tag', what: 'A fob for the collar. Whoever finds your pet taps it and can call or text you straight away.',
      uses: ['Shows your pet\'s name and photo, so a stranger can calm them', 'Room for what a finder should know, like medication', 'Change your number later without buying a new tag'] },
    { name: 'Tip band', id: 'tipband', build: 't', price: '$20', unit: 'one band', what: 'A wristband that opens your Cash App, Venmo or PayPal when a customer taps it.',
      uses: ['Bartenders and servers, for customers who carry no cash', 'Barbers, stylists and nail techs at the chair', 'Musicians and street performers between songs'] },
    { name: 'If-found fob', id: 'iffound', build: 'f', price: '$12', unit: 'or three for $30', what: 'A fob for keys, bags and luggage. A finder taps it and can reach you, with no name or address printed on it.',
      uses: ['Keys, where an address on the ring would be a risk', 'Suitcases and travel bags', 'A laptop bag, camera bag or instrument case'] },
    { name: 'Emergency bracelet', id: 'bracelet', build: 'm', price: '$15', unit: 'one bracelet', what: 'The Lifeline card as a wristband, for when you have no wallet on you.',
      uses: ['Runners, cyclists and hikers out alone', 'Anyone with an allergy, diabetes, epilepsy or a heart condition', 'An older relative who might not be able to explain'] },
    { name: 'Business fob', id: 'bizfob', build: 'b', price: '$20', unit: 'one fob', what: 'Your business card on your keys, so you always have it with you.',
      uses: ['Tradespeople who are never at a desk', 'Estate agents, car sales and anyone who meets people on the move', 'A back-up for the day you forget your cards'] },
    { name: 'Social band', id: 'socialband', build: 's', price: '$15', unit: 'one band', what: 'A wristband that shares your Instagram, TikTok or any link with a tap.',
      uses: ['Festivals and nights out, where typing a username is a pain', 'Creators and DJs meeting followers in person', 'Team bands for a club, gym or event'] },
    { name: 'Gift keychain', id: 'gift', build: 'g', price: '$20', unit: 'one keychain', what: 'A keepsake that opens a message, a photo and a song or video when it is tapped.',
      uses: ['Birthdays, anniversaries and Valentine\'s Day', 'Mother\'s Day or Father\'s Day, with a photo of the kids', 'A message for someone moving away'] }
  ] },
  { id: 'fun', title: 'Just for fun', intro: 'Any link you like, on whatever you carry. Pick a fob, bracelet, sticker or card.', items: [
    { name: 'Fun tag', id: 'fun', build: 'u', price: '$15', unit: 'fob, bracelet, sticker or card', what: 'Paste a share link and a tap opens it: your song, a playlist, a video, anything. Or pick a Rickroll, a random prank, or a surprise message.',
      uses: ['Rickroll your friends: the link looks like Etchwell until it plays', 'Your favourite song or playlist on your keys', 'A surprise message stuck under a desk or inside a gift'] }
  ] },
  { id: 'counter', title: 'For the counter', intro: 'For shops that want customers to tap without being handed anything.', items: [
    { name: 'Tap sticker', id: 'sticker', build: 'r', price: '$10', unit: 'or three for $25', what: 'A small sticker for a counter, door or table that opens your page.',
      uses: ['By the till for reviews', 'On each table for the menu', 'By the door for the Wi-Fi'] },
    { name: 'Counter stand', id: 'stand', build: 'r', price: '$20', unit: 'or three for $50', what: 'A black and gold stand with the chip sealed inside, made for the counter. Choose Review, Menu or Wi-Fi on the face.',
      uses: ['Looks like part of the shop, not a sticker', 'Wipes clean and cannot be peeled off', 'A set of three covers reviews, menu and Wi-Fi'] }
  ] }
];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A few words on each tile, so the grid can be read at a glance. The full story is one tap away.
const SHORT = { card: 'Your page, in your wallet', counterset: 'Five cards for a shop', lifeline: 'Emergency info in one tap', pettag: 'Finders can call you', tipband: 'Tips with one tap', iffound: 'Lost keys find their way home',
  bracelet: 'The Lifeline on your wrist', bizfob: 'Your card on your keys', socialband: 'Share your socials', gift: 'A message, photo and song', fun: 'Your link, a Rickroll or a prank', sticker: 'Reviews, menu or Wi-Fi', stand: 'Made for the counter' };
// Line drawings of each product, in gold.
// The cards themselves are plain matte black with nothing printed, so they are drawn blank, with the tap waves beside them.
const WAVES = '<path d="M44 23.5c2 1.6 2 4.4 0 6M48 20.5c3.6 3 3.6 9 0 12"/>';
const BLANK = '<rect x="4" y="16" width="36" height="23" rx="2.5"/>';
const ART = {
  card: BLANK + WAVES,
  counterset: '<rect x="14" y="9" width="34" height="22" rx="2.5"/><rect x="9" y="15" width="34" height="22" rx="2.5" fill="#141412"/><rect x="4" y="21" width="34" height="22" rx="2.5" fill="#141412"/>',
  lifeline: BLANK + WAVES + '<circle cx="11" cy="15" r="7.5" fill="#141412"/><path d="M11 11v8M7 15h8"/>',
  pettag: '<circle cx="28" cy="11" r="4"/><circle cx="28" cy="31" r="15"/><circle cx="23" cy="26" r="2.2"/><circle cx="33" cy="26" r="2.2"/><circle cx="20" cy="32" r="2"/><circle cx="36" cy="32" r="2"/><path d="M24 38c1-3 7-3 8 0 .6 2-2 3-4 3s-4.6-1-4-3z"/>',
  tipband: '<ellipse cx="28" cy="30" rx="21" ry="12"/><ellipse cx="28" cy="30" rx="14" ry="6.5"/><rect x="21" y="13" width="14" height="10" rx="3" fill="#141412"/><path d="M26 16.5h4M28 15v6"/>',
  iffound: '<circle cx="28" cy="9" r="4.5"/><rect x="17" y="14" width="22" height="32" rx="11"/>' + '<path d="M24 28l4-4 4 4M28 24v10"/>',
  bracelet: '<ellipse cx="28" cy="30" rx="21" ry="12"/><ellipse cx="28" cy="30" rx="14" ry="6.5"/><rect x="21" y="13" width="14" height="10" rx="3" fill="#141412"/><path d="M28 15v6M25 18h6"/>',
  bizfob: '<circle cx="28" cy="9" r="4.5"/><rect x="17" y="14" width="22" height="32" rx="11"/><path d="M23 27h10M23 33h7"/>',
  socialband: '<ellipse cx="28" cy="30" rx="21" ry="12"/><ellipse cx="28" cy="30" rx="14" ry="6.5"/><rect x="21" y="13" width="14" height="10" rx="3" fill="#141412"/><circle cx="28" cy="18" r="2.4"/>',
  gift: '<circle cx="28" cy="9" r="4.5"/><path d="M28 46s-15-8.5-15-19a7.5 7.5 0 0 1 15-3 7.5 7.5 0 0 1 15 3c0 10.5-15 19-15 19z"/>',
  fun: '<path d="M8 26V10h16l22 22-16 16z"/><circle cx="16" cy="18" r="2.5"/><path d="M33 23l1.3 3 3.2.3-2.4 2.1.7 3.1-2.8-1.6-2.8 1.6.7-3.1-2.4-2.1 3.2-.3z"/>',
  sticker: '<path d="M46 28A18 18 0 1 1 28 10"/><path d="M28 10a18 18 0 0 1 18 18H34a6 6 0 0 1-6-6z"/><path d="M20 28c2 1.6 2 4.4 0 6M16 25c4 3 4 9 0 12"/>',
  stand: '<path d="M18 45h20l-4-32H22z"/><path d="M10 48h36"/><path d="M26 24c1.8 1.3 1.8 3.7 0 5M23 21c3.4 2.6 3.4 8.4 0 11"/>'
};
// The printed sticker that comes on each card-shaped product: its looks show in the product's sheet (c/stickers.js).
const STICKERS = { card: ['card', 'Every card comes with a sticker in one of these looks.'], counterset: ['shop', 'All five cards come with a sticker in one of these looks.'], lifeline: ['emergency', 'Every Lifeline comes with a sticker in one of these looks.'], fun: ['fun', 'On a card, it comes with a sticker in one of these looks.'] };
const stickers = id => STICKERS[id] ? `<div class="stkbox"><h3>Sticker looks</h3><p>${STICKERS[id][1]} Tap one to see it up close, then build yours with it.</p><div data-stickers="${STICKERS[id][0]}"></div></div>` : '';
const svg = (id, size) => `<svg class="art" viewBox="0 0 56 56" width="${size}" height="${size}" aria-hidden="true">${ART[id] || ART.card}</svg>`;
const link = it => `../build/?${it.build ? 'type=' + it.build + '&amp;' : ''}item=${it.id}`;
const item = (it, g) => `<article class="item" data-id="${it.id}" data-group="${g.id}">
<button class="hit" type="button" data-open="${it.id}" aria-label="More about ${esc(it.name)}"></button>
${svg(it.id, 52)}
<h3>${esc(it.name)}</h3>
<p class="short">${esc(SHORT[it.id] || '')}</p>
<p data-rating="${it.id}" hidden></p>
<div class="price"><b>${esc(it.price)}</b><span>${esc(it.unit)}</span></div>
<a class="order" href="${link(it)}">Build yours</a>
<template><p class="what">${esc(it.what)}</p><ul>${it.uses.map(u => `<li>${esc(u)}</li>`).join('')}</ul>${stickers(it.id)}</template>
</article>`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b0b0c">
<title>Etchwell: tap cards, tags and stands</title>
<meta name="description" content="Tap cards, pet tags, tip bands, key fobs and counter stands, made for you. One tap on any phone opens your own page.">
<link rel="canonical" href="https://etchwelltap.com/shop/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Etchwell">
<meta property="og:title" content="Etchwell: tap cards, tags and stands">
<meta property="og:description" content="Tap cards, pet tags, tip bands, key fobs and counter stands, made for you. One tap on any phone opens your own page.">
<meta property="og:url" content="https://etchwelltap.com/shop/">
<meta property="og:image" content="https://etchwelltap.com/c/img/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../c/img/etchwell.svg">
<style>
@font-face { font-family: "Cormorant Garamond"; src: url(../c/cormorant.woff2) format("woff2"); font-weight: 300 700; font-display: swap; }
@font-face { font-family: "Jost"; src: url(../c/jost.woff2) format("woff2"); font-weight: 100 900; font-display: swap; }
:root { --bg: #0b0b0c; --panel: #141415; --panel2: #1a1a1c; --ink: #f3ebda; --mute: #aba28f; --gold: #cfa953; --gold-2: #f0dca0; --line: rgba(207, 169, 83, .26); --hair: rgba(255, 255, 255, .07);
  --serif: "Cormorant Garamond", Georgia, serif; --sans: "Jost", "Avenir Next", system-ui, sans-serif; --ease: cubic-bezier(.2, .8, .2, 1); --spring: cubic-bezier(.2, 1.15, .32, 1); }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html { background: var(--bg); -webkit-text-size-adjust: 100%; scroll-behavior: smooth; scroll-padding-top: 130px; }
body { margin: 0; color: var(--ink); font: 400 17px/1.55 var(--sans); overflow-x: hidden; }
a { color: inherit; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 20px; }
.bar { position: sticky; top: 0; z-index: 30; background: rgba(11, 11, 12, .8); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-bottom: 1px solid var(--hair); }
.bar .wrap { display: flex; align-items: center; gap: 12px; min-height: 64px; }
.brand { display: flex; align-items: center; gap: 11px; text-decoration: none; margin-right: auto; min-height: 44px; }
.brand img { width: 34px; height: 34px; display: block; }
.brand b { font: 600 17px/1 var(--serif); letter-spacing: .32em; color: var(--gold-2); }
.btn { white-space: nowrap; position: relative; overflow: hidden; display: inline-flex; align-items: center; justify-content: center; min-height: 50px; padding: 0 22px; border-radius: 14px; font: 500 16.5px/1 var(--sans); text-decoration: none; border: 0; cursor: pointer; transition: transform .15s var(--ease), border-color .2s, box-shadow .25s; }
.btn:active { transform: scale(.96); }
.btn.gold { background: linear-gradient(135deg, var(--gold-2), var(--gold) 55%, #a57f2b); color: #17130a; box-shadow: 0 10px 26px -12px rgba(207, 169, 83, .8); }
.btn.gold::after { content: ""; position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, .45) 50%, transparent 70%); transform: translateX(-120%); animation: sheen 5s 1.2s var(--ease) infinite; }
.btn.line { border: 1px solid var(--line); color: var(--gold-2); background: rgba(255, 255, 255, .02); }
.btn.line:hover { border-color: var(--gold); }
.btn.sm { min-height: 42px; padding: 0 16px; font-size: 15px; border-radius: 12px; }

/* ---------- hero: a card that tilts with your finger or your phone */
.hero { display: grid; gap: 10px; padding-top: 34px; padding-bottom: 20px; align-items: center; }
h1 { margin: 0 0 14px; font: 500 clamp(42px, 11vw, 72px)/1 var(--serif); letter-spacing: -.01em; text-wrap: balance; animation: rise .8s var(--ease) both; }
.lede { margin: 0; max-width: 32em; font-size: 18.5px; color: var(--mute); animation: rise .8s .08s var(--ease) both; }
.cta { display: flex; flex-wrap: wrap; gap: 12px; margin: 26px 0 0; animation: rise .8s .16s var(--ease) both; }
.stage { position: relative; height: 300px; display: grid; place-items: center; perspective: 900px; animation: fade 1s .2s var(--ease) both; }
.stage::before { content: ""; position: absolute; width: 70%; height: 60%; border-radius: 50%; background: radial-gradient(closest-side, rgba(207, 169, 83, .28), transparent); filter: blur(10px); }
.tilt { position: relative; transform-style: preserve-3d; transform: rotateX(var(--rx, 10deg)) rotateY(var(--ry, -16deg)); transition: transform .25s var(--ease); animation: float 6s ease-in-out infinite; }
.card3d { position: relative; width: 300px; max-width: 78vw; aspect-ratio: 85.6 / 54; border-radius: 3.7% / 5.87%; overflow: hidden;   /* a real card: 85.6 x 54 mm, 3.2 mm corners */
  background: radial-gradient(130% 100% at 18% 0%, #33353b 0%, #222327 46%, #17181b 100%);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .06), inset 0 1px 0 rgba(255, 255, 255, .08), 0 1.5px 0 #060607, 0 42px 70px -28px rgba(0, 0, 0, .95); }
.card3d::before { content: ""; position: absolute; top: 0; right: 0; bottom: 0; left: 0; opacity: .5; mix-blend-mode: overlay; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .6 0'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E"); }
.card3d::after { content: ""; position: absolute; top: -50%; right: -50%; bottom: -50%; left: -50%; background: radial-gradient(28% 22% at 50% 50%, rgba(255, 255, 255, .1), transparent 72%); transform: translateX(var(--sheen, -18%)) translateY(-8%); transition: transform .25s var(--ease); }
.ring { position: absolute; left: 50%; top: 50%; width: 160px; height: 160px; margin: -80px 0 0 -80px; border-radius: 50%; border: 1.5px solid rgba(207, 169, 83, .55); opacity: 0; animation: ping 3.6s 1.2s var(--ease) infinite; pointer-events: none; }
.ring.r2 { animation-delay: 2.4s; } .ring.r3 { animation-delay: 3.6s; }
.hint { position: absolute; bottom: 0; left: 0; right: 0; text-align: center; font-size: 14px; color: var(--mute); }

/* ---------- category chips */
.cats { position: sticky; top: 64px; z-index: 20; background: rgba(11, 11, 12, .86); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-bottom: 1px solid var(--hair); }
.cats .wrap { display: flex; gap: 8px; overflow-x: auto; padding-top: 10px; padding-bottom: 10px; scrollbar-width: none; }
.cats .wrap::-webkit-scrollbar { display: none; }
.cats a { flex: none; display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 20px; border: 1px solid var(--hair); background: var(--panel); color: var(--ink); font-size: 15px; text-decoration: none; transition: background .25s, color .25s, border-color .25s, transform .15s; }
.cats a:active { transform: scale(.95); }
.cats a[aria-current="true"] { background: rgba(207, 169, 83, .2); color: var(--gold-2); border-color: var(--gold); font-weight: 500; }

/* ---------- the products: a grid of tiles */
.group { padding: 26px 0 6px; }
.group[hidden] { display: none; }
.gh h2, section > h2 { margin: 0 0 4px; font: 500 34px/1.1 var(--serif); color: var(--gold-2); }
.intro { margin: 0 0 16px; color: var(--mute); max-width: 34em; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.item { position: relative; display: flex; flex-direction: column; padding: 16px 14px 14px; border-radius: 20px; background: linear-gradient(170deg, #18171a, #111113); border: 1px solid var(--hair); transition: transform .25s var(--ease), border-color .25s, box-shadow .3s; }
.item:hover { border-color: var(--line); transform: translateY(-3px); box-shadow: 0 18px 40px -24px rgba(207, 169, 83, .45); }
.item .hit { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 1; border: 0; background: none; border-radius: 20px; cursor: pointer; }
.item svg.art { width: 52px; height: 52px; fill: none; stroke: var(--gold); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; transition: transform .4s var(--spring); }
.item:hover svg.art { transform: rotate(-6deg) scale(1.06); }
h3 { margin: 10px 0 2px; font: 600 22px/1.12 var(--serif); overflow-wrap: anywhere; }
.short { margin: 0; font-size: 14px; line-height: 1.35; color: var(--mute); }
.price { margin-top: auto; padding-top: 12px; }
.price b { display: block; font: 600 28px/1 var(--serif); color: var(--gold); font-variant-numeric: lining-nums; }
.price span { display: block; margin-top: 3px; font-size: 13px; color: var(--mute); }
.order { position: relative; z-index: 2; display: flex; align-items: center; justify-content: center; min-height: 40px; margin-top: 12px; border-radius: 12px; border: 1px solid var(--line); color: var(--gold-2); font-size: 15px; text-decoration: none; transition: background .2s, border-color .2s, transform .15s; }
.order:hover { border-color: var(--gold); background: rgba(207, 169, 83, .08); }
.order:active { transform: scale(.96); }
.reveal .item { opacity: 0; transform: translateY(16px); }
.reveal .item.in { opacity: 1; transform: none; transition: opacity .6s var(--ease), transform .6s var(--ease), border-color .25s, box-shadow .3s; transition-delay: calc(var(--i, 0) * 50ms), calc(var(--i, 0) * 50ms), 0s, 0s; }

/* ---------- how it works, and the details */
section.more { padding: 44px 0 6px; }
.steps { counter-reset: s; margin: 18px 0 0; padding: 0; list-style: none; display: grid; gap: 12px; }
.steps li { counter-increment: s; position: relative; padding: 18px 18px 18px 66px; border-radius: 18px; background: var(--panel); border: 1px solid var(--hair); }
.steps li::before { content: counter(s); position: absolute; left: 18px; top: 14px; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 50%; border: 1px solid var(--gold); font: 600 21px/1 var(--serif); color: var(--gold); font-variant-numeric: lining-nums; }
.steps b { display: block; font-weight: 500; }
.steps span { color: var(--mute); font-size: 16px; }
dl.details { margin: 18px 0 0; display: grid; gap: 12px; }
dl.details div { padding: 16px 18px; border-radius: 18px; background: var(--panel); border: 1px solid var(--hair); }
dl.details dt { font: 600 21px/1.2 var(--serif); color: var(--gold-2); }
dl.details dd { margin: 6px 0 0; color: var(--mute); font-size: 16px; }
footer { margin-top: 50px; padding: 30px 0 60px; border-top: 1px solid var(--hair); }
footer b { display: block; font: 600 24px/1.2 var(--serif); }
footer p { margin: 6px 0 0; color: var(--mute); }
footer .credits { margin-top: 18px; font-size: 13px; opacity: .75; }
footer a { color: var(--gold-2); display: inline-block; padding: 6px 0; min-height: 36px; }

/* ---------- the product sheet */
.scrim { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 40; background: rgba(0, 0, 0, .6); opacity: 0; pointer-events: none; transition: opacity .3s var(--ease); }
.scrim.on { opacity: 1; pointer-events: auto; }
.prv { margin: 18px 0; padding-top: 16px; border-top: 1px solid var(--hair); }
.prv h2 { margin: 0 0 8px; font: 500 24px/1.1 var(--serif); color: var(--gold-2); }
.prv .rvw-sum b { font-size: 24px; }
.pqa { margin: 18px 0; padding-top: 16px; border-top: 1px solid var(--hair); }
.pqa h3 { margin: 0 0 8px; font: 500 24px/1.1 var(--serif); color: var(--gold-2); }
.pqa details { border-bottom: 1px solid var(--hair); }
.pqa summary { padding: 12px 0; cursor: pointer; font-weight: 500; }
.pqa p { margin: 0 0 12px; color: var(--mute); font-size: 15.5px; }
.pqa > a { display: inline-block; margin-top: 10px; color: var(--gold-2); font-size: 15px; }
.stkbox { margin: 22px 0 18px; padding-top: 18px; border-top: 1px solid var(--hair); }
.stkbox h3 { margin: 0 0 4px; font: 500 24px/1.1 var(--serif); color: var(--gold-2); }
.stkbox p { margin: 0; color: var(--mute); font-size: 15.5px; }
.sheet { position: fixed; z-index: 50; left: 0; right: 0; bottom: 0; max-height: 88vh; overflow-y: auto; padding: 10px 22px calc(26px + env(safe-area-inset-bottom)); border-radius: 26px 26px 0 0; background: #121214; border-top: 1px solid var(--line); box-shadow: 0 -24px 70px rgba(0, 0, 0, .7); transform: translateY(105%); transition: transform .45s var(--spring); }
.sheet.on { transform: none; }
.sheet .grab { width: 40px; height: 4px; border-radius: 2px; background: #3a3730; margin: 2px auto 10px; }
.sheet .close { position: absolute; right: 16px; top: 16px; width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--hair); background: var(--panel); color: var(--gold-2); font-size: 22px; cursor: pointer; }
.sheet svg.art { width: 74px; height: 74px; fill: none; stroke: var(--gold); stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; animation: pop .5s .05s var(--spring) both; }
.sheet h2 { margin: 6px 0 2px; font: 600 34px/1.05 var(--serif); }
.sheet .price { padding-top: 6px; }
.price s { margin-left: 8px; font-size: 16px; color: var(--mute); }
.price b s { display: inline; }
.item .devedit { position: relative; z-index: 2; margin-top: 8px; }
.item .sale.out { background: #2a2221; color: #f6c4ba; box-shadow: inset 0 0 0 1px rgba(240, 138, 122, .4); }
.pout { margin: 18px 0; padding: 14px 16px; border: 1px solid rgba(240, 138, 122, .4); border-radius: 14px; font-size: 15.5px; color: var(--mute); }
.pout b { color: var(--ink); }
.pout .row { display: flex; gap: 8px; margin-top: 10px; }
.pout input { flex: 1; min-width: 0; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--hair); background: rgba(255, 255, 255, .04); color: var(--ink); font: inherit; }
.pout .err { margin-top: 8px; color: #f2b3a8; font-size: 14px; }
.item .sale { position: absolute; top: 12px; right: 12px; z-index: 2; padding: 3px 10px; border-radius: 999px; background: linear-gradient(135deg, var(--gold-2), var(--gold)); color: #17130a; font: 600 12px/1.4 var(--sans); font-style: normal; pointer-events: none; }
.sheet .what { margin: 14px 0 0; }
.sheet ul { margin: 12px 0 0; padding: 0; list-style: none; color: var(--mute); font-size: 16px; }
.sheet li { position: relative; padding-left: 22px; margin-top: 7px; animation: rise .45s var(--ease) both; }
.sheet li:nth-child(2) { animation-delay: .06s; } .sheet li:nth-child(3) { animation-delay: .12s; }
.sheet li::before { content: ""; position: absolute; left: 2px; top: .55em; width: 7px; height: 7px; background: var(--gold); transform: rotate(45deg); }
.sheet .btn { width: 100%; margin-top: 20px; }
a:focus-visible, button:focus-visible, .btn:focus-visible { outline: 2px solid var(--gold-2); outline-offset: 3px; }

@keyframes rise { from { opacity: 0; transform: translateY(14px); } }
@keyframes fade { from { opacity: 0; } }
@keyframes pop { from { opacity: 0; transform: scale(.8) rotate(-8deg); } }
@keyframes float { 50% { translate: 0 -8px; } }
@keyframes ping { 0% { opacity: .7; transform: scale(.6); } 100% { opacity: 0; transform: scale(2.1); } }
@keyframes sheen { 0%, 70% { transform: translateX(-120%); } 100% { transform: translateX(120%); } }

@media (min-width: 640px) { .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } dl.details { grid-template-columns: 1fr 1fr; } }
@media (min-width: 900px) {
  .hero { padding-top: 56px; }
  .stage { height: 380px; }
  .card3d { width: 360px; }
  .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .steps { grid-template-columns: repeat(3, 1fr); }
  .sheet { left: 50%; right: auto; bottom: auto; top: 50%; width: 560px; max-height: 84vh; border-radius: 26px; border: 1px solid var(--line); padding: 26px 30px 30px; transform: translate(-50%, -46%) scale(.96); opacity: 0; pointer-events: none; transition: transform .4s var(--spring), opacity .25s; }
  .sheet.on { transform: translate(-50%, -50%); opacity: 1; pointer-events: auto; }
  .sheet .grab { display: none; }
}
@media (max-width: 370px) { .item { padding: 14px 12px 12px; } h3 { font-size: 20px; } .price b { font-size: 25px; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { animation: none !important; transition-duration: .01ms !important; } .reveal .item { opacity: 1; transform: none; } }
/* phones too old for aspect-ratio (before iOS 15) get fixed heights */
@supports not (aspect-ratio: 1 / 1) { .card3d { height: min(189px, 49.2vw); } }
</style>
</head>
<body data-back="/">
<header class="bar"><div class="wrap"><a class="brand" href="/" data-brand><img src="../c/img/etchwell.svg" alt=""><b>ETCHWELL</b></a><a class="btn gold sm" href="../build/">Build yours</a></div></header>
<main>
<section class="hero wrap">
<div>
<h1>What we make</h1>
<p class="lede">Cards, tags, bands and stands with a chip inside. Every price includes making it, testing it on your phone with you, and a free replacement if it stops working within a year. You don't need an app, or an account to order.</p>
<div class="cta"><a class="btn gold" href="../build/">Build your card</a><a class="btn line" href="../s/">Try a sample card</a></div>
</div>
</section>
<nav class="cats" aria-label="Products"><div class="wrap"><a href="#products" data-cat="all" aria-current="true">All</a>${groups.map(g => `<a href="#${g.id}" data-cat="${g.id}">${esc(g.title === 'Fobs, bands and keychains' ? 'Fobs and bands' : g.title)}</a>`).join('')}<a href="#details">The details</a></div></nav>
<div class="wrap reveal" id="products">
${groups.map(g => `<section id="${g.id}" class="group"><div class="gh"><h2>${esc(g.title)}</h2><p class="intro">${esc(g.intro)}</p></div><div class="grid">${g.items.map(it => item(it, g)).join('\n')}</div></section>`).join('\n')}
</div>
<section id="details" class="wrap more"><h2>The details</h2>
<dl class="details">
<div><dt>Paying</dt><dd data-online="By card online, in cash, or by Cash App to $sadrider07. You pay when you order, and we make it once payment is in." data-store="By card when you order, shipped or picked up in Daytona Beach. Apple Pay and Google Pay work too. To pay cash or Cash App, &lt;a href=&quot;/local/&quot;&gt;ask for a local order&lt;/a&gt;: we bring it to you and you pay when you get it.">Cash, or Cash App to $sadrider07. You pay when you order, and we make it once payment is in.</dd></div>
<div><dt>Refunds</dt><dd>Changed your mind before we've made it? You get all of your money back. Once it is made it is yours alone, so it can't be refunded, unless it is faulty.</dd></div>
<div><dt>Replacements</dt><dd>If it stops working within a year, we replace it free.</dd></div>
<div><dt>Changing your details</dt><dd>Change your page yourself from your account, any time. One change is free in the first 30 days. After that each change is $5, or unlimited with Etchwell Plus. Changes on the day you first set it up don't count.</dd></div>
<div><dt>Bought one in person</dt><dd>Tap it with your phone. It walks you through making your account, adding your details and picking a look, and it goes live as soon as you save.</dd></div>
<div><dt>Your page is public</dt><dd>Anyone you tap or share the link with can see what is on your page, so only include what you are happy to hand out.</dd></div>
<div><dt>Styling your page</dt><dd>Themes, layouts, photo looks, button styles, colour banners, frames, type for your name, a status line, a logo and a few opening effects are free. Profile Plus comes free with every new tag (for a tag you already have, it's $5 once and stays for good) and adds moving banners filmed for Etchwell, your own banner photo, the poster layout, metal and stone frames, a status ring, nameplates, the bigger effects, and a song that plays when your page opens.</dd></div>
<div><dt>Stickers</dt><dd>Every card comes with a matte vinyl sticker in a look made for what it does: elegant for business, bold for shops, high-visibility for emergency cards, loud for fun ones. Tap a card above to see its stickers, then pick one when you order or keep ours.</dd></div>
<div><dt>Which phones</dt><dd>iPhones and Android phones made in the last several years. iPhones read at the top edge, most Android phones at the middle of the back.</dd></div>
</dl></section>
</main>
<footer><div class="wrap"><b>Etchwell</b><p><a href="tel:${PHONE}">386 631 4592</a><br><a href="mailto:Hunter05welchel@gmail.com">Hunter05welchel@gmail.com</a></p><p>Questions? Call, text or email. To order, use Build your card so we get every detail in one place.</p><p class="credits">Fonts used under the SIL Open Font License. Opening effects: canvas-confetti. Song clips: Apple Music.</p></div></footer>
<div class="scrim" id="scrim"></div>
<div class="sheet" id="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-t"><div class="grab"></div><button class="close" type="button" data-close aria-label="Close">×</button><div id="sh-in"></div></div>
<script>
(function () {
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Tiles rise into place as they come into view.
  var items = document.querySelectorAll('.item');
  Array.prototype.forEach.call(items, function (el, i) { el.style.setProperty('--i', i % 4); });
  if ('IntersectionObserver' in window && !calm) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px' });
    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
  } else Array.prototype.forEach.call(items, function (el) { el.classList.add('in'); });
  // Category chips show one group at a time.
  var cats = document.querySelectorAll('.cats a[data-cat]'), groups = document.querySelectorAll('.group');
  Array.prototype.forEach.call(cats, function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var c = a.dataset.cat;
      Array.prototype.forEach.call(cats, function (x) { x.setAttribute('aria-current', x === a ? 'true' : 'false'); });
      Array.prototype.forEach.call(groups, function (g) { var show = c === 'all' || g.id === c; g.hidden = !show; if (show) Array.prototype.forEach.call(g.querySelectorAll('.item'), function (it) { it.classList.remove('in'); void it.offsetWidth; it.classList.add('in'); }); });
      var top = document.getElementById('products').getBoundingClientRect().top + scrollY - 120;
      if (scrollY > top) scrollTo({ top: top, behavior: calm ? 'auto' : 'smooth' });
      a.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' });
    });
  });
  // Sale prices, set on the dev side (Deals), shown on the tiles as soon as they load.
  if (/^https?:/.test(location.protocol)) fetch('/api/products', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    var money = function (c) { return '$' + (c % 100 ? (c / 100).toFixed(2) : c / 100); };
    (j && j.products || []).forEach(function (p) {
      var it = document.querySelector('.item[data-id="' + p.id + '"]'); if (!it) return;
      if (p.out) { it.dataset.out = '1'; if (!it.querySelector('.sale.out')) it.insertAdjacentHTML('afterbegin', '<i class="sale out">Sold out</i>'); return; }
      if (p.was == null) { var b = it.querySelector('.price b'); if (b && b.textContent !== money(p.price)) b.textContent = money(p.price); return; }   // a full price changed since this page was built
      var ends = p.until ? 'until ' + new Date(p.until - 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
      it.querySelector('.price').innerHTML = '<b>' + money(p.price) + '<s>' + money(p.was) + '</s></b><span>' + [p.note, ends].filter(Boolean).join(', ') .replace(/^./, function (c) { return c.toUpperCase(); }) + (p.note || ends ? '' : 'On sale') + '</span>';
      if (!it.querySelector('.sale')) it.insertAdjacentHTML('afterbegin', '<i class="sale">Sale</i>');
    });
  }).catch(function () { });
  // The owner's Edit buttons (only on his device, signed in to his own account): price and sales, in the dev panel.
  function devChips() {
    if (!(window.EtchwellDev && EtchwellDev.on)) return;
    Array.prototype.forEach.call(document.querySelectorAll('.item'), function (it) {
      if (it.querySelector('.ewdev-chip')) return;
      it.insertAdjacentHTML('beforeend', '<div class="devedit">' + EtchwellDev.chip('open=deal:' + it.dataset.id, 'Edit price') + '</div>');
    });
  }
  document.addEventListener('etchwell-dev', devChips); devChips();
  // Tapping a product opens its story, with its Build button.
  var sheet = document.getElementById('sheet'), scrim = document.getElementById('scrim'), inner = document.getElementById('sh-in'), opener = null;
  function open(id) {
    var it = document.querySelector('.item[data-id="' + id + '"]'); if (!it) return;
    inner.innerHTML = it.querySelector('svg.art').outerHTML + '<h2 id="sh-t">' + it.querySelector('h3').innerHTML + '</h2>' + it.querySelector('.price').outerHTML + it.querySelector('template').innerHTML
      + '<a class="btn gold" href="' + it.querySelector('a.order').getAttribute('href') + '">Build yours</a>';
    if (window.EtchwellStickers) EtchwellStickers.mount(inner);
    faqsFor(id).then(function (list) {   // questions written for this product on the dev side
      if (!list.length || !sheet.classList.contains('on') || inner.getAttribute('data-for') !== id) return;
      inner.querySelector('a.btn.gold').insertAdjacentHTML('beforebegin', '<div class="pqa"><h3>Questions</h3>' + list.map(function (x) { return '<details><summary>' + esc(x.q) + '</summary><p>' + esc(x.a) + '</p></details>'; }).join('') + '<a href="/help/">More questions</a></div>');
    });
    inner.setAttribute('data-for', id);
    if (it.dataset.out) inner.querySelector('a.btn.gold').insertAdjacentHTML('beforebegin', '<div class="pout" role="status"><b>Sold out right now.</b> Leave your email and we\\'ll tell you when it\\'s back. You can still design yours and keep it on this phone.<div class="row"><input type="email" id="sh-back" placeholder="you@example.com" autocomplete="email" aria-label="Your email"><button class="btn line sm" type="button" data-backin="' + id + '">Email me</button></div><p class="err" role="alert" hidden></p></div>');
    inner.querySelector('a.btn.gold').insertAdjacentHTML('beforebegin', '<div class="prv" data-reviews="' + id + '" data-title="Reviews" data-max="3" hidden></div>');
    if (window.EtchwellReviews) EtchwellReviews.mount(inner);
    sheet.classList.add('on'); scrim.classList.add('on'); document.body.style.overflow = 'hidden'; sheet.scrollTop = 0;
    setTimeout(function () { sheet.querySelector('.close').focus(); }, 60);
  }
  var faqs = null, esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  function faqsFor(id) {
    if (!faqs) faqs = fetch('/api/faq').then(function (r) { return r.ok ? r.json() : { faqs: [] }; }).then(function (j) { return j.faqs || []; }).catch(function () { return []; });
    return faqs.then(function (all) { return all.filter(function (x) { return x.product === id; }); });
  }
  function close() { sheet.classList.remove('on'); scrim.classList.remove('on'); document.body.style.overflow = ''; setTimeout(function () { if (!sheet.classList.contains('on')) inner.innerHTML = ''; }, 450); if (opener) opener.focus(); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open]'); if (b) { opener = b; return open(b.dataset.open); }
    var bk = e.target.closest('[data-backin]');
    if (bk) {
      var box = bk.closest('.pout'), er = box.querySelector('.err'); bk.disabled = true;
      return fetch('/api/notify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'stock:' + bk.dataset.backin, email: document.getElementById('sh-back').value }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'That didn\\'t go through. Try again.'); }); })
        .then(function () { box.innerHTML = '<b>Done.</b> We\\'ll email you when it\\'s back.'; }, function (x) { bk.disabled = false; er.textContent = x.message; er.hidden = false; });
    }
    if (e.target.closest('[data-close]') || e.target === scrim) close();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet.classList.contains('on')) close(); });
  // a link to one product (/shop/#pettag, like the back-in-stock email) opens its sheet
  var want = /^#([a-z0-9-]{1,30})$/.exec(location.hash);
  if (want && document.querySelector('.item[data-id="' + want[1] + '"]')) setTimeout(function () { open(want[1]); }, 60);
})();
</script>
<script src="../c/nav.js"></script>
<script src="../c/covers.js"></script>
<script src="../c/stickers.js"></script>
<script src="../c/reviews.js"></script>
</body>
</html>
`;
fs.writeFileSync(__dirname + '/index.html', html);
console.log('products:', groups.reduce((n, g) => n + g.items.length, 0), '| bytes:', html.length);
