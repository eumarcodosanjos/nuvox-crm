import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ChaveModelo, DadosContrato } from "@/lib/contratos/modelos";

export type StatusContrato = "rascunho" | "aguardando" | "assinado" | "encerrado" | "cancelado";

export interface ContratoResumo {
  id: number;
  leadId: number;
  negocioId: number | null;
  produtoId: number;
  /** Todos os sistemas do contrato (o primeiro é o principal). */
  produtos: { id: number; nome: string; cor: string }[];
  modelo: ChaveModelo;
  status: StatusContrato;
  valorImplantacao: number;
  valorMensal: number;
  inicio: string | null;
  fimMinimo: string | null;
  enviadoEm: string | null;
  assinadoEm: string | null;
  criadoEm: string;
  atualizadoEm: string;
  cliente: string;
  contato: string;
  produto: string;
  produtoCor: string;
  arquivo: { nome: string; tamanho: number } | null;
}

export interface ContratoDetalhe extends ContratoResumo {
  dados: DadosContrato;
}

export interface EfeitosAssinatura {
  negocioFechado: boolean;
  licencaCriada: boolean;
  avisoAgendado: boolean;
  sistemas: number;
}

export function useContratos() {
  return useQuery({ queryKey: ["contratos"], queryFn: () => api<ContratoResumo[]>("contratos") });
}

export function useContrato(id: number | null) {
  return useQuery({ queryKey: ["contratos", id], queryFn: () => api<ContratoDetalhe>(`contratos/${id}`), enabled: id != null });
}

/** Contrato mexe em negócio, licença (Dashboard) e tarefas: atualiza tudo isso junto. */
function useAtualizar() {
  const qc = useQueryClient();
  return () => {
    for (const chave of [["contratos"], ["leads"], ["pipeline"], ["dashboard"], ["tarefas"]]) qc.invalidateQueries({ queryKey: chave });
  };
}

export function useCriarContrato() {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (corpo: { leadId: number; produtoIds: number[]; dados?: Partial<DadosContrato> }) =>
      api<ContratoDetalhe>("contratos", { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: atualizar,
  });
}

export function useSalvarContrato(id: number) {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (dados: DadosContrato) => api<ContratoDetalhe>(`contratos/${id}`, { method: "PUT", body: JSON.stringify({ dados }) }),
    onSuccess: atualizar,
  });
}

export function useStatusContrato(id: number) {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (corpo: { status: StatusContrato; semArquivo?: boolean }) =>
      api<ContratoDetalhe & { efeitos: EfeitosAssinatura | null }>(`contratos/${id}/status`, { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: atualizar,
  });
}

export function useAnexarArquivo(id: number) {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (corpo: { nome: string; dados: string }) => api<ContratoDetalhe>(`contratos/${id}/arquivo`, { method: "PUT", body: JSON.stringify(corpo) }),
    onSuccess: atualizar,
  });
}

export function useRemoverArquivo(id: number) {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: () => api<ContratoDetalhe>(`contratos/${id}/arquivo`, { method: "DELETE" }),
    onSuccess: atualizar,
  });
}

export function useExcluirContrato() {
  const atualizar = useAtualizar();
  return useMutation({
    mutationFn: (id: number) => api<{ ok: true }>(`contratos/${id}`, { method: "DELETE" }),
    onSuccess: atualizar,
  });
}
