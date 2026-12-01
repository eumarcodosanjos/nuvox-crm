import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, MailCheck, MailX, Plus, RotateCcw, Search, Send, Settings, TriangleAlert } from "lucide-react";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { COLUNAS, tituloEtapa } from "@/components/pipeline/etapas";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useLeads } from "@/hooks/useLeads";
import { useProdutos } from "@/hooks/useProdutos";
import { api } from "@/lib/api";
import { normalizar, ROTULO_ETAPA } from "@/lib/formato";
import { negocioDoLead } from "@/lib/negocio";
import { UFS } from "@/lib/opcoes";
import type { Etapa } from "@/lib/tipos";
import { cn } from "@/lib/utils";

/* ── Tipos da API ──────────────────────────────────────────────── */

type StatusEmail = {
  configurado: boolean;
  regiao: string;
  remetente: { nome: string; email: string } | null;
  erro: string | null;
  dominio: { nome: string; cadastrado: boolean; verificado: boolean; dkim: string | null; registros: { tipo: string; nome: string; valor: string }[] } | null;
  conta: {
    producao: boolean;
    envioLiberado: boolean;
    situacao: string | null;
    limite24h: number | null;
    porSegundo: number | null;
    enviados24h: number | null;
    pedidoProducao: string | null;
  } | null;
};
type ResumoEmail = { total: number; pendentes: number; enviados: number; falhas: number; descadastros: number };
type CampanhaEmail = ResumoEmail & { id: number; nome: string; assunto: string; criadaEm: string };
type EnvioEmail = {
  id: number;
  leadId: number | null;
  nome: string;
  email: string;
  status: "pendente" | "enviado" | "falhou";
  erro: string | null;
  descadastrou: boolean;
  produto: string | null;
  produtoCor: string | null;
};
type DetalheEmail = CampanhaEmail & { corpo: string; marca: string | null; botaoTexto: string | null; botaoLink: string | null; envios: EnvioEmail[] };
type MarcaEmail = { chave: string; nome: string; cor: string; fundo: "escuro" | "claro"; logo: string | null };
type VisualEmail = { marca: string; botaoTexto: string; botaoLink: string };

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";
const botaoLimao = "flex min-h-11 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40";
const botaoBorda =
  "flex min-h-11 items-center justify-center gap-2 border border-borda px-4 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame disabled:opacity-40";
const MAX = 500;

/** Mesmo critério do servidor: o texto é um HTML pronto? */
const ehHtml = (t: string) =>
  /^\s*(<!doctype\s+html|<html[\s>])/i.test(t) || /<\/?(table|div|p|br|body|a|img|h[1-6]|span|td|tr)[\s/>]/i.test(t);

/** Prévia do e-mail HTML num quadro isolado (sem scripts, sem acesso ao CRM). */
function PreviaHtml({ html, altura = 420 }: { html: string; altura?: number }) {
  return (
    <iframe
      title="Prévia do e-mail"
      sandbox=""
      srcDoc={html}
      style={{ height: altura }}
      className="w-full border border-borda bg-white"
    />
  );
}

function useMarcas() {
  return useQuery({ queryKey: ["email", "marcas"], queryFn: () => api<MarcaEmail[]>("email/marcas"), staleTime: 5 * 60_000 });
}

/** Prévia montada pelo servidor (mesmo HTML que vai no envio, com a logo da marca). */
function usePrevia(dados: { assunto: string; corpo: string; leadId?: number } & Partial<VisualEmail>, ativo: boolean) {
  const [atrasado, setAtrasado] = useState(dados);
  const chave = JSON.stringify(dados);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(JSON.parse(chave) as typeof dados), 500);
    return () => clearTimeout(t);
  }, [chave]);
  return useQuery({
    queryKey: ["email", "previa", atrasado],
    queryFn: () => api<{ assunto: string; html: string }>("email/previa", { method: "POST", body: JSON.stringify(atrasado) }),
    enabled: ativo && !!atrasado.corpo.trim(),
    placeholderData: (anterior) => anterior,
    staleTime: Infinity,
    retry: false,
  });
}

/** Link do WhatsApp da Nuvox com a mensagem pronta (conversa iniciada pelo lead = grátis). */
function useLinkWhatsapp() {
  const { data } = useQuery({
    queryKey: ["whatsapp", "numero-publico"],
    queryFn: () => api<{ telefone: string | null }>("whatsapp/numero-publico"),
    staleTime: Infinity,
    retry: false,
  });
  return (marca: string | null) =>
    data?.telefone ? `https://wa.me/${data.telefone}?text=${encodeURIComponent(`Olá! Vim pelo e-mail${marca ? ` da ${marca}` : ""} e quero saber mais.`)}` : "";
}

function useStatusEmail() {
  return useQuery({ queryKey: ["email", "status"], queryFn: () => api<StatusEmail>("email/status"), staleTime: 60_000 });
}

