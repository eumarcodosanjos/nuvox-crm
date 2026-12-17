/**
 * WhatsApp pela API oficial da Meta (WhatsApp Cloud API).
 *
 * Configuração no Worker (Cloudflare → Workers → nuvox-crm → Configurações → Variáveis e segredos):
 *   WHATSAPP_TOKEN            segredo  token permanente do usuário do sistema (Business Manager)
 *   WHATSAPP_APP_SECRET       segredo  "Chave secreta do app" (confere a assinatura dos avisos da Meta)
 *   WHATSAPP_VERIFY_TOKEN     segredo  frase combinada com a Meta na hora de cadastrar o webhook
 *   WHATSAPP_PHONE_NUMBER_ID  variável "Identificação do número de telefone" (tela Configuração da API)
 *   WHATSAPP_GRAPH_VERSION    variável opcional, versão da Graph API (padrão abaixo)
 *   ATENDIMENTO_WEBHOOK_URL   variável opcional; POST ao agente Atendimento quando chega mensagem de cliente
 *   ATENDIMENTO_WEBHOOK_SECRET segredo opcional; HMAC do header X-Nuvox-Signature (não vai em Authorization)
 *   Sem os dois, o aviso ao Atendimento não sai. Status e eco/saída também não disparam.
 *
 * Segurança:
 * - O webhook só aceita avisos com assinatura válida (X-Hub-Signature-256 com a chave secreta do app).
 * - O CRM só envia texto livre para quem mandou mensagem nas últimas 24 h (regra da Meta) e só para
 *   números que já conversaram com a Nuvox: não serve para disparar mensagem para qualquer número.
 */
import type { ConversaWhatsapp, MensagemWhatsapp, StatusWhatsapp } from "../src/lib/tipos.js";
import { variavel, type ContextoExecucao } from "./config.js";
import { agendarNotificacaoAtendimento, mensagemDeCliente } from "./atendimentoWebhook.js";
import { numeroWhatsapp } from "../src/lib/telefone.js";
import { consultar } from "./db.js";
import { moverNegocio } from "./pipeline.js";
import { aplicarLinks } from "./linksWhatsapp.js";
import { atenderComIa, definirIa, iaLigada, iaTemChave, pausarIa } from "./atendenteIa.js";
import { avisarNovaMensagem } from "./push.js";

const VERSAO_PADRAO = "v27.0";
const JANELA_MS = 24 * 60 * 60 * 1000;

/** Janela de 24 h a partir da última mensagem do cliente. `ultimaEntrada` é ISO UTC ou null. */
export function situacaoJanela(ultimaEntrada: string | null, agora = Date.now()): { aberta: boolean; ateEm: string | null } {
  if (!ultimaEntrada) return { aberta: false, ateEm: null };
  const ms = Date.parse(ultimaEntrada);
  if (Number.isNaN(ms)) return { aberta: false, ateEm: null };
  const ate = ms + JANELA_MS;
  return { aberta: ate > agora, ateEm: new Date(ate).toISOString() };
}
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
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: MensagemMeta[];
        statuses?: { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] }[];
      };
    }[];
  }[];
};

type MensagemMeta = {
  id?: string;
  from?: string;
  /** Eco de mensagem enviada pela empresa: a Meta manda o destinatário. Mensagem de cliente não traz. */
  to?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string };
  audio?: { id?: string };
  video?: { id?: string; caption?: string };
  document?: { id?: string; caption?: string; filename?: string };
  sticker?: { id?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  reaction?: { emoji?: string };
  location?: { name?: string; address?: string; latitude?: number; longitude?: number };
  contacts?: {
    name?: { formatted_name?: string; first_name?: string; last_name?: string };
    phones?: { phone?: string; wa_id?: string }[];
    emails?: { email?: string }[];
    org?: { company?: string };
  }[];
  order?: { text?: string; product_items?: unknown[] };
  system?: { body?: string };
  errors?: { title?: string; message?: string }[];
  /** Quando a pessoa chegou por um anúncio "clique para o WhatsApp". */
  referral?: { headline?: string; body?: string; source_url?: string };
};

/** Contatos compartilhados: um bloco por contato (nome, telefones, e-mails, empresa), separados por linha em branco. */
function textoContatos(m: MensagemMeta): string {
  return (m.contacts ?? [])
    .map((c) => {
      const nome = c.name?.formatted_name ?? [c.name?.first_name, c.name?.last_name].filter(Boolean).join(" ");
      const telefones = (c.phones ?? []).map((t) => (t.phone ?? (t.wa_id ? `+${t.wa_id}` : "")).trim()).filter(Boolean);
      const emails = (c.emails ?? []).map((e) => e.email?.trim()).filter(Boolean);
      return [nome?.trim() || "Contato sem nome", ...telefones, ...emails, c.org?.company?.trim()].filter(Boolean).join("\n");
    })
    .join("\n\n");
}

