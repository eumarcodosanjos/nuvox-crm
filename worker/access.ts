/**
 * Verificação do token do Cloudflare Access (header Cf-Access-Jwt-Assertion).
 * Mesma lógica do src/auth.js da Central Nuvox: assinatura RS256 (chaves públicas do time),
 * audiência (AUD da aplicação), emissor, validade e identidade permitida.
 * Sem configuração, recusa tudo (falha fechada).
 *
 * Variáveis do Worker (não são segredo):
 *   ACCESS_TEAM_DOMAIN   https://eumarcodosanjos.cloudflareaccess.com
 *   ACCESS_AUD           AUD das aplicações do CRM no Access (mais de uma: separe por vírgula)
 *   ALLOWED_EMAILS       e-mails de pessoas, separados por vírgula
 *   CENTRAL_TOKEN_ID     Client ID do Service Token "Central Nuvox" (o Client Secret fica só no Access e na Central)
 *   PROSPECCAO_AUD       AUD da aplicação "Nuvox CRM · Prospecção (Grok Bot)", só nas rotas /api/prospeccao/*
 *   PROSPECCAO_TOKEN_ID  Client ID do Service Token, igual ao common_name do JWT
 *                        (ex.: 69f955e5444bea86708a574f356b6be5.access). Não é o UUID do token.
 *   ATENDIMENTO_AUD      AUD da aplicação "Nuvox CRM · Atendimento (Grok Bot)", só nas rotas /api/atendimento/*
 *   ATENDIMENTO_TOKEN_ID Client ID do Service Token do Atendimento (common_name). Não é o Client Secret.
 */
type Jwk = JsonWebKey & { kid?: string };
type Resultado = { ok: true; email: string | null; servico: string | null } | { ok: false; status: number; motivo: string };

let cache: { dominio: string; chaves: Jwk[]; em: number } | null = null;
const VALIDADE_CACHE = 60 * 60 * 1000;

function bytes(b64url: string) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
const json = (parte: string) => JSON.parse(new TextDecoder().decode(bytes(parte)));

function dominio(v: unknown) {
  let d = typeof v === "string" ? v.trim().replace(/\/+$/, "") : "";
  if (d && !d.startsWith("https://")) d = `https://${d}`;
  return d;
}

async function chaves(time: string, forcar = false): Promise<Jwk[]> {
  if (!forcar && cache && cache.dominio === time && Date.now() - cache.em < VALIDADE_CACHE) return cache.chaves;
  const r = await fetch(`${time}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access: certificados indisponíveis (${r.status})`);
  const { keys } = (await r.json()) as { keys: Jwk[] };
  cache = { dominio: time, chaves: keys, em: Date.now() };
  return keys;
}

const lista = (v: unknown) =>
  (typeof v === "string" ? v : "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export function accessConfigurado(env: Record<string, unknown>) {
  return !!dominio(env.ACCESS_TEAM_DOMAIN) && typeof env.ACCESS_AUD === "string" && !!env.ACCESS_AUD.trim();
}

/** ACCESS_AUD (vírgulas) mais um extra da rota, no mesmo formato. */
function audsPermitidos(env: Record<string, unknown>, extra?: string): string[] {
  return [env.ACCESS_AUD, extra]
    .flatMap((v) => (typeof v === "string" ? v.split(",") : []))
    .map((a) => a.trim())
    .filter(Boolean);
}

/**
 * Confere o token do Access. Devolve o e-mail (pessoa) ou o Client ID (Service Token).
 * `audExtra` entra na lista como o ACCESS_AUD: várias audiências separadas por vírgula.
 * A Prospecção passa o AUD da aplicação dela; o restante do CRM não aceita esse AUD.
 */
export async function verificarAccess(req: Request, env: Record<string, unknown>, audExtra?: string): Promise<Resultado> {
  const time = dominio(env.ACCESS_TEAM_DOMAIN);
  const permitidos = audsPermitidos(env, audExtra);
  if (!time || !(typeof env.ACCESS_AUD === "string" && env.ACCESS_AUD.trim())) {
    return { ok: false, status: 503, motivo: "Login (Cloudflare Access) ainda não configurado." };
  }

  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { ok: false, status: 401, motivo: "Faça login pelo Cloudflare Access." };
  const partes = token.split(".");
  if (partes.length !== 3) return { ok: false, status: 401, motivo: "Token inválido." };

  let cabecalho: { alg?: string; kid?: string };
  let dados: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string; common_name?: string; type?: string };
  try {
    cabecalho = json(partes[0]!);
    dados = json(partes[1]!);
  } catch {
    return { ok: false, status: 401, motivo: "Token inválido." };
  }
  if (cabecalho.alg !== "RS256") return { ok: false, status: 401, motivo: "Token inválido." };

  let jwk = (await chaves(time)).find((k) => k.kid === cabecalho.kid);
  if (!jwk) jwk = (await chaves(time, true)).find((k) => k.kid === cabecalho.kid); // chave girou
  if (!jwk) return { ok: false, status: 401, motivo: "Token com chave desconhecida." };

  const chave = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valido = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chave, bytes(partes[2]!), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  if (!valido) return { ok: false, status: 401, motivo: "Assinatura inválida." };

  const agora = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
  if (!auds.some((a) => typeof a === "string" && permitidos.includes(a))) return { ok: false, status: 403, motivo: "Token de outra aplicação." };
  if (dados.iss !== time) return { ok: false, status: 403, motivo: "Emissor inválido." };
  if (typeof dados.exp !== "number" || dados.exp < agora) return { ok: false, status: 401, motivo: "Sessão expirada." };
  if (typeof dados.nbf === "number" && dados.nbf > agora + 60) return { ok: false, status: 401, motivo: "Token ainda não válido." };

  const email = typeof dados.email === "string" && dados.email ? dados.email.toLowerCase() : null;
  if (email) {
    if (!lista(env.ALLOWED_EMAILS).includes(email)) return { ok: false, status: 403, motivo: "E-mail sem permissão." };
    return { ok: true, email, servico: null };
  }
  // Service Token: o Access põe o Client ID em common_name (sem e-mail).
  const servico = typeof dados.common_name === "string" ? dados.common_name : "";
  if (servico) return { ok: true, email: null, servico };
  return { ok: false, status: 403, motivo: "Identidade sem permissão." };
}
