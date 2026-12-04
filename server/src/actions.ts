// Actions for the Video Downloader.
//
// Flow: the user pastes any social-media link -> lookupVideo runs yt-dlp
// on the host (privileged handler; background-agent fallback) and stores
// the video + its quality options -> tapping a quality starts a
// background yt-dlp download on the host -> syncDownloads polls the host
// job, streams the finished file into blob storage, and the client
// renders a plain download link. One tap, no commands, no installs.

import { z } from "zod";
import { spawn } from "node:child_process";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  privileged,
  fetchInfoHandler,
  jobDir,
  ytdlpShellPrefix,
  YTDLP,
  jsRuntimeShellArg,
  poTokenShellArg,
  potServerShellArg,
} from "./privileged";
import type { FetchInfoOpts } from "./privileged";
import * as schema from "./schema";
import type { Ctx } from "./context";

// ---------------- User-facing copy (English, international) ----------------

const BN_BAD_LINK = "That doesn't look like a valid video link. Copy the link and paste it again.";
// Shown ONLY after the whole automatic fallback chain (parallel
// resolver race + multi-route download chain) has been tried — never
// as a first-attempt dead end, and never with the raw bot-check text.
const BN_BOT_BLOCKED =
  "That didn't go through this time. Tap Try again — it usually gets through on the next run.";
const BN_LOGIN =
  "This post needs a login to view (like a private Instagram/Facebook post), so it can't be downloaded without one. Public links work fine.";
// Instagram is different: a PUBLIC reel is refused by Instagram
// itself when the request comes from a server — verified live
// (yt-dlp: "Instagram API is not granting access"; the page is a
// login-wall shell with zero media data, and Render's IP is
// rate-limited the same way). The link is fine and the post is
// public; Instagram is blocking the server, not the video.
const BN_LOGIN_IG =
  "Instagram won't show this video to our server without a login, so it can't be downloaded here right now. Your link is fine — Instagram is blocking the server, not your video.";
// Region lock: the uploader has not made the video available in
// the country this server's connection comes from (verified live
// for the Gopal Bhar episode CKZoHsTTdUs: public worldwide except
// a short country list that excludes the server's country; every
// YouTube player client returns the identical refusal). The link
// is fine — no route from this server can fetch it.
const BN_REGION =
  "The uploader hasn't made this video available in the United States, which is where this site's server connects from — so it can't be fetched from here. The link itself is fine, and the same video is open in most other countries.";
const BN_FETCH_FAILED = "Couldn't fetch this video's info. Check the link and try again.";
const BN_DL_FAILED =
  "Download failed — the site may have blocked it. Try again in a little while.";
const BN_TOO_LARGE = "That file is too large (over 1 GB) — pick a lower quality instead.";

// ---------------- shared shapes ----------------

const formatInput = z.object({
  qualityKey: z.string(),
  label: z.string(),
  selector: z.string(),
  height: z.number().nullable(),
  kind: z.string(),
  filesizeApprox: z.number().nullable().optional(),
  directUrl: z.string().default(""),
  filesizeExact: z.number().nullable().default(null),
  audioBitrate: z.number().nullable().default(null),
  // Whether the downloaded file contains an audio track. Defaults
  // to true for reporters that don't track it; the resolver sets
  // false for a video-only stream with nothing merged in.
  hasAudio: z.boolean().default(true),
});

const fetchDataShape = z.object({
  ok: z.boolean(),
  botBlocked: z.boolean(),
  loginRequired: z.boolean(),
  // Region lock (uploader blocked the server's country). Defaults
  // to false so background-agent saveInfo reports that predate the
  // flag still validate; the privileged resolver always sends it.
  regionBlocked: z.boolean().default(false),
  error: z.string(),
  // Machine-readable failure kind (YTDLP_NOT_FOUND, YTDLP_FAILED,
  // BOT_BLOCKED, LOGIN_REQUIRED, REGION_BLOCKED, FETCH_FAILED).
  // Optional so older reports and the scrape routes (which only
  // ever succeed) still validate; the resolver always sends it on
  // failure.
  errorCode: z.string().optional(),
  platform: z.string(),
  sourceId: z.string(),
  title: z.string(),
  uploader: z.string(),
  description: z.string().default(""),
  durationSec: z.number().nullable(),
  thumbnailUrl: z.string(),
  formats: z.array(formatInput),
});

type FetchData = z.infer<typeof fetchDataShape>;

const formatView = z.object({
  id: z.number(),
  qualityKey: z.string(),
  label: z.string(),
  height: z.number().nullable(),
  kind: z.string(),
  filesizeExact: z.number().nullable(),
  directUrl: z.string(),
  audioBitrate: z.number().nullable(),
  hasAudio: z.boolean(),
});

const downloadView = z.object({
  id: z.number(),
  formatDbId: z.number(),
  qualityKey: z.string(),
  label: z.string(),
  kind: z.string(),
  status: z.string(),
  progress: z.number(),
  fileName: z.string(),
  sizeBytes: z.number(),
  error: z.string(),
  downloadUrl: z.string(),
  expiresAt: z.number().nullable(),
});

const videoView = z.object({
  id: z.number(),
  url: z.string(),
  platform: z.string(),
  title: z.string(),
  uploader: z.string(),
  description: z.string(),
  durationSec: z.number().nullable(),
  thumbnailSrc: z.string(),
  status: z.string(),
  error: z.string(),
  formats: z.array(formatView),
  downloads: z.array(downloadView),
});

type VideoRow = typeof schema.videos.$inferSelect;
type DownloadRow = typeof schema.downloads.$inferSelect;
type FormatRow = typeof schema.formats.$inferSelect;

// Where a download job should aim, and with which selector
// convention (see startDownloadHandler's branches):
// - scrape conventions ("b" with a file URL, igdash:/hlsdl:/
//   mp3src:) already name their exact target — unchanged;
// - a SINGLE COMPLETE FILE with sound (Facebook's sd/hd files,
//   TikTok's clean streams, X's progressive variants, scrape
//   progressive MP4s) goes through the fast "filedl:" curl branch
//   on the FIRST attempt: the stored CDN file is downloaded
//   directly at full speed instead of yt-dlp re-extracting the
//   post page and crawling through its own downloader (~5x slower
//   on fbcdn from this host — the Facebook download bug). On a
//   RESTART (useDirectFile=false) the job goes back to the
//   classic page path, so an expired signed URL gets a fresh
//   extraction with fresh URLs instead of failing twice on the
//   same stale link;
// - everything else (merged pairs, MP3 encodes) takes the
//   classic yt-dlp route chain against the post URL.
function jobTargetFor(
  format: FormatRow,
  video: VideoRow,
  useDirectFile: boolean,
): { url: string; selector: string } {
  // A stored "filedl:" row (tikwm TikTok rows) means "fetch this
  // exact file with curl". The classic fallback (useDirectFile =
  // false) has no curl branch, so it falls back to yt-dlp's best
  // against the post URL instead of passing an invalid selector.
  if (format.selector === "filedl:" && !useDirectFile) {
    return { url: video.url, selector: "b" };
  }
  if (
    (format.selector === "b" ||
      format.selector.startsWith("igdash:") ||
      format.selector.startsWith("hlsdl:") ||
      format.selector.startsWith("mp3src:") ||
      format.selector.startsWith("bilidl:") ||
      format.selector === "bilimp3:") &&
    format.directUrl
  ) {
    return { url: format.directUrl, selector: format.selector };
  }
  if (
    useDirectFile &&
    format.kind === "video" &&
    format.hasAudio !== 0 &&
    /^https?:\/\//.test(format.directUrl) &&
    !format.directUrl.includes(".m3u8")
  ) {
    return { url: format.directUrl, selector: "filedl:" };
  }
  return { url: video.url, selector: format.selector };
}

// ---------------- helpers ----------------

