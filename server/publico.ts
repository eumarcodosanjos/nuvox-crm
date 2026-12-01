/**
 * "Público" do Dashboard: quem são os leads (estado, cidade, tipo, temperatura, contato).
 * Lead sem UF usa o estado do DDD do telefone.
 */
import type { PublicoResposta } from "../src/lib/tipos.js";
import { consultar } from "./db.js";

/** DDD → UF (Anatel). */
export const UF_POR_DDD: Record<string, string> = {
  ...Object.fromEntries(["11", "12", "13", "14", "15", "16", "17", "18", "19"].map((d) => [d, "SP"])),
  ...Object.fromEntries(["21", "22", "24"].map((d) => [d, "RJ"])),
  ...Object.fromEntries(["27", "28"].map((d) => [d, "ES"])),
  ...Object.fromEntries(["31", "32", "33", "34", "35", "37", "38"].map((d) => [d, "MG"])),
  ...Object.fromEntries(["41", "42", "43", "44", "45", "46"].map((d) => [d, "PR"])),
  ...Object.fromEntries(["47", "48", "49"].map((d) => [d, "SC"])),
  ...Object.fromEntries(["51", "53", "54", "55"].map((d) => [d, "RS"])),
  "61": "DF",
  ...Object.fromEntries(["62", "64"].map((d) => [d, "GO"])),
  "63": "TO",
  ...Object.fromEntries(["65", "66"].map((d) => [d, "MT"])),
  "67": "MS",
  "68": "AC",
  "69": "RO",
  ...Object.fromEntries(["71", "73", "74", "75", "77"].map((d) => [d, "BA"])),
  "79": "SE",
  ...Object.fromEntries(["81", "87"].map((d) => [d, "PE"])),
  "82": "AL",
  "83": "PB",
  "84": "RN",
  ...Object.fromEntries(["85", "88"].map((d) => [d, "CE"])),
  ...Object.fromEntries(["86", "89"].map((d) => [d, "PI"])),
  ...Object.fromEntries(["91", "93", "94"].map((d) => [d, "PA"])),
  ...Object.fromEntries(["92", "97"].map((d) => [d, "AM"])),
  "95": "RR",
  "96": "AP",
  ...Object.fromEntries(["98", "99"].map((d) => [d, "MA"])),
};

export function ufDoTelefone(telefone: string | null): string | null {
  let d = (telefone ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 10 ? (UF_POR_DDD[d.slice(0, 2)] ?? null) : null;
}

const contar = <T,>(itens: T[], chave: (i: T) => string | null) => {
  const m = new Map<string, number>();
  for (const i of itens) {
    const k = chave(i);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/** Nome da cidade como chave (sem acento/caixa), mantendo a grafia mais comum para exibir. */
const chaveCidade = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export async function publico(produto: number | null): Promise<PublicoResposta> {
  const leads = await consultar<{
    id: number;
    uf: string | null;
    municipio: string | null;
    tipo: string;
    origem: string;
    temperatura: string | null;
    telefone: string | null;
    email: string | null;
    conversou: number;
    cliente: number;
  }>(
    `SELECT l.id, l.uf, l.municipio, l.tipo, CASE WHEN l.ref_externa LIKE 'central:%' THEN 'central' ELSE l.origem END AS origem, l.temperatura, l.telefone, l.email,
            EXISTS (SELECT 1 FROM mensagens_whatsapp m WHERE m.lead_id = l.id AND m.direcao = 'entrada') AS conversou,
            EXISTS (SELECT 1 FROM negocios n WHERE n.lead_id = l.id AND n.etapa = 'fechado' AND (? IS NULL OR n.produto_id = ?)) AS cliente
       FROM leads l
      WHERE ? IS NULL OR EXISTS (SELECT 1 FROM negocios n WHERE n.lead_id = l.id AND n.produto_id = ?)`,
    [produto, produto, produto, produto],
  );
  const porProduto = await consultar<{ produto: string; cor: string; n: number }>(
    `SELECT pr.nome AS produto, pr.cor, count(DISTINCT n.lead_id) AS n
       FROM produtos pr LEFT JOIN negocios n ON n.produto_id = pr.id
      GROUP BY pr.id ORDER BY n DESC`,
  );

  const comUf = leads.map((l) => ({ ...l, ufFinal: l.uf?.trim().toUpperCase() || ufDoTelefone(l.telefone) }));

  const cidades = new Map<string, { cidade: string; uf: string | null; n: number }>();
  for (const l of comUf) {
    if (!l.municipio?.trim()) continue;
    const k = `${chaveCidade(l.municipio)}|${l.ufFinal ?? ""}`;
    const atual = cidades.get(k);
    if (atual) atual.n++;
    else cidades.set(k, { cidade: l.municipio.trim(), uf: l.ufFinal, n: 1 });
  }

  const temTel = (l: (typeof leads)[number]) => !!l.telefone?.replace(/\D/g, "");
  const temEmail = (l: (typeof leads)[number]) => !!l.email?.includes("@");

  return {
    total: leads.length,
    clientes: leads.filter((l) => l.cliente).length,
    conversaram: leads.filter((l) => l.conversou).length,
    contato: {
      ambos: leads.filter((l) => temTel(l) && temEmail(l)).length,
      soTelefone: leads.filter((l) => temTel(l) && !temEmail(l)).length,
      soEmail: leads.filter((l) => !temTel(l) && temEmail(l)).length,
      nenhum: leads.filter((l) => !temTel(l) && !temEmail(l)).length,
    },
    semEstado: comUf.filter((l) => !l.ufFinal).length,
    estadoPeloDdd: comUf.filter((l) => !l.uf?.trim() && l.ufFinal).length,
    porUf: contar(comUf, (l) => l.ufFinal).map(([uf, n]) => ({ uf, n })),
    porCidade: [...cidades.values()].sort((a, b) => b.n - a.n),
    porTipo: contar(leads, (l) => l.tipo).map(([tipo, n]) => ({ tipo, n })),
    porOrigem: contar(leads, (l) => l.origem).map(([origem, n]) => ({ origem, n })),
    porTemperatura: contar(leads, (l) => l.temperatura ?? "sem").map(([temperatura, n]) => ({ temperatura, n })),
    porProduto: porProduto.map((p) => ({ produto: p.produto, cor: p.cor, n: p.n })),
  };
}
