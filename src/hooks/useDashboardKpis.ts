import { useQuery } from "@tanstack/react-query";
import { filtroProduto } from "@/hooks/useProdutos";
import { api } from "@/lib/api";
import type { DashboardKpis, DetalheIndicador, Periodo, TipoDetalheIndicador } from "@/lib/tipos";

export function useDashboardKpis(periodo: Periodo, produto: number | null = null) {
  return useQuery({
    queryKey: ["dashboard", "kpis", periodo, produto],
    queryFn: () => api<DashboardKpis>(`dashboard/kpis?periodo=${periodo}${filtroProduto(produto)}`),
  });
}

/** Lista de clientes/negócios por trás de um indicador; só consulta com o diálogo aberto. */
export function useDetalheIndicador(tipo: TipoDetalheIndicador | null, periodo: Periodo, produto: number | null = null) {
  return useQuery({
    queryKey: ["dashboard", "detalhe", tipo, periodo, produto],
    queryFn: () => api<DetalheIndicador>(`dashboard/detalhe?tipo=${tipo}&periodo=${periodo}${filtroProduto(produto)}`),
    enabled: tipo != null,
  });
}
