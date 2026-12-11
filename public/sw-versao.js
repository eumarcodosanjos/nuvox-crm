/* Depois de um merge, o app aberto troca de versão sozinho.
   O service worker novo assume o controle e recarrega as abas.
   Quem está digitando avisa e o recarregamento espera o campo. */
let eAtualizacao = false;
const deixaComATela = new Set();

self.addEventListener("install", () => {
  eAtualizacao = self.registration.active != null;
  self.skipWaiting();
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(atualizarAbas());
});

self.addEventListener("message", (evento) => {
  const origem = evento.source;
  if (evento.data && evento.data.type === "nuvox-eu-atualizo" && origem && origem.id) {
    deixaComATela.add(origem.id);
  }
});

async function atualizarAbas() {
  await self.clients.claim();
  if (!eAtualizacao) return;
  const abas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const aba of abas) aba.postMessage({ type: "nuvox-nova-versao" });
  await new Promise((resolver) => setTimeout(resolver, 2000));
  await Promise.all(abas.map(async (aba) => {
    if (deixaComATela.has(aba.id) || typeof aba.navigate !== "function") return;
    const url = new URL(aba.url);
    url.searchParams.set("atualizado", String(Date.now()));
    await aba.navigate(url.href).catch(() => {});
  }));
}
