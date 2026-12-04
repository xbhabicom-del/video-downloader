CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`site_title` text DEFAULT 'Video Downloader' NOT NULL,
	`site_description` text DEFAULT '' NOT NULL,
	`homepage_headline` text DEFAULT '' NOT NULL,
	`app_button_text` text DEFAULT 'Download the App' NOT NULL,
	`apk_url` text DEFAULT '' NOT NULL,
	`play_store_url` text DEFAULT '' NOT NULL,
	`ad_top_enabled` integer DEFAULT 0 NOT NULL,
	`ad_top_code` text DEFAULT '' NOT NULL,
	`ad_middle_enabled` integer DEFAULT 0 NOT NULL,
	`ad_middle_code` text DEFAULT '' NOT NULL,
	`ad_bottom_enabled` integer DEFAULT 0 NOT NULL,
	`ad_bottom_code` text DEFAULT '' NOT NULL,
	`admin_password_hash` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
