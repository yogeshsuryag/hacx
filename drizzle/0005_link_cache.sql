CREATE TABLE `link_cache` (
	`id` integer NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`expires` integer NOT NULL,
	PRIMARY KEY(`id`, `kind`)
);
--> statement-breakpoint
CREATE INDEX `link_cache_expires_idx` ON `link_cache` (`expires`);