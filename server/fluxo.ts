/**
 * Fluxo comercial: direcionar o lead (produto, etapa, temperatura), agendar retorno,
 * respostas rápidas e limpeza da base (excluir e juntar duplicados).
 */
import type { Etapa, RespostaRapida, Temperatura } from "../src/lib/tipos.js";
import { consultar, tabelaExiste } from "./db.js";
import { ErroValidacao } from "./leads.js";
import { etapaValida, moverNegocio } from "./pipeline.js";

export class ErroFluxo extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const TEMPERATURAS: Temperatura[] = ["quente", "morno", "frio"];
const inteiroPositivo = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function negocioAtual(leadId: number) {
  const [n] = await consultar<{ id: number; etapa: Etapa; produto_id: number }>(
    `SELECT id, etapa, produto_id FROM negocios WHERE lead_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId],
  );
  return n ?? null;
}

async function leadExiste(id: number) {
  return (await consultar(`SELECT 1 FROM leads WHERE id = ?`, [id])).length > 0;
}

/* ── Direcionar ─────────────────────────────────────────────────── */

/**
 * PATCH /api/leads/:id/direcionar { produtoId?, etapa?, temperatura? }
 * Produto: troca no negócio atual ou cria o negócio (etapa Novo). Etapa: passa por moverNegocio.
 */
export async function direcionar(leadId: number, corpo: unknown) {
  if (!(await leadExiste(leadId))) throw new ErroFluxo("Lead não encontrado.", 404);
  const c = (corpo ?? {}) as { produtoId?: unknown; etapa?: unknown; temperatura?: unknown };

  if (c.temperatura !== undefined) {
    const t = c.temperatura === null || c.temperatura === "" ? null : String(c.temperatura);
    if (t !== null && !TEMPERATURAS.includes(t as Temperatura)) throw new ErroFluxo("Temperatura inválida.", 400);
    await consultar(`UPDATE leads SET temperatura = ? WHERE id = ?`, [t, leadId]);
  }

  let negocio = await negocioAtual(leadId);
  if (c.produtoId !== undefined) {
    const produtoId = inteiroPositivo(c.produtoId);
    if (!produtoId || !(await consultar(`SELECT 1 FROM produtos WHERE id = ?`, [produtoId])).length) {
      throw new ErroFluxo("Produto inválido.", 400);
    }
    if (!negocio) {
      await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo')`, [leadId, produtoId]);
    } else if (negocio.produto_id !== produtoId) {
      await consultar(`UPDATE negocios SET produto_id = ? WHERE id = ?`, [produtoId, negocio.id]);
    }
    negocio = await negocioAtual(leadId);
  }

  if (c.etapa !== undefined) {
    if (!etapaValida(c.etapa)) throw new ErroFluxo("Etapa inválida.", 400);
    if (!negocio) throw new ErroFluxo("Escolha o produto antes da etapa.", 409);
    if (negocio.etapa !== c.etapa) await moverNegocio(negocio.id, c.etapa);
  }

  const atual = await negocioAtual(leadId);
  const [lead] = await consultar<{ temperatura: Temperatura | null }>(`SELECT temperatura FROM leads WHERE id = ?`, [leadId]);
  return { produtoId: atual?.produto_id ?? null, etapa: atual?.etapa ?? null, temperatura: lead?.temperatura ?? null };
}

/* ── Agendar retorno ───────────────────────────────────────────── */

const CANAIS = ["whatsapp", "email", "video", "ligacao", "financeiro"] as const;

