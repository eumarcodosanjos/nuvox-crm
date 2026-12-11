import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { entraNoPublico } from "../src/lib/publicoCampanha";
import type { LeadLista } from "../src/lib/tipos";

function lead(parcial: Partial<LeadLista> & Pick<LeadLista, "id" | "nome">): LeadLista {
  return {
    organizacao: null,
    tipo: "federacao",
    origem: "outro",
    telefone: null,
    email: null,
    municipio: null,
    uf: null,
    criadoEm: "2026-01-01T00:00:00.000Z",
    modalidade: null,
    conversaWhatsapp: null,
    negocio: null,
    ...parcial,
  };
}

const vazio = { produtos: [], etapas: [], ufs: [], modalidades: [], busca: "" };

describe("público da campanha", () => {
  const karate = lead({
    id: 1,
    nome: "Rafael",
    organizacao: "Federação Paranaense de Karatê",
    uf: "PR",
    modalidade: "karate",
    negocio: { id: 10, etapa: "contato", valor: 1, produtoId: 1, produto: "Nuvox Federações", produtoCor: "#3AA0FF" },
    negocios: [
      { id: 10, etapa: "contato", valor: 1, produtoId: 1, produto: "Nuvox Federações", produtoCor: "#3AA0FF" },
      { id: 11, etapa: "novo", valor: 1, produtoId: 3, produto: "Nuvox Academia", produtoCor: "#20D6A4" },
    ],
  });
  const judo = lead({
    id: 2,
    nome: "Carla",
    uf: "SC",
    modalidade: "judo",
    negocio: { id: 20, etapa: "novo", valor: 1, produtoId: 1, produto: "Nuvox Federações", produtoCor: "#3AA0FF" },
  });
  const sem = lead({ id: 3, nome: "Bruno", uf: "SC" });

  it("junta modalidade, etapa, UF e produto", () => {
    const filtro = { ...vazio, modalidades: ["karate", "judo"], etapas: ["contato"], ufs: ["PR", "RJ"], produtos: [1] };
    assert.equal(entraNoPublico(karate, filtro)?.negocio?.id, 10);
    assert.equal(entraNoPublico(judo, filtro), null);
    assert.equal(entraNoPublico(sem, filtro), null);
  });

  it("aceita duas etapas do mesmo produto", () => {
    const filtro = { ...vazio, produtos: [1], etapas: ["contato", "novo"] };
    assert.equal(entraNoPublico(karate, filtro)?.negocio?.etapa, "contato");
    assert.equal(entraNoPublico(judo, filtro)?.negocio?.etapa, "novo");
  });

  it("sem negócio não puxa quem já tem produto marcado", () => {
    assert.equal(entraNoPublico(karate, { ...vazio, produtos: [1], etapas: ["sem"] }), null);
    assert.ok(entraNoPublico(sem, { ...vazio, etapas: ["sem"] }));
  });
});