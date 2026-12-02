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
import { predefinido, TEXTOS_PRONTOS, VAZIO, type ConteudoModelo, type ModeloEmail } from "./modelosEmail";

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
type DetalheEmail = CampanhaEmail & { corpo: string; modelo: ModeloEmail; conteudo: ConteudoModelo | null; logo: string | null; marca: string | null; botaoTexto: string | null; botaoLink: string | null; envios: EnvioEmail[] };
type MarcaEmail = { chave: string; nome: string; cor: string; fundo: "escuro" | "claro"; logoId: string | null; logo: string | null };
type LogoEmail = { id: string; nome: string; marca: string; fundo: "escuro" | "claro"; altura: number; enviada: boolean; logo: string };
type VisualEmail = { marca: string; logo: string; botaoTexto: string; botaoLink: string };

const dataCurta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";
const botaoLimao = "flex min-h-11 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d] disabled:opacity-40";
const botaoBorda =
  "flex min-h-11 items-center justify-center gap-2 border border-borda px-4 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame disabled:opacity-40";
const MAX = 500;
const botaoPeq =
  "flex min-h-11 items-center justify-center gap-1.5 px-3 text-[13px] font-semibold disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao";

/** Mesmo critério do servidor: o texto é um HTML pronto? */
const ehHtml = (t: string) =>
  /^\s*(<!doctype\s+html|<html[\s>])/i.test(t) || /<\/?(table|div|p|br|body|a|img|h[1-6]|span|td|tr)[\s/>]/i.test(t);

