import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  FileText,
  MessageCircle,
  Mic,
  Paperclip,
  Phone,
  Plus,
  QrCode,
  Search,
  SendHorizontal,
  Trash2,
  TriangleAlert,
  UserPlus,
  UserRound,
  Zap,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLeads } from "@/hooks/useLeads";
import { useProdutoSelecionado, useProdutos } from "@/hooks/useProdutos";
import { Erro, SkeletonLinhas } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { PainelIntegracao } from "@/components/whatsapp/PainelIntegracao";
import { Avatar } from "@/components/whatsapp/Avatar";
import { FichaLead } from "@/components/whatsapp/FichaLead";
import { RespostasRapidas, preencherResposta } from "@/components/whatsapp/RespostasRapidas";
import { useRespostas } from "@/hooks/useFluxo";
import { AvisosCelular } from "@/components/whatsapp/AvisosCelular";
import { LinkWhatsapp } from "@/components/whatsapp/LinkWhatsapp";
import { RascunhoAtendimento } from "@/components/whatsapp/RascunhoAtendimento";
import { useLead } from "@/hooks/useLeads";
import {
  useContatoParaLead,
  useConversas,
  useEnviarMensagem,
  useEnviarMidia,
  useEnviarModelo,
  useMarcarLidas,
  useMensagens,
  useModelos,
} from "@/hooks/useWhatsapp";
import { Gravador } from "@/lib/gravador";
import { horario, normalizar, primeiroNome } from "@/lib/formato";
import { numeroWhatsapp } from "@/lib/telefone";
import type { ConversaWhatsapp, MensagemWhatsapp, ModeloWhatsapp } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const diaMes = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const diaSP = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** "14:32" se for hoje; "28/11" se for outro dia. */
const quandoCurto = (iso: string) => (diaSP(iso) === diaSP(new Date().toISOString()) ? horario(iso) : diaMes.format(new Date(iso)));

const ROTULO_TIPO: Record<string, string> = {
  image: "Imagem",
  video: "Vídeo",
  audio: "Áudio",
  voice: "Áudio",
  document: "Documento",
  sticker: "Figurinha",
  location: "Localização",
  contacts: "Contato",
  reaction: "Reação",
  order: "Pedido",
  system: "Aviso",
  unsupported: "Não suportado",
};

/** Texto da mensagem; mídia (ainda não baixada) aparece como "[Imagem] legenda". */
const conteudo = (tipo: string, texto: string | null) =>
  tipo === "text" || tipo === "button" || tipo === "interactive" || tipo === "template" || tipo === "menu"
    ? (texto ?? "")
    : `[${ROTULO_TIPO[tipo] ?? "Mensagem"}]${texto ? ` ${texto}` : ""}`;

const nomeDa = (c: ConversaWhatsapp) => c.leadNome ?? c.telefoneFormatado;

type Aba = "responder" | "andamento" | "todas";

const SETE_DIAS = 7 * 86_400_000;
/** Cliente falou por último (e a janela está aberta) ou há mensagens não lidas: é a sua vez. */
const paraResponder = (c: ConversaWhatsapp) => c.naoLidas > 0 || (c.ultimaDirecao === "entrada" && c.janelaAberta);
const ABAS: { valor: Aba; rotulo: string; filtro: (c: ConversaWhatsapp) => boolean }[] = [
  { valor: "responder", rotulo: "Responder", filtro: paraResponder },
  { valor: "andamento", rotulo: "Andamento", filtro: (c) => !paraResponder(c) && Date.now() - Date.parse(c.ultimaEm) < SETE_DIAS },
  { valor: "todas", rotulo: "Todas", filtro: () => true },
];
const lerAba = (v: string | null): Aba => (v === "andamento" || v === "todas" ? v : "responder");

/** Minutos até fechar a janela grátis (null se fechada). */
const minutosJanela = (c: ConversaWhatsapp) =>
  c.janelaAberta && c.janelaAteEm ? Math.max(0, Math.round((Date.parse(c.janelaAteEm) - Date.now()) / 60_000)) : null;
