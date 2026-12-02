ALTER TABLE `campanha_email_envios` ADD `rastreio` text;--> statement-breakpoint
ALTER TABLE `campanha_email_envios` ADD `abriu_em` text;--> statement-breakpoint
ALTER TABLE `campanha_email_envios` ADD `cliques_botao` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `campanha_email_envios_rastreio_idx` ON `campanha_email_envios` (`rastreio`);