/**
 * Contratos: um por cliente e produto. O PDF é gerado no navegador a partir dos `dados`; o PDF assinado no gov.br
 * volta para cá (base64 no banco, até ~1,3 MB). Ao marcar "assinado", o negócio fecha e o cliente vira licença.
 */
import { consultar } from "./db.js";
import { ErroFluxo } from "./fluxo.js";
import { moverNegocio } from "./pipeline.js";
import { addMeses, dadosPadrao, dataValida, diaAnterior, type ChaveModelo, type DadosContrato } from "../src/lib/contratos/modelos.js";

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

/** Junta o que veio do navegador com os padrões do modelo, sem aceitar tipo errado nem campo fora do modelo. */
export function limparDados(chave: ChaveModelo, bruto: unknown): DadosContrato {
  const p = dadosPadrao(chave);
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  return {
    contratanteNome: texto(b.contratanteNome, 200, p.contratanteNome),
    contratanteTipo: texto(b.contratanteTipo, 80, p.contratanteTipo),
    contratanteCnpj: texto(b.contratanteCnpj, 30, p.contratanteCnpj),
    contratanteEndereco: texto(b.contratanteEndereco, 300, p.contratanteEndereco),
    representanteNome: texto(b.representanteNome, 150, p.representanteNome),
    representanteCargo: texto(b.representanteCargo, 80, p.representanteCargo),
    principalValor: inteiro(b.principalValor, 0, 100_000_000, p.principalValor),
    principalParcelas: inteiro(b.principalParcelas, 1, 60, p.principalParcelas),
    principalPrimeiroVencimento: data(b.principalPrimeiroVencimento, p.principalPrimeiroVencimento),
    mensalidadeValor: inteiro(b.mensalidadeValor, 0, 100_000_000, p.mensalidadeValor),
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
    escopo: (Array.isArray(b.escopo) ? b.escopo : p.escopo).map((x) => texto(x, 300, "")).filter(Boolean).slice(0, 20),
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
  SELECT c.id, c.lead_id, c.negocio_id, c.produto_id, c.modelo, c.status, c.valor_implantacao, c.valor_mensal,
         c.inicio, c.fim_minimo, c.enviado_em, c.assinado_em, c.created_at, c.atualizado_em,
         l.nome AS cliente, l.organizacao, p.nome AS produto, p.cor AS produto_cor,
         a.nome AS arquivo_nome, a.tamanho AS arquivo_tamanho
    FROM contratos c
    JOIN leads l ON l.id = c.lead_id
    JOIN produtos p ON p.id = c.produto_id
    LEFT JOIN contratos_arquivos a ON a.contrato_id = c.id`;

const paraApi = (l: Linha) => ({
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
  const linhas = await consultar<Linha>(`${SELECT} ORDER BY c.id DESC LIMIT 500`);
  return linhas.map(paraApi);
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
  return { ...paraApi(l), dados };
}

/* ── Escrita ───────────────────────────────────────────────────── */

async function lerAlvo(corpo: Record<string, unknown>) {
  const leadId = inteiro(corpo.leadId, 0, 2_000_000_000, 0);
  const produtoId = inteiro(corpo.produtoId, 0, 1_000_000, 0);
  const [lead] = await consultar<{ id: number }>(`SELECT id FROM leads WHERE id = ?`, [leadId]);
  if (!lead) throw new ErroFluxo("Escolha o cliente (lead) do contrato.", 422);
  const [produto] = await consultar<{ nome: string }>(`SELECT nome FROM produtos WHERE id = ?`, [produtoId]);
  if (!produto) throw new ErroFluxo("Escolha o produto do contrato.", 422);
  const modelo = modeloDoProduto(produto.nome);
  if (!modelo || !MODELOS.includes(modelo)) throw new ErroFluxo("Esse produto ainda não tem modelo de contrato.", 422);
  const [negocio] = await consultar<{ id: number }>(
    `SELECT id FROM negocios WHERE lead_id = ? AND produto_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId, produtoId],
  );
  return { leadId, produtoId, modelo, negocioId: negocio?.id ?? null };
}

