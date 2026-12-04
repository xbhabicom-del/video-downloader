DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  uploader TEXT NOT NULL DEFAULT '',
  duration_sec INTEGER,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  thumbnail_blob_key TEXT,
  status TEXT NOT NULL DEFAULT 'fetching',
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE formats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_db_id INTEGER NOT NULL,
  quality_key TEXT NOT NULL,
  label TEXT NOT NULL,
  selector TEXT NOT NULL,
  height INTEGER,
  kind TEXT NOT NULL DEFAULT 'video',
  filesize_approx INTEGER
);
--> statement-breakpoint
CREATE TABLE downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_db_id INTEGER NOT NULL,
  format_db_id INTEGER NOT NULL,
  quality_key TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'video',
  status TEXT NOT NULL DEFAULT 'downloading',
  progress INTEGER NOT NULL DEFAULT 0,
  file_name TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  blob_key TEXT,
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