/** Texto legível de qualquer tipo de mensagem (mídia ainda não é baixada: fica a legenda). */
function textoDe(m: MensagemMeta): string | null {
  const l = m.location;
  const local = l
    ? [
        [l.name, l.address].filter(Boolean).join(" · "),
        typeof l.latitude === "number" && typeof l.longitude === "number" ? `https://www.google.com/maps?q=${l.latitude},${l.longitude}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  const principal =
    m.text?.body ??
    m.button?.text ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    m.document?.filename ??
    m.reaction?.emoji ??
    (m.type === "contacts" ? textoContatos(m) : null) ??
    local;
  const extra =
    m.type === "order" ? (m.order?.text ?? `Pedido com ${m.order?.product_items?.length ?? 0} item(ns)`)
    : m.type === "system" ? m.system?.body
    : m.type === "unsupported" ? "Tipo de mensagem que o WhatsApp não entrega ao CRM (por exemplo enquete ou visualização única). Peça para a pessoa reenviar de outro jeito."
    : null;
  const anuncio = m.referral ? `Veio de um anúncio${m.referral.headline ? `: ${m.referral.headline}` : ""}${m.referral.source_url ? `\n${m.referral.source_url}` : ""}` : null;
  const t = [principal || extra, anuncio].filter(Boolean).join("\n\n");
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
export async function receberWebhook(req: Request, ctx?: ContextoExecucao): Promise<Response> {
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

  const nossoNumero = await numeroConfigurado();
  for (const entrada of aviso.entry ?? []) {
    for (const mudanca of entrada.changes ?? []) {
      const v = mudanca.value;
      // Só o campo "messages" traz mensagem de cliente. Status, eco (smb_message_echoes) e o resto não avisam o Atendimento.
      if (mudanca.field !== "messages" || !v) continue;
      if (nossoNumero && v.metadata?.phone_number_id && v.metadata.phone_number_id !== nossoNumero) {
        outroNumero = v.metadata.phone_number_id.slice(0, 32);
        continue;
      }

      for (const m of v.messages ?? []) {
        if (!m.id || !m.from || !/^\d{8,15}$/.test(m.from)) continue;
        const contato = v.contacts?.find((c) => c.wa_id === m.from);
        const leadId = await leadDoTelefone(m.from, contato?.profile?.name);
        const midia =
          m.type === "image" ? m.image?.id
          : m.type === "audio" ? m.audio?.id
          : m.type === "video" ? m.video?.id
          : m.type === "document" ? m.document?.id
          : m.type === "sticker" ? m.sticker?.id
          : undefined;
        const criadoEm = isoDe(m.timestamp);
        const nova = await consultar<{ id: number }>(
          `INSERT INTO mensagens_whatsapp (wamid, lead_id, telefone, direcao, tipo, texto, status, criado_em, midia_id)
           VALUES (?, ?, ?, 'entrada', ?, ?, 'recebida', ?, ?)
           ON CONFLICT (wamid) DO NOTHING
           RETURNING id`,
          [m.id, leadId, m.from, (m.type ?? "desconhecido").slice(0, 30), textoDe(m), criadoEm, midia && /^\d{1,32}$/.test(midia) ? midia : null],
        );
        recebidas++;
        // Só reage a mensagens novas (a Meta pode reenviar o mesmo aviso).
        if (nova.length) {
          // Status (sent/delivered/read/failed) fica no laço de baixo e não entra aqui.
          // Eco/saída e aviso de sistema são gravados como hoje, mas não acordam o Atendimento.
          if (nova[0] && mensagemDeCliente(m, v.metadata?.display_phone_number)) {
            agendarNotificacaoAtendimento(ctx, { telefone: m.from, id: nova[0].id, wamid: m.id, timestamp: criadoEm });
          }
          const menuRespondeu = await atendimentoAutomatico(m, leadId).catch((e) => {
            console.error("[whatsapp] atendimento automático", e);
            return true;
          });
          if (!menuRespondeu) {
            await atendimentoComIa(m, leadId).catch((e) => console.error("[whatsapp] atendimento com IA", e));
          }
        }
      }

      for (const s of v.statuses ?? []) {
        const novo = s.id && s.status ? STATUS_META[s.status] : undefined;
        if (!novo) continue;
        const erro = novo === "falhou" ? (s.errors?.map(explicarErroMeta).filter(Boolean).join("; ") || "Falhou") : null;
        // Avisos podem chegar fora de ordem: só avança (enviada → entregue → lida); "falhou" sempre grava.
        const anteriores = novo === "falhou" ? ORDEM_STATUS : ORDEM_STATUS.slice(0, ORDEM_STATUS.indexOf(novo));
        await consultar(
          `UPDATE mensagens_whatsapp SET status = ?, erro = COALESCE(?, erro)
            WHERE wamid = ? AND direcao = 'saida' AND status IN (${anteriores.map(() => "?").join(", ") || "''"})`,
          [novo, erro, s.id!, ...anteriores],
        );
        // A Meta aceita o envio e só depois avisa que falhou: a campanha precisa saber (para reenviar).
        if (novo === "falhou") {
          await consultar(`UPDATE campanha_envios SET status = 'falhou', erro = ? WHERE wamid = ?`, [erro, s.id!]);
        }
        statusAtualizados++;
      }
    }
  }
  if (recebidas) await avisarNovaMensagem();
  if (outroNumero && !recebidas && !statusAtualizados) {
    await registrarAviso("ignorado", `Aviso de outro número (identificação ${outroNumero}), diferente do número configurado no CRM.`);
  } else {
    await registrarAviso("ok", `${recebidas} mensagem(ns) recebida(s), ${statusAtualizados} status de envio.`);
  }
  return new Response("ok", { status: 200 });
}

/** Erros mais comuns da Meta, em português e com o que fazer. */
const ERROS_META: Record<number, string> = {
  131042: "Problema de pagamento na Meta: confira o cartão na conta do WhatsApp (Cobrança e pagamentos)",
  131026: "Esse número não recebe mensagens (sem WhatsApp ou versão antiga)",
  131049: "A Meta segurou essa mensagem de marketing para não cansar o contato; tente outro dia",
  131047: "Passou da janela de 24 h: só com modelo aprovado",
  131050: "O contato pediu para não receber mensagens de marketing",
  130472: "Número em teste da Meta: não recebe mensagens de marketing agora",
};

function explicarErroMeta(e: { code?: number; title?: string; message?: string }): string | undefined {
  return (e.code != null ? ERROS_META[e.code] : undefined) ?? e.message ?? e.title;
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

/* ── Configuração guardada no banco ────────────────────────────── */

const CHAVE_NUMERO = "whatsapp_phone_number_id";
const CHAVE_DIAGNOSTICO = "whatsapp_diagnostico";
/** Contas do WhatsApp já vistas (a Meta nem sempre lista as contas no token de usuário do sistema). */
const CHAVE_CONTAS = "whatsapp_contas_conhecidas";

async function lerConfig(chave: string): Promise<string | null> {
  try {
    const [linha] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = ?`, [chave]);
    return linha?.valor ?? null;
  } catch {
    return null; // tabela ainda não criada: usa só as variáveis do Worker
  }
}

async function gravarConfig(chave: string, valor: string) {
  await consultar(
    `INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
     ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor,
       atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    [chave, valor],
  );
}

/** Número em uso: o escolhido no painel de Status (banco) ou, se não houver, a variável do Worker. */
async function numeroConfigurado(): Promise<string | undefined> {
  return (await lerConfig(CHAVE_NUMERO)) ?? variavel("WHATSAPP_PHONE_NUMBER_ID")?.trim();
}

/* ── Graph API ─────────────────────────────────────────────────── */

type RespostaGraph<T> = { ok: true; dados: T } | { ok: false; erro: string };

async function graph<T>(caminho: string, init: RequestInit = {}): Promise<RespostaGraph<T>> {
  const token = variavel("WHATSAPP_TOKEN")?.trim();
  if (!token) return { ok: false, erro: "Falta o WHATSAPP_TOKEN." };
  const versao = variavel("WHATSAPP_GRAPH_VERSION") || VERSAO_PADRAO;
  try {
    const resp = await fetch(`https://graph.facebook.com/${encodeURIComponent(versao)}/${caminho}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    const corpo = (await resp.json().catch(() => null)) as (T & { error?: { message?: string; error_user_msg?: string } }) | null;
    if (!resp.ok || !corpo || corpo.error) {
      return { ok: false, erro: corpo?.error?.error_user_msg || corpo?.error?.message || `HTTP ${resp.status}` };
    }
    return { ok: true, dados: corpo };
  } catch {
    return { ok: false, erro: "A Meta não respondeu a tempo." };
  }
}

/* ── Diagnóstico (tela de Conversas) ───────────────────────────── */

export interface NumeroMeta {
  id: string;
  telefone?: string;
  nome?: string;
  situacao?: string;
  verificacao?: string;
  qualidade?: string;
  /** Análise do nome de exibição (APPROVED, PENDING_REVIEW, DECLINED…). */
  statusNome?: string;
  /** Nome que foi pedido e ainda não virou o nome oficial, com o status do pedido. */
  nomeNovo?: string;
  statusNomeNovo?: string;
  emUso: boolean;
}

