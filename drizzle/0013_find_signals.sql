CREATE TABLE `find_signals` (
  `username` text PRIMARY KEY NOT NULL REFERENCES `find_profiles`(`username`) ON DELETE CASCADE,
  `intentions` text NOT NULL DEFAULT '[]',
  `open_hours` text NOT NULL DEFAULT '',
  `expires_at` integer NOT NULL,
  `updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `find_signals_expires_idx` ON `find_signals` (`expires_at`);