const tempoCurto = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`);

export default function Conversas() {
  const { telefone } = useParams<{ telefone?: string }>();
  const { data: conversas, isPending, isError, error, refetch } = useConversas();
  const { data: produtos } = useProdutos();
  const [busca, setBusca] = useState("");
  const [produto, selecionarProduto] = useProdutoSelecionado();
  const [params, setParams] = useSearchParams();
  const aba = lerAba(params.get("aba"));
  const semProduto = params.get("sem") === "1";
  const mudar = (chave: string, valor: string | null) =>
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        if (valor == null) novo.delete(chave);
        else novo.set(chave, valor);
        return novo;
      },
      { replace: true },
    );
  const [novaAberta, setNovaAberta] = useState(false);
  const [linkAberto, setLinkAberto] = useState(false);
  const [statusAberto, setStatusAberto] = useState(false);
  // Filtros vão junto quando abre uma conversa (não se perdem ao voltar).
  const { search } = useLocation();
  const filtrosNaUrl = new URLSearchParams(search);
  filtrosNaUrl.delete("lead");
  const sufixo = filtrosNaUrl.toString() ? `?${filtrosNaUrl}` : "";

  // Busca e produto primeiro; a aba por último, para as contagens refletirem os dois.
  const base = useMemo(() => {
    const termo = normalizar(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return (conversas ?? []).filter(
      (c) =>
        (semProduto ? c.produtoId == null : produto == null || c.produtoId === produto) &&
        (!termo ||
          normalizar(`${c.leadNome ?? ""} ${c.organizacao ?? ""} ${c.produto ?? ""}`).includes(termo) ||
          (digitos.length >= 4 && c.telefone.includes(digitos))),
    );
  }, [conversas, busca, produto, semProduto]);
  const contagem = useMemo(() => Object.fromEntries(ABAS.map((a) => [a.valor, base.filter(a.filtro).length])) as Record<Aba, number>, [base]);
  const filtradas = useMemo(() => base.filter(ABAS.find((a) => a.valor === aba)!.filtro), [base, aba]);
  // Fila de prioridade: o cliente está esperando e a janela grátis fecha em menos de 3 h.
  const urgentes = useMemo(
    () =>
      (conversas ?? [])
        .filter((c) => c.ultimaDirecao === "entrada" && (minutosJanela(c) ?? Infinity) < 180)
        .sort((a, b) => (minutosJanela(a) ?? 0) - (minutosJanela(b) ?? 0))
        .slice(0, 8),
    [conversas],
  );
  const rascunhos = useMemo(() => (conversas ?? []).filter((c) => c.rascunho), [conversas]);

  const aberta = conversas?.find((c) => c.telefone === telefone) ?? null;
  const pilulas = [
    { chave: "todos", nome: "Todos", cor: "#B5B5B0", ativo: produto == null && !semProduto, aoClicar: () => { mudar("sem", null); selecionarProduto(null); } },
    ...(produtos ?? []).map((p) => ({
      chave: String(p.id),
      nome: p.nome.replace(/^Nuvox\s+/, ""),
      cor: p.cor,
      ativo: produto === p.id && !semProduto,
      aoClicar: () => { mudar("sem", null); selecionarProduto(p.id); },
    })),
    { chave: "sem", nome: "Sem produto", cor: "#555555", ativo: semProduto, aoClicar: () => { selecionarProduto(null); mudar("sem", "1"); } },
  ];

  return (
    <div className="tela-chat -mx-4 -my-6 flex flex-col gap-3 p-2 sm:-mx-6 lg:-mx-10 lg:-my-10 lg:h-dvh lg:flex-row lg:p-3">
      {/* ── Lista ── */}
      <section aria-label="Conversas" className={cn("flex min-h-0 flex-col overflow-hidden rounded-[16px] bg-superficie lg:w-[380px] lg:shrink-0", telefone && "max-lg:hidden")}>
        <div className="flex items-center gap-2 px-4 pb-3 pt-4 sm:px-5">
          <h1 className="min-w-0 flex-1 truncate font-titulo text-[16px] text-tatame">Conversas</h1>
          <button type="button" onClick={() => setStatusAberto(true)} aria-label="Status do WhatsApp" title="Status do WhatsApp" className={botaoIcone}>
            <Icone icone={Activity} className="size-[18px]" />
          </button>
          <button type="button" onClick={() => setLinkAberto(true)} aria-label="Link e QR Code do WhatsApp" title="Link e QR Code" className={botaoIcone}>
            <Icone icone={QrCode} className="size-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => setNovaAberta(true)}
            className="flex h-10 items-center gap-1.5 rounded-[12px] bg-limao px-3 text-[13px] font-bold text-podio hover:bg-[#c4ef2d]"
          >
            <Icone icone={Plus} className="size-4" strokeWidth={3} />
            Nova
          </button>
        </div>

        <div role="tablist" aria-label="Situação" className="mx-4 grid grid-cols-3 gap-1 rounded-[12px] bg-podio p-1 sm:mx-5">
          {ABAS.map((a) => {
            const ativo = a.valor === aba;
            return (
              <button
                key={a.valor}
                type="button"
                role="tab"
                aria-selected={ativo}
                onClick={() => mudar("aba", a.valor)}
                className={cn(
                  "flex min-h-10 items-center justify-center gap-1.5 rounded-[9px] px-1 text-[13px] font-semibold transition-colors",
                  ativo ? "bg-tatame text-podio" : "text-apoio hover:text-tatame",
                )}
              >
                <span className="truncate">{a.rotulo}</span>
                <span
                  className={cn(
                    "num rounded-[8px] px-1.5 text-[11px] font-bold",
                    ativo ? "bg-limao text-podio" : a.valor === "responder" && contagem.responder > 0 ? "bg-limao/15 text-limao" : "bg-[#1C1C1C] text-apoio",
                  )}
                >
                  {contagem[a.valor]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 px-4 pb-2 pt-3 sm:px-5">
          <label className="flex min-h-11 items-center gap-2.5 rounded-[12px] bg-podio px-3.5">
            <Icone icone={Search} className="size-4 shrink-0 text-apoio" />
            <span className="sr-only">Buscar conversa</span>
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar nome, clube ou telefone"
              className="min-w-0 flex-1 bg-transparent text-sm text-tatame placeholder:text-apoio focus:outline-none"
            />
          </label>
          <div role="group" aria-label="Filtrar por produto" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
            {pilulas.map((p) => (
              <button
                key={p.chave}
                type="button"
                aria-pressed={p.ativo}
                onClick={p.aoClicar}
                className={cn(
                  "flex min-h-8 shrink-0 items-center gap-1.5 rounded-[999px] border px-3 text-xs font-semibold transition-colors",
                  p.ativo ? "border-tatame bg-tatame text-podio" : "border-borda text-tatame hover:border-apoio",
                )}
              >
                <span aria-hidden className="size-2 rounded-[999px]" style={{ background: p.cor }} />
                {p.nome}
              </button>
            ))}
          </div>
        </div>

        {urgentes.length > 0 && (
          <div className="mx-4 mb-2 rounded-[12px] border border-[#3A2A22] bg-[#1A1411] p-3 sm:mx-5">
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.1em] text-alerta">Responda antes de fechar a janela</p>
            <ul className="flex gap-3 overflow-x-auto">
              {urgentes.map((c) => (
                <li key={c.telefone} className="shrink-0">
                  <Link to={`/conversas/${c.telefone}${sufixo}`} className="flex w-16 flex-col items-center gap-1 text-center">
                    <Avatar nome={nomeDa(c)} cor={c.produtoCor} alerta />
                    <span className="w-full truncate text-[11px] font-semibold text-tatame">{primeiroNome(nomeDa(c))}</span>
                    <span className="num text-[11px] text-alerta">{tempoCurto(minutosJanela(c) ?? 0)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {rascunhos.length > 0 && (
          <div className="mx-4 mb-2 rounded-[12px] border border-borda bg-podio p-3 sm:mx-5">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-limao">Rascunhos do Grok Bot</p>
            <ul className="flex flex-col gap-0.5">
              {rascunhos.slice(0, 8).map((c) => (
                <li key={c.telefone}>
                  <Link
                    to={`/conversas/${c.telefone}${sufixo}`}
                    className="flex min-h-11 items-center gap-2 rounded-[10px] px-1 text-sm hover:bg-[#1C2214]"
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold text-tatame">{nomeDa(c)}</span>
                    <span className="shrink-0 text-[11px] font-bold text-limao">Aprovar</span>
                  </Link>
                </li>
              ))}
            </ul>
            {rascunhos.length > 8 && <p className="mt-1 text-xs text-apoio">E mais {rascunhos.length - 8}.</p>}
          </div>
        )}

        <AvisosCelular faixa className="mx-4 mb-2 sm:mx-5" />

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {isPending ? (
            <div className="p-3">
              <SkeletonLinhas linhas={6} altura="h-14" />
            </div>
          ) : isError ? (
            <div className="p-3">
              <Erro mensagem={error.message} aoTentar={() => refetch()} />
            </div>
          ) : conversas.length === 0 ? (
            <p className="p-4 text-sm text-apoio">Nenhuma conversa ainda. Quando alguém escrever para o WhatsApp da Nuvox, aparece aqui.</p>
          ) : filtradas.length === 0 ? (
            <p className="p-4 text-sm text-apoio">{aba === "responder" ? "Tudo respondido por aqui. 👊" : "Nenhuma conversa com esse filtro."}</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {filtradas.map((c) => (
                <li key={c.telefone}>
                  <ItemConversa conversa={c} ativa={c.telefone === telefone} sufixo={sufixo} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* ── Conversa + ficha ── */}
      {telefone ? (
        <Conversa key={telefone} telefone={telefone} conversa={aberta} carregandoLista={isPending} />
      ) : (
        <div className="hidden min-w-0 flex-1 items-center justify-center rounded-[16px] bg-superficie p-6 text-sm text-apoio lg:flex">
          Escolha uma conversa na lista.
        </div>
      )}

      <NovaConversa aberta={novaAberta} aoMudar={setNovaAberta} sufixo={sufixo} />
      <LinkWhatsapp aberto={linkAberto} aoMudar={setLinkAberto} />
      <Dialog open={statusAberto} onOpenChange={setStatusAberto}>
        <DialogContent className="max-w-2xl overflow-y-auto p-0">
          <DialogTitle className="sr-only">Status do WhatsApp</DialogTitle>
          <DialogDescription className="sr-only">Situação da ligação com a Meta, menu automático e avisos.</DialogDescription>
          <PainelIntegracao aberto={statusAberto} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

const botaoIcone =
  "flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-borda text-tatame hover:border-tatame focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao";

/** Escolher um lead (por nome, organização ou telefone) e abrir a conversa com ele no CRM. */
function NovaConversa({ aberta, aoMudar, sufixo }: { aberta: boolean; aoMudar: (v: boolean) => void; sufixo: string }) {
  const navigate = useNavigate();
  const { data: leads, isPending, isError, error } = useLeads();
  const [termo, setTermo] = useState("");

  const resultados = useMemo(() => {
    const t = normalizar(termo.trim());
    const d = termo.replace(/\D/g, "");
    return (leads ?? [])
      .filter(
        (l) =>
          !t ||
          normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.municipio ?? ""}`).includes(t) ||
          (d.length >= 4 && (l.telefone ?? "").replace(/\D/g, "").includes(d)),
      )
      .slice(0, 40);
  }, [leads, termo]);

  function abrir(id: number, numero: string) {
    aoMudar(false);
    setTermo("");
    const extra = sufixo ? `&${sufixo.slice(1)}` : "";
    navigate(`/conversas/${numero}?lead=${id}${extra}`);
  }

  return (
    <Dialog open={aberta} onOpenChange={aoMudar}>
      <DialogContent className="max-w-lg p-5 sm:p-6">
        <DialogTitle>Nova conversa</DialogTitle>
        <DialogDescription>Escolha o lead. Se ele ainda não conversou com a Nuvox, você inicia com um modelo aprovado.</DialogDescription>
        <label className="relative mt-4 block">
          <span className="sr-only">Buscar lead</span>
          <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
          <input
            autoFocus
            type="search"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder="Nome, organização, cidade ou telefone"
            className="min-h-11 w-full border border-borda bg-podio pl-9 pr-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none"
          />
        </label>
        <div className="mt-3 max-h-[55vh] overflow-y-auto border border-borda">
          {isPending ? (
            <div className="p-3">
              <SkeletonLinhas linhas={5} altura="h-11" />
            </div>
          ) : isError ? (
            <p className="p-3 text-sm text-alerta">{error.message}</p>
          ) : resultados.length === 0 ? (
            <p className="p-3 text-sm text-apoio">Nenhum lead encontrado.</p>
          ) : (
            <ul className="divide-y divide-borda">
              {resultados.map((l) => {
                const numero = l.conversaWhatsapp ?? numeroWhatsapp(l.telefone);
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      disabled={!numero}
                      onClick={() => numero && abrir(l.id, numero)}
                      className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-superficie disabled:opacity-50"
                    >
                      <span aria-hidden className="w-1 self-stretch" style={{ background: l.negocio?.produtoCor ?? "transparent" }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-tatame">{l.nome}</span>
                        <span className="num block truncate text-xs text-apoio">
                          {[l.organizacao, numero ? l.telefone : "sem telefone"].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {l.conversaWhatsapp && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-rotulo text-limao">Conversa</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ItemConversa({ conversa: c, ativa, sufixo }: { conversa: ConversaWhatsapp; ativa: boolean; sufixo: string }) {
  const previa = conteudo(c.ultimoTipo, c.ultimoTexto);
  const min = minutosJanela(c);
  const urgente = min != null && min < 180 && c.ultimaDirecao === "entrada";
  return (
    <Link
      to={`/conversas/${c.telefone}${sufixo}`}
      aria-current={ativa ? "page" : undefined}
      title={[c.organizacao, c.produto].filter(Boolean).join(" · ") || undefined}
      className={cn(
        "flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors hover:bg-[#1A1A1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-limao",
        ativa && "bg-[#1F1F1F]",
      )}
    >
      <Avatar nome={nomeDa(c)} cor={c.produtoCor} alerta={urgente} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("truncate text-[15px] text-tatame", c.naoLidas > 0 ? "font-bold" : "font-semibold")}>{nomeDa(c)}</span>
          <span className={cn("num ml-auto shrink-0 text-xs", c.naoLidas > 0 ? "text-limao" : "text-apoio")}>{quandoCurto(c.ultimaEm)}</span>
        </span>
        {c.organizacao && <span className="block truncate text-xs text-apoio">{c.organizacao}</span>}
        <span className="mt-0.5 flex items-center gap-2">
          <span className={cn("truncate text-[13px]", c.naoLidas > 0 ? "text-tatame" : "text-apoio")}>
            {c.ultimaDirecao === "saida" ? "Você: " : ""}
            {previa || "—"}
          </span>
          {c.rascunho && (
            <span className="shrink-0 rounded-[999px] bg-limao/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-limao">
              <span className="sr-only">Rascunho do Grok Bot pendente. </span>
              Rascunho
            </span>
          )}
          {c.naoLidas > 0 && (
            <span className="num ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[999px] bg-limao px-1.5 text-[11px] font-bold text-podio">
              <span className="sr-only">Não lidas: </span>
              {c.naoLidas}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}

function Conversa({
  telefone,
  conversa,
  carregandoLista,
}: {
  telefone: string;
  conversa: ConversaWhatsapp | null;
  carregandoLista: boolean;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: mensagens, isPending, isError, error, refetch } = useMensagens(telefone);
  const marcar = useMarcarLidas();
  const fimRef = useRef<HTMLDivElement>(null);
  const [fichaAberta, setFichaAberta] = useState(false);
  // Veio do botão de WhatsApp de um lead (?lead=ID): usa o nome dele enquanto não há conversa.
  const leadDaUrl = Number(params.get("lead")) || null;
  const leadId = conversa?.leadId ?? leadDaUrl;
  const lead = useLead(!conversa && leadDaUrl ? leadDaUrl : null);

  // Abriu a conversa: marca as recebidas como vistas.
  const naoLidas = conversa?.naoLidas ?? 0;
  useEffect(() => {
    if (naoLidas > 0 && !marcar.isPending) marcar.mutate(telefone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telefone, naoLidas]);

  // Desce até a última mensagem quando chega ou sai uma nova.
  const total = mensagens?.length ?? 0;
  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: "end" });
  }, [total]);

  const janelaAberta = conversa?.janelaAberta ?? false;
  const min = conversa ? minutosJanela(conversa) : null;
  const telefoneFormatado = formatarTelefone(telefone);
  const nome = conversa ? nomeDa(conversa) : (lead.data?.nome ?? (carregandoLista ? "" : telefoneFormatado));
  const situacao =
    min != null
      ? { texto: `Janela grátis por mais ${tempoCurto(min)}`, cor: min < 180 ? "text-alerta" : "text-limao" }
      : { texto: "Janela fechada · só com modelo aprovado", cor: "text-apoio" };
  const ficha = <FichaLead leadId={leadId} nomeConversa={nome} telefone={conversa?.telefoneFormatado ?? telefoneFormatado} />;

  return (
    <>
      <section aria-label={`Conversa com ${nome}`} className="flex min-h-[calc(100dvh-5rem)] min-w-0 flex-1 flex-col overflow-hidden rounded-[16px] bg-superficie lg:min-h-0">
        <header className="flex items-center gap-3 border-b border-borda px-3 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => {
              const p = new URLSearchParams(params);
              p.delete("lead");
              navigate(`/conversas${p.toString() ? `?${p}` : ""}`);
            }}
            className="-ml-1 flex size-11 shrink-0 items-center justify-center text-tatame lg:hidden"
            aria-label="Voltar para as conversas"
          >
            <Icone icone={ArrowLeft} className="size-5" />
          </button>
          <Avatar nome={nome || "?"} cor={conversa?.produtoCor} tamanho="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-tatame">{nome}</p>
            <p className={cn("num truncate text-xs", situacao.cor)}>{situacao.texto}</p>
          </div>
          <button
            type="button"
            onClick={() => setFichaAberta(true)}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-[12px] border border-borda px-3 text-[13px] font-semibold text-tatame hover:border-tatame xl:hidden"
          >
            <Icone icone={UserRound} className="size-4" />
            Ficha
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-5" aria-live="polite">
          {isPending ? (
            <SkeletonLinhas linhas={5} altura="h-10" />
          ) : isError ? (
            <Erro mensagem={error.message} aoTentar={() => refetch()} />
          ) : mensagens.length === 0 ? (
            <p className="text-sm text-apoio">Ainda não há mensagens com esse número.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {mensagens.map((m, i) => {
                const anterior = mensagens[i - 1];
                const novoDia = !anterior || diaSP(anterior.criadoEm) !== diaSP(m.criadoEm);
                return (
                  <li key={m.id} className="flex flex-col">
                    {novoDia && (
                      <span className="num mx-auto my-2 rounded-[999px] bg-[#1C1C1C] px-3 py-1 text-[11px] text-apoio">
                        {diaSP(m.criadoEm) === diaSP(new Date().toISOString()) ? "Hoje" : diaMes.format(new Date(m.criadoEm))}
                      </span>
                    )}
                    <Balao mensagem={m} />
                  </li>
                );
              })}
            </ol>
          )}
          <div ref={fimRef} />
        </div>

        {conversa?.rascunho && <RascunhoAtendimento telefone={telefone} rascunho={conversa.rascunho} janelaAberta={janelaAberta} />}

        {/* Resposta: livre na janela de 24 h; fora dela, só com modelo aprovado */}
        {janelaAberta ? (
          <Composer telefone={telefone} produtoId={conversa?.produtoId ?? null} nome={conversa?.leadNome ?? null} />
        ) : (
          <IniciarConversa telefone={telefone} leadId={leadId} nome={nome} jaConversou={!!conversa} />
        )}
      </section>

      {/* Ficha do lead: painel fixo nas telas largas; nas outras, abre pelo botão "Ficha" */}
      <aside aria-label="Ficha do lead" className="hidden w-[320px] shrink-0 overflow-y-auto rounded-[16px] bg-superficie px-5 py-6 xl:block">
        {ficha}
      </aside>
      <Dialog open={fichaAberta} onOpenChange={setFichaAberta}>
        <DialogContent className="max-w-sm overflow-y-auto p-5">
          <DialogTitle className="sr-only">Ficha do lead</DialogTitle>
          <DialogDescription className="sr-only">Dados, etapa, tarefa e histórico do lead.</DialogDescription>
          {ficha}
        </DialogContent>
      </Dialog>
    </>
  );
}

const ROTULO_STATUS: Record<MensagemWhatsapp["status"], string> = {
  recebida: "Recebida",
  enviada: "Enviada",
  entregue: "Entregue",
  lida: "Lida",
  falhou: "Não enviada",
};

function Balao({ mensagem: m }: { mensagem: MensagemWhatsapp }) {
  const minha = m.direcao === "saida";
  const icone = m.status === "falhou" ? TriangleAlert : m.status === "enviada" ? Check : CheckCheck;
  return (
    <div
      className={cn(
        "max-w-[85%] rounded-[16px] px-3.5 py-2.5 sm:max-w-[70%]",
        minha ? "self-end rounded-br-[6px] bg-limao text-podio" : "self-start rounded-bl-[6px] bg-[#232323] text-tatame",
        m.status === "falhou" && "ring-1 ring-alerta",
      )}
    >
      {minha && m.origem === "agente" && <p className="mb-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-podio/70">Grok Bot</p>}
      <MidiaWhatsapp mensagem={m} />
      {m.temMidia
        ? m.texto && m.tipo !== "document" && <p className="mt-1 whitespace-pre-wrap break-words text-sm"><TextoComLinks texto={m.texto} /></p>
        : m.tipo === "contacts" && m.texto
          ? <CartoesContato texto={m.texto} mensagemId={m.id} />
          : <p className="whitespace-pre-wrap break-words text-sm"><TextoComLinks texto={conteudo(m.tipo, m.texto)} /></p>}
      <p className={cn("num mt-1 flex items-center justify-end gap-1 text-[10px]", minha ? "text-podio/60" : "text-apoio")}>
        {horario(m.criadoEm)}
        {minha && (
          <>
            <Icone icone={icone} className={cn("size-3", m.status === "lida" && "text-roxo", m.status === "falhou" && "text-alerta")} />
            <span className="sr-only">{ROTULO_STATUS[m.status]}</span>
          </>
        )}
      </p>
      {m.erro && <p className="mt-1 text-[11px] text-alerta">{m.erro}</p>}
    </div>
  );
}

/** Links (http/https) dentro da mensagem ficam clicáveis. */
function TextoComLinks({ texto }: { texto: string }) {
  const partes = texto.split(/(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"])/g);
  return (
    <>
      {partes.map((parte, i) =>
        i % 2 === 1 ? (
          <a key={i} href={parte} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
            {parte}
          </a>
        ) : (
          parte
        ),
      )}
    </>
  );
}

/** Botão "Virar lead" do cartão de contato. */
function VirarLead({ telefone, mensagemId, indice }: { telefone: string; mensagemId: number; indice: number }) {
  const criar = useContatoParaLead(telefone);
  if (criar.data) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <span className="font-semibold">{criar.data.jaExistia ? "Já é lead." : "Lead criado!"}</span>
        <Link to={`/leads?editar=${criar.data.leadId}`} className="flex min-h-11 items-center underline underline-offset-2">
          Abrir lead
        </Link>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        disabled={criar.isPending}
        onClick={() => criar.mutate({ mensagemId, indice })}
        className="flex min-h-11 items-center gap-2 border border-current px-3 text-[11px] font-semibold uppercase tracking-rotulo disabled:opacity-40"
      >
        <Icone icone={UserPlus} className="size-4" />
        {criar.isPending ? "Criando…" : "Virar lead"}
      </button>
      {criar.isError && <p role="alert" className="mt-1 text-xs text-alerta">{criar.error.message}</p>}
    </div>
  );
}

const ehTelefone = (l: string) => /^\+?[\d\s().-]{8,}$/.test(l);

/** Contato compartilhado no WhatsApp: nome, telefones (abrir conversa ou ligar), e-mails e empresa. */
function CartoesContato({ texto, mensagemId }: { texto: string; mensagemId: number }) {
  const { telefone } = useParams();
  return (
    <div className="flex min-w-56 flex-col gap-2">
      {texto.split(/\n{2,}/).map((bloco, i) => {
        const [nome, ...resto] = bloco.split("\n");
        const telefones = resto.filter(ehTelefone);
        const emails = resto.filter((l) => l.includes("@"));
        const outros = resto.filter((l) => !ehTelefone(l) && !l.includes("@"));
        return (
          <div key={i} className="flex flex-col gap-1.5 border-l-2 border-current/40 pl-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Icone icone={UserRound} className="size-4 shrink-0" />
              {nome}
            </p>
            {outros.map((o) => (
              <p key={o} className="text-xs opacity-75">{o}</p>
            ))}
            {emails.map((e) => (
              <a key={e} href={`mailto:${e}`} className="break-all text-sm underline underline-offset-2">{e}</a>
            ))}
            {telefones.map((t) => {
              const numero = numeroWhatsapp(t);
              return (
                <div key={t} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="num text-sm">{t}</span>
                  {numero && (
                    <Link to={`/conversas/${numero}`} className="flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-2">
                      <Icone icone={MessageCircle} className="size-4" />
                      Abrir conversa
                    </Link>
                  )}
                  <a href={`tel:${t.replace(/[^\d+]/g, "")}`} className="flex min-h-11 items-center gap-1 text-sm underline underline-offset-2">
                    <Icone icone={Phone} className="size-4" />
                    Ligar
                  </a>
                </div>
              );
            })}
            <VirarLead telefone={telefone ?? ""} mensagemId={mensagemId} indice={i} />
          </div>
        );
      })}
    </div>
  );
}

function MidiaWhatsapp({ mensagem }: { mensagem: MensagemWhatsapp }) {
  const { telefone } = useParams();
  const [indisponivel, setIndisponivel] = useState(false);
  if (!mensagem.temMidia || !telefone) return null;
  const src = `/api/whatsapp/conversas/${encodeURIComponent(telefone)}/midias/${mensagem.id}`;
  if (indisponivel) return <p className="text-sm opacity-70">Mídia indisponível (a Meta guarda os arquivos por um tempo limitado).</p>;
  const erro = () => setIndisponivel(true);
  switch (mensagem.tipo) {
    case "image":
    case "sticker":
      return (
        <a href={src} target="_blank" rel="noopener noreferrer" className="block">
          <img
            src={src}
            alt={mensagem.texto || (mensagem.tipo === "sticker" ? "Figurinha" : "Foto")}
            loading="lazy"
            className={cn("w-auto object-contain", mensagem.tipo === "sticker" ? "max-h-32" : "max-h-80")}
            onError={erro}
          />
        </a>
      );
    case "audio":
      return <audio src={src} controls preload="none" aria-label="Áudio" className="w-64 max-w-full" onError={erro} />;
    case "video":
      return <video src={src} controls preload="none" aria-label="Vídeo" className="max-h-80 max-w-full" onError={erro} />;
    case "document":
      return (
        <a href={src} download className="flex min-h-11 items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline">
          <Icone icone={FileText} className="size-5 shrink-0" />
          <span className="truncate">{mensagem.texto || "Documento"}</span>
        </a>
      );
    default:
      return null;
  }
}

/** Formata o número da Meta (5549999999999) para exibir: (49) 99999-9999. */
function formatarTelefone(waId: string): string {
  if (!waId.startsWith("55")) return `+${waId}`;
  const d = waId.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `+${waId}`;
}

const TIPOS_ANEXO =
  "image/jpeg,image/png,audio/*,video/mp4,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx";

const botaoQuadrado =
  "flex size-11 shrink-0 items-center justify-center rounded-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao disabled:opacity-40";

/** Campo de resposta: texto, anexo e áudio gravado no próprio CRM. */
function Composer({ telefone, produtoId, nome }: { telefone: string; produtoId: number | null; nome: string | null }) {
  const [respostas, setRespostas] = useState(false);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  // Até 3 respostas rápidas do produto da conversa (ou gerais), em pílulas acima do campo.
  const { data: todasRespostas } = useRespostas(true);
  const sugestoes = (todasRespostas ?? []).filter((r) => r.produtoId == null || r.produtoId === produtoId).slice(0, 3);
  const inserir = (t: string) => {
    setTexto((atual) => (atual.trim() ? `${atual.trimEnd()}\n${t}` : t));
    requestAnimationFrame(() => campoRef.current?.focus());
  };
  const enviar = useEnviarMensagem(telefone);
  const enviarMidia = useEnviarMidia(telefone);
  const [texto, setTexto] = useState("");
  const [gravando, setGravando] = useState(false);
  const [convertendo, setConvertendo] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const gravador = useRef<Gravador | null>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!gravando) return;
    setSegundos(0);
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [gravando]);
  // Saiu da conversa no meio da gravação: desliga o microfone.
  useEffect(() => () => gravador.current?.cancelar(), []);

  const ocupado = enviar.isPending || enviarMidia.isPending || convertendo;
  const erro = erroLocal ?? (enviar.isError ? enviar.error.message : enviarMidia.isError ? enviarMidia.error.message : null);

  function mandarTexto(e?: FormEvent) {
    e?.preventDefault();
    const t = texto.trim();
    if (!t || ocupado) return;
    enviar.mutate(t, { onSuccess: () => setTexto("") });
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Ctrl/⌘ + Enter envia (Enter sozinho pula linha, como no celular).
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) mandarTexto();
  }

  async function comecarGravacao() {
    setErroLocal(null);
    if (!Gravador.suportado()) return setErroLocal("Este navegador não permite gravar áudio.");
    const g = new Gravador();
    try {
      await g.iniciar();
      gravador.current = g;
      setGravando(true);
    } catch {
      setErroLocal("Não deu para usar o microfone. Libere o acesso ao microfone para o CRM no navegador.");
    }
  }

  function cancelarGravacao() {
    gravador.current?.cancelar();
    gravador.current = null;
    setGravando(false);
  }

  async function enviarGravacao() {
    const g = gravador.current;
    if (!g) return;
    setGravando(false);
    setConvertendo(true);
    try {
      const mp3 = await g.parar();
      gravador.current = null;
      setConvertendo(false);
      enviarMidia.mutate({ arquivo: new File([mp3], `audio-${Date.now()}.mp3`, { type: "audio/mpeg" }) });
    } catch {
      setConvertendo(false);
      setErroLocal("Não deu para preparar o áudio. Tente gravar de novo.");
    }
  }

  function escolherArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    setErroLocal(null);
    enviarMidia.mutate({ arquivo, legenda: texto.trim() || undefined }, { onSuccess: () => setTexto("") });
    if (arquivoRef.current) arquivoRef.current.value = "";
  }

  const mmss = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;

  return (
    <>
    <form onSubmit={mandarTexto} className="px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
      {sugestoes.length > 0 && !gravando && (
        <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1">
          {sugestoes.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => inserir(preencherResposta(r.texto, nome))}
              className="flex min-h-8 shrink-0 items-center gap-1.5 rounded-[999px] border border-borda px-3 text-xs text-apoio hover:border-apoio hover:text-tatame"
            >
              <Icone icone={Zap} className="size-3 text-limao" />
              {r.titulo}
            </button>
          ))}
        </div>
      )}
      {erro && (
        <p role="alert" className="mb-2 border-l-2 border-alerta px-2 text-xs text-alerta">
          {erro}
        </p>
      )}
      {(enviarMidia.isPending || convertendo) && (
        <p role="status" className="mb-2 px-1 text-xs text-apoio">
          {convertendo ? "Preparando o áudio…" : "Enviando…"}
        </p>
      )}

      {gravando ? (
        <div className="flex items-center gap-2">
          <button type="button" onClick={cancelarGravacao} aria-label="Descartar áudio" className={cn(botaoQuadrado, "border border-borda text-apoio hover:text-alerta")}>
            <Icone icone={Trash2} className="size-5" />
          </button>
          <p className="num flex min-h-11 flex-1 items-center gap-2 border border-alerta px-3 text-sm text-tatame" aria-live="polite">
            <span aria-hidden className="size-2.5 animate-pulse bg-alerta" />
            Gravando {mmss}
          </p>
          <button type="button" onClick={enviarGravacao} aria-label="Enviar áudio" className={cn(botaoQuadrado, "bg-limao text-podio hover:bg-[#c4ef2d]")}>
            <Icone icone={SendHorizontal} className="size-5" />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 rounded-[16px] bg-podio p-1.5">
          <input
            ref={arquivoRef}
            type="file"
            accept={TIPOS_ANEXO}
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => escolherArquivo(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => arquivoRef.current?.click()}
            disabled={ocupado}
            aria-label="Anexar foto, vídeo ou documento"
            title="Anexar (o texto digitado vira a legenda)"
            className={cn(botaoQuadrado, "text-apoio hover:text-tatame")}
          >
            <Icone icone={Paperclip} className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => setRespostas(true)}
            disabled={ocupado}
            aria-label="Respostas rápidas"
            title="Respostas rápidas"
            className={cn(botaoQuadrado, "text-apoio hover:text-limao")}
          >
            <Icone icone={Zap} className="size-5" />
          </button>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Mensagem</span>
            <textarea
              ref={campoRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={aoTeclar}
              rows={1}
              maxLength={4096}
              placeholder="Mensagem"
              className="block max-h-40 min-h-11 w-full resize-none bg-transparent px-2 py-2.5 text-sm text-tatame placeholder:text-apoio focus:outline-none"
            />
          </label>
          {texto.trim() ? (
            <button type="submit" disabled={ocupado} aria-label="Enviar" className={cn(botaoQuadrado, "bg-limao text-podio hover:bg-[#c4ef2d]")}>
              <Icone icone={SendHorizontal} className="size-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={comecarGravacao}
              disabled={ocupado}
              aria-label="Gravar áudio"
              className={cn(botaoQuadrado, "bg-limao text-podio hover:bg-[#c4ef2d]")}
            >
              <Icone icone={Mic} className="size-5" />
            </button>
          )}
        </div>
      )}
    </form>
    {/* Fora do <form>: os eventos do diálogo (portal) sobem pela árvore do React e enviariam a mensagem */}
    <RespostasRapidas
      aberto={respostas}
      aoMudar={setRespostas}
      produtoId={produtoId}
      nome={nome}
      aoEscolher={(t) => {
        setTexto((atual) => (atual.trim() ? `${atual.trimEnd()}\n${t}` : t));
        requestAnimationFrame(() => campoRef.current?.focus());
      }}
    />
    </>
  );
}

