import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  FileText,
  Mic,
  Paperclip,
  Search,
  SendHorizontal,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { PainelIntegracao } from "@/components/whatsapp/PainelIntegracao";
import { useLead } from "@/hooks/useLeads";
import {
  useConversas,
  useEnviarMensagem,
  useEnviarMidia,
  useEnviarModelo,
  useMarcarLidas,
  useMensagens,
  useModelos,
} from "@/hooks/useWhatsapp";
import { Gravador } from "@/lib/gravador";
import { horario, normalizar } from "@/lib/formato";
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
};

/** Texto da mensagem; mídia (ainda não baixada) aparece como "[Imagem] legenda". */
const conteudo = (tipo: string, texto: string | null) =>
  tipo === "text" || tipo === "button" || tipo === "interactive" || tipo === "template" || tipo === "menu"
    ? (texto ?? "")
    : `[${ROTULO_TIPO[tipo] ?? "Mensagem"}]${texto ? ` ${texto}` : ""}`;

const nomeDa = (c: ConversaWhatsapp) => c.leadNome ?? c.telefoneFormatado;

export default function Conversas() {
  const { telefone } = useParams<{ telefone?: string }>();
  const { data: conversas, isPending, isError, error, refetch } = useConversas();
  const [busca, setBusca] = useState("");
  // Diagnóstico da ligação com a Meta: abre sozinho enquanto não há nenhuma conversa.
  const [verStatus, setVerStatus] = useState<boolean | null>(null);
  const statusAberto = verStatus ?? (conversas != null && conversas.length === 0);

  const filtradas = useMemo(() => {
    const termo = normalizar(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return (conversas ?? []).filter(
      (c) =>
        !termo ||
        normalizar(`${c.leadNome ?? ""} ${c.organizacao ?? ""}`).includes(termo) ||
        (digitos.length >= 4 && c.telefone.includes(digitos)),
    );
  }, [conversas, busca]);

  const aberta = conversas?.find((c) => c.telefone === telefone) ?? null;

  return (
    <div className="flex flex-col gap-3 sm:gap-6">
      {/* No celular, com uma conversa aberta, o cabeçalho da página dá lugar ao da conversa */}
      <div className={cn(telefone && "max-lg:hidden")}>
        <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Conversas">
          <label className="relative flex-1 sm:w-72 sm:flex-none">
            <span className="sr-only">Buscar conversa</span>
            <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Nome, organização ou telefone"
              className="min-h-11 w-full border border-borda bg-superficie pl-9 pr-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => setVerStatus(!statusAberto)}
            aria-pressed={statusAberto}
            className={cn(
              "flex min-h-11 items-center gap-2 border px-3 text-[11px] font-semibold uppercase tracking-rotulo",
              statusAberto ? "border-tatame bg-tatame text-podio" : "border-borda text-tatame hover:border-tatame",
            )}
          >
            <Icone icone={Activity} className="size-4" />
            Status
          </button>
        </CabecalhoPagina>
      </div>

      <div className={cn(telefone && "max-lg:hidden")}>
        <PainelIntegracao aberto={statusAberto} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Lista */}
        <section aria-label="Conversas" className={cn("min-w-0", telefone && "max-lg:hidden")}>
          {isPending ? (
            <div className="border border-borda bg-superficie p-4">
              <SkeletonLinhas linhas={6} altura="h-12" />
            </div>
          ) : isError ? (
            <div className="border border-borda bg-superficie p-4">
              <Erro mensagem={error.message} aoTentar={() => refetch()} />
            </div>
          ) : conversas.length === 0 ? (
            <Vazio>Nenhuma conversa ainda. Quando o WhatsApp estiver ligado, as mensagens aparecem aqui.</Vazio>
          ) : filtradas.length === 0 ? (
            <Vazio>Nenhuma conversa com essa busca.</Vazio>
          ) : (
            <ul className="divide-y divide-borda border border-borda bg-superficie">
              {filtradas.map((c) => (
                <li key={c.telefone}>
                  <ItemConversa conversa={c} ativa={c.telefone === telefone} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Conversa aberta */}
        {telefone ? (
          <Conversa key={telefone} telefone={telefone} conversa={aberta} carregandoLista={isPending} />
        ) : (
          <div className="hidden min-h-[420px] items-center justify-center border border-dashed border-borda p-6 text-sm text-apoio lg:flex">
            Escolha uma conversa na lista.
          </div>
        )}
      </div>
    </div>
  );
}

function ItemConversa({ conversa: c, ativa }: { conversa: ConversaWhatsapp; ativa: boolean }) {
  const previa = conteudo(c.ultimoTipo, c.ultimoTexto);
  return (
    <Link
      to={`/conversas/${c.telefone}`}
      aria-current={ativa ? "page" : undefined}
      className={cn(
        "flex min-h-[64px] items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-podio/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-limao",
        ativa && "bg-podio",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("truncate text-sm text-tatame", c.naoLidas > 0 ? "font-bold" : "font-semibold")}>{nomeDa(c)}</span>
          <span className={cn("num ml-auto shrink-0 text-[11px]", c.naoLidas > 0 ? "text-limao" : "text-apoio")}>
            {quandoCurto(c.ultimaEm)}
          </span>
        </span>
        {(c.produto || c.organizacao) && (
          <span className="flex items-center gap-1.5 truncate text-xs text-apoio">
            {c.produto && <span aria-hidden className="size-2 shrink-0" style={{ background: c.produtoCor ?? undefined }} />}
            <span className="truncate">{[c.produto, c.organizacao].filter(Boolean).join(" · ")}</span>
          </span>
        )}
        <span className="mt-0.5 flex items-center gap-2">
          <span className={cn("truncate text-[13px]", c.naoLidas > 0 ? "text-tatame" : "text-apoio")}>
            {c.ultimaDirecao === "saida" ? "Você: " : ""}
            {previa || "—"}
          </span>
          {c.naoLidas > 0 && (
            <span className="num ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center bg-limao px-1 text-[11px] font-bold text-podio">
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
  const telefoneFormatado = formatarTelefone(telefone);
  const nome = conversa ? nomeDa(conversa) : (lead.data?.nome ?? (carregandoLista ? "" : telefoneFormatado));
  const organizacao = conversa?.organizacao ?? lead.data?.organizacao ?? null;

  return (
    <section aria-label={`Conversa com ${nome}`} className="flex min-h-[70vh] min-w-0 flex-col border border-borda bg-superficie lg:min-h-[560px]">
      {/* Cabeçalho da conversa */}
      <header className="flex min-h-14 items-center gap-1 border-b border-borda pr-1">
        <button
          type="button"
          onClick={() => navigate("/conversas")}
          className="flex size-11 shrink-0 items-center justify-center text-tatame lg:hidden"
          aria-label="Voltar para as conversas"
        >
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <div className="min-w-0 flex-1 py-2 lg:pl-4">
          <p className="truncate text-sm font-semibold text-tatame">{nome}</p>
          <p className="num flex items-center gap-1.5 truncate text-xs text-apoio">
            {conversa?.produto && (
              <span className="flex shrink-0 items-center gap-1 font-semibold text-tatame">
                <span aria-hidden className="size-2" style={{ background: conversa.produtoCor ?? undefined }} />
                {conversa.produto} ·
              </span>
            )}
            <span className="truncate">{[organizacao, conversa?.telefoneFormatado ?? telefoneFormatado].filter(Boolean).join(" · ")}</span>
          </p>
        </div>
        {leadId != null && (
          <Link
            to={`/leads?editar=${leadId}`}
            className="flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:text-limao"
          >
            <Icone icone={UserRound} className="size-4" />
            Lead
          </Link>
        )}
      </header>

      {/* Mensagens */}
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4" aria-live="polite">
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
                    <span className="num mx-auto my-2 border border-borda px-2 py-1 text-[11px] text-apoio">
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

      {/* Resposta: livre na janela de 24 h; fora dela, só com modelo aprovado */}
      {janelaAberta ? (
        <Composer telefone={telefone} />
      ) : (
        <IniciarConversa telefone={telefone} leadId={leadId} nome={nome} jaConversou={!!conversa} />
      )}
    </section>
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
        "max-w-[85%] px-3 py-2 sm:max-w-[70%]",
        minha ? "self-end bg-tatame text-podio" : "self-start border border-borda bg-podio text-tatame",
        m.status === "falhou" && "border border-alerta",
      )}
    >
      <MidiaWhatsapp mensagem={m} />
      {m.temMidia
        ? m.texto && m.tipo !== "document" && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.texto}</p>
        : <p className="whitespace-pre-wrap break-words text-sm">{conteudo(m.tipo, m.texto)}</p>}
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
  "flex size-11 shrink-0 items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao disabled:opacity-40";

/** Campo de resposta: texto, anexo e áudio gravado no próprio CRM. */
function Composer({ telefone }: { telefone: string }) {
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
    <form onSubmit={mandarTexto} className="border-t border-borda p-2 sm:p-3">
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
        <div className="flex items-end gap-2">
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
            className={cn(botaoQuadrado, "border border-borda text-tatame hover:border-tatame")}
          >
            <Icone icone={Paperclip} className="size-5" />
          </button>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Mensagem</span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={aoTeclar}
              rows={1}
              maxLength={4096}
              placeholder="Escreva uma resposta"
              className="block max-h-40 min-h-11 w-full resize-y border border-borda bg-podio px-3 py-2.5 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none"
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
            enviar.mutate({ nome: escolhido.nome, idioma: escolhido.idioma, variaveis: valores, leadId });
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
