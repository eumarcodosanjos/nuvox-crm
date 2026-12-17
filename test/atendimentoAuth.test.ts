import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { verificarAccess } from "../worker/access";
import { audExtraDaRota, autorizarRotaServico, pessoaPodeUsarCrm, rotaDeServico, type DecisaoServico } from "../worker/portoes";

const TIME = "https://atendimento-teste.cloudflareaccess.com";
const AUD_CRM = "aud-crm";
const AUD_PROSP = "aud-prospeccao";
const AUD_ATEND = "aud-atendimento";
const ID_CENTRAL = "central.access";
const ID_PROSP = "prospeccao.access";
const ID_ATEND = "atendimento.access";

const env = {
  ACCESS_TEAM_DOMAIN: TIME,
  ACCESS_AUD: AUD_CRM,
  ALLOWED_EMAILS: "marco@nuvox.test",
  CENTRAL_TOKEN_ID: ID_CENTRAL,
  PROSPECCAO_TOKEN_ID: ID_PROSP,
  PROSPECCAO_AUD: AUD_PROSP,
  ATENDIMENTO_TOKEN_ID: ID_ATEND,
  ATENDIMENTO_AUD: AUD_ATEND,
};

let privada!: CryptoKey;
const fetchOriginal = globalThis.fetch;

before(async () => {
  const par = await generateKeyPair("RS256", { extractable: true });
  privada = par.privateKey;
  const jwk = await exportJWK(par.publicKey);
  jwk.kid = "kid-teste";
  jwk.alg = "RS256";
  jwk.use = "sig";
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === `${TIME}/cdn-cgi/access/certs`) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`fetch inesperado no teste de acesso: ${url}`);
  };
});

after(() => {
  globalThis.fetch = fetchOriginal;
});

async function jwt(aud: string, payload: Record<string, unknown>, extra?: { exp?: string | number }) {
  const token = new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid: "kid-teste" }).setIssuer(TIME).setAudience(aud).setIssuedAt();
  token.setExpirationTime(extra?.exp ?? "2h");
  return token.sign(privada);
}

function pedido(token: string) {
  return new Request("https://crm.test/api/atendimento/conversas", { headers: { "Cf-Access-Jwt-Assertion": token } });
}

async function porta(rota: string, token: string, ambiente: Record<string, unknown> = env): Promise<DecisaoServico> {
  return autorizarRotaServico(pedido(token), ambiente, rota);
}

