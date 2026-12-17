import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { CampoMoeda } from "@/components/contratos/campos";
import { useLeads } from "@/hooks/useLeads";
import { api } from "@/lib/api";
import { moeda } from "@/lib/formato";
import type { ParcelaRecebimento, ParcelasResposta, StatusParcela } from "@/lib/tipos";

const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame";
const botao = "min-h-11 border border-borda px-4 text-sm font-semibold disabled:opacity-50";

function hojeCampo() {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
}

const fmt = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

type Filtro = "todas" | "pendente" | "pago" | "atrasada";

type Rascunho = {
  id: number | null;
  leadId: string;
  negocioId: string;
  valor: number;
  vencimento: string;
  status: StatusParcela;
  pagoEm: string;
  observacao: string;
};

const vazio = (): Rascunho => ({
  id: null,
  leadId: "",
  negocioId: "",
  valor: 0,
  vencimento: hojeCampo(),
  status: "pendente",
  pagoEm: hojeCampo(),
  observacao: "",
});

export default function Parcelas() {
  const qc = useQueryClient();
  const [form, setForm] = useState<Rascunho | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const lista = useQuery({ queryKey: ["parcelas"], queryFn: () => api<ParcelasResposta>("parcelas") });
  const leads = useLeads();
  const atualizar = () => qc.invalidateQueries({ queryKey: ["parcelas"] });
  const salvar = useMutation({
    mutationFn: (r: Rascunho) => {
      const corpo = {
        leadId: Number(r.leadId),
        negocioId: r.negocioId ? Number(r.negocioId) : null,
        valor: r.valor,
        vencimento: r.vencimento,
        status: r.status,
        pagoEm: r.status === "pago" ? r.pagoEm : null,
        observacao: r.observacao,
      };
      return r.id
        ? api<ParcelaRecebimento>(`parcelas/${r.id}`, { method: "PATCH", body: JSON.stringify(corpo) })
        : api<ParcelaRecebimento>("parcelas", { method: "POST", body: JSON.stringify(corpo) });
    },
    onSuccess: async () => {
      setForm(null);
      await atualizar();
    },
  });
  const mudarStatus = useMutation({
    mutationFn: (p: ParcelaRecebimento) =>
      api(`parcelas/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: p.status === "pago" ? "pendente" : "pago" }),
      }),
    onSuccess: atualizar,
  });
  const excluir = useMutation({
    mutationFn: (id: number) => api(`parcelas/${id}`, { method: "DELETE" }),
    onSuccess: atualizar,
  });

  const hoje = hojeCampo();
  const parcelas = lista.data?.parcelas ?? [];
  const visiveis = parcelas.filter((p) => {
    if (filtro === "pendente") return p.status === "pendente";
    if (filtro === "pago") return p.status === "pago";
    if (filtro === "atrasada") return p.status === "pendente" && p.vencimento < hoje;
    return true;
  });
  const lead = leads.data?.find((l) => String(l.id) === form?.leadId);
  const negocios = lead?.negocios?.length ? lead.negocios : lead?.negocio ? [lead.negocio] : [];

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (form) salvar.mutate(form);
  }

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoPagina sobretitulo={<span className="rotulo">Financeiro</span>} titulo="Parcelas" tituloCurto="Parcelas" />
      <p className="max-w-2xl text-sm text-apoio">
        Recebimentos de um cliente, com valor e vencimento próprios. Dá para misturar parcelas diferentes e, depois, a mensalidade no contrato.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 bg-limao px-5 text-sm font-bold text-podio" onClick={() => { salvar.reset(); setForm(form ? null : vazio()); }}>
          {form ? "Fechar" : "+ Nova parcela"}
        </button>
        {(["todas", "pendente", "atrasada", "pago"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filtro === f} className={filtro === f ? "min-h-11 bg-tatame px-4 text-sm font-semibold text-podio" : botao} onClick={() => setFiltro(f)}>
            {f === "todas" ? "Todas" : f === "pendente" ? "Pendentes" : f === "atrasada" ? "Atrasadas" : "Pagas"}
          </button>
        ))}
      </div>
      {lista.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="border border-borda bg-superficie p-4">
            <h2 className="rotulo">Em aberto</h2>
            <p className="num mt-2 font-titulo text-2xl text-tatame">{moeda(lista.data.totais.pendente)}</p>
          </article>
          <article className="border border-borda bg-superficie p-4">
            <h2 className="rotulo">Recebido</h2>
            <p className="num mt-2 font-titulo text-2xl text-tatame">{moeda(lista.data.totais.pago)}</p>
          </article>
        </div>
      )}
      {form && (
        <form key={form.id ?? "nova"} onSubmit={enviar} className="grid gap-3 border border-borda bg-superficie p-4 sm:grid-cols-2">
          <label className="text-sm">Cliente
            <select required className={campo} value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value, negocioId: "" })}>
              <option value="">Selecione um cliente</option>
              {leads.data?.map((l) => <option key={l.id} value={l.id}>{l.nome}{l.organizacao ? ` · ${l.organizacao}` : ""}</option>)}
            </select>
          </label>
          <label className="text-sm">Negócio
            <select className={campo} value={form.negocioId} onChange={(e) => setForm({ ...form, negocioId: e.target.value })}>
              <option value="">Sem negócio específico</option>
              {negocios.map((n) => <option key={n.id} value={n.id}>{n.produto}</option>)}
            </select>
          </label>
          <CampoMoeda rotulo="Valor" centavos={form.valor} aoMudar={(valor) => setForm({ ...form, valor })} />
          <label className="text-sm">Vencimento
            <input required type="date" className={campo} value={form.vencimento} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} />
          </label>
          <label className="text-sm">Status
            <select className={campo} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as StatusParcela })}>
              <option value="pendente">Pendente</option>
              <option value="pago">Pago</option>
            </select>
          </label>
          {form.status === "pago" && (
            <label className="text-sm">Pago em
              <input required type="date" className={campo} value={form.pagoEm} onChange={(e) => setForm({ ...form, pagoEm: e.target.value })} />
            </label>
          )}
          <label className="text-sm sm:col-span-2">Observação
            <input className={campo} maxLength={500} value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
          </label>
          {salvar.isError && <p role="alert" className="text-sm text-alerta sm:col-span-2">{salvar.error.message}</p>}
          <div className="sm:col-span-2">
            <button className="min-h-11 bg-limao px-5 text-sm font-bold text-podio disabled:opacity-50" disabled={salvar.isPending} type="submit">
              {salvar.isPending ? "Salvando…" : form.id ? "Salvar parcela" : "Adicionar parcela"}
            </button>
          </div>
        </form>
      )}
      {lista.isPending && <p role="status">Carregando parcelas…</p>}
      {lista.isError && <p role="alert" className="text-alerta">{lista.error.message} <button className="underline" type="button" onClick={() => lista.refetch()}>Tentar novamente</button></p>}
      {mudarStatus.isError && <p role="alert" className="text-alerta">{mudarStatus.error.message}</p>}
      {excluir.isError && <p role="alert" className="text-alerta">{excluir.error.message}</p>}
      {lista.data && visiveis.length === 0 && <p className="border border-borda bg-superficie px-4 py-6 text-sm text-apoio">Nenhuma parcela neste filtro.</p>}
      {visiveis.length > 0 && (
        <ul className="divide-y divide-borda border border-borda bg-superficie">
          {visiveis.map((p) => {
            const atrasada = p.status === "pendente" && p.vencimento < hoje;
            return (
              <li key={p.id} className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-tatame">{p.leadNome}{p.organizacao ? <span className="font-normal text-apoio"> · {p.organizacao}</span> : null}</p>
                  <p className="num mt-1 text-sm text-tatame">{moeda(p.valor)} · vence {fmt(p.vencimento)}{p.produto ? ` · ${p.produto}` : ""}</p>
                  <p className={atrasada ? "mt-1 text-sm text-alerta" : "mt-1 text-sm text-apoio"}>
                    {p.status === "pago" ? `Pago em ${fmt(p.pagoEm)}` : atrasada ? "Pendente · atrasada" : "Pendente"}
                    {p.observacao ? ` · ${p.observacao}` : ""}
                  </p>
                  <Link className="mt-1 inline-flex min-h-11 items-center text-sm underline" to={`/leads?editar=${p.leadId}`}>Abrir cliente</Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={botao} onClick={() => { salvar.reset(); setForm({ id: p.id, leadId: String(p.leadId), negocioId: p.negocioId ? String(p.negocioId) : "", valor: p.valor, vencimento: p.vencimento, status: p.status, pagoEm: p.pagoEm ?? hoje, observacao: p.observacao ?? "" }); }}>Editar</button>
                  <button type="button" className={botao} disabled={mudarStatus.isPending} onClick={() => mudarStatus.mutate(p)}>{p.status === "pago" ? "Marcar pendente" : "Marcar pago"}</button>
                  <button type="button" className={botao} disabled={excluir.isPending} onClick={() => { if (window.confirm("Excluir esta parcela?")) excluir.mutate(p.id); }}>Excluir</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
