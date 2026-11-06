CREATE TABLE `push_missing` (
	`item` integer PRIMARY KEY NOT NULL,
	`created` integer NOT NULL,
	`due` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_missing_due_idx` ON `push_missing` (`due`);--> statement-breakpoint
CREATE TABLE `push_outbox` (
	`device` text NOT NULL,
	`reply` integer NOT NULL,
	`username` text NOT NULL,
	`session_hash` text NOT NULL,
	`created` integer NOT NULL,
	`due` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	PRIMARY KEY(`device`, `reply`),
	FOREIGN KEY (`device`) REFERENCES `push_devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_hash`) REFERENCES `sessions`(`token_hash`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `push_outbox_due_idx` ON `push_outbox` (`status`,`due`);--> statement-breakpoint
CREATE TABLE `push_state` (
	`id` text PRIMARY KEY NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL,
	`lease` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`checked` integer DEFAULT 0 NOT NULL
);
