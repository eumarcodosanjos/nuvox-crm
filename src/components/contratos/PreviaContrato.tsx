import { TriangleAlert } from "lucide-react";
import { Icone } from "@/components/marca/Icone";
import type { Bloco, DocumentoContrato } from "@/lib/contratos/modelos";

function Bloco({ b }: { b: Bloco }) {
  if (b.tipo === "p") {
    const m = /^(\d+\.\d+\.)\s([^.]{3,45}\.)\s([\s\S]*)$/.exec(b.texto);
    return (
      <p className="mb-2.5 text-justify">
        {m ? (
          <>
            <strong>
              {m[1]} {m[2]}
            </strong>{" "}
            {m[3]}
          </>
        ) : (
          b.texto
        )}
      </p>
    );
  }
  if (b.tipo === "lista") {
    return (
      <ul className="mb-2.5 list-disc pl-6">
        {b.itens.map((i, k) => (
          <li key={k}>{i}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="mb-3 overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            {b.cabecalho.map((c) => (
              <th key={c} className="border border-[#BDBDB8] bg-[#EDEDEA] px-2 py-1 text-left font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.linhas.map((l, i) => (
            <tr key={i}>
              {l.map((c, j) => (
                <td key={j} className="num border border-[#BDBDB8] px-2 py-1 whitespace-nowrap">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Prévia do contrato na tela (papel branco). O PDF usa o mesmo conteúdo. */
export function PreviaContrato({ doc }: { doc: DocumentoContrato }) {
  return (
    <div className="flex flex-col gap-3">
      {doc.avisos.map((a) => (
        <p key={a} className="flex items-start gap-2 border-l-2 border-alerta px-3 text-xs text-tatame">
          <Icone icone={TriangleAlert} className="mt-0.5 size-4 shrink-0 text-alerta" />
          {a}
        </p>
      ))}
      <article className="mx-auto w-full max-w-[720px] bg-white px-5 py-7 text-[13px] leading-relaxed text-[#1A1A1A] sm:px-12 sm:py-10">
        <h2 className="text-center text-[15px] font-bold">{doc.titulo}</h2>
        <p className="mb-4 text-center text-xs italic">{doc.subtitulo}</p>
        <p className="mb-3 text-justify">{doc.abertura}</p>
        <p className="mb-2 font-bold">PARTES</p>
        {doc.partes.map((p) => (
          <p key={p.rotulo} className="mb-2.5 text-justify">
            <strong>{p.rotulo}:</strong> {p.texto}
          </p>
        ))}
        {doc.clausulas.map((c) => (
          <section key={c.titulo}>
            <h3 className="mb-1.5 mt-4 text-[13px] font-bold">{c.titulo}</h3>
            {c.blocos.map((b, i) => (
              <Bloco key={i} b={b} />
            ))}
          </section>
        ))}
        <p className="mt-5 text-justify">{doc.fecho}</p>
        <p className="mb-8">{doc.dataLocal}</p>
        <div className="grid gap-8 sm:grid-cols-2">
          {doc.assinaturas.map((a) => (
            <div key={a.papel} className="text-xs">
              <div className="mb-1 border-t border-[#1A1A1A] pt-1 font-semibold">{a.nome}</div>
              <div>{a.doc}</div>
              <div>{a.papel}</div>
            </div>
          ))}
        </div>
        {doc.testemunhas && (
          <>
            <p className="mb-6 mt-6 font-bold">TESTEMUNHAS</p>
            <div className="grid gap-8 text-xs sm:grid-cols-2">
              {[1, 2].map((n) => (
                <div key={n}>
                  <div className="border-t border-[#1A1A1A] pt-1">{n}. Nome:</div>
                  <div className="mt-1">CPF:</div>
                </div>
              ))}
            </div>
          </>
        )}
      </article>
    </div>
  );
}
