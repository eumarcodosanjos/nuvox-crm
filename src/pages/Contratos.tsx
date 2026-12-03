import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Copy, Download, ExternalLink, FileSignature, MessageSquare, Plus, Search, Send, Trash2, Upload } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { botaoBorda, botaoLimao, campo } from "@/components/contratos/campos";
import { ChatContrato } from "@/components/contratos/ChatContrato";
import { FormContrato } from "@/components/contratos/FormContrato";
import { PreviaContrato } from "@/components/contratos/PreviaContrato";
import {
  useAnexarArquivo,
  useContrato,
  useContratos,
  useCriarContrato,
  useExcluirContrato,
  useRemoverArquivo,
  useSalvarContrato,
  useStatusContrato,
  type ContratoDetalhe,
  type ContratoResumo,
  type EfeitosAssinatura,
  type StatusContrato,
} from "@/hooks/useContratos";
import { useLead, useLeads } from "@/hooks/useLeads";
import { useProdutos } from "@/hooks/useProdutos";
import { baixarPdf } from "@/lib/contratos/pdf";
import { dadosPadrao, escopoPadrao, fmtData, gerarContrato, listaE, MODELOS, type ChaveModelo, type DadosContrato } from "@/lib/contratos/modelos";
import { moeda, normalizar } from "@/lib/formato";
import { cn } from "@/lib/utils";

const STATUS: Record<StatusContrato, { rotulo: string; cor: string }> = {
  rascunho: { rotulo: "Rascunho", cor: "text-apoio" },
  aguardando: { rotulo: "Aguardando assinatura", cor: "text-[#F5A623]" },
  assinado: { rotulo: "Assinado", cor: "text-limao" },
  encerrado: { rotulo: "Encerrado", cor: "text-apoio" },
  cancelado: { rotulo: "Cancelado", cor: "text-alerta" },
};

const modeloDoProduto = (nome: string): ChaveModelo | null => {
  const n = nome.toLowerCase();
  if (n.includes("federa") || n.includes("sistemas")) return "sistemas";
  if (n.includes("combat")) return "combat";
  if (n.includes("academia")) return "academia";
  if (n.includes("gov")) return "govescolar";
  return null;
};

const curto = (nome: string) => nome.replace(/^Nuvox\s+/, "").replace("Federações", "Sistemas");
const nomesDe = (c: { produtos: { nome: string }[] }) => listaE(c.produtos.map((p) => curto(p.nome)));

const diasAte = (iso: string) => Math.ceil((new Date(`${iso}T12:00:00Z`).getTime() - Date.now()) / 86_400_000);

export default function Contratos() {
  const { id } = useParams<{ id?: string }>();
  const numero = Number(id) || null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {numero ? <Detalhe id={numero} /> : <Lista />}
    </div>
  );
}

/* ── Lista ─────────────────────────────────────────────────────── */

