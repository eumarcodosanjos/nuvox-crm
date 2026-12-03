import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CabecalhoPagina } from "@/components/app/CabecalhoPagina";
import { useLeads } from "@/hooks/useLeads";
import { api } from "@/lib/api";

type Tarefa = {
  id: number; titulo: string; canal: string; dataHora: string; concluida: number;
  concluidaEm: string | null; descricao: string | null; leadId: number | null;
  leadNome: string | null; telefone: string | null; produto: string | null;
};
const campo = "min-h-11 w-full border border-borda bg-podio px-3 text-sm text-tatame";
const botao = "min-h-11 border border-borda px-4 text-sm font-semibold disabled:opacity-50";
const canais: Record<string, string> = { whatsapp: "WhatsApp", email: "E-mail", video: "Reunião", ligacao: "Ligação", financeiro: "Financeiro" };
const data = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function grupo(tarefa: Tarefa) {
  if (tarefa.concluida) return "Concluídas";
  const agora = new Date();
  const inicio = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  const fim = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1).getTime();
  const prazo = Date.parse(tarefa.dataHora);
  if (prazo < inicio) return "Atrasadas";
  if (prazo < fim) return "Hoje";
  return "Próximas";
}

export default function Tarefas() {
  const qc = useQueryClient();
  const [nova, setNova] = useState(false);
  const [leadId, setLeadId] = useState("");
  const [filtro, setFiltro] = useState("Todas");
  const tarefas = useQuery({ queryKey: ["tarefas"], queryFn: () => api<Tarefa[]>("tarefas") });
  const leads = useLeads();
  const atualizar = async () => {
    await Promise.all([["tarefas"], ["leads"], ["dashboard"], ["historico-lead"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  };
  const criar = useMutation({
    mutationFn: (form: FormData) => api("tarefas", { method: "POST", body: JSON.stringify({
      leadId: Number(form.get("lead")), negocioId: form.get("negocio") ? Number(form.get("negocio")) : null,
      titulo: form.get("titulo"), canal: form.get("canal"), dataHora: new Date(String(form.get("data"))).toISOString(),
    }) }),
    onSuccess: async () => { setNova(false); setLeadId(""); await atualizar(); },
  });
  const marcar = useMutation({
    mutationFn: (t: Tarefa) => api(`tarefas/${t.id}`, { method: "PATCH", body: JSON.stringify({ concluida: !t.concluida }) }),
    onSuccess: atualizar,
  });
  const lead = leads.data?.find((l) => String(l.id) === leadId);
  const negocios = lead?.negocios?.length ? lead.negocios : lead?.negocio ? [lead.negocio] : [];
  function salvar(e: FormEvent<HTMLFormElement>) { e.preventDefault(); criar.mutate(new FormData(e.currentTarget)); }
  const grupos = ["Atrasadas", "Hoje", "Próximas", "Concluídas"];
  return <div className="flex flex-col gap-6">
    <CabecalhoPagina sobretitulo={<span className="rotulo">Comercial</span>} titulo="Tarefas" />
    <div className="flex flex-wrap gap-2">
      <button className="min-h-11 bg-limao px-5 text-sm font-bold text-podio" type="button" onClick={() => { criar.reset(); setNova(!nova); }}>{nova ? "Fechar" : "+ Nova tarefa"}</button>
      <label className="sr-only" htmlFor="filtro-tarefas">Filtrar tarefas</label>
      <select id="filtro-tarefas" className={`${campo} max-w-48`} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
        {["Todas", ...grupos].map((g) => <option key={g}>{g}</option>)}
      </select>
    </div>
    {nova && <form onSubmit={salvar} className="grid gap-3 border border-borda bg-superficie p-4 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">O que fazer<input name="titulo" required maxLength={140} className={campo} /></label>
      <label className="text-sm">Lead<select name="lead" required value={leadId} onChange={(e) => setLeadId(e.target.value)} className={campo}>
        <option value="">Selecione um lead</option>{leads.data?.map((l) => <option key={l.id} value={l.id}>{l.nome}{l.organizacao ? ` · ${l.organizacao}` : ""}</option>)}
      </select></label>
      <label className="text-sm">Produto<select name="negocio" required className={campo} key={leadId}>
        <option value="">Selecione uma oportunidade</option>{negocios.map((n) => <option key={n.id} value={n.id}>{n.produto}</option>)}
      </select></label>
      <label className="text-sm">Data e hora<input name="data" type="datetime-local" required className={campo} /></label>
      <label className="text-sm">Tipo<select name="canal" className={campo}>{Object.entries(canais).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
      {leadId && negocios.length === 0 && <p className="text-sm text-apoio sm:col-span-2">Adicione uma oportunidade na ficha do lead para agendar.</p>}
      {leads.isError && <p className="text-alerta">Não foi possível carregar os leads.</p>}
      {criar.isError && <p role="alert" className="text-alerta sm:col-span-2">{criar.error.message}</p>}
      <div><button className={botao} disabled={criar.isPending} type="submit">{criar.isPending ? "Salvando…" : "Salvar tarefa"}</button></div>
    </form>}
    {tarefas.isPending && <p role="status">Carregando tarefas…</p>}
    {tarefas.isError && <p role="alert" className="text-alerta">{tarefas.error.message} <button className="underline" onClick={() => tarefas.refetch()}>Tentar novamente</button></p>}
    {marcar.isError && <p role="alert" className="text-alerta">{marcar.error.message}</p>}
    {tarefas.data && grupos.filter((g) => filtro === "Todas" || filtro === g).map((g) => {
      const itens = tarefas.data.filter((t) => grupo(t) === g);
      return <section key={g} className="border border-borda bg-superficie">
        <h2 className="border-b border-borda px-4 py-3 font-bold">{g} <span className="text-apoio">{itens.length}</span></h2>
        {!itens.length ? <p className="px-4 py-4 text-sm text-apoio">Nenhuma tarefa.</p> : <ul className="divide-y divide-borda">
          {itens.map((t) => <li key={t.id} className="flex items-start gap-3 px-4 py-4">
            <input type="checkbox" aria-label={`${t.concluida ? "Reabrir" : "Concluir"} ${t.titulo}`} checked={!!t.concluida} disabled={marcar.isPending} onChange={() => marcar.mutate(t)} className="mt-1 size-5 accent-limao" />
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold">{t.titulo}</p>
              <p className="mt-1 text-sm text-apoio">{data.format(new Date(t.dataHora))} · {canais[t.canal] ?? t.canal}{t.produto && ` · ${t.produto}`}</p>
              {t.leadNome && <p className="mt-1 text-sm">{t.leadNome}</p>}
              {t.descricao && <p className="mt-1 whitespace-pre-wrap text-sm text-apoio">{t.descricao}</p>}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {t.leadId && <Link className="underline" to={`/leads?editar=${t.leadId}`}>Abrir lead</Link>}
                {t.telefone && <Link className="underline" to={`/conversas/${t.telefone.replace(/\D/g, "")}`}>Abrir conversa</Link>}
              </div>
            </div>
          </li>)}
        </ul>}
      </section>;
    })}
  </div>;
}
