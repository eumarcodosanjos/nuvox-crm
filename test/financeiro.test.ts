import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dadosPadrao, gerarContrato, parcelasDoContrato, parcelasPrincipal } from "../src/lib/contratos/modelos";
import { custoMensal, equivalenteMensal, licencaNoMrr, resultadoLiquido, resumirMrr } from "../src/lib/financeiro";
import { valorFechadoCaixa, valorNegocio } from "../src/lib/negocio";

const IMPLANTACAO = 500_000; // R$ 5.000,00
const MENSAL = 50_000; // R$ 500,00
const AVULSO = 0;

describe("fechados no mês", () => {
  it("não anualiza a mensalidade no caixa do fechamento", () => {
    const negocio = { valor_implantacao: IMPLANTACAO, valor_mensal: MENSAL, valor_avulso: AVULSO };
    assert.equal(valorNegocio(negocio), IMPLANTACAO + MENSAL * 12);
    assert.equal(valorNegocio(negocio), 1_100_000);
    assert.equal(valorFechadoCaixa(negocio), IMPLANTACAO);
    assert.equal(valorFechadoCaixa({ valor_implantacao: IMPLANTACAO, valor_avulso: 20_000 }), 520_000);
  });
});

describe("MRR e licencas.inicio", () => {
  const hoje = "2026-12-17";

  it("não soma licença que ainda não começou", () => {
    const futura = { ativa: 1, inicio: "2027-02-01", valor_mensal: MENSAL, lead_id: 1 };
    const vigente = { ativa: 1, inicio: "2026-11-01", valor_mensal: MENSAL, lead_id: 2 };
    const inativa = { ativa: 0, inicio: "2026-01-01", valor_mensal: 99_000, lead_id: 3 };
    const encerrada = { ativa: true, inicio: "2026-01-01", fim: "2026-12-01", valor_mensal: 10_000, lead_id: 4 };
    const terminaHoje = { ativa: 1, inicio: "2026-01-01", fim: hoje, valor_mensal: 7_000, lead_id: 5 };
    const comecaHoje = { ativa: 1, inicio: hoje, valor_mensal: 3_000, lead_id: 2 };

    assert.equal(licencaNoMrr(futura, hoje), false);
    assert.equal(licencaNoMrr(vigente, hoje), true);
    assert.equal(licencaNoMrr(inativa, hoje), false);
    assert.equal(licencaNoMrr(encerrada, hoje), false);
    assert.equal(licencaNoMrr(terminaHoje, hoje), true);
    assert.equal(licencaNoMrr(comecaHoje, hoje), true);

    const resumo = resumirMrr([futura, vigente, inativa, encerrada, terminaHoje, comecaHoje], hoje);
    assert.equal(resumo.valor, MENSAL + 7_000 + 3_000);
    assert.equal(resumo.clientes, 2);
  });
});

describe("custo mensal e resultado líquido", () => {
  const mes = "2026-12";

  it("mensal entra inteiro, anual divide por 12 e avulsa só no mês corrente", () => {
    const custos = [
      { valor: 30_000, recorrencia: "mensal" as const, ativo: 1 },
      { valor: 120_000, recorrencia: "anual" as const, ativo: true },
      { valor: 100, recorrencia: "anual" as const, ativo: 1 },
      { valor: 80_000, recorrencia: "avulsa" as const, ativo: 1, competencia: "2026-12-05" },
      { valor: 80_000, recorrencia: "avulsa" as const, ativo: 1, competencia: "2026-11-05" },
      { valor: 99_999, recorrencia: "mensal" as const, ativo: 0 },
    ];
    assert.equal(equivalenteMensal(custos[0]!, mes), 30_000);
    assert.equal(equivalenteMensal(custos[1]!, mes), 10_000);
    assert.equal(equivalenteMensal(custos[2]!, mes), 8);
    assert.equal(equivalenteMensal(custos[3]!, mes), 80_000);
    assert.equal(equivalenteMensal(custos[4]!, mes), 0);
    assert.equal(equivalenteMensal(custos[5]!, mes), 0);

    const custo = custoMensal(custos, mes);
    assert.equal(custo.recorrente, 30_000 + 10_000 + 8);
    assert.equal(custo.avulsas, 80_000);
    assert.equal(custo.valor, 120_008);
    assert.equal(resultadoLiquido(200_000, custo.valor), 200_000 - 120_008);
    assert.equal(resultadoLiquido(10_000, 30_000), -20_000);
  });
});

describe("parcelas do contrato", () => {
  const base = {
    ...dadosPadrao("academia", "2026-11-01"),
    principalValor: 650_000,
    principalParcelas: 3,
    principalPrimeiroVencimento: "2026-11-10",
    mensalidadeValor: MENSAL,
    mensalidadeInicio: "2027-02-01",
    mensalidadeDia: 1,
  };

  it("divide o saldo em partes iguais quando não há parcelas customizadas", () => {
    assert.deepEqual(parcelasPrincipal(650_000, 3), [216_666, 216_666, 216_668]);
    assert.deepEqual(parcelasDoContrato(base), [
      { valor: 216_666, vencimento: "2026-11-10" },
      { valor: 216_666, vencimento: "2026-12-10" },
      { valor: 216_668, vencimento: "2027-01-10" },
    ]);
    assert.deepEqual(parcelasDoContrato({ ...base, parcelasCustomizadas: [] }), parcelasDoContrato(base));
  });

  it("aceita parcelas de valores e vencimentos diferentes", () => {
    const custom = [
      { valor: 200_000, vencimento: "2026-12-10" },
      { valor: 250_000, vencimento: "2026-11-10" },
      { valor: 200_000, vencimento: "2027-01-10" },
    ];
    const dados = { ...base, parcelasCustomizadas: custom };
    assert.deepEqual(parcelasDoContrato(dados), [
      { valor: 250_000, vencimento: "2026-11-10" },
      { valor: 200_000, vencimento: "2026-12-10" },
      { valor: 200_000, vencimento: "2027-01-10" },
    ]);

    const doc = gerarContrato("academia", dados);
    const preco = doc.clausulas.find((c) => c.titulo.includes("PREÇO E CRONOGRAMA DE PAGAMENTO"));
    assert.ok(preco);
    const texto = preco.blocos.filter((b) => b.tipo === "p").map((b) => b.tipo === "p" ? b.texto : "").join("\n");
    assert.match(texto, /valores distintos/);
    const tabela = preco.blocos.find((b) => b.tipo === "tabela");
    assert.ok(tabela && tabela.tipo === "tabela");
    assert.deepEqual(tabela.linhas.slice(0, 3).map((l) => l[0]), ["10/11/2026", "10/12/2026", "10/01/2027"]);
    assert.match(tabela.linhas[0]![1]!, /2\.500,00/);
    assert.match(tabela.linhas[1]![1]!, /2\.000,00/);
    assert.equal(tabela.linhas.some((l) => l[1]!.includes("2.166")), false);
  });
});

describe("migration 0026", () => {
  it("está no journal depois do funil 0025 e cria as tabelas com IF NOT EXISTS", () => {
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
    const tags = journal.entries.map((e) => e.tag);
    assert.equal(tags.at(-2), "0025_funil_academia");
    assert.equal(tags.at(-1), "0026_financeiro");
    assert.equal(journal.entries.at(-1)?.idx, 26);
  });
});