/** POST /api/tarefas { leadId, titulo, dataHora (ISO), canal? } — cria a tarefa no negócio atual do lead. */
export async function criarTarefa(corpo: unknown) {
  const c = (corpo ?? {}) as { leadId?: unknown; titulo?: unknown; dataHora?: unknown; canal?: unknown; negocioId?: unknown };
  const leadId = inteiroPositivo(c.leadId);
  const titulo = typeof c.titulo === "string" ? c.titulo.trim().slice(0, 140) : "";
  const quando = typeof c.dataHora === "string" ? Date.parse(c.dataHora) : NaN;
  const canal = typeof c.canal === "string" && (CANAIS as readonly string[]).includes(c.canal) ? c.canal : "whatsapp";
  const erros: Record<string, string> = {};
  if (!leadId) erros.leadId = "Lead inválido.";
  if (!titulo) erros.titulo = "Diga o que fazer.";
  if (!Number.isFinite(quando)) erros.dataHora = "Escolha data e hora.";
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  const negocioId = c.negocioId == null ? null : inteiroPositivo(c.negocioId);
  if (c.negocioId != null && !negocioId) throw new ErroFluxo("Produto inválido.", 422);
  const negocio = negocioId
    ? (await consultar<{ id: number }>("SELECT id FROM negocios WHERE id = ? AND lead_id = ?", [negocioId, leadId!]))[0]
    : await negocioAtual(leadId!);
  if (!negocio) throw new ErroFluxo("Escolha o produto do lead antes de agendar (a tarefa fica no negócio).", 409);
  const [t] = await consultar<{ id: number }>(
    `INSERT INTO tarefas (negocio_id, titulo, canal, data_hora) VALUES (?, ?, ?, ?) RETURNING id`,
    [negocio.id, titulo, canal, new Date(quando).toISOString()],
  );
  return { id: t!.id };
}

export async function listarTarefas() {
  return consultar(`SELECT t.id, t.titulo, t.canal, t.data_hora AS dataHora, t.concluida,
    t.concluida_em AS concluidaEm, t.descricao, l.id AS leadId, l.nome AS leadNome,
    l.telefone, p.nome AS produto, p.id AS produtoId
    FROM tarefas t LEFT JOIN negocios n ON n.id = t.negocio_id
    LEFT JOIN leads l ON l.id = COALESCE(n.lead_id, t.lead_id)
    LEFT JOIN produtos p ON p.id = n.produto_id
    ORDER BY t.concluida, CASE WHEN t.concluida = 0 THEN t.data_hora END ASC,
    CASE WHEN t.concluida = 1 THEN COALESCE(t.concluida_em, t.data_hora) END DESC, t.id DESC`);
}

/** Próximas tarefas abertas do lead (para mostrar na conversa). */
export async function tarefasDoLead(leadId: number) {
  const linhas = await consultar<{ id: number; titulo: string; data_hora: string; canal: string }>(
    `SELECT t.id, t.titulo, t.data_hora, t.canal FROM tarefas t LEFT JOIN negocios n ON n.id = t.negocio_id
      WHERE (n.lead_id = ? OR t.lead_id = ?) AND t.concluida = 0 ORDER BY t.data_hora ASC LIMIT 5`,
    [leadId, leadId],
  );
  return linhas.map((t) => ({ id: t.id, titulo: t.titulo, dataHora: t.data_hora, canal: t.canal }));
}

/* ── Respostas rápidas ─────────────────────────────────────────── */

export async function listarRespostas(): Promise<RespostaRapida[]> {
  const linhas = await consultar<{ id: number; titulo: string; texto: string; produto_id: number | null }>(
    `SELECT id, titulo, texto, produto_id FROM respostas_rapidas ORDER BY titulo COLLATE NOCASE`,
  );
  return linhas.map((r) => ({ id: r.id, titulo: r.titulo, texto: r.texto, produtoId: r.produto_id }));
}

function validarResposta(corpo: unknown) {
  const c = (corpo ?? {}) as { titulo?: unknown; texto?: unknown; produtoId?: unknown };
  const titulo = typeof c.titulo === "string" ? c.titulo.trim().slice(0, 60) : "";
  const texto = typeof c.texto === "string" ? c.texto.trim().slice(0, 4096) : "";
  const produtoId = c.produtoId == null || c.produtoId === "" ? null : inteiroPositivo(c.produtoId);
  const erros: Record<string, string> = {};
  if (!titulo) erros.titulo = "Dê um nome curto.";
  if (!texto) erros.texto = "Escreva o texto.";
  if (Object.keys(erros).length) throw new ErroValidacao(erros);
  return { titulo, texto, produtoId };
}

export async function criarResposta(corpo: unknown) {
  const r = validarResposta(corpo);
  const [nova] = await consultar<{ id: number }>(
    `INSERT INTO respostas_rapidas (titulo, texto, produto_id) VALUES (?, ?, ?) RETURNING id`,
    [r.titulo, r.texto, r.produtoId],
  );
  return { id: nova!.id };
}

export async function atualizarResposta(id: number, corpo: unknown) {
  const r = validarResposta(corpo);
  const feito = await consultar<{ id: number }>(
    `UPDATE respostas_rapidas SET titulo = ?, texto = ?, produto_id = ? WHERE id = ? RETURNING id`,
    [r.titulo, r.texto, r.produtoId, id],
  );
  if (!feito.length) throw new ErroFluxo("Resposta não encontrada.", 404);
  return { ok: true };
}

