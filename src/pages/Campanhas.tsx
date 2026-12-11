import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, CheckCheck, MessageSquareReply, Plus, RotateCcw, Search, Send, TriangleAlert } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { CampanhasEmail } from "@/components/email/CampanhasEmail";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { COLUNAS, tituloEtapa } from "@/components/pipeline/etapas";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { enviarCampanha, useCampanha, useCampanhas, useCriarCampanha, useReenviarFalhas } from "@/hooks/useFluxo";
import { useLeads } from "@/hooks/useLeads";
import { useProdutos } from "@/hooks/useProdutos";
import { useModelos } from "@/hooks/useWhatsapp";
import { normalizar, ROTULO_ETAPA } from "@/lib/formato";
import { correspondeModalidade, opcoesModalidade } from "@/lib/modalidade";
import { negocioDoLead } from "@/lib/negocio";
import { numeroWhatsapp } from "@/lib/telefone";
import { UFS } from "@/lib/opcoes";
import type { Campanha, EnvioCampanha, Etapa, FonteVariavel, ResumoCampanha } from "@/lib/tipos";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const pct = (parte: number, todo: number) => (todo ? `${Math.round((parte / todo) * 100)}%` : "—");
const MAX = 200;

type Inicial = { nome: string; leadIds: number[]; origemId: number; origemProspeccao?: boolean };

export default function Campanhas() {
  const { id } = useParams<{ id?: string }>();
  const [criar, setCriar] = useState<Inicial | "nova" | null>(null);
  const campanhaId = Number(id) || null;
  const [params, setParams] = useSearchParams();
  const email = params.get("canal") === "email";
  const incluirBruto = params.get("incluir");
  const trocarCanal = (canal: "whatsapp" | "email") => setParams(canal === "email" ? { canal } : {}, { replace: true });
  useEffect(() => {
    const incluir = Number(incluirBruto);
    if (!incluirBruto || email || campanhaId || !Number.isInteger(incluir) || incluir < 1) return;
    setCriar({ nome: "Prospecção", leadIds: [incluir], origemId: 0, origemProspeccao: true });
    setParams((p) => {
      if (!p.get("incluir")) return p;
      const n = new URLSearchParams(p);
      n.delete("incluir");
      return n;
    }, { replace: true });
  }, [incluirBruto, email, campanhaId, setParams]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <div className={cn(campanhaId && "max-lg:hidden")}>
        <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Campanhas" />
      </div>
      {!campanhaId && (
        <div className="-mb-1 flex items-center gap-2 sm:-mb-3">
        <div role="tablist" aria-label="Canal" className="flex w-max border border-borda">
          {(["whatsapp", "email"] as const).map((c) => {
            const ativo = (c === "email") === email;
            return (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={ativo}
                onClick={() => trocarCanal(c)}
                className={cn(
                  "min-h-11 px-4 text-[11px] font-semibold uppercase tracking-rotulo",
                  ativo ? "bg-tatame text-podio" : "text-apoio hover:text-tatame",
                )}
              >
                {c === "email" ? "E-mail" : "WhatsApp"}
              </button>
            );
          })}
        </div>
        {!email && (
          <button
            type="button"
            onClick={() => setCriar("nova")}
            className="ml-auto flex min-h-11 shrink-0 items-center gap-1.5 bg-limao px-3.5 text-[13px] font-bold text-podio hover:bg-[#c4ef2d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tatame"
          >
            <Icone icone={Plus} className="size-4" strokeWidth={3} />
            Nova<span className="max-sm:hidden"> campanha</span>
          </button>
        )}
        </div>
      )}
      {email && !campanhaId ? <CampanhasEmail /> : campanhaId ? <Detalhe id={campanhaId} aoSegundoContato={setCriar} /> : <Lista />}
      {criar && <NovaCampanha inicial={criar === "nova" ? null : criar} aoFechar={() => setCriar(null)} />}
    </div>
  );
}

/* ── Lista (relatório) ─────────────────────────────────────────── */