export interface ContaMeta {
  id: string;
  nome?: string;
  webhookLigado: boolean | null;
  numeros: NumeroMeta[];
  erro?: string;
}

export interface StatusIntegracao {
  configuracao: { token: boolean; chaveSecreta: boolean; tokenVerificacao: boolean; numero: boolean };
  numeroEmUso: string | null;
  token: { valido: boolean; expiraEm: string | null; erro?: string } | null;
  contas: ContaMeta[];
  /** Resumo do que falta, em português. */
  pendencias: string[];
  avisos: { criadoEm: string; resultado: string; detalhe: string | null }[];
  mensagens: number;
  menuAtivo: boolean;
  iaAtiva: boolean;
  iaChave: boolean;
}

/**
 * Pergunta à Meta o que o token enxerga: contas do WhatsApp, números (com a identificação certa),
 * se o app está assinado no webhook de cada conta. Guarda um resumo (sem segredos) no banco.
 */
export async function statusIntegracao(): Promise<StatusIntegracao> {
  const token = variavel("WHATSAPP_TOKEN")?.trim();
  const numeroEmUso = (await numeroConfigurado()) ?? null;
  const configuracao = {
    token: !!token,
    chaveSecreta: !!variavel("WHATSAPP_APP_SECRET"),
    tokenVerificacao: !!variavel("WHATSAPP_VERIFY_TOKEN"),
    numero: !!numeroEmUso,
  };
  const pendencias: string[] = [];
  let escopos: string[] = [];
  let infoToken: StatusIntegracao["token"] = null;
  const contas: ContaMeta[] = [];

  if (token) {
    // O próprio token pode ser inspecionado com ele mesmo.
    const dbg = await graph<{
      data?: {
        is_valid?: boolean;
        expires_at?: number;
        granular_scopes?: { scope: string; target_ids?: string[] }[];
        error?: { message?: string };
      };
    }>(`debug_token?input_token=${encodeURIComponent(token)}`);
    const d = dbg.ok ? dbg.dados.data : undefined;
    infoToken = dbg.ok
      ? {
          valido: !!d?.is_valid,
          expiraEm: d?.expires_at ? new Date(d.expires_at * 1000).toISOString() : null,
          erro: d?.is_valid ? undefined : d?.error?.message,
        }
      : { valido: false, expiraEm: null, erro: dbg.erro };

    const idsContas = new Set<string>();
    escopos = (d?.granular_scopes ?? []).map((g) => g.scope);
    for (const g of d?.granular_scopes ?? []) {
      if (g.scope.startsWith("whatsapp_business_")) for (const id of g.target_ids ?? []) if (/^\d{1,32}$/.test(id)) idsContas.add(id);
    }
    // Token de usuário do sistema pode vir sem a lista de contas: tenta as contas já conhecidas.
    for (const id of ((await lerConfig(CHAVE_CONTAS)) ?? "").split(",")) if (/^\d{1,32}$/.test(id)) idsContas.add(id);
    const appId = variavel("WHATSAPP_APP_ID")?.trim();

    for (const id of [...idsContas].slice(0, 10)) {
      const [info, nums, apps] = await Promise.all([
        graph<{ name?: string }>(`${id}?fields=name`),
        graph<{ data?: { id: string; display_phone_number?: string; verified_name?: string; status?: string; code_verification_status?: string; quality_rating?: string }[] }>(
          `${id}/phone_numbers?fields=id,display_phone_number,verified_name,status,code_verification_status,quality_rating`,
        ),
        graph<{ data?: { whatsapp_business_api_data?: { id?: string; name?: string } }[] }>(`${id}/subscribed_apps`),
      ]);
      const assinados = apps.ok ? (apps.dados.data ?? []) : null;
      contas.push({
        id,
        nome: info.ok ? info.dados.name : undefined,
        webhookLigado:
          assinados == null
            ? null
            : appId
              ? assinados.some((a) => a.whatsapp_business_api_data?.id === appId)
              : assinados.length > 0,
        numeros: nums.ok
          ? await Promise.all(
              (nums.dados.data ?? []).slice(0, 10).map(async (n) => {
                // Status da análise do nome: consulta à parte, para um campo que a Meta mude não derrubar o diagnóstico.
                const nome = await graph<{ name_status?: string; new_name_status?: string; new_display_name?: string }>(
                  `${n.id}?fields=name_status,new_name_status,new_display_name`,
                );
                return {
                  id: n.id,
                  telefone: n.display_phone_number,
                  nome: n.verified_name,
                  situacao: n.status,
                  verificacao: n.code_verification_status,
                  qualidade: n.quality_rating,
                  statusNome: nome.ok ? nome.dados.name_status : undefined,
                  nomeNovo: nome.ok ? nome.dados.new_display_name : undefined,
                  statusNomeNovo: nome.ok ? nome.dados.new_name_status : undefined,
                  emUso: n.id === numeroEmUso,
                };
              }),
            )
          : [],
        erro: nums.ok ? undefined : nums.erro,
      });
    }

    // Fica só com as contas que este token consegue ler; guarda as boas para a próxima vez.
    for (let i = contas.length - 1; i >= 0; i--) if (contas[i]!.erro && !contas[i]!.numeros.length && !contas[i]!.nome) contas.splice(i, 1);
    const conhecidas = new Set(((await lerConfig(CHAVE_CONTAS)) ?? "").split(",").filter((x) => /^\d{1,32}$/.test(x)));
    for (const c of contas) conhecidas.add(c.id);
    if (conhecidas.size) await gravarConfig(CHAVE_CONTAS, [...conhecidas].join(",")).catch(() => {});
    if (!escopos.some((e) => e.startsWith("whatsapp_business_"))) {
      pendencias.push("O token não tem as permissões do WhatsApp. Gere de novo marcando whatsapp_business_messaging e whatsapp_business_management.");
    }

    if (!infoToken.valido) pendencias.push("O token não é válido (vencido ou copiado errado). Gere outro na Meta e troque o WHATSAPP_TOKEN.");
    else if (!contas.length) pendencias.push("O token não dá acesso a nenhuma conta do WhatsApp. Gere de novo marcando a conta do número novo.");
    const emUso = contas.flatMap((c) => c.numeros.map((n) => ({ c, n }))).find((x) => x.n.emUso);
    if (numeroEmUso && contas.some((c) => c.id === numeroEmUso)) {
      pendencias.push("A identificação configurada é a da CONTA do WhatsApp, não a do número. Escolha o número abaixo.");
    } else if (!emUso && contas.length) {
      pendencias.push(
        "O número configurado não está entre os que o token enxerga. Se o número novo não aparece abaixo, gere o token de novo na Meta marcando a conta do número novo; se aparece, toque em \"Usar este número\".",
      );
    }
    if (emUso && emUso.n.situacao && emUso.n.situacao !== "CONNECTED") {
      pendencias.push(`O número ${emUso.n.telefone ?? ""} está "${emUso.n.situacao}" na Meta: falta registrar o número na API.`);
    }
    if (emUso && emUso.c.webhookLigado === false) {
      pendencias.push("O app não está ligado ao webhook da conta desse número: as mensagens não chegam ao CRM.");
    }
  } else {
    pendencias.push("Falta o WHATSAPP_TOKEN na Cloudflare.");
  }
  if (!configuracao.chaveSecreta) pendencias.push("Falta o WHATSAPP_APP_SECRET na Cloudflare.");

  const avisos = await consultar<{ criado_em: string; resultado: string; detalhe: string | null }>(
    `SELECT criado_em, resultado, detalhe FROM avisos_whatsapp ORDER BY id DESC LIMIT 10`,
  );
  const [total] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM mensagens_whatsapp`);
  const resultado: StatusIntegracao = {
    configuracao,
    numeroEmUso,
    token: infoToken,
    contas,
    pendencias,
    avisos: avisos.map((a) => ({ criadoEm: a.criado_em, resultado: a.resultado, detalhe: a.detalhe })),
    mensagens: Number(total?.n ?? 0),
    menuAtivo: await menuAtivo(),
    iaAtiva: await iaLigada(),
    iaChave: iaTemChave(),
  };
  // Resumo sem segredos, para conferir a integração direto no banco.
  await gravarConfig(
    CHAVE_DIAGNOSTICO,
    JSON.stringify({ em: new Date().toISOString(), numeroEmUso, token: infoToken, escopos, contas, pendencias }),
  ).catch(() => {});
  return resultado;
}

/** Escolhe o número que o CRM usa (precisa ser um dos que o token enxerga). */
export async function escolherNumero(corpo: unknown): Promise<{ ok: true }> {
  const id = String((corpo as { id?: unknown })?.id ?? "");
  if (!/^\d{1,32}$/.test(id)) throw new ErroWhatsapp("Identificação inválida.", 400);
  const info = await graph<{ id: string }>(`${id}?fields=id,display_phone_number`);
  if (!info.ok) throw new ErroWhatsapp(`A Meta não confirmou esse número: ${info.erro}`, 400);
  await gravarConfig(CHAVE_NUMERO, id);
  return { ok: true };
}

/** Liga o app ao webhook da conta do WhatsApp (sem isso, as mensagens não chegam). */
export async function ligarWebhook(contaId: string): Promise<{ ok: true }> {
  const r = await graph<{ success?: boolean }>(`${contaId}/subscribed_apps`, { method: "POST" });
  if (!r.ok) throw new ErroWhatsapp(`A Meta não ligou o webhook: ${r.erro}`, 502);
  return { ok: true };
}

/** Registra o número na API (situação "Conectado"). O PIN de 6 dígitos vira a verificação em duas etapas. */
export async function registrarNumero(numeroId: string, corpo: unknown): Promise<{ ok: true }> {
  const pin = String((corpo as { pin?: unknown })?.pin ?? "");
  if (!/^\d{6}$/.test(pin)) throw new ErroWhatsapp("O PIN precisa ter 6 dígitos.", 400);
  const r = await graph<{ success?: boolean }>(`${numeroId}/register`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", pin }),
  });
  if (!r.ok) throw new ErroWhatsapp(`A Meta não registrou o número: ${r.erro}`, 502);
  return { ok: true };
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
export function telefoneDoCrm(waId: string): string {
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

/**
 * Transforma um contato compartilhado no WhatsApp em lead (origem "indicação"). Se o telefone já é de um lead,
 * devolve esse lead sem criar outro. Fica no mesmo produto de quem indicou, em "Novo".
 */
export async function contatoParaLead(telefone: string, corpo: unknown): Promise<{ leadId: number; jaExistia: boolean; telefone: string | null }> {
  const c = (corpo ?? {}) as { mensagemId?: unknown; indice?: unknown };
  const mensagemId = Number(c.mensagemId);
  const indice = Number(c.indice);
  if (!Number.isSafeInteger(mensagemId) || mensagemId < 1 || !Number.isSafeInteger(indice) || indice < 0) {
    throw new ErroWhatsapp("Escolha o contato.", 400);
  }
  const [m] = await consultar<{ texto: string | null; lead_id: number | null; criado_em: string }>(
    `SELECT texto, lead_id, criado_em FROM mensagens_whatsapp WHERE id = ? AND telefone = ? AND tipo = 'contacts'`,
    [mensagemId, telefone],
  );
  const bloco = m?.texto?.split(/\n{2,}/)[indice];
  if (!m || !bloco) throw new ErroWhatsapp("Contato não encontrado nesta mensagem.", 404);

  const [nomeBruto, ...resto] = bloco.split("\n");
  const telefones = resto.filter((l) => /^\+?[\d\s().-]{8,}$/.test(l));
  const email = resto.find((l) => l.includes("@") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l))?.slice(0, 160) ?? null;
  const empresa = resto.find((l) => !telefones.includes(l) && !l.includes("@"))?.slice(0, 160) ?? null;
  const nome = (nomeBruto ?? "").trim().slice(0, 120);
  if (nome.length < 2) throw new ErroWhatsapp("O contato veio sem nome.", 422);

  // Mesmo telefone de algum lead: não duplica.
  const chaves = telefones.map(chaveTelefone).filter((x): x is string => !!x);
  if (chaves.length) {
    const leads = await consultar<{ id: number; telefone: string }>(`SELECT id, telefone FROM leads WHERE telefone IS NOT NULL`);
    const achado = leads.find((l) => chaves.includes(chaveTelefone(l.telefone) ?? ""));
    if (achado) return { leadId: achado.id, jaExistia: true, telefone: achado.telefone };
  }
  if (email) {
    const [porEmail] = await consultar<{ id: number; telefone: string | null }>(`SELECT id, telefone FROM leads WHERE lower(email) = lower(?) LIMIT 1`, [email]);
    if (porEmail) return { leadId: porEmail.id, jaExistia: true, telefone: porEmail.telefone };
  }
  const numero = telefones.map((t) => numeroWhatsapp(t)).find(Boolean) ?? null;
  const tel = numero ? telefoneDoCrm(numero) : (telefones[0]?.slice(0, 30) ?? null);

  const [indicador] = m.lead_id
    ? await consultar<{ nome: string; negocio_produto: number | null }>(
        `SELECT l.nome, (SELECT produto_id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1) AS negocio_produto FROM leads l WHERE l.id = ?`,
        [m.lead_id],
      )
    : [];
  const dia = new Date(m.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const obs = `Contato compartilhado pelo WhatsApp${indicador ? ` por ${indicador.nome}` : ""} em ${dia}.`;
  const [lead] = await consultar<{ id: number }>(
    `INSERT INTO leads (nome, organizacao, tipo, origem, telefone, email, observacoes)
     VALUES (?, ?, 'outro', 'indicacao', ?, ?, ?) RETURNING id`,
    [nome, empresa, tel, email, obs],
  );
  if (!lead) throw new ErroWhatsapp("Não consegui criar o lead.", 500);
  if (indicador?.negocio_produto) {
    await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo')`, [lead.id, indicador.negocio_produto]);
  }
  return { leadId: lead.id, jaExistia: false, telefone: tel };
}

