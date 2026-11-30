import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";

const SESSAO = "__Host-nuvox-session";
const LOGIN = "__Host-nuvox-login";
const encoder = new TextEncoder();

function cookie(req: Request, nome: string) {
  return req.headers.get("Cookie")?.split(";").map((v) => v.trim())
    .find((v) => v.startsWith(nome + "="))?.slice(nome.length + 1);
}

function gravar(nome: string, valor: string, duracao: number) {
  return `${nome}=${valor}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${duracao}`;
}

function resposta(status: number, corpo: string, extras?: HeadersInit) {
  const headers = new Headers(extras);
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ erro: corpo }), { status, headers });
}

function configuracao(env: Record<string, unknown>) {
  const { CRM_ORIGIN, CRM_OIDC_ISSUER, CRM_OIDC_CLIENT_ID, CRM_OIDC_CLIENT_SECRET, CRM_SESSION_SECRET, CRM_ALLOWED_EMAIL } = env;
  if (
    typeof CRM_ORIGIN !== "string" || typeof CRM_OIDC_ISSUER !== "string" ||
    typeof CRM_OIDC_CLIENT_ID !== "string" || typeof CRM_OIDC_CLIENT_SECRET !== "string" ||
    !CRM_OIDC_CLIENT_SECRET || typeof CRM_ALLOWED_EMAIL !== "string" || !CRM_ALLOWED_EMAIL ||
    typeof CRM_SESSION_SECRET !== "string" || CRM_SESSION_SECRET.length < 32
  ) return null;
  return {
    origin: new URL(CRM_ORIGIN).origin,
    issuer: CRM_OIDC_ISSUER,
    client: CRM_OIDC_CLIENT_ID,
    secret: CRM_OIDC_CLIENT_SECRET,
    email: CRM_ALLOWED_EMAIL,
    key: encoder.encode(CRM_SESSION_SECRET),
  };
}

/** Retorna null somente quando o Worker pode prosseguir para a API privada. */
export async function autorizarCRM(req: Request, env: Record<string, unknown>, rota: string): Promise<Response | null> {
  const cfg = configuracao(env);
  if (!cfg) return resposta(503, "Login do CRM ainda não configurado.");
  const url = new URL(req.url);
  const callback = cfg.origin + "/api/auth/callback";
  const ambiente = { issuer: cfg.origin, algorithms: ["HS256"] };

  if (rota === "/api/auth/login" && req.method === "GET") {
    const state = crypto.randomUUID();
    const nonce = crypto.randomUUID();
    const verifier = crypto.randomUUID() + crypto.randomUUID();
    const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const login = await new SignJWT({ state, nonce, verifier })
      .setProtectedHeader({ alg: "HS256" }).setIssuer(cfg.origin).setAudience(LOGIN)
      .setExpirationTime("10m").sign(cfg.key);
    const destino = new URL(cfg.issuer + "/authorization");
    destino.search = new URLSearchParams({
      client_id: cfg.client, response_type: "code", scope: "openid email",
      redirect_uri: callback, state, nonce, code_challenge: challenge, code_challenge_method: "S256",
    }).toString();
    return new Response(null, {
      status: 302,
      headers: { Location: destino.href, "Set-Cookie": gravar(LOGIN, login, 600), "Cache-Control": "no-store" },
    });
  }

  if (rota === "/api/auth/callback" && req.method === "GET") {
    const pendente = cookie(req, LOGIN);
    const code = url.searchParams.get("code");
    const headers = new Headers({ "Set-Cookie": gravar(LOGIN, "", 0), "Cache-Control": "no-store" });
    if (!pendente || !code) return resposta(401, "Inicie o login novamente.", headers);
    try {
      const { payload } = await jwtVerify(pendente, cfg.key, { ...ambiente, audience: LOGIN });
      if (typeof payload.verifier !== "string" || payload.state !== url.searchParams.get("state")) {
        return resposta(401, "Inicie o login novamente.", headers);
      }
      const token = await fetch(cfg.issuer + "/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code", code, redirect_uri: callback,
          client_id: cfg.client, client_secret: cfg.secret, code_verifier: payload.verifier,
        }),
        // Workers não aceita redirect: "error" (lança TypeError). Com "manual", um 3xx não é "ok" e cai na recusa abaixo.
        redirect: "manual",
      });
      if (!token.ok) return resposta(502, "O provedor recusou o login.", headers);
      const { id_token } = (await token.json()) as { id_token?: string };
      if (!id_token) return resposta(502, "O provedor não confirmou o login.", headers);
      const chaves = createRemoteJWKSet(new URL(cfg.issuer + "/jwks"));
      const { payload: identidade } = await jwtVerify(id_token, chaves, {
        issuer: cfg.issuer, audience: cfg.client, algorithms: ["RS256"],
        requiredClaims: ["sub", "exp", "iat"],
      });
      if (identidade.nonce !== payload.nonce || identidade.email !== cfg.email) {
        return resposta(403, "Conta sem acesso ao CRM.", headers);
      }
      const sessao = await new SignJWT({})
        .setProtectedHeader({ alg: "HS256" }).setIssuer(cfg.origin).setAudience(SESSAO)
        .setSubject(cfg.email).setExpirationTime("8h").sign(cfg.key);
      headers.append("Set-Cookie", gravar(SESSAO, sessao, 28_800));
      headers.set("Location", cfg.origin + "/");
      return new Response(null, { status: 303, headers });
    } catch (e) {
      // Causa técnica só no log do Worker (Observability), nunca na resposta.
      console.error("[auth] callback falhou:", e instanceof Error ? `${e.name}: ${e.message}` : e);
      return resposta(401, "Não foi possível confirmar o login. Inicie novamente.", headers);
    }
  }

  if (!["GET", "HEAD"].includes(req.method) && req.headers.get("Origin") !== cfg.origin) {
    return resposta(403, "Origem da solicitação inválida.");
  }
  const token = cookie(req, SESSAO);
  if (token) {
    try {
      const { payload } = await jwtVerify(token, cfg.key, { ...ambiente, audience: SESSAO });
      if (payload.sub && payload.sub === cfg.email) {
        if (rota === "/api/auth/session") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
        if (rota === "/api/auth/logout" && req.method === "POST") {
          return new Response(null, { status: 303, headers: { Location: cfg.origin, "Set-Cookie": gravar(SESSAO, "", 0), "Cache-Control": "no-store" } });
        }
        return null;
      }
    } catch {
      return resposta(401, "Entre no CRM.");
    }
  }
  return resposta(401, "Entre no CRM.");
}
