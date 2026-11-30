/**
 * Aviso no celular quando chega mensagem (Web Push, padrão dos navegadores).
 * O aviso vai SEM conteúdo: o app (service worker) recebe o "toque" e busca no CRM, com o login de quem usa,
 * quem mandou e o quê. Assim nenhum dado de cliente passa pelos servidores de push (Google, Apple, Mozilla).
 * As chaves VAPID são geradas na primeira vez e ficam no banco (configuracoes.push_vapid).
 */
import { ErroFluxo } from "./fluxo.js";
import { variavel } from "./config.js";
import { consultar } from "./db.js";

const encoder = new TextEncoder();
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Só serviços de push conhecidos (o servidor nunca faz requisição para um endereço qualquer). */
function endpointValido(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      (u.hostname === "fcm.googleapis.com" ||
        u.hostname === "updates.push.services.mozilla.com" ||
        u.hostname.endsWith(".push.apple.com") ||
        u.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}

type Chaves = { publica: string; privada: JsonWebKey };

async function chaves(): Promise<Chaves> {
  const [linha] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = 'push_vapid'`);
  if (linha) return JSON.parse(linha.valor) as Chaves;
  const par = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const novas: Chaves = {
    publica: b64url((await crypto.subtle.exportKey("raw", par.publicKey)) as ArrayBuffer),
    privada: (await crypto.subtle.exportKey("jwk", par.privateKey)) as JsonWebKey,
  };
  // Se dois pedidos gerarem ao mesmo tempo, fica a primeira gravada.
  await consultar(`INSERT INTO configuracoes (chave, valor) VALUES ('push_vapid', ?) ON CONFLICT (chave) DO NOTHING`, [JSON.stringify(novas)]);
  const [salva] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = 'push_vapid'`);
  return JSON.parse(salva!.valor) as Chaves;
}

export async function chavePublica() {
  return { chave: (await chaves()).publica };
}

export async function inscrever(corpo: unknown) {
  const endpoint = (corpo as { endpoint?: unknown })?.endpoint;
  if (!endpointValido(endpoint)) throw new ErroFluxo("Endereço de aviso inválido.", 400);
  await consultar(`INSERT INTO push_inscricoes (endpoint) VALUES (?) ON CONFLICT (endpoint) DO NOTHING`, [endpoint]);
  return { ok: true };
}

export async function cancelar(corpo: unknown) {
  const endpoint = (corpo as { endpoint?: unknown })?.endpoint;
  if (typeof endpoint === "string") await consultar(`DELETE FROM push_inscricoes WHERE endpoint = ?`, [endpoint]);
  return { ok: true };
}

async function jwtVapid(audiencia: string, c: Chaves): Promise<string> {
  const chave = await crypto.subtle.importKey("jwk", c.privada, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const contato = variavel("CRM_ORIGIN")?.trim() || "https://nuvox.co";
  const corpo = b64url(
    encoder.encode(JSON.stringify({ aud: audiencia, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contato })),
  );
  const assinatura = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, encoder.encode(`${cab}.${corpo}`));
  return `${cab}.${corpo}.${b64url(assinatura)}`;
}

/** Avisa todos os aparelhos inscritos. Inscrições vencidas (404/410) são apagadas. Nunca derruba o webhook. */
export async function avisarNovaMensagem() {
  try {
    const inscritos = await consultar<{ endpoint: string }>(`SELECT endpoint FROM push_inscricoes LIMIT 20`);
    if (!inscritos.length) return;
    const c = await chaves();
    await Promise.all(
      inscritos.map(async ({ endpoint }) => {
        if (!endpointValido(endpoint)) return;
        const r = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `vapid t=${await jwtVapid(new URL(endpoint).origin, c)}, k=${c.publica}`,
            TTL: "3600",
            Urgency: "high",
            "Content-Length": "0",
          },
          redirect: "manual",
        }).catch(() => null);
        if (r && (r.status === 404 || r.status === 410)) {
          await consultar(`DELETE FROM push_inscricoes WHERE endpoint = ?`, [endpoint]);
        }
      }),
    );
  } catch (e) {
    console.error("[push] aviso falhou", e);
  }
}
