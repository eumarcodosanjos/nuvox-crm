CREATE TABLE `contratos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`negocio_id` integer,
	`produto_id` integer NOT NULL,
	`modelo` text NOT NULL,
	`status` text DEFAULT 'rascunho' NOT NULL,
	`dados` text NOT NULL,
	`valor_implantacao` integer DEFAULT 0 NOT NULL,
	`valor_mensal` integer DEFAULT 0 NOT NULL,
	`inicio` text,
	`fim_minimo` text,
	`enviado_em` text,
	`assinado_em` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`produto_id`) REFERENCES `produtos`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "contratos_status_check" CHECK("contratos"."status" IN ('rascunho', 'aguardando', 'assinado', 'encerrado', 'cancelado'))
);
--> statement-breakpoint
CREATE INDEX `contratos_status_idx` ON `contratos` (`status`);--> statement-breakpoint
CREATE INDEX `contratos_lead_idx` ON `contratos` (`lead_id`);--> statement-breakpoint
CREATE TABLE `contratos_arquivos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`contrato_id` integer NOT NULL,
	`nome` text NOT NULL,
	`mime` text NOT NULL,
	`tamanho` integer NOT NULL,
	`dados` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`contrato_id`) REFERENCES `contratos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contratos_arquivos_contrato_idx` ON `contratos_arquivos` (`contrato_id`);