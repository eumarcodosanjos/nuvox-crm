/**
 * Parcelas / recebimentos e custos da Nuvox.
 * Dinheiro em centavos. Datas sem hora em 'YYYY-MM-DD'.
 */
import { dataValida } from "../src/lib/contratos/modelos.js";
import { custoMensal, equivalenteMensal, type RecorrenciaCusto } from "../src/lib/financeiro.js";
import type { CustoDespesa, CustosResposta, ParcelaRecebimento, ParcelasResposta, StatusParcela } from "../src/lib/tipos.js";
import { consultar, tabelaExiste } from "./db.js";
import { dataHojeSP } from "./periodo.js";

export class ErroFinanceiro extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const MAX_VALOR = 100_000_000;

type LinhaParcela = {
  id: number;
  lead_id: number;
  lead_nome: string;
  organizacao: string | null;
  negocio_id: number | null;
  produto: string | null;
  valor: number;
  vencimento: string;
  status: StatusParcela;
  pago_em: string | null;
  observacao: string | null;
};

const SELECT_PARCELA = `
  SELECT p.id, p.lead_id, l.nome AS lead_nome, l.organizacao, p.negocio_id, pr.nome AS produto,
         p.valor, p.vencimento, p.status, p.pago_em, p.observacao
    FROM parcelas p
    JOIN leads l ON l.id = p.lead_id
    LEFT JOIN negocios n ON n.id = p.negocio_id
    LEFT JOIN produtos pr ON pr.id = n.produto_id`;

const paraParcela = (l: LinhaParcela): ParcelaRecebimento => ({
  id: l.id,
  leadId: l.lead_id,
  leadNome: l.lead_nome,
  organizacao: l.organizacao,
  negocioId: l.negocio_id,
  produto: l.produto,
  valor: l.valor,
  vencimento: l.vencimento,
  status: l.status,
  pagoEm: l.pago_em,
  observacao: l.observacao,
});

function objeto(bruto: unknown): Record<string, unknown> {
  return bruto && typeof bruto === "object" ? (bruto as Record<string, unknown>) : {};
}

function exigirInteiro(v: unknown, mensagem: string): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < 1) throw new ErroFinanceiro(mensagem, 422);
  return n;
}

function exigirValor(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_VALOR) throw new ErroFinanceiro("Informe um valor maior que zero.", 422);
  return Math.round(n);
}

function exigirData(v: unknown, mensagem: string): string {
  if (typeof v === "string" && dataValida(v)) return v;
  throw new ErroFinanceiro(mensagem, 422);
}

function exigirStatus(v: unknown): StatusParcela {
  if (v === "pago" || v === "pendente") return v;
  throw new ErroFinanceiro("Status deve ser pago ou pendente.", 422);
}

function exigirRecorrencia(v: unknown): RecorrenciaCusto {
  if (v === "mensal" || v === "anual" || v === "avulsa") return v;
  throw new ErroFinanceiro("Recorrência deve ser mensal, anual ou avulsa.", 422);
}

