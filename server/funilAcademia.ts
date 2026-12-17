import { consultar } from "./db.js";
import { telefoneDoCrm } from "./central.js";

// Somente RPC interno da Central. Nunca aceitar confirmação de pagamento via rota pública.
export type CadastroAcademia = {
  usuario: string;
  email: string;
  nome: string;
  telefone: string | null;
  academia: string | null;
  configurada: boolean;
  criadoEm: string;
  assinatura: string | null;
  testeAte: string | null;
  pagoEm: string | null;
  cancelada: boolean;
  versao: string;
};

export async function versoesAcademia() {
  const linhas = await consultar<{ usuario: string; versao: string; pago_em: string | null }>("SELECT usuario, versao, pago_em FROM funil_academia");
  return linhas.map(l => [l.usuario, { versao: l.versao, pagoEm: l.pago_em }]);
}

const texto = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 160) || null : null;

async function identificar(c: CadastroAcademia) {
  const [vinculo] = await consultar<{ id: number; lead_id: number; produto: string }>(
    "SELECT n.id, n.lead_id, p.nome AS produto FROM funil_academia f JOIN negocios n ON n.id=f.negocio_id JOIN produtos p ON p.id=n.produto_id WHERE f.usuario=?",
    [c.usuario]);
  if (vinculo && vinculo.produto !== "Nuvox Academia") throw new Error("Produto alterado no CRM");
  if (vinculo) return vinculo;
  const ref = "central:cadastro:academia:" + c.usuario;
  const email = c.email.toLowerCase().trim();
  const nome = texto(c.nome) || email;
  const academia = texto(c.academia);
  const telefone = telefoneDoCrm(texto(c.telefone));
  const [produto] = await consultar<{ id: number }>("SELECT id FROM produtos WHERE nome='Nuvox Academia'");
  if (!produto) throw new Error("Produto Nuvox Academia ausente");
  // Telefone sozinho não identifica o comprador. Recusar e-mails ambíguos sem referência.
  const candidatos = await consultar<{ id: number; ref_externa: string | null }>(
    "SELECT id, ref_externa FROM leads WHERE ref_externa=? OR lower(trim(email))=? ORDER BY ref_externa IS ? DESC LIMIT 2",
    [ref, email, ref]);
  const existente = candidatos[0];
  if (existente && existente.ref_externa !== ref &&
      (candidatos.length > 1 || existente.ref_externa?.startsWith("central:cadastro:academia:"))) {
    throw new Error("Cadastro ambíguo");
  }
  let lead = existente?.id;
  if (!lead) {
    const [novo] = await consultar<{ id: number }>(
      `INSERT INTO leads(nome, organizacao, tipo, origem, email, telefone, fonte, ref_externa, created_at)
       VALUES (?, ?, 'academia', 'site', ?, ?, 'Cadastro · Nuvox Academia', ?, ?)
       ON CONFLICT(ref_externa) DO UPDATE SET ref_externa=excluded.ref_externa RETURNING id`,
      [nome, academia, email, telefone, ref, new Date(c.criadoEm).toISOString()]);
    lead = novo!.id;
  }
  // Um único negócio do produto. Não escolher arbitrariamente entre várias negociações.
  await consultar(`INSERT INTO negocios(lead_id, produto_id, etapa, created_at)
    SELECT ?, ?, 'novo', ? WHERE NOT EXISTS (SELECT 1 FROM negocios WHERE lead_id=? AND produto_id=?)`,
    [lead, produto.id, new Date(c.criadoEm).toISOString(), lead, produto.id]);
  const negocios = await consultar<{ id: number; lead_id: number; usuario: string | null }>(
    `SELECT n.id,n.lead_id,f.usuario FROM negocios n LEFT JOIN funil_academia f ON f.negocio_id=n.id
     WHERE n.lead_id=? AND n.produto_id=? LIMIT 2`, [lead, produto.id]);
  if (negocios.length !== 1 || (negocios[0]!.usuario && negocios[0]!.usuario !== c.usuario)) {
    throw new Error("Negócio ambíguo");
  }
  return negocios[0]!;
}

export async function sincronizarAcademia(c: CadastroAcademia) {
  if (!/^[0-9a-f-]{36}$/i.test(c.usuario) || !/^[a-f0-9]{64}$/.test(c.versao) ||
      !/^[^\s@]+@[^\s@]+$/.test(c.email) || typeof c.configurada !== "boolean" ||
      typeof c.cancelada !== "boolean" || !Number.isFinite(Date.parse(c.criadoEm)) ||
      (c.testeAte && !Number.isFinite(Date.parse(c.testeAte))) ||
      (c.pagoEm && (!c.assinatura?.startsWith("sub_") || c.testeAte || c.cancelada ||
        !Number.isFinite(Date.parse(c.pagoEm)) || Date.parse(c.pagoEm) > Date.now()))) {
    throw new Error("Dados de assinatura inválidos");
  }
  const { id, lead_id } = await identificar(c);
  await consultar(`UPDATE leads SET organizacao=coalesce(nullif(organizacao,''),?),
    telefone=coalesce(nullif(telefone,''),?) WHERE id=?`,
    [texto(c.academia), telefoneDoCrm(texto(c.telefone)), lead_id]);
  const ref = "central:cadastro-tarefa:academia:" + c.usuario;
  if (c.pagoEm) {
    // Preserva valores negociados, data anterior e propostas que não são do checkout.
    await consultar(`UPDATE negocios SET etapa='fechado', fechado_em=?
      WHERE id=? AND etapa<>'fechado' AND NOT EXISTS
      (SELECT 1 FROM funil_academia WHERE negocio_id=? AND pago_em IS NOT NULL)`, [c.pagoEm, id, id]);
  }
  const concluir = !!(c.configurada || c.testeAte || c.pagoEm || c.cancelada);
  if (!concluir && Date.now() - Date.parse(c.criadoEm) <= 30 * 86400000) {
    await consultar(`INSERT INTO tarefas(negocio_id,lead_id,titulo,canal,data_hora,ref_externa)
      SELECT ?,?,?,'whatsapp',?,? WHERE NOT EXISTS
      (SELECT 1 FROM funil_academia WHERE negocio_id=? AND pago_em IS NOT NULL)
      ON CONFLICT(ref_externa) DO NOTHING`, [id, lead_id,
      "Ajudar " + (texto(c.nome) || c.email) + " a terminar o cadastro (Nuvox Academia)",
      new Date(Date.now() + 86400000).toISOString(), ref, id]);
  }
  await consultar(`UPDATE tarefas SET lead_id=?, negocio_id=?,
      concluida=CASE WHEN ? THEN 1 ELSE concluida END,
      concluida_em=CASE WHEN ? AND concluida=0 THEN ? ELSE concluida_em END
    WHERE ref_externa=?`, [lead_id, id, +concluir, +concluir, new Date().toISOString(), ref]);
  // Grava a versão por último. Em caso de falha o ciclo seguinte retoma o mesmo cadastro.
  await consultar(`INSERT INTO funil_academia(usuario,negocio_id,teste_ate,pago_em,cancelada,versao)
    VALUES(?,?,?,?,?,?) ON CONFLICT(usuario) DO UPDATE SET
    teste_ate=excluded.teste_ate,pago_em=coalesce(funil_academia.pago_em,excluded.pago_em),
    cancelada=excluded.cancelada,versao=excluded.versao`,
    [c.usuario, id, c.testeAte, c.pagoEm, +c.cancelada, c.versao]);
}
