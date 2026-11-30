/**
 * WhatsApp pela API oficial da Meta (WhatsApp Cloud API).
 *
 * Configuração no Worker (Cloudflare → Workers → nuvox-crm → Configurações → Variáveis e segredos):
 *   WHATSAPP_TOKEN            segredo  token permanente do usuário do sistema (Business Manager)
 *   WHATSAPP_APP_SECRET       segredo  "Chave secreta do app" (confere a assinatura dos avisos da Meta)
 *   WHATSAPP_VERIFY_TOKEN     segredo  frase combinada com a Meta na hora de cadastrar o webhook
 *   WHATSAPP_PHONE_NUMBER_ID  variável "Identificação do número de telefone" (tela Configuração da API)
 *   WHATSAPP_GRAPH_VERSION    variável opcional, versão da Graph API (padrão abaixo)
 *
 * Segurança:
 * - O webhook só aceita avisos com assinatura válida (X-Hub-Signature-256 com a chave secreta do app).
 * - O CRM só envia texto livre para quem mandou mensagem nas últimas 24 h (regra da Meta) e só para
 *   números que já conversaram com a Nuvox: não serve para disparar mensagem para qualquer número.
 */
import type { ConversaWhatsapp, MensagemWhatsapp, StatusWhatsapp } from "../src/lib/tipos.js";
import { variavel } from "./config.js";
import { consultar } from "./db.js";

const VERSAO_PADRAO = "v27.0";
const JANELA_MS = 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

export class ErroWhatsapp extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/* ── Webhook: verificação (GET) ────────────────────────────────── */

/** A Meta chama GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=… ao cadastrar o webhook. */
export function verificarWebhook(url: URL): Response {
  // trim(): ao colar o valor na Cloudflare ou na Meta é comum vir espaço ou quebra de linha junto.
  const esperado = variavel("WHATSAPP_VERIFY_TOKEN")?.trim();
  const modo = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token")?.trim() ?? null;
  const desafio = url.searchParams.get("hub.challenge") ?? "";
  if (!esperado) return new Response("WhatsApp ainda não configurado.", { status: 503 });
  if (modo === "subscribe" && token != null && iguais(token, esperado) && /^[\w-]{1,128}$/.test(desafio)) {
    return new Response(desafio, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Token de verificação não confere.", { status: 403 });
}

/** Comparação de texto em tempo constante (não revela quantos caracteres acertaram). */
function iguais(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let dif = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) dif |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return dif === 0;
}

/* ── Webhook: avisos (POST) ────────────────────────────────────── */

async function assinaturaValida(corpo: string, cabecalho: string | null): Promise<boolean> {
  const segredo = variavel("WHATSAPP_APP_SECRET");
  const hexRecebido = /^sha256=([0-9a-f]{64})$/.exec(cabecalho ?? "")?.[1];
  if (!segredo || !hexRecebido) return false;
  const chave = await crypto.subtle.importKey("raw", encoder.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const assinatura = Uint8Array.from(hexRecebido.match(/../g)!, (b) => parseInt(b, 16));
  return crypto.subtle.verify("HMAC", chave, assinatura, encoder.encode(corpo));
}

type AvisoMeta = {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: MensagemMeta[];
        statuses?: { id?: string; status?: string; timestamp?: string; errors?: { title?: string; message?: string }[] }[];
      };
    }[];
  }[];
};

type MensagemMeta = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string };
  audio?: { id?: string };
  video?: { caption?: string };
  document?: { caption?: string; filename?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  reaction?: { emoji?: string };
  location?: { name?: string; address?: string };
};

/** Texto legível de qualquer tipo de mensagem (mídia ainda não é baixada: fica a legenda). */
function textoDe(m: MensagemMeta): string | null {
  const t =
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    m.document?.filename ??
    m.reaction?.emoji ??
    [m.location?.name, m.location?.address].filter(Boolean).join(" · ");
  return t ? t.slice(0, 4096) : null;
}

