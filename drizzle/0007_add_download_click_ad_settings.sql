ALTER TABLE `settings` ADD COLUMN `ad_download_enabled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `settings` ADD COLUMN `ad_download_code` text DEFAULT '' NOT NULL;
