/**
 * Porta de entrada da Central Nuvox (chamada a cada 15 min, sem botão).
 * Autorização: Service Token "Central Nuvox" pelo Cloudflare Access (conferido em worker/index.ts).
 * Tudo idempotente pela "ref": a mesma ref duas vezes não cria nada novo.
 *
 *   POST /api/integracoes/central/leads
 *   POST /api/integracoes/central/tarefas
 *   GET  /api/integracoes/central/resumo
 */
import { consultar } from "./db.js";
import { kpis, tarefasHoje } from "./dashboard.js";
import { ErroValidacao } from "./leads.js";

/** Último ciclo de envio da Central (selo de conexão). */
export type CicloCentral = {
  em: string;
  ok: boolean;
  via: "binding" | "http";
  enviados: number;
  criados: number;
  ja_no_crm: number;
  erros: number;
  falha: string | null;
  recebido_em: string;
};

export class ErroLimite extends Error {}

const LIMITE_POR_MINUTO = 200;
const PRODUTOS: Record<string, string> = {
  academia: "Nuvox Academia",
  combat: "Nuvox Combat",
  federacoes: "Nuvox Federações",
  govescolar: "GovEscolar",
};
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

/** Até 200 itens por minuto (contador no banco, vale para todas as instâncias do Worker). */
export async function contarChamada() {
  const janela = Math.floor(Date.now() / 60_000);
  const [r] = await consultar<{ contagem: number }>(
    `INSERT INTO limites_api (chave, janela, contagem) VALUES ('central', ?, 1)
     ON CONFLICT (chave) DO UPDATE SET
       contagem = CASE WHEN limites_api.janela = excluded.janela THEN limites_api.contagem + 1 ELSE 1 END,
       janela = excluded.janela
     RETURNING contagem`,
    [janela],
  );
  if ((r?.contagem ?? 0) > LIMITE_POR_MINUTO) throw new ErroLimite("Limite de 200 itens por minuto. Tente no próximo minuto.");
}

