import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErroApi } from "@/lib/api";

export type StatusProposta = "aberta" | "aceita" | "recusada" | "vencida";

export interface Proposta {
  id: number;
  negocioId: number;
  leadId: number;
  titulo: string;
  status: StatusProposta;
  enviadaEm: string;
  validadeDias: number;
  venceEm: string;
  cliente: string;
  contato: string;
  contatoEmail: string | null;
  produto: string;
  produtoCor: string;
  etapa: string;
  valorImplantacao: number;
  valorMensal: number;
  valorAvulso: number;
  arquivo: { nome: string; tamanho: number } | null;
  emailPara: string | null;
  emailEnviadoEm: string | null;
  criadaEm: string | null;
}

export function usePropostas() {
  return useQuery({ queryKey: ["propostas"], queryFn: () => api<Proposta[]>("propostas") });
}

/** Propostas mexem no Dashboard ("propostas vencendo") e no negócio: atualiza tudo junto. */
function useAtualizar() {
  const qc = useQueryClient();
  return () => {
    for (const chave of [["propostas"], ["dashboard"], ["pipeline"], ["leads"]]) qc.invalidateQueries({ queryKey: chave });
  };
}

/** Cria a proposta e, em seguida, envia o PDF (corpo cru, não JSON). */
export function useCriarProposta() {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: async (v: { negocioId: number; titulo: string; validadeDias: number; arquivo: File }) => {
      const criada = await api<Proposta>("propostas", { method: "POST", body: JSON.stringify({ negocioId: v.negocioId, titulo: v.titulo, validadeDias: v.validadeDias }) });
      try {
        return await enviarPdf(criada.id, v.arquivo);
      } catch (e) {
        // Sem PDF a proposta não serve: desfaz para não deixar linha vazia.
        await api(`propostas/${criada.id}`, { method: "DELETE" }).catch(() => undefined);
        throw e;
      }
    },
    onSuccess: atualizar,
  });
}

async function enviarPdf(id: number, arquivo: File): Promise<Proposta> {
  let resp: Response;
  try {
    resp = await fetch(`/api/propostas/${id}/arquivo`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/pdf", "X-Nome-Arquivo": encodeURIComponent(arquivo.name) },
      body: arquivo,
    });
  } catch {
    throw new ErroApi("Sem conexão com o servidor.", 0);
  }
  const corpo = (await resp.json().catch(() => null)) as (Proposta & { erro?: string }) | null;
  if (!resp.ok) throw new ErroApi(corpo?.erro ?? `Erro ${resp.status}`, resp.status);
  return corpo as Proposta;
}

export function useTrocarPdf() {
  const atualizar = useAtualizar();
  return useMutation({ mutationFn: (v: { id: number; arquivo: File }) => enviarPdf(v.id, v.arquivo), onSuccess: atualizar });
}

export function useEnviarProposta() {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (v: { id: number; para: string; assunto: string; mensagem: string }) =>
      api<Proposta>(`propostas/${v.id}/enviar`, { method: "POST", body: JSON.stringify(v) }),
    onSuccess: atualizar,
  });
}

export function useStatusProposta() {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (v: { id: number; status: StatusProposta }) => api<Proposta>(`propostas/${v.id}/status`, { method: "POST", body: JSON.stringify({ status: v.status }) }),
    onSuccess: atualizar,
  });
}

export function useExcluirProposta() {
  const atualizar = useAtualizar();
  return useMutation({ mutationFn: (id: number) => api(`propostas/${id}`, { method: "DELETE" }), onSuccess: atualizar });
}