/** Prévia do e-mail HTML num quadro isolado (sem scripts, sem acesso ao CRM). */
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
      className="w-full border-0 bg-white"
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
                  <span className="truncate text-[15px] font-semibold text-tatame">{c.nome}</span>
                  <span className="num ml-auto shrink-0 text-xs text-apoio">{dataLista(c.criadaEm)}</span>
                </span>
                <span className="block truncate text-sm text-apoio">{c.assunto}</span>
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
  const { data: c, isPending, isError, error, refetch } = useQuery({ queryKey: ["email", "campanhas", id], queryFn: () => api<DetalheEmail>(`email/campanhas/${id}`) });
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
        <span className="min-w-0 flex-1 truncate text-xs text-apoio">{c.nome}</span>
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
        <h2 className="text-lg font-semibold leading-snug text-tatame sm:text-xl">{previa.data?.assunto ?? c.assunto}</h2>
        <p className="num mt-1 text-xs text-apoio">
          {dataCurta.format(new Date(c.criadaEm))} · {c.total} destinatário{c.total === 1 ? "" : "s"}
        </p>
      </div>
      <Numeros r={c} />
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
  const [modelo, setModelo] = useState<ModeloEmail>("editorial");
  const [conteudo, setConteudo] = useState<ConteudoModelo>(VAZIO);
  // Texto mexido à mão: trocar marca/modelo não apaga o que a pessoa escreveu.
  const [editado, setEditado] = useState(false);
  const mudarConteudo = (parte: Partial<ConteudoModelo>) => {
    setConteudo((c) => ({ ...c, ...parte }));
    setEditado(true);
  };
  const { data: marcas } = useMarcas();
  const linkWhats = useLinkWhatsapp();
  const [visual, setVisual] = useState<VisualEmail | null>(null);
  // Começa com a primeira marca que já tem logo, e o botão de WhatsApp pronto.
  useEffect(() => {
    if (visual || !marcas) return;
    const m = marcas.find((x) => x.logo) ?? null;
    const novo = { marca: m?.chave ?? "", logo: "", botaoTexto: "Falar no WhatsApp", botaoLink: linkWhats(m?.nome ?? null) };
    setVisual(aplicar(novo, "editorial", true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marcas, visual, linkWhats]);

  /** Preenche assunto, texto e campos com o texto pronto do modelo daquela marca. */
  function aplicar(vis: VisualEmail, mod: ModeloEmail, forcar = false): VisualEmail {
    const p = predefinido(vis.marca, mod);
    if (!p || (editado && !forcar)) return vis;
    setAssunto(p.assunto);
    setCorpo(p.corpo);
    setConteudo(p.conteudo);
    setEditado(false);
    return { ...vis, botaoTexto: p.botaoTexto };
  }
  /** Começa de uma campanha pronta: nome, marca, modelo e todos os textos. */
  function usarPronto(id: string) {
    const t = TEXTOS_PRONTOS.find((x) => x.id === id);
    if (!t) return;
    const m = marcas?.find((x) => x.chave === t.marca) ?? null;
    setNome(t.nome);
    setModelo(t.modelo);
    setAssunto(t.dados.assunto);
    setCorpo(t.dados.corpo);
    setConteudo(structuredClone(t.dados.conteudo));
    setEditado(true);
    setVisual({ marca: t.marca, logo: "", botaoTexto: t.dados.botaoTexto, botaoLink: linkWhats(m?.nome ?? null) });
  }
  function trocarModelo(m: ModeloEmail) {
    setModelo(m);
    if (visual) setVisual(aplicar(visual, m));
  }
  const v = visual ?? { marca: "", logo: "", botaoTexto: "", botaoLink: "" };
  const { data: logos } = useLogos();
  const logosDaMarca = (logos ?? []).filter((l) => l.marca === v.marca);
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
    const novo = { ...v, marca: chave, logo: "", botaoLink: link };
    setVisual(chave ? aplicar(novo, modelo) : novo);
    if (!chave) setModelo("simples");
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
  const modeloAtivo: ModeloEmail = comVisual ? modelo : "simples";
  const previa = usePrevia(
    { assunto, corpo, leadId: [...selecionados][0], ...v, modelo: modeloAtivo, conteudo: modeloAtivo === "simples" ? null : conteudo },
    passo === 1 && (comVisual || corpoHtml),
  );
  // HTML pronto não usa o botão nem a faixa da marca (só a {logo}, se tiver).
  const dadosVisual = corpoHtml ? { marca: v.marca, logo: v.logo } : { ...v, modelo: modeloAtivo, conteudo: modeloAtivo === "simples" ? undefined : conteudo };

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
      <DialogContent className="flex max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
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
                <span className="rotulo">Começar de uma campanha pronta</span>
                <select className={campo} defaultValue="" onChange={(e) => usarPronto(e.target.value)}>
                  <option value="">Em branco (texto padrão do modelo)</option>
                  {TEXTOS_PRONTOS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Nome da campanha (só no CRM)</span>
                <input className={campo} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Academia · placar virtual" />
              </label>
              <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr]">
                <label className="flex flex-col gap-1.5">
                  <span className="rotulo">Marca</span>
                  <select className={campo} value={v.marca} onChange={(e) => trocarMarca(e.target.value)}>
                    <option value="">Sem marca</option>
                    {marcas?.map((m) => (
                      <option key={m.chave} value={m.chave}>
                        {m.nome}
                        {m.logo ? "" : " (sem logo)"}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-col gap-1.5">
                  <span className="rotulo">Modelo</span>
                  <div className="grid grid-cols-3 border border-borda" role="radiogroup" aria-label="Modelo do e-mail">
                    {(["simples", "editorial", "destaque"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={modeloAtivo === m}
                        disabled={!v.marca || corpoHtml}
                        onClick={() => trocarModelo(m)}
                        className={cn(
                          "min-h-11 text-[13px] font-semibold disabled:opacity-40",
                          modeloAtivo === m ? "bg-tatame text-podio" : "text-apoio hover:text-tatame",
                        )}
                      >
                        {m === "simples" ? "Simples" : m === "editorial" ? "Editorial" : "Destaque"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {modeloAtivo !== "simples" && editado && (
                <button
                  type="button"
                  onClick={() => visual && setVisual(aplicar(visual, modelo, true))}
                  className="self-start text-xs font-semibold text-limao underline underline-offset-4"
                >
                  Trocar pelo texto pronto do modelo
                </button>
              )}
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Assunto</span>
                <input
                  className={campo}
                  value={assunto}
                  maxLength={200}
                  onChange={(e) => {
                    setAssunto(e.target.value);
                    setEditado(true);
                  }}
                  placeholder="{primeiro_nome}, o placar foi útil?"
                />
              </label>
              {modeloAtivo !== "simples" && (
                <>
                  <label className="flex flex-col gap-1.5">
                    <span className="rotulo">{modeloAtivo === "destaque" ? "Etiqueta (no topo escuro)" : "Frase de destaque (acima do título)"}</span>
                    <input className={campo} value={conteudo.etiqueta} maxLength={60} onChange={(e) => mudarConteudo({ etiqueta: e.target.value })} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="rotulo">Título</span>
                    <input className={campo} value={conteudo.titulo} maxLength={120} onChange={(e) => mudarConteudo({ titulo: e.target.value })} />
                  </label>
                  {modeloAtivo === "destaque" && (
                    <label className="flex flex-col gap-1.5">
                      <span className="rotulo">Subtítulo (no topo escuro)</span>
                      <textarea className={cn(campo, "resize-y py-2.5")} rows={2} value={conteudo.subtitulo} maxLength={300} onChange={(e) => mudarConteudo({ subtitulo: e.target.value })} />
                    </label>
                  )}
                </>
              )}
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Texto</span>
                <textarea
                  className={cn(campo, "resize-y py-2.5")}
                  rows={modeloAtivo === "simples" ? 10 : 4}
                  value={corpo}
                  onChange={(e) => {
                    setCorpo(e.target.value);
                    setEditado(true);
                  }}
                />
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
              {modeloAtivo !== "simples" && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="rotulo mb-1.5">Benefícios (até 4)</legend>
                  {[0, 1, 2, 3].map((i) => {
                    const b = conteudo.beneficios[i] ?? { t: "", d: "" };
                    const mudar = (parte: Partial<typeof b>) => {
                      const lista = [0, 1, 2, 3].map((j) => (j === i ? { ...b, ...parte } : (conteudo.beneficios[j] ?? { t: "", d: "" })));
                      mudarConteudo({ beneficios: lista });
                    };
                    return (
                      <div key={i} className="grid gap-1.5 sm:grid-cols-[1fr_1.6fr]">
                        <input className={campo} value={b.t} maxLength={60} onChange={(e) => mudar({ t: e.target.value })} placeholder={`Benefício ${i + 1}`} aria-label={`Benefício ${i + 1}: título`} />
                        <input className={campo} value={b.d} maxLength={160} onChange={(e) => mudar({ d: e.target.value })} placeholder="Uma linha explicando" aria-label={`Benefício ${i + 1}: descrição`} />
                      </div>
                    );
                  })}
                </fieldset>
              )}
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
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
              {marcaAtual && logosDaMarca.length > 1 && (
                <div className="flex flex-col gap-1.5">
                  <span className="rotulo">Logo</span>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {logosDaMarca.map((l) => (
                      <MiniLogo
                        key={l.id}
                        l={l}
                        ativo={(v.logo || marcaAtual.logoId) === l.id}
                        onClick={() => setVisual({ ...v, logo: l.id === marcaAtual.logoId ? "" : l.id })}
                      />
                    ))}
                  </div>
                </div>
              )}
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
              {modeloAtivo === "editorial" && (
                <label className="flex flex-col gap-1.5">
                  <span className="rotulo">Linha abaixo do botão</span>
                  <input className={campo} value={conteudo.linhaBotao} maxLength={160} onChange={(e) => mudarConteudo({ linhaBotao: e.target.value })} placeholder="Ex.: preço ou próximo passo" />
                </label>
              )}
              {modeloAtivo === "destaque" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="rotulo">Faixa final: título</span>
                    <input className={campo} value={conteudo.fechamentoTitulo} maxLength={100} onChange={(e) => mudarConteudo({ fechamentoTitulo: e.target.value })} />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="rotulo">Faixa final: texto</span>
                    <input className={campo} value={conteudo.fechamentoTexto} maxLength={200} onChange={(e) => mudarConteudo({ fechamentoTexto: e.target.value })} />
                  </label>
                </div>
              )}
              {modeloAtivo !== "simples" && (
                <label className="flex flex-col gap-1.5">
                  <span className="rotulo">Assinatura (abaixo do seu nome)</span>
                  <input className={campo} value={conteudo.assinatura} maxLength={80} onChange={(e) => mudarConteudo({ assinatura: e.target.value })} />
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
          {passo === 1 && (
            <button type="button" className={botaoBorda} onClick={() => aoFechar()}>
              Cancelar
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
