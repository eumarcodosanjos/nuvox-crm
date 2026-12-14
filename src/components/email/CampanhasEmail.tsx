import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, MailCheck, MailX, Plus, RotateCcw, Send, Settings, TriangleAlert } from "lucide-react";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useProdutos } from "@/hooks/useProdutos";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { TEXTOS_PRONTOS, type ConteudoModelo, type ModeloEmail } from "./modelosEmail";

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
type CampanhaEmail = ResumoEmail & { id: number; nome: string; assunto: string; marca: string | null; criadaEm: string };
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
type DetalheEmail = CampanhaEmail & { metricas?: { rastreados: number; aberturas: number; clicaram: number; cliques: number }; corpo: string; modelo: ModeloEmail; conteudo: ConteudoModelo | null; logo: string | null; marca: string | null; botaoTexto: string | null; botaoLink: string | null; envios: EnvioEmail[] };
type MarcaEmail = { chave: string; nome: string; cor: string; fundo: "escuro" | "claro"; logoId: string | null; logo: string | null };
type LogoEmail = { id: string; nome: string; marca: string; fundo: "escuro" | "claro"; altura: number; enviada: boolean; logo: string };
type VisualEmail = { marca: string; logo: string; botaoTexto: string; botaoLink: string };

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";
const botaoLimao = "flex min-h-11 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40";
const botaoBorda =
  "flex min-h-11 items-center justify-center gap-2 border border-borda px-4 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame disabled:opacity-40";
const botaoPeq =
  "flex min-h-11 items-center justify-center gap-1.5 px-3 text-[13px] font-semibold disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao";

/** Mesmo critério do servidor: o texto é um HTML pronto? */
const ehHtml = (t: string) =>
  /^\s*(<!doctype\s+html|<html[\s>])/i.test(t) || /<\/?(table|div|p|br|body|a|img|h[1-6]|span|td|tr)[\s/>]/i.test(t);

/** Prévia do e-mail HTML num quadro isolado (sem scripts, sem acesso ao CRM). */
/** Título de campanha para a lista: "{primeiro_nome}, seu exame" vira "Nome, seu exame" (o e-mail enviado já troca pelo nome real). */
const ROTULOS_MARCADOR: Record<string, string> = { primeiro_nome: "Nome", nome: "Nome", organizacao: "Organização", produto: "Produto" };
const semMarcadores = (t: string) => t.replace(/\{(\w+)\}/g, (todo, k: string) => ROTULOS_MARCADOR[k] ?? todo);

function PreviaHtml({ html, altura = 420, ajustar = false }: { html: string; altura?: number; ajustar?: boolean }) {
  const [alt, setAlt] = useState(altura);
  return (
    <iframe
      title="Prévia do e-mail"
      // Sem scripts; "allow-same-origin" só para medir a altura do conteúdo e mostrar o e-mail inteiro.
      sandbox={ajustar ? "allow-same-origin" : ""}
      srcDoc={html}
      onLoad={(e) => {
        if (!ajustar) return;
        const doc = e.currentTarget.contentDocument;
        if (doc) setAlt(Math.max(200, doc.body.scrollHeight + 8));
      }}
      style={{ height: ajustar ? alt : altura }}
      className="block w-full min-w-0 border-0 bg-white"
    />
  );
}

function useLogos() {
  return useQuery({ queryKey: ["email", "logos"], queryFn: () => api<LogoEmail[]>("email/logos"), staleTime: 5 * 60_000 });
}

/** Miniatura da logo sobre o fundo em que ela vai aparecer no e-mail. */
function MiniLogo({ l, ativo, onClick, rotulo }: { l: { logo: string; fundo: "escuro" | "claro"; nome: string }; ativo: boolean; onClick: () => void; rotulo?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      title={l.nome}
      className={cn(
        "flex h-14 w-36 shrink-0 items-center justify-center border-2 px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao",
        ativo ? "border-limao" : "border-transparent hover:border-degrau-2",
      )}
      style={{ background: l.fundo === "claro" ? "#FFFFFF" : "#0A0A0A" }}
    >
      <img src={l.logo} alt={rotulo ?? l.nome} className="max-h-8 w-auto max-w-full object-contain" />
    </button>
  );
}

function useMarcas() {
  return useQuery({ queryKey: ["email", "marcas"], queryFn: () => api<MarcaEmail[]>("email/marcas"), staleTime: 5 * 60_000 });
}

