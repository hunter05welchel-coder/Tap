# Tap

Etchwell's customer pages, served at https://etchwelltap.com by Cloudflare.

- `c/` customer card page (details live in the link after `#`, nothing is stored online)
- `s/` the Etchwell sample card
- `shop/` products page (built by `shop/build.js`), also the homepage
- `404.html` shown for any address that doesn't exist
- `build/` Build your card, where customers send a request; `dev/` the dev side for orders, money and the team
- `c/flair.js` and `c/flair.css` profile styles: themes, banners, frames, name styles, badges, status, opening effects and intro sounds. Options marked Plus are Profile Plus. Etchwell's own sounds go in `c/snd/` (turn on `SOUNDS_READY` in flair.js once they are there)
- `worker/` the server for `/api/*`; song search asks Apple Music (`SONG_API` overrides it for local tests)

`prank/` is the fake-hack prank page. It is not served on etchwelltap.com; it stays on the old GitHub Pages address (gh-pages branch).
