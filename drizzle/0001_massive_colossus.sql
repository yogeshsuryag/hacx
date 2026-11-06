CREATE TABLE `publication_receipts` (
	`key` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`baseline` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	`sent` integer,
	`item` integer,
	`destination` text,
	`error` text
);
