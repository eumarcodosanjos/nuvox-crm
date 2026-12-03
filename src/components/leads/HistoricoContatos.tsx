import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ROTULO_ETAPA } from "@/lib/formato";
import type { CanalContato, Etapa, HistoricoLead } from "@/lib/tipos";

const canais: Record<CanalContato, string> = {
  ligacao: "Ligação", reuniao: "Reunião", demonstracao: "Demonstração",
  whatsapp: "WhatsApp", email: "E-mail", outro: "Outro",
};
const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const campo = "min-h-10 w-full border border-borda bg-podio px-2 text-sm";
const botao = "min-h-10 border border-borda px-3 text-sm font-semibold disabled:opacity-50";
const duracao = (min: number) => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
const contatos = (n: number) => `${n} ${n === 1 ? "contato" : "contatos"}`;

function tempoAteFechar(primeiro: string, fechado: string) {
  const dias = Math.max(0, Math.floor((Date.parse(fechado) - Date.parse(primeiro)) / 86_400_000));
  return dias === 0 ? "Menos de 1 dia até fechar" : `${dias} ${dias === 1 ? "dia" : "dias"} até fechar`;
}

function tituloEvento(item: HistoricoLead["itens"][number]) {
  if (item.canal === "fechamento") return "Venda fechada";
  if (item.canal === "tarefa") return "Tarefa concluída";
  const canal = canais[item.canal];
  if (item.status === "falhou") return `${canal} · Falha no envio`;
  if (item.status === "registrado") return canal;
  if (item.direcao === "entrada") return `${canal} recebido`;
  return `${canal} enviado`;
}

