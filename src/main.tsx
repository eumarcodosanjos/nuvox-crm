import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
// Captura o aviso "app instalável" do navegador o quanto antes (pode chegar antes da tela montar).
import "./hooks/useInstalarApp";
import "./index.css";

// O service worker marca a troca com ?atualizado= para forçar o navegador a buscar a versão nova.
try {
  const atual = new URL(window.location.href);
  if (atual.searchParams.has("atualizado")) {
    atual.searchParams.delete("atualizado");
    const resto = `${atual.pathname}${atual.search}${atual.hash}`;
    window.history.replaceState(window.history.state, "", resto);
  }
} catch {
  /* a tela segue com o endereço que veio */
}

// Uma aba aberta durante uma publicação pode pedir um arquivo removido da versão anterior.
window.addEventListener("vite:preloadError", (event) => {
  const chave = "nuvox-recuperacao-versao";
  try {
    const anterior = Number(sessionStorage.getItem(chave) ?? 0);
    if (Date.now() - anterior < 60_000) return;
    sessionStorage.setItem(chave, String(Date.now()));
    event.preventDefault();
    window.location.reload();
  } catch {
    // Sem armazenamento, evita entrar em um ciclo de recarregamentos.
  }
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: 2,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
