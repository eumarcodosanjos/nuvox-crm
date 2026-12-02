/**
 * Campanhas: disparo em lote de um modelo aprovado para leads escolhidos.
 * O envio é feito em lotes pequenos (a tela chama "enviar" até acabar), para caber nos limites do Worker.
 * Entregue/lida vêm dos avisos da Meta (mensagens_whatsapp); "respondeu" = mensagem recebida depois do envio.
 */
import { numeroWhatsapp } from "../src/lib/telefone.js";
import type { Campanha, CampanhaDetalhe, FonteVariavel } from "../src/lib/tipos.js";
import { consultar } from "./db.js";
import { ErroWhatsapp, enviarParaMetaComContato, listarModelos, salvarEnviada } from "./whatsapp.js";

const LOTE = 10;
const MAX_DESTINATARIOS = 200;

const FONTES = ["primeiro_nome", "nome", "organizacao", "municipio", "produto"] as const;
const fonteValida = (f: unknown): f is FonteVariavel =>
  typeof f === "string" && ((FONTES as readonly string[]).includes(f) || (f.startsWith("fixo:") && f.length > 5 && f.length <= 300));

type LeadCampanha = { nome: string; organizacao: string | null; municipio: string | null; produto: string | null };

/** Valor de cada variável para um lead (a Meta recusa parâmetro vazio: usa um texto neutro). */
function valorDe(fonte: FonteVariavel, l: LeadCampanha): string {
  if (fonte.startsWith("fixo:")) return fonte.slice(5);
  switch (fonte) {
    case "primeiro_nome":
      return l.nome.trim().split(/\s+/)[0] || "tudo bem";
    case "nome":
      return l.nome.trim() || "tudo bem";
    case "organizacao":
      return l.organizacao?.trim() || "sua organização";
    case "municipio":
      return l.municipio?.trim() || "sua cidade";
    case "produto":
      return l.produto?.replace(/^Nuvox Federações$/, "Nuvox Sistemas") || "Nuvox";
  }
  return "—";
}