export function HistoricoContatos({ leadId }: { leadId: number }) {
  const [aberto, setAberto] = useState(true);
  const [formAberto, setFormAberto] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [pagina, setPagina] = useState(0);
  const [registro, setRegistro] = useState(() => crypto.randomUUID());
  const qc = useQueryClient();
  const chave = ["historico-lead", leadId];
  const caminho = `leads/${leadId}/historico`;
  const consulta = useQuery({
    queryKey: [...chave, filtro, pagina], enabled: aberto, refetchInterval: aberto ? 30_000 : false,
    placeholderData: keepPreviousData,
    queryFn: () => api<HistoricoLead>(`${caminho}?pagina=${pagina}${filtro ? `&produto=${filtro}` : ""}`),
  });
  const salvar = useMutation({
    mutationFn: (dados: FormData) => {
      const data = String(dados.get("data") ?? "");
      return api(caminho, {
        method: "POST",
        body: JSON.stringify({
          id: registro, canal: dados.get("canal"), nota: dados.get("nota"),
          minutos: dados.get("minutos") ? Number(dados.get("minutos")) : null,
          produtoId: dados.get("produto") ? Number(dados.get("produto")) : null,
          data: data ? new Date(data).toISOString() : new Date().toISOString(),
        }),
      });
    },
    onSuccess: async () => {
      setFormAberto(false);
      setRegistro(crypto.randomUUID());
      setPagina(0);
      await qc.invalidateQueries({ queryKey: chave });
    },
  });
  async function atualizarOportunidades() {
    await Promise.all([chave, ["pipeline"], ["dashboard"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  }
  const oportunidade = useMutation({
    mutationFn: (produtoId: number) => api(`leads/${leadId}/oportunidades`, {
      method: "POST", body: JSON.stringify({ produtoId }),
    }),
    onSuccess: atualizarOportunidades,
  });
  const mover = useMutation({
    mutationFn: ({ id, etapa }: { id: number; etapa: Etapa }) => api(`negocios/${id}`, {
      method: "PATCH", body: JSON.stringify({ etapa }),
    }),
    onSuccess: atualizarOportunidades,
  });
  function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    salvar.mutate(new FormData(evento.currentTarget));
  }
  const dados = consulta.data;
  const produtos = dados?.produtos ?? [];
  const oportunidades = dados?.oportunidades ?? [];
  const disponiveis = produtos.filter((p) => !oportunidades.some((o) => o.produtoId === p.id));
  const total = dados?.totais.reduce((n, t) => n + t.contatos, 0) ?? 0;
  const minutos = dados?.totais.reduce((n, t) => n + (t.minutos ?? 0), 0) ?? 0;
  const produtoPadrao = filtro || (oportunidades.length === 1 ? String(oportunidades[0].produtoId) : "");

  return (
    <details open={aberto} className="mt-4 border border-borda p-3" onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Linha do tempo</summary>
      {aberto && consulta.isPending && <p className="mt-3 text-sm" role="status">Carregando histórico…</p>}
      {consulta.isError && <p className="mt-3 text-sm text-alerta" role="alert">{consulta.error.message}</p>}
      {dados && (
        <div className="mt-3 space-y-4">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            {produtos.length > 0 ? (
              <label className="text-xs">Produto
                <select className={campo} value={filtro} onChange={(e) => { setFiltro(e.target.value); setPagina(0); }}>
                  <option value="">Todos os produtos</option>
                  {produtos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </label>
            ) : <span />}
            <button type="button" className={`${botao} self-end`} aria-expanded={formAberto} onClick={() => { salvar.reset(); setFormAberto(!formAberto); }}>
              {formAberto ? "Cancelar registro" : "Registrar contato"}
            </button>
          </div>
          {formAberto && (
            <form onSubmit={registrar} className="space-y-2 border border-borda p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs">Tipo<select name="canal" className={campo} defaultValue="ligacao">
                  {(Object.keys(canais) as CanalContato[]).map((canal) => <option key={canal} value={canal}>{canais[canal]}</option>)}
                </select></label>
                <label className="text-xs">Produto<select name="produto" className={campo} defaultValue={produtoPadrao}>
                  <option value="">Sem produto identificado</option>
                  {produtos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select></label>
                <label className="text-xs">Data e hora (vazio = agora)<input type="datetime-local" name="data" className={campo} /></label>
                <label className="text-xs">Duração em minutos<input type="number" name="minutos" min="1" max="1440" className={campo} /></label>
              </div>
              <label className="block text-xs">Observação<textarea name="nota" maxLength={500} rows={2} className={campo} /></label>
              <button type="submit" className={botao} disabled={salvar.isPending}>{salvar.isPending ? "Registrando…" : "Salvar contato"}</button>
              {salvar.isError && <p role="alert" className="text-sm text-alerta">{salvar.error.message}</p>}
            </form>
          )}
          {salvar.isSuccess && <p role="status" className="text-sm">Contato registrado.</p>}
          {consulta.isPlaceholderData ? <p role="status" className="text-sm">Atualizando histórico…</p> : <>
            <div className="text-sm">
              <p className="font-semibold">{contatos(total)} {total === 1 ? "feito" : "feitos"}{minutos > 0 && ` · ${duracao(minutos)} registrados`}</p>
              <p className="text-apoio">{dados.totais.map((t) => `${canais[t.canal]} ${t.contatos}`).join(" · ")}</p>
            </div>
            {oportunidades.length > 0 && (
              <ul className="space-y-2 text-sm">
                {oportunidades.filter((o) => !filtro || String(o.produtoId) === filtro).map((o) => (
                  <li key={o.id} className="border border-borda p-2">
                    <p className="font-semibold">{o.produto}</p>
                    <label className="block text-xs">Etapa
                      <select className={campo} aria-label={`Etapa de ${o.produto}`} value={o.etapa} disabled={mover.isPending} onChange={(e) => mover.mutate({ id: o.id, etapa: e.target.value as Etapa })}>
                        {(Object.keys(ROTULO_ETAPA) as Etapa[]).map((etapa) => <option key={etapa} value={etapa}>{ROTULO_ETAPA[etapa]}</option>)}
                      </select>
                    </label>
                    <p className="text-apoio">
                      {contatos(o.contatos)} com produto identificado{o.fechadoEm && " até fechar"}
                      {o.fechadoEm && o.primeiroContato && ` · ${tempoAteFechar(o.primeiroContato, o.fechadoEm)}`}
                      {o.minutos != null && ` · ${duracao(o.minutos)} registrados`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {disponiveis.length > 0 && (
              <label className="block text-xs">Adicionar oportunidade
                <select className={campo} value="" disabled={oportunidade.isPending} onChange={(e) => oportunidade.mutate(Number(e.target.value))}>
                  <option value="" disabled>Escolher produto</option>
                  {disponiveis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
              </label>
            )}
            {mover.isError && <p role="alert" className="text-sm text-alerta">{mover.error.message}</p>}
            {oportunidade.isError && <p role="alert" className="text-sm text-alerta">{oportunidade.error.message}</p>}
            {dados.itens.length === 0 ? <p className="text-sm text-apoio">Nenhum evento neste histórico.</p> : (
              <ol className="border-l border-borda text-sm">
                {dados.itens.map((item) => (
                  <li key={item.id} className="relative space-y-1 py-2 pl-4">
                    <span aria-hidden className={`absolute -left-1 top-3.5 size-2 rounded-full ${item.canal === "fechamento" ? "bg-limao" : "bg-apoio"}`} />
                    <p className="font-semibold">{tituloEvento(item)}</p>
                    <p className="text-xs text-apoio">
                      <time dateTime={item.data}>{dataHora.format(new Date(item.data))}</time>
                      {" · "}{produtos.find((p) => p.id === item.produtoId)?.nome ?? "Sem produto identificado"}
                      {item.minutos != null && ` · ${duracao(item.minutos)}`}
                    </p>
                    {item.nota && <p className="whitespace-pre-wrap break-words">{item.nota}</p>}
                    {(item.abriuEm || !!item.cliques) && <p className="text-xs text-apoio">
                      {item.abriuEm && "Abertura registrada"}{item.abriuEm && !!item.cliques && " · "}
                      {!!item.cliques && `${item.cliques} ${item.cliques === 1 ? "clique" : "cliques"} no botão`}
                    </p>}
                  </li>
                ))}
              </ol>
            )}
            {(pagina > 0 || dados.temMais) && <div className="flex gap-2">
              <button type="button" className={botao} disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Mais recentes</button>
              <button type="button" className={botao} disabled={!dados.temMais} onClick={() => setPagina(pagina + 1)}>Mais antigos</button>
            </div>}
          </>}
        </div>
      )}
    </details>
  );
}
