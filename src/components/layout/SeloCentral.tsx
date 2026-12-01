import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Ciclo = {
  em: string;
  ok: boolean;
  via: "binding" | "http";
  enviados: number;
  criados: number;
  ja_no_crm: number;
  erros: number;
  falha: string | null;
};

const LIMITE_MIN = 35;
const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dataHora = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function tempo(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} dias`;
}

/**
 * Estado do selo, só com cores que o CRM já usa:
 *  conectada → limão · sem envio recente → contorno alerta · falhou → alerta cheio · nunca → cinza.
 */
function estadoDo(ciclo: Ciclo | null | undefined, agora: number) {
  if (!ciclo) return { tipo: "nunca" as const, texto: "nunca conectou", curto: "off", ponto: "bg-degrau-2" };
  const min = Math.max(0, Math.round((agora - Date.parse(ciclo.em)) / 60_000));
  if (!ciclo.ok) return { tipo: "falhou" as const, texto: `último envio falhou ${hora.format(new Date(ciclo.em))}`, curto: "falhou", ponto: "bg-alerta" };
  if (min > LIMITE_MIN) return { tipo: "atrasada" as const, texto: `sem envio há ${tempo(min)}`, curto: `há ${tempo(min)}`, ponto: "border-2 border-alerta" };
  return { tipo: "ok" as const, texto: `conectada · último envio ${hora.format(new Date(ciclo.em))}`, curto: "conectada", ponto: "bg-limao" };
}

/** Selo "Central Nuvox": rodapé do menu (computador) e topo (celular). Tocar abre o resumo do último ciclo. */
export function SeloCentral({ compacto = false, className }: { compacto?: boolean; className?: string }) {
  const { data } = useQuery({
    queryKey: ["central", "status"],
    queryFn: () => api<{ ultimoCiclo: Ciclo | null }>("central/status"),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  if (!data) return null;
  const ciclo = data.ultimoCiclo;
  const e = estadoDo(ciclo, agora);
  const rotulo = `Central Nuvox · ${e.texto}`;

  return (
    <div ref={caixa} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-label={rotulo}
        title={e.tipo === "falhou" && ciclo?.falha ? `${rotulo} — ${ciclo.falha}` : rotulo}
        className={cn(
          "flex min-h-11 w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao",
          compacto ? "px-2" : "px-1",
        )}
      >
        <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", e.ponto)} />
        {compacto ? (
          <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-rotulo text-apoio">{e.tipo === "ok" ? "Central" : `Central · ${e.curto}`}</span>
        ) : (
          <span className="min-w-0 text-xs leading-snug text-apoio">
            <span className="font-semibold text-tatame">Central Nuvox</span> · {e.texto}
          </span>
        )}
      </button>

      {aberto && (
        <div
          role="dialog"
          aria-label="Último ciclo da Central Nuvox"
          className={cn(
            "absolute z-50 w-64 border border-borda bg-superficie p-3.5 text-sm",
            compacto ? "right-0 top-full mt-1" : "bottom-full left-0 mb-2",
          )}
        >
          <p className="rotulo mb-2 !text-[10px]">Central Nuvox · último ciclo</p>
          {!ciclo ? (
            <p className="text-apoio">A Central ainda não registrou nenhum envio para este CRM.</p>
          ) : (
            <>
              <p className={cn("mb-2 font-semibold", e.tipo === "ok" ? "text-limao" : e.tipo === "nunca" ? "text-apoio" : "text-alerta")}>{e.texto}</p>
              {e.tipo === "falhou" && ciclo.falha && <p className="mb-2 border-l-2 border-alerta pl-2 text-xs text-tatame">{ciclo.falha}</p>}
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-apoio">Horário</dt>
                <dd className="num text-right text-tatame">{dataHora.format(new Date(ciclo.em))}</dd>
                <dt className="text-apoio">Enviados</dt>
                <dd className="num text-right text-tatame">{ciclo.enviados}</dd>
                <dt className="text-apoio">Novos</dt>
                <dd className="num text-right text-tatame">{ciclo.criados}</dd>
                <dt className="text-apoio">Já no CRM</dt>
                <dd className="num text-right text-tatame">{ciclo.ja_no_crm}</dd>
                <dt className="text-apoio">Erros</dt>
                <dd className={cn("num text-right", ciclo.erros ? "text-alerta" : "text-tatame")}>{ciclo.erros}</dd>
                <dt className="text-apoio">Conexão</dt>
                <dd className="text-right text-tatame">{ciclo.via === "binding" ? "interna" : "pela internet"}</dd>
              </dl>
            </>
          )}
        </div>
      )}
    </div>
  );
}
