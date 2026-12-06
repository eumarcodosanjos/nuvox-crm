import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ListaProspeccao, Prospecto, ResultadoImportacao, ResultadoLote } from "@/lib/tipos";

export type FiltroProspeccao = {
  produto: string;
  uf: string;
  cidade: string;
  fonte: string;
  status: string;
};

function caminho(f: FiltroProspeccao) {
  const q = new URLSearchParams();
  if (f.produto) q.set("produto", f.produto);
  if (f.uf) q.set("uf", f.uf);
  if (f.cidade.trim()) q.set("cidade", f.cidade.trim());
  if (f.fonte) q.set("fonte", f.fonte);
  if (f.status) q.set("status", f.status);
  const s = q.toString();
  return s ? `prospectos?${s}` : "prospectos";
}

export function useProspeccao(filtro: FiltroProspeccao) {
  return useQuery({
    queryKey: ["prospeccao", filtro],
    queryFn: () => api<ListaProspeccao>(caminho(filtro)),
  });
}

function invalidarFila(qc: ReturnType<typeof useQueryClient>) {
  return qc.invalidateQueries({ queryKey: ["prospeccao"] });
}

export function useImportarProspectos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corpo: unknown) => api<ResultadoImportacao>("prospectos", { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: () => invalidarFila(qc),
  });
}

export function useSalvarProspecto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, corpo }: { id: number; corpo: unknown }) => api<Prospecto>(`prospectos/${id}`, { method: "PATCH", body: JSON.stringify(corpo) }),
    onSuccess: () => invalidarFila(qc),
  });
}

export function useAprovarProspectos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => api<ResultadoLote>("prospectos/aprovar", { method: "POST", body: JSON.stringify({ ids }) }),
    onSuccess: async () => {
      await Promise.all(
        [["prospeccao"], ["leads"], ["pipeline"], ["tarefas"], ["dashboard"]].map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
    },
  });
}

export function useDescartarProspectos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => api<ResultadoLote>("prospectos/descartar", { method: "POST", body: JSON.stringify({ ids }) }),
    onSuccess: () => invalidarFila(qc),
  });
}
