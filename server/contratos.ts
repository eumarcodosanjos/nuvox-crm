/**
 * Contratos: um por cliente e produto. O PDF é gerado no navegador a partir dos `dados`; o PDF assinado no gov.br
 * volta para cá (base64 no banco, até ~1,3 MB). Ao marcar "assinado", o negócio fecha e o cliente vira licença.
 */
import { consultar } from "./db.js";
import { ErroFluxo } from "./fluxo.js";
import { moverNegocio } from "./pipeline.js";
import { addMeses, dadosPadrao, dataValida, diaAnterior, escopoPadrao, itensDe, type ChaveModelo, type DadosContrato, type ItemContrato, type ParcelaCronograma } from "../src/lib/contratos/modelos.js";

const MODELOS: ChaveModelo[] = ["sistemas", "academia", "combat", "govescolar"];
const STATUS = ["rascunho", "aguardando", "assinado", "encerrado", "cancelado"] as const;
type Status = (typeof STATUS)[number];
const MAX_ARQUIVO = 1_300_000; // bytes do PDF

const AGORA = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/* ── Validação ─────────────────────────────────────────────────── */

const texto = (v: unknown, max: number, padrao: string) => (typeof v === "string" ? v.trim().slice(0, max) : padrao);
const inteiro = (v: unknown, min: number, max: number, padrao: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : padrao;
};
const data = (v: unknown, padrao: string) => (typeof v === "string" && dataValida(v) ? v : padrao);

/** Sistemas do contrato: no máximo 4, sem repetir, com módulos e valores. */
function limparItens(bruto: unknown): ItemContrato[] | undefined {
  if (!Array.isArray(bruto)) return undefined;
  const vistos = new Set<ChaveModelo>();
  const itens: ItemContrato[] = [];
  for (const x of bruto.slice(0, 4)) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const chave = MODELOS.find((m) => m === o.chave);
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    itens.push({
      chave,
      escopo: (Array.isArray(o.escopo) ? o.escopo : escopoPadrao(chave)).map((e) => texto(e, 300, "")).filter(Boolean).slice(0, 20),
      principalValor: inteiro(o.principalValor, 0, 100_000_000, 0),
      mensalidadeValor: inteiro(o.mensalidadeValor, 0, 100_000_000, 0),
    });
  }
  return itens.length ? itens : undefined;
}

/** Parcelas com valor próprio. Lista vazia ou inválida volta ao rateio igual. */
function limparParcelas(bruto: unknown): ParcelaCronograma[] | undefined {
  if (!Array.isArray(bruto)) return undefined;
  const lista: ParcelaCronograma[] = [];
  for (const x of bruto.slice(0, 60)) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const valor = inteiro(o.valor, 0, 100_000_000, 0);
    const vencimento = typeof o.vencimento === "string" && dataValida(o.vencimento) ? o.vencimento : "";
    if (valor > 0 && vencimento) lista.push({ valor, vencimento });
  }
  return lista.length ? lista : undefined;
}

