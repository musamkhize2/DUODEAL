ALTER TABLE `merchant_profiles` ADD `idempotency_key` varchar(100);--> statement-breakpoint
ALTER TABLE `merchant_profiles` ADD CONSTRAINT `merchant_profiles_owner_idempotency_unique` UNIQUE(`owner_user_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `listings` ADD `idempotency_key` varchar(100);--> statement-breakpoint
ALTER TABLE `listings` ADD CONSTRAINT `listings_seller_idempotency_unique` UNIQUE(`seller_user_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `deal_request_events` ADD `correlation_id` varchar(100);--> statement-breakpoint
ALTER TABLE `deal_request_events` ADD CONSTRAINT `deal_request_events_correlation_unique` UNIQUE(`deal_request_id`,`actor_user_id`,`correlation_id`);
