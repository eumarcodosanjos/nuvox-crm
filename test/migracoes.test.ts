import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

test("cada migration SQL tem um número único e uma entrada no journal", () => {
  const arquivos = readdirSync("drizzle")
    .filter((nome) => nome.endsWith(".sql"))
    .sort();
  const prefixos = arquivos.map((nome) => nome.slice(0, 4));
  assert.equal(new Set(prefixos).size, prefixos.length);
  assert.equal(arquivos.includes("0024_funil_academia.sql"), false);
  assert.equal(arquivos.includes("0025_funil_academia.sql"), true);
  assert.equal(arquivos.includes("0026_financeiro.sql"), true);
  const financeiro = readFileSync("drizzle/0026_financeiro.sql", "utf8");
  assert.match(financeiro, /CREATE TABLE IF NOT EXISTS parcelas\b/);
  assert.match(financeiro, /CREATE TABLE IF NOT EXISTS custos\b/);

  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  assert.deepEqual(
    journal.entries.map((e) => e.idx),
    journal.entries.map((_, i) => i),
  );
  assert.deepEqual(
    journal.entries.map((e) => e.tag),
    arquivos.map((nome) => nome.replace(/\.sql$/, "")),
  );
  assert.equal(new Set(journal.entries.map((e) => e.tag)).size, journal.entries.length);
});