/** Junta o que veio do navegador com os padrões do modelo, sem aceitar tipo errado nem campo fora do modelo. */
export function limparDados(chave: ChaveModelo, bruto: unknown): DadosContrato {
  const p = dadosPadrao(chave);
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const itens = limparItens(b.itens);
  const soma = (campo: "principalValor" | "mensalidadeValor") => (itens ?? []).reduce((t, i) => t + i[campo], 0);
  const dados: DadosContrato = {
    itens,
    contratanteNome: texto(b.contratanteNome, 200, p.contratanteNome),
    contratanteTipo: texto(b.contratanteTipo, 80, p.contratanteTipo),
    contratanteCnpj: texto(b.contratanteCnpj, 30, p.contratanteCnpj),
    contratanteEndereco: texto(b.contratanteEndereco, 300, p.contratanteEndereco),
    representanteNome: texto(b.representanteNome, 150, p.representanteNome),
    representanteCargo: texto(b.representanteCargo, 80, p.representanteCargo),
    // Com sistemas na lista, o total é a soma deles.
    principalValor: itens ? soma("principalValor") : inteiro(b.principalValor, 0, 100_000_000, p.principalValor),
    principalParcelas: inteiro(b.principalParcelas, 1, 60, p.principalParcelas),
    principalPrimeiroVencimento: data(b.principalPrimeiroVencimento, p.principalPrimeiroVencimento),
    parcelasCustomizadas: limparParcelas(b.parcelasCustomizadas),
    entradaValor: inteiro(b.entradaValor, 0, 100_000_000, 0),
    entradaData: data(b.entradaData, p.entradaData),
    entradaPaga: typeof b.entradaPaga === "boolean" ? b.entradaPaga : p.entradaPaga,
    mensalidadeValor: itens ? soma("mensalidadeValor") : inteiro(b.mensalidadeValor, 0, 100_000_000, p.mensalidadeValor),
    mensalidadeInicio: data(b.mensalidadeInicio, p.mensalidadeInicio),
    mensalidadeDia: inteiro(b.mensalidadeDia, 1, 28, p.mensalidadeDia),
    periodoMinimoMeses: inteiro(b.periodoMinimoMeses, 0, 120, p.periodoMinimoMeses),
    multaRescisoriaPct: inteiro(b.multaRescisoriaPct, 0, 100, p.multaRescisoriaPct),
    avisoPrevioDias: inteiro(b.avisoPrevioDias, 1, 365, p.avisoPrevioDias),
    reajusteIpca: typeof b.reajusteIpca === "boolean" ? b.reajusteIpca : p.reajusteIpca,
    multaMoraPct: inteiro(b.multaMoraPct, 0, 100, p.multaMoraPct),
    jurosMesPct: inteiro(b.jurosMesPct, 0, 100, p.jurosMesPct),
    suspensaoDias: inteiro(b.suspensaoDias, 1, 365, p.suspensaoDias),
    rescisaoAtrasoDias: inteiro(b.rescisaoAtrasoDias, 1, 365, p.rescisaoAtrasoDias),
    objetoComplemento: texto(b.objetoComplemento, 300, p.objetoComplemento),
    escopo: itens ? itens[0]!.escopo : (Array.isArray(b.escopo) ? b.escopo : p.escopo).map((x) => texto(x, 300, "")).filter(Boolean).slice(0, 20),
    observacaoPreco: texto(b.observacaoPreco, 1000, p.observacaoPreco),
    clausulasExtras: texto(b.clausulasExtras, 6000, p.clausulasExtras),
    processo: texto(b.processo, 200, p.processo),
    fundamentoLegal: texto(b.fundamentoLegal, 300, p.fundamentoLegal),
    dotacao: texto(b.dotacao, 300, p.dotacao),
    dataContrato: data(b.dataContrato, p.dataContrato),
    localContrato: texto(b.localContrato, 80, p.localContrato),
    foro: texto(b.foro, 200, p.foro),
    testemunhas: typeof b.testemunhas === "boolean" ? b.testemunhas : p.testemunhas,
  };
  // A entrada nunca passa do total.
  dados.entradaValor = Math.min(dados.entradaValor, dados.principalValor);
  return dados;
}

/** Modelo de cada produto (pelo nome, para não depender dos ids). */
function modeloDoProduto(nome: string): ChaveModelo | null {
  const n = nome.toLowerCase();
  if (n.includes("federa") || n.includes("sistemas")) return "sistemas";
  if (n.includes("combat")) return "combat";
  if (n.includes("academia")) return "academia";
  if (n.includes("gov")) return "govescolar";
  return null;
}

type InfoProduto = { id: number; nome: string; cor: string; chave: ChaveModelo | null };

/** Produtos do CRM com o modelo de contrato de cada um. */
async function mapaProdutos() {
  const lista = await consultar<{ id: number; nome: string; cor: string }>(`SELECT id, nome, cor FROM produtos`);
  const info: InfoProduto[] = lista.map((p) => ({ ...p, chave: modeloDoProduto(p.nome) }));
  return {
    porId: new Map(info.map((p) => [p.id, p])),
    idDaChave: (c: ChaveModelo) => info.find((p) => p.chave === c)?.id ?? null,
  };
}
/** Ids dos produtos do CRM para cada modelo de contrato (null quando o produto não existe). */
export async function idsDosModelos(chaves: ChaveModelo[]): Promise<(number | null)[]> {
  const mapa = await mapaProdutos();
  return chaves.map((c) => mapa.idDaChave(c));
}
type MapaProdutos = Awaited<ReturnType<typeof mapaProdutos>>;