function Lista() {
  const { data, isPending, isError, error, refetch } = useCampanhas();
  const [produto, setProduto] = useState<string | null>(null);
  const produtos = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const c of data ?? []) if (c.produto && !m.has(c.produto)) m.set(c.produto, c.produtoCor);
    return [...m.entries()];
  }, [data]);
  if (isPending) return <SkeletonLinhas linhas={4} altura="h-16" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;
  if (!data.length)
    return (
      <Vazio>
        Nenhuma campanha ainda. Uma campanha manda o mesmo modelo aprovado pela Meta para vários leads de uma vez e acompanha quem recebeu, leu e
        respondeu.
      </Vazio>
    );
  const lista = produto ? data.filter((c) => c.produto === produto) : data;
  return (
    <div className="flex flex-col gap-3">
      {produtos.length > 1 && (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Filtrar por produto">
          {[null, ...produtos.map(([p]) => p)].map((p) => (
            <button
              key={p ?? "todas"}
              type="button"
              aria-pressed={produto === p}
              onClick={() => setProduto(p)}
              className={cn(
                "min-h-9 shrink-0 border px-3 text-xs font-semibold",
                produto === p ? "border-tatame text-tatame" : "border-borda text-apoio hover:text-tatame",
              )}
            >
              {p ? p.replace(/^Nuvox\s+/, "").replace("Federações", "Sistemas") : "Todas"}
            </button>
          ))}
        </div>
      )}
      <ul className="-mx-4 border-y border-borda sm:mx-0 sm:border-x">
        {lista.map((c) => (
          <li key={c.id} className="border-b border-borda last:border-b-0">
            <LinhaCampanha c={c} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Data no estilo do Gmail: hora se for hoje, "30 de nov." se for este ano. */
function dataLista(iso: string) {
  const d = new Date(iso);
  const tz = { timeZone: "America/Sao_Paulo" } as const;
  const hoje = new Date();
  if (d.toLocaleDateString("pt-BR", tz) === hoje.toLocaleDateString("pt-BR", tz)) return d.toLocaleTimeString("pt-BR", { ...tz, hour: "2-digit", minute: "2-digit" });
  if (d.getFullYear() === hoje.getFullYear()) return d.toLocaleDateString("pt-BR", { ...tz, day: "numeric", month: "short" });
  return d.toLocaleDateString("pt-BR", { ...tz, day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Barra do funil: respondeu, leu, entregue, enviado sem confirmação, falhou e na fila, em proporção ao total. */
function BarraFunil({ r }: { r: ResumoCampanha }) {
  const partes = [
    { n: r.responderam, cor: "#D4FF3D", rotulo: "responderam" },
    { n: Math.max(0, r.lidos - r.responderam), cor: "#9DBF2E", rotulo: "leram sem responder" },
    { n: Math.max(0, r.entregues - Math.max(r.lidos, r.responderam)), cor: "#5C6E1E", rotulo: "receberam" },
    { n: Math.max(0, r.enviados - Math.max(r.entregues, r.responderam)), cor: "#3A3A3A", rotulo: "enviados sem confirmação" },
    { n: r.falhas, cor: "#FF6B4A", rotulo: "falharam" },
    { n: r.pendentes, cor: "#1C1C1C", rotulo: "na fila" },
  ].filter((p) => p.n > 0);
  if (!partes.length) return null;
  return (
    <span aria-hidden className="mt-2 flex h-1.5 gap-0.5">
      {partes.map((p) => (
        <span key={p.rotulo} title={`${p.n} ${p.rotulo}`} className="block h-full" style={{ flex: p.n, background: p.cor }} />
      ))}
    </span>
  );
}

function LinhaCampanha({ c }: { c: Campanha }) {
  const cor = c.produtoCor ?? "#B5B5B0";
  const inicial = (c.produto?.replace(/^Nuvox\s+/, "") || c.nome).slice(0, 1).toUpperCase();
  return (
    <Link
      to={`/campanhas/${c.id}`}
      className="flex w-full items-start gap-3 px-4 py-3 hover:bg-superficie focus-visible:bg-superficie focus-visible:outline-none"
    >
      <span aria-hidden className="mt-0.5 flex size-10 shrink-0 items-center justify-center text-[15px] font-bold" style={{ background: `${cor}26`, color: cor }}>
        {inicial}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[15px] font-semibold text-tatame">{c.nome}</span>
          <span className="num ml-auto shrink-0 text-xs text-apoio">{dataLista(c.criadaEm)}</span>
        </span>
        <span className="block truncate text-sm text-apoio">
          {c.modelo} · {c.total} contato{c.total === 1 ? "" : "s"}
          {c.origemId ? " · segundo contato" : ""}
        </span>
        <BarraFunil r={c} />
        <span className="num mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-apoio">
          <span>
            <b className="font-semibold text-tatame">{c.entregues}</b> {c.entregues === 1 ? "entregue" : "entregues"}
          </span>
          <span>
            <b className="font-semibold text-tatame">{c.lidos}</b> {c.lidos === 1 ? "lido" : "lidos"}
          </span>
          <span>
            <b className={cn("font-semibold", c.responderam ? "text-limao" : "text-tatame")}>{c.responderam}</b> {c.responderam === 1 ? "respondeu" : "responderam"}
          </span>
          {c.avancaram > 0 && <span>{c.avancaram} {c.avancaram === 1 ? "avançou" : "avançaram"}</span>}
          {c.fechados > 0 && <span className="text-limao">{c.fechados} {c.fechados === 1 ? "fechado" : "fechados"}</span>}
          {c.pendentes > 0 && <span>{c.pendentes} na fila</span>}
          {c.falhas > 0 && <span className="text-alerta">{c.falhas} falh{c.falhas === 1 ? "ou" : "aram"}</span>}
        </span>
      </span>
    </Link>
  );
}

function CabecaCampanha({ campanha: c }: { campanha: Campanha }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-tatame">{c.nome}</p>
        <p className="num truncate text-xs text-apoio">
          {c.modelo} · {dataCurta.format(new Date(c.criadaEm))}
          {c.origemId ? " · segundo contato" : ""}
        </p>
      </div>
      <p className="num flex gap-3 text-xs">
        {c.pendentes > 0 && <span className="text-tatame">{c.pendentes} na fila</span>}
        {c.falhas > 0 && <span className="text-alerta">{c.falhas} falharam</span>}
      </p>
    </div>
  );
}

/** Funil da campanha: enviados → entregues → lidos → responderam → avançaram → fechados. */
function Metricas({ resumo: r, className }: { resumo: ResumoCampanha; className?: string }) {
  const itens = [
    { rotulo: "Enviados", valor: r.enviados, base: r.total },
    { rotulo: "Entregues", valor: r.entregues, base: r.enviados },
    { rotulo: "Lidos", valor: r.lidos, base: r.enviados },
    { rotulo: "Responderam", valor: r.responderam, base: r.enviados, destaque: true },
    { rotulo: "Avançaram", valor: r.avancaram, base: r.total },
    { rotulo: "Fechados", valor: r.fechados, base: r.total },
  ];
  return (
    <div className={className}>
      <BarraFunil r={r} />
      <dl className="mt-2 grid grid-cols-3 divide-x divide-borda border border-borda sm:grid-cols-6 max-sm:[&>*:nth-child(n+4)]:border-t max-sm:[&>*:nth-child(4)]:border-l-0">
        {itens.map((i) => (
          <div key={i.rotulo} className="flex min-w-0 flex-col-reverse px-2 py-1.5 text-center">
            <dt className="truncate text-[10px] uppercase tracking-normal text-apoio sm:tracking-[0.08em]">{i.rotulo}</dt>
            <dd className="num">
              <span className={cn("text-base font-semibold", i.destaque && i.valor > 0 ? "text-limao" : "text-tatame")}>{i.valor}</span>
              <span className="ml-1 text-[11px] text-apoio">{pct(i.valor, i.base)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ── Detalhe ───────────────────────────────────────────────────── */

type FiltroEnvio = "todos" | "sem_resposta" | "responderam" | "falhas";
const FILTROS: { valor: FiltroEnvio; rotulo: string; filtro: (e: EnvioCampanha) => boolean }[] = [
  { valor: "todos", rotulo: "Todos", filtro: () => true },
  { valor: "sem_resposta", rotulo: "Sem resposta", filtro: (e) => e.status === "enviado" && !e.respondeu },
  { valor: "responderam", rotulo: "Responderam", filtro: (e) => e.respondeu },
  { valor: "falhas", rotulo: "Falhas", filtro: (e) => e.status === "falhou" },
];

function Detalhe({ id, aoSegundoContato }: { id: number; aoSegundoContato: (i: Inicial) => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: c, isPending, isError, error, refetch } = useCampanha(id);
  const reenviar = useReenviarFalhas();
  const [filtro, setFiltro] = useState<FiltroEnvio>("todos");
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);

  if (isPending) return <SkeletonLinhas linhas={6} altura="h-12" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;

  const semResposta = c.envios.filter((e) => e.status === "enviado" && !e.respondeu && e.leadId != null);
  const lista = c.envios.filter(FILTROS.find((f) => f.valor === filtro)!.filtro);

  async function enviarFila() {
    setErroEnvio(null);
    setProgresso("Enviando…");
    try {
      await enviarCampanha(id, (enviados, falhas, restantes) =>
        setProgresso(`${enviados} enviados${falhas ? ` · ${falhas} falharam` : ""}${restantes ? ` · faltam ${restantes}` : ""}`),
      );
    } catch (e) {
      setErroEnvio(e instanceof Error ? e.message : "O envio parou. Tente de novo.");
    } finally {
      setProgresso(null);
      qc.invalidateQueries({ queryKey: ["campanhas"] });
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => navigate("/campanhas")}
          aria-label="Voltar para as campanhas"
          className="-ml-3 flex size-11 shrink-0 items-center justify-center text-tatame"
        >
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <div className="min-w-0 flex-1 pt-2">
          <CabecaCampanha campanha={c} />
        </div>
      </div>

      <p className="whitespace-pre-wrap border-l-2 border-borda px-3 text-sm text-apoio">{c.corpo}</p>
      <Metricas resumo={c} />

      {(progresso || erroEnvio) && (
        <p role={erroEnvio ? "alert" : "status"} className={cn("border-l-2 px-3 text-sm", erroEnvio ? "border-alerta text-alerta" : "border-limao text-tatame")}>
          {erroEnvio ?? progresso}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {c.pendentes > 0 && (
          <button
            type="button"
            disabled={!!progresso}
            onClick={enviarFila}
            className="flex min-h-11 items-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-50"
          >
            <Icone icone={Send} className="size-4" />
            Enviar {c.pendentes} na fila
          </button>
        )}
        {c.falhas > 0 && (
          <button
            type="button"
            disabled={reenviar.isPending || !!progresso}
            onClick={() => reenviar.mutate(id, { onSuccess: () => qc.invalidateQueries({ queryKey: ["campanhas", id] }) })}
            className="flex min-h-11 items-center gap-2 border border-borda px-4 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame disabled:opacity-50"
          >
            <Icone icone={RotateCcw} className="size-4" />
            Pôr falhas na fila de novo
          </button>
        )}
        {semResposta.length > 0 && (
          <button
            type="button"
            onClick={() =>
              aoSegundoContato({
                nome: `${c.nome} · 2º contato`,
                leadIds: semResposta.map((e) => e.leadId!),
                origemId: c.id,
              })
            }
            className="flex min-h-11 items-center gap-2 border border-borda px-4 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame"
          >
            <Icone icone={MessageSquareReply} className="size-4" />
            Segundo contato ({semResposta.length} sem resposta)
          </button>
        )}
      </div>

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div role="group" aria-label="Filtrar destinatários" className="flex w-max border border-borda">
          {FILTROS.map((f) => {
            const ativo = f.valor === filtro;
            return (
              <button
                key={f.valor}
                type="button"
                aria-pressed={ativo}
                onClick={() => setFiltro(f.valor)}
                className={cn(
                  "flex min-h-11 items-center gap-2 px-3.5 text-[11px] font-semibold uppercase tracking-rotulo",
                  ativo ? "bg-tatame text-podio" : "text-apoio hover:text-tatame",
                )}
              >
                {f.rotulo}
                <span className={cn("num font-bold tracking-normal", ativo ? "text-podio" : "text-degrau-2")}>{c.envios.filter(f.filtro).length}</span>
              </button>
            );
          })}
        </div>
      </div>

      {lista.length === 0 ? (
        <Vazio>Ninguém aqui.</Vazio>
      ) : (
        <ul className="divide-y divide-borda border border-borda bg-superficie">
          {lista.map((e) => (
            <li key={e.id}>
              <Link
                to={`/conversas/${e.telefone}${e.leadId ? `?lead=${e.leadId}` : ""}`}
                className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-podio"
              >
                <span aria-hidden className="w-1 self-stretch" style={{ background: e.produtoCor ?? "transparent" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-tatame">{e.nome}</span>
                  <span className="num block truncate text-xs text-apoio">
                    {[e.produto, e.etapa ? (ROTULO_ETAPA[e.etapa as Etapa] ?? e.etapa) : null].filter(Boolean).join(" · ") || "Sem negócio"}
                    {e.erro && <span className="text-alerta"> · {e.erro}</span>}
                  </span>
                </span>
                <StatusEnvio envio={e} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusEnvio({ envio: e }: { envio: EnvioCampanha }) {
  const [icone, rotulo, cor] =
    e.status === "falhou"
      ? [TriangleAlert, "Falhou", "text-alerta"]
      : e.status === "pendente"
        ? [Send, "Na fila", "text-apoio"]
        : e.respondeu
          ? [MessageSquareReply, "Respondeu", "text-limao"]
          : e.lida
            ? [CheckCheck, "Lida", "text-[#8D86E0]"]
            : e.entregue
              ? [CheckCheck, "Entregue", "text-tatame"]
              : [Check, "Enviada", "text-apoio"];
  return (
    <span className={cn("flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-rotulo", cor)}>
      <Icone icone={icone} className="size-4" />
      <span className="hidden sm:inline">{rotulo}</span>
      <span className="sr-only sm:hidden">{rotulo}</span>
    </span>
  );
}

/* ── Nova campanha ─────────────────────────────────────────────── */

const FONTES: { valor: string; rotulo: string }[] = [
  { valor: "primeiro_nome", rotulo: "Primeiro nome" },
  { valor: "nome", rotulo: "Nome completo" },
  { valor: "organizacao", rotulo: "Organização" },
  { valor: "municipio", rotulo: "Município" },
  { valor: "produto", rotulo: "Produto" },
  { valor: "fixo", rotulo: "Texto fixo…" },
];

const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";

function NovaCampanha({ inicial, aoFechar }: { inicial: Inicial | null; aoFechar: () => void }) {
  const navigate = useNavigate();
  const modelos = useModelos(true);
  const { data: leads, isPending: carregandoLeads } = useLeads();
  const { data: produtos } = useProdutos();
  const criar = useCriarCampanha();

  const [passo, setPasso] = useState<1 | 2>(1);
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [modeloChave, setModeloChave] = useState("");
  const [fontes, setFontes] = useState<string[]>([]);
  const [fixos, setFixos] = useState<string[]>([]);
  const [selecionados, setSelecionados] = useState<Set<number>>(() => new Set(inicial?.leadIds ?? []));
  const [produto, setProduto] = useState("");
  const [etapa, setEtapa] = useState("");
  const [uf, setUf] = useState("");
  const [modalidade, setModalidade] = useState("");
  const [busca, setBusca] = useState("");
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const modelo = modelos.data?.find((m) => `${m.nome}|${m.idioma}` === modeloChave) ?? null;

  const comTelefone = useMemo(() => (leads ?? []).filter((l) => l.conversaWhatsapp ?? numeroWhatsapp(l.telefone)), [leads]);
  const compativeis = useMemo(() => {
    const t = normalizar(busca.trim());
    const produtoId = produto ? Number(produto) : null;
    return comTelefone.flatMap((l) => {
      const negocio = negocioDoLead(l, produtoId);
      if (produtoId != null && !negocio) return [];
      if (etapa && (etapa === "sem" ? negocio != null : negocio?.etapa !== etapa)) return [];
      if (uf && l.uf !== uf) return [];
      if (t && !normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.municipio ?? ""}`).includes(t)) return [];
      return [{ ...l, negocio }];
    });
  }, [comTelefone, produto, etapa, uf, busca]);
  const opcoesModalidadeLista = useMemo(
    () => opcoesModalidade(compativeis.map((l) => l.modalidade), modalidade),
    [compativeis, modalidade],
  );
  const filtrados = useMemo(
    () => compativeis.filter((l) => correspondeModalidade(l.modalidade, modalidade)),
    [compativeis, modalidade],
  );
  const todosMarcados = filtrados.length > 0 && filtrados.every((l) => selecionados.has(l.id));
  const produtoNome = produtos?.find((p) => String(p.id) === produto)?.nome ?? null;

  function escolherModelo(chave: string) {
    setModeloChave(chave);
    const m = modelos.data?.find((x) => `${x.nome}|${x.idioma}` === chave);
    setFontes(Array.from({ length: m?.variaveis ?? 0 }, (_, i) => (i === 0 ? "primeiro_nome" : "organizacao")));
    setFixos(Array.from({ length: m?.variaveis ?? 0 }, () => ""));
    if (!nome.trim() && m) setNome(m.nome.replace(/_/g, " "));
  }

  function alternar(id: number) {
    setSelecionados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function marcarTodos() {
    setSelecionados((s) => {
      const n = new Set(s);
      if (todosMarcados) filtrados.forEach((l) => n.delete(l.id));
      else filtrados.forEach((l) => n.size < MAX && n.add(l.id));
      return n;
    });
  }

  const variaveis: FonteVariavel[] = fontes.map((f, i) => (f === "fixo" ? (`fixo:${fixos[i]?.trim() ?? ""}` as FonteVariavel) : (f as FonteVariavel)));
  const variaveisOk = variaveis.every((v) => v !== "fixo:");
  const prontoPasso1 = !!modelo && nome.trim().length > 0 && variaveisOk;

  async function criarEEnviar() {
    if (!modelo) return;
    setErro(null);
    const produtoId = produto ? Number(produto) : null;
    const todosDoProduto = produtoId != null && (leads ?? [])
      .filter((lead) => selecionados.has(lead.id) && negocioDoLead(lead, produtoId) != null)
      .length === selecionados.size;
    const produtoCampanha = todosDoProduto ? produtoNome?.replace(/^Nuvox Federações$/, "Nuvox Sistemas") : null;
    try {
      const nova = await criar.mutateAsync({
        nome: nome.trim(),
        modelo: { nome: modelo.nome, idioma: modelo.idioma },
        variaveis: variaveis.map<FonteVariavel>((fonte) =>
          fonte === "produto" && produtoCampanha ? `fixo:${produtoCampanha}` : fonte,
        ),
        leadIds: [...selecionados],
        origemId: inicial?.origemId ?? null,
      });
      setProgresso(`0 de ${nova.destinatarios} enviados`);
      await enviarCampanha(nova.id, (enviados, falhas, restantes) =>
        setProgresso(`${enviados} de ${enviados + falhas + restantes} enviados${falhas ? ` · ${falhas} falharam` : ""}`),
      );
      aoFechar();
      navigate(`/campanhas/${nova.id}`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para criar a campanha.");
      setProgresso(null);
    }
  }

  const exemplo = modelo
    ? modelo.corpo.replace(/\{\{(\d+)\}\}/g, (_, n: string) => {
        const f = fontes[Number(n) - 1];
        if (f === "fixo") return fixos[Number(n) - 1] || "…";
        return `[${FONTES.find((x) => x.valor === f)?.rotulo ?? n}]`;
      })
    : "";

  return (
    <Dialog open onOpenChange={(v) => !v && !progresso && aoFechar()}>
      <DialogContent className="flex max-w-4xl flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>{inicial?.origemProspeccao ? "Campanha da prospecção" : inicial ? "Segundo contato" : "Nova campanha"}</DialogTitle>
        <DialogDescription>
          {passo === 1
            ? inicial?.origemProspeccao
              ? "O lead aprovado já está escolhido. Escolha o modelo aprovado pela Meta."
              : inicial
                ? `${inicial.leadIds.length} leads que não responderam já estão escolhidos. Escolha o modelo (de preferência outro texto).`
                : "Escolha o modelo aprovado pela Meta e de onde vem cada campo."
            : `Escolha quem recebe (até ${MAX}). Cada envio de modelo é cobrado pela Meta.`}
        </DialogDescription>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {passo === 1 ? (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Modelo</span>
                {modelos.isPending ? (
                  <p className="text-sm text-apoio">Buscando modelos na Meta…</p>
                ) : modelos.isError ? (
                  <p className="text-sm text-alerta">{modelos.error.message}</p>
                ) : !modelos.data.length ? (
                  <p className="border-l-2 border-alerta px-3 text-sm text-tatame">
                    Nenhum modelo aprovado ainda. Crie em WhatsApp Manager → Modelos de mensagem (categoria Marketing). Depois de aprovado, ele aparece aqui.
                  </p>
                ) : (
                  <select value={modeloChave} onChange={(e) => escolherModelo(e.target.value)} className={campo}>
                    <option value="">Escolha…</option>
                    {modelos.data.map((m) => (
                      <option key={`${m.nome}|${m.idioma}`} value={`${m.nome}|${m.idioma}`}>
                        {m.nome} ({m.idioma})
                      </option>
                    ))}
                  </select>
                )}
              </label>
              {modelo && (
                <>
                  {fontes.map((f, i) => (
                    <div key={i} className="grid gap-1.5 sm:grid-cols-[120px_1fr_1fr] sm:items-center">
                      <span className="rotulo">{`Campo {{${i + 1}}}`}</span>
                      <select
                        value={f}
                        onChange={(e) => setFontes((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
                        className={campo}
                        aria-label={`De onde vem o campo ${i + 1}`}
                      >
                        {FONTES.map((o) => (
                          <option key={o.valor} value={o.valor}>
                            {o.rotulo}
                          </option>
                        ))}
                      </select>
                      {f === "fixo" ? (
                        <input
                          value={fixos[i] ?? ""}
                          maxLength={200}
                          onChange={(e) => setFixos((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
                          placeholder="Texto igual para todos"
                          aria-label={`Texto fixo do campo ${i + 1}`}
                          className={campo}
                        />
                      ) : (
                        <span className="hidden text-xs text-apoio sm:block">Se o lead não tiver, vai um texto neutro.</span>
                      )}
                    </div>
                  ))}
                  <div>
                    <span className="rotulo">Prévia</span>
                    <p className="mt-1.5 whitespace-pre-wrap border border-borda bg-podio p-3 text-sm text-tatame">{exemplo}</p>
                  </div>
                </>
              )}
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Nome da campanha</span>
                <input value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: GovEscolar · prefeituras SC" className={campo} />
              </label>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <select value={produto} onChange={(e) => setProduto(e.target.value)} aria-label="Produto" className={campo}>
                  <option value="">Todos os produtos</option>
                  {produtos?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
                <select value={etapa} onChange={(e) => setEtapa(e.target.value)} aria-label="Etapa" className={campo}>
                  <option value="">Todas as etapas</option>
                  {COLUNAS.map((e) => (
                    <option key={e} value={e}>
                      {tituloEtapa(e, produtoNome, true)}
                    </option>
                  ))}
                  <option value="perdido">Perdido</option>
                  <option value="sem">Sem negócio</option>
                </select>
                <select value={uf} onChange={(e) => setUf(e.target.value)} aria-label="UF" className={campo}>
                  <option value="">Todas as UFs</option>
                  {UFS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <select value={modalidade} onChange={(e) => setModalidade(e.target.value)} aria-label="Modalidade" className={campo}>
                  <option value="">Todas as modalidades</option>
                  {opcoesModalidadeLista.map((o) => (
                    <option key={o.valor} value={o.valor}>
                      {o.rotulo} ({o.quantidade})
                    </option>
                  ))}
                </select>
                <label className="relative col-span-2 sm:col-span-4">
                  <span className="sr-only">Buscar</span>
                  <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
                  <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" className={cn(campo, "pl-9")} />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button type="button" onClick={marcarTodos} className="min-h-11 text-xs font-semibold uppercase tracking-rotulo text-tatame hover:text-limao">
                  {todosMarcados ? "Desmarcar os filtrados" : `Marcar os ${Math.min(filtrados.length, MAX)} filtrados`}
                </button>
                <span className="num text-xs text-apoio">
                  <span className={cn("font-semibold", selecionados.size > MAX ? "text-alerta" : "text-tatame")}>{selecionados.size}</span> escolhidos
                </span>
              </div>
              <div className="border border-borda">
                {carregandoLeads ? (
                  <div className="p-3">
                    <SkeletonLinhas linhas={5} altura="h-11" />
                  </div>
                ) : filtrados.length === 0 ? (
                  <p className="p-3 text-sm text-apoio">Nenhum lead com telefone nesse filtro.</p>
                ) : (
                  <ul className="divide-y divide-borda">
                    {filtrados.slice(0, 300).map((l) => (
                      <li key={l.id}>
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-superficie">
                          <input
                            type="checkbox"
                            checked={selecionados.has(l.id)}
                            onChange={() => alternar(l.id)}
                            className="size-5 shrink-0 accent-[#D4FF3D]"
                          />
                          <span aria-hidden className="w-1 self-stretch" style={{ background: l.negocio?.produtoCor ?? "transparent" }} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-tatame">{l.nome}</span>
                            <span className="num block truncate text-xs text-apoio">
                              {[l.organizacao, l.municipio && `${l.municipio}${l.uf ? `/${l.uf}` : ""}`, l.negocio ? ROTULO_ETAPA[l.negocio.etapa] : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          {l.conversaWhatsapp && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-rotulo text-limao">Já conversou</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>

        {(erro || progresso) && (
          <p role={erro ? "alert" : "status"} className={cn("mt-3 border-l-2 px-3 text-sm", erro ? "border-alerta text-alerta" : "border-limao text-tatame")}>
            {erro ?? progresso}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          {passo === 2 && (
            <button
              type="button"
              onClick={() => setPasso(1)}
              disabled={!!progresso}
              className="min-h-11 border border-borda px-4 text-xs font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame disabled:opacity-50"
            >
              Voltar
            </button>
          )}
          {passo === 1 && (
            <button
              type="button"
              onClick={aoFechar}
              className="min-h-11 border border-borda px-4 text-xs font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame"
            >
              Cancelar
            </button>
          )}
          {passo === 1 ? (
            <button
              type="button"
              disabled={!prontoPasso1}
              onClick={() => setPasso(2)}
              className="min-h-11 flex-1 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40"
            >
              Escolher leads
            </button>
          ) : (
            <button
              type="button"
              disabled={!prontoPasso1 || selecionados.size === 0 || selecionados.size > MAX || !!progresso}
              onClick={criarEEnviar}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40"
              title={!prontoPasso1 ? "Volte e escolha o modelo" : undefined}
            >
              <Icone icone={Send} className="size-4" />
              {progresso ? "Enviando…" : `Enviar para ${selecionados.size}`}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
