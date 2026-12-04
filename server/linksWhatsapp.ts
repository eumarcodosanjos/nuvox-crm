/**
 * Links rastreáveis no WhatsApp. O link do teste grátis vai como /api/email/clique?w=<token> (essa rota já é
 * pública, com Bypass no Access): conta o clique e manda a pessoa para o cadastro. Um link por telefone, então
 * dá para ver quem clicou, quantas vezes e quando. O destino vem do banco: não há redirecionamento aberto.
 */
import { variavel } from "./config.js";
import { consultar } from "./db.js";

export const LINK_TESTE = "https://dojo.nuvoxdigital.com.br/assinar?plano=mensal";

const cabecalho = { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" };
const ROBOS = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|headless|curl|python|scanner|safelinks/i;

function novoToken() {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_");
}

/** Link rastreável (um por telefone e destino). Sem CRM_ORIGIN configurado, devolve o destino puro. */
export async function linkRastreado(telefone: string, leadId: number | null, destino = LINK_TESTE): Promise<string> {
  const origem = variavel("CRM_ORIGIN")?.trim().replace(/\/+$/, "");
  if (!origem || !/^https:\/\//.test(origem)) return destino;
  const [existente] = await consultar<{ token: string }>(`SELECT token FROM links_whatsapp WHERE telefone = ? AND destino = ?`, [telefone, destino]);
  const token = existente?.token ?? (await consultar<{ token: string }>(
    `INSERT INTO links_whatsapp (token, lead_id, telefone, destino) VALUES (?, ?, ?, ?)
     ON CONFLICT (telefone, destino) DO UPDATE SET lead_id = COALESCE(links_whatsapp.lead_id, excluded.lead_id)
     RETURNING token`,
    [novoToken(), leadId, telefone, destino],
  ))[0]!.token;
  return `${origem}/api/email/clique?w=${token}`;
}

/** Troca {link_teste} (e o link cru do teste) pelo link rastreável deste cliente. */
export async function aplicarLinks(texto: string, telefone: string, leadId: number | null): Promise<string> {
  if (!texto.includes("{link_teste}") && !texto.includes(LINK_TESTE)) return texto;
  const link = await linkRastreado(telefone, leadId);
  return texto.replaceAll("{link_teste}", link).replaceAll(LINK_TESTE, link);
}

/** GET público: conta o clique (ignora robôs e pré-carregamento) e redireciona. */
export async function registrarCliqueWhatsapp(req: Request, token: string) {
  const [link] = /^[A-Za-z0-9_-]{12}$/.test(token)
    ? await consultar<{ destino: string }>(`SELECT destino FROM links_whatsapp WHERE token = ?`, [token])
    : [];
  if (!link) return new Response("Link inválido.", { status: 404, headers: cabecalho });
  const finalidade = req.headers.get("Sec-Purpose") ?? req.headers.get("Purpose") ?? "";
  if (!/\bprefetch\b/i.test(finalidade) && !ROBOS.test(req.headers.get("User-Agent") ?? "")) {
    await consultar(
      `UPDATE links_whatsapp SET cliques = cliques + 1,
         primeiro_clique_em = COALESCE(primeiro_clique_em, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
         ultimo_clique_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE token = ?`,
      [token],
    ).catch(() => console.error("Falha ao contabilizar clique de link do WhatsApp."));
  }
  return new Response(null, { status: 302, headers: { ...cabecalho, Location: link.destino } });
}
