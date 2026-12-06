/** CSV com vírgula ou ponto-e-vírgula e aspas. A primeira linha é o cabeçalho. */
export function csvParaLinhas(texto: string): Record<string, string>[] {
  const limpo = texto.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!limpo) return [];
  const primeira = limpo.split("\n")[0] ?? "";
  const delim = (primeira.split(";").length > primeira.split(",").length) ? ";" : ",";
  const tabela = parseCsv(limpo, delim);
  if (tabela.length < 2) return [];
  const cabecalho = tabela[0]!.map((c) => c.trim());
  return tabela.slice(1).filter((linha) => linha.some((c) => c.trim())).map((linha) => {
    const item: Record<string, string> = {};
    cabecalho.forEach((coluna, i) => {
      if (coluna) item[coluna] = (linha[i] ?? "").trim();
    });
    return item;
  });
}

function parseCsv(texto: string, delim: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let celula = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!;
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          celula += '"';
          i++;
        } else aspas = false;
      } else celula += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === delim) {
      linha.push(celula);
      celula = "";
    } else if (ch === "\n") {
      linha.push(celula);
      linhas.push(linha);
      linha = [];
      celula = "";
    } else celula += ch;
  }
  linha.push(celula);
  if (linha.some((c) => c.length)) linhas.push(linha);
  return linhas;
}
