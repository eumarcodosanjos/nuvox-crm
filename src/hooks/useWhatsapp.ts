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
