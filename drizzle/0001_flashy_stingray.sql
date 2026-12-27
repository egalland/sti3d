CREATE TABLE `atelier_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`item` text NOT NULL,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`stamp` integer NOT NULL,
	`updated` integer NOT NULL,
	`payload` text NOT NULL,
	`lease` text,
	`result` text,
	`usage` text
);
--> statement-breakpoint
CREATE TABLE `atelier_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`pos` integer NOT NULL,
	`changed` integer NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `atelier_relay` (
	`id` text PRIMARY KEY NOT NULL,
	`seen` integer NOT NULL,
	`info` text NOT NULL
);
