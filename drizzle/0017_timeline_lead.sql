ALTER TABLE `contatos_lead` ADD `produto_id` integer REFERENCES produtos(id) ON DELETE SET NULL;