export async function excluirResposta(id: number) {
  await consultar(`DELETE FROM respostas_rapidas WHERE id = ?`, [id]);
  return { ok: true };
}

/* ── Limpeza da base ───────────────────────────────────────────── */

/**
 * Exclui o lead com negócios, propostas, tarefas e conversas do WhatsApp.
 * Recusa se for cliente com licença (para não apagar faturamento).
 */
export async function excluirLead(id: number) {
  if (!(await leadExiste(id))) throw new ErroFluxo("Lead não encontrado.", 404);
  if ((await consultar(`SELECT 1 FROM licencas WHERE lead_id = ? LIMIT 1`, [id])).length) {
    throw new ErroFluxo("Esse lead é cliente com licença ativa no CRM; não dá para excluir.", 409);
  }
  if ((await consultar(`SELECT 1 FROM contratos WHERE lead_id = ? LIMIT 1`, [id])).length) {
    throw new ErroFluxo("Esse lead tem contrato no CRM; não dá para excluir.", 409);
  }
  await consultar(`UPDATE prospectos SET lead_id = NULL, negocio_id = NULL WHERE lead_id = ? OR negocio_id IN (SELECT id FROM negocios WHERE lead_id = ?)`, [id, id]);
  await consultar(`DELETE FROM tarefas WHERE lead_id = ? OR negocio_id IN (SELECT id FROM negocios WHERE lead_id = ?)`, [id, id]);
  if (await tabelaExiste("parcelas")) await consultar(`DELETE FROM parcelas WHERE lead_id = ?`, [id]);
  await consultar(`DELETE FROM mensagens_whatsapp WHERE lead_id = ?`, [id]);
  // Rascunho e "tratada" são por telefone. Sem mensagem nenhuma, não há conversa para o bot.
  await consultar(`DELETE FROM rascunhos_atendimento WHERE telefone NOT IN (SELECT telefone FROM mensagens_whatsapp)`);
  await consultar(`DELETE FROM atendimento_tratado WHERE telefone NOT IN (SELECT telefone FROM mensagens_whatsapp)`);
  await consultar(`DELETE FROM negocios WHERE lead_id = ?`, [id]); // propostas e reuniões vão junto (cascade)
  await consultar(`DELETE FROM leads WHERE id = ?`, [id]);
  return { ok: true };
}

