import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { definirAmbiente } from "../server/config.js";
import { sincronizarAcademia, versoesAcademia, type CadastroAcademia } from "../server/funilAcademia.js";
import { listarPipeline } from "../server/pipeline.js";

function iniciar() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("drizzle").filter(f => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync("drizzle/" + f, "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  definirAmbiente({ DB: { prepare: (sql: string) => ({
    bind: (...args: (string | number | null)[]) => ({ all: () => ({ results: db.prepare(sql).all(...args) }) }),
  }) } });
  return db;
}

const agora = new Date().toISOString();
const cadastro: CadastroAcademia = {
  usuario: "33333333-2222-1111-2222-333333333333", nome: "Pessoa", email: "pessoa@example.org",
  academia: "Dojo", telefone: null, cancelada: false, configurada: false, criadoEm: agora,
  assinatura: null, testeAte: null, pagoEm: null, versao: "a".repeat(64),
};
const pago = { ...cadastro, assinatura: "sub_1", pagoEm: agora, versao: "b".repeat(64) };

test("cadastro, teste, pagamento, repetição e cancelamento preservam a mesma venda", async () => {
  const db = iniciar();
  await Promise.all([sincronizarAcademia(cadastro), sincronizarAcademia(cadastro)]);
  const [negocio] = await listarPipeline();
  assert.equal(negocio?.etapa, "novo");
  assert.ok(negocio?.proximaTarefa);
  await sincronizarAcademia({ ...cadastro, assinatura: "sub_1", testeAte: new Date(Date.now()+86400000).toISOString() });
  const [teste] = await listarPipeline();
  assert.equal(teste?.id, negocio.id);
  assert.equal(teste?.statusAcademia, "Em teste");
  assert.equal(teste?.proximaTarefa, null);
  await sincronizarAcademia(pago);
  await sincronizarAcademia({ ...pago, configurada: true, pagoEm: new Date().toISOString() });
  assert.equal((await listarPipeline())[0]?.etapa, "fechado");
  await sincronizarAcademia({ ...pago, pagoEm: null, cancelada: true });
  const [fim] = await listarPipeline();
  assert.equal(fim?.statusAcademia, "Cancelada");
  assert.equal(fim?.fechadoEm, agora);
  assert.deepEqual(await versoesAcademia(), [[cadastro.usuario, { versao: pago.versao, pagoEm: agora }]]);
  for (const tabela of ["negocios", "leads", "tarefas"]) {
    assert.equal(db.prepare("SELECT count(*) n FROM " + tabela).get()?.n, 1);
  }
  db.close();
});

test("retroativo liga tarefa órfã, preserva outro produto, tarefa manual e valor existente", async () => {
  const db = iniciar();
  db.exec(`INSERT INTO leads(nome,email) VALUES('Contato','PESSOA@example.org');
    INSERT INTO negocios(lead_id,produto_id,valor_mensal) VALUES(1,2,100),(1,3,5000);
    INSERT INTO tarefas(titulo,canal,data_hora,ref_externa) VALUES
    ('Manual','email','2026-01-10',NULL),('Cadastro','email','2026-01-10','central:cadastro-tarefa:academia:${cadastro.usuario}')`);
  await sincronizarAcademia(pago);
  assert.equal(db.prepare("SELECT etapa FROM negocios WHERE id=1").get()?.etapa, "novo");
  assert.equal(db.prepare("SELECT valor_mensal FROM negocios WHERE etapa='fechado'").get()?.valor_mensal, 5000);
  assert.equal(db.prepare("SELECT concluida FROM tarefas WHERE id=1").get()?.concluida, 0);
  assert.equal(db.prepare("SELECT negocio_id FROM tarefas WHERE concluida=1 AND lead_id=1").get()?.negocio_id, 2);
  db.close();
});

test("não fecha negócios de e-mails ambíguos nem recebe pagamento sem assinatura", async () => {
  const db = iniciar();
  await assert.rejects(sincronizarAcademia({ ...pago, assinatura: null }));
  db.exec("INSERT INTO leads(nome,email) VALUES('A','pessoa@example.org'),('B','pessoa@example.org')");
  await assert.rejects(sincronizarAcademia(pago), /ambíguo/);
  assert.deepEqual(await versoesAcademia(), []);
  db.close();
});
