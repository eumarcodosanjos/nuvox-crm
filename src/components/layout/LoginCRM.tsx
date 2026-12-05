import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { NuvoxLogo } from "@/components/marca/NuvoxLogo";
import { EVENTO_SESSAO } from "@/lib/api";

const FLAG_REPARO = "nuvox-reparo-app";
/** Marca que a pessoa clicou em "Sair": ao voltar para esta aba, mostra "Você saiu" em vez de ir sozinho ao login. */
export const FLAG_SAIU = "nuvox-saiu";
/** Última vez que a tela mandou a pessoa para o login (evita ciclo de recarregamentos). */
const FLAG_LOGIN = "nuvox-ida-login";
const ESPERA_LOGIN_MS = 60_000;

const lerFlag = (chave: string) => {
  try {
    return sessionStorage.getItem(chave);
  } catch {
    return null;
  }
};
const gravarFlag = (chave: string, valor: string | null) => {
  try {
    if (valor === null) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, valor);
  } catch {
    /* sem sessionStorage */
  }
};
function irParaLogin() {
  gravarFlag(FLAG_SAIU, null);
  gravarFlag(FLAG_LOGIN, String(Date.now()));
  window.location.href = "/api/auth/login";
}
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
    // Verifica ao abrir e volta a verificar de vez em quando, mas não a cada foco da aba.
    refetchOnWindowFocus: false,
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
        // Saiu de propósito, ou já foi ao login há pouco e voltou sem sessão: não repete sozinho (evita ciclo).
        if (lerFlag(FLAG_SAIU) || Date.now() - Number(lerFlag(FLAG_LOGIN) ?? 0) < ESPERA_LOGIN_MS) return false;
        irParaLogin();
        return false;
      }
      if (resposta.status === 401) return false;
      if (resposta.status !== 204) throw new Error("Login indisponível.");
      jaEntrou = true;
      gravarFlag(FLAG_SAIU, null);
      gravarFlag(FLAG_LOGIN, null);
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
          <>
            {lerFlag(FLAG_SAIU) && <p role="status">Você saiu do CRM.</p>}
            <button type="button" className="min-h-11 bg-limao px-4 font-semibold text-podio" onClick={irParaLogin}>
              Entrar com e-mail
            </button>
          </>
        )}
      </div>
    </main>
  );
}
