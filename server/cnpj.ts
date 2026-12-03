/**
 * Consulta de CNPJ na base aberta da Receita Federal, para o contrato preencher sozinho
 * razão social, tipo, endereço e sócios. Fonte principal: BrasilAPI; se ela falhar, a CNPJá pública.
 * Os nomes dos campos são lidos de forma tolerante (a resposta não é nossa e pode mudar).
 */
import { ErroFluxo } from "./fluxo.js";
import { apenasDigitos, cnpjValido, formatarCnpj, type DadosCnpj } from "../src/lib/contratos/cnpj.js";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** Primeiro campo preenchido entre os nomes possíveis. */
const prim = (o: Obj, ...chaves: string[]) => {
  for (const k of chaves) {
    const t = txt(o[k]);
    if (t) return t;
  }
  return "";
};

const PEQUENAS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "na", "no"]);
/** "RUA SANTO ANTONIO" → "Rua Santo Antonio" (palavras ligadas em minúscula). */
function maiusculas(t: string): string {
  return t
    .toLowerCase()
    .split(/(\s+|-)/)
    .map((p, i) => (i > 0 && PEQUENAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join("");
}

function montarEndereco(p: { tipoLogradouro: string; logradouro: string; numero: string; complemento: string; bairro: string; municipio: string; uf: string; cep: string }): string {
  const nome = p.logradouro.toLowerCase().startsWith(p.tipoLogradouro.toLowerCase()) ? p.logradouro : `${p.tipoLogradouro} ${p.logradouro}`.trim();
  const numero = !p.numero ? "" : /^s\/?n/i.test(p.numero) ? "s/nº" : `nº ${p.numero}`;
  const cep = apenasDigitos(p.cep);
  return [
    nome && maiusculas(nome),
    numero,
    p.complemento && maiusculas(p.complemento),
    p.bairro && maiusculas(p.bairro),
    [p.municipio && maiusculas(p.municipio), p.uf.toUpperCase()].filter(Boolean).join("/"),
    cep.length === 8 ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

const tipoDe = (natureza: string) => natureza.replace(/[()]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

function sociosDe(lista: unknown, nome: string[], cargo: (o: Obj) => string): { nome: string; cargo: string }[] {
  if (!Array.isArray(lista)) return [];
  const vistos = new Set<string>();
  const saida: { nome: string; cargo: string }[] = [];
  for (const x of lista.slice(0, 20)) {
    const o = obj(x);
    const n = prim(o, ...nome);
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    saida.push({ nome: maiusculas(n), cargo: maiusculas(cargo(o)) });
  }
  return saida;
}

/** BrasilAPI (https://brasilapi.com.br/api/cnpj/v1/{cnpj}). */
export function lerBrasilApi(bruto: unknown, digitos: string): DadosCnpj | null {
  const r = obj(bruto);
  const razao = prim(r, "razao_social", "razaoSocial");
  if (!razao) return null;
  const municipio = prim(r, "municipio", "cidade");
  const uf = prim(r, "uf", "estado");
  return {
    cnpj: formatarCnpj(digitos),
    razaoSocial: razao,
    fantasia: prim(r, "nome_fantasia", "nomeFantasia") || null,
    situacao: prim(r, "descricao_situacao_cadastral", "situacao_cadastral_descricao") || null,
    tipo: tipoDe(prim(r, "natureza_juridica", "descricao_natureza_juridica")) || null,
    endereco: montarEndereco({
      tipoLogradouro: prim(r, "descricao_tipo_de_logradouro", "tipo_logradouro"),
      logradouro: prim(r, "logradouro"),
      numero: prim(r, "numero"),
      complemento: prim(r, "complemento"),
      bairro: prim(r, "bairro"),
      municipio,
      uf,
      cep: prim(r, "cep"),
    }),
    municipio: municipio ? maiusculas(municipio) : null,
    uf: uf ? uf.toUpperCase() : null,
    socios: sociosDe(r.qsa, ["nome_socio", "nome"], (o) => prim(o, "qualificacao_socio", "qualificacao")),
    fonte: "BrasilAPI",
  };
}

/** CNPJá pública (https://publica.cnpj.ws/cnpj/{cnpj}). */
export function lerCnpjWs(bruto: unknown, digitos: string): DadosCnpj | null {
  const r = obj(bruto);
  const razao = prim(r, "razao_social");
  if (!razao) return null;
  const e = obj(r.estabelecimento);
  const municipio = prim(obj(e.cidade), "nome");
  const uf = prim(obj(e.estado), "sigla");
  return {
    cnpj: formatarCnpj(digitos),
    razaoSocial: razao,
    fantasia: prim(e, "nome_fantasia") || null,
    situacao: prim(e, "situacao_cadastral").toUpperCase() || null,
    tipo: tipoDe(prim(obj(r.natureza_juridica), "descricao")) || null,
    endereco: montarEndereco({
      tipoLogradouro: prim(e, "tipo_logradouro"),
      logradouro: prim(e, "logradouro"),
      numero: prim(e, "numero"),
      complemento: prim(e, "complemento"),
      bairro: prim(e, "bairro"),
      municipio,
      uf,
      cep: prim(e, "cep"),
    }),
    municipio: municipio ? maiusculas(municipio) : null,
    uf: uf ? uf.toUpperCase() : null,
    socios: sociosDe(r.socios, ["nome"], (o) => prim(obj(o.qualificacao_socio), "descricao")),
    fonte: "CNPJá",
  };
}

async function buscar(url: string): Promise<{ status: number; corpo: unknown }> {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Nuvox-CRM" }, signal: AbortSignal.timeout(8000) });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

export async function consultarCnpj(entrada: string): Promise<DadosCnpj> {
  const digitos = apenasDigitos(entrada);
  if (!cnpjValido(digitos)) throw new ErroFluxo("CNPJ inválido: confira os números.", 422);

  // 1) BrasilAPI. "Não encontrado" é resposta final; falha ou formato estranho tenta a segunda fonte.
  try {
    const a = await buscar(`https://brasilapi.com.br/api/cnpj/v1/${digitos}`);
    if (a.status === 404) throw new ErroFluxo("Esse CNPJ não aparece na base da Receita.", 404);
    if (a.status === 200) {
      const dados = lerBrasilApi(a.corpo, digitos);
      if (dados) return dados;
      console.error("[cnpj] BrasilAPI respondeu em formato inesperado; campos:", Object.keys(obj(a.corpo)).slice(0, 30));
    }
  } catch (e) {
    if (e instanceof ErroFluxo) throw e;
  }

  // 2) CNPJá pública.
  try {
    const b = await buscar(`https://publica.cnpj.ws/cnpj/${digitos}`);
    if (b.status === 404) throw new ErroFluxo("Esse CNPJ não aparece na base da Receita.", 404);
    if (b.status === 200) {
      const dados = lerCnpjWs(b.corpo, digitos);
      if (dados) return dados;
      console.error("[cnpj] CNPJá respondeu em formato inesperado; campos:", Object.keys(obj(b.corpo)).slice(0, 30));
    }
  } catch (e) {
    if (e instanceof ErroFluxo) throw e;
  }
  throw new ErroFluxo("A consulta de CNPJ não respondeu agora. Preencha à mão ou tente de novo em instantes.", 502);
}