const textoOpc = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function chaveTelefone(texto: string | null): string | null {
  let d = (texto ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null;
}

/** "49999998888" ou "+55 49 99999-8888" → "(49) 99999-8888" (formato do CRM). */
export function telefoneDoCrm(texto: string | null): string | null {
  if (!texto) return null;
  let d = texto.replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 || d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
  return texto.trim().slice(0, 30);
}

async function produtoId(chave: string): Promise<number | null> {
  const nome = PRODUTOS[chave];
  if (!nome) return null;
  const [p] = await consultar<{ id: number }>(`SELECT id FROM produtos WHERE nome = ?`, [nome]);
  return p?.id ?? null;
}

type LinhaLead = { id: number; nome: string; organizacao: string | null; email: string | null; telefone: string | null; observacoes: string | null; aceita_marketing: number | null; fonte: string | null; ref_externa: string | null };

/** Lead já existente com o mesmo e-mail ou telefone (não duplica). */
async function acharLead(email: string | null, telefone: string | null): Promise<LinhaLead | null> {
  const chave = chaveTelefone(telefone);
  if (!email && !chave) return null;
  const candidatos = await consultar<LinhaLead>(
    `SELECT id, nome, organizacao, email, telefone, observacoes, aceita_marketing, fonte, ref_externa FROM leads
      WHERE (? IS NOT NULL AND lower(trim(email)) = ?) OR (? IS NOT NULL AND telefone IS NOT NULL)
      ORDER BY id`,
    [email, email, chave],
  );
  return (
    candidatos.find((l) => email && l.email?.trim().toLowerCase() === email) ??
    candidatos.find((l) => chave && chaveTelefone(l.telefone) === chave) ??
    null
  );
}

/* ── Leads ─────────────────────────────────────────────────────── */

export async function receberLead(corpo: unknown) {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const erros: Record<string, string> = {};
  const ref = textoOpc(c.ref, 200);
  const nome = textoOpc(c.nome, 160);
  const contato = textoOpc(c.contato, 160);
  const emailBruto = textoOpc(c.email, 200);
  const email = emailBruto ? emailBruto.toLowerCase() : null;
  const telefone = textoOpc(c.telefone, 40);
  const produto = typeof c.produto === "string" ? c.produto : "";
  const fonte = textoOpc(c.fonte, 200);
  const detalhe = textoOpc(c.detalhe, 500);
  const oferta = c.oferta == null ? null : typeof c.oferta === "string" ? c.oferta : "";
  const aceita = c.aceita_marketing === true ? 1 : c.aceita_marketing === false ? 0 : c.aceita_marketing == null ? null : -1;

  if (!ref || !ref.startsWith("central:")) erros.ref = 'Obrigatória e começando com "central:".';
  if (!nome) erros.nome = "Obrigatório.";
  if (email && !EMAIL.test(email)) erros.email = "E-mail inválido.";
  if (telefone && !chaveTelefone(telefone)) erros.telefone = "Telefone inválido (use DDD + número).";
  if (!PRODUTOS[produto]) erros.produto = "Use academia, combat, federacoes ou govescolar.";
  if (oferta !== null && !PRODUTOS[oferta]) erros.oferta = "Use academia, combat, federacoes, govescolar ou null.";
  if (aceita === -1) erros.aceita_marketing = "Use true, false ou null.";
  if (typeof c.criar_negocio !== "boolean") erros.criar_negocio = "Use true ou false.";
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  const criarNegocio = c.criar_negocio === true;
  const idProduto = await produtoId(produto);

  // 1) Mesma ref já recebida: nada novo.
  const [porRef] = await consultar<{ id: number }>(`SELECT id FROM leads WHERE ref_externa = ?`, [ref]);
  let leadId = porRef?.id ?? null;
  let status: "criado" | "ja_existia" = "ja_existia";

  if (!leadId) {
    // 2) Mesmo e-mail ou telefone: devolve o existente e só completa o que estiver vazio.
    const existente = await acharLead(email, telefone);
    if (existente) {
      leadId = existente.id;
      const sets: string[] = [];
      const valores: (string | number | null)[] = [];
      const completar = (campo: string, atual: unknown, novo: string | number | null) => {
        if ((atual == null || atual === "") && novo != null && novo !== "") {
          sets.push(`${campo} = ?`);
          valores.push(novo);
        }
      };
      completar("email", existente.email, email);
      completar("telefone", existente.telefone, telefoneDoCrm(telefone));
      completar("organizacao", existente.organizacao, contato ? nome : null);
      completar("fonte", existente.fonte, fonte);
      completar("aceita_marketing", existente.aceita_marketing, aceita);
      completar("ref_externa", existente.ref_externa, ref);
      if (sets.length) await consultar(`UPDATE leads SET ${sets.join(", ")} WHERE id = ?`, [...valores, leadId]);
    } else {
      // 3) Novo lead.
      const obs = [
        fonte && `Central Nuvox: ${fonte}`,
        detalhe,
        oferta && `Venda cruzada: oferecer ${PRODUTOS[oferta]}.`,
        aceita === 1 ? "Aceitou receber novidades." : aceita === 0 ? "Não aceitou receber novidades (fica fora das campanhas)." : null,
      ]
        .filter(Boolean)
        .join("\n");
      const [novo] = await consultar<{ id: number }>(
        `INSERT INTO leads (nome, organizacao, tipo, origem, telefone, email, observacoes, ref_externa, fonte, aceita_marketing)
         VALUES (?, ?, ?, 'outro', ?, ?, ?, ?, ?, ?) RETURNING id`,
        [
          contato ?? nome,
          contato ? nome : null,
          produto === "federacoes" ? "federacao" : produto === "govescolar" ? "escola" : produto === "combat" ? "organizador_evento" : "academia",
          telefoneDoCrm(telefone),
          email,
          obs || null,
          ref,
          fonte,
          aceita,
        ],
      );
      leadId = novo!.id;
      status = "criado";
    }
  }

  // Negócio: só quando pedido, e sem duplicar o do mesmo produto.
  let negocioId: number | null = null;
  if (criarNegocio && idProduto) {
    const [atual] = await consultar<{ id: number }>(
      `SELECT id FROM negocios WHERE lead_id = ? AND produto_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      [leadId, idProduto],
    );
    if (atual) negocioId = atual.id;
    else {
      const [n] = await consultar<{ id: number }>(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'novo') RETURNING id`, [leadId, idProduto]);
      negocioId = n!.id;
    }
  }
  return { status, lead_id: leadId, negocio_id: negocioId };
}

/* ── Tarefas ───────────────────────────────────────────────────── */

