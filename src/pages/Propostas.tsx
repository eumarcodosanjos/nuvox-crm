import { useMemo, useRef, useState } from "react";
import { Download, ExternalLink, Plus, Search, Send, Trash2, Upload } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { botaoBorda, botaoLimao, Campo, campo } from "@/components/contratos/campos";
import { useLeads } from "@/hooks/useLeads";
import {
  useCriarProposta,
  useEnviarProposta,
  useExcluirProposta,
  usePropostas,
  useStatusProposta,
  useTrocarPdf,
  type Proposta,
  type StatusProposta,
} from "@/hooks/usePropostas";
import { moeda, normalizar } from "@/lib/formato";
import { cn } from "@/lib/utils";

const STATUS: Record<StatusProposta, { rotulo: string; classe: string }> = {
  aberta: { rotulo: "Aberta", classe: "border-limao/60 text-limao" },
  aceita: { rotulo: "Aceita", classe: "border-roxo text-tatame bg-roxo/30" },
  recusada: { rotulo: "Recusada", classe: "border-alerta/60 text-alerta" },
  vencida: { rotulo: "Vencida", classe: "border-borda text-apoio" },
};
const data = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const tamanho = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const valorDe = (p: Proposta) => p.valorImplantacao + p.valorAvulso;

export default function Propostas() {
  const { data: lista, isPending, isError, error, refetch } = usePropostas();
  const [novo, setNovo] = useState(false);
  const [aberta, setAberta] = useState<number | null>(null);
  const [status, setStatus] = useState<StatusProposta | "todas">("todas");
  const [busca, setBusca] = useState("");

  const filtradas = useMemo(() => {
    const t = normalizar(busca.trim());
    return (lista ?? []).filter((p) => (status === "todas" || p.status === status) && (!t || normalizar(`${p.cliente} ${p.contato} ${p.titulo}`).includes(t)));
  }, [lista, status, busca]);
  const atual = lista?.find((p) => p.id === aberta) ?? null;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Propostas" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cn(botaoLimao, "shrink-0")} onClick={() => setNovo(true)}>
          <Icone icone={Plus} className="size-4" strokeWidth={3} />
          Nova proposta
        </button>
        <label className="relative min-w-0 basis-full sm:basis-0 sm:flex-1">
          <span className="sr-only">Buscar proposta</span>
          <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente" className={cn(campo, "pl-9")} />
        </label>
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Filtrar propostas">
        {(["todas", "aberta", "aceita", "recusada", "vencida"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={cn("min-h-11 shrink-0 border px-4 text-[11px] font-semibold uppercase tracking-rotulo", status === s ? "border-tatame bg-tatame text-podio" : "border-borda text-apoio hover:text-tatame")}
          >
            {s === "todas" ? "Todas" : `${STATUS[s].rotulo}s`}
          </button>
        ))}
      </div>

      {isPending ? (
        <SkeletonLinhas linhas={4} altura="h-16" />
      ) : isError ? (
        <Erro mensagem={error.message} aoTentar={() => refetch()} />
      ) : !lista.length ? (
        <Vazio>Nenhuma proposta ainda. Toque em "Nova proposta", escolha o cliente e suba o PDF da apresentação: depois é só mandar por e-mail e marcar quando ele responder.</Vazio>
      ) : !filtradas.length ? (
        <Vazio>Nenhuma proposta com esse filtro.</Vazio>
      ) : (
        <ul className="-mx-4 border-y border-borda sm:mx-0 sm:border-x">
          {filtradas.map((p) => (
            <li key={p.id} className="border-b border-borda last:border-b-0">
              <button type="button" onClick={() => setAberta(p.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-superficie focus-visible:bg-superficie focus-visible:outline-none">
                <span aria-hidden className="mt-1 size-3 shrink-0" style={{ background: p.produtoCor }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-tatame">{p.cliente}</span>
                  <span className="block truncate text-[13px] text-apoio">{p.titulo}</span>
                  <span className="num mt-1 block truncate text-xs text-apoio">
                    {[valorDe(p) > 0 ? moeda(valorDe(p)) : null, p.valorMensal > 0 ? `${moeda(p.valorMensal)}/mês` : null, p.emailEnviadoEm ? `enviada ${data(p.emailEnviadoEm)}` : p.arquivo ? "PDF pronto" : "sem PDF", p.status === "aberta" ? `vence ${data(p.venceEm)}` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className={cn("shrink-0 border px-2 py-1 text-[10px] font-bold uppercase tracking-rotulo", STATUS[p.status].classe)}>{STATUS[p.status].rotulo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {novo && <NovaProposta aoFechar={() => setNovo(false)} aoCriar={(id) => { setNovo(false); setAberta(id); }} />}
      {atual && <DetalheProposta key={atual.id + (atual.emailEnviadoEm ?? "")} p={atual} aoFechar={() => setAberta(null)} />}
    </div>
  );
}

/* ── Nova proposta ─────────────────────────────────────────────── */

function NovaProposta({ aoFechar, aoCriar }: { aoFechar: () => void; aoCriar: (id: number) => void }) {
  const { data: leads, isPending } = useLeads();
  const criar = useCriarProposta();
  const [busca, setBusca] = useState("");
  const [leadId, setLeadId] = useState<number | null>(null);
  const [negocioId, setNegocioId] = useState<number | null>(null);
  const [titulo, setTitulo] = useState("");
  const [validade, setValidade] = useState(30);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const seletor = useRef<HTMLInputElement>(null);

  const lista = useMemo(() => {
    const t = normalizar(busca.trim());
    return (leads ?? []).filter((l) => !t || normalizar(`${l.nome} ${l.organizacao ?? ""} ${l.municipio ?? ""}`).includes(t)).slice(0, 30);
  }, [leads, busca]);
  const lead = leads?.find((l) => l.id === leadId) ?? null;
  const negocios = lead ? (lead.negocios?.length ? lead.negocios : lead.negocio ? [lead.negocio] : []) : [];

  function escolherPdf(f: File | undefined) {
    setErro(null);
    if (!f) return;
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) return setErro("Escolha um arquivo PDF.");
    if (f.size > 10 * 1024 * 1024) return setErro("O PDF passa de 10 MB. Exporte de novo com imagens menores.");
    setArquivo(f);
    if (!titulo) setTitulo(f.name.replace(/\.pdf$/i, ""));
  }

  async function salvar() {
    if (!negocioId || !arquivo) return;
    setErro(null);
    try {
      const p = await criar.mutateAsync({ negocioId, titulo: titulo.trim(), validadeDias: validade, arquivo });
      aoCriar(p.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para salvar a proposta.");
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="flex max-w-lg flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>Nova proposta</DialogTitle>
        <DialogDescription>Escolha o cliente, o negócio e suba o PDF da apresentação.</DialogDescription>
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <label className="relative">
            <span className="sr-only">Buscar cliente</span>
            <Icone icone={Search} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-apoio" />
            <input className={cn(campo, "pl-9")} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar lead por nome, organização ou cidade" />
          </label>
          <ul className="max-h-48 shrink-0 overflow-y-auto border border-borda">
            {isPending && <li className="p-3 text-sm text-apoio">Carregando…</li>}
            {lista.map((l) => (
              <li key={l.id} className="border-b border-borda last:border-b-0">
                <button
                  type="button"
                  aria-pressed={leadId === l.id}
                  onClick={() => {
                    setLeadId(l.id);
                    const n = l.negocios?.length ? l.negocios : l.negocio ? [l.negocio] : [];
                    setNegocioId(n.length === 1 ? n[0]!.id : null);
                  }}
                  className={cn("flex min-h-11 w-full flex-col justify-center px-3 py-2 text-left hover:bg-podio", leadId === l.id && "bg-podio ring-1 ring-inset ring-limao")}
                >
                  <span className="truncate text-sm font-semibold text-tatame">{l.organizacao || l.nome}</span>
                  <span className="truncate text-xs text-apoio">{[l.organizacao ? l.nome : null, l.municipio].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
          {lead && !negocios.length && <p className="border border-alerta/50 px-3 py-2 text-sm text-alerta">Este lead ainda não tem negócio no pipeline. Abra o lead e escolha um produto primeiro.</p>}
          {negocios.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <span className="rotulo">Negócio</span>
              <div className="flex flex-wrap gap-2">
                {negocios.map((n) => (
                  <button key={n.id} type="button" aria-pressed={negocioId === n.id} onClick={() => setNegocioId(n.id)} className={cn("min-h-11 border px-3 text-xs font-semibold", negocioId === n.id ? "border-limao text-limao" : "border-borda text-tatame")}>
                    {n.produto}
                  </button>
                ))}
              </div>
            </div>
          )}
          {negocioId != null && (
            <>
              <input ref={seletor} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => escolherPdf(e.target.files?.[0])} />
              <button type="button" className={botaoBorda} onClick={() => seletor.current?.click()}>
                <Icone icone={Upload} className="size-4" />
                {arquivo ? `${arquivo.name} · ${tamanho(arquivo.size)}` : "Escolher o PDF da apresentação"}
              </button>
              <Campo rotulo="Título">
                <input className={campo} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Proposta Nuvox Federações" />
              </Campo>
              <Campo rotulo="Validade (dias)" dica="Conta a partir do envio por e-mail.">
                <input className={cn(campo, "num")} type="number" inputMode="numeric" min={1} max={365} value={validade} onChange={(e) => setValidade(Number(e.target.value) || 30)} />
              </Campo>
            </>
          )}
          {erro && (
            <p role="alert" className="border border-alerta/50 px-3 py-2 text-sm text-alerta">
              {erro}
            </p>
          )}
        </div>
        <button type="button" className={cn(botaoLimao, "mt-4")} disabled={!negocioId || !arquivo || criar.isPending} onClick={salvar}>
          {criar.isPending ? "Enviando o PDF…" : "Criar proposta"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

/* ── Detalhe ───────────────────────────────────────────────────── */

function DetalheProposta({ p, aoFechar }: { p: Proposta; aoFechar: () => void }) {
  const enviar = useEnviarProposta();
  const mudar = useStatusProposta();
  const excluir = useExcluirProposta();
  const trocar = useTrocarPdf();
  const seletor = useRef<HTMLInputElement>(null);
  const [para, setPara] = useState(p.emailPara ?? p.contatoEmail ?? "");
  const [assunto, setAssunto] = useState(`${p.titulo} · Nuvox`);
  const [mensagem, setMensagem] = useState(`Olá, ${p.contato.split(" ")[0]}!\n\nSegue em anexo a proposta da Nuvox para ${p.cliente}. Qualquer dúvida, é só me chamar.\n\nMarco\nNuvox`);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);

  const falha = (e: unknown) => setAviso({ ok: false, texto: e instanceof Error ? e.message : "Algo deu errado." });
  async function mandar() {
    setAviso(null);
    try {
      await enviar.mutateAsync({ id: p.id, para: para.trim(), assunto: assunto.trim(), mensagem: mensagem.trim() });
      setAviso({ ok: true, texto: `Enviada para ${para.trim().toLowerCase()}.` });
    } catch (e) {
      falha(e);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="flex max-w-lg flex-col overflow-hidden p-5 sm:p-6">
        <DialogTitle>{p.cliente}</DialogTitle>
        <DialogDescription>
          {p.titulo} · <span className="num">{valorDe(p) > 0 ? moeda(valorDe(p)) : "sem valor"}</span>
          {p.valorMensal > 0 && <span className="num"> + {moeda(p.valorMensal)}/mês</span>}
        </DialogDescription>
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex items-center gap-2">
            <span className={cn("border px-2 py-1 text-[10px] font-bold uppercase tracking-rotulo", STATUS[p.status].classe)}>{STATUS[p.status].rotulo}</span>
            <span className="text-xs text-apoio">{p.status === "aberta" || p.status === "vencida" ? `validade até ${data(p.venceEm)}` : `enviada ${data(p.enviadaEm)}`}</span>
          </div>
          {p.arquivo ? (
            <div className="flex flex-wrap gap-2">
              <a href={`/api/propostas/${p.id}/arquivo`} target="_blank" rel="noreferrer" className={cn(botaoBorda, "flex-1")}>
                <Icone icone={ExternalLink} className="size-4" />
                Abrir PDF · {tamanho(p.arquivo.tamanho)}
              </a>
              <a href={`/api/propostas/${p.id}/arquivo`} download={p.arquivo.nome} className={botaoBorda} aria-label="Baixar PDF">
                <Icone icone={Download} className="size-4" />
              </a>
              <input ref={seletor} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setAviso(null); trocar.mutate({ id: p.id, arquivo: f }, { onError: falha, onSuccess: () => setAviso({ ok: true, texto: "PDF trocado." }) }); } e.target.value = ""; }} />
              <button type="button" className={botaoBorda} disabled={trocar.isPending} onClick={() => seletor.current?.click()}>
                <Icone icone={Upload} className="size-4" />
                {trocar.isPending ? "Enviando…" : "Trocar PDF"}
              </button>
            </div>
          ) : (
            <p className="border border-borda px-3 py-2 text-sm text-apoio">Esta proposta não tem PDF (foi criada antes desta tela). Use "Trocar PDF" abaixo para anexar.</p>
          )}
          {!p.arquivo && (
            <>
              <input ref={seletor} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) trocar.mutate({ id: p.id, arquivo: f }, { onError: falha }); e.target.value = ""; }} />
              <button type="button" className={botaoBorda} onClick={() => seletor.current?.click()}>
                <Icone icone={Upload} className="size-4" />
                Anexar PDF
              </button>
            </>
          )}

          {p.arquivo && (
            <section className="flex flex-col gap-3 border-t border-borda pt-3">
              <span className="rotulo">Enviar por e-mail</span>
              {p.emailEnviadoEm && <p className="text-xs text-apoio">Último envio: {data(p.emailEnviadoEm)} para {p.emailPara}.</p>}
              <Campo rotulo="Para">
                <input className={campo} type="email" inputMode="email" value={para} onChange={(e) => setPara(e.target.value)} placeholder="cliente@empresa.com.br" />
              </Campo>
              <Campo rotulo="Assunto">
                <input className={campo} value={assunto} onChange={(e) => setAssunto(e.target.value)} />
              </Campo>
              <Campo rotulo="Mensagem">
                <textarea className={cn(campo, "resize-y py-2.5")} rows={6} value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
              </Campo>
              <button type="button" className={botaoLimao} disabled={enviar.isPending || !para.trim() || !mensagem.trim()} onClick={mandar}>
                <Icone icone={Send} className="size-4" />
                {enviar.isPending ? "Enviando…" : p.emailEnviadoEm ? "Enviar de novo" : "Enviar proposta"}
              </button>
              <p className="text-xs text-apoio">O PDF vai anexo, no nome da Nuvox. Não há link público: só quem recebe o e-mail tem o arquivo.</p>
            </section>
          )}

          {aviso && (
            <p role={aviso.ok ? "status" : "alert"} className={cn("border px-3 py-2 text-sm", aviso.ok ? "border-limao/50 text-tatame" : "border-alerta/50 text-alerta")}>
              {aviso.texto}
            </p>
          )}

          <section className="flex flex-col gap-2 border-t border-borda pt-3">
            <span className="rotulo">Resposta do cliente</span>
            <div className="flex flex-wrap gap-2">
              {p.status !== "aceita" && (
                <button type="button" className={botaoBorda} disabled={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, status: "aceita" }, { onError: falha })}>
                  Marcar aceita
                </button>
              )}
              {p.status !== "recusada" && (
                <button type="button" className={botaoBorda} disabled={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, status: "recusada" }, { onError: falha })}>
                  Marcar recusada
                </button>
              )}
              {(p.status === "aceita" || p.status === "recusada") && (
                <button type="button" className={botaoBorda} disabled={mudar.isPending} onClick={() => mudar.mutate({ id: p.id, status: "aberta" }, { onError: falha })}>
                  Reabrir
                </button>
              )}
            </div>
            {p.status === "aceita" && <p className="text-xs text-apoio">Aceita? Vá em Contratos → Por chat e escreva o combinado: o contrato nasce do lead.</p>}
          </section>

          <div className="border-t border-borda pt-3">
            {confirmaExcluir ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-tatame">Excluir esta proposta e o PDF?</span>
                <button type="button" className={cn(botaoBorda, "border-alerta/60 text-alerta")} disabled={excluir.isPending} onClick={() => excluir.mutate(p.id, { onSuccess: aoFechar, onError: falha })}>
                  Excluir
                </button>
                <button type="button" className={botaoBorda} onClick={() => setConfirmaExcluir(false)}>
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" className="flex min-h-11 items-center gap-2 text-xs font-semibold text-apoio hover:text-alerta" onClick={() => setConfirmaExcluir(true)}>
                <Icone icone={Trash2} className="size-4" />
                Excluir proposta
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