describe("portão do Atendimento", { concurrency: 1 }, () => {
  it("só trata /api/atendimento/*, /api/prospeccao/* e /api/integracoes/central/* como rota de serviço", () => {
    assert.equal(rotaDeServico("/api/atendimento/conversas"), true);
    assert.equal(rotaDeServico("/api/prospeccao/importar"), true);
    assert.equal(rotaDeServico("/api/integracoes/central/leads"), true);
    assert.equal(rotaDeServico("/api/atendimento"), false);
    assert.equal(rotaDeServico("/api/whatsapp/conversas"), false);
    assert.equal(rotaDeServico("/api/leads"), false);
    assert.equal(audExtraDaRota("/api/atendimento/conversas", env), AUD_ATEND);
    assert.equal(audExtraDaRota("/api/prospeccao/importar", env), AUD_PROSP);
    assert.equal(audExtraDaRota("/api/whatsapp/conversas", env), "");
    assert.equal(audExtraDaRota("/api/integracoes/central/leads", env), "");
  });

  it("libera o token do Atendimento só na rota dele", async () => {
    const token = await jwt(AUD_ATEND, { common_name: ID_ATEND });
    assert.equal((await porta("/api/atendimento/conversas", token)).tipo, "liberar");
    assert.equal((await porta("/api/atendimento/conversas/5548999000001/rascunho", token)).tipo, "liberar");
    const prospeccao = await porta("/api/prospeccao/importar", token);
    assert.equal(prospeccao.tipo, "negar");
    if (prospeccao.tipo === "negar") assert.equal(prospeccao.status, 403);
    const central = await porta("/api/integracoes/central/leads", token);
    assert.equal(central.tipo, "negar");
    const whatsapp = await verificarAccess(pedido(token), env);
    assert.equal(whatsapp.ok, false);
    if (!whatsapp.ok) assert.equal(whatsapp.motivo, "Token de outra aplicação.");
  });

  it("recusa pessoa, Prospecção e Central na rota do Atendimento", async () => {
    const pessoa = await jwt(AUD_CRM, { email: "marco@nuvox.test", common_name: ID_ATEND });
    const negada = await porta("/api/atendimento/conversas", pessoa);
    assert.equal(negada.tipo, "negar");
    if (negada.tipo === "negar") assert.match(negada.motivo, /Somente o token do Atendimento/);

    const prospeccao = await jwt(AUD_PROSP, { common_name: ID_PROSP });
    assert.equal((await porta("/api/atendimento/conversas", prospeccao)).tipo, "negar");
    assert.equal((await porta("/api/prospeccao/importar", prospeccao)).tipo, "liberar");

    const central = await jwt(AUD_CRM, { common_name: ID_CENTRAL });
    assert.equal((await porta("/api/atendimento/conversas", central)).tipo, "negar");
    assert.equal((await porta("/api/integracoes/central/resumo", central)).tipo, "liberar");
  });

  it("recusa o token do Atendimento no CRM mesmo que o AUD principal o aceite", async () => {
    const token = await jwt(AUD_CRM, { common_name: ID_ATEND });
    const acesso = await verificarAccess(pedido(token), env);
    assert.equal(acesso.ok, true);
    if (acesso.ok) {
      assert.equal(acesso.email, null);
      assert.equal(acesso.servico, ID_ATEND);
      const pessoa = pessoaPodeUsarCrm(acesso);
      assert.equal(pessoa.ok, false);
      if (!pessoa.ok) assert.match(pessoa.motivo, /não pode usar o CRM/);
    }
    const humano = await verificarAccess(pedido(await jwt(AUD_CRM, { email: "Marco@Nuvox.test" })), env);
    assert.equal(humano.ok, true);
    if (humano.ok) assert.equal(pessoaPodeUsarCrm(humano).ok, true);
  });

  it("não confunde os bots quando os AUDs são iguais: vale o Client ID", async () => {
    const iguais = { ...env, PROSPECCAO_AUD: AUD_ATEND };
    const token = await jwt(AUD_ATEND, { common_name: ID_ATEND });
    const negada = await porta("/api/prospeccao/importar", token, iguais);
    assert.equal(negada.tipo, "negar");
    if (negada.tipo === "negar") assert.match(negada.motivo, /Somente o token da Prospecção/);
  });

  it("recusa com 503 se o token do Atendimento for o mesmo da Central ou da Prospecção", async () => {
    const token = await jwt(AUD_ATEND, { common_name: ID_CENTRAL });
    const comCentral = await porta("/api/atendimento/conversas", token, { ...env, ATENDIMENTO_TOKEN_ID: ID_CENTRAL });
    assert.equal(comCentral.tipo, "negar");
    if (comCentral.tipo === "negar") assert.equal(comCentral.status, 503);
    const comProspeccao = await porta("/api/atendimento/conversas", await jwt(AUD_ATEND, { common_name: ID_PROSP }), {
      ...env,
      ATENDIMENTO_TOKEN_ID: ID_PROSP,
    });
    assert.equal(comProspeccao.tipo, "negar");
    if (comProspeccao.tipo === "negar") assert.equal(comProspeccao.status, 503);
  });

  it("recusa pedido sem token, token vencido e e-mail de fora da lista", async () => {
    const sem = await autorizarRotaServico(new Request("https://crm.test/api/atendimento/conversas"), env, "/api/atendimento/conversas");
    assert.equal(sem.tipo, "negar");
    if (sem.tipo === "negar") assert.equal(sem.status, 401);

    const vencido = await porta("/api/atendimento/conversas", await jwt(AUD_ATEND, { common_name: ID_ATEND }, { exp: Math.floor(Date.now() / 1000) - 10 }));
    assert.equal(vencido.tipo, "negar");
    if (vencido.tipo === "negar") assert.equal(vencido.status, 401);

    const fora = await verificarAccess(pedido(await jwt(AUD_CRM, { email: "outra@nuvox.test" })), env);
    assert.equal(fora.ok, false);
    if (!fora.ok) assert.equal(fora.status, 403);
  });
});
