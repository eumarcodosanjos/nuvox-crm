/**
 * Tipos TypeScript gerados a partir do schema (db/schema.ts) via Drizzle.
 * Não edite à mão: altere o schema e rode `npm run db:gerar`.
 */
import type {
  CARGOS,
  REDES_ENSINO,
  CANAIS,
  ETAPAS,
  ORIGENS,
  STATUS_PROPOSTA,
  TIPOS_LEAD,
  leads,
  licencas,
  metas,
  negocios,
  produtos,
  propostas,
  tarefas,
} from "../../db/schema";

export type Produto = typeof produtos.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Negocio = typeof negocios.$inferSelect;
export type Proposta = typeof propostas.$inferSelect;
export type Tarefa = typeof tarefas.$inferSelect;
export type Licenca = typeof licencas.$inferSelect;
export type Meta = typeof metas.$inferSelect;

export type Etapa = (typeof ETAPAS)[number];
export type Origem = (typeof ORIGENS)[number];
export type TipoLead = (typeof TIPOS_LEAD)[number];
export type StatusProposta = (typeof STATUS_PROPOSTA)[number];
export type Canal = (typeof CANAIS)[number];
export type NomeProduto = Produto["nome"];
export type Cargo = (typeof CARGOS)[number];
export type RedeEnsino = (typeof REDES_ENSINO)[number];

export type Periodo = "hoje" | "semana" | "mes" | "ano";

/* ── Respostas da API do Dashboard ──────────────────────────────── */

export type TipoDetalheIndicador = "recorrente" | "fechado" | "implantacoes";

/** Uma linha da lista "quem compõe este número" do Dashboard. */
export interface ItemDetalheIndicador {
  leadId: number;
  nome: string;
  organizacao: string | null;
  produto: string;
  produtoCor: string;
  /** Centavos: mensalidade, valor do negócio ou valor da implantação, conforme o indicador. */
  valor: number;
  /** Explica de onde vem o valor ("mensal", "implantação + 12× mensal"). */
  composicao: string;
  /** ISO: início da licença ou data do fechamento. */
  data: string | null;
}

export interface DetalheIndicador {
  tipo: TipoDetalheIndicador;
  total: number;
  itens: ItemDetalheIndicador[];
}

export interface DashboardKpis {
  receitaRecorrente: { valor: number; clientes: number };
  /** Equivalente mensal dos custos ativos. Avulsa só entra no mês da competência. */
  custoMensal: { valor: number; recorrente: number; avulsas: number };
  /** receita recorrente − custo mensal. */
  resultadoLiquido: number;
  pipelineAberto: { valor: number; negocios: number };
  /** Implantação + avulso dos negócios fechados no período. Sem a mensalidade. */
  fechadoPeriodo: { valor: number; negocios: number };
  meta: { valor: number | null; fechadoMes: number; percentual: number | null };
  implantacoes: { quantidade: number; valor: number };
}

export type StatusParcela = "pendente" | "pago";
export type RecorrenciaCusto = "mensal" | "anual" | "avulsa";

export interface ParcelaRecebimento {
  id: number;
  leadId: number;
  leadNome: string;
  organizacao: string | null;
  negocioId: number | null;
  produto: string | null;
  valor: number;
  vencimento: string;
  status: StatusParcela;
  pagoEm: string | null;
  observacao: string | null;
}

export interface ParcelasResposta {
  parcelas: ParcelaRecebimento[];
  totais: { pendente: number; pago: number; quantidade: number };
}

export interface CustoDespesa {
  id: number;
  categoria: string;
  descricao: string;
  valor: number;
  recorrencia: RecorrenciaCusto;
  ativo: boolean;
  competencia: string | null;
  /** O que este custo soma no card "Custo mensal" do mês corrente. */
  equivalenteMensal: number;
}

export interface CustosResposta {
  custos: CustoDespesa[];
  resumo: { mes: string; valor: number; recorrente: number; avulsas: number };
}

/* ── Leads ──────────────────────────────────────────────────────── */

