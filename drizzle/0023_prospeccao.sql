ALTER TABLE `leads` ADD `instagram` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `produto_alvo` text;--> statement-breakpoint
ALTER TABLE `leads` ADD `mensagem_sugerida` text;--> statement-breakpoint
CREATE TABLE `prospectos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ref_externa` text,
	`nome` text,
	`organizacao` text NOT NULL,
	`tipo` text DEFAULT 'academia' NOT NULL,
	`produto` text NOT NULL,
	`cidade` text,
	`uf` text,
	`telefone` text,
	`email` text,
	`instagram` text,
	`site` text,
	`maps_url` text,
	`fonte` text,
	`evidencia` text,
	`temperatura` text,
	`mensagem` text,
	`status` text DEFAULT 'pendente' NOT NULL,
	`lead_id` integer,
	`negocio_id` integer,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`negocio_id`) REFERENCES `negocios`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `prospectos_tipo_check` CHECK(`tipo` IN ('federacao', 'academia', 'organizador_evento', 'prefeitura', 'secretaria_educacao', 'escola', 'outro')),
	CONSTRAINT `prospectos_produto_check` CHECK(`produto` IN ('academia', 'combat', 'federacoes')),
	CONSTRAINT `prospectos_status_check` CHECK(`status` IN ('pendente', 'aprovado', 'descartado')),
	CONSTRAINT `prospectos_uf_check` CHECK(`uf` IS NULL OR (length(`uf`) = 2 AND `uf` = upper(`uf`))),
	CONSTRAINT `prospectos_temperatura_check` CHECK(`temperatura` IS NULL OR `temperatura` IN ('quente', 'morno', 'frio'))
);--> statement-breakpoint
CREATE UNIQUE INDEX `prospectos_ref_externa_idx` ON `prospectos` (`ref_externa`);--> statement-breakpoint
CREATE INDEX `prospectos_status_idx` ON `prospectos` (`status`,`produto`);--> statement-breakpoint
CREATE INDEX `prospectos_uf_idx` ON `prospectos` (`uf`,`cidade`);