CREATE TABLE `links_whatsapp` (
	`token` text PRIMARY KEY NOT NULL,
	`lead_id` integer,
	`telefone` text NOT NULL,
	`destino` text NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`cliques` integer DEFAULT 0 NOT NULL,
	`primeiro_clique_em` text,
	`ultimo_clique_em` text,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_whatsapp_telefone_destino_idx` ON `links_whatsapp` (`telefone`,`destino`);--> statement-breakpoint
CREATE INDEX `links_whatsapp_lead_idx` ON `links_whatsapp` (`lead_id`);
