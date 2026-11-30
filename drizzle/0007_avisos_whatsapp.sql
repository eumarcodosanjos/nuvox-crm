CREATE TABLE `avisos_whatsapp` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`resultado` text NOT NULL,
	`detalhe` text
);
