/**
 * Quem pode chamar as rotas de Service Token.
 * O Worker (worker/index.ts) usa só estas funções para Central, Prospecção e Atendimento.
 *
 * O AUD extra entra apenas na rota do próprio bot. O token do Atendimento não vale no CRM,
 * na Central nem na Prospecção; o da Prospecção e o da Central não valem no Atendimento.
 */
import { verificarAccess } from "./access.js";

export type Acesso =
  | { ok: true; email: string | null; servico: string | null }
  | { ok: false; status: number; motivo: string };

export type DecisaoServico =
  | { tipo: "passar" }
  | { tipo: "liberar" }
  | { tipo: "negar"; status: number; motivo: string };

const texto = (env: Record<string, unknown>, nome: string) => (typeof env[nome] === "string" ? env[nome].trim() : "");

export function rotaDeServico(rota: string): boolean {
  return rota.startsWith("/api/integracoes/central/") || rota.startsWith("/api/prospeccao/") || rota.startsWith("/api/atendimento/");
}

/** AUD extra (além do ACCESS_AUD) aceito nesta rota. Vazio no CRM e na Central. */
export function audExtraDaRota(rota: string, env: Record<string, unknown>): string {
  if (rota.startsWith("/api/prospeccao/")) return texto(env, "PROSPECCAO_AUD");
  if (rota.startsWith("/api/atendimento/")) return texto(env, "ATENDIMENTO_AUD");
  return "";
}

/**
 * Portão das rotas exclusivas de Service Token.
 * `passar` = não é rota de serviço (o CRM decide com o login da pessoa).
 */
export function decidirServico(rota: string, acesso: Acesso, env: Record<string, unknown>): DecisaoServico {
  if (rota.startsWith("/api/integracoes/central/")) {
    if (!acesso.ok) return { tipo: "negar", status: acesso.status, motivo: acesso.motivo };
    const idCentral = texto(env, "CENTRAL_TOKEN_ID");
    if (!idCentral || acesso.servico !== idCentral) return { tipo: "negar", status: 403, motivo: "Somente o token da Central Nuvox usa estas rotas." };
    return { tipo: "liberar" };
  }
  if (rota.startsWith("/api/prospeccao/")) {
    if (!acesso.ok) return { tipo: "negar", status: acesso.status, motivo: acesso.motivo };
    const idBot = texto(env, "PROSPECCAO_TOKEN_ID");
    const idCentral = texto(env, "CENTRAL_TOKEN_ID");
    if (idBot && idCentral && idBot === idCentral) return { tipo: "negar", status: 503, motivo: "PROSPECCAO_TOKEN_ID não pode ser o token da Central." };
    if (!idBot || acesso.servico !== idBot) return { tipo: "negar", status: 403, motivo: "Somente o token da Prospecção usa estas rotas." };
    return { tipo: "liberar" };
  }
  if (rota.startsWith("/api/atendimento/")) {
    if (!acesso.ok) return { tipo: "negar", status: acesso.status, motivo: acesso.motivo };
    const idBot = texto(env, "ATENDIMENTO_TOKEN_ID");
    const idCentral = texto(env, "CENTRAL_TOKEN_ID");
    const idProspeccao = texto(env, "PROSPECCAO_TOKEN_ID");
    if (idBot && idCentral && idBot === idCentral) return { tipo: "negar", status: 503, motivo: "ATENDIMENTO_TOKEN_ID não pode ser o token da Central." };
    if (idBot && idProspeccao && idBot === idProspeccao) return { tipo: "negar", status: 503, motivo: "ATENDIMENTO_TOKEN_ID não pode ser o token da Prospecção." };
    if (!idBot || acesso.servico !== idBot) return { tipo: "negar", status: 403, motivo: "Somente o token do Atendimento usa estas rotas." };
    return { tipo: "liberar" };
  }
  return { tipo: "passar" };
}

/** Confere o JWT com o AUD certo da rota e aplica o portão do Service Token. */
export async function autorizarRotaServico(request: Request, env: Record<string, unknown>, rota: string): Promise<DecisaoServico> {
  if (!rotaDeServico(rota)) return { tipo: "passar" };
  const acesso = await verificarAccess(request, env, audExtraDaRota(rota, env));
  return decidirServico(rota, acesso, env);
}

/** Service Token (sem e-mail) não entra no CRM, mesmo que o AUD principal aceite o JWT. */
export function pessoaPodeUsarCrm(acesso: { email: string | null }): { ok: true } | { ok: false; status: number; motivo: string } {
  if (!acesso.email) return { ok: false, status: 403, motivo: "Este acesso não pode usar o CRM." };
  return { ok: true };
}
