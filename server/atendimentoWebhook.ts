/**
 * Avisa o agente Atendimento quando uma mensagem de cliente entra no WhatsApp.
 *
 * Só dispara se ATENDIMENTO_WEBHOOK_URL e ATENDIMENTO_WEBHOOK_SECRET estiverem
 * definidos e não vazios. O POST vai em ctx.waitUntil: não atrasa o 200 da Meta
 * e uma falha aqui não desfaz a gravação da mensagem.
 *
 * Corpo JSON (mínimo), timestamp em ISO-8601 UTC — o mesmo valor gravado em
 * mensagens_whatsapp.criado_em:
 *   { "telefone": "<dígitos>", "id": <id gravado>, "wamid": "<id da Meta>", "timestamp": "<ISO-8601>" }
 *
 * Assinatura (Stripe-style, Web Crypto), sobre o corpo cru enviado:
 *   X-Nuvox-Signature: t=<unix segundos>,v1=<hex HMAC-SHA256(segredo, `${t}.${rawBody}`)>
 * Content-Type: application/json. O segredo não vai em Authorization.
 */
import { variavel, type ContextoExecucao } from "./config.js";

const encoder = new TextEncoder();
const TIMEOUT_MS = 5000;

export interface EventoMensagemCliente {
  /** Telefone do cliente, só dígitos, como em mensagens_whatsapp.telefone. */
  telefone: string;
  /** Chave primária gravada em mensagens_whatsapp.id. */
  id: number;
  /** Id da mensagem na Meta (coluna wamid). */
  wamid: string;
  /** ISO-8601 UTC, igual a mensagens_whatsapp.criado_em. */
  timestamp: string;
}

/** Mensagem inbound de cliente. Eco/saída (tem destinatário ou from é o número da empresa) e aviso de sistema ficam de fora. Status da Meta nem chega aqui. */
export function mensagemDeCliente(mensagem: { from?: string; to?: string; type?: string }, telefoneDaEmpresa?: string): boolean {
  if (mensagem.to?.trim()) return false;
  if (mensagem.type === "system") return false;
  const empresa = telefoneDaEmpresa?.replace(/\D/g, "");
  if (empresa && mensagem.from === empresa) return false;
  return true;
}

export function webhookAtendimentoConfigurado(): boolean {
  return !!(variavel("ATENDIMENTO_WEBHOOK_URL")?.trim() && variavel("ATENDIMENTO_WEBHOOK_SECRET")?.trim());
}

/** Corpo cru que é assinado e enviado. A ordem das chaves faz parte do contrato. */
export function corpoNotificacao(evento: EventoMensagemCliente): string {
  return JSON.stringify({
    telefone: evento.telefone,
    id: evento.id,
    wamid: evento.wamid,
    timestamp: evento.timestamp,
  });
}

export async function assinaturaNuvox(segredo: string, rawBody: string, unixSegundos: number): Promise<string> {
  const chave = await crypto.subtle.importKey("raw", encoder.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", chave, encoder.encode(`${unixSegundos}.${rawBody}`));
  const bytes = new Uint8Array(mac);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `t=${unixSegundos},v1=${hex}`;
}

function nomeErro(e: unknown): string {
  return e instanceof Error ? e.name : "Erro";
}

export async function notificarMensagemCliente(
  evento: EventoMensagemCliente,
  opcoes?: { fetchImpl?: typeof fetch; agora?: () => number },
): Promise<void> {
  const url = variavel("ATENDIMENTO_WEBHOOK_URL")?.trim();
  const segredo = variavel("ATENDIMENTO_WEBHOOK_SECRET")?.trim();
  if (!url || !segredo) return;
  const rawBody = corpoNotificacao(evento);
  const unix = Math.floor(opcoes?.agora?.() ?? Date.now() / 1000);
  try {
    const assinatura = await assinaturaNuvox(segredo, rawBody, unix);
    const resp = await (opcoes?.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Nuvox-Signature": assinatura,
      },
      body: rawBody,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => undefined);
      console.error("[atendimento] webhook respondeu", resp.status);
    }
  } catch (e) {
    console.error("[atendimento] falha ao avisar o webhook", nomeErro(e));
  }
}

/** Agenda o POST sem bloquear a resposta à Meta. Sem URL ou segredo, não faz nada. */
export function agendarNotificacaoAtendimento(ctx: ContextoExecucao | undefined, evento: EventoMensagemCliente): void {
  if (!webhookAtendimentoConfigurado()) return;
  const tarefa = notificarMensagemCliente(evento);
  try {
    if (ctx) ctx.waitUntil(tarefa);
    else void tarefa;
  } catch (e) {
    void tarefa;
    console.error("[atendimento] falha ao agendar o webhook", nomeErro(e));
  }
}
