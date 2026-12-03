/** Chat para montar o contrato falando normal: "Federação Fluminense, já pagou 3 mil, resto em 3x". */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUp, FileSignature } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { botaoLimao, campo } from "./campos";
import { cn } from "@/lib/utils";

interface Fala {
  papel: "usuario" | "assistente";
  texto: string;
  /** Contrato que esta resposta deixou salvo. */
  contrato?: { id: number; cliente: string; produtos: string[] } | null;
}

interface Resposta {
  resposta: string;
  contrato: { id: number; cliente: string; produtos: string[] } | null;
}

const EXEMPLOS = [
  "Federação Fluminense, desenvolvimento de 8 mil, já pagou 3 mil, resto em 3 vezes, manutenção de 300 por mês",
  "Academia Tigre, plano anual de 2400 em 12x",
];

export function ChatContrato({ aoFechar }: { aoFechar: () => void }) {
  const qc = useQueryClient();
  const [falas, setFalas] = useState<Fala[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [contratoId, setContratoId] = useState<number | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [falas, enviando]);

  async function enviar(conteudo: string) {
    const t = conteudo.trim();
    if (!t || enviando) return;
    const historico: Fala[] = [...falas, { papel: "usuario", texto: t }];
    setFalas(historico);
    setTexto("");
    setErro(null);
    setEnviando(true);
    try {
      const r = await api<Resposta>("contratos/assistente", {
        method: "POST",
        body: JSON.stringify({ contratoId, mensagens: historico.map(({ papel, texto: x }) => ({ papel, texto: x })) }),
      });
      setFalas([...historico, { papel: "assistente", texto: r.resposta, contrato: r.contrato }]);
      if (r.contrato) {
        setContratoId(r.contrato.id);
        qc.invalidateQueries({ queryKey: ["contratos"] });
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui falar com o assistente.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="flex h-[min(46rem,calc(100dvh-32px))] max-w-xl flex-col overflow-hidden p-0">
        <div className="border-b border-borda p-5 pb-4">
          <DialogTitle>Contrato por chat</DialogTitle>
          <DialogDescription>Diga o cliente, o que foi combinado e quanto já foi pago. O CRM acha o cliente, busca o CNPJ e monta o rascunho.</DialogDescription>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5" aria-live="polite">
          {!falas.length && (
            <div className="flex flex-col gap-2">
              <span className="rotulo">Exemplos (toque para usar)</span>
              {EXEMPLOS.map((x) => (
                <button key={x} type="button" className="min-h-11 border border-borda px-3 py-2 text-left text-sm text-tatame hover:border-tatame" onClick={() => setTexto(x)}>
                  {x}
                </button>
              ))}
            </div>
          )}
          {falas.map((f, i) => (
            <div key={i} className={cn("flex flex-col gap-2", f.papel === "usuario" ? "items-end" : "items-start")}>
              <p className={cn("max-w-[88%] whitespace-pre-wrap border px-3 py-2 text-sm", f.papel === "usuario" ? "border-limao/40 bg-podio text-tatame" : "border-borda bg-podio text-tatame")}>{f.texto}</p>
              {f.contrato && (
                <Link to={`/contratos/${f.contrato.id}`} onClick={aoFechar} className={cn(botaoLimao, "max-w-[88%] justify-start text-left")}>
                  <Icone icone={FileSignature} className="size-4 shrink-0" />
                  <span className="min-w-0 truncate">Abrir rascunho · {f.contrato.cliente}</span>
                </Link>
              )}
            </div>
          ))}
          {enviando && <p className="text-sm text-apoio">Montando…</p>}
          {erro && (
            <p role="alert" className="border border-alerta/50 px-3 py-2 text-sm text-alerta">
              {erro}
            </p>
          )}
          <div ref={fim} />
        </div>
        <form
          className="flex items-end gap-2 border-t border-borda p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar(texto);
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Mensagem</span>
            <textarea
              className={cn(campo, "max-h-32 resize-none py-2.5")}
              rows={2}
              value={texto}
              disabled={enviando}
              placeholder={falas.length ? "Responda ou peça um ajuste…" : "Ex.: Federação Fluminense, já pagou 3 mil, resto em 3x"}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void enviar(texto);
                }
              }}
            />
          </label>
          <button type="submit" className={cn(botaoLimao, "size-11 shrink-0 px-0")} disabled={enviando || !texto.trim()} aria-label="Enviar">
            <Icone icone={ArrowUp} className="size-5" strokeWidth={3} />
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