function Lista() {
  const { data, isPending, isError, error, refetch } = useContratos();
  const [novo, setNovo] = useState(false);
  const [chat, setChat] = useState(false);
  const [status, setStatus] = useState<StatusContrato | "todos">("todos");
  const [produto, setProduto] = useState<string | null>(null);
  const [busca, setBusca] = useState("");

  const produtos = useMemo(() => [...new Set((data ?? []).flatMap((c) => c.produtos.map((p) => p.nome)))], [data]);
  const filtrados = useMemo(() => {
    const t = normalizar(busca.trim());
    return (data ?? []).filter(
      (c) => (status === "todos" || c.status === status) && (!produto || c.produtos.some((p) => p.nome === produto)) && (!t || normalizar(`${c.cliente} ${c.contato}`).includes(t)),
    );
  }, [data, status, produto, busca]);

  return (
    <>
      <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Contratos" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cn(botaoLimao, "shrink-0")} onClick={() => setChat(true)}>
          <Icone icone={MessageSquare} className="size-4" strokeWidth={3} />
          Por chat
        </button>
        <button type="button" className={cn(botaoBorda, "shrink-0")} onClick={() => setNovo(true)}>
          <Icone icone={Plus} className="size-4" strokeWidth={3} />
          Formulário
        </button>
        <label className="relative min-w-0 basis-full sm:basis-0 sm:flex-1">
          <span className="sr-only">Buscar contrato</span>
          <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente" className={cn(campo, "pl-9")} />
        </label>
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Filtrar contratos">
        {(["todos", "rascunho", "aguardando", "assinado", "encerrado"] as const).map((s) => (
          <Filtro key={s} ativo={status === s} aoClicar={() => setStatus(s)}>
            {s === "todos" ? "Todos" : STATUS[s].rotulo}
          </Filtro>
        ))}
        {produtos.length > 1 && <span aria-hidden className="mx-1 w-px shrink-0 bg-borda" />}
        {produtos.length > 1 &&
          produtos.map((p) => (
            <Filtro key={p} ativo={produto === p} aoClicar={() => setProduto(produto === p ? null : p)}>
              {curto(p)}
            </Filtro>
          ))}
      </div>

      {isPending ? (
        <SkeletonLinhas linhas={4} altura="h-16" />
      ) : isError ? (
        <Erro mensagem={error.message} aoTentar={() => refetch()} />
      ) : !data.length ? (
        <Vazio>Nenhum contrato ainda. Toque em "Por chat" e escreva o que combinou com o cliente: o CRM monta o rascunho, gera o PDF e acompanha a assinatura pelo gov.br.</Vazio>
      ) : !filtrados.length ? (
        <Vazio>Nenhum contrato com esse filtro.</Vazio>
      ) : (
        <ul className="-mx-4 border-y border-borda sm:mx-0 sm:border-x">
          {filtrados.map((c) => (
            <li key={c.id} className="border-b border-borda last:border-b-0">
              <LinhaContrato c={c} />
            </li>
          ))}
        </ul>
      )}
      {novo && <NovoContrato aoFechar={() => setNovo(false)} />}
      {chat && <ChatContrato aoFechar={() => setChat(false)} />}
    </>
  );
}

function Filtro({ ativo, aoClicar, children }: { ativo: boolean; aoClicar: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={aoClicar}
      className={cn("min-h-9 shrink-0 border px-3 text-xs font-semibold", ativo ? "border-tatame text-tatame" : "border-borda text-apoio hover:text-tatame")}
    >
      {children}
    </button>
  );
}

