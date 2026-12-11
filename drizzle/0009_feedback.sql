CREATE TABLE `feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`username` text,
	`screen` text DEFAULT '' NOT NULL,
	`diagnostics_json` text DEFAULT '{}' NOT NULL,
	`github_issue_number` integer,
	`github_issue_url` text,
	`github_error` text,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feedback_created_idx` ON `feedback` (`created`);