-- Grok Bot Atendimento: rascunho por conversa, conversa marcada como tratada e origem da mensagem de saída.
-- O envio direto fica desligado enquanto não existir configuracoes.atendimento_envio = 'ligado'.
ALTER TABLE `mensagens_whatsapp` ADD `origem` text CONSTRAINT "mensagens_whatsapp_origem_check" CHECK (`origem` IS NULL OR `origem` IN ('agente'));--> statement-breakpoint
CREATE TABLE `rascunhos_atendimento` (
	`telefone` text PRIMARY KEY NOT NULL,
	`texto` text NOT NULL,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);--> statement-breakpoint
CREATE TABLE `atendimento_tratado` (
	`telefone` text PRIMARY KEY NOT NULL,
	`mensagem_id` integer NOT NULL,
	`tratado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`mensagem_id`) REFERENCES `mensagens_whatsapp`(`id`) ON UPDATE no action ON DELETE cascade
);
