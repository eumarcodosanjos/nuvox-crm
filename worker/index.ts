/**
 * API do Nuvox CRM como Cloudflare Worker.
 * O D1 chega pelo binding `DB` (sem token nenhum).
 * A Vercel serve o site e repassa /api/* para cá (veja vercel.json).
 */
import { definirAmbiente } from "../server/config.js";
import { tratar } from "../server/rotas.js";
import { autorizarCRM } from "./auth.js";

export default {
  async fetch(request: Request, env: Record<string, unknown>): Promise<Response> {
    definirAmbiente(env);
    const { pathname } = new URL(request.url);
    if (pathname !== "/api" && !pathname.startsWith("/api/")) {
      return new Response("Nuvox CRM API", { status: 404 });
    }
    const rota = pathname.replace(/^\/api\/+/, "/api/").replace(/\/+$/, "");
    // Rotas públicas: webhook da Meta, integração Kime e o link de descadastro que vai nos e-mails.
    if (rota !== "/api/whatsapp/webhook" && rota !== "/api/email/descadastro" && !rota.startsWith("/api/integracoes/kime/")) {
      const negada = await autorizarCRM(request, env, rota);
      if (negada) return negada;
    }
    return tratar(request);
  },
};
