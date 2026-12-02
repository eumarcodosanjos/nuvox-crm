CREATE TABLE `contatos_lead` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` integer NOT NULL,
	`canal` text NOT NULL,
	`ocorrido_em` text NOT NULL,
	`minutos` integer,
	`nota` text,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contatos_lead_data_idx` ON `contatos_lead` (`lead_id`,`ocorrido_em`);