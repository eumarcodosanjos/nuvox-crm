/**
 * Prospecção.
 *
 * O assistente envia o lote em POST /api/prospeccao/importar (Service Token do Access,
 * conferido no Worker). Por padrão cada item já é aprovado: lead, negócio na etapa Novo
 * e tarefa de primeiro contato. `aprovar: false` no lote deixa na fila.
 * Reenviar uma ref aprovada não cria outro negócio nem outra tarefa.
 * Ref que ainda está pendente entra de novo e é aprovada.
 * A tela usa /api/prospectos (sem aprovar sozinha): histórico para filtrar e descartar.
 */
import { PRODUTOS_ALVO, TIPOS_LEAD } from "../db/schema.js";
import { UFS } from "../src/lib/opcoes.js";
import type { Prospecto, ResultadoImportacao, ResultadoLote, ResultadoProspecto } from "../src/lib/tipos.js";
import { ErroLimite } from "./central.js";
import { consultar } from "./db.js";
import { ErroValidacao } from "./leads.js";

export class ErroProspeccao extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const LIMITE = 200;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const PRODUTO = new Set<string>(PRODUTOS_ALVO);
const TIPO = new Set<string>(TIPOS_LEAD);
const UF = new Set<string>(UFS);
const NOME_PRODUTO = {
  academia: "Nuvox Academia",
  combat: "Nuvox Combat",
  federacoes: "Nuvox Federações",
} as const;
const TIPO_PADRAO = { academia: "academia", combat: "organizador_evento", federacoes: "federacao" } as const;
type Produto = (typeof PRODUTOS_ALVO)[number];
type Tipo = (typeof TIPOS_LEAD)[number];

