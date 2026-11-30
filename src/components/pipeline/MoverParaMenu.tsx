import { ArrowRight, Check, Ellipsis, Pencil, X } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TEMPERATURAS } from "@/components/leads/temperatura";
import type { Etapa, Temperatura } from "@/lib/tipos";
import { COLUNAS, tituloEtapa } from "./etapas";

/** Menu do card: "Editar lead" e a alternativa ao arrastar (melhor no celular e no teclado): "Mover para…". */
export function MoverParaMenu({
  etapaAtual,
  nome,
  aoMover,
  aoEditar,
  produto,
  temperatura,
  aoTemperatura,
}: {
  etapaAtual: Etapa;
  nome: string;
  aoMover: (etapa: Etapa) => void;
  aoEditar?: () => void;
  produto?: string | null;
  temperatura?: Temperatura | null;
  aoTemperatura?: (t: Temperatura | null) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Opções de ${nome}`}
        className="flex size-11 items-center justify-center text-apoio outline-none hover:text-tatame focus-visible:ring-2 focus-visible:ring-limao"
      >
        <Icone icone={Ellipsis} className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {aoEditar && (
          <>
            <DropdownMenuItem onSelect={aoEditar}>
              <Icone icone={Pencil} className="size-4 text-apoio" />
              Editar lead
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel>Mover para</DropdownMenuLabel>
        {COLUNAS.map((etapa) => (
          <DropdownMenuItem key={etapa} disabled={etapa === etapaAtual} onSelect={() => aoMover(etapa)}>
            <Icone icone={ArrowRight} className="size-4 text-apoio" />
            {tituloEtapa(etapa, produto, true)}
          </DropdownMenuItem>
        ))}
        {aoTemperatura && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Temperatura</DropdownMenuLabel>
            {TEMPERATURAS.map((t) => (
              <DropdownMenuItem key={t.valor} onSelect={() => aoTemperatura(temperatura === t.valor ? null : t.valor)}>
                <Icone icone={t.icone} className={`size-4 ${t.cor}`} />
                {t.rotulo}
                {temperatura === t.valor && <Icone icone={Check} className="ml-auto size-4 text-limao" />}
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-alerta focus:text-alerta" onSelect={() => aoMover("perdido")}>
          <Icone icone={X} className="size-4" />
          Marcar como perdido
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
