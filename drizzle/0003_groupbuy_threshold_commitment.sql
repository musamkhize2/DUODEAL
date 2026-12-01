ALTER TABLE `group_buys` MODIFY COLUMN `status` enum('open','target_reached','committed','fulfilment_pending','completed','expired','cancelled','failed','closed') NOT NULL DEFAULT 'open';--> statement-breakpoint
ALTER TABLE `group_buy_members` ADD `threshold_terms_accepted_at` timestamp;--> statement-breakpoint
ALTER TABLE `group_buy_members` ADD `accepted_terms_snapshot` json;--> statement-breakpoint
ALTER TABLE `group_buy_members` ADD `triggered_at` timestamp;--> statement-breakpoint
ALTER TABLE `group_buys` ADD `delivery_terms` text;--> statement-breakpoint
ALTER TABLE `group_buys` ADD `additional_charges` text;--> statement-breakpoint
ALTER TABLE `group_buys` ADD `cancellation_terms` text;--> statement-breakpoint
ALTER TABLE `group_buys` ADD `post_threshold_terms` text;