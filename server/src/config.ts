import { join } from "node:path";

// Runtime directories. DATA_DIR holds the SQLite DB, the file store
// (thumbnails + finished downloads) and the yt-dlp job dirs. On
// Render's free tier the disk is ephemeral: settings reset when the
// service restarts — set ADMIN_PASSWORD to re-bootstrap the admin
// password on every boot (see index.ts).
export const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), "data");
export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || "0.0.0.0";
