/**
 * Nuvox CRM como Cloudflare Worker: serve o site (static assets) e a API.
 * O D1 chega pelo binding `DB` e os arquivos do site pelo binding `ASSETS`.
 *
 * Login:
 *  - Com ACCESS_TEAM_DOMAIN + ACCESS_AUD configurados: Cloudflare Access na frente de tudo,
 *    e o Worker confere o token (Cf-Access-Jwt-Assertion) em toda requisição — site e API.
 *  - Sem eles (modo antigo, enquanto a migração não termina): login OIDC próprio (worker/auth.ts).
 *
 * Rotas públicas, cada uma com a própria verificação (precisam de "Bypass" no Access):
 *   /api/whatsapp/webhook      Meta — assinatura X-Hub-Signature-256 (e token no GET de verificação)
 *   /api/email/descadastro     link assinado (HMAC) que vai nos e-mails
 *   /api/integracoes/kime/*    token HMAC da Kime
 * Rotas da Central (/api/integracoes/central/*): somente o Service Token "Central Nuvox".
 * Rotas da Prospecção (/api/prospeccao/*): somente o Service Token "Grok Bot Prospecção"
 *   (AUD próprio em PROSPECCAO_AUD, no mesmo esquema de vários AUDs do Access).
 * Porta interna da Central: a WorkerEntrypoint "CentralIntegracao" (RPC por service binding).
 */
import { sincronizarAcademia, versoesAcademia, type CadastroAcademia } from "../server/funilAcademia.js";
import { definirAmbiente } from "../server/config.js";
import { tratar } from "../server/rotas.js";
import { autorizarCRM } from "./auth.js";
import { accessConfigurado, verificarAccess } from "./access.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { ErroValidacao } from "../server/leads.js";
import { ErroLimite, contarChamada, listarRefs, receberLead, receberTarefa, registrarCiclo, resumo } from "../server/central.js";

type Ambiente = Record<string, unknown> & { ASSETS?: { fetch: (r: Request) => Promise<Response> } };

