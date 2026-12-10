CREATE TABLE `profile_media` (
	`username` text NOT NULL,
	`kind` text NOT NULL,
	`mime` text NOT NULL,
	`data` blob NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`username`, `kind`)
);