/** Deixa a lista de sistemas na ordem dos produtos escolhidos, com os módulos padrão dos que faltam. */
function alinharItens(chaves: ChaveModelo[], d: DadosContrato): DadosContrato {
  const itens: ItemContrato[] = chaves.map((chave, i) => {
    const feito = d.itens?.find((x) => x.chave === chave);
    if (feito) return feito;
    // Contrato de um sistema só, vindo do formato antigo (campos soltos).
    if (!d.itens && chaves.length === 1 && i === 0) return { chave, escopo: d.escopo, principalValor: d.principalValor, mensalidadeValor: d.mensalidadeValor };
    return { chave, escopo: escopoPadrao(chave), principalValor: 0, mensalidadeValor: 0 };
  });
  return {
    ...d,
    itens,
    escopo: itens[0]!.escopo,
    principalValor: itens.reduce((t, i) => t + i.principalValor, 0),
    mensalidadeValor: itens.reduce((t, i) => t + i.mensalidadeValor, 0),
  };
}

function resumoDe(d: DadosContrato) {
  const inicio = d.mensalidadeValor > 0 ? d.mensalidadeInicio : d.principalValor > 0 ? d.principalPrimeiroVencimento : null;
  // Último dia do período mínimo (o mesmo que o texto do contrato mostra).
  const fimMinimo = d.periodoMinimoMeses > 0 && inicio ? diaAnterior(addMeses(inicio, d.periodoMinimoMeses)) : null;
  return { valorImplantacao: d.principalValor, valorMensal: d.mensalidadeValor, inicio, fimMinimo };
}

/* ── Leitura ───────────────────────────────────────────────────── */

type Linha = {
  id: number;
  lead_id: number;
  negocio_id: number | null;
  produto_id: number;
  produtos_extra: string | null;
  modelo: string;
  status: Status;
  valor_implantacao: number;
  valor_mensal: number;
  inicio: string | null;
  fim_minimo: string | null;
  enviado_em: string | null;
  assinado_em: string | null;
  created_at: string;
  atualizado_em: string;
  cliente: string;
  organizacao: string | null;
  produto: string;
  produto_cor: string;
  arquivo_nome: string | null;
  arquivo_tamanho: number | null;
};

const SELECT = `
  SELECT c.id, c.lead_id, c.negocio_id, c.produto_id, c.produtos_extra, c.modelo, c.status, c.valor_implantacao, c.valor_mensal,
         c.inicio, c.fim_minimo, c.enviado_em, c.assinado_em, c.created_at, c.atualizado_em,
         l.nome AS cliente, l.organizacao, p.nome AS produto, p.cor AS produto_cor,
         a.nome AS arquivo_nome, a.tamanho AS arquivo_tamanho
    FROM contratos c
    JOIN leads l ON l.id = c.lead_id
    JOIN produtos p ON p.id = c.produto_id
    LEFT JOIN contratos_arquivos a ON a.contrato_id = c.id`;

const idsDe = (l: { produto_id: number; produtos_extra: string | null }): number[] => {
  let extras: unknown = [];
  try {
    extras = l.produtos_extra ? JSON.parse(l.produtos_extra) : [];
  } catch {
    /* sem extras */
  }
  return [l.produto_id, ...(Array.isArray(extras) ? extras.filter((n): n is number => Number.isInteger(n)) : [])];
};

const paraApi = (l: Linha, mapa: MapaProdutos) => ({
  produtos: idsDe(l).flatMap((id) => {
    const p = mapa.porId.get(id);
    return p ? [{ id, nome: p.nome, cor: p.cor }] : [];
  }),
  id: l.id,
  leadId: l.lead_id,
  negocioId: l.negocio_id,
  produtoId: l.produto_id,
  modelo: l.modelo,
  status: l.status,
  valorImplantacao: l.valor_implantacao,
  valorMensal: l.valor_mensal,
  inicio: l.inicio,
  fimMinimo: l.fim_minimo,
  enviadoEm: l.enviado_em,
  assinadoEm: l.assinado_em,
  criadoEm: l.created_at,
  atualizadoEm: l.atualizado_em,
  cliente: l.organizacao || l.cliente,
  contato: l.cliente,
  produto: l.produto,
  produtoCor: l.produto_cor,
  arquivo: l.arquivo_nome ? { nome: l.arquivo_nome, tamanho: l.arquivo_tamanho ?? 0 } : null,
});