const ALIAS: Record<string, string> = {
  nome: "nome", name: "nome", contato: "nome", nome_contato: "nome", nome_do_contato: "nome",
  organizacao: "organizacao", organization: "organizacao", nome_organizacao: "organizacao", nome_da_organizacao: "organizacao",
  tipo: "tipo", type: "tipo",
  produto: "produto", produto_alvo: "produto", product: "produto",
  cidade: "cidade", municipio: "cidade", city: "cidade",
  uf: "uf", estado: "uf", state: "uf",
  telefone: "telefone", whatsapp: "telefone", telefone_whatsapp: "telefone", celular: "telefone", fone: "telefone", phone: "telefone",
  email: "email", e_mail: "email",
  instagram: "instagram", instagram_url: "instagram",
  site: "site", website: "site",
  maps: "maps", maps_url: "maps", google_maps: "maps", google_maps_url: "maps",
  fonte: "fonte", source: "fonte", origem: "fonte",
  evidencia: "evidencia", observacao: "evidencia", observacoes: "evidencia", notes: "evidencia",
  temperatura: "temperatura", temperature: "temperatura",
  mensagem: "mensagem", mensagem_sugerida: "mensagem", primeira_mensagem: "mensagem", mensagem_inicial: "mensagem", message: "mensagem",
  ref: "ref", ref_externa: "ref", id_externo: "ref",
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const chaveCampo = (k: string) => semAcento(k).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function chaveTelefone(bruto: string | null): string | null {
  let d = (bruto ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null;
}

function telefoneDoCrm(bruto: string | null): string | null {
  if (!bruto) return null;
  let d = bruto.replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 || d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
  return null;
}

function slug(s: string) {
  return semAcento(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

async function refAutomatica(p: { organizacao: string; uf: string | null; cidade: string | null; telefone: string | null; email: string | null; instagram: string | null; site: string | null }) {
  const identidade = [p.organizacao, p.uf, p.cidade, chaveTelefone(p.telefone), p.email, p.instagram, p.site].filter(Boolean).join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identidade.toLowerCase()));
  const hex = [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
  const legivel = [slug(p.organizacao), (p.uf ?? "").toLowerCase(), slug(p.cidade ?? "")].filter(Boolean).join("-");
  return `prospeccao:${hex}${legivel ? `:${legivel}` : ""}`.slice(0, 200);
}

function campos(item: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item)) {
    const nome = ALIAS[chaveCampo(k)];
    if (!nome || out[nome] != null && out[nome] !== "") continue;
    out[nome] = v;
  }
  return out;
}

function produtoDe(v: unknown): Produto | null {
  const k = chaveCampo(String(v ?? ""));
  if (!k) return null;
  const hits = (["academia", "combat", "federacoes"] as const).filter((p) => k === p || k.includes(p === "federacoes" ? "feder" : p) || (p === "federacoes" && k.includes("sistema")));
  return hits.length === 1 ? hits[0]! : null;
}

function tipoDe(v: unknown, produto: Produto): { tipo: Tipo | null; erro?: string } {
  if (v == null || v === "") return { tipo: TIPO_PADRAO[produto] };
  const k = chaveCampo(String(v));
  const direto: Record<string, Tipo> = {
    academia: "academia", dojo: "academia", federacao: "federacao", federacoes: "federacao", liga: "federacao",
    organizador_evento: "organizador_evento", organizador: "organizador_evento", evento: "organizador_evento", organizador_de_evento: "organizador_evento",
    prefeitura: "prefeitura", secretaria_educacao: "secretaria_educacao", secretaria: "secretaria_educacao", escola: "escola", outro: "outro",
  };
  if (direto[k]) return { tipo: direto[k]! };
  if (k.includes("feder")) return { tipo: "federacao" };
  if (k.includes("dojo") || k.includes("academia")) return { tipo: "academia" };
  if (k.includes("event")) return { tipo: "organizador_evento" };
  if (k.includes("prefeit")) return { tipo: "prefeitura" };
  if (k.includes("secret")) return { tipo: "secretaria_educacao" };
  if (k.includes("escol")) return { tipo: "escola" };
  return { tipo: null, erro: "Use academia, federacao, organizador_evento ou outro." };
}

function temperaturaDe(v: unknown): { temperatura: "quente" | "morno" | "frio" | null; erro?: string } {
  if (v == null || v === "") return { temperatura: null };
  const k = chaveCampo(String(v));
  if (k === "quente" || k === "hot") return { temperatura: "quente" };
  if (k === "morno" || k === "morna" || k === "warm") return { temperatura: "morno" };
  if (k === "frio" || k === "fria" || k === "cold") return { temperatura: "frio" };
  return { temperatura: null, erro: "Use quente, morno ou frio." };
}

function origemDe(fonte: string | null, instagram: string | null): "whatsapp" | "instagram" | "indicacao" | "site" | "outro" {
  const f = semAcento(fonte ?? "");
  if (f.includes("whatsapp")) return "whatsapp";
  if (f.includes("instagram") || f.includes("insta")) return "instagram";
  if (f.includes("indica")) return "indicacao";
  if (f.includes("site") || f.includes("web")) return "site";
  if (instagram && !f.includes("maps") && !f.includes("feder")) return "instagram";
  return "outro";
}

function urlLeve(v: unknown, max: number) {
  const t = texto(v, max);
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith("www.")) return `https://${t}`;
  return t;
}

type Valor = {
  ref: string;
  nome: string | null;
  organizacao: string;
  tipo: Tipo;
  produto: Produto;
  cidade: string | null;
  uf: string | null;
  telefone: string | null;
  email: string | null;
  instagram: string | null;
  site: string | null;
  maps: string | null;
  fonte: string | null;
  evidencia: string | null;
  temperatura: "quente" | "morno" | "frio" | null;
  mensagem: string | null;
};

