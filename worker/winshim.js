// build/kinds.js is written for the browser (it hangs its tools on `window`). The server reuses it as it is, so the
// connector packs a page exactly the way Build your card and Tagsmith do.
globalThis.window = globalThis.window || globalThis;
