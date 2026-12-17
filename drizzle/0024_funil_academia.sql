CREATE TABLE IF NOT EXISTS funil_academia (
  usuario TEXT PRIMARY KEY NOT NULL,
  negocio_id INTEGER NOT NULL UNIQUE REFERENCES negocios(id) ON DELETE CASCADE,
  teste_ate TEXT,
  pago_em TEXT,
  cancelada INTEGER NOT NULL,
  versao TEXT NOT NULL
);
