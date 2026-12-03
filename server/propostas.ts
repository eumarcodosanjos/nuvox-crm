/**
 * Propostas: a apresentação em PDF (feita fora do CRM) fica no R2 e presa a um negócio do lead.
 * Dá para enviar por e-mail com o PDF anexo e marcar a resposta (aberta, aceita, recusada).
 * Sem link público de propósito: nada aqui abre uma rota fora do login.
 */
import { bindingR2, type R2Like } from "./config.js";
import { consultar } from "./db.js";
import { enviarComPdf, ErroEmail } from "./email.js";
import { ErroFluxo } from "./fluxo.js";
import { STATUS_PROPOSTA } from "../db/schema.js";

const MAX_PDF = 10 * 1024 * 1024; // 10 MB: com o e-mail em base64, cabe folgado nos 40 MB do SES
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
type Status = (typeof STATUS_PROPOSTA)[number];

const hoje = () => new Date().toISOString().slice(0, 10);
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const inteiro = (v: unknown, min: number, max: number, padrao: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : padrao;
};

function bucket(): R2Like {
  const b = bindingR2();
  if (!b) throw new ErroFluxo("O armazenamento de arquivos (R2) não está ligado neste ambiente.", 503);
  return b;
}

type Linha = {
  id: number;
  negocio_id: number;
  lead_id: number;
  enviada_em: string;
  validade_dias: number;
  vence_em: string;
  status: Status;
  titulo: string | null;
  arquivo_nome: string | null;
  arquivo_tamanho: number | null;
  email_para: string | null;
  email_enviado_em: string | null;
  created_at: string | null;
  cliente: string;
  organizacao: string | null;
  lead_email: string | null;
  produto: string;
  produto_cor: string;
  etapa: string;
  valor_implantacao: number;
  valor_mensal: number;
  valor_avulso: number;
};

const SELECT = `
  SELECT p.id, p.negocio_id, n.lead_id, p.enviada_em, p.validade_dias, p.vence_em, p.status, p.titulo, p.arquivo_nome, p.arquivo_tamanho,
         p.email_para, p.email_enviado_em, p.created_at,
         l.nome AS cliente, l.organizacao, l.email AS lead_email, pr.nome AS produto, pr.cor AS produto_cor, n.etapa,
         n.valor_implantacao, n.valor_mensal, n.valor_avulso
    FROM propostas p
    JOIN negocios n ON n.id = p.negocio_id
    JOIN leads l ON l.id = n.lead_id
    JOIN produtos pr ON pr.id = n.produto_id`;

const paraApi = (l: Linha) => ({
  id: l.id,
  negocioId: l.negocio_id,
  leadId: l.lead_id,
  titulo: l.titulo || `Proposta ${l.produto}`,
  status: l.status,
  enviadaEm: l.enviada_em,
  validadeDias: l.validade_dias,
  venceEm: l.vence_em,
  cliente: l.organizacao || l.cliente,
  contato: l.cliente,
  contatoEmail: l.lead_email,
  produto: l.produto,
  produtoCor: l.produto_cor,
  etapa: l.etapa,
  valorImplantacao: l.valor_implantacao,
  valorMensal: l.valor_mensal,
  valorAvulso: l.valor_avulso,
  arquivo: l.arquivo_nome ? { nome: l.arquivo_nome, tamanho: l.arquivo_tamanho ?? 0 } : null,
  emailPara: l.email_para,
  emailEnviadoEm: l.email_enviado_em,
  criadaEm: l.created_at,
});

export async function listar() {
  // Vencidas: aberta que passou da validade aparece como vencida (sem gravar).
  const linhas = await consultar<Linha>(`${SELECT} ORDER BY p.id DESC LIMIT 500`);
  const h = hoje();
  return linhas.map((l) => paraApi({ ...l, status: l.status === "aberta" && l.vence_em < h ? "vencida" : l.status }));
}

async function ler(id: number): Promise<Linha> {
  const [l] = await consultar<Linha>(`${SELECT} WHERE p.id = ?`, [id]);
  if (!l) throw new ErroFluxo("Proposta não encontrada.", 404);
  return l;
}

/** Cria a proposta de um negócio do lead (o PDF vem depois, em `anexarArquivo`). */
export async function criar(corpo: unknown) {
  const c = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  const negocioId = inteiro(c.negocioId, 0, 2_000_000_000, 0);
  const [n] = await consultar<{ id: number; produto: string }>(
    `SELECT n.id, pr.nome AS produto FROM negocios n JOIN produtos pr ON pr.id = n.produto_id WHERE n.id = ?`,
    [negocioId],
  );
  if (!n) throw new ErroFluxo("Escolha o cliente e o negócio da proposta.", 422);
  const titulo = texto(c.titulo, 120) || `Proposta ${n.produto}`;
  const [nova] = await consultar<{ id: number }>(
    `INSERT INTO propostas (negocio_id, enviada_em, validade_dias, titulo, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id`,
    [negocioId, hoje(), inteiro(c.validadeDias, 1, 365, 30), titulo, new Date().toISOString()],
  );
  return paraApi(await ler(nova!.id));
}

