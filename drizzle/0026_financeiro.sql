-- Parcelas com valores diferentes e custos da Nuvox.
-- Idempotente: se a tabela já existir, o CREATE não mexe nela.

CREATE TABLE IF NOT EXISTS parcelas (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  negocio_id INTEGER REFERENCES negocios(id) ON DELETE SET NULL,
  valor INTEGER NOT NULL,
  vencimento TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente',
  pago_em TEXT,
  observacao TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT parcelas_status_check CHECK (status IN ('pendente', 'pago')),
  CONSTRAINT parcelas_valor_check CHECK (valor >= 0),
  CONSTRAINT parcelas_vencimento_check CHECK (vencimento = date(vencimento)),
  CONSTRAINT parcelas_pago_em_check CHECK (pago_em IS NULL OR pago_em = date(pago_em))
);

CREATE INDEX IF NOT EXISTS parcelas_lead_idx ON parcelas (lead_id);
CREATE INDEX IF NOT EXISTS parcelas_negocio_idx ON parcelas (negocio_id);
CREATE INDEX IF NOT EXISTS parcelas_vencimento_idx ON parcelas (vencimento);

CREATE TABLE IF NOT EXISTS custos (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  categoria TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  valor INTEGER NOT NULL,
  recorrencia TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  competencia TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT custos_recorrencia_check CHECK (recorrencia IN ('mensal', 'anual', 'avulsa')),
  CONSTRAINT custos_valor_check CHECK (valor >= 0),
  CONSTRAINT custos_ativo_check CHECK (ativo IN (0, 1)),
  CONSTRAINT custos_competencia_check CHECK (competencia IS NULL OR competencia = date(competencia))
);

CREATE INDEX IF NOT EXISTS custos_ativo_idx ON custos (ativo);
