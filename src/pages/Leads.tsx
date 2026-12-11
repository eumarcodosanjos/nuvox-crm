import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronRight, Copy, Plus, Search } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { FiltroProduto } from "@/components/app/FiltroProduto";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { EtapaTag } from "@/components/leads/EtapaTag";
import { NovoLeadDialog } from "@/components/leads/NovoLeadDialog";
import { DuplicadosDialog } from "@/components/leads/DuplicadosDialog";
import { Icone } from "@/components/marca/Icone";
import { Button } from "@/components/ui/button";
import { useLeads } from "@/hooks/useLeads";
import { useProdutoSelecionado } from "@/hooks/useProdutos";
import { moeda, normalizar, plural } from "@/lib/formato";
import { correspondeModalidade, opcoesModalidade } from "@/lib/modalidade";
import { negocioDoLead } from "@/lib/negocio";
import type { LeadLista } from "@/lib/tipos";

const curto = (nome: string) => nome.replace(/^Nuvox\s+/i, "");

/** Lote = leads que entraram juntos (importação): sem intervalo maior que 30 min entre um e outro. */
interface Lote {
  inicio: number;
  fim: number;
  total: number;
}
const MIN_LOTE = 3;
const INTERVALO_LOTE = 30 * 60_000;
function acharLotes(leads: LeadLista[]): Lote[] {
  const tempos = leads.map((l) => Date.parse(l.criadoEm)).filter((t) => Number.isFinite(t)).sort((a, b) => b - a);
  const lotes: Lote[] = [];
  for (const t of tempos) {
    const atual = lotes[lotes.length - 1];
    if (atual && atual.inicio - t <= INTERVALO_LOTE) {
      atual.inicio = t;
      atual.total++;
    } else lotes.push({ inicio: t, fim: t, total: 1 });
  }
  return lotes.filter((l) => l.total >= MIN_LOTE).slice(0, 6);
}
const hora = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
function rotuloLote(l: Lote): string {
  const d = new Date(l.fim);
  const hoje = new Date();
  const ontem = new Date(Date.now() - 86_400_000);
  const mesmo = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const dia = mesmo(d, hoje) ? "Hoje" : mesmo(d, ontem) ? "Ontem" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `${dia} ${hora(l.fim)} · ${l.total}`;
}
const entrou = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? `${new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora(t)}` : "";
};
const local = (l: LeadLista) => (l.municipio ? `${l.municipio}${l.uf ? `/${l.uf}` : ""}` : l.uf ?? "");