const STATUS_META: Record<string, StatusWhatsapp> = {
  sent: "enviada",
  delivered: "entregue",
  read: "lida",
  failed: "falhou",
};
const ORDEM_STATUS: StatusWhatsapp[] = ["enviada", "entregue", "lida"];

const isoDe = (segundos?: string) => {
  const n = Number(segundos);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date().toISOString();
};

/**
 * Recebe o aviso da Meta. Responde 200 rápido (a Meta reenvia se demorar ou der erro)
 * e 401 se a assinatura não conferir.
 */
export async function receberWebhook(req: Request): Promise<Response> {
  const corpo = await req.text();
  if (!(await assinaturaValida(corpo, req.headers.get("X-Hub-Signature-256")))) {
    await registrarAviso(
      variavel("WHATSAPP_APP_SECRET") ? "assinatura_invalida" : "sem_chave_secreta",
      req.headers.get("X-Hub-Signature-256") ? null : "Aviso sem assinatura.",
    );
    return new Response("Assinatura inválida.", { status: 401 });
  }
  let aviso: AvisoMeta;
  try {
    aviso = JSON.parse(corpo) as AvisoMeta;
  } catch {
    await registrarAviso("ignorado", "Corpo não é JSON.");
    return new Response("ok", { status: 200 });
  }
  if (aviso.object !== "whatsapp_business_account") {
    await registrarAviso("ignorado", `Objeto ${String(aviso.object).slice(0, 40)}.`);
    return new Response("ok", { status: 200 });
  }
  let recebidas = 0;
  let statusAtualizados = 0;
  let outroNumero: string | null = null;

  const nossoNumero = variavel("WHATSAPP_PHONE_NUMBER_ID");
  for (const entrada of aviso.entry ?? []) {
    for (const mudanca of entrada.changes ?? []) {
      const v = mudanca.value;
      if (mudanca.field !== "messages" || !v) continue;
      if (nossoNumero && v.metadata?.phone_number_id && v.metadata.phone_number_id !== nossoNumero) {
        outroNumero = v.metadata.phone_number_id.slice(0, 32);
        continue;
      }

      for (const m of v.messages ?? []) {
        if (!m.id || !m.from || !/^\d{8,15}$/.test(m.from)) continue;
        const contato = v.contacts?.find((c) => c.wa_id === m.from);
        const leadId = await leadDoTelefone(m.from, contato?.profile?.name);
        const midia = m.type === "image" ? m.image?.id : m.type === "audio" ? m.audio?.id : undefined;
        await consultar(
          `INSERT INTO mensagens_whatsapp (wamid, lead_id, telefone, direcao, tipo, texto, status, criado_em, midia_id)
           VALUES (?, ?, ?, 'entrada', ?, ?, 'recebida', ?, ?)
           ON CONFLICT (wamid) DO NOTHING`,
          [m.id, leadId, m.from, (m.type ?? "desconhecido").slice(0, 30), textoDe(m), isoDe(m.timestamp), midia && /^\d{1,32}$/.test(midia) ? midia : null],
        );
        recebidas++;
      }

      for (const s of v.statuses ?? []) {
        const novo = s.id && s.status ? STATUS_META[s.status] : undefined;
        if (!novo) continue;
        const erro = novo === "falhou" ? (s.errors?.map((e) => e.message ?? e.title).filter(Boolean).join("; ") || "Falhou") : null;
        // Avisos podem chegar fora de ordem: só avança (enviada → entregue → lida); "falhou" sempre grava.
        const anteriores = novo === "falhou" ? ORDEM_STATUS : ORDEM_STATUS.slice(0, ORDEM_STATUS.indexOf(novo));
        await consultar(
          `UPDATE mensagens_whatsapp SET status = ?, erro = COALESCE(?, erro)
            WHERE wamid = ? AND direcao = 'saida' AND status IN (${anteriores.map(() => "?").join(", ") || "''"})`,
          [novo, erro, s.id!, ...anteriores],
        );
        statusAtualizados++;
      }
    }
  }
  if (outroNumero && !recebidas && !statusAtualizados) {
    await registrarAviso("ignorado", `Aviso de outro número (identificação ${outroNumero}), diferente do WHATSAPP_PHONE_NUMBER_ID.`);
  } else {
    await registrarAviso("ok", `${recebidas} mensagem(ns) recebida(s), ${statusAtualizados} status de envio.`);
  }
  return new Response("ok", { status: 200 });
}

