import { Flame, Snowflake, Thermometer, type LucideIcon } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import type { Temperatura } from "@/lib/tipos";
import { cn } from "@/lib/utils";

export const TEMPERATURAS: { valor: Temperatura; rotulo: string; icone: LucideIcon; cor: string }[] = [
  { valor: "quente", rotulo: "Quente", icone: Flame, cor: "text-alerta" },
  { valor: "morno", rotulo: "Morno", icone: Thermometer, cor: "text-tatame" },
  { valor: "frio", rotulo: "Frio", icone: Snowflake, cor: "text-[#8D86E0]" },
];

export const dadosTemperatura = (t: Temperatura | null | undefined) => TEMPERATURAS.find((x) => x.valor === t) ?? null;

/** Etiqueta pequena de temperatura (cards e listas). */
export function TemperaturaTag({ temperatura, className }: { temperatura: Temperatura | null | undefined; className?: string }) {
  const t = dadosTemperatura(temperatura);
  if (!t) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase leading-none tracking-rotulo", t.cor, className)}>
      <Icone icone={t.icone} className="size-3" />
      {t.rotulo}
    </span>
  );
}
