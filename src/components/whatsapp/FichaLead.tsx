import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, UserRound } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { TEMPERATURAS, dadosTemperatura } from "@/components/leads/temperatura";
import { COLUNAS, COR_COLUNA, ehColuna, tituloEtapa } from "@/components/pipeline/etapas";
import { RetornarDialog } from "@/components/whatsapp/BarraDirecionar";
import { Avatar } from "@/components/whatsapp/Avatar";
import { useDirecionar, useTarefasDoLead } from "@/hooks/useFluxo";
import { useLead } from "@/hooks/useLeads";
import { useProdutos } from "@/hooks/useProdutos";
import { quando, ROTULO_ORIGEM } from "@/lib/formato";
import type { Etapa, Temperatura } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
const seletor =
  "min-h-11 w-full rounded-[12px] border border-borda bg-podio px-3 text-sm text-tatame focus:border-tatame focus:outline-none disabled:opacity-50";
const rotulo = "mb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-apoio";

/**
 * Ficha do lead ao lado da conversa: quem é, em que etapa está, próxima tarefa e de onde veio.
 * Produto, etapa e temperatura mudam aqui mesmo (mesma regra do Pipeline).
 */
export function FichaLead({ leadId, nomeConversa, telefone }: { leadId: number | null; nomeConversa: string; telefone: string }) {
  const { data: lead, isPending } = useLead(leadId);
  const { data: produtos } = useProdutos();
  const { data: tarefas } = useTarefasDoLead(leadId);
  const direcionar = useDirecionar(leadId);
  const [retornar, setRetornar] = useState(false);

  if (leadId == null) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <Avatar nome={nomeConversa} tamanho="lg" />
        <p className="text-lg font-bold text-tatame">{nomeConversa}</p>
        <p className="text-sm text-apoio">Contato ainda sem cadastro no CRM.</p>
      </div>
    );
  }
  if (isPending || !lead) return <p className="text-sm text-apoio">Carregando a ficha…</p>;

  const negocio = lead.negocio;
  const produto = produtos?.find((p) => p.id === negocio?.produto_id) ?? null;
  const etapa = negocio?.etapa ?? null;
  const indice = etapa && ehColuna(etapa) ? COLUNAS.indexOf(etapa) : -1;
  const temp = dadosTemperatura(lead.temperatura);
  const proxima = tarefas?.[0];
  const local = [lead.municipio, lead.uf].filter(Boolean).join("/");

  return (
    <div className="flex flex-col gap-6">
      {/* Quem é */}
      <div className="flex flex-col items-center gap-3 text-center">
        <Avatar nome={lead.nome} cor={produto?.cor} tamanho="lg" />
        <div>
          <p className="text-lg font-bold text-tatame">{lead.nome}</p>
          {lead.organizacao && <p className="mt-1 text-sm text-apoio">{lead.organizacao}</p>}
          <p className="num mt-0.5 text-sm text-apoio">{[lead.telefone ?? telefone, local].filter(Boolean).join(" · ")}</p>
          {lead.email && <p className="mt-0.5 truncate text-sm text-apoio">{lead.email}</p>}
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {produto && (
            <span className="rounded-[999px] px-2.5 py-1 text-[11px] font-bold" style={{ background: `${produto.cor}26`, color: produto.cor }}>
              {produto.nome}
            </span>
          )}
          {temp && <span className={cn("rounded-[999px] bg-[#1C1C1C] px-2.5 py-1 text-[11px] font-bold", temp.cor)}>{temp.rotulo}</span>}
          {lead.viaCentral && <span className="rounded-[999px] bg-[#1C1C1C] px-2.5 py-1 text-[11px] font-bold text-apoio">Central Nuvox</span>}
        </div>
      </div>

      {/* Etapa */}
      <div>
        <p className={rotulo}>Etapa no pipeline</p>
        {negocio ? (
          <>
            <div className="grid grid-cols-5 gap-1" aria-hidden>
              {COLUNAS.map((c, i) => (
                <span key={c} className={cn("h-1.5 rounded-[999px]", i <= indice ? COR_COLUNA[c].linha : "bg-borda")} />
              ))}
            </div>
            <p className="mt-2 text-sm font-semibold text-tatame">
              {etapa === "perdido" ? "Perdido" : etapa && ehColuna(etapa) ? tituloEtapa(etapa, produto?.nome) : "—"}
              {indice >= 0 && indice < COLUNAS.length - 1 && (
                <span className="font-normal text-apoio"> · próximo: {tituloEtapa(COLUNAS[indice + 1]!, produto?.nome, true)}</span>
              )}
            </p>
          </>
        ) : (
          <p className="text-sm text-apoio">Escolha o produto para entrar no Pipeline.</p>
        )}
      </div>

      {/* Direcionar */}
      <div className="flex flex-col gap-2">
        <p className={cn(rotulo, "mb-0")}>Direcionar</p>
        <label>
          <span className="sr-only">Produto</span>
          <select
            className={seletor}
            disabled={direcionar.isPending}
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
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="sr-only">Etapa</span>
            <select
              className={seletor}
              disabled={!negocio || direcionar.isPending}
              value={etapa ?? ""}
              onChange={(e) => direcionar.mutate({ etapa: e.target.value as Etapa })}
            >
              {!negocio && <option value="">Etapa…</option>}
              {COLUNAS.map((c) => (
                <option key={c} value={c}>
                  {tituloEtapa(c, produto?.nome, true)}
                </option>
              ))}
              <option value="perdido">Perdido</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Temperatura</span>
            <select
              className={seletor}
              disabled={direcionar.isPending}
              value={lead.temperatura ?? ""}
              onChange={(e) => direcionar.mutate({ temperatura: (e.target.value || null) as Temperatura | null })}
            >
              <option value="">Temperatura…</option>
              {TEMPERATURAS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </select>
          </label>
        </div>
        {direcionar.isError && <p role="alert" className="text-xs text-alerta">{direcionar.error.message}</p>}
      </div>

      {/* Próxima tarefa */}
      <div className="rounded-[12px] bg-podio p-3.5">
        <p className={rotulo}>Próxima tarefa</p>
        {proxima ? (
          <>
            <p className="text-sm font-semibold text-tatame">{proxima.titulo}</p>
            <p className={cn("num mt-1 flex items-center gap-1.5 text-xs", quando(proxima.dataHora).startsWith("Atrasada") ? "text-alerta" : "text-limao")}>
              <Icone icone={CalendarDays} className="size-3.5" />
              {quando(proxima.dataHora)}
            </p>
          </>
        ) : (
          <p className="text-sm text-apoio">Nenhuma tarefa marcada.</p>
        )}
      </div>

      {/* De onde veio */}
      <div>
        <p className={rotulo}>Histórico</p>
        <ul className="flex flex-col gap-2.5 text-sm">
          <li className="flex gap-2.5">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-[999px]" style={{ background: produto?.cor ?? "#B5B5B0" }} />
            <span className="text-tatame">
              {lead.fonte ?? `Origem: ${ROTULO_ORIGEM[lead.origem] ?? lead.origem}`}
              {lead.viaCentral && <span className="block text-xs text-apoio">via Central Nuvox</span>}
            </span>
          </li>
          <li className="flex gap-2.5">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-[999px] bg-apoio" />
            <span className="text-tatame">
              No CRM desde <span className="num">{dataCurta.format(new Date(lead.criadoEm))}</span>
            </span>
          </li>
        </ul>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setRetornar(true)}
          className="min-h-11 rounded-[12px] border border-borda text-sm font-semibold text-tatame hover:border-tatame"
        >
          Retornar em…
        </button>
        <Link
          to={`/leads?editar=${lead.id}`}
          className="flex min-h-11 items-center justify-center gap-1.5 rounded-[12px] bg-tatame text-sm font-bold text-podio hover:bg-white"
        >
          <Icone icone={UserRound} className="size-4" />
          Abrir lead
        </Link>
      </div>
      <RetornarDialog aberto={retornar} aoMudar={setRetornar} leadId={lead.id} nome={lead.nome} temNegocio={!!negocio} />
    </div>
  );
}
