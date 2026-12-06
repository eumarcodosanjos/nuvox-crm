import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Megaphone, Plus, Upload, X } from "lucide-react";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { Erro, SkeletonLinhas, Vazio } from "@/components/dashboard/Estados";
import { AreaTexto, Entrada, Selecao } from "@/components/leads/Campos";
import { TemperaturaTag } from "@/components/leads/temperatura";
import { Icone } from "@/components/marca/Icone";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { BotaoWhatsapp } from "@/components/whatsapp/BotaoWhatsapp";
import { useAprovarProspectos, useDescartarProspectos, useImportarProspectos, useProspeccao, useSalvarProspecto, type FiltroProspeccao } from "@/hooks/useProspeccao";
import { useProdutos } from "@/hooks/useProdutos";
import { csvParaLinhas } from "@/lib/csvProspeccao";
import { ErroApi } from "@/lib/api";
import { TIPOS, UFS } from "@/lib/opcoes";
import type { ProdutoAlvo, Prospecto, ResultadoImportacao, ResultadoProspecto, Temperatura } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const PRODUTOS: { valor: ProdutoAlvo; rotulo: string; nome: string }[] = [
  { valor: "academia", rotulo: "Academia", nome: "Nuvox Academia" },
  { valor: "combat", rotulo: "Combat", nome: "Nuvox Combat" },
  { valor: "federacoes", rotulo: "Federações", nome: "Nuvox Federações" },
];
const POR: Record<string, string> = { ref: "mesma referência", telefone: "mesmo telefone", email: "mesmo e-mail" };
const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame";

const vazioManual = {
  organizacao: "", nome: "", produto: "academia" as ProdutoAlvo, tipo: "", cidade: "", uf: "",
  telefone: "", email: "", instagram: "", site: "", maps: "", fonte: "", temperatura: "", evidencia: "", mensagem: "",
};

