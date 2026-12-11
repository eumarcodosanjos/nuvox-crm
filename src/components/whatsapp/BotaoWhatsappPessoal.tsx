import { MessageCircle } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { linkWhatsappPessoal, oiPessoal } from "@/lib/telefone";

function abrir(telefone: string | null, texto?: string) {
  const url = linkWhatsappPessoal(telefone, texto);
  if (url) window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * No card do pipeline: abre o WhatsApp particular, com um oi ou em branco.
 * Responder pela conta da Nuvox fica em Conversas. O card não se move.
 */
export function BotaoWhatsappPessoal({ nome, telefone }: { nome: string; telefone: string | null }) {
  if (!linkWhatsappPessoal(telefone)) return null;
  const oi = oiPessoal(nome);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`WhatsApp com ${nome}`}
        title="WhatsApp"
        className="inline-flex min-h-11 min-w-11 items-center justify-center text-limao outline-none hover:text-tatame focus-visible:ring-2 focus-visible:ring-limao"
      >
        <Icone icone={MessageCircle} className="size-[18px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="z-[80] w-72">
        <DropdownMenuLabel>WhatsApp</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => abrir(telefone, oi)}>
          <span className="min-w-0">
            <span className="block text-sm text-tatame">Como estão as coisas?</span>
            <span className="mt-0.5 block text-xs text-apoio">{oi}</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => abrir(telefone)}>Abrir sem texto</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
