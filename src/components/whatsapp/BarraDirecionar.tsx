import { useState, type FormEvent } from "react";
import { BellPlus, CalendarDays } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icone } from "@/components/marca/Icone";
import { TEMPERATURAS } from "@/components/leads/temperatura";
import { COLUNAS, tituloEtapa } from "@/components/pipeline/etapas";
import { useCriarTarefa, useDirecionar, useTarefasDoLead } from "@/hooks/useFluxo";
import { useLead } from "@/hooks/useLeads";
import { useProdutos } from "@/hooks/useProdutos";
import { quando } from "@/lib/formato";
import type { Etapa, Temperatura } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const seletor =
  "min-h-11 min-w-0 border border-borda bg-podio px-2 text-xs font-semibold text-tatame focus:border-tatame focus:outline-none disabled:opacity-50";

/**
 * Barra sob o cabeçalho da conversa: direciona o lead sem sair do chat
 * (produto → cria/troca o negócio; etapa → move no Pipeline; temperatura)
 * e agenda o retorno.
 */
export function BarraDirecionar({ leadId, nome }: { leadId: number; nome: string }) {
  const { data: lead } = useLead(leadId);
  const { data: produtos } = useProdutos();
  const { data: tarefas } = useTarefasDoLead(leadId);
  const direcionar = useDirecionar(leadId);
  const [retornar, setRetornar] = useState(false);

  const negocio = lead?.negocio ?? null;
  const produtoNome = produtos?.find((p) => p.id === negocio?.produto_id)?.nome ?? null;
  const proxima = tarefas?.[0];
  const carregando = !lead;

  return (
    <div className="border-b border-borda px-2 py-2 sm:px-3">
      <div className="grid grid-cols-[1.3fr_1.2fr_1fr_auto] gap-1.5">
        <label className="min-w-0">
          <span className="sr-only">Produto</span>
          <select
            className={cn(seletor, "w-full")}
            disabled={carregando || direcionar.isPending}
            value={negocio?.produto_id ?? ""}
            onChange={(e) => e.target.value && direcionar.mutate({ produtoId: Number(e.target.value) })}
          >
            {!negocio && <option value="">Produto…</option>}
            {produtos?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Etapa no Pipeline</span>
          <select
            className={cn(seletor, "w-full")}
            disabled={carregando || !negocio || direcionar.isPending}
            title={negocio ? undefined : "Escolha o produto primeiro"}
            value={negocio?.etapa ?? ""}
            onChange={(e) => direcionar.mutate({ etapa: e.target.value as Etapa })}
          >
            {!negocio && <option value="">Etapa…</option>}
            {COLUNAS.map((etapa) => (
              <option key={etapa} value={etapa}>
                {tituloEtapa(etapa, produtoNome, true)}
              </option>
            ))}
            <option value="perdido">Perdido</option>
          </select>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Temperatura</span>
          <select
            className={cn(
              seletor,
              "w-full",
              lead?.temperatura === "quente" && "text-alerta",
              lead?.temperatura === "frio" && "text-[#8D86E0]",
            )}
            disabled={carregando || direcionar.isPending}
            value={lead?.temperatura ?? ""}
            onChange={(e) => direcionar.mutate({ temperatura: (e.target.value || null) as Temperatura | null })}
          >
            <option value="">Temp.…</option>
            {TEMPERATURAS.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.rotulo}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setRetornar(true)}
          aria-label="Agendar retorno"
          title="Retornar em…"
          className="flex size-11 items-center justify-center border border-borda text-tatame hover:border-limao hover:text-limao focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
        >
          <Icone icone={BellPlus} className="size-5" />
        </button>
      </div>
      {(proxima || direcionar.isError) && (
        <p className="mt-1.5 flex items-center gap-1.5 truncate px-0.5 text-xs" role={direcionar.isError ? "alert" : undefined}>
          {direcionar.isError ? (
            <span className="text-alerta">{direcionar.error.message}</span>
          ) : (
            proxima && (
              <>
                <Icone icone={CalendarDays} className={cn("size-3.5 shrink-0", quando(proxima.dataHora).startsWith("Atrasada") ? "text-alerta" : "text-apoio")} />
                <span className="truncate text-tatame">
                  {proxima.titulo} <span className="num text-apoio">· {quando(proxima.dataHora)}</span>
                </span>
              </>
            )
          )}
        </p>
      )}
      <RetornarDialog aberto={retornar} aoMudar={setRetornar} leadId={leadId} nome={nome} temNegocio={!!negocio} />
    </div>
  );
}

