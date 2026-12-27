CREATE TABLE `find_profiles` (
  `username` text PRIMARY KEY NOT NULL,
  `role` text NOT NULL,
  `company` text NOT NULL DEFAULT '',
  `headline` text NOT NULL,
  `looking_for` text NOT NULL,
  `topics` text NOT NULL DEFAULT '[]',
  `stages` text NOT NULL DEFAULT '[]',
  `location` text NOT NULL DEFAULT '',
  `url` text NOT NULL DEFAULT '',
  `updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `find_profiles_updated_idx` ON `find_profiles` (`updated`);