/* ── Conversas (tela do CRM) ───────────────────────────────────── */

/** Conversas (contatos) com mensagem não lida; o número de mensagens de cada uma aparece na lista. */
export async function contarNaoLidas(): Promise<number> {
  const [resultado] = await consultar<{ total: number }>(
    "SELECT count(DISTINCT telefone) AS total FROM mensagens_whatsapp WHERE direcao = 'entrada' AND lida_no_crm = 0",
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
    produto_id: number | null;
    produto: string | null;
    produto_cor: string | null;
    rascunho_texto: string | null;
    rascunho_em: string | null;
  }>(
    `SELECT t.telefone, t.ultima_em, t.ultima_entrada, t.nao_lidas,
            u.texto AS ultimo_texto, u.tipo AS ultimo_tipo, u.direcao AS ultima_direcao,
            l.id AS lead_id, l.nome AS lead_nome, l.organizacao,
            pr.id AS produto_id, pr.nome AS produto, pr.cor AS produto_cor,
            ra.texto AS rascunho_texto, ra.atualizado_em AS rascunho_em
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
       LEFT JOIN negocios n ON n.id = (
            SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
       LEFT JOIN rascunhos_atendimento ra ON ra.telefone = t.telefone
      ORDER BY t.ultima_em DESC
      LIMIT 300`,
  );
  const agora = Date.now();
  return linhas.map((c) => {
    const janela = situacaoJanela(c.ultima_entrada, agora);
    return {
      telefone: c.telefone,
      telefoneFormatado: telefoneDoCrm(c.telefone),
      leadId: c.lead_id,
      leadNome: c.lead_nome,
      organizacao: c.organizacao,
      produtoId: c.produto_id,
      produto: c.produto,
      produtoCor: c.produto_cor,
      ultimaEm: c.ultima_em,
      ultimoTexto: c.ultimo_texto,
      ultimoTipo: c.ultimo_tipo,
      ultimaDirecao: c.ultima_direcao,
      naoLidas: Number(c.nao_lidas) || 0,
      janelaAteEm: janela.ateEm,
      janelaAberta: janela.aberta,
      rascunho: c.rascunho_texto != null && c.rascunho_em != null ? { texto: c.rascunho_texto, atualizadoEm: c.rascunho_em } : null,
    };
  });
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
    origem: string | null;
  }>(
    `SELECT id, direcao, tipo, texto, midia_id, status, erro, criado_em, origem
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
    origem: m.origem === "agente" ? "agente" : null,
  }));
}

/** Tipos aceitos por formato (os mesmos que a Meta aceita no WhatsApp). */
const TIPOS_MIDIA: Record<string, string[]> = {
  image: ["image/jpeg", "image/png"],
  sticker: ["image/webp"],
  audio: ["audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg"],
  video: ["video/mp4", "video/3gpp"],
  document: [
    "application/pdf",
    "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
};

/** Nome de arquivo seguro para o cabeçalho Content-Disposition. */
const nomeArquivo = (nome: string | null) =>
  (nome ?? "arquivo").replace(/[^\p{L}\p{N}._ -]/gu, "").trim().slice(0, 100) || "arquivo";

export async function abrirMidia(telefone: string, id: number): Promise<Response> {
  const [mensagem] = await consultar<{ midia_id: string; tipo: string; texto: string | null }>(
    "SELECT midia_id, tipo, texto FROM mensagens_whatsapp WHERE id = ? AND telefone = ? AND midia_id IS NOT NULL",
    [id, telefone],
  );
  const tipos = mensagem && TIPOS_MIDIA[mensagem.tipo];
  if (!mensagem || !tipos) throw new ErroWhatsapp("Mídia não encontrada.", 404);
  const token = variavel("WHATSAPP_TOKEN");
  const numeroId = await numeroConfigurado();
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
  const headers = new Headers({ "Content-Type": contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  // Documento sempre como download (nunca aberto como página no domínio do CRM).
  if (mensagem.tipo === "document") {
    headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(nomeArquivo(mensagem.texto))}`);
  }
  return new Response(arquivo.body, { headers });
}

