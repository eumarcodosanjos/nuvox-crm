import { useState } from "react";
import { Merge } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SkeletonLinhas } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { useDuplicados, useJuntarLeads, type GrupoDuplicado } from "@/hooks/useFluxo";
import { ROTULO_ETAPA } from "@/lib/formato";
import type { Etapa } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * Leads repetidos (mesmo telefone ou mesmo nome). Escolha qual fica: o outro
 * some e tudo dele (negócios, conversas, licenças, campanhas) passa para o que ficou;
 * campos vazios do que fica são completados com os do outro.
 */
export function DuplicadosDialog({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  const { data, isPending, isError, error } = useDuplicados(aberto);
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent className="flex max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>Leads duplicados</DialogTitle>
        <DialogDescription>
          Marque o lead que fica e junte. O outro é removido e tudo dele (negócios, conversas, licenças) passa para o que ficou.
        </DialogDescription>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {isPending ? (
            <SkeletonLinhas linhas={4} altura="h-20" />
          ) : isError ? (
            <p className="text-sm text-alerta">{error.message}</p>
          ) : data.length === 0 ? (
            <p className="text-sm text-apoio">Nenhum duplicado encontrado. Base limpa.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.map((g) => (
                <Grupo key={g.leads.map((l) => l.id).join("-")} grupo={g} />
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Grupo({ grupo }: { grupo: GrupoDuplicado }) {
  const juntar = useJuntarLeads();
  // Fica, por padrão, o que tem negócio mais avançado; empate: o mais antigo.
  const [manter, setManter] = useState(() => grupo.leads.find((l) => l.etapa && l.etapa !== "novo")?.id ?? grupo.leads[0]!.id);
  const [erro, setErro] = useState<string | null>(null);
  const [juntando, setJuntando] = useState(false);

  async function juntarTodos() {
    setErro(null);
    setJuntando(true);
    try {
      for (const l of grupo.leads) if (l.id !== manter) await juntar.mutateAsync({ manterId: manter, removerId: l.id });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para juntar.");
    } finally {
      setJuntando(false);
    }
  }

  return (
    <li className="border border-borda">
      <p className="rotulo border-b border-borda px-3 py-2 !text-[10px]">Mesmo {grupo.motivo}</p>
      <fieldset>
        <legend className="sr-only">Qual lead fica</legend>
        {grupo.leads.map((l) => (
          <label key={l.id} className={cn("flex min-h-14 cursor-pointer items-center gap-3 border-b border-borda px-3 py-2", manter === l.id && "bg-superficie")}>
            <input
              type="radio"
              name={`manter-${grupo.leads[0]!.id}`}
              checked={manter === l.id}
              onChange={() => setManter(l.id)}
              className="size-5 shrink-0 accent-[#D4FF3D]"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-tatame">
                {l.nome} {manter === l.id && <span className="ml-1 text-[10px] font-semibold uppercase tracking-rotulo text-limao">Fica</span>}
              </span>
              <span className="num block truncate text-xs text-apoio">
                {[l.organizacao, l.telefone, l.email, l.produto && `${l.produto}${l.etapa ? ` · ${ROTULO_ETAPA[l.etapa as Etapa] ?? l.etapa}` : ""}`, `desde ${dataCurta.format(new Date(l.criadoEm))}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        {erro ? (
          <p role="alert" className="text-xs text-alerta">
            {erro}
          </p>
        ) : (
          <span className="text-xs text-apoio">Não são a mesma pessoa? Deixe como está.</span>
        )}
        <button
          type="button"
          disabled={juntando}
          onClick={juntarTodos}
          className="flex min-h-11 items-center gap-2 border border-tatame px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:bg-tatame hover:text-podio disabled:opacity-50"
        >
          <Icone icone={Merge} className="size-4" />
          {juntando ? "Juntando…" : "Juntar"}
        </button>
      </div>
    </li>
  );
}
