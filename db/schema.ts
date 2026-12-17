/**
 * Schema do Nuvox CRM (Cloudflare D1 / SQLite).
 *
 * Fonte única da verdade: a migration SQL (drizzle/) e os tipos TypeScript
 * (src/lib/tipos.ts) são derivados deste arquivo.
 *
 * Convenções:
 * - Dinheiro em CENTAVOS (INTEGER) para não ter erro de arredondamento.
 * - Datas com hora em ISO-8601 UTC (TEXT), ex.: 2026-11-23T14:30:00.000Z.
 * - Datas sem hora em 'YYYY-MM-DD' (TEXT).
 * - "Enums" são CHECK constraints (SQLite não tem enum).
 */
import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const agora = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;
const id = () => integer("id").primaryKey({ autoIncrement: true });
const lista = (valores: readonly string[]) => sql.raw(valores.map((v) => `'${v}'`).join(", "));

export const PRODUTOS_ALVO = ["academia", "combat", "federacoes"] as const;
export const STATUS_PROSPECTO = ["pendente", "aprovado", "descartado"] as const;

export const TIPOS_LEAD = [
  "federacao",
  "academia",
  "organizador_evento",
  "prefeitura",
  "secretaria_educacao",
  "escola",
  "outro",
] as const;
/** Campos do GovEscolar */
export const CARGOS = ["secretario_educacao", "diretor", "coordenador", "gestor_ti", "outro"] as const;
export const REDES_ENSINO = ["municipal", "estadual", "particular"] as const;
export const ORIGENS = ["whatsapp", "instagram", "indicacao", "site", "outro"] as const;
export const ETAPAS = ["novo", "contato", "proposta", "negociacao", "fechado", "perdido"] as const;
export const STATUS_PROPOSTA = ["aberta", "aceita", "recusada", "vencida"] as const;
export const CANAIS = ["whatsapp", "email", "video", "ligacao", "financeiro"] as const;
export const STATUS_PARCELA = ["pendente", "pago"] as const;
export const RECORRENCIAS_CUSTO = ["mensal", "anual", "avulsa"] as const;

/** Reservada para quando o CRM tiver login. Hoje não é usada (CRM de uso pessoal). */
export const usuarios = sqliteTable("usuarios", {
  id: id(),
  nome: text("nome").notNull(),
  email: text("email").notNull().unique(),
  senha_hash: text("senha_hash").notNull(),
  created_at: text("created_at").notNull().default(agora),
});

/** Produtos da Nuvox. Novos produtos entram como dados (nome + cor), sem mudar o schema. */
export const produtos = sqliteTable(
  "produtos",
  {
    id: id(),
    nome: text("nome").notNull().unique(),
    modelo_cobranca: text("modelo_cobranca").notNull(),
    /** Cor de identidade do produto no CRM (hex). Não usar limão, roxo nem alerta: já têm significado. */
    cor: text("cor").notNull().default("#B5B5B0"),
  },
  // Hex "#RRGGBB". (Padrões GLOB longos estouram o limite do D1, por isso a checagem em partes.)
  (t) => [
    check(
      "produtos_cor_check",
      sql`length(${t.cor}) = 7 AND substr(${t.cor}, 1, 1) = '#' AND lower(substr(${t.cor}, 2)) NOT GLOB '*[^0-9a-f]*'`,
    ),
  ],
);