export async function listarContratos() {
  const [linhas, mapa] = await Promise.all([consultar<Linha>(`${SELECT} ORDER BY c.id DESC LIMIT 500`), mapaProdutos()]);
  return linhas.map((l) => paraApi(l, mapa));
}

export async function detalheContrato(id: number) {
  const [l] = await consultar<Linha & { dados: string }>(
    `${SELECT.replace("c.id, c.lead_id", "c.dados, c.id, c.lead_id")} WHERE c.id = ?`,
    [id],
  );
  if (!l) throw new ErroFluxo("Contrato não encontrado.", 404);
  let dados: DadosContrato;
  try {
    dados = limparDados(l.modelo as ChaveModelo, JSON.parse(l.dados));
  } catch {
    dados = dadosPadrao(l.modelo as ChaveModelo);
  }
  return { ...paraApi(l, await mapaProdutos()), dados };
}

/* ── Escrita ───────────────────────────────────────────────────── */

async function lerAlvo(corpo: Record<string, unknown>) {
  const leadId = inteiro(corpo.leadId, 0, 2_000_000_000, 0);
  const [lead] = await consultar<{ id: number }>(`SELECT id FROM leads WHERE id = ?`, [leadId]);
  if (!lead) throw new ErroFluxo("Escolha o cliente (lead) do contrato.", 422);
  const brutos = Array.isArray(corpo.produtoIds) ? corpo.produtoIds : [corpo.produtoId];
  const produtoIds = [...new Set(brutos.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 4);
  if (!produtoIds.length) throw new ErroFluxo("Escolha o produto do contrato.", 422);
  const mapa = await mapaProdutos();
  const chaves: ChaveModelo[] = [];
  for (const id of produtoIds) {
    const p = mapa.porId.get(id);
    if (!p) throw new ErroFluxo("Escolha o produto do contrato.", 422);
    if (!p.chave || !MODELOS.includes(p.chave)) throw new ErroFluxo(`${p.nome} ainda não tem modelo de contrato.`, 422);
    chaves.push(p.chave);
  }
  const [negocio] = await consultar<{ id: number }>(
    `SELECT id FROM negocios WHERE lead_id = ? AND produto_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId, produtoIds[0]!],
  );
  return { leadId, produtoIds, chaves, negocioId: negocio?.id ?? null };
}

export async function criarContrato(corpo: unknown) {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const alvo = await lerAlvo(c);
  const dados = alinharItens(alvo.chaves, limparDados(alvo.chaves[0]!, c.dados));
  const r = resumoDe(dados);
  const [novo] = await consultar<{ id: number }>(
    `INSERT INTO contratos (lead_id, negocio_id, produto_id, produtos_extra, modelo, dados, valor_implantacao, valor_mensal, inicio, fim_minimo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [alvo.leadId, alvo.negocioId, alvo.produtoIds[0]!, alvo.produtoIds.length > 1 ? JSON.stringify(alvo.produtoIds.slice(1)) : null, alvo.chaves[0]!, JSON.stringify(dados), r.valorImplantacao, r.valorMensal, r.inicio, r.fimMinimo],
  );
  return detalheContrato(novo!.id);
}

type Basico = { status: Status; modelo: ChaveModelo; lead_id: number; produto_id: number; produtos_extra: string | null; negocio_id: number | null; dados: string };

async function lerStatus(id: number): Promise<Basico> {
  const [c] = await consultar<Basico>(`SELECT status, modelo, lead_id, produto_id, produtos_extra, negocio_id, dados FROM contratos WHERE id = ?`, [id]);
  if (!c) throw new ErroFluxo("Contrato não encontrado.", 404);
  return c;
}

export async function salvarContrato(id: number, corpo: unknown) {
  const atual = await lerStatus(id);
  if (atual.status !== "rascunho" && atual.status !== "aguardando") {
    throw new ErroFluxo("Contrato assinado ou encerrado não pode ser editado. Crie um aditivo ou um contrato novo.", 409);
  }
  const dados = limparDados(atual.modelo, (corpo as { dados?: unknown } | null)?.dados);
  const r = resumoDe(dados);
  // Com a lista de sistemas, o contrato acompanha: produto principal, os outros e o modelo.
  let produtoId = atual.produto_id;
  let extras = atual.produtos_extra;
  let modelo = atual.modelo;
  if (dados.itens?.length) {
    const mapa = await mapaProdutos();
    const ids = dados.itens.map((i) => mapa.idDaChave(i.chave));
    if (ids.some((x) => x == null)) throw new ErroFluxo("Um dos sistemas escolhidos ainda não tem produto no CRM.", 422);
    produtoId = ids[0]!;
    extras = ids.length > 1 ? JSON.stringify(ids.slice(1)) : null;
    modelo = dados.itens[0]!.chave;
  }
  await consultar(
    `UPDATE contratos SET dados = ?, valor_implantacao = ?, valor_mensal = ?, inicio = ?, fim_minimo = ?, produto_id = ?, produtos_extra = ?, modelo = ?, atualizado_em = ${AGORA} WHERE id = ?`,
    [JSON.stringify(dados), r.valorImplantacao, r.valorMensal, r.inicio, r.fimMinimo, produtoId, extras, modelo, id],
  );
  return detalheContrato(id);
}

export async function excluirContrato(id: number) {
  const atual = await lerStatus(id);
  if (atual.status !== "rascunho") throw new ErroFluxo("Só dá para excluir rascunho. Os outros ficam no histórico (cancele ou encerre).", 409);
  await consultar(`DELETE FROM contratos WHERE id = ?`, [id]);
  return { ok: true };
}

const TRANSICOES: Record<Status, Status[]> = {
  rascunho: ["aguardando", "cancelado"],
  aguardando: ["rascunho", "assinado", "cancelado"],
  assinado: ["encerrado"],
  encerrado: [],
  cancelado: ["rascunho"],
};

/** Quando o contrato vira "assinado": fecha os negócios, cria a licença de cada sistema e agenda o aviso de renovação. */
async function aoAssinar(id: number, c: Basico) {
  const [k] = await consultar<{ inicio: string | null; fim_minimo: string | null }>(`SELECT inicio, fim_minimo FROM contratos WHERE id = ?`, [id]);
  let dados: DadosContrato;
  try {
    dados = limparDados(c.modelo, JSON.parse(c.dados));
  } catch {
    dados = dadosPadrao(c.modelo);
  }
  const mapa = await mapaProdutos();
  const sistemas = itensDe(c.modelo, dados);
  const efeitos = { negocioFechado: false, licencaCriada: false, avisoAgendado: false, sistemas: sistemas.length };
  for (const it of sistemas) {
    const pid = mapa.idDaChave(it.chave) ?? (sistemas.length === 1 ? c.produto_id : null);
    if (!pid) continue;
    const [n] = await consultar<{ id: number; etapa: string }>(
      `SELECT id, etapa FROM negocios WHERE lead_id = ? AND produto_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      [c.lead_id, pid],
    );
    if (n && n.etapa !== "fechado") {
      await moverNegocio(n.id, "fechado");
      efeitos.negocioFechado = true;
    }
    if (it.mensalidadeValor > 0) {
      const [ja] = await consultar(`SELECT 1 FROM licencas WHERE lead_id = ? AND produto_id = ? AND ativa = 1 LIMIT 1`, [c.lead_id, pid]);
      if (!ja) {
        await consultar(`INSERT INTO licencas (lead_id, produto_id, valor_mensal, inicio, ativa) VALUES (?, ?, ?, ?, 1)`, [
          c.lead_id,
          pid,
          it.mensalidadeValor,
          k?.inicio ?? new Date().toISOString().slice(0, 10),
        ]);
        efeitos.licencaCriada = true;
      }
    }
  }
  if (k?.fim_minimo) {
    // 60 dias antes do fim do período mínimo, às 9h de Brasília (12h UTC), se ainda for futuro.
    const aviso = new Date(`${k.fim_minimo}T12:00:00.000Z`);
    aviso.setUTCDate(aviso.getUTCDate() - 60);
    if (aviso.getTime() > Date.now()) {
      const nomes = idsDe(c).map((pid) => mapa.porId.get(pid)?.nome).filter(Boolean).join(" + ");
      await consultar(
        `INSERT INTO tarefas (lead_id, titulo, canal, data_hora, descricao, ref_externa) VALUES (?, ?, 'financeiro', ?, ?, ?)
         ON CONFLICT (ref_externa) DO NOTHING`,
        [
          c.lead_id,
          `Contrato ${nomes}: período mínimo termina em 60 dias`,
          aviso.toISOString(),
          "Conversar sobre renovação e reajuste (IPCA) antes do fim do período mínimo.",
          `contrato:${id}:renovacao`,
        ],
      );
      efeitos.avisoAgendado = true;
    }
  }
  return efeitos;
}

export async function mudarStatus(id: number, corpo: unknown) {
  const c = (corpo ?? {}) as { status?: unknown; semArquivo?: unknown };
  const novo = STATUS.find((s) => s === c.status);
  if (!novo) throw new ErroFluxo("Situação inválida.", 422);
  const atual = await lerStatus(id);
  if (atual.status === novo) return { ...(await detalheContrato(id)), efeitos: null };
  if (!TRANSICOES[atual.status].includes(novo)) throw new ErroFluxo(`Não dá para passar de "${atual.status}" para "${novo}".`, 409);

  if (novo === "assinado") {
    const [a] = await consultar(`SELECT 1 FROM contratos_arquivos WHERE contrato_id = ?`, [id]);
    if (!a && c.semArquivo !== true) {
      throw new ErroFluxo("Anexe o PDF assinado antes de marcar como assinado (ou confirme que não vai anexar).", 422);
    }
  }
  const campos =
    novo === "aguardando" ? `, enviado_em = COALESCE(enviado_em, ${AGORA})` : novo === "assinado" ? `, assinado_em = ${AGORA}` : novo === "rascunho" ? `, enviado_em = NULL` : "";
  await consultar(`UPDATE contratos SET status = ?, atualizado_em = ${AGORA}${campos} WHERE id = ?`, [novo, id]);

  let efeitos = null;
  if (novo === "assinado") efeitos = await aoAssinar(id, atual);
  if (novo === "encerrado") {
    // Cliente deixa de contar na receita recorrente.
    for (const pid of idsDe(atual)) await consultar(`UPDATE licencas SET ativa = 0 WHERE lead_id = ? AND produto_id = ?`, [atual.lead_id, pid]);
  }
  return { ...(await detalheContrato(id)), efeitos };
}

/* ── PDF assinado ──────────────────────────────────────────────── */

export async function anexarArquivo(id: number, corpo: unknown) {
  await lerStatus(id);
  const c = (corpo ?? {}) as { nome?: unknown; dados?: unknown };
  const base64 = typeof c.dados === "string" ? c.dados.replace(/^data:[^,]+,/, "").replace(/\s+/g, "") : "";
  if (!/^[A-Za-z0-9+/]+=*$/.test(base64)) throw new ErroFluxo("Arquivo inválido.", 422);
  if (!base64.startsWith("JVBER")) throw new ErroFluxo("Envie o arquivo em PDF.", 422); // "%PDF"
  const bytes = Math.floor((base64.length * 3) / 4);
  if (bytes > MAX_ARQUIVO) throw new ErroFluxo("PDF grande demais (até 1,3 MB). Comprima o arquivo e tente de novo.", 413);
  const nome = texto(c.nome, 120, "contrato-assinado.pdf").replace(/[^\w.\- ()À-ÿ]/g, "_") || "contrato-assinado.pdf";
  await consultar(`DELETE FROM contratos_arquivos WHERE contrato_id = ?`, [id]);
  await consultar(`INSERT INTO contratos_arquivos (contrato_id, nome, mime, tamanho, dados) VALUES (?, ?, 'application/pdf', ?, ?)`, [id, nome, bytes, base64]);
  await consultar(`UPDATE contratos SET atualizado_em = ${AGORA} WHERE id = ?`, [id]);
  return detalheContrato(id);
}

export async function removerArquivo(id: number) {
  const atual = await lerStatus(id);
  if (atual.status === "assinado" || atual.status === "encerrado") throw new ErroFluxo("O PDF de um contrato assinado não pode ser removido.", 409);
  await consultar(`DELETE FROM contratos_arquivos WHERE contrato_id = ?`, [id]);
  return detalheContrato(id);
}

export async function baixarArquivo(id: number): Promise<Response> {
  const [a] = await consultar<{ nome: string; dados: string }>(`SELECT nome, dados FROM contratos_arquivos WHERE contrato_id = ?`, [id]);
  if (!a) throw new ErroFluxo("Esse contrato ainda não tem PDF assinado.", 404);
  const bin = atob(a.dados);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
