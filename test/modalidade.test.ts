import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  correspondeModalidade,
  modalidadeDoLead,
  opcoesModalidade,
  SEM_MODALIDADE,
} from "../src/lib/modalidade";

describe("modalidadeDoLead", () => {
  it("une grafias da mesma modalidade", () => {
    const casos: [string, string][] = [
      ["Federação Paranaense de Karatê", "karate"],
      ["Associação Maranhense de Karate", "karate"],
      ["KARATÊ", "karate"],
      ["Federação Catarinense de Judô", "judo"],
      ["Federação de Judo", "judo"],
      ["Confederação Brasileira de Jiu-Jitsu (CBJJ)", "jiu-jitsu"],
      ["Copa Sul de Jiu Jitsu", "jiu-jitsu"],
      ["Academia Rocha BJJ", "jiu-jitsu"],
      ["Jiujitsu", "jiu-jitsu"],
      ["Jiu-Jutsu", "jiu-jitsu"],
      ["Federação Gaúcha de Taekwondo", "taekwondo"],
      ["Federação Amazonense de Tae Kwon Do (FATI)", "taekwondo"],
      ["Tae-Kwon-Do", "taekwondo"],
      ["Tae–Kwon–Do", "taekwondo"],
      ["Federação Paulista de Kung Fu Wushu (FPKF)", "kung-fu"],
      ["Federação Cearense de Kungfu Wushu", "kung-fu"],
      ["Confederação Brasileira de Kung Fu", "kung-fu"],
      ["Liga Mineira de Kickboxing", "kickboxing"],
      ["Kick boxing", "kickboxing"],
      ["CT Martins Muay Thai", "muay-thai"],
      ["Federação Capixaba de Muay Thai - Boxe Tailandês (FCAPMT-BT)", "muay-thai"],
      ["Federação de Esgrima do Estado do Rio de Janeiro", "esgrima"],
      ["Federação de Capoeira do Estado da Bahia", "capoeira"],
      ["Confederação Brasileira de Boxe (CBBoxe)", "boxe"],
      ["Federação Bahiana de Full Contact", "full-contact"],
      ["Confederação Brasileira de Wrestling / Luta Olímpica (CBW)", "luta-olimpica"],
      ["Federação Cearense de Luta Greco-Romana & Wrestling", "luta-olimpica"],
      ["Shotokan Ryu Sem Fronteira", "karate"],
      ["Federação de Esporte Escolar", "esporte-escolar"],
      ["Federação de Surf", "surf"],
    ];
    for (const [organizacao, id] of casos) {
      assert.equal(modalidadeDoLead({ nome: "Contato", organizacao }), id, organizacao);
    }
  });

  it("não confunde o bairro Capoeiras com capoeira", () => {
    assert.equal(
      modalidadeDoLead({
        nome: "Aurélio Rocha",
        organizacao: "Federação de Esporte Escolar",
        observacoes: "Endereço: Rua Comandante José Ricardo Nunes, 79, Capoeiras, Florianópolis/SC",
      }),
      "esporte-escolar",
    );
    assert.equal(
      modalidadeDoLead({ nome: "Alguém", organizacao: "Rua das Capoeiras", observacoes: "Capoeiras, Florianópolis" }),
      null,
    );
  });

  it("lê a modalidade das observações só quando o nome não diz", () => {
    assert.equal(
      modalidadeDoLead({
        nome: "Budo-Kan",
        organizacao: "",
        observacoes: "clube filiado a federacao de karate do estado do maranhao",
      }),
      "karate",
    );
    assert.equal(
      modalidadeDoLead({
        nome: "Carla",
        organizacao: "Federação Catarinense de Judô",
        observacoes: "também comentou o campeonato de karate",
      }),
      "judo",
    );
  });

  it("deixa genérico e vazio sem modalidade", () => {
    assert.equal(
      modalidadeDoLead({ nome: "Helenilson", organizacao: "Federação Baiana das Artes Marciais e Esportes de Combate (FEBAM)" }),
      null,
    );
    assert.equal(modalidadeDoLead({ nome: "Diuly", organizacao: null, observacoes: null }), null);
  });
});

describe("filtro", () => {
  it("combina com os outros filtros e conta quem sobrou", () => {
    const opcoes = opcoesModalidade(["karate", "judo", "karate", null, "esgrima"]);
    assert.deepEqual(
      opcoes.map((o) => o.valor),
      ["esgrima", "judo", "karate", SEM_MODALIDADE],
    );
    assert.equal(opcoes.find((o) => o.valor === "karate")?.quantidade, 2);
    assert.equal(opcoes.find((o) => o.valor === SEM_MODALIDADE)?.quantidade, 1);
    assert.equal(correspondeModalidade("karate", ""), true);
    assert.equal(correspondeModalidade("karate", "karate"), true);
    assert.equal(correspondeModalidade("judo", "karate"), false);
    assert.equal(correspondeModalidade(null, SEM_MODALIDADE), true);
    assert.equal(correspondeModalidade("karate", SEM_MODALIDADE), false);
    assert.equal(correspondeModalidade("karate", ["karate", "judo"]), true);
    assert.equal(correspondeModalidade("judo", ["karate", "judo"]), true);
    assert.equal(correspondeModalidade("esgrima", ["karate", "judo"]), false);
    assert.equal(correspondeModalidade(null, ["karate", SEM_MODALIDADE]), true);
  });

  it("mantém a modalidade escolhida mesmo quando o outro filtro zera a lista", () => {
    const opcoes = opcoesModalidade(["judo"], "karate");
    assert.equal(opcoes.some((o) => o.valor === "karate" && o.quantidade === 0), true);
  });
});
