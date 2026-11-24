CREATE TABLE `deal_request_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`deal_request_id` int NOT NULL,
	`actor_user_id` int,
	`event_type` varchar(64) NOT NULL,
	`visibility` enum('private','matched','public'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `deal_request_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `deal_request_matches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`deal_request_id` int NOT NULL,
	`supplier_user_id` int NOT NULL,
	`created_by_user_id` int NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `deal_request_matches_id` PRIMARY KEY(`id`),
	CONSTRAINT `deal_request_matches_request_supplier_unique` UNIQUE(`deal_request_id`,`supplier_user_id`)
);
--> statement-breakpoint
CREATE TABLE `group_buy_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`group_buy_id` int NOT NULL,
	`actor_user_id` int,
	`event_type` varchar(64) NOT NULL,
	`previous_state` varchar(32),
	`new_state` varchar(32),
	`quantity` int,
	`terms` json,
	`correlation_id` varchar(100),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `group_buy_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `group_buy_events_correlation_unique` UNIQUE(`group_buy_id`,`actor_user_id`,`correlation_id`)
);
--> statement-breakpoint
CREATE TABLE `quotation_acceptances` (
	`id` int AUTO_INCREMENT NOT NULL,
	`deal_request_id` int NOT NULL,
	`quotation_id` int NOT NULL,
	`quotation_version_id` int NOT NULL,
	`buyer_user_id` int NOT NULL,
	`seller_user_id` int NOT NULL,
	`terms_snapshot` json NOT NULL,
	`idempotency_key` varchar(100) NOT NULL,
	`accepted_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `quotation_acceptances_id` PRIMARY KEY(`id`),
	CONSTRAINT `quotation_acceptances_idempotency_key_unique` UNIQUE(`idempotency_key`),
	CONSTRAINT `quotation_acceptances_request_unique` UNIQUE(`deal_request_id`),
	CONSTRAINT `quotation_acceptances_quote_unique` UNIQUE(`quotation_id`)
);
--> statement-breakpoint
CREATE TABLE `quotation_versions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`quotation_id` int NOT NULL,
	`version_number` int NOT NULL,
	`actor_user_id` int,
	`action` enum('initial','counteroffer','renewal') NOT NULL,
	`terms_snapshot` json NOT NULL,
	`idempotency_key` varchar(100),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `quotation_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `quotation_versions_quote_number_unique` UNIQUE(`quotation_id`,`version_number`),
	CONSTRAINT `quotation_versions_idempotency_unique` UNIQUE(`quotation_id`,`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `deal_requests` ADD `visibility` enum('private','matched','public') DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `deal_requests` ADD `idempotency_key` varchar(100);--> statement-breakpoint
ALTER TABLE `group_buys` ADD `idempotency_key` varchar(100);--> statement-breakpoint
ALTER TABLE `negotiation_events` ADD `correlation_id` varchar(100);--> statement-breakpoint
ALTER TABLE `quotations` ADD `valid_until` timestamp;--> statement-breakpoint
ALTER TABLE `quotations` ADD `idempotency_key` varchar(100);--> statement-breakpoint
ALTER TABLE `deal_requests` ADD CONSTRAINT `deal_requests_buyer_idempotency_unique` UNIQUE(`buyer_user_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `group_buys` ADD CONSTRAINT `group_buys_creator_idempotency_unique` UNIQUE(`creator_user_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `negotiation_events` ADD CONSTRAINT `negotiation_events_correlation_unique` UNIQUE(`quotation_id`,`actor_user_id`,`correlation_id`);--> statement-breakpoint
ALTER TABLE `quotations` ADD CONSTRAINT `quotations_seller_idempotency_unique` UNIQUE(`seller_user_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `deal_request_events` ADD CONSTRAINT `deal_request_events_deal_request_id_deal_requests_id_fk` FOREIGN KEY (`deal_request_id`) REFERENCES `deal_requests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deal_request_events` ADD CONSTRAINT `deal_request_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deal_request_matches` ADD CONSTRAINT `deal_request_matches_deal_request_id_deal_requests_id_fk` FOREIGN KEY (`deal_request_id`) REFERENCES `deal_requests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deal_request_matches` ADD CONSTRAINT `deal_request_matches_supplier_user_id_users_id_fk` FOREIGN KEY (`supplier_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deal_request_matches` ADD CONSTRAINT `deal_request_matches_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buy_events` ADD CONSTRAINT `group_buy_events_group_buy_id_group_buys_id_fk` FOREIGN KEY (`group_buy_id`) REFERENCES `group_buys`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buy_events` ADD CONSTRAINT `group_buy_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_acceptances` ADD CONSTRAINT `quotation_acceptances_deal_request_id_deal_requests_id_fk` FOREIGN KEY (`deal_request_id`) REFERENCES `deal_requests`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_acceptances` ADD CONSTRAINT `quotation_acceptances_quotation_id_quotations_id_fk` FOREIGN KEY (`quotation_id`) REFERENCES `quotations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_acceptances` ADD CONSTRAINT `qa_version_fk` FOREIGN KEY (`quotation_version_id`) REFERENCES `quotation_versions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_acceptances` ADD CONSTRAINT `quotation_acceptances_buyer_user_id_users_id_fk` FOREIGN KEY (`buyer_user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_acceptances` ADD CONSTRAINT `quotation_acceptances_seller_user_id_users_id_fk` FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_versions` ADD CONSTRAINT `quotation_versions_quotation_id_quotations_id_fk` FOREIGN KEY (`quotation_id`) REFERENCES `quotations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotation_versions` ADD CONSTRAINT `quotation_versions_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;