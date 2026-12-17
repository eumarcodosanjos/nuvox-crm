/**
 * Configuração do servidor, igual para os dois ambientes:
 * - Cloudflare Worker (produção): vem do `env` do Worker (binding DB + secrets);
 * - Node (npm run dev): vem do process.env (.env).
 */

/** Subconjunto da API do binding D1 que usamos. */
export interface D1Like {
  prepare(sql: string): {
    bind(...valores: unknown[]): { all<T>(): Promise<{ results: T[] }> };
  };
}

let ambiente: Record<string, unknown> = {};

/** Terceiro argumento do `fetch` do Worker. `waitUntil` continua depois do 200. */
export interface ContextoExecucao {
  waitUntil(promessa: Promise<unknown>): void;
}

export function definirAmbiente(env: Record<string, unknown>) {
  ambiente = env;
}

export function variavel(nome: string): string | undefined {
  const doWorker = ambiente[nome];
  if (typeof doWorker === "string") return doWorker;
  return (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[nome];
}

export function bindingD1(): D1Like | undefined {
  return ambiente.DB as D1Like | undefined;
}

/** Subconjunto da API de bucket do R2 que usamos (binding PROPOSTAS). */
export interface R2Like {
  put(chave: string, valor: ArrayBuffer, opcoes?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(chave: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(chave: string): Promise<void>;
}

export function bindingR2(): R2Like | undefined {
  return ambiente.PROPOSTAS as R2Like | undefined;
}