export interface NegocioLead {
  id: number;
  etapa: Etapa;
  valor: number;
  produtoId: number;
  produto: NomeProduto;
  produtoCor: string;
}

/** Lead na lista, com o negócio mais recente e o mais recente de cada produto. */
export interface LeadLista {
  id: number;
  nome: string;
  organizacao: string | null;
  tipo: TipoLead;
  origem: Origem;
  telefone: string | null;
  email: string | null;
  municipio: string | null;
  uf: string | null;
  criadoEm: string;
  /**
   * Esporte lido de organização, nome ou observações (ex.: "karate").
   * `null` quando o texto não diz a modalidade.
   */
  modalidade: string | null;
  /** Telefone da conversa do WhatsApp com a Nuvox (formato da Meta), se já houve mensagem. */
  conversaWhatsapp: string | null;
  negocio: NegocioLead | null;
  negocios?: NegocioLead[];
}

/** Corpo do POST /api/leads. Valores em centavos. */
export interface NovoLead {
  nome: string;
  organizacao?: string | null;
  tipo: TipoLead;
  origem: Origem;
  telefone?: string | null;
  email?: string | null;
  observacoes?: string | null;
  municipio?: string | null;
  uf?: string | null;
  cargo_contato?: Cargo | null;
  rede_ensino?: RedeEnsino | null;
  qtd_escolas?: number | null;
  qtd_alunos?: number | null;
  negocio: {
    produto_id: number;
    etapa: Exclude<Etapa, "perdido">;
    valor_implantacao: number;
    valor_mensal: number;
    valor_avulso: number;
  };
}

/** Corpo do PATCH /api/leads/:id: os mesmos campos do cadastro, e a etapa pode ser "perdido". */
export type LeadEdicao = Omit<NovoLead, "negocio"> & {
  negocioId?: number | null;
  etapaOriginal?: Etapa | null;
  negocio: Omit<NovoLead["negocio"], "etapa"> & { etapa: Etapa };
};

/** GET /api/leads/:id: tudo o que o formulário de edição precisa. */
export interface LeadDetalhe extends Omit<LeadEdicao, "negocio"> {
  id: number;
  criadoEm: string;
  temperatura: Temperatura | null;
  /** De onde veio, em texto livre (ex.: "Baixou o placar · Nuvox Combat"). */
  fonte?: string | null;
  /** Entrou pela Central Nuvox. */
  viaCentral?: boolean;
  /** Telefone da conversa do WhatsApp com a Nuvox (formato da Meta), se já houve mensagem. */
  conversaWhatsapp: string | null;
  negocio: (LeadEdicao["negocio"] & { id: number }) | null;
}

/* ── Pipeline (kanban) ──────────────────────────────────────────── */

export interface ProdutoResumo {
  id: number;
  nome: NomeProduto;
  /** Cor de identidade do produto (hex). */
  cor: string;
  modeloCobranca: string;
}

export interface NegocioPipeline {
  statusAcademia?: "Em teste" | "Pagamento confirmado" | "Cancelada" | null;
  id: number;
  leadId: number;
  /** Telefone do lead, como cadastrado. */
  telefone: string | null;
  temperatura: Temperatura | null;
  /** Telefone da conversa do WhatsApp com a Nuvox (formato da Meta), se já houve mensagem. */
  conversaWhatsapp: string | null;
  etapa: Etapa;
  leadNome: string;
  organizacao: string | null;
  produtoId: number;
  produto: NomeProduto;
  produtoCor: string;
  valor: number;
  criadoEm: string;
  fechadoEm: string | null;
  proximaTarefa: { titulo: string; dataHora: string } | null;
}

export interface FunilEtapa {
  etapa: Exclude<Etapa, "perdido">;
  quantidade: number;
  valor: number;
}

export interface FunilResposta {
  etapas: FunilEtapa[];
  conversao: number | null;
  cicloMedioDias: number | null;
  ticketMedio: number | null;
  produtos: (ProdutoResumo & { valorAberto: number; negocios: number })[];
}