async function normalizar(item: unknown, refInformada?: string | null): Promise<{ valor: Valor } | { erros: Record<string, string>; ref: string | null }> {
  if (!item || typeof item !== "object" || Array.isArray(item)) return { erros: { item: "Cada item precisa ser um objeto." }, ref: null };
  const c = campos(item as Record<string, unknown>);
  const erros: Record<string, string> = {};
  const produto = produtoDe(c.produto);
  if (!produto) erros.produto = "Use academia, combat ou federacoes.";
  const tipo = produto ? tipoDe(c.tipo, produto) : { tipo: null as Tipo | null };
  if (produto && tipo.erro) erros.tipo = tipo.erro;
  if (produto && !tipo.tipo) erros.tipo = tipo.erro ?? "Tipo inválido.";
  let organizacao = texto(c.organizacao, 160);
  let nome = texto(c.nome, 160);
  if (!organizacao && nome) {
    organizacao = nome;
    nome = null;
  }
  if (!organizacao) erros.organizacao = "Obrigatória.";
  const emailBruto = texto(c.email, 200);
  const email = emailBruto ? emailBruto.toLowerCase() : null;
  if (email && !EMAIL.test(email)) erros.email = "E-mail inválido.";
  const telefoneBruto = texto(c.telefone, 40);
  const telefone = telefoneBruto ? telefoneDoCrm(telefoneBruto) : null;
  if (telefoneBruto && !telefone) erros.telefone = "Telefone inválido (use DDD + número).";
  const ufBruta = texto(c.uf, 2);
  const uf = ufBruta ? ufBruta.toUpperCase() : null;
  if (uf && !UF.has(uf)) erros.uf = "Use a sigla, ex.: SC.";
  const temp = temperaturaDe(c.temperatura);
  if (temp.erro) erros.temperatura = temp.erro;
  let ref = texto(refInformada ?? c.ref, 200);
  if (ref?.startsWith("central:")) erros.ref = 'O prefixo "central:" é da Central Nuvox.';
  if (Object.keys(erros).length || !produto || !tipo.tipo || !organizacao) return { erros, ref };
  if (!ref) {
    ref = await refAutomatica({
      organizacao, uf, cidade: texto(c.cidade, 80), telefone, email,
      instagram: texto(c.instagram, 300), site: urlLeve(c.site, 500),
    });
  }
  if (!TIPO.has(tipo.tipo) || !PRODUTO.has(produto)) return { erros: { item: "Valor fora da lista." }, ref };
  return {
    valor: {
      ref, nome, organizacao, tipo: tipo.tipo, produto, cidade: texto(c.cidade, 80), uf, telefone, email,
      instagram: texto(c.instagram, 300), site: urlLeve(c.site, 500), maps: urlLeve(c.maps, 500),
      fonte: texto(c.fonte, 200), evidencia: texto(c.evidencia, 2000), temperatura: temp.temperatura,
      mensagem: texto(c.mensagem, 2000),
    },
  };
}

type Linha = {
  id: number;
  ref: string | null;
  nome: string | null;
  organizacao: string;
  tipo: Tipo;
  produto: Produto;
  cidade: string | null;
  uf: string | null;
  telefone: string | null;
  email: string | null;
  instagram: string | null;
  site: string | null;
  maps: string | null;
  fonte: string | null;
  evidencia: string | null;
  temperatura: "quente" | "morno" | "frio" | null;
  mensagem: string | null;
  status: "pendente" | "aprovado" | "descartado";
  lead_id: number | null;
  negocio_id: number | null;
  criado_em: string;
};

const COLUNAS = `id, ref_externa AS ref, nome, organizacao, tipo, produto, cidade, uf, telefone, email,
  instagram, site, maps_url AS maps, fonte, evidencia, temperatura, mensagem, status, lead_id, negocio_id, criado_em`;

async function porRef(ref: string) {
  const [linha] = await consultar<Linha>(`SELECT ${COLUNAS} FROM prospectos WHERE ref_externa = ?`, [ref]);
  return linha ?? null;
}

async function porId(id: number) {
  const [linha] = await consultar<Linha>(`SELECT ${COLUNAS} FROM prospectos WHERE id = ?`, [id]);
  return linha ?? null;
}

function fundir(novo: string | null, antigo: string | null) {
  return novo ?? antigo;
}