function normalizeUrl(raw: string): string | null {
  const u = (raw ?? "").trim();
  if (!/^https?:\/\/\S+$/i.test(u) || u.length > 2000) return null;
  return u.replace(/#.*$/, "");
}

// ---------------- thumbnails ----------------
// A video's thumbnail is fetched server-side and stored as an owned
// blob. This used to be ONE fetch of the resolver's URL with an 8s
// cap and a swallow-all catch: when that single attempt failed
// (YouTube's WEBP variant 404ing, a CDN hiccup, an HTML-escaped
// query string), the video kept no thumbnail forever — the
// recurring "YouTube thumbnails aren't coming" bug. Now the fetch
// walks a candidate chain with retries, and getVideo re-runs it on
// read for any ready video still missing its blob, so a thumbnail
// lands every time instead of only when the first attempt happens
// to succeed.

// Candidate thumbnail URLs, most-preferred first: the resolver's
// own URL (HTML-unescaped — scrape routes hand back &amp;-escaped
// URLs that no CDN accepts), then, for YouTube, the canonical
// i.ytimg.com JPGs for the video id. Those are stable, unsigned
// and exist for every YouTube video (hqdefault always; maxres when
// the video has one — a 404 there just moves to the next rung).
function thumbnailCandidates(args: {
  thumbnailUrl: string;
  platform: string;
  sourceId: string;
  url: string;
}): string[] {
  const out: string[] = [];
  const push = (u: string) => {
    if (u && !out.includes(u)) out.push(u);
  };
  const raw = (args.thumbnailUrl ?? "").replace(/&amp;/g, "&").trim();
  push(raw);
  let ytId = raw.match(/i\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,})/)?.[1] ?? "";
  if (!ytId && /youtube/i.test(args.platform) && /^[\w-]{6,}$/.test(args.sourceId)) {
    ytId = args.sourceId;
  }
  if (!ytId) {
    ytId =
      args.url.match(
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/live\/|youtube\.com\/embed\/)([\w-]{6,})/,
      )?.[1] ?? "";
  }
  if (ytId) {
    push(`https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`);
    push(`https://i.ytimg.com/vi/${ytId}/sddefault.jpg`);
    push(`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`);
  }
  return out.slice(0, 5);
}

function looksLikeImage(buf: ArrayBuffer, contentType: string): boolean {
  if (buf.byteLength < 1024) return false;
  if (contentType.startsWith("image/")) return true;
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8) return true; // JPEG
  if (b[0] === 0x89 && b[1] === 0x50) return true; // PNG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true; // GIF
  // WEBP: "RIFF"...."WEBP"
  return (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57
  );
}

// Tries each candidate (the first one twice — most failures are
// transient) until one returns a real image, stores it as the
// video's thumbnail blob and records the key. Bounded by budgetMs
// so a slow CDN can never hold a lookup or a page read hostage.
async function ensureThumbnailStored(
  ctx: Ctx,
  videoDbId: number,
  args: { thumbnailUrl: string; platform: string; sourceId: string; url: string },
  budgetMs = 20_000,
): Promise<boolean> {
  const db = ctx.db();
  const deadline = Date.now() + budgetMs;
  const candidates = thumbnailCandidates(args);
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!candidate) continue;
    const maxAttempts = i === 0 ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (Date.now() > deadline) return false;
      try {
        const res = await fetch(candidate, {
          // The per-fetch timeout honours the caller's remaining
          // budget (capped at 6s): a single hanging CDN fetch must
          // never outlive the budget the caller set — the in-lookup
          // pass relies on this to keep its ~1s cap real.
          signal: AbortSignal.timeout(
            Math.max(400, Math.min(6000, deadline - Date.now())),
          ),
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
            Accept: "image/avif,image/webp,image/jpeg,image/png,image/*,*/*;q=0.8",
          },
        });
        if (!res.ok) break; // dead candidate — move to the next one
        const buf = await res.arrayBuffer();
        const contentType = res.headers.get("content-type") ?? "";
        if (!looksLikeImage(buf, contentType)) break;
        const thumbKey = `thumbnails/${videoDbId}.jpg`;
        await ctx.blobs.put(thumbKey, buf, {
          contentType: contentType.startsWith("image/")
            ? contentType
            : "image/jpeg",
        });
        await db
          .update(schema.videos)
          .set({ thumbnailBlobKey: thumbKey, updatedAt: new Date() })
          .where(eq(schema.videos.id, videoDbId));
        return true;
      } catch {
        // Network/timeout — retry this candidate if attempts remain.
      }
    }
  }
  return false;
}

// Read-heal for HLS playlist tier sizes (Pinterest's lower
// qualities above all). Pinterest declares NO "filesize" for any
// format: its top tier is a plain MP4 whose size the lookup probes
// inline, but every lower tier is a combined HLS variant playlist
// (V_HLSV4-*) whose ONLY exact size is the sum of its ~15 segments'
// Content-Lengths. A five-tier pin needs ~75 segment probes; fired
// all at once inside the lookup they collapse this host's egress
// proxy (every probe times out — verified live 2026-12-03 on pin
// 664281013778109217, whose fresh lookup stored sizes only for the
// MP4 tier), and even served gently they need ~13s, far beyond the
// lookup's 2.5s size budget. So the sizes are measured HERE, after
// the lookup, in the background: getVideo starts this heal whenever
// a ready video still has unsized playlist tiers, the privileged
// probePlaylistSizes call sums the segments through a bounded
// probe gate, and each measured size is patched into its format
// row — the client's incomplete-result polling then picks the
// sizes up within a poll cycle, exactly like a healed thumbnail.
// Sizes are sticky once stored (persistFetchResult carries them
// over), so a healed pin never needs measuring again. The start
// timestamp map is the anti-flood guard: polls arrive every ~1.5s
// while a heal needs ~13s, and stacked heals would recreate the
// very flood that caused the bug — a video's heal restarts at most
// once per 45s, and only while someone is actually viewing it.
const playlistSizeHealStartedAt = new Map<number, number>();

function startPlaylistSizeHeal(
  ctx: Ctx,
  videoDbId: number,
  items: { formatDbId: number; url: string }[],
): void {
  const now = Date.now();
  if (now - (playlistSizeHealStartedAt.get(videoDbId) ?? 0) < 45_000) return;
  playlistSizeHealStartedAt.set(videoDbId, now);
  void (async () => {
    try {
      const result = await ctx.executePrivileged(
        privileged.probePlaylistSizes,
        {
          items: items.map((i) => ({
            key: String(i.formatDbId),
            url: i.url,
          })),
        },
      );
      const db = ctx.db();
      let patched = false;
      for (const s of result.sizes) {
        if (s.bytes == null || s.bytes <= 0) continue;
        const formatDbId = Number(s.key);
        if (!Number.isInteger(formatDbId)) continue;
        // Only fill a still-empty size: a re-lookup may have
        // measured the row itself in the meantime, and a stored
        // size is never overwritten by a heal.
        await db
          .update(schema.formats)
          .set({ filesizeExact: s.bytes })
          .where(
            and(
              eq(schema.formats.id, formatDbId),
              eq(schema.formats.videoDbId, videoDbId),
              isNull(schema.formats.filesizeExact),
            ),
          );
        patched = true;
      }
      if (patched) ctx.invalidateQueries();
    } catch {
      // A failed heal changes nothing on screen (the rows keep
      // showing no size) and the next read after the cooldown
      // simply starts it again — worst case is the old behaviour.
    }
  })();
}

