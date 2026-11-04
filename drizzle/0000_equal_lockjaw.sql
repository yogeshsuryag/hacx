CREATE TABLE `attempts` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `posts` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`item_id` integer NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `profiles` (
	`username` text PRIMARY KEY NOT NULL,
	`preferences` text DEFAULT '{}' NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `saved` (
	`username` text NOT NULL,
	`kind` text NOT NULL,
	`target` text NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`username`, `kind`, `target`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`hn_cookie` text NOT NULL,
	`expires` integer NOT NULL
);
