CREATE TABLE `user_notifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`kind` enum('groupbuy_threshold_reached') NOT NULL,
	`title` varchar(160) NOT NULL,
	`body` text NOT NULL,
	`group_buy_id` int NOT NULL,
	`idempotency_key` varchar(100) NOT NULL,
	`read_at` timestamp,
	`read_idempotency_key` varchar(100),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `user_notifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_notifications_recipient_event_unique` UNIQUE(`user_id`,`idempotency_key`),
	CONSTRAINT `user_notifications_read_key_unique` UNIQUE(`user_id`,`read_idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `user_notifications` ADD CONSTRAINT `user_notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_notifications` ADD CONSTRAINT `user_notifications_group_buy_id_group_buys_id_fk` FOREIGN KEY (`group_buy_id`) REFERENCES `group_buys`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `user_notifications_recipient_created_idx` ON `user_notifications` (`user_id`,`created_at`);
