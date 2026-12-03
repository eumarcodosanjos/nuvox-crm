import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const campo =
  "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none disabled:opacity-60";
export const botaoLimao =
  "flex min-h-11 items-center justify-center gap-2 bg-limao px-4 text-[13px] font-bold text-podio hover:bg-[#c4ef2d] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tatame";
export const botaoBorda =
  "flex min-h-11 items-center justify-center gap-2 border border-borda px-4 text-[13px] font-semibold text-tatame hover:border-tatame disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao";

/** "3.500,00" → 350000 (centavos). Aceita "3500", "3500,5" e "3500.50". */
export function paraCentavos(texto: string): number | null {
  const limpo = texto.replace(/[^\d.,]/g, "");
  if (!limpo) return null;
  let normal: string;
  if (limpo.includes(",")) normal = limpo.replace(/\./g, "").replace(",", ".");
  else if (/\.\d{1,2}$/.test(limpo) && (limpo.match(/\./g) ?? []).length === 1) normal = limpo;
  else normal = limpo.replace(/\./g, "");
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const deCentavos = (c: number) => (c ? (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");

export function Campo({ rotulo, dica, className, children }: { rotulo: string; dica?: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="rotulo">{rotulo}</span>
      {children}
      {dica && <span className="text-xs text-apoio">{dica}</span>}
    </label>
  );
}

export function CampoMoeda({
  rotulo,
  dica,
  centavos,
  aoMudar,
  desabilitado,
  className,
}: {
  rotulo: string;
  dica?: string;
  centavos: number;
  aoMudar: (c: number) => void;
  desabilitado?: boolean;
  className?: string;
}) {
  const [texto, setTexto] = useState(deCentavos(centavos));
  return (
    <Campo rotulo={rotulo} dica={dica} className={className}>
      <input
        className={cn(campo, "num")}
        inputMode="decimal"
        placeholder="R$ 0,00"
        disabled={desabilitado}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          aoMudar(paraCentavos(e.target.value) ?? 0);
        }}
        onBlur={() => setTexto(deCentavos(paraCentavos(texto) ?? 0))}
      />
    </Campo>
  );
}

export function Secao({ titulo, children, aberta = true }: { titulo: string; children: ReactNode; aberta?: boolean }) {
  return (
    <details open={aberta} className="group border border-borda bg-superficie">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-[13px] font-semibold text-tatame [&::-webkit-details-marker]:hidden">
        {titulo}
        <span aria-hidden className="text-apoio transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-borda p-4">{children}</div>
    </details>
  );
}