async function enviarTudo(id: number, aoProgredir: (enviados: number, falhas: number, restantes: number) => void) {
  let enviados = 0;
  let falhas = 0;
  for (let rodada = 0; rodada < 80; rodada++) {
    const r = await api<{ enviados: number; falhas: number; restantes: number }>(`email/campanhas/${id}/enviar`, { method: "POST" });
    enviados += r.enviados;
    falhas += r.falhas;
    aoProgredir(enviados, falhas, r.restantes);
    if (!r.restantes) break;
  }
}

/* ── Aba "E-mail" das Campanhas ────────────────────────────────── */

export function CampanhasEmail() {
  const [params, setParams] = useSearchParams();
  const id = Number(params.get("campanha")) || null;
  const status = useStatusEmail();
  const [config, setConfig] = useState(false);
  const [nova, setNova] = useState(false);
  const pronto = !!status.data?.configurado && !!status.data.remetente && !!status.data.dominio?.verificado;
  const abrir = (c: number | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (c) n.set("campanha", String(c));
      else n.delete("campanha");
      return n;
    });

  return (
    <div className="flex flex-col gap-4">
      <ResumoConfig status={status.data} carregando={status.isPending} aoAbrir={() => setConfig(true)} />
      {!id && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={botaoLimao} onClick={() => setNova(true)} disabled={!pronto} title={pronto ? undefined : "Termine a configuração do e-mail"}>
            <Icone icone={Plus} className="size-4" strokeWidth={3} />
            Nova campanha de e-mail
          </button>
          <button type="button" className={botaoBorda} onClick={() => setConfig(true)}>
            <Icone icone={Settings} className="size-4" />
            Configurar e-mail
          </button>
        </div>
      )}
      {id ? <Detalhe id={id} aoVoltar={() => abrir(null)} /> : <Lista aoAbrir={abrir} />}
      <PainelConfig aberto={config} aoMudar={setConfig} />
      {nova && (
        <NovaCampanhaEmail
          aoFechar={(criada) => {
            setNova(false);
            if (criada) abrir(criada);
          }}
        />
      )}
    </div>
  );
}

function ResumoConfig({ status: s, carregando, aoAbrir }: { status?: StatusEmail; carregando: boolean; aoAbrir: () => void }) {
  if (carregando || !s) return <SkeletonLinhas linhas={1} altura="h-12" />;
  const passos = [
    { ok: s.configurado && !s.erro, texto: "Chaves do Amazon SES na Cloudflare" },
    { ok: !!s.remetente, texto: "Remetente definido" },
    { ok: !!s.dominio?.verificado, texto: "Domínio verificado (DNS)" },
    { ok: !!s.conta?.producao, texto: "Fora do modo de teste (sandbox)" },
  ];
  const faltam = passos.filter((p) => !p.ok);
  if (!faltam.length && !s.erro) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 border-limao bg-superficie px-4 py-3 text-sm text-tatame">
        <Icone icone={MailCheck} className="size-4 text-limao" />
        Enviando como <strong>{s.remetente?.nome}</strong> &lt;{s.remetente?.email}&gt;
        {s.conta && (
          <span className="num text-xs text-apoio">
            · {s.conta.enviados24h ?? 0} de {s.conta.limite24h ?? "?"} nas últimas 24 h
          </span>
        )}
      </p>
    );
  }
  return (
    <button type="button" onClick={aoAbrir} className="flex flex-col gap-2 border-l-2 border-alerta bg-superficie px-4 py-3 text-left">
      <span className="rotulo !text-alerta">Falta configurar o e-mail</span>
      {s.erro && <span className="text-sm text-alerta">{s.erro}</span>}
      <span className="flex flex-wrap gap-x-4 gap-y-1">
        {passos.map((p) => (
          <span key={p.texto} className={cn("flex items-center gap-1.5 text-xs", p.ok ? "text-apoio" : "text-tatame")}>
            <Icone icone={p.ok ? Check : TriangleAlert} className={cn("size-3.5", p.ok ? "text-limao" : "text-alerta")} />
            {p.texto}
          </span>
        ))}
      </span>
    </button>
  );
}

/* ── Configuração: remetente, domínio (DNS) e saída do sandbox ─── */

