import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Bloco } from "@/components/dashboard/Bloco";
import { Erro, SkeletonLinhas } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { useProdutoSelecionado } from "@/hooks/useProdutos";
import { api } from "@/lib/api";
import { plural, ROTULO_ORIGEM } from "@/lib/formato";
import { TIPOS } from "@/lib/opcoes";
import type { Origem, PublicoResposta } from "@/lib/tipos";
import { cn } from "@/lib/utils";

const NOME_UF: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};
const ROTULO_TEMP: Record<string, string> = { quente: "Quente", morno: "Morno", frio: "Frio", sem: "Sem avaliação" };
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "—");

type Item = { chave: string; rotulo: string; n: number; cor?: string; titulo?: string };

/**
 * Barras horizontais de um só tom (magnitude); o selecionado fica em limão.
 * O número fica sempre visível ao lado (é a "tabela" da barra) e o toque/hover mostra o percentual.
 */
function Barras({
  itens,
  total,
  selecionado,
  aoClicar,
  limite = 10,
  larguraRotulo = "w-36",
}: {
  itens: Item[];
  total: number;
  selecionado?: string | null;
  aoClicar?: (chave: string) => void;
  limite?: number;
  larguraRotulo?: string;
}) {
  const [todos, setTodos] = useState(false);
  const visiveis = todos ? itens : itens.slice(0, limite);
  const maximo = Math.max(1, ...itens.map((i) => i.n));
  if (!itens.length) return <p className="text-sm text-apoio">Sem dados.</p>;
  return (
    <>
      <ul className="flex flex-col gap-0.5">
        {visiveis.map((i) => {
          const ativo = selecionado === i.chave;
          const texto = `${i.titulo ?? i.rotulo}: ${plural(i.n, "lead", "leads")} (${pct(i.n, total)})`;
          const conteudo = (
            <>
              <span className={cn("shrink-0 truncate text-left text-sm", larguraRotulo, ativo ? "font-semibold text-limao" : "text-tatame")}>{i.rotulo}</span>
              <span className="h-3 min-w-0 flex-1 bg-borda" aria-hidden>
                <span
                  className={cn("block h-full transition-[width] duration-500", !i.cor && (ativo ? "bg-limao" : "bg-tatame"))}
                  style={{ width: `${(i.n / maximo) * 100}%`, background: i.cor }}
                />
              </span>
              <span className="num w-10 shrink-0 text-right text-sm font-semibold text-tatame">{i.n}</span>
            </>
          );
          return (
            <li key={i.chave}>
              {aoClicar ? (
                <button
                  type="button"
                  onClick={() => aoClicar(i.chave)}
                  aria-pressed={ativo}
                  aria-label={texto}
                  title={texto}
                  className="flex min-h-9 w-full items-center gap-3 hover:bg-podio/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-limao"
                >
                  {conteudo}
                </button>
              ) : (
                <div className="flex min-h-9 items-center gap-3" role="img" aria-label={texto} title={texto}>
                  {conteudo}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {itens.length > limite && (
        <button type="button" onClick={() => setTodos((v) => !v)} className="mt-2 min-h-11 text-xs font-semibold uppercase tracking-rotulo text-apoio hover:text-tatame">
          {todos ? "Mostrar menos" : `Ver todos (${itens.length})`}
        </button>
      )}
    </>
  );
}

export function PublicoDashboard() {
  const [produto] = useProdutoSelecionado();
  const [uf, setUf] = useState<string | null>(null);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["dashboard", "publico", produto],
    queryFn: () => api<PublicoResposta>(`dashboard/publico${produto ? `?produto=${produto}` : ""}`),
  });

  if (isPending) return <SkeletonLinhas linhas={4} altura="h-24" />;
  if (isError) return <Erro mensagem={error.message} aoTentar={() => refetch()} />;

  const d = data;
  const cidades = d.porCidade.filter((c) => !uf || c.uf === uf);
  const totalCidades = uf ? (d.porUf.find((u) => u.uf === uf)?.n ?? 0) : d.total;
  const rotuloTipo = (t: string) => TIPOS.find((x) => x.valor === t)?.rotulo ?? t;

  const numeros = [
    { rotulo: "Leads", valor: String(d.total) },
    { rotulo: "Clientes", valor: String(d.clientes) },
    { rotulo: "Já conversaram", valor: String(d.conversaram) },
    { rotulo: "WhatsApp + e-mail", valor: pct(d.contato.ambos, d.total) },
  ];

  return (
    <section aria-labelledby="titulo-publico" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="titulo-publico" className="font-titulo text-[18px] text-tatame sm:text-[22px]">
          Público
        </h2>
        {d.estadoPeloDdd > 0 && <p className="text-xs text-apoio">{plural(d.estadoPeloDdd, "lead teve", "leads tiveram")} o estado identificado pelo DDD.</p>}
      </div>

      <dl className="grid grid-cols-2 border-l border-t border-borda bg-superficie sm:grid-cols-4">
        {numeros.map((n) => (
          <div key={n.rotulo} className="border-b border-r border-borda px-3.5 py-3">
            <dt className="rotulo !text-[10px]">{n.rotulo}</dt>
            <dd className="num mt-1 text-2xl font-semibold text-tatame">{n.valor}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-3">
        <Bloco titulo="Leads por estado" acao={<span className="pr-2 text-xs text-apoio sm:pr-0">Toque para ver as cidades</span>}>
          <Barras
            itens={d.porUf.map((u) => ({ chave: u.uf, rotulo: u.uf, titulo: NOME_UF[u.uf] ?? u.uf, n: u.n }))}
            total={d.total}
            selecionado={uf}
            aoClicar={(c) => setUf((atual) => (atual === c ? null : c))}
            larguraRotulo="w-8"
          />
          {d.semEstado > 0 && <p className="mt-2 text-xs text-apoio">{plural(d.semEstado, "lead sem estado", "leads sem estado")}.</p>}
        </Bloco>

        <Bloco
          titulo={uf ? `Cidades · ${NOME_UF[uf] ?? uf}` : "Principais cidades"}
          acao={
            uf && (
              <button type="button" onClick={() => setUf(null)} className="flex min-h-11 items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-rotulo text-apoio hover:text-tatame">
                <Icone icone={X} className="size-3.5" />
                Todos
              </button>
            )
          }
        >
          <Barras
            itens={cidades.map((c) => ({ chave: `${c.cidade}|${c.uf}`, rotulo: uf ? c.cidade : `${c.cidade}${c.uf ? `/${c.uf}` : ""}`, n: c.n }))}
            total={totalCidades}
            larguraRotulo="w-36"
          />
        </Bloco>

        <Bloco titulo="Perfil">
          <div className="flex flex-col gap-5">
            <div>
              <p className="rotulo mb-1.5 !text-[10px]">Interesse por produto</p>
              <Barras itens={d.porProduto.map((p) => ({ chave: p.produto, rotulo: p.produto.replace(/^Nuvox\s+/, ""), n: p.n, cor: p.cor }))} total={d.total} />
            </div>
            <div>
              <p className="rotulo mb-1.5 !text-[10px]">Tipo</p>
              <Barras itens={d.porTipo.map((t) => ({ chave: t.tipo, rotulo: rotuloTipo(t.tipo), n: t.n }))} total={d.total} />
            </div>
            <div>
              <p className="rotulo mb-1.5 !text-[10px]">Temperatura</p>
              <Barras itens={d.porTemperatura.map((t) => ({ chave: t.temperatura, rotulo: ROTULO_TEMP[t.temperatura] ?? t.temperatura, n: t.n }))} total={d.total} />
            </div>
            <div>
              <p className="rotulo mb-1.5 !text-[10px]">Como falar com eles</p>
              <Barras
                itens={[
                  { chave: "ambos", rotulo: "WhatsApp + e-mail", n: d.contato.ambos },
                  { chave: "tel", rotulo: "Só telefone", n: d.contato.soTelefone },
                  { chave: "email", rotulo: "Só e-mail", n: d.contato.soEmail },
                  { chave: "nada", rotulo: "Sem contato", n: d.contato.nenhum },
                ].filter((i) => i.n > 0)}
                total={d.total}
              />
            </div>
            <div>
              <p className="rotulo mb-1.5 !text-[10px]">Origem</p>
              <Barras itens={d.porOrigem.map((o) => ({ chave: o.origem, rotulo: o.origem === "central" ? "Central Nuvox" : (ROTULO_ORIGEM[o.origem as Origem] ?? o.origem), n: o.n }))} total={d.total} />
            </div>
          </div>
        </Bloco>
      </div>
    </section>
  );
}