async function gravarValor(valor: Valor, existente: Linha | null, reabrir: boolean): Promise<ResultadoProspecto> {
  const base = existente;
  const nome = fundir(valor.nome, base?.nome ?? null);
  const cidade = fundir(valor.cidade, base?.cidade ?? null);
  const uf = fundir(valor.uf, base?.uf ?? null);
  const telefone = fundir(valor.telefone, base?.telefone ?? null);
  const email = fundir(valor.email, base?.email ?? null);
  const instagram = fundir(valor.instagram, base?.instagram ?? null);
  const site = fundir(valor.site, base?.site ?? null);
  const maps = fundir(valor.maps, base?.maps ?? null);
  const fonte = fundir(valor.fonte, base?.fonte ?? null);
  const evidencia = fundir(valor.evidencia, base?.evidencia ?? null);
  const temperatura = valor.temperatura ?? base?.temperatura ?? null;
  const mensagem = fundir(valor.mensagem, base?.mensagem ?? null);
  const agora = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
  if (!base) {
    const [novo] = await consultar<{ id: number }>(
      `INSERT INTO prospectos (ref_externa, nome, organizacao, tipo, produto, cidade, uf, telefone, email, instagram, site, maps_url, fonte, evidencia, temperatura, mensagem)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [valor.ref, nome, valor.organizacao, valor.tipo, valor.produto, cidade, uf, telefone, email, instagram, site, maps, fonte, evidencia, temperatura, mensagem],
    );
    return { status: "criado", id: novo!.id, ref: valor.ref };
  }
  await consultar(
    `UPDATE prospectos SET nome = ?, organizacao = ?, tipo = ?, produto = ?, cidade = ?, uf = ?, telefone = ?, email = ?,
      instagram = ?, site = ?, maps_url = ?, fonte = ?, evidencia = ?, temperatura = ?, mensagem = ?,
      status = CASE WHEN ? = 1 THEN 'pendente' ELSE status END, atualizado_em = ${agora} WHERE id = ?`,
    [nome, valor.organizacao, valor.tipo, valor.produto, cidade, uf, telefone, email, instagram, site, maps, fonte, evidencia, temperatura, mensagem, reabrir ? 1 : 0, base.id],
  );
  return { status: "atualizado", id: base.id, ref: valor.ref, lead_id: reabrir ? null : base.lead_id, negocio_id: reabrir ? null : base.negocio_id };
}

async function salvarItem(item: unknown): Promise<ResultadoProspecto> {
  const norm = await normalizar(item);
  if ("erros" in norm) return { status: "erro", ref: norm.ref, erros: norm.erros };
  const valor = norm.valor;
  const existente = await porRef(valor.ref);
  if (existente?.status === "aprovado" && existente.lead_id) {
    return { status: "ja_aprovado", id: existente.id, ref: valor.ref, lead_id: existente.lead_id, negocio_id: existente.negocio_id };
  }
  if (existente?.status === "descartado") return { status: "descartado", id: existente.id, ref: valor.ref };
  try {
    return await gravarValor(valor, existente, existente?.status === "aprovado" && !existente.lead_id);
  } catch (e) {
    const deNovo = await porRef(valor.ref);
    if (!deNovo) throw e;
    if (deNovo.status === "aprovado" && deNovo.lead_id) return { status: "ja_aprovado", id: deNovo.id, ref: valor.ref, lead_id: deNovo.lead_id, negocio_id: deNovo.negocio_id };
    if (deNovo.status === "descartado") return { status: "descartado", id: deNovo.id, ref: valor.ref };
    return gravarValor(valor, deNovo, deNovo.status === "aprovado" && !deNovo.lead_id);
  }
}

function extrairItens(corpo: unknown): unknown[] {
  if (Array.isArray(corpo)) return corpo;
  if (corpo && typeof corpo === "object") {
    const c = corpo as Record<string, unknown>;
    if (Array.isArray(c.itens)) return c.itens;
    if (Array.isArray(c.prospectos)) return c.prospectos;
    if ("organizacao" in c || "produto" in c || "ref" in c) return [corpo];
  }
  throw new ErroValidacao({ itens: "Envie { itens: [...] } ou um array." });
}

async function contarItens(n: number) {
  const janela = Math.floor(Date.now() / 60_000);
  const [r] = await consultar<{ contagem: number }>(
    `INSERT INTO limites_api (chave, janela, contagem) VALUES ('prospeccao', ?, ?)
     ON CONFLICT (chave) DO UPDATE SET
       contagem = CASE WHEN limites_api.janela = excluded.janela THEN limites_api.contagem + excluded.contagem ELSE excluded.contagem END,
       janela = excluded.janela
     RETURNING contagem`,
    [janela, n],
  );
  if ((r?.contagem ?? 0) > LIMITE) throw new ErroLimite("Limite de 200 prospectos por minuto. Tente no próximo minuto.");
}

/** Assistente aprova sozinho. `aprovar: false` no corpo deixa na fila. A tela não manda o flag. */
function deveAprovar(corpo: unknown, externo: boolean) {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return externo;
  const flag = (corpo as { aprovar?: unknown }).aprovar;
  if (flag === false) return false;
  if (flag === true) return true;
  return externo;
}

function resumoImportacao(recebidos: number, itens: ResultadoProspecto[], auto: boolean): ResultadoImportacao {
  const criados = itens.filter((i) => i.status === "criado").length;
  const atualizados = itens.filter((i) => i.status === "atualizado").length;
  return {
    recebidos,
    criados,
    aprovados: auto ? criados + atualizados : 0,
    atualizados,
    inalterados: itens.filter((i) => i.status === "ja_aprovado" || i.status === "descartado").length,
    erros: itens.filter((i) => i.status === "erro").length,
    itens,
  };
}

export async function importar(corpo: unknown, opcoes?: { externo?: boolean }): Promise<ResultadoImportacao> {
  const lista = extrairItens(corpo);
  if (!lista.length) throw new ErroValidacao({ itens: "Envie pelo menos um prospecto." });
  if (lista.length > LIMITE) throw new ErroValidacao({ itens: "No máximo 200 prospectos por envio." });
  if (opcoes?.externo) await contarItens(lista.length);
  const auto = deveAprovar(corpo, !!opcoes?.externo);
  const leads = auto ? await carregarLeads() : [];
  const produtoId = auto ? await mapaProdutos() : null;
  const itens: ResultadoProspecto[] = [];
  for (const item of lista) {
    const salvo = await salvarItem(item);
    if (auto && salvo.id && (salvo.status === "criado" || salvo.status === "atualizado")) {
      itens.push(await aprovarUm(salvo.id, leads, produtoId!));
    } else itens.push(salvo);
  }
  return resumoImportacao(lista.length, itens, auto);
}

type LeadChave = {
  id: number;
  nome: string;
  organizacao: string | null;
  email: string | null;
  telefone: string | null;
  observacoes: string | null;
  municipio: string | null;
  uf: string | null;
  temperatura: string | null;
  fonte: string | null;
  ref_externa: string | null;
  instagram: string | null;
  produto_alvo: string | null;
  mensagem_sugerida: string | null;
  chaveTel: string | null;
};

async function carregarLeads(): Promise<LeadChave[]> {
  const linhas = await consultar<Omit<LeadChave, "chaveTel">>(
    `SELECT id, nome, organizacao, email, telefone, observacoes, municipio, uf, temperatura, fonte, ref_externa, instagram, produto_alvo, mensagem_sugerida
       FROM leads ORDER BY id`,
  );
  return linhas.map((l) => ({ ...l, email: l.email?.trim().toLowerCase() ?? null, chaveTel: chaveTelefone(l.telefone) }));
}

function acharLead(leads: LeadChave[], p: { ref: string; email: string | null; telefone: string | null }) {
  const porRef = leads.find((l) => l.ref_externa === p.ref);
  if (porRef) return { lead: porRef, por: "ref" as const };
  const tel = chaveTelefone(p.telefone);
  if (tel) {
    const porTel = leads.find((l) => l.chaveTel === tel);
    if (porTel) return { lead: porTel, por: "telefone" as const };
  }
  if (p.email) {
    const porEmail = leads.find((l) => l.email === p.email);
    if (porEmail) return { lead: porEmail, por: "email" as const };
  }
  return null;
}

function proximoContato(agora = Date.now()) {
  const local = new Date(agora - 3 * 60 * 60 * 1000);
  const dia = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1));
  const semana = dia.getUTCDay();
  const pulo = semana === 6 ? 2 : semana === 0 ? 1 : 0;
  const util = new Date(dia.getTime() + pulo * 86_400_000);
  return new Date(Date.UTC(util.getUTCFullYear(), util.getUTCMonth(), util.getUTCDate(), 13, 0, 0)).toISOString();
}

async function mapaProdutos() {
  const linhas = await consultar<{ id: number; nome: string }>(`SELECT id, nome FROM produtos`);
  const mapa = new Map(linhas.map((l) => [l.nome, l.id]));
  return (produto: Produto) => mapa.get(NOME_PRODUTO[produto]) ?? null;
}

function nota(p: Linha) {
  return [
    `[prospeccao ${p.ref}]`,
    p.fonte && `Fonte: ${p.fonte}`,
    p.evidencia,
    p.instagram && `Instagram: ${p.instagram}`,
    p.site && `Site: ${p.site}`,
    p.maps && `Maps: ${p.maps}`,
  ].filter(Boolean).join("\n");
}

async function garantirLead(p: Linha, leads: LeadChave[]) {
  const achado = acharLead(leads, { ref: p.ref!, email: p.email, telefone: p.telefone });
  if (!achado) {
    const obs = nota(p);
    const [novo] = await consultar<{ id: number }>(
      `INSERT INTO leads (nome, organizacao, tipo, origem, telefone, email, observacoes, municipio, uf, temperatura, ref_externa, fonte, instagram, produto_alvo, mensagem_sugerida)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [p.nome || p.organizacao, p.organizacao, p.tipo, origemDe(p.fonte, p.instagram), p.telefone, p.email, obs || null, p.cidade, p.uf, p.temperatura, p.ref, p.fonte, p.instagram, p.produto, p.mensagem],
    );
    const lead: LeadChave = {
      id: novo!.id, nome: p.nome || p.organizacao, organizacao: p.organizacao, email: p.email, telefone: p.telefone,
      observacoes: obs || null, municipio: p.cidade, uf: p.uf, temperatura: p.temperatura, fonte: p.fonte, ref_externa: p.ref,
      instagram: p.instagram, produto_alvo: p.produto, mensagem_sugerida: p.mensagem, chaveTel: chaveTelefone(p.telefone),
    };
    leads.push(lead);
    return { lead, por: null, novo: true };
  }
  const lead = achado.lead;
  const sets: string[] = [];
  const valores: (string | null)[] = [];
  const completar = (campo: string, atual: string | null | undefined, novo: string | null) => {
    if ((atual == null || atual === "") && novo) {
      sets.push(`${campo} = ?`);
      valores.push(novo);
    }
  };
  completar("email", lead.email, p.email);
  completar("telefone", lead.telefone, p.telefone);
  completar("organizacao", lead.organizacao, p.organizacao);
  completar("municipio", lead.municipio, p.cidade);
  completar("uf", lead.uf, p.uf);
  completar("instagram", lead.instagram, p.instagram);
  completar("produto_alvo", lead.produto_alvo, p.produto);
  completar("mensagem_sugerida", lead.mensagem_sugerida, p.mensagem);
  completar("fonte", lead.fonte, p.fonte);
  completar("temperatura", lead.temperatura, p.temperatura);
  completar("ref_externa", lead.ref_externa, p.ref);
  if (p.nome && (lead.nome === lead.organizacao || !lead.nome) && lead.nome !== p.nome) {
    sets.push("nome = ?");
    valores.push(p.nome);
  }
  const bloco = nota(p);
  if (bloco && !lead.observacoes?.includes(`[prospeccao ${p.ref}]`)) {
    const obs = [lead.observacoes, bloco].filter(Boolean).join("\n\n").slice(0, 20000);
    sets.push("observacoes = ?");
    valores.push(obs);
    lead.observacoes = obs;
  }
  if (sets.length) await consultar(`UPDATE leads SET ${sets.join(", ")} WHERE id = ?`, [...valores, lead.id]);
  if (!lead.ref_externa && p.ref) lead.ref_externa = p.ref;
  if (!lead.chaveTel && p.telefone) lead.chaveTel = chaveTelefone(p.telefone);
  if (!lead.email && p.email) lead.email = p.email;
  return { lead, por: achado.por, novo: false };
}