function PainelConfig({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  const qc = useQueryClient();
  const { data: s, isFetching, refetch } = useStatusEmail();
  const acao = useMutation({
    mutationFn: ({ caminho, metodo, corpo }: { caminho: string; metodo: "POST" | "PUT"; corpo?: unknown }) =>
      api(caminho, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email", "status"] }),
  });
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [site, setSite] = useState("https://nuvoxdigital.com.br");
  const [descricao, setDescricao] = useState(
    "Nuvox is a Brazilian software company (sports federations, martial arts academies, event management and school management systems). " +
      "We will send low-volume B2B emails (a few hundred per week) from our own CRM to coaches, academies and federations who downloaded our free scoreboard app, " +
      "registered clubs in events we run, or asked to hear from us. Every email has a one-click unsubscribe link (List-Unsubscribe) and unsubscribed addresses are never emailed again. " +
      "Bounces and complaints are handled by the SES account-level suppression list.",
  );
  const [copiado, setCopiado] = useState<string | null>(null);

  // O painel abre pelo botão (não pelo onOpenChange): carrega o remetente salvo ao abrir.
  const remNome = s?.remetente?.nome;
  const remEmail = s?.remetente?.email;
  useEffect(() => {
    if (!aberto) return;
    setNome(remNome ?? "");
    setEmail(remEmail ?? "");
  }, [aberto, remNome, remEmail]);

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(texto);
      setTimeout(() => setCopiado(null), 1500);
    } catch {
      /* copie à mão */
    }
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        acao.reset();
        aoMudar(v);
      }}
    >
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col p-5 sm:p-6">
        <DialogTitle>E-mail pelo Amazon SES</DialogTitle>
        <DialogDescription>O CRM envia direto pela sua conta da AWS. Siga os passos na ordem.</DialogDescription>
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto text-sm">
          {acao.isError && (
            <p role="alert" className="border-l-2 border-alerta px-3 text-alerta">
              {acao.error.message}
            </p>
          )}

          <Passo n={1} ok={!!s?.configurado && !s?.erro} titulo="Chaves do SES na Cloudflare">
            {s?.configurado ? (
              <p className="text-apoio">
                Configurado (região <span className="num">{s.regiao}</span>).{s.erro && <span className="block text-alerta">{s.erro}</span>}
              </p>
            ) : (
              <p className="text-apoio">
                Na Cloudflare → Worker <strong className="text-tatame">nuvox-crm</strong> → Settings → Variables and Secrets, crie os Secrets{" "}
                <code className="text-tatame">SES_ACCESS_KEY_ID</code> e <code className="text-tatame">SES_SECRET_ACCESS_KEY</code>.
              </p>
            )}
          </Passo>

          <Passo n={2} ok={!!s?.remetente} titulo="Quem envia">
            <form
              className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                acao.mutate({ caminho: "email/remetente", metodo: "PUT", corpo: { nome, email } });
              }}
            >
              <input className={campo} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Marco da Nuvox" aria-label="Nome do remetente" />
              <input className={campo} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contato@nuvoxdigital.com.br" aria-label="E-mail do remetente" />
              <button type="submit" className={botaoBorda} disabled={acao.isPending}>
                Salvar
              </button>
            </form>
            <p className="mt-1 text-xs text-apoio">Use um e-mail do seu domínio. As respostas dos clientes chegam nele.</p>
          </Passo>

          <Passo n={3} ok={!!s?.dominio?.verificado} titulo={`Verificar o domínio${s?.dominio ? ` ${s.dominio.nome}` : ""}`}>
            {!s?.remetente ? (
              <p className="text-apoio">Defina o remetente primeiro.</p>
            ) : !s.dominio?.cadastrado ? (
              <button type="button" className={botaoBorda} disabled={!s.configurado || acao.isPending} onClick={() => acao.mutate({ caminho: "email/dominio", metodo: "POST" })}>
                Cadastrar {s.remetente.email.split("@")[1]} no SES
              </button>
            ) : (
              <>
                <p className="mb-2 text-apoio">
                  {s.dominio.verificado
                    ? "Domínio verificado. Mantenha estes registros no DNS."
                    : "Crie estes registros no DNS do domínio (onde ele foi registrado: Registro.br, Cloudflare, Hostinger…). A AWS confere sozinha; pode levar de minutos a algumas horas."}
                </p>
                <ul className="flex flex-col gap-2">
                  {s.dominio.registros.map((r) => (
                    <li key={r.nome} className="border border-borda bg-podio p-2.5">
                      <span className="rotulo !text-[10px]">{r.tipo}</span>
                      {[r.nome, r.valor].map((v, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => copiar(v)}
                          className="num mt-1 flex w-full items-center gap-2 break-all text-left text-xs text-tatame hover:text-limao"
                        >
                          <span className="w-12 shrink-0 text-apoio">{i === 0 ? "Nome" : "Valor"}</span>
                          <span className="min-w-0 flex-1">{v}</span>
                          <Icone icone={copiado === v ? Check : Copy} className="size-3.5 shrink-0" />
                        </button>
                      ))}
                    </li>
                  ))}
                </ul>
                <button type="button" className={cn(botaoBorda, "mt-2")} onClick={() => refetch()} disabled={isFetching}>
                  {isFetching ? "Conferindo…" : "Conferir agora"}
                </button>
              </>
            )}
          </Passo>

          <Passo n={4} ok={!!s?.conta?.producao} titulo="Sair do modo de teste (sandbox)">
            {s?.conta?.producao ? (
              <p className="text-apoio">
                Liberado: até <span className="num">{s.conta.limite24h}</span> e-mails por dia, <span className="num">{s.conta.porSegundo}</span> por segundo.
              </p>
            ) : s?.conta?.pedidoProducao ? (
              <p className="text-apoio">
                Pedido enviado à AWS (situação: <strong className="text-tatame">{s.conta.pedidoProducao}</strong>). A resposta chega no seu e-mail em até 24 h. Enquanto isso, o SES só envia para endereços verificados.
              </p>
            ) : (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  acao.mutate({ caminho: "email/producao", metodo: "POST", corpo: { site, descricao } });
                }}
              >
                <p className="text-apoio">No modo de teste o SES só envia para e-mails verificados. Este pedido vai direto para a AWS (em inglês, como ela pede).</p>
                <input className={campo} value={site} onChange={(e) => setSite(e.target.value)} aria-label="Site da empresa" />
                <textarea className={cn(campo, "resize-y py-2.5")} rows={6} value={descricao} onChange={(e) => setDescricao(e.target.value)} aria-label="Como os e-mails serão usados" />
                <button type="submit" className={botaoBorda} disabled={!s?.configurado || acao.isPending}>
                  Pedir acesso de produção
                </button>
              </form>
            )}
          </Passo>

          <MarcasEmail />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Lê a imagem escolhida como base64 (o servidor guarda e embute no e-mail). */
