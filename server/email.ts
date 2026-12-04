/**
 * E-mail pelo Amazon SES (API v2), direto do Worker — sem intermediário.
 *
 * Configuração (Cloudflare → Worker nuvox-crm → Settings):
 *   SES_ACCESS_KEY_ID / SES_SECRET_ACCESS_KEY  (Secrets) — usuário IAM só com permissões de SES
 *   SES_REGION                                 (opcional, padrão sa-east-1 / São Paulo)
 * Remetente (nome e e-mail) fica no banco (configuracoes.email_remetente) e é editado no CRM.
 *
 * Campanhas: um envio por endereço, nunca para quem se descadastrou; envio em lotes pequenos
 * (a tela chama "enviar" até acabar). Todo e-mail leva link de descadastro e o cabeçalho
 * List-Unsubscribe (um clique), exigido por Gmail e Yahoo para envios em massa.
 */
import { AwsClient } from "aws4fetch";
import { variavel } from "./config.js";
import { registrarCliqueWhatsapp } from "./linksWhatsapp.js";
import { consultar } from "./db.js";
import { LOGOS_NUVOX } from "./logosNuvox.js";
import { destaque, editorial, validarConteudo, type ConteudoModelo, type ModeloEmail } from "./emailModelos.js";

export class ErroEmail extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const LOTE = 10;
const MAX_DESTINATARIOS = 500;
const REGIAO_PADRAO = "sa-east-1";
const EMAIL_VALIDO = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

const regiao = () => variavel("SES_REGION")?.trim() || REGIAO_PADRAO;
const normalizar = (email: string) => email.trim().toLowerCase();

function cliente(): AwsClient {
  const accessKeyId = variavel("SES_ACCESS_KEY_ID")?.trim();
  const secretAccessKey = variavel("SES_SECRET_ACCESS_KEY")?.trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new ErroEmail("O envio de e-mail ainda não está configurado: faltam as chaves do Amazon SES na Cloudflare.", 503);
  }
  return new AwsClient({ accessKeyId, secretAccessKey, service: "ses", region: regiao() });
}