export const leads = sqliteTable(
  "leads",
  {
    id: id(),
    nome: text("nome").notNull(),
    organizacao: text("organizacao"),
    tipo: text("tipo", { enum: TIPOS_LEAD }).notNull().default("outro"),
    origem: text("origem", { enum: ORIGENS }).notNull().default("outro"),
    telefone: text("telefone"),
    email: text("email"),
    observacoes: text("observacoes"),
    // ── Campos do GovEscolar (opcionais nos outros produtos) ──
    municipio: text("municipio"),
    /** Sigla do estado, ex.: SC */
    uf: text("uf"),
    cargo_contato: text("cargo_contato", { enum: CARGOS }),
    rede_ensino: text("rede_ensino", { enum: REDES_ENSINO }),
    qtd_escolas: integer("qtd_escolas"),
    qtd_alunos: integer("qtd_alunos"),
    /** quente | morno | frio (validado no servidor; coluna adicionada depois, sem CHECK). */
    temperatura: text("temperatura"),
    /** Id do item no sistema de origem (ex.: "central:placar:123"); garante que reenvio não duplica. */
    ref_externa: text("ref_externa"),
    /** De onde veio, em texto livre (ex.: "Baixou o placar · Nuvox Combat"). */
    fonte: text("fonte"),
    /** Consentimento para marketing: 1 sim, 0 não (fica fora das campanhas), null não informado. */
    aceita_marketing: integer("aceita_marketing"),
    /** URL ou @ do Instagram. Cidade e UF da prospecção usam municipio e uf. */
    instagram: text("instagram"),
    /** academia | combat | federacoes — produto sugerido na prospecção (validado no servidor). */
    produto_alvo: text("produto_alvo"),
    /** Primeira mensagem sugerida na prospecção. */
    mensagem_sugerida: text("mensagem_sugerida"),
    created_at: text("created_at").notNull().default(agora),
  },
  (t) => [
    check("leads_tipo_check", sql`${t.tipo} IN (${lista(TIPOS_LEAD)})`),
    check("leads_origem_check", sql`${t.origem} IN (${lista(ORIGENS)})`),
    check("leads_uf_check", sql`${t.uf} IS NULL OR (length(${t.uf}) = 2 AND ${t.uf} = upper(${t.uf}))`),
    check("leads_cargo_check", sql`${t.cargo_contato} IS NULL OR ${t.cargo_contato} IN (${lista(CARGOS)})`),
    check("leads_rede_check", sql`${t.rede_ensino} IS NULL OR ${t.rede_ensino} IN (${lista(REDES_ENSINO)})`),
    check(
      "leads_qtd_check",
      sql`(${t.qtd_escolas} IS NULL OR ${t.qtd_escolas} >= 0) AND (${t.qtd_alunos} IS NULL OR ${t.qtd_alunos} >= 0)`,
    ),
    index("leads_created_at_idx").on(t.created_at),
    uniqueIndex("leads_ref_externa_idx").on(t.ref_externa),
  ],
);

export const negocios = sqliteTable(
  "negocios",
  {
    id: id(),
    lead_id: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    produto_id: integer("produto_id").notNull().references(() => produtos.id),
    etapa: text("etapa", { enum: ETAPAS }).notNull().default("novo"),
    valor_implantacao: integer("valor_implantacao").notNull().default(0),
    valor_mensal: integer("valor_mensal").notNull().default(0),
    valor_avulso: integer("valor_avulso").notNull().default(0),
    created_at: text("created_at").notNull().default(agora),
    fechado_em: text("fechado_em"),
  },
  (t) => [
    check("negocios_etapa_check", sql`${t.etapa} IN (${lista(ETAPAS)})`),
    check(
      "negocios_valores_check",
      sql`${t.valor_implantacao} >= 0 AND ${t.valor_mensal} >= 0 AND ${t.valor_avulso} >= 0`,
    ),
    index("negocios_etapa_idx").on(t.etapa),
    index("negocios_fechado_em_idx").on(t.fechado_em),
    index("negocios_lead_idx").on(t.lead_id),
  ],
);

export const propostas = sqliteTable(
  "propostas",
  {
    id: id(),
    negocio_id: integer("negocio_id").notNull().references(() => negocios.id, { onDelete: "cascade" }),
    enviada_em: text("enviada_em").notNull(),
    validade_dias: integer("validade_dias").notNull().default(30),
    // Coluna gerada: sempre enviada_em + validade_dias, nunca fica fora de sincronia.
    vence_em: text("vence_em").generatedAlwaysAs(
      sql`date(enviada_em, '+' || validade_dias || ' days')`,
      { mode: "stored" },
    ),
    status: text("status", { enum: STATUS_PROPOSTA }).notNull().default("aberta"),
    /** Apresentação em PDF (guardada no R2, binding PROPOSTAS) e o último envio por e-mail. */
    titulo: text("titulo"),
    arquivo_chave: text("arquivo_chave"),
    arquivo_nome: text("arquivo_nome"),
    arquivo_tamanho: integer("arquivo_tamanho"),
    email_para: text("email_para"),
    email_enviado_em: text("email_enviado_em"),
    created_at: text("created_at"),
  },
  (t) => [
    check("propostas_status_check", sql`${t.status} IN (${lista(STATUS_PROPOSTA)})`),
    index("propostas_vence_em_idx").on(t.status, t.vence_em),
  ],
);

