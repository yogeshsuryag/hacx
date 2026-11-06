CREATE TABLE `push_operations` (
	`session_hash` text PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	FOREIGN KEY (`session_hash`) REFERENCES `sessions`(`token_hash`) ON UPDATE no action ON DELETE cascade
);