export async function marcarComoLidas(telefone: string): Promise<void> {
  await consultar(
    `UPDATE mensagens_whatsapp SET lida_no_crm = 1 WHERE telefone = ? AND direcao = 'entrada' AND lida_no_crm = 0`,
    [telefone],
  );
}

/* ── Atendimento automático (menu de produtos) ────────────────── */

const CHAVE_MENU = "whatsapp_menu";
const ID_OUTRO = "assunto:outro";

/** Como cada produto aparece no menu do WhatsApp (título até 24 caracteres, descrição até 72). */
const MENU_PRODUTO: Record<string, { titulo: string; descricao: string }> = {
  "Nuvox Federações": { titulo: "Nuvox Sistemas", descricao: "Sistema para federações" },
  "Nuvox Combat": { titulo: "Nuvox Combat", descricao: "Eventos e competições" },
  "Nuvox Academia": { titulo: "Nuvox Academia", descricao: "Gestão de academias" },
  GovEscolar: { titulo: "GovEscolar", descricao: "Gestão escolar para redes de ensino" },
};

export async function menuAtivo(): Promise<boolean> {
  return (await lerConfig(CHAVE_MENU)) !== "desligado";
}

export async function definirIaWhatsapp(corpo: unknown): Promise<{ ativo: boolean }> {
  const ativo = (corpo as { ativo?: unknown })?.ativo;
  if (typeof ativo !== "boolean") throw new ErroWhatsapp("Envie { ativo: true | false }.", 400);
  if (ativo && !iaTemChave()) {
    throw new ErroWhatsapp("Falta a chave da Anthropic: crie o segredo ANTHROPIC_API_KEY no Cloudflare (Workers → nuvox-crm → Settings → Variables and Secrets).", 409);
  }
  return definirIa(ativo);
}

export async function definirMenu(corpo: unknown): Promise<{ ativo: boolean }> {
  const ativo = (corpo as { ativo?: unknown })?.ativo;
  if (typeof ativo !== "boolean") throw new ErroWhatsapp("Envie { ativo: true | false }.", 400);
  await gravarConfig(CHAVE_MENU, ativo ? "ligado" : "desligado");
  return { ativo };
}

/**
 * Logo que a mensagem chega:
 * - resposta ao menu (lista): coloca o lead no Pipeline com o produto escolhido e confirma;
 * - lead ainda sem produto e sem menu nas últimas 24 h: manda o menu "sobre qual produto?".
 */