function lerArquivo(arquivo: File) {
  return new Promise<{ mime: string; dados: string }>((ok, falha) => {
    const r = new FileReader();
    r.onload = () => {
      const url = String(r.result);
      ok({ mime: arquivo.type, dados: url.slice(url.indexOf(",") + 1) });
    };
    r.onerror = () => falha(new Error("Não deu para ler o arquivo."));
    r.readAsDataURL(arquivo);
  });
}

function MarcasEmail() {
  const qc = useQueryClient();
  const { data: marcas, isPending } = useMarcas();
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useMutation({
    mutationFn: ({ chave, corpo }: { chave: string; corpo: unknown }) => api(`email/marcas/${chave}`, { method: "PUT", body: JSON.stringify(corpo) }),
    onSuccess: () => {
      setErro(null);
      qc.invalidateQueries({ queryKey: ["email", "marcas"] });
      qc.invalidateQueries({ queryKey: ["email", "previa"] });
    },
    onError: (e) => setErro(e.message),
  });

  async function trocar(m: MarcaEmail, arquivo: File | undefined) {
    if (!arquivo) return;
    if (!["image/png", "image/jpeg", "image/gif"].includes(arquivo.type)) return setErro("Use PNG, JPG ou GIF (os e-mails não mostram SVG nem WebP).");
    if (arquivo.size > 300 * 1024) return setErro("Logo grande demais: até 300 KB.");
    try {
      salvar.mutate({ chave: m.chave, corpo: { ...(await lerArquivo(arquivo)), fundo: m.fundo } });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para ler o arquivo.");
    }
  }

  return (
    <section className="flex flex-col gap-3 border-t border-borda pt-5">
      <div>
        <p className="font-titulo text-[13px] text-tatame">Marcas dos e-mails</p>
        <p className="mt-1 text-sm text-apoio">
          A logo de cada produto fica guardada aqui e vai embutida no próprio e-mail (não depende de site). Use PNG com fundo transparente, de preferência larga (ex.: 900×180).
        </p>
      </div>
      {isPending && <SkeletonLinhas linhas={3} altura="h-16" />}
      {erro && (
        <p role="alert" className="border-l-2 border-alerta px-3 text-sm text-alerta">
          {erro}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {marcas?.map((m) => (
          <li key={m.chave} className="flex flex-col gap-2 border border-borda p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-tatame">
                <span aria-hidden className="size-2.5" style={{ background: m.cor }} />
                {m.nome}
              </span>
              <span className={cn("text-[11px] font-semibold uppercase tracking-rotulo", m.logo ? "text-limao" : "text-alerta")}>{m.logo ? "Pronta" : "Sem logo"}</span>
            </div>
            <div className="flex h-16 items-center px-4" style={{ background: m.fundo === "claro" ? "#FFFFFF" : "#0A0A0A", borderBottom: `4px solid ${m.cor}` }}>
              {m.logo ? (
                <img src={m.logo} alt={`Logo ${m.nome}`} className="h-8 w-auto max-w-[240px] object-contain" />
              ) : (
                <span className={cn("font-titulo text-[14px]", m.fundo === "claro" ? "text-podio" : "text-tatame")}>{m.nome}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className={cn(botaoBorda, "cursor-pointer")}>
                {m.logo ? "Trocar logo" : "Enviar logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif"
                  className="sr-only"
                  disabled={salvar.isPending}
                  onChange={(e) => {
                    void trocar(m, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {m.logo && (
                <button
                  type="button"
                  className={botaoBorda}
                  disabled={salvar.isPending}
                  onClick={() => salvar.mutate({ chave: m.chave, corpo: { fundo: m.fundo === "claro" ? "escuro" : "claro" } })}
                >
                  Faixa {m.fundo === "claro" ? "escura" : "clara"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Passo({ n, ok, titulo, children }: { n: number; ok: boolean; titulo: string; children: React.ReactNode }) {
  return (
    <section className="flex gap-3">
      <span
        className={cn("num flex size-7 shrink-0 items-center justify-center text-xs font-bold", ok ? "bg-limao text-podio" : "border border-borda text-tatame")}
        aria-label={ok ? "Feito" : `Passo ${n}`}
      >
        {ok ? <Icone icone={Check} className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="mb-1.5 font-semibold text-tatame">{titulo}</h3>
        {children}
      </div>
    </section>
  );
}

/* ── Lista e detalhe ───────────────────────────────────────────── */

function Lista({ aoAbrir }: { aoAbrir: (id: number) => void }) {
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ["email", "campanhas"], queryFn: () => api<CampanhaEmail[]>("email/campanhas") });
  if (isPending) return <SkeletonLinhas linhas={3} altura="h-20" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;
  if (!data.length) return <Vazio>Nenhuma campanha de e-mail ainda.</Vazio>;
  return (
    <ul className="flex flex-col gap-3">
      {data.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => aoAbrir(c.id)} className="block w-full border border-borda bg-superficie p-4 text-left hover:border-degrau-2">
            <p className="truncate text-[15px] font-semibold text-tatame">{c.nome}</p>
            <p className="num truncate text-xs text-apoio">
              {c.assunto} · {dataCurta.format(new Date(c.criadaEm))}
            </p>
            <Numeros r={c} className="mt-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Numeros({ r, className }: { r: ResumoEmail; className?: string }) {
  const itens = [
    { rotulo: "Enviados", valor: r.enviados, destaque: true },
    { rotulo: "Na fila", valor: r.pendentes },
    { rotulo: "Falharam", valor: r.falhas, alerta: true },
    { rotulo: "Descadastros", valor: r.descadastros },
  ];
  return (
    <dl className={cn("grid grid-cols-2 border-l border-t border-borda sm:grid-cols-4", className)}>
      {itens.map((i) => (
        <div key={i.rotulo} className="border-b border-r border-borda px-3 py-2">
          <dt className="rotulo !text-[10px]">{i.rotulo}</dt>
          <dd className={cn("num mt-0.5 text-lg font-semibold", i.alerta && i.valor ? "text-alerta" : i.destaque && i.valor ? "text-limao" : "text-tatame")}>{i.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

function Detalhe({ id, aoVoltar }: { id: number; aoVoltar: () => void }) {
  const qc = useQueryClient();
  const { data: c, isPending, isError, error, refetch } = useQuery({ queryKey: ["email", "campanhas", id], queryFn: () => api<DetalheEmail>(`email/campanhas/${id}`) });
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const previa = usePrevia(
    { assunto: c?.assunto ?? "", corpo: c?.corpo ?? "", marca: c?.marca ?? "", botaoTexto: c?.botaoTexto ?? "", botaoLink: c?.botaoLink ?? "" },
    !!c,
  );

  if (isPending) return <SkeletonLinhas linhas={6} altura="h-12" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;

  async function enviar() {
    setErro(null);
    setProgresso("Enviando…");
    try {
      await enviarTudo(id, (e, f, r) => setProgresso(`${e} enviados${f ? ` · ${f} falharam` : ""}${r ? ` · faltam ${r}` : ""}`));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "O envio parou. Tente de novo.");
    } finally {
      setProgresso(null);
      qc.invalidateQueries({ queryKey: ["email"] });
    }
  }

  async function reenviar() {
    await api(`email/campanhas/${id}/reenviar-falhas`, { method: "POST" });
    qc.invalidateQueries({ queryKey: ["email"] });
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start gap-2">
        <button type="button" onClick={aoVoltar} aria-label="Voltar" className="-ml-3 flex size-11 shrink-0 items-center justify-center text-tatame">
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <div className="min-w-0 pt-2">
          <p className="truncate text-[15px] font-semibold text-tatame">{c.nome}</p>
          <p className="num text-xs text-apoio">
            {c.assunto} · {dataCurta.format(new Date(c.criadaEm))}
          </p>
        </div>
      </div>
      {previa.data ? (
        <PreviaHtml html={previa.data.html} altura={520} />
      ) : (
        <p className="whitespace-pre-wrap border-l-2 border-borda px-3 text-sm text-apoio">{c.corpo}</p>
      )}
      <Numeros r={c} />
      {(progresso || erro) && (
        <p role={erro ? "alert" : "status"} className={cn("border-l-2 px-3 text-sm", erro ? "border-alerta text-alerta" : "border-limao text-tatame")}>
          {erro ?? progresso}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {c.pendentes > 0 && (
          <button type="button" className={botaoLimao} onClick={enviar} disabled={!!progresso}>
            <Icone icone={Send} className="size-4" />
            Enviar {c.pendentes} na fila
          </button>
        )}
        {c.falhas > 0 && (
          <button type="button" className={botaoBorda} onClick={reenviar} disabled={!!progresso}>
            <Icone icone={RotateCcw} className="size-4" />
            Pôr falhas na fila de novo
          </button>
        )}
      </div>
      <ul className="divide-y divide-borda border border-borda bg-superficie">
        {c.envios.map((e) => (
          <li key={e.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
            <span aria-hidden className="w-1 self-stretch" style={{ background: e.produtoCor ?? "transparent" }} />
            <span className="min-w-0 flex-1">
              {e.leadId ? (
                <Link to={`/leads?editar=${e.leadId}`} className="block truncate text-sm font-semibold text-tatame hover:text-limao">
                  {e.nome}
                </Link>
              ) : (
                <span className="block truncate text-sm font-semibold text-tatame">{e.nome}</span>
              )}
              <span className="block truncate text-xs text-apoio">
                {e.email}
                {e.erro && <span className="text-alerta"> · {e.erro}</span>}
              </span>
            </span>
            <span
              className={cn(
                "flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-rotulo",
                e.descadastrou ? "text-apoio" : e.status === "enviado" ? "text-limao" : e.status === "falhou" ? "text-alerta" : "text-apoio",
              )}
            >
              <Icone icone={e.descadastrou ? MailX : e.status === "falhou" ? TriangleAlert : e.status === "enviado" ? Check : Send} className="size-4" />
              <span className="hidden sm:inline">{e.descadastrou ? "Descadastrou" : e.status === "enviado" ? "Enviado" : e.status === "falhou" ? "Falhou" : "Na fila"}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Nova campanha ─────────────────────────────────────────────── */

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

function NovaCampanhaEmail({ aoFechar }: { aoFechar: (criada?: number) => void }) {
  const qc = useQueryClient();
  const { data: leads, isPending: carregando } = useLeads();
  const { data: produtos } = useProdutos();
  const status = useStatusEmail();
  const [passo, setPasso] = useState<1 | 2>(1);
  const [nome, setNome] = useState("");
  const [assunto, setAssunto] = useState("");
  const [corpo, setCorpo] = useState("Olá, {primeiro_nome}!\n\n");
  const { data: marcas } = useMarcas();
  const linkWhats = useLinkWhatsapp();
  const [visual, setVisual] = useState<VisualEmail | null>(null);
  // Começa com a primeira marca que já tem logo, e o botão de WhatsApp pronto.
  useEffect(() => {
    if (visual || !marcas) return;
    const m = marcas.find((x) => x.logo) ?? null;
    setVisual({ marca: m?.chave ?? "", botaoTexto: "Falar no WhatsApp", botaoLink: linkWhats(m?.nome ?? null) });
  }, [marcas, visual, linkWhats]);
  const v = visual ?? { marca: "", botaoTexto: "", botaoLink: "" };
  const marcaAtual = marcas?.find((m) => m.chave === v.marca) ?? null;
  // O número do WhatsApp chega depois: completa o link se ele ainda estiver vazio.
  const linkPadrao = linkWhats(marcaAtual?.nome ?? null);
  useEffect(() => {
    if (visual && !visual.botaoLink && visual.botaoTexto === "Falar no WhatsApp" && linkPadrao) setVisual({ ...visual, botaoLink: linkPadrao });
  }, [visual, linkPadrao]);
  function trocarMarca(chave: string) {
    const m = marcas?.find((x) => x.chave === chave) ?? null;
    // Link do WhatsApp acompanha a marca; link próprio fica como está.
    const link = !v.botaoLink || v.botaoLink.startsWith("https://wa.me/") ? linkWhats(m?.nome ?? null) : v.botaoLink;
    setVisual({ ...v, marca: chave, botaoLink: link });
  }
  const [teste, setTeste] = useState(status.data?.remetente?.email ?? "");
  const [msgTeste, setMsgTeste] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<Set<number>>(() => new Set());
  const [produto, setProduto] = useState("");
  const [etapa, setEtapa] = useState("");
  const [uf, setUf] = useState("");
  const [busca, setBusca] = useState("");
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const produtoId = produto ? Number(produto) : null;
  const produtoNome = produtos?.find((p) => p.id === produtoId)?.nome ?? null;
  const comEmail = useMemo(() => (leads ?? []).filter((l) => l.email && EMAIL_OK.test(l.email.trim())), [leads]);
  const filtrados = useMemo(() => {
    const t = normalizar(busca.trim());
    return comEmail.filter((l) => {
      const negocio = negocioDoLead(l, produtoId);
      if (produtoId != null && !negocio) return false;
      if (etapa && (etapa === "sem" ? !!negocio : negocio?.etapa !== etapa)) return false;
      if (uf && l.uf !== uf) return false;
      return !t || normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.email ?? ""} ${l.municipio ?? ""}`).includes(t);
    });
  }, [comEmail, produtoId, etapa, uf, busca]);
  const todosMarcados = filtrados.length > 0 && filtrados.every((l) => selecionados.has(l.id));
  const enderecos = new Set(comEmail.filter((l) => selecionados.has(l.id)).map((l) => l.email!.trim().toLowerCase())).size;
  const corpoHtml = ehHtml(corpo);
  const pronto1 = nome.trim() && assunto.trim() && corpo.trim() && (corpoHtml || !v.botaoTexto.trim() || v.botaoLink.trim());
  const comVisual = !!v.marca && !corpoHtml;
  const previa = usePrevia({ assunto, corpo, leadId: [...selecionados][0], ...v }, passo === 1 && (comVisual || corpoHtml));
  // HTML pronto não usa o botão nem a faixa da marca (só a {logo}, se tiver).
  const dadosVisual = corpoHtml ? { marca: v.marca } : v;

  async function mandarTeste() {
    setMsgTeste(null);
    try {
      await api("email/teste", { method: "POST", body: JSON.stringify({ assunto, corpo, para: teste, leadId: [...selecionados][0], ...dadosVisual }) });
      setMsgTeste(`Enviado para ${teste}. Confira a caixa de entrada (e o spam).`);
    } catch (e) {
      setMsgTeste(e instanceof Error ? e.message : "Não deu para enviar o teste.");
    }
  }

  async function criarEEnviar() {
    setErro(null);
    try {
      const nova = await api<{ id: number; destinatarios: number }>("email/campanhas", {
        method: "POST",
        body: JSON.stringify({ nome, assunto, corpo, leadIds: [...selecionados], ...dadosVisual }),
      });
      setProgresso(`0 de ${nova.destinatarios} enviados`);
      await enviarTudo(nova.id, (e, f, r) => setProgresso(`${e} de ${e + f + r} enviados${f ? ` · ${f} falharam` : ""}`));
      qc.invalidateQueries({ queryKey: ["email"] });
      aoFechar(nova.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para criar a campanha.");
      setProgresso(null);
      qc.invalidateQueries({ queryKey: ["email"] });
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !progresso && aoFechar()}>
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col p-5 sm:p-6">
        <DialogTitle>Nova campanha de e-mail</DialogTitle>
        <DialogDescription>
          {passo === 1
            ? "Use {primeiro_nome}, {nome}, {organizacao} e {produto} no texto. O link de descadastro entra sozinho no rodapé."
            : `Escolha quem recebe (até ${MAX}). Endereço repetido recebe uma vez só; quem se descadastrou nunca recebe.`}
        </DialogDescription>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {passo === 1 ? (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Nome da campanha (só no CRM)</span>
                <input className={campo} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Academia · placar virtual" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Assunto</span>
                <input className={campo} value={assunto} maxLength={200} onChange={(e) => setAssunto(e.target.value)} placeholder="{primeiro_nome}, o placar foi útil?" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Texto</span>
                <textarea className={cn(campo, "resize-y py-2.5")} rows={10} value={corpo} onChange={(e) => setCorpo(e.target.value)} />
                {corpoHtml ? (
                  <span className="text-xs text-limao">
                    HTML reconhecido: vai como está (o rodapé de descadastro entra sozinho). Escreva <strong>{"{logo}"}</strong> onde a logo da marca deve aparecer. Use cores
                    no próprio elemento (style="…"): o Gmail ignora o CSS do &lt;head&gt; e o fundo do &lt;body&gt;.
                  </span>
                ) : (
                  <span className="text-xs text-apoio">
                    Linha em branco separa parágrafos, **texto** fica em negrito e links viram clicáveis. Também pode colar um HTML pronto.
                  </span>
                )}
              </label>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
                <label className="flex flex-col gap-1.5">
                  <span className="rotulo">Visual (marca)</span>
                  <select className={campo} value={v.marca} onChange={(e) => trocarMarca(e.target.value)}>
                    <option value="">Simples, sem marca</option>
                    {marcas?.map((m) => (
                      <option key={m.chave} value={m.chave}>
                        {m.nome}
                        {m.logo ? "" : " (sem logo)"}
                      </option>
                    ))}
                  </select>
                </label>
                {!corpoHtml && (
                  <label className="flex flex-col gap-1.5">
                    <span className="rotulo">Texto do botão</span>
                    <input
                      className={campo}
                      value={v.botaoTexto}
                      maxLength={40}
                      onChange={(e) => setVisual({ ...v, botaoTexto: e.target.value })}
                      placeholder="Vazio = sem botão"
                    />
                  </label>
                )}
              </div>
              {!corpoHtml && v.botaoTexto.trim() && (
                <label className="flex flex-col gap-1.5">
                  <span className="rotulo">Link do botão</span>
                  <input
                    className={campo}
                    type="url"
                    value={v.botaoLink}
                    onChange={(e) => setVisual({ ...v, botaoLink: e.target.value })}
                    placeholder="https://wa.me/55…"
                  />
                  <span className="text-xs text-apoio">Padrão: abre o WhatsApp da Nuvox com a mensagem pronta (a conversa começada pelo lead é grátis).</span>
                </label>
              )}
              {marcaAtual && !marcaAtual.logo && (
                <p className="border-l-2 border-alerta px-3 text-xs text-tatame">
                  {marcaAtual.nome} ainda não tem logo: o e-mail sai com o nome escrito. Envie a logo em Configurar → Marcas dos e-mails.
                </p>
              )}
              {(comVisual || corpoHtml) &&
                (previa.data ? (
                  <PreviaHtml html={previa.data.html} altura={520} />
                ) : previa.isError ? (
                  <p role="alert" className="text-xs text-alerta">{previa.error.message}</p>
                ) : corpoHtml ? (
                  <PreviaHtml html={corpo} />
                ) : null)}
              <div className="flex flex-col gap-1.5">
                <span className="rotulo">Enviar um teste para</span>
                <div className="flex gap-2">
                  <input className={campo} type="email" value={teste} onChange={(e) => setTeste(e.target.value)} aria-label="E-mail de teste" />
                  <button type="button" className={botaoBorda} onClick={mandarTeste} disabled={!pronto1 || !teste}>
                    Testar
                  </button>
                </div>
                {msgTeste && <span className="text-xs text-tatame">{msgTeste}</span>}
              </div>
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
                <label className="relative">
                  <span className="sr-only">Buscar</span>
                  <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
                  <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" className={cn(campo, "pl-9")} />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="min-h-11 text-xs font-semibold uppercase tracking-rotulo text-tatame hover:text-limao"
                  onClick={() =>
                    setSelecionados((s) => {
                      const n = new Set(s);
                      if (todosMarcados) filtrados.forEach((l) => n.delete(l.id));
                      else filtrados.forEach((l) => n.size < MAX && n.add(l.id));
                      return n;
                    })
                  }
                >
                  {todosMarcados ? "Desmarcar os filtrados" : `Marcar os ${Math.min(filtrados.length, MAX)} filtrados`}
                </button>
                <span className="num text-xs text-apoio">
                  <span className={cn("font-semibold", selecionados.size > MAX ? "text-alerta" : "text-tatame")}>{selecionados.size}</span> leads ·{" "}
                  {enderecos} e-mails
                </span>
              </div>
              <div className="border border-borda">
                {carregando ? (
                  <div className="p-3">
                    <SkeletonLinhas linhas={5} altura="h-11" />
                  </div>
                ) : filtrados.length === 0 ? (
                  <p className="p-3 text-sm text-apoio">Nenhum lead com e-mail nesse filtro.</p>
                ) : (
                  <ul className="divide-y divide-borda">
                    {filtrados.slice(0, 400).map((l) => {
                      const negocio = negocioDoLead(l, produtoId);
                      return (
                        <li key={l.id}>
                          <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-superficie">
                            <input
                              type="checkbox"
                              checked={selecionados.has(l.id)}
                              onChange={() =>
                                setSelecionados((s) => {
                                  const n = new Set(s);
                                  if (n.has(l.id)) n.delete(l.id);
                                  else n.add(l.id);
                                  return n;
                                })
                              }
                              className="size-5 shrink-0 accent-[#D4FF3D]"
                            />
                            <span aria-hidden className="w-1 self-stretch" style={{ background: negocio?.produtoCor ?? "transparent" }} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-tatame">{l.nome}</span>
                              <span className="block truncate text-xs text-apoio">
                                {[l.email, l.organizacao, negocio ? ROTULO_ETAPA[negocio.etapa as Etapa] : null].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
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
            <button type="button" className={botaoBorda} onClick={() => setPasso(1)} disabled={!!progresso}>
              Voltar
            </button>
          )}
          {passo === 1 ? (
            <button type="button" className={cn(botaoLimao, "flex-1")} disabled={!pronto1} onClick={() => setPasso(2)}>
              Escolher leads
            </button>
          ) : (
            <button
              type="button"
              className={cn(botaoLimao, "flex-1")}
              disabled={!selecionados.size || selecionados.size > MAX || !!progresso}
              onClick={criarEEnviar}
            >
              <Icone icone={Send} className="size-4" />
              {progresso ? "Enviando…" : `Enviar para ${enderecos} e-mails`}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