export default function Prospeccao() {
  const [filtro, setFiltro] = useState<FiltroProspeccao>({ produto: "", uf: "", cidade: "", fonte: "", status: "" });
  const [cidade, setCidade] = useState("");
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [aviso, setAviso] = useState<string | null>(null);
  const [importarAberto, setImportarAberto] = useState(false);
  const [manualAberto, setManualAberto] = useState(false);
  const lista = useProspeccao(filtro);
  const aprovar = useAprovarProspectos();
  const descartar = useDescartarProspectos();
  const salvar = useSalvarProspecto();
  const { data: produtos } = useProdutos();

  useEffect(() => {
    const t = setTimeout(() => setFiltro((f) => (f.cidade === cidade ? f : { ...f, cidade })), 300);
    return () => clearTimeout(t);
  }, [cidade]);

  useEffect(() => {
    setSelecionados(new Set());
    setAviso(null);
  }, [filtro]);

  const itens = lista.data?.itens ?? [];
  const marcaveis = itens.filter((p) => !(p.status === "aprovado" && p.lead_id));
  const todos = marcaveis.length > 0 && marcaveis.every((p) => selecionados.has(p.id));
  const ocupado = aprovar.isPending || descartar.isPending;

  function alternar(id: number) {
    setSelecionados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function agir(ids: number[], acao: "aprovar" | "descartar") {
    setAviso(null);
    const r = acao === "aprovar" ? await aprovar.mutateAsync(ids) : await descartar.mutateAsync(ids);
    setAviso(resumir(r.resultados));
    setSelecionados(new Set());
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Prospecção" tituloCurto="Prospecção">
        <Button type="button" variant="secundario" onClick={() => setImportarAberto(true)}>
          <Icone icone={Upload} className="size-4" />
          Importar
        </Button>
        <Button type="button" onClick={() => setManualAberto(true)}>
          <Icone icone={Plus} className="size-4" strokeWidth={3} />
          Adicionar
        </Button>
      </CabecalhoPagina>
      <p className="text-sm text-apoio">
        O assistente já cria o lead ao enviar. Esta tela é o histórico: filtre, descarte o que não serve ou aprove o que ainda está na fila.
      </p>

      <Filtros
        filtro={filtro}
        cidade={cidade}
        fontes={lista.data?.fontes ?? []}
        totais={lista.data?.totais}
        aoMudar={(parcial) => setFiltro((f) => ({ ...f, ...parcial }))}
        aoCidade={setCidade}
      />

      {aviso && <p role="status" className="border-l-2 border-limao px-3 text-sm text-tatame">{aviso}</p>}
      {lista.isPending ? <SkeletonLinhas linhas={5} altura="h-24" /> : lista.isError ? (
        <Erro mensagem={lista.error.message} aoTentar={() => lista.refetch()} />
      ) : itens.length === 0 ? (
        <Vazio>Nenhum prospecto neste filtro. Importe um lote ou adicione à mão.</Vazio>
      ) : (
        <div className={cn("flex flex-col gap-3", selecionados.size > 0 && "pb-24")}>
          <label className="flex min-h-11 items-center gap-3 text-sm text-apoio">
            <Checkbox
              checked={selecionados.size === 0 ? false : todos ? true : "indeterminate"}
              onCheckedChange={() => setSelecionados(todos ? new Set() : new Set(marcaveis.map((p) => p.id)))}
              aria-label="Selecionar todos da lista"
            />
            {itens.length} {itens.length === 1 ? "prospecto" : "prospectos"}
          </label>
          {itens.map((p) => (
            <Cartao
              key={p.id}
              prospecto={p}
              cor={produtos?.find((x) => x.nome === PRODUTOS.find((n) => n.valor === p.produto)?.nome)?.cor}
              marcado={selecionados.has(p.id)}
              aoMarcar={() => alternar(p.id)}
              ocupado={ocupado}
              aoAprovar={() => agir([p.id], "aprovar").catch((e) => setAviso(e instanceof Error ? e.message : "Não deu para aprovar."))}
              aoDescartar={() => agir([p.id], "descartar").catch((e) => setAviso(e instanceof Error ? e.message : "Não deu para descartar."))}
              aoMensagem={(mensagem) => salvar.mutate({ id: p.id, corpo: { mensagem } })}
            />
          ))}
        </div>
      )}

      {selecionados.size > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 border border-borda bg-superficie p-3">
          <span className="text-sm text-tatame">{selecionados.size} selecionado{selecionados.size > 1 ? "s" : ""}</span>
          <Button type="button" disabled={ocupado} onClick={() => agir([...selecionados], "aprovar").catch((e) => setAviso(e instanceof Error ? e.message : "Não deu para aprovar."))}>Aprovar</Button>
          <Button type="button" variant="secundario" disabled={ocupado} onClick={() => agir([...selecionados], "descartar").catch((e) => setAviso(e instanceof Error ? e.message : "Não deu para descartar."))}>Descartar</Button>
        </div>
      )}

      {importarAberto && <ImportarDialog aoFechar={() => setImportarAberto(false)} aoAviso={setAviso} />}
      {manualAberto && <ManualDialog aoFechar={() => setManualAberto(false)} aoAviso={setAviso} />}
    </div>
  );
}

function conta(q: number, um: string, varios: string) {
  return `${q} ${q === 1 ? um : varios}`;
}

function resumoImportacao(r: ResultadoImportacao) {
  const partes = [
    r.criados ? conta(r.criados, "novo", "novos") : "",
    r.atualizados ? conta(r.atualizados, "atualizado", "atualizados") : "",
    r.inalterados ? conta(r.inalterados, "já na fila ou aprovado", "já na fila ou aprovados") : "",
    r.erros ? conta(r.erros, "com erro", "com erro") : "",
  ].filter(Boolean);
  return partes.join(" · ") || "Nada mudou.";
}

function resumir(rs: ResultadoProspecto[]) {
  const n = (s: ResultadoProspecto["status"]) => rs.filter((r) => r.status === s).length;
  const erro = rs.find((r) => r.erro)?.erro;
  const partes = [
    n("criado") ? `${n("criado")} novo${n("criado") > 1 ? "s" : ""}` : "",
    n("atualizado") ? `${n("atualizado")} atualizado${n("atualizado") > 1 ? "s" : ""}` : "",
    n("ja_aprovado") ? `${n("ja_aprovado")} já estava aprovado` : "",
    n("descartado") ? `${n("descartado")} descartado${n("descartado") > 1 ? "s" : ""}` : "",
    n("erro") ? `${n("erro")} com erro${erro ? ` (${erro})` : ""}` : "",
  ].filter(Boolean);
  return partes.join(" · ") || "Nada mudou.";
}