/** Palavras que identificam cada produto na mensagem pronta do link/QR (sem acento, minúsculas). */
const PALAVRAS_PRODUTO: Record<string, string[]> = {
  "Nuvox Federações": ["nuvox sistemas", "nuvox federacoes", "sistema para federacao", "sistema da federacao"],
  "Nuvox Combat": ["nuvox combat"],
  "Nuvox Academia": ["nuvox academia"],
  GovEscolar: ["govescolar", "gov escolar"],
};

async function produtoDoTexto(texto: string): Promise<{ id: number; nome: string } | null> {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const nome = Object.entries(PALAVRAS_PRODUTO).find(([, palavras]) => palavras.some((p) => t.includes(p)))?.[0];
  if (!nome) return null;
  const [produto] = await consultar<{ id: number; nome: string }>(`SELECT id, nome FROM produtos WHERE nome = ?`, [nome]);
  return produto ?? null;
}

/** Número da Nuvox como aparece no WhatsApp (só dígitos), para o link wa.me e o QR Code. */
export async function numeroPublico(): Promise<{ telefone: string | null }> {
  const numeroId = await numeroConfigurado();
  if (!numeroId) return { telefone: null };
  const guardado = await lerConfig("whatsapp_numero_publico");
  try {
    const g = guardado ? (JSON.parse(guardado) as { id: string; telefone: string }) : null;
    if (g?.id === numeroId && g.telefone) return { telefone: g.telefone };
  } catch {
    /* refaz a consulta */
  }
  const r = await graph<{ display_phone_number?: string }>(`${encodeURIComponent(numeroId)}?fields=display_phone_number`);
  const telefone = r.ok ? (r.dados.display_phone_number ?? "").replace(/\D/g, "") : "";
  if (!telefone) throw new ErroWhatsapp(`Não deu para ler o número na Meta${r.ok ? "" : `: ${r.erro}`}.`, 502);
  await gravarConfig("whatsapp_numero_publico", JSON.stringify({ id: numeroId, telefone }));
  return { telefone };
}

/** Devolve true quando o menu/atendimento fixo já respondeu (a IA não fala por cima). */
async function atendimentoAutomatico(m: MensagemMeta, leadId: number | null): Promise<boolean> {
  if (!m.from || !leadId) return false;
  await avancarSeRespondeu(m.from, leadId);
  if (!(await menuAtivo())) {
    // Menu desligado: ainda assim, quem chega pelo link de um produto já entra no Pipeline com ele.
    const produto = m.type === "text" ? await produtoDoTexto(m.text?.body ?? "") : null;
    const [temNegocio] = produto ? await consultar(`SELECT 1 FROM negocios WHERE lead_id = ? LIMIT 1`, [leadId]) : [1];
    if (produto && !temNegocio) await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo')`, [leadId, produto.id]);
    return false;
  }
  const escolha = m.interactive?.list_reply ?? m.interactive?.button_reply;

  if (m.type === "interactive" && escolha?.id) {
    if (escolha.id === ID_OUTRO) {
      await responderAuto(m.from, leadId, "Certo! Alguém da equipe Nuvox já vai falar com você por aqui. 🙂");
      return true;
    }
    const produtoId = Number(/^produto:(\d+)$/.exec(escolha.id)?.[1]);
    const [produto] = produtoId ? await consultar<{ id: number; nome: string }>(`SELECT id, nome FROM produtos WHERE id = ?`, [produtoId]) : [];
    if (!produto) return false;
    const [negocio] = await consultar<{ id: number; etapa: string; produto_id: number }>(
      `SELECT id, etapa, produto_id FROM negocios WHERE lead_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      [leadId],
    );
    if (!negocio) {
      await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo')`, [leadId, produto.id]);
    } else if (negocio.etapa === "novo" && negocio.produto_id !== produto.id) {
      await consultar(`UPDATE negocios SET produto_id = ? WHERE id = ?`, [produto.id, negocio.id]);
    }
    const nome = MENU_PRODUTO[produto.nome]?.titulo ?? produto.nome;
    await responderAuto(m.from, leadId, `Perfeito! Um especialista em ${nome} já vai falar com você por aqui. 🙂`);
    return true;
  }

  // Já tem produto (está no Pipeline) ou já recebeu o menu há pouco: deixa a conversa com você.
  const [temNegocio] = await consultar(`SELECT 1 FROM negocios WHERE lead_id = ? LIMIT 1`, [leadId]);
  if (temNegocio) return false;

  // Veio pelo link/QR com mensagem pronta ("Quero conhecer a Nuvox Academia"): já direciona, sem menu.
  const pelaMensagem = m.type === "text" ? await produtoDoTexto(m.text?.body ?? "") : null;
  if (pelaMensagem) {
    await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo')`, [leadId, pelaMensagem.id]);
    const nome = MENU_PRODUTO[pelaMensagem.nome]?.titulo ?? pelaMensagem.nome;
    await responderAuto(m.from, leadId, `Olá! 👋 Aqui é a Nuvox. Um especialista em ${nome} já vai falar com você por aqui. 🙂`);
    return true;
  }
  const [menuRecente] = await consultar(
    `SELECT 1 FROM mensagens_whatsapp WHERE telefone = ? AND direcao = 'saida' AND tipo = 'menu' AND criado_em > ? LIMIT 1`,
    [m.from, new Date(Date.now() - JANELA_MS).toISOString()],
  );
  if (menuRecente) return true;

  const produtos = await consultar<{ id: number; nome: string }>(`SELECT id, nome FROM produtos ORDER BY id`);
  const linhas = [
    ...produtos.map((p) => ({
      id: `produto:${p.id}`,
      title: (MENU_PRODUTO[p.nome]?.titulo ?? p.nome).slice(0, 24),
      description: (MENU_PRODUTO[p.nome]?.descricao ?? "").slice(0, 72),
    })),
    { id: ID_OUTRO, title: "Outro assunto", description: "Falar com a equipe" },
  ].slice(0, 10);
  const texto = "Olá! 👋 Aqui é a Nuvox. Para te atender melhor, sobre qual produto você quer conversar?";
  const wamid = await enviarParaMeta(m.from, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: texto },
      footer: { text: "Toque em Ver opções e escolha" },
      action: { button: "Ver opções", sections: [{ title: "Produtos", rows: linhas }] },
    },
  });
  await salvarEnviada(wamid, leadId, m.from, "menu", `${texto}\n\n${linhas.map((l) => `• ${l.title}`).join("\n")}`);
  return true;
}

/**
 * Lead que recebeu um modelo/campanha da Nuvox e respondeu: sai de "Novo" e vai para "Contato".
 * (Quem chega sozinho pelo menu fica em Novo até você mover.)
 */