/** Prévia montada pelo servidor (mesmo HTML que vai no envio, com a logo da marca). */
function usePrevia(dados: { assunto: string; corpo: string; leadId?: number; modelo?: ModeloEmail; conteudo?: ConteudoModelo | null } & Partial<VisualEmail>, ativo: boolean) {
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
    <div className="flex flex-col gap-3">
      {!id && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="flex min-h-11 shrink-0 items-center gap-1.5 bg-limao px-3.5 text-[13px] font-bold text-podio hover:bg-[#c4ef2d] disabled:opacity-40"
            onClick={() => setNova(true)}
            disabled={!pronto}
            title={pronto ? undefined : "Termine a configuração do e-mail"}
          >
            <Icone icone={Plus} className="size-4" strokeWidth={3} />
            Nova campanha
          </button>
          <ResumoConfig status={status.data} carregando={status.isPending} aoAbrir={() => setConfig(true)} />
          <button
            type="button"
            onClick={() => setConfig(true)}
            aria-label="Configurar e-mail"
            title="Configurar e-mail e marcas"
            className="ml-auto flex size-11 shrink-0 items-center justify-center text-apoio hover:text-tatame focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
          >
            <Icone icone={Settings} className="size-5" />
          </button>
        </div>
      )}
      {!id && <CreditoAws />}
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

/* ── Crédito da AWS (estimado) ─────────────────────────────────── */

type CreditoEmail =
  | { informado: false; usdPorEmail: number; enviadosMes: number; gastoMes: number }
  | { informado: true; usdPorEmail: number; inicial: number; desde: string; enviadosDesde: number; gastoDesde: number; saldo: number; cobreEmails: number; enviadosMes: number; gastoMes: number };

const dolar = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "USD" });
const numero = (n: number) => n.toLocaleString("pt-BR");

function CreditoAws() {
  const qc = useQueryClient();
  const { data: c } = useQuery({ queryKey: ["email", "credito"], queryFn: () => api<CreditoEmail>("email/credito"), staleTime: 60_000 });
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const salvar = useMutation({
    mutationFn: (v: string) => api<CreditoEmail>("email/credito", { method: "PUT", body: JSON.stringify({ valor: v }) }),
    onSuccess: (novo) => {
      qc.setQueryData(["email", "credito"], novo);
      setEditando(false);
    },
  });
  if (!c) return null;
  const pct = c.informado && c.inicial > 0 ? Math.max(0, Math.min(100, (c.saldo / c.inicial) * 100)) : 0;
  const baixo = c.informado && (c.saldo < 5 || pct < 15);
  return (
    <div className="flex flex-col gap-2 border border-borda bg-superficie px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="rotulo !text-[10px]">Crédito na Amazon (estimado)</p>
          {c.informado ? (
            <p className={cn("num mt-0.5 text-xl font-semibold", baixo ? "text-alerta" : "text-limao")}>
              {dolar(c.saldo)}
              <span className="ml-2 inline-block whitespace-nowrap text-xs font-normal text-apoio">cobre ~{numero(c.cobreEmails)} e-mails</span>
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-apoio">Informe o saldo do seu crédito para acompanhar aqui.</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setValor(c.informado ? c.saldo.toFixed(2).replace(".", ",") : "");
            salvar.reset();
            setEditando(true);
          }}
          className="min-h-11 shrink-0 px-2 text-xs font-semibold text-tatame hover:text-limao focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
        >
          {c.informado ? "Atualizar" : "Informar saldo"}
        </button>
      </div>
      {c.informado && (
        <span aria-hidden className="block h-1.5 bg-borda">
          <span className={cn("block h-full", baixo ? "bg-alerta" : "bg-limao")} style={{ width: `${pct}%` }} />
        </span>
      )}
      <p className="num text-xs text-apoio">
        Este mês: {numero(c.enviadosMes)} e-mails ({dolar(c.gastoMes)})
        {c.informado && ` · desde ${new Date(c.desde).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}: ${numero(c.enviadosDesde)} enviados`}
      </p>
      <Dialog open={editando} onOpenChange={setEditando}>
        <DialogContent className="max-w-sm p-5">
          <DialogTitle>Saldo de crédito da AWS</DialogTitle>
          <DialogDescription>
            Veja em AWS → Billing → Credits e digite o saldo de hoje, em dólares. O CRM desconta US$ 0,10 a cada 1.000 e-mails enviados daqui para a frente.
          </DialogDescription>
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              salvar.mutate(valor);
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="rotulo">Saldo (US$)</span>
              <input className={campo} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 187,50" autoFocus />
            </label>
            {salvar.isError && (
              <p role="alert" className="border-l-2 border-alerta px-2 text-xs text-alerta">
                {salvar.error.message}
              </p>
            )}
            <button type="submit" disabled={!valor.trim() || salvar.isPending} className={botaoLimao}>
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ResumoConfig({ status: s, carregando, aoAbrir }: { status?: StatusEmail; carregando: boolean; aoAbrir: () => void }) {
  if (carregando || !s) return <span className="h-4 w-40 animate-pulse bg-superficie" />;
  const passos = [
    { ok: s.configurado && !s.erro, texto: "Chaves do Amazon SES na Cloudflare" },
    { ok: !!s.remetente, texto: "Remetente definido" },
    { ok: !!s.dominio?.verificado, texto: "Domínio verificado (DNS)" },
    { ok: !!s.conta?.producao, texto: "Fora do modo de teste (sandbox)" },
  ];
  const faltam = passos.filter((p) => !p.ok);
  if (!faltam.length && !s.erro) {
    return (
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-apoio" title={`Enviando como ${s.remetente?.nome} <${s.remetente?.email}>`}>
        <Icone icone={MailCheck} className="size-4 shrink-0 text-limao" />
        <span className="truncate">{s.remetente?.email}</span>
        {s.conta && (
          <span className="num hidden shrink-0 sm:inline">
            · {s.conta.enviados24h ?? 0}/{(s.conta.limite24h ?? 0).toLocaleString("pt-BR")} hoje
          </span>
        )}
      </p>
    );
  }
  return (
    <button
      type="button"
      onClick={aoAbrir}
      title={[s.erro, ...faltam.map((p) => p.texto)].filter(Boolean).join(" · ")}
      className="flex min-h-11 min-w-0 items-center gap-1.5 text-left text-xs font-semibold text-alerta"
    >
      <Icone icone={TriangleAlert} className="size-4 shrink-0" />
      <span className="truncate">{s.erro ? "Erro no e-mail" : `Falta configurar: ${faltam[0]!.texto.toLowerCase()}`}</span>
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
      <DialogContent className="flex max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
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

/** Faixa escura ou clara? Mede o brilho da parte visível da logo (texto branco → faixa escura). */
function medirLogo(url: string) {
  return new Promise<{ fundo: "escuro" | "claro"; altura: 36 | 48 }>((ok) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = Math.min(200, img.width);
        c.height = Math.max(1, Math.round((img.height * c.width) / img.width));
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let soma = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3]! < 128) continue;
          soma += (0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255;
          n++;
        }
        ok({ fundo: n && soma / n < 0.45 ? "claro" : "escuro", altura: img.width / img.height < 3.2 ? 48 : 36 });
      } catch {
        ok({ fundo: "escuro", altura: 36 });
      }
    };
    img.onerror = () => ok({ fundo: "escuro", altura: 36 });
    img.src = url;
  });
}

