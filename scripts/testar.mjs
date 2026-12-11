/**
 * Roda os testes em TypeScript com o esbuild que o Vite já instala.
 * O `node --test` não resolve import sem extensão; o bundle resolve.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import esbuild from "esbuild";

const entrada = readdirSync("test").filter((nome) => nome.endsWith(".test.ts")).map((nome) => `test/${nome}`);
const pasta = mkdtempSync(join(tmpdir(), "nuvox-test-"));
await esbuild.build({
  entryPoints: entrada,
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["node:*"],
  outdir: pasta,
  logLevel: "silent",
});
const arquivos = readdirSync(pasta).filter((nome) => nome.endsWith(".js")).map((nome) => join(pasta, nome));
const rodou = spawnSync(process.execPath, ["--test", ...arquivos], { stdio: "inherit" });
process.exit(rodou.status ?? 1);
