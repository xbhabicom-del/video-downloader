// Standalone client build: bundles client/index.html to client/dist/
// (production React, Tailwind) and copies the PWA files next to it.
import { cp } from "node:fs/promises";
import { basename } from "node:path";
import tailwindPlugin from "bun-plugin-tailwind";

const ENTRY = "./client/index.html";
const OUTDIR = "./client/dist";

const result = await Bun.build({
  entrypoints: [ENTRY],
  outdir: OUTDIR,
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("client build failed; see logged diagnostics");
}
// Bun writes imported assets to assets/<name>-<hash>.<ext> but emits
// the JS/CSS import URL as a bare ./<name>-<hash>.<ext> — re-prefix
// those to ./assets/... so the browser finds them.
const assetFiles = result.outputs
  .filter((o) => o.kind === "asset")
  .map((o) => basename(o.path));
for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) await Bun.write(output.path, text);
}
// PWA files next to the built page (and under assets/, where the
// server also serves them). The service worker ships under two
// names, "sw.JS" and "sw": the client tries each in turn.
await cp("./client/manifest.webmanifest", "./client/dist/manifest.webmanifest");
await cp("./client/pwa/sw.js", "./client/dist/sw.JS");
await cp("./client/pwa/sw.js", "./client/dist/sw");
await cp("./client/pwa/icons", "./client/dist/icons", { recursive: true });
await cp(
  "./client/manifest.webmanifest",
  "./client/dist/assets/manifest.webmanifest",
);
await cp("./client/pwa/sw.js", "./client/dist/assets/sw.JS");
await cp("./client/pwa/sw.js", "./client/dist/assets/sw");
await cp("./client/pwa/icons", "./client/dist/assets/icons", {
  recursive: true,
});
// PWA freshness: stamp this build's version into every service
// worker copy — a byte-different worker is what makes the browser
// pick up the new deploy (skipWaiting + clients.claim in sw.js),
// and the versioned cache name is what drops the old shell.
const swVersion = `v${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
for (const swPath of [
  "./client/dist/sw.JS",
  "./client/dist/sw",
  "./client/dist/assets/sw.JS",
  "./client/dist/assets/sw",
]) {
  const text = await Bun.file(swPath).text();
  await Bun.write(swPath, text.replaceAll("__CACHE_VERSION__", swVersion));
}
console.log(`service worker cache version: ${swVersion}`);
console.log("client build done");
