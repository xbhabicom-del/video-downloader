// Standalone HTTP server for the Video Downloader.
//
// Serves the built React client, the /api/<action> endpoints (the
// same 20 actions the hosted version exposes), finished files at
// /files/<key>, and a 10-minute expiry sweep. No hosted runtime,
// no background agent: yt-dlp / ffmpeg run in-process as
// subprocesses.
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { Actions } from "./actions";
import * as schema from "./schema";
import { db } from "./db";
import { blobStore } from "./store";
import { makeCtx } from "./context";
import { YTDLP, YTDLP_ENV, findJsRuntime } from "./privileged";
import { DATA_DIR, HOST, PORT } from "./config";

const DIST = join(import.meta.dir, "..", "..", "client", "dist");
const ctx = makeCtx();

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".zip": "application/zip",
  ".ico": "image/x-icon",
};

function contentTypeFor(path: string): string {
  const dot = path.lastIndexOf(".");
  const ext = dot >= 0 ? path.slice(dot).toLowerCase() : "";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Free-tier disks are ephemeral: every restart/redeploy wipes the
// SQLite DB, including the admin password. When ADMIN_PASSWORD is
// set, the same password is re-created on every boot so the admin
// page keeps working across deploys.
async function bootstrapAdminPassword(): Promise<void> {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return;
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1))
    .limit(1);
  if (rows[0]?.adminPasswordHash) return;
  const hash = await sha256Hex(`vd-admin:${password}`);
  if (rows[0]) {
    await db
      .update(schema.settings)
      .set({ adminPasswordHash: hash, updatedAt: new Date() })
      .where(eq(schema.settings.id, 1));
  } else {
    await db.insert(schema.settings).values({
      id: 1,
      siteTitle: "Video Downloader",
      siteDescription: "",
      homepageHeadline: "Download Facebook, Instagram & TikTok Videos Online",
      appButtonText: "Download the App",
      apkUrl: "",
      playStoreUrl: "",
      adminPasswordHash: hash,
    });
  }
  console.log("[server] admin password bootstrapped from ADMIN_PASSWORD");
}

async function sweepExpired(): Promise<void> {
  try {
    await (Actions.cleanupExpiredDownloads as any).handler(ctx, {});
  } catch (err) {
    console.error("[server] cleanup sweep failed:", err);
  }
  // Drop job dirs whose download is no longer in flight (a failed or
  // expired job's temp files would otherwise sit on disk forever).
  try {
    const jobsDir = join(DATA_DIR, "jobs");
    if (!existsSync(jobsDir)) return;
    const live = new Set(
      (
        await db
          .select({ id: schema.downloads.id })
          .from(schema.downloads)
          .where(eq(schema.downloads.status, "downloading"))
      ).map((r) => `job-${r.id}`),
    );
    for (const name of readdirSync(jobsDir)) {
      if (!name.startsWith("job-") || live.has(name)) continue;
      const p = join(jobsDir, name);
      try {
        if (Date.now() - statSync(p).mtimeMs > 60 * 60 * 1000) {
          rmSync(p, { recursive: true, force: true });
        }
      } catch {
        // best effort
      }
    }
  } catch (err) {
    console.error("[server] job-dir sweep failed:", err);
  }
}

function serveDistFile(path: string): Response | null {
  const full = join(DIST, path);
  let st;
  try {
    st = statSync(full);
  } catch {
    return null;
  }
  // A directory is not a file: Bun.file() on one throws
  // "Cannot stream a directory as a response body" (EISDIR),
  // which used to surface as a 500 for requests like /assets/.
  if (!st.isFile()) return null;
  const file = Bun.file(full);
  // Cache policy (PWA freshness): the app shell (index.html),
  // the service worker and the manifest must NEVER be cached —
  // a stale shell is exactly the "installed app shows old
  // content / needs a manual refresh" complaint. Hashed /assets/
  // files are content-addressed, so they are immutable forever.
  const headers: Record<string, string> = {
    "content-type": contentTypeFor(path),
  };
  if (
    path === "index.html" ||
    /(^|\/)sw(\.JS)?$/.test(path) ||
    path.endsWith(".webmanifest")
  ) {
    headers["cache-control"] = "no-store";
  } else if (path.startsWith("assets/")) {
    headers["cache-control"] = "public, max-age=31536000, immutable";
  }
  return new Response(file, { headers });
}

// Startup self-check: prove the two binaries the lookups and
// downloads depend on actually run, using the same yt-dlp path
// the resolver uses. A missing yt-dlp is the difference between
// "the platform blocked us" and "nothing can run at all" — log it
// unmistakably so the next deploy's logs answer that question in
// one line instead of leaving lookups to fail silently.
function runToolVersion(
  cmd: string,
  args: string[],
  env?: Record<string, string>,
): Promise<{
  code: number | string | null;
  out: string;
  err: string;
}> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { env, timeout: 15_000, maxBuffer: 1024 * 1024 },
      (e, stdout, stderr) => {
        resolve({
          code: e
            ? ((e as unknown as { code?: number | string }).code ?? -1)
            : 0,
          out: (stdout ?? "").trim(),
          err: (stderr ?? "").trim(),
        });
      },
    );
  });
}

