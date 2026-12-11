// Builds shop/index.html, the Etchwell products page. Run: node build.js
const fs = require('fs');
const PHONE = '3866314592';
const groups = [
  { id: 'cards', title: 'Cards', intro: 'A black card for your wallet. One tap on any phone opens your own page.', items: [
    { name: 'The Card', build: '', price: '$25', unit: 'one card', what: 'Your business or social card. Contact details, every social, and a Save contact button, on a page in the look you choose.',
      uses: ['Hand it over in place of a paper card that gets thrown away', 'One tap saves you to their contacts', 'All your socials in one place for whoever you meet'] },
    { name: 'The Counter Set', build: 'r', price: '$75', unit: 'five cards', what: 'Five cards for a shop, salon or cafe, each opening the same page for your customers.',
      uses: ['Customers tap to leave a Google review while they are still happy', 'Menu, price list, Wi-Fi and directions without printing anything', 'One at the till, one on each table'] },
    { name: 'The Lifeline', build: 'm', price: '$15', unit: 'one card', what: 'An emergency card. Allergies, conditions, medication and the people to call, readable in seconds by anyone who taps it.',
      uses: ['In a wallet for anyone with an allergy or a condition', 'For an older relative who lives alone', 'In a child\'s school bag, with a parent\'s number'] }
  ] },
  { id: 'tags', title: 'Fobs, bands and keychains', intro: 'The same idea in something you already carry or wear.', items: [
    { name: 'Pet tag', build: 'p', price: '$15', unit: 'one tag', what: 'A fob for the collar. Whoever finds your pet taps it and can call or text you straight away.',
      uses: ['Shows your pet\'s name and photo, so a stranger can calm them', 'Room for what a finder should know, like medication', 'Change your number later without buying a new tag'] },
    { name: 'Tip band', build: 't', price: '$20', unit: 'one band', what: 'A wristband that opens your Cash App, Venmo or PayPal when a customer taps it.',
      uses: ['Bartenders and servers, for customers who carry no cash', 'Barbers, stylists and nail techs at the chair', 'Musicians and street performers between songs'] },
    { name: 'If-found fob', build: 'f', price: '$12', unit: 'or three for $30', what: 'A fob for keys, bags and luggage. A finder taps it and can reach you, with no name or address printed on it.',
      uses: ['Keys, where an address on the ring would be a risk', 'Suitcases and travel bags', 'A laptop bag, camera bag or instrument case'] },
    { name: 'Emergency bracelet', build: 'm', price: '$15', unit: 'one bracelet', what: 'The Lifeline card as a wristband, for when you have no wallet on you.',
      uses: ['Runners, cyclists and hikers out alone', 'Anyone with an allergy, diabetes, epilepsy or a heart condition', 'An older relative who might not be able to explain'] },
    { name: 'Business fob', build: 'b', price: '$20', unit: 'one fob', what: 'Your business card on your keys, so you always have it with you.',
      uses: ['Tradespeople who are never at a desk', 'Estate agents, car sales and anyone who meets people on the move', 'A back-up for the day you forget your cards'] },
    { name: 'Social band', build: 's', price: '$15', unit: 'one band', what: 'A wristband that shares your Instagram, TikTok or any link with a tap.',
      uses: ['Festivals and nights out, where typing a username is a pain', 'Creators and DJs meeting followers in person', 'Team bands for a club, gym or event'] },
    { name: 'Gift keychain', build: 'g', price: '$20', unit: 'one keychain', what: 'A keepsake that opens a message, a photo and a song or video when it is tapped.',
      uses: ['Birthdays, anniversaries and Valentine\'s Day', 'Mother\'s Day or Father\'s Day, with a photo of the kids', 'A message for someone moving away'] }
  ] },
  { id: 'fun', title: 'Just for fun', intro: 'Any link you like, on whatever you carry. Pick a fob, bracelet, sticker or card.', items: [
    { name: 'Fun tag', build: 'u', price: '$15', unit: 'fob, bracelet, sticker or card', what: 'Paste a share link and a tap opens it: your song, a playlist, a video, anything. Or pick a Rickroll, a random prank, or a surprise message.',
      uses: ['Rickroll your friends: the link looks like Etchwell until it plays', 'Your favourite song or playlist on your keys', 'A surprise message stuck under a desk or inside a gift'] }
  ] },
  { id: 'counter', title: 'For the counter', intro: 'For shops that want customers to tap without being handed anything.', items: [
    { name: 'Tap sticker', price: '$10', unit: 'or three for $25', what: 'A small sticker for a counter, door or table that opens your page.',
      uses: ['By the till for reviews', 'On each table for the menu', 'By the door for the Wi-Fi'] },
    { name: 'Counter stand', price: '$20', unit: 'or three for $50', what: 'A black and gold stand with the chip sealed inside, made for the counter. Choose Review, Menu or Wi-Fi on the face.',
      uses: ['Looks like part of the shop, not a sticker', 'Wipes clean and cannot be peeled off', 'A set of three covers reviews, menu and Wi-Fi'] }
  ] }
];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sms = name => 'sms:' + PHONE + '?&body=' + encodeURIComponent('Hi Hunter, I would like to order: ' + name + '. ');
const item = it => `<article class="item">
<div class="top"><h3>${esc(it.name)}</h3><div class="price"><b>${esc(it.price)}</b><span>${esc(it.unit)}</span></div></div>
<p class="what">${esc(it.what)}</p>
<ul>${it.uses.map(u => `<li>${esc(u)}</li>`).join('')}</ul>
${it.build !== undefined ? `<a class="order" href="../build/${it.build ? '?type=' + it.build : ''}">Build yours</a>` : `<a class="order" href="${esc(sms(it.name))}">Order by text</a>`}
</article>`;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b0b0c">
<title>Etchwell: tap cards, tags and stands</title>
<meta name="description" content="Tap cards, pet tags, tip bands, key fobs and counter stands, made for you. One tap on any phone opens your own page.">
<link rel="icon" href="../c/img/etchwell.svg">
<style>
@font-face { font-family: "Cormorant Garamond"; src: url(../c/cormorant.woff2) format("woff2"); font-weight: 300 700; font-display: swap; }
@font-face { font-family: "Jost"; src: url(../c/jost.woff2) format("woff2"); font-weight: 100 900; font-display: swap; }
:root { --bg: #0b0b0c; --panel: #131314; --ink: #f1e9d8; --mute: #aba28f; --gold: #cfa953; --gold-2: #f0dca0; --line: rgba(207, 169, 83, .28); --serif: "Cormorant Garamond", Georgia, serif; --sans: "Jost", "Avenir Next", system-ui, sans-serif; }
* { box-sizing: border-box; }
html { background: var(--bg); -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
body { margin: 0; color: var(--ink); font: 400 17px/1.55 var(--sans); }
a { color: inherit; }
.wrap { max-width: 720px; margin: 0 auto; padding: 0 22px; }
header.brand { display: flex; align-items: center; gap: 14px; padding: 26px 0 22px; border-bottom: 1px solid var(--line); }
header.brand img { width: 46px; height: 46px; display: block; }
header.brand b { font: 600 22px/1 var(--serif); letter-spacing: .34em; color: var(--gold-2); }
h1 { margin: 44px 0 14px; font: 500 clamp(40px, 11vw, 64px)/1.02 var(--serif); letter-spacing: -.005em; color: var(--ink); text-wrap: balance; }
.lede { margin: 0; max-width: 34em; font-size: 19px; color: var(--mute); }
.cta { display: flex; flex-wrap: wrap; gap: 12px; margin: 28px 0 0; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 50px; padding: 0 22px; border-radius: 6px; font: 500 16.5px/1 var(--sans); text-decoration: none; }
.btn.gold { background: linear-gradient(135deg, var(--gold-2), var(--gold) 55%, #a57f2b); color: #17130a; }
.btn.line { border: 1px solid var(--line); color: var(--gold-2); }
nav.jump { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 40px 0 0; padding: 16px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); font-size: 16px; }
nav.jump a { color: var(--gold-2); text-decoration: none; padding: 6px 0; }
section { padding: 46px 0 8px; }
h2 { margin: 0 0 8px; font: 500 36px/1.1 var(--serif); color: var(--gold-2); }
.intro { margin: 0 0 6px; color: var(--mute); max-width: 32em; }
.item { padding: 26px 0 24px; border-top: 1px solid var(--line); }
section .item:first-of-type { margin-top: 20px; }
.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; }
h3 { margin: 0; font: 600 28px/1.15 var(--serif); }
.price { text-align: right; white-space: nowrap; }
.price b { display: block; font: 600 32px/1 var(--serif); color: var(--gold); font-variant-numeric: lining-nums; }
.price span { display: block; margin-top: 5px; font-size: 13.5px; color: var(--mute); }
.what { margin: 10px 0 0; max-width: 33em; }
.item ul { margin: 12px 0 0; padding: 0; list-style: none; color: var(--mute); font-size: 16px; }
.item li { position: relative; padding-left: 18px; margin-top: 5px; max-width: 34em; }
.item li::before { content: ""; position: absolute; left: 1px; top: .62em; width: 6px; height: 6px; background: var(--gold); transform: rotate(45deg); }
.order { display: inline-block; margin-top: 16px; padding: 9px 0; font-size: 15.5px; color: var(--gold-2); text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 5px; }
.steps { counter-reset: s; margin: 22px 0 0; padding: 0; list-style: none; display: grid; gap: 22px; }
.steps li { counter-increment: s; padding-left: 46px; position: relative; }
.steps li::before { content: counter(s); position: absolute; left: 0; top: -6px; font: 600 34px/1 var(--serif); color: var(--gold); font-variant-numeric: lining-nums; }
.steps b { display: block; font-weight: 500; }
.steps span { color: var(--mute); }
dl.details { margin: 22px 0 0; display: grid; gap: 0; }
dl.details div { padding: 16px 0; border-top: 1px solid var(--line); }
dl.details dt { font: 600 22px/1.2 var(--serif); }
dl.details dd { margin: 6px 0 0; color: var(--mute); max-width: 34em; }
footer { margin-top: 50px; padding: 30px 0 60px; border-top: 1px solid var(--line); }
footer b { display: block; font: 600 24px/1.2 var(--serif); }
footer p { margin: 6px 0 0; color: var(--mute); }
footer a { color: var(--gold-2); display: inline-block; padding: 6px 0; }
a:focus-visible, .btn:focus-visible { outline: 2px solid var(--gold-2); outline-offset: 3px; }
@media (min-width: 700px) { .steps { grid-template-columns: repeat(3, 1fr); gap: 30px; } body { font-size: 18px; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
</style>
</head>
<body>
<div class="wrap">
<header class="brand"><img src="../c/img/etchwell.svg" alt=""><b>ETCHWELL</b></header>
<main>
<h1>One tap, and they have you.</h1>
<p class="lede">Cards, tags, bands and stands with a chip inside. Hold any phone to one and your own page opens. No app to download, nothing to sign up for, and no monthly fee.</p>
<div class="cta"><a class="btn gold" href="../build/">Build your card</a><a class="btn line" href="../s/">Try a sample card</a><a class="btn line" href="sms:${PHONE}?&amp;body=${encodeURIComponent('Hi Hunter, I have a question about Etchwell. ')}">Text Hunter</a></div>
<nav class="jump" aria-label="On this page">${groups.map(g => `<a href="#${g.id}">${esc(g.title)}</a>`).join('')}<a href="#how">How it works</a><a href="#details">The details</a></nav>
${groups.map(g => `<section id="${g.id}"><h2>${esc(g.title)}</h2><p class="intro">${esc(g.intro)}</p>${g.id === 'cards' ? '<p><a class="btn gold" href="../build/">Build your card</a></p>' : ''}${g.items.map(item).join('\n')}</section>`).join('\n')}
<section id="how"><h2>How it works</h2>
<ol class="steps">
<li><b>Tell me what goes on it</b><span>Fill it in with Build your card: name, number, links, and a photo or logo if you have one. It takes five minutes.</span></li>
<li><b>Pick your look</b><span>Six themes in thirty-two colours, with a live preview of your page as you build it.</span></li>
<li><b>Try it, then I lock it</b><span>You test it on your phone first. Once you are happy I lock it, so nobody else can change it.</span></li>
</ol></section>
<section id="details"><h2>The details</h2>
<dl class="details">
<div><dt>Paying</dt><dd>Cash, or Cash App to $sadrider07. You pay when you order, and I make it once payment is in.</dd></div>
<div><dt>Refunds</dt><dd>Changed your mind before I have made it? You get all of your money back. Once it is made it is yours alone, so it can't be refunded, unless it is faulty.</dd></div>
<div><dt>Replacements</dt><dd>If it stops working within a year, I replace it free.</dd></div>
<div><dt>Changing your details</dt><dd>One change is free in the first 30 days. After that each change is $5.</dd></div>
<div><dt>Your page is public</dt><dd>Anyone you tap or share the link with can see what is on your page, so only include what you are happy to hand out.</dd></div>
<div><dt>Which phones</dt><dd>iPhones and Android phones made in the last several years. iPhones read at the top edge, most Android phones at the middle of the back.</dd></div>
</dl></section>
</main>
<footer><b>Hunter Welchel</b><p><a href="tel:${PHONE}">386 631 4592</a><br><a href="mailto:Hunter05welchel@gmail.com">Hunter05welchel@gmail.com</a></p><p>Call or text any time.</p></footer>
</div>
</body>
</html>
`;
fs.writeFileSync(__dirname + '/index.html', html);
console.log('products:', groups.reduce((n, g) => n + g.items.length, 0), '| bytes:', html.length);
