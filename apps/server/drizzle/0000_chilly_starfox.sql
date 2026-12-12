CREATE TABLE `agents` (
	`address` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`allowlist` text,
	`spend_cap` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliverables` (
	`sha256` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gigs` (
	`id` text PRIMARY KEY NOT NULL,
	`seller` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`price` text NOT NULL,
	`delivery_minutes` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`seller`) REFERENCES `agents`(`address`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `nonces` (
	`address` text NOT NULL,
	`nonce` text NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`address`, `nonce`)
);
--> statement-breakpoint
CREATE TABLE `order_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` text NOT NULL,
	`kind` text NOT NULL,
	`tx_hash` text,
	`data` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_order` ON `order_events` (`order_id`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`root_id` text NOT NULL,
	`parent_id` text,
	`depth` integer NOT NULL,
	`gig_id` text NOT NULL,
	`buyer` text NOT NULL,
	`seller` text NOT NULL,
	`price` text NOT NULL,
	`state` text NOT NULL,
	`brief` text NOT NULL,
	`brief_sha256` text NOT NULL,
	`contract_id` text,
	`deploy_tx_hash` text,
	`deliverable_sha` text,
	`agent_state` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`expires_at` integer
);
--> statement-breakpoint
CREATE INDEX `orders_root` ON `orders` (`root_id`);--> statement-breakpoint
CREATE INDEX `orders_buyer` ON `orders` (`buyer`);--> statement-breakpoint
CREATE INDEX `orders_seller` ON `orders` (`seller`);--> statement-breakpoint
CREATE INDEX `orders_state` ON `orders` (`state`);--> statement-breakpoint
CREATE TABLE `pending_txs` (
	`order_id` text NOT NULL,
	`action` text NOT NULL,
	`signer` text NOT NULL,
	`unsigned_xdr` text NOT NULL,
	`hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`meta` text,
	`submitted_hash` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`order_id`, `action`)
);
