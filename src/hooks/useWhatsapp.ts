import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ErroApi } from "@/lib/api";
import type { ConversaWhatsapp, MensagemWhatsapp, ModeloWhatsapp, RascunhoAtendimento } from "@/lib/tipos";

/** Lista de conversas; atualiza a cada 60 s (cada consulta lê todas as mensagens; o plano grátis do D1 tem limite diário de leituras). */
export function useConversas() {
  return useQuery({
    queryKey: ["whatsapp", "conversas"],
    queryFn: () => api<ConversaWhatsapp[]>("whatsapp/conversas"),
    refetchInterval: 5 * 60_000,
  });
}

export function useNaoLidasWhatsapp() {
  return useQuery({
    queryKey: ["whatsapp", "nao-lidas"],
    queryFn: () => api<{ total: number }>("whatsapp/nao-lidas"),
    refetchInterval: 5 * 60_000,
  });
}

/** Mensagens de uma conversa aberta; atualiza a cada 10 s. */
export function useMensagens(telefone: string | null) {
  return useQuery({
    queryKey: ["whatsapp", "mensagens", telefone],
    queryFn: () => api<MensagemWhatsapp[]>(`whatsapp/conversas/${telefone}`),
    enabled: telefone != null,
    refetchInterval: 5 * 60_000,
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
    onSuccess: aoEnviar(qc, telefone),
  });
}

function gravarRascunhoNaLista(qc: ReturnType<typeof useQueryClient>, telefone: string, rascunho: RascunhoAtendimento | null) {
  qc.setQueryData<ConversaWhatsapp[]>(["whatsapp", "conversas"], (lista) => lista?.map((c) => (c.telefone === telefone ? { ...c, rascunho } : c)));
}

/** Grava o texto editado do rascunho do Grok Bot, sem enviar. */
export function useAtualizarRascunho(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (texto: string) =>
      api<RascunhoAtendimento & { telefone: string }>(`whatsapp/conversas/${telefone}/rascunho`, {
        method: "PATCH",
        body: JSON.stringify({ texto }),
      }),
    onSuccess: (salvo) => gravarRascunhoNaLista(qc, telefone, { texto: salvo.texto, atualizadoEm: salvo.atualizadoEm }),
  });
}

/** Apaga o rascunho. Nada é enviado. */
export function useDescartarRascunho(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: true }>(`whatsapp/conversas/${telefone}/rascunho`, { method: "DELETE" }),
    onSuccess: () => gravarRascunhoNaLista(qc, telefone, null),
  });
}

/** Aprova o rascunho e envia pelo mesmo caminho do CRM. */
export function useEnviarRascunho(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (texto: string) =>
      api<MensagemWhatsapp>(`whatsapp/conversas/${telefone}/rascunho/enviar`, {
        method: "POST",
        body: JSON.stringify({ texto }),
      }),
    onSuccess: (nova) => {
      gravarRascunhoNaLista(qc, telefone, null);
      aoEnviar(qc, telefone)(nova);
    },
  });
}

export interface NumeroMeta {
  id: string;
  telefone?: string;
  nome?: string;
  situacao?: string;
  verificacao?: string;
  qualidade?: string;
  statusNome?: string;
  nomeNovo?: string;
  statusNomeNovo?: string;
  emUso: boolean;
}

export interface ContaMeta {
  id: string;
  nome?: string;
  webhookLigado: boolean | null;
  numeros: NumeroMeta[];
  erro?: string;
}

export interface StatusIntegracao {
  configuracao: { token: boolean; chaveSecreta: boolean; tokenVerificacao: boolean; numero: boolean };
  numeroEmUso: string | null;
  token: { valido: boolean; expiraEm: string | null; erro?: string } | null;
  contas: ContaMeta[];
  pendencias: string[];
  avisos: { criadoEm: string; resultado: string; detalhe: string | null }[];
  mensagens: number;
  menuAtivo: boolean;
  iaAtiva: boolean;
  iaChave: boolean;
}