function texto(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function exigirAtivo(v: unknown, padrao: boolean): boolean {
  if (v === undefined) return padrao;
  if (v === true || v === 1 || v === "1") return true;
  if (v === false || v === 0 || v === "0") return false;
  throw new ErroFinanceiro("Informe se o custo está ativo.", 422);
}

async function exigirTabelas() {
  if (!(await tabelaExiste("parcelas")) || !(await tabelaExiste("custos"))) {
    throw new ErroFinanceiro("Rode a migration 0026_financeiro antes de usar o caixa.", 503);
  }
}

async function validarVinculo(leadId: number, negocioId: number | null) {
  const [lead] = await consultar(`SELECT 1 AS ok FROM leads WHERE id = ?`, [leadId]);
  if (!lead) throw new ErroFinanceiro("Cliente não encontrado.", 422);
  if (negocioId == null) return;
  const [negocio] = await consultar<{ lead_id: number }>(`SELECT lead_id FROM negocios WHERE id = ?`, [negocioId]);
  if (!negocio) throw new ErroFinanceiro("Negócio não encontrado.", 422);
  if (negocio.lead_id !== leadId) throw new ErroFinanceiro("O negócio não é deste cliente.", 422);
}

async function buscarParcela(id: number): Promise<LinhaParcela | null> {
  const [linha] = await consultar<LinhaParcela>(`${SELECT_PARCELA} WHERE p.id = ?`, [id]);
  return linha ?? null;
}

export async function listarParcelas(): Promise<ParcelasResposta> {
  await exigirTabelas();
  const linhas = await consultar<LinhaParcela>(`${SELECT_PARCELA} ORDER BY p.vencimento ASC, p.id ASC`);
  const parcelas = linhas.map(paraParcela);
  return {
    parcelas,
    totais: {
      pendente: parcelas.filter((p) => p.status === "pendente").reduce((t, p) => t + p.valor, 0),
      pago: parcelas.filter((p) => p.status === "pago").reduce((t, p) => t + p.valor, 0),
      quantidade: parcelas.length,
    },
  };
}

function lerNegocioId(v: unknown): number | null {
  if (v == null || v === "") return null;
  return exigirInteiro(v, "Negócio inválido.");
}

export async function criarParcela(bruto: unknown): Promise<ParcelaRecebimento> {
  await exigirTabelas();
  const b = objeto(bruto);
  const leadId = exigirInteiro(b.leadId, "Escolha o cliente.");
  const negocioId = lerNegocioId(b.negocioId);
  const valor = exigirValor(b.valor);
  const vencimento = exigirData(b.vencimento, "Informe o vencimento.");
  const status = b.status === undefined ? "pendente" : exigirStatus(b.status);
  const pagoEm = status === "pendente" ? null : b.pagoEm == null || b.pagoEm === "" ? dataHojeSP() : exigirData(b.pagoEm, "Data de pagamento inválida.");
  const observacao = texto(b.observacao, 500) || null;
  await validarVinculo(leadId, negocioId);
  const [criada] = await consultar<{ id: number }>(
    `INSERT INTO parcelas (lead_id, negocio_id, valor, vencimento, status, pago_em, observacao)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [leadId, negocioId, valor, vencimento, status, pagoEm, observacao],
  );
  return paraParcela((await buscarParcela(criada!.id))!);
}

export async function atualizarParcela(id: number, bruto: unknown): Promise<ParcelaRecebimento | null> {
  await exigirTabelas();
  const atual = await buscarParcela(id);
  if (!atual) return null;
  const b = objeto(bruto);
  const leadId = b.leadId === undefined ? atual.lead_id : exigirInteiro(b.leadId, "Escolha o cliente.");
  const negocioId = b.negocioId === undefined ? atual.negocio_id : lerNegocioId(b.negocioId);
  const valor = b.valor === undefined ? atual.valor : exigirValor(b.valor);
  const vencimento = b.vencimento === undefined ? atual.vencimento : exigirData(b.vencimento, "Informe o vencimento.");
  const status = b.status === undefined ? atual.status : exigirStatus(b.status);
  let pagoEm: string | null;
  if (status === "pendente") pagoEm = null;
  else if (b.pagoEm === undefined) pagoEm = atual.status === "pago" && atual.pago_em ? atual.pago_em : dataHojeSP();
  else if (b.pagoEm == null || b.pagoEm === "") pagoEm = dataHojeSP();
  else pagoEm = exigirData(b.pagoEm, "Data de pagamento inválida.");
  const observacao = b.observacao === undefined ? atual.observacao : texto(b.observacao, 500) || null;
  await validarVinculo(leadId, negocioId);
  await consultar(
    `UPDATE parcelas SET lead_id = ?, negocio_id = ?, valor = ?, vencimento = ?, status = ?, pago_em = ?, observacao = ? WHERE id = ?`,
    [leadId, negocioId, valor, vencimento, status, pagoEm, observacao, id],
  );
  return paraParcela((await buscarParcela(id))!);
}

export async function excluirParcela(id: number): Promise<boolean> {
  await exigirTabelas();
  const linhas = await consultar<{ id: number }>(`DELETE FROM parcelas WHERE id = ? RETURNING id`, [id]);
  return linhas.length > 0;
}

type LinhaCusto = {
  id: number;
  categoria: string;
  descricao: string;
  valor: number;
  recorrencia: RecorrenciaCusto;
  ativo: number;
  competencia: string | null;
};

function competenciaDe(recorrencia: RecorrenciaCusto, v: unknown, obrigatoria: boolean): string | null {
  if (v == null || v === "") {
    if (recorrencia === "avulsa" && obrigatoria) throw new ErroFinanceiro("Informe a data da despesa avulsa.", 422);
    return null;
  }
  return exigirData(v, "Data de referência inválida.");
}

function paraCusto(l: LinhaCusto, mes: string): CustoDespesa {
  return {
    id: l.id,
    categoria: l.categoria,
    descricao: l.descricao,
    valor: l.valor,
    recorrencia: l.recorrencia,
    ativo: l.ativo === 1,
    competencia: l.competencia,
    equivalenteMensal: equivalenteMensal(
      { valor: l.valor, recorrencia: l.recorrencia, ativo: l.ativo, competencia: l.competencia },
      mes,
    ),
  };
}

async function buscarCusto(id: number): Promise<LinhaCusto | null> {
  const [linha] = await consultar<LinhaCusto>(
    `SELECT id, categoria, descricao, valor, recorrencia, ativo, competencia FROM custos WHERE id = ?`,
    [id],
  );
  return linha ?? null;
}

export async function listarCustos(): Promise<CustosResposta> {
  await exigirTabelas();
  const mes = dataHojeSP().slice(0, 7);
  const linhas = await consultar<LinhaCusto>(
    `SELECT id, categoria, descricao, valor, recorrencia, ativo, competencia FROM custos ORDER BY ativo DESC, categoria, id`,
  );
  const custos = linhas.map((l) => paraCusto(l, mes));
  return { custos, resumo: { mes, ...custoMensal(linhas, mes) } };
}

export async function criarCusto(bruto: unknown): Promise<CustoDespesa> {
  await exigirTabelas();
  const b = objeto(bruto);
  const categoria = texto(b.categoria, 80);
  if (!categoria) throw new ErroFinanceiro("Informe a categoria.", 422);
  const recorrencia = exigirRecorrencia(b.recorrencia);
  const competencia = competenciaDe(recorrencia, b.competencia, true);
  const [criado] = await consultar<{ id: number }>(
    `INSERT INTO custos (categoria, descricao, valor, recorrencia, ativo, competencia) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    [categoria, texto(b.descricao, 400), exigirValor(b.valor), recorrencia, exigirAtivo(b.ativo, true) ? 1 : 0, competencia],
  );
  const mes = dataHojeSP().slice(0, 7);
  return paraCusto((await buscarCusto(criado!.id))!, mes);
}

export async function atualizarCusto(id: number, bruto: unknown): Promise<CustoDespesa | null> {
  await exigirTabelas();
  const atual = await buscarCusto(id);
  if (!atual) return null;
  const b = objeto(bruto);
  const categoria = b.categoria === undefined ? atual.categoria : texto(b.categoria, 80);
  if (!categoria) throw new ErroFinanceiro("Informe a categoria.", 422);
  const recorrencia = b.recorrencia === undefined ? atual.recorrencia : exigirRecorrencia(b.recorrencia);
  const competencia = b.competencia === undefined && b.recorrencia === undefined
    ? atual.competencia
    : competenciaDe(recorrencia, b.competencia === undefined ? atual.competencia : b.competencia, recorrencia === "avulsa");
  await consultar(
    `UPDATE custos SET categoria = ?, descricao = ?, valor = ?, recorrencia = ?, ativo = ?, competencia = ? WHERE id = ?`,
    [
      categoria,
      b.descricao === undefined ? atual.descricao : texto(b.descricao, 400),
      b.valor === undefined ? atual.valor : exigirValor(b.valor),
      recorrencia,
      (b.ativo === undefined ? atual.ativo === 1 : exigirAtivo(b.ativo, true)) ? 1 : 0,
      competencia,
      id,
    ],
  );
  return paraCusto((await buscarCusto(id))!, dataHojeSP().slice(0, 7));
}

export async function excluirCusto(id: number): Promise<boolean> {
  await exigirTabelas();
  const linhas = await consultar<{ id: number }>(`DELETE FROM custos WHERE id = ? RETURNING id`, [id]);
  return linhas.length > 0;
}
