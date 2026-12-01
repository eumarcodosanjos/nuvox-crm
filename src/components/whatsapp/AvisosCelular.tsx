import { useState } from "react";
import { Bell, X } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { useAvisos } from "@/hooks/useAvisos";
import { cn } from "@/lib/utils";

const ehIphone = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = () => typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches;
const CHAVE_DISPENSA = "nuvox:avisos-dispensado";

function explicacao(estado: ReturnType<typeof useAvisos>["estado"]) {
  if (estado === "indisponivel")
    return ehIphone() && !instalado()
      ? "No iPhone, primeiro instale o CRM: Compartilhar → Adicionar à Tela de Início. Depois abra pelo ícone e ligue aqui."
      : "Este navegador não aceita avisos.";
  if (estado === "bloqueado") return "Os avisos estão bloqueados para o CRM. Libere em Ajustes do navegador → Notificações e volte aqui.";
  if (estado === "ligado") return "Este aparelho recebe um aviso quando chega mensagem no WhatsApp da Nuvox.";
  return "Receba um aviso neste aparelho quando chegar mensagem no WhatsApp da Nuvox, mesmo com o CRM fechado.";
}

/** Linha "Avisos no celular" (no painel de status) ou faixa no topo das conversas. */
export function AvisosCelular({ faixa = false, className }: { faixa?: boolean; className?: string }) {
  const { estado, ocupado, erro, ligar, desligar } = useAvisos();
  const [dispensado, setDispensado] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_DISPENSA) === "1";
    } catch {
      return false;
    }
  });

  if (faixa) {
    if (estado !== "desligado" || dispensado) return null;
    return (
      <div className={cn("flex items-center gap-3 rounded-[12px] border border-borda bg-podio py-1 pl-3.5 pr-1", className)}>
        <Icone icone={Bell} className="size-4 shrink-0 text-limao" />
        <p className="min-w-0 flex-1 text-sm text-tatame">Quer aviso no celular quando chegar mensagem?</p>
        <button
          type="button"
          onClick={ligar}
          disabled={ocupado}
          className="min-h-11 shrink-0 bg-limao px-3 text-[11px] font-semibold uppercase tracking-rotulo text-podio hover:bg-[#c4ef2d] disabled:opacity-50"
        >
          Ativar
        </button>
        <button
          type="button"
          aria-label="Agora não"
          onClick={() => {
            setDispensado(true);
            try {
              localStorage.setItem(CHAVE_DISPENSA, "1");
            } catch {
              /* sem armazenamento: só some nesta visita */
            }
          }}
          className="flex size-11 shrink-0 items-center justify-center text-apoio hover:text-tatame"
        >
          <Icone icone={X} className="size-4" />
        </button>
      </div>
    );
  }

  const podeMudar = estado === "ligado" || estado === "desligado";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border border-borda px-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-tatame">Avisos neste aparelho</span>
        <span className="block text-xs text-apoio">{explicacao(estado)}</span>
        {erro && <span className="mt-1 block text-xs text-alerta">{erro}</span>}
      </span>
      {podeMudar && (
        <button
          type="button"
          role="switch"
          aria-checked={estado === "ligado"}
          disabled={ocupado}
          onClick={estado === "ligado" ? desligar : ligar}
          className={cn(
            "flex min-h-11 shrink-0 items-center gap-2 border px-3 text-[11px] font-semibold uppercase tracking-rotulo disabled:opacity-40",
            estado === "ligado" ? "border-limao bg-limao text-podio" : "border-borda text-apoio hover:border-tatame",
          )}
        >
          {estado === "ligado" ? "Ligado" : "Desligado"}
        </button>
      )}
    </div>
  );
}
