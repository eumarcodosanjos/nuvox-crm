/** Tipos mínimos do módulo do runtime (o projeto não usa @cloudflare/workers-types no tsconfig). */
declare module "cloudflare:workers" {
  export abstract class WorkerEntrypoint<Env = unknown> {
    protected env: Env;
    protected ctx: { waitUntil(p: Promise<unknown>): void };
    constructor(ctx: unknown, env: Env);
  }
}