function MarcasEmail() {
  const qc = useQueryClient();
  const { data: marcas, isPending } = useMarcas();
  const { data: logos } = useLogos();
  const [erro, setErro] = useState<string | null>(null);
  const atualizar = () => {
    setErro(null);
    qc.invalidateQueries({ queryKey: ["email", "marcas"] });
    qc.invalidateQueries({ queryKey: ["email", "logos"] });
    qc.invalidateQueries({ queryKey: ["email", "previa"] });
  };
  const escolher = useMutation({
    mutationFn: ({ chave, logoId }: { chave: string; logoId: string }) => api(`email/marcas/${chave}`, { method: "PUT", body: JSON.stringify({ logoId }) }),
    onSuccess: atualizar,
    onError: (e) => setErro(e.message),
  });
  const enviar = useMutation({
    mutationFn: (corpo: unknown) => api("email/logos", { method: "POST", body: JSON.stringify(corpo) }),
    onSuccess: atualizar,
    onError: (e) => setErro(e.message),
  });
  const apagar = useMutation({
    mutationFn: (id: string) => api(`email/logos/${id}`, { method: "DELETE" }),
    onSuccess: atualizar,
    onError: (e) => setErro(e.message),
  });
  const ocupado = escolher.isPending || enviar.isPending || apagar.isPending;

  async function subir(m: MarcaEmail, arquivo: File | undefined) {
    if (!arquivo) return;
    if (!["image/png", "image/jpeg", "image/gif"].includes(arquivo.type)) return setErro("Use PNG, JPG ou GIF (os e-mails não mostram SVG nem WebP).");
    if (arquivo.size > 300 * 1024) return setErro("Logo grande demais: até 300 KB.");
    try {
      const a = await lerArquivo(arquivo);
      const medida = await medirLogo(`data:${a.mime};base64,${a.dados}`);
      enviar.mutate({ ...a, ...medida, marca: m.chave, nome: arquivo.name.replace(/\.[a-z]+$/i, "").slice(0, 60) });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para ler o arquivo.");
    }
  }

  return (
    <section className="flex flex-col gap-3 border-t border-borda pt-5">
      <div>
        <p className="font-titulo text-[13px] text-tatame">Marcas dos e-mails</p>
        <p className="mt-1 text-sm text-apoio">
          Todas as versões de logo ficam guardadas aqui. Toque numa para virar a padrão da marca; na campanha dá para escolher outra. A logo vai embutida no próprio
          e-mail. Para enviar uma nova, use PNG com fundo transparente.
        </p>
      </div>
      {isPending && <SkeletonLinhas linhas={3} altura="h-16" />}
      {erro && (
        <p role="alert" className="border-l-2 border-alerta px-3 text-sm text-alerta">
          {erro}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {marcas?.map((m) => {
          const daMarca = (logos ?? []).filter((l) => l.marca === m.chave);
          return (
            <li key={m.chave} className="flex flex-col gap-2 border border-borda p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-tatame">
                  <span aria-hidden className="size-2.5" style={{ background: m.cor }} />
                  {m.nome}
                </span>
                <span className={cn("text-[11px] font-semibold uppercase tracking-rotulo", m.logo ? "text-apoio" : "text-alerta")}>
                  {m.logo ? `${daMarca.length} ${daMarca.length === 1 ? "versão" : "versões"}` : "Sem logo"}
                </span>
              </div>
              <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
                {daMarca.map((l) => (
                  <div key={l.id} className="relative shrink-0">
                    <MiniLogo l={l} ativo={m.logoId === l.id} onClick={() => !ocupado && escolher.mutate({ chave: m.chave, logoId: l.id })} />
                    {l.enviada && (
                      <button
                        type="button"
                        aria-label={`Apagar ${l.nome}`}
                        title="Apagar esta logo"
                        disabled={ocupado}
                        onClick={() => apagar.mutate(l.id)}
                        className="absolute right-0 top-0 flex size-6 items-center justify-center bg-podio/80 text-xs text-apoio hover:text-alerta"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                <label
                  className={cn("flex h-14 w-28 shrink-0 cursor-pointer items-center justify-center gap-1 border-2 border-dashed border-borda text-xs font-semibold text-apoio hover:border-tatame hover:text-tatame", ocupado && "opacity-40")}
                >
                  <Icone icone={Plus} className="size-4" />
                  Enviar
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/gif"
                    className="sr-only"
                    disabled={ocupado}
                    onChange={(e) => {
                      void subir(m, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </li>
          );
        })}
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
  const { data: marcas } = useMarcas();
  if (isPending) return <SkeletonLinhas linhas={4} altura="h-16" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;
  if (!data.length) return <Vazio>Nenhuma campanha de e-mail ainda.</Vazio>;
  return (
    <ul className="-mx-4 border-y border-borda sm:mx-0 sm:border-x">
      {data.map((c) => {
        const marca = marcas?.find((m) => m.chave === c.marca) ?? null;
        const feitos = c.enviados + c.falhas;
        const parcial = c.total > 0 && feitos < c.total;
        return (
          <li key={c.id} className="border-b border-borda last:border-b-0">
            <button
              type="button"
              onClick={() => aoAbrir(c.id)}
              className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-superficie focus-visible:bg-superficie focus-visible:outline-none"
            >
              <span
                aria-hidden
                className="mt-0.5 flex size-10 shrink-0 items-center justify-center text-[15px] font-bold"
                style={{ background: `${marca?.cor ?? "#B5B5B0"}26`, color: marca?.cor ?? "#B5B5B0" }}
              >
                {(marca?.nome.replace(/^Nuvox\s*/i, "") || c.nome).slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[15px] font-semibold text-tatame">{semMarcadores(c.nome)}</span>
                  <span className="num ml-auto shrink-0 text-xs text-apoio">{dataLista(c.criadaEm)}</span>
                </span>
                <span className="block truncate text-sm text-apoio">{semMarcadores(c.assunto)}</span>
                <span className="num mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-apoio">
                  <span className={cn("flex items-center gap-1", c.enviados && "text-limao")}>
                    <Icone icone={Send} className="size-3" />
                    <span>
                      {c.enviados}
                      {c.total > 0 && <span className="text-apoio">/{c.total}</span>}
                      <span className="sr-only"> enviados</span>
                    </span>
                  </span>
                  {c.pendentes > 0 && <span>{c.pendentes} na fila</span>}
                  {c.falhas > 0 && <span className="text-alerta">{c.falhas} falharam</span>}
                  {c.descadastros > 0 && <span>{c.descadastros} descadastro{c.descadastros === 1 ? "" : "s"}</span>}
                  {marca && <span className="truncate">· {marca.nome}</span>}
                </span>
                {parcial && (
                  <span aria-hidden className="mt-1.5 block h-0.5 bg-borda">
                    <span className="block h-full bg-limao" style={{ width: `${Math.round((feitos / c.total) * 100)}%` }} />
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Data no estilo do Gmail: hora se for hoje, "3 de dez." se for este ano. */
function dataLista(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  const tz = { timeZone: "America/Sao_Paulo" } as const;
  if (d.toLocaleDateString("pt-BR", tz) === hoje.toLocaleDateString("pt-BR", tz)) return d.toLocaleTimeString("pt-BR", { ...tz, hour: "2-digit", minute: "2-digit" });
  if (d.getFullYear() === hoje.getFullYear()) return d.toLocaleDateString("pt-BR", { ...tz, day: "numeric", month: "short" });
  return d.toLocaleDateString("pt-BR", { ...tz, day: "2-digit", month: "2-digit", year: "2-digit" });
}

function Numeros({ r, className }: { r: ResumoEmail; className?: string }) {
  const itens = [
    { rotulo: "Enviados", valor: r.enviados, destaque: true },
    { rotulo: "Na fila", valor: r.pendentes },
    { rotulo: "Falharam", valor: r.falhas, alerta: true },
    { rotulo: "Descadastros", valor: r.descadastros },
  ];
  return (
    <dl className={cn("grid grid-cols-4 divide-x divide-borda border border-borda", className)}>
      {itens.map((i) => (
        <div key={i.rotulo} className="flex min-w-0 flex-col-reverse px-2 py-1.5 text-center sm:px-3">
          <dt className="truncate text-[10px] uppercase tracking-normal text-apoio sm:tracking-[0.08em]">{i.rotulo}</dt>
          <dd className={cn("num text-base font-semibold", i.alerta && i.valor ? "text-alerta" : i.destaque && i.valor ? "text-limao" : "text-tatame")}>{i.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

function Detalhe({ id, aoVoltar }: { id: number; aoVoltar: () => void }) {
  const qc = useQueryClient();
  const { data: c, isPending, isError, error, refetch } = useQuery({ queryKey: ["email", "campanhas", id], queryFn: () => api<DetalheEmail>(`email/campanhas/${id}`), refetchInterval: 30_000 });
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const previa = usePrevia(
    { assunto: c?.assunto ?? "", corpo: c?.corpo ?? "", modelo: c?.modelo ?? "simples", conteudo: c?.conteudo ?? null, marca: c?.marca ?? "", logo: c?.logo ?? "", botaoTexto: c?.botaoTexto ?? "", botaoLink: c?.botaoLink ?? "" },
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
    <section className="flex flex-col gap-3">
      {/* Barra do topo, como no Gmail: voltar à esquerda, ações à direita */}
      <div className="-mx-1 flex items-center gap-1">
        <button
          type="button"
          onClick={aoVoltar}
          aria-label="Voltar para a lista"
          className="flex size-11 shrink-0 items-center justify-center text-tatame hover:text-limao focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
        >
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <span className="min-w-0 flex-1 truncate text-xs text-apoio">{semMarcadores(c.nome)}</span>
        {c.falhas > 0 && (
          <button type="button" className={cn(botaoPeq, "text-tatame hover:text-limao")} onClick={reenviar} disabled={!!progresso} title="Pôr as falhas na fila de novo">
            <Icone icone={RotateCcw} className="size-4" />
            <span className="hidden sm:inline">Reenviar falhas</span>
          </button>
        )}
        {c.pendentes > 0 && (
          <button type="button" className={cn(botaoPeq, "bg-limao text-podio hover:bg-[#c4ef2d]")} onClick={enviar} disabled={!!progresso}>
            <Icone icone={Send} className="size-4" />
            Enviar {c.pendentes}
          </button>
        )}
      </div>

      {/* Assunto e remetente */}
      <div>
        <h2 className="text-lg font-semibold leading-snug text-tatame sm:text-xl">{previa.data?.assunto ?? semMarcadores(c.assunto)}</h2>
        <p className="num mt-1 text-xs text-apoio">
          {dataCurta.format(new Date(c.criadaEm))} · {c.total} destinatário{c.total === 1 ? "" : "s"}
        </p>
      </div>
      <Numeros r={c} />
      <section aria-label="Aberturas e cliques" className="space-y-2">
        {c.metricas?.rastreados ? (
          <>
            <dl className="grid grid-cols-3 divide-x divide-borda border border-borda text-center">
              <div className="px-1 py-2">
                <dt className="text-xs text-apoio">Taxa de abertura</dt>
                <dd className="num font-semibold text-limao">{(c.metricas.aberturas / c.metricas.rastreados).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })}</dd>
              </div>
              <div className="px-1 py-2">
                <dt className="text-xs text-apoio">Cliques no botão</dt>
                <dd className="num font-semibold">{c.metricas.cliques}</dd>
              </div>
              <div className="px-1 py-2">
                <dt className="text-xs text-apoio">Pessoas que clicaram</dt>
                <dd className="num font-semibold">{c.metricas.clicaram}</dd>
              </div>
            </dl>
            <p className="text-xs text-apoio">{c.metricas.aberturas} aberturas únicas em {c.metricas.rastreados} envios rastreados. Aberturas e cliques podem incluir atividade automática dos aplicativos de e-mail.</p>
          </>
        ) : <p className="text-xs text-apoio">{c.enviados ? "Esses envios foram feitos sem rastreamento de aberturas e cliques." : "Aberturas e cliques aparecem após o envio."}</p>}
      </section>
      {(progresso || erro) && (
        <p role={erro ? "alert" : "status"} className={cn("border-l-2 px-3 text-sm", erro ? "border-alerta text-alerta" : "border-limao text-tatame")}>
          {erro ?? progresso}
        </p>
      )}

      {/* O e-mail, do tamanho real (sem caixa de rolagem dentro da página) */}
      <div className="-mx-4 sm:mx-0 sm:border sm:border-borda">
        {previa.data ? (
          <PreviaHtml html={previa.data.html} ajustar />
        ) : (
          <p className="whitespace-pre-wrap px-4 text-sm text-apoio">{c.corpo}</p>
        )}
      </div>

      <p className="rotulo mt-2">Destinatários</p>
      <ul className="-mx-4 divide-y divide-borda border-y border-borda sm:mx-0 sm:border-x">
        {c.envios.map((e) => (
          <li key={e.id} className="flex min-h-12 items-center gap-3 px-4 py-1.5">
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

/** O corpo salvo usa o renderizador de e-mail já existente, da prévia até o envio. */
function corpoDaCampanha(texto: string, formato: "texto" | "html", temLogo: boolean) {
  const corpo = texto.trim();
  if (!corpo) return "";
  if (formato === "texto" && !ehHtml(corpo)) return corpo;
  const html = formato === "html"
    ? corpo
    : `<div>${corpo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>")}</div>`;
  if (!temLogo || /\{logo\}/i.test(html)) return ehHtml(html) ? html : `<div>${html}</div>`;
  const topo = '<div style="padding:16px 20px">{logo}</div>';
  return /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, (tag) => tag + topo) : topo + html;
}

/** Busca o fundo mais próximo do local onde a logo será inserida. */
function fundoDaLogo(html: string): "claro" | "escuro" {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let no = walker.nextNode();
  while (no && !/\{logo\}/i.test(no.textContent ?? "")) no = walker.nextNode();
  const cor = doc.createElement("canvas").getContext("2d");
  if (!cor) return "claro";
  for (let el: HTMLElement | null = no?.parentElement ?? doc.body; el; el = el.parentElement) {
    const estilo = (el as HTMLElement).style;
    const fundo = estilo?.backgroundColor || el.getAttribute("bgcolor");
    if (!fundo) continue;
    cor.fillStyle = "rgba(0, 0, 0, 0)";
    cor.fillStyle = fundo;
    const hex = /^#([0-9a-f]{6})$/i.exec(cor.fillStyle);
    if (!hex) continue;
    const rgb = hex[1]!.match(/../g)!.map((x) => {
      const c = Number.parseInt(x, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! > 0.179 ? "claro" : "escuro";
  }
  return "claro";
}

function NovaCampanhaEmail({ aoFechar }: { aoFechar: (criada?: number) => void }) {
  const qc = useQueryClient();
  const { data: produtos } = useProdutos();
  const { data: logos, isError: erroLogos } = useLogos();
  const status = useStatusEmail();
  const [assunto, setAssunto] = useState("");
  const [texto, setTexto] = useState("");
  const [formato, setFormato] = useState<"texto" | "html">("texto");
  const { data: marcas } = useMarcas();
  const [marca, setMarca] = useState("");
  const [produto, setProduto] = useState("");
  const [quantidade, setQuantidade] = useState("");
  const [destinoTeste, setDestinoTeste] = useState<string | null>(null);
  const [progresso, setProgresso] = useState("");
  const [revisar, setRevisar] = useState(false);
  const fundo = useMemo(() => formato === "html" ? fundoDaLogo(texto) : "claro", [formato, texto]);
  const marcaAtual = marcas?.find((m) => m.chave === marca);
  const daMarca = logos?.filter((l) => l.marca === marca) ?? [];
  const logoAtual = daMarca.find((l) => l.fundo === fundo && l.id === marcaAtual?.logoId)
    ?? daMarca.find((l) => l.fundo === fundo)
    ?? daMarca.find((l) => l.id === marcaAtual?.logoId)
    ?? daMarca[0];
  const corpo = corpoDaCampanha(texto, formato, !!logoAtual);
  const publico = useQuery({
    queryKey: ["email", "publico", produto],
    queryFn: () => api<{ disponiveis: number; exemplo: number | null; limite: number }>(
      `email/publico?produto=${encodeURIComponent(produto)}`,
    ),
  });
  const maximo = publico.data ? Math.min(publico.data.disponiveis, publico.data.limite) : 0;
  // Campo vazio = todos os disponíveis (antes o botão ficava travado sem explicar).
  const qtd = quantidade.trim() === "" ? maximo : Number(quantidade);
  const mensagem = { assunto: assunto.trim(), corpo, marca: logoAtual?.marca ?? "", logo: logoAtual?.id ?? "" };
  const corpoGrande = mensagem.corpo.length > 200000;
  const pronta = !!mensagem.assunto && !!mensagem.corpo && !corpoGrande;
  const previa = usePrevia({ ...mensagem, leadId: publico.data?.exemplo ?? undefined }, !!corpo && !corpoGrande);
  const para = destinoTeste ?? status.data?.remetente?.email ?? "";
  const teste = useMutation({
    mutationFn: () => api("email/teste", {
      method: "POST",
      body: JSON.stringify({ ...mensagem, para, leadId: publico.data?.exemplo }),
    }),
  });
  const enviar = useMutation({
    mutationFn: async () => {
      const nova = await api<{ id: number; destinatarios: number }>("email/campanhas", {
        method: "POST",
        body: JSON.stringify({ ...mensagem, nome: mensagem.assunto, produtoId: produto || null, quantidade: qtd }),
      });
      setProgresso(`0 de ${nova.destinatarios} enviados`);
      try {
        await enviarTudo(nova.id, (e, f, r) => setProgresso(`${e} de ${e + f + r} enviados${f ? ` · ${f} falharam` : ""}`));
      } finally {
        void qc.invalidateQueries({ queryKey: ["email"] });
        aoFechar(nova.id);
      }
    },
  });
  const podeEnviar = pronta && Number.isInteger(qtd) && qtd > 0 && qtd <= maximo;
  const ocupado = enviar.isPending || teste.isPending;
  const produtoNome = produto ? produtos?.filter((p) => produto.split(",").includes(String(p.id))).map((p) => p.nome).join(" + ") : undefined;

  function usarTextoPronto(id: string) {
    const pronto = TEXTOS_PRONTOS.find((t) => t.id === id);
    if (!pronto) return;
    const { assunto, corpo, conteudo: c } = pronto.dados;
    setAssunto(assunto);
    setFormato("texto");
    setTexto([c.titulo, c.subtitulo, corpo, ...c.beneficios.map(({ t, d }) => `• ${t}${d ? `: ${d}` : ""}`), c.fechamentoTitulo, c.fechamentoTexto, c.assinatura].filter(Boolean).join("\n\n"));
    setProduto(/^\d+$/.test(pronto.marca) ? pronto.marca : "");
    setQuantidade("");
    setMarca(pronto.marca);
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !ocupado && aoFechar()}>
      <DialogContent className="flex max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>Nova campanha de e-mail</DialogTitle>
        <DialogDescription className="sr-only">Escreva a mensagem e escolha os destinatários.</DialogDescription>
        <div className="mt-4 min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          {revisar ? (
            <div className="space-y-2 text-sm">
              <p className="font-semibold">Enviar para {qtd} {qtd === 1 ? "endereço" : "endereços"}?</p>
              <p>{produtoNome ?? "Todos os produtos"} · {mensagem.assunto}</p>
            </div>
          ) : (
            <div className="grid gap-3">
              <label className="grid gap-1 text-sm">Assunto
                <input className={campo} maxLength={200} value={assunto} onChange={(e) => setAssunto(e.target.value)} />
              </label>
              <div className="flex flex-wrap items-end gap-2">
                <div role="group" aria-label="Formato da mensagem" className="flex gap-1">
                  {(["texto", "html"] as const).map((f) => (
                    <button key={f} type="button" aria-pressed={formato === f}
                      className={cn(botaoBorda, formato === f && "border-limao text-limao")} onClick={() => setFormato(f)}>
                      {f === "texto" ? "Texto" : "HTML"}
                    </button>
                  ))}
                </div>
                <select aria-label="Usar texto pronto" className={cn(campo, "w-auto max-w-full flex-1")} value="" onChange={(e) => usarTextoPronto(e.target.value)}>
                  <option value="">Usar texto pronto…</option>
                  {TEXTOS_PRONTOS.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
                </select>
              </div>
              <label className="grid gap-1 text-sm">Mensagem
                <textarea className={cn(campo, "min-h-36 py-2", formato === "html" && "font-mono")}
                  rows={6} value={texto} maxLength={190000} onChange={(e) => setTexto(e.target.value)}
                  onPaste={(e) => { if (ehHtml(e.clipboardData.getData("text/plain"))) setFormato("html"); }}
                  placeholder={formato === "html" ? "Cole seu HTML" : "Escreva ou cole o texto do e-mail"} />
              </label>
              {corpoGrande && <p role="alert" className="text-sm text-alerta">A mensagem passou do limite de tamanho.</p>}
              <div className="flex items-end gap-2">
                <label className="grid min-w-0 flex-1 gap-1 text-sm">Logo
                  <select className={campo} value={marca} onChange={(e) => setMarca(e.target.value)}>
                    <option value="">Sem logo</option>
                    {marcas?.filter((m) => logos?.some((l) => l.marca === m.chave)).map((m) => <option key={m.chave} value={m.chave}>{m.nome}</option>)}
                  </select>
                </label>
                {logoAtual && <div className={cn("flex h-11 max-w-24 items-center rounded px-2", logoAtual.fundo === "claro" ? "bg-white" : "bg-[#0B0B0B]")}>
                  <img src={logoAtual.logo} alt={logoAtual.nome} className="max-h-8 max-w-full object-contain" />
                </div>}
              </div>
              {erroLogos && <p role="alert" className="text-sm text-alerta">Não foi possível carregar as logos.</p>}
              <div className="grid grid-cols-2 gap-2">
                <div role="group" aria-label="Público" className="col-span-2 grid gap-1 text-sm">
                  <span>Público <span className="text-xs text-apoio">(escolha um ou mais)</span></span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" aria-pressed={!produto} className={cn(botaoBorda, !produto && "border-limao text-limao")} onClick={() => { setProduto(""); setQuantidade(""); }}>
                      Todos
                    </button>
                    {produtos?.map((p) => {
                      const ids = produto ? produto.split(",") : [];
                      const ativo = ids.includes(String(p.id));
                      return (
                        <button key={p.id} type="button" aria-pressed={ativo} className={cn(botaoBorda, ativo && "border-limao text-limao")}
                          onClick={() => {
                            const novo = ativo ? ids.filter((x) => x !== String(p.id)) : [...ids, String(p.id)];
                            setProduto(novo.join(","));
                            setQuantidade("");
                          }}>
                          {p.nome.replace(/^Nuvox\s+/i, "")}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="col-span-2 grid gap-1 text-sm sm:col-span-1">Quantidade
                  <input className={campo} type="number" min={1} max={maximo || undefined} step={1} value={quantidade} placeholder={maximo ? `Todos (${maximo})` : ""} onChange={(e) => setQuantidade(e.target.value)} />
                </label>
              </div>
              {publico.isPending ? <p role="status" className="text-xs text-apoio">Consultando destinatários…</p> :
                publico.isError ? <p role="alert" className="text-sm text-alerta">{publico.error.message}</p> :
                <p className="text-xs text-apoio">{maximo} disponíveis para esta campanha. Deixe a quantidade vazia para enviar a todos; ou digite um número (leads mais recentes primeiro).</p>}
              {corpo && !corpoGrande && <section aria-label="Prévia do e-mail" className="min-w-0 overflow-hidden border border-borda">
                <h3 className="px-3 py-2 text-sm font-semibold">Prévia</h3>
                {previa.data && <PreviaHtml html={previa.data.html} altura={370} />}
                {previa.isPending && <p role="status" className="px-3 pb-3 text-sm">Montando prévia…</p>}
                {previa.isError && <p role="alert" className="px-3 pb-3 text-sm text-alerta">{previa.error.message}</p>}
              </section>}
              <details className="min-w-0">
                <summary className="cursor-pointer text-sm font-semibold">Enviar teste</summary>
                <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <input aria-label="E-mail de teste" className={cn(campo, "min-w-0")} type="email" value={para} onChange={(e) => setDestinoTeste(e.target.value)} />
                  <button type="button" className={botaoBorda} disabled={!pronta || !para.trim() || ocupado} onClick={() => teste.mutate()}>Enviar teste</button>
                </div>
                {teste.isSuccess && <p role="status" className="text-xs">Teste enviado.</p>}
                {teste.isError && <p role="alert" className="text-sm text-alerta">{teste.error.message}</p>}
              </details>
            </div>
          )}
        </div>
        {enviar.isError && !progresso && <p role="alert" className="mt-3 text-sm text-alerta">{enviar.error.message}</p>}
        {progresso && <p role="status" className="mt-3 text-sm">{progresso}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" className={botaoBorda} disabled={ocupado}
            onClick={() => revisar ? setRevisar(false) : aoFechar()}>{revisar ? "Voltar" : "Cancelar"}</button>
          <button type="button" className={cn(botaoLimao, "flex-1")} disabled={!podeEnviar || ocupado}
            onClick={() => revisar ? enviar.mutate() : setRevisar(true)}>
            {enviar.isPending ? "Enviando…" : revisar ? "Confirmar envio" : "Revisar envio"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
