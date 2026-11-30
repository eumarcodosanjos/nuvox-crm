CREATE TABLE `campanha_email_envios` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`campanha_id` integer NOT NULL,
	`lead_id` integer,
	`email` text NOT NULL,
	`nome` text NOT NULL,
	`message_id` text,
	`status` text DEFAULT 'pendente' NOT NULL,
	`erro` text,
	`enviado_em` text,
	FOREIGN KEY (`campanha_id`) REFERENCES `campanhas_email`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "campanha_email_envios_status_check" CHECK("campanha_email_envios"."status" IN ('pendente', 'enviado', 'falhou'))
);
--> statement-breakpoint
CREATE INDEX `campanha_email_envios_campanha_idx` ON `campanha_email_envios` (`campanha_id`,`status`);--> statement-breakpoint
CREATE TABLE `campanhas_email` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nome` text NOT NULL,
	`assunto` text NOT NULL,
	`corpo` text NOT NULL,
	`criada_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_descadastros` (
	`email` text PRIMARY KEY NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