export default function Leads() {
  const { data: leads, isPending, isError, error, refetch } = useLeads();
  const [params, setParams] = useSearchParams();
  const [produto] = useProdutoSelecionado();
  const [busca, setBusca] = useState("");
  const [modalidade, setModalidade] = useState("");
  const [criado, setCriado] = useState<{ nome: string; editado: boolean; excluido?: boolean } | null>(null);
  const [duplicados, setDuplicados] = useState(false);
  const [loteFim, setLoteFim] = useState<number | null>(null);
  const lotes = useMemo(() => acharLotes(leads ?? []), [leads]);
  const loteAtivo = lotes.find((l) => l.fim === loteFim) ?? null;

  // ?novo=1 (botões "+ Novo lead" do Dashboard e do Pipeline) abre o formulário.
  const formularioAberto = params.get("novo") === "1";
  const abrirFormulario = (aberto: boolean) =>
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        if (aberto) novo.set("novo", "1");
        else novo.delete("novo");
        return novo;
      },
      { replace: !aberto },
    );

  // ?editar=<id> abre o lead para edição (também vem do Pipeline).
  const editarParam = Number(params.get("editar"));
  const editando = Number.isInteger(editarParam) && editarParam > 0 ? editarParam : null;
  const editar = (id: number | null) =>
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        if (id != null) novo.set("editar", String(id));
        else novo.delete("editar");
        return novo;
      },
      { replace: id == null },
    );

  useEffect(() => {
    if (!criado) return;
    const t = setTimeout(() => setCriado(null), 6000);
    return () => clearTimeout(t);
  }, [criado]);

  const compativeis = useMemo(() => {
    const termo = normalizar(busca.trim());
    const telefone = termo.replace(/\D/g, "");
    return (leads ?? []).flatMap((l) => {
      const negocio = negocioDoLead(l, produto);
      if (produto != null && !negocio) return [];
      if (loteAtivo) {
        const t = Date.parse(l.criadoEm);
        if (!(t >= loteAtivo.inicio && t <= loteAtivo.fim)) return [];
      }
      const corresponde = !termo ||
        normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.email ?? ""} ${l.municipio ?? ""}`).includes(termo) ||
        (telefone.length >= 4 && l.telefone?.replace(/\D/g, "").includes(telefone));
      return corresponde ? [{ ...l, negocio }] : [];
    });
  }, [leads, busca, produto, loteAtivo]);
  const opcoesModalidadeLista = useMemo(
    () => opcoesModalidade(compativeis.map((l) => l.modalidade), modalidade),
    [compativeis, modalidade],
  );
  const filtrados = useMemo(
    () => compativeis.filter((l) => correspondeModalidade(l.modalidade, modalidade)),
    [compativeis, modalidade],
  );

  return (
    <div className="flex flex-col gap-3 sm:gap-6">
      <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Leads" novoLead={{ aoClicar: () => abrirFormulario(true) }}>
        <label className="relative flex-1 sm:w-72 sm:flex-none">
          <span className="sr-only">Buscar lead</span>
          <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, organização, cidade ou telefone"
            className="min-h-11 w-full rounded-lg border border-borda bg-superficie pl-9 pr-3 text-sm text-tatame placeholder:text-apoio focus:border-limao focus:outline-none"
          />
        </label>
        <button
          type="button"
          onClick={() => setDuplicados(true)}
          aria-label="Leads duplicados"
          title="Leads duplicados"
          className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-borda px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame"
        >
          <Icone icone={Copy} className="size-4" />
          <span className="hidden sm:inline">Duplicados</span>
        </button>
      </CabecalhoPagina>

      <div className="flex flex-col gap-3 rounded-xl border border-borda bg-superficie p-3 sm:-mt-2 lg:flex-row lg:items-center lg:justify-between">
        <FiltroProduto compacto className="min-w-0" />
        <div className="flex items-center gap-3 border-t border-borda pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          <label htmlFor="modalidade-leads" className="shrink-0 text-xs font-medium text-apoio">Modalidade</label>
          <div className="relative min-w-0 flex-1 lg:w-60 lg:flex-none">
            <select
              id="modalidade-leads"
              value={modalidade}
              onChange={(e) => setModalidade(e.target.value)}
              className="min-h-10 w-full appearance-none rounded-lg border border-borda bg-podio py-2 pl-3 pr-9 text-sm text-tatame focus:border-limao focus:outline-none"
            >
              <option value="">Todas</option>
              {opcoesModalidadeLista.map((o) => (
                <option key={o.valor} value={o.valor}>{o.rotulo} ({o.quantidade})</option>
              ))}
            </select>
            <Icone icone={ChevronDown} className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
          </div>
        </div>
        {lotes.length > 0 && (
          <div className="flex items-center gap-3 border-t border-borda pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <Icone icone={CalendarDays} className="size-4 shrink-0 text-apoio" />
            <label htmlFor="chegada-leads" className="shrink-0 text-xs font-medium text-apoio">Chegada</label>
            <div className="relative min-w-0 flex-1 lg:w-48 lg:flex-none">
              <select
                id="chegada-leads"
                value={loteAtivo?.fim ?? ""}
                onChange={(e) => setLoteFim(e.target.value ? Number(e.target.value) : null)}
                className="num min-h-10 w-full appearance-none rounded-lg border border-borda bg-podio py-2 pl-3 pr-9 text-sm text-tatame focus:border-limao focus:outline-none"
              >
                <option value="">Todas as datas</option>
                {lotes.map((l) => <option key={l.fim} value={l.fim}>{rotuloLote(l)} leads</option>)}
              </select>
              <Icone icone={ChevronDown} className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
            </div>
          </div>
        )}
      </div>

      {criado && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 border-limao bg-superficie px-4 py-3 text-sm text-tatame">
          <Icone icone={Check} className="size-4 text-limao" />
          <span>
            <strong>{criado.nome}</strong> {criado.excluido ? "excluído." : criado.editado ? "salvo." : "cadastrado e já está no Pipeline."}
          </span>
          {!criado.excluido && <Link to="/pipeline" className="flex min-h-11 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-rotulo hover:text-limao">
            Ver no pipeline <Icone icone={ArrowRight} className="size-4" />
          </Link>}
        </p>
      )}

      {isPending ? (
        <div className="border border-borda bg-superficie p-5">
          <SkeletonLinhas linhas={6} altura="h-12" />
        </div>
      ) : isError ? (
        <div className="border border-borda bg-superficie p-5">
          <Erro mensagem={error.message} aoTentar={() => refetch()} />
        </div>
      ) : leads.length === 0 ? (
        <div className="flex flex-col items-start gap-4 border border-borda bg-superficie p-6">
          <Vazio>Nenhum lead ainda. Cadastre o primeiro e comece a subida.</Vazio>
          <Button onClick={() => abrirFormulario(true)}>
            <Icone icone={Plus} className="size-4" strokeWidth={3} />
            Cadastrar primeiro lead
          </Button>
        </div>
      ) : (
        <>
          <p className="-mb-3 text-xs text-apoio" aria-live="polite">
            {plural(filtrados.length, "lead", "leads")}
            {busca || produto || loteAtivo || modalidade ? " encontrados" : ""}
          </p>
          {filtrados.length === 0 ? (
            <Vazio>Nenhum lead com esse filtro.</Vazio>
          ) : (
            <>
              {/* Computador: tabela */}
              <div className="hidden overflow-x-auto border border-borda bg-superficie md:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-borda">
                      {["Lead", "Produto", "Etapa", "Valor", "Local", "Contato", "Entrou"].map((c) => (
                        <th key={c} scope="col" className="rotulo px-4 py-3 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtrados.map((l) => (
                      <tr
                        key={l.id}
                        onClick={() => editar(l.id)}
                        className="cursor-pointer border-b border-borda transition-colors last:border-b-0 hover:bg-podio/60"
                      >
                        <td className="px-4 py-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              editar(l.id);
                            }}
                            className="flex min-h-11 flex-col justify-center text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
                            aria-label={`Editar ${l.nome}`}
                          >
                            <span className="font-semibold text-tatame underline-offset-4 hover:underline">{l.nome}</span>
                            {l.organizacao && <span className="text-xs text-apoio">{l.organizacao}</span>}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          {l.negocio ? (
                            <span className="flex items-center gap-2 whitespace-nowrap text-tatame">
                              <span aria-hidden className="size-2.5 shrink-0" style={{ background: l.negocio.produtoCor }} />
                              {curto(l.negocio.produto)}
                            </span>
                          ) : (
                            <span className="text-apoio">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">{l.negocio ? <EtapaTag etapa={l.negocio.etapa} /> : <span className="text-apoio">—</span>}</td>
                        <td className="num whitespace-nowrap px-4 py-3 text-tatame">{l.negocio ? moeda(l.negocio.valor) : "—"}</td>
                        <td className="px-4 py-3 text-apoio">{local(l) || "—"}</td>
                        <td className="px-4 py-3 text-xs text-apoio">
                          {l.telefone && <p className="num whitespace-nowrap">{l.telefone}</p>}
                          {l.email && <p className="max-w-[220px] truncate">{l.email}</p>}
                          {!l.telefone && !l.email && "—"}
                        </td>
                        <td className="num whitespace-nowrap px-4 py-3 text-xs text-apoio">{entrou(l.criadoEm) || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Celular: cartões */}
              <ul className="flex flex-col gap-2 md:hidden">
                {filtrados.map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => editar(l.id)}
                      aria-label={`Editar ${l.nome}`}
                      className="relative flex w-full items-center gap-3 border border-borda bg-superficie py-3 pl-4 pr-2 text-left transition-colors active:border-degrau-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
                    >
                      {l.negocio && (
                        <span aria-hidden className="absolute -left-px -top-px bottom-[-1px] w-1" style={{ background: l.negocio.produtoCor }} />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          {l.negocio && <span className="rotulo truncate !text-[10px]">{curto(l.negocio.produto)}</span>}
                          {l.negocio && <EtapaTag etapa={l.negocio.etapa} className="ml-auto shrink-0" />}
                        </span>
                        <span className="mt-1 block truncate text-[15px] font-semibold text-tatame">{l.nome}</span>
                        {l.organizacao && <span className="block truncate text-[13px] text-apoio">{l.organizacao}</span>}
                        {(() => {
                          const extra = [
                            l.negocio && l.negocio.valor > 0 ? moeda(l.negocio.valor) : null,
                            local(l) || null,
                            l.telefone,
                            entrou(l.criadoEm) ? `entrou ${entrou(l.criadoEm)}` : null,
                          ].filter(Boolean);
                          return extra.length ? (
                            <span className="num mt-1 block truncate text-xs text-apoio">{extra.join(" · ")}</span>
                          ) : null;
                        })()}
                      </span>
                      <Icone icone={ChevronRight} className="size-5 shrink-0 text-apoio" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <NovoLeadDialog
        aberto={formularioAberto}
        aoMudar={abrirFormulario}
        aoCriar={(nome) => setCriado({ nome, editado: false })}
        produtoInicial={produto}
      />
      <NovoLeadDialog
        aberto={editando != null}
        leadId={editando}
        aoMudar={(aberto) => !aberto && editar(null)}
        aoCriar={(nome) => setCriado({ nome, editado: true })}
        aoExcluir={(nome) => setCriado({ nome, editado: true, excluido: true })}
      />
      <DuplicadosDialog aberto={duplicados} aoMudar={setDuplicados} />
    </div>
  );
}
