// Privileged host-side handlers: run yt-dlp / ffmpeg on this machine.
//
// The action worker cannot spawn processes, so every yt-dlp call lives
// here. Downloads are started as detached background processes and
// polled through `downloadStatus`; finished files are handed back to
// the action in base64 chunks via `readDownloadChunk`.
//
// Proven recipe (same host setup as Dub Downloader Live, tested
// 2026-11-30 for YouTube + TikTok):
//   PYTHONPATH=$HOME/.local/lib/python3.12/site-packages \
//   ~/.local/bin/yt-dlp --no-playlist --js-runtimes <detected-runtime> -J <url>
// The JS runtime is detected at startup (Deno first, then Node /
// Bun / QuickJS) and passed with its explicit path; a PO token is
// attached from the PO_TOKEN env var when one is set (see above).
// yt-dlp supports 1752 extractors; this file stays platform-generic —
// the URL decides everything.

import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import {
existsSync,
mkdirSync,
readFileSync,
readdirSync,
rmSync,
statSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { z } from "zod";
import { DATA_DIR } from "./config";

const HOME = homedir();
const LOCAL_YTDLP = join(HOME, ".local", "bin", "yt-dlp");
const LOCAL_PY_PACKAGES = join(
  HOME,
  ".local",
  "lib",
  "python3.12",
  "site-packages",
);
// yt-dlp location: explicit env override, else the per-user install
// this host uses, else the pip install locations (pip as root lands
// in /usr/local/bin, a system package in /usr/bin — which one exists
// depends on how the image was built), else whatever is on PATH.
// The first existing candidate wins; the resolved path is exported
// so the startup self-check and the lookup diagnostics use the
// exact same binary the resolver runs.
const YTDLP_CANDIDATES: Array<string | undefined> = [
  process.env.YTDLP_PATH,
  LOCAL_YTDLP,
  "/usr/local/bin/yt-dlp",
  "/usr/bin/yt-dlp",
];
export const YTDLP =
  YTDLP_CANDIDATES.find((p) => p && existsSync(p)) ?? "yt-dlp";
// Child env for yt-dlp / python / ffmpeg: keep the host PATH (so a
// PATH-installed yt-dlp works), add the local user bin, and add
// PYTHONPATH only when the local user install actually needs it.
const CHILD_ENV: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) {
  if (typeof v === "string") CHILD_ENV[k] = v;
}
CHILD_ENV.PATH =
  `/usr/local/bin:/usr/bin:/bin:${join(HOME, ".local", "bin")}:${process.env.PATH ?? ""}`;
const PY_PACKAGES =
  process.env.PYTHONPATH ||
  (existsSync(LOCAL_PY_PACKAGES) ? LOCAL_PY_PACKAGES : "");
if (PY_PACKAGES) CHILD_ENV.PYTHONPATH = PY_PACKAGES;
// The child environment yt-dlp actually runs under (PATH +
// PYTHONPATH for the per-user install). Exported so the startup
// self-check tests the binary exactly the way the resolver runs
// it — a bare `yt-dlp --version` in the server's own env can fail
// on a missing PYTHONPATH even though every lookup would work.
export const YTDLP_ENV = CHILD_ENV;
// JavaScript runtime for yt-dlp's n-challenge solver. The desktop
// bypass detects one the same way — local tools, then PATH — and
// passes it with its explicit path. Render's logs proved this
// image had NO runtime ("No supported JavaScript runtime could be
// found"), which silently drops formats even when a lookup
// succeeds. Deno first: it is yt-dlp's default runtime and the
// smallest install; Node and Bun are the fallbacks. Resolved once
// at startup — the runtime does not change while the server runs.
// (Verified live: with Deno 2.9.8 installed, yt-dlp accepts
// --js-runtimes deno:<path> and returns full formats. Note the
// n-challenge warning can still appear for some clients even with
// a runtime present — the runtime being there is necessary, not
// a guarantee that every challenge solves.)
const JS_RUNTIME_CANDIDATES = ["deno", "node", "bun", "quickjs", "qjs"];
export function findJsRuntime(): { name: string; path: string } | null {
  for (const name of JS_RUNTIME_CANDIDATES) {
    const found = Bun.which(name);
    if (found) return { name, path: found };
  }
  return null;
}
const JS_RUNTIME = findJsRuntime();
// The --js-runtimes flag, with the explicit path (yt-dlp accepts a
// bare name too, but the explicit path removes any PATH doubt in
// the child env).
export function jsRuntimeArgs(): string[] {
  return JS_RUNTIME
    ? ["--js-runtimes", `${JS_RUNTIME.name}:${JS_RUNTIME.path}`]
    : [];
}
// Shell form of the same flag, for the hand-built download
// commands (privileged mk() and the actions.ts fallback script).
// When no runtime is installed the flag is omitted entirely —
// yt-dlp then tries Deno by default, exactly as before.
export function jsRuntimeShellArg(): string {
  return JS_RUNTIME
    ? `--js-runtimes ${JS_RUNTIME.name}:${JS_RUNTIME.path}`
    : "";
}

// PO token, two sources (both free, no user cookies):
//
// (1) PO_TOKEN env var — a hand-supplied token, passed exactly as
// the desktop bypass passes it: --extractor-args
// youtube:po_token=web+<token>. Short-lived and bound to the
// session that minted it; set it in the Render dashboard if you
// have one. The token is never logged.
//
// (2) bgutil PO-token server — the FREE AUTOMATIC source (the
// LyrifusionBot stack uses the same one): a small Node server on
// 127.0.0.1:4416 solves YouTube's BotGuard challenge and mints a
// fresh token per video. The pip plugin
// (bgutil-ytdlp-pot-provider, installed in the image) finds the
// server at its default URL and attaches the token to YouTube
// web-client requests; the explicit base_url arg below pins it.
// No cookies, no paid service, nothing leaves the box. Honest
// limit (upstream's own caution): a token makes traffic look more
// legitimate, but a hard-flagged datacenter IP can still be
// refused with a valid token — the token is necessary, not a
// guarantee. The server is started once at boot (fire-and-forget);
// if its directory is absent (local dev without the Docker build)
// the routes simply run without it.
const PO_TOKEN = (process.env.PO_TOKEN ?? "").trim();
export function poTokenArgs(url: string): string[] {
  if (!PO_TOKEN || !/youtube\.com|youtu\.be/i.test(url)) return [];
  return ["--extractor-args", `youtube:po_token=web+${PO_TOKEN}`];
}
export function poTokenShellArg(url: string): string {
  if (!PO_TOKEN || !/youtube\.com|youtu\.be/i.test(url)) return "";
  return `--extractor-args "youtube:po_token=web+${PO_TOKEN}"`;
}
// PO-token server supervisor. The server dir is /opt/pot-server
// in the Docker image (Dockerfile clones + builds it there);
// POT_SERVER_DIR overrides it for local testing.
const POT_SERVER_DIR =
  process.env.POT_SERVER_DIR ?? "/opt/pot-server/server";
const POT_SERVER_URL =
  process.env.POT_SERVER_URL ?? "http://127.0.0.1:4416";