function Filtros({ filtro, cidade, fontes, totais, aoMudar, aoCidade }: {
  filtro: FiltroProspeccao;
  cidade: string;
  fontes: string[];
  totais?: ListaTotais;
  aoMudar: (p: Partial<FiltroProspeccao>) => void;
  aoCidade: (v: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <select aria-label="Produto" className={campo} value={filtro.produto} onChange={(e) => aoMudar({ produto: e.target.value })}>
        <option value="">Todos os produtos</option>
        {PRODUTOS.map((p) => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
      </select>
      <select aria-label="UF" className={campo} value={filtro.uf} onChange={(e) => aoMudar({ uf: e.target.value })}>
        <option value="">Todos os estados</option>
        {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
      </select>
      <input aria-label="Cidade" className={campo} placeholder="Cidade" value={cidade} onChange={(e) => aoCidade(e.target.value)} />
      <select aria-label="Fonte" className={campo} value={filtro.fonte} onChange={(e) => aoMudar({ fonte: e.target.value })}>
        <option value="">Todas as fontes</option>
        {fontes.map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
      <select aria-label="Status" className={campo} value={filtro.status} onChange={(e) => aoMudar({ status: e.target.value })}>
        <option value="pendente">Na fila{totais ? ` (${totais.pendente})` : ""}</option>
        <option value="aprovado">Aprovados{totais ? ` (${totais.aprovado})` : ""}</option>
        <option value="descartado">Descartados{totais ? ` (${totais.descartado})` : ""}</option>
        <option value="">Todos</option>
      </select>
    </div>
  );
}

type ListaTotais = { pendente: number; aprovado: number; descartado: number };

function Cartao({ prospecto: p, cor, marcado, aoMarcar, ocupado, aoAprovar, aoDescartar, aoMensagem }: {
  prospecto: Prospecto;
  cor?: string;
  marcado: boolean;
  aoMarcar: () => void;
  ocupado: boolean;
  aoAprovar: () => void;
  aoDescartar: () => void;
  aoMensagem: (mensagem: string) => void;
}) {
  const [mensagem, setMensagem] = useState(p.mensagem ?? "");
  const [copiada, setCopiada] = useState(false);
  useEffect(() => setMensagem(p.mensagem ?? ""), [p.mensagem]);
  const produto = PRODUTOS.find((x) => x.valor === p.produto);
  const podeMarcar = !(p.status === "aprovado" && p.lead_id);
  const instagram = urlInstagram(p.instagram);

  return (
    <article className="border border-borda bg-superficie p-3 sm:p-4" style={{ borderLeft: `3px solid ${cor ?? "#B5B5B0"}` }}>
      <div className="flex flex-wrap items-start gap-3">
        {podeMarcar && <Checkbox className="mt-1" checked={marcado} onCheckedChange={aoMarcar} aria-label={`Selecionar ${p.organizacao}`} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-tatame">{p.organizacao}</h2>
            <span className="rotulo" style={{ color: cor }}>{produto?.rotulo}</span>
            <TemperaturaTag temperatura={p.temperatura as Temperatura | null} />
            <span className="rotulo">{p.status === "pendente" ? "Na fila" : p.status === "aprovado" ? "Aprovado" : "Descartado"}</span>
          </div>
          <p className="mt-1 text-sm text-apoio">
            {[p.nome, [p.cidade, p.uf].filter(Boolean).join("/"), p.fonte].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-tatame">
            {p.telefone && <span>{p.telefone}</span>}
            {p.email && <a className="underline" href={`mailto:${p.email}`}>{p.email}</a>}
            {instagram && <a className="underline" href={instagram} target="_blank" rel="noreferrer">Instagram</a>}
            {urlHttp(p.site) && <a className="underline" href={urlHttp(p.site)!} target="_blank" rel="noreferrer">Site</a>}
            {urlHttp(p.maps) && <a className="underline" href={urlHttp(p.maps)!} target="_blank" rel="noreferrer">Maps</a>}
          </p>
          {p.evidencia && <p className="mt-2 text-sm text-apoio">{p.evidencia}</p>}
          {p.duplicata && (
            <p className="mt-2 text-sm text-alerta">
              Já existe o lead {p.duplicata.nome} ({POR[p.duplicata.por]}). Aprovar não cria outro.
            </p>
          )}
        </div>
      </div>
      <label className="mt-3 block">
        <span className="rotulo">Mensagem sugerida</span>
        <textarea
          className={cn(campo, "mt-1.5 min-h-24 py-2")}
          maxLength={2000}
          value={mensagem}
          onChange={(e) => setMensagem(e.target.value)}
          onBlur={() => {
            if (mensagem.trim() !== (p.mensagem ?? "")) aoMensagem(mensagem.trim());
          }}
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {podeMarcar && <Button type="button" disabled={ocupado} onClick={aoAprovar}>Aprovar</Button>}
        {p.status !== "aprovado" && (
          <Button type="button" variant="secundario" disabled={ocupado || p.status === "descartado"} onClick={aoDescartar}>
            <Icone icone={X} className="size-4" />
            Descartar
          </Button>
        )}
        {p.status === "aprovado" && p.lead_id && (
          <>
            <BotaoWhatsapp leadId={p.lead_id} nome={p.nome || p.organizacao} telefone={p.telefone} conversa={null} comTexto />
            <Link to={`/leads?editar=${p.lead_id}`} className="inline-flex min-h-11 items-center px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame underline">Abrir lead</Link>
            {p.telefone && (
              <Link to={`/campanhas?incluir=${p.lead_id}`} className="inline-flex min-h-11 items-center gap-2 px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame">
                <Icone icone={Megaphone} className="size-4" />
                Campanha
              </Link>
            )}
            {!p.telefone && p.email && (
              <Link to="/campanhas?canal=email" className="inline-flex min-h-11 items-center px-3 text-[11px] font-semibold uppercase tracking-rotulo text-apoio">Campanhas de e-mail</Link>
            )}
          </>
        )}
        {mensagem.trim() && (
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-2 px-3 text-[11px] font-semibold uppercase tracking-rotulo text-apoio hover:text-tatame"
            onClick={() => {
              void navigator.clipboard.writeText(mensagem.trim()).then(() => {
                setCopiada(true);
                setTimeout(() => setCopiada(false), 2000);
              });
            }}
          >
            <Icone icone={copiada ? Check : Copy} className="size-4" />
            {copiada ? "Copiada" : "Copiar mensagem"}
          </button>
        )}
      </div>
    </article>
  );
}

function urlHttp(v: string | null) {
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith("www.") || /^[\w.-]+\.[a-z]{2,}/i.test(v)) return `https://${v}`;
  return null;
}

function urlInstagram(v: string | null) {
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const h = v.replace(/^@/, "").replace(/^(www\.)?instagram\.com\//, "");
  return h ? `https://instagram.com/${h}` : null;
}

function ImportarDialog({ aoFechar, aoAviso }: { aoFechar: () => void; aoAviso: (m: string) => void }) {
  const importar = useImportarProspectos();
  const [json, setJson] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);

  async function enviar() {
    setErro(null);
    setResultado(null);
    try {
      const corpo = arquivo ? { itens: csvParaLinhas(await arquivo.text()) } : JSON.parse(json);
      if (arquivo && (corpo as { itens: unknown[] }).itens.length === 0) {
        setErro("O CSV não tem linhas. A primeira linha precisa ser o cabeçalho.");
        return;
      }
      const r = await importar.mutateAsync(corpo);
      setResultado(r);
      aoAviso(resumoImportacao(r));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : e instanceof SyntaxError ? "JSON inválido." : "Não deu para importar.");
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !importar.isPending && aoFechar()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Importar lote</DialogTitle>
        <DialogDescription>CSV ou JSON entram na fila da tela. O envio do assistente já aprova sozinho. A mesma referência não duplica.</DialogDescription>
        <div className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="rotulo">Arquivo CSV</span>
            <input type="file" accept=".csv,text/csv,text/plain" className={campo} onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
          <AreaTexto rotulo="Ou cole o JSON" value={json} onChange={(e) => setJson(e.target.value)} rows={8} placeholder='{"itens":[{"organizacao":"Academia Bushido","produto":"academia","cidade":"Chapecó","uf":"SC"}]}' />
          {erro && <p className="text-sm text-alerta">{erro}</p>}
          {resultado && <p className="text-sm text-tatame">{resumoImportacao(resultado)}</p>}
          {resultado?.itens.filter((i) => i.erros).slice(0, 5).map((i, n) => (
            <p key={n} className="text-xs text-alerta">{i.ref ?? "Item"}: {Object.values(i.erros ?? {}).join(" ")}</p>
          ))}
          <div className="flex gap-2">
            <Button type="button" disabled={importar.isPending || (!arquivo && !json.trim())} onClick={() => void enviar()}>Importar</Button>
            <Button type="button" variant="fantasma" onClick={aoFechar}>Fechar</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ManualDialog({ aoFechar, aoAviso }: { aoFechar: () => void; aoAviso: (m: string) => void }) {
  const importar = useImportarProspectos();
  const [form, setForm] = useState(vazioManual);
  const [erros, setErros] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErros({});
    const r = await importar.mutateAsync({ itens: [form] });
    const item = r.itens[0];
    if (item?.erros) {
      setErros(item.erros);
      return;
    }
    aoAviso(item?.status === "criado" ? "Prospecto adicionado à fila." : resumir(r.itens));
    aoFechar();
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !importar.isPending && aoFechar()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Adicionar prospecto</DialogTitle>
        <DialogDescription>Entra na fila para revisão. O lead só é criado na aprovação.</DialogDescription>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => void enviar(e)}>
          <Entrada rotulo="Organização" obrigatorio value={form.organizacao} onChange={(e) => set("organizacao")(e.target.value)} erro={erros.organizacao} className="sm:col-span-2" />
          <Entrada rotulo="Nome do contato" value={form.nome} onChange={(e) => set("nome")(e.target.value)} />
          <Selecao rotulo="Produto" obrigatorio value={form.produto} onChange={(e) => set("produto")(e.target.value)} opcoes={PRODUTOS.map((p) => ({ valor: p.valor, rotulo: p.rotulo }))} erro={erros.produto} />
          <Selecao rotulo="Tipo" value={form.tipo} onChange={(e) => set("tipo")(e.target.value)} opcoes={TIPOS} vazio="Pelo produto" erro={erros.tipo} />
          <Selecao rotulo="UF" value={form.uf} onChange={(e) => set("uf")(e.target.value)} opcoes={UFS.map((uf) => ({ valor: uf, rotulo: uf }))} vazio="—" erro={erros.uf} />
          <Entrada rotulo="Cidade" value={form.cidade} onChange={(e) => set("cidade")(e.target.value)} />
          <Entrada rotulo="Telefone / WhatsApp" value={form.telefone} onChange={(e) => set("telefone")(e.target.value)} erro={erros.telefone} />
          <Entrada rotulo="E-mail" type="email" value={form.email} onChange={(e) => set("email")(e.target.value)} erro={erros.email} />
          <Entrada rotulo="Instagram" value={form.instagram} onChange={(e) => set("instagram")(e.target.value)} />
          <Entrada rotulo="Site" value={form.site} onChange={(e) => set("site")(e.target.value)} />
          <Entrada rotulo="Google Maps" value={form.maps} onChange={(e) => set("maps")(e.target.value)} className="sm:col-span-2" />
          <Entrada rotulo="Fonte" value={form.fonte} onChange={(e) => set("fonte")(e.target.value)} />
          <Selecao rotulo="Temperatura" value={form.temperatura} onChange={(e) => set("temperatura")(e.target.value)} opcoes={[{ valor: "quente", rotulo: "Quente" }, { valor: "morno", rotulo: "Morno" }, { valor: "frio", rotulo: "Frio" }]} vazio="—" erro={erros.temperatura} />
          <AreaTexto rotulo="Evidência" value={form.evidencia} onChange={(e) => set("evidencia")(e.target.value)} className="sm:col-span-2" />
          <AreaTexto rotulo="Mensagem sugerida" value={form.mensagem} onChange={(e) => set("mensagem")(e.target.value)} className="sm:col-span-2" />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={importar.isPending}>Adicionar à fila</Button>
            <Button type="button" variant="fantasma" onClick={aoFechar}>Cancelar</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