export interface PropostaVencendo {
  id: number;
  venceEm: string;
  diasRestantes: number;
  leadNome: string;
  organizacao: string | null;
  produto: NomeProduto;
  produtoCor: string;
  valor: number;
}

export interface TarefaHoje {
  id: number;
  titulo: string;
  canal: Canal;
  dataHora: string;
  concluida: boolean;
  /** Cor do produto do negócio ligado à tarefa (null se a tarefa não tem negócio). */
  produtoCor: string | null;
  /** Lead e organização do negócio ligado (null se a tarefa não tem negócio). */
  leadNome: string | null;
  organizacao: string | null;
}

export interface OrigemLeads {
  origem: Origem;
  quantidade: number;
}

/* ── WhatsApp ───────────────────────────────────────────────────── */

export type StatusWhatsapp = "recebida" | "enviada" | "entregue" | "lida" | "falhou";

export interface MensagemWhatsapp {
  id: number;
  temMidia?: boolean;
  direcao: "entrada" | "saida";
  /** text, image, audio, document… */
  tipo: string;
  texto: string | null;
  status: StatusWhatsapp;
  erro: string | null;
  criadoEm: string;
  /** 'agente' quando o Grok Bot Atendimento enviou. Ausente ou null nas outras. */
  origem?: "agente" | null;
  /** Só na resposta do envio de modelo: número em que a Meta entregou (pode vir sem o 9º dígito). */
  telefone?: string;
}

/** Resposta sugerida pelo Grok Bot, ainda não enviada. */
export interface RascunhoAtendimento {
  texto: string;
  atualizadoEm: string;
}

/** Uma linha da lista de conversas (uma por telefone). */
export interface ConversaWhatsapp {
  /** Só dígitos, com DDI, como a Meta usa (5549999999999). */
  telefone: string;
  telefoneFormatado: string;
  leadId: number | null;
  leadNome: string | null;
  organizacao: string | null;
  /** Produto do negócio mais recente do lead (escolhido no menu ou no CRM). */
  produtoId: number | null;
  produto: string | null;
  produtoCor: string | null;
  ultimaEm: string;
  ultimoTexto: string | null;
  ultimoTipo: string;
  ultimaDirecao: "entrada" | "saida";
  naoLidas: number;
  /** Até quando dá para responder com texto livre (24 h depois da última mensagem do cliente). */
  janelaAteEm: string | null;
  janelaAberta: boolean;
  /** Rascunho do Grok Bot esperando aprovação. Null quando não há. */
  rascunho: RascunhoAtendimento | null;
}

/** Modelo de mensagem aprovado pela Meta (para iniciar conversa fora da janela de 24 h). */
export interface ModeloWhatsapp {
  nome: string;
  idioma: string;
  categoria: string;
  corpo: string;
  /** Quantos campos {{1}}, {{2}}… o corpo tem. */
  variaveis: number;
}

/* ── Fluxo comercial ────────────────────────────────────────────── */

export type Temperatura = "quente" | "morno" | "frio";

export interface RespostaRapida {
  id: number;
  titulo: string;
  texto: string;
  /** null = serve para todos os produtos. */
  produtoId: number | null;
}

/** De onde vem cada {{n}} do modelo numa campanha. */
export type FonteVariavel = "primeiro_nome" | "nome" | "organizacao" | "municipio" | "produto" | `fixo:${string}`;

export interface ResumoCampanha {
  total: number;
  pendentes: number;
  falhas: number;
  enviados: number;
  entregues: number;
  lidos: number;
  responderam: number;
  /** Leads da campanha que já estão em Proposta, Negociação ou Fechado. */
  avancaram: number;
  fechados: number;
}

export interface Campanha extends ResumoCampanha {
  id: number;
  nome: string;
  modelo: string;
  criadaEm: string;
  origemId: number | null;
  /** Produto mais comum entre os destinatários (para a cor na lista). */
  produto: string | null;
  produtoCor: string | null;
}

