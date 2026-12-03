/** Números e valores por extenso em português do Brasil (para os contratos). */

const UNIDADES = [
  "zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez",
  "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove",
];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

/** 1 a 999. */
function ate999(n: number): string {
  if (n === 100) return "cem";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]!);
  if (r) {
    if (r < 20) partes.push(UNIDADES[r]!);
    else partes.push(DEZENAS[Math.floor(r / 10)]! + (r % 10 ? ` e ${UNIDADES[r % 10]}` : ""));
  }
  return partes.join(" e ");
}

/** Inteiro de 0 a 999.999.999 por extenso ("três mil e quinhentos"). */
export function inteiroExtenso(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError("Número fora do alcance.");
  if (n === 0) return "zero";
  const milhoes = Math.floor(n / 1_000_000);
  const milhares = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (milhoes) partes.push(milhoes === 1 ? "um milhão" : `${ate999(milhoes)} milhões`);
  if (milhares) partes.push(milhares === 1 ? "mil" : `${ate999(milhares)} mil`);
  if (resto) partes.push(ate999(resto));
  if (partes.length === 1) return partes[0]!;
  // "e" antes do último grupo quando ele é menor que 100 ou centena redonda: "mil e quinhentos", "dois mil e três".
  const ultimoSimples = resto ? resto < 100 || resto % 100 === 0 : milhares < 100 || milhares % 100 === 0;
  const ultimo = partes[partes.length - 1]!;
  const antes = partes.slice(0, -1).join(" ");
  return ultimoSimples ? `${antes} e ${ultimo}` : `${antes} ${ultimo}`;
}

/** Valor em centavos por extenso: 350000 → "três mil e quinhentos reais". */
export function reaisExtenso(centavos: number): string {
  const total = Math.round(centavos);
  const reais = Math.floor(total / 100);
  const cents = total % 100;
  const partes: string[] = [];
  if (reais) {
    const grandeRedondo = reais >= 1_000_000 && reais % 1_000_000 === 0;
    partes.push(`${inteiroExtenso(reais)}${grandeRedondo ? " de" : ""} ${reais === 1 ? "real" : "reais"}`);
  }
  if (cents) partes.push(`${inteiroExtenso(cents)} ${cents === 1 ? "centavo" : "centavos"}`);
  return partes.length ? partes.join(" e ") : "zero reais";
}

/** "R$ 3.500,00 (três mil e quinhentos reais)". */
export function moedaComExtenso(centavos: number): string {
  return `${moedaBR(centavos)} (${reaisExtenso(centavos)})`;
}

/** "R$ 3.500,00". */
export function moedaBR(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
}

/** "4 (quatro)". */
export function numeroComExtenso(n: number): string {
  return `${n} (${inteiroExtenso(n)})`;
}
