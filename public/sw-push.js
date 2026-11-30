/* Aviso de mensagem nova no WhatsApp (carregado pelo service worker do app).
   O push chega vazio: aqui buscamos no CRM (com o login do aparelho) quem escreveu. */
self.addEventListener("push", (evento) => {
  evento.waitUntil(
    (async () => {
      let titulo = "Nuvox CRM";
      let corpo = "Nova mensagem no WhatsApp";
      let url = "/conversas?situacao=nao_lidas";
      try {
        const r = await fetch("/api/whatsapp/conversas", { credentials: "include", cache: "no-store" });
        if (r.ok) {
          const lista = await r.json();
          const nova = lista.find((c) => c.naoLidas > 0);
          if (nova) {
            titulo = nova.leadNome || nova.telefoneFormatado;
            corpo = nova.ultimoTexto || "Mandou uma mensagem";
            url = "/conversas/" + nova.telefone;
          }
        }
      } catch (e) {
        /* sem rede ou sem login: mostra o aviso genérico */
      }
      await self.registration.showNotification(titulo, {
        body: corpo,
        tag: "nuvox-whatsapp",
        renotify: true,
        icon: "/icones/icone-192.png",
        badge: "/icones/icone-192.png",
        data: { url },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const url = (evento.notification.data && evento.notification.data.url) || "/conversas";
  evento.waitUntil(
    (async () => {
      const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const j of janelas) {
        if ("focus" in j) {
          await j.focus();
          if ("navigate" in j) await j.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