async function avancarSeRespondeu(telefone: string, leadId: number) {
  const [negocio] = await consultar<{ id: number; etapa: string }>(
    `SELECT id, etapa FROM negocios WHERE lead_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId],
  );
  if (negocio?.etapa !== "novo") return;
  const [chamado] = await consultar(
    `SELECT 1 FROM mensagens_whatsapp WHERE (telefone = ? OR lead_id = ?) AND direcao = 'saida' AND tipo = 'template' LIMIT 1`,
    [telefone, leadId],
  );
  if (chamado) await moverNegocio(negocio.id, "contato");
}

/** Atendente com IA: responde quem escreveu (se estiver ligado). Falhas só vão para o log. */
async function atendimentoComIa(m: MensagemMeta, leadId: number | null) {
  if (!m.from) return;
  const telefone = m.from;
  const resultado = await atenderComIa(
    { telefone, leadId, tipo: m.type ?? "desconhecido", texto: textoDe(m) ?? "" },
    {
      texto: async (bruto) => {
        const corpo = await aplicarLinks(bruto, telefone, leadId);
        await salvarEnviada(await enviarParaMeta(telefone, { type: "text", text: { body: corpo, preview_url: false } }), leadId, telefone, "text", corpo);
      },
    },
  );
  if (resultado !== "desligada") console.log("[whatsapp] atendente IA:", resultado);
}

async function responderAuto(telefone: string, leadId: number, texto: string) {
  const wamid = await enviarParaMeta(telefone, { type: "text", text: { body: texto, preview_url: false } });
  await salvarEnviada(wamid, leadId, telefone, "text", texto);
}

/* ── Envio ─────────────────────────────────────────────────────── */

/** Última mensagem recebida desse número: diz se a janela de 24 h está aberta e de qual lead é. */
async function janelaDe(telefone: string): Promise<{ aberta: boolean; leadId: number | null }> {
  const [ultima] = await consultar<{ criado_em: string; lead_id: number | null }>(
    `SELECT criado_em, lead_id FROM mensagens_whatsapp
      WHERE telefone = ? AND direcao = 'entrada' ORDER BY criado_em DESC, id DESC LIMIT 1`,
    [telefone],
  );
  return { aberta: !!ultima && Date.parse(ultima.criado_em) + JANELA_MS > Date.now(), leadId: ultima?.lead_id ?? null };
}

const MSG_JANELA =
  "Passaram 24 horas desde a última mensagem do cliente (ou ele ainda não escreveu). Pela regra da Meta, agora só dá para chamar com um modelo de mensagem aprovado.";

/** Envia uma mensagem pela Graph API e devolve o wamid. */
export async function enviarParaMeta(telefone: string, conteudo: Record<string, unknown>): Promise<string> {
  return (await enviarParaMetaComContato(telefone, conteudo)).wamid;
}

/**
 * Envia e devolve também o número como a Meta o conhece (wa_id). No Brasil ele
 * pode vir sem o 9º dígito: as respostas chegam desse número, então a conversa
 * deve ser gravada nele para não se dividir em duas.
 */
export async function enviarParaMetaComContato(telefone: string, conteudo: Record<string, unknown>): Promise<{ wamid: string; waId: string }> {
  const numeroId = await numeroConfigurado();
  if (!variavel("WHATSAPP_TOKEN") || !numeroId) throw new ErroWhatsapp("WhatsApp ainda não configurado no servidor.", 503);
  const r = await graph<{ messages?: { id?: string }[]; contacts?: { wa_id?: string }[] }>(`${encodeURIComponent(numeroId)}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: telefone, ...conteudo }),
  });
  const wamid = r.ok ? r.dados.messages?.[0]?.id : undefined;
  if (!wamid) throw new ErroWhatsapp(`A Meta recusou o envio: ${r.ok ? "sem identificação da mensagem" : r.erro}`, 502);
  const waId = r.ok ? r.dados.contacts?.[0]?.wa_id : undefined;
  return { wamid, waId: waId && telefoneValido(waId) ? waId : telefone };
}

export async function salvarEnviada(
  wamid: string,
  leadId: number | null,
  telefone: string,
  tipo: string,
  texto: string | null,
  midiaId: string | null = null,
  origem: "agente" | null = null,
): Promise<MensagemWhatsapp> {
  const [salva] = await consultar<{ id: number; criado_em: string }>(
    `INSERT INTO mensagens_whatsapp (wamid, lead_id, telefone, direcao, tipo, texto, status, lida_no_crm, midia_id, origem)
     VALUES (?, ?, ?, 'saida', ?, ?, 'enviada', 1, ?, ?)
     RETURNING id, criado_em`,
    [wamid, leadId, telefone, tipo, texto, midiaId, origem],
  );
  return { id: salva!.id, direcao: "saida", tipo, texto, status: "enviada", erro: null, criadoEm: salva!.criado_em, temMidia: !!midiaId, origem };
}

/** Responde com texto livre. Só dentro da janela de 24 h aberta pela última mensagem do cliente. */
export async function enviarTexto(telefone: string, corpo: unknown, opcoes?: { origem?: "agente" | null }): Promise<MensagemWhatsapp> {
  const texto = typeof (corpo as { texto?: unknown })?.texto === "string" ? (corpo as { texto: string }).texto.trim() : "";
  if (!texto) throw new ErroWhatsapp("Escreva a mensagem.", 400);
  if (texto.length > 4096) throw new ErroWhatsapp("Mensagem longa demais (máximo de 4.096 caracteres).", 400);
  const janela = await janelaDe(telefone);
  if (!janela.aberta) throw new ErroWhatsapp(MSG_JANELA, 409);
  const corpoFinal = await aplicarLinks(texto, telefone, janela.leadId);
  const wamid = await enviarParaMeta(telefone, { type: "text", text: { body: corpoFinal, preview_url: false } });
  await pausarIa(telefone, 12, "a equipe respondeu").catch(() => {});
  return salvarEnviada(wamid, janela.leadId, telefone, "text", corpoFinal, null, opcoes?.origem === "agente" ? "agente" : null);
}

/** Limites da Meta por formato (em bytes). */
const LIMITE_MIDIA: Record<string, number> = {
  image: 5 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  document: 20 * 1024 * 1024,
};

