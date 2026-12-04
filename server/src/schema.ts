// Drizzle schema for the Video Downloader: looked-up videos (any
// platform yt-dlp supports), their quality options, and download jobs.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const videos = sqliteTable("videos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Normalized URL the user pasted (dedupe key).
  url: text("url").notNull().unique(),
  platform: text("platform").notNull().default(""),
  sourceId: text("source_id").notNull().default(""),
  title: text("title").notNull().default(""),
  uploader: text("uploader").notNull().default(""),
  // The post's own caption/description text from the source ("" when
  // the source provides none) — shown in the results card with a
  // Copy Caption button.
  description: text("description").notNull().default(""),
  durationSec: integer("duration_sec"),
  thumbnailUrl: text("thumbnail_url").notNull().default(""),
  thumbnailBlobKey: text("thumbnail_blob_key"),
  // fetching | ready | blocked | login | region | failed
  // ("region" = the uploader blocked the server's country; the
  // link itself is fine but no route from this server can fetch it)
  status: text("status").notNull().default("fetching"),
  error: text("error").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const formats = sqliteTable("formats", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoDbId: integer("video_db_id").notNull(),
  // e.g. "1080", "720", "audio"
  qualityKey: text("quality_key").notNull(),
  label: text("label").notNull(),
  // yt-dlp -f selector used at download time.
  selector: text("selector").notNull(),
  height: integer("height"),
  // video | audio
  kind: text("kind").notNull().default("video"),
  filesizeApprox: integer("filesize_approx"),
  // Direct CDN file URL when this quality is a single combined
  // stream — the browser downloads it instantly on tap. "" otherwise.
  directUrl: text("direct_url").notNull().default(""),
  // EXACT file size in bytes (Content-Length based; CBR-computed for
  // MP3 tiers). Null = no exact size known; UI shows no size.
  filesizeExact: integer("filesize_exact"),
  // MP3 bitrate (kbps) for audio tiers; null for video.
  audioBitrate: integer("audio_bitrate"),
  // 1 when the downloaded file for this row contains an audio
  // track; 0 for a video-only stream with nothing merged in — the
  // UI labels those rows "Video (No Sound)".
  hasAudio: integer("has_audio").notNull().default(1),
});

// Single-row site settings (id = 1), editable from the Admin page.
// adminPasswordHash is empty until the owner sets a password on first
// open of the Admin page; it is never sent to the client.
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  siteTitle: text("site_title").notNull().default("Video Downloader"),
  siteDescription: text("site_description").notNull().default(""),
  homepageHeadline: text("homepage_headline").notNull().default(""),
  appButtonText: text("app_button_text").notNull().default("Download the App"),
  apkUrl: text("apk_url").notNull().default(""),
  playStoreUrl: text("play_store_url").notNull().default(""),
  // SEO fields (owner-editable in Admin): the page title, meta
  // description and meta keywords search engines see. Defaults are
  // written for the searches people actually type ("free online
  // Facebook video downloader", "YouTube video downloader", …).
  seoTitle: text("seo_title")
    .notNull()
    .default(
      "Free Online Video Downloader — Facebook, YouTube, TikTok & Instagram Videos in HD and 4K",
    ),
  seoDescription: text("seo_description")
    .notNull()
    .default(
      "Free online video downloader: download Facebook, YouTube, TikTok, Instagram, X and 1,000+ site videos in HD and 4K, or save just the sound as MP3. TikTok without the watermark. No account, no software, no fees.",
    ),
  seoKeywords: text("seo_keywords")
    .notNull()
    .default(
      "free online video downloader, facebook video downloader, youtube video downloader, tiktok video downloader no watermark, instagram video downloader, instagram reels downloader, twitter video downloader, x video downloader, video to mp3 converter, download facebook videos online free, download youtube videos online free, 4k video downloader",
    ),
  // The name of the admin page's URL path (owner-set in Admin):
  // the site address + "/" + this name opens the Admin page
  // (e.g. "admin" → yoursite.com/admin, or a private name like
  // "mycontrol123" → yoursite.com/mycontrol123). Only the current
  // name works; renaming retires the old one. The password login
  // still gates the page itself.
  adminPath: text("admin_path").notNull().default("admin"),
  // Where the Donate page's button points (owner-set in Admin —
  // a payment/donation page URL). Empty = the Donate page shows
  // its "coming soon" state; no link is ever invented.
  donateUrl: text("donate_url").notNull().default(""),
  adTopEnabled: integer("ad_top_enabled").notNull().default(0),
  adTopCode: text("ad_top_code").notNull().default(""),
  adMiddleEnabled: integer("ad_middle_enabled").notNull().default(0),
  adMiddleCode: text("ad_middle_code").notNull().default(""),
  adBottomEnabled: integer("ad_bottom_enabled").notNull().default(0),
  adBottomCode: text("ad_bottom_code").notNull().default(""),
  // Download-click ad: when on, the first tap on any Download
  // button shows this ad; the second tap starts the real download.
  adDownloadEnabled: integer("ad_download_enabled").notNull().default(0),
  adDownloadCode: text("ad_download_code").notNull().default(""),
  adminPasswordHash: text("admin_password_hash").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Blog posts written by the owner from the Admin page (e.g. one post
// per site update). Body is plain text; blank lines separate
// paragraphs. The built-in guide articles on the Blog page are
// code-side and not stored here.
export const blogPosts = sqliteTable("blog_posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tag: text("tag").notNull().default("Update"),
  title: text("title").notNull().default(""),
  body: text("body").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Visitor replies on blog posts. postKey identifies the article:
// "post-<id>" for an Admin-posted blog post, "guide-<index>" for one
// of the built-in guide articles.
export const blogReplies = sqliteTable("blog_replies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postKey: text("post_key").notNull(),
  name: text("name").notNull().default(""),
  body: text("body").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const downloads = sqliteTable("downloads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoDbId: integer("video_db_id").notNull(),
  formatDbId: integer("format_db_id").notNull(),
  qualityKey: text("quality_key").notNull(),
  label: text("label").notNull(),
  kind: text("kind").notNull().default("video"),
  // downloading | storing | done | failed | expired
  status: text("status").notNull().default("downloading"),
  // Silent auto-retries already used for this download (the job's
  // route chain is restarted up to 2 times before the user ever
  // sees a failure).
  retryCount: integer("retry_count").notNull().default(0),
  progress: integer("progress").notNull().default(0),
  fileName: text("file_name").notNull().default(""),
  sizeBytes: integer("size_bytes").notNull().default(0),
  blobKey: text("blob_key"),
  // Storage safety: finished files are temporary. expiresAt is set to
  // ready+1h, and pulled in to saved+10min on the first Save tap; a
  // scheduled cleanup deletes the blob once it passes.
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  downloadedAt: integer("downloaded_at", { mode: "timestamp_ms" }),
  error: text("error").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
