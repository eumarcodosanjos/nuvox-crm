import { Smartphone } from "lucide-react";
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
 * Abre o WhatsApp em que a pessoa já está logada (o dela, não o da Nuvox).
 * A conversa da empresa continua no outro botão. O card do pipeline não se move.
 */
export function BotaoWhatsappPessoal({ nome, telefone }: { nome: string; telefone: string | null }) {
  if (!linkWhatsappPessoal(telefone)) return null;
  const oi = oiPessoal(nome);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Meu WhatsApp com ${nome}`}
        title="Meu WhatsApp"
        className="inline-flex min-h-11 min-w-11 items-center justify-center text-apoio outline-none hover:text-tatame focus-visible:ring-2 focus-visible:ring-limao"
      >
        <Icone icone={Smartphone} className="size-[18px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="z-[80] w-72">
        <DropdownMenuLabel>Meu WhatsApp</DropdownMenuLabel>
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
