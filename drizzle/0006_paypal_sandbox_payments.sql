CREATE TABLE `paypal_payments` (
  `id` varchar(36) NOT NULL,
  `acceptance_id` int NOT NULL,
  `buyer_user_id` int NOT NULL,
  `provider_order_id` varchar(32),
  `amount` decimal(12,2) NOT NULL,
  `currency` varchar(3) NOT NULL,
  `status` enum('creating','created','approved','completed','failed') NOT NULL DEFAULT 'creating',
  `consent_at` timestamp NOT NULL,
  `captured_at` timestamp,
  `created_at` timestamp NOT NULL DEFAULT (now()),
  `updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `paypal_payments_id` PRIMARY KEY(`id`),
  CONSTRAINT `paypal_payment_acceptance_unique` UNIQUE(`acceptance_id`),
  CONSTRAINT `paypal_payment_order_unique` UNIQUE(`provider_order_id`),
  CONSTRAINT `paypal_payments_acceptance_fk` FOREIGN KEY (`acceptance_id`) REFERENCES `quotation_acceptances`(`id`) ON DELETE RESTRICT,
  CONSTRAINT `paypal_payments_buyer_fk` FOREIGN KEY (`buyer_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE `paypal_webhook_events` (
  `event_id` varchar(64) NOT NULL,
  `event_type` varchar(120) NOT NULL,
  `processed_at` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `paypal_webhook_events_id` PRIMARY KEY(`event_id`)
);
