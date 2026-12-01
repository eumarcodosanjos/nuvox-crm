/**
 * API do Nuvox CRM como Cloudflare Worker.
 * O D1 chega pelo binding `DB` (sem token nenhum).
 * A Vercel serve o site e repassa /api/* para cá (veja vercel.json).
 */
import { definirAmbiente } from "../server/config.js";
import { tratar } from "../server/rotas.js";
import { autorizarCRM } from "./auth.js";
import { verificarAccess } from "./access.js";

function negar(status: number, motivo: string) {
  return new Response(JSON.stringify({ erro: motivo }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request: Request, env: Record<string, unknown>): Promise<Response> {
    definirAmbiente(env);
    const { pathname } = new URL(request.url);
    if (pathname !== "/api" && !pathname.startsWith("/api/")) {
      return new Response("Nuvox CRM API", { status: 404 });
    }
    const rota = pathname.replace(/^\/api\/+/, "/api/").replace(/\/+$/, "");
    // Central Nuvox: só o Service Token "Central Nuvox" (via Cloudflare Access), e só nestas rotas.
    if (rota.startsWith("/api/integracoes/central/")) {
      const acesso = await verificarAccess(request, env);
      const idCentral = typeof env.CENTRAL_TOKEN_ID === "string" ? env.CENTRAL_TOKEN_ID.trim() : "";
      if (!acesso.ok) return negar(acesso.status, acesso.motivo);
      if (!idCentral || acesso.servico !== idCentral) return negar(403, "Somente o token da Central Nuvox usa estas rotas.");
      return tratar(request);
    }
    // Rotas públicas (cada uma com a própria verificação): webhook da Meta (assinatura X-Hub-Signature-256),
    // integração Kime (token HMAC) e o link de descadastro dos e-mails (link assinado).
    if (rota !== "/api/whatsapp/webhook" && rota !== "/api/email/descadastro" && !rota.startsWith("/api/integracoes/kime/")) {
      const negada = await autorizarCRM(request, env, rota);
      if (negada) return negada;
    }
    return tratar(request);
  },
};
