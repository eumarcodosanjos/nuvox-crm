CREATE TABLE `limites_api` (
	`chave` text PRIMARY KEY NOT NULL,
	`janela` integer NOT NULL,
	`contagem` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `leads` ADD `ref_externa` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `fonte` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `aceita_marketing` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `leads_ref_externa_idx` ON `leads` (`ref_externa`);--> statement-breakpoint
ALTER TABLE `tarefas` ADD `lead_id` integer REFERENCES leads(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `tarefas` ADD `descricao` text;--> statement-breakpoint
ALTER TABLE `tarefas` ADD `ref_externa` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tarefas_ref_externa_idx` ON `tarefas` (`ref_externa`);