import type { CanalContato, HistoricoLead } from "../src/lib/tipos.js";
import { consultar } from "./db.js";

const eventos = `WITH alvo(leadId) AS (VALUES (?)), eventos AS (
  SELECT 'wa:' || id AS id, 'whatsapp' AS canal, direcao,
         criado_em AS data, COALESCE(texto, '[' || tipo || ']') AS nota,
         NULL AS minutos, status, NULL AS produtoId, NULL AS abriuEm, NULL AS cliques
    FROM mensagens_whatsapp WHERE lead_id = (SELECT leadId FROM alvo)
  UNION ALL
  SELECT 'email:' || e.id, 'email', 'saida', e.enviado_em, c.assunto, NULL, e.status,
         p.id, e.abriu_em, CASE WHEN e.rastreio IS NOT NULL THEN e.cliques_botao END
    FROM campanha_email_envios e JOIN campanhas_email c ON c.id = e.campanha_id
    LEFT JOIN produtos p ON c.marca = CAST(p.id AS TEXT)
   WHERE e.lead_id = (SELECT leadId FROM alvo) AND e.enviado_em IS NOT NULL
  UNION ALL
  SELECT 'link:' || token, 'whatsapp', 'entrada', ultimo_clique_em,
         'Clicou no link do teste grátis' || CASE WHEN cliques > 1 THEN ' (' || cliques || ' vezes)' ELSE '' END,
         NULL, 'recebida', NULL, NULL, NULL
    FROM links_whatsapp WHERE lead_id = (SELECT leadId FROM alvo) AND cliques > 0
  UNION ALL
  SELECT 'manual:' || id, canal, 'saida', ocorrido_em, nota, minutos, 'registrado',
         produto_id, NULL, NULL
    FROM contatos_lead WHERE lead_id = (SELECT leadId FROM alvo)
  UNION ALL
  SELECT 'tarefa:' || t.id, 'tarefa', 'saida', t.concluida_em, t.titulo, NULL,
         'concluida', n.produto_id, NULL, NULL
    FROM tarefas t LEFT JOIN negocios n ON n.id = t.negocio_id
   WHERE COALESCE(n.lead_id, t.lead_id) = (SELECT leadId FROM alvo)
     AND t.concluida = 1 AND t.concluida_em IS NOT NULL
  UNION ALL
  SELECT 'venda:'  || n.id, 'fechamento', 'saida', n.fechado_em, NULL, NULL, 'fechado',
         n.produto_id, NULL, NULL
    FROM negocios n WHERE n.lead_id = (SELECT leadId FROM alvo) AND n.etapa = 'fechado' AND n.fechado_em IS NOT NULL
)`;
const conta = "canal NOT IN ('fechamento', 'tarefa') AND direcao = 'saida' AND status NOT IN ('falhou', 'pendente')";

export async function historicoLead(id: number, pagina: number, produtoId: number | null): Promise<HistoricoLead | null> {
  const [lead] = await consultar<{ criadoEm: string }>("SELECT created_at AS criadoEm FROM leads WHERE id = ?", [id]);
  if (!lead) return null;
  const filtro = "(produtoId = ? OR ? IS NULL)";
  const [itens, totais, oportunidades, produtos] = await Promise.all([
    consultar<HistoricoLead["itens"][number]>(
      `${eventos} SELECT * FROM eventos WHERE ${filtro}
         ORDER BY julianday(data) DESC, id DESC LIMIT 51 OFFSET ?`,
      [id, produtoId, produtoId, pagina * 50],
    ),
    consultar<HistoricoLead["totais"][number]>(
      `${eventos} SELECT canal, count(*) AS contatos, sum(minutos) AS minutos
         FROM eventos WHERE ${filtro} AND ${conta} GROUP BY canal ORDER BY canal`,
      [id, produtoId, produtoId],
    ),
    consultar<HistoricoLead["oportunidades"][number]>(
      `${eventos} SELECT n.id, p.id AS produtoId, p.nome AS produto, n.etapa,
          CASE WHEN n.etapa = 'fechado' THEN n.fechado_em END AS fechadoEm,
          (SELECT data FROM eventos WHERE ${conta} AND produtoId = p.id
             AND (n.etapa <> 'fechado' OR n.fechado_em IS NULL OR julianday(data) <= julianday(n.fechado_em))
             ORDER BY julianday(data), id LIMIT 1) AS primeiroContato,
          count(e.id) AS contatos, sum(e.minutos) AS minutos
         FROM negocios n JOIN produtos p ON p.id = n.produto_id
         LEFT JOIN (SELECT * FROM eventos WHERE ${conta}) e ON e.produtoId = p.id
           AND (n.etapa <> 'fechado' OR n.fechado_em IS NULL OR julianday(e.data) <= julianday(n.fechado_em))
        WHERE n.lead_id = (SELECT leadId FROM alvo) GROUP BY n.id ORDER BY p.nome, n.id DESC`,
      [id],
    ),
    consultar<HistoricoLead["produtos"][number]>("SELECT id, nome FROM produtos ORDER BY nome", []),
  ]);
  const fechamentos = oportunidades.flatMap((o) => o.fechadoEm ? [{ ...o, fechadoEm: o.fechadoEm }] : []);
  return { ...lead, itens: itens.slice(0, 50), temMais: itens.length > 50, totais, oportunidades, produtos, fechamentos };
}

const canais: CanalContato[] = ["ligacao", "reuniao", "demonstracao", "email", "whatsapp", "outro"];

export async function registrarContato(leadId: number, corpo: unknown) {
  const c = corpo as { id?: string; canal?: CanalContato; data?: string; minutos?: number | null; nota?: string; produtoId?: number | null } | null;
  const data = typeof c?.data === "string" ? Date.parse(c.data) : NaN;
  if (!c || typeof c.id !== "string" || !/^[0-9a-f-]{36}$/.test(c.id) ||
      !c.canal || !canais.includes(c.canal) || !Number.isFinite(data) || data > Date.now() ||
      (c.produtoId != null && (!Number.isSafeInteger(c.produtoId) || c.produtoId < 1)) ||
      (c.minutos != null && (!Number.isInteger(c.minutos) || c.minutos < 1 || c.minutos > 1440)) ||
      (c.nota != null && (typeof c.nota !== "string" || c.nota.length > 500))) return false;

  const [salvo] = await consultar(
    `INSERT INTO contatos_lead (id, lead_id, canal, ocorrido_em, minutos, nota, produto_id)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM produtos WHERE id = ?)
     ON CONFLICT(id) DO UPDATE SET id = excluded.id WHERE contatos_lead.lead_id = excluded.lead_id
     RETURNING id`,
    [c.id, leadId, c.canal, new Date(data).toISOString(), c.minutos ?? null, c.nota?.trim() || null, c.produtoId ?? null, c.produtoId ?? null, c.produtoId ?? null],
  );
  return Boolean(salvo);
}

export async function adicionarOportunidade(leadId: number, produtoId: number) {
  const [produto] = await consultar<{ id: number }>("SELECT id FROM produtos WHERE id = ?", [produtoId]);
  if (!produto) return false;
  await consultar(
    `INSERT INTO negocios (lead_id, produto_id, etapa)
     SELECT ?, ?, 'novo' WHERE NOT EXISTS (
       SELECT 1 FROM negocios WHERE lead_id = ? AND produto_id = ?
     )`,
    [leadId, produtoId, leadId, produtoId],
  );
  return true;
}
