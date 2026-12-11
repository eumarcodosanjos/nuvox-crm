import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linkWhatsappPessoal, oiPessoal } from "../src/lib/telefone";

describe("WhatsApp pessoal", () => {
  it("monta o link do wa.me com e sem texto", () => {
    assert.equal(linkWhatsappPessoal("(48) 90000-0001"), "https://wa.me/5548900000001");
    assert.equal(
      linkWhatsappPessoal("(48) 90000-0001", "Bom dia, Carla. Como estão as coisas?"),
      "https://wa.me/5548900000001?text=Bom%20dia%2C%20Carla.%20Como%20est%C3%A3o%20as%20coisas%3F",
    );
    assert.equal(linkWhatsappPessoal("123"), null);
  });

  it("cumprimenta pelo primeiro nome no horário de São Paulo", () => {
    const manha = new Date("2026-12-11T12:00:00.000Z");
    assert.equal(oiPessoal("Carla Menezes", manha), "Bom dia, Carla. Como estão as coisas?");
    assert.equal(oiPessoal("[TESTE] Carla Menezes", manha), "Bom dia, Carla. Como estão as coisas?");
    const noite = new Date("2026-12-11T23:30:00.000Z");
    assert.equal(oiPessoal("Rafael Duarte", noite), "Boa noite, Rafael. Como estão as coisas?");
  });
});
