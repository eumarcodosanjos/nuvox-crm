import { useEffect, useState } from "react";
import { Pencil, SendHorizontal, Trash2 } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { useAtualizarRascunho, useDescartarRascunho, useEnviarRascunho } from "@/hooks/useWhatsapp";
import type { RascunhoAtendimento as Rascunho } from "@/lib/tipos";
import { cn } from "@/lib/utils";

/**
 * Rascunho do Grok Bot na conversa. Nada sai para o cliente até o Marco aprovar.
 * A janela de 24 h fechada impede o envio (a Meta não aceita texto livre), mas ainda dá para editar ou descartar.
 */
export function RascunhoAtendimento({
  telefone,
  rascunho,
  janelaAberta,
}: {
  telefone: string;
  rascunho: Rascunho;
  janelaAberta: boolean;
}) {
  const atualizar = useAtualizarRascunho(telefone);
  const descartar = useDescartarRascunho(telefone);
  const enviar = useEnviarRascunho(telefone);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(rascunho.texto);
  const [confirmar, setConfirmar] = useState(false);
  const [erroLocal, setErroLocal] = useState<string | null>(null);

  useEffect(() => {
    if (!editando) setTexto(rascunho.texto);
  }, [rascunho.texto, editando]);

  const ocupado = atualizar.isPending || descartar.isPending || enviar.isPending;
  const erro =
    erroLocal ??
    (enviar.isError ? enviar.error.message : atualizar.isError ? atualizar.error.message : descartar.isError ? descartar.error.message : null);

  function aprovar() {
    const t = texto.trim();
    if (!t) {
      setErroLocal("Escreva a mensagem.");
      return;
    }
    setErroLocal(null);
    enviar.mutate(t, { onSuccess: () => setEditando(false) });
  }

  function salvar() {
    const t = texto.trim();
    if (!t) {
      setErroLocal("Escreva a mensagem.");
      return;
    }
    setErroLocal(null);
    atualizar.mutate(t, {
      onSuccess: () => {
        setEditando(false);
        setErroLocal(null);
        enviar.reset();
      },
    });
  }

  return (
    <section aria-label="Rascunho do Grok Bot" className="mx-3 mb-1 mt-2 rounded-[12px] border border-borda bg-podio p-3 sm:mx-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-limao">Rascunho do Grok Bot</p>
      <p className="mt-1 text-xs text-apoio">Nada é enviado ao cliente até você aprovar.</p>
      {editando ? (
        <label className="mt-2 block">
          <span className="sr-only">Texto do rascunho</span>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            maxLength={4096}
            disabled={ocupado}
            className="block max-h-40 min-h-11 w-full resize-y rounded-[12px] bg-superficie px-3 py-2 text-sm text-tatame focus:outline-none focus-visible:ring-2 focus-visible:ring-limao"
          />
        </label>
      ) : (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-tatame">{rascunho.texto}</p>
      )}
      {!janelaAberta && (
        <p className="mt-2 text-xs text-alerta">A janela de 24 horas fechou. Dá para editar ou descartar, mas este texto só sai com a janela aberta.</p>
      )}
      {erro && (
        <p role="alert" className="mt-2 text-xs text-alerta">
          {erro}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={aprovar}
          disabled={ocupado || !janelaAberta}
          className="flex min-h-11 items-center gap-1.5 rounded-[12px] bg-limao px-3 text-[13px] font-bold text-podio hover:bg-[#c4ef2d] disabled:opacity-40"
        >
          <Icone icone={SendHorizontal} className="size-4" />
          {enviar.isPending ? "Enviando…" : "Aprovar e enviar"}
        </button>
        {editando ? (
          <>
            <button
              type="button"
              onClick={salvar}
              disabled={ocupado}
              className="flex min-h-11 items-center rounded-[12px] border border-borda px-3 text-[13px] font-semibold text-tatame hover:border-tatame disabled:opacity-40"
            >
              {atualizar.isPending ? "Salvando…" : "Salvar"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTexto(rascunho.texto);
                setEditando(false);
                setErroLocal(null);
              }}
              disabled={ocupado}
              className="flex min-h-11 items-center rounded-[12px] px-3 text-[13px] font-semibold text-apoio hover:text-tatame disabled:opacity-40"
            >
              Cancelar
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              setTexto(rascunho.texto);
              setEditando(true);
              setConfirmar(false);
              setErroLocal(null);
              enviar.reset();
            }}
            disabled={ocupado}
            className="flex min-h-11 items-center gap-1.5 rounded-[12px] border border-borda px-3 text-[13px] font-semibold text-tatame hover:border-tatame disabled:opacity-40"
          >
            <Icone icone={Pencil} className="size-4" />
            Editar
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (!confirmar) {
              setConfirmar(true);
              return;
            }
            setErroLocal(null);
            descartar.mutate(undefined, { onSuccess: () => setConfirmar(false) });
          }}
          disabled={ocupado}
          className={cn(
            "flex min-h-11 items-center gap-1.5 rounded-[12px] px-3 text-[13px] font-semibold disabled:opacity-40",
            confirmar ? "bg-alerta text-podio" : "text-alerta hover:bg-alerta/10",
          )}
        >
          <Icone icone={Trash2} className="size-4" />
          {descartar.isPending ? "Descartando…" : confirmar ? "Confirmar descarte" : "Descartar"}
        </button>
      </div>
    </section>
  );
}