async function checkTooling(): Promise<void> {
  // yt-dlp runs under the resolver's child env (PATH + PYTHONPATH
  // for the per-user install) — checking it in the server's bare
  // env would report a false failure here.
  const ytdlp = await runToolVersion(YTDLP, ["--version"], YTDLP_ENV);
  if (ytdlp.code === 0 && ytdlp.out) {
    console.log(
      `[server] yt-dlp: ${YTDLP} version ${ytdlp.out.split("\n")[0]}`,
    );
  } else {
    console.error(
      `[server] ERROR: yt-dlp NOT WORKING at ${YTDLP} (exit: ${String(ytdlp.code)}) — video lookups will fail. stderr: ${ytdlp.err.slice(0, 300)}`,
    );
  }
  const ffmpeg = await runToolVersion("ffmpeg", ["-version"]);
  if (ffmpeg.code === 0 && ffmpeg.out) {
    console.log(`[server] ffmpeg: ${ffmpeg.out.split("\n")[0]}`);
  } else {
    console.error(
      `[server] ERROR: ffmpeg NOT WORKING (exit: ${String(ffmpeg.code)}) — downloads will fail. stderr: ${ffmpeg.err.slice(0, 300)}`,
    );
  }
  // JS runtime for yt-dlp's n-challenge solver: one log line so the
  // next deploy's logs answer the runtime question immediately
  // (Render's image was found with NO runtime at all).
  const jsRuntime = findJsRuntime();
  if (jsRuntime) {
    console.log(`[server] js-runtime: ${jsRuntime.name} at ${jsRuntime.path}`);
  } else {
    console.error(
      "[server] ERROR: no JavaScript runtime found (deno/node/bun/quickjs) — yt-dlp cannot solve n-challenges and some formats will be missing.",
    );
  }
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/healthz") return new Response("ok");

    // ---- API: POST /api/<action> with the action's args as JSON ----
    if (path.startsWith("/api/")) {
      const name = decodeURIComponent(path.slice("/api/".length));
      const action = (Actions as Record<string, any>)[name];
      if (!action || req.method !== "POST") {
        return Response.json({ error: "Unknown action." }, { status: 404 });
      }
      let body: unknown = {};
      try {
        body = await req.json();
      } catch {
        body = {};
      }
      try {
        const args = action.request.parse(body ?? {});
        const result = await action.handler(ctx, args);
        return Response.json(result);
      } catch (err: any) {
        const msg =
          err?.issues
            ? "Invalid request."
            : err instanceof Error
              ? err.message
              : "Something went wrong — please try again.";
        return Response.json({ error: msg }, { status: 400 });
      }
    }

    // ---- Stored files: thumbnails, finished downloads, extension ----
    if (path.startsWith("/files/")) {
      const key = decodeURIComponent(path.slice("/files/".length));
      if (!key || key.includes("..")) {
        return new Response("Not found.", { status: 404 });
      }
      const buf = blobStore.readFile(key);
      if (!buf) return new Response("Not found.", { status: 404 });
      const headers: Record<string, string> = {
        "content-type": contentTypeFor(key),
        "cache-control": "no-store",
      };
      if (
        key.startsWith("downloads/") ||
        key.startsWith("extension/")
      ) {
        const filename = key.split("/").pop() ?? "download";
        headers["content-disposition"] =
          `attachment; filename="${filename.replace(/["\\]/g, "")}"`;
      }
      return new Response(buf, { headers });
    }

    // ---- Static client ----
    if (req.method === "GET") {
      if (path === "/" || path === "/index.html") {
        const res = serveDistFile("index.html");
        if (res) return res;
      }
      const clean = path.replace(/^\/+/, "");
      // A request that maps to a real directory (e.g. /assets/) is
      // a 404 — not the SPA fallback and never a 500.
      if (clean) {
        const full = join(DIST, clean);
        try {
          if (statSync(full).isDirectory()) {
            return new Response("Not found.", { status: 404 });
          }
        } catch {
          // Not on disk at all — falls through to the SPA fallback.
        }
      }
      const direct = serveDistFile(clean);
      if (direct) return direct;
      // SPA fallback: the admin page lives at /<adminPath> and the
      // blog at #/blog/..., so unknown paths render the app.
      const fallback = serveDistFile("index.html");
      if (fallback) return fallback;
    }
    return new Response("Not found.", { status: 404 });
  },
});

await bootstrapAdminPassword();
await checkTooling();
setInterval(() => void sweepExpired(), 10 * 60 * 1000);
console.log(`[server] Video Downloader listening on http://${HOST}:${PORT}`);
console.log(`[server] data dir: ${DATA_DIR}`);
export default server;
