import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { Check, Copy, Download } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icone } from "@/components/marca/Icone";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Mensagens prontas por produto. O CRM reconhece o nome do produto na primeira
 * mensagem e já coloca o lead no Pipeline com ele (sem menu e sem custo: quem
 * escreve primeiro é o cliente).
 */
const OPCOES = [
  { chave: "geral", rotulo: "Geral (mostra o menu)", texto: "Olá! Vim pelo site da Nuvox e quero saber mais." },
  { chave: "academia", rotulo: "Nuvox Academia", texto: "Olá! Quero conhecer a Nuvox Academia para a minha academia." },
  { chave: "combat", rotulo: "Nuvox Combat", texto: "Olá! Quero conhecer o Nuvox Combat para o meu evento." },
  { chave: "sistemas", rotulo: "Nuvox Sistemas (federações)", texto: "Olá! Quero conhecer o Nuvox Sistemas para a minha federação." },
  { chave: "gov", rotulo: "GovEscolar", texto: "Olá! Quero conhecer o GovEscolar para a nossa rede de ensino." },
] as const;

const campo = "w-full border border-borda bg-podio px-3 text-sm text-tatame placeholder:text-apoio focus:border-tatame focus:outline-none";

export function LinkWhatsapp({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  const numero = useQuery({
    queryKey: ["whatsapp", "numero-publico"],
    queryFn: () => api<{ telefone: string | null }>("whatsapp/numero-publico"),
    enabled: aberto,
    staleTime: 60 * 60_000,
  });
  const [chave, setChave] = useState<(typeof OPCOES)[number]["chave"]>("academia");
  const [texto, setTexto] = useState<string>(OPCOES[1].texto);
  const [qr, setQr] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const telefone = numero.data?.telefone ?? null;
  const link = useMemo(
    () => (telefone ? `https://wa.me/${telefone}${texto.trim() ? `?text=${encodeURIComponent(texto.trim())}` : ""}` : ""),
    [telefone, texto],
  );

  useEffect(() => {
    if (!link) return setQr(null);
    let vivo = true;
    // Preto no branco: QR Code invertido falha em muitos leitores.
    QRCode.toDataURL(link, { width: 640, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0A0A0A", light: "#FFFFFF" } })
      .then((url) => vivo && setQr(url))
      .catch(() => vivo && setQr(null));
    return () => {
      vivo = false;
    };
  }, [link]);

  function escolher(c: (typeof OPCOES)[number]["chave"]) {
    setChave(c);
    setTexto(OPCOES.find((o) => o.chave === c)!.texto);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* navegador sem permissão: o link continua visível para copiar à mão */
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto p-5 sm:p-6">
        <DialogTitle>Link e QR Code do WhatsApp</DialogTitle>
        <DialogDescription>
          Quem chega por aqui escreve primeiro, então a conversa não custa nada. Com o nome do produto na mensagem, o lead já entra no Pipeline com ele.
        </DialogDescription>

        {numero.isPending ? (
          <p className="mt-4 text-sm text-apoio">Buscando o número na Meta…</p>
        ) : numero.isError ? (
          <p className="mt-4 text-sm text-alerta">{numero.error.message}</p>
        ) : !telefone ? (
          <p className="mt-4 text-sm text-alerta">Nenhum número do WhatsApp configurado no CRM.</p>
        ) : (
          <div className="mt-4 grid gap-5 sm:grid-cols-[1fr_220px]">
            <div className="flex min-w-0 flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Para qual produto</span>
                <select value={chave} onChange={(e) => escolher(e.target.value as typeof chave)} className={cn(campo, "min-h-11")}>
                  {OPCOES.map((o) => (
                    <option key={o.chave} value={o.chave}>
                      {o.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="rotulo">Mensagem que já vem escrita</span>
                <textarea value={texto} rows={3} maxLength={300} onChange={(e) => setTexto(e.target.value)} className={cn(campo, "resize-y py-2.5")} />
                {chave !== "geral" && (
                  <span className="text-xs text-apoio">Mantenha o nome do produto no texto: é por ele que o CRM direciona o lead.</span>
                )}
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="rotulo">Link</span>
                <p className="num break-all border border-borda bg-podio px-3 py-2.5 text-xs text-tatame">{link}</p>
                <button
                  type="button"
                  onClick={copiar}
                  className="flex min-h-11 items-center justify-center gap-2 bg-limao px-4 font-titulo text-[12px] text-podio hover:bg-[#c4ef2d]"
                >
                  <Icone icone={copiado ? Check : Copy} className="size-4" />
                  {copiado ? "Copiado" : "Copiar link"}
                </button>
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              {qr ? (
                <img src={qr} alt={`QR Code que abre o WhatsApp da Nuvox com a mensagem: ${texto}`} className="aspect-square w-full max-w-[220px] bg-white" />
              ) : (
                <div className="aspect-square w-full max-w-[220px] border border-dashed border-borda" />
              )}
              {qr && (
                <a
                  href={qr}
                  download={`whatsapp-nuvox-${chave}.png`}
                  className="flex min-h-11 w-full max-w-[220px] items-center justify-center gap-2 border border-borda px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:border-tatame"
                >
                  <Icone icone={Download} className="size-4" />
                  Baixar QR Code
                </a>
              )}
              <p className="text-center text-xs text-apoio">Para banner, telão, mesa de campeonato e material impresso.</p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