/** Fora da janela de 24 h (ou primeira mensagem): só com modelo aprovado pela Meta. */
function IniciarConversa({
  telefone,
  leadId,
  nome,
  jaConversou,
}: {
  telefone: string;
  leadId: number | null;
  nome: string;
  jaConversou: boolean;
}) {
  const navigate = useNavigate();
  const modelos = useModelos(true);
  const enviar = useEnviarModelo(telefone);
  const [escolhido, setEscolhido] = useState<ModeloWhatsapp | null>(null);
  const [valores, setValores] = useState<string[]>([]);
  const primeiroNome = nome.split(" ")[0] ?? "";

  function escolher(m: ModeloWhatsapp | null) {
    setEscolhido(m);
    // {{1}} costuma ser o nome do contato: já vem preenchido.
    setValores(m ? Array.from({ length: m.variaveis }, (_, i) => (i === 0 && /^\D/.test(primeiroNome) ? primeiroNome : "")) : []);
    enviar.reset();
  }

  const previa = escolhido?.corpo.replace(/\{\{(\d+)\}\}/g, (_, n) => valores[Number(n) - 1] || `{{${n}}}`) ?? "";
  const completo = !!escolhido && valores.every((v) => v.trim());

  return (
    <div className="flex flex-col gap-3 border-t border-borda p-3">
      <p className="flex items-start gap-2 text-xs text-apoio">
        <Icone icone={Clock3} className="mt-px size-3.5 shrink-0" />
        {jaConversou
          ? "Passaram 24 horas desde a última mensagem do cliente. Para chamar de novo, a Meta exige um modelo aprovado."
          : "Para iniciar a conversa, a Meta exige um modelo de mensagem aprovado. Quando o cliente responder, a conversa fica livre por 24 horas (texto, áudio e arquivos)."}
      </p>

      {modelos.isPending ? (
        <SkeletonLinhas linhas={2} altura="h-11" />
      ) : modelos.isError ? (
        <p role="alert" className="border-l-2 border-alerta px-2 text-xs text-alerta">
          {modelos.error.message}
        </p>
      ) : modelos.data.length === 0 ? (
        <p className="border-l-2 border-borda px-2 text-xs text-tatame">
          Nenhum modelo aprovado ainda. Crie um em Gerenciador do WhatsApp → Modelos de mensagem → Criar modelo (ex.: "Olá
          {" {{1}}"}, aqui é o Marco da Nuvox…") e aguarde a aprovação da Meta.
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!escolhido || !completo) return;
            enviar.mutate(
              { nome: escolhido.nome, idioma: escolhido.idioma, variaveis: valores, leadId },
              {
                // A Meta pode ter entregue em outro formato do número (sem o 9º dígito): abre a conversa nele.
                onSuccess: (m) => {
                  if (m.telefone && m.telefone !== telefone) navigate(`/conversas/${m.telefone}${leadId ? `?lead=${leadId}` : ""}`, { replace: true });
                },
              },
            );
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="rotulo">Modelo</span>
            <select
              value={escolhido ? `${escolhido.nome}|${escolhido.idioma}` : ""}
              onChange={(e) => escolher(modelos.data.find((m) => `${m.nome}|${m.idioma}` === e.target.value) ?? null)}
              className="min-h-11 border border-borda bg-podio px-3 text-sm text-tatame focus:border-tatame focus:outline-none"
            >
              <option value="">Escolha um modelo</option>
              {modelos.data.map((m) => (
                <option key={`${m.nome}|${m.idioma}`} value={`${m.nome}|${m.idioma}`}>
                  {m.nome} ({m.idioma})
                </option>
              ))}
            </select>
          </label>
          {escolhido && (
            <>
              {valores.map((v, i) => (
                <label key={i} className="flex flex-col gap-1.5">
                  <span className="rotulo">Campo {`{{${i + 1}}}`}</span>
                  <input
                    value={v}
                    onChange={(e) => setValores((vs) => vs.map((x, j) => (j === i ? e.target.value : x)))}
                    className="min-h-11 border border-borda bg-podio px-3 text-sm text-tatame focus:border-tatame focus:outline-none"
                  />
                </label>
              ))}
              <p className="whitespace-pre-wrap border border-borda bg-podio px-3 py-2 text-sm text-tatame">{previa}</p>
              <p className="text-[11px] text-apoio">
                Mensagens com modelo são cobradas pela Meta e precisam de forma de pagamento cadastrada na conta do WhatsApp.
              </p>
            </>
          )}
          {enviar.isError && (
            <p role="alert" className="border-l-2 border-alerta px-2 text-xs text-alerta">
              {enviar.error.message}
            </p>
          )}
          {enviar.isSuccess && (
            <p role="status" className="border-l-2 border-limao px-2 text-xs text-tatame">
              Enviado. Quando o cliente responder, a conversa abre aqui.
            </p>
          )}
          <button
            type="submit"
            disabled={!completo || enviar.isPending}
            className="flex min-h-11 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[13px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40"
          >
            <Icone icone={SendHorizontal} className="size-4" />
            {enviar.isPending ? "Enviando…" : "Enviar modelo"}
          </button>
        </form>
      )}
    </div>
  );
}
