CREATE TABLE `note_blocks` (
	`owner` text NOT NULL,
	`peer` text NOT NULL,
	PRIMARY KEY(`owner`, `peer`)
);
--> statement-breakpoint
CREATE TABLE `note_pairs` (
	`id` text PRIMARY KEY NOT NULL,
	`story` integer NOT NULL,
	`title` text NOT NULL,
	`first_user` text NOT NULL,
	`first_note` text NOT NULL,
	`second_user` text,
	`second_note` text,
	`replies` text DEFAULT '[]' NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `note_waiting_idx` ON `note_pairs` (`story`,`second_user`,`created`);--> statement-breakpoint
CREATE INDEX `note_first_idx` ON `note_pairs` (`first_user`,`story`);--> statement-breakpoint
CREATE INDEX `note_second_idx` ON `note_pairs` (`second_user`,`story`);