async function persistFetchResult(
  ctx: Ctx,
  videoDbId: number,
  data: FetchData,
): Promise<void> {
  const db = ctx.db();
  const videoRows = await db
    .select()
    .from(schema.videos)
    .where(eq(schema.videos.id, videoDbId))
    .limit(1);
  const videoRow = videoRows[0];
  const existingFormats = await db
    .select()
    .from(schema.formats)
    .where(eq(schema.formats.videoDbId, videoDbId));
  if (!data.ok) {
    if (existingFormats.length > 0) {
      // A failed re-check must not hide options we already have.
      await db
        .update(schema.videos)
        .set({ status: "ready", error: "", updatedAt: new Date() })
        .where(eq(schema.videos.id, videoDbId));
    } else {
      const status = data.regionBlocked
        ? "region"
        : data.loginRequired
          ? "login"
          : data.botBlocked
            ? "blocked"
            : "failed";
      const error = data.regionBlocked
        ? BN_REGION
        : data.loginRequired
          ? /instagram\.com/i.test(videoRow?.url ?? "")
            ? BN_LOGIN_IG
            : BN_LOGIN
          : data.botBlocked
            ? BN_BOT_BLOCKED
            : BN_FETCH_FAILED;
      await db
        .update(schema.videos)
        .set({ status, error, updatedAt: new Date() })
        .where(eq(schema.videos.id, videoDbId));
    }
    ctx.invalidateQueries();
    return;
  }
  // Caption integrity guard: a description that links ONLY to
  // other videos (and never to this one) almost certainly belongs
  // to a different video — a resolver route mismatched it. A wrong
  // caption is worse than none, so drop it in that case.
  let description = data.description ?? "";
  if (description && data.sourceId) {
    const linkedIds = [
      ...description.matchAll(/[?&]v=([A-Za-z0-9_-]{6,})/g),
      ...description.matchAll(/youtu\.be\/([A-Za-z0-9_-]{6,})/g),
    ].map((m) => m[1] ?? "");
    if (linkedIds.length > 0 && !linkedIds.includes(data.sourceId)) {
      description = "";
    }
  }
  // Store the video + its quality options FIRST, marked ready —
  // the quality list is the product and must never wait on the
  // thumbnail. The thumbnail fetch starts afterwards but is only
  // waited on for a 400ms window (it finishes in the background,
  // healed on read) and pops into the card when it lands.
  const previousThumbKey = videoRow?.thumbnailBlobKey ?? null;
  await db
    .update(schema.videos)
    .set({
      platform: data.platform,
      sourceId: data.sourceId,
      title: data.title || "Video",
      uploader: data.uploader,
      description,
      durationSec: data.durationSec,
      thumbnailUrl: data.thumbnailUrl || videoRow?.thumbnailUrl || "",
      thumbnailBlobKey: previousThumbKey,
      status: "ready",
      error: "",
      updatedAt: new Date(),
    })
    .where(eq(schema.videos.id, videoDbId));
  // Exact sizes are sticky: a tier's real byte size for THIS video
  // never changes between lookups, so when a re-persist (a re-check
  // after the cache window, a background-agent saveInfo) arrives
  // with a null size for a tier whose size was already extracted
  // and stored, the stored size is carried over — a later, unlucky
  // probe round must never erase sizes the site already had (that
  // is exactly how an X video whose fresh lookup carried sizes
  // ended up with every filesizeExact null after a later sync).
  // A freshly measured size always wins over the carried one.
  const previousSizes = new Map<string, number>();
  for (const f of existingFormats) {
    if (f.filesizeExact != null) {
      previousSizes.set(`${f.kind}:${f.qualityKey}`, f.filesizeExact);
    }
  }
  await db.delete(schema.formats).where(eq(schema.formats.videoDbId, videoDbId));
  for (const f of data.formats) {
    await db.insert(schema.formats).values({
      videoDbId,
      qualityKey: f.qualityKey,
      label: f.label,
      selector: f.selector,
      height: f.height,
      kind: f.kind,
      filesizeApprox: f.filesizeApprox ?? null,
      directUrl: f.directUrl,
      filesizeExact:
        f.filesizeExact ??
        previousSizes.get(`${f.kind}:${f.qualityKey}`) ??
        null,
      audioBitrate: f.audioBitrate,
      hasAudio: f.hasAudio ? 1 : 0,
    });
  }
  // Thumbnail: fetched AFTER the row is marked ready so the quality
  // list never waits on a CDN — but fetched thoroughly (candidate
  // chain + retries, see ensureThumbnailStored), and getVideo heals
  // any remaining miss on read. Skipped only when the stored blob
  // already matches this lookup's thumbnail URL.
  const storedThumbUrl = videoRow?.thumbnailUrl ?? "";
  const thumbStale =
    !previousThumbKey ||
    (data.thumbnailUrl !== "" && data.thumbnailUrl !== storedThumbUrl);
  if (thumbStale) {
    // The thumbnail NEVER holds the lookup hostage (owner's speed
    // rule: the options must land within 5–6 seconds of the tap,
    // and the lookup action only returns after persist finishes —
    // every awaited second here is a second added to the
    // tap-to-options wait; some thumbnail CDNs take ~3s to answer
    // from this host). The fetch runs with a full 8s budget so a
    // slow CDN CAN complete, but persist only waits a 400ms
    // window for it: land inside the window and the first view
    // already has the cover; otherwise the fetch keeps running in
    // the background (it writes the blob + row itself) and
    // getVideo's read-heal + the client's incomplete-polling pick
    // it up a moment later. If a runtime ever reaps the background
    // fetch, the read-heal simply retries — worst case is the old
    // behaviour, never a blocked options list.
    const thumbFetch = ensureThumbnailStored(
      ctx,
      videoDbId,
      {
        thumbnailUrl: data.thumbnailUrl || storedThumbUrl,
        platform: data.platform,
        sourceId: data.sourceId,
        url: videoRow?.url ?? "",
      },
      8000,
    ).catch(() => false);
    await Promise.race([
      thumbFetch,
      new Promise<boolean>((res) => setTimeout(() => res(false), 400)),
    ]);
  }
  ctx.invalidateQueries();
}

async function downloadViewOf(
  ctx: Ctx,
  row: DownloadRow,
): Promise<z.infer<typeof downloadView>> {
  return {
    id: row.id,
    formatDbId: row.formatDbId,
    qualityKey: row.qualityKey,
    label: row.label,
    kind: row.kind,
    status: row.status,
    progress: row.progress,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    error: row.error,
    downloadUrl:
      row.status === "done" && row.blobKey
        ? await ctx.blobs.getUrl(row.blobKey)
        : "",
    expiresAt: row.expiresAt ? row.expiresAt.getTime() : null,
  };
}

async function videoViewOf(
  ctx: Ctx,
  video: VideoRow,
): Promise<z.infer<typeof videoView>> {
  const db = ctx.db();
  const formatRows = await db
    .select()
    .from(schema.formats)
    .where(eq(schema.formats.videoDbId, video.id));
  const dlRows = await db
    .select()
    .from(schema.downloads)
    .where(eq(schema.downloads.videoDbId, video.id))
    .orderBy(desc(schema.downloads.id));
  const downloads: z.infer<typeof downloadView>[] = [];
  for (const row of dlRows) downloads.push(await downloadViewOf(ctx, row));
  const sortedFormats = [...formatRows].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "video" ? -1 : 1;
    return (b.height ?? 0) - (a.height ?? 0);
  });
  return {
    id: video.id,
    url: video.url,
    platform: video.platform,
    title: video.title,
    uploader: video.uploader,
    description: video.description,
    durationSec: video.durationSec,
    // Staged result: while the lookup is still fetching, no
    // thumbnail blob exists yet — fall back to the raw thumbnail
    // URL so the visitor sees the cover as soon as the first
    // route wins. Ready videos always have the persisted blob, so
    // their thumbnail is unchanged.
    thumbnailSrc: video.thumbnailBlobKey
      ? await ctx.blobs.getUrl(video.thumbnailBlobKey)
      : (video.thumbnailUrl ?? ""),
    status: video.status,
    error: video.error,
    formats: sortedFormats.map((f) => ({
      id: f.id,
      qualityKey: f.qualityKey,
      label: f.label,
      height: f.height,
      kind: f.kind,
      filesizeExact: f.filesizeExact,
      audioBitrate: f.audioBitrate,
      hasAudio: f.hasAudio !== 0,
      // LOCAL-WAY downloads (owner's rule): a row whose download is
      // ONE complete file with sound exposes its CDN URL to the
      // browser, so the tap can fetch the file from the VISITOR's
      // own IP — the platform sees one person downloading, not our
      // server, so mass traffic can't get the server's IP blocked
      // for these. The client fetches the bytes itself and saves
      // them as a download (never navigates to the URL — the old
      // browser lane that opened the file as playback is NOT
      // coming back), and if the browser fetch fails for any
      // reason (the CDN refuses cross-origin reads, the link
      // expired) the same tap falls back to the server job
      // automatically — one tap, no second-step button.
      // Rows that must NEVER go direct keep "": merged pairs
      // (video+audio fetched apart — directUrl is empty for them
      // by construction), igdash:/hlsdl: rows (the URL is only the
      // video part or a playlist — downloading it raw would give
      // a silent file or a playlist, not the video), mp3src:/audio
      // rows (the MP3 still has to be encoded), HLS URLs (a
      // playlist is not a file), and No-Sound rows.
      directUrl:
        f.kind === "video" &&
        f.hasAudio !== 0 &&
        /^https?:\/\//.test(f.directUrl) &&
        !f.directUrl.includes(".m3u8") &&
        !/^(igdash:|hlsdl:|mp3src:|bilidl:|bilimp3:)/.test(f.selector)
          ? f.directUrl
          : "",
    })),
    downloads,
  };
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function mapDownloadError(raw: string): string {
  if (/too large/i.test(raw)) return BN_TOO_LARGE;
  if (/not a bot|sign in to confirm/i.test(raw)) return BN_BOT_BLOCKED;
  if (/login|cookies|private/i.test(raw)) return BN_LOGIN;
  return BN_DL_FAILED;
}

function contentTypeFor(fileName: string, kind: string): string {
  if (/\.mp3$/i.test(fileName)) return "audio/mpeg";
  if (/\.m4a$/i.test(fileName)) return "audio/mp4";
  if (/\.webm$/i.test(fileName)) return "video/webm";
  if (/\.mkv$/i.test(fileName)) return "video/x-matroska";
  return kind === "audio" ? "audio/mpeg" : "video/mp4";
}

function extFor(fileName: string, kind: string): string {
  const m = /\.([A-Za-z0-9]{2,4})$/.exec(fileName);
  return m ? m[1]!.toLowerCase() : kind === "audio" ? "mp3" : "mp4";
}

// ---------------- actions ----------------

const lookupResponse = z.object({
  ok: z.boolean(),
  videoDbId: z.number(),
  error: z.string(),
  // Machine-readable failure kind (see fetchDataShape.errorCode).
  // "" on success; the UI keeps showing `error` only.
  errorCode: z.string().default(""),
});