export async function receberTarefa(corpo: unknown) {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const erros: Record<string, string> = {};
  const ref = textoOpc(c.ref, 200);
  const titulo = textoOpc(c.titulo, 140);
  const descricao = textoOpc(c.descricao, 2000);
  const produto = typeof c.produto === "string" && c.produto ? c.produto : null;
  const email = textoOpc(c.email, 200)?.toLowerCase() ?? null;
  const telefone = textoOpc(c.telefone, 40);
  const nome = textoOpc(c.nome, 160);
  const vence = typeof c.vence_em === "string" ? Date.parse(c.vence_em) : NaN;
  if (!ref || !ref.startsWith("central:")) erros.ref = 'Obrigatória e começando com "central:".';
  if (!titulo) erros.titulo = "Obrigatório.";
  if (produto && !PRODUTOS[produto]) erros.produto = "Use academia, combat, federacoes ou govescolar.";
  if (email && !EMAIL.test(email)) erros.email = "E-mail inválido.";
  if (!Number.isFinite(vence)) erros.vence_em = "Data inválida (ISO-8601).";
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  const [ja] = await consultar<{ id: number; lead_id: number | null; negocio_id: number | null }>(
    `SELECT id, lead_id, negocio_id FROM tarefas WHERE ref_externa = ?`,
    [ref],
  );
  if (ja) return { status: "ja_existia", tarefa_id: ja.id, lead_id: ja.lead_id, negocio_id: ja.negocio_id };

  // Liga ao lead por e-mail, telefone ou nome (nome só se for único).
  let lead = await acharLead(email, telefone);
  if (!lead && nome) {
    const porNome = await consultar<LinhaLead>(
      `SELECT id, nome, organizacao, email, telefone, observacoes, aceita_marketing, fonte, ref_externa FROM leads
        WHERE lower(trim(nome)) = lower(?) OR lower(trim(organizacao)) = lower(?) LIMIT 2`,
      [nome, nome],
    );
    if (porNome.length === 1) lead = porNome[0]!;
  }
  let negocioId: number | null = null;
  if (lead) {
    const idProduto = produto ? await produtoId(produto) : null;
    const [n] = await consultar<{ id: number }>(
      `SELECT id FROM negocios WHERE lead_id = ? AND (? IS NULL OR produto_id = ?) ORDER BY created_at DESC, id DESC LIMIT 1`,
      [lead.id, idProduto, idProduto],
    );
    negocioId = n?.id ?? null;
  }
  const [t] = await consultar<{ id: number }>(
    `INSERT INTO tarefas (negocio_id, lead_id, titulo, descricao, canal, data_hora, ref_externa)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [negocioId, lead?.id ?? null, titulo, descricao, email || lead?.email ? "email" : "whatsapp", new Date(vence).toISOString(), ref],
  );
  return { status: "criado", tarefa_id: t!.id, lead_id: lead?.id ?? null, negocio_id: negocioId };
}

/* ── Resumo ────────────────────────────────────────────────────── */

export async function resumo() {
  const k = await kpis("mes", null);
  const hoje = await tarefasHoje(null);
  const [novos] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM leads WHERE created_at >= ?`, [
    new Date(Date.now() - 7 * 86_400_000).toISOString(),
  ]);
  return {
    pipeline_aberto_centavos: k.pipelineAberto.valor,
    negocios_abertos: k.pipelineAberto.negocios,
    fechado_mes_centavos: k.fechadoPeriodo.valor,
    meta_mes_centavos: k.meta.valor,
    tarefas_hoje: hoje.filter((t) => !t.concluida).length,
    leads_novos_7d: novos?.n ?? 0,
    central_ultimo_ciclo: await ultimoCiclo(),
  };
}

/* ── Refs já recebidas ─────────────────────────────────────────── */

/** Todas as refs "central:" de leads e tarefas, para a Central não reenviar o que já entrou. */
export async function listarRefs(): Promise<string[]> {
  const linhas = await consultar<{ ref: string }>(
    `SELECT ref_externa AS ref FROM leads WHERE ref_externa LIKE 'central:%'
     UNION
     SELECT ref_externa AS ref FROM tarefas WHERE ref_externa LIKE 'central:%'
     ORDER BY ref`,
  );
  return linhas.map((l) => l.ref);
}

/* ── Selo de conexão: último ciclo da Central ──────────────────── */

const CHAVE_CICLO = "central_ultimo_ciclo";
const inteiro = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null);

export async function registrarCiclo(corpo: unknown) {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const erros: Record<string, string> = {};
  const em = typeof c.em === "string" ? Date.parse(c.em) : NaN;
  if (!Number.isFinite(em) || em > Date.now() + 5 * 60_000) erros.em = "Data inválida (ISO-8601, não no futuro).";
  if (typeof c.ok !== "boolean") erros.ok = "Use true ou false.";
  if (c.via !== "binding" && c.via !== "http") erros.via = 'Use "binding" ou "http".';
  for (const campo of ["enviados", "criados", "ja_no_crm", "erros"]) if (inteiro(c[campo]) == null) erros[campo] = "Número inteiro ≥ 0.";
  if (c.falha != null && typeof c.falha !== "string") erros.falha = "Texto ou null.";
  if (Object.keys(erros).length) throw new ErroValidacao(erros);

  const ciclo: CicloCentral = {
    em: new Date(em).toISOString(),
    ok: c.ok as boolean,
    via: c.via as "binding" | "http",
    enviados: c.enviados as number,
    criados: c.criados as number,
    ja_no_crm: c.ja_no_crm as number,
    erros: c.erros as number,
    falha: typeof c.falha === "string" ? c.falha.trim().slice(0, 300) || null : null,
    recebido_em: new Date().toISOString(),
  };
  await consultar(
    `INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
     ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    [CHAVE_CICLO, JSON.stringify(ciclo)],
  );
  return { ok: true };
}

export async function ultimoCiclo(): Promise<CicloCentral | null> {
  const [l] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = ?`, [CHAVE_CICLO]);
  if (!l) return null;
  try {
    return JSON.parse(l.valor) as CicloCentral;
  } catch {
    return null;
  }
}
