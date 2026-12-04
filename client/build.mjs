// Client bundle for the space.
//
// Bundling is owned by the SDK so every space produces an identical
// production-mode React bundle. See @hatch/space-sdk/build for the
// canonical Bun.build() configuration (entrypoint, outdir, NODE_ENV
// define, asset naming, tailwind plugin).

import { cp } from "node:fs/promises";
import { buildClient } from "@hatch/space-sdk/build";

await buildClient();

// PWA install support: the service worker and the home-screen
// icons are plain static files. (The manifest itself is linked from
// client/index.html, so the bundler emits its own copy; these
// copies give it a stable address too.) Copy them next to the
// built page — and under assets/, where this host serves every
// built file — so ./manifest.webmanifest and ./icons/* resolve
// from the page that uses them.
//
// The service worker ships under two names: "sw.JS" and "sw". A
// plain ".js" file anywhere in dist/ would break the platform's
// single-bundle client build, which counts every *.js file as a
// bundle; the client tries each candidate name in turn and uses
// whichever this host serves with a JavaScript MIME type.
await cp("./client/manifest.webmanifest", "./client/dist/manifest.webmanifest");
await cp("./client/pwa/sw.js", "./client/dist/sw.JS");
await cp("./client/pwa/sw.js", "./client/dist/sw");
await cp("./client/pwa/icons", "./client/dist/icons", { recursive: true });
await cp("./client/manifest.webmanifest", "./client/dist/assets/manifest.webmanifest");
await cp("./client/pwa/sw.js", "./client/dist/assets/sw.JS");
await cp("./client/pwa/sw.js", "./client/dist/assets/sw");
await cp("./client/pwa/icons", "./client/dist/assets/icons", { recursive: true });