/** Guarda o resultado do aviso (sem conteúdo) e mantém só os 100 mais recentes. Nunca derruba o webhook. */
async function registrarAviso(resultado: string, detalhe: string | null) {
  try {
    await consultar(`INSERT INTO avisos_whatsapp (resultado, detalhe) VALUES (?, ?)`, [resultado, detalhe]);
    await consultar(`DELETE FROM avisos_whatsapp WHERE id <= (SELECT max(id) - 100 FROM avisos_whatsapp)`);
  } catch (e) {
    console.error("[whatsapp] não deu para registrar o aviso", e);
  }
}

/* ── Diagnóstico (tela de Conversas) ───────────────────────────── */

export interface StatusIntegracao {
  configuracao: { token: boolean; chaveSecreta: boolean; tokenVerificacao: boolean; numero: boolean };
  numero: { ok: boolean; telefone?: string; nome?: string; situacao?: string; qualidade?: string; erro?: string } | null;
  avisos: { criadoEm: string; resultado: string; detalhe: string | null }[];
  mensagens: number;
}

/** O que está configurado, como a Meta vê o número e os últimos avisos que chegaram. */
export async function statusIntegracao(): Promise<StatusIntegracao> {
  const token = variavel("WHATSAPP_TOKEN");
  const numeroId = variavel("WHATSAPP_PHONE_NUMBER_ID");
  const configuracao = {
    token: !!token,
    chaveSecreta: !!variavel("WHATSAPP_APP_SECRET"),
    tokenVerificacao: !!variavel("WHATSAPP_VERIFY_TOKEN"),
    numero: !!numeroId,
  };

  let numero: StatusIntegracao["numero"] = null;
  if (token && numeroId) {
    try {
      const versao = variavel("WHATSAPP_GRAPH_VERSION") || VERSAO_PADRAO;
      const url = new URL(`https://graph.facebook.com/${encodeURIComponent(versao)}/${encodeURIComponent(numeroId)}`);
      url.searchParams.set("fields", "display_phone_number,verified_name,status,quality_rating");
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
      const dados = (await resp.json().catch(() => null)) as {
        display_phone_number?: string;
        verified_name?: string;
        status?: string;
        quality_rating?: string;
        error?: { message?: string };
      } | null;
      numero = resp.ok
        ? {
            ok: true,
            telefone: dados?.display_phone_number,
            nome: dados?.verified_name,
            situacao: dados?.status,
            qualidade: dados?.quality_rating,
          }
        : { ok: false, erro: dados?.error?.message ?? `HTTP ${resp.status}` };
    } catch {
      numero = { ok: false, erro: "A Meta não respondeu a tempo." };
    }
  }

  const avisos = await consultar<{ criado_em: string; resultado: string; detalhe: string | null }>(
    `SELECT criado_em, resultado, detalhe FROM avisos_whatsapp ORDER BY id DESC LIMIT 10`,
  );
  const [total] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM mensagens_whatsapp`);
  return {
    configuracao,
    numero,
    avisos: avisos.map((a) => ({ criadoEm: a.criado_em, resultado: a.resultado, detalhe: a.detalhe })),
    mensagens: Number(total?.n ?? 0),
  };
}

/* ── Lead pelo telefone ────────────────────────────────────────── */

/**
 * Chave de comparação de telefone brasileiro: DDD + últimos 8 dígitos.
 * Cobre "(49) 99999-9999", "4999999999", "5549999999999" e o número sem o 9 extra,
 * que a Meta às vezes usa para celulares antigos (554999999999).
 */
function chaveTelefone(texto: string): string | null {
  let d = texto.replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length < 10) return null;
  return d.slice(0, 2) + d.slice(-8);
}

/**
 * Telefone da Meta (5549999999999) no formato do CRM: (49) 99999-9999.
 * Celular que a Meta manda sem o 9 extra (554988887777) ganha o 9 de volta.
 */
function telefoneDoCrm(waId: string): string {
  if (!waId.startsWith("55")) return `+${waId}`;
  let d = waId.slice(2);
  if (d.length === 10 && "6789".includes(d[2]!)) d = d.slice(0, 2) + "9" + d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `+${waId}`;
}

/** Acha o lead do número; se ninguém tem esse telefone, cria um lead com origem WhatsApp. */
async function leadDoTelefone(waId: string, nomePerfil?: string): Promise<number | null> {
  // Já conversou antes: usa o mesmo lead.
  const [anterior] = await consultar<{ lead_id: number }>(
    `SELECT lead_id FROM mensagens_whatsapp WHERE telefone = ? AND lead_id IS NOT NULL ORDER BY id DESC LIMIT 1`,
    [waId],
  );
  if (anterior) return anterior.lead_id;

  const chave = chaveTelefone(waId);
  if (chave) {
    const leads = await consultar<{ id: number; telefone: string }>(
      `SELECT id, telefone FROM leads WHERE telefone IS NOT NULL ORDER BY created_at DESC, id DESC`,
    );
    const achado = leads.find((l) => chaveTelefone(l.telefone) === chave);
    if (achado) return achado.id;
  }

  const nome = (nomePerfil?.trim() || telefoneDoCrm(waId)).slice(0, 120);
  const [novo] = await consultar<{ id: number }>(
    `INSERT INTO leads (nome, tipo, origem, telefone, observacoes)
     VALUES (?, 'outro', 'whatsapp', ?, 'Criado automaticamente pela primeira mensagem no WhatsApp.')
     RETURNING id`,
    [nome, telefoneDoCrm(waId)],
  );
  return novo?.id ?? null;
}

/* ── Conversas (tela do CRM) ───────────────────────────────────── */

export async function contarNaoLidas(): Promise<number> {
  const [resultado] = await consultar<{ total: number }>(
    "SELECT count(*) AS total FROM mensagens_whatsapp WHERE direcao = 'entrada' AND lida_no_crm = 0",
  );
  return Number(resultado?.total ?? 0);
}

export async function listarConversas(): Promise<ConversaWhatsapp[]> {
  const linhas = await consultar<{
    telefone: string;
    ultima_em: string;
    ultima_entrada: string | null;
    nao_lidas: number;
    ultimo_texto: string | null;
    ultimo_tipo: string;
    ultima_direcao: "entrada" | "saida";
    lead_id: number | null;
    lead_nome: string | null;
    organizacao: string | null;
  }>(
    `SELECT t.telefone, t.ultima_em, t.ultima_entrada, t.nao_lidas,
            u.texto AS ultimo_texto, u.tipo AS ultimo_tipo, u.direcao AS ultima_direcao,
            l.id AS lead_id, l.nome AS lead_nome, l.organizacao
       FROM (SELECT telefone,
                    max(criado_em) AS ultima_em,
                    max(CASE WHEN direcao = 'entrada' THEN criado_em END) AS ultima_entrada,
                    sum(CASE WHEN direcao = 'entrada' AND lida_no_crm = 0 THEN 1 ELSE 0 END) AS nao_lidas,
                    max(lead_id) AS lead_id
               FROM mensagens_whatsapp
              GROUP BY telefone) t
       JOIN mensagens_whatsapp u ON u.id = (
            SELECT id FROM mensagens_whatsapp WHERE telefone = t.telefone ORDER BY criado_em DESC, id DESC LIMIT 1)
       LEFT JOIN leads l ON l.id = t.lead_id
      ORDER BY t.ultima_em DESC
      LIMIT 300`,
  );
  const agora = Date.now();
  return linhas.map((c) => ({
    telefone: c.telefone,
    telefoneFormatado: telefoneDoCrm(c.telefone),
    leadId: c.lead_id,
    leadNome: c.lead_nome,
    organizacao: c.organizacao,
    ultimaEm: c.ultima_em,
    ultimoTexto: c.ultimo_texto,
    ultimoTipo: c.ultimo_tipo,
    ultimaDirecao: c.ultima_direcao,
    naoLidas: Number(c.nao_lidas) || 0,
    janelaAteEm: c.ultima_entrada ? new Date(Date.parse(c.ultima_entrada) + JANELA_MS).toISOString() : null,
    janelaAberta: c.ultima_entrada ? Date.parse(c.ultima_entrada) + JANELA_MS > agora : false,
  }));
}

export async function mensagensDaConversa(telefone: string): Promise<MensagemWhatsapp[]> {
  const linhas = await consultar<{
    id: number;
    direcao: "entrada" | "saida";
    tipo: string;
    texto: string | null;
    midia_id: string | null;
    status: StatusWhatsapp;
    erro: string | null;
    criado_em: string;
  }>(
    `SELECT id, direcao, tipo, texto, midia_id, status, erro, criado_em
       FROM (SELECT * FROM mensagens_whatsapp WHERE telefone = ? ORDER BY criado_em DESC, id DESC LIMIT 300)
      ORDER BY criado_em ASC, id ASC`,
    [telefone],
  );
  return linhas.map((m) => ({
    id: m.id,
    temMidia: Boolean(m.midia_id),
    direcao: m.direcao,
    tipo: m.tipo,
    texto: m.texto,
    status: m.status,
    erro: m.erro,
    criadoEm: m.criado_em,
  }));
}

const TIPOS_MIDIA: Record<string, string[]> = {
  image: ["image/jpeg", "image/png"],
  audio: ["audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg"],
};

export async function abrirMidia(telefone: string, id: number): Promise<Response> {
  const [mensagem] = await consultar<{ midia_id: string; tipo: string }>(
    "SELECT midia_id, tipo FROM mensagens_whatsapp WHERE id = ? AND telefone = ? AND direcao = 'entrada' AND midia_id IS NOT NULL",
    [id, telefone],
  );
  const tipos = mensagem && TIPOS_MIDIA[mensagem.tipo];
  if (!mensagem || !tipos) throw new ErroWhatsapp("Mídia não encontrada.", 404);
  const token = variavel("WHATSAPP_TOKEN");
  const numeroId = variavel("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !numeroId) throw new ErroWhatsapp("WhatsApp ainda não configurado no servidor.", 503);

  const versao = variavel("WHATSAPP_GRAPH_VERSION") || VERSAO_PADRAO;
  const url = new URL(`https://graph.facebook.com/${encodeURIComponent(versao)}/${encodeURIComponent(mensagem.midia_id)}`);
  url.searchParams.set("phone_number_id", numeroId);
  // Workers não aceita redirect: "error"; com "manual", um 3xx não é "ok" e vira erro abaixo.
  const opcoes: RequestInit = { headers: { Authorization: `Bearer ${token}` }, redirect: "manual" };
  const meta = await fetch(url, opcoes);
  if (meta.status === 404 || meta.status === 410) throw new ErroWhatsapp("Mídia indisponível.", 404);
  if (!meta.ok) throw new ErroWhatsapp("Não foi possível abrir a mídia do WhatsApp.", 502);
  const dados = (await meta.json().catch(() => null)) as { url?: string } | null;
  const download = dados?.url ? URL.parse(dados.url) : null;
  if (!download || download.origin !== "https://lookaside.fbsbx.com") {
    throw new ErroWhatsapp("Endereço de mídia inválido.", 502);
  }
  const arquivo = await fetch(download, opcoes);
  const contentType = arquivo.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (!arquivo.ok || !arquivo.body || !contentType || !tipos.includes(contentType)) {
    await arquivo.body?.cancel();
    throw new ErroWhatsapp("Mídia indisponível.", 502);
  }
  return new Response(arquivo.body, {
    headers: { "Content-Type": contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function marcarComoLidas(telefone: string): Promise<void> {
  await consultar(
    `UPDATE mensagens_whatsapp SET lida_no_crm = 1 WHERE telefone = ? AND direcao = 'entrada' AND lida_no_crm = 0`,
    [telefone],
  );
}

/* ── Envio ─────────────────────────────────────────────────────── */

/** Responde com texto livre. Só dentro da janela de 24 h aberta pela última mensagem do cliente. */
export async function enviarTexto(telefone: string, corpo: unknown): Promise<MensagemWhatsapp> {
  const texto = typeof (corpo as { texto?: unknown })?.texto === "string" ? (corpo as { texto: string }).texto.trim() : "";
  if (!texto) throw new ErroWhatsapp("Escreva a mensagem.", 400);
  if (texto.length > 4096) throw new ErroWhatsapp("Mensagem longa demais (máximo de 4.096 caracteres).", 400);

  const token = variavel("WHATSAPP_TOKEN");
  const numeroId = variavel("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !numeroId) throw new ErroWhatsapp("WhatsApp ainda não configurado no servidor.", 503);

  const [ultima] = await consultar<{ criado_em: string; lead_id: number | null }>(
    `SELECT criado_em, lead_id FROM mensagens_whatsapp
      WHERE telefone = ? AND direcao = 'entrada' ORDER BY criado_em DESC, id DESC LIMIT 1`,
    [telefone],
  );
  if (!ultima) throw new ErroWhatsapp("Esse número ainda não mandou mensagem para a Nuvox.", 404);
  if (Date.parse(ultima.criado_em) + JANELA_MS <= Date.now()) {
    throw new ErroWhatsapp(
      "Passaram 24 horas desde a última mensagem do cliente. Pela regra da Meta, agora só dá para chamar com um modelo de mensagem aprovado.",
      409,
    );
  }

  const versao = variavel("WHATSAPP_GRAPH_VERSION") || VERSAO_PADRAO;
  const resp = await fetch(`https://graph.facebook.com/${versao}/${encodeURIComponent(numeroId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: telefone,
      type: "text",
      text: { body: texto, preview_url: false },
    }),
  });
  const resposta = (await resp.json().catch(() => null)) as {
    messages?: { id?: string }[];
    error?: { message?: string; error_user_msg?: string };
  } | null;
  const wamid = resposta?.messages?.[0]?.id;
  if (!resp.ok || !wamid) {
    const motivo = resposta?.error?.error_user_msg || resposta?.error?.message || `HTTP ${resp.status}`;
    throw new ErroWhatsapp(`A Meta recusou o envio: ${motivo}`, 502);
  }

  const [salva] = await consultar<{ id: number; criado_em: string }>(
    `INSERT INTO mensagens_whatsapp (wamid, lead_id, telefone, direcao, tipo, texto, status, lida_no_crm)
     VALUES (?, ?, ?, 'saida', 'text', ?, 'enviada', 1)
     RETURNING id, criado_em`,
    [wamid, ultima.lead_id, telefone, texto],
  );
  return {
    id: salva!.id,
    direcao: "saida",
    tipo: "text",
    texto,
    status: "enviada",
    erro: null,
    criadoEm: salva!.criado_em,
  };
}

/** Telefone da rota: só dígitos, 8 a 15 (formato da Meta). */
export const telefoneValido = (t: string) => /^\d{8,15}$/.test(t);
