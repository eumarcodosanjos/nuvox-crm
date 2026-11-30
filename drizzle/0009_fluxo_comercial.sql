CREATE TABLE `campanha_envios` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`campanha_id` integer NOT NULL,
	`lead_id` integer,
	`telefone` text NOT NULL,
	`nome` text NOT NULL,
	`wamid` text,
	`status` text DEFAULT 'pendente' NOT NULL,
	`erro` text,
	`enviado_em` text,
	FOREIGN KEY (`campanha_id`) REFERENCES `campanhas`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "campanha_envios_status_check" CHECK("campanha_envios"."status" IN ('pendente', 'enviado', 'falhou'))
);
--> statement-breakpoint
CREATE INDEX `campanha_envios_campanha_idx` ON `campanha_envios` (`campanha_id`,`status`);--> statement-breakpoint
CREATE TABLE `campanhas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nome` text NOT NULL,
	`modelo_nome` text NOT NULL,
	`modelo_idioma` text NOT NULL,
	`corpo` text NOT NULL,
	`variaveis` text DEFAULT '[]' NOT NULL,
	`origem_id` integer,
	`criada_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `push_inscricoes` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `respostas_rapidas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`titulo` text NOT NULL,
	`texto` text NOT NULL,
	`produto_id` integer,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`produto_id`) REFERENCES `produtos`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `leads` ADD `temperatura` text;