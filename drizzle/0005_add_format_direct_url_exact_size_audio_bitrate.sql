ALTER TABLE `formats` ADD COLUMN `direct_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `formats` ADD COLUMN `filesize_exact` integer;
--> statement-breakpoint
ALTER TABLE `formats` ADD COLUMN `audio_bitrate` integer;
