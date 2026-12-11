/**
 * Público da campanha: dentro de cada filtro vale qualquer um dos marcados
 * (Karatê ou Judô, SC ou RJ). Entre filtros, vale tudo ao mesmo tempo.
 */
import type { LeadLista, NegocioLead } from "./tipos";
import { normalizar } from "./formato";
import { correspondeModalidade } from "./modalidade";
import { negocioDoLead } from "./negocio";

export interface FiltroPublico {
  produtos: readonly number[];
  etapas: readonly string[];
  ufs: readonly string[];
  modalidades: readonly string[];
  busca: string;
}

/** `undefined` = fora. `null` = entra sem negócio para mostrar. */
export function negocioDoPublico(
  lead: LeadLista,
  produtos: readonly number[],
  etapas: readonly string[],
): NegocioLead | null | undefined {
  const etapasNome = etapas.filter((e) => e !== "sem");
  const sem = etapas.includes("sem");

  if (!produtos.length) {
    const negocio = lead.negocio;
    if (!etapas.length) return negocio;
    if (!negocio) return sem ? null : undefined;
    return etapasNome.includes(negocio.etapa) ? negocio : undefined;
  }

  if (!etapas.length) {
    for (const id of produtos) {
      const negocio = negocioDoLead(lead, id);
      if (negocio) return negocio;
    }
    return undefined;
  }

  for (const id of produtos) {
    const negocio = negocioDoLead(lead, id);
    if (negocio && etapasNome.includes(negocio.etapa)) return negocio;
  }
  return undefined;
}

export function entraNoPublico(lead: LeadLista, filtro: FiltroPublico): { negocio: NegocioLead | null } | null {
  const t = normalizar(filtro.busca.trim());
  if (t && !normalizar(`${lead.nome} ${lead.organizacao ?? ""} ${lead.municipio ?? ""}`).includes(t)) return null;
  if (filtro.ufs.length && !filtro.ufs.includes(lead.uf ?? "")) return null;
  if (!correspondeModalidade(lead.modalidade, filtro.modalidades)) return null;
  const negocio = negocioDoPublico(lead, filtro.produtos, filtro.etapas);
  if (negocio === undefined) return null;
  return { negocio };
}