export async function criarContrato(corpo: unknown) {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const alvo = await lerAlvo(c);
  const dados = limparDados(alvo.modelo, c.dados);
  const r = resumoDe(dados);
  const [novo] = await consultar<{ id: number }>(
    `INSERT INTO contratos (lead_id, negocio_id, produto_id, modelo, dados, valor_implantacao, valor_mensal, inicio, fim_minimo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [alvo.leadId, alvo.negocioId, alvo.produtoId, alvo.modelo, JSON.stringify(dados), r.valorImplantacao, r.valorMensal, r.inicio, r.fimMinimo],
  );
  return detalheContrato(novo!.id);
}

async function lerStatus(id: number): Promise<{ status: Status; modelo: ChaveModelo; lead_id: number; produto_id: number; negocio_id: number | null }> {
  const [c] = await consultar<{ status: Status; modelo: ChaveModelo; lead_id: number; produto_id: number; negocio_id: number | null }>(
    `SELECT status, modelo, lead_id, produto_id, negocio_id FROM contratos WHERE id = ?`,
    [id],
  );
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
  await consultar(
    `UPDATE contratos SET dados = ?, valor_implantacao = ?, valor_mensal = ?, inicio = ?, fim_minimo = ?, atualizado_em = ${AGORA} WHERE id = ?`,
    [JSON.stringify(dados), r.valorImplantacao, r.valorMensal, r.inicio, r.fimMinimo, id],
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

/** Quando o contrato vira "assinado": fecha o negócio, cria a licença do cliente e agenda o aviso de renovação. */
async function aoAssinar(id: number, c: Awaited<ReturnType<typeof lerStatus>>) {
  const [k] = await consultar<{ valor_mensal: number; inicio: string | null; fim_minimo: string | null }>(
    `SELECT valor_mensal, inicio, fim_minimo FROM contratos WHERE id = ?`,
    [id],
  );
  const efeitos = { negocioFechado: false, licencaCriada: false, avisoAgendado: false };
  if (c.negocio_id) {
    const [n] = await consultar<{ etapa: string }>(`SELECT etapa FROM negocios WHERE id = ?`, [c.negocio_id]);
    if (n && n.etapa !== "fechado") {
      await moverNegocio(c.negocio_id, "fechado");
      efeitos.negocioFechado = true;
    }
  }
  if (k && k.valor_mensal > 0) {
    const [ja] = await consultar(`SELECT 1 FROM licencas WHERE lead_id = ? AND produto_id = ? AND ativa = 1 LIMIT 1`, [c.lead_id, c.produto_id]);
    if (!ja) {
      await consultar(`INSERT INTO licencas (lead_id, produto_id, valor_mensal, inicio, ativa) VALUES (?, ?, ?, ?, 1)`, [
        c.lead_id,
        c.produto_id,
        k.valor_mensal,
        k.inicio ?? new Date().toISOString().slice(0, 10),
      ]);
      efeitos.licencaCriada = true;
    }
  }
  if (k?.fim_minimo) {
    // 60 dias antes do fim do período mínimo, às 9h de Brasília (12h UTC), se ainda for futuro.
    const aviso = new Date(`${k.fim_minimo}T12:00:00.000Z`);
    aviso.setUTCDate(aviso.getUTCDate() - 60);
    if (aviso.getTime() > Date.now()) {
      const [q] = await consultar<{ nome: string }>(`SELECT nome FROM produtos WHERE id = ?`, [c.produto_id]);
      await consultar(
        `INSERT INTO tarefas (lead_id, titulo, canal, data_hora, descricao, ref_externa) VALUES (?, ?, 'financeiro', ?, ?, ?)
         ON CONFLICT (ref_externa) DO NOTHING`,
        [
          c.lead_id,
          `Contrato ${q?.nome ?? ""}: período mínimo termina em 60 dias`,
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
    await consultar(`UPDATE licencas SET ativa = 0 WHERE lead_id = ? AND produto_id = ?`, [atual.lead_id, atual.produto_id]);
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
