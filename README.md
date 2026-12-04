# Video Downloader — standalone edition

Free online video downloader (YouTube, Facebook, TikTok, Instagram,
X, Reddit, Vimeo, Bilibili, Pinterest, Streamable and 1,000+ sites
via yt-dlp) as a plain Bun server. No hosted runtime, no account,
no database to set up: SQLite + files on local disk.

## Deploy on Render (free)

1. Push this folder to a GitHub repo (it is already the whole repo).
2. In Render: **New → Web Service → Build and deploy from a Git
   repository** → pick the repo. Render reads `render.yaml`
   (Docker runtime, free plan) and builds the image.
3. Wait for the first build (~3–5 min: it installs Bun deps,
   yt-dlp, ffmpeg, then builds the React client).
4. Open the service URL — the site is live. The admin page is
   `https://<your-service>.onrender.com/admin` (set a password on
   first open; rename the path from the Admin page if you want).

### Free-tier limits (honest)

- **Sleeps after 15 min idle.** The first visit after a sleep takes
  ~30–60 s to wake. A paid instance (or an uptime pinger) removes
  this.
- **Ephemeral disk.** Every restart/redeploy wipes `data/` — the
  SQLite DB, thumbnails and finished downloads. Finished files are
  temporary by design (auto-deleted after 10 min / max 1 h), so
  losing them is fine — but the **admin password and settings also
  reset**. Fix: set the `ADMIN_PASSWORD` env var in the Render
  dashboard (Environment tab); the server re-creates that password
  on every boot.
- **512 MB RAM.** One server handles a few concurrent downloads;
  don't expect heavy parallel traffic on the free tier.
- **Shared IPs get blocked more.** YouTube/Facebook/TikTok may
  bot-check Render's IPs. The site now carries a free bypass
  stack (see below) and retries through several routes, and says
  so plainly when a link can't be fetched. A small VPS in
  your own country is the real fix for country-blocked videos.
- **Bandwidth:** Render's free tier includes limited monthly
  bandwidth — video downloads are heavy; watch usage in the
  dashboard.

## Bypass stack (free, no paid proxy, no user cookies)

Researched from the yt-dlp community (bgutil-ytdlp-pot-provider,
yt-dlp-rescue, LyrifusionBot's 9-layer stack, BlaxDEV
YT-Media-Downloader) and built into the image:

- **PO-token server (bgutil, in-container).** The Dockerfile
  clones `Brainicism/bgutil-ytdlp-pot-provider` (pinned 2.0.2),
  builds its Node server, and the Bun server starts it at boot on
  `127.0.0.1:4416`. The pip plugin (`bgutil-ytdlp-pot-provider`,
  same version) finds it automatically and mints a fresh
  proof-of-origin token per video — no cookies, no paid service.
  A hand-supplied `PO_TOKEN` env var still works as an override.
- **EJS challenge solver.** Every yt-dlp call passes
  `--remote-components ejs:github`, so the n-challenge solver is
  the constantly-updated one from GitHub, not the copy bundled
  in yt-dlp. Node 22 (official tarball) + Deno 2.9.8 are both in
  the image as JS runtimes.
- **Client rotation.** YouTube routes try `android_creator`
  (fast lane), `mediaconnect`, `android`, `tv`, `android_vr`,
  `tv_downgraded`, `mweb`, `ios`, `web`, `web_safari`,
  `web_creator`, `web_embedded` — the web client is SABR-only
  360p now, so the non-web clients carry the quality list.
- **IPv4 forcing.** `--force-ipv4` on every yt-dlp call
  (datacenter IPv6 is often unroutable/blackholed).
- **TikTok via tikwm.** TikTok lookups race a free no-key API
  (`tikwm.com`) that returns the direct no-watermark file, exact
  size and music track; yt-dlp routes still run as backup.
- **Instagram** still has no free cookie-free fix: its API
  demands login from datacenter IPs (verified), and the
  page-scrape route is the only path. The `ddinstagram` proxy
  was tested and returns empty replies from this host.

Honest limits: a PO token makes traffic look legitimate, but a
hard-flagged datacenter IP can still be refused with a valid
token (upstream's own caution) — and a token mint takes ~12s,
so the first YouTube lookup after boot is slow. Layers that
were deliberately NOT taken: user-browser cookies (the owner
refused to hand over cookies), paid residential proxies,
SoundCloud fallback (only fits a song-search bot, not pasted
links), Groq/JioSaavn search (needs API keys, only fits text
queries), and moving off Render to AWS EC2 (the LyrifusionBot
author's own fix — better IP reputation, but paid).

## Run on your own VPS

```sh
# needs: Bun, Node, Python 3, yt-dlp, curl_cffi, ffmpeg on PATH
# (pip install yt-dlp curl_cffi)
bun install
bun run build:client
PORT=3000 DATA_DIR=./data ADMIN_PASSWORD='choose-one' bun run server/src/index.ts
```

Or build the Docker image:

```sh
docker build -t video-downloader .
docker run -p 3000:3000 -e ADMIN_PASSWORD='choose-one' \
  -v ./data:/app/data video-downloader
```

## How it works

- `server/src/index.ts` — Bun.serve: static client, `POST
  /api/<action>`, finished files at `/files/<key>`, 10-minute
  expiry sweep, `/healthz`.
- `server/src/actions.ts` — the 20 actions (lookup, download,
  settings/admin, blog, extension package).
- `server/src/privileged.ts` — yt-dlp/ffmpeg engine: info
  extraction, per-platform scrape routes, exact-size probing,
  download jobs with progress + auto-retry.
- `server/src/db.ts` + `drizzle/` — SQLite (Drizzle) migrations.
- `server/src/store.ts` — local file store (thumbnails, finished
  downloads, extension zip) served at `/files/`.
- `client/` — the React app; `client/src/api.ts` calls
  `/api/<action>` with fetch.

## What changed vs the hosted version

- No `@hatch/space-sdk`: no blob storage (local files), no
  worker/host split (yt-dlp runs in-process), no background agent
  (the two agent fallbacks run directly: lookup retries inline,
  download fallback spawns the same yt-dlp script detached).
- Same user rules: exact MB sizes only, Video/MP3 tabs, only
  qualities that exist, 10-minute file expiry (max 1 hour), no
  history, English UI, PWA install, admin page at a renameable
  path, blog posts + replies, Chrome extension zip served from
  the site itself.
