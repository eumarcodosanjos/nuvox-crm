import { useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { WifiOff } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import { EVENTO_CONEXAO } from "@/lib/api";

const A_CADA = 2 * 60 * 1000;

/** Digitando agora? Então a troca de versão espera, para ninguém perder o que escreveu. */
function digitando() {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(a.tagName));
}

/**
 * Avisos do app instalado:
 * - "Sem internet": a tela continua aberta, mas os dados só aparecem com conexão.
 */
export function AvisosApp() {
  const {
    needRefresh: [versaoNova],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registro) {
      if (!registro) return;
      // Procura versão nova ao voltar para o app, ao reconectar e a cada 2 minutos.
      const procurar = () => registro.update().catch(() => {});
      setInterval(procurar, A_CADA);
      window.addEventListener("focus", procurar);
      window.addEventListener("online", procurar);
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && procurar());
    },
  });

  // Versão nova baixada: troca sozinha (recarrega). Se a pessoa está digitando, espera ela terminar.
  useEffect(() => {
    if (!versaoNova) return;
    const trocar = () => void updateServiceWorker(true);
    if (document.hidden || !digitando()) return trocar();
    const tentar = () => setTimeout(() => (document.hidden || !digitando()) && trocar(), 400);
    document.addEventListener("focusout", tentar);
    document.addEventListener("visibilitychange", tentar);
    return () => {
      document.removeEventListener("focusout", tentar);
      document.removeEventListener("visibilitychange", tentar);
    };
  }, [versaoNova, updateServiceWorker]);
  const online = useOnline();

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex flex-col items-end gap-2 lg:left-[236px]">
      {!online && (
        <div role="status" className="pointer-events-auto flex w-full max-w-md items-center gap-3 border-l-2 border-alerta bg-superficie px-4 py-3 text-sm text-tatame">
          <Icone icone={WifiOff} className="size-4 shrink-0 text-alerta" />
          Sem internet. Os dados voltam a aparecer quando a conexão voltar.
        </div>
      )}
    </div>
  );
}

/** Online = o navegador diz que tem rede E a última chamada ao servidor funcionou. */
function useOnline() {
  const [rede, setRede] = useState(() => navigator.onLine);
  const [servidor, setServidor] = useState(true);
  useEffect(() => {
    const on = () => setRede(true);
    const off = () => setRede(false);
    const conexao = (e: Event) => setServidor((e as CustomEvent<boolean>).detail);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener(EVENTO_CONEXAO, conexao);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener(EVENTO_CONEXAO, conexao);
    };
  }, []);
  return rede && servidor;
}