/** Datas prontas para o retorno, no horário do aparelho. */
function opcoesRapidas(agora = new Date()) {
  const as9 = (dias: number) => {
    const d = new Date(agora);
    d.setDate(d.getDate() + dias);
    d.setHours(9, 0, 0, 0);
    return d;
  };
  const segunda = (() => {
    const faltam = ((8 - agora.getDay()) % 7) || 7;
    return as9(faltam);
  })();
  return [
    { rotulo: "Em 2 horas", data: new Date(agora.getTime() + 2 * 3_600_000) },
    { rotulo: "Amanhã 9h", data: as9(1) },
    { rotulo: "Em 3 dias", data: as9(3) },
    { rotulo: "Segunda 9h", data: segunda },
    { rotulo: "Em 1 semana", data: as9(7) },
    { rotulo: "Em 15 dias", data: as9(15) },
  ];
}

/** Valor de <input type="datetime-local"> no horário do aparelho. */
const paraCampo = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function RetornarDialog({
  aberto,
  aoMudar,
  leadId,
  nome,
  temNegocio,
}: {
  aberto: boolean;
  aoMudar: (v: boolean) => void;
  leadId: number;
  nome: string;
  temNegocio: boolean;
}) {
  const criar = useCriarTarefa();
  const [titulo, setTitulo] = useState("Retornar contato");
  const [data, setData] = useState(() => paraCampo(opcoesRapidas()[1]!.data));

  function salvar(e: FormEvent) {
    e.preventDefault();
    const d = new Date(data);
    if (Number.isNaN(d.getTime())) return;
    criar.mutate(
      { leadId, titulo: titulo.trim() || "Retornar contato", dataHora: d.toISOString(), canal: "whatsapp" },
      {
        onSuccess: () => {
          aoMudar(false);
          setTitulo("Retornar contato");
        },
      },
    );
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (v) setData(paraCampo(opcoesRapidas()[1]!.data));
        criar.reset();
        aoMudar(v);
      }}
    >
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogTitle>Retornar em…</DialogTitle>
        <DialogDescription>Cria uma tarefa para {nome}. Ela aparece no Dashboard e no card do Pipeline.</DialogDescription>
        {!temNegocio ? (
          <p className="mt-4 border-l-2 border-alerta px-3 text-sm text-tatame">Escolha o produto do lead na barra da conversa antes de agendar.</p>
        ) : (
          <form onSubmit={salvar} className="mt-4 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {opcoesRapidas().map((o) => {
                const valor = paraCampo(o.data);
                return (
                  <button
                    key={o.rotulo}
                    type="button"
                    onClick={() => setData(valor)}
                    aria-pressed={data === valor}
                    className={cn(
                      "min-h-11 border px-2 text-xs font-semibold uppercase tracking-rotulo",
                      data === valor ? "border-limao bg-limao text-podio" : "border-borda text-tatame hover:border-tatame",
                    )}
                  >
                    {o.rotulo}
                  </button>
                );
              })}
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="rotulo">Data e hora</span>
              <input
                type="datetime-local"
                required
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="num min-h-11 border border-borda bg-podio px-3 text-sm text-tatame [color-scheme:dark] focus:border-tatame focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="rotulo">O que fazer</span>
              <input
                value={titulo}
                maxLength={140}
                onChange={(e) => setTitulo(e.target.value)}
                className="min-h-11 border border-borda bg-podio px-3 text-sm text-tatame focus:border-tatame focus:outline-none"
              />
            </label>
            {criar.isError && (
              <p role="alert" className="border-l-2 border-alerta px-2 text-xs text-alerta">
                {criar.error.message}
              </p>
            )}
            <button
              type="submit"
              disabled={criar.isPending}
              className="min-h-11 bg-limao px-4 text-xs font-semibold uppercase tracking-rotulo text-podio hover:bg-[#c4ef2d] disabled:opacity-50"
            >
              {criar.isPending ? "Agendando…" : "Agendar retorno"}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
