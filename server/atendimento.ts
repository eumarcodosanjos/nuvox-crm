/**
 * API do Grok Bot Atendimento (/api/atendimento/*).
 * O Worker só deixa entrar o Service Token configurado em ATENDIMENTO_AUD e ATENDIMENTO_TOKEN_ID.
 *
 * O bot lê a fila, o histórico e grava rascunho. Enviar de verdade só com a chave
 * `atendimento_envio` = ligado em `configuracoes` (padrão: desligado). O Marco aprova
 * o rascunho na tela de Conversas mesmo com o envio direto desligado.
 *
 * Não liga o atendente interno (`ia_whatsapp`).
 */
import type { MensagemWhatsapp } from "../src/lib/tipos.js";
import { consultar } from "./db.js";
import { PREFIXO_PAUSA_IA, lerPausa } from "./atendenteIa.js";
import { enviarTexto, mensagensDaConversa, situacaoJanela, telefoneDoCrm } from "./whatsapp.js";

export const CHAVE_ENVIO_ATENDIMENTO = "atendimento_envio";
const LIMITE_TEXTO = 4096;

export class ErroAtendimento extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export async function envioDiretoLigado(): Promise<boolean> {
  const [linha] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = ?`, [CHAVE_ENVIO_ATENDIMENTO]);
  return linha?.valor === "ligado";
}

export interface RascunhoSalvo {
  telefone: string;
  texto: string;
  atualizadoEm: string;
}

export interface ConversaPendente {
  telefone: string;
  telefoneFormatado: string;
  leadId: number | null;
  leadNome: string | null;
  organizacao: string | null;
  produtoId: number | null;
  produto: string | null;
  ultimaMensagemId: number;
  ultimaEm: string;
  ultimoTexto: string | null;
  ultimoTipo: string;
  janelaAberta: boolean;
  janelaAteEm: string | null;
  iaPausada: boolean;
  iaPausaAte: string | null;
  iaPausaMotivo: string | null;
  rascunho: { texto: string; atualizadoEm: string } | null;
}

const TELEFONE = /^\d{8,15}$/;

function exigirTelefone(telefone: string) {
  if (!TELEFONE.test(telefone)) throw new ErroAtendimento("Telefone inválido.", 400);
}

function textoObrigatorio(corpo: unknown): string {
  if (corpo == null || typeof corpo !== "object") throw new ErroAtendimento("Envie { texto }.", 400);
  const bruto = (corpo as { texto?: unknown }).texto;
  if (typeof bruto !== "string") throw new ErroAtendimento("Envie { texto }.", 400);
  return limitarTexto(bruto);
}

/** Texto informado, ou null quando o corpo não traz `texto` (aí vale o rascunho guardado). */
function textoOpcional(corpo: unknown): string | null {
  if (corpo == null) return null;
  if (typeof corpo !== "object") throw new ErroAtendimento("Envie { texto }.", 400);
  const bruto = (corpo as { texto?: unknown }).texto;
  if (bruto == null) return null;
  if (typeof bruto !== "string") throw new ErroAtendimento("Envie { texto }.", 400);
  return limitarTexto(bruto);
}

function limitarTexto(bruto: string): string {
  const texto = bruto.trim();
  if (!texto) throw new ErroAtendimento("Escreva a mensagem.", 400);
  if (texto.length > LIMITE_TEXTO) throw new ErroAtendimento("Mensagem longa demais (máximo de 4.096 caracteres).", 400);
  return texto;
}

async function exigirConversa(telefone: string) {
  const [existe] = await consultar(`SELECT 1 FROM mensagens_whatsapp WHERE telefone = ? LIMIT 1`, [telefone]);
  if (!existe) throw new ErroAtendimento("Conversa não encontrada.", 404);
}

const rascunhoDe = (texto: string | null, em: string | null) => (texto != null && em != null ? { texto, atualizadoEm: em } : null);

type LinhaFila = {
  telefone: string;
  ultima_entrada: string | null;
  ultima_id: number;
  ultimo_texto: string | null;
  ultimo_tipo: string;
  ultima_em: string;
  lead_id: number | null;
  lead_nome: string | null;
  organizacao: string | null;
  produto_id: number | null;
  produto: string | null;
  rascunho_texto: string | null;
  rascunho_em: string | null;
  pausa: string | null;
};

/** Fila: a última mensagem é do cliente e a conversa ainda não foi marcada como tratada. A mais antiga primeiro. */
export async function listarPendentes(): Promise<{ envioDireto: boolean; conversas: ConversaPendente[] }> {
  const envioDireto = await envioDiretoLigado();
  const linhas = await consultar<LinhaFila>(
    `SELECT t.telefone, t.ultima_entrada,
            u.id AS ultima_id, u.texto AS ultimo_texto, u.tipo AS ultimo_tipo, u.criado_em AS ultima_em,
            l.id AS lead_id, l.nome AS lead_nome, l.organizacao,
            pr.id AS produto_id, pr.nome AS produto,
            ra.texto AS rascunho_texto, ra.atualizado_em AS rascunho_em,
            ip.valor AS pausa
       FROM (SELECT telefone,
                    max(CASE WHEN direcao = 'entrada' THEN criado_em END) AS ultima_entrada,
                    max(lead_id) AS lead_id
               FROM mensagens_whatsapp
              GROUP BY telefone) t
       JOIN mensagens_whatsapp u ON u.id = (
            SELECT id FROM mensagens_whatsapp WHERE telefone = t.telefone ORDER BY criado_em DESC, id DESC LIMIT 1)
       LEFT JOIN atendimento_tratado tr ON tr.telefone = t.telefone
       LEFT JOIN leads l ON l.id = t.lead_id
       LEFT JOIN negocios n ON n.id = (
            SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
       LEFT JOIN rascunhos_atendimento ra ON ra.telefone = t.telefone
       LEFT JOIN configuracoes ip ON ip.chave = ? || t.telefone
      WHERE u.direcao = 'entrada'
        AND (tr.mensagem_id IS NULL OR tr.mensagem_id < u.id)
      ORDER BY u.criado_em ASC, u.id ASC
      LIMIT 200`,
    [PREFIXO_PAUSA_IA],
  );
  return {
    envioDireto,
    conversas: linhas.map((c) => {
      const janela = situacaoJanela(c.ultima_entrada);
      const pausa = lerPausa(c.pausa);
      return {
        telefone: c.telefone,
        telefoneFormatado: telefoneDoCrm(c.telefone),
        leadId: c.lead_id,
        leadNome: c.lead_nome,
        organizacao: c.organizacao,
        produtoId: c.produto_id,
        produto: c.produto,
        ultimaMensagemId: c.ultima_id,
        ultimaEm: c.ultima_em,
        ultimoTexto: c.ultimo_texto,
        ultimoTipo: c.ultimo_tipo,
        janelaAberta: janela.aberta,
        janelaAteEm: janela.ateEm,
        iaPausada: pausa.pausada,
        iaPausaAte: pausa.ate,
        iaPausaMotivo: pausa.motivo,
        rascunho: rascunhoDe(c.rascunho_texto, c.rascunho_em),
      };
    }),
  };
}

export async function historico(telefone: string) {
  exigirTelefone(telefone);
  const [cabeca] = await consultar<{
    ultima_id: number;
    ultima_entrada: string | null;
    lead_id: number | null;
    lead_nome: string | null;
    organizacao: string | null;
    produto_id: number | null;
    produto: string | null;
    tratado_id: number | null;
    rascunho_texto: string | null;
    rascunho_em: string | null;
    pausa: string | null;
    envio: string | null;
  }>(
    `SELECT u.id AS ultima_id,
            (SELECT max(criado_em) FROM mensagens_whatsapp WHERE telefone = ? AND direcao = 'entrada') AS ultima_entrada,
            l.id AS lead_id, l.nome AS lead_nome, l.organizacao,
            pr.id AS produto_id, pr.nome AS produto,
            tr.mensagem_id AS tratado_id,
            ra.texto AS rascunho_texto, ra.atualizado_em AS rascunho_em,
            ip.valor AS pausa,
            envio.valor AS envio
       FROM mensagens_whatsapp u
       LEFT JOIN leads l ON l.id = (
            SELECT lead_id FROM mensagens_whatsapp
             WHERE telefone = ? AND lead_id IS NOT NULL
             ORDER BY id DESC LIMIT 1)
       LEFT JOIN negocios n ON n.id = (
            SELECT id FROM negocios WHERE lead_id = l.id ORDER BY created_at DESC, id DESC LIMIT 1)
       LEFT JOIN produtos pr ON pr.id = n.produto_id
       LEFT JOIN atendimento_tratado tr ON tr.telefone = u.telefone
       LEFT JOIN rascunhos_atendimento ra ON ra.telefone = u.telefone
       LEFT JOIN configuracoes ip ON ip.chave = ?
       LEFT JOIN configuracoes envio ON envio.chave = ?
      WHERE u.telefone = ?
      ORDER BY u.criado_em DESC, u.id DESC
      LIMIT 1`,
    [telefone, telefone, `${PREFIXO_PAUSA_IA}${telefone}`, CHAVE_ENVIO_ATENDIMENTO, telefone],
  );
  if (!cabeca) throw new ErroAtendimento("Conversa não encontrada.", 404);
  const janela = situacaoJanela(cabeca.ultima_entrada);
  const pausa = lerPausa(cabeca.pausa);
  const mensagens = await mensagensDaConversa(telefone);
  return {
    telefone,
    telefoneFormatado: telefoneDoCrm(telefone),
    envioDireto: cabeca.envio === "ligado",
    lead: cabeca.lead_id
      ? { id: cabeca.lead_id, nome: cabeca.lead_nome, organizacao: cabeca.organizacao, produtoId: cabeca.produto_id, produto: cabeca.produto }
      : null,
    janelaAberta: janela.aberta,
    janelaAteEm: janela.ateEm,
    iaPausada: pausa.pausada,
    iaPausaAte: pausa.ate,
    iaPausaMotivo: pausa.motivo,
    tratada: cabeca.tratado_id != null && cabeca.tratado_id >= cabeca.ultima_id,
    rascunho: rascunhoDe(cabeca.rascunho_texto, cabeca.rascunho_em),
    mensagens,
  };
}

export async function salvarRascunho(telefone: string, corpo: unknown): Promise<RascunhoSalvo> {
  exigirTelefone(telefone);
  const texto = textoObrigatorio(corpo);
  await exigirConversa(telefone);
  const [salvo] = await consultar<{ telefone: string; texto: string; atualizado_em: string }>(
    `INSERT INTO rascunhos_atendimento (telefone, texto, atualizado_em)
     VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (telefone) DO UPDATE SET texto = excluded.texto, atualizado_em = excluded.atualizado_em
     RETURNING telefone, texto, atualizado_em`,
    [telefone, texto],
  );
  if (!salvo) throw new ErroAtendimento("Não consegui gravar o rascunho.", 500);
  return { telefone: salvo.telefone, texto: salvo.texto, atualizadoEm: salvo.atualizado_em };
}

export async function descartarRascunho(telefone: string): Promise<{ ok: true }> {
  exigirTelefone(telefone);
  const apagado = await consultar<{ telefone: string }>(`DELETE FROM rascunhos_atendimento WHERE telefone = ? RETURNING telefone`, [telefone]);
  if (!apagado.length) throw new ErroAtendimento("Não há rascunho nesta conversa.", 404);
  return { ok: true };
}

/** Marca a conversa como tratada até a última mensagem. Uma mensagem nova do cliente volta para a fila. */
export async function marcarTratada(telefone: string): Promise<{ telefone: string; mensagemId: number; tratadoEm: string }> {
  exigirTelefone(telefone);
  const [ultima] = await consultar<{ id: number }>(
    `SELECT id FROM mensagens_whatsapp WHERE telefone = ? ORDER BY criado_em DESC, id DESC LIMIT 1`,
    [telefone],
  );
  if (!ultima) throw new ErroAtendimento("Conversa não encontrada.", 404);
  const [salvo] = await consultar<{ tratado_em: string }>(
    `INSERT INTO atendimento_tratado (telefone, mensagem_id, tratado_em)
     VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT (telefone) DO UPDATE SET mensagem_id = excluded.mensagem_id, tratado_em = excluded.tratado_em
     RETURNING tratado_em`,
    [telefone, ultima.id],
  );
  return { telefone, mensagemId: ultima.id, tratadoEm: salvo!.tratado_em };
}

async function enviarComoAgente(telefone: string, texto: string): Promise<MensagemWhatsapp> {
  const mensagem = await enviarTexto(telefone, { texto }, { origem: "agente" });
  await consultar(`DELETE FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
  return mensagem;
}

/** Envio do bot. Recusa enquanto `atendimento_envio` não estiver ligado. */
export async function enviarPeloAgente(telefone: string, corpo: unknown): Promise<MensagemWhatsapp> {
  exigirTelefone(telefone);
  if (!(await envioDiretoLigado())) {
    throw new ErroAtendimento("O envio direto do atendimento está desligado. Grave um rascunho para o Marco aprovar no CRM.", 403);
  }
  return enviarComoAgente(telefone, textoObrigatorio(corpo));
}

/**
 * O Marco aprova o rascunho na tela de Conversas. Não depende da chave de envio direto:
 * passa pelo mesmo envio do CRM (janela de 24 h, gravação e status) e marca a origem como agente.
 */
export async function enviarRascunho(telefone: string, corpo: unknown): Promise<MensagemWhatsapp> {
  exigirTelefone(telefone);
  const informado = textoOpcional(corpo);
  let texto = informado;
  if (!texto) {
    const [rascunho] = await consultar<{ texto: string }>(`SELECT texto FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
    texto = rascunho?.texto ?? null;
  }
  if (!texto) throw new ErroAtendimento("Não há rascunho para enviar.", 404);
  return enviarComoAgente(telefone, texto);
}

/** Rotas /api/atendimento/*. O Worker já conferiu o Service Token. */
export async function tratarAtendimento(req: Request, rota: string): Promise<Response> {
  const sub = rota.slice("atendimento/".length);
  if (sub === "conversas") {
    if (req.method === "GET") return json(await listarPendentes());
    throw new ErroAtendimento("Método não aceito nesta rota.", 405);
  }
  const uma = /^conversas\/(\d{8,15})$/.exec(sub);
  if (uma) {
    if (req.method === "GET") return json(await historico(uma[1]!));
    throw new ErroAtendimento("Método não aceito nesta rota.", 405);
  }
  const acao = /^conversas\/(\d{8,15})\/(rascunho|tratada|mensagens)$/.exec(sub);
  if (acao) {
    const telefone = acao[1]!;
    if (acao[2] === "rascunho" && req.method === "PUT") return json(await salvarRascunho(telefone, await req.json().catch(() => null)));
    if (acao[2] === "tratada" && req.method === "POST") return json(await marcarTratada(telefone));
    if (acao[2] === "mensagens" && req.method === "POST") return json(await enviarPeloAgente(telefone, await req.json().catch(() => null)), 201);
    throw new ErroAtendimento("Método não aceito nesta rota.", 405);
  }
  throw new ErroAtendimento("Rota não encontrada.", 404);
}