async function garantirNegocio(leadId: number, produtoId: number) {
  // Negócio aberto segue onde está. Perdido ou fechado não conta: abre um novo na etapa Novo.
  const [atual] = await consultar<{ id: number }>(
    `SELECT id FROM negocios WHERE lead_id = ? AND produto_id = ? AND etapa NOT IN ('perdido', 'fechado')
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId, produtoId],
  );
  if (atual) return atual.id;
  const [novo] = await consultar<{ id: number }>(
    `INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo') RETURNING id`,
    [leadId, produtoId],
  );
  return novo!.id;
}

async function garantirTarefa(p: Linha, leadId: number, negocioId: number) {
  const ref = `prospeccao:tarefa:${p.ref}`;
  const [mesma] = await consultar<{ id: number }>(`SELECT id FROM tarefas WHERE ref_externa = ?`, [ref]);
  if (mesma) return mesma.id;
  const [aberta] = await consultar<{ id: number }>(
    `SELECT id FROM tarefas WHERE concluida = 0 AND ref_externa LIKE 'prospeccao:tarefa:%'
       AND (lead_id = ? OR negocio_id IN (SELECT id FROM negocios WHERE lead_id = ?)) LIMIT 1`,
    [leadId, leadId],
  );
  if (aberta) return aberta.id;
  const canal = p.telefone ? "whatsapp" : p.email ? "email" : "ligacao";
  const [t] = await consultar<{ id: number }>(
    `INSERT INTO tarefas (negocio_id, lead_id, titulo, descricao, canal, data_hora, ref_externa) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [negocioId, leadId, `Primeiro contato · ${p.organizacao}`.slice(0, 140), p.mensagem, canal, proximoContato(), ref],
  );
  return t!.id;
}

async function aprovarUm(id: number, leads: LeadChave[], produtoId: (p: Produto) => number | null): Promise<ResultadoProspecto> {
  const p = await porId(id);
  if (!p) return { id, status: "erro", erro: "Não encontrado." };
  if (p.status === "aprovado" && p.lead_id) {
    return { id, ref: p.ref, status: "ja_aprovado", lead_id: p.lead_id, negocio_id: p.negocio_id };
  }
  if (!p.ref) return { id, status: "erro", erro: "Prospecto sem referência." };
  const idProduto = produtoId(p.produto);
  if (!idProduto) return { id, ref: p.ref, status: "erro", erro: `Produto ${NOME_PRODUTO[p.produto]} não está cadastrado.` };
  const { lead, por, novo } = await garantirLead(p, leads);
  const negocioId = await garantirNegocio(lead.id, idProduto);
  const tarefaId = await garantirTarefa(p, lead.id, negocioId);
  await consultar(
    `UPDATE prospectos SET status = 'aprovado', lead_id = ?, negocio_id = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    [lead.id, negocioId, id],
  );
  return { id, ref: p.ref, status: novo ? "criado" : "atualizado", lead_id: lead.id, negocio_id: negocioId, tarefa_id: tarefaId, duplicata: por };
}

