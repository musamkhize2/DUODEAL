CREATE TABLE `deal_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`buyer_user_id` int NOT NULL,
	`title` varchar(180) NOT NULL,
	`description` text NOT NULL,
	`category` varchar(80) NOT NULL,
	`quantity` int NOT NULL,
	`target_price` decimal(12,2),
	`maximum_price` decimal(12,2),
	`currency` varchar(3) NOT NULL DEFAULT 'ZAR',
	`country_code` varchar(2) NOT NULL DEFAULT 'ZA',
	`city` varchar(120) NOT NULL,
	`delivery_requirements` text,
	`required_by` timestamp,
	`allows_group_purchase` int NOT NULL DEFAULT 0,
	`status` enum('open','in_negotiation','fulfilled','closed') NOT NULL DEFAULT 'open',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `deal_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `group_buy_members` (
	`id` int AUTO_INCREMENT NOT NULL,
	`group_buy_id` int NOT NULL,
	`user_id` int NOT NULL,
	`quantity` int NOT NULL,
	`participation` enum('interest','committed','withdrawn') NOT NULL DEFAULT 'interest',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `group_buy_members_id` PRIMARY KEY(`id`),
	CONSTRAINT `group_buy_members_group_user_unique` UNIQUE(`group_buy_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `group_buys` (
	`id` int AUTO_INCREMENT NOT NULL,
	`creator_user_id` int NOT NULL,
	`listing_id` int,
	`title` varchar(180) NOT NULL,
	`description` text NOT NULL,
	`category` varchar(80) NOT NULL,
	`target_quantity` int NOT NULL,
	`current_quantity` int NOT NULL DEFAULT 0,
	`unit_price` decimal(12,2) NOT NULL,
	`target_unit_price` decimal(12,2),
	`currency` varchar(3) NOT NULL DEFAULT 'ZAR',
	`country_code` varchar(2) NOT NULL DEFAULT 'ZA',
	`city` varchar(120) NOT NULL,
	`commitment_deadline` timestamp NOT NULL,
	`status` enum('open','target_reached','closed') NOT NULL DEFAULT 'open',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `group_buys_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `listings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`seller_user_id` int NOT NULL,
	`merchant_profile_id` int,
	`title` varchar(180) NOT NULL,
	`description` text NOT NULL,
	`category` varchar(80) NOT NULL,
	`price` decimal(12,2) NOT NULL,
	`currency` varchar(3) NOT NULL DEFAULT 'ZAR',
	`quantity_available` int NOT NULL,
	`minimum_order` int NOT NULL DEFAULT 1,
	`country_code` varchar(2) NOT NULL DEFAULT 'ZA',
	`city` varchar(120) NOT NULL,
	`delivery_terms` text,
	`expires_at` timestamp,
	`status` enum('draft','published','closed') NOT NULL DEFAULT 'published',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `listings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_profiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_user_id` int NOT NULL,
	`business_name` varchar(180) NOT NULL,
	`business_type` varchar(80) NOT NULL,
	`country_code` varchar(2) NOT NULL DEFAULT 'ZA',
	`city` varchar(120) NOT NULL,
	`verification_status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `merchant_profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `merchant_profiles_owner_unique` UNIQUE(`owner_user_id`)
);
--> statement-breakpoint
CREATE TABLE `negotiation_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`quotation_id` int NOT NULL,
	`actor_user_id` int,
	`event_type` enum('message','counteroffer','ai_suggestion','accepted','rejected','handoff') NOT NULL,
	`message` text NOT NULL,
	`price` decimal(12,2),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `negotiation_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `quotations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`deal_request_id` int NOT NULL,
	`seller_user_id` int NOT NULL,
	`unit_price` decimal(12,2) NOT NULL,
	`currency` varchar(3) NOT NULL DEFAULT 'ZAR',
	`quantity` int NOT NULL,
	`delivery_days` int,
	`terms` text NOT NULL,
	`status` enum('pending','countered','accepted','rejected','withdrawn') NOT NULL DEFAULT 'pending',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `quotations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `deal_requests` ADD CONSTRAINT `deal_requests_buyer_user_id_users_id_fk` FOREIGN KEY (`buyer_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buy_members` ADD CONSTRAINT `group_buy_members_group_buy_id_group_buys_id_fk` FOREIGN KEY (`group_buy_id`) REFERENCES `group_buys`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buy_members` ADD CONSTRAINT `group_buy_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buys` ADD CONSTRAINT `group_buys_creator_user_id_users_id_fk` FOREIGN KEY (`creator_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `group_buys` ADD CONSTRAINT `group_buys_listing_id_listings_id_fk` FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `listings` ADD CONSTRAINT `listings_seller_user_id_users_id_fk` FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `listings` ADD CONSTRAINT `listings_merchant_profile_id_merchant_profiles_id_fk` FOREIGN KEY (`merchant_profile_id`) REFERENCES `merchant_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `merchant_profiles` ADD CONSTRAINT `merchant_profiles_owner_user_id_users_id_fk` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `negotiation_events` ADD CONSTRAINT `negotiation_events_quotation_id_quotations_id_fk` FOREIGN KEY (`quotation_id`) REFERENCES `quotations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `negotiation_events` ADD CONSTRAINT `negotiation_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotations` ADD CONSTRAINT `quotations_deal_request_id_deal_requests_id_fk` FOREIGN KEY (`deal_request_id`) REFERENCES `deal_requests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotations` ADD CONSTRAINT `quotations_seller_user_id_users_id_fk` FOREIGN KEY (`seller_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;