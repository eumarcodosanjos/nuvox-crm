import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, before, describe, it } from "node:test";
import {
  agendarNotificacaoAtendimento,
  assinaturaNuvox,
  mensagemDeCliente,
  notificarMensagemCliente,
  type EventoMensagemCliente,
} from "../server/atendimentoWebhook.js";
import { definirAmbiente, type ContextoExecucao } from "../server/config.js";
import { consultar } from "../server/db.js";
import { receberWebhook } from "../server/whatsapp.js";

const URL_HOOK = "https://atendimento.example/hook";
const SEGREDO = "segredo-de-teste-nuvox";
const APP_SECRET = "chave-do-app-meta";
const EVENTO: EventoMensagemCliente = {
  telefone: "5548999000001",
  id: 7,
  wamid: "wamid.ABC",
  timestamp: "2026-12-17T17:35:00.000Z",
};

const pasta = mkdtempSync(join(tmpdir(), "nuvox-hook-"));
process.env.DB_LOCAL = join(pasta, "crm.sqlite");
delete process.env.CLOUDFLARE_API_TOKEN;
delete process.env.CLOUDFLARE_ACCOUNT_ID;
delete process.env.CLOUDFLARE_D1_DATABASE_ID;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
delete process.env.ATENDIMENTO_WEBHOOK_URL;
delete process.env.ATENDIMENTO_WEBHOOK_SECRET;

const fetchOriginal = globalThis.fetch;
const erroOriginal = console.error;

function ambiente(extra: Record<string, string> = {}) {
  definirAmbiente({
    WHATSAPP_APP_SECRET: APP_SECRET,
    ATENDIMENTO_WEBHOOK_URL: URL_HOOK,
    ATENDIMENTO_WEBHOOK_SECRET: SEGREDO,
    ...extra,
  });
}

before(() => {
  const db = new DatabaseSync(process.env.DB_LOCAL!);
  db.exec("PRAGMA foreign_keys = ON;");
  for (const arquivo of readdirSync("drizzle").filter((nome) => nome.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join("drizzle", arquivo), "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  db.exec("INSERT INTO configuracoes (chave, valor) VALUES ('whatsapp_menu', 'desligado')");
  db.close();
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  console.error = erroOriginal;
  definirAmbiente({});
});

describe("aviso ao Atendimento", { concurrency: 1 }, () => {
  it("não chama a rede sem URL ou sem segredo", async () => {
    let chamadas = 0;
    globalThis.fetch = async () => {
      chamadas += 1;
      return new Response(null, { status: 204 });
    };
    definirAmbiente({});
    await notificarMensagemCliente(EVENTO);
    definirAmbiente({ ATENDIMENTO_WEBHOOK_URL: "  ", ATENDIMENTO_WEBHOOK_SECRET: SEGREDO });
    await notificarMensagemCliente(EVENTO);
    definirAmbiente({ ATENDIMENTO_WEBHOOK_URL: URL_HOOK, ATENDIMENTO_WEBHOOK_SECRET: "" });
    await notificarMensagemCliente(EVENTO);
    const pendentes: Promise<unknown>[] = [];
    agendarNotificacaoAtendimento({ waitUntil: (p) => pendentes.push(p) }, EVENTO);
    assert.equal(chamadas, 0);
    assert.equal(pendentes.length, 0);
  });

  it("assina o corpo cru e não manda o segredo no Authorization", async () => {
    const unix = 1_700_000_000;
    let init: RequestInit | undefined;
    let url = "";
    ambiente();
    await notificarMensagemCliente(EVENTO, {
      agora: () => unix,
      fetchImpl: async (entrada, opcoes) => {
        url = String(entrada);
        init = opcoes;
        return new Response(null, { status: 204 });
      },
    });
    const corpo = JSON.stringify(EVENTO);
    const headers = new Headers(init?.headers);
    assert.equal(url, URL_HOOK);
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, corpo);
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("x-nuvox-signature"), await assinaturaNuvox(SEGREDO, corpo, unix));
    assert.equal(`${url} ${init?.body} ${headers.get("x-nuvox-signature")}`.includes(SEGREDO), false);
    assert.ok(init?.signal instanceof AbortSignal);
  });

  it("engole falha de rede e resposta ruim sem vazar o segredo", async () => {
    ambiente();
    const logs: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };
    await notificarMensagemCliente(EVENTO, {
      fetchImpl: async () => {
        throw new Error(`rede caiu ${SEGREDO}`);
      },
    });
    await notificarMensagemCliente(EVENTO, {
      fetchImpl: async () => new Response(SEGREDO, { status: 500 }),
    });
    assert.equal(logs.length, 2);
    assert.equal(JSON.stringify(logs).includes(SEGREDO), false);
    assert.deepEqual(logs[1], ["[atendimento] webhook respondeu", 500]);
  });

  it("usa waitUntil e não trata eco, sistema nem número da empresa como cliente", async () => {
    assert.equal(mensagemDeCliente({ from: "5548999000001", type: "text" }, "15550001111"), true);
    assert.equal(mensagemDeCliente({ from: "5548999000001", to: "15550001111", type: "text" }), false);
    assert.equal(mensagemDeCliente({ from: "15550001111", type: "text" }, "+1 555-000-1111"), false);
    assert.equal(mensagemDeCliente({ from: "5548999000001", type: "system" }), false);
    ambiente();
    globalThis.fetch = async () => new Response(null, { status: 204 });
    const pendentes: Promise<unknown>[] = [];
    const ctx: ContextoExecucao = { waitUntil: (p) => pendentes.push(p) };
    agendarNotificacaoAtendimento(ctx, EVENTO);
    assert.equal(pendentes.length, 1);
    await pendentes[0];
  });
});