function lerIds(corpo: unknown) {
  const ids = (corpo as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || !ids.length) throw new ErroValidacao({ ids: "Informe os prospectos." });
  if (ids.length > LIMITE) throw new ErroValidacao({ ids: "No máximo 200 por vez." });
  const vistos = new Set<number>();
  const saida: number[] = [];
  for (const item of ids) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 1) throw new ErroValidacao({ ids: "Id inválido." });
    if (!vistos.has(n)) {
      vistos.add(n);
      saida.push(n);
    }
  }
  return saida;
}

export async function aprovar(corpo: unknown): Promise<ResultadoLote> {
  const ids = lerIds(corpo);
  const leads = await carregarLeads();
  const produtoId = await mapaProdutos();
  const resultados: ResultadoProspecto[] = [];
  for (const id of ids) resultados.push(await aprovarUm(id, leads, produtoId));
  return { resultados };
}

export async function descartar(corpo: unknown): Promise<ResultadoLote> {
  const ids = lerIds(corpo);
  const resultados: ResultadoProspecto[] = [];
  for (const id of ids) {
    const p = await porId(id);
    if (!p) {
      resultados.push({ id, status: "erro", erro: "Não encontrado." });
      continue;
    }
    if (p.status === "aprovado") {
      resultados.push({ id, ref: p.ref, status: "erro", erro: "Já aprovado. O lead continua no CRM." });
      continue;
    }
    if (p.status !== "descartado") {
      await consultar(`UPDATE prospectos SET status = 'descartado', atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, [id]);
    }
    resultados.push({ id, ref: p.ref, status: "descartado" });
  }
  return { resultados };
}

function expor(p: Linha, duplicata: Prospecto["duplicata"]): Prospecto {
  return { ...p, duplicata };
}

export async function listar(url: URL) {
  const produto = texto(url.searchParams.get("produto"), 40);
  const uf = texto(url.searchParams.get("uf"), 2)?.toUpperCase() ?? null;
  const cidade = texto(url.searchParams.get("cidade"), 80);
  const fonte = texto(url.searchParams.get("fonte"), 200);
  const status = texto(url.searchParams.get("status"), 20);
  const linhas = await consultar<Linha>(
    `SELECT ${COLUNAS} FROM prospectos
      WHERE (? IS NULL OR produto = ?) AND (? IS NULL OR uf = ?) AND (? IS NULL OR fonte = ?) AND (? IS NULL OR status = ?)
      ORDER BY CASE status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
               CASE temperatura WHEN 'quente' THEN 0 WHEN 'morno' THEN 1 WHEN 'frio' THEN 2 ELSE 3 END, id DESC
      LIMIT 1000`,
    [produto, produto, uf, uf, fonte, fonte, status, status],
  );
  const filtradas = cidade ? linhas.filter((l) => semAcento(l.cidade ?? "").includes(semAcento(cidade))) : linhas;
  const leads = filtradas.length ? await carregarLeads() : [];
  const itens = filtradas.map((p) => expor(p, p.status === "aprovado" && p.lead_id ? null : (() => {
    const a = acharLead(leads, { ref: p.ref ?? "", email: p.email, telefone: p.telefone });
    return a ? { lead_id: a.lead.id, nome: a.lead.nome, por: a.por } : null;
  })()));
  const fontes = await consultar<{ fonte: string }>(`SELECT DISTINCT fonte FROM prospectos WHERE fonte IS NOT NULL AND trim(fonte) <> '' ORDER BY fonte`);
  const contagens = await consultar<{ status: string; n: number }>(`SELECT status, count(*) AS n FROM prospectos GROUP BY status`);
  const totais = { pendente: 0, aprovado: 0, descartado: 0 };
  for (const c of contagens) if (c.status in totais) totais[c.status as keyof typeof totais] = c.n;
  return { itens, fontes: fontes.map((f) => f.fonte), totais };
}

export async function atualizar(id: number, corpo: unknown): Promise<Prospecto> {
  const atual = await porId(id);
  if (!atual) throw new ErroProspeccao("Prospecto não encontrado.", 404);
  const c = (corpo ?? {}) as Record<string, unknown>;
  if (atual.status === "aprovado") {
    if (!("mensagem" in c) && !("mensagem_sugerida" in c)) throw new ErroValidacao({ mensagem: "No prospecto aprovado, só a mensagem pode ser editada." });
    const mensagem = texto(c.mensagem ?? c.mensagem_sugerida, 2000);
    await consultar(`UPDATE prospectos SET mensagem = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, [mensagem, id]);
    if (atual.lead_id) await consultar(`UPDATE leads SET mensagem_sugerida = ? WHERE id = ?`, [mensagem, atual.lead_id]);
    if (atual.ref) {
      await consultar(`UPDATE tarefas SET descricao = ? WHERE ref_externa = ? AND concluida = 0`, [mensagem, `prospeccao:tarefa:${atual.ref}`]);
    }
  } else {
    const norm = await normalizar({ ...atual, maps: atual.maps, ref: atual.ref, ...c }, atual.ref);
    if ("erros" in norm) throw new ErroValidacao(norm.erros);
    await gravarValor(norm.valor, atual, false);
  }
  const salvo = await porId(id);
  if (!salvo) throw new ErroProspeccao("Prospecto não encontrado.", 404);
  const leads = await carregarLeads();
  const a = salvo.status === "aprovado" && salvo.lead_id ? null : acharLead(leads, { ref: salvo.ref ?? "", email: salvo.email, telefone: salvo.telefone });
  return expor(salvo, a ? { lead_id: a.lead.id, nome: a.lead.nome, por: a.por } : null);
}
