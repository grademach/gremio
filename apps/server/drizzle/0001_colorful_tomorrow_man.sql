CREATE TABLE `demo_orders` (
	`order_id` text PRIMARY KEY NOT NULL,
	`owner_hash` text NOT NULL,
	`ip` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `demo_owner` ON `demo_orders` (`owner_hash`);--> statement-breakpoint
CREATE INDEX `demo_ip` ON `demo_orders` (`ip`);