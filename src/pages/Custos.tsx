import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { CampoMoeda } from "@/components/contratos/campos";
import { api } from "@/lib/api";
import { moeda } from "@/lib/formato";
import type { CustoDespesa, CustosResposta, RecorrenciaCusto } from "@/lib/tipos";

const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame";
const botao = "min-h-11 border border-borda px-4 text-sm font-semibold disabled:opacity-50";
const ROTULO: Record<RecorrenciaCusto, string> = { mensal: "Mensal", anual: "Anual", avulsa: "Avulsa" };

const fmt = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

type Rascunho = {
  id: number | null;
  categoria: string;
  descricao: string;
  valor: number;
  recorrencia: RecorrenciaCusto;
  ativo: boolean;
  competencia: string;
};

const vazio = (): Rascunho => ({
  id: null,
  categoria: "",
  descricao: "",
  valor: 0,
  recorrencia: "mensal",
  ativo: true,
  competencia: "",
});

export default function Custos() {
  const qc = useQueryClient();
  const [form, setForm] = useState<Rascunho | null>(null);
  const lista = useQuery({ queryKey: ["custos"], queryFn: () => api<CustosResposta>("custos") });
  const atualizar = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["custos"] }),
      qc.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };
  const salvar = useMutation({
    mutationFn: (r: Rascunho) => {
      const corpo = {
        categoria: r.categoria,
        descricao: r.descricao,
        valor: r.valor,
        recorrencia: r.recorrencia,
        ativo: r.ativo,
        competencia: r.competencia || null,
      };
      return r.id
        ? api<CustoDespesa>(`custos/${r.id}`, { method: "PATCH", body: JSON.stringify(corpo) })
        : api<CustoDespesa>("custos", { method: "POST", body: JSON.stringify(corpo) });
    },
    onSuccess: async () => {
      setForm(null);
      await atualizar();
    },
  });
  const alternar = useMutation({
    mutationFn: (c: CustoDespesa) => api(`custos/${c.id}`, { method: "PATCH", body: JSON.stringify({ ativo: !c.ativo }) }),
    onSuccess: atualizar,
  });
  const excluir = useMutation({
    mutationFn: (id: number) => api(`custos/${id}`, { method: "DELETE" }),
    onSuccess: atualizar,
  });

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (form) salvar.mutate(form);
  }

  const resumo = lista.data?.resumo;

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoPagina sobretitulo={<span className="rotulo">Financeiro</span>} titulo="Custos" tituloCurto="Custos" />
      <p className="max-w-2xl text-sm text-apoio">
        Mensal entra inteiro no custo do mês. Anual entra dividido por 12. Avulsa entra só no mês da data, e some nos outros. Inativo não entra.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 bg-limao px-5 text-sm font-bold text-podio" onClick={() => { salvar.reset(); setForm(form ? null : vazio()); }}>
          {form ? "Fechar" : "+ Novo custo"}
        </button>
      </div>
      {resumo && (
        <article className="border border-borda bg-superficie p-4">
          <h2 className="rotulo">Custo mensal · {resumo.mes.split("-").reverse().join("/")}</h2>
          <p className="num mt-2 font-titulo text-2xl text-tatame">{moeda(resumo.valor)}</p>
          <p className="mt-1 text-sm text-apoio">
            {moeda(resumo.recorrente)} recorrente
            {resumo.avulsas > 0 ? ` · inclui ${moeda(resumo.avulsas)} avulsos deste mês` : " · sem avulso neste mês"}
          </p>
        </article>
      )}
      {form && (
        <form key={form.id ?? "novo"} onSubmit={enviar} className="grid gap-3 border border-borda bg-superficie p-4 sm:grid-cols-2">
          <label className="text-sm">Categoria
            <input required maxLength={80} className={campo} value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} />
          </label>
          <label className="text-sm">Recorrência
            <select className={campo} value={form.recorrencia} onChange={(e) => setForm({ ...form, recorrencia: e.target.value as RecorrenciaCusto })}>
              <option value="mensal">Mensal</option>
              <option value="anual">Anual</option>
              <option value="avulsa">Avulsa</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">Descrição
            <input maxLength={400} className={campo} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </label>
          <CampoMoeda rotulo={form.recorrencia === "anual" ? "Valor no ano" : "Valor"} centavos={form.valor} aoMudar={(valor) => setForm({ ...form, valor })} />
          <label className="text-sm">{form.recorrencia === "avulsa" ? "Data da despesa" : "Referência (opcional)"}
            <input type="date" required={form.recorrencia === "avulsa"} className={campo} value={form.competencia} onChange={(e) => setForm({ ...form, competencia: e.target.value })} />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-tatame">
            <input type="checkbox" className="size-5 accent-[#D4FF3D]" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
            Ativo no custo mensal
          </label>
          {salvar.isError && <p role="alert" className="text-sm text-alerta sm:col-span-2">{salvar.error.message}</p>}
          <div className="sm:col-span-2">
            <button className="min-h-11 bg-limao px-5 text-sm font-bold text-podio disabled:opacity-50" disabled={salvar.isPending} type="submit">
              {salvar.isPending ? "Salvando…" : form.id ? "Salvar custo" : "Adicionar custo"}
            </button>
          </div>
        </form>
      )}
      {lista.isPending && <p role="status">Carregando custos…</p>}
      {lista.isError && <p role="alert" className="text-alerta">{lista.error.message} <button className="underline" type="button" onClick={() => lista.refetch()}>Tentar novamente</button></p>}
      {alternar.isError && <p role="alert" className="text-alerta">{alternar.error.message}</p>}
      {excluir.isError && <p role="alert" className="text-alerta">{excluir.error.message}</p>}
      {lista.data && lista.data.custos.length === 0 && <p className="border border-borda bg-superficie px-4 py-6 text-sm text-apoio">Nenhum custo cadastrado.</p>}
      {lista.data && lista.data.custos.length > 0 && (
        <ul className="divide-y divide-borda border border-borda bg-superficie">
          {lista.data.custos.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-tatame">{c.categoria}{!c.ativo && <span className="ml-2 text-xs font-normal uppercase tracking-rotulo text-apoio">inativo</span>}</p>
                {c.descricao && <p className="mt-1 text-sm text-apoio">{c.descricao}</p>}
                <p className="num mt-1 text-sm text-tatame">
                  {moeda(c.valor)} · {ROTULO[c.recorrencia]}
                  {c.competencia ? ` · ${fmt(c.competencia)}` : ""}
                  {c.ativo ? ` · ${moeda(c.equivalenteMensal)} no mês` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={botao} onClick={() => { salvar.reset(); setForm({ id: c.id, categoria: c.categoria, descricao: c.descricao, valor: c.valor, recorrencia: c.recorrencia, ativo: c.ativo, competencia: c.competencia ?? "" }); }}>Editar</button>
                <button type="button" className={botao} disabled={alternar.isPending} onClick={() => alternar.mutate(c)}>{c.ativo ? "Desativar" : "Ativar"}</button>
                <button type="button" className={botao} disabled={excluir.isPending} onClick={() => { if (window.confirm("Excluir este custo?")) excluir.mutate(c.id); }}>Excluir</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
