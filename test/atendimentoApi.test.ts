import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { before, describe, it } from "node:test";
import { consultar } from "../server/db";
import { tratar } from "../server/rotas";
import { excluirLead } from "../server/fluxo";
import { CHAVE_ENVIO_ATENDIMENTO } from "../server/atendimento";

const pasta = mkdtempSync(join(tmpdir(), "nuvox-atendimento-"));
process.env.DB_LOCAL = join(pasta, "crm.sqlite");
delete process.env.CLOUDFLARE_API_TOKEN;
delete process.env.CLOUDFLARE_ACCOUNT_ID;
delete process.env.CLOUDFLARE_D1_DATABASE_ID;

const agora = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
let seq = 0;

before(() => {
  const db = new DatabaseSync(process.env.DB_LOCAL!);
  db.exec("PRAGMA foreign_keys = ON;");
  for (const arquivo of readdirSync("drizzle").filter((nome) => nome.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join("drizzle", arquivo), "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  db.close();
});

async function chamar(method: string, path: string, body?: unknown) {
  const resp = await tratar(
    new Request(`http://crm.local${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  const texto = await resp.text();
  return { status: resp.status, corpo: texto ? (JSON.parse(texto) as Record<string, unknown>) : null };
}

async function lead(nome: string, telefoneCrm: string) {
  const [produto] = await consultar<{ id: number }>(`SELECT id FROM produtos WHERE nome = 'Nuvox Academia'`);
  const [criado] = await consultar<{ id: number }>(
    `INSERT INTO leads (nome, organizacao, tipo, origem, telefone) VALUES (?, 'Dojo Sul', 'academia', 'whatsapp', ?) RETURNING id`,
    [nome, telefoneCrm],
  );
  await consultar(`INSERT INTO negocios (lead_id, produto_id, etapa) VALUES (?, ?, 'contato')`, [criado!.id, produto!.id]);
  return criado!.id;
}

async function mensagem(telefone: string, direcao: "entrada" | "saida", texto: string, criadoEm: string, leadId: number | null) {
  seq += 1;
  await consultar(
    `INSERT INTO mensagens_whatsapp (wamid, lead_id, telefone, direcao, tipo, texto, status, lida_no_crm, criado_em)
     VALUES (?, ?, ?, ?, 'text', ?, ?, ?, ?)`,
    [`wamid.teste.${seq}`, leadId, telefone, direcao, texto, direcao === "entrada" ? "recebida" : "enviada", direcao === "entrada" ? 0 : 1, criadoEm],
  );
}

async function definirEnvio(ligado: boolean) {
  await consultar(
    `INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
     ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor`,
    [CHAVE_ENVIO_ATENDIMENTO, ligado ? "ligado" : "desligado"],
  );
}

describe("API de atendimento", { concurrency: 1 }, () => {
  it("lista só a conversa em que o cliente falou por último e ainda não foi tratada", async () => {
    const aberta = "5548999000001";
    const fechada = "5548999000002";
    const respondida = "5548999000003";
    const leadId = await lead("Academia do Sul", "(48) 99900-0001");
    await mensagem(aberta, "entrada", "Oi, quero saber do teste", iso(agora - 60 * 60_000), leadId);
    await mensagem(fechada, "entrada", "Mensagem antiga", iso(agora - 30 * 60 * 60_000), null);
    await mensagem(respondida, "entrada", "Pergunta", iso(agora - 2 * 60 * 60_000), null);
    await mensagem(respondida, "saida", "Já respondi", iso(agora - 60 * 60_000), null);
    await consultar(
      `INSERT INTO configuracoes (chave, valor) VALUES (?, ?)`,
      [`ia_pausa:${fechada}`, JSON.stringify({ ate: iso(agora + 60 * 60_000), motivo: "a equipe respondeu" })],
    );

    const lista = await chamar("GET", "/api/atendimento/conversas");
    assert.equal(lista.status, 200);
    const corpo = lista.corpo as { envioDireto: boolean; conversas: { telefone: string; janelaAberta: boolean; iaPausada: boolean; leadNome: string | null; produto: string | null }[] };
    assert.equal(corpo.envioDireto, false);
    const telefones = corpo.conversas.map((c) => c.telefone);
    assert.deepEqual(telefones, [fechada, aberta]);
    const doLead = corpo.conversas.find((c) => c.telefone === aberta)!;
    assert.equal(doLead.janelaAberta, true);
    assert.equal(doLead.iaPausada, false);
    assert.equal(doLead.leadNome, "Academia do Sul");
    assert.equal(doLead.produto, "Nuvox Academia");
    const antiga = corpo.conversas.find((c) => c.telefone === fechada)!;
    assert.equal(antiga.janelaAberta, false);
    assert.equal(antiga.iaPausada, true);
    assert.equal(antiga.produto, null);
  });

  it("grava e atualiza o rascunho e devolve o histórico", async () => {
    const telefone = "5548999000001";
    const criado = await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "  Olá! Posso te explicar o teste?  " });
    assert.equal(criado.status, 200);
    assert.equal((criado.corpo as { texto: string }).texto, "Olá! Posso te explicar o teste?");

    const deNovo = await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "Texto revisado pelo bot" });
    assert.equal(deNovo.status, 200);
    const [um] = await consultar<{ n: number }>(`SELECT count(*) AS n FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
    assert.equal(um!.n, 1);

    const historico = await chamar("GET", `/api/atendimento/conversas/${telefone}`);
    assert.equal(historico.status, 200);
    const h = historico.corpo as {
      tratada: boolean;
      janelaAberta: boolean;
      envioDireto: boolean;
      rascunho: { texto: string };
      mensagens: { direcao: string; texto: string; origem: string | null }[];
      lead: { nome: string };
    };
    assert.equal(h.tratada, false);
    assert.equal(h.janelaAberta, true);
    assert.equal(h.envioDireto, false);
    assert.equal(h.rascunho.texto, "Texto revisado pelo bot");
    assert.equal(h.lead.nome, "Academia do Sul");
    assert.equal(h.mensagens.at(-1)?.direcao, "entrada");
    assert.equal(h.mensagens.at(-1)?.origem, null);

    const vazio = await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "   " });
    assert.equal(vazio.status, 400);
    const longa = await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "a".repeat(4097) });
    assert.equal(longa.status, 400);
    const sumida = await chamar("PUT", "/api/atendimento/conversas/5548999000099/rascunho", { texto: "oi" });
    assert.equal(sumida.status, 404);
  });

  it("mostra o rascunho na lista do CRM e tira da fila ao marcar como tratada", async () => {
    const telefone = "5548999000001";
    const crm = await chamar("GET", "/api/whatsapp/conversas");
    const conversa = (crm.corpo as unknown as { telefone: string; rascunho: { texto: string } | null }[]).find((c) => c.telefone === telefone);
    assert.equal(conversa?.rascunho?.texto, "Texto revisado pelo bot");

    const tratada = await chamar("POST", `/api/atendimento/conversas/${telefone}/tratada`);
    assert.equal(tratada.status, 200);
    const lista = await chamar("GET", "/api/atendimento/conversas");
    const telefones = (lista.corpo as { conversas: { telefone: string }[] }).conversas.map((c) => c.telefone);
    assert.equal(telefones.includes(telefone), false);

    await mensagem(telefone, "entrada", "Voltei", iso(agora - 5 * 60_000), null);
    const deVolta = await chamar("GET", "/api/atendimento/conversas");
    assert.equal((deVolta.corpo as { conversas: { telefone: string }[] }).conversas.some((c) => c.telefone === telefone), true);
    const historico = await chamar("GET", `/api/atendimento/conversas/${telefone}`);
    assert.equal((historico.corpo as { tratada: boolean }).tratada, false);
  });

  it("não envia pelo bot enquanto a chave está desligada e não liga a IA interna", async () => {
    const telefone = "5548999000001";
    await definirEnvio(false);
    const recusa = await chamar("POST", `/api/atendimento/conversas/${telefone}/mensagens`, { texto: "Vou mandar agora" });
    assert.equal(recusa.status, 403);
    assert.match(String((recusa.corpo as { erro: string }).erro), /desligado/);
    const [saida] = await consultar<{ n: number }>(
      `SELECT count(*) AS n FROM mensagens_whatsapp WHERE telefone = ? AND direcao = 'saida' AND texto = 'Vou mandar agora'`,
      [telefone],
    );
    assert.equal(saida!.n, 0);
    const [ia] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = 'ia_whatsapp'`);
    assert.equal(ia, undefined);

    const fechada = await chamar("POST", "/api/atendimento/conversas/5548999000002/mensagens", { texto: "fora da janela" });
    await definirEnvio(true);
    const fora = await chamar("POST", "/api/atendimento/conversas/5548999000002/mensagens", { texto: "fora da janela" });
    assert.equal(fechada.status, 403);
    assert.equal(fora.status, 409);
  });

  it("envia pelo bot com a mesma regra da janela e marca a origem", async () => {
    const telefone = "5548999000001";
    await definirEnvio(true);
    process.env.WHATSAPP_TOKEN = "token-teste";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("graph.facebook.com") && url.includes("/messages")) {
        return new Response(JSON.stringify({ messages: [{ id: `wamid.bot.${telefone}` }], contacts: [{ wa_id: telefone }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`fetch inesperado: ${url}`);
    };
    try {
      const envio = await chamar("POST", `/api/atendimento/conversas/${telefone}/mensagens`, { texto: "Resposta do bot" });
      assert.equal(envio.status, 201);
      assert.equal((envio.corpo as { origem: string; texto: string }).origem, "agente");
      assert.equal((envio.corpo as { texto: string }).texto, "Resposta do bot");
    } finally {
      globalThis.fetch = fetchOriginal;
      await definirEnvio(false);
    }
    const [gravada] = await consultar<{ origem: string | null }>(
      `SELECT origem FROM mensagens_whatsapp WHERE telefone = ? AND texto = 'Resposta do bot'`,
      [telefone],
    );
    assert.equal(gravada!.origem, "agente");
    const [rascunho] = await consultar(`SELECT 1 FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
    assert.equal(rascunho, undefined);
    const historico = await chamar("GET", `/api/whatsapp/conversas/${telefone}`);
    const msgs = historico.corpo as unknown as { texto: string | null; origem: string | null }[];
    assert.equal(msgs.find((m) => m.texto === "Resposta do bot")?.origem, "agente");
    const [pausa] = await consultar<{ valor: string }>(`SELECT valor FROM configuracoes WHERE chave = ?`, [`ia_pausa:${telefone}`]);
    assert.equal(JSON.parse(pausa!.valor).motivo, "a equipe respondeu");
    const lista = await chamar("GET", "/api/atendimento/conversas");
    assert.equal((lista.corpo as { conversas: { telefone: string }[] }).conversas.some((c) => c.telefone === telefone), false);
  });

  it("o CRM envia o rascunho aprovado com a chave desligada e a resposta humana não ganha origem de agente", async () => {
    const telefone = "5548999000010";
    const leadId = await lead("Carla", "(48) 99900-0010");
    await mensagem(telefone, "entrada", "Tem vaga?", iso(agora - 10 * 60_000), leadId);
    await definirEnvio(false);
    await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "Temos sim." });
    const editado = await chamar("PATCH", `/api/whatsapp/conversas/${telefone}/rascunho`, { texto: "Temos sim, Carla." });
    assert.equal(editado.status, 200);

    process.env.WHATSAPP_TOKEN = "token-teste";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
    const fetchOriginal = globalThis.fetch;
    let chamadas = 0;
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("graph.facebook.com") && url.includes("/messages")) {
        chamadas += 1;
        return new Response(JSON.stringify({ messages: [{ id: `wamid.crm.${chamadas}` }], contacts: [{ wa_id: telefone }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`fetch inesperado: ${url}`);
    };
    try {
      const aprovado = await chamar("POST", `/api/whatsapp/conversas/${telefone}/rascunho/enviar`, { texto: "Temos sim, Carla." });
      assert.equal(aprovado.status, 201);
      assert.equal((aprovado.corpo as { origem: string }).origem, "agente");
      const humano = await chamar("POST", `/api/whatsapp/conversas/${telefone}/mensagens`, { texto: "Eu mesmo escrevi." });
      assert.equal(humano.status, 201);
      assert.equal((humano.corpo as { origem: string | null }).origem, null);
    } finally {
      globalThis.fetch = fetchOriginal;
    }
    const [rascunho] = await consultar(`SELECT 1 FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
    assert.equal(rascunho, undefined);
    const descartar = await chamar("DELETE", `/api/whatsapp/conversas/${telefone}/rascunho`);
    assert.equal(descartar.status, 404);
  });

  it("descarta o rascunho e apaga o que sobra quando o lead é excluído", async () => {
    const telefone = "5548999000011";
    const leadId = await lead("Lead temporário", "(48) 99900-0011");
    await mensagem(telefone, "entrada", "Oi", iso(agora - 60_000), leadId);
    await chamar("PUT", `/api/atendimento/conversas/${telefone}/rascunho`, { texto: "Rascunho órfão" });
    await chamar("POST", `/api/atendimento/conversas/${telefone}/tratada`);
    await excluirLead(leadId);
    const [rascunho] = await consultar(`SELECT 1 FROM rascunhos_atendimento WHERE telefone = ?`, [telefone]);
    const [tratada] = await consultar(`SELECT 1 FROM atendimento_tratado WHERE telefone = ?`, [telefone]);
    assert.equal(rascunho, undefined);
    assert.equal(tratada, undefined);
  });

  it("recusa rota e método que não existem", async () => {
    const rota = await chamar("GET", "/api/atendimento/segredo");
    assert.equal(rota.status, 404);
    const metodo = await chamar("POST", "/api/atendimento/conversas");
    assert.equal(metodo.status, 405);
  });
});
