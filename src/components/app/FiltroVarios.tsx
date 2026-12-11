import { Check, ChevronDown } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface OpcaoFiltro {
  valor: string;
  rotulo: string;
  quantidade?: number;
  cor?: string;
}

/** Vários valores ao mesmo tempo, no visual do CRM (não o menu do navegador). */
export function FiltroVarios({
  rotulo,
  vazio,
  opcoes,
  valores,
  aoMudar,
}: {
  rotulo: string;
  vazio: string;
  opcoes: OpcaoFiltro[];
  valores: readonly string[];
  aoMudar: (valores: string[]) => void;
}) {
  const ativos = new Set(valores);
  const nomes = valores.map((v) => opcoes.find((o) => o.valor === v)?.rotulo ?? v);
  const resumo = nomes.length === 0 ? vazio : nomes.join(", ");

  function alternar(valor: string) {
    aoMudar(ativos.has(valor) ? valores.filter((v) => v !== valor) : [...valores, valor]);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={rotulo}
          className={cn(
            "flex min-h-11 w-full items-center justify-between gap-2 border bg-podio px-3 text-left text-sm text-tatame",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao",
            valores.length ? "border-limao" : "border-borda",
          )}
        >
          <span className="min-w-0 truncate">{resumo}</span>
          {valores.length > 1 && (
            <span className="num shrink-0 bg-limao px-1.5 py-0.5 text-[11px] font-bold text-podio">{valores.length}</span>
          )}
          <Icone icone={ChevronDown} className="size-4 shrink-0 text-apoio" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="z-[80] max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] min-w-[14rem] overflow-y-auto p-0">
        <p className="rotulo px-3 pb-1 pt-3">{rotulo}</p>
        {opcoes.length === 0 ? (
          <p className="px-3 py-3 text-sm text-apoio">Nada nesse recorte.</p>
        ) : (
          opcoes.map((o) => {
            const ativo = ativos.has(o.valor);
            return (
              <DropdownMenuItem
                key={o.valor}
                role="menuitemcheckbox"
                aria-checked={ativo}
                onSelect={(e) => {
                  e.preventDefault();
                  alternar(o.valor);
                }}
                className={cn(ativo && "bg-podio")}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center border-2 border-tatame",
                    ativo && "border-limao bg-limao text-podio",
                  )}
                >
                  {ativo && <Check className="size-3.5" strokeWidth={3} strokeLinecap="square" strokeLinejoin="miter" />}
                </span>
                {o.cor && <span aria-hidden className="size-2.5 shrink-0" style={{ background: o.cor }} />}
                <span className="min-w-0 flex-1 truncate">{o.rotulo}</span>
                {o.quantidade != null && <span className="num shrink-0 text-xs text-apoio">{o.quantidade}</span>}
              </DropdownMenuItem>
            );
          })
        )}
        {valores.length > 0 && (
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault();
              aoMudar([]);
            }}
            className="text-xs font-semibold uppercase tracking-rotulo text-apoio"
          >
            Limpar
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