function negar(status: number, motivo: string) {
  return new Response(JSON.stringify({ erro: motivo }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

const publica = (rota: string) =>
  rota === "/api/whatsapp/webhook" || ["/api/email/descadastro", "/api/email/abertura", "/api/email/clique"].includes(rota) || rota.startsWith("/api/integracoes/kime/");

function paginaSemAcesso(status: number) {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nuvox CRM</title>
<body style="margin:0;background:#0A0A0A;color:#F2F2F0;font:16px Inter,Arial,sans-serif;display:grid;place-items:center;min-height:100vh">
<p>${status === 403 ? "Esta conta não tem acesso ao Nuvox CRM." : 'Sessão expirada. <a style="color:#D4FF3D" href="/">Entrar de novo</a>'}</p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

export default {
  async fetch(request: Request, env: Ambiente): Promise<Response> {
    definirAmbiente(env);
    const url = new URL(request.url);
    const comAccess = accessConfigurado(env);

    // ── Site ──
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
      if (comAccess) {
        const acesso = await verificarAccess(request, env);
        if (!acesso.ok || !acesso.email) return paginaSemAcesso(acesso.ok ? 403 : acesso.status === 403 ? 403 : 401);
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("Nuvox CRM API", { status: 404 });
    }

    const rota = url.pathname.replace(/^\/api\/+/, "/api/").replace(/\/+$/, "");

    // ── Central Nuvox: só o Service Token "Central Nuvox", e só nestas rotas ──
    if (rota.startsWith("/api/integracoes/central/")) {
      const acesso = await verificarAccess(request, env);
      const idCentral = typeof env.CENTRAL_TOKEN_ID === "string" ? env.CENTRAL_TOKEN_ID.trim() : "";
      if (!acesso.ok) return negar(acesso.status, acesso.motivo);
      if (!idCentral || acesso.servico !== idCentral) return negar(403, "Somente o token da Central Nuvox usa estas rotas.");
      return tratar(request);
    }

    // ── Prospecção: só o Service Token "Grok Bot Prospecção", e só nestas rotas ──
    // PROSPECCAO_TOKEN_ID é o Client ID (common_name, termina em .access), não o UUID do token.
    // O AUD da aplicação "Nuvox CRM · Prospecção (Grok Bot)" não vale no resto do CRM.
    if (rota.startsWith("/api/prospeccao/")) {
      const acesso = await verificarAccess(request, env, typeof env.PROSPECCAO_AUD === "string" ? env.PROSPECCAO_AUD : "");
      const idBot = typeof env.PROSPECCAO_TOKEN_ID === "string" ? env.PROSPECCAO_TOKEN_ID.trim() : "";
      const idCentral = typeof env.CENTRAL_TOKEN_ID === "string" ? env.CENTRAL_TOKEN_ID.trim() : "";
      if (!acesso.ok) return negar(acesso.status, acesso.motivo);
      if (idBot && idCentral && idBot === idCentral) return negar(503, "PROSPECCAO_TOKEN_ID não pode ser o token da Central.");
      if (!idBot || acesso.servico !== idBot) return negar(403, "Somente o token da Prospecção usa estas rotas.");
      return tratar(request);
    }

    if (publica(rota)) return tratar(request);

    // ── API privada ──
    if (!comAccess) {
      const negada = await autorizarCRM(request, env, rota);
      if (negada) return negada;
      return tratar(request);
    }

    // Com Access: login é o do Access; estas rotas só existem para a tela de login antiga.
    if (rota === "/api/auth/login") return Response.redirect(`${url.origin}/`, 302);
    if (rota === "/api/auth/logout") return Response.redirect(`${url.origin}/cdn-cgi/access/logout`, 302);
    const acesso = await verificarAccess(request, env);
    if (!acesso.ok) return negar(acesso.status, acesso.motivo);
    if (!acesso.email) return negar(403, "Este acesso não pode usar o CRM."); // Service Token fora da Central e da Prospecção
    if (!["GET", "HEAD"].includes(request.method) && request.headers.get("Origin") !== url.origin) {
      return negar(403, "Origem da solicitação inválida.");
    }
    if (rota === "/api/auth/session") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    return tratar(request);
  },
};

/** Erros no formato que a Central reconhece: "422 {campos}" ou "429 mensagem". */
async function semExcecaoSolta<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ErroValidacao) throw new Error(`422 ${JSON.stringify(e.campos)}`);
    if (e instanceof ErroLimite) throw new Error(`429 ${e.message}`);
    throw e;
  }
}

/**
 * Porta interna para a Central Nuvox (service binding, RPC).
 * Não tem endereço na internet: só Workers desta conta com binding explícito para
 * { service: "nuvox-crm", entrypoint: "CentralIntegracao" } conseguem chamar.
 * Mesmas funções, validações e limite das rotas HTTP /api/integracoes/central/*.
 */
export class CentralIntegracao extends WorkerEntrypoint<Ambiente> {
  async versoesAcademia() {
    definirAmbiente(this.env);
    return versoesAcademia();
  }
  async assinaturaAcademia(item: CadastroAcademia) {
    definirAmbiente(this.env);
    await contarChamada();
    return sincronizarAcademia(item);
  }
  async lead(item: unknown) {
    definirAmbiente(this.env);
    return semExcecaoSolta(async () => {
      await contarChamada();
      return receberLead(item);
    });
  }
  async tarefa(item: unknown) {
    definirAmbiente(this.env);
    return semExcecaoSolta(async () => {
      await contarChamada();
      return receberTarefa(item);
    });
  }
  async resumo() {
    definirAmbiente(this.env);
    return semExcecaoSolta(() => resumo());
  }
  async refs() {
    definirAmbiente(this.env);
    return semExcecaoSolta(() => listarRefs());
  }
  /** Fim de cada ciclo de envio da Central: guarda o último (selo de conexão). */
  async registrarCiclo(ciclo: unknown) {
    definirAmbiente(this.env);
    return semExcecaoSolta(() => registrarCiclo(ciclo));
  }
}
