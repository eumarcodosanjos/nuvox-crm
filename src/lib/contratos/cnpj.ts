/** CNPJ: máscara, validação dos dígitos verificadores e o formato do que a consulta devolve. */

export const apenasDigitos = (v: string) => v.replace(/\D/g, "").slice(0, 14);

/** "40648129000125" → "40.648.129/0001-25" (formata enquanto digita). */
export function formatarCnpj(v: string): string {
  const d = apenasDigitos(v);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

/** Confere os dois dígitos verificadores (rejeita também 11.111.111/1111-11 e semelhantes). */
export function cnpjValido(v: string): boolean {
  const d = apenasDigitos(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const digito = (base: string) => {
    let soma = 0;
    let peso = base.length - 7;
    for (const n of base) {
      soma += Number(n) * peso--;
      if (peso < 2) peso = 9;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return digito(d.slice(0, 12)) === Number(d[12]) && digito(d.slice(0, 13)) === Number(d[13]);
}

/** O que a consulta ao CNPJ devolve para preencher o contrato. */
export interface DadosCnpj {
  cnpj: string;
  razaoSocial: string;
  fantasia: string | null;
  /** Ex.: "ATIVA", "BAIXADA", "INAPTA". */
  situacao: string | null;
  /** Natureza jurídica em minúsculas, ex.: "associação privada". */
  tipo: string | null;
  /** "Rua X, nº 288, Bairro, Cidade/UF, CEP 00000-000". */
  endereco: string;
  municipio: string | null;
  uf: string | null;
  /** Sócios e administradores que a Receita lista (para escolher o representante). */
  socios: { nome: string; cargo: string }[];
  /** De onde veio a resposta. */
  fonte: string;
}
