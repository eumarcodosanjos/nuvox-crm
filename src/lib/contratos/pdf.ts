/** PDF do contrato, gerado no navegador (a biblioteca só é carregada quando alguém pede o PDF). */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type { Bloco, DocumentoContrato } from "./modelos";

const NEGRITO_ROTULO = /^(\d+\.\d+\.)\s([^.]{3,45}\.)\s([\s\S]*)$/;

function paragrafo(texto: string): Content {
  const m = NEGRITO_ROTULO.exec(texto);
  const base = { alignment: "justify" as const, margin: [0, 0, 0, 7] as [number, number, number, number] };
  // "1.1. Objeto. O PRESTADOR…": número e rótulo em negrito.
  return m ? { ...base, text: [{ text: `${m[1]} ${m[2]} `, bold: true }, m[3]!] } : { ...base, text: texto };
}

function bloco(b: Bloco): Content {
  if (b.tipo === "p") return paragrafo(b.texto);
  if (b.tipo === "lista") return { ul: b.itens, margin: [14, 0, 0, 7], alignment: "justify" };
  const cab: TableCell[] = b.cabecalho.map((t) => ({ text: t, bold: true, fillColor: "#EDEDEA", fontSize: 8.5 }));
  const corpo: TableCell[][] = b.linhas.map((l) => l.map((t) => ({ text: t, fontSize: 8.5 })));
  return {
    table: { headerRows: 1, widths: b.cabecalho.map((_, i) => (i === b.cabecalho.length - 1 ? "*" : "auto")), body: [cab, ...corpo] },
    layout: { hLineColor: () => "#BDBDB8", vLineColor: () => "#BDBDB8", hLineWidth: () => 0.5, vLineWidth: () => 0.5 },
    margin: [0, 2, 0, 9],
  };
}

function assinatura(a: { nome: string; doc: string; papel: string }): Content {
  return {
    stack: [
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7 }], margin: [0, 34, 0, 4] },
      { text: a.nome, bold: true, fontSize: 8.5 },
      { text: a.doc, fontSize: 8.5 },
      { text: a.papel, fontSize: 8.5 },
    ],
  };
}

export function definicaoPdf(doc: DocumentoContrato): TDocumentDefinitions {
  const content: Content[] = [
    { text: doc.titulo, style: "titulo" },
    { text: doc.subtitulo, style: "subtitulo" },
    { text: doc.abertura, alignment: "justify", margin: [0, 0, 0, 10] },
    { text: "PARTES", bold: true, margin: [0, 2, 0, 5] },
    ...doc.partes.map<Content>((p) => ({ text: [{ text: `${p.rotulo}: `, bold: true }, p.texto], alignment: "justify", margin: [0, 0, 0, 7] })),
  ];
  for (const c of doc.clausulas) {
    content.push({ text: c.titulo, bold: true, margin: [0, 9, 0, 5], headlineLevel: 1 });
    for (const b of c.blocos) content.push(bloco(b));
  }
  content.push(
    { text: doc.fecho, alignment: "justify", margin: [0, 14, 0, 4] },
    { text: doc.dataLocal, margin: [0, 0, 0, 6] },
    {
      unbreakable: true,
      stack: [
        { columns: doc.assinaturas.map(assinatura), columnGap: 24 },
        ...(doc.testemunhas
          ? ([
              { text: "TESTEMUNHAS", bold: true, margin: [0, 22, 0, 0] },
              {
                columns: [1, 2].map<Content>((n) => ({
                  stack: [
                    { canvas: [{ type: "line", x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7 }], margin: [0, 32, 0, 4] },
                    { text: `${n}. Nome:`, fontSize: 8.5 },
                    { text: "CPF:", fontSize: 8.5, margin: [0, 6, 0, 0] },
                  ],
                })),
                columnGap: 24,
              },
            ] as Content[])
          : []),
      ],
    },
  );
  return {
    pageSize: "A4",
    pageMargins: [60, 58, 60, 62],
    info: { title: doc.titulo, subject: doc.subtitulo, author: "Nuvox" },
    defaultStyle: { font: "Roboto", fontSize: 9.5, lineHeight: 1.28 },
    styles: {
      titulo: { fontSize: 12.5, bold: true, alignment: "center", margin: [0, 0, 0, 3] },
      subtitulo: { fontSize: 10, italics: true, alignment: "center", margin: [0, 0, 0, 14] },
    },
    // Título de cláusula nunca fica sozinho no fim da página.
    pageBreakBefore: (atual, consulta) => atual.headlineLevel === 1 && consulta.getFollowingNodesOnPage().length === 0,
    footer: (pagina, total) => ({
      columns: [
        { text: doc.titulo.length > 60 ? "Contrato Nuvox" : doc.titulo, fontSize: 7.5, color: "#777777" },
        { text: `Página ${pagina} de ${total}`, alignment: "right", fontSize: 7.5, color: "#777777" },
      ],
      margin: [60, 20, 60, 0],
    }),
    content,
  };
}

/** Gera e baixa o PDF. */
export async function baixarPdf(doc: DocumentoContrato, nomeArquivo: string): Promise<void> {
  const [pdfMake, vfs] = await Promise.all([import("pdfmake/build/pdfmake"), import("pdfmake/build/vfs_fonts")]);
  const lib = ((pdfMake as unknown as { default?: typeof pdfMake }).default ?? pdfMake) as typeof pdfMake;
  lib.addVirtualFileSystem(((vfs as unknown as { default?: object }).default ?? vfs) as never);
  // O pdfmake altera o que recebe (lista vira objetos internos): trabalha numa cópia, nunca no contrato da tela.
  await lib.createPdf(definicaoPdf(structuredClone(doc))).download(nomeArquivo);
}
