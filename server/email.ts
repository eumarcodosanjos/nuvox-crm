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
import { consultar } from "./db.js";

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

export async function montar(assunto: string, corpo: string, d: Dest, rem: Remetente) {
  const link = await linkDescadastro(d.email);
  if (ehHtml(corpo)) {
    // HTML pronto: vai como está (com as variáveis preenchidas) e ganha o rodapé de descadastro antes do </body>.
    const rodape = `<p style="max-width:560px;margin:16px auto;padding:0 12px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#8a8a85;text-align:center">${escapar(rem.nome)} · Nuvox<br>Não quer mais receber nossos e-mails? <a href="${link}" style="color:#8a8a85">Descadastrar</a></p>`;
    const preenchido = preencher(corpo, d, true);
    const html = /<\/body>/i.test(preenchido) ? preenchido.replace(/<\/body>/i, `${rodape}</body>`) : `${preenchido}${rodape}`;
    return {
      assunto: preencher(assunto, d),
      texto: `${htmlParaTexto(preencher(corpo, d))}\n\n—\n${rem.nome} · Nuvox\nNão quer mais receber? ${link}`,
      html,
      link,
    };
  }
  const texto = preencher(corpo, d);
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#F2F2F0">
<div style="max-width:560px;margin:0 auto;background:#FFFFFF;padding:28px 24px;font:16px/1.55 Arial,Helvetica,sans-serif;color:#141414">
${textoParaHtml(texto)}
</div>
<p style="max-width:560px;margin:16px auto 0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#6b6b66;text-align:center">
${escapar(rem.nome)} · Nuvox<br>Não quer mais receber nossos e-mails? <a href="${link}" style="color:#6b6b66">Descadastrar</a>
</p></body></html>`;
  return {
    assunto: preencher(assunto, d),
    texto: `${texto}\n\n—\n${rem.nome} · Nuvox\nNão quer mais receber? ${link}`,
    html,
    link,
  };
}

async function enviarUm(d: Dest, assunto: string, corpo: string, rem: Remetente): Promise<string> {
  const m = await montar(assunto, corpo, d, rem);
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
  const c = (corpo ?? {}) as { assunto?: unknown; corpo?: unknown; para?: unknown; leadId?: unknown };
  const { assunto, corpo: texto } = validarMensagem(c);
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
  await enviarUm({ ...(exemplo ?? { nome: "Marco", organizacao: "Nuvox", produto: null }), email: para }, `[Teste] ${assunto}`, texto, rem);
  return { ok: true };
}

/* ── Campanhas ─────────────────────────────────────────────────── */

export async function criarCampanha(corpo: unknown) {
  const c = (corpo ?? {}) as { nome?: unknown; assunto?: unknown; corpo?: unknown; leadIds?: unknown };
  const nome = typeof c.nome === "string" ? c.nome.trim().slice(0, 80) : "";
  if (!nome) throw new ErroEmail("Dê um nome para a campanha.");
  const { assunto, corpo: texto } = validarMensagem(c);
  await remetenteObrigatorio();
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
  // Um envio por endereço: e-mail compartilhado (secretaria, federação) recebe uma vez só.
  const porEmail = new Map<string, { id: number; nome: string }>();
  let semEmail = 0;
  let descadastrados = 0;
  for (const l of leads) {
    const e = l.email ? normalizar(l.email) : "";
    if (!EMAIL_VALIDO.test(e)) semEmail++;
    else if (bloqueados.has(e)) descadastrados++;
    else if (!porEmail.has(e)) porEmail.set(e, { id: l.id, nome: l.nome });
  }
  if (!porEmail.size) throw new ErroEmail("Nenhum dos leads escolhidos tem e-mail válido (ou todos se descadastraram).");

  const [nova] = await consultar<{ id: number }>(
    `INSERT INTO campanhas_email (nome, assunto, corpo) VALUES (?, ?, ?) RETURNING id`,
    [nome, assunto, texto],
  );
  const linhas = [...porEmail.entries()];
  for (let i = 0; i < linhas.length; i += 20) {
    const bloco = linhas.slice(i, i + 20);
    await consultar(
      `INSERT INTO campanha_email_envios (campanha_id, lead_id, email, nome) VALUES ${bloco.map(() => "(?, ?, ?, ?)").join(", ")}`,
      bloco.flatMap(([email, l]) => [nova!.id, l.id, email, l.nome]),
    );
  }
  return { id: nova!.id, destinatarios: porEmail.size, semEmail, descadastrados, repetidos: leads.length - semEmail - descadastrados - porEmail.size };
}

export async function enviarLote(campanhaId: number) {
  const [camp] = await consultar<{ assunto: string; corpo: string }>(`SELECT assunto, corpo FROM campanhas_email WHERE id = ?`, [campanhaId]);
  if (!camp) throw new ErroEmail("Campanha não encontrada.", 404);
  const rem = await remetenteObrigatorio();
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
      const messageId = await enviarUm(p, camp.assunto, camp.corpo, rem);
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
  descadastrou: number;
  produto: string | null;
  produto_cor: string | null;
};

async function envios(campanhaId: number | null): Promise<LinhaEnvio[]> {
  return consultar<LinhaEnvio>(
    `SELECT e.id, e.campanha_id, e.lead_id, e.email, COALESCE(l.nome, e.nome) AS nome, e.status, e.erro, e.enviado_em,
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

export async function listarCampanhas() {
  const camps = await consultar<{ id: number; nome: string; assunto: string; criada_em: string }>(
    `SELECT id, nome, assunto, criada_em FROM campanhas_email ORDER BY id DESC LIMIT 100`,
  );
  const todos = await envios(null);
  return camps.map((c) => ({ id: c.id, nome: c.nome, assunto: c.assunto, criadaEm: c.criada_em, ...resumo(todos.filter((e) => e.campanha_id === c.id)) }));
}

export async function detalheCampanha(id: number) {
  const [c] = await consultar<{ id: number; nome: string; assunto: string; corpo: string; criada_em: string }>(
    `SELECT id, nome, assunto, corpo, criada_em FROM campanhas_email WHERE id = ?`,
    [id],
  );
  if (!c) throw new ErroEmail("Campanha não encontrada.", 404);
  const lista = await envios(id);
  return {
    id: c.id,
    nome: c.nome,
    assunto: c.assunto,
    corpo: c.corpo,
    criadaEm: c.criada_em,
    ...resumo(lista),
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