async function assinarMeta(corpo: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

function aviso(value: unknown, field = "messages") {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field, value }] }],
  });
}

async function postar(corpo: string, ctx?: ContextoExecucao) {
  return receberWebhook(
    new Request("https://crm.test/api/whatsapp/webhook", {
      method: "POST",
      headers: { "X-Hub-Signature-256": await assinarMeta(corpo) },
      body: corpo,
    }),
    ctx,
  );
}

describe("webhook da Meta acorda o Atendimento", { concurrency: 1 }, () => {
  it("dispara só mensagem nova de cliente, em segundo plano, com o id gravado", { timeout: 3000 }, async () => {
    ambiente();
    const corpo = aviso({
      metadata: { phone_number_id: "999", display_phone_number: "15550001111" },
      contacts: [{ wa_id: "5548999000001", profile: { name: "Ana" } }],
      messages: [{ from: "5548999000001", id: "wamid.ABC", timestamp: "1766000000", type: "text", text: { body: "Oi" } }],
      statuses: [{ id: "wamid.saida", status: "read", timestamp: "1766000001" }],
    });
    let liberar = () => {};
    let entrou = () => {};
    const trava = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const entrouFetch = new Promise<void>((resolve) => {
      entrou = resolve;
    });
    const chamadas: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = async (entrada, init) => {
      chamadas.push({ url: String(entrada), init });
      entrou();
      await trava;
      return new Response(null, { status: 204 });
    };
    const pendentes: Promise<unknown>[] = [];
    try {
      const resp = await postar(corpo, { waitUntil: (p) => pendentes.push(p) });
      assert.equal(resp.status, 200);
      assert.equal(await resp.text(), "ok");
      assert.equal(pendentes.length, 1);
      await entrouFetch;
      assert.equal(chamadas.length, 1);
    } finally {
      liberar();
    }
    await pendentes[0];

    const [gravada] = await consultar<{ id: number; criado_em: string }>(
      `SELECT id, criado_em FROM mensagens_whatsapp WHERE wamid = 'wamid.ABC'`,
    );
    const bruto = String(chamadas[0]?.init?.body);
    const headers = new Headers(chamadas[0]?.init?.headers);
    const assinatura = headers.get("x-nuvox-signature") ?? "";
    const momento = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(assinatura);
    assert.ok(gravada);
    assert.deepEqual(JSON.parse(bruto), {
      telefone: "5548999000001",
      id: gravada!.id,
      wamid: "wamid.ABC",
      timestamp: new Date(1766000000 * 1000).toISOString(),
    });
    assert.equal(JSON.parse(bruto).timestamp, gravada!.criado_em);
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("authorization"), null);
    assert.ok(momento);
    assert.equal(assinatura, await assinaturaNuvox(SEGREDO, bruto, Number(momento![1])));

    const deNovo = await postar(corpo, { waitUntil: (p) => pendentes.push(p) });
    assert.equal(deNovo.status, 200);
    assert.equal(pendentes.length, 1);
    assert.equal(chamadas.length, 1);
  });

  it("não dispara status, eco, sistema nem campo de eco da empresa", async () => {
    ambiente();
    const chamadas: string[] = [];
    globalThis.fetch = async (entrada) => {
      chamadas.push(String(entrada));
      return new Response(null, { status: 204 });
    };
    const casos = [
      aviso({ statuses: [{ id: "wamid.x", status: "delivered", timestamp: "1766000002" }] }),
      aviso({
        metadata: { display_phone_number: "15550001111" },
        messages: [{ from: "15550001111", to: "5548999000001", id: "wamid.ECO", timestamp: "1766000003", type: "text", text: { body: "nós" } }],
      }),
      aviso({
        messages: [{ from: "5548999000002", id: "wamid.SYS", timestamp: "1766000004", type: "system", system: { body: "número mudou" } }],
      }),
      aviso(
        { message_echoes: [{ from: "15550001111", to: "5548999000001", id: "wamid.SMB", timestamp: "1766000005", type: "text", text: { body: "eco" } }] },
        "smb_message_echoes",
      ),
    ];
    for (const corpo of casos) {
      const pendentes: Promise<unknown>[] = [];
      const resp = await postar(corpo, { waitUntil: (p) => pendentes.push(p) });
      assert.equal(resp.status, 200);
      assert.equal(pendentes.length, 0);
    }
    assert.deepEqual(chamadas, []);
  });

  it("sem as variáveis, a mensagem entra e o POST não sai", async () => {
    definirAmbiente({ WHATSAPP_APP_SECRET: APP_SECRET });
    let chamadas = 0;
    globalThis.fetch = async () => {
      chamadas += 1;
      return new Response(null, { status: 204 });
    };
    const corpo = aviso({
      messages: [{ from: "5548999000003", id: "wamid.SEM", timestamp: "1766000006", type: "text", text: { body: "olá" } }],
    });
    const pendentes: Promise<unknown>[] = [];
    const resp = await postar(corpo, { waitUntil: (p) => pendentes.push(p) });
    assert.equal(resp.status, 200);
    assert.equal(pendentes.length, 0);
    assert.equal(chamadas, 0);
    const [gravada] = await consultar(`SELECT id FROM mensagens_whatsapp WHERE wamid = 'wamid.SEM'`);
    assert.ok(gravada);
  });

  it("falha do POST não derruba o 200", async () => {
    ambiente();
    console.error = () => {};
    globalThis.fetch = async () => {
      throw new Error(`timeout ${SEGREDO}`);
    };
    const corpo = aviso({
      messages: [{ from: "5548999000004", id: "wamid.FALHA", timestamp: "1766000007", type: "text", text: { body: "oi" } }],
    });
    const pendentes: Promise<unknown>[] = [];
    const resp = await postar(corpo, { waitUntil: (p) => pendentes.push(p) });
    assert.equal(resp.status, 200);
    assert.equal(pendentes.length, 1);
    await pendentes[0];
  });
});