export async function criarCampanha(corpo: unknown): Promise<{ id: number; destinatarios: number; semTelefone: number }> {
  const c = (corpo ?? {}) as {
    nome?: unknown;
    modelo?: { nome?: unknown; idioma?: unknown };
    variaveis?: unknown;
    leadIds?: unknown;
    origemId?: unknown;
  };
  const nome = typeof c.nome === "string" ? c.nome.trim().slice(0, 80) : "";
  if (!nome) throw new ErroWhatsapp("Dê um nome para a campanha.", 400);
  const modelo = (await listarModelos()).find((m) => m.nome === c.modelo?.nome && m.idioma === c.modelo?.idioma);
  if (!modelo) throw new ErroWhatsapp("Modelo não encontrado ou ainda não aprovado pela Meta.", 400);
  const variaveis = Array.isArray(c.variaveis) ? c.variaveis : [];
  if (variaveis.length < modelo.variaveis || !variaveis.slice(0, modelo.variaveis).every(fonteValida)) {
    throw new ErroWhatsapp("Escolha de onde vem cada campo do modelo.", 400);
  }
  const ids = [...new Set((Array.isArray(c.leadIds) ? c.leadIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new ErroWhatsapp("Escolha pelo menos um lead.", 400);
  if (ids.length > MAX_DESTINATARIOS) throw new ErroWhatsapp(`No máximo ${MAX_DESTINATARIOS} leads por campanha.`, 400);

  const leads = await consultar<{ id: number; nome: string; telefone: string | null; conversa: string | null }>(
    `SELECT l.id, l.nome, l.telefone,
            (SELECT telefone FROM mensagens_whatsapp WHERE lead_id = l.id ORDER BY criado_em DESC, id DESC LIMIT 1) AS conversa
       FROM leads l WHERE l.id IN (SELECT value FROM json_each(?)) AND (l.aceita_marketing IS NULL OR l.aceita_marketing <> 0)`,
    [JSON.stringify(ids)], // um parâmetro só: o D1 aceita no máximo 100 por consulta
  );
  const comTelefone = leads
    .map((l) => ({ ...l, numero: l.conversa ?? numeroWhatsapp(l.telefone) }))
    .filter((l): l is typeof l & { numero: string } => !!l.numero);
  // Um envio por número (dois leads com o mesmo telefone recebem uma vez só).
  const porNumero = new Map(comTelefone.map((l) => [l.numero, l]));
  if (!porNumero.size) throw new ErroWhatsapp("Nenhum dos leads escolhidos tem telefone válido.", 400);

  const origem = Number(c.origemId);
  const [nova] = await consultar<{ id: number }>(
    `INSERT INTO campanhas (nome, modelo_nome, modelo_idioma, corpo, variaveis, origem_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    [nome, modelo.nome, modelo.idioma, modelo.corpo, JSON.stringify(variaveis.slice(0, modelo.variaveis)), Number.isInteger(origem) && origem > 0 ? origem : null],
  );
  // Em blocos de 20 linhas (80 parâmetros; o D1 aceita até 100 por consulta).
  const linhas = [...porNumero.values()];
  for (let i = 0; i < linhas.length; i += 20) {
    const bloco = linhas.slice(i, i + 20);
    await consultar(
      `INSERT INTO campanha_envios (campanha_id, lead_id, telefone, nome) VALUES ${bloco.map(() => "(?, ?, ?, ?)").join(", ")}`,
      bloco.flatMap((l) => [nova!.id, l.id, l.numero, l.nome]),
    );
  }
  return { id: nova!.id, destinatarios: porNumero.size, semTelefone: leads.length - comTelefone.length };
}

/** Envia o próximo lote de pendentes. A tela chama de novo enquanto houver restantes. */
export async function enviarLote(campanhaId: number): Promise<{ enviados: number; falhas: number; restantes: number }> {
  const [camp] = await consultar<{ modelo_nome: string; modelo_idioma: string; corpo: string; variaveis: string }>(
    `SELECT modelo_nome, modelo_idioma, corpo, variaveis FROM campanhas WHERE id = ?`,
    [campanhaId],
  );
  if (!camp) throw new ErroWhatsapp("Campanha não encontrada.", 404);
  const fontes = JSON.parse(camp.variaveis) as FonteVariavel[];
  const pendentes = await consultar<{ id: number; lead_id: number | null; telefone: string; nome: string; organizacao: string | null; municipio: string | null; produto: string | null }>(
    `SELECT e.id, e.lead_id, e.telefone, COALESCE(l.nome, e.nome) AS nome, l.organizacao, l.municipio, pr.nome AS produto
       FROM campanha_envios e
       LEFT JOIN leads l ON l.id = e.lead_id
       LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
      WHERE e.campanha_id = ? AND e.status = 'pendente' ORDER BY e.id LIMIT ?`,
    [campanhaId, LOTE],
  );
  let enviados = 0;
  let falhas = 0;
  for (const e of pendentes) {
    const valores = fontes.map((f) => valorDe(f, e).slice(0, 1000));
    try {
      const { wamid, waId } = await enviarParaMetaComContato(e.telefone, {
        type: "template",
        template: {
          name: camp.modelo_nome,
          language: { code: camp.modelo_idioma },
          components: valores.length ? [{ type: "body", parameters: valores.map((text) => ({ type: "text", text })) }] : [],
        },
      });
      const texto = camp.corpo.replace(/\{\{(\d+)\}\}/g, (_, n) => valores[Number(n) - 1] ?? "");
      await salvarEnviada(wamid, e.lead_id, waId, "template", texto);
      await consultar(
        `UPDATE campanha_envios SET status = 'enviado', wamid = ?, telefone = ?, erro = NULL, enviado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        [wamid, waId, e.id],
      );
      enviados++;
    } catch (err) {
      await consultar(`UPDATE campanha_envios SET status = 'falhou', erro = ? WHERE id = ?`, [
        (err instanceof Error ? err.message : "Falhou").slice(0, 300),
        e.id,
      ]);
      falhas++;
    }
  }
  const [{ n } = { n: 0 }] = await consultar<{ n: number }>(
    `SELECT count(*) AS n FROM campanha_envios WHERE campanha_id = ? AND status = 'pendente'`,
    [campanhaId],
  );
  return { enviados, falhas, restantes: Number(n) };
}

/** Falhas voltam para a fila (ex.: depois de cadastrar o cartão na Meta). */
export async function reenviarFalhas(campanhaId: number) {
  await consultar(`UPDATE campanha_envios SET status = 'pendente', erro = NULL WHERE campanha_id = ? AND status = 'falhou'`, [campanhaId]);
  return { ok: true };
}

type LinhaEnvio = {
  id: number;
  campanha_id: number;
  lead_id: number | null;
  telefone: string;
  nome: string;
  status: "pendente" | "enviado" | "falhou";
  erro: string | null;
  enviado_em: string | null;
  status_msg: string | null;
  respondeu: number;
  etapa: string | null;
  produto: string | null;
  produto_cor: string | null;
};

async function envios(campanhaId: number | null): Promise<LinhaEnvio[]> {
  return consultar<LinhaEnvio>(
    `SELECT e.id, e.campanha_id, e.lead_id, e.telefone, COALESCE(l.nome, e.nome) AS nome, e.status, e.erro, e.enviado_em,
            m.status AS status_msg,
            EXISTS (SELECT 1 FROM mensagens_whatsapp r WHERE r.telefone = e.telefone AND r.direcao = 'entrada'
                     AND e.enviado_em IS NOT NULL AND r.criado_em >= e.enviado_em) AS respondeu,
            n.etapa, pr.nome AS produto, pr.cor AS produto_cor
       FROM campanha_envios e
       LEFT JOIN mensagens_whatsapp m ON m.wamid = e.wamid
       LEFT JOIN leads l ON l.id = e.lead_id
       LEFT JOIN negocios n ON n.id = (SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
      WHERE (? IS NULL OR e.campanha_id = ?)
      ORDER BY e.id`,
    [campanhaId, campanhaId],
  );
}

function resumo(lista: LinhaEnvio[]) {
  const enviados = lista.filter((e) => e.status === "enviado");
  return {
    total: lista.length,
    pendentes: lista.filter((e) => e.status === "pendente").length,
    falhas: lista.filter((e) => e.status === "falhou").length,
    enviados: enviados.length,
    entregues: enviados.filter((e) => e.status_msg === "entregue" || e.status_msg === "lida").length,
    lidos: enviados.filter((e) => e.status_msg === "lida").length,
    responderam: enviados.filter((e) => e.respondeu).length,
    avancaram: lista.filter((e) => e.etapa === "proposta" || e.etapa === "negociacao" || e.etapa === "fechado").length,
    fechados: lista.filter((e) => e.etapa === "fechado").length,
  };
}

export async function listarCampanhas(): Promise<Campanha[]> {
  const camps = await consultar<{ id: number; nome: string; modelo_nome: string; criada_em: string; origem_id: number | null }>(
    `SELECT id, nome, modelo_nome, criada_em, origem_id FROM campanhas ORDER BY id DESC LIMIT 100`,
  );
  const todos = await envios(null);
  return camps.map((c) => ({
    id: c.id,
    nome: c.nome,
    modelo: c.modelo_nome,
    criadaEm: c.criada_em,
    origemId: c.origem_id,
    ...produtoPrincipal(todos.filter((e) => e.campanha_id === c.id)),
    ...resumo(todos.filter((e) => e.campanha_id === c.id)),
  }));
}

/** Produto que mais aparece entre os destinatários da campanha. */
function produtoPrincipal(lista: LinhaEnvio[]) {
  const conta = new Map<string, { n: number; cor: string | null }>();
  for (const e of lista) {
    if (!e.produto) continue;
    const atual = conta.get(e.produto) ?? { n: 0, cor: e.produto_cor };
    atual.n++;
    conta.set(e.produto, atual);
  }
  const [nome, info] = [...conta.entries()].sort((a, b) => b[1].n - a[1].n)[0] ?? [null, null];
  return { produto: nome, produtoCor: info?.cor ?? null };
}

export async function detalheCampanha(id: number): Promise<CampanhaDetalhe> {
  const [c] = await consultar<{ id: number; nome: string; modelo_nome: string; corpo: string; criada_em: string; origem_id: number | null }>(
    `SELECT id, nome, modelo_nome, corpo, criada_em, origem_id FROM campanhas WHERE id = ?`,
    [id],
  );
  if (!c) throw new ErroWhatsapp("Campanha não encontrada.", 404);
  const lista = await envios(id);
  return {
    id: c.id,
    ...produtoPrincipal(lista),
    nome: c.nome,
    modelo: c.modelo_nome,
    corpo: c.corpo,
    criadaEm: c.criada_em,
    origemId: c.origem_id,
    ...resumo(lista),
    envios: lista.map((e) => ({
      id: e.id,
      leadId: e.lead_id,
      nome: e.nome,
      telefone: e.telefone,
      status: e.status,
      erro: e.erro,
      enviadoEm: e.enviado_em,
      entregue: e.status_msg === "entregue" || e.status_msg === "lida",
      lida: e.status_msg === "lida",
      respondeu: !!e.respondeu,
      etapa: e.etapa,
      produto: e.produto,
      produtoCor: e.produto_cor,
    })),
  };
}
