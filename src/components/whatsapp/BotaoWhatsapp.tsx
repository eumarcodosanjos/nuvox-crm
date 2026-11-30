import { Link } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { cn } from "@/lib/utils";

/** Telefone do cadastro → número para o link wa.me (só dígitos, com 55 se vier sem DDI). */
export function numeroWaMe(telefone: string | null | undefined): string | null {
  let d = (telefone ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length >= 12 && d.length <= 15 ? d : null;
}

/**
 * WhatsApp do lead.
 * - Já conversou com a Nuvox: abre a conversa no CRM (limão).
 * - Ainda não, mas tem telefone: abre o WhatsApp do seu aparelho com o número (wa.me).
 * - Sem telefone: não aparece.
 */
export function BotaoWhatsapp({
  nome,
  telefone,
  conversa,
  comTexto = false,
  className,
}: {
  nome: string;
  telefone: string | null;
  conversa: string | null;
  /** Mostra o rótulo ao lado do ícone (no card fica só o ícone). */
  comTexto?: boolean;
  className?: string;
}) {
  const base = cn(
    "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-rotulo focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao",
    comTexto && "border px-3",
    className,
  );

  if (conversa) {
    return (
      <Link
        to={`/conversas/${conversa}`}
        aria-label={`Conversa no WhatsApp com ${nome}`}
        title="Abrir a conversa no CRM"
        className={cn(base, "text-limao hover:text-tatame", comTexto && "border-limao")}
      >
        <Icone icone={MessageCircle} className="size-[18px]" />
        {comTexto && "Conversa no WhatsApp"}
      </Link>
    );
  }

  const numero = numeroWaMe(telefone);
  if (!numero) return null;
  return (
    <a
      href={`https://wa.me/${numero}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Chamar ${nome} no WhatsApp (abre o seu WhatsApp)`}
      title="Ainda sem conversa com a Nuvox: abre o seu WhatsApp com esse número"
      className={cn(base, "text-apoio hover:text-tatame", comTexto && "border-borda hover:border-tatame")}
    >
      <Icone icone={MessageCircle} className="size-[18px]" />
      {comTexto && "Chamar no WhatsApp"}
    </a>
  );
}
