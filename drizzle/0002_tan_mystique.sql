CREATE TABLE `push_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`session_hash` text NOT NULL,
	`key_hash` text NOT NULL,
	`sealed` text NOT NULL,
	`after_item` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`session_hash`) REFERENCES `sessions`(`token_hash`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_devices_session_hash_unique` ON `push_devices` (`session_hash`);--> statement-breakpoint
CREATE INDEX `push_devices_username_idx` ON `push_devices` (`username`);