export const tarefas = sqliteTable(
  "tarefas",
  {
    id: id(),
    negocio_id: integer("negocio_id").references(() => negocios.id, { onDelete: "set null" }),
    titulo: text("titulo").notNull(),
    canal: text("canal", { enum: CANAIS }).notNull(),
    data_hora: text("data_hora").notNull(),
    concluida: integer("concluida", { mode: "boolean" }).notNull().default(false),
    concluida_em: text("concluida_em"),
    /** Lead da tarefa quando não há negócio (ex.: tarefas criadas pela Central). */
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    descricao: text("descricao"),
    ref_externa: text("ref_externa"),
  },
  (t) => [
    check("tarefas_canal_check", sql`${t.canal} IN (${lista(CANAIS)})`),
    index("tarefas_data_hora_idx").on(t.data_hora),
    uniqueIndex("tarefas_ref_externa_idx").on(t.ref_externa),
  ],
);

/** Clientes com mensalidade. */
export const licencas = sqliteTable(
  "licencas",
  {
    id: id(),
    lead_id: integer("lead_id").notNull().references(() => leads.id),
    produto_id: integer("produto_id").notNull().references(() => produtos.id),
    valor_mensal: integer("valor_mensal").notNull(),
    inicio: text("inicio").notNull(),
    ultimo_reajuste_ipca: text("ultimo_reajuste_ipca"),
    ativa: integer("ativa", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [index("licencas_ativa_idx").on(t.ativa)],
);

export const metas = sqliteTable(
  "metas",
  {
    id: id(),
    /** Primeiro dia do mês, 'YYYY-MM-01'. */
    mes: text("mes").notNull(),
    valor: integer("valor").notNull(),
  },
  (t) => [
    uniqueIndex("metas_mes_unico").on(t.mes),
    check("metas_mes_check", sql`${t.mes} = strftime('%Y-%m-01', ${t.mes})`),
  ],
);

/** Reuniões vinculadas pelo Kime. Consultadas apenas pela integração autenticada. */
export const reunioesKime = sqliteTable(
  "reunioes_kime",
  {
    origem_id: text("origem_id").primaryKey().notNull(),
    negocio_id: integer("negocio_id").notNull().references(() => negocios.id, { onDelete: "cascade" }),
    titulo: text("titulo").notNull(),
    dia: text("dia").notNull(),
    hora: text("hora"),
    link_meet: text("link_meet"),
    versao: integer("versao").notNull(),
  },
  (t) => [index("reunioes_kime_negocio_idx").on(t.negocio_id, t.dia, t.hora)],
);

/* ── WhatsApp (API oficial da Meta) ─────────────────────────────── */

export const DIRECOES_WHATSAPP = ["entrada", "saida"] as const;
/** entrada: recebida. saída: enviada → entregue → lida (ou falhou). */
export const STATUS_WHATSAPP = ["recebida", "enviada", "entregue", "lida", "falhou"] as const;

/** Mensagens trocadas pelo número da Nuvox. Cada uma fica ligada ao lead pelo telefone. */
export const mensagensWhatsapp = sqliteTable(
  "mensagens_whatsapp",
  {
    id: id(),
    /** ID da mensagem na Meta (wamid). Único: a Meta pode entregar o mesmo aviso mais de uma vez. */
    wamid: text("wamid").notNull().unique(),
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    /** Telefone do cliente só com dígitos e DDI, como a Meta envia (ex.: 5549999999999). */
    telefone: text("telefone").notNull(),
    direcao: text("direcao", { enum: DIRECOES_WHATSAPP }).notNull(),
    /** text, image, audio, document, sticker, location… */
    tipo: text("tipo").notNull(),
    texto: text("texto"),
    midia_id: text("midia_id"),
    status: text("status", { enum: STATUS_WHATSAPP }).notNull(),
    erro: text("erro"),
    /** Hora da mensagem (ISO UTC). */
    criado_em: text("criado_em").notNull().default(agora),
    /** Mensagem recebida já vista no CRM. */
    lida_no_crm: integer("lida_no_crm", { mode: "boolean" }).notNull().default(false),
    /** 'agente' quando o Grok Bot Atendimento enviou (direto ou rascunho aprovado). Null = CRM, menu ou IA interna. */
    origem: text("origem"),
  },
  (t) => [
    index("mensagens_whatsapp_telefone_idx").on(t.telefone, t.criado_em),
    index("mensagens_whatsapp_lead_idx").on(t.lead_id),
    check("mensagens_whatsapp_direcao_check", sql`${t.direcao} IN (${lista(DIRECOES_WHATSAPP)})`),
    check("mensagens_whatsapp_status_check", sql`${t.status} IN (${lista(STATUS_WHATSAPP)})`),
    check("mensagens_whatsapp_origem_check", sql`${t.origem} IS NULL OR ${t.origem} IN ('agente')`),
  ],
);

/** Resposta sugerida pelo Grok Bot Atendimento, uma por telefone, até o Marco aprovar, editar ou descartar. */
export const rascunhosAtendimento = sqliteTable("rascunhos_atendimento", {
  telefone: text("telefone").primaryKey().notNull(),
  texto: text("texto").notNull(),
  atualizado_em: text("atualizado_em").notNull().default(agora),
});

/**
 * Conversa que o Grok Bot (ou o Marco, pela API) marcou como tratada.
 * Vale até a mensagem indicada: uma mensagem nova do cliente volta para a fila.
 */
export const atendimentoTratado = sqliteTable("atendimento_tratado", {
  telefone: text("telefone").primaryKey().notNull(),
  mensagem_id: integer("mensagem_id").notNull().references(() => mensagensWhatsapp.id, { onDelete: "cascade" }),
  tratado_em: text("tratado_em").notNull().default(agora),
});

/**
 * Últimos avisos que chegaram no webhook do WhatsApp (diagnóstico na tela de Conversas).
 * Guarda só o resultado, nunca o conteúdo; o servidor mantém apenas os 100 mais recentes.
 */
export const avisosWhatsapp = sqliteTable("avisos_whatsapp", {
  id: id(),
  criado_em: text("criado_em").notNull().default(agora),
  /** ok | assinatura_invalida | sem_chave_secreta | ignorado */
  resultado: text("resultado").notNull(),
  detalhe: text("detalhe"),
});

/**
 * Configurações que o próprio CRM ajusta (nada secreto: tokens e chaves ficam nos segredos do Worker).
 * Ex.: whatsapp_phone_number_id escolhido no painel de Status; whatsapp_diagnostico com o último resultado.
 */
export const configuracoes = sqliteTable("configuracoes", {
  chave: text("chave").primaryKey().notNull(),
  valor: text("valor").notNull(),
  atualizado_em: text("atualizado_em").notNull().default(agora),
});

/* ── Fluxo comercial ─────────────────────────────────────────────── */

/** Textos prontos para responder no WhatsApp; produto_id nulo = serve para todos. */
export const respostasRapidas = sqliteTable("respostas_rapidas", {
  id: id(),
  titulo: text("titulo").notNull(),
  texto: text("texto").notNull(),
  produto_id: integer("produto_id").references(() => produtos.id, { onDelete: "set null" }),
  criado_em: text("criado_em").notNull().default(agora),
});

/** Disparo em lote com um modelo aprovado da Meta. */
export const campanhas = sqliteTable("campanhas", {
  id: id(),
  nome: text("nome").notNull(),
  modelo_nome: text("modelo_nome").notNull(),
  modelo_idioma: text("modelo_idioma").notNull(),
  /** Corpo do modelo, com {{1}}, {{2}}… */
  corpo: text("corpo").notNull(),
  /** JSON: de onde vem cada variável (nome, primeiro_nome, organizacao, municipio, produto, fixo:texto). */
  variaveis: text("variaveis").notNull().default("[]"),
  /** Segundo contato: campanha de origem (para quem não respondeu). */
  origem_id: integer("origem_id"),
  criada_em: text("criada_em").notNull().default(agora),
});

export const STATUS_ENVIO = ["pendente", "enviado", "falhou"] as const;

/** Um destinatário da campanha. Entregue/lida/respondeu vêm das mensagens do WhatsApp. */
export const campanhaEnvios = sqliteTable(
  "campanha_envios",
  {
    id: id(),
    campanha_id: integer("campanha_id").notNull().references(() => campanhas.id, { onDelete: "cascade" }),
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    telefone: text("telefone").notNull(),
    nome: text("nome").notNull(),
    wamid: text("wamid"),
    status: text("status", { enum: STATUS_ENVIO }).notNull().default("pendente"),
    erro: text("erro"),
    enviado_em: text("enviado_em"),
  },
  (t) => [
    index("campanha_envios_campanha_idx").on(t.campanha_id, t.status),
    check("campanha_envios_status_check", sql`${t.status} IN (${lista(STATUS_ENVIO)})`),
  ],
);

/** Aparelhos que recebem aviso de mensagem nova (Web Push). */
export const pushInscricoes = sqliteTable("push_inscricoes", {
  endpoint: text("endpoint").primaryKey().notNull(),
  criado_em: text("criado_em").notNull().default(agora),
});

/* ── E-mail (Amazon SES) ───────────────────────────────────────── */

/** Campanha de e-mail: assunto e texto com {nome}, {primeiro_nome}, {organizacao}, {produto}. */
export const campanhasEmail = sqliteTable("campanhas_email", {
  id: id(),
  nome: text("nome").notNull(),
  assunto: text("assunto").notNull(),
  corpo: text("corpo").notNull(),
  /** Visual com a marca: id do produto ou "nuvox" (null = sem marca). */
  marca: text("marca"),
  /** Botão de ação no fim do e-mail (ex.: "Falar no WhatsApp" + link wa.me). */
  logo_id: text("logo_id"),
  modelo: text("modelo"),
  conteudo: text("conteudo"),
  botao_texto: text("botao_texto"),
  botao_link: text("botao_link"),
  criada_em: text("criada_em").notNull().default(agora),
});

/** Um destinatário (um por endereço de e-mail na campanha). */
export const campanhaEmailEnvios = sqliteTable(
  "campanha_email_envios",
  {
    id: id(),
    campanha_id: integer("campanha_id").notNull().references(() => campanhasEmail.id, { onDelete: "cascade" }),
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    nome: text("nome").notNull(),
    message_id: text("message_id"),
    status: text("status", { enum: STATUS_ENVIO }).notNull().default("pendente"),
    erro: text("erro"),
    enviado_em: text("enviado_em"),
    rastreio: text("rastreio"),
    abriu_em: text("abriu_em"),
    cliques_botao: integer("cliques_botao").notNull().default(0),
  },
  (t) => [
    uniqueIndex("campanha_email_envios_rastreio_idx").on(t.rastreio),
    index("campanha_email_envios_campanha_idx").on(t.campanha_id, t.status),
    check("campanha_email_envios_status_check", sql`${t.status} IN (${lista(STATUS_ENVIO)})`),
  ],
);

/** Quem pediu para não receber mais e-mails (nunca recebe de novo, em nenhuma campanha). */
export const emailDescadastros = sqliteTable("email_descadastros", {
  email: text("email").primaryKey().notNull(),
  criado_em: text("criado_em").notNull().default(agora),
});

/** Contador por janela de 1 minuto (limite de chamadas das integrações). */
export const limitesApi = sqliteTable("limites_api", {
  chave: text("chave").primaryKey().notNull(),
  janela: integer("janela").notNull(),
  contagem: integer("contagem").notNull().default(0),
});

export const contatosLead = sqliteTable(
  "contatos_lead",
  {
    id: text("id").primaryKey().notNull(),
    lead_id: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    canal: text("canal", { enum: ["ligacao", "reuniao", "demonstracao", "email", "whatsapp", "outro"] }).notNull(),
    produto_id: integer("produto_id").references(() => produtos.id, { onDelete: "set null" }),
    ocorrido_em: text("ocorrido_em").notNull(),
    minutos: integer("minutos"),
    nota: text("nota"),
  },
  (t) => [index("contatos_lead_data_idx").on(t.lead_id, t.ocorrido_em)],
);

/* ── Contratos ───────────────────────────────────────────────────── */

export const STATUS_CONTRATO = ["rascunho", "aguardando", "assinado", "encerrado", "cancelado"] as const;

/** Contrato de um cliente com um produto. `dados` guarda os campos do modelo (JSON). Valores em centavos. */
export const contratos = sqliteTable(
  "contratos",
  {
    id: id(),
    lead_id: integer("lead_id").notNull().references(() => leads.id),
    negocio_id: integer("negocio_id").references(() => negocios.id, { onDelete: "set null" }),
    produto_id: integer("produto_id").notNull().references(() => produtos.id),
    /** Ids dos outros sistemas do mesmo contrato (JSON), além do produto_id. */
    produtos_extra: text("produtos_extra"),
    /** sistemas | academia | combat | govescolar */
    modelo: text("modelo").notNull(),
    status: text("status", { enum: STATUS_CONTRATO }).notNull().default("rascunho"),
    dados: text("dados").notNull(),
    valor_implantacao: integer("valor_implantacao").notNull().default(0),
    valor_mensal: integer("valor_mensal").notNull().default(0),
    inicio: text("inicio"),
    fim_minimo: text("fim_minimo"),
    enviado_em: text("enviado_em"),
    assinado_em: text("assinado_em"),
    created_at: text("created_at").notNull().default(agora),
    atualizado_em: text("atualizado_em").notNull().default(agora),
  },
  (t) => [
    check("contratos_status_check", sql`${t.status} IN (${lista(STATUS_CONTRATO)})`),
    index("contratos_status_idx").on(t.status),
    index("contratos_lead_idx").on(t.lead_id),
  ],
);

/** PDF assinado (gov.br) de cada contrato, em base64. Até ~1,3 MB por arquivo. */
export const contratosArquivos = sqliteTable(
  "contratos_arquivos",
  {
    id: id(),
    contrato_id: integer("contrato_id").notNull().references(() => contratos.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    mime: text("mime").notNull(),
    tamanho: integer("tamanho").notNull(),
    dados: text("dados").notNull(),
    created_at: text("created_at").notNull().default(agora),
  },
  (t) => [uniqueIndex("contratos_arquivos_contrato_idx").on(t.contrato_id)],
);

/**
 * Link rastreável mandado por WhatsApp: um por telefone e destino. O cliente toca em
 * /api/email/clique?w=<token>, o CRM conta o clique e redireciona para o destino.
 */
export const linksWhatsapp = sqliteTable(
  "links_whatsapp",
  {
    token: text("token").primaryKey(),
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    telefone: text("telefone").notNull(),
    destino: text("destino").notNull(),
    criado_em: text("criado_em").notNull().default(agora),
    cliques: integer("cliques").notNull().default(0),
    primeiro_clique_em: text("primeiro_clique_em"),
    ultimo_clique_em: text("ultimo_clique_em"),
  },
  (t) => [
    uniqueIndex("links_whatsapp_telefone_destino_idx").on(t.telefone, t.destino),
    index("links_whatsapp_lead_idx").on(t.lead_id),
  ],
);

/**
 * Fila de prospecção. O lead só nasce na aprovação (idempotente por ref_externa, telefone e e-mail).
 * Cidade fica aqui; no lead ela vai para `municipio` (coluna que já existia).
 */
export const prospectos = sqliteTable(
  "prospectos",
  {
    id: id(),
    ref_externa: text("ref_externa"),
    nome: text("nome"),
    organizacao: text("organizacao").notNull(),
    tipo: text("tipo", { enum: TIPOS_LEAD }).notNull().default("academia"),
    produto: text("produto", { enum: PRODUTOS_ALVO }).notNull(),
    cidade: text("cidade"),
    uf: text("uf"),
    telefone: text("telefone"),
    email: text("email"),
    instagram: text("instagram"),
    site: text("site"),
    maps_url: text("maps_url"),
    fonte: text("fonte"),
    evidencia: text("evidencia"),
    temperatura: text("temperatura"),
    mensagem: text("mensagem"),
    status: text("status", { enum: STATUS_PROSPECTO }).notNull().default("pendente"),
    lead_id: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    negocio_id: integer("negocio_id").references(() => negocios.id, { onDelete: "set null" }),
    criado_em: text("criado_em").notNull().default(agora),
    atualizado_em: text("atualizado_em").notNull().default(agora),
  },
  (t) => [
    check("prospectos_tipo_check", sql`${t.tipo} IN (${lista(TIPOS_LEAD)})`),
    check("prospectos_produto_check", sql`${t.produto} IN (${lista(PRODUTOS_ALVO)})`),
    check("prospectos_status_check", sql`${t.status} IN (${lista(STATUS_PROSPECTO)})`),
    check("prospectos_uf_check", sql`${t.uf} IS NULL OR (length(${t.uf}) = 2 AND ${t.uf} = upper(${t.uf}))`),
    check("prospectos_temperatura_check", sql`${t.temperatura} IS NULL OR ${t.temperatura} IN ('quente', 'morno', 'frio')`),
    uniqueIndex("prospectos_ref_externa_idx").on(t.ref_externa),
    index("prospectos_status_idx").on(t.status, t.produto),
    index("prospectos_uf_idx").on(t.uf, t.cidade),
  ],
);

/**
 * Parcelas / recebimentos de um cliente (e, quando houver, de um negócio).
 * Cada linha tem o próprio valor e vencimento — não precisa dividir o total em partes iguais.
 */
export const parcelas = sqliteTable(
  "parcelas",
  {
    id: id(),
    lead_id: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    negocio_id: integer("negocio_id").references(() => negocios.id, { onDelete: "set null" }),
    valor: integer("valor").notNull(),
    /** 'YYYY-MM-DD'. */
    vencimento: text("vencimento").notNull(),
    status: text("status", { enum: STATUS_PARCELA }).notNull().default("pendente"),
    /** 'YYYY-MM-DD' de quando foi pago. Null enquanto pendente. */
    pago_em: text("pago_em"),
    observacao: text("observacao"),
    created_at: text("created_at").notNull().default(agora),
  },
  (t) => [
    check("parcelas_status_check", sql`${t.status} IN (${lista(STATUS_PARCELA)})`),
    check("parcelas_valor_check", sql`${t.valor} >= 0`),
    check("parcelas_vencimento_check", sql`${t.vencimento} = date(${t.vencimento})`),
    check("parcelas_pago_em_check", sql`${t.pago_em} IS NULL OR ${t.pago_em} = date(${t.pago_em})`),
    index("parcelas_lead_idx").on(t.lead_id),
    index("parcelas_negocio_idx").on(t.negocio_id),
    index("parcelas_vencimento_idx").on(t.vencimento),
  ],
);

/**
 * Custos e despesas da Nuvox.
 * recorrencia: mensal (entra todo mês), anual (valor ÷ 12 no custo mensal) ou avulsa
 * (entra só no mês de `competencia`).
 */
export const custos = sqliteTable(
  "custos",
  {
    id: id(),
    categoria: text("categoria").notNull(),
    descricao: text("descricao").notNull().default(""),
    valor: integer("valor").notNull(),
    recorrencia: text("recorrencia", { enum: RECORRENCIAS_CUSTO }).notNull(),
    ativo: integer("ativo", { mode: "boolean" }).notNull().default(true),
    /** 'YYYY-MM-DD'. Obrigatória na avulsa (define o mês). Nas outras, é só referência. */
    competencia: text("competencia"),
    created_at: text("created_at").notNull().default(agora),
  },
  (t) => [
    check("custos_recorrencia_check", sql`${t.recorrencia} IN (${lista(RECORRENCIAS_CUSTO)})`),
    check("custos_valor_check", sql`${t.valor} >= 0`),
    check("custos_ativo_check", sql`${t.ativo} IN (0, 1)`),
    check("custos_competencia_check", sql`${t.competencia} IS NULL OR ${t.competencia} = date(${t.competencia})`),
    index("custos_ativo_idx").on(t.ativo),
  ],
);

export const funilAcademia = sqliteTable("funil_academia", {
  usuario: text("usuario").primaryKey().notNull(),
  negocio_id: integer("negocio_id").notNull().unique().references(() => negocios.id, { onDelete: "cascade" }),
  teste_ate: text("teste_ate"),
  pago_em: text("pago_em"),
  cancelada: integer("cancelada").notNull(),
  versao: text("versao").notNull(),
});