/** Diagnóstico da ligação com a Meta (só carrega quando o painel está aberto). */
export function useStatusWhatsapp(ativo: boolean) {
  return useQuery({
    queryKey: ["whatsapp", "status"],
    queryFn: () => api<StatusIntegracao>("whatsapp/status"),
    enabled: ativo,
    refetchInterval: ativo ? 30_000 : false,
  });
}

/** Ações do painel: escolher número, ligar webhook, registrar número. */
export function useAcaoWhatsapp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caminho, corpo }: { caminho: string; corpo?: unknown }) =>
      api<{ ok: true }>(caminho, { method: "POST", body: corpo === undefined ? undefined : JSON.stringify(corpo) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["whatsapp"] }),
  });
}

/** Coloca a mensagem enviada na conversa aberta e atualiza a lista. */
function aoEnviar(qc: ReturnType<typeof useQueryClient>, telefone: string) {
  return (nova: MensagemWhatsapp) => {
    qc.setQueryData<MensagemWhatsapp[]>(["whatsapp", "mensagens", telefone], (atuais) => [...(atuais ?? []), nova]);
    qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
    qc.invalidateQueries({ queryKey: ["pipeline"] });
  };
}

/** Áudio, foto, vídeo ou documento (multipart; por isso não usa o api() com JSON). */
export function useEnviarMidia(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ arquivo, legenda }: { arquivo: Blob; legenda?: string; nome?: string }) => {
      const form = new FormData();
      form.append("arquivo", arquivo, arquivo instanceof File ? arquivo.name : "audio.mp3");
      if (legenda) form.append("legenda", legenda);
      const resp = await fetch(`/api/whatsapp/conversas/${telefone}/midia`, { method: "POST", body: form, credentials: "same-origin" });
      const corpo = (await resp.json().catch(() => null)) as (MensagemWhatsapp & { erro?: string }) | null;
      if (!resp.ok || !corpo) throw new ErroApi(corpo?.erro ?? `Erro ${resp.status}`, resp.status);
      return corpo as MensagemWhatsapp;
    },
    onSuccess: aoEnviar(qc, telefone),
  });
}

export function useModelos(ativo: boolean) {
  return useQuery({
    queryKey: ["whatsapp", "modelos"],
    queryFn: () => api<ModeloWhatsapp[]>("whatsapp/modelos"),
    enabled: ativo,
    staleTime: 5 * 60_000,
  });
}

export function useEnviarModelo(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dados: { nome: string; idioma: string; variaveis: string[]; leadId?: number | null }) =>
      api<MensagemWhatsapp>(`whatsapp/conversas/${telefone}/modelo`, { method: "POST", body: JSON.stringify(dados) }),
    onSuccess: aoEnviar(qc, telefone),
  });
}

/** Contato compartilhado no WhatsApp vira lead (ou abre o lead que já tem esse telefone). */
export function useContatoParaLead(telefone: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { mensagemId: number; indice: number }) =>
      api<{ leadId: number; jaExistia: boolean; telefone: string | null }>(`whatsapp/conversas/${telefone}/contatos`, { method: "POST", body: JSON.stringify(v) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["pipeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

/**
 * Pergunta a cada 5 s qual é a última mensagem (1 leitura no banco) e só recarrega
 * lista, contador e conversa aberta quando chegou ou saiu algo. Montado uma vez, no menu.
 */
export function usePulsoWhatsapp() {
  const qc = useQueryClient();
  const ultimo = useRef<number | null>(null);
  const { data } = useQuery({
    queryKey: ["whatsapp", "pulso"],
    queryFn: () => api<{ id: number }>("whatsapp/pulso"),
    refetchInterval: 5_000,
  });
  useEffect(() => {
    if (data == null) return;
    if (ultimo.current != null && ultimo.current !== data.id) {
      void qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "nao-lidas"] });
      void qc.invalidateQueries({ queryKey: ["whatsapp", "mensagens"] });
    }
    ultimo.current = data.id;
  }, [data, qc]);
}
