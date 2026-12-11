/**
 * Roda os testes em TypeScript com o esbuild que o Vite já instala.
 * O `node --test` não resolve import sem extensão; o bundle resolve.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import esbuild from "esbuild";

const resultado = await esbuild.build({
  entryPoints: ["test/modalidade.test.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["node:*"],
  write: false,
  logLevel: "silent",
});
const arquivo = join(mkdtempSync(join(tmpdir(), "nuvox-test-")), "modalidade.test.mjs");
writeFileSync(arquivo, resultado.outputFiles[0].text);
const rodou = spawnSync(process.execPath, ["--test", arquivo], { stdio: "inherit" });
process.exit(rodou.status ?? 1);
