import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CanalContato, HistoricoLead } from "@/lib/tipos";

const canais: Record<CanalContato, string> = {
  whatsapp: "WhatsApp", email: "E-mail", ligacao: "Ligação", reuniao: "Reunião", outro: "Outro",
};
const dataHora = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const campo = "min-h-10 w-full border border-borda bg-podio px-2 text-sm";
const botao = "min-h-10 border border-borda px-3 text-sm font-semibold disabled:opacity-50";
const duracao = (min: number | null) => min == null ? "Tempo não registrado" : `${Math.floor(min / 60)} h ${min % 60} min`;

export function HistoricoContatos({ leadId }: { leadId: number }) {
  const [aberto, setAberto] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [registro, setRegistro] = useState(() => crypto.randomUUID());
  const qc = useQueryClient();
  const caminho = `leads/${leadId}/historico`;
  const consulta = useQuery({
    queryKey: ["historico-lead", leadId, pagina], enabled: aberto,
    queryFn: () => api<HistoricoLead>(`${caminho}?pagina=${pagina}`),
  });
  const salvar = useMutation({
    mutationFn: (dados: FormData) => {
      const data = String(dados.get("data") ?? "");
      return api(caminho, {
        method: "POST",
        body: JSON.stringify({
          id: registro, canal: dados.get("canal"), nota: dados.get("nota"),
          minutos: dados.get("minutos") ? Number(dados.get("minutos")) : null,
          data: data ? new Date(data).toISOString() : new Date().toISOString(),
        }),
      });
    },
  });
  function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const form = evento.currentTarget;
    salvar.mutate(new FormData(form), {
      onSuccess: async () => {
        form.reset();
        setRegistro(crypto.randomUUID());
        setPagina(0);
        await qc.invalidateQueries({ queryKey: ["historico-lead", leadId] });
      },
    });
  }
  const dados = consulta.data;
  const duracoes = dados?.totais.flatMap((t) => t.minutos == null ? [] : [t.minutos]) ?? [];
  return (
    <details className="mt-4 border border-borda p-3" onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Histórico de contatos</summary>
      {aberto && consulta.isPending && <p className="mt-3 text-sm" role="status">Carregando histórico…</p>}
      {consulta.isError && <p className="mt-3 text-sm text-alerta" role="alert">{consulta.error.message}</p>}
      {dados && (
        <div className="mt-3 space-y-4">
          <div className="text-sm">
            <p className="font-semibold">{dados.totais.reduce((n, t) => n + t.contatos, 0)} contatos feitos · {duracao(duracoes.length ? duracoes.reduce((a, b) => a + b, 0) : null)}</p>
            <p className="text-apoio">{dados.totais.map((t) => `${canais[t.canal]} ${t.contatos}`).join(" · ")}</p>
          </div>
          {dados.fechamentos.length > 0 && (
            <ul className="space-y-1 text-sm">
              {dados.fechamentos.map((f) => {
                const dias = Math.max(0, Math.floor((Date.parse(f.fechadoEm) - Date.parse(dados.criadoEm)) / 86_400_000));
                return <li key={f.id}><b>{f.produto}</b> · Fechado em {dias === 0 ? "menos de 1 dia" : `${dias} ${dias === 1 ? "dia" : "dias"}`} desde o cadastro · {f.contatos} contatos · {duracao(f.minutos)}</li>;
              })}
            </ul>
          )}
          <form onSubmit={registrar} className="space-y-2">
            <p className="text-sm font-semibold">Registrar contato feito fora do CRM</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs">Canal<select name="canal" className={campo} defaultValue="ligacao">
                {(Object.keys(canais) as CanalContato[]).map((canal) => <option key={canal} value={canal}>{canais[canal]}</option>)}
              </select></label>
              <label className="text-xs">Data e hora (vazio = agora)<input type="datetime-local" name="data" className={campo} /></label>
              <label className="text-xs">Duração em minutos<input type="number" name="minutos" min="1" max="1440" className={campo} /></label>
            </div>
            <label className="block text-xs">Observação<input name="nota" maxLength={500} className={campo} /></label>
            <button type="submit" className={botao} disabled={salvar.isPending}>{salvar.isPending ? "Registrando…" : "Registrar contato"}</button>
            {salvar.isSuccess && <p role="status" className="text-sm">Contato registrado.</p>}
            {salvar.isError && <p role="alert" className="text-sm text-alerta">{salvar.error.message}</p>}
          </form>
          {dados.itens.length === 0 ? <p className="text-sm text-apoio">Nenhum contato registrado.</p> : (
            <ul className="max-h-72 divide-y divide-borda overflow-y-auto text-sm">
              {dados.itens.map((item) => (
                <li key={item.id} className="space-y-1 py-2">
                  <p className="font-semibold">{canais[item.canal]} · {item.status === "falhou" ? "Falhou" : item.direcao === "entrada" ? "Recebido" : item.status === "registrado" ? "Registro manual" : "Enviado"}</p>
                  <p className="text-xs text-apoio">{dataHora.format(new Date(item.data))}{item.minutos != null && ` · ${duracao(item.minutos)}`}</p>
                  {item.nota && <p className="whitespace-pre-wrap break-words">{item.nota}</p>}
                </li>
              ))}
            </ul>
          )}
          {(pagina > 0 || dados.temMais) && <div className="flex gap-2">
            <button type="button" className={botao} disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Mais recentes</button>
            <button type="button" className={botao} disabled={!dados.temMais} onClick={() => setPagina(pagina + 1)}>Mais antigos</button>
          </div>}
        </div>
      )}
    </details>
  );
}