function LinhaContrato({ c }: { c: ContratoResumo }) {
  const s = STATUS[c.status];
  const vence = c.status === "assinado" && c.fimMinimo ? diasAte(c.fimMinimo) : null;
  const partes = [c.valorImplantacao > 0 && `${moeda(c.valorImplantacao)} de implantação`, c.valorMensal > 0 && `${moeda(c.valorMensal)}/mês`].filter(Boolean);
  return (
    <Link to={`/contratos/${c.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-superficie focus-visible:bg-superficie focus-visible:outline-none">
      <span aria-hidden className="mt-0.5 flex size-10 shrink-0 items-center justify-center text-[15px] font-bold" style={{ background: `${c.produtoCor}26`, color: c.produtoCor }}>
        {curto(c.produto).slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[15px] font-semibold text-tatame">{c.cliente}</span>
          <span className={cn("ml-auto shrink-0 text-xs font-semibold", s.cor)}>{s.rotulo}</span>
        </span>
        <span className="block truncate text-sm text-apoio">
          {nomesDe(c)}
          {c.produtos.length < 2 && ` · ${MODELOS[c.modelo]?.nome ?? c.modelo}`}
        </span>
        <span className="num mt-0.5 block truncate text-xs text-apoio">
          {partes.length ? partes.join(" · ") : "Valores a definir"}
          {c.assinadoEm && ` · assinado em ${fmtData(c.assinadoEm.slice(0, 10))}`}
          {vence != null && vence <= 90 && vence >= 0 && <span className="text-[#F5A623]"> · período mínimo termina em {vence} dias</span>}
        </span>
      </span>
    </Link>
  );
}

/* ── Novo contrato ─────────────────────────────────────────────── */

function NovoContrato({ aoFechar }: { aoFechar: () => void }) {
  const navigate = useNavigate();
  const { data: leads, isPending } = useLeads();
  const { data: produtos } = useProdutos();
  const criar = useCriarContrato();
  const [busca, setBusca] = useState("");
  const [leadId, setLeadId] = useState<number | null>(null);
  const [produtoIds, setProdutoIds] = useState<number[]>([]);
  const { data: lead } = useLead(leadId);

  const lista = useMemo(() => {
    const t = normalizar(busca.trim());
    return (leads ?? [])
      .filter((l) => !t || normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.municipio ?? ""}`).includes(t))
      .slice(0, 30);
  }, [leads, busca]);
  const escolhido = leads?.find((l) => l.id === leadId) ?? null;
  const escolhidos = produtoIds.flatMap((id) => {
    const p = produtos?.find((x) => x.id === id);
    const modelo = p ? modeloDoProduto(p.nome) : null;
    return p && modelo ? [{ p, modelo }] : [];
  });
  const alternar = (id: number) => setProdutoIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  function criarRascunho() {
    if (!leadId || !escolhidos.length) return;
    // Preenche com o que o CRM já sabe do cliente e, em cada sistema, do negócio daquele produto.
    const dados: Partial<DadosContrato> = {
      contratanteNome: lead?.organizacao || lead?.nome || "",
      contratanteEndereco: lead?.municipio ? [lead.municipio, lead.uf].filter(Boolean).join("/") : "",
      principalParcelas: dadosPadrao(escolhidos[0]!.modelo).principalParcelas,
      itens: escolhidos.map(({ p, modelo }) => {
        const negocio = lead?.negocio && lead.negocio.produto_id === p.id ? lead.negocio : null;
        return { chave: modelo, escopo: escopoPadrao(modelo), principalValor: negocio?.valor_implantacao ?? 0, mensalidadeValor: negocio?.valor_mensal ?? 0 };
      }),
    };
    criar.mutate({ leadId, produtoIds: escolhidos.map((e) => e.p.id), dados }, { onSuccess: (c) => navigate(`/contratos/${c.id}`) });
  }

  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="flex max-w-lg flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>Novo contrato</DialogTitle>
        <DialogDescription>Escolha o cliente (lead) e um ou mais sistemas. O contrato nasce como rascunho, com os dados que o CRM já tem.</DialogDescription>
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <label className="relative">
            <span className="sr-only">Buscar cliente</span>
            <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
            <input className={cn(campo, "pl-9")} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar lead por nome, organização ou cidade" />
          </label>
          <ul className="max-h-56 overflow-y-auto border border-borda">
            {isPending && <li className="p-3 text-sm text-apoio">Carregando…</li>}
            {lista.map((l) => (
              <li key={l.id} className="border-b border-borda last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    setLeadId(l.id);
                    setProdutoIds(l.negocio?.produtoId ? [l.negocio.produtoId] : []);
                  }}
                  aria-pressed={leadId === l.id}
                  className={cn("flex min-h-11 w-full flex-col items-start justify-center px-3 py-1.5 text-left hover:bg-podio", leadId === l.id && "bg-podio")}
                >
                  <span className="text-sm font-semibold text-tatame">{l.organizacao || l.nome}</span>
                  <span className="text-xs text-apoio">{[l.organizacao ? l.nome : null, l.municipio && `${l.municipio}${l.uf ? `/${l.uf}` : ""}`].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
            {!isPending && !lista.length && <li className="p-3 text-sm text-apoio">Nenhum lead encontrado.</li>}
          </ul>
          {escolhido && (
            <div className="flex flex-col gap-1.5">
              <span className="rotulo">Sistemas do contrato (escolha um ou mais)</span>
              <div className="grid grid-cols-2 gap-1.5">
                {produtos?.map((p) => {
                  const marcado = produtoIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={marcado}
                      onClick={() => alternar(p.id)}
                      className={cn("flex min-h-11 items-center gap-2 border px-3 text-left text-sm font-semibold", marcado ? "border-tatame text-tatame" : "border-borda text-apoio hover:text-tatame")}
                    >
                      <span aria-hidden className={cn("flex size-4 shrink-0 items-center justify-center border text-[11px] leading-none", marcado ? "border-limao bg-limao text-podio" : "border-borda")}>
                        {marcado ? "✓" : ""}
                      </span>
                      <span aria-hidden className="size-2.5 shrink-0" style={{ background: p.cor }} />
                      {p.nome.replace("Nuvox Federações", "Nuvox Sistemas")}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {criar.isError && (
            <p role="alert" className="border-l-2 border-alerta px-3 text-xs text-alerta">
              {criar.error.message}
            </p>
          )}
        </div>
        <div className="mt-4 flex gap-2">
          <button type="button" className={botaoBorda} onClick={aoFechar}>
            Cancelar
          </button>
          <button type="button" className={cn(botaoLimao, "flex-1")} disabled={!leadId || !escolhidos.length || criar.isPending} onClick={criarRascunho}>
            {criar.isPending ? "Criando…" : escolhidos.length > 1 ? `Criar rascunho com ${escolhidos.length} sistemas` : "Criar rascunho"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Detalhe ───────────────────────────────────────────────────── */

const nomeArquivo = (c: ContratoDetalhe) => `Contrato ${c.produtos.map((p) => curto(p.nome)).join(" + ")} - ${c.cliente}.pdf`.replace(/[^\w.\- +À-ÿ]/g, "");

function Detalhe({ id }: { id: number }) {
  const { data: c, isPending, isError, error, refetch } = useContrato(id);
  // Fica aqui (não no formulário, que recomeça a cada salvamento) para a mensagem de "assinado" não sumir.
  const [efeitos, setEfeitos] = useState<EfeitosAssinatura | null>(null);
  if (isPending) return <SkeletonLinhas linhas={6} altura="h-14" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;
  // key: ao salvar, o formulário recomeça do que está no servidor.
  return <DetalheContrato key={`${c.id}-${c.atualizadoEm}`} c={c} efeitos={efeitos} aoEfeitos={setEfeitos} />;
}

function DetalheContrato({ c, efeitos, aoEfeitos }: { c: ContratoDetalhe; efeitos: EfeitosAssinatura | null; aoEfeitos: (e: EfeitosAssinatura | null) => void }) {
  const navigate = useNavigate();
  const salvar = useSalvarContrato(c.id);
  const mudar = useStatusContrato(c.id);
  const anexar = useAnexarArquivo(c.id);
  const remover = useRemoverArquivo(c.id);
  const excluir = useExcluirContrato();
  const [dados, setDados] = useState<DadosContrato>(c.dados);
  const [aviso, setAviso] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  const editavel = c.status === "rascunho" || c.status === "aguardando";
  const sujo = JSON.stringify(dados) !== JSON.stringify(c.dados);
  const doc = useMemo(() => gerarContrato(c.modelo, dados), [c.modelo, dados]);
  const s = STATUS[c.status];
  const erro = salvar.error?.message ?? mudar.error?.message ?? anexar.error?.message ?? remover.error?.message ?? excluir.error?.message ?? aviso;

  async function pdf() {
    setAviso(null);
    try {
      await baixarPdf(doc, nomeArquivo(c));
    } catch {
      setAviso("Não deu para gerar o PDF. Tente de novo.");
    }
  }

  function lerPdf(arquivo: File | undefined) {
    if (!arquivo) return;
    setAviso(null);
    if (arquivo.type !== "application/pdf" && !/\.pdf$/i.test(arquivo.name)) return setAviso("Envie o arquivo em PDF.");
    if (arquivo.size > 1_300_000) return setAviso("PDF grande demais (até 1,3 MB). Comprima o arquivo e tente de novo.");
    const leitor = new FileReader();
    leitor.onload = () => anexar.mutate({ nome: arquivo.name, dados: String(leitor.result) });
    leitor.onerror = () => setAviso("Não deu para ler o arquivo.");
    leitor.readAsDataURL(arquivo);
  }

  const mensagem = `Olá! Segue o contrato ${c.produtos.length > 1 ? "dos sistemas" : "do sistema"} ${nomesDe(c)} para assinatura pelo gov.br.\n\n1. Abra assinador.iti.br e entre com a sua conta gov.br\n2. Escolha o PDF que estou enviando e assine\n3. Me devolva o PDF assinado\n\nQualquer dúvida é só chamar.`;
  async function copiar() {
    try {
      await navigator.clipboard.writeText(mensagem);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setAviso("Não deu para copiar. Selecione o texto e copie.");
    }
  }

  function aoMudarStatus(status: StatusContrato, semArquivo = false) {
    setAviso(null);
    mudar.mutate({ status, semArquivo }, { onSuccess: (r) => aoEfeitos(r.efeitos) });
  }

  const fim = c.fimMinimo && c.status === "assinado" ? diasAte(c.fimMinimo) : null;

  return (
    <>
      <div className="-mx-1 flex items-center gap-1">
        <button type="button" onClick={() => navigate("/contratos")} aria-label="Voltar para os contratos" className="flex size-11 shrink-0 items-center justify-center text-tatame hover:text-limao focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao">
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <span className="min-w-0 flex-1 truncate text-xs text-apoio">Contratos</span>
        <span className={cn("shrink-0 text-xs font-semibold", s.cor)}>{s.rotulo}</span>
      </div>

      <div>
        <h1 className="text-xl font-semibold leading-snug text-tatame sm:text-2xl">{c.cliente}</h1>
        <p className="num mt-1 text-xs text-apoio">
          {nomesDe(c)}
          {c.produtos.length < 2 && ` · ${MODELOS[c.modelo].nome}`}
          {c.inicio && ` · começa em ${fmtData(c.inicio)}`}
          {c.fimMinimo && ` · período mínimo até ${fmtData(c.fimMinimo)}`}
        </p>
        {fim != null && fim <= 90 && fim >= 0 && <p className="mt-1 text-xs font-semibold text-[#F5A623]">O período mínimo termina em {fim} dias: hora de falar de renovação e reajuste.</p>}
      </div>

      {erro && (
        <p role="alert" className="border-l-2 border-alerta px-3 text-sm text-alerta">
          {erro}
        </p>
      )}
      {efeitos && (
        <p role="status" className="border-l-2 border-limao px-3 text-sm text-tatame">
          Contrato assinado.{efeitos.negocioFechado && (efeitos.sistemas > 1 ? " Negócios fechados no Pipeline." : " Negócio fechado no Pipeline.")}
          {efeitos.licencaCriada && " Cliente com mensalidade criado."}
          {efeitos.avisoAgendado && " Aviso de renovação agendado nas Tarefas."}
        </p>
      )}

      {/* Assinatura pelo gov.br */}
      <section className="flex flex-col gap-3 border border-borda bg-superficie p-4">
        <div className="flex items-center gap-2">
          <Icone icone={FileSignature} className="size-5 text-limao" />
          <h2 className="text-[15px] font-semibold text-tatame">Assinatura pelo gov.br</h2>
        </div>
        <ol className="flex flex-col gap-2 text-sm text-apoio">
          <Passo n={1} ok={c.status !== "rascunho"} texto={<>Confira os dados e <strong className="text-tatame">baixe o PDF</strong>.</>} />
          <Passo
            n={2}
            ok={c.status === "assinado" || c.status === "encerrado"}
            texto={
              <>
                Assine em <a className="font-semibold text-limao underline underline-offset-4" href="https://assinador.iti.br" target="_blank" rel="noreferrer">assinador.iti.br</a> com a sua conta gov.br (nível prata ou ouro). Cada pessoa assina o PDF que recebeu da anterior: você, o cliente e as testemunhas, se houver.
              </>
            }
          />
          <Passo n={3} ok={!!c.arquivo} texto={<>Com todas as assinaturas, <strong className="text-tatame">anexe o PDF final</strong> aqui.</>} />
          <Passo n={4} ok={c.status === "assinado" || c.status === "encerrado"} texto={<>Marque como <strong className="text-tatame">assinado</strong>: o negócio fecha e o cliente entra com a mensalidade.</>} />
        </ol>

        <div className="flex flex-wrap gap-2">
          <button type="button" className={botaoLimao} onClick={pdf}>
            <Icone icone={Download} className="size-4" />
            {c.status === "assinado" ? "Baixar PDF original" : "Baixar PDF"}
          </button>
          {editavel && (
            <a className={botaoBorda} href="https://assinador.iti.br" target="_blank" rel="noreferrer">
              <Icone icone={ExternalLink} className="size-4" />
              Abrir assinador do gov.br
            </a>
          )}
          {editavel && (
            <button type="button" className={botaoBorda} onClick={copiar}>
              <Icone icone={copiado ? Check : Copy} className="size-4" />
              {copiado ? "Copiado" : "Copiar mensagem p/ cliente"}
            </button>
          )}
        </div>

        {c.status === "rascunho" && (
          <button type="button" className={botaoBorda} disabled={mudar.isPending || sujo} title={sujo ? "Salve as alterações primeiro" : undefined} onClick={() => aoMudarStatus("aguardando")}>
            <Icone icone={Send} className="size-4" />
            Marcar como enviado para assinatura
          </button>
        )}

        {(c.status === "aguardando" || c.status === "assinado") && (
          <div className="flex flex-col gap-2 border-t border-borda pt-3">
            <span className="rotulo">PDF assinado</span>
            {c.arquivo ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <a className="font-semibold text-limao underline underline-offset-4" href={`/api/contratos/${c.id}/arquivo`} target="_blank" rel="noreferrer">
                  {c.arquivo.nome}
                </a>
                <span className="num text-xs text-apoio">{Math.max(1, Math.round(c.arquivo.tamanho / 1024))} KB</span>
                {c.status === "aguardando" && (
                  <button type="button" className="ml-auto flex min-h-11 items-center gap-1.5 px-2 text-xs font-semibold text-apoio hover:text-alerta" onClick={() => remover.mutate()}>
                    <Icone icone={Trash2} className="size-4" />
                    Trocar
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-apoio">Nenhum arquivo ainda. Válido também: o PDF com assinaturas de outro serviço.</p>
            )}
            {c.status === "aguardando" && (
              <div className="flex flex-wrap gap-2">
                <input ref={entrada} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => { lerPdf(e.target.files?.[0]); e.target.value = ""; }} />
                {!c.arquivo && (
                  <button type="button" className={botaoBorda} disabled={anexar.isPending} onClick={() => entrada.current?.click()}>
                    <Icone icone={Upload} className="size-4" />
                    {anexar.isPending ? "Enviando…" : "Anexar PDF assinado"}
                  </button>
                )}
                <button type="button" className={botaoLimao} disabled={!c.arquivo || mudar.isPending} onClick={() => aoMudarStatus("assinado")}>
                  <Icone icone={Check} className="size-4" />
                  Marcar como assinado
                </button>
              </div>
            )}
            {c.status === "aguardando" && !c.arquivo && (
              <button type="button" className="self-start text-xs text-apoio underline underline-offset-4 hover:text-tatame" onClick={() => aoMudarStatus("assinado", true)}>
                Assinou fora do CRM e não vou anexar o arquivo
              </button>
            )}
            <p className="text-xs text-apoio">
              Confira a validade das assinaturas em <a className="underline underline-offset-4" href="https://validar.iti.gov.br" target="_blank" rel="noreferrer">validar.iti.gov.br</a>.
            </p>
          </div>
        )}

        {c.status === "aguardando" && (
          <button type="button" className="self-start text-xs text-apoio underline underline-offset-4 hover:text-tatame" onClick={() => aoMudarStatus("rascunho")}>
            Voltar para rascunho (para editar)
          </button>
        )}
        {c.status === "assinado" && (
          <button type="button" className="self-start text-xs text-apoio underline underline-offset-4 hover:text-alerta" onClick={() => aoMudarStatus("encerrado")}>
            Encerrar contrato (o cliente deixa a receita recorrente)
          </button>
        )}
      </section>

      {/* Dados */}
      {editavel ? (
        <>
          <FormContrato chave={c.modelo} dados={dados} aoMudar={(p) => setDados((d) => ({ ...d, ...p }))} />
          <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-borda bg-podio px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <button type="button" className={cn(botaoLimao, "flex-1 sm:flex-none")} disabled={!sujo || salvar.isPending} onClick={() => salvar.mutate(dados)}>
              {salvar.isPending ? "Salvando…" : sujo ? "Salvar alterações" : "Salvo"}
            </button>
            {c.status === "rascunho" && (
              <button
                type="button"
                className={botaoBorda}
                disabled={excluir.isPending}
                onClick={() => {
                  if (window.confirm("Excluir este rascunho?")) excluir.mutate(c.id, { onSuccess: () => navigate("/contratos") });
                }}
              >
                <Icone icone={Trash2} className="size-4" />
                Excluir
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-apoio">Contrato {s.rotulo.toLowerCase()}: os dados não podem mais ser editados. Para mudar algo, crie um contrato novo ou um aditivo.</p>
      )}

      {/* Prévia */}
      <details className="group" open={!editavel}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[13px] font-semibold text-tatame [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="text-apoio transition-transform group-open:rotate-90">›</span>
          Prévia do contrato
        </summary>
        <div className="mt-2">
          <PreviaContrato doc={doc} />
        </div>
      </details>
    </>
  );
}

function Passo({ n, ok, texto }: { n: number; ok: boolean; texto: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={cn("num mt-0.5 flex size-5 shrink-0 items-center justify-center text-[11px] font-bold", ok ? "bg-limao text-podio" : "border border-borda text-apoio")}>{ok ? "✓" : n}</span>
      <span>{texto}</span>
    </li>
  );
}