/** Chamada à API v2 do SES. Devolve o JSON ou lança ErroEmail com a mensagem da AWS. */
async function ses<T>(metodo: "GET" | "POST", caminho: string, corpo?: unknown): Promise<T> {
  const r = await cliente().fetch(`https://email.${regiao()}.amazonaws.com/v2/email/${caminho}`, {
    method: metodo,
    headers: corpo ? { "content-type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await r.text();
  let dados: unknown = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    /* resposta sem JSON */
  }
  if (!r.ok) {
    const d = (dados ?? {}) as { message?: string; Message?: string };
    const tipo = r.headers.get("x-amzn-errortype")?.split(":")[0] ?? `HTTP ${r.status}`;
    throw new ErroEmail(traduzirErro(tipo, d.message ?? d.Message ?? texto.slice(0, 200)), r.status === 404 ? 404 : 502);
  }
  return dados as T;
}

function traduzirErro(tipo: string, mensagem: string): string {
  if (/UnrecognizedClient|InvalidClientTokenId|SignatureDoesNotMatch/i.test(tipo)) {
    return "A AWS não reconheceu as chaves do SES. Confira SES_ACCESS_KEY_ID e SES_SECRET_ACCESS_KEY na Cloudflare.";
  }
  if (/AccessDenied/i.test(tipo)) return `O usuário da AWS não tem permissão para isso no SES (${mensagem}).`;
  if (/MessageRejected/i.test(tipo) && /not verified/i.test(mensagem)) {
    return "A AWS recusou: endereço não verificado. Enquanto a conta estiver no modo de teste (sandbox), o SES só envia para e-mails verificados.";
  }
  if (/AccountSuspended|SendingPaused/i.test(tipo)) return "O envio está pausado na conta da AWS. Veja o painel do SES.";
  if (/TooManyRequests|Throttling/i.test(tipo)) return "Muitos envios por segundo. Tente de novo em instantes.";
  return `Amazon SES: ${tipo} — ${mensagem}`;
}

/* ── Configuração guardada no banco ────────────────────────────── */

async function lerConfig(chave: string): Promise<string | null> {
  const [l] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = ?`, [chave]);
  return l?.valor ?? null;
}
async function gravarConfig(chave: string, valor: string) {
  await consultar(
    `INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
     ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    [chave, valor],
  );
}

type Remetente = { nome: string; email: string };

async function remetente(): Promise<Remetente | null> {
  const v = await lerConfig("email_remetente");
  if (!v) return null;
  try {
    const r = JSON.parse(v) as Remetente;
    return r.email ? r : null;
  } catch {
    return null;
  }
}

export async function definirRemetente(corpo: unknown) {
  const c = (corpo ?? {}) as { nome?: unknown; email?: unknown };
  const nome = typeof c.nome === "string" ? c.nome.replace(/["<>\r\n]/g, "").trim().slice(0, 60) : "";
  const email = typeof c.email === "string" ? normalizar(c.email) : "";
  if (!nome) throw new ErroEmail("Diga o nome que aparece para quem recebe (ex.: Marco da Nuvox).");
  if (!EMAIL_VALIDO.test(email)) throw new ErroEmail("E-mail do remetente inválido.");
  await gravarConfig("email_remetente", JSON.stringify({ nome, email }));
  return { ok: true };
}

const dominioDe = (email: string) => email.split("@")[1] ?? "";

/* ── Status, domínio e saída do sandbox ────────────────────────── */

type ContaSes = {
  ProductionAccessEnabled?: boolean;
  SendingEnabled?: boolean;
  EnforcementStatus?: string;
  SendQuota?: { Max24HourSend?: number; MaxSendRate?: number; SentLast24Hours?: number };
  Details?: { ReviewDetails?: { Status?: string; CaseId?: string } };
};
type IdentidadeSes = {
  VerifiedForSendingStatus?: boolean;
  DkimAttributes?: { Status?: string; Tokens?: string[] };
};

/* ── Crédito da AWS (estimado) ─────────────────────────────────── */

/** SES cobra US$ 0,10 a cada 1.000 e-mails. A AWS não informa o saldo de crédito por API: o CRM estima. */
const USD_POR_EMAIL = 0.1 / 1000;

type CreditoSalvo = { valor: number; desde: string };

/** Saldo estimado = o que a pessoa informou, menos os e-mails enviados pelo CRM desde então. */
export async function lerCredito() {
  const bruto = await lerConfig("email_credito");
  let salvo: CreditoSalvo | null = null;
  try {
    const j = bruto ? (JSON.parse(bruto) as Partial<CreditoSalvo>) : null;
    if (j && typeof j.valor === "number" && typeof j.desde === "string") salvo = { valor: j.valor, desde: j.desde };
  } catch {
    /* sem crédito informado */
  }
  const inicioMes = new Date().toISOString().slice(0, 8) + "01T00:00:00.000Z";
  const [mes] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM campanha_email_envios WHERE status = 'enviado' AND enviado_em >= ?`, [inicioMes]);
  const enviadosMes = mes?.n ?? 0;
  if (!salvo) return { informado: false as const, usdPorEmail: USD_POR_EMAIL, enviadosMes, gastoMes: enviadosMes * USD_POR_EMAIL };
  const [r] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM campanha_email_envios WHERE status = 'enviado' AND enviado_em >= ?`, [salvo.desde]);
  const enviados = r?.n ?? 0;
  const gasto = enviados * USD_POR_EMAIL;
  const saldo = Math.max(0, salvo.valor - gasto);
  return {
    informado: true as const,
    usdPorEmail: USD_POR_EMAIL,
    inicial: salvo.valor,
    desde: salvo.desde,
    enviadosDesde: enviados,
    gastoDesde: gasto,
    saldo,
    cobreEmails: Math.floor(saldo / USD_POR_EMAIL),
    enviadosMes,
    gastoMes: enviadosMes * USD_POR_EMAIL,
  };
}

export async function definirCredito(corpo: unknown) {
  const c = (corpo ?? {}) as { valor?: unknown };
  const valor = typeof c.valor === "number" ? c.valor : Number(String(c.valor ?? "").replace(",", "."));
  if (!Number.isFinite(valor) || valor < 0 || valor > 1_000_000) throw new ErroEmail("Informe o saldo de crédito em dólares, por exemplo 187,50.");
  await gravarConfig("email_credito", JSON.stringify({ valor: Math.round(valor * 100) / 100, desde: new Date().toISOString() }));
  return lerCredito();
}

export async function statusEmail() {
  const rem = await remetente();
  const configurado = !!(variavel("SES_ACCESS_KEY_ID") && variavel("SES_SECRET_ACCESS_KEY"));
  const base = { configurado, regiao: regiao(), remetente: rem };
  if (!configurado) return { ...base, conta: null, dominio: null, erro: null };

  let conta: ContaSes | null = null;
  let erro: string | null = null;
  try {
    conta = await ses<ContaSes>("GET", "account");
  } catch (e) {
    erro = e instanceof Error ? e.message : String(e);
  }

  let dominio = null;
  if (rem && !erro) {
    const nome = dominioDe(rem.email);
    try {
      const id = await ses<IdentidadeSes>("GET", `identities/${encodeURIComponent(nome)}`);
      dominio = { nome, cadastrado: true, ...registrosDns(nome, id) };
    } catch (e) {
      if (e instanceof ErroEmail && e.status === 404) dominio = { nome, cadastrado: false, verificado: false, dkim: null, registros: [] };
      else erro = e instanceof Error ? e.message : String(e);
    }
  }

  return {
    ...base,
    erro,
    dominio,
    conta: conta && {
      producao: !!conta.ProductionAccessEnabled,
      envioLiberado: conta.SendingEnabled !== false,
      situacao: conta.EnforcementStatus ?? null,
      limite24h: conta.SendQuota?.Max24HourSend ?? null,
      porSegundo: conta.SendQuota?.MaxSendRate ?? null,
      enviados24h: conta.SendQuota?.SentLast24Hours ?? null,
      pedidoProducao: conta.Details?.ReviewDetails?.Status ?? null,
    },
  };
}

/** Registros de DNS que o dono do domínio precisa criar (DKIM do SES + DMARC). */
function registrosDns(dominio: string, id: IdentidadeSes) {
  const tokens = id.DkimAttributes?.Tokens ?? [];
  return {
    verificado: !!id.VerifiedForSendingStatus,
    dkim: id.DkimAttributes?.Status ?? null,
    registros: [
      ...tokens.map((t) => ({ tipo: "CNAME", nome: `${t}._domainkey.${dominio}`, valor: `${t}.dkim.amazonses.com` })),
      { tipo: "TXT", nome: `_dmarc.${dominio}`, valor: "v=DMARC1; p=none;" },
    ],
  };
}

/** Cadastra o domínio do remetente no SES (gera as chaves DKIM). */
export async function cadastrarDominio() {
  const rem = await remetente();
  if (!rem) throw new ErroEmail("Defina o remetente primeiro.");
  const nome = dominioDe(rem.email);
  try {
    await ses("POST", "identities", { EmailIdentity: nome });
  } catch (e) {
    if (!(e instanceof ErroEmail && /AlreadyExists/i.test(e.message))) throw e;
  }
  return { ok: true };
}

/** Pede à AWS a saída do sandbox (acesso de produção). A AWS responde em até 24 h. */
export async function pedirProducao(corpo: unknown) {
  const c = (corpo ?? {}) as { site?: unknown; descricao?: unknown };
  const site = typeof c.site === "string" ? c.site.trim() : "";
  const descricao = typeof c.descricao === "string" ? c.descricao.trim().slice(0, 5000) : "";
  if (!/^https?:\/\/\S+\.\S+/.test(site)) throw new ErroEmail("Informe o site da empresa (https://…).");
  if (descricao.length < 100) throw new ErroEmail("Explique um pouco mais como os e-mails serão usados (a AWS lê essa descrição).");
  const rem = await remetente();
  // PutAccountDetails é POST /v2/email/account/details (PUT devolve UnknownOperationException).
  await ses("POST", "account/details", {
    MailType: "MARKETING",
    WebsiteURL: site,
    ContactLanguage: "EN",
    UseCaseDescription: descricao,
    AdditionalContactEmailAddresses: rem ? [rem.email] : undefined,
    ProductionAccessEnabled: true,
  });
  return { ok: true };
}

/* ── Descadastro (link assinado, sem login) ────────────────────── */

const encoder = new TextEncoder();
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
};

async function chaveDescadastro(): Promise<CryptoKey> {
  let segredo = await lerConfig("email_segredo");
  if (!segredo) {
    segredo = b64url(crypto.getRandomValues(new Uint8Array(32)));
    await gravarConfig("email_segredo", segredo);
  }
  return crypto.subtle.importKey("raw", encoder.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function assinatura(email: string) {
  return b64url(await crypto.subtle.sign("HMAC", await chaveDescadastro(), encoder.encode(normalizar(email))));
}

async function linkDescadastro(email: string) {
  const origem = (variavel("CRM_ORIGIN") ?? "http://localhost:5173").replace(/\/+$/, "");
  return `${origem}/api/email/descadastro?e=${b64url(encoder.encode(normalizar(email)))}&t=${await assinatura(email)}`;
}

/** GET mostra a confirmação; POST (um clique do Gmail/Yahoo ou o botão da página) descadastra. */
export async function descadastro(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let email = "";
  try {
    email = deB64url(url.searchParams.get("e") ?? "");
  } catch {
    /* link quebrado */
  }
  const valido = EMAIL_VALIDO.test(email) && (url.searchParams.get("t") ?? "") === (await assinatura(email));
  if (!valido) return pagina("Link inválido", "Este link de descadastro não é válido. Responda ao e-mail pedindo a remoção que fazemos na hora.", 400);

  if (req.method === "POST") {
    await consultar(`INSERT INTO email_descadastros (email) VALUES (?) ON CONFLICT (email) DO NOTHING`, [normalizar(email)]);
    return pagina("Pronto", `O endereço ${escapar(email)} não vai mais receber e-mails da Nuvox.`);
  }
  const [ja] = await consultar(`SELECT 1 FROM email_descadastros WHERE email = ?`, [normalizar(email)]);
  if (ja) return pagina("Pronto", `O endereço ${escapar(email)} já não recebe e-mails da Nuvox.`);
  return pagina(
    "Não quer mais receber?",
    `Confirme para que ${escapar(email)} não receba mais e-mails da Nuvox.`,
    200,
    `<form method="post"><button type="submit">Descadastrar</button></form>`,
  );
}

function pagina(titulo: string, texto: string, status = 200, extra = "") {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo} · Nuvox</title>
<style>body{margin:0;background:#0A0A0A;color:#F2F2F0;font:16px/1.5 Inter,Arial,sans-serif;display:grid;place-items:center;min-height:100vh;padding:16px}main{max-width:420px}h1{font-size:22px;text-transform:uppercase;letter-spacing:.02em}button{background:#D4FF3D;color:#0A0A0A;border:0;padding:12px 20px;font-weight:700;text-transform:uppercase;cursor:pointer;min-height:44px}</style></head>
<body><main><h1>${titulo}</h1><p>${texto}</p>${extra}</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/* ── Montagem do e-mail ────────────────────────────────────────── */

type Dest = { email: string; nome: string; organizacao: string | null; produto: string | null };

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Troca {nome}, {primeiro_nome}, {organizacao}, {produto}; sem o dado, some sem deixar "Olá, !". */
function preencher(texto: string, d: Dest, comoHtml = false) {
  const primeiro = d.nome.trim().split(/\s+/)[0] ?? "";
  const valores: Record<string, string> = {
    nome: d.nome.trim(),
    primeiro_nome: primeiro,
    organizacao: d.organizacao?.trim() ?? "",
    produto: d.produto?.replace(/^Nuvox Federações$/, "Nuvox Sistemas") ?? "",
  };
  return texto
    .replace(/\{(nome|primeiro_nome|organizacao|produto)\}/gi, (_, k: string) => {
      const v = valores[k.toLowerCase()] ?? "";
      return comoHtml ? escapar(v) : v;
    })
    .replace(/,\s*([!?.])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

function textoParaHtml(texto: string) {
  return texto
    .split(/\n{2,}/)
    .map((p) => {
      const linhas = escapar(p.trim())
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#534AB7">$1</a>')
        .replace(/\n/g, "<br>");
      return `<p style="margin:0 0 16px">${linhas}</p>`;
    })
    .join("");
}

/** O corpo é um HTML pronto (colado de um editor de e-mail), e não texto simples? */
export function ehHtml(corpo: string) {
  return /^\s*(<!doctype\s+html|<html[\s>])/i.test(corpo) || /<\/?(table|div|p|br|body|a|img|h[1-6]|span|td|tr)[\s/>]/i.test(corpo);
}

/** Versão em texto do HTML (vai junto no e-mail, para quem não abre HTML e para os filtros de spam). */
function htmlParaTexto(html: string) {
  return html
    .replace(/<(head|style|script|title)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, t: string) => `${t.replace(/<[^>]+>/g, "").trim()} (${href})`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ── Marcas (logo de cada produto nos e-mails) ─────────────────── */

type Logo = { id: string; nome: string; marca: string; fundo: "escuro" | "claro"; altura: number; mime: string; dados: string; enviada?: boolean };
type InfoMarca = { chave: string; nome: string; cor: string; marca: Logo | null };
export type Visual = { marca: string | null; logo?: string | null; botaoTexto: string | null; botaoLink: string | null; modelo?: ModeloEmail; conteudo?: ConteudoModelo };
type Anexo = { cid: string; mime: string; dados: string; nome: string };

const MIMES_LOGO = ["image/png", "image/jpeg", "image/gif"];
const CID_LOGO = "logo@nuvox";

/** Biblioteca: as logos que vêm no CRM + as enviadas pelo painel (configuracoes "email_logo:<id>"). */
async function biblioteca(): Promise<Logo[]> {
  const enviadas = await consultar<{ chave: string; valor: string }>(`SELECT chave, valor FROM configuracoes WHERE chave LIKE 'email_logo:%' ORDER BY atualizado_em`);
  const extras: Logo[] = [];
  for (const e of enviadas) {
    try {
      const l = JSON.parse(e.valor) as Logo;
      if (l.dados && MIMES_LOGO.includes(l.mime)) extras.push({ ...l, id: e.chave.slice("email_logo:".length), enviada: true });
    } catch {
      /* ignora registro quebrado */
    }
  }
  return [...LOGOS_NUVOX, ...extras];
}

async function acharLogo(id: string | null | undefined): Promise<Logo | null> {
  if (!id) return null;
  return (await biblioteca()).find((l) => l.id === id) ?? null;
}

/** Logo escolhida para a marca; sem escolha, a primeira da biblioteca daquela marca para faixa escura. */
async function lerMarca(chave: string): Promise<Logo | null> {
  const v = await lerConfig(`email_marca:${chave}`);
  if (v) {
    try {
      const m = JSON.parse(v) as Partial<Logo> & { logoId?: string };
      if (m.logoId) {
        const l = await acharLogo(m.logoId);
        if (l) return l;
      } else if (m.dados && m.mime && MIMES_LOGO.includes(m.mime)) {
        return { id: `marca-${chave}`, nome: "Enviada", marca: chave, fundo: m.fundo === "claro" ? "claro" : "escuro", altura: 36, mime: m.mime, dados: m.dados };
      }
    } catch {
      /* cai no padrão */
    }
  }
  const lista = (await biblioteca()).filter((l) => l.marca === chave);
  return lista.find((l) => l.fundo === "escuro") ?? lista[0] ?? null;
}

/** Nome e cor da marca: um produto (pelo id) ou a Nuvox. */
async function infoMarca(chave: string | null): Promise<InfoMarca | null> {
  if (!chave) return null;
  if (chave === "nuvox") return { chave, nome: "Nuvox", cor: "#D4FF3D", marca: await lerMarca(chave) };
  if (!/^\d+$/.test(chave)) return null;
  const [p] = await consultar<{ nome: string; cor: string }>(`SELECT nome, cor FROM produtos WHERE id = ?`, [Number(chave)]);
  if (!p) return null;
  return { chave, nome: p.nome.replace(/^Nuvox Federações$/, "Nuvox Sistemas"), cor: p.cor, marca: await lerMarca(chave) };
}

const dataUrl = (l: Logo) => `data:${l.mime};base64,${l.dados}`;

export async function listarMarcas() {
  const produtos = await consultar<{ id: number }>(`SELECT id FROM produtos ORDER BY id`);
  const chaves = [...produtos.map((p) => String(p.id)), "nuvox"];
  const lista = await Promise.all(chaves.map((c) => infoMarca(c)));
  return lista
    .filter((m): m is InfoMarca => !!m)
    .map((m) => ({ chave: m.chave, nome: m.nome, cor: m.cor, fundo: m.marca?.fundo ?? "escuro", logoId: m.marca?.id ?? null, logo: m.marca ? dataUrl(m.marca) : null }));
}

export async function listarLogos() {
  return (await biblioteca()).map((l) => ({ id: l.id, nome: l.nome, marca: l.marca, fundo: l.fundo, altura: l.altura, enviada: !!l.enviada, logo: dataUrl(l) }));
}

/** Escolhe a logo padrão da marca (uma da biblioteca). */
export async function salvarMarca(chave: string, corpo: unknown) {
  const info = await infoMarca(chave);
  if (!info) throw new ErroEmail("Marca desconhecida.", 404);
  const c = (corpo ?? {}) as { logoId?: unknown };
  const logo = typeof c.logoId === "string" ? await acharLogo(c.logoId) : null;
  if (!logo) throw new ErroEmail("Escolha uma logo da biblioteca.");
  await gravarConfig(`email_marca:${chave}`, JSON.stringify({ logoId: logo.id }));
  return { ok: true };
}

/** Envia uma logo nova para a biblioteca (e, se pedido, já usa como padrão da marca). */
export async function enviarLogo(corpo: unknown) {
  const c = (corpo ?? {}) as { nome?: unknown; marca?: unknown; mime?: unknown; dados?: unknown; fundo?: unknown; altura?: unknown; padrao?: unknown };
  const marca = typeof c.marca === "string" ? c.marca : "";
  const info = await infoMarca(marca);
  if (!info) throw new ErroEmail("Marca desconhecida.");
  const mime = typeof c.mime === "string" ? c.mime : "";
  const dados = typeof c.dados === "string" ? c.dados.replace(/^data:[^,]+,/, "").replace(/\s+/g, "") : "";
  if (!MIMES_LOGO.includes(mime)) throw new ErroEmail("Use PNG, JPG ou GIF (os e-mails não mostram SVG nem WebP).");
  if (!/^[A-Za-z0-9+/]+=*$/.test(dados)) throw new ErroEmail("Arquivo inválido.");
  if ((dados.length * 3) / 4 > 300 * 1024) throw new ErroEmail("Logo grande demais: até 300 KB.");
  const nome = (typeof c.nome === "string" && c.nome.trim() ? c.nome.trim() : `${info.nome} · enviada`).slice(0, 60);
  const logo = { nome, marca, mime, dados, fundo: c.fundo === "claro" ? "claro" : "escuro", altura: c.altura === 48 ? 48 : 36 };
  const id = `enviada-${crypto.randomUUID().slice(0, 8)}`;
  await gravarConfig(`email_logo:${id}`, JSON.stringify(logo));
  if (c.padrao !== false) await gravarConfig(`email_marca:${marca}`, JSON.stringify({ logoId: id }));
  return { id };
}

export async function apagarLogo(id: string) {
  await consultar(`DELETE FROM configuracoes WHERE chave = ?`, [`email_logo:${id}`]);
  // Marca que usava essa logo volta ao padrão.
  await consultar(`DELETE FROM configuracoes WHERE chave LIKE 'email_marca:%' AND json_extract(valor, '$.logoId') = ?`, [id]);
  return { ok: true };
}

export function validarVisual(c: { marca?: unknown; logo?: unknown; modelo?: unknown; conteudo?: unknown; botaoTexto?: unknown; botaoLink?: unknown }): Visual {
  const marca = typeof c.marca === "string" && (c.marca === "nuvox" || /^\d+$/.test(c.marca)) ? c.marca : null;
  const logo = marca && typeof c.logo === "string" && /^[a-z0-9-]{1,60}$/.test(c.logo) ? c.logo : null;
  const botaoTexto = typeof c.botaoTexto === "string" && c.botaoTexto.trim() ? c.botaoTexto.trim().slice(0, 40) : null;
  const botaoLink = typeof c.botaoLink === "string" && c.botaoLink.trim() ? c.botaoLink.trim().slice(0, 1000) : null;
  if (botaoTexto && !botaoLink) throw new ErroEmail("Informe o link do botão.");
  if (botaoLink && !/^https:\/\/[^\s"<>]+$/i.test(botaoLink)) throw new ErroEmail("O link do botão precisa começar com https://");
  const modelo: ModeloEmail = c.modelo === "editorial" || c.modelo === "destaque" ? c.modelo : "simples";
  if (modelo !== "simples" && !marca) throw new ErroEmail("Escolha a marca para usar o modelo Editorial ou Destaque.");
  const conteudo = modelo === "simples" ? undefined : validarConteudo(c.conteudo);
  return { marca, logo, botaoTexto: botaoLink ? (botaoTexto ?? "Saiba mais") : null, botaoLink, modelo, conteudo };
}

/** Imagem da logo no e-mail (cid: no envio; data: na prévia). */
/** Logo discreta no canto: 60% da altura de referência (22px na horizontal, 29px na empilhada). */
function imgLogo(info: InfoMarca, origem: string, altura = Math.round((info.marca?.altura ?? 36) * 0.6)) {
  const img = `<img src="${origem}" alt="${escapar(info.nome)}" height="${altura}" style="display:block;height:${altura}px;width:auto;max-width:100%;border:0;outline:none;text-decoration:none">`;
  // Modo escuro do Gmail (iPhone/Android) inverte as cores do e-mail, mas não as imagens: a logo de letra
  // branca sumia no fundo que ficou claro (e a de letra preta, no que ficou escuro). Ela fica numa "plaquinha"
  // com fundo travado por gradiente (que o Gmail não inverte): no modo normal some no fundo; no escuro vira um selo.
  const cor = info.marca?.fundo === "claro" ? "#FFFFFF" : "#0B0B0B";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:-8px -12px"><tr><td bgcolor="${cor}" style="background-color:${cor};background-image:linear-gradient(${cor},${cor});border-radius:8px;padding:8px 12px">${img}</td></tr></table>`;
}

/**
 * Modelo com a marca, feito para os programas de e-mail: tabelas, cores no próprio elemento
 * (o Gmail descarta o CSS do <head> e o fundo do <body>), largura de 600px e fonte segura.
 */
function modeloMarca(info: InfoMarca, conteudoHtml: string, visual: Visual, logo: string | null, rodape: string) {
  const escuro = (info.marca?.fundo ?? "escuro") === "escuro";
  const faixa = escuro ? "#0A0A0A" : "#FFFFFF";
  const topo = logo
    ? logo
    : `<span style="font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${escuro ? "#FFFFFF" : "#0A0A0A"}">${escapar(info.nome)}</span>`;
  const botao =
    visual.botaoTexto && visual.botaoLink
      ? `<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:8px 28px 32px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#D4FF3D" style="background:#D4FF3D"><a href="${escapar(visual.botaoLink)}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#0A0A0A;text-decoration:none">${escapar(visual.botaoTexto)}</a></td></tr></table></td></tr>`
      : `<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;height:24px;line-height:24px;font-size:0">&nbsp;</td></tr>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapar(info.nome)}</title></head>
<body style="margin:0;padding:0;background:#F2F2F0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F2F2F0" style="background:#F2F2F0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td bgcolor="${faixa}" style="background:${faixa};padding:14px 28px">${topo}</td></tr>
<tr><td bgcolor="${info.cor}" style="background:${info.cor};height:3px;line-height:3px;font-size:0">&nbsp;</td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:28px 28px 4px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#1F1F1F">${conteudoHtml}</td></tr>
${botao}
</table>
${rodape}
</td></tr></table></body></html>`;
}

/* ── Envio com a logo embutida (MIME) ──────────────────────────── */

function base64Utf8(texto: string) {
  const bytes = encoder.encode(texto);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const linhas76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();

/** Cabeçalho com acentos em "encoded words" de até ~45 bytes (limite de 75 caracteres cada). */
function cabecalhoUtf8(valor: string) {
  const limpo = valor.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(limpo)) return limpo;
  const partes: string[] = [];
  let atual = "";
  for (const ch of limpo) {
    if (encoder.encode(atual + ch).length > 45) {
      partes.push(atual);
      atual = "";
    }
    atual += ch;
  }
  if (atual) partes.push(atual);
  return partes.map((p) => `=?UTF-8?B?${base64Utf8(p)}?=`).join("\r\n ");
}

function mimeComAnexos(o: { de: Remetente; para: string; assunto: string; texto: string; html: string; link: string; anexos: Anexo[] }) {
  const A = `alt_${crypto.randomUUID()}`;
  const R = `rel_${crypto.randomUUID()}`;
  const l = [
    `From: ${/^[\x20-\x7e]*$/.test(o.de.nome) ? `"${o.de.nome.replace(/["\\]/g, "")}"` : cabecalhoUtf8(o.de.nome)} <${o.de.email}>`,
    `To: <${o.para}>`,
    `Reply-To: <${o.de.email}>`,
    `Subject: ${cabecalhoUtf8(o.assunto)}`,
    "MIME-Version: 1.0",
    `List-Unsubscribe: <${o.link}>`,
    "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    `Content-Type: multipart/alternative; boundary="${A}"`,
    "",
    `--${A}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    linhas76(base64Utf8(o.texto)),
    `--${A}`,
    `Content-Type: multipart/related; boundary="${R}"`,
    "",
    `--${R}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    linhas76(base64Utf8(o.html)),
  ];
  for (const a of o.anexos) {
    l.push(
      `--${R}`,
      `Content-Type: ${a.mime}; name="${a.nome}"`,
      "Content-Transfer-Encoding: base64",
      `Content-ID: <${a.cid}>`,
      `Content-Disposition: inline; filename="${a.nome}"`,
      "",
      linhas76(a.dados),
    );
  }
  l.push(`--${R}--`, `--${A}--`, "");
  return l.join("\r\n");
}

export async function montar(assunto: string, corpo: string, d: Dest, rem: Remetente, visual: Visual = { marca: null, botaoTexto: null, botaoLink: null }, previa = false) {
  const link = await linkDescadastro(d.email);
  const base = await infoMarca(visual.marca);
  // Logo escolhida na campanha (da biblioteca) tem prioridade sobre a padrão da marca.
  const escolhida = base && visual.logo ? await acharLogo(visual.logo) : null;
  const info = base && escolhida ? { ...base, marca: escolhida } : base;
  const anexos: Anexo[] = [];
  // Logo: na prévia vai como data: (o navegador mostra); no envio, embutida no e-mail (cid:), sem depender de site.
  const logo = info?.marca
    ? imgLogo(info, previa ? `data:${info.marca.mime};base64,${info.marca.dados}` : `cid:${CID_LOGO}`)
    : null;
  const usarLogo = () => {
    if (info?.marca && !previa && !anexos.length) {
      anexos.push({ cid: CID_LOGO, mime: info.marca.mime, dados: info.marca.dados, nome: `logo.${info.marca.mime.split("/")[1]}` });
    }
  };
  const rodape = `<p style="max-width:560px;margin:16px auto;padding:0 12px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#8a8a85;text-align:center">${escapar(rem.nome)} · Nuvox<br>Não quer mais receber nossos e-mails? <a href="${link}" style="color:#8a8a85">Descadastrar</a></p>`;
  const rodapeTexto = `\n\n—\n${rem.nome} · Nuvox\nNão quer mais receber? ${link}`;

  if (ehHtml(corpo)) {
    // HTML pronto: vai como está; {logo} vira a logo da marca escolhida; descadastro antes do </body>.
    let preenchido = preencher(corpo, d, true);
    if (/\{logo\}/i.test(preenchido)) {
      preenchido = preenchido.replace(/\{logo\}/gi, logo ?? "");
      if (logo) usarLogo();
    }
    const html = /<\/body>/i.test(preenchido) ? preenchido.replace(/<\/body>/i, `${rodape}</body>`) : `${preenchido}${rodape}`;
    return { assunto: preencher(assunto, d), texto: `${htmlParaTexto(preencher(corpo, d))}${rodapeTexto}`, html, link, anexos };
  }

  const texto = preencher(corpo, d);
  const textoPuro = texto.replace(/\*\*(.+?)\*\*/g, "$1");
  if (base && (visual.modelo === "editorial" || visual.modelo === "destaque")) {
    // Editorial tem cabeçalho branco (pede logo para fundo claro); Destaque tem topo escuro.
    const quer = visual.modelo === "editorial" ? "claro" : "escuro";
    const daMarca = (await biblioteca()).filter((l) => l.marca === base.chave);
    const logoModelo = escolhida ?? (base.marca?.fundo === quer ? base.marca : null) ?? daMarca.find((l) => l.fundo === quer) ?? base.marca;
    const infoM = { ...base, marca: logoModelo };
    const anexosM: Anexo[] = [];
    const imgM = logoModelo ? imgLogo(infoM, previa ? `data:${logoModelo.mime};base64,${logoModelo.dados}` : `cid:${CID_LOGO}`) : null;
    if (logoModelo && !previa) anexosM.push({ cid: CID_LOGO, mime: logoModelo.mime, dados: logoModelo.dados, nome: `logo.${logoModelo.mime.split("/")[1]}` });
    const cm = visual.conteudo ?? {};
    const campo = (v: string | undefined) => escapar(preencher(v ?? "", d));
    const assinaturaPadrao = rem.nome.replace(/\s+(da|de|do)\s+nuvox.*$/i, "").trim() || rem.nome;
    const pecas = {
      chave: base.chave,
      nomeMarca: escapar(base.nome),
      logo: imgM,
      logoClara: logoModelo?.fundo === "claro",
      c: {
        etiqueta: campo(cm.etiqueta),
        titulo: campo(cm.titulo),
        subtitulo: campo(cm.subtitulo),
        beneficios: (cm.beneficios ?? []).map((b) => ({ t: campo(b.t), d: campo(b.d) })),
        linhaBotao: campo(cm.linhaBotao),
        fechamentoTitulo: campo(cm.fechamentoTitulo),
        fechamentoTexto: campo(cm.fechamentoTexto),
        assinatura: campo(cm.assinatura),
      },
      corpoHtml: textoParaHtml(texto),
      botaoTexto: visual.botaoTexto && visual.botaoLink ? escapar(visual.botaoTexto) : null,
      botaoLink: visual.botaoTexto && visual.botaoLink ? escapar(visual.botaoLink) : null,
      remetente: escapar(assinaturaPadrao),
      linkDescadastro: link,
      emailContato: escapar(rem.email),
    };
    const sem = (v: string | undefined) => preencher(v ?? "", d).trim();
    const partesTexto = [
      sem(cm.titulo),
      sem(cm.subtitulo),
      textoPuro,
      (cm.beneficios ?? []).map((b) => `• ${sem(b.t)}${b.d ? `: ${sem(b.d)}` : ""}`).join("\n"),
      visual.botaoTexto && visual.botaoLink ? `${visual.botaoTexto}: ${visual.botaoLink}` : "",
      sem(cm.linhaBotao),
      [sem(cm.fechamentoTitulo), sem(cm.fechamentoTexto)].filter(Boolean).join("\n"),
      [assinaturaPadrao, sem(cm.assinatura)].filter(Boolean).join("\n"),
    ].filter(Boolean);
    return {
      assunto: preencher(assunto, d),
      texto: `${partesTexto.join("\n\n")}${rodapeTexto}`,
      html: visual.modelo === "editorial" ? editorial(pecas) : destaque(pecas),
      link,
      anexos: anexosM,
    };
  }
  const botaoTexto = visual.botaoTexto && visual.botaoLink ? `\n\n${visual.botaoTexto}: ${visual.botaoLink}` : "";
  if (info) {
    if (logo) usarLogo();
    return {
      assunto: preencher(assunto, d),
      texto: `${textoPuro}${botaoTexto}${rodapeTexto}`,
      html: modeloMarca(info, textoParaHtml(texto), visual, logo, rodape),
      link,
      anexos,
    };
  }
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#F2F2F0">
<div style="max-width:560px;margin:0 auto;background:#FFFFFF;padding:28px 24px;font:16px/1.55 Arial,Helvetica,sans-serif;color:#141414">
${textoParaHtml(texto)}
</div>
${rodape}</body></html>`;
  return { assunto: preencher(assunto, d), texto: `${textoPuro}${botaoTexto}${rodapeTexto}`, html, link, anexos };
}

/** Prévia do e-mail (logo como data:), para a tela da campanha. */
export async function previa(corpo: unknown) {
  const c = (corpo ?? {}) as { assunto?: unknown; corpo?: unknown; leadId?: unknown; marca?: unknown; logo?: unknown; modelo?: unknown; conteudo?: unknown; botaoTexto?: unknown; botaoLink?: unknown };
  const assunto = typeof c.assunto === "string" ? c.assunto : "";
  const texto = typeof c.corpo === "string" ? c.corpo.slice(0, 200000) : "";
  const visual = validarVisual(c);
  const rem = (await remetente()) ?? { nome: "Nuvox", email: "atendimento@nuvoxdigital.com.br" };
  const exemplo = await leadExemplo(c.leadId);
  const m = await montar(assunto, texto, { ...exemplo, email: "exemplo@nuvox" }, rem, visual, true);
  return { assunto: m.assunto, html: m.html };
}

async function leadExemplo(leadId: unknown): Promise<Omit<Dest, "email">> {
  const id = Number(leadId);
  const [l] = Number.isInteger(id) && id > 0
    ? await consultar<Omit<Dest, "email">>(
        `SELECT l.nome, l.organizacao, pr.nome AS produto FROM leads l
           LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
           LEFT JOIN produtos pr ON pr.id = n.produto_id WHERE l.id = ?`,
        [id],
      )
    : [];
  return l ?? { nome: "Marco Anjos", organizacao: "Dojo Exemplo", produto: null };
}

const cabecalhoRastreio = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" };
const tokenRastreioValido = (id: string) => /^[0-9a-f-]{36}$/.test(id);
const origemRastreio = () => (variavel("CRM_ORIGIN") ?? "http://localhost:5173").replace(/\/+$/, "");

function destinoClique(href: string) {
  if (href.length > 2000 || /[\u0000-\u001f\u007f]/.test(href)) return null;
  const url = URL.parse(href);
  if (!url || !["https:", "http:", "mailto:"].includes(url.protocol) || url.username || url.password) return null;
  if (/^\/api\/email\/(descadastro|clique|abertura)\/?$/.test(url.pathname)) return null;
  return url.href;
}

async function instrumentarEmail(html: string, token: string, botao: string | null | undefined) {
  const origem = origemRastreio();
  const pixel = `<img src="${origem}/api/email/abertura?r=${token}" width="1" height="1" alt="" style="width:1px;height:1px;border:0">`;
  const links = [...html.matchAll(/<a\b[^>]*>/gi)].map((a) => {
    const attr = /\shref\s*=\s*(["'])(.*?)\1/i.exec(a[0]);
    const href = attr?.[2]?.replace(/&amp;|&#38;/gi, "&") ?? "";
    return { tag: a[0], at: a.index, attr, href, destino: destinoClique(href) };
  });
  const identificado = links.find((a) => a.destino && /\sdata-nuvox-cta(?:[\s=>])/i.test(a.tag))
    ?? links.find((a) => a.destino && a.href === botao)
    ?? links.find((a) => a.destino && /padding\s*:/i.test(a.tag) && /display\s*:\s*(inline-block|block)/i.test(a.tag));
  if (identificado?.destino) {
    const url64 = b64url(encoder.encode(identificado.destino));
    const assinatura = b64url(await crypto.subtle.sign("HMAC", await chaveDescadastro(), encoder.encode(`clique:${token}:${url64}`)));
    const medida = `${origem}/api/email/clique?r=${token}&amp;d=${url64}&amp;s=${assinatura}`;
    for (const link of links.toReversed()) {
      if (link.destino !== identificado.destino || !link.attr) continue;
      const tag = link.tag.replace(link.attr[0], ` href="${medida}"`);
      html = html.slice(0, link.at) + tag + html.slice(link.at + link.tag.length);
    }
  }
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${pixel}</body>`) : html + pixel;
}

export async function registrarAbertura(req: Request) {
  const token = new URL(req.url).searchParams.get("r") ?? "";
  if (tokenRastreioValido(token)) {
    await consultar(`UPDATE campanha_email_envios SET abriu_em = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE rastreio = ? AND abriu_em IS NULL AND status IN ('enviado','pendente')`, [token]);
  }
  const gif = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));
  return new Response(gif, { headers: { ...cabecalhoRastreio, "Content-Type": "image/gif" } });
}

export async function registrarClique(req: Request) {
  const p = new URL(req.url).searchParams;
  if (p.has("w")) return registrarCliqueWhatsapp(req, p.get("w") ?? "");
  const token = p.get("r") ?? "";
  const url64 = p.get("d") ?? "";
  const sig = p.get("s") ?? "";
  const invalido = () => new Response("Link inválido.", { status: 404, headers: cabecalhoRastreio });
  if (!tokenRastreioValido(token) || !/^[a-zA-Z0-9_-]{1,11000}$/.test(url64) || !/^[a-zA-Z0-9_-]{43}$/.test(sig)) return invalido();
  const bytes = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify("HMAC", await chaveDescadastro(), bytes, encoder.encode(`clique:${token}:${url64}`)))) return invalido();
  const destino = destinoClique(deB64url(url64));
  if (!destino) return invalido();
  const finalidade = req.headers.get("Sec-Purpose") ?? req.headers.get("Purpose") ?? "";
  if (!/\bprefetch\b/i.test(finalidade)) {
    await consultar(`UPDATE campanha_email_envios SET cliques_botao = cliques_botao + 1
      WHERE rastreio = ? AND status IN ('enviado','pendente')`, [token]).catch(() => {
        console.error("Falha ao contabilizar clique de campanha.");
      });
  }
  return new Response(null, { status: 302, headers: { ...cabecalhoRastreio, Location: destino } });
}

async function enviarUm(d: Dest, assunto: string, corpo: string, rem: Remetente, visual?: Visual, rastreio?: string): Promise<string> {
  const m = await montar(assunto, corpo, d, rem, visual);
  if (rastreio) m.html = await instrumentarEmail(m.html, rastreio, visual?.botaoLink);
  if (m.anexos.length) {
    // Com a logo embutida: e-mail montado por inteiro (MIME) e enviado "raw".
    const bruto = mimeComAnexos({ de: rem, para: d.email, assunto: m.assunto.slice(0, 200), texto: m.texto, html: m.html, link: m.link, anexos: m.anexos });
    const r = await ses<{ MessageId?: string }>("POST", "outbound-emails", {
      FromEmailAddress: `"${rem.nome}" <${rem.email}>`,
      Destination: { ToAddresses: [d.email] },
      Content: { Raw: { Data: base64Utf8(bruto) } },
    });
    return r.MessageId ?? "";
  }
  const r = await ses<{ MessageId?: string }>("POST", "outbound-emails", {
    FromEmailAddress: `"${rem.nome}" <${rem.email}>`,
    Destination: { ToAddresses: [d.email] },
    ReplyToAddresses: [rem.email],
    Content: {
      Simple: {
        Subject: { Data: m.assunto.slice(0, 200), Charset: "UTF-8" },
        Body: { Text: { Data: m.texto, Charset: "UTF-8" }, Html: { Data: m.html, Charset: "UTF-8" } },
        Headers: [
          { Name: "List-Unsubscribe", Value: `<${m.link}>` },
          { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
        ],
      },
    },
  });
  return r.MessageId ?? "";
}

async function remetenteObrigatorio() {
  const rem = await remetente();
  if (!rem) throw new ErroEmail("Defina o remetente (nome e e-mail) no painel de e-mail.");
  return rem;
}

function validarMensagem(c: { assunto?: unknown; corpo?: unknown }) {
  const assunto = typeof c.assunto === "string" ? c.assunto.trim().slice(0, 200) : "";
  const corpo = typeof c.corpo === "string" ? c.corpo.trim().slice(0, 200000) : "";
  if (!assunto) throw new ErroEmail("Escreva o assunto.");
  if (!corpo) throw new ErroEmail("Escreva o texto do e-mail.");
  return { assunto, corpo };
}

/** Envio de teste para um endereço (com os dados de um lead de exemplo, se informado). */
export async function enviarTeste(corpo: unknown) {
  const c = (corpo ?? {}) as { assunto?: unknown; corpo?: unknown; para?: unknown; leadId?: unknown; marca?: unknown; logo?: unknown; modelo?: unknown; conteudo?: unknown; botaoTexto?: unknown; botaoLink?: unknown };
  const { assunto, corpo: texto } = validarMensagem(c);
  const visual = validarVisual(c);
  const para = typeof c.para === "string" ? normalizar(c.para) : "";
  if (!EMAIL_VALIDO.test(para)) throw new ErroEmail("E-mail de teste inválido.");
  const rem = await remetenteObrigatorio();
  const [exemplo] = Number.isInteger(Number(c.leadId))
    ? await consultar<Dest>(
        `SELECT l.nome, l.organizacao, pr.nome AS produto, '' AS email FROM leads l
           LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
           LEFT JOIN produtos pr ON pr.id = n.produto_id WHERE l.id = ?`,
        [Number(c.leadId)],
      )
    : [];
  await enviarUm({ ...(exemplo ?? { nome: "Marco", organizacao: "Nuvox", produto: null }), email: para }, `[Teste] ${assunto}`, texto, rem, visual);
  return { ok: true };
}

/* ── Campanhas ─────────────────────────────────────────────────── */

/** Produtos do público: aceita um id, uma lista "1,2" ou um array. Vazio = todos os produtos. */
function lerProdutos(v: unknown): number[] {
  const bruto = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : v == null ? [] : [v];
  const ids = bruto.filter((x) => x !== "" && x != null).map(Number);
  if (ids.some((n) => !Number.isSafeInteger(n) || n < 1) || ids.length > 20) throw new ErroEmail("Produto inválido.");
  return [...new Set(ids)];
}

async function publicoEmail(produtoIds: number[]) {
  return consultar<{ id: number; nome: string; email: string }>(
    `SELECT l.id, l.nome, lower(trim(l.email)) AS email FROM leads l
      WHERE l.email IS NOT NULL AND (l.aceita_marketing IS NULL OR l.aceita_marketing <> 0)
        AND NOT EXISTS (SELECT 1 FROM email_descadastros d WHERE d.email = lower(trim(l.email)))
        AND (? = 0 OR EXISTS (SELECT 1 FROM negocios n WHERE n.lead_id = l.id AND n.produto_id IN (SELECT value FROM json_each(?))))
      ORDER BY l.created_at DESC, l.id DESC`,
    [produtoIds.length, JSON.stringify(produtoIds)],
  ).then((leads) => {
    const unicos = new Map<string, { id: number; nome: string; email: string }>();
    for (const lead of leads) {
      if (EMAIL_VALIDO.test(lead.email) && !unicos.has(lead.email)) unicos.set(lead.email, lead);
    }
    return [...unicos.values()];
  });
}

export async function contarPublicoEmail(produto: unknown) {
  const leads = await publicoEmail(lerProdutos(produto));
  return { disponiveis: leads.length, exemplo: leads[0]?.id ?? null, limite: MAX_DESTINATARIOS };
}

export async function criarCampanha(corpo: unknown) {
  const c = (corpo ?? {}) as { nome?: unknown; assunto?: unknown; corpo?: unknown; leadIds?: unknown; quantidade?: unknown; produtoId?: unknown; produtoIds?: unknown; marca?: unknown; botaoTexto?: unknown; botaoLink?: unknown };
  const nome = typeof c.nome === "string" ? c.nome.trim().slice(0, 80) : "";
  if (!nome) throw new ErroEmail("Dê um nome para a campanha.");
  const { assunto, corpo: texto } = validarMensagem(c);
  const visual = validarVisual(c);
  await remetenteObrigatorio();
  const porEmail = new Map<string, { id: number; nome: string }>();
  let semEmail = 0;
  let descadastrados = 0;
  let repetidos = 0;
  if (c.quantidade !== undefined) {
    const qtd = c.quantidade;
    const produtos = lerProdutos(c.produtoIds ?? c.produtoId);
    if (typeof qtd !== "number" || !Number.isSafeInteger(qtd) || qtd < 1 || qtd > MAX_DESTINATARIOS) {
      throw new ErroEmail(`Escolha de 1 a ${MAX_DESTINATARIOS} destinatários.`);
    }
    const leads = await publicoEmail(produtos);
    if (leads.length < qtd) throw new ErroEmail(`Agora há ${leads.length} e-mails disponíveis. Ajuste a quantidade.`);
    for (const lead of leads.slice(0, qtd)) porEmail.set(lead.email, lead);
  } else {
    const ids = [...new Set((Array.isArray(c.leadIds) ? c.leadIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) throw new ErroEmail("Escolha pelo menos um lead.");
    if (ids.length > MAX_DESTINATARIOS) throw new ErroEmail(`No máximo ${MAX_DESTINATARIOS} leads por campanha.`);
    const leads = await consultar<{ id: number; nome: string; email: string | null }>(
      `SELECT id, nome, email FROM leads WHERE id IN (SELECT value FROM json_each(?)) AND (aceita_marketing IS NULL OR aceita_marketing <> 0)`,
      [JSON.stringify(ids)],
    );
    const bloqueados = new Set(
      (await consultar<{ email: string }>(`SELECT email FROM email_descadastros`)).map((d) => d.email),
    );
    for (const l of leads) {
      const e = l.email ? normalizar(l.email) : "";
      if (!EMAIL_VALIDO.test(e)) semEmail++;
      else if (bloqueados.has(e)) descadastrados++;
      else if (!porEmail.has(e)) porEmail.set(e, { id: l.id, nome: l.nome });
    }
    repetidos = leads.length - semEmail - descadastrados - porEmail.size;
  }
  if (!porEmail.size) throw new ErroEmail("Nenhum dos leads escolhidos tem e-mail válido (ou todos se descadastraram).");

  const [nova] = await consultar<{ id: number }>(
    `INSERT INTO campanhas_email (nome, assunto, corpo, marca, logo_id, botao_texto, botao_link, modelo, conteudo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [nome, assunto, texto, visual.marca, visual.logo ?? null, visual.botaoTexto, visual.botaoLink, visual.modelo ?? "simples", visual.conteudo ? JSON.stringify(visual.conteudo) : null],
  );
  const linhas = [...porEmail.entries()];
  for (let i = 0; i < linhas.length; i += 20) {
    const bloco = linhas.slice(i, i + 20);
    await consultar(
      `INSERT INTO campanha_email_envios (campanha_id, lead_id, email, nome) VALUES ${bloco.map(() => "(?, ?, ?, ?)").join(", ")}`,
      bloco.flatMap(([email, l]) => [nova!.id, l.id, email, l.nome]),
    );
  }
  return { id: nova!.id, destinatarios: porEmail.size, semEmail, descadastrados, repetidos };
}

export async function enviarLote(campanhaId: number) {
  const [camp] = await consultar<{ assunto: string; corpo: string; marca: string | null; logo_id: string | null; botao_texto: string | null; botao_link: string | null; modelo: string | null; conteudo: string | null }>(
    `SELECT assunto, corpo, marca, logo_id, botao_texto, botao_link, modelo, conteudo FROM campanhas_email WHERE id = ?`,
    [campanhaId],
  );
  if (!camp) throw new ErroEmail("Campanha não encontrada.", 404);
  const rem = await remetenteObrigatorio();
  const visual: Visual = {
    marca: camp.marca,
    logo: camp.logo_id,
    botaoTexto: camp.botao_texto,
    botaoLink: camp.botao_link,
    modelo: camp.modelo === "editorial" || camp.modelo === "destaque" ? camp.modelo : "simples",
    conteudo: lerConteudo(camp.conteudo),
  };
  const pendentes = await consultar<{ id: number; email: string; nome: string; organizacao: string | null; produto: string | null; bloqueado: number }>(
    `SELECT e.id, e.email, COALESCE(l.nome, e.nome) AS nome, l.organizacao, pr.nome AS produto,
            EXISTS (SELECT 1 FROM email_descadastros d WHERE d.email = e.email) AS bloqueado
       FROM campanha_email_envios e
       LEFT JOIN leads l ON l.id = e.lead_id
       LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
      WHERE e.campanha_id = ? AND e.status = 'pendente'
      ORDER BY e.id LIMIT ?`,
    [campanhaId, LOTE],
  );
  let enviados = 0;
  let falhas = 0;
  for (const p of pendentes) {
    if (p.bloqueado) {
      await consultar(`UPDATE campanha_email_envios SET status = 'falhou', erro = 'Descadastrado' WHERE id = ?`, [p.id]);
      falhas++;
      continue;
    }
    try {
      const [envio] = await consultar<{ rastreio: string }>(
        `UPDATE campanha_email_envios SET rastreio = COALESCE(rastreio, ?) WHERE id = ? AND status = 'pendente' RETURNING rastreio`,
        [crypto.randomUUID(), p.id],
      );
      if (!envio) continue;
      const messageId = await enviarUm(p, camp.assunto, camp.corpo, rem, visual, envio.rastreio);
      await consultar(
        `UPDATE campanha_email_envios SET status = 'enviado', message_id = ?, erro = NULL, enviado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        [messageId, p.id],
      );
      enviados++;
    } catch (e) {
      // Chave errada, sem permissão ou envio pausado: para tudo em vez de marcar a lista inteira como falha.
      if (e instanceof ErroEmail && (e.status === 503 || /chaves|permissão|pausado|Muitos envios/i.test(e.message))) throw e;
      await consultar(`UPDATE campanha_email_envios SET status = 'falhou', erro = ? WHERE id = ?`, [
        (e instanceof Error ? e.message : "Falhou").slice(0, 300),
        p.id,
      ]);
      falhas++;
    }
  }
  const [r] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM campanha_email_envios WHERE campanha_id = ? AND status = 'pendente'`, [campanhaId]);
  return { enviados, falhas, restantes: r?.n ?? 0 };
}

export async function reenviarFalhas(campanhaId: number) {
  await consultar(
    `UPDATE campanha_email_envios SET status = 'pendente', erro = NULL
      WHERE campanha_id = ? AND status = 'falhou' AND email NOT IN (SELECT email FROM email_descadastros)`,
    [campanhaId],
  );
  return { ok: true };
}

type LinhaEnvio = {
  id: number;
  campanha_id: number;
  lead_id: number | null;
  email: string;
  nome: string;
  status: "pendente" | "enviado" | "falhou";
  erro: string | null;
  enviado_em: string | null;
  rastreio: string | null;
  abriu_em: string | null;
  cliques_botao: number;
  descadastrou: number;
  produto: string | null;
  produto_cor: string | null;
};

async function envios(campanhaId: number | null): Promise<LinhaEnvio[]> {
  return consultar<LinhaEnvio>(
    `SELECT e.id, e.campanha_id, e.lead_id, e.email, COALESCE(l.nome, e.nome) AS nome, e.status, e.erro, e.enviado_em, e.rastreio, e.abriu_em, e.cliques_botao,
            EXISTS (SELECT 1 FROM email_descadastros d WHERE d.email = e.email) AS descadastrou,
            pr.nome AS produto, pr.cor AS produto_cor
       FROM campanha_email_envios e
       LEFT JOIN leads l ON l.id = e.lead_id
       LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
      WHERE (? IS NULL OR e.campanha_id = ?)
      ORDER BY e.id`,
    [campanhaId, campanhaId],
  );
}

const resumo = (l: LinhaEnvio[]) => ({
  total: l.length,
  pendentes: l.filter((e) => e.status === "pendente").length,
  enviados: l.filter((e) => e.status === "enviado").length,
  falhas: l.filter((e) => e.status === "falhou").length,
  descadastros: l.filter((e) => e.descadastrou).length,
});

function lerConteudo(v: string | null): ConteudoModelo | undefined {
  if (!v) return undefined;
  try {
    return validarConteudo(JSON.parse(v));
  } catch {
    return undefined;
  }
}

export async function listarCampanhas() {
  const camps = await consultar<{ id: number; nome: string; assunto: string; criada_em: string; marca: string | null }>(
    `SELECT id, nome, assunto, criada_em, marca FROM campanhas_email ORDER BY id DESC LIMIT 100`,
  );
  const todos = await envios(null);
  return camps.map((c) => ({ id: c.id, nome: c.nome, assunto: c.assunto, marca: c.marca, criadaEm: c.criada_em, ...resumo(todos.filter((e) => e.campanha_id === c.id)) }));
}

export async function detalheCampanha(id: number) {
  const [c] = await consultar<{ id: number; nome: string; assunto: string; corpo: string; criada_em: string; marca: string | null; logo_id: string | null; botao_texto: string | null; botao_link: string | null; modelo: string | null; conteudo: string | null }>(
    `SELECT id, nome, assunto, corpo, criada_em, marca, logo_id, botao_texto, botao_link, modelo, conteudo FROM campanhas_email WHERE id = ?`,
    [id],
  );
  if (!c) throw new ErroEmail("Campanha não encontrada.", 404);
  const lista = await envios(id);
  return {
    id: c.id,
    nome: c.nome,
    assunto: c.assunto,
    corpo: c.corpo,
    marca: c.marca,
    logo: c.logo_id,
    modelo: c.modelo ?? "simples",
    conteudo: lerConteudo(c.conteudo) ?? null,
    botaoTexto: c.botao_texto,
    botaoLink: c.botao_link,
    criadaEm: c.criada_em,
    ...resumo(lista),
    metricas: (() => {
      const medidos = lista.filter((e) => e.status === "enviado" && e.rastreio);
      return {
        rastreados: medidos.length,
        aberturas: medidos.filter((e) => e.abriu_em).length,
        clicaram: medidos.filter((e) => e.cliques_botao > 0).length,
        cliques: medidos.reduce((total, e) => total + e.cliques_botao, 0),
      };
    })(),
    envios: lista.map((e) => ({
      id: e.id,
      leadId: e.lead_id,
      nome: e.nome,
      email: e.email,
      status: e.status,
      erro: e.erro,
      enviadoEm: e.enviado_em,
      descadastrou: !!e.descadastrou,
      produto: e.produto,
      produtoCor: e.produto_cor,
    })),
  };
}

/* ── E-mail avulso com PDF anexo (propostas) ───────────────────── */

function base64Bytes(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Envia um e-mail de relacionamento (não é campanha: sem descadastro) com um PDF anexo. Devolve o id da mensagem. */
export async function enviarComPdf(o: { para: string; assunto: string; texto: string; arquivoNome: string; pdf: Uint8Array }): Promise<string> {
  if (!EMAIL_VALIDO.test(o.para)) throw new ErroEmail("E-mail do destinatário inválido.", 422);
  const rem = await remetenteObrigatorio();
  const M = `mix_${crypto.randomUUID()}`;
  const A = `alt_${crypto.randomUUID()}`;
  const nome = o.arquivoNome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "proposta.pdf";
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;color:#111111;font:16px/1.55 Arial,Helvetica,sans-serif">${o.texto
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`)
    .join("")}</body></html>`;
  const bruto = [
    `From: ${/^[\x20-\x7e]*$/.test(rem.nome) ? `"${rem.nome.replace(/["\\]/g, "")}"` : cabecalhoUtf8(rem.nome)} <${rem.email}>`,
    `To: <${o.para}>`,
    `Reply-To: <${rem.email}>`,
    `Subject: ${cabecalhoUtf8(o.assunto)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${M}"`,
    "",
    `--${M}`,
    `Content-Type: multipart/alternative; boundary="${A}"`,
    "",
    `--${A}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    linhas76(base64Utf8(o.texto)),
    `--${A}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    linhas76(base64Utf8(html)),
    `--${A}--`,
    `--${M}`,
    `Content-Type: application/pdf; name="${nome}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${nome}"`,
    "",
    linhas76(base64Bytes(o.pdf)),
    `--${M}--`,
    "",
  ].join("\r\n");
  const r = await ses<{ MessageId?: string }>("POST", "outbound-emails", {
    FromEmailAddress: `"${rem.nome}" <${rem.email}>`,
    Destination: { ToAddresses: [o.para] },
    Content: { Raw: { Data: base64Utf8(bruto) } },
  });
  return r.MessageId ?? "";
}
