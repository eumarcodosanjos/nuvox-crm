import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { NuvoxLogo } from "@/components/marca/NuvoxLogo";
import { EVENTO_SESSAO } from "@/lib/api";

const FLAG_REPARO = "nuvox-reparo-app";
const LIMITE_MS = 8000;

/** Tira o service worker e o cache do aplicativo e recarrega: resolve versão velha presa no aparelho. */
async function repararApp() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch {
    /* recarrega mesmo assim */
  }
  window.location.reload();
}

/** Já abriu o app com sessão válida nesta aba. */
let jaEntrou = false;

export function LoginCRM({ children }: { children: ReactNode }) {
  const sessao = useQuery({
    queryKey: ["crm", "sessao"],
    enabled: import.meta.env.PROD,
    retry: false,
    queryFn: async () => {
      // Sem resposta em 8 s: não fica preso em "Verificando sessão…" para sempre.
      const resposta = await fetch("/api/auth/session", { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(LIMITE_MS) });
      if (resposta.type === "opaqueredirect") {
        // Sessão do Access vencida. Ao abrir o app: vai direto ao login. Com o app já em uso (a verificação
        // roda de novo ao voltar para a aba): só avisa, sem tirar a pessoa da tela.
        if (jaEntrou) {
          window.dispatchEvent(new Event(EVENTO_SESSAO));
          return true;
        }
        window.location.href = "/api/auth/login";
        return false;
      }
      if (resposta.status === 401) return false;
      if (resposta.status !== 204) throw new Error("Login indisponível.");
      jaEntrou = true;
      return true;
    },
  });
  // Travou ou falhou: tenta o reparo sozinho uma vez (e não entra em ciclo); entrou, zera a marca.
  useEffect(() => {
    try {
      if (sessao.data === true) sessionStorage.removeItem(FLAG_REPARO);
      else if (sessao.isError && sessionStorage.getItem(FLAG_REPARO) !== "1") {
        sessionStorage.setItem(FLAG_REPARO, "1");
        void repararApp();
      }
    } catch {
      /* sem sessionStorage: só mostra os botões */
    }
  }, [sessao.data, sessao.isError]);
  if (import.meta.env.DEV || sessao.data === true) return children;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-podio px-4 text-tatame">
      <div className="flex w-full max-w-sm flex-col items-start gap-5 border border-borda p-6">
        <NuvoxLogo compacto />
        {sessao.isPending && <p role="status">Verificando sessão…</p>}
        {sessao.isError && (
          <>
            <p role="alert">Não consegui confirmar o seu login. Tente de novo; se continuar, use “Reparar aplicativo”.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-11 bg-limao px-4 font-semibold text-podio" onClick={() => void sessao.refetch()}>
                Tentar de novo
              </button>
              <button type="button" className="min-h-11 border border-borda px-4 font-semibold text-tatame" onClick={() => void repararApp()}>
                Reparar aplicativo
              </button>
            </div>
          </>
        )}
        {sessao.data === false && (
          <a className="bg-limao px-4 py-2 font-semibold text-podio" href="/api/auth/login">
            Entrar com e-mail
          </a>
        )}
      </div>
    </main>
  );
}
