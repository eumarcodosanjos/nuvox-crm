import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Campanha, CampanhaDetalhe, Etapa, FonteVariavel, RespostaRapida, Temperatura } from "@/lib/tipos";

/** Tudo que mostra lead/negócio precisa recarregar quando o lead é direcionado. */
function recarregarTudo(qc: ReturnType<typeof useQueryClient>) {
  for (const chave of [["leads"], ["pipeline"], ["dashboard"], ["whatsapp"], ["campanhas"], ["tarefas"], ["historico-lead"]]) qc.invalidateQueries({ queryKey: chave });
}

export function useDirecionar(leadId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dados: { produtoId?: number; etapa?: Etapa; temperatura?: Temperatura | null }) =>
      api<{ produtoId: number | null; etapa: Etapa | null; temperatura: Temperatura | null }>(`leads/${leadId}/direcionar`, {
        method: "PATCH",
        body: JSON.stringify(dados),
      }),
    onSuccess: () => recarregarTudo(qc),
  });
}

export function useTarefasDoLead(leadId: number | null) {
  return useQuery({
    queryKey: ["leads", leadId, "tarefas"],
    queryFn: () => api<{ id: number; titulo: string; dataHora: string; canal: string }[]>(`leads/${leadId}/tarefas`),
    enabled: leadId != null,
  });
}

export function useCriarTarefa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dados: { leadId: number; titulo: string; dataHora: string; canal?: string }) =>
      api<{ id: number }>("tarefas", { method: "POST", body: JSON.stringify(dados) }),
    onSuccess: () => recarregarTudo(qc),
  });
}

export function useRespostas(ativo = true) {
  return useQuery({ queryKey: ["respostas"], queryFn: () => api<RespostaRapida[]>("respostas"), enabled: ativo });
}

export function useSalvarResposta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...dados }: { id?: number; titulo: string; texto: string; produtoId: number | null }) =>
      api(id ? `respostas/${id}` : "respostas", { method: id ? "PATCH" : "POST", body: JSON.stringify(dados) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["respostas"] }),
  });
}

export function useExcluirResposta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`respostas/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["respostas"] }),
  });
}

export function useExcluirLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`leads/${id}`, { method: "DELETE" }),
    onSuccess: () => recarregarTudo(qc),
  });
}

export type GrupoDuplicado = {
  motivo: "telefone" | "nome";
  leads: { id: number; nome: string; organizacao: string | null; telefone: string | null; email: string | null; criadoEm: string; produto: string | null; etapa: string | null }[];
};

export function useDuplicados(ativo: boolean) {
  return useQuery({ queryKey: ["leads", "duplicados"], queryFn: () => api<GrupoDuplicado[]>("leads/duplicados"), enabled: ativo });
}

export function useJuntarLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ manterId, removerId }: { manterId: number; removerId: number }) =>
      api(`leads/${manterId}/juntar`, { method: "POST", body: JSON.stringify({ removerId }) }),
    onSuccess: () => recarregarTudo(qc),
  });
}

export function useCampanhas() {
  return useQuery({ queryKey: ["campanhas"], queryFn: () => api<Campanha[]>("campanhas"), refetchInterval: 30_000 });
}

export function useCampanha(id: number | null) {
  return useQuery({
    queryKey: ["campanhas", id],
    queryFn: () => api<CampanhaDetalhe>(`campanhas/${id}`),
    enabled: id != null,
    refetchInterval: 20_000,
  });
}

export function useCriarCampanha() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dados: {
      nome: string;
      modelo: { nome: string; idioma: string };
      variaveis: FonteVariavel[];
      leadIds: number[];
      origemId?: number | null;
    }) => api<{ id: number; destinatarios: number; semTelefone: number }>("campanhas", { method: "POST", body: JSON.stringify(dados) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["campanhas"] }),
  });
}

/** Envia em lotes até acabar, informando o progresso. */
export async function enviarCampanha(id: number, aoProgredir: (enviados: number, falhas: number, restantes: number) => void) {
  let enviados = 0;
  let falhas = 0;
  for (let rodada = 0; rodada < 50; rodada++) {
    const r = await api<{ enviados: number; falhas: number; restantes: number }>(`campanhas/${id}/enviar`, { method: "POST" });
    enviados += r.enviados;
    falhas += r.falhas;
    aoProgredir(enviados, falhas, r.restantes);
    if (!r.restantes) break;
  }
}

export function useReenviarFalhas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`campanhas/${id}/reenviar-falhas`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["campanhas"] }),
  });
}