export interface EnvioCampanha {
  id: number;
  leadId: number | null;
  nome: string;
  telefone: string;
  status: "pendente" | "enviado" | "falhou";
  erro: string | null;
  enviadoEm: string | null;
  entregue: boolean;
  lida: boolean;
  respondeu: boolean;
  etapa: string | null;
  produto: string | null;
  produtoCor: string | null;
}

export interface CampanhaDetalhe extends Campanha {
  corpo: string;
  envios: EnvioCampanha[];
}

/* ── Público (Dashboard) ────────────────────────────────────────── */

export interface PublicoResposta {
  total: number;
  clientes: number;
  conversaram: number;
  contato: { ambos: number; soTelefone: number; soEmail: number; nenhum: number };
  /** Leads sem UF nem DDD reconhecível. */
  semEstado: number;
  /** Leads sem UF cadastrada cujo estado veio do DDD. */
  estadoPeloDdd: number;
  porUf: { uf: string; n: number }[];
  porCidade: { cidade: string; uf: string | null; n: number }[];
  porTipo: { tipo: string; n: number }[];
  porOrigem: { origem: string; n: number }[];
  porTemperatura: { temperatura: string; n: number }[];
  porProduto: { produto: string; cor: string; n: number }[];
}

export type CanalContato = "whatsapp" | "email" | "ligacao" | "reuniao" | "demonstracao" | "outro";

export interface HistoricoLead {
  criadoEm: string;
  temMais: boolean;
  produtos: { id: number; nome: string }[];
  itens: {
    id: string;
    canal: CanalContato | "fechamento" | "tarefa";
    direcao: "entrada" | "saida";
    data: string;
    nota: string | null;
    minutos: number | null;
    status: string;
    produtoId: number | null;
    abriuEm: string | null;
    cliques: number | null;
  }[];
  totais: { canal: CanalContato; contatos: number; minutos: number | null }[];
  fechamentos: { id: number; produto: string; fechadoEm: string; contatos: number; minutos: number | null }[];
  oportunidades: {
    id: number;
    produtoId: number;
    produto: string;
    etapa: Etapa;
    fechadoEm: string | null;
    primeiroContato: string | null;
    contatos: number;
    minutos: number | null;
  }[];
}

/* ── Prospecção ─────────────────────────────────────────────────── */

export type ProdutoAlvo = "academia" | "combat" | "federacoes";
export type StatusProspecto = "pendente" | "aprovado" | "descartado";

export interface Prospecto {
  id: number;
  ref: string | null;
  nome: string | null;
  organizacao: string;
  tipo: TipoLead;
  produto: ProdutoAlvo;
  cidade: string | null;
  uf: string | null;
  telefone: string | null;
  email: string | null;
  instagram: string | null;
  site: string | null;
  maps: string | null;
  fonte: string | null;
  evidencia: string | null;
  temperatura: Temperatura | null;
  mensagem: string | null;
  status: StatusProspecto;
  lead_id: number | null;
  negocio_id: number | null;
  criado_em: string;
  duplicata: { lead_id: number; nome: string; por: "ref" | "telefone" | "email" } | null;
}

export interface ListaProspeccao {
  itens: Prospecto[];
  fontes: string[];
  totais: { pendente: number; aprovado: number; descartado: number };
}

export interface ResultadoProspecto {
  id?: number;
  ref?: string | null;
  status: "criado" | "atualizado" | "ja_aprovado" | "descartado" | "erro";
  lead_id?: number | null;
  negocio_id?: number | null;
  tarefa_id?: number | null;
  duplicata?: "ref" | "telefone" | "email" | null;
  erro?: string;
  erros?: Record<string, string>;
}

export interface ResultadoImportacao {
  recebidos: number;
  /** Leads novos (envio que aprova) ou linhas novas na fila (`aprovar: false`). */
  criados: number;
  /** Prospectos aprovados neste envio. 0 quando o lote fica na fila. */
  aprovados: number;
  atualizados: number;
  inalterados: number;
  erros: number;
  itens: ResultadoProspecto[];
}

export interface ResultadoLote {
  resultados: ResultadoProspecto[];
}
