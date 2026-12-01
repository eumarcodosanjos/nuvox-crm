import { cn } from "@/lib/utils";

/** Iniciais do nome ("Marina Alves" → "MA"; "Nuvox.co" → "NU"); telefone vira "#". */
export function iniciais(nome: string) {
  const limpo = nome.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
  if (!limpo || /^\d[\d\s]*$/.test(limpo)) return "#";
  const partes = limpo.split(/\s+/);
  return (partes.length > 1 ? partes[0]![0]! + partes[partes.length - 1]![0]! : limpo.slice(0, 2)).toUpperCase();
}

const TAMANHOS = { sm: "size-10 text-sm", md: "size-12 text-[15px]", lg: "size-[88px] text-[28px]" } as const;

/**
 * Avatar redondo do contato. A API do WhatsApp não entrega a foto de perfil:
 * mostra a foto quando o CRM tiver uma; senão as iniciais, com o anel na cor do produto.
 */
export function Avatar({
  nome,
  cor,
  foto,
  tamanho = "md",
  alerta = false,
  className,
}: {
  nome: string;
  cor?: string | null;
  foto?: string | null;
  tamanho?: keyof typeof TAMANHOS;
  /** Anel laranja (janela grátis acabando). */
  alerta?: boolean;
  className?: string;
}) {
  const anel = alerta ? "#FF6B4A" : (cor ?? "#555555");
  const espessura = tamanho === "lg" ? 3 : 2;
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-[999px] bg-[#1C1C1C] font-bold", TAMANHOS[tamanho], className)}
      style={{ boxShadow: `inset 0 0 0 ${espessura}px ${anel}`, color: cor ?? "#B5B5B0" }}
    >
      {foto ? <img src={foto} alt="" className="size-full object-cover" /> : iniciais(nome)}
    </span>
  );
}
