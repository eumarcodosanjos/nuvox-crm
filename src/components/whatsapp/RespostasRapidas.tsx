import { useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icone } from "@/components/marca/Icone";
import { useExcluirResposta, useRespostas, useSalvarResposta } from "@/hooks/useFluxo";
import { useProdutos } from "@/hooks/useProdutos";
import { primeiroNome } from "@/lib/formato";
import type { RespostaRapida } from "@/lib/tipos";
import { cn } from "@/lib/utils";

/** Troca {nome} pelo primeiro nome do contato. */
export const preencherResposta = (texto: string, nome: string | null) =>
  texto.replace(/\{nome\}/gi, nome ? primeiroNome(nome) : "").replace(/ {2,}/g, " ");

const campo =
  "w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";

/**
 * Respostas prontas para o chat. Mostra primeiro as do produto da conversa
 * e as gerais; dá para criar, editar e excluir aqui mesmo.
 */
export function RespostasRapidas({
  aberto,
  aoMudar,
  produtoId,
  nome,
  aoEscolher,
}: {
  aberto: boolean;
  aoMudar: (v: boolean) => void;
  produtoId: number | null;
  nome: string | null;
  aoEscolher: (texto: string) => void;
}) {
  const { data: respostas, isPending, isError, error } = useRespostas(aberto);
  const { data: produtos } = useProdutos();
  const [editando, setEditando] = useState<RespostaRapida | "nova" | null>(null);
  const [todas, setTodas] = useState(false);

  const lista = useMemo(() => {
    const r = respostas ?? [];
    if (todas || produtoId == null) return r;
    return r.filter((x) => x.produtoId == null || x.produtoId === produtoId);
  }, [respostas, todas, produtoId]);
  const escondidas = (respostas?.length ?? 0) - lista.length;
  const nomeProduto = (id: number | null) => produtos?.find((p) => p.id === id)?.nome ?? "Geral";

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (!v) setEditando(null);
        aoMudar(v);
      }}
    >
      <DialogContent className="max-w-lg p-5 sm:p-6">
        {editando ? (
          <EditarResposta resposta={editando === "nova" ? null : editando} produtoPadrao={produtoId} aoVoltar={() => setEditando(null)} />
        ) : (
          <>
            <DialogTitle>Respostas rápidas</DialogTitle>
            <DialogDescription>Toque para colocar no campo de mensagem. Use {"{nome}"} no texto para o primeiro nome do contato.</DialogDescription>
            <div className="mt-4 max-h-[55vh] overflow-y-auto border border-borda">
              {isPending ? (
                <p className="p-3 text-sm text-apoio">Carregando…</p>
              ) : isError ? (
                <p className="p-3 text-sm text-alerta">{error.message}</p>
              ) : lista.length === 0 ? (
                <p className="p-3 text-sm text-apoio">Nenhuma resposta ainda. Crie as que você mais repete: apresentação, valores, pedido de reunião…</p>
              ) : (
                <ul className="divide-y divide-borda">
                  {lista.map((r) => (
                    <li key={r.id} className="flex items-stretch">
                      <button
                        type="button"
                        onClick={() => {
                          aoEscolher(preencherResposta(r.texto, nome));
                          aoMudar(false);
                        }}
                        className="min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-superficie"
                      >
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-tatame">{r.titulo}</span>
                          <span className="rotulo shrink-0 !text-[10px]">{nomeProduto(r.produtoId)}</span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs text-apoio">{preencherResposta(r.texto, nome)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditando(r)}
                        aria-label={`Editar ${r.titulo}`}
                        className="flex w-11 shrink-0 items-center justify-center text-apoio hover:text-tatame"
                      >
                        <Icone icone={Pencil} className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {escondidas > 0 || todas ? (
                <button type="button" onClick={() => setTodas((v) => !v)} className="min-h-11 text-xs text-apoio underline-offset-2 hover:text-tatame hover:underline">
                  {todas ? "Só deste produto" : `Ver todas (+${escondidas} de outros produtos)`}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setEditando("nova")}
                className="flex min-h-11 items-center gap-1.5 border border-borda px-3 text-xs font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame"
              >
                <Icone icone={Plus} className="size-4" />
                Nova resposta
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditarResposta({
  resposta,
  produtoPadrao,
  aoVoltar,
}: {
  resposta: RespostaRapida | null;
  produtoPadrao: number | null;
  aoVoltar: () => void;
}) {
  const { data: produtos } = useProdutos();
  const salvar = useSalvarResposta();
  const excluir = useExcluirResposta();
  const [titulo, setTitulo] = useState(resposta?.titulo ?? "");
  const [texto, setTexto] = useState(resposta?.texto ?? "");
  const [produtoId, setProdutoId] = useState<number | null>(resposta ? resposta.produtoId : produtoPadrao);

  function enviar(e: FormEvent) {
    e.preventDefault();
    salvar.mutate({ id: resposta?.id, titulo, texto, produtoId }, { onSuccess: aoVoltar });
  }

  const erro = salvar.isError ? salvar.error.message : excluir.isError ? excluir.error.message : null;

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" onClick={aoVoltar} aria-label="Voltar para a lista" className="-ml-3 flex size-11 items-center justify-center text-tatame">
          <Icone icone={ArrowLeft} className="size-5" />
        </button>
        <DialogTitle>{resposta ? "Editar resposta" : "Nova resposta"}</DialogTitle>
      </div>
      <DialogDescription className="sr-only">Nome, produto e texto da resposta rápida.</DialogDescription>
      <form onSubmit={enviar} className="mt-3 flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="rotulo">Nome curto</span>
          <input value={titulo} maxLength={60} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Apresentação GovEscolar" className={cn(campo, "min-h-11")} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="rotulo">Produto</span>
          <select
            value={produtoId ?? ""}
            onChange={(e) => setProdutoId(e.target.value ? Number(e.target.value) : null)}
            className={cn(campo, "min-h-11")}
          >
            <option value="">Geral (todos os produtos)</option>
            {produtos?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="rotulo">Texto</span>
          <textarea
            value={texto}
            rows={6}
            maxLength={4096}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Oi {nome}, tudo bem? …"
            className={cn(campo, "resize-y py-2.5")}
          />
        </label>
        {erro && (
          <p role="alert" className="border-l-2 border-alerta px-2 text-xs text-alerta">
            {erro}
          </p>
        )}
        <div className="flex gap-2">
          {resposta && (
            <button
              type="button"
              disabled={excluir.isPending}
              onClick={() => excluir.mutate(resposta.id, { onSuccess: aoVoltar })}
              aria-label="Excluir resposta"
              className="flex size-11 shrink-0 items-center justify-center border border-borda text-apoio hover:border-alerta hover:text-alerta"
            >
              <Icone icone={Trash2} className="size-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={salvar.isPending}
            className="min-h-11 flex-1 bg-limao px-4 text-xs font-semibold uppercase tracking-rotulo text-podio hover:bg-[#c4ef2d] disabled:opacity-50"
          >
            {salvar.isPending ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </form>
    </>
  );
}
