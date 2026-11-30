import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ConversaWhatsapp, MensagemWhatsapp } from "@/lib/tipos";

/** Lista de conversas; atualiza sozinha a cada 15 s (a Meta avisa o servidor, a tela pergunta). */
export function useConversas() {
  return useQuery({
    queryKey: ["whatsapp", "conversas"],
    queryFn: () => api<ConversaWhatsapp[]>("whatsapp/conversas"),
    refetchInterval: 15_000,
  });
}

export function useNaoLidasWhatsapp() {
  return useQuery({
    queryKey: ["whatsapp", "nao-lidas"],
    queryFn: () => api<{ total: number }>("whatsapp/nao-lidas"),
    refetchInterval: 15_000,
  });
}

/** Mensagens de uma conversa aberta; atualiza a cada 5 s. */
export function useMensagens(telefone: string | null) {
  return useQuery({
    queryKey: ["whatsapp", "mensagens", telefone],
    queryFn: () => api<MensagemWhatsapp[]>(`whatsapp/conversas/${telefone}`),
    enabled: telefone != null,
    refetchInterval: 5_000,
  });
}

export function useMarcarLidas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (telefone: string) => api<{ ok: true }>(`whatsapp/conversas/${telefone}/lidas`, { method: "POST" }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
        qc.invalidateQueries({ queryKey: ["whatsapp", "nao-lidas"] }),
      ]),
  });
}

export function useEnviarMensagem(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (texto: string) =>
      api<MensagemWhatsapp>(`whatsapp/conversas/${telefone}/mensagens`, {
        method: "POST",
        body: JSON.stringify({ texto }),
      }),
    onSuccess: (nova) => {
      qc.setQueryData<MensagemWhatsapp[]>(["whatsapp", "mensagens", telefone], (atuais) => [...(atuais ?? []), nova]);
      qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    },
  });
}

export interface StatusIntegracao {
  configuracao: { token: boolean; chaveSecreta: boolean; tokenVerificacao: boolean; numero: boolean };
  numero: { ok: boolean; telefone?: string; nome?: string; situacao?: string; qualidade?: string; erro?: string } | null;
  avisos: { criadoEm: string; resultado: string; detalhe: string | null }[];
  mensagens: number;
}

/** Diagnóstico da ligação com a Meta (só carrega quando o painel está aberto). */
export function useStatusWhatsapp(ativo: boolean) {
  return useQuery({
    queryKey: ["whatsapp", "status"],
    queryFn: () => api<StatusIntegracao>("whatsapp/status"),
    enabled: ativo,
    refetchInterval: ativo ? 20_000 : false,
  });
}
