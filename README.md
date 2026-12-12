# Tap

Etchwell's customer pages, served at https://etchwelltap.com by Cloudflare.

- `c/` customer card page (details live in the link after `#`, nothing is stored online)
- `s/` the Etchwell sample card
- `index.html` the homepage: what Etchwell is, the range, how ordering works, accounts
- `shop/` products page (built by `shop/build.js`); `plans/` and `deals/` read live prices from `/api/products`
- `c/nav.js` the site menu behind the E logo, and the back button on inner pages (`<body data-back="/">`)
- `404.html` shown for any address that doesn't exist
- `build/` Build your card, where customers send a request; `dev/` the dev side for orders, money, deals and the team. Deals: the owner puts any product or plan on sale with an end date; an order keeps the price the customer saw
- `c/flair.js` and `c/flair.css` profile styles: themes, layouts, covers, frames, type, nameplates, status, effects and intro sounds. Options marked Plus are Profile Plus
- `c/covers.js` printed card covers: the sets per card type and their defaults; print files in `c/covers/print/` (85.6 x 54 mm, 600 dpi), ordered from the sticker shop on the dev side under Covers
- `c/stickers.js` the sticker looks for each kind of card (The Card, Counter Set, Lifeline, fun card), drawn as real cards: in each product's sheet on the products page, a tab per card type on the homepage, and at the start of Build your card. Tapping one shows it up close; from there it carries into the order. On the Look step, the picture across the top of a page is the Banner, so it isn't mixed up with the sticker
- `c/devdock.js` the owner's dev buttons on the public pages: live numbers, the dev side in a slide-out panel opened right at a record, and Edit buttons on prices. They load only when the browser holds the owner's dev key and is signed in to the account marked as his on the dev side
- `worker/stock.js` stock tags and customers changing their own pages. Tagsmith's Make stock writes blank tags of one kind (a short link to an empty card, locked with the card-lock password); a tag sleeps until someone marks it sold (Tagsmith scan, or Stock on the dev side); the buyer's first tap makes their account, claims it, and opens the builder (`/build/?own=CODE`) to set it up. Changing a page: free while setting it up and on its first day, one free change in its first 30 days, then $5 (an order with the change attached, put on in one tap from the dev side); Etchwell Plus changes anything any time; Profile Plus styles need Profile Plus for that page or Etchwell Plus
- Saved cards: a logged-in visitor taps Save this card on someone's business, social, shop or tip card page; it waits in Saved cards in their account (grouped by kind, searchable, with their own note and call, text and email buttons). The card's owner sees only how many people saved it
- Order updates: the owner's phone (and email) hears about every new order, stock claim and change a customer asks for; customers hear when their order is made or their change is on the tag, and get an email receipt for each paid sale. Unpaid one-item orders show a Pay button that opens Cash App with the amount filled in
- Lost mode: a customer marks a pet tag or if-found fob as lost from their account, with a note; the tag's page shows a Lost banner until they mark it found
- Log in by email link: customers can ask for a one-time login link instead of typing a password (verified emails only, 15 minutes, one use)
- Several tags, one page: a stock tag can open a page the customer already has ("Already have a page?" when setting up). The extra tag's taps count on that page, and "Give it its own page" splits it off again
- Dev side: Search everything (the search icon, or / on a laptop) looks through requests, orders, cards, accounts and stock by name, number, phone or email. Today warns when a kind of stock tag is running low (the number is in Settings). Taking a tag or order out of an account, dismissing a request, switching a card off, turning sound off and taking back a free card all show Undo for a few seconds
- `account/` customer accounts: their tags, orders, plans, tap counts and lost alerts; `sw.js` shows the alerts on their phone
- `worker/` the server for `/api/*`; song search asks Apple Music (`SONG_API` overrides it for local tests). `worker/accounts.js` is accounts, `worker/push.js` phone notifications

Free cards: the owner gives an account a credit on the dev side; the customer ticks "Use my free card" on their next order and one item is free (not changes, Profile Plus or plans). Dismissing that order hands the credit back. Deleting a card for good keeps its code on a `gone` list so its page says it no longer works and the code is never reused.

Accounts are optional for ordering. A tag joins an account only through proof: an order placed while logged in, a guest order from the same phone (a one-time claim kept on that phone), an email the customer has confirmed, a gift or share link, or Etchwell adding it on the dev side. A phone number alone never does, because anyone can type anyone's number.

Account emails (confirm your email, password resets, email alerts) need a Resend API key in the `RESEND_KEY` repository secret, with etchwelltap.com verified in Resend. Without it, phone notifications still work, and Etchwell makes password reset links on the dev side.

`prank/` is the fake-hack prank page. It is not served on etchwelltap.com; it stays on the old GitHub Pages address (gh-pages branch).
