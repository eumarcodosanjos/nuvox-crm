import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Activity, ArrowLeft, Check, CheckCheck, Clock3, Search, SendHorizontal, TriangleAlert, UserRound } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { PainelIntegracao } from "@/components/whatsapp/PainelIntegracao";
import { useConversas, useEnviarMensagem, useMarcarLidas, useMensagens } from "@/hooks/useWhatsapp";
import { horario, normalizar } from "@/lib/formato";
import type { ConversaWhatsapp, MensagemWhatsapp } from "@/lib/tipos";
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
  tipo === "text" || tipo === "button" || tipo === "interactive"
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
        {c.organizacao && <span className="block truncate text-xs text-apoio">{c.organizacao}</span>}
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
  const { data: mensagens, isPending, isError, error, refetch } = useMensagens(telefone);
  const marcar = useMarcarLidas();
  const enviar = useEnviarMensagem(telefone);
  const [texto, setTexto] = useState("");
  const fimRef = useRef<HTMLDivElement>(null);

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

  function mandar(e?: FormEvent) {
    e?.preventDefault();
    const t = texto.trim();
    if (!t || enviar.isPending) return;
    enviar.mutate(t, { onSuccess: () => setTexto("") });
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Ctrl/⌘ + Enter envia (Enter sozinho pula linha, como no celular).
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) mandar();
  }

  const janelaAberta = conversa?.janelaAberta ?? false;
  const nome = conversa ? nomeDa(conversa) : carregandoLista ? "" : telefone;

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
          <p className="num truncate text-xs text-apoio">
            {[conversa?.organizacao, conversa?.telefoneFormatado].filter(Boolean).join(" · ")}
          </p>
        </div>
        {conversa?.leadId != null && (
          <Link
            to={`/leads?editar=${conversa.leadId}`}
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
          <p className="text-sm text-apoio">Nenhuma mensagem nesta conversa.</p>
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

      {/* Resposta */}
      <form onSubmit={mandar} className="border-t border-borda p-2 sm:p-3">
        {!janelaAberta && conversa && (
          <p className="mb-2 flex items-start gap-2 px-1 text-xs text-apoio">
            <Icone icone={Clock3} className="mt-px size-3.5 shrink-0" />
            Passaram 24 horas desde a última mensagem do cliente. Pela regra da Meta, agora só dá para chamar com um modelo
            de mensagem aprovado.
          </p>
        )}
        {enviar.isError && (
          <p role="alert" className="mb-2 border-l-2 border-alerta px-2 text-xs text-alerta">
            {enviar.error.message}
          </p>
        )}
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Mensagem</span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={aoTeclar}
              rows={1}
              maxLength={4096}
              disabled={!janelaAberta}
              placeholder={janelaAberta ? "Escreva uma resposta" : "Janela de 24 h fechada"}
              className="block max-h-40 min-h-11 w-full resize-y border border-borda bg-podio px-3 py-2.5 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none disabled:opacity-50"
            />
          </label>
          <button
            type="submit"
            disabled={!janelaAberta || !texto.trim() || enviar.isPending}
            aria-label="Enviar"
            className="flex size-11 shrink-0 items-center justify-center bg-limao text-podio transition-colors hover:bg-[#c4ef2d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao focus-visible:ring-offset-2 focus-visible:ring-offset-podio disabled:opacity-40"
          >
            <Icone icone={SendHorizontal} className="size-5" />
          </button>
        </div>
      </form>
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
      {(m.texto || !m.temMidia) && <p className="whitespace-pre-wrap break-words text-sm">{conteudo(m.tipo, m.texto)}</p>}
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
  if (indisponivel) return <p className="text-sm">Mídia indisponível</p>;
  if (mensagem.tipo === "image") {
    return <img src={src} alt={mensagem.texto || "Foto enviada pelo WhatsApp"} loading="lazy" className="max-h-80 w-auto object-contain" onError={() => setIndisponivel(true)} />;
  }
  if (mensagem.tipo === "audio") {
    return <audio src={src} controls preload="none" aria-label="Áudio enviado pelo WhatsApp" className="max-w-full" onError={() => setIndisponivel(true)} />;
  }
  return null;
}
