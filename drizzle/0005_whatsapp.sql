CREATE TABLE `mensagens_whatsapp` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wamid` text NOT NULL,
	`lead_id` integer,
	`telefone` text NOT NULL,
	`direcao` text NOT NULL,
	`tipo` text NOT NULL,
	`texto` text,
	`status` text NOT NULL,
	`erro` text,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`lida_no_crm` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "mensagens_whatsapp_direcao_check" CHECK("mensagens_whatsapp"."direcao" IN ('entrada', 'saida')),
	CONSTRAINT "mensagens_whatsapp_status_check" CHECK("mensagens_whatsapp"."status" IN ('recebida', 'enviada', 'entregue', 'lida', 'falhou'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mensagens_whatsapp_wamid_unique` ON `mensagens_whatsapp` (`wamid`);--> statement-breakpoint
CREATE INDEX `mensagens_whatsapp_telefone_idx` ON `mensagens_whatsapp` (`telefone`,`criado_em`);--> statement-breakpoint
CREATE INDEX `mensagens_whatsapp_lead_idx` ON `mensagens_whatsapp` (`lead_id`);