const okResponse = z.object({ ok: z.literal(true) });

// ---------------- site settings + admin ----------------

const adSlotView = z.object({ enabled: z.boolean(), code: z.string() });

const settingsView = z.object({
  siteTitle: z.string(),
  siteDescription: z.string(),
  homepageHeadline: z.string(),
  appButtonText: z.string(),
  apkUrl: z.string(),
  playStoreUrl: z.string(),
  donateUrl: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  seoKeywords: z.string(),
  adTop: adSlotView,
  adMiddle: adSlotView,
  adBottom: adSlotView,
  adDownload: adSlotView,
  adminConfigured: z.boolean(),
  adminPath: z.string(),
});

type SettingsRow = typeof schema.settings.$inferSelect;

const DEFAULT_HEADLINE = "Download Facebook, Instagram & TikTok Videos Online";
const DEFAULT_DESCRIPTION =
  "Paste any social video link and save it in seconds — up to 4K, TikTok without the watermark, or just the MP3. No account, no software, no fees.";
const DEFAULT_SEO_TITLE =
  "Free Online Video Downloader — Facebook, YouTube, TikTok & Instagram Videos in HD and 4K";
const DEFAULT_SEO_DESCRIPTION =
  "Free online video downloader: download Facebook, YouTube, TikTok, Instagram, X and 1,000+ site videos in HD and 4K, or save just the sound as MP3. TikTok without the watermark. No account, no software, no fees.";
const DEFAULT_SEO_KEYWORDS =
  "free online video downloader, facebook video downloader, youtube video downloader, tiktok video downloader no watermark, instagram video downloader, instagram reels downloader, twitter video downloader, x video downloader, video to mp3 converter, download facebook videos online free, download youtube videos online free, 4k video downloader";

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function adminToken(passwordHash: string): Promise<string> {
  return sha256Hex(`vd-session:${passwordHash}`);
}

async function ensureSettings(ctx: Ctx): Promise<SettingsRow> {
  const db = ctx.db();
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1))
    .limit(1);
  const existing = rows[0];
  if (existing) return existing;
  await db.insert(schema.settings).values({
    id: 1,
    siteTitle: "Video Downloader",
    siteDescription: DEFAULT_DESCRIPTION,
    homepageHeadline: DEFAULT_HEADLINE,
    appButtonText: "Download the App",
    apkUrl: "VideoDownloader-1.1.0-release.apk",
    playStoreUrl: "",
    seoTitle: DEFAULT_SEO_TITLE,
    seoDescription: DEFAULT_SEO_DESCRIPTION,
    seoKeywords: DEFAULT_SEO_KEYWORDS,
  });
  const created = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1))
    .limit(1);
  const row = created[0];
  if (!row) throw new Error("Settings unavailable.");
  return row;
}

function settingsViewOf(row: SettingsRow): z.infer<typeof settingsView> {
  return {
    siteTitle: row.siteTitle,
    siteDescription: row.siteDescription,
    homepageHeadline: row.homepageHeadline,
    appButtonText: row.appButtonText,
    apkUrl: row.apkUrl,
    playStoreUrl: row.playStoreUrl,
    donateUrl: row.donateUrl,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    seoKeywords: row.seoKeywords,
    adTop: { enabled: row.adTopEnabled === 1, code: row.adTopCode },
    adMiddle: { enabled: row.adMiddleEnabled === 1, code: row.adMiddleCode },
    adBottom: { enabled: row.adBottomEnabled === 1, code: row.adBottomCode },
    adDownload: { enabled: row.adDownloadEnabled === 1, code: row.adDownloadCode },
    adminConfigured: row.adminPasswordHash.length > 0,
    adminPath: row.adminPath || "admin",
  };
}

// The admin page's URL name: 2–40 chars, starts with a letter or
// number, then letters/numbers/dashes. "blog" is reserved — that
// address belongs to the Blog page. Returns the cleaned name, or
// null when the input can't be used as a URL path name.
function cleanAdminPath(raw: string): string | null {
  const name = raw.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(name)) return null;
  if (name === "blog") return null;
  return name;
}

