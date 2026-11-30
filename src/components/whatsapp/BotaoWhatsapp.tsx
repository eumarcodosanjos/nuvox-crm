import { Link } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { cn } from "@/lib/utils";

/** Telefone do cadastro → formato da Meta (só dígitos, com 55 se vier sem DDI). */
export function numeroWhatsapp(telefone: string | null | undefined): string | null {
  let d = (telefone ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length >= 12 && d.length <= 15 ? d : null;
}

/**
 * WhatsApp do lead: abre sempre a conversa DENTRO do CRM.
 * - Já conversou com a Nuvox: limão, vai direto para a conversa.
 * - Ainda não: cinza, abre a conversa vazia, onde dá para iniciar com um modelo aprovado.
 * - Sem telefone: não aparece.
 */
export function BotaoWhatsapp({
  leadId,
  nome,
  telefone,
  conversa,
  comTexto = false,
  className,
}: {
  leadId: number;
  nome: string;
  telefone: string | null;
  conversa: string | null;
  /** Mostra o rótulo ao lado do ícone (no card fica só o ícone). */
  comTexto?: boolean;
  className?: string;
}) {
  const numero = conversa ?? numeroWhatsapp(telefone);
  if (!numero) return null;
  const temConversa = !!conversa;
  return (
    <Link
      to={`/conversas/${numero}?lead=${leadId}`}
      aria-label={temConversa ? `Conversa no WhatsApp com ${nome}` : `Iniciar conversa no WhatsApp com ${nome}`}
      title={temConversa ? "Abrir a conversa" : "Iniciar conversa pelo CRM"}
      className={cn(
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-rotulo focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao",
        temConversa ? "text-limao hover:text-tatame" : "text-apoio hover:text-tatame",
        comTexto && "border px-3",
        comTexto && (temConversa ? "border-limao" : "border-borda hover:border-tatame"),
        className,
      )}
    >
      <Icone icone={MessageCircle} className="size-[18px]" />
      {comTexto && (temConversa ? "Conversa no WhatsApp" : "Iniciar conversa no WhatsApp")}
    </Link>
  );
}
