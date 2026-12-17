import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useDetalheIndicador } from "@/hooks/useDashboardKpis";
import { moeda } from "@/lib/formato";
import type { Periodo, TipoDetalheIndicador } from "@/lib/tipos";

const TITULO: Record<TipoDetalheIndicador, string> = {
  recorrente: "Receita recorrente",
  fechado: "Fechado",
  implantacoes: "Implantações",
};

const data = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" }) : "";

/** "Quem compõe este número": clientes e negócios por trás de um indicador do Dashboard. */
export function DetalheIndicador({
  tipo,
  periodo,
  tituloPeriodo,
  produto,
  aoFechar,
}: {
  tipo: TipoDetalheIndicador | null;
  periodo: Periodo;
  tituloPeriodo: string;
  produto: number | null;
  aoFechar: () => void;
}) {
  const { data: d, isPending, isError, error, refetch } = useDetalheIndicador(tipo, periodo, produto);
  const periodoTexto = tipo === "recorrente" ? "licenças ativas hoje" : tituloPeriodo;
  return (
    <Dialog open={tipo != null} onOpenChange={(a) => !a && aoFechar()}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>{tipo ? `${TITULO[tipo]} ${tipo === "recorrente" ? "" : tituloPeriodo}` : ""}</DialogTitle>
        <DialogDescription>
          {d ? `${d.itens.length} ${d.itens.length === 1 ? "item" : "itens"} · ${moeda(d.total)}${tipo === "recorrente" ? " por mês" : ""} · ${periodoTexto}` : "Carregando…"}
        </DialogDescription>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {isError ? (
            <div role="alert" className="text-sm text-alerta">
              {error.message}{" "}
              <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button>
            </div>
          ) : isPending ? (
            <div className="grid gap-2" aria-hidden>
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : d.itens.length === 0 ? (
            <p className="border border-dashed border-borda p-5 text-sm text-apoio">Nenhum item neste período.</p>
          ) : (
            <ul className="divide-y divide-borda border border-borda">
              {d.itens.map((it, i) => (
                <li key={`${it.leadId}-${i}`}>
                  <Link
                    to={`/leads?editar=${it.leadId}`}
                    className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-borda/40"
                  >
                    <span aria-hidden className="h-8 w-1 shrink-0" style={{ background: it.produtoCor }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-tatame">{it.nome}</span>
                      <span className="block truncate text-xs text-apoio">
                        {[it.organizacao, it.produto].filter(Boolean).join(" · ")}
                      </span>
                      <span className="block truncate text-xs text-apoio">
                        {it.composicao}{it.data ? ` · ${tipo === "recorrente" ? "desde" : "fechado em"} ${data(it.data)}` : ""}
                      </span>
                    </span>
                    <span className="num shrink-0 font-titulo text-sm text-tatame">
                      {moeda(it.valor)}{tipo === "recorrente" ? "/mês" : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