export const Actions = {
  lookupVideo: {
    description:
      "Looks up any social-media video link (YouTube, TikTok, Facebook, Instagram, X, …) and stores its quality options.",
    request: z.object({ url: z.string().trim().min(1).max(2000) }),
    response: lookupResponse,
    privileged: [privileged.fetchInfo],
    handler: async (ctx: Ctx, args: any): Promise<z.infer<typeof lookupResponse>> => {
      const url = normalizeUrl(args.url);
      if (!url) return { ok: false, videoDbId: 0, error: BN_BAD_LINK, errorCode: "BAD_LINK" };
      const db = ctx.db();
      const existing = await db
        .select()
        .from(schema.videos)
        .where(eq(schema.videos.url, url))
        .limit(1);
      let videoDbId: number;
      const found = existing[0];
      if (
        found &&
        found.status === "ready" &&
        Date.now() - found.updatedAt.getTime() < 10 * 60 * 1000
      ) {
        // Brief cache: the same link looked up again within 10
        // minutes returns instantly — no re-fetch, no waiting.
        return { ok: true, videoDbId: found.id, error: "", errorCode: "" };
      }
      if (found) {
        videoDbId = found.id;
        await db
          .update(schema.videos)
          .set({ status: "fetching", error: "", updatedAt: new Date() })
          .where(eq(schema.videos.id, videoDbId));
      } else {
        const inserted = await db
          .insert(schema.videos)
          .values({ url, status: "fetching" })
          .returning({ id: schema.videos.id });
        const row = inserted[0];
        if (!row) throw new Error(BN_FETCH_FAILED);
        videoDbId = row.id;
      }
      ctx.invalidateQueries();
      const isInstagram = /instagram\.com/i.test(url);
      // Staged result (speed): the moment a route wins, the
      // resolver reports the title + thumbnail — persist them
      // immediately (the row stays "fetching") so the visitor
      // sees the video's cover while the quality list is still
      // being measured. Fire-and-forget: a partial-report failure
      // must never break the lookup.
      const onFirstWin: FetchInfoOpts["onFirstWin"] = (partial) => {
        void (async () => {
          try {
            await db
              .update(schema.videos)
              .set({
                title: partial.title,
                thumbnailUrl: partial.thumbnailUrl,
                durationSec: partial.durationSec,
                platform: partial.platform,
                sourceId: partial.sourceId,
                updatedAt: new Date(),
              })
              .where(eq(schema.videos.id, videoDbId));
            ctx.invalidateQueries();
          } catch {
            // Partial persist is best-effort only.
          }
        })();
      };
      try {
        const result = await ctx.executePrivileged(privileged.fetchInfo, { url, onFirstWin });
        await persistFetchResult(ctx, videoDbId, result);
        // errorCode rides along for diagnosis (the client keeps
        // showing `error` only). The cast covers scrape-route
        // results, whose type predates the field — they report ""
        // on success and the resolver's code on failure.
        const errorCode =
          (result as { errorCode?: string }).errorCode ?? "";
        return {
          ok: result.ok,
          videoDbId,
          errorCode,
          error: result.ok
            ? ""
            : result.regionBlocked
              ? BN_REGION
              : result.loginRequired
                ? isInstagram
                  ? BN_LOGIN_IG
                  : BN_LOGIN
                : result.botBlocked
                  ? BN_BOT_BLOCKED
                  : BN_FETCH_FAILED,
        };
      } catch {
        // Standalone build: there is no background agent — the
        // resolver already runs in-process here, so a throw from it
        // is retried once directly instead of via saveInfo.
        try {
          const result = await fetchInfoHandler(url, { onFirstWin });
          await persistFetchResult(ctx, videoDbId, result);
          const errorCode =
            (result as { errorCode?: string }).errorCode ?? "";
          return {
            ok: result.ok,
            videoDbId,
            errorCode,
            error: result.ok
              ? ""
              : result.regionBlocked
                ? BN_REGION
                : result.loginRequired
                  ? isInstagram
                    ? BN_LOGIN_IG
                    : BN_LOGIN
                  : result.botBlocked
                    ? BN_BOT_BLOCKED
                    : BN_FETCH_FAILED,
          };
        } catch (err) {
          // Both attempts threw: log the underlying error with the
          // resolved binary — the resolver's own failure log above
          // only fires when it returns a failure, not when it
          // throws.
          console.error(
            "[lookup] FAILED (exception) " +
              JSON.stringify({
                url,
                ytdlp: YTDLP,
                error: err instanceof Error ? err.message : String(err),
              }),
          );
          await db
            .update(schema.videos)
            .set({ status: "failed", error: BN_FETCH_FAILED, updatedAt: new Date() })
            .where(eq(schema.videos.id, videoDbId));
          return { ok: false, videoDbId, error: BN_FETCH_FAILED, errorCode: "FETCH_FAILED" };
        }
      }
    },
  },

  saveInfo: {
    description:
      "Stores the video lookup result reported by the background agent.",
    request: fetchDataShape.extend({ videoDbId: z.number().int().positive() }),
    response: okResponse,
    handler: async (ctx: Ctx, args: any): Promise<z.infer<typeof okResponse>> => {
      await persistFetchResult(ctx, args.videoDbId, args);
      return { ok: true as const };
    },
  },

  getVideo: {
    description:
      "Returns the one looked-up video the caller asked for, with its quality options and download states. No id means no video — the page never shows a leftover lookup.",
    request: z.object({
      videoDbId: z.number().int().positive().optional(),
    }),
    response: z.object({
      found: z.boolean(),
      video: videoView.nullable(),
    }),
    privileged: [privileged.probePlaylistSizes],
    handler: async (ctx: Ctx, args: any) => {
      // Without an explicit id there is nothing to show: never fall back
      // to the latest stored lookup, or a previous visitor's video would
      // appear on the page as if it were a default.
      if (!args.videoDbId) return { found: false, video: null };
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.videos)
        .where(eq(schema.videos.id, args.videoDbId))
        .limit(1);
      let video = rows[0];
      if (!video) return { found: false, video: null };
      // Self-heal: a ready video whose thumbnail fetch missed at
      // lookup time (transient CDN failure) gets another attempt
      // right here, on read — the client polls this action while a
      // result is incomplete, so the cover pops in within a poll
      // cycle instead of staying blank until a re-lookup. Only
      // attempted while a thumbnail source exists.
      //
      // The heal must NOT hold the view hostage: some thumbnail
      // CDNs (TikTok's, measured) take ~3s to answer from this
      // host, and this read is what renders the quality list — the
      // owner's 5–6s options rule forbids adding that wait here.
      // So the heal (full 8s budget, so a slow CDN fetch CAN
      // complete) is raced against a short 800ms window: if it
      // lands inside the window the view includes it; otherwise
      // the view returns now and the heal keeps running in the
      // background (it writes the blob + row itself), and the
      // client's next poll — 1.5s later, while the result is
      // incomplete — picks the finished thumbnail up. If a runtime
      // ever reaps the background heal, the next poll simply
      // starts it again: worst case is the old behaviour, never a
      // blocked options list.
      if (
        video.status === "ready" &&
        !video.thumbnailBlobKey &&
        (video.thumbnailUrl !== "" || video.sourceId !== "")
      ) {
        const heal = ensureThumbnailStored(
          ctx,
          video.id,
          {
            thumbnailUrl: video.thumbnailUrl,
            platform: video.platform,
            sourceId: video.sourceId,
            url: video.url,
          },
          8000,
        ).catch(() => false);
        const healed = await Promise.race([
          heal,
          new Promise<boolean>((res) =>
            setTimeout(() => res(false), 800),
          ),
        ]);
        if (healed) {
          const fresh = await db
            .select()
            .from(schema.videos)
            .where(eq(schema.videos.id, video.id))
            .limit(1);
          if (fresh[0]) video = fresh[0];
        }
      }
      // Size heal, same pattern as the thumbnail heal above: a
      // ready video whose HLS playlist tiers (Pinterest's lower
      // qualities) still have no exact size gets them measured in
      // the BACKGROUND — this read never waits on it. The heal
      // patches the format rows itself and the client's polling
      // (a Pinterest result with unsized video rows counts as
      // incomplete) picks the sizes up a few seconds later. The
      // stored directUrl of a combined HLS tier IS its playlist
      // URL (videoViewOf never exposes it to the client — a
      // playlist is not a downloadable file), which is exactly
      // what the measuring call needs.
      if (video.status === "ready") {
        const formatRows = await db
          .select()
          .from(schema.formats)
          .where(eq(schema.formats.videoDbId, video.id));
        const unsizedPlaylists = formatRows.filter(
          (f) =>
            f.kind === "video" &&
            f.filesizeExact == null &&
            f.directUrl.includes(".m3u8"),
        );
        if (unsizedPlaylists.length > 0) {
          startPlaylistSizeHeal(
            ctx,
            video.id,
            unsizedPlaylists.map((f) => ({
              formatDbId: f.id,
              url: f.directUrl,
            })),
          );
        }
      }
      return { found: true, video: await videoViewOf(ctx, video) };
    },
  },

  startDownload: {
    description: "Starts downloading the video in one chosen quality.",
    request: z.object({
      videoDbId: z.number().int().positive(),
      formatDbId: z.number().int().positive(),
    }),
    response: z.object({ downloadId: z.number() }),
    privileged: [privileged.startDownload],
    handler: async (ctx: Ctx, args: any) => {
      const downloadId = await ensureDownload(ctx, args.videoDbId, args.formatDbId);
      return { downloadId };
    },
  },

  syncDownloads: {
    description:
      "Polls the host download jobs for one video and stores finished files into blob storage.",
    request: z.object({ videoDbId: z.number().int().positive() }),
    response: z.object({ updated: z.number() }),
    privileged: [
      privileged.downloadStatus,
      privileged.readDownloadChunk,
      privileged.cleanupDownload,
      privileged.startDownload,
    ],
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.downloads)
        .where(
          and(
            eq(schema.downloads.videoDbId, args.videoDbId),
            inArray(schema.downloads.status, ["downloading", "storing"]),
          ),
        );
      // Silent auto-retry: a failed job is restarted through the
      // whole route chain up to 2 more times before the user ever
      // sees a failure state.
      const restartJob = async (row: DownloadRow): Promise<boolean> => {
        if (row.retryCount >= 2) return false;
        const vids = await db
          .select()
          .from(schema.videos)
          .where(eq(schema.videos.id, row.videoDbId))
          .limit(1);
        const fmts = await db
          .select()
          .from(schema.formats)
          .where(eq(schema.formats.id, row.formatDbId))
          .limit(1);
        const v = vids[0];
        const f = fmts[0];
        if (!v || !f) return false;
        // A restart means the previous strategy already failed —
        // never re-aim at the stored direct file (its signed URL
        // may be exactly what died); the classic page path
        // re-extracts fresh URLs. See jobTargetFor.
        const target = jobTargetFor(f, v, false);
        try {
          const r = await ctx.executePrivileged(privileged.startDownload, {
            jobKey: `job-${row.id}`,
            url: target.url,
            formatSelector: target.selector,
            title: v.title,
            qualityLabel: f.label,
            kind: f.kind,
            audioBitrate: f.audioBitrate,
            expectedBytes: f.filesizeExact ?? null,
          });
          if (!r.started) return false;
        } catch {
          return false;
        }
        await db
          .update(schema.downloads)
          .set({
            status: "downloading",
            progress: 0,
            sizeBytes: 0,
            error: "",
            retryCount: row.retryCount + 1,
            updatedAt: new Date(),
          })
          .where(eq(schema.downloads.id, row.id));
        return true;
      };
      let updated = 0;
      for (const row of rows) {
        const jobKey = `job-${row.id}`;
        let st: {
          state: string;
          progress: number;
          fileName: string;
          sizeBytes: number;
          error: string;
          bytesOnDisk: number;
        };
        try {
          st = await ctx.executePrivileged(privileged.downloadStatus, { jobKey });
        } catch {
          continue;
        }
        if (st.state === "running") {
          // Movement watchdog — the skew-proof stall check. While
          // a download is in flight, the row's sizeBytes doubles as
          // the last on-disk byte count the status handler reported
          // (the done branch below overwrites it with the final
          // size the moment the file lands, so the two uses never
          // collide). Any change in progress OR on-disk bytes
          // refreshes the row and its updatedAt; every timestamp in
          // this comparison is this worker's own clock, so it stays
          // consistent in a way the host's file mtimes — read
          // against a differently-skewed clock — never were (that
          // mismatch is what restarted healthy jobs at 0% and left
          // dead ones "running" at 92–97% forever). A job that
          // produces NOTHING for 5 straight minutes — worker
          // killed, connection stalled mid-stream, process wedged —
          // is restarted through the route chain here (or marked
          // failed once its retries are spent) instead of polling
          // as running at a frozen % indefinitely. A slow but
          // moving download refreshes its clock on every poll and
          // is never touched.
          const moved = st.bytesOnDisk !== row.sizeBytes;
          if (st.progress !== row.progress || moved) {
            await db
              .update(schema.downloads)
              .set({
                progress: st.progress,
                sizeBytes: st.bytesOnDisk,
                updatedAt: new Date(),
              })
              .where(eq(schema.downloads.id, row.id));
            updated += 1;
          } else if (Date.now() - row.updatedAt.getTime() > 5 * 60 * 1000) {
            if (!(await restartJob(row))) {
              await db
                .update(schema.downloads)
                .set({
                  status: "failed",
                  error: BN_DL_FAILED,
                  updatedAt: new Date(),
                })
                .where(eq(schema.downloads.id, row.id));
            }
            updated += 1;
          }
        } else if (st.state === "done") {
          await db
            .update(schema.downloads)
            .set({
              status: "storing",
              progress: 100,
              fileName: st.fileName,
              sizeBytes: st.sizeBytes,
              updatedAt: new Date(),
            })
            .where(eq(schema.downloads.id, row.id));
          const parts: Uint8Array[] = [];
          let offset = 0;
          let failed = false;
          let blobKey = "";
          try {
            for (;;) {
              const chunk = await ctx.executePrivileged(
                privileged.readDownloadChunk,
                { jobKey, fileName: st.fileName, offset, length: 4 * 1024 * 1024 },
              );
              if (chunk.bytesRead > 0) {
                parts.push(base64ToBytes(chunk.dataBase64));
                offset += chunk.bytesRead;
              }
              if (chunk.eof || chunk.bytesRead === 0) break;
            }
            const total = parts.reduce((n, p) => n + p.length, 0);
            // A short or over-long assembly means a chunk was lost
            // or duplicated in transit — never store a truncated
            // file as if it were the finished download.
            if (st.sizeBytes > 0 && total !== st.sizeBytes) {
              throw new Error("stored size mismatch");
            }
            const merged = new Uint8Array(total);
            let pos = 0;
            for (const p of parts) {
              merged.set(p, pos);
              pos += p.length;
            }
            blobKey = `downloads/${row.videoDbId}/${row.id}.${extFor(st.fileName, row.kind)}`;
            await ctx.blobs.put(blobKey, merged, {
              contentType: contentTypeFor(st.fileName, row.kind),
            });
          } catch {
            failed = true;
          }
          if (!failed) {
            await db
              .update(schema.downloads)
              .set({
                status: "done",
                blobKey,
                // Temporary storage: auto-delete 1 hour after ready
                // (or 10 minutes after the first Save tap).
                expiresAt: new Date(Date.now() + 60 * 60 * 1000),
                downloadedAt: null,
                updatedAt: new Date(),
              })
              .where(eq(schema.downloads.id, row.id));
            try {
              await ctx.executePrivileged(privileged.cleanupDownload, { jobKey });
            } catch {
              // Temp cleanup is best-effort; the file is already stored.
            }
          } else if (row.retryCount < 2) {
            // The file is COMPLETE on the host — only moving it
            // into storage failed (one bad chunk call, a transient
            // blob-store error; this is exactly how big finished
            // files used to end up marked "failed" at 100%). Don't
            // fail the download: hand the row back to "downloading"
            // so the next poll re-runs the transfer from the host
            // file, spending one of the row's retry attempts. The
            // host job is NOT restarted — no re-download needed.
            await db
              .update(schema.downloads)
              .set({
                status: "downloading",
                progress: 100,
                error: "",
                retryCount: row.retryCount + 1,
                updatedAt: new Date(),
              })
              .where(eq(schema.downloads.id, row.id));
          } else {
            await db
              .update(schema.downloads)
              .set({ status: "failed", error: BN_DL_FAILED, updatedAt: new Date() })
              .where(eq(schema.downloads.id, row.id));
          }
          updated += 1;
        } else if (st.state === "failed") {
          if (!(await restartJob(row))) {
            await db
              .update(schema.downloads)
              .set({
                status: "failed",
                error: mapDownloadError(st.error),
                updatedAt: new Date(),
              })
              .where(eq(schema.downloads.id, row.id));
          }
          updated += 1;
        } else if (st.state === "missing") {
          const ageMs = Date.now() - row.updatedAt.getTime();
          if (ageMs > 10 * 60 * 1000) {
            if (!(await restartJob(row))) {
              await db
                .update(schema.downloads)
                .set({ status: "failed", error: BN_DL_FAILED, updatedAt: new Date() })
                .where(eq(schema.downloads.id, row.id));
            }
            updated += 1;
          }
        }
      }
      if (updated > 0) ctx.invalidateQueries();
      return { updated };
    },
  },

  deleteDownload: {
    description: "Deletes one downloaded file and its record.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    privileged: [privileged.cleanupDownload],
    handler: async (ctx: Ctx, args: any): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.downloads)
        .where(eq(schema.downloads.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row) {
        if (row.blobKey) {
          try {
            await ctx.blobs.delete(row.blobKey);
          } catch {
            // Blob already gone; still remove the record.
          }
        }
        try {
          await ctx.executePrivileged(privileged.cleanupDownload, {
            jobKey: `job-${row.id}`,
          });
        } catch {
          // Host temp dir may already be cleaned.
        }
        await db.delete(schema.downloads).where(eq(schema.downloads.id, row.id));
        ctx.invalidateQueries();
      }
      return { ok: true as const };
    },
  },

  deleteVideo: {
    description: "Deletes one looked-up video, its quality options and its downloads.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    privileged: [privileged.cleanupDownload],
    handler: async (ctx: Ctx, args: any): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db();
      const dlRows = await db
        .select()
        .from(schema.downloads)
        .where(eq(schema.downloads.videoDbId, args.id));
      for (const row of dlRows) {
        if (row.blobKey) {
          try {
            await ctx.blobs.delete(row.blobKey);
          } catch {
            // Blob already gone.
          }
        }
        try {
          await ctx.executePrivileged(privileged.cleanupDownload, {
            jobKey: `job-${row.id}`,
          });
        } catch {
          // Host temp dir may already be cleaned.
        }
      }
      const vids = await db
        .select()
        .from(schema.videos)
        .where(eq(schema.videos.id, args.id))
        .limit(1);
      const vid = vids[0];
      if (vid?.thumbnailBlobKey) {
        try {
          await ctx.blobs.delete(vid.thumbnailBlobKey);
        } catch {
          // Thumbnail already gone.
        }
      }
      await db.delete(schema.downloads).where(eq(schema.downloads.videoDbId, args.id));
      await db.delete(schema.formats).where(eq(schema.formats.videoDbId, args.id));
      await db.delete(schema.videos).where(eq(schema.videos.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  },

  markDownloaded: {
    description:
      "Marks a finished file as saved by the user; its auto-delete moves to 10 minutes from now.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler: async (ctx: Ctx, args: any): Promise<z.infer<typeof okResponse>> => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.downloads)
        .where(eq(schema.downloads.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row && row.status === "done" && !row.downloadedAt) {
        const now = Date.now();
        const tenMin = new Date(now + 10 * 60 * 1000);
        const current = row.expiresAt?.getTime() ?? now + 60 * 60 * 1000;
        await db
          .update(schema.downloads)
          .set({
            downloadedAt: new Date(now),
            expiresAt: new Date(Math.min(current, tenMin.getTime())),
            updatedAt: new Date(),
          })
          .where(eq(schema.downloads.id, row.id));
        ctx.invalidateQueries();
      }
      return { ok: true as const };
    },
  },

  cleanupExpiredDownloads: {
    description:
      "Deletes stored files whose temporary-storage expiry has passed (10 minutes after saving, max 1 hour after ready). Runs on a schedule and when the page opens.",
    request: z.object({}),
    response: z.object({ deleted: z.number() }),
    handler: async (ctx: Ctx, _args: any) => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.downloads)
        .where(eq(schema.downloads.status, "done"));
      const now = Date.now();
      let deleted = 0;
      for (const row of rows) {
        // Rows stored before the expiry policy existed fall back to
        // createdAt + 1 hour.
        const expiry =
          row.expiresAt?.getTime() ?? row.createdAt.getTime() + 60 * 60 * 1000;
        if (expiry > now) continue;
        if (row.blobKey) {
          try {
            await ctx.blobs.delete(row.blobKey);
          } catch {
            // Blob already gone; still expire the record.
          }
        }
        await db
          .update(schema.downloads)
          .set({
            status: "expired",
            blobKey: null,
            expiresAt: new Date(expiry),
            updatedAt: new Date(),
          })
          .where(eq(schema.downloads.id, row.id));
        deleted += 1;
      }
      if (deleted > 0) ctx.invalidateQueries();
      return { deleted };
    },
  },

  getSettings: {
    description:
      "Returns the public site settings (title, description, headline, app links, ad slots) and whether an admin password has been set.",
    request: z.object({}),
    response: settingsView,
    handler: async (ctx: Ctx, _args: any): Promise<z.infer<typeof settingsView>> => {
      const row = await ensureSettings(ctx);
      return settingsViewOf(row);
    },
  },

  setupAdminPassword: {
    description:
      "Sets the admin password the first time the Admin page is opened (only works while no password exists yet). Returns a session token.",
    request: z.object({
      password: z.string().min(6).max(200),
    }),
    response: z.object({ ok: z.boolean(), token: z.string(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const row = await ensureSettings(ctx);
      if (row.adminPasswordHash) {
        return { ok: false, token: "", error: "An admin password is already set. Log in instead." };
      }
      const hash = await sha256Hex(`vd-admin:${args.password}`);
      await db
        .update(schema.settings)
        .set({ adminPasswordHash: hash, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true, token: await adminToken(hash), error: "" };
    },
  },

  adminLogin: {
    description: "Logs the owner into the Admin page with their password and returns a session token.",
    request: z.object({ password: z.string().min(1).max(200) }),
    response: z.object({ ok: z.boolean(), token: z.string(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const row = await ensureSettings(ctx);
      if (!row.adminPasswordHash) {
        return { ok: false, token: "", error: "No admin password set yet — set one first." };
      }
      const hash = await sha256Hex(`vd-admin:${args.password}`);
      if (hash !== row.adminPasswordHash) {
        return { ok: false, token: "", error: "Wrong password — try again." };
      }
      return { ok: true, token: await adminToken(hash), error: "" };
    },
  },

  updateSettings: {
    description:
      "Saves site settings from the Admin page (title, description, headline, app links, ad slots, and the admin page's URL name). Requires a valid admin session token.",
    request: z.object({
      token: z.string().min(1).max(200),
      siteTitle: z.string().trim().min(1).max(120),
      siteDescription: z.string().trim().max(500),
      homepageHeadline: z.string().trim().max(200),
      appButtonText: z.string().trim().min(1).max(80),
      apkUrl: z.string().trim().max(1000),
      playStoreUrl: z.string().trim().max(1000),
      donateUrl: z.string().trim().max(1000),
      seoTitle: z.string().trim().max(200),
      seoDescription: z.string().trim().max(500),
      seoKeywords: z.string().trim().max(1000),
      adTopEnabled: z.boolean(),
      adTopCode: z.string().max(4000),
      adMiddleEnabled: z.boolean(),
      adMiddleCode: z.string().max(4000),
      adBottomEnabled: z.boolean(),
      adBottomCode: z.string().max(4000),
      adDownloadEnabled: z.boolean(),
      adDownloadCode: z.string().max(4000),
      adminPath: z.string().trim().max(60),
    }),
    response: z.object({ ok: z.boolean(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const row = await ensureSettings(ctx);
      if (!row.adminPasswordHash || args.token !== (await adminToken(row.adminPasswordHash))) {
        return { ok: false, error: "Session expired — log in again." };
      }
      const adminPath = cleanAdminPath(args.adminPath);
      if (!adminPath) {
        return {
          ok: false,
          error:
            "Admin URL name: use 2–40 letters, numbers or dashes, starting with a letter or number — and not “blog”, which is the Blog page's address.",
        };
      }
      await db
        .update(schema.settings)
        .set({
          siteTitle: args.siteTitle,
          siteDescription: args.siteDescription,
          homepageHeadline: args.homepageHeadline,
          appButtonText: args.appButtonText,
          apkUrl: args.apkUrl,
          playStoreUrl: args.playStoreUrl,
          donateUrl: args.donateUrl,
          seoTitle: args.seoTitle,
          seoDescription: args.seoDescription,
          seoKeywords: args.seoKeywords,
          adTopEnabled: args.adTopEnabled ? 1 : 0,
          adTopCode: args.adTopCode,
          adMiddleEnabled: args.adMiddleEnabled ? 1 : 0,
          adMiddleCode: args.adMiddleCode,
          adBottomEnabled: args.adBottomEnabled ? 1 : 0,
          adBottomCode: args.adBottomCode,
          adDownloadEnabled: args.adDownloadEnabled ? 1 : 0,
          adDownloadCode: args.adDownloadCode,
          adminPath,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true, error: "" };
    },
  },

  changeAdminPassword: {
    description: "Changes the admin password. Requires a valid admin session token; returns a fresh token.",
    request: z.object({
      token: z.string().min(1).max(200),
      newPassword: z.string().min(6).max(200),
    }),
    response: z.object({ ok: z.boolean(), token: z.string(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const row = await ensureSettings(ctx);
      if (!row.adminPasswordHash || args.token !== (await adminToken(row.adminPasswordHash))) {
        return { ok: false, token: "", error: "Session expired — log in again." };
      }
      const hash = await sha256Hex(`vd-admin:${args.newPassword}`);
      await db
        .update(schema.settings)
        .set({ adminPasswordHash: hash, updatedAt: new Date() })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true, token: await adminToken(hash), error: "" };
    },
  },

  listBlogPosts: {
    description:
      "Lists the blog posts the owner published from the Admin page, newest first.",
    request: z.object({}),
    response: z.object({
      posts: z.array(
        z.object({
          id: z.number(),
          tag: z.string(),
          title: z.string(),
          body: z.string(),
          createdAt: z.number(),
        }),
      ),
    }),
    handler: async (ctx: Ctx, _args: any) => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.blogPosts)
        .orderBy(desc(schema.blogPosts.id));
      return {
        posts: rows.map((r) => ({
          id: r.id,
          tag: r.tag,
          title: r.title,
          body: r.body,
          createdAt: r.createdAt.getTime(),
        })),
      };
    },
  },

  createBlogPost: {
    description:
      "Publishes a new blog post from the Admin page (e.g. announcing a site update). Requires a valid admin session token.",
    request: z.object({
      token: z.string().min(1).max(200),
      tag: z.string().trim().min(1).max(40),
      title: z.string().trim().min(1).max(200),
      body: z.string().trim().min(1).max(20000),
    }),
    response: z.object({ ok: z.boolean(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const row = await ensureSettings(ctx);
      if (!row.adminPasswordHash || args.token !== (await adminToken(row.adminPasswordHash))) {
        return { ok: false, error: "Session expired — log in again." };
      }
      await db.insert(schema.blogPosts).values({
        tag: args.tag,
        title: args.title,
        body: args.body,
      });
      ctx.invalidateQueries();
      return { ok: true, error: "" };
    },
  },

  deleteBlogPost: {
    description:
      "Deletes one Admin-published blog post and its replies. Requires a valid admin session token.",
    request: z.object({
      token: z.string().min(1).max(200),
      postId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const row = await ensureSettings(ctx);
      if (!row.adminPasswordHash || args.token !== (await adminToken(row.adminPasswordHash))) {
        return { ok: false, error: "Session expired — log in again." };
      }
      await db
        .delete(schema.blogPosts)
        .where(eq(schema.blogPosts.id, args.postId));
      await db
        .delete(schema.blogReplies)
        .where(eq(schema.blogReplies.postKey, `post-${args.postId}`));
      ctx.invalidateQueries();
      return { ok: true, error: "" };
    },
  },

  listBlogReplies: {
    description:
      "Lists visitor replies on one blog article (postKey: post-<id> for an Admin post, guide-<index> for a built-in guide).",
    request: z.object({ postKey: z.string().trim().min(1).max(40) }),
    response: z.object({
      replies: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          body: z.string(),
          createdAt: z.number(),
        }),
      ),
    }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const rows = await db
        .select()
        .from(schema.blogReplies)
        .where(eq(schema.blogReplies.postKey, args.postKey))
        .orderBy(schema.blogReplies.id);
      return {
        replies: rows.map((r) => ({
          id: r.id,
          name: r.name,
          body: r.body,
          createdAt: r.createdAt.getTime(),
        })),
      };
    },
  },

  addBlogReply: {
    description:
      "Adds a visitor reply to a blog article. No account needed; the name is shown as typed.",
    request: z.object({
      postKey: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(60),
      body: z.string().trim().min(1).max(2000),
    }),
    response: z.object({ ok: z.boolean(), error: z.string() }),
    handler: async (ctx: Ctx, args: any) => {
      const db = ctx.db();
      const postMatch = /^post-(\d+)$/.exec(args.postKey);
      if (postMatch) {
        const postId = Number(postMatch[1]);
        const rows = await db
          .select({ id: schema.blogPosts.id })
          .from(schema.blogPosts)
          .where(eq(schema.blogPosts.id, postId))
          .limit(1);
        if (!rows[0]) return { ok: false, error: "That post no longer exists." };
      } else if (!/^guide-\d+$/.test(args.postKey)) {
        return { ok: false, error: "That article can't take replies." };
      }
      await db.insert(schema.blogReplies).values({
        postKey: args.postKey,
        name: args.name,
        body: args.body,
      });
      ctx.invalidateQueries();
      return { ok: true, error: "" };
    },
  },

  getExtensionPackage: {
    description:
      "Returns the download link for the site's own Chrome extension zip, served from the website itself (no Chrome Web Store). Keeps the blob-storage copy in step with the packaged zip that ships with the artifact.",
    request: z.object({}),
    response: z.object({
      available: z.boolean(),
      url: z.string(),
      sizeBytes: z.number(),
      version: z.string(),
    }),
    privileged: [privileged.readExtensionPackage],
    handler: async (ctx: Ctx, _args: any) => {
      const blobKey = "extension/video-downloader-chrome-extension.zip";
      // The packaged zip ships with the artifact; a newer packaged
      // version replaces the stored blob copy, so visitors always
      // download the latest extension. Probe its size first: only
      // re-read and re-store when the stored copy is missing or a
      // different size (i.e. an older packaged version).
      const probe = await ctx.executePrivileged(privileged.readExtensionPackage, {
        offset: 0,
        length: 0,
      });
      const head = await ctx.blobs.head(blobKey);
      if (!head || head.size !== probe.totalSize) {
        const parts: Uint8Array[] = [];
        let offset = 0;
        let totalSize = 0;
        for (;;) {
          const chunk = await ctx.executePrivileged(
            privileged.readExtensionPackage,
            { offset, length: 4 * 1024 * 1024 },
          );
          totalSize = chunk.totalSize;
          if (chunk.bytesRead > 0) {
            parts.push(base64ToBytes(chunk.dataBase64));
            offset += chunk.bytesRead;
          }
          if (chunk.eof || chunk.bytesRead === 0) break;
        }
        const total = parts.reduce((n, p) => n + p.length, 0);
        if (totalSize > 0 && total !== totalSize) {
          return { available: false, url: "", sizeBytes: 0, version: "" };
        }
        const merged = new Uint8Array(total);
        let pos = 0;
        for (const p of parts) {
          merged.set(p, pos);
          pos += p.length;
        }
        await ctx.blobs.put(blobKey, merged, { contentType: "application/zip" });
      }
      const stored = await ctx.blobs.head(blobKey);
      if (!stored) return { available: false, url: "", sizeBytes: 0, version: "" };
      return {
        available: true,
        url: await ctx.blobs.getUrl(blobKey),
        sizeBytes: stored.size,
        version: "1.1.0",
      };
    },
  },
};

export type Actions = typeof Actions;

// Starts (or reuses) the download of one quality option. Lives outside
// the Actions map so it stays in one place.
async function ensureDownload(
  ctx: Ctx,
  videoDbId: number,
  formatDbId: number,
): Promise<number> {
  const db = ctx.db();
  const videoRows = await db
    .select()
    .from(schema.videos)
    .where(eq(schema.videos.id, videoDbId))
    .limit(1);
  const video = videoRows[0];
  if (!video) throw new Error("Video not found — paste the link again.");
  const formatRows = await db
    .select()
    .from(schema.formats)
    .where(
      and(eq(schema.formats.videoDbId, videoDbId), eq(schema.formats.id, formatDbId)),
    )
    .limit(1);
  const format = formatRows[0];
  if (!format) throw new Error("That quality isn't available for this video.");
  const existing = await db
    .select()
    .from(schema.downloads)
    .where(
      and(
        eq(schema.downloads.videoDbId, videoDbId),
        eq(schema.downloads.formatDbId, formatDbId),
      ),
    )
    .limit(1);
  const ex = existing[0];
  let downloadId: number;
  if (ex && ex.status !== "failed" && ex.status !== "expired") return ex.id;
  if (ex) {
    downloadId = ex.id;
    await db
      .update(schema.downloads)
      .set({
        status: "downloading",
        progress: 0,
        error: "",
        fileName: "",
        sizeBytes: 0,
        blobKey: null,
        expiresAt: null,
        downloadedAt: null,
        retryCount: 0,
        updatedAt: new Date(),
      })
      .where(eq(schema.downloads.id, downloadId));
  } else {
    const inserted = await db
      .insert(schema.downloads)
      .values({
        videoDbId,
        formatDbId,
        qualityKey: format.qualityKey,
        label: format.label,
        kind: format.kind,
        status: "downloading",
      })
      .returning({ id: schema.downloads.id });
    const row = inserted[0];
    if (!row) throw new Error(BN_DL_FAILED);
    downloadId = row.id;
  }
  const jobKey = `job-${downloadId}`;
  // First attempt aims at the fastest correct target (see
  // jobTargetFor): scrape formats name their exact file, and any
  // single complete file with sound — Facebook's sd/hd files
  // above all — is curled directly ("filedl:") instead of going
  // through yt-dlp's slow page re-extraction + downloader.
  const target = jobTargetFor(format, video, true);
  let started = false;
  try {
    const r = await ctx.executePrivileged(privileged.startDownload, {
      jobKey,
      url: target.url,
      formatSelector: target.selector,
      title: video.title,
      qualityLabel: format.label,
      kind: format.kind,
      audioBitrate: format.audioBitrate,
      expectedBytes: format.filesizeExact ?? null,
    });
    started = r.started;
  } catch {
    started = false;
  }
  if (!started) {
    // Standalone build: no background agent — run the same yt-dlp
    // fallback script directly as a detached process; syncDownloads
    // picks the file up from the job directory.
    const dir = jobDir(jobKey);
    const cleanTitle = (video.title || "video")
      .replace(/[\\/:*?"<>|]+/g, "")
      .trim()
      .slice(0, 80) || "video";
    const outName = `${cleanTitle} [${format.label}]`;
    const extra =
      format.kind === "audio"
        ? `--extract-audio --audio-format mp3 --audio-quality ${format.audioBitrate ? `${format.audioBitrate}K` : "0"}`
        : `--merge-output-format mp4`;
    const embedMatch = /(?:v=|\/shorts\/|\/embed\/|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(
      video.url,
    );
    const embedUrl = embedMatch
      ? `https://www.youtube.com/embed/${embedMatch[1]}`
      : null;
    // The agent fallback is a yt-dlp script, so it always uses
    // the CLASSIC target (original selector; the post URL unless a
    // scrape convention names its file) — never the "filedl:"
    // curl convention, which only the privileged handler speaks.
    const classicTarget = jobTargetFor(format, video, false);
    const ytdlp = ytdlpShellPrefix();
    const script = [
      `mkdir -p "${dir}"`,
      // The job's heartbeat, same as the privileged jobs write:
      // the status handler checks this shell's PID is still alive
      // instead of trusting file timestamps.
      `echo $$ > "${dir}/pid.txt"`,
      `LOG="${dir}/log.txt"`,
      `code=1`,
      `for round in 1 2; do`,
      `  echo "round: $round" >> "$LOG"`,
      `  ${ytdlp} --no-playlist --newline --force-ipv4 --remote-components ejs:github ${jsRuntimeShellArg()} --socket-timeout 20 -N 8 --sleep-requests 1.5 --sleep-interval 3 --max-sleep-interval 6 ${extra} ${poTokenShellArg(classicTarget.url)} ${potServerShellArg(classicTarget.url)} -f "${classicTarget.selector}" -o "${dir}/${outName}.%(ext)s" "${classicTarget.url}" >> "$LOG" 2>&1`,
      `  code=$?`,
      `  if [ $code -ne 0 ]; then`,
      `    ${ytdlp} --no-playlist --newline --force-ipv4 --remote-components ejs:github ${jsRuntimeShellArg()} --socket-timeout 20 -N 8 --sleep-requests 1.5 --sleep-interval 3 --max-sleep-interval 6 --impersonate chrome ${extra} ${poTokenShellArg(classicTarget.url)} ${potServerShellArg(classicTarget.url)} -f "${classicTarget.selector}" -o "${dir}/${outName}.%(ext)s" "${classicTarget.url}" >> "$LOG" 2>&1`,
      `    code=$?`,
      `  fi`,
      ...(embedUrl && classicTarget.url === video.url
        ? [
            `  if [ $code -ne 0 ]; then`,
            `    ${ytdlp} --no-playlist --newline --force-ipv4 --remote-components ejs:github ${jsRuntimeShellArg()} --socket-timeout 20 -N 8 --sleep-requests 1.5 --sleep-interval 3 --max-sleep-interval 6 ${extra} ${poTokenShellArg(embedUrl)} ${potServerShellArg(embedUrl)} -f "${format.selector}" -o "${dir}/${outName}.%(ext)s" "${embedUrl}" >> "$LOG" 2>&1`,
            `    code=$?`,
            `  fi`,
          ]
        : []),
      `  if [ $code -eq 0 ]; then break; fi`,
      `  sleep 30`,
      `done`,
      `echo $code > "${dir}/exit.txt"`,
    ].join("\n");
    try {
      const child = spawn("bash", ["-c", script], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
    } catch {
      await db
        .update(schema.downloads)
        .set({ status: "failed", error: BN_DL_FAILED, updatedAt: new Date() })
        .where(eq(schema.downloads.id, downloadId));
    }
  }
  ctx.invalidateQueries();
  return downloadId;
}