let potServerUp = false;
let potServerTried = false;
export function isPotServerUp(): boolean {
  return potServerUp;
}
async function ensurePotServer(): Promise<boolean> {
  if (potServerUp || potServerTried) return potServerUp;
  potServerTried = true;
  const mainJs = join(POT_SERVER_DIR, "build", "main.js");
  const nodeBin = Bun.which("node");
  if (!nodeBin || !existsSync(mainJs)) {
    console.log(
      "[pot] server not installed (no build/main.js) — YouTube routes run without auto PO tokens",
    );
    return false;
  }
  try {
    const child = spawn(nodeBin, [mainJs, "--port", "4416"], {
      cwd: POT_SERVER_DIR,
      env: { ...process.env },
      stdio: "ignore",
    });
    child.on("error", (e) => {
      console.error(`[pot] server failed to start: ${String(e)}`);
      potServerUp = false;
    });
    child.unref?.();
    // Wait for /ping — the first mint after boot takes ~12s, so
    // the budget is generous. Lookups in the meantime run without
    // the explicit base_url arg; the plugin still auto-detects the
    // server once it answers.
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${POT_SERVER_URL}/ping`, {
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          potServerUp = true;
          console.log("[pot] PO-token server up at 127.0.0.1:4416");
          return true;
        }
      } catch {
        // Not up yet.
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    console.error(
      "[pot] server did not answer /ping within 90s — YouTube routes run without auto PO tokens",
    );
    return false;
  } catch (e) {
    console.error(`[pot] server start error: ${String(e)}`);
    return false;
  }
}
// Start it at boot; never blocks the server from listening.
void ensurePotServer();
export function potServerArgs(url: string): string[] {
  if (!potServerUp || !/youtube\.com|youtu\.be/i.test(url)) return [];
  return [
    "--extractor-args",
    `youtubepot-bgutilhttp:base_url=${POT_SERVER_URL}`,
  ];
}
export function potServerShellArg(url: string): string {
  if (!potServerUp || !/youtube\.com|youtu\.be/i.test(url)) return "";
  return `--extractor-args "youtubepot-bgutilhttp:base_url=${POT_SERVER_URL}"`;
}
// Shell prefix for invoking yt-dlp from hand-built scripts (the
// download fallback in actions.ts): includes PYTHONPATH when the
// local user install needs it.
export function ytdlpShellPrefix(): string {
  return CHILD_ENV.PYTHONPATH
    ? `PYTHONPATH=${CHILD_ENV.PYTHONPATH} ${YTDLP}`
    : YTDLP;
}
const JOBS_DIR = join(DATA_DIR, "jobs");
// 1 GB cap: 4K (2160p) files routinely exceed the old 250 MB limit, and
// the user explicitly wants 4K downloadable at full resolution.
const MAX_FILE_BYTES = 1024 * 1024 * 1024;

const formatShape = z.object({
  qualityKey: z.string(),
  label: z.string(),
  selector: z.string(),
  height: z.number().nullable(),
  kind: z.string(),
  // EXACT file size in bytes (from the stream URLs' Content-Length;
  // video+audio streams summed for merged qualities; bitrate×duration
  // for the CBR MP3 tiers). null = no exact size could be obtained,
  // and the UI then shows no size at all — never an estimate.
  filesizeExact: z.number().nullable(),
  // Direct CDN file URL for this quality when a single combined
  // (video+audio) stream exists — the browser can start downloading
  // it the instant the user taps, with no server round-trip. "" when
  // the quality only exists as separate video/audio streams that
  // must be merged server-side first.
  directUrl: z.string(),
  // For audio tiers: the MP3 bitrate (kbps) to encode at. null for
  // video tiers and the plain best-audio fallback.
  audioBitrate: z.number().nullable(),
  // True when the file this row downloads contains an audio track.
  // False only for a video-only stream with no audio merged in —
  // the UI labels those rows "Video (No Sound)".
  hasAudio: z.boolean(),
});

// ---------------- yt-dlp info ----------------

// Diagnostics attached to every yt-dlp route result: the exact
// command run, its exit code, and the tail of stderr. The lookup
// failure path logs these (server-side only — never sent to the
// client) so a silent "couldn't fetch" on Render can be traced to
// its real cause — a missing binary, a bot check, a timeout —
// instead of guessed at. `aborted` marks routes killed the moment
// a sibling route won, so they are not mistaken for real failures.
type YtdlpDiag = {
  command: string;
  exitCode: number | string | null;
  stderrTail: string;
  aborted: boolean;
};

function runYtdlpJson(
  extraArgs: string[],
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{
  data: Record<string, unknown> | null;
  botBlocked: boolean;
  loginRequired: boolean;
  regionBlocked: boolean;
  error: string;
  diag: YtdlpDiag | null;
}> {
  // --force-ipv4 (LyrifusionBot layer 7): datacenter hosts often
  // have unroutable IPv6 and yt-dlp blackholes trying it first.
  // --remote-components ejs:github (layer 3): yt-dlp downloads
  // the external, constantly-updated JS challenge solver from
  // GitHub instead of relying on the solver bundled in yt-dlp,
  // which goes stale when YouTube changes its n-challenge.
  // potServerArgs attaches the bgutil token server when it is up.
  const argv = [
    "--no-playlist",
    "--force-ipv4",
    "--remote-components",
    "ejs:github",
    ...jsRuntimeArgs(),
    ...poTokenArgs(url),
    ...potServerArgs(url),
    "--socket-timeout",
    "10",
    ...extraArgs,
    "-J",
    url,
  ];
  return new Promise((resolve) => {
    execFile(
      YTDLP,
      argv,
      { env: CHILD_ENV, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, signal },
      (err, stdout, stderr) => {
        const out = (stdout ?? "").trim();
        const stderrText = stderr ?? "";
        const wasAborted =
          Boolean(signal?.aborted) ||
          /abort/i.test(err ? String(err.message) : "");
        const diag: YtdlpDiag = {
          command: `${YTDLP} ${argv.join(" ")}`,
          exitCode: err
            ? ((err as unknown as { code?: number | string }).code ?? null)
            : 0,
          stderrTail: stderrText.trim().slice(-600),
          aborted: wasAborted,
        };
        if (!err && out) {
          try {
            resolve({
              data: JSON.parse(out) as Record<string, unknown>,
              botBlocked: false,
              loginRequired: false,
              regionBlocked: false,
              error: "",
              diag: null,
            });
            return;
          } catch {
            resolve({ data: null, botBlocked: false, loginRequired: false, regionBlocked: false, error: "Could not read the site's reply.", diag });
            return;
          }
        }
        const errText = `${stderrText}\n${err ? String(err.message) : ""}`;
        // Region lock: the uploader has not made the video
        // available in the country this server's egress IP sits in
        // (verified live: EVERY YouTube player client — web, embed,
        // TV, Android, iOS, mweb, VR, music — returns this identical
        // error for a country-blocked video, and YouTube ignores
        // geo-bypass headers). It is a definitive answer about THIS
        // server's location, not a bot check and not a login wall,
        // so it wins over both and no other route can beat it.
        const region =
          /not made this video available in your country|not available in your country|not available in your region|geo.?restrict|region.?restrict/i.test(
            errText,
          );
        const bot = !region && /sign in to confirm|not a bot/i.test(errText);
        // IMPORTANT: YouTube bot-check errors say "Use --cookies … for
        // the authentication" — a bare "cookies" match misclassified
        // public YouTube links as login-walled. Only treat an error as
        // login when the post itself is private / login-gated, and
        // never when it is really a bot check.
        const login =
          !region &&
          !bot &&
          // Vimeo's extractor limitation is NOT a login wall: its
          // "web client only works when logged-in" message fires for
          // PUBLIC videos too (the working route is the public
          // player config, which the Vimeo scrape uses). Never let
          // it classify a public video as login-walled.
          !/web client only works when logged-in/i.test(errText) &&
          /login required|logged-in|empty media response|this video is private|video is private|private video|account is private|private account|sign in to view/i.test(
            errText,
          );
        const lastLine =
          errText.split("\n").map((s) => s.trim()).filter(Boolean).pop() ?? "yt-dlp failed.";
        resolve({ data: null, botBlocked: bot, loginRequired: login, regionBlocked: region, error: lastLine.slice(0, 200), diag });
      },
    );
  });
}

type FormatOpt = z.infer<typeof formatShape>;

// Internal parse result: a FormatOpt plus the pieces its exact size
// is assembled from (resolved in parallel by fetchInfoHandler, never
// shown to the client): exactBytes = bytes already known exactly
// (a format's own declared filesize), headUrls = plain file URLs to
// HEAD for Content-Length, hlsUrls = HLS playlists whose segment
// sizes are summed.
type ParsedFormat = FormatOpt & {
  headUrls: string[];
  hlsUrls: string[];
  exactBytes: number;
};


const PLATFORM_NAMES: Record<string, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
  twitter: "X (Twitter)",
  vimeo: "Vimeo",
  dailymotion: "Dailymotion",
  twitch: "Twitch",
  reddit: "Reddit",
  soundcloud: "SoundCloud",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  bilibili: "Bilibili",
  streamable: "Streamable",
};

function platformName(info: Record<string, unknown>): string {
  const key = String(info.extractor_key ?? info.extractor ?? "").toLowerCase();
  for (const [k, v] of Object.entries(PLATFORM_NAMES)) {
    if (key.includes(k)) return v;
  }
  const base = key.split(":")[0] ?? "";
  return PLATFORM_NAMES[base] ?? (base ? base[0]!.toUpperCase() + base.slice(1) : "Web");
}

function isWatermarkedFormat(f: Record<string, unknown>): boolean {
  const note = `${String(f.format_note ?? "")} ${String(f.format ?? "")}`;
  return /watermark/i.test(note);
}

// TikTok serves two copies of every video: the clean original streams
// (format ids like h264_720p_… / bytevc1_1080p_…) and one "download"
// format that yt-dlp itself flags as "watermarked" — the share copy
// with the TikTok logo burned in (verified live 2026-11-30:
// `yt-dlp -F` on a TikTok video lists `download … Untested,
// watermarked`, while the h264_*/bytevc1_* streams carry no such
// flag). Never offer or select the watermarked one: each quality
// option pins the exact clean format ids, with a
// watermark-excluding selector as fallback. TikTok is portrait-first,
// so the quality number is the short side — min(width, height) —
// matching the "720p"/"1080p" names yt-dlp itself gives these streams.
function parseTikTokFormats(formats: Record<string, unknown>[]): ParsedFormat[] {
  const clean = formats.filter((f) => {
    const id = String(f.format_id ?? "").toLowerCase();
    if (id === "audio" || id.includes("download")) return false;
    if (isWatermarkedFormat(f)) return false;
    const vcodec = f.vcodec;
    const hasVideo = vcodec != null && vcodec !== "none";
    return (
      hasVideo ||
      (typeof f.width === "number" && typeof f.height === "number")
    );
  });
  type Cand = {
    id: string;
    tbr: number;
    h264: boolean;
    url: string;
    // The stream's own declared byte count from the lookup JSON
    // (yt-dlp's `filesize` — exact, unlike `filesize_approx`).
    // TikTok's API reports it for every clean stream, and it is
    // the ONLY reliable size source for TikTok: its CDN refuses
    // HEAD/Range probes from this host (403 with a 515-byte error
    // body), which is exactly why TikTok rows used to show no size
    // while the CBR-computed MP3 size showed fine.
    size: number | null;
  };
  const groups = new Map<number, Cand[]>();
  for (const f of clean) {
    const w = typeof f.width === "number" ? f.width : null;
    const h = typeof f.height === "number" ? f.height : null;
    const eff = w != null && h != null ? Math.min(w, h) : (h ?? w);
    if (eff == null || eff < 100) continue;
    const id = String(f.format_id ?? "");
    if (!id) continue;
    const cand: Cand = {
      id,
      tbr: typeof f.tbr === "number" ? f.tbr : 0,
      // Prefer H.264 over H.265/bytevc1 at the same size: it plays
      // everywhere without a transcode.
      h264: /264|avc/i.test(String(f.vcodec ?? "")),
      url: typeof f.url === "string" ? f.url : "",
      size: typeof f.filesize === "number" ? f.filesize : null,
    };
    const list = groups.get(eff) ?? [];
    list.push(cand);
    groups.set(eff, list);
  }
  const out: ParsedFormat[] = [];
  for (const eff of [...groups.keys()].sort((a, b) => b - a)) {
    const cands = (groups.get(eff) ?? []).sort((a, b) =>
      a.h264 !== b.h264 ? (a.h264 ? -1 : 1) : b.tbr - a.tbr,
    );
    const ids = cands.slice(0, 2).map((c) => c.id);
    const top = cands[0];
    if (ids.length === 0 || !top) continue;
    out.push({
      qualityKey: String(eff),
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : `${eff}p`,
      selector: `${ids.join("/")}/b[format_id!*=download]`,
      height: eff,
      kind: "video",
      filesizeExact: null,
      // TikTok streams are combined (video+audio in one file), so the
      // top candidate's own CDN URL downloads instantly in the browser.
      directUrl: top.url,
      audioBitrate: null,
      hasAudio: true,
      // The declared filesize IS this tier's exact size — no probe
      // needed (and TikTok's CDN refuses probes from here anyway).
      // Only when the API reported no size do we fall back to a
      // HEAD probe of the stream URL.
      headUrls: top.size == null && top.url ? [top.url] : [],
      hlsUrls: [],
      exactBytes: top.size ?? 0,
    });
    if (out.length >= 8) break;
  }
  if (out.length === 0 && clean.length > 0) {
    out.push({
      qualityKey: "best",
      label: "Best quality",
      selector: "b[format_id!*=download]/bv*[format_id!*=download]+ba",
      height: null,
      kind: "video",
      filesizeExact: null,
      directUrl: "",
      audioBitrate: null,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  return out;
}

// How measurable a format is: an exact declared size is best, a
// probeable URL is next, neither is worst. Resolver routes disagree
// wildly here (YouTube's embed/web responses declare every size;
// its android/SABR response declares none and may not even carry
// direct URLs), so every "pick the representative stream" choice
// prefers measurable formats — a tier can only show its exact size
// if the stream it pins can be measured.
function measureScore(f: Record<string, unknown>): number {
  return (
    (typeof f.filesize === "number" ? 2 : 0) +
    (typeof f.url === "string" && f.url ? 1 : 0)
  );
}

// Is this format an audio-only stream? The obvious signal is
// vcodec "none" with a real audio codec — but X (Twitter) reports
// its HLS audio renditions with acodec MISSING entirely (only
// audio_ext "mp4", video_ext "none" and an abr give them away), so
// requiring acodec made X look like it had no audio at all: no MP3
// tiers, and video tiers that downloaded SILENT. A format counts
// as audio-only when it carries no video stream and at least one
// audio signal; a combined file (vcodec set) never counts, and a
// codec-less file with dimensions (X's progressive MP4s) doesn't
// either.
function isAudioOnlyFormat(f: Record<string, unknown>): boolean {
  const v = f.vcodec;
  const a = f.acodec;
  if (a === "none") return false;
  if (v != null && v !== "none") return false;
  return (
    v === "none" ||
    f.video_ext === "none" ||
    a != null ||
    (typeof f.abr === "number" && f.abr > 0 && typeof f.width !== "number")
  );
}

// The best standalone audio stream (used to pin merged downloads and
// to decide which MP3 bitrate tiers the source can honestly feed).
function bestAudioFormat(
  formats: Record<string, unknown>[],
): {
  id: string;
  url: string;
  abr: number;
  size: number | null;
  protocol: string;
} | null {
  let best: {
    id: string;
    url: string;
    abr: number;
    size: number | null;
    protocol: string;
  } | null = null;
  let bestScore = -1;
  for (const f of formats) {
    if (!isAudioOnlyFormat(f)) continue;
    const abr =
      typeof f.abr === "number"
        ? f.abr
        : typeof f.tbr === "number"
          ? f.tbr
          : 0;
    const score = measureScore(f);
    if (!best || score > bestScore || (score === bestScore && abr > best.abr)) {
      bestScore = score;
      best = {
        id: String(f.format_id ?? ""),
        url: typeof f.url === "string" ? f.url : "",
        abr,
        // yt-dlp's `filesize` is the stream's exact declared byte
        // count (unlike filesize_approx, which we never use).
        size: typeof f.filesize === "number" ? f.filesize : null,
        protocol: String(f.protocol ?? ""),
      };
    }
  }
  return best;
}

// MP3 tiers — the FULL standard bitrate ladder, from the lowest
// rung (8K) up to the highest the source audio can really feed,
// capped at 128K (the owner's ceiling). Every rung at or below the
// cap is offered, not just one: each tier is encoded CBR at exactly
// that bitrate from the best source audio, so every rung is a real
// file and its size is exact by construction: bitrate × duration.
// A rung above the source's own bitrate would be an upsample — a
// bigger file claiming quality that isn't there — so the ladder
// stops at the first rung that covers the source bitrate.
const MP3_BITRATE_LADDER = [128, 112, 96, 80, 64, 56, 48, 40, 32, 24, 16, 8];

// The best COMBINED stream (picture + sound in one file). Some
// platforms serve nothing else — Facebook's sd/hd are exactly this
// — so when a video has no standalone audio stream, its MP3 tiers
// are extracted from the combined file instead of not existing.
function bestCombinedFormat(
  formats: Record<string, unknown>[],
): { id: string; abr: number } | null {
  let best: { id: string; abr: number; h: number; tbr: number } | null = null;
  for (const f of formats) {
    const v = f.vcodec;
    const a = f.acodec;
    if (v == null || v === "none" || a == null || a === "none") continue;
    const h = typeof f.height === "number" ? f.height : 0;
    const tbr = typeof f.tbr === "number" ? f.tbr : 0;
    if (!best || h > best.h || (h === best.h && tbr > best.tbr)) {
      best = {
        id: String(f.format_id ?? ""),
        abr: typeof f.abr === "number" ? f.abr : 0,
        h,
        tbr,
      };
    }
  }
  return best ? { id: best.id, abr: best.abr } : null;
}

function audioTierFormats(
  formats: Record<string, unknown>[],
  durationSec: number | null,
): ParsedFormat[] {
  const best = bestAudioFormat(formats);
  // No standalone audio stream (Facebook!): extract the MP3s from
  // the best combined file instead — the download pins that exact
  // format and yt-dlp's --extract-audio pulls its audio track.
  const combined = best ? null : bestCombinedFormat(formats);
  if (!best && !combined) return [];
  const sourceAbr = best ? best.abr : (combined?.abr ?? 0);
  const selector = best
    ? best.id
      ? `${best.id}/ba/b`
      : "ba/b"
    : combined && combined.id
      ? `${combined.id}/b`
      : "b";
  // Cap: the highest ladder rung the source can really feed — the
  // largest rung at or below the source bitrate, never an upsample
  // (128K when the source bitrate is unknown — the historical floor
  // tier — and never above the owner's 128K ceiling).
  const cap =
    sourceAbr > 0
      ? (MP3_BITRATE_LADDER.find((br) => br <= Math.max(8, Math.min(sourceAbr, 128))) ??
        128)
      : 128;
  const out: ParsedFormat[] = [];
  for (const br of MP3_BITRATE_LADDER) {
    if (br > cap) continue;
    out.push({
      qualityKey: `audio${br}`,
      label: `MP3 ${br}K`,
      selector,
      height: null,
      kind: "audio",
      filesizeExact:
        durationSec != null && durationSec > 0
          ? Math.round(((br * 1000) / 8) * durationSec)
          : null,
      directUrl: "",
      audioBitrate: br,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  return out;
}

function parseFormats(info: Record<string, unknown>): ParsedFormat[] {
  const formats = Array.isArray(info.formats)
    ? (info.formats as Record<string, unknown>[])
    : [];
  const durationSec = typeof info.duration === "number" ? info.duration : null;
  const extractorKey = String(
    info.extractor_key ?? info.extractor ?? "",
  ).toLowerCase();
  if (extractorKey.includes("tiktok")) {
    return [
      ...parseTikTokFormats(formats),
      ...audioTierFormats(formats, durationSec),
    ];
  }
  // REAL qualities only: tiers are built from the distinct resolutions
  // actually present in this video's own format list — never from a
  // fixed ladder of hoped-for heights. Each tier is labelled by the
  // resolution that really exists, measured on the short side
  // (min(width, height)) so a 1080x1920 portrait video is 1080p, not
  // "1920p". 2160 appears exactly when the source truly has a 2160
  // stream — and not when it doesn't.
  type Group = {
    eff: number;
    maxH: number;
    // Best combined stream (sound in the same file) at this resolution.
    combinedId: string;
    combinedUrl: string;
    combinedTbr: number;
    combinedSize: number | null;
    combinedScore: number;
    combinedProtocol: string;
    // Best video stream at this resolution (for separate-stream tiers).
    vidId: string;
    vidUrl: string;
    vidFps: number;
    vidTbr: number;
    vidSize: number | null;
    vidProtocol: string;
    vidScore: number;
  };
  const groups = new Map<number, Group>();
  for (const f of formats) {
    const vcodec = f.vcodec;
    const acodec = f.acodec;
    const hasA = acodec != null && acodec !== "none";
    const w = typeof f.width === "number" ? f.width : null;
    const h = typeof f.height === "number" ? f.height : null;
    if (w == null && h == null) continue;
    // Codec-less PROGRESSIVE file: X (Twitter) reports its plain
    // MP4 variants (format ids http-*) with vcodec AND acodec both
    // null — only the dimensions, ext and tbr say what they are.
    // They are complete files WITH sound (their tbr is the total
    // variant bitrate), so they belong in the tier as its combined
    // stream: the download is that exact file and its size is one
    // HEAD probe. Skipping them (the old behaviour) left only the
    // HLS renditions, whose sizes need dozens of segment probes —
    // through this host's proxy those routinely blew the size
    // budget, so every X video row showed no MB.
    const codecLessProgressive =
      vcodec == null &&
      !isAudioOnlyFormat(f) &&
      !String(f.protocol ?? "").includes("m3u8") &&
      (f.ext === "mp4" ||
        (typeof f.url === "string" && f.url.includes(".mp4")));
    if ((vcodec == null || vcodec === "none") && !codecLessProgressive) {
      continue;
    }
    const eff = w != null && h != null ? Math.min(w, h) : ((h ?? w) as number);
    if (eff < 100) continue;
    const actualH = h ?? eff;
    const g = groups.get(eff) ?? {
      eff,
      maxH: actualH,
      combinedId: "",
      combinedUrl: "",
      combinedTbr: -1,
      combinedSize: null,
      combinedScore: -1,
      combinedProtocol: "",
      vidId: "",
      vidUrl: "",
      vidFps: -1,
      vidTbr: -1,
      vidSize: null,
      vidProtocol: "",
      vidScore: -1,
    };
    if (actualH > g.maxH) g.maxH = actualH;
    const url = typeof f.url === "string" ? f.url : "";
    const tbr = typeof f.tbr === "number" ? f.tbr : 0;
    const fps = typeof f.fps === "number" ? f.fps : 0;
    const exactSize = typeof f.filesize === "number" ? f.filesize : null;
    const score = measureScore(f);
    if (
      !codecLessProgressive &&
      (score > g.vidScore ||
        (score === g.vidScore &&
          (fps > g.vidFps || (fps === g.vidFps && tbr > g.vidTbr))))
    ) {
      g.vidScore = score;
      g.vidFps = fps;
      g.vidTbr = tbr;
      g.vidId = String(f.format_id ?? "");
      g.vidUrl = url;
      g.vidSize = exactSize;
      g.vidProtocol = String(f.protocol ?? "");
    }
    // A combined stream can go straight to the browser the moment the
    // user taps: keep the best one's id + URL for this tier.
    if (
      (hasA || codecLessProgressive) &&
      url &&
      (score > g.combinedScore ||
        (score === g.combinedScore && tbr > g.combinedTbr))
    ) {
      g.combinedScore = score;
      g.combinedTbr = tbr;
      g.combinedId = String(f.format_id ?? "");
      g.combinedUrl = url;
      g.combinedSize = exactSize;
      g.combinedProtocol = String(f.protocol ?? "");
    }
    groups.set(eff, g);
  }
  const bestAudio = bestAudioFormat(formats);
  const out: ParsedFormat[] = [];
  for (const eff of [...groups.keys()].sort((a, b) => b - a)) {
    // Drop near-duplicates (e.g. 720 vs 718) — keep the higher one.
    if (out.some((o) => o.height != null && Math.abs(o.height - eff) / eff < 0.03)) continue;
    const g = groups.get(eff);
    if (!g) continue;
    let selector: string;
    let directUrl = "";
    let headUrls: string[] = [];
    let hlsUrls: string[] = [];
    let exactBytes = 0;
    // Whether the file this tier downloads will contain sound:
    // a combined stream carries it, a pinned video+audio pair is
    // merged with it, but a lone video stream (no audio format
    // exists for this video at all) stays silent — the UI labels
    // those rows "Video (No Sound)".
    let hasAudio = true;
    if (g.combinedUrl) {
      // One file with sound: the browser can take it directly, and the
      // server downloads this exact same stream — one exact size.
      directUrl = g.combinedUrl;
      selector = g.combinedId
        ? `${g.combinedId}/b[height<=${g.maxH}]`
        : `b[height<=${g.maxH}]`;
      if (g.combinedSize != null) exactBytes = g.combinedSize;
      else if (
        g.combinedProtocol.includes("m3u8") ||
        g.combinedUrl.includes(".m3u8")
      ) {
        hlsUrls = [g.combinedUrl];
      } else headUrls = [g.combinedUrl];
    } else if (g.vidUrl) {
      // Separate video + audio streams, pinned by exact format id so
      // the sizes we measure are the sizes that actually download.
      if (g.vidSize != null) exactBytes += g.vidSize;
      else if (g.vidProtocol.includes("m3u8")) hlsUrls = [g.vidUrl];
      else headUrls = [g.vidUrl];
      if (bestAudio && bestAudio.id) {
        selector = `${g.vidId}+${bestAudio.id}/bv*[height<=${g.maxH}]+ba/b[height<=${g.maxH}]/b`;
        if (bestAudio.size != null) exactBytes += bestAudio.size;
        else if (bestAudio.url) {
          // An HLS audio stream (X's audio renditions are exactly
          // this) must be measured by summing its segments: a HEAD
          // on the playlist URL returns the playlist TEXT's own
          // byte count, which silently poisoned every X tier's
          // size (video bytes + a few hundred playlist bytes would
          // be wrong; a refused HEAD dropped the size entirely).
          if (
            bestAudio.protocol.includes("m3u8") ||
            bestAudio.url.includes(".m3u8")
          ) {
            hlsUrls.push(bestAudio.url);
          } else {
            headUrls.push(bestAudio.url);
          }
        }
      } else {
        selector = `${g.vidId}/bv*[height<=${g.maxH}]/b`;
        hasAudio = false;
      }
    } else {
      selector = `bv*[height<=${g.maxH}]+ba/b[height<=${g.maxH}]/b`;
    }
    out.push({
      qualityKey: String(eff),
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : `${eff}p`,
      selector,
      height: eff,
      kind: "video",
      filesizeExact: null,
      directUrl,
      audioBitrate: null,
      hasAudio,
      headUrls,
      hlsUrls,
      exactBytes,
    });
    if (out.length >= 8) break;
  }
  if (out.length === 0) {
    // No resolution info at all (rare): one best option.
    out.push({
      qualityKey: "best",
      label: "Best quality",
      selector: "b/bv*+ba",
      height: null,
      kind: "video",
      filesizeExact: null,
      directUrl: "",
      audioBitrate: null,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  return [...out, ...audioTierFormats(formats, durationSec)];
}

function youtubeEmbedUrl(url: string): string | null {
  const m = /(?:v=|\/shorts\/|\/embed\/|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(url);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

type InfoResult = Awaited<ReturnType<typeof runYtdlpJson>>;

// Runs resolver routes IN PARALLEL and returns the first one that
// succeeds — a slow or blocked route never holds up the lookup.
// The moment a winner lands, every losing process is KILLED: left
// running, six yt-dlp processes would keep eating the machine's
// CPU for their full timeout and starve everything after them
// (thumbnail fetch, the next lookup, the page itself).
// SEQUENTIAL routes (anti-429, the desktop bypass's own rule:
// its downloads run one at a time from a queue, never in a burst).
// Routes run ONE at a time, first success wins, with a short
// pause between attempts. Firing 3-6 yt-dlp processes at one video
// in parallel hammers a single shared IP and makes a 429 MORE
// likely — the parallel race was fast when it worked, but it is
// exactly the pattern that gets an IP rate-limited. The timeoutMs
// is the WAVE's total budget, shared by its sequential routes:
// each attempt gets the time that is left, so a wave never runs
// longer than its cap however many routes it holds.
const ROUTE_DELAY_MS = 750;
async function raceRoutes(
  routes: { extra: string[]; target: string }[],
  timeoutMs: number,
): Promise<{ winner: InfoResult | null; results: InfoResult[] }> {
  const results: InfoResult[] = [];
  const deadline = Date.now() + timeoutMs;
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i]!;
    if (i > 0) {
      // Short breather between attempts — one request at a time,
      // never a burst.
      await new Promise((res) => setTimeout(res, ROUTE_DELAY_MS));
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const r = await runYtdlpJson(route.extra, route.target, remaining);
    results.push(r);
    if (r.data) return { winner: r, results };
  }
  return { winner: null, results };
}

// Exact byte size of a stream URL, from its own Content-Length. Falls
// back to a 1-byte Range probe (total from Content-Range) for CDNs
// that refuse HEAD. null when neither answers — the UI then shows no
// size rather than a guess.
async function headContentLength(
  url: string,
  timeoutMs = 3500,
): Promise<number | null> {
  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  };
  try {
    const head = await fetch(url, {
      method: "HEAD",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const len = Number(head.headers.get("content-length"));
    if (head.ok && Number.isFinite(len) && len > 0) return len;
  } catch {
    // Fall through to the Range probe.
  }
  try {
    const res = await fetch(url, {
      headers: { ...headers, Range: "bytes=0-0" },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const cr = res.headers.get("content-range");
    const total = cr ? Number(cr.split("/")[1]) : NaN;
    try {
      await res.body?.cancel();
    } catch {
      // Body already closed.
    }
    if (Number.isFinite(total) && total > 0) return total;
    // A non-OK response's Content-Length is its ERROR page's size,
    // not the file's (TikTok's CDN answers 403 with a 515-byte
    // body) — never report it as the file size.
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length"));
    return Number.isFinite(len) && len > 0 ? len : null;
  } catch {
    return null;
  }
}

// Bounded-concurrency gate for HLS segment probes. This host's
// egress proxy COLLAPSES when dozens of probes hit it at once:
// measured live on a Pinterest pin (2026-12-03), firing all 75
// segment HEADs of its five HLS tiers in parallel made EVERY probe
// time out — playlist fetch included — so every tier's sum came
// back null, lookup after lookup, and the rows never showed a
// size. The same 75 probes with at most ~6 in flight ALL answer
// (the proxy's total throughput is the limit, ~5 requests/second,
// not the per-request latency), so the sums complete in ~13s.
// Every segment probe in this process goes through this one gate,
// however many tier sums are running concurrently.
const MAX_SEGMENT_PROBES_IN_FLIGHT = 6;
let segmentProbeSlots = MAX_SEGMENT_PROBES_IN_FLIGHT;
const segmentProbeWaiters: Array<() => void> = [];
async function probeSegmentSize(url: string): Promise<number | null> {
  if (segmentProbeSlots > 0) {
    segmentProbeSlots -= 1;
  } else {
    await new Promise<void>((resolve) => {
      segmentProbeWaiters.push(resolve);
    });
  }
  try {
    return await headContentLength(url);
  } finally {
    const next = segmentProbeWaiters.shift();
    if (next) next();
    else segmentProbeSlots += 1;
  }
}

// Exact total size of an HLS stream: fetch the playlist and sum
// every segment's Content-Length (probed through the bounded gate
// above — never all at once). Returns null when anything can't be
// confirmed or the playlist is very long — the tier then simply
// shows no size.
async function hlsSegmentTotal(playlistUrl: string): Promise<number | null> {
  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  };
  try {
    let res = await fetch(playlistUrl, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    let text = await res.text();
    if (text.includes("#EXT-X-STREAM-INF")) {
      // Master playlist: follow the first variant once.
      const variant = text
        .split("\n")
        .map((s) => s.trim())
        .find((s) => s && !s.startsWith("#"));
      if (!variant) return null;
      const variantUrl = new URL(variant, playlistUrl).toString();
      res = await fetch(variantUrl, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      text = await res.text();
      return hlsSegmentTotalFromText(text, variantUrl);
    }
    return hlsSegmentTotalFromText(text, playlistUrl);
  } catch {
    return null;
  }
}

async function hlsSegmentTotalFromText(
  text: string,
  baseUrl: string,
): Promise<number | null> {
  const segments = text
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"))
    .map((s) => {
      try {
        return new URL(s, baseUrl).toString();
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  if (segments.length === 0 || segments.length > 150) return null;
  const sizes = await Promise.all(segments.map((u) => probeSegmentSize(u)));
  let total = 0;
  for (const n of sizes) {
    if (n == null) return null;
    total += n;
  }
  return total > 0 ? total : null;
}

// Fills filesizeExact for every tier IN PARALLEL (declared sizes +
// HEAD probes + HLS segment sums), so sizes never serialize into a
// long wait. A tier whose size cannot be confirmed keeps null — no
// size is shown for it, never an estimate.
//
// Two structural rules keep EVERY tier inside the deadline (the old
// version starved the low tiers — YouTube 360/240/144 came back
// sizeless while 1080/720/480 showed sizes):
//  - probes are shared by URL across tiers: every merged tier needs
//    the SAME best-audio stream measured, so it is probed once, not
//    once per tier;
//  - a tier's own probes run concurrently (video + audio at the
//    same time), never one after another.
// Each tier's result is written into the shared `out` array the
// moment ITS probes finish — not when the slowest tier finishes —
// so the deadline wrapper below can return a snapshot in which
// every tier that already measured keeps its size. (The old shape
// collected results through one Promise.all: when the deadline
// fired, tiers whose probes had completed seconds earlier were
// thrown away together with the one slow tier, and whole videos —
// X above all — came back with every size null.)
async function resolveExactSizes(
  parsed: ParsedFormat[],
  out: FormatOpt[],
  headRetries: number,
): Promise<FormatOpt[]> {
  const headCache = new Map<string, Promise<number | null>>();
  const headOnce = (u: string): Promise<number | null> => {
    const hit = headCache.get(u);
    if (hit) return hit;
    const p = headContentLength(u);
    headCache.set(u, p);
    return p;
  };
  // A failed probe is retried (when headRetries allows) with a
  // fresh, longer-timeout request that bypasses the cached failure:
  // through this host's proxy a first HEAD to a CDN like
  // video.twimg.com can die transiently while the retry answers in
  // a second — and for X that single HEAD is the tier's ONLY size
  // source, so one transient failure must not cost the size.
  const headMeasure = async (u: string): Promise<number | null> => {
    let n = await headOnce(u);
    for (let i = 0; i < headRetries && n == null; i++) {
      n = await headContentLength(u, 6000);
      if (n != null) headCache.set(u, Promise.resolve(n));
    }
    return n;
  };
  await Promise.all(
    parsed.map(async (f, i) => {
      const { headUrls, hlsUrls, exactBytes, ...rest } = f;
      if (rest.filesizeExact != null) {
        out[i] = rest;
        return;
      }
      if (headUrls.length === 0 && hlsUrls.length === 0 && exactBytes === 0) {
        out[i] = rest;
        return;
      }
      let total = exactBytes;
      const headSizes = await Promise.all(headUrls.map(headMeasure));
      for (const n of headSizes) {
        if (n == null) {
          out[i] = { ...rest, filesizeExact: null };
          return;
        }
        total += n;
      }
      for (const u of hlsUrls) {
        const n = await hlsSegmentTotal(u);
        if (n == null) {
          out[i] = { ...rest, filesizeExact: null };
          return;
        }
        total += n;
      }
      out[i] = { ...rest, filesizeExact: total > 0 ? total : null };
    }),
  );
  return out;
}

// Speed guard: exact sizes are a nice-to-have, the quality list is
// the product — the owner requires the options on screen within
// 5–6 seconds of the tap, so size probing (HEAD requests, HLS
// segment sums) gets a hard 2.5s budget — whatever is confirmed by
// then is shown, the rest keep null (no size shown) instead of
// holding the whole lookup hostage. Probes run fully in parallel
// and the ones that succeed through this host's proxy answer in
// ~1–2s; a size missed here is not lost forever either — sizes are
// sticky across re-lookups (persistFetchResult carries stored
// sizes over), and a re-check re-probes. Declared sizes (a format's
// own `filesize`, CBR MP3 math) are already exact and survive the
// deadline untouched — most platforms declare theirs, so for them
// this pass returns instantly and costs nothing.
async function resolveExactSizesFast(
  parsed: ParsedFormat[],
  opts?: { budgetMs?: number; headRetries?: number },
): Promise<FormatOpt[]> {
  const fallbackOf = (f: ParsedFormat): FormatOpt => {
    const { headUrls, hlsUrls, exactBytes, ...rest } = f;
    // exactBytes is only a COMPLETE size when nothing is still
    // waiting on a probe — for HLS tiers it holds just the audio
    // stream's size while the video segments are unmeasured, and
    // showing that partial sum as the tier's size would be a lie.
    const complete =
      headUrls.length === 0 && hlsUrls.length === 0 && exactBytes > 0;
    return {
      ...rest,
      filesizeExact: rest.filesizeExact ?? (complete ? exactBytes : null),
    };
  };
  // The snapshot starts as the no-probe fallback; resolveExactSizes
  // overwrites each entry the moment that tier's probes land. When
  // the deadline fires we return the snapshot AS IT STANDS — tiers
  // already measured keep their real sizes instead of being
  // discarded wholesale (the old all-or-nothing race is how an X
  // video whose four variant HEADs had mostly answered still ended
  // up with every filesizeExact null).
  const out: FormatOpt[] = parsed.map(fallbackOf);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, opts?.budgetMs ?? 2500);
  });
  try {
    await Promise.race([
      resolveExactSizes(parsed, out, opts?.headRetries ?? 0),
      deadline,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return out;
}

// Pinterest MP4 tiers get their Content-Length probes FIRST, in a
// small parallel batch of their own, before the shared size pass
// starts the HLS segment sums. Pinterest declares NO "filesize" for
// any format (verified live 2026-12-03): its top tier is a codec-less
// progressive MP4 on v1.pinimg.com (format ids like V_720P / V_EXP7 —
// the X shape exactly), and the lower tiers are HLS playlists whose
// segment sums flood the proxy with dozens of HEADs at once. Inside
// the shared pass that flood starved the one cheap MP4 probe past
// the 2.5s budget (measured: the playlist fetches alone took
// 2.6–3.2s under the parallel load, the MP4 HEAD landed at ~3.0s),
// so EVERY Pinterest video tier came back sizeless even though the
// MP4's Content-Length answers in ~0.5s on its own. This pass probes
// EVERY tier that carries a direct file (headUrls set), in parallel,
// with one retry each — the X rule, run ahead of the flood. That
// includes any MIXED tier (a direct-MP4 video stream paired with an
// HLS audio stream): an earlier version of this pass skipped any
// tier that also had an HLS URL, so those rows fell back into the
// flooded shared pass and came back with filesizeExact null while
// the pure-MP4 top tier got its size. (Pinterest's actual lower
// tiers — verified live on pin 664281013778109217, 2026-12-03 —
// are PURE HLS: combined variant playlists, V_HLSV4-*, with no
// direct file at all. They carry only hlsUrls, so this pass never
// sees them; their sizes are measured after the lookup by the
// probePlaylistSizes read-heal in actions.ts, through the bounded
// segment-probe gate — the unbounded in-lookup flood is exactly
// what starved them.) A
// mixed tier's HLS part is summed HERE too, so the size this pass
// stores is the tier's complete size, never just the video stream's
// bytes; if that HLS sum fails, the probed direct bytes are banked
// into exactBytes and only the HLS remainder is left for the shared
// pass. A tier this pass measures keeps its size through the shared
// pass untouched (resolveExactSizes preserves a non-null
// filesizeExact); a tier it misses keeps its headUrls and gets the
// shared pass as usual. The whole pass is raced against a 3s cap so
// a hung probe can never hold the lookup hostage — worst case is
// the old behaviour.
async function probeDirectFileSizesFirst(parsed: ParsedFormat[]): Promise<void> {
  const targets = parsed.filter(
    (f) =>
      f.kind === "video" &&
      f.filesizeExact == null &&
      f.headUrls.length > 0,
  );
  if (targets.length === 0) return;
  const probe = Promise.all(
    targets.map(async (f) => {
      let total = f.exactBytes;
      for (const u of f.headUrls) {
        let n = await headContentLength(u);
        if (n == null) n = await headContentLength(u, 6000);
        if (n == null) return;
        total += n;
      }
      if (total <= 0) return;
      if (f.hlsUrls.length === 0) {
        f.filesizeExact = total;
        f.headUrls = [];
        f.exactBytes = 0;
        return;
      }
      // Mixed tier: the direct file is only part of the download —
      // sum the HLS part in this same first pass so filesizeExact
      // is the COMPLETE size. If the HLS sum cannot be confirmed,
      // bank the direct bytes into exactBytes instead and leave
      // the HLS URLs for the shared pass to add on top.
      let hlsTotal = 0;
      for (const u of f.hlsUrls) {
        const n = await hlsSegmentTotal(u);
        if (n == null) {
          f.exactBytes = total;
          f.headUrls = [];
          return;
        }
        hlsTotal += n;
      }
      f.filesizeExact = total + hlsTotal;
      f.headUrls = [];
      f.hlsUrls = [];
      f.exactBytes = 0;
    }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 3000);
  });
  try {
    await Promise.race([probe, cap]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------- page-scrape routes (shared) ----------------
// Several platforms can't be read by yt-dlp from this host at all
// (their APIs demand login or hang), but their PUBLIC pages /
// player configs / embed widgets still carry the media data. Each
// scrape below runs a small python script through curl_cffi
// (browser TLS impersonation — the same trick the working routes
// use) and returns the standard fetch result shape, racing the
// yt-dlp routes in fetchInfoHandler: whichever produces the video
// first wins.

type FetchSuccess = {
  ok: true;
  botBlocked: false;
  loginRequired: false;
  regionBlocked: false;
  error: "";
  platform: string;
  sourceId: string;
  title: string;
  uploader: string;
  description: string;
  durationSec: number | null;
  thumbnailUrl: string;
  formats: FormatOpt[];
};

function runPyJson<T>(script: string, url: string, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    execFile(
      "python3",
      ["-c", script, url],
      { env: CHILD_ENV, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse((stdout ?? "").trim()) as T);
        } catch {
          resolve(null);
        }
      },
    );
  });
}

// MP3 ladder for scrape routes: the source is a direct media URL
// (an audio file, a combined MP4, or an audio HLS playlist) whose
// audio track the download job encodes to MP3 at each rung — the
// "mp3src:" selector tells startDownloadHandler to run exactly
// that ffmpeg encode. Sizes are CBR-exact from the duration, same
// as the yt-dlp ladder. The directUrl is server-side only:
// videoViewOf hides it for "mp3src:" rows, or a tap would download
// the raw source file instead of the MP3.
function scrapeMp3Formats(
  durationSec: number | null,
  capKbps: number,
  sourceUrl: string,
): ParsedFormat[] {
  if (!sourceUrl) return [];
  const cap =
    MP3_BITRATE_LADDER.find(
      (br) => br <= Math.max(8, Math.min(capKbps > 0 ? capKbps : 128, 128)),
    ) ?? 128;
  const out: ParsedFormat[] = [];
  for (const br of MP3_BITRATE_LADDER) {
    if (br > cap) continue;
    out.push({
      qualityKey: `audio${br}`,
      label: `MP3 ${br}K`,
      selector: "mp3src:",
      height: null,
      kind: "audio",
      filesizeExact:
        durationSec != null && durationSec > 0
          ? Math.round(((br * 1000) / 8) * durationSec)
          : null,
      directUrl: sourceUrl,
      audioBitrate: br,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  return out;
}

// ---------------- TikTok tikwm route ----------------
// TikTok's own extractor is IP-blocked from datacenter hosts
// ("IP blocked" / empty responses), but tikwm.com exposes a free,
// no-key JSON API that returns the video's direct no-watermark
// file, its exact size, cover, title and music track. One GET,
// ~1.5s, verified live from this host (2026-12-04). It is a
// third-party service, so it races alongside yt-dlp — if tikwm
// is down or the video is missing there, the yt-dlp waves still
// run and decide.
async function fetchTikwmInfo(url: string): Promise<FetchSuccess | null> {
  try {
    let target = url;
    // Short links (vm.tiktok.com / vt.tiktok.com) carry no video
    // id — follow the redirect to the canonical post URL first.
    if (/^https?:\/\/(vm|vt)\.tiktok\.com/i.test(url)) {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(10000),
      });
      if (res.url) target = res.url;
    }
    const api = `https://www.tikwm.com/api/?url=${encodeURIComponent(target)}`;
    const res = await fetch(api, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      code?: number;
      data?: {
        id?: string;
        title?: string;
        cover?: string;
        duration?: number | string;
        play?: string;
        wmplay?: string;
        size?: number | string;
        wm_size?: number | string;
        music?: string;
        author?: { nickname?: string; unique_id?: string };
      };
    };
    const d = json?.data;
    if (!json || json.code !== 0 || !d || !d.play) return null;
    const durationSec =
      d.duration != null && Number(d.duration) > 0
        ? Number(d.duration)
        : null;
    // No-watermark file (tikwm's `play` is the clean stream; its
    // `size` is the exact byte count). NO ffprobe here on purpose:
    // probing the TikTok CDN stalls the same way yt-dlp's own
    // downloader does on this host, which lets the yt-dlp wave win
    // the race with rows whose downloads then stall too. The row
    // is labelled "Best quality" (the file IS the best stream) and
    // its selector is "filedl:" so the download goes through the
    // fast system-curl branch (verified 1.7 MB/s for this exact
    // file) instead of yt-dlp's stalled downloader.
    const parsed: ParsedFormat[] = [];
    parsed.push({
      qualityKey: "best",
      label: "Best quality",
      selector: "filedl:",
      height: null,
      kind: "video",
      filesizeExact: d.size != null ? Number(d.size) : null,
      directUrl: d.play,
      audioBitrate: null,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
    if (d.wmplay) {
      parsed.push({
        qualityKey: "wm",
        label: "With watermark",
        selector: "filedl:",
        height: null,
        kind: "video",
        filesizeExact: d.wm_size != null ? Number(d.wm_size) : null,
        directUrl: d.wmplay,
        audioBitrate: null,
        hasAudio: true,
        headUrls: [],
        hlsUrls: [],
        exactBytes: 0,
      });
    }
    if (d.music) {
      parsed.push(...scrapeMp3Formats(durationSec, 128, d.music));
    }
    if (parsed.length === 0) return null;
    const id =
      /video\/(\d+)/.exec(target)?.[1] ?? String(d.id ?? "");
    return {
      ok: true,
      botBlocked: false,
      loginRequired: false,
      regionBlocked: false,
      error: "",
      platform: "TikTok",
      sourceId: id,
      title: d.title || "TikTok video",
      uploader: d.author?.nickname ?? d.author?.unique_id ?? "",
      description: "",
      durationSec,
      thumbnailUrl: d.cover ?? "",
      formats: await resolveExactSizesFast(parsed),
    };
  } catch {
    return null;
  }
}

// ---------------- Instagram page-scrape route ----------------
// Root cause of Instagram failing here (verified live 2026-12-03):
// Instagram throttles this server's IP — yt-dlp's extractor hangs
// waiting for its API JSON, and the web API itself answers
// 401 "require_login / Please wait a few minutes". But the public
// post PAGE, fetched with a real browser's TLS fingerprint
// (curl_cffi impersonation, run via python3), still embeds the media
// JSON — including "video_versions" with a direct progressive MP4
// URL, plus og:title / og:image. This scrape is the working IG
// route: fast (one page fetch), no login, public posts/Reels only.
const IG_SCRAPE_PY = `
import html as htmllib
import json, re, sys
from curl_cffi import requests as creq

url = sys.argv[1]
html = ""
for imp in ("chrome", "safari"):
    try:
        r = creq.get(url, impersonate=imp, timeout=12, headers={"Accept-Language": "en-US,en;q=0.9"})
        if r.status_code == 200 and len(r.text) > 10000:
            html = r.text
            break
    except Exception:
        pass
if not html:
    print(json.dumps({"ok": False}))
    sys.exit(0)
text = html.replace("\\\\u0025", "%").replace("\\\\u0026", "&").replace("\\\\/", "/").replace('\\\\"', '"')
def meta(prop):
    m = re.search(r'property="' + prop + r'" content="([^"]*)"', html)
    return m.group(1) if m else ""
versions = []
vm = re.search(r'"video_versions":\\[(.*?)\\]', text)
if vm:
    for obj in vm.group(1).split("},{"):
        um = re.search(r'"url":"([^"]+)"', obj)
        if not um:
            continue
        wm = re.search(r'"width":(\\d+)', obj)
        hm = re.search(r'"height":(\\d+)', obj)
        versions.append({"url": um.group(1), "width": int(wm.group(1)) if wm else 0, "height": int(hm.group(1)) if hm else 0})
dur = None
dm = re.search(r'"video_duration":([0-9.]+)', text) or re.search(r'"duration_s":([0-9.]+)', text)
if dm:
    dur = float(dm.group(1))
# The DASH manifest embedded in the page lists EVERY rendition
# Instagram actually serves (the progressive video_versions above
# are usually a single file in 3 signed copies). Each video
# Representation carries width/height and FBContentLength — the
# rendition file's EXACT byte size — plus a direct BaseURL. The
# manifest reaches the page under several layers of escaping
# (\\u003C for "<", sometimes doubly escaped), so decode any
# remaining \\uXXXX escapes in the unescaped text and cut the
# <MPD>…</MPD> slice straight out of it.
text = re.sub(chr(92) * 2 + "u([0-9a-fA-F]{4})", lambda m: chr(int(m.group(1), 16)), text)
dash = {"video": [], "audio": None}
mpi = text.find("<MPD")
mpe = text.find("</MPD>")
if mpi >= 0 and mpe > mpi:
    mpd = text[mpi:mpe]
    if dur is None:
        # The page JSON no longer carries video_duration/duration_s
        # at all (verified live 2026-12-03: both patterns miss on
        # current Reel pages, so every Instagram video stored a null
        # duration and its MP3 tiers could never show an MB size —
        # size is bitrate x duration). The MPD opening tag DOES
        # always carry the exact presentation duration as an
        # ISO-8601 string, e.g. mediaPresentationDuration="PT18.459864S".
        mpm = re.search(r'mediaPresentationDuration="PT(?:([0-9.]+)H)?(?:([0-9.]+)M)?(?:([0-9.]+)S)?"', mpd)
        if mpm:
            dur = (float(mpm.group(1)) if mpm.group(1) else 0.0) * 3600 + (float(mpm.group(2)) if mpm.group(2) else 0.0) * 60 + (float(mpm.group(3)) if mpm.group(3) else 0.0)
            if dur <= 0:
                dur = None
    for aset in re.split(r"<AdaptationSet", mpd)[1:]:
        head = aset[:600]
        is_audio = 'contentType="audio"' in head or "audio" in head.split(">", 1)[0]
        for rm in re.finditer(r"<Representation([^>]*)>(.*?)</Representation>", aset, re.S):
            attrs, body = rm.group(1), rm.group(2)
            bu = re.search(r"<BaseURL>([^<]+)</BaseURL>", body)
            if not bu:
                continue
            burl = htmllib.unescape(bu.group(1).strip())
            clm = re.search(r'FBContentLength="(\\d+)"', attrs)
            rsize = int(clm.group(1)) if clm else None
            if is_audio:
                bwm = re.search(r'bandwidth="(\\d+)"', attrs)
                cand = {"url": burl, "size": rsize, "bw": int(bwm.group(1)) if bwm else 0}
                if dash["audio"] is None or cand["bw"] > dash["audio"]["bw"]:
                    dash["audio"] = cand
            else:
                # \b matters: a bare 'width="' also matches inside
                # 'bandwidth="209991"' and reports the bitrate as
                # the width.
                wm2 = re.search(r'\\bwidth="(\\d+)"', attrs)
                hm2 = re.search(r'\\bheight="(\\d+)"', attrs)
                cm2 = re.search(r'codecs="([^"]+)"', attrs)
                if wm2 and hm2:
                    dash["video"].append({"url": burl, "width": int(wm2.group(1)), "height": int(hm2.group(1)), "size": rsize, "codecs": cm2.group(1) if cm2 else ""})
title = htmllib.unescape(meta("og:title"))
uploader = ""
tm = re.match(r"(.+?) on Instagram", title)
if tm:
    uploader = tm.group(1).strip()
cm = re.search(r'on Instagram: "(.*)"$', title)
caption = cm.group(1) if cm else title
print(json.dumps({"ok": bool(versions) or bool(dash["video"]), "versions": versions, "dash": dash, "title": caption, "uploader": uploader, "thumbnail": meta("og:image"), "duration": dur}))
`;

type IgScrape = {
  ok: boolean;
  versions?: { url: string; width: number; height: number }[];
  dash?: {
    video: {
      url: string;
      width: number;
      height: number;
      size: number | null;
      codecs: string;
    }[];
    audio: { url: string; size: number | null; bw: number } | null;
  };
  title?: string;
  uploader?: string;
  thumbnail?: string;
  duration?: number | null;
};

function runIgScrape(url: string): Promise<IgScrape | null> {
  return new Promise((resolve) => {
    execFile(
      "python3",
      ["-c", IG_SCRAPE_PY, url],
      { env: CHILD_ENV, timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse((stdout ?? "").trim()) as IgScrape);
        } catch {
          resolve(null);
        }
      },
    );
  });
}

async function fetchInstagramInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runIgScrape(url);
  if (
    !data ||
    !data.ok ||
    ((!data.versions || data.versions.length === 0) &&
      (!data.dash || data.dash.video.length === 0))
  ) {
    return null;
  }
  const versionsIn = data.versions ?? [];
  // video_versions lists the same progressive file several times
  // (types 101/102/… with different signed query strings) — dedupe
  // by URL path so the quality list shows one row per real file.
  const byPath = new Map<string, { url: string; width: number; height: number }>();
  for (const v of versionsIn) {
    const path = v.url.split("?")[0] ?? v.url;
    if (!byPath.has(path)) byPath.set(path, v);
  }
  const versions = [...byPath.values()];
  // The versions carry no dimensions — probe the file itself for
  // its real resolution so the row is labelled honestly.
  const firstUrl = versions[0]?.url ?? "";
  const probe = firstUrl ? await probeStreamInfo(firstUrl) : null;
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  for (const v of versions) {
    let eff = v.width > 0 && v.height > 0 ? Math.min(v.width, v.height) : 0;
    if (eff === 0 && probe && v.url === firstUrl) {
      eff = Math.min(probe.width, probe.height);
    }
    if (eff > 0) {
      if (seen.has(eff)) continue;
      seen.add(eff);
    }
    parsed.push({
      qualityKey: eff > 0 ? String(eff) : "best",
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : eff > 0
              ? `${eff}p`
              : "Best quality",
      // "b" + directUrl tells the download flow to fetch this exact
      // MP4 file (the page itself needs the scrape, not yt-dlp).
      selector: "b",
      height: eff > 0 ? eff : null,
      kind: "video",
      filesizeExact: null,
      directUrl: v.url,
      audioBitrate: null,
      // The progressive file is a complete MP4 with its audio track.
      hasAudio: true,
      headUrls: [v.url],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  // DASH renditions: every other real quality Instagram serves for
  // this post (the progressive file above is usually just one of
  // them). Each rendition is a video-only file, so its row carries
  // an "igdash:<audioUrl>" selector — the download job fetches the
  // video file + the audio file and merges them with ffmpeg. The
  // row's exact size is the manifest's own FBContentLength for the
  // video file plus the audio file's — no probing, no estimates.
  // A rendition at the progressive file's own resolution is skipped:
  // that row already exists with sound and an instant download.
  const dash = data.dash;
  if (dash && dash.video.length > 0) {
    const reps = [...dash.video].sort((a, b) => {
      const ea = Math.min(a.width, a.height);
      const eb = Math.min(b.width, b.height);
      if (eb !== ea) return eb - ea;
      // Same resolution in two codecs: H.264 plays everywhere,
      // VP9 does not (iOS) — keep the H.264 rendition.
      const avc =
        (b.codecs.startsWith("avc") ? 1 : 0) - (a.codecs.startsWith("avc") ? 1 : 0);
      if (avc !== 0) return avc;
      // Same resolution + codec at several bitrates (Instagram's
      // q20/q30/… renditions): keep the biggest file — it is the
      // highest-quality copy of that resolution.
      return (b.size ?? 0) - (a.size ?? 0);
    });
    for (const rep of reps) {
      const eff = Math.min(rep.width, rep.height);
      if (eff < 100 || seen.has(eff)) continue;
      seen.add(eff);
      const audio = dash.audio;
      const totalSize =
        rep.size != null && (audio == null || audio.size != null)
          ? rep.size + (audio?.size ?? 0)
          : null;
      parsed.push({
        qualityKey: String(eff),
        label:
          eff >= 2000
            ? `4K · ${eff}p`
            : eff === 1440
              ? `2K · ${eff}p`
              : `${eff}p`,
        selector: audio ? `igdash:${audio.url}` : "igdash:",
        height: eff,
        kind: "video",
        filesizeExact: totalSize,
        // Server-side only: the video file URL the download job
        // fetches. videoViewOf hides it from the client — this row
        // must go through the merge path, never straight to the
        // browser (the file alone has no sound).
        directUrl: rep.url,
        audioBitrate: null,
        // The rendition file itself is video-only; it only has
        // sound when the manifest also carried an audio track for
        // the merge. Without one the downloaded file is silent and
        // the row must say so.
        hasAudio: audio != null,
        // If the manifest carried no exact sizes, fall back to
        // probing both files' Content-Lengths (their sum is the
        // merged file's exact size).
        headUrls:
          totalSize == null
            ? audio
              ? [rep.url, audio.url]
              : [rep.url]
            : [],
        hlsUrls: [],
        exactBytes: 0,
      });
    }
  }
  // MP3 tiers — the piece this route never had (the owner's
  // "Instagram video comes but no MP3" bug): the scrape only ever
  // built video rows. The audio source is the DASH manifest's own
  // audio file when there is one (small, exact purpose), else the
  // progressive MP4's audio track. The download job encodes the
  // MP3 from that source at each ladder rung.
  const igAudio = dash?.audio ?? null;
  const audioSrc = igAudio?.url ?? versions[0]?.url ?? "";
  // Duration decides whether the MP3 tiers can show an MB size at
  // all (CBR size = bitrate x duration) — the owner's "Instagram
  // audio mb size dekhai na" bug was every IG video landing with a
  // null duration. The scrape's own value (page JSON, else the
  // DASH manifest's mediaPresentationDuration) wins; fall back to
  // the progressive file's probed container duration, then to the
  // DASH audio file's own numbers — its exact byte size divided
  // by its declared bandwidth IS its duration.
  let durationSec = data.duration ?? null;
  if ((durationSec == null || !(durationSec > 0)) && probe?.durationSec) {
    durationSec = probe.durationSec;
  }
  if (
    (durationSec == null || !(durationSec > 0)) &&
    igAudio &&
    igAudio.size != null &&
    igAudio.size > 0 &&
    igAudio.bw > 0
  ) {
    durationSec = Math.round(((igAudio.size * 8) / igAudio.bw) * 1000) / 1000;
  }
  if (durationSec != null && !(durationSec > 0)) durationSec = null;
  if (audioSrc) {
    parsed.push(
      ...scrapeMp3Formats(
        durationSec,
        igAudio && igAudio.bw > 0 ? Math.round(igAudio.bw / 1000) : 128,
        audioSrc,
      ),
    );
  }
  if (parsed.length === 0) return null;
  const shortcode =
    /instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,20})/.exec(url)?.[1] ?? "";
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Instagram",
    sourceId: shortcode,
    title: data.title || "Instagram video",
    uploader: data.uploader ?? "",
    description: "",
    durationSec,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// ---------------- Vimeo player-config route ----------------
// Root cause of "Vimeo asks for login on public videos" (verified
// live 2026-12-03): yt-dlp's Vimeo extractor now goes through
// Vimeo's web-client API, which refuses anonymous calls ("The web
// client only works when logged-in") even for completely public
// videos. But the public PLAYER config — the same JSON the
// embedded player itself loads, no login — still carries
// everything: title, owner, duration, thumbnail, progressive MP4
// files when the owner allows them, and the HLS master playlist
// otherwise. This scrape reads it with a browser TLS fingerprint.
// (Some owners additionally DRM-lock their HLS; those rows list
// fine and their downloads then fail honestly, like every
// downloader's.)
const VIMEO_SCRAPE_PY = `
import json, re, sys
from urllib.parse import urljoin
from curl_cffi import requests as creq

url = sys.argv[1]
m = re.search(r"vimeo\\.com/(?:video/|channels/[^/]+/|groups/[^/]+/videos/)?(\\d{6,})", url) or re.search(r"/(\\d{6,})", url)
vid = m.group(1) if m else ""
cfg = None
if vid:
    for imp in ("chrome", "safari"):
        try:
            r = creq.get("https://player.vimeo.com/video/" + vid + "/config", impersonate=imp, timeout=10)
            if r.status_code == 200 and '"files"' in r.text:
                cfg = json.loads(r.text)
                break
        except Exception:
            pass
    if cfg is None:
        try:
            r = creq.get("https://player.vimeo.com/video/" + vid, impersonate="chrome", timeout=10)
            i = r.text.find("playerConfig")
            j = r.text.find("{", i)
            depth = 0
            raw = None
            for k in range(j, len(r.text)):
                if r.text[k] == "{":
                    depth += 1
                elif r.text[k] == "}":
                    depth -= 1
                    if depth == 0:
                        raw = r.text[j:k + 1]
                        break
            if raw:
                cfg = json.loads(raw)
        except Exception:
            pass
if not cfg:
    print(json.dumps({"ok": False}))
    sys.exit(0)
video = cfg.get("video", {})
files = cfg.get("request", {}).get("files", {})
prog = []
for p in files.get("progressive", []) or []:
    if p.get("url"):
        prog.append({"url": p["url"], "width": p.get("width", 0), "height": p.get("height", 0)})
variants = []
hls = files.get("hls", {}) or {}
cdns = hls.get("cdns", {}) or {}
master = ""
if cdns:
    master = (cdns.get(hls.get("default_cdn", ""), {}) or {}).get("url", "")
    if not master:
        master = next(iter(cdns.values()), {}).get("url", "")
if master and not prog:
    try:
        r = creq.get(master, impersonate="chrome", timeout=10)
        if r.status_code == 200:
            lines = r.text.split("\\n")
            audios = {}
            for i, ln in enumerate(lines):
                if ln.startswith("#EXT-X-MEDIA:TYPE=AUDIO"):
                    gid = re.search(r'GROUP-ID="([^"]+)"', ln)
                    uri = re.search(r'URI="([^"]+)"', ln)
                    if gid and uri:
                        audios[gid.group(1)] = urljoin(master, uri.group(1))
                elif ln.startswith("#EXT-X-STREAM-INF") and i + 1 < len(lines):
                    res = re.search(r"RESOLUTION=(\\d+)x(\\d+)", ln)
                    if not res:
                        continue
                    cm = re.search(r'CODECS="([^"]+)"', ln)
                    ag = re.search(r'AUDIO="([^"]+)"', ln)
                    variants.append({
                        "url": urljoin(master, lines[i + 1].strip()),
                        "width": int(res.group(1)),
                        "height": int(res.group(2)),
                        "codecs": cm.group(1) if cm else "",
                        "audio": audios.get(ag.group(1), "") if ag else "",
                    })
    except Exception:
        pass
print(json.dumps({
    "ok": bool(prog) or bool(variants),
    "title": video.get("title", ""),
    "uploader": (video.get("owner") or {}).get("name", ""),
    "duration": video.get("duration"),
    "thumbnail": video.get("thumbnail_url", ""),
    "sourceId": str(video.get("id", vid)),
    "progressive": prog,
    "variants": variants,
}))
`;

type VimeoScrape = {
  ok: boolean;
  title?: string;
  uploader?: string;
  duration?: number | null;
  thumbnail?: string;
  sourceId?: string;
  progressive?: { url: string; width: number; height: number }[];
  variants?: {
    url: string;
    width: number;
    height: number;
    codecs: string;
    audio: string;
  }[];
};

async function fetchVimeoInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runPyJson<VimeoScrape>(VIMEO_SCRAPE_PY, url, 30_000);
  if (!data || !data.ok) return null;
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  const label = (eff: number) =>
    eff >= 2000 ? `4K · ${eff}p` : eff === 1440 ? `2K · ${eff}p` : `${eff}p`;
  // Progressive MP4s: complete files with sound — instant browser
  // downloads, exactly like a combined stream anywhere else.
  for (const p of data.progressive ?? []) {
    const eff = Math.min(p.width, p.height);
    if (eff < 100 || seen.has(eff)) continue;
    seen.add(eff);
    parsed.push({
      qualityKey: String(eff),
      label: label(eff),
      selector: "b",
      height: eff,
      kind: "video",
      filesizeExact: null,
      directUrl: p.url,
      audioBitrate: null,
      hasAudio: true,
      headUrls: [p.url],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  // HLS variants: each is a video-only playlist plus a separate
  // audio playlist (Vimeo serves them apart). The "hlsdl:"
  // selector tells the download job to pull both with ffmpeg and
  // copy them into one MP4. The variant URL stays server-side
  // (videoViewOf hides directUrl for "hlsdl:" rows) — the browser
  // could not play the split playlists as a file anyway.
  const variants = [...(data.variants ?? [])].sort((a, b) => {
    const eb = Math.min(b.width, b.height) - Math.min(a.width, a.height);
    if (eb !== 0) return eb;
    // Same resolution in several codecs: AVC plays everywhere,
    // AV1/HEVC do not — keep the AVC rendition.
    return (
      (b.codecs.startsWith("avc") ? 1 : 0) - (a.codecs.startsWith("avc") ? 1 : 0)
    );
  });
  let topAudio = "";
  for (const v of variants) {
    const eff = Math.min(v.width, v.height);
    if (eff < 100 || seen.has(eff)) continue;
    seen.add(eff);
    if (!topAudio && v.audio) topAudio = v.audio;
    parsed.push({
      qualityKey: String(eff),
      label: label(eff),
      selector: `hlsdl:${v.audio}`,
      height: eff,
      kind: "video",
      filesizeExact: null,
      directUrl: v.url,
      audioBitrate: null,
      hasAudio: v.audio !== "",
      headUrls: [],
      hlsUrls: v.audio ? [v.url, v.audio] : [v.url],
      exactBytes: 0,
    });
  }
  if (parsed.length === 0) return null;
  // MP3 tiers from the separate audio playlist (ffmpeg reads HLS
  // directly). Its bitrate isn't published in the master playlist,
  // so the ladder uses the standard unknown-source cap.
  if (topAudio) {
    parsed.push(...scrapeMp3Formats(data.duration ?? null, 128, topAudio));
  } else {
    // Progressive-only videos (no HLS, hence no separate audio
    // playlist) still have sound — inside the MP4 files. Build the
    // same MP3 ladder from the largest progressive file: the
    // "mp3src:" job encodes the MP3 straight out of it with
    // ffmpeg. The ladder cap is the file's REAL audio bitrate
    // (ffprobe), so no rung is an upsample; if the probe fails the
    // standard unknown-source cap applies. (This was a real gap:
    // progressive-only Vimeo videos listed no MP3 tiers at all.)
    const prog = [...(data.progressive ?? [])].sort(
      (a, b) => b.width * b.height - a.width * a.height,
    )[0];
    if (prog) {
      const info = await probeStreamInfo(prog.url);
      const cap = info?.audioBitrateKbps ?? 128;
      if (!info || info.hasAudio) {
        parsed.push(
          ...scrapeMp3Formats(data.duration ?? null, cap, prog.url),
        );
      }
    }
  }
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Vimeo",
    sourceId: data.sourceId ?? "",
    title: data.title || "Vimeo video",
    uploader: data.uploader ?? "",
    description: "",
    durationSec: data.duration ?? null,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// ---------------- Reddit embed + DASH route ----------------
// Root cause of "Reddit can't fetch info" (verified live
// 2026-12-03): Reddit's JSON API now refuses anonymous calls from
// this host ("Account authentication is required") and the post
// page itself is a JavaScript bot-check shell. But the public
// EMBED widget (embed.reddit.com — built to be iframed by other
// sites, no login) renders the post server-side: title, poster
// image and the v.redd.it media id are all in its HTML. And the
// media itself is a plain DASH manifest at
// v.redd.it/<id>/DASHPlaylist.mpd whose representations are
// complete standalone MP4 files (CMAF_720.mp4, CMAF_AUDIO_128.mp4,
// ...) — video and audio as separate files, merged by the same
// "igdash:" download job Instagram DASH uses.
const REDDIT_SCRAPE_PY = `
import html as htmllib
import json, re, sys
from curl_cffi import requests as creq

url = sys.argv[1]

def get(u, imp="chrome"):
    try:
        return creq.get(u, impersonate=imp, timeout=12)
    except Exception:
        return None

media_id = ""
m = re.search(r"v\\.redd\\.it/([a-z0-9]+)", url)
if m:
    media_id = m.group(1)
title = ""
thumb = ""
author = ""
sub = ""
r = get(url)
final = str(r.url) if r is not None else url
pm = re.search(r"reddit\\.com(/r/([A-Za-z0-9_]+)/comments/[a-z0-9]+(?:/[^/?#]*)?)", final)
if not pm:
    pm = re.search(r"reddit\\.com(/r/([A-Za-z0-9_]+)/comments/[a-z0-9]+(?:/[^/?#]*)?)", url)
if pm:
    sub = pm.group(2)
    er = get("https://embed.reddit.com" + pm.group(1))
    if er is not None and er.status_code == 200:
        t = htmllib.unescape(er.text)
        if not media_id:
            mm = re.search(r"v\\.redd\\.it/([a-z0-9]+)", t)
            if mm:
                media_id = mm.group(1)
        hm = re.search(r"<h1[^>]*>([^<]{1,300})</h1>", t)
        if hm:
            title = hm.group(1).strip()
        pom = re.search(r'poster="(https://[^"]+)"', t)
        if pom:
            thumb = pom.group(1)
        am = re.search(r"reddit\\.com/user/([A-Za-z0-9_-]+)", t)
        if am:
            author = am.group(1)
if not media_id:
    print(json.dumps({"ok": False}))
    sys.exit(0)
dur = None
videos = []
audio = None
mr = get("https://v.redd.it/" + media_id + "/DASHPlaylist.mpd")
if mr is not None and mr.status_code == 200:
    mpd = mr.text
    dm = re.search(r'mediaPresentationDuration="PT(?:(\\d+)H)?(?:(\\d+)M)?(?:([\\d.]+)S)?"', mpd)
    if dm:
        dur = int(dm.group(1) or 0) * 3600 + int(dm.group(2) or 0) * 60 + float(dm.group(3) or 0)
    base = "https://v.redd.it/" + media_id + "/"
    for aset in re.split(r"<AdaptationSet", mpd)[1:]:
        head = aset[:500]
        is_audio = 'contentType="audio"' in head
        for rm in re.finditer(r"<Representation([^>]*)>(.*?)</Representation>", aset, re.S):
            attrs = rm.group(1)
            bum = re.search(r"<BaseURL>([^<]+)</BaseURL>", rm.group(2))
            if not bum:
                continue
            bu = bum.group(1).strip()
            full = bu if bu.startswith("http") else base + bu
            bwm = re.search(r'bandwidth="(\\d+)"', attrs)
            bw = int(bwm.group(1)) if bwm else 0
            if is_audio:
                cand = {"url": full, "bw": bw}
                if audio is None or cand["bw"] > audio["bw"]:
                    audio = cand
            else:
                wm = re.search(r'\\bwidth="(\\d+)"', attrs)
                hm2 = re.search(r'\\bheight="(\\d+)"', attrs)
                if wm and hm2:
                    videos.append({"url": full, "width": int(wm.group(1)), "height": int(hm2.group(1)), "bw": bw})
print(json.dumps({
    "ok": bool(videos),
    "mediaId": media_id,
    "title": title,
    "uploader": author,
    "subreddit": sub,
    "thumbnail": thumb,
    "duration": dur,
    "videos": videos,
    "audio": audio,
}))
`;

type RedditScrape = {
  ok: boolean;
  mediaId?: string;
  title?: string;
  uploader?: string;
  subreddit?: string;
  thumbnail?: string;
  duration?: number | null;
  videos?: { url: string; width: number; height: number; bw: number }[];
  audio?: { url: string; bw: number } | null;
};

async function fetchRedditInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runPyJson<RedditScrape>(REDDIT_SCRAPE_PY, url, 40_000);
  if (!data || !data.ok || !data.videos || data.videos.length === 0) {
    return null;
  }
  const audio = data.audio ?? null;
  const reps = [...data.videos].sort((a, b) => {
    const eb = Math.min(b.width, b.height) - Math.min(a.width, a.height);
    if (eb !== 0) return eb;
    return b.bw - a.bw;
  });
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  for (const rep of reps) {
    const eff = Math.min(rep.width, rep.height);
    if (eff < 100 || seen.has(eff)) continue;
    seen.add(eff);
    parsed.push({
      qualityKey: String(eff),
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : `${eff}p`,
      // Reddit's video and audio are separate complete files —
      // exactly the shape the "igdash:" merge job downloads.
      selector: `igdash:${audio?.url ?? ""}`,
      height: eff,
      kind: "video",
      filesizeExact: null,
      directUrl: rep.url,
      audioBitrate: null,
      hasAudio: audio != null,
      // v.redd.it answers HEAD with real Content-Lengths, so the
      // merged file's exact size is video bytes + audio bytes.
      headUrls: audio ? [rep.url, audio.url] : [rep.url],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  if (parsed.length === 0) return null;
  if (audio) {
    parsed.push(
      ...scrapeMp3Formats(
        data.duration ?? null,
        Math.round(audio.bw / 1000),
        audio.url,
      ),
    );
  }
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Reddit",
    sourceId: data.mediaId ?? "",
    title: data.title || "Reddit video",
    uploader: data.uploader || (data.subreddit ? `r/${data.subreddit}` : ""),
    description: "",
    durationSec: data.duration ?? null,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// ---------------- Dailymotion metadata route ----------------
// yt-dlp's Dailymotion extractor dies twice on this host: its
// bundled CA store rejects the egress proxy's TLS interception
// (CERTIFICATE_VERIFY_FAILED), and the manifest CDN
// (cdndirector.dailymotion.com) answers 403 to this host's
// requests in every stack tried (yt-dlp, curl, browser
// impersonation, with/without the session cookies). The public
// player metadata endpoint itself answers fine and carries the
// title/duration/thumbnail plus the signed master-manifest URL —
// so this route returns real formats whenever the manifest itself
// is reachable, and nothing (→ the normal honest failure) while
// the CDN keeps refusing this host.
const DM_SCRAPE_PY = `
import json, re, sys
from urllib.parse import urljoin
from curl_cffi import requests as creq

url = sys.argv[1]
m = re.search(r"/video/([a-z0-9]+)", url)
vid = m.group(1) if m else ""
meta = None
for imp in ("firefox", "chrome"):
    try:
        r = creq.get("https://www.dailymotion.com/player/metadata/video/" + vid, impersonate=imp, timeout=10)
        if r.status_code == 200:
            meta = json.loads(r.text)
            break
    except Exception:
        pass
if not meta:
    print(json.dumps({"ok": False}))
    sys.exit(0)
thumbs = meta.get("thumbnails", {}) or {}
thumb = ""
for k in ("1080", "720", "480", "360", "240", "120"):
    v = thumbs.get(k)
    if v:
        thumb = v[0] if isinstance(v, list) else v
        break
if not thumb:
    for v in thumbs.values():
        thumb = v[0] if isinstance(v, list) else v
        break
master = ""
for items in (meta.get("qualities", {}) or {}).values():
    for item in items or []:
        if item.get("type") == "application/x-mpegURL":
            master = item.get("url", "")
variants = []
if master:
    for imp in ("firefox", "chrome"):
        try:
            r = creq.get(master, impersonate=imp, timeout=10, headers={"Referer": "https://www.dailymotion.com/"})
            if r.status_code == 200 and "#EXTM3U" in r.text:
                lines = r.text.split("\\n")
                for i, ln in enumerate(lines):
                    if ln.startswith("#EXT-X-STREAM-INF") and i + 1 < len(lines):
                        resm = re.search(r"RESOLUTION=(\\d+)x(\\d+)", ln)
                        bwm = re.search(r"BANDWIDTH=(\\d+)", ln)
                        variants.append({
                            "url": urljoin(master, lines[i + 1].strip()),
                            "width": int(resm.group(1)) if resm else 0,
                            "height": int(resm.group(2)) if resm else 0,
                            "bw": int(bwm.group(1)) if bwm else 0,
                        })
                break
        except Exception:
            pass
print(json.dumps({
    "ok": bool(variants),
    "title": meta.get("title", ""),
    "duration": meta.get("duration"),
    "thumbnail": thumb,
    "sourceId": vid,
    "variants": variants,
}))
`;

type DmScrape = {
  ok: boolean;
  title?: string;
  duration?: number | null;
  thumbnail?: string;
  sourceId?: string;
  variants?: { url: string; width: number; height: number; bw: number }[];
};

async function fetchDailymotionInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runPyJson<DmScrape>(DM_SCRAPE_PY, url, 30_000);
  if (!data || !data.ok || !data.variants || data.variants.length === 0) {
    return null;
  }
  const reps = [...data.variants].sort((a, b) => {
    const eb = Math.min(b.width, b.height) - Math.min(a.width, a.height);
    if (eb !== 0) return eb;
    return b.bw - a.bw;
  });
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  for (const rep of reps) {
    const eff = Math.min(rep.width, rep.height);
    if (eff < 100 || seen.has(eff)) continue;
    seen.add(eff);
    parsed.push({
      qualityKey: String(eff),
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : `${eff}p`,
      // Dailymotion HLS variants are combined (sound in the same
      // segments): a single-input ffmpeg copy via "hlsdl:".
      selector: "hlsdl:",
      height: eff,
      kind: "video",
      filesizeExact: null,
      directUrl: rep.url,
      audioBitrate: null,
      hasAudio: true,
      headUrls: [],
      hlsUrls: [rep.url],
      exactBytes: 0,
    });
  }
  if (parsed.length === 0) return null;
  const top = reps[0];
  if (top) {
    parsed.push(...scrapeMp3Formats(data.duration ?? null, 128, top.url));
  }
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Dailymotion",
    sourceId: data.sourceId ?? "",
    title: data.title || "Dailymotion video",
    uploader: "",
    description: "",
    durationSec: data.duration ?? null,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// ---------------- Bilibili API route ----------------
// Root cause of Bilibili failing here (verified live 2026-12-03):
// yt-dlp's Bilibili extractor dies with HTTP 412 (Bilibili's risk
// control refuses this host's webpage/API requests made the plain
// way) — but Bilibili's own public API answers fine once the
// request carries the anonymous buvid3/buvid4 fingerprint cookies
// from its SPI endpoint, fetched with a browser TLS fingerprint
// (curl_cffi). So this route is: SPI cookies -> x/web-interface/
// view (title, uploader, description, duration, cover, cid) ->
// x/player/playurl (DASH renditions + audio). Anonymous playurl
// tops out at 480p — Bilibili's own rule for logged-out viewers,
// stated honestly in the UI copy limits; every rendition it does
// return is real. Exact sizes: Bilibili's CDNs refuse HEAD (403),
// but a 1-byte Range GET answers with the file's total in
// Content-Range, so the scrape probes each file that way — the
// sizes are exact, never bandwidth estimates. Downloads use the
// "bilidl:"/"bilimp3:" branches (chunked Range downloads — the
// same CDNs refuse plain full-file GETs from this host too).
const BILI_SCRAPE_PY = `
import json, re, subprocess, sys
from curl_cffi import requests as creq

url = sys.argv[1]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

def probe_size(u):
    try:
        out = subprocess.run(["curl", "-s", "--max-time", "12", "-r", "0-0", "-A", UA, "-H", "Referer: https://www.bilibili.com/", "-o", "/dev/null", "-D", "-", u], capture_output=True, text=True, timeout=20).stdout
        m = re.search(r"Content-Range: bytes 0-0/(\\d+)", out, re.I)
        return int(m.group(1)) if m else None
    except Exception:
        return None

def fail():
    print(json.dumps({"ok": False}))
    sys.exit(0)

# Short share links (b23.tv) resolve to the real video URL first.
final_url = url
if "b23.tv" in url:
    try:
        r0 = creq.get(url, impersonate="chrome", timeout=12, allow_redirects=True)
        if r0.url:
            final_url = str(r0.url)
    except Exception:
        pass
mbv = re.search(r"(BV[0-9A-Za-z]{10})", final_url) or re.search(r"(BV[0-9A-Za-z]{10})", url)
mav = re.search(r"/video/av(\\d+)", final_url)
bvid = mbv.group(1) if mbv else ""
aid = mav.group(1) if mav else ""
if not bvid and not aid:
    fail()
data = None
play = None
for imp in ("chrome", "safari"):
    try:
        s = creq.Session(impersonate=imp)
        # The Referer must be the VIDEO PAGE itself: with the
        # site root as Referer, Bilibili's risk control answers
        # the view API with 412 even when the buvid cookies are
        # present (verified live — same session, page Referer
        # answers 200 with the full video data).
        h = {"Referer": final_url, "User-Agent": UA}
        cookies = {}
        try:
            rs = s.get("https://api.bilibili.com/x/frontend/finger/spi", timeout=12, headers=h)
            d0 = (rs.json() or {}).get("data") or {}
            if d0.get("b_3"):
                cookies = {"buvid3": d0.get("b_3", ""), "buvid4": d0.get("b_4", "")}
        except Exception:
            pass
        q = ("bvid=" + bvid) if bvid else ("aid=" + aid)
        rv = s.get("https://api.bilibili.com/x/web-interface/view?" + q, timeout=15, headers=h, cookies=cookies)
        jv = rv.json()
        if (jv or {}).get("code") != 0 or not (jv or {}).get("data"):
            continue
        data = jv["data"]
        cid = data.get("cid")
        if not cid:
            continue
        rp = s.get("https://api.bilibili.com/x/player/playurl?bvid=" + str(data.get("bvid") or bvid) + "&cid=" + str(cid) + "&qn=80&fnval=4048&fourk=1", timeout=15, headers=h, cookies=cookies)
        jp = rp.json()
        if (jp or {}).get("code") == 0 and (jp or {}).get("data"):
            play = jp["data"]
        break
    except Exception:
        continue
if not data:
    fail()
dash = (play or {}).get("dash") or {}
vids_in = dash.get("video") or []
auds_in = dash.get("audio") or []
if not vids_in:
    # Non-DASH answer: a single combined file list ("durl").
    durl = (play or {}).get("durl") or []
    videos = []
    for d in durl[:1]:
        u = d.get("url") or ""
        if u:
            videos.append({"url": u, "width": 0, "height": 0, "size": d.get("size")})
    print(json.dumps({"ok": bool(videos), "title": data.get("title") or "", "uploader": ((data.get("owner") or {}).get("name") or ""), "description": (data.get("desc") or "")[:2000], "duration": data.get("duration"), "thumbnail": data.get("pic") or "", "sourceId": data.get("bvid") or bvid, "videos": videos, "audio": None}))
    sys.exit(0)
best_audio = None
for a in auds_in:
    au = a.get("baseUrl") or a.get("base_url") or ""
    if not au:
        continue
    cand = {"url": au, "bw": a.get("bandwidth") or 0, "size": None}
    if best_audio is None or cand["bw"] > best_audio["bw"]:
        best_audio = cand
if best_audio:
    best_audio["size"] = probe_size(best_audio["url"])
videos = []
seen_h = set()
for v in vids_in:
    vu = v.get("baseUrl") or v.get("base_url") or ""
    w = v.get("width") or 0
    hgt = v.get("height") or 0
    if not vu or not w or not hgt:
        continue
    videos.append({"url": vu, "width": w, "height": hgt, "codecs": v.get("codecs") or "", "bw": v.get("bandwidth") or 0, "size": probe_size(vu)})
print(json.dumps({"ok": bool(videos), "title": data.get("title") or "", "uploader": ((data.get("owner") or {}).get("name") or ""), "description": (data.get("desc") or "")[:2000], "duration": data.get("duration"), "thumbnail": data.get("pic") or "", "sourceId": data.get("bvid") or bvid, "videos": videos, "audio": best_audio}))
`;

type BiliScrape = {
  ok: boolean;
  title?: string;
  uploader?: string;
  description?: string;
  duration?: number | null;
  thumbnail?: string;
  sourceId?: string;
  videos?: {
    url: string;
    width: number;
    height: number;
    codecs?: string;
    bw?: number;
    size: number | null;
  }[];
  audio?: { url: string; bw: number; size: number | null } | null;
};

async function fetchBilibiliInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runPyJson<BiliScrape>(BILI_SCRAPE_PY, url, 60_000);
  if (!data || !data.ok || !data.videos || data.videos.length === 0) {
    return null;
  }
  const audio = data.audio ?? null;
  const reps = [...data.videos].sort((a, b) => {
    const eb = Math.min(b.width, b.height) - Math.min(a.width, a.height);
    if (eb !== 0) return eb;
    // Same resolution in several codecs: H.264 (avc1) plays
    // everywhere; HEVC/AV1 copies are the fallback, not the pick.
    const avc =
      (b.codecs ?? "").startsWith("avc") === (a.codecs ?? "").startsWith("avc")
        ? 0
        : (b.codecs ?? "").startsWith("avc")
          ? 1
          : -1;
    if (avc !== 0) return avc;
    return (b.size ?? 0) - (a.size ?? 0);
  });
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  for (const rep of reps) {
    const eff = Math.min(rep.width, rep.height);
    if (eff > 0 && seen.has(eff)) continue;
    if (eff > 0) seen.add(eff);
    const totalSize =
      rep.size != null && (audio == null || audio.size != null)
        ? rep.size + (audio?.size ?? 0)
        : null;
    parsed.push({
      qualityKey: eff > 0 ? String(eff) : "best",
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : eff > 0
              ? `${eff}p`
              : "Best quality",
      // "bilidl:<audioUrl>" — the download job fetches the video
      // file + the audio file in Range chunks and merges them.
      selector: audio ? `bilidl:${audio.url}` : "bilidl:",
      height: eff > 0 ? eff : null,
      kind: "video",
      filesizeExact: totalSize,
      // Server-side only: the video file URL. videoViewOf hides
      // it for "bilidl:" rows — the file alone has no sound and
      // its CDN refuses plain browser downloads anyway.
      directUrl: rep.url,
      audioBitrate: null,
      hasAudio: audio != null,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  if (parsed.length === 0) return null;
  // MP3 tiers from the DASH audio file, via the "bilimp3:" branch
  // (chunked Range download of the audio, then a local encode).
  if (audio) {
    const capKbps = audio.bw > 0 ? Math.round(audio.bw / 1000) : 128;
    const cap =
      MP3_BITRATE_LADDER.find(
        (br) => br <= Math.max(8, Math.min(capKbps, 128)),
      ) ?? 128;
    for (const br of MP3_BITRATE_LADDER) {
      if (br > cap) continue;
      parsed.push({
        qualityKey: `audio${br}`,
        label: `MP3 ${br}K`,
        selector: "bilimp3:",
        height: null,
        kind: "audio",
        filesizeExact:
          data.duration != null && data.duration > 0
            ? Math.round(((br * 1000) / 8) * data.duration)
            : null,
        directUrl: audio.url,
        audioBitrate: br,
        hasAudio: true,
        headUrls: [],
        hlsUrls: [],
        exactBytes: 0,
      });
    }
  }
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Bilibili",
    sourceId: data.sourceId ?? "",
    title: data.title || "Bilibili video",
    uploader: data.uploader ?? "",
    description: data.description ?? "",
    durationSec: data.duration ?? null,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// ---------------- Bilibili.tv (Bstar) API route ----------------
// bilibili.tv is a DIFFERENT site from bilibili.com (the
// international "Bstar" service), with its own gateway API — the
// bilibili.com route above cannot read it, and yt-dlp's BiliIntl
// extractor dies here twice over: the plain route fails this
// host's TLS interception (CERTIFICATE_VERIFY_FAILED), and even
// with that bypassed the gateway answers the WEB playurl with
// code 10015001 "版权地区受限" (region restricted) because this
// server's egress is in the US (all verified live 2026-12-03).
// The unlock: the SAME gateway's playurl with platform=android
// skips the web region check and returns the full stream list —
// DASH video renditions (AVC + HEVC per height) and audio
// resources, each with its EXACT declared byte size, which the
// Akamai CDN's Content-Range answers confirm byte-for-byte. The
// gateway's view endpoints 404 for UGC videos, so title /
// description / cover come from the watch page's own og:/meta
// tags (the bare cover URL without its crop parameters is the
// full-size image). Downloads reuse the bilibili.com branches
// ("bilidl:"/"bilimp3:"): the files are video-only/audio-only
// .m4s on Akamai, which answers the same chunked Range downloads
// (verified live, with and without a Referer).
const BSTAR_SCRAPE_PY = `
import html as htmllib
import json, re, sys
from curl_cffi import requests as creq

url = sys.argv[1]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
H = {"Referer": "https://www.bilibili.tv/", "User-Agent": UA}

def fail():
    print(json.dumps({"ok": False}))
    sys.exit(0)

maid = re.search(r"/video/(\\d+)", url)
mep = re.search(r"/play/\\d+/(\\d+)", url)
aid = maid.group(1) if maid else ""
ep_id = mep.group(1) if mep else ""
if not aid and not ep_id:
    fail()
play = None
for imp in ("chrome", "safari"):
    try:
        q = {"platform": "android"}
        if aid:
            q["aid"] = aid
        else:
            q["ep_id"] = ep_id
        r = creq.get("https://api.bilibili.tv/intl/gateway/web/playurl", params=q, impersonate=imp, headers=H, timeout=15)
        j = r.json()
        if (j or {}).get("code") == 0 and ((j.get("data") or {}).get("playurl")):
            play = j["data"]["playurl"]
            break
    except Exception:
        continue
if not play:
    fail()
vids_in = play.get("video") or []
auds_in = play.get("audio_resource") or []
if not vids_in:
    fail()
best_audio = None
for a in auds_in:
    au = a.get("url") or ""
    if not au:
        continue
    cand = {"url": au, "bw": a.get("bandwidth") or 0, "size": a.get("size")}
    if best_audio is None or cand["bw"] > best_audio["bw"]:
        best_audio = cand
videos = []
for v in vids_in:
    vr = v.get("video_resource") or {}
    vu = vr.get("url") or ""
    w = vr.get("width") or 0
    hgt = vr.get("height") or 0
    if not vu or not w or not hgt:
        continue
    videos.append({"url": vu, "width": w, "height": hgt, "codecs": vr.get("codecs") or "", "bw": vr.get("bandwidth") or 0, "size": vr.get("size")})
if not videos:
    fail()
dur_ms = play.get("duration") or 0
duration = int(round(dur_ms / 1000)) if dur_ms else None
title = ""
desc = ""
thumb = ""
try:
    rp = creq.get(url, impersonate="chrome", headers=H, timeout=15)
    page = rp.text or ""
    def meta(prop, attr):
        m = re.search(r"<meta[^>]+%s=\\"%s\\"[^>]+content=\\"([^\\"]*)\\"" % (attr, re.escape(prop)), page, re.I)
        if not m:
            m = re.search(r"<meta[^>]+content=\\"([^\\"]*)\\"[^>]+%s=\\"%s\\"" % (attr, re.escape(prop)), page, re.I)
        return htmllib.unescape(m.group(1)) if m else ""
    title = meta("og:title", "property").replace("\\\\'", "'")
    if title.endswith(" | bilibili"):
        title = title[: -len(" | bilibili")]
    desc = meta("description", "name").replace("\\\\'", "'")
    # Every Bstar page's description ends with the same site
    # boilerplate ("…, Southeast Asia's leading anime, comics,
    # and games (ACG) community…") — cut it so only the video's
    # own text remains. (The served HTML escapes the apostrophe,
    # so match on the plain prefix.)
    cut = desc.find(", Southeast Asia")
    if cut > 0:
        desc = desc[:cut]
    thumb = meta("og:image", "property").split("?")[0]
except Exception:
    pass
print(json.dumps({"ok": True, "title": title, "uploader": "", "description": desc[:2000], "duration": duration, "thumbnail": thumb, "sourceId": aid or ep_id, "videos": videos, "audio": best_audio}))
`;

async function fetchBilibiliTvInfo(url: string): Promise<FetchSuccess | null> {
  const data = await runPyJson<BiliScrape>(BSTAR_SCRAPE_PY, url, 60_000);
  if (!data || !data.ok || !data.videos || data.videos.length === 0) {
    return null;
  }
  const audio = data.audio ?? null;
  const reps = [...data.videos].sort((a, b) => {
    const eb = Math.min(b.width, b.height) - Math.min(a.width, a.height);
    if (eb !== 0) return eb;
    // Same resolution in several codecs: H.264 (avc1) plays
    // everywhere; HEVC copies are the fallback, not the pick.
    const avc =
      (b.codecs ?? "").startsWith("avc") === (a.codecs ?? "").startsWith("avc")
        ? 0
        : (b.codecs ?? "").startsWith("avc")
          ? 1
          : -1;
    if (avc !== 0) return avc;
    return (b.size ?? 0) - (a.size ?? 0);
  });
  const parsed: ParsedFormat[] = [];
  const seen = new Set<number>();
  for (const rep of reps) {
    const eff = Math.min(rep.width, rep.height);
    if (eff > 0 && seen.has(eff)) continue;
    if (eff > 0) seen.add(eff);
    const totalSize =
      rep.size != null && (audio == null || audio.size != null)
        ? rep.size + (audio?.size ?? 0)
        : null;
    parsed.push({
      qualityKey: eff > 0 ? String(eff) : "best",
      label:
        eff >= 2000
          ? `4K · ${eff}p`
          : eff === 1440
            ? `2K · ${eff}p`
            : eff > 0
              ? `${eff}p`
              : "Best quality",
      // Same download branches as bilibili.com: "bilidl:<audioUrl>"
      // fetches the video file + the audio file in Range chunks
      // and merges them; the API's declared sizes are exact, so
      // no probing is needed here.
      selector: audio ? `bilidl:${audio.url}` : "bilidl:",
      height: eff > 0 ? eff : null,
      kind: "video",
      filesizeExact: totalSize,
      // Server-side only: the video file URL. videoViewOf hides
      // it for "bilidl:" rows — the file alone has no sound.
      directUrl: rep.url,
      audioBitrate: null,
      hasAudio: audio != null,
      headUrls: [],
      hlsUrls: [],
      exactBytes: 0,
    });
  }
  if (parsed.length === 0) return null;
  // MP3 tiers from the DASH audio file, via the "bilimp3:" branch
  // (chunked Range download of the audio, then a local encode).
  if (audio) {
    const capKbps = audio.bw > 0 ? Math.round(audio.bw / 1000) : 128;
    const cap =
      MP3_BITRATE_LADDER.find(
        (br) => br <= Math.max(8, Math.min(capKbps, 128)),
      ) ?? 128;
    for (const br of MP3_BITRATE_LADDER) {
      if (br > cap) continue;
      parsed.push({
        qualityKey: `audio${br}`,
        label: `MP3 ${br}K`,
        selector: "bilimp3:",
        height: null,
        kind: "audio",
        filesizeExact:
          data.duration != null && data.duration > 0
            ? Math.round(((br * 1000) / 8) * data.duration)
            : null,
        directUrl: audio.url,
        audioBitrate: br,
        hasAudio: true,
        headUrls: [],
        hlsUrls: [],
        exactBytes: 0,
      });
    }
  }
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    platform: "Bilibili",
    sourceId: data.sourceId ?? "",
    title: data.title || "Bilibili video",
    uploader: data.uploader ?? "",
    description: data.description ?? "",
    durationSec: data.duration ?? null,
    thumbnailUrl: data.thumbnail ?? "",
    formats: await resolveExactSizesFast(parsed),
  };
}

// Reads a stream's REAL dimensions + audio presence + audio
// bitrate straight from the file headers with ffprobe. Some
// extractors (Facebook's hd/sd formats, Instagram's progressive
// file) report no width/height at all — probing is how their
// quality tiers still get honest labels instead of a generic
// "Best quality". The audio bitrate matters too: it caps the MP3
// ladder for combined-only sources (Facebook) at what the track
// can really feed.
function probeStreamInfo(
  url: string,
): Promise<{
  width: number;
  height: number;
  hasAudio: boolean;
  audioBitrateKbps: number | null;
  // The container's own duration (seconds) — the Instagram route
  // uses it as a duration source when the page scrape found none,
  // because MP3 sizes are bitrate x duration.
  durationSec: number | null;
} | null> {
  return new Promise((resolve) => {
    execFile(
      "/usr/bin/ffprobe",
      [
        "-v", "error",
        "-user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        "-show_entries", "stream=codec_type,width,height,bit_rate:format=duration",
        "-of", "json",
        url,
      ],
      { env: CHILD_ENV, timeout: 3_000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        try {
          const data = JSON.parse(stdout ?? "") as {
            streams?: {
              codec_type?: string;
              width?: number;
              height?: number;
              bit_rate?: string;
            }[];
            format?: { duration?: string };
          };
          const streams = data.streams ?? [];
          const v = streams.find((s) => s.codec_type === "video");
          if (!v || !v.width || !v.height) {
            resolve(null);
            return;
          }
          const a = streams.find((s) => s.codec_type === "audio");
          const abrBps = a?.bit_rate ? Number(a.bit_rate) : NaN;
          const durSec = data.format?.duration
            ? Number(data.format.duration)
            : NaN;
          resolve({
            width: v.width,
            height: v.height,
            hasAudio: a != null,
            audioBitrateKbps:
              Number.isFinite(abrBps) && abrBps > 0
                ? Math.round(abrBps / 1000)
                : null,
            durationSec:
              Number.isFinite(durSec) && durSec > 0 ? durSec : null,
          });
        } catch {
          resolve(null);
        }
      },
    );
  });
}

// Fills width/height (and presence of audio) for formats whose
// extractor reported none — in parallel, at most 4 probes.
async function enrichMissingDimensions(
  info: Record<string, unknown>,
): Promise<void> {
  const formats = Array.isArray(info.formats)
    ? (info.formats as Record<string, unknown>[])
    : [];
  const missing = formats
    .filter(
      (f) =>
        typeof f.url === "string" &&
        f.url &&
        // VIDEO streams only: audio-only formats have no dimensions
        // to find, and probing them just burns seconds (an audio
        // stream's ffprobe can hang for the full timeout). A format
        // is audio-only when it says so (vcodec "none", or an audio
        // codec with no video codec). Facebook's sd/hd formats say
        // NOTHING (vcodec and acodec both null) — they are real
        // progressive MP4s and MUST be probed, or the generic parser
        // skips them for having no vcodec and Facebook collapses to
        // a single "Best quality" row with no size (the owner's
        // "sometimes no options on Facebook" bug).
        f.vcodec !== "none" &&
        !(
          f.vcodec == null &&
          f.acodec != null &&
          f.acodec !== "none"
        ) &&
        (typeof f.width !== "number" || typeof f.height !== "number"),
    )
    .slice(0, 3);
  await Promise.all(
    missing.map(async (f) => {
      const probe = await probeStreamInfo(String(f.url));
      if (!probe) return;
      f.width = probe.width;
      f.height = probe.height;
      if (f.vcodec == null) f.vcodec = "avc1";
      if (f.acodec == null && probe.hasAudio) f.acodec = "mp4a";
      if (
        (typeof f.abr !== "number" || f.abr === 0) &&
        probe.audioBitrateKbps != null
      ) {
        f.abr = probe.audioBitrateKbps;
      }
    }),
  );
}

// Heavy-use protection: a user pasting link after link must never
// trip a bot check or slow down. Every lookup therefore varies its
// fingerprint — the route order rotates per lookup, the plain
// routes rotate through real browser user-agents, and the player
// clients differ — and a bot-flagged first wave is retried on a
// DIFFERENT route mix (wave 2 below) instead of repeating the same
// requests that just got flagged. Repeat lookups of the same link
// are served from the 10-minute cache in the action and never hit
// the source at all.
let lookupCounter = 0;
const UA_POOL = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
];

// Fired the moment a route wins, with the title + thumbnail
// already known — before the size oracle / enrichment / size
// probes run. The lookup action persists this partial immediately
// so the visitor sees the video's cover while the quality list
// is still being measured.
export type FetchInfoOpts = {
  onFirstWin?: (partial: {
    title: string;
    thumbnailUrl: string;
    durationSec: number | null;
    platform: string;
    sourceId: string;
  }) => void;
};

async function fetchInfoHandler(url: string, opts?: FetchInfoOpts) {
  // Machine-readable failure kind, returned alongside the friendly
  // message (the message stays the user-facing text; the code is
  // for diagnosis, never shown raw). YTDLP_NOT_FOUND = the binary
  // could not even be started (missing/broken install);
  // YTDLP_FAILED = yt-dlp ran but every route failed without a
  // bot/login/region classification; FETCH_FAILED = no route ran
  // at all.
  const fail = (botBlocked: boolean, loginRequired: boolean, regionBlocked: boolean, error: string, errorCode: string) => ({
    ok: false,
    botBlocked,
    loginRequired,
    regionBlocked,
    error,
    errorCode,
    platform: "",
    sourceId: "",
    title: "",
    uploader: "",
    description: "",
    durationSec: null,
    thumbnailUrl: "",
    formats: [] as FormatOpt[],
  });
  // Failure kind from the routes' own results. Region wins over
  // bot/login (a region answer is about this server's location,
  // not the request pattern); a spawn ENOENT on every route means
  // the binary itself is missing.
  const classifyLookupError = (results: InfoResult[]): string => {
    if (results.some((res) => res.regionBlocked)) return "REGION_BLOCKED";
    if (results.some((res) => res.botBlocked)) return "BOT_BLOCKED";
    if (results.some((res) => res.loginRequired)) return "LOGIN_REQUIRED";
    if (
      results.length > 0 &&
      results.every(
        (res) =>
          res.diag?.exitCode === "ENOENT" || /ENOENT/i.test(res.error ?? ""),
      )
    ) {
      return "YTDLP_NOT_FOUND";
    }
    if (results.length > 0) return "YTDLP_FAILED";
    return "FETCH_FAILED";
  };
  // Resolver routes run in LEAN WAVES (see below): a small first
  // wave of the routes that actually win for this platform, then
  // the rest only if the first wave produced nothing — on this
  // small host, racing every route at once made each one slower.
  // The page-scrape routes (Instagram/Vimeo/Reddit/Dailymotion)
  // race alongside every wave: whichever produces the video first
  // is the answer.
  const embed = youtubeEmbedUrl(url);
  // Facebook from this host ALWAYS dies on the egress proxy's TLS
  // interception (CERTIFICATE_VERIFY_FAILED on every verified
  // route — verified live), so for Facebook the no-check-cert routes
  // are in the FIRST wave instead of waiting for every verified
  // route to fail first.
  const isFacebook = /facebook\.com|fb\.watch/i.test(url);
  const isYouTube = /youtube\.com|youtu\.be/i.test(url);
  const seq = lookupCounter++;
  const ua = UA_POOL[seq % UA_POOL.length]!;
  const uaAlt = UA_POOL[(seq + 1) % UA_POOL.length]!;
  // LEAN WAVES (the speed fix): this host has ~1.5 CPUs, and every
  // yt-dlp route is a full Python process — racing 6–8 of them at
  // once made each one run 3–5× slower, which is exactly why
  // lookups took 11–17s while a single route standalone answers in
  // 2–4s. Wave 1 is only the THREE routes that actually win for
  // this platform; the rest wait in wave 2 and run only if wave 1
  // produced nothing. Losers are still killed the moment a winner
  // lands, so a lean wave 1 keeps the winner fast.
  type Route = { extra: string[]; target: string };
  let wave1: Route[];
  let wave2: Route[];
  if (embed) {
    wave1 = [
      { extra: ["--user-agent", uaAlt], target: embed },
      { extra: ["--impersonate", "chrome"], target: url },
      { extra: ["--extractor-args", "youtube:player_client=android"], target: url },
    ];
    wave2 = [
      { extra: ["--user-agent", ua], target: url },
      { extra: ["--impersonate", "safari"], target: url },
      { extra: ["--extractor-args", "youtube:player_client=tv"], target: url },
    ];
  } else if (/twitter\.com|x\.com/i.test(url)) {
    // X's API read-times-out for the plain route from this host
    // (it has never won here — it just burns CPU for its full
    // timeout); only the browser-impersonation routes answer.
    wave1 = [
      { extra: ["--impersonate", "chrome"], target: url },
      { extra: ["--impersonate", "safari"], target: url },
      { extra: ["--impersonate", "firefox"], target: url },
    ];
    wave2 = [{ extra: ["--user-agent", ua], target: url }];
  } else if (isFacebook) {
    // EVERY verified route is guaranteed dead for Facebook from
    // this host (the egress proxy's TLS interception fails cert
    // verification before Facebook is even reached), so wave 1 is
    // ONLY the no-check-cert routes — a verified route in the wave
    // just burns CPU for a certain failure and starves the routes
    // that can win. Facebook's watch page is also the heaviest of
    // any platform here (~10s for a single route standalone), so
    // the wave is kept to two routes and given a long cap below.
    wave1 = [
      { extra: ["--no-check-certificates"], target: url },
      {
        extra: ["--no-check-certificates", "--impersonate", "chrome"],
        target: url,
      },
    ];
    wave2 = [
      {
        extra: ["--no-check-certificates", "--impersonate", "firefox"],
        target: url,
      },
      {
        extra: ["--no-check-certificates", "--user-agent", ua],
        target: url,
      },
      {
        extra: ["--no-check-certificates", "--impersonate", "safari"],
        target: url,
      },
    ];
  } else {
    wave1 = [
      { extra: ["--user-agent", ua], target: url },
      { extra: ["--impersonate", "chrome"], target: url },
      { extra: ["--impersonate", "safari"], target: url },
    ];
    // Generic platforms get a real second wave too (they used to
    // get ONE wave and then fail): a different browser fingerprint
    // (Firefox impersonation) plus the alternate user-agent, run
    // only when wave 1 produced nothing — a blocked or dead first
    // route fails over to a different fingerprint instead of
    // ending the lookup.
    // YouTube gets its own second wave of player clients instead:
    // mediaconnect and android answer in ~2.5s standalone with
    // full format lists here, where the plain web client returns
    // no formats at all — and tv (the embed wave's client) is
    // worth one shot on a plain watch link too.
    wave2 = isYouTube
      ? [
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=mediaconnect",
            ],
            target: url,
          },
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=android",
            ],
            target: url,
          },
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=tv",
            ],
            target: url,
          },
          // android_vr + tv_downgraded (yt-dlp-rescue client table,
          // March 2026): full DASH catalogs with no token needed,
          // where the plain web client is SABR-only 360p.
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=android_vr",
            ],
            target: url,
          },
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=tv_downgraded",
            ],
            target: url,
          },
        ]
      : [
          { extra: ["--impersonate", "firefox"], target: url },
          { extra: ["--user-agent", uaAlt], target: url },
        ];
  }
  // Rotate wave 1's order per lookup: back-to-back lookups from a
  // heavy user never repeat the same request pattern twice.
  const rot1 = wave1.length > 0 ? seq % wave1.length : 0;
  wave1 = [...wave1.slice(rot1), ...wave1.slice(0, rot1)];
  // Page-scrape routes race alongside yt-dlp for the platforms
  // whose APIs yt-dlp cannot read from here (Instagram, Vimeo,
  // Reddit, Dailymotion): whichever produces the video first —
  // scrape or yt-dlp — is the answer.
  const scrapePromise: Promise<FetchSuccess | null> | null =
    /instagram\.com/i.test(url)
      ? fetchInstagramInfo(url)
      : /tiktok\.com/i.test(url)
        ? fetchTikwmInfo(url)
        : /vimeo\.com/i.test(url)
        ? fetchVimeoInfo(url)
        : /reddit\.com|redd\.it/i.test(url)
          ? fetchRedditInfo(url)
          : /dailymotion\.com|dai\.ly/i.test(url)
            ? fetchDailymotionInfo(url)
            : /bilibili\.tv|biliintl\.com/i.test(url)
              ? fetchBilibiliTvInfo(url)
              : /bilibili\.com|b23\.tv/i.test(url)
                ? fetchBilibiliInfo(url)
                : null;
  let scrapeHit: FetchSuccess | null = null;
  const scrapeTracked = scrapePromise
    ? scrapePromise.then((s) => {
        if (s) scrapeHit = s;
        return s;
      })
    : null;
  // Races one yt-dlp wave against the scrape. If the scrape
  // settles first WITH the video, scrapeHit is set and the caller
  // returns it at once; if it settles empty, the wave's own result
  // decides.
  const raceWave = async (
    routes: Route[],
    timeoutMs: number,
  ): Promise<{ winner: InfoResult | null; results: InfoResult[] }> => {
    const rp = raceRoutes(routes, timeoutMs);
    if (!scrapeTracked) return rp;
    type First =
      | { kind: "race"; r: Awaited<typeof rp> }
      | { kind: "scrape" };
    const first = await Promise.race<First>([
      rp.then((r) => ({ kind: "race", r }) as First),
      scrapeTracked.then(() => ({ kind: "scrape" }) as First),
    ]);
    if (first.kind === "scrape") {
      if (scrapeHit) return { winner: null, results: [] };
      return rp;
    }
    return first.r;
  };
  // Wave budgets: each wave's cap is the TOTAL time its sequential
  // routes may share (see raceRoutes). The old flat 12s cap was
  // calibrated on a quiet host, but a route that standalone
  // answers in ~10s (Facebook's heavy watch page, X's API through
  // the proxy on a slow burst) needs longer — the cap killed routes
  // that were seconds from winning, and the lookup failed even
  // though the platform was reachable. Winners still return the
  // instant they land, so a longer cap only ever extends the
  // all-routes-failed path.
  const wave1Cap = isFacebook ? 30_000 : 18_000;
  const wave2Cap = isFacebook ? 25_000 : 14_000;
  const allResults: InfoResult[] = [];
  let r: InfoResult | null = null;
  // FAST LANE (YouTube only): the single strongest player client
  // runs ALONE first, on a short cap. One route alone answers in
  // ~2.5-5s (android_creator measured 2.5s standalone with all 24
  // formats, where the plain web client returns no formats at
  // all), while a full wave takes ~7s — so the fast lane is also
  // the lookup's speed. When it wins, the lookup short-circuits
  // straight to the result. When it fails or times out at 6s, the
  // normal waves run exactly as before, so the fast lane only ever
  // helps — and a bot-check failure here is fast (an immediate
  // refusal), not a hang, so the 6s cap rarely costs the full 6s.
  if (isYouTube) {
    const fast = await raceRoutes(
      [
        {
          // --no-check-certificates is REQUIRED here, not
          // optional: this host sits behind an egress proxy that
          // intercepts TLS, and without it this route dies in
          // ~3s on CERTIFICATE_VERIFY_FAILED (measured live) —
          // the wave-1 routes carry the same flag for the same
          // reason.
          extra: [
            "--no-check-certificates",
            "--extractor-args",
            "youtube:player_client=android_creator",
          ],
          target: url,
        },
      ],
      6_000,
    );
    allResults.push(...fast.results);
    r = fast.winner;
  }
  if (!r) {
    const w1 = await raceWave(wave1, wave1Cap);
    if (scrapeHit) return scrapeHit;
    allResults.push(...w1.results);
    r = w1.winner;
  }
  // Geo-bypass attempt: before any region verdict is accepted,
  // the lookup makes ONE extra parallel pass presenting itself as
  // a visitor from countries videos are commonly open in
  // (Bangladesh, India, the UK — yt-dlp's --geo-bypass-country
  // sends that country's X-Forwarded-For). Some platforms honour
  // it and hand the video over; YouTube's own check ignores the
  // header (verified live on the Gopal Bhar episode — every route
  // still got the identical refusal), so for YouTube this pass
  // changes nothing, but it is cheap, it only runs on the region
  // path, and for the platforms that do honour it, it is the
  // difference between "blocked" and the quality list. A winner
  // here simply becomes the lookup's result.
  let geoTried = false;
  const tryGeoBypass = async (): Promise<InfoResult | null> => {
    if (geoTried) return null;
    geoTried = true;
    const geo = await raceRoutes(
      [
        { extra: ["--geo-bypass-country", "BD"], target: url },
        {
          extra: ["--geo-bypass-country", "IN", "--impersonate", "chrome"],
          target: url,
        },
        { extra: ["--geo-bypass-country", "GB"], target: embed ?? url },
      ],
      9_000,
    );
    allResults.push(...geo.results);
    return geo.winner;
  };
  // Region-lock short-circuit: if any route was told the video is
  // not available in this country, that answer is about this
  // server's egress country — every other route shares the same
  // egress and gets the identical refusal (verified live across
  // all YouTube player clients). Stop here instead of burning the
  // remaining waves and the anti-bot retry on a lock no route can
  // beat, so the visitor gets the honest answer in seconds.
  if (!r && allResults.some((res) => res.regionBlocked)) {
    const geo = await tryGeoBypass();
    if (geo) {
      r = geo;
    } else {
      const regionRes = allResults.find((res) => res.regionBlocked);
      return fail(false, false, true, regionRes?.error ?? "This video is not available in your country.", "REGION_BLOCKED");
    }
  }
  if (!r && wave2.length > 0) {
    const w2 = await raceWave(wave2, wave2Cap);
    if (scrapeHit) return scrapeHit;
    allResults.push(...w2.results);
    r = w2.winner;
    if (!r && allResults.some((res) => res.regionBlocked)) {
      const geo = await tryGeoBypass();
      if (geo) {
        r = geo;
      } else {
        const regionRes = allResults.find((res) => res.regionBlocked);
        return fail(false, false, true, regionRes?.error ?? "This video is not available in your country.", "REGION_BLOCKED");
      }
    }
  }
  if (!r && allResults.some((res) => res.botBlocked)) {
    // WAVE 2 (anti-block): the first mix got bot-flagged, so after a
    // short breather the lookup retries on a DIFFERENT mix — other
    // player clients, another impersonation fingerprint, another
    // user-agent — never a repeat of the requests that just failed.
    // This is what keeps a heavy user's next link working instead
    // of landing on a bot-check dead end. The breather is short
    // (1.2s, was 2.5s): long enough to not re-fire the flagged
    // pattern instantly, short enough that the failover still
    // feels fast to the person waiting on Processing.
    await new Promise((res) => setTimeout(res, 1200));
    const wave2Routes: { extra: string[]; target: string }[] = embed
      ? [
          { extra: ["--extractor-args", "youtube:player_client=ios"], target: url },
          { extra: ["--extractor-args", "youtube:player_client=mweb"], target: url },
          { extra: ["--extractor-args", "youtube:player_client=web_embedded"], target: url },
          { extra: ["--impersonate", "firefox"], target: url },
          { extra: ["--impersonate", "chrome"], target: embed },
        ]
      : isFacebook
        ? [
            // Facebook's verified routes are dead on this host's
            // TLS interception (see wave 1) — the anti-block retry
            // must stay on no-check-cert routes too, or it only
            // re-runs certain failures.
            {
              extra: ["--no-check-certificates", "--impersonate", "firefox"],
              target: url,
            },
            {
              extra: ["--no-check-certificates", "--user-agent", uaAlt],
              target: url,
            },
            {
              extra: ["--no-check-certificates", "--impersonate", "safari"],
              target: url,
            },
          ]
        : isYouTube
          ? [
              // YouTube anti-block wave A: the web-family player
              // clients — a DIFFERENT mix from the fast lane
              // (android_creator) and wave 2 (mediaconnect /
              // android / tv), so a bot-check that flagged those
              // clients gets a fresh fingerprint to try. mweb
              // leads (LyrifusionBot layer 5): it bypasses SABR
              // and supports cookies, unlike ios. Each of
              // these is a real client name (verified live:
              // web_safari and web return "no formats" here, and
              // web_creator asks for a sign-in — but on a
              // bot-checked host the failure mode is the bot
              // check itself, and a different client is exactly
              // what beats it).
              {
                extra: [
                  "--no-check-certificates",
                  "--extractor-args",
                  "youtube:player_client=mweb",
                ],
                target: url,
              },
              {
                extra: [
                  "--no-check-certificates",
                  "--extractor-args",
                  "youtube:player_client=web_safari",
                ],
                target: url,
              },
              {
                extra: [
                  "--no-check-certificates",
                  "--extractor-args",
                  "youtube:player_client=web",
                ],
                target: url,
              },
              {
                extra: [
                  "--no-check-certificates",
                  "--extractor-args",
                  "youtube:player_client=web_creator",
                ],
                target: url,
              },
            ]
          : [
              { extra: ["--impersonate", "firefox"], target: url },
              { extra: ["--user-agent", uaAlt], target: url },
              { extra: ["--impersonate", "chrome"], target: url },
            ];
    const waveB = await raceRoutes(wave2Routes, 18_000);
    allResults.push(...waveB.results);
    r = waveB.winner;
    if (!r && isYouTube) {
      // YouTube anti-block wave B: the remaining player clients
      // in ONE invocation — yt-dlp tries them in order inside a
      // single process (the desktop bypass's exact fallback form:
      // player_client=android,ios,mweb,web), so a blocked IP is
      // not hammered with four more processes after the earlier
      // waves already failed. Only when wave A produced nothing,
      // so the lookup still ends here instead of dragging on.
      const waveC = await raceRoutes(
        [
          {
            extra: [
              "--no-check-certificates",
              "--extractor-args",
              "youtube:player_client=android,ios,mweb,web",
            ],
            target: url,
          },
        ],
        18_000,
      );
      allResults.push(...waveC.results);
      r = waveC.winner;
    }
  }
  if (!r) {
    // TLS-fallback route: this machine sits behind an egress proxy
    // that intercepts TLS for some hosts, and yt-dlp's bundled CA
    // store then refuses the connection ("CERTIFICATE_VERIFY_FAILED")
    // even though the site is fine — Dailymotion is the proven case.
    // Only when a verified route actually died on a certificate
    // error do we retry without certificate checking; every other
    // failure keeps full verification.
    const tlsFailed = allResults.some((res) =>
      /certificate|ssl|tls/i.test(res.error),
    );
    if (tlsFailed) {
      const retry = await raceRoutes(
        [
          { extra: ["--no-check-certificates"], target: url },
          { extra: ["--no-check-certificates", "--impersonate", "chrome"], target: url },
        ],
        isFacebook ? 25_000 : 20_000,
      );
      allResults.push(...retry.results);
      r = retry.winner;
    }
  }
  if (!r && allResults.some((res) => res.regionBlocked)) {
    // A region answer that only surfaced in a later wave (the
    // anti-bot or TLS-fallback routes) still earns the geo-bypass
    // pass before the lookup gives up on the link.
    const geo = await tryGeoBypass();
    if (geo) r = geo;
  }
  if (!r || !r.data) {
    // Last chance: a slow scrape may still land after every
    // yt-dlp route has failed.
    if (scrapeTracked) {
      const s = await scrapeTracked;
      if (s) return s;
    }
    let botBlocked = false;
    let loginRequired = false;
    let regionBlocked = false;
    let error = "yt-dlp failed.";
    for (const res of allResults) {
      botBlocked = botBlocked || res.botBlocked;
      loginRequired = loginRequired || res.loginRequired;
      regionBlocked = regionBlocked || res.regionBlocked;
      if (res.error) error = res.error;
    }
    const code = classifyLookupError(allResults);
    // Diagnostics for the silent-failure case: the full underlying
    // detail goes to the server log (never to the client) — the
    // resolved binary, every genuinely failed route's command,
    // exit code and stderr tail. Routes aborted the moment a
    // sibling won are counted, not listed: they never failed, they
    // were killed.
    const failedRoutes = allResults.filter((res) => !res.diag?.aborted);
    console.error(
      "[lookup] FAILED " +
        JSON.stringify({
          url,
          ytdlp: YTDLP,
          code,
          routes: allResults.length,
          aborted: allResults.length - failedRoutes.length,
          failures: failedRoutes.map((res) => ({
            error: res.error,
            botBlocked: res.botBlocked,
            loginRequired: res.loginRequired,
            regionBlocked: res.regionBlocked,
            diag: res.diag,
          })),
        }),
    );
    // A region answer from ANY route (including the TLS-fallback
    // wave, which is sometimes the first wave that can even read
    // YouTube's reply through this host's TLS interception) is
    // definitive and wins over bot/login flags from other routes.
    return fail(
      !regionBlocked && botBlocked,
      !regionBlocked && loginRequired && !botBlocked,
      regionBlocked,
      error,
      code,
    );
  }
  let info = r.data;
  // Staged result (speed): the moment a route wins, the title +
  // thumbnail + duration are already known — hand them to the
  // caller NOW, while the size oracle / enrichment / size probes
  // below still run. The lookup action persists this partial
  // immediately (the row stays "fetching"), so the visitor sees
  // the video's cover within ~1s of the win instead of waiting
  // for every size to be measured.
  if (opts?.onFirstWin && info) {
    try {
      opts.onFirstWin({
        title: String(info.title ?? "Video"),
        thumbnailUrl: String(info.thumbnail ?? ""),
        durationSec: typeof info.duration === "number" ? info.duration : null,
        platform: platformName(info),
        sourceId: String(info.id ?? ""),
      });
    } catch {
      // A partial-report failure must never break the lookup.
    }
  }
  // YouTube size oracle: some resolver clients (the android/SABR
  // response especially) return formats with NO declared sizes and
  // no probeable stream URLs — every tier would come back sizeless
  // even though the sizes exist. The embed player's response
  // declares every format's exact size, so when the winning
  // response carries no size data at all, swap in the embed
  // response for the same video before parsing.
  if (embed) {
    const fmts = Array.isArray(info.formats)
      ? (info.formats as Record<string, unknown>[])
      : [];
    const anySize = fmts.some((f) => typeof f.filesize === "number");
    if (!anySize) {
      const oracle = await runYtdlpJson([], embed, 6_000);
      if (oracle.data) {
        const ofmts = Array.isArray(oracle.data.formats)
          ? (oracle.data.formats as Record<string, unknown>[])
          : [];
        if (ofmts.some((f) => typeof f.filesize === "number")) {
          info = oracle.data;
        }
      }
    }
  }
  await enrichMissingDimensions(info);
  const thumbs = Array.isArray(info.thumbnails)
    ? (info.thumbnails as Record<string, unknown>[])
    : [];
  const lastThumb = thumbs[thumbs.length - 1];
  // Prefer the largest JPG thumbnail: YouTube's own pick for
  // `info.thumbnail` is often the WEBP variant, and some of those
  // URLs 404 or fail through the egress proxy while the plain JPG
  // of the same frame always exists. The action layer additionally
  // falls back to the canonical i.ytimg.com JPGs, so between the
  // two a YouTube thumbnail lands every time.
  let bestJpg: Record<string, unknown> | undefined;
  for (const t of thumbs) {
    const u = String(t.url ?? "");
    if (!/\.jpg($|\?)/.test(u)) continue;
    if (!bestJpg || Number(t.width ?? 0) >= Number(bestJpg.width ?? 0)) {
      bestJpg = t;
    }
  }
  const thumbnailUrl = String(
    (bestJpg ? bestJpg.url : undefined) ??
      info.thumbnail ??
      (lastThumb ? (lastThumb.url ?? "") : ""),
  );
  return {
    ok: true,
    botBlocked: false,
    loginRequired: false,
    regionBlocked: false,
    error: "",
    errorCode: "",
    platform: platformName(info),
    sourceId: String(info.id ?? ""),
    title: String(info.title ?? "Video"),
    uploader: String(info.uploader ?? info.channel ?? info.creator ?? ""),
    description: String(info.description ?? "").slice(0, 5000),
    durationSec: typeof info.duration === "number" ? info.duration : null,
    thumbnailUrl,
    // X (Twitter) gets a dedicated size pass: its JSON declares NO
    // filesize for any format, so every video tier's size is exactly
    // one HEAD probe of its progressive MP4 variant (video.twimg.com)
    // — cheap, but through this proxy a probe can take seconds or
    // fail transiently, and a tight no-retry budget kept dropping
    // ALL of an X video's sizes at once (the stored X rows with
    // every filesizeExact null). X tiers therefore resolve with a
    // longer budget than the shared one and one retry per probe,
    // and the sizes are set into filesizeExact BEFORE the formats
    // are returned. The budget is the shared 2.5s (was 15s, then
    // 6s): the probes all run in parallel and answer in ~1–2s when
    // they answer at all, and the owner's 5–6s options target
    // leaves no room for a longer tail inside the lookup — a probe
    // still hanging at 2.5s was not about to save the size, and
    // stored sizes are sticky across re-lookups, so a size missed
    // here is picked up by a later re-check instead of delaying
    // this lookup's options.
    // Pinterest is the same shape as X (no declared filesize
    // anywhere; the top tier's size is one Content-Length probe of
    // its pinimg MP4), with one extra hazard: its lower tiers are
    // HLS, and their segment-sum probes flood the shared pass and
    // starved the MP4 probe past the budget — every Pinterest tier
    // sizeless. So Pinterest's direct-MP4 tiers are probed FIRST,
    // on their own (probeDirectFileSizesFirst), and only then does
    // the shared pass run, with the same retry X gets.
    formats: await (async () => {
      const parsed = parseFormats(info);
      const extractor = String(info.extractor_key ?? info.extractor ?? "");
      const isPinterest = /pinterest/i.test(extractor);
      if (isPinterest) await probeDirectFileSizesFirst(parsed);
      return resolveExactSizesFast(
        parsed,
        /twitter/i.test(extractor) || isPinterest
          ? { budgetMs: 2_500, headRetries: 1 }
          : undefined,
      );
    })(),
  };
}

// ---------------- downloads on disk ----------------

export function jobDir(jobKey: string): string {
  if (!/^[a-zA-Z0-9-]+$/.test(jobKey)) throw new Error("bad job key");
  return join(JOBS_DIR, jobKey);
}

function safeFileBase(title: string, qualityLabel: string): string {
  const clean = (title || "video").replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 80);
  return `${clean || "video"} [${qualityLabel}]`;
}

function shellQuote(s: string): string {
  return `"${s.replace(/(["$`\\])/g, "\\$1")}"`;
}

// Chunked Range downloader for the Bilibili branches: argv[1] is
// the file URL, argv[2] the output path. Bilibili's CDNs refuse
// plain full-file GETs from this host but answer Range requests
// (verified live 2026-12-03: full GET 403/567, Range GET 206 with
// the exact total in Content-Range) — so the file is probed once
// (1-byte Range) and then pulled in 2 MB Range chunks, each
// chunk's byte count checked, making the assembled file exact.
const RANGED_DL_PY = `
import re, subprocess, sys
url, out = sys.argv[1], sys.argv[2]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
def run(args, timeout=120):
    return subprocess.run(args, capture_output=True, timeout=timeout)
try:
    head = run(["curl", "-s", "--max-time", "20", "-r", "0-0", "-A", UA, "-H", "Referer: https://www.bilibili.com/", "-o", "/dev/null", "-D", "-", url], timeout=40)
    m = re.search(rb"Content-Range: bytes 0-0/(\\d+)", head.stdout, re.I)
    if not m:
        sys.exit(1)
    total = int(m.group(1))
    CH = 2 * 1024 * 1024
    with open(out, "wb") as f:
        start = 0
        while start < total:
            end = min(start + CH - 1, total - 1)
            r = run(["curl", "-sf", "--max-time", "90", "-r", str(start) + "-" + str(end), "-A", UA, "-H", "Referer: https://www.bilibili.com/", url])
            if r.returncode != 0 or len(r.stdout) != end - start + 1:
                sys.exit(1)
            f.write(r.stdout)
            start = end + 1
except Exception:
    sys.exit(1)
`;

// The first steps every download job runs: record the worker
// shell's own PID (the status handler checks THAT process's
// liveness — a clock-free signal; see downloadStatusHandler for
// why file mtimes cannot be trusted here) and the expected final
// size when the lookup measured one (the status handler turns the
// output file's growth into a progress % for the engines that
// print none). The shell stays alive for the whole job — it waits
// on its foreground yt-dlp / curl / ffmpeg child — so its PID is
// the job's heartbeat.
function jobHeaderSteps(
  dir: string,
  expectedBytes: number | null | undefined,
): string[] {
  const steps = [`echo $$ > ${shellQuote(join(dir, "pid.txt"))}`];
  if (expectedBytes != null && expectedBytes > 0) {
    steps.push(
      `echo ${Math.floor(expectedBytes)} > ${shellQuote(join(dir, "size.txt"))}`,
    );
  }
  return steps;
}

function startDownloadHandler(args: {
  jobKey: string;
  url: string;
  formatSelector: string;
  title: string;
  qualityLabel: string;
  kind: string;
  audioBitrate: number | null;
  expectedBytes?: number | null;
}): { started: boolean; error: string } {
  if (!/^https?:\/\//i.test(args.url)) return { started: false, error: "bad url" };
  const FFMPEG_UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
  // Scrape-route MP3 tier: the selector is "mp3src:" and args.url
  // is the audio source itself — a direct audio/video file or an
  // HLS audio playlist (Vimeo/Reddit/Dailymotion/Instagram scrape
  // routes). ffmpeg reads it directly (its TLS stack uses the
  // system CA store, which trusts this host's egress proxy) and
  // encodes the tier's exact CBR MP3.
  if (args.formatSelector.startsWith("mp3src:")) {
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const outPath = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.mp3`);
    const br = args.audioBitrate ?? 128;
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      `/usr/bin/ffmpeg -y -v info -stats -rw_timeout 60000000 -user_agent ${shellQuote(FFMPEG_UA)} -i ${shellQuote(args.url)} -vn -codec:a libmp3lame -b:a ${br}K ${shellQuote(outPath)} && code=0`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  // Single complete file (selector "filedl:"): args.url IS the
  // media file — one file with sound (Facebook's sd/hd files,
  // TikTok's clean streams, X's progressive variants, the scrape
  // routes' progressive MP4s). Download it with curl, never with
  // yt-dlp against the post page. Measured on this host for the
  // same Facebook file: curl pulls it at ~1.75 MB/s while yt-dlp's
  // own downloader crawls at ~330 KiB/s through the egress proxy
  // (16s vs 3s for a 5 MB file) — and the yt-dlp chain additionally
  // re-extracts the heaviest page of any platform before it even
  // starts, which is why Facebook downloads took ~a minute or
  // appeared to never happen. curl's TLS stack is the system one
  // (same reason the igdash branch below uses it). If the stored
  // signed URL has expired by tap time, curl fails and the action
  // layer's auto-retry re-runs the job the classic way — a fresh
  // page extraction with fresh URLs — so a stale link is a delay,
  // never a dead end.
  if (args.formatSelector === "filedl:") {
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const extMatch = /\.([a-z0-9]{3,4})(?:[?#]|$)/i.exec(args.url);
    const ext = extMatch ? extMatch[1]!.toLowerCase() : "mp4";
    const outPath = join(
      dir,
      `${safeFileBase(args.title, args.qualityLabel)}.${ext}`,
    );
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      `curl -fL --retry 2 --connect-timeout 15 --speed-limit 5120 --speed-time 90 -A ${shellQuote(FFMPEG_UA)} -o ${shellQuote(outPath)} ${shellQuote(args.url)} && code=0`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  // HLS tier from a scrape route (Vimeo, Dailymotion): args.url is
  // the variant playlist; the selector is "hlsdl:<audioPlaylistUrl>"
  // when picture and sound live in separate playlists (Vimeo), or
  // plain "hlsdl:" when the variant already carries sound
  // (Dailymotion). ffmpeg pulls the segments and copies them into
  // one MP4 — no re-encode, original quality.
  if (args.formatSelector.startsWith("hlsdl:")) {
    const audioUrl = args.formatSelector.slice("hlsdl:".length);
    if (audioUrl && !/^https?:\/\//i.test(audioUrl)) {
      return { started: false, error: "bad audio url" };
    }
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const outPath = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.mp4`);
    const cmd = audioUrl
      ? `/usr/bin/ffmpeg -y -v info -stats -rw_timeout 60000000 -user_agent ${shellQuote(FFMPEG_UA)} -i ${shellQuote(args.url)} -rw_timeout 60000000 -user_agent ${shellQuote(FFMPEG_UA)} -i ${shellQuote(audioUrl)} -map 0:v:0 -map 1:a:0 -c copy ${shellQuote(outPath)}`
      : `/usr/bin/ffmpeg -y -v info -stats -rw_timeout 60000000 -user_agent ${shellQuote(FFMPEG_UA)} -i ${shellQuote(args.url)} -c copy -bsf:a aac_adtstoasc ${shellQuote(outPath)}`;
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      `${cmd} && code=0`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  // Instagram DASH rendition: the selector is "igdash:<audioFileUrl>"
  // and args.url is the video-only file. Download both files with
  // curl (the system CA store trusts this host's egress proxy, which
  // yt-dlp's bundled store does not), then merge with ffmpeg -c copy
  // into the final MP4. Parts live in a subfolder so the job-status
  // scan only ever sees the finished merged file.
  if (args.formatSelector.startsWith("igdash:")) {
    const audioUrl = args.formatSelector.slice("igdash:".length);
    if (audioUrl && !/^https?:\/\//i.test(audioUrl)) {
      return { started: false, error: "bad audio url" };
    }
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "parts"), { recursive: true });
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
    const videoPart = join(dir, "parts", "video.mp4");
    const audioPart = join(dir, "parts", "audio.m4a");
    const outPath = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.mp4`);
    const curl = (target: string, out: string) =>
      `curl -fL --retry 2 --connect-timeout 15 --speed-limit 5120 --speed-time 90 -A ${shellQuote(ua)} -o ${shellQuote(out)} ${shellQuote(target)}`;
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      curl(args.url, videoPart),
      `if [ $? -eq 0 ]; then`,
      ...(audioUrl
        ? [
            `  ${curl(audioUrl, audioPart)}`,
            `  if [ $? -eq 0 ]; then`,
            `    /usr/bin/ffmpeg -y -v info -stats -i ${shellQuote(videoPart)} -i ${shellQuote(audioPart)} -c copy ${shellQuote(outPath)} && code=0`,
            `  fi`,
          ]
        : [
            `  /usr/bin/ffmpeg -y -v info -stats -i ${shellQuote(videoPart)} -c copy ${shellQuote(outPath)} && code=0`,
          ]),
      `fi`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  // Bilibili DASH rendition: the selector is "bilidl:<audioFileUrl>"
  // and args.url is the video-only file. Bilibili's CDNs refuse
  // plain full-file GETs from this host (403/567 — verified live),
  // but every file answers Range requests, so both parts are
  // fetched in 2 MB Range chunks (byte-exact — the assembled size
  // is checked against the Content-Range total) and merged with
  // ffmpeg -c copy, exactly like the igdash branch's shape.
  if (args.formatSelector.startsWith("bilidl:")) {
    const audioUrl = args.formatSelector.slice("bilidl:".length);
    if (audioUrl && !/^https?:\/\//i.test(audioUrl)) {
      return { started: false, error: "bad audio url" };
    }
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "parts"), { recursive: true });
    const videoPart = join(dir, "parts", "video.mp4");
    const audioPart = join(dir, "parts", "audio.m4a");
    const outPath = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.mp4`);
    const dl = (target: string, out: string) =>
      `python3 -c ${shellQuote(RANGED_DL_PY)} ${shellQuote(target)} ${shellQuote(out)}`;
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      dl(args.url, videoPart),
      `if [ $? -eq 0 ]; then`,
      ...(audioUrl
        ? [
            `  ${dl(audioUrl, audioPart)}`,
            `  if [ $? -eq 0 ]; then`,
            `    /usr/bin/ffmpeg -y -v info -stats -i ${shellQuote(videoPart)} -i ${shellQuote(audioPart)} -c copy ${shellQuote(outPath)} && code=0`,
            `  fi`,
          ]
        : [
            `  /usr/bin/ffmpeg -y -v info -stats -i ${shellQuote(videoPart)} -c copy ${shellQuote(outPath)} && code=0`,
          ]),
      `fi`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  // Bilibili MP3 tier: the selector is "bilimp3:" and args.url is
  // the DASH audio file itself — fetched with the same chunked
  // Range download (its CDN refuses ffmpeg's direct read on some
  // mirrors), then encoded locally at the tier's exact CBR.
  if (args.formatSelector === "bilimp3:") {
    const dir = jobDir(args.jobKey);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "parts"), { recursive: true });
    const audioPart = join(dir, "parts", "audio.m4s");
    const outPath = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.mp3`);
    const br = args.audioBitrate ?? 128;
    const steps = [
      `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
      ...jobHeaderSteps(dir, args.expectedBytes),
      `code=1`,
      `python3 -c ${shellQuote(RANGED_DL_PY)} ${shellQuote(args.url)} ${shellQuote(audioPart)}`,
      `if [ $? -eq 0 ]; then`,
      `  /usr/bin/ffmpeg -y -v info -stats -i ${shellQuote(audioPart)} -vn -codec:a libmp3lame -b:a ${br}K ${shellQuote(outPath)} && code=0`,
      `fi`,
      `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
    ];
    const child = spawn("bash", ["-c", steps.join("\n")], {
      env: CHILD_ENV,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { started: true, error: "" };
  }
  if (!/^[A-Za-z0-9*_+[\]<>=!\/._(),-]+$/.test(args.formatSelector)) {
    return { started: false, error: "bad format selector" };
  }
  const dir = jobDir(args.jobKey);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const outTmpl = join(dir, `${safeFileBase(args.title, args.qualityLabel)}.%(ext)s`);
  const isAudio = args.kind === "audio";
  // Audio tiers encode CBR at the tier's exact bitrate (the ladder
  // runs 8K–128K) so the MP3's size is the size the list promised.
  const aq = args.audioBitrate ? `${args.audioBitrate}K` : "0";
  const extra = isAudio
    ? `--extract-audio --audio-format mp3 --audio-quality ${aq}`
    : `--merge-output-format mp4`;
  // FFmpeg is the download engine wherever it does the work best
  // (owner's instruction, and verified live on this host —
  // ffmpeg 8.1.2 at /usr/bin/ffmpeg):
  //  - --ffmpeg-location pins it explicitly, so every merge
  //    (--merge-output-format) and every MP3 encode
  //    (--extract-audio, libmp3lame) runs through FFmpeg instead
  //    of depending on the child PATH happening to find it;
  //  - --hls-prefer-ffmpeg hands HLS streams to FFmpeg itself:
  //    it pulls the segments and muxes video+audio into the MP4
  //    in ONE pass (measured ~23% faster than yt-dlp's fragment
  //    downloader + separate merge on the same X HLS download,
  //    and it removes the merge step as a failure point). Plain
  //    HTTP/DASH downloads keep yt-dlp's native -N 8 downloader.
  //    FFmpeg prints no "[download] x%" lines while it works, so
  //    downloadStatusHandler reads progress from FFmpeg's own
  //    Duration/time= lines for those jobs.
  // Download throttling (the desktop bypass's own anti-429 flags):
  // --sleep-requests 1.5 --sleep-interval 3 --max-sleep-interval 6
  // paces yt-dlp's requests instead of hammering the CDN. The JS
  // runtime and PO token come from the shared resolvers above.
  const mk = (pre: string, target: string) =>
    `${shellQuote(YTDLP)} --no-playlist --newline --force-ipv4 --remote-components ejs:github ${jsRuntimeShellArg()} --socket-timeout 20 -N 8 --sleep-requests 1.5 --sleep-interval 3 --max-sleep-interval 6 --ffmpeg-location /usr/bin/ffmpeg --hls-prefer-ffmpeg ${pre} ${extra} ${poTokenShellArg(target)} ${potServerShellArg(target)} -f ${shellQuote(args.formatSelector)} -o ${shellQuote(outTmpl)} ${shellQuote(target)}`;
  const embed = youtubeEmbedUrl(args.url);
  // Automatic fallback chain: the job tries each route in turn and
  // only stops when one succeeds — a blocked first attempt is never
  // shown to the user. Browser impersonation goes first (it passes
  // most bot checks), then direct, Safari impersonation, the embed
  // player, the Android client, and impersonation + TV client. The
  // whole chain runs twice before the job gives up.
  const variants: { name: string; cmd: string }[] = [
    { name: "impersonate-chrome", cmd: mk("--impersonate chrome", args.url) },
    { name: "direct", cmd: mk("", args.url) },
    { name: "impersonate-safari", cmd: mk("--impersonate safari", args.url) },
    ...(embed ? [{ name: "embed", cmd: mk("", embed) }] : []),
    ...(embed
      ? [
          {
            name: "android-client",
            cmd: mk(`--extractor-args "youtube:player_client=android"`, args.url),
          },
        ]
      : []),
    ...(embed
      ? [
          {
            name: "impersonate-tv",
            cmd: mk(
              `--impersonate chrome --extractor-args "youtube:player_client=tv"`,
              args.url,
            ),
          },
        ]
      : []),
    // Last resort for hosts whose TLS the egress proxy intercepts
    // (the lookup's certificate-failure case): same download, just
    // without certificate checking. Runs only after every verified
    // route has failed.
    { name: "no-check-certificates", cmd: mk("--no-check-certificates", args.url) },
  ];
  // Rotate the chain's starting route per job (the TLS last resort
  // stays last): a user downloading video after video never hammers
  // the routes in the same order twice, so no single route absorbs
  // all the traffic and trips a block.
  const lastResort = variants[variants.length - 1]!;
  const mainVariants = variants.slice(0, -1);
  const jobRot =
    [...args.jobKey].reduce((a, c) => a + c.charCodeAt(0), 0) %
    Math.max(1, mainVariants.length);
  const orderedVariants = [
    ...mainVariants.slice(jobRot),
    ...mainVariants.slice(0, jobRot),
    lastResort,
  ];
  const attempts: string[] = [];
  orderedVariants.forEach((v, i) => {
    if (i === 0) {
      attempts.push(`echo "route: ${v.name}"`, v.cmd, `code=$?`);
    } else {
      attempts.push(
        `if [ $code -ne 0 ]; then`,
        `  echo "route: ${v.name}"`,
        `  ${v.cmd}`,
        `  code=$?`,
        `fi`,
      );
    }
  });
  const script = [
    `exec >>${shellQuote(join(dir, "log.txt"))} 2>&1`,
    ...jobHeaderSteps(dir, args.expectedBytes),
    `code=1`,
    `for round in 1 2; do`,
    `  echo "round: $round"`,
    ...attempts,
    `  if [ $code -eq 0 ]; then break; fi`,
    `  if [ $round -lt 2 ]; then sleep 20; fi`,
    `done`,
    `echo $code > ${shellQuote(join(dir, "exit.txt"))}`,
  ].join("\n");
  const child = spawn("bash", ["-c", script], {
    env: CHILD_ENV,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return { started: true, error: "" };
}

function findResultFile(dir: string): string | null {
  if (!existsSync(dir)) return null;
  const skip = new Set(["log.txt", "exit.txt", "pid.txt", "size.txt"]);
  const files = readdirSync(dir).filter(
    (n) => !skip.has(n) && !/\.(part|ytdl|temp|tmp)$/i.test(n),
  );
  const media = files.find((n) => /\.(mp4|mp3|m4a|webm|mkv)$/i.test(n));
  return media ?? files[0] ?? null;
}

// Is the job's worker shell still alive? Every job records its
// shell's PID in pid.txt at start (jobHeaderSteps); the shell
// waits on its download child for the job's whole life, so the
// PID IS the job's heartbeat. Returns true/false when the check
// is decisive, null when it cannot tell (the caller then treats
// the job as alive — a healthy job must never be declared dead on
// a guess).
//
// This check exists because the previous liveness signal — the
// job dir's newest file mtime versus this worker's clock — is
// unreliable in this runtime: the handler worker's clock and the
// host processes' clock disagree by minutes, in either direction
// depending on the environment. Skewed one way, every LIVE job
// looked "stalled" seconds after starting, so the sync loop kept
// restarting healthy downloads (each restart wipes the partial
// file) until their retries ran out and they failed at 0% —
// verified live 2026-12-03: a 50-second-old Pinterest job gained
// a retry on its very first status poll. Skewed the other way, a
// DEAD worker's files always looked fresh, so its row polled as
// "running" at a frozen 92–97% forever and the file never
// arrived. A PID check has no clock in it at all.
function workerAlive(dir: string, jobKey: string): boolean | null {
  const pidPath = join(dir, "pid.txt");
  if (!existsSync(pidPath)) return null;
  const pid = Number(readFileSync(pidPath, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    // /proc/<pid>/cmdline is decisive when readable: the live
    // worker's command line is its job script, which carries the
    // job's own directory path. Anything else at that PID — a
    // recycled PID, a zombie's empty cmdline — is not our worker.
    const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
    return cmd.includes(jobKey);
  } catch {
    // /proc unreadable for this PID: dead workers vanish from
    // /proc, but so do live ones if this handler's view of the
    // process table is restricted — an unreadable /proc is NOT
    // positive evidence of death, so only the signal probe's
    // "exists but not ours to signal" answer counts as alive,
    // and everything else stays "cannot tell". The caller's
    // movement watchdog (no bytes for 5 minutes = stalled) is
    // the backstop that still retires a truly dead job; a death
    // verdict is only ever issued on positive evidence, never on
    // a blind spot — a wrong death verdict is what restarted
    // healthy downloads to death in the first place.
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "EPERM") return true;
  }
  return null;
}

// Everything the job has pulled down so far, in bytes: the
// growing result file plus any in-flight .part files, in the job
// dir and in its parts/ subfolder (the DASH-merge branches stage
// their two files there before merging). Pure measurement — no
// clocks involved — so the caller can watch it move (or not)
// across polls with one consistent clock of its own.
function inflightBytes(dir: string): number {
  let bytes = 0;
  for (const sub of [dir, join(dir, "parts")]) {
    try {
      for (const name of readdirSync(sub)) {
        if (!/\.(mp4|mp3|m4a|webm|mkv|m4s|ts)(\.part)?$/i.test(name)) continue;
        try {
          bytes += statSync(join(sub, name)).size;
        } catch {
          // File rotated away mid-scan (a merge finished) — the
          // bytes counted so far are still a sane total.
        }
      }
    } catch {
      // No such directory (yet) — counts as zero for that part.
    }
  }
  return bytes;
}

// Progress from the output file's growth, for the engines that
// print no usable % of their own: curl single-file jobs (their
// meter matches neither log pattern) and ffmpeg HLS jobs whose
// input has no Duration line (the Pinterest HLS tiers above all —
// their rows sat at 0% for the whole download). The job dir's
// size.txt holds the exact final size the lookup measured; the
// numerator is everything the job has pulled down so far.
function sizeBasedProgress(dir: string): number {
  const sizePath = join(dir, "size.txt");
  if (!existsSync(sizePath)) return 0;
  const total = Number(readFileSync(sizePath, "utf8").trim());
  if (!Number.isFinite(total) || total <= 0) return 0;
  const bytes = inflightBytes(dir);
  if (bytes <= 0) return 0;
  return Math.min(99, Math.floor((bytes / total) * 100));
}

function downloadStatusHandler(jobKey: string) {
  const dir = jobDir(jobKey);
  const empty = { progress: 0, fileName: "", sizeBytes: 0, error: "", bytesOnDisk: 0 };
  if (!existsSync(dir)) return { state: "missing", ...empty };
  const disk = inflightBytes(dir);
  const logPath = join(dir, "log.txt");
  const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
  const exitPath = join(dir, "exit.txt");
  // A finished job writes its exit code as the script's LAST
  // action. An exit.txt that exists but is EMPTY carries no code
  // — a partial write caught mid-flight, or a phantom the
  // filesystem layer materialised ahead of the script (observed
  // live: empty exit.txt present from a job's first seconds). It
  // must never be read as a failure: fall through to the
  // liveness check below instead. Only a real, non-empty code
  // settles the job.
  const exitCode = existsSync(exitPath)
    ? readFileSync(exitPath, "utf8").trim()
    : null;
  if (exitCode) {
    const fileName = findResultFile(dir);
    if (exitCode === "0" && fileName) {
      const size = statSync(join(dir, fileName)).size;
      if (size > MAX_FILE_BYTES) {
        return { state: "failed", progress: 100, fileName, sizeBytes: size, error: "file too large", bytesOnDisk: disk };
      }
      return { state: "done", progress: 100, fileName, sizeBytes: size, error: "", bytesOnDisk: disk };
    }
    const errLine = log
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.startsWith("ERROR"))
      .pop();
    return {
      state: "failed",
      progress: 0,
      fileName: "",
      sizeBytes: 0,
      error: (errLine ?? "Download failed.").slice(0, 300),
      bytesOnDisk: disk,
    };
  }
  // No verdict yet: is the worker still alive? (See workerAlive
  // for why this replaced the old mtime-versus-clock stall check,
  // which both murdered live jobs and immortalised dead ones —
  // the owner's downloads stuck at 0% and at 92–97%.) A dead
  // worker with no exit code was killed mid-job (host restart,
  // OOM, worker recycle): report failed so the caller's
  // auto-retry restarts the route chain instead of the row
  // polling as "running" forever.
  const alive = workerAlive(dir, jobKey);
  if (alive === false) {
    return {
      state: "failed",
      progress: 0,
      fileName: "",
      sizeBytes: 0,
      error: "stalled — the download worker stopped responding",
      bytesOnDisk: disk,
    };
  }
  if (alive === null && !existsSync(join(dir, "pid.txt"))) {
    // A job started before pid.txt existed (or by the background
    // fallback before it wrote one): no heartbeat to check. Keep
    // the old mtime heuristic for these legacy jobs only, with a
    // 30-minute threshold — wide enough that this runtime's
    // minutes-level clock disagreement cannot trip it for a job
    // that is actually still writing.
    let newestMtime = 0;
    try {
      for (const name of readdirSync(dir)) {
        const m = statSync(join(dir, name)).mtimeMs;
        if (m > newestMtime) newestMtime = m;
      }
    } catch {
      // Dir vanished mid-read — treat as still running this poll.
    }
    if (newestMtime > 0 && Date.now() - newestMtime > 30 * 60 * 1000) {
      return {
        state: "failed",
        progress: 0,
        fileName: "",
        sizeBytes: 0,
        error: "stalled — the download worker stopped responding",
        bytesOnDisk: disk,
      };
    }
  }
  const matches = [...log.matchAll(/\[download\]\s+(\d+(?:\.\d+)?)%/g)];
  const last = matches[matches.length - 1];
  let progress = last ? Math.min(99, Math.floor(Number(last[1]))) : 0;
  // FFmpeg-engine downloads (the HLS lane above, plus the scrape
  // routes' ffmpeg jobs) print no "[download] x%" lines — FFmpeg
  // reports its own position as time=HH:MM:SS.xx against the
  // input's Duration: HH:MM:SS.xx line. Derive the same 0–99
  // progress from those so live % (and the installed app's
  // progress notifications) keep working on FFmpeg jobs too.
  if (progress === 0) {
    const dur = /Duration:\s+(\d+):(\d+):([\d.]+)/.exec(log);
    const times = [...log.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
    const t = times[times.length - 1];
    if (dur && t) {
      const total =
        Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]);
      const now = Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
      if (total > 0 && now > 0) {
        progress = Math.min(99, Math.floor((now / total) * 100));
      }
    }
  }
  // Still nothing: the engines that print no % at all (curl
  // single-file jobs, ffmpeg HLS jobs with no Duration) get their
  // progress from the output file's measured growth, so their
  // rows climb like everyone else's instead of sitting at 0%
  // until the file suddenly lands.
  if (progress === 0) {
    progress = sizeBasedProgress(dir);
  }
  return { state: "running", progress, fileName: "", sizeBytes: 0, error: "", bytesOnDisk: disk };
}

async function readChunkHandler(args: {
  jobKey: string;
  fileName: string;
  offset: number;
  length: number;
}) {
  const dir = jobDir(args.jobKey);
  const name = args.fileName.replace(/[\\/]/g, "");
  const path = join(dir, name);
  if (!existsSync(path)) throw new Error("file not found");
  const totalSize = statSync(path).size;
  const length = Math.max(0, Math.min(args.length, 4 * 1024 * 1024));
  const buf = Buffer.alloc(length);
  const fh = await open(path, "r");
  try {
    const { bytesRead } = await fh.read(buf, 0, length, args.offset);
    return {
      dataBase64: buf.subarray(0, bytesRead).toString("base64"),
      bytesRead,
      totalSize,
      eof: args.offset + bytesRead >= totalSize,
    };
  } finally {
    await fh.close();
  }
}

const EXTENSION_PACKAGE_PATH = join(
  import.meta.dir,
  "..",
  "..",
  "extension-package",
  "video-downloader-chrome-extension.zip",
);

async function readExtensionPackageHandler(args: { offset: number; length: number }) {
  if (!existsSync(EXTENSION_PACKAGE_PATH)) throw new Error("extension package not found");
  const totalSize = statSync(EXTENSION_PACKAGE_PATH).size;
  const length = Math.max(0, Math.min(args.length, 4 * 1024 * 1024));
  const buf = Buffer.alloc(length);
  const fh = await open(EXTENSION_PACKAGE_PATH, "r");
  try {
    const { bytesRead } = await fh.read(buf, 0, length, args.offset);
    return {
      dataBase64: buf.subarray(0, bytesRead).toString("base64"),
      bytesRead,
      totalSize,
      eof: args.offset + bytesRead >= totalSize,
    };
  } finally {
    await fh.close();
  }
}

// Measures each requested HLS playlist's exact size (segment
// Content-Length sum). Items run concurrently; the segment probes
// inside share the bounded gate in hlsSegmentTotalFromText, so the
// total in-flight probe count stays at the level this host's proxy
// can actually serve. A playlist that can't be fully confirmed
// returns null bytes — the row keeps showing no size rather than
// a partial sum.
async function probePlaylistSizesHandler(args: {
  items: { key: string; url: string }[];
}): Promise<{ sizes: { key: string; bytes: number | null }[] }> {
  const sizes = await Promise.all(
    args.items.map(async (item) => ({
      key: item.key,
      bytes:
        /^https?:\/\//.test(item.url) && item.url.includes(".m3u8")
          ? await hlsSegmentTotal(item.url)
          : null,
    })),
  );
  return { sizes };
}

// Standalone: the privileged handlers run in-process (there is no
// worker/host split), so the contract table is just the plain
// functions. The API layer calls them directly.
export const privileged = {
  fetchInfo: (args: { url: string; onFirstWin?: FetchInfoOpts["onFirstWin"] }) =>
    fetchInfoHandler(args.url, { onFirstWin: args.onFirstWin }),
  probePlaylistSizes: (args: { items: { key: string; url: string }[] }) =>
    probePlaylistSizesHandler(args),
  startDownload: (args: {
    jobKey: string;
    url: string;
    formatSelector: string;
    title: string;
    qualityLabel: string;
    kind: string;
    audioBitrate: number | null;
    expectedBytes?: number | null;
  }) => startDownloadHandler(args),
  downloadStatus: (args: { jobKey: string }) =>
    downloadStatusHandler(args.jobKey),
  readDownloadChunk: (args: {
    jobKey: string;
    fileName: string;
    offset: number;
    length: number;
  }) => readChunkHandler(args),
  readExtensionPackage: (args: { offset: number; length: number }) =>
    readExtensionPackageHandler(args),
  cleanupDownload: (args: { jobKey: string }) => {
    rmSync(jobDir(args.jobKey), { recursive: true, force: true });
    return { ok: true as const };
  },
};

export {
  fetchInfoHandler,
  probePlaylistSizesHandler,
  startDownloadHandler,
  downloadStatusHandler,
  readChunkHandler,
  readExtensionPackageHandler,
};