export async function anexarArquivo(id: number, req: Request) {
  const atual = await ler(id);
  const r2 = bucket();
  const bytes = await req.arrayBuffer();
  if (!bytes.byteLength) throw new ErroFluxo("O arquivo veio vazio.", 422);
  if (bytes.byteLength > MAX_PDF) throw new ErroFluxo("O PDF passa de 10 MB. Reduza o tamanho (exportar com imagens menores) e tente de novo.", 413);
  if (new TextDecoder().decode(new Uint8Array(bytes).subarray(0, 5)) !== "%PDF-") throw new ErroFluxo("Envie um arquivo PDF.", 422);
  let nome = "proposta.pdf";
  try {
    nome = decodeURIComponent(req.headers.get("x-nome-arquivo") ?? "") || nome;
  } catch {
    /* nome inválido: fica o padrão */
  }
  nome = nome.replace(/[\\/]/g, "_").slice(0, 120);
  const chave = `propostas/${id}/${Date.now()}.pdf`;
  await r2.put(chave, bytes, { httpMetadata: { contentType: "application/pdf" } });
  const [antiga] = await consultar<{ arquivo_chave: string | null }>(`SELECT arquivo_chave FROM propostas WHERE id = ?`, [id]);
  await consultar(`UPDATE propostas SET arquivo_chave = ?, arquivo_nome = ?, arquivo_tamanho = ? WHERE id = ?`, [chave, nome, bytes.byteLength, id]);
  if (antiga?.arquivo_chave) await r2.delete(antiga.arquivo_chave).catch(() => undefined);
  void atual;
  return paraApi(await ler(id));
}

export async function baixarArquivo(id: number): Promise<Response> {
  const [p] = await consultar<{ arquivo_chave: string | null; arquivo_nome: string | null }>(`SELECT arquivo_chave, arquivo_nome FROM propostas WHERE id = ?`, [id]);
  if (!p?.arquivo_chave) throw new ErroFluxo("Esta proposta ainda não tem PDF.", 404);
  const obj = await bucket().get(p.arquivo_chave);
  if (!obj) throw new ErroFluxo("O PDF não está mais no armazenamento.", 404);
  const nome = (p.arquivo_nome ?? "proposta.pdf").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\- ]+/g, "_");
  return new Response(await obj.arrayBuffer(), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nome}"`, "Cache-Control": "private, no-store" },
  });
}

export async function enviar(id: number, corpo: unknown) {
  const c = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  const p = await ler(id);
  const [arq] = await consultar<{ arquivo_chave: string | null; arquivo_nome: string | null }>(`SELECT arquivo_chave, arquivo_nome FROM propostas WHERE id = ?`, [id]);
  if (!arq?.arquivo_chave) throw new ErroFluxo("Suba o PDF da proposta antes de enviar.", 422);
  const para = texto(c.para, 200).toLowerCase();
  if (!EMAIL.test(para)) throw new ErroFluxo("Informe um e-mail válido do cliente.", 422);
  const assunto = texto(c.assunto, 200) || `${p.titulo || "Proposta"} · Nuvox`;
  const msg = texto(c.mensagem, 4000);
  if (!msg) throw new ErroFluxo("Escreva a mensagem do e-mail.", 422);
  const obj = await bucket().get(arq.arquivo_chave);
  if (!obj) throw new ErroFluxo("O PDF não está mais no armazenamento.", 404);
  try {
    await enviarComPdf({ para, assunto, texto: msg, arquivoNome: arq.arquivo_nome ?? "proposta.pdf", pdf: new Uint8Array(await obj.arrayBuffer()) });
  } catch (e) {
    if (e instanceof ErroEmail) throw new ErroFluxo(e.message, e.status ?? 502);
    throw e;
  }
  // A validade conta do envio.
  await consultar(`UPDATE propostas SET email_para = ?, email_enviado_em = ?, enviada_em = ?, status = CASE WHEN status = 'vencida' THEN 'aberta' ELSE status END WHERE id = ?`, [para, new Date().toISOString(), hoje(), id]);
  return paraApi(await ler(id));
}

export async function mudarStatus(id: number, corpo: unknown) {
  const status = texto((corpo as { status?: unknown } | null)?.status, 20) as Status;
  if (!STATUS_PROPOSTA.includes(status) || status === "vencida") throw new ErroFluxo("Status inválido.", 422);
  await ler(id);
  await consultar(`UPDATE propostas SET status = ? WHERE id = ?`, [status, id]);
  return paraApi(await ler(id));
}

export async function excluir(id: number) {
  const [p] = await consultar<{ arquivo_chave: string | null }>(`SELECT arquivo_chave FROM propostas WHERE id = ?`, [id]);
  if (!p) throw new ErroFluxo("Proposta não encontrada.", 404);
  await consultar(`DELETE FROM propostas WHERE id = ?`, [id]);
  if (p.arquivo_chave) await bindingR2()?.delete(p.arquivo_chave).catch(() => undefined);
  return { ok: true };
}
