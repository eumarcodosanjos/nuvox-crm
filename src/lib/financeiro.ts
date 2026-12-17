/**
 * Contas do caixa da Nuvox: MRR, custo mensal e resultado líquido.
 * Valores em centavos. O dashboard usa estas funções; os testes cobrem a regra.
 */

export interface LicencaMrr {
  ativa: boolean | number;
  /** 'YYYY-MM-DD'. Licença com início futuro não entra no MRR de hoje. */
  inicio: string;
  /**
   * 'YYYY-MM-DD' do último dia em que a licença ainda conta.
   * A tabela `licencas` ainda não tem esta coluna; quando existir, o MRR respeita.
   */
  fim?: string | null;
  valor_mensal: number;
  lead_id?: number;
}

const ativa = (v: boolean | number) => v === true || v === 1;

/**
 * Entra no MRR de `hoje` ('YYYY-MM-DD') quando está ativa, o início já chegou
 * e, se houver fim, esse fim ainda não passou.
 */
export function licencaNoMrr(l: LicencaMrr, hoje: string): boolean {
  if (!ativa(l.ativa)) return false;
  if (!l.inicio || l.inicio > hoje) return false;
  if (l.fim && l.fim < hoje) return false;
  return true;
}

export function resumirMrr(licencas: LicencaMrr[], hoje: string): { valor: number; clientes: number } {
  const contas = licencas.filter((l) => licencaNoMrr(l, hoje));
  return {
    valor: contas.reduce((t, l) => t + l.valor_mensal, 0),
    clientes: new Set(contas.map((l) => l.lead_id).filter((id) => id != null)).size,
  };
}

export type RecorrenciaCusto = "mensal" | "anual" | "avulsa";

export interface CustoMensal {
  valor: number;
  recorrencia: RecorrenciaCusto;
  ativo: boolean | number;
  /** 'YYYY-MM-DD' ou 'YYYY-MM'. Na avulsa, o mês decide se entra no custo corrente. */
  competencia?: string | null;
}

/**
 * Equivalente mensal de um custo.
 *
 * - inativo: 0
 * - mensal: o valor inteiro, todo mês
 * - anual: valor ÷ 12, arredondado para o centavo mais próximo (`Math.round`)
 * - avulsa: o valor só quando a competência cai no mês de referência; nos outros meses, 0
 *
 * `mesReferencia` é 'YYYY-MM' (ou uma data cuja parte inicial seja esse mês).
 */
export function equivalenteMensal(c: CustoMensal, mesReferencia: string): number {
  if (!ativa(c.ativo)) return 0;
  if (c.recorrencia === "mensal") return c.valor;
  if (c.recorrencia === "anual") return Math.round(c.valor / 12);
  const mes = (c.competencia ?? "").slice(0, 7);
  return mes && mes === mesReferencia.slice(0, 7) ? c.valor : 0;
}

export function custoMensal(custos: CustoMensal[], mesReferencia: string): { valor: number; recorrente: number; avulsas: number } {
  let recorrente = 0;
  let avulsas = 0;
  for (const c of custos) {
    const v = equivalenteMensal(c, mesReferencia);
    if (c.recorrencia === "avulsa") avulsas += v;
    else recorrente += v;
  }
  return { valor: recorrente + avulsas, recorrente, avulsas };
}

/** Receita recorrente menos o custo mensal (pode ser negativo). */
export function resultadoLiquido(receitaRecorrente: number, custo: number): number {
  return receitaRecorrente - custo;
}