/** Envia áudio, foto, vídeo ou documento (multipart: arquivo + legenda). Só dentro da janela de 24 h. */
export async function enviarMidia(telefone: string, req: Request): Promise<MensagemWhatsapp> {
  const form = await req.formData().catch(() => null);
  const arquivo = form?.get("arquivo");
  if (!arquivo || typeof arquivo === "string") throw new ErroWhatsapp("Envie um arquivo.", 400);
  const mime = arquivo.type.split(";")[0]!.trim().toLowerCase();
  const tipo = Object.keys(LIMITE_MIDIA).find((t) => TIPOS_MIDIA[t]!.includes(mime));
  if (!tipo) throw new ErroWhatsapp("Formato não aceito pelo WhatsApp. Use foto (JPG/PNG), áudio, vídeo MP4 ou PDF/Office.", 415);
  if (arquivo.size > LIMITE_MIDIA[tipo]!) {
    throw new ErroWhatsapp(`Arquivo grande demais (máximo de ${Math.round(LIMITE_MIDIA[tipo]! / 1024 / 1024)} MB para esse formato).`, 413);
  }
  const legendaBruta = form?.get("legenda");
  const legenda = typeof legendaBruta === "string" && legendaBruta.trim() ? legendaBruta.trim().slice(0, 1024) : null;

  const janela = await janelaDe(telefone);
  if (!janela.aberta) throw new ErroWhatsapp(MSG_JANELA, 409);
  const numeroId = await numeroConfigurado();
  if (!numeroId) throw new ErroWhatsapp("WhatsApp ainda não configurado no servidor.", 503);

  // 1) sobe o arquivo para a Meta; 2) manda a mensagem apontando para ele
  const envio = new FormData();
  envio.append("messaging_product", "whatsapp");
  envio.append("type", mime);
  envio.append("file", arquivo, nomeArquivo(arquivo.name));
  const token = variavel("WHATSAPP_TOKEN")!.trim();
  const versao = variavel("WHATSAPP_GRAPH_VERSION") || VERSAO_PADRAO;
  const subida = await fetch(`https://graph.facebook.com/${encodeURIComponent(versao)}/${encodeURIComponent(numeroId)}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: envio,
    redirect: "manual",
  });
  const dados = (await subida.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
  if (!subida.ok || !dados?.id) throw new ErroWhatsapp(`A Meta não aceitou o arquivo: ${dados?.error?.message ?? `HTTP ${subida.status}`}`, 502);

  const nome = nomeArquivo(arquivo.name);
  const midia: Record<string, unknown> = { id: dados.id };
  if (legenda && tipo !== "audio") midia.caption = legenda;
  if (tipo === "document") midia.filename = nome;
  const wamid = await enviarParaMeta(telefone, { type: tipo, [tipo]: midia });
  await pausarIa(telefone, 12, "a equipe respondeu").catch(() => {});
  return salvarEnviada(wamid, janela.leadId, telefone, tipo, tipo === "document" ? (legenda ?? nome) : legenda, dados.id);
}

/* ── Modelos de mensagem (iniciar conversa) ────────────────────── */

const CHAVE_WABA = "whatsapp_waba_id";

/** Conta do WhatsApp do número em uso (descobre e guarda na primeira vez). */
async function contaDoNumero(): Promise<string> {
  const numeroId = await numeroConfigurado();
  if (!numeroId) throw new ErroWhatsapp("WhatsApp ainda não configurado no servidor.", 503);
  const salva = await lerConfig(CHAVE_WABA);
  if (salva?.startsWith(numeroId + ":")) return salva.slice(numeroId.length + 1);
  for (const id of ((await lerConfig(CHAVE_CONTAS)) ?? "").split(",").filter((x) => /^\d{1,32}$/.test(x))) {
    const r = await graph<{ data?: { id: string }[] }>(`${id}/phone_numbers?fields=id`);
    if (r.ok && r.dados.data?.some((n) => n.id === numeroId)) {
      await gravarConfig(CHAVE_WABA, `${numeroId}:${id}`);
      return id;
    }
  }
  throw new ErroWhatsapp("Não achei a conta do WhatsApp desse número. Abra Conversas → Status → Atualizar e tente de novo.", 404);
}

export interface ModeloWhatsapp {
  nome: string;
  idioma: string;
  categoria: string;
  corpo: string;
  variaveis: number;
}

type ComponenteMeta = { type: string; format?: string; text?: string };

/** Modelos aprovados que o CRM sabe enviar (texto, com variáveis só no corpo). */
export async function listarModelos(): Promise<ModeloWhatsapp[]> {
  const conta = await contaDoNumero();
  const r = await graph<{ data?: { name: string; language: string; status: string; category: string; components?: ComponenteMeta[] }[] }>(
    `${conta}/message_templates?fields=name,language,status,category,components&limit=200`,
  );
  if (!r.ok) throw new ErroWhatsapp(`A Meta não listou os modelos: ${r.erro}`, 502);
  return (r.dados.data ?? [])
    .filter((m) => m.status === "APPROVED")
    .filter((m) => {
      const cab = m.components?.find((c) => c.type === "HEADER");
      return !cab || (cab.format === "TEXT" && !/\{\{/.test(cab.text ?? ""));
    })
    .map((m) => {
      const corpo = m.components?.find((c) => c.type === "BODY")?.text ?? "";
      const nums = [...corpo.matchAll(/\{\{(\d+)\}\}/g)].map((x) => Number(x[1]));
      return { nome: m.name, idioma: m.language, categoria: m.category, corpo, variaveis: nums.length ? Math.max(...nums) : 0 };
    });
}

/** Inicia (ou retoma) a conversa com um modelo aprovado. Funciona fora da janela de 24 h. */
export async function enviarModelo(telefone: string, corpo: unknown): Promise<MensagemWhatsapp> {
  const c = (corpo ?? {}) as { nome?: unknown; idioma?: unknown; variaveis?: unknown; leadId?: unknown };
  const nome = typeof c.nome === "string" ? c.nome : "";
  const idioma = typeof c.idioma === "string" ? c.idioma : "";
  const valores = Array.isArray(c.variaveis) ? c.variaveis.map((v) => String(v ?? "").trim().slice(0, 1000)) : [];
  const modelo = (await listarModelos()).find((m) => m.nome === nome && m.idioma === idioma);
  if (!modelo) throw new ErroWhatsapp("Modelo não encontrado ou ainda não aprovado pela Meta.", 404);
  if (valores.length < modelo.variaveis || valores.slice(0, modelo.variaveis).some((v) => !v)) {
    throw new ErroWhatsapp("Preencha todos os campos do modelo.", 400);
  }
  const usados = valores.slice(0, modelo.variaveis);
  const componentes = usados.length ? [{ type: "body", parameters: usados.map((text) => ({ type: "text", text })) }] : [];
  const { wamid, waId } = await enviarParaMetaComContato(telefone, {
    type: "template",
    template: { name: modelo.nome, language: { code: modelo.idioma }, components: componentes },
  });

  let leadId = Number(c.leadId);
  if (!Number.isInteger(leadId) || leadId <= 0 || !(await consultar(`SELECT 1 FROM leads WHERE id = ?`, [leadId])).length) {
    leadId = (await janelaDe(telefone)).leadId ?? (await leadDoTelefone(telefone)) ?? 0;
  }
  const texto = modelo.corpo.replace(/\{\{(\d+)\}\}/g, (_, n) => usados[Number(n) - 1] ?? "");
  // O número pode mudar (wa_id sem o 9º dígito): a tela abre a conversa no número certo.
  return { ...(await salvarEnviada(wamid, leadId || null, waId, "template", texto)), telefone: waId };
}

/** Telefone da rota: só dígitos, 8 a 15 (formato da Meta). */
export const telefoneValido = (t: string) => /^\d{8,15}$/.test(t);

/** Id da última mensagem: 1 leitura. A tela pergunta isto a cada poucos segundos e só recarrega as listas quando muda. */
export async function pulsoMensagens(): Promise<{ id: number }> {
  const [l] = await consultar<{ id: number | null }>("SELECT max(id) AS id FROM mensagens_whatsapp");
  return { id: Number(l?.id) || 0 };
}
