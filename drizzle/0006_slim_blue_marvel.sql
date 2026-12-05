CREATE TABLE `daily_events` (
	`day` text NOT NULL,
	`name` text NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`day`, `name`)
);
--> statement-breakpoint
CREATE TABLE `daily_users` (
	`day` text NOT NULL,
	`uid` text NOT NULL,
	`standalone` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `uid`)
);
