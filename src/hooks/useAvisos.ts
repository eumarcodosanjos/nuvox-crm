import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Chave pública VAPID (base64url) → bytes para o pushManager. */
function bytesDaChave(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const texto = atob(b64);
  const bytes = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i);
  return bytes;
}

export type EstadoAvisos = "indisponivel" | "bloqueado" | "desligado" | "ligado";

/** Avisos de mensagem nova no aparelho (Web Push). No iPhone, só com o app instalado na tela de início. */
export function useAvisos() {
  const suportado = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const [estado, setEstado] = useState<EstadoAvisos>(suportado ? "desligado" : "indisponivel");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!suportado) return;
    if (Notification.permission === "denied") return setEstado("bloqueado");
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((s) => setEstado(s ? "ligado" : "desligado"))
      .catch(() => undefined);
  }, [suportado]);

  async function ligar() {
    setErro(null);
    setOcupado(true);
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") {
        setEstado(permissao === "denied" ? "bloqueado" : "desligado");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { chave } = await api<{ chave: string }>("push/chave");
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDaChave(chave) }));
      await api("push/inscrever", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
      setEstado("ligado");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para ligar os avisos.");
    } finally {
      setOcupado(false);
    }
  }

  async function desligar() {
    setOcupado(true);
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await api("push/cancelar", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setEstado("desligado");
    } finally {
      setOcupado(false);
    }
  }

  return { estado, ocupado, erro, ligar, desligar };
}
