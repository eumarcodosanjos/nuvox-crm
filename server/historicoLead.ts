import type { CanalContato, HistoricoLead } from "../src/lib/tipos.js";
import { consultar } from "./db.js";

const eventos = `WITH eventos AS (
  SELECT 'wa:' || id AS id, 'whatsapp' AS canal, direcao,
         criado_em AS data, COALESCE(texto, '[' || tipo || ']') AS nota,
         NULL AS minutos, status
    FROM mensagens_whatsapp WHERE lead_id = ?
  UNION ALL
  SELECT 'email:' || e.id, 'email', 'saida', e.enviado_em, c.assunto, NULL, e.status
    FROM campanha_email_envios e JOIN campanhas_email c ON c.id = e.campanha_id
   WHERE e.lead_id = ? AND e.enviado_em IS NOT NULL
  UNION ALL
  SELECT 'manual:' || id, canal, 'saida', ocorrido_em, nota, minutos, 'registrado'
    FROM contatos_lead WHERE lead_id = ?
)`;
const conta = "direcao = 'saida' AND status NOT IN ('falhou', 'pendente')";

export async function historicoLead(id: number, pagina: number): Promise<HistoricoLead | null> {
  const [lead] = await consultar<{ criadoEm: string }>("SELECT created_at AS criadoEm FROM leads WHERE id = ?", [id]);
  if (!lead) return null;
  const params = [id, id, id];
  const [itens, totais, fechamentos] = await Promise.all([
    consultar<HistoricoLead["itens"][number]>(
      `${eventos} SELECT * FROM eventos ORDER BY data DESC, id DESC LIMIT 51 OFFSET ?`,
      [...params, pagina * 50],
    ),
    consultar<HistoricoLead["totais"][number]>(
      `${eventos} SELECT canal, count(*) AS contatos, sum(minutos) AS minutos
         FROM eventos WHERE ${conta} GROUP BY canal ORDER BY canal`,
      params,
    ),
    consultar<HistoricoLead["fechamentos"][number]>(
      `${eventos} SELECT n.id, p.nome AS produto, n.fechado_em AS fechadoEm,
          (SELECT count(*) FROM eventos WHERE ${conta} AND data <= n.fechado_em) AS contatos,
          (SELECT sum(minutos) FROM eventos WHERE ${conta} AND data <= n.fechado_em) AS minutos
         FROM negocios n JOIN produtos p ON p.id = n.produto_id
        WHERE n.lead_id = ? AND n.etapa = 'fechado' AND n.fechado_em IS NOT NULL
        ORDER BY n.fechado_em, n.id`,
      [...params, id],
    ),
  ]);
  return { ...lead, itens: itens.slice(0, 50), temMais: itens.length > 50, totais, fechamentos };
}

const canais: CanalContato[] = ["ligacao", "reuniao", "email", "whatsapp", "outro"];

export async function registrarContato(leadId: number, corpo: unknown) {
  const c = corpo as { id?: string; canal?: CanalContato; data?: string; minutos?: number | null; nota?: string } | null;
  const data = typeof c?.data === "string" ? Date.parse(c.data) : NaN;
  if (!c || typeof c.id !== "string" || !/^[0-9a-f-]{36}$/.test(c.id) ||
      !c.canal || !canais.includes(c.canal) || !Number.isFinite(data) || data > Date.now() ||
      (c.minutos != null && (!Number.isInteger(c.minutos) || c.minutos < 1 || c.minutos > 1440)) ||
      (c.nota != null && (typeof c.nota !== "string" || c.nota.length > 500))) return false;
  const [salvo] = await consultar(
    `INSERT INTO contatos_lead (id, lead_id, canal, ocorrido_em, minutos, nota)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET id = excluded.id WHERE contatos_lead.lead_id = excluded.lead_id
     RETURNING id`,
    [c.id, leadId, c.canal, new Date(data).toISOString(), c.minutos ?? null, c.nota?.trim() || null],
  );
  return Boolean(salvo);
}
