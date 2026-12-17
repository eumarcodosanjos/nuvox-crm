import type { LeadLista } from "./tipos";

/**
 * Regras de valor de um negócio — único lugar onde elas existem.
 *
 * valorNegocio: valor do contrato no pipeline, no funil, no ticket e nas propostas
 * (implantação + 12 meses de mensalidade + avulso).
 * valorFechadoCaixa: o que o card "Fechados" mostra. Só implantação e avulso;
 * a mensalidade fica na receita recorrente.
 *
 * Valores em centavos.
 */
export interface ValoresNegocio {
  valor_implantacao: number;
  valor_mensal: number;
  valor_avulso: number;
}

/** Meses de mensalidade considerados no valor do contrato (não no caixa do fechamento). */
export const MESES_CONTRATO = 12;

export function valorNegocio(n: ValoresNegocio): number {
  return n.valor_implantacao + n.valor_mensal * MESES_CONTRATO + n.valor_avulso;
}

/** Caixa do fechamento: implantação + avulso, sem multiplicar a mensalidade. */
export function valorFechadoCaixa(n: Pick<ValoresNegocio, "valor_implantacao" | "valor_avulso">): number {
  return n.valor_implantacao + n.valor_avulso;
}

/** Seleciona o negócio mostrado para o produto filtrado. */
export function negocioDoLead(lead: LeadLista, produtoId: number | null) {
  if (produtoId == null || lead.negocio?.produtoId === produtoId) return lead.negocio;
  return lead.negocios?.find((negocio) => negocio.produtoId === produtoId) ?? null;
}