/** DDD + últimos 8 dígitos (mesma regra do WhatsApp) para achar o mesmo telefone escrito de jeitos diferentes. */
function chaveTelefone(texto: string | null): string | null {
  let d = (texto ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null;
}
const chaveNome = (nome: string) =>
  nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Grupos de leads com o mesmo telefone ou o mesmo nome. */
export async function duplicados() {
  const leads = await consultar<{
    id: number;
    nome: string;
    organizacao: string | null;
    telefone: string | null;
    email: string | null;
    created_at: string;
    produto: string | null;
    etapa: string | null;
  }>(
    `SELECT l.id, l.nome, l.organizacao, l.telefone, l.email, l.created_at, pr.nome AS produto, n.etapa
       FROM leads l
       LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
      ORDER BY l.created_at, l.id`,
  );
  const grupos = new Map<string, typeof leads>();
  for (const l of leads) {
    const chaves = [chaveTelefone(l.telefone) && `tel:${chaveTelefone(l.telefone)}`, `nome:${chaveNome(l.nome)}`].filter(Boolean) as string[];
    for (const k of chaves) grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  const vistos = new Set<string>();
  const saida: { motivo: "telefone" | "nome"; leads: typeof leads }[] = [];
  for (const [k, ls] of grupos) {
    if (ls.length < 2) continue;
    const assinatura = ls.map((l) => l.id).sort((a, b) => a - b).join(",");
    if (vistos.has(assinatura)) continue;
    vistos.add(assinatura);
    saida.push({ motivo: k.startsWith("tel:") ? "telefone" : "nome", leads: ls });
  }
  return saida.map((g) => ({
    motivo: g.motivo,
    leads: g.leads.map((l) => ({
      id: l.id,
      nome: l.nome,
      organizacao: l.organizacao,
      telefone: l.telefone,
      email: l.email,
      criadoEm: l.created_at,
      produto: l.produto,
      etapa: l.etapa,
    })),
  }));
}

/**
 * POST /api/leads/:id/juntar { removerId } — junta o lead removerId neste (que fica).
 * Negócios, conversas, licenças e envios de campanha passam para o que fica; campos vazios são completados.
 */
export async function juntarLeads(manterId: number, corpo: unknown) {
  const removerId = inteiroPositivo((corpo as { removerId?: unknown })?.removerId);
  if (!removerId || removerId === manterId) throw new ErroFluxo("Escolha outro lead para juntar.", 400);
  const [manter] = await consultar<Record<string, string | number | null>>(`SELECT * FROM leads WHERE id = ?`, [manterId]);
  const [remover] = await consultar<Record<string, string | number | null>>(`SELECT * FROM leads WHERE id = ?`, [removerId]);
  if (!manter || !remover) throw new ErroFluxo("Lead não encontrado.", 404);

  const completar = ["organizacao", "telefone", "email", "municipio", "uf", "cargo_contato", "rede_ensino", "qtd_escolas", "qtd_alunos", "temperatura", "instagram", "produto_alvo", "mensagem_sugerida"];
  const sets: string[] = [];
  const valores: (string | number | null)[] = [];
  for (const campo of completar) {
    if ((manter[campo] == null || manter[campo] === "") && remover[campo] != null && remover[campo] !== "") {
      sets.push(`${campo} = ?`);
      valores.push(remover[campo]!);
    }
  }
  if (remover.observacoes) {
    sets.push(`observacoes = ?`);
    valores.push([manter.observacoes, `— Juntado de "${remover.nome}" —\n${remover.observacoes}`].filter(Boolean).join("\n\n").slice(0, 20000));
  }
  if (sets.length) await consultar(`UPDATE leads SET ${sets.join(", ")} WHERE id = ?`, [...valores, manterId]);
  await consultar(`UPDATE prospectos SET lead_id = ? WHERE lead_id = ?`, [manterId, removerId]);

  const tabelasLead = ["negocios", "mensagens_whatsapp", "licencas", "contratos", "campanha_envios", "tarefas", "campanha_email_envios", "contatos_lead"];
  if (await tabelaExiste("parcelas")) tabelasLead.push("parcelas");
  for (const tabela of tabelasLead) {
    await consultar(`UPDATE ${tabela} SET lead_id = ? WHERE lead_id = ?`, [manterId, removerId]);
  }
  await consultar(`DELETE FROM leads WHERE id = ?`, [removerId]);
  await unificarNegocios(manterId);
  return { ok: true };
}

/** Ordem da subida; "perdido" vale menos que tudo. */
const PESO_ETAPA: Record<string, number> = { perdido: 0, novo: 1, contato: 2, proposta: 3, negociacao: 4, fechado: 5 };

/**
 * Depois de juntar, o lead pode ter dois negócios do mesmo produto. Fica o mais
 * avançado (empate: o mais antigo); propostas, tarefas e reuniões dos outros passam para ele.
 */
async function unificarNegocios(leadId: number) {
  const negocios = await consultar<{ id: number; produto_id: number; etapa: string; created_at: string }>(
    `SELECT id, produto_id, etapa, created_at FROM negocios WHERE lead_id = ? ORDER BY created_at, id`,
    [leadId],
  );
  const porProduto = new Map<number, typeof negocios>();
  for (const n of negocios) porProduto.set(n.produto_id, [...(porProduto.get(n.produto_id) ?? []), n]);
  for (const lista of porProduto.values()) {
    if (lista.length < 2) continue;
    const fica = lista.reduce((a, b) => ((PESO_ETAPA[b.etapa] ?? 0) > (PESO_ETAPA[a.etapa] ?? 0) ? b : a));
    for (const n of lista) {
      if (n.id === fica.id) continue;
      await consultar(`UPDATE prospectos SET negocio_id = ? WHERE negocio_id = ?`, [fica.id, n.id]);
      const tabelasNegocio = ["propostas", "tarefas", "reunioes_kime", "contratos"];
      if (await tabelaExiste("parcelas")) tabelasNegocio.push("parcelas");
      for (const tabela of tabelasNegocio) {
        await consultar(`UPDATE ${tabela} SET negocio_id = ? WHERE negocio_id = ?`, [fica.id, n.id]);
      }
      await consultar(`DELETE FROM negocios WHERE id = ?`, [n.id]);
    }
  }
}
