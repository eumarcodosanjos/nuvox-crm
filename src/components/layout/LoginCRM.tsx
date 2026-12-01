import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { NuvoxLogo } from "@/components/marca/NuvoxLogo";

export function LoginCRM({ children }: { children: ReactNode }) {
  const sessao = useQuery({
    queryKey: ["crm", "sessao"],
    enabled: import.meta.env.PROD,
    retry: false,
    queryFn: async () => {
      const resposta = await fetch("/api/auth/session", { cache: "no-store", redirect: "manual" });
      if (resposta.type === "opaqueredirect") {
        window.location.href = "/api/auth/login"; // sessão do Access vencida
        return false;
      }
      if (resposta.status === 401) return false;
      if (resposta.status !== 204) throw new Error("Login indisponível.");
      return true;
    },
  });
  if (import.meta.env.DEV || sessao.data === true) return children;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-podio px-4 text-tatame">
      <div className="flex w-full max-w-sm flex-col items-start gap-5 border border-borda p-6">
        <NuvoxLogo compacto />
        {sessao.isPending && <p role="status">Verificando sessão…</p>}
        {sessao.isError && <p role="alert">Login indisponível. Tente novamente em instantes.</p>}
        {sessao.data === false && (
          <a className="bg-limao px-4 py-2 font-semibold text-podio" href="/api/auth/login">
            Entrar com e-mail
          </a>
        )}
      </div>
    </main>
  );